package app.deskbridge;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.*;
import android.content.pm.ActivityInfo;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.*;
import android.view.inputmethod.*;
import android.widget.*;
import java.util.*;
import okhttp3.*;
import org.json.*;
import org.webrtc.*;

/** Shows and controls another device. */
public class ViewerActivity extends Activity {
    static ViewerActivity current; // the open connection, even while the home screen covers it
    String target;
    private boolean front;
    private Rtc.Peer peer;
    private WebSocket ws;
    private DataChannel ctl, move;
    private FileLink files;
    private AudioTrack audio;
    private VideoView video;
    private Stage stage;
    private TextView status;
    private LinearLayout bar, keys;
    private String key, nonce, offer;
    private boolean answered, live, remotePhone, sound = true, full;
    private Button menu;
    private JSONObject info = new JSONObject();
    private final Set<String> held = new LinkedHashSet<>();

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Ui.DARK);
        bar = strip(root);
        stage = new Stage(this);
        video = new VideoView(this, stage::resized);
        stage.addView(video, new FrameLayout.LayoutParams(1, 1));
        status = Ui.text(this, "Connecting", 18, Ui.TEXT, false);
        status.setGravity(Gravity.CENTER);
        status.setPadding(Ui.dp(this, 24), 0, Ui.dp(this, 24), 0);
        stage.addView(status, new FrameLayout.LayoutParams(-1, -1));
        menu = Ui.button(this, "Menu", false, () -> show(bar, ((View) bar.getParent()).getVisibility() != View.VISIBLE));
        menu.setAlpha(.75f);
        menu.setVisibility(View.GONE);
        FrameLayout.LayoutParams corner = new FrameLayout.LayoutParams(-2, Ui.dp(this, 40), Gravity.BOTTOM | Gravity.END);
        corner.setMargins(0, 0, Ui.dp(this, 10), Ui.dp(this, 10));
        stage.addView(menu, corner);
        root.addView(stage, new LinearLayout.LayoutParams(-1, 0, 1));
        keys = strip(root);
        setContentView(root);
        Ui.insets(this, root);
        buildBars();
        target = getIntent().getStringExtra("target");
        current = this;
        KeepService.start(this, target);
        start(target, getIntent().getStringExtra("password"));
    }
    private LinearLayout strip(LinearLayout root) {
        HorizontalScrollView s = new HorizontalScrollView(this);
        s.setHorizontalScrollBarEnabled(false);
        LinearLayout l = new LinearLayout(this);
        s.addView(l);
        s.setVisibility(View.GONE);
        root.addView(s, new LinearLayout.LayoutParams(-1, -2));
        return l;
    }
    private static void show(LinearLayout strip, boolean on) { ((View) strip.getParent()).setVisibility(on ? View.VISIBLE : View.GONE); }
    private Button add(LinearLayout strip, String text, Runnable run) {
        Button b = Ui.button(this, text, false, run);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-2, Ui.dp(this, 44));
        int m = Ui.dp(this, 3);
        p.setMargins(m, m, m, m);
        strip.addView(b, p);
        return b;
    }

    /* ---------- connecting ---------- */
    private void start(String target, String password) {
        new Thread(() -> {
            String url;
            if (target.contains(".")) url = "ws://" + (target.contains(":") ? target : target + ":47800") + "/ws";
            else { url = Lan.find(target); if (url == null) url = Rtc.RELAY + "/ws?id=" + target; }
            String u = url;
            runOnUiThread(() -> { if (!isDestroyed()) open(u, password); });
        }).start();
    }
    private void open(String url, String password) {
        peer = new Rtc.Peer(this) {
            @Override void failed(String why) { fail(why); }
            @Override public void onTrack(RtpTransceiver t) {
                MediaStreamTrack track = t.getReceiver().track();
                if (track instanceof VideoTrack) ((VideoTrack) track).addSink(video);
                if (track instanceof AudioTrack) Rtc.MAIN.post(() -> { if (!isClosed()) { audio = (AudioTrack) track; audio.setEnabled(sound); } });
            }
        };
        ctl = peer.pc.createDataChannel("ctl", new DataChannel.Init());
        DataChannel.Init fast = new DataChannel.Init();
        fast.ordered = false;
        fast.maxRetransmits = 0;
        move = peer.pc.createDataChannel("move", fast);
        files = new FileLink(this, peer.pc.createDataChannel("file", new DataChannel.Init()), this::note);
        Rtc.listen(ctl, this::onControl, this::connected, () -> fail("Disconnected"));
        RtpTransceiver.RtpTransceiverInit recv = new RtpTransceiver.RtpTransceiverInit(RtpTransceiver.RtpTransceiverDirection.RECV_ONLY);
        Rtc.preferH264(peer.pc.addTransceiver(MediaStreamTrack.MediaType.MEDIA_TYPE_VIDEO, recv));
        peer.pc.addTransceiver(MediaStreamTrack.MediaType.MEDIA_TYPE_AUDIO, recv);

        ws = Rtc.HTTP.newWebSocket(new Request.Builder().url(url).build(), new WebSocketListener() {
            @Override public void onMessage(WebSocket s, String text) {
                try {
                    JSONObject m = new JSONObject(text);
                    if ("challenge".equals(m.optString("t"))) key = Auth.derive(password, m.getString("salt")); // slow, so not on the main thread
                    Rtc.MAIN.post(() -> { try { onSignal(m); } catch (Exception e) { fail("Could not connect: " + e.getMessage()); } });
                } catch (Exception e) { Rtc.MAIN.post(() -> fail("Could not connect: " + e.getMessage())); }
            }
            @Override public void onClosing(WebSocket s, int c, String r) { s.close(1000, null); Rtc.MAIN.post(ViewerActivity.this::noAnswer); }
            @Override public void onFailure(WebSocket s, Throwable t, Response r) { Rtc.MAIN.post(ViewerActivity.this::noAnswer); }
        });
    }
    private void noAnswer() { if (!answered) fail("That device did not answer. Check that DeskBridge is open there and that both devices are online."); }
    private void onSignal(JSONObject m) throws Exception {
        if (peer == null || peer.isClosed()) return;
        switch (m.optString("t")) {
            case "challenge":
                nonce = m.getString("nonce");
                peer.describe(true, sdp -> {
                    offer = sdp;
                    try { ws.send(Rtc.json("t", "offer", "sdp", sdp, "proof", Auth.viewerProof(key, nonce, sdp), "name", Build.MANUFACTURER + " " + Build.MODEL).toString()); }
                    catch (Exception e) { fail("Could not connect"); }
                });
                break;
            case "waiting": status.setText("Waiting for them to allow you"); break;
            case "answer":
                if (!Auth.hostProof(key, nonce, offer, m.getString("sdp")).equals(m.optString("proof"))) { fail("Stopped: the other device could not prove its identity"); return; }
                answered = true;
                status.setText("Starting the screen");
                peer.pc.setRemoteDescription(peer, new SessionDescription(SessionDescription.Type.ANSWER, Rtc.unsync(m.getString("sdp"))));
                break;
            case "error": answered = true; fail(m.optString("error"));
        }
    }
    private void connected() {
        if (peer == null || peer.isClosed()) return;
        live = true;
        status.setVisibility(View.GONE);
        show(bar, true);
        stage.requestFocus();
        ws.close(1000, null);
        send("t", "ready");
    }
    /** Full screen turns the phone to match the remote screen and hides everything but the picture. */
    private void fullScreen(boolean on) {
        full = on;
        setRequestedOrientation(!on ? ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            : stage.vw >= stage.vh ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT);
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (on) { c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE); c.hide(WindowInsets.Type.systemBars()); }
            else c.show(WindowInsets.Type.systemBars());
        } else getWindow().getDecorView().setSystemUiVisibility(on ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY : 0);
        fullButton.setText(on ? "Exit full screen" : "Full screen");
        menu.setVisibility(on ? View.VISIBLE : View.GONE);
        show(bar, !on);
        if (on) stage.reset();
    }
    private void fail(String why) {
        if (peer == null) return;
        end();
        if (!front) { Toast.makeText(this, why, Toast.LENGTH_LONG).show(); finish(); return; }
        status.setText(why + "\n\nTap to go back");
        status.setVisibility(View.VISIBLE);
        status.setOnClickListener(v -> finish());
    }
    boolean live() { return live; }
    /** The only way out of a live connection. Everything else just leaves it running. */
    void quit() { end(); finish(); }
    private void home() { startActivity(new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)); }
    private void end() {
        live = false;
        if (current == this) { current = null; KeepService.stop(this); if (HostService.watcher != null) HostService.watcher.run(); }
        if (full && !isDestroyed()) fullScreen(false);
        show(bar, false);
        show(keys, false);
        if (ws != null) ws.close(1000, null);
        if (files != null) files.close();
        if (peer != null) peer.close();
        peer = null;
        ctl = move = null;
        audio = null;
    }
    @Override protected void onStart() { super.onStart(); front = true; }
    @Override protected void onStop() { super.onStop(); front = false; releaseKeys(); send("t", "up"); }
    @Override protected void onDestroy() { end(); Rtc.MAIN.post(video::release); super.onDestroy(); }
    @Override public void onBackPressed() {
        if (!live) { super.onBackPressed(); return; }
        if (full) { fullScreen(false); return; }
        home();
    }

    private void send(Object... kv) { if (live && ctl != null) Rtc.send(ctl, Rtc.json(kv)); }
    private void note(String s) { if (!isDestroyed()) Toast.makeText(this, s, Toast.LENGTH_SHORT).show(); }
    private boolean may(String what) { JSONObject p = info.optJSONObject("perms"); return p != null && p.optBoolean(what); }

    private void onControl(JSONObject m) {
        switch (m.optString("t")) {
            case "info":
                info = m;
                remotePhone = "android".equals(m.optString("platform"));
                if (!may("control")) note("View only");
                break;
            case "chat": new AlertDialog.Builder(this).setTitle("Message").setMessage(m.optString("s")).setPositiveButton("Reply", (d, w) -> chat()).setNegativeButton("Close", null).show(); break;
            case "clip": getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("DeskBridge", m.optString("s")));
        }
    }

    /* ---------- toolbars ---------- */
    private Button fullButton;
    private void buildBars() {
        add(bar, "Home", this::home);
        fullButton = add(bar, "Full screen", () -> fullScreen(!full));
        add(bar, "Zoom +", () -> stage.zoomBy(1.5f));
        add(bar, "Zoom -", () -> stage.zoomBy(1 / 1.5f));
        add(bar, "Keyboard", this::toggleKeyboard);
        add(bar, "Screens", this::pickScreen);
        Button[] s = new Button[1];
        s[0] = add(bar, "Mute sound", () -> {
            sound = !sound;
            if (audio != null) audio.setEnabled(sound);
            s[0].setText(sound ? "Mute sound" : "Unmute sound");
        });
        add(bar, "Send file", () -> {
            if (!may("files")) { note("File transfer is turned off there"); return; }
            startActivityForResult(PickActivity.chooser(), 1);
        });
        add(bar, "Send clipboard", () -> {
            ClipData c = getSystemService(ClipboardManager.class).getPrimaryClip();
            CharSequence t = c == null || c.getItemCount() == 0 ? null : c.getItemAt(0).coerceToText(this);
            if (t == null || t.length() == 0) { note("The clipboard is empty"); return; }
            send("t", "clip", "s", t.toString());
            note("Clipboard sent");
        });
        add(bar, "Message", this::chat);
        add(bar, "Quality", () -> new AlertDialog.Builder(this).setItems(new String[] {"Sharp text", "Smooth motion"}, (d, i) -> send("t", "quality", "mode", i == 0 ? "sharp" : "smooth")).show());
        add(bar, "Disconnect", this::quit);
        for (String k : new String[] {"Ctrl", "Alt", "Shift", "Win"}) {
            String code = k.equals("Win") ? "MetaLeft" : k.equals("Ctrl") ? "ControlLeft" : k + "Left";
            Button[] b = new Button[1];
            b[0] = add(keys, k, () -> { boolean on = held.add(code); if (!on) held.remove(code); send("t", "key", "c", code, "d", on); b[0].setTextColor(on ? Ui.ORANGE : Ui.TEXT); });
            b[0].setTag(code);
        }
        String[][] rest = {{"Esc", "Escape"}, {"Tab", "Tab"}, {"Del", "Delete"}, {"←", "ArrowLeft"}, {"↑", "ArrowUp"}, {"↓", "ArrowDown"}, {"→", "ArrowRight"}, {"Home", "Home"}, {"End", "End"}, {"F5", "F5"}};
        for (String[] r : rest) add(keys, r[0], () -> tapKey(r[1]));
    }
    private void chat() {
        EditText e = Ui.field(this, "Message", InputType.TYPE_CLASS_TEXT);
        new AlertDialog.Builder(this).setTitle("Send a message").setView(e).setPositiveButton("Send", (d, w) -> { if (e.length() > 0) send("t", "chat", "s", e.getText().toString()); }).show();
    }
    private void pickScreen() {
        JSONArray list = info.optJSONArray("displays");
        if (list == null) return;
        String[] names = new String[list.length()];
        for (int i = 0; i < names.length; i++) { JSONObject d = list.optJSONObject(i); names[i] = d.optString("label") + " (" + d.optInt("width") + " x " + d.optInt("height") + ")"; }
        new AlertDialog.Builder(this).setTitle("Choose a screen").setItems(names, (d, i) -> send("t", "display", "id", list.optJSONObject(i).optLong("id"))).show();
    }
    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code != 1 || result != RESULT_OK || data == null || files == null) return;
        for (android.net.Uri u : PickActivity.picked(data)) files.send(u);
    }

    /* ---------- keyboard ---------- */
    private void toggleKeyboard() {
        InputMethodManager im = getSystemService(InputMethodManager.class);
        boolean on = ((View) keys.getParent()).getVisibility() != View.VISIBLE;
        show(keys, on);
        if (on) { stage.requestFocus(); im.restartInput(stage); im.showSoftInput(stage, 0); }
        else { im.hideSoftInputFromWindow(stage.getWindowToken(), 0); releaseKeys(); }
    }
    private void tapKey(String code) { send("t", "key", "c", code, "d", true); send("t", "key", "c", code, "d", false); releaseKeys(); }
    private void releaseKeys() {
        for (String k : held) { send("t", "key", "c", k, "d", false); View b = keys.findViewWithTag(k); if (b != null) ((Button) b).setTextColor(Ui.TEXT); }
        held.clear();
    }
    private void type(String s) {
        if (s.isEmpty()) return;
        char c = Character.toUpperCase(s.charAt(0));
        // With Ctrl, Alt or Win held, the PC needs a real key press, not text.
        if (!held.isEmpty() && s.length() == 1 && c < 128 && Character.isLetterOrDigit(c)) { tapKey((Character.isDigit(c) ? "Digit" : "Key") + c); return; }
        String[] lines = s.split("\n", -1);
        for (int i = 0; i < lines.length; i++) { if (i > 0) tapKey("Enter"); if (!lines[i].isEmpty()) send("t", "text", "s", lines[i]); }
    }

    /** Holds the video, and turns touches and typing into remote input. */
    private final class Stage extends FrameLayout {
        private int vw, vh;
        private float fit = 1, zoom = 1, px, py; // screen = p + video * fit * zoom
        private float downX, downY, lastX, lastY, span;
        private int mode; // 0 undecided, 1 moving the pointer, 2 dragging, 3 two fingers, 4 done, 5 moving the picture
        private int two; // two fingers: 0 undecided, 1 zooming or moving the picture, 2 scrolling
        private String composing = "";
        private final int slop = ViewConfiguration.get(ViewerActivity.this).getScaledTouchSlop();
        private final Runnable longPress = () -> { if (mode == 0) { mode = 2; performHapticFeedback(HapticFeedbackConstants.LONG_PRESS); button(0, true, downX, downY); } };

        Stage(Context c) { super(c); setFocusable(true); setFocusableInTouchMode(true); setDefaultFocusHighlightEnabled(false); }

        void resized(int w, int h) {
            // Video quality changes the size many times in a session; only a new shape resets the zoom.
            boolean same = vw > 0 && Math.abs((float) vw / vh - (float) w / h) < 0.03f;
            if (same) return;
            vw = w;
            vh = h;
            zoom = 1;
            place();
        }
        void reset() { zoom = 1; apply(); }
        void zoomBy(float k) { zoomAt(zoom * k, getWidth() / 2f, getHeight() / 2f); }
        private void zoomAt(float next, float x, float y) {
            if (vw == 0) return;
            next = Math.max(1, Math.min(8, next));
            px = x - (x - px) * next / zoom;
            py = y - (y - py) * next / zoom;
            zoom = next;
            apply();
        }
        private boolean zoomed() { return zoom > 1.02f; }
        @Override protected void onSizeChanged(int w, int h, int ow, int oh) { super.onSizeChanged(w, h, ow, oh); post(this::place); }
        private void place() {
            if (vw == 0 || getWidth() == 0) return;
            fit = Math.min((float) getWidth() / vw, (float) getHeight() / vh);
            ViewGroup.LayoutParams p = video.getLayoutParams();
            p.width = Math.round(vw * fit);
            p.height = Math.round(vh * fit);
            video.setLayoutParams(p);
            video.setPivotX(0);
            video.setPivotY(0);
            apply();
        }
        private void apply() {
            float w = vw * fit * zoom, h = vh * fit * zoom;
            px = w <= getWidth() ? (getWidth() - w) / 2 : Math.max(getWidth() - w, Math.min(0, px));
            py = h <= getHeight() ? (getHeight() - h) / 2 : Math.max(getHeight() - h, Math.min(0, py));
            video.setScaleX(zoom);
            video.setScaleY(zoom);
            video.setTranslationX(px);
            video.setTranslationY(py);
        }
        private double nx(float x) { return Math.max(0, Math.min(1, (x - px) / (vw * fit * zoom))); }
        private double ny(float y) { return Math.max(0, Math.min(1, (y - py) / (vh * fit * zoom))); }
        private void button(int b, boolean down, float x, float y) { send("t", "btn", "b", b, "d", down, "x", nx(x), "y", ny(y)); }
        private void moveTo(float x, float y) { if (live && move != null) Rtc.send(move, Rtc.json("t", "mv", "x", nx(x), "y", ny(y))); }

        @Override public boolean onInterceptTouchEvent(MotionEvent e) {
            boolean onMenu = menu.getVisibility() == View.VISIBLE && e.getX() >= menu.getLeft() && e.getY() >= menu.getTop() && e.getX() <= menu.getRight() && e.getY() <= menu.getBottom();
            return live && !onMenu;
        }
        @Override public boolean onTouchEvent(MotionEvent e) {
            if (!live || vw == 0) return false;
            float x = e.getX(), y = e.getY();
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    mode = 0;
                    downX = lastX = x;
                    downY = lastY = y;
                    postDelayed(longPress, ViewConfiguration.getLongPressTimeout());
                    break;
                case MotionEvent.ACTION_POINTER_DOWN:
                    removeCallbacks(longPress);
                    if (mode == 2) button(0, false, lastX, lastY);
                    mode = e.getPointerCount() == 2 ? 3 : 4;
                    if (mode == 3) { two = 0; span = span(e); lastX = mid(e, true); lastY = mid(e, false); downX = lastX; downY = lastY; }
                    break;
                case MotionEvent.ACTION_MOVE:
                    if (mode == 3 && e.getPointerCount() == 2) { twoFingers(e); break; }
                    if (mode == 0 && Math.hypot(x - downX, y - downY) > slop) {
                        removeCallbacks(longPress);
                        // Zoomed in, one finger moves the picture. Otherwise it swipes on a phone, or moves the pointer on a PC.
                        if (zoomed()) mode = 5;
                        else if (remotePhone) { mode = 2; button(0, true, downX, downY); } else mode = 1;
                    }
                    if (mode == 5) { px += x - lastX; py += y - lastY; apply(); }
                    if (mode == 1 || mode == 2) moveTo(x, y);
                    lastX = x;
                    lastY = y;
                    break;
                case MotionEvent.ACTION_UP:
                    removeCallbacks(longPress);
                    if (mode == 0) { button(0, true, x, y); button(0, false, x, y); }
                    if (mode == 2) {
                        button(0, false, x, y);
                        // Held without moving: right click on a PC.
                        if (!remotePhone && Math.hypot(x - downX, y - downY) <= slop) { button(2, true, x, y); button(2, false, x, y); }
                    }
                    mode = 4;
                    break;
                case MotionEvent.ACTION_POINTER_UP: mode = 4; break;
                case MotionEvent.ACTION_CANCEL: removeCallbacks(longPress); if (mode == 2) button(0, false, lastX, lastY); mode = 4;
            }
            return true;
        }
        private float span(MotionEvent e) { return (float) Math.hypot(e.getX(0) - e.getX(1), e.getY(0) - e.getY(1)); }
        private float mid(MotionEvent e, boolean x) { return x ? (e.getX(0) + e.getX(1)) / 2 : (e.getY(0) + e.getY(1)) / 2; }
        private void twoFingers(MotionEvent e) {
            float s = span(e), mx = mid(e, true), my = mid(e, false);
            if (two == 0) {
                // Decide once per gesture, so scrolling and zooming never fight.
                if (Math.abs(s - span) > slop) two = 1;
                else if (Math.hypot(mx - downX, my - downY) > slop) two = zoomed() ? 1 : 2;
                else return;
                if (two == 2) moveTo(downX, downY);
                span = s;
                lastX = mx;
                lastY = my;
                return;
            }
            if (two == 1) {
                px += mx - lastX;
                py += my - lastY;
                zoomAt(zoom * s / Math.max(1, span), mx, my);
                span = s;
            } else send("t", "wh", "dx", (lastX - mx) * 1.5, "dy", (lastY - my) * 1.5);
            lastX = mx;
            lastY = my;
        }

        @Override public boolean onCheckIsTextEditor() { return true; }
        @Override public InputConnection onCreateInputConnection(EditorInfo out) {
            out.inputType = InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS;
            out.imeOptions = EditorInfo.IME_FLAG_NO_EXTRACT_UI | EditorInfo.IME_FLAG_NO_FULLSCREEN | EditorInfo.IME_ACTION_NONE;
            composing = "";
            return new BaseInputConnection(this, false) {
                private void replace(String now) {
                    int same = 0;
                    while (same < now.length() && same < composing.length() && now.charAt(same) == composing.charAt(same)) same++;
                    for (int i = same; i < composing.length(); i++) tapKey("Backspace");
                    type(now.substring(same));
                }
                @Override public boolean setComposingText(CharSequence t, int p) { replace(t.toString()); composing = t.toString(); return true; }
                @Override public boolean commitText(CharSequence t, int p) { replace(t.toString()); composing = ""; return true; }
                @Override public boolean finishComposingText() { composing = ""; return true; }
                @Override public boolean deleteSurroundingText(int before, int after) {
                    for (int i = 0; i < Math.min(before, 50); i++) tapKey("Backspace");
                    for (int i = 0; i < Math.min(after, 50); i++) tapKey("Delete");
                    return true;
                }
                @Override public boolean performEditorAction(int a) { tapKey("Enter"); return true; }
                @Override public boolean sendKeyEvent(KeyEvent e) { return e.getAction() != KeyEvent.ACTION_DOWN || onKeyDown(e.getKeyCode(), e); }
            };
        }
        @Override public boolean onKeyDown(int code, KeyEvent e) {
            switch (code) {
                case KeyEvent.KEYCODE_DEL: tapKey("Backspace"); return true;
                case KeyEvent.KEYCODE_ENTER: tapKey("Enter"); return true;
                case KeyEvent.KEYCODE_TAB: tapKey("Tab"); return true;
                case KeyEvent.KEYCODE_ESCAPE: tapKey("Escape"); return true;
                case KeyEvent.KEYCODE_FORWARD_DEL: tapKey("Delete"); return true;
                case KeyEvent.KEYCODE_DPAD_LEFT: tapKey("ArrowLeft"); return true;
                case KeyEvent.KEYCODE_DPAD_RIGHT: tapKey("ArrowRight"); return true;
                case KeyEvent.KEYCODE_DPAD_UP: tapKey("ArrowUp"); return true;
                case KeyEvent.KEYCODE_DPAD_DOWN: tapKey("ArrowDown"); return true;
            }
            int u = e.getUnicodeChar();
            if (u == 0 || (u & KeyCharacterMap.COMBINING_ACCENT) != 0) return super.onKeyDown(code, e);
            type(new String(Character.toChars(u)));
            return true;
        }
    }
}
