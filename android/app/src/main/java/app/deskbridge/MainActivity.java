package app.deskbridge;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.*;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputType;
import android.view.Gravity;
import android.widget.*;

public class MainActivity extends Activity {
    private EditText id, password;
    private LinearLayout session, share, panel;
    private TextView log, files;
    private EditText message;
    private AlertDialog asking;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Ui.DARK);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        int p = Ui.dp(this, 24);
        page.setPadding(p, p, p, p);
        page.setFocusableInTouchMode(true); // so no text field takes focus, and opens the keyboard, by itself
        scroll.addView(page);
        setContentView(scroll);
        Ui.insets(this, scroll);

        SharedPreferences prefs = getSharedPreferences("app", 0);
        session = new LinearLayout(this);
        session.setOrientation(LinearLayout.VERTICAL);
        page.addView(session);
        page.addView(Ui.text(this, "Control another device", 24, Ui.TEXT, true));
        id = Ui.field(this, "ID or IP address", InputType.TYPE_CLASS_PHONE);
        id.setText(prefs.getString("last", ""));
        password = Ui.field(this, "Password shown on that device", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
        page.addView(id, Ui.row(this, 12));
        page.addView(password, Ui.row(this, 4));
        for (EditText e : new EditText[] {id, password}) {
            android.text.InputFilter[] old = e.getFilters(), all = java.util.Arrays.copyOf(old, old.length + 1);
            System.arraycopy(old, 0, all, 1, old.length);
            all[0] = (s, a, b2, d, x, y) -> { // a pasted "ID and password" fills both fields
                String[] both = Invite.parse(s.subSequence(a, b2));
                if (both == null) return null;
                e.post(() -> fill(both));
                return "";
            };
            e.setFilters(all);
        }
        page.addView(Ui.button(this, "Paste ID and password", false, () -> {
            ClipData c = getSystemService(ClipboardManager.class).getPrimaryClip();
            String[] both = c == null || c.getItemCount() == 0 ? null : Invite.parse(c.getItemAt(0).coerceToText(this));
            if (both == null) Toast.makeText(this, "Copy the message with the ID and password first", Toast.LENGTH_LONG).show(); else fill(both);
        }), Ui.row(this, 12));
        page.addView(Ui.button(this, "Connect", true, this::connect), Ui.row(this, 8));

        page.addView(Ui.text(this, "Share this phone", 24, Ui.TEXT, true), Ui.row(this, 40));
        share = new LinearLayout(this);
        share.setOrientation(LinearLayout.VERTICAL);
        page.addView(share, Ui.row(this, 8));
        buildPanel();
        page.addView(panel, Ui.row(this, 24));

        TextView made = Ui.text(this, "Made by Husnain Ahmad\nhusnainahmad.vercel.app", 14, Ui.DIM, false);
        made.setPadding(0, Ui.dp(this, 40), 0, Ui.dp(this, 8));
        made.setOnClickListener(v -> startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://husnainahmad.vercel.app"))));
        page.addView(made);
    }
    @Override protected void onResume() { super.onResume(); HostService.watcher = this::render; render(); }
    @Override protected void onPause() {
        HostService.watcher = null;
        if (HostService.running != null && HostService.running.asking != null) HostService.running.ask(HostService.running.asking); // left without answering
        super.onPause();
    }
    @Override protected void onDestroy() { if (asking != null) asking.dismiss(); super.onDestroy(); }

    /** Leaving this screen never ends a connection. */
    @Override public void onBackPressed() { if (ViewerActivity.current != null || HostService.running != null) moveTaskToBack(true); else super.onBackPressed(); }

    /** Files, messages and clipboard for the people connected to this phone. Built once, so typing survives updates. */
    private void buildPanel() {
        panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.addView(Ui.button(this, "Send file", false, () -> startActivity(new Intent(this, PickActivity.class))));
        panel.addView(Ui.button(this, "Send clipboard", false, () -> {
            ClipData c = getSystemService(ClipboardManager.class).getPrimaryClip();
            CharSequence t = c == null || c.getItemCount() == 0 ? null : c.getItemAt(0).coerceToText(this);
            boolean empty = t == null || t.length() == 0;
            if (!empty && HostService.running != null) HostService.running.sendClip(t.toString());
            Toast.makeText(this, empty ? "The clipboard is empty" : "Clipboard sent", Toast.LENGTH_SHORT).show();
        }), Ui.row(this, 8));
        files = Ui.text(this, "", 15, Ui.DIM, false);
        panel.addView(files, Ui.row(this, 8));
        log = Ui.text(this, "", 15, Ui.TEXT, false);
        log.setTextIsSelectable(true);
        panel.addView(log, Ui.row(this, 8));
        message = Ui.field(this, "Message", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        panel.addView(message, Ui.row(this, 4));
        panel.addView(Ui.button(this, "Send message", false, () -> {
            String s = message.getText().toString().trim();
            if (s.isEmpty() || HostService.running == null) return;
            HostService.running.say(s);
            message.setText("");
        }), Ui.row(this, 8));
    }
    private void helpControl() {
        share.addView(Ui.text(this, "Let others control this phone", 18, Ui.TEXT, true), Ui.row(this, 24));
        if (Build.VERSION.SDK_INT >= 33) {
            share.addView(Ui.text(this, "Now they can only watch. If Android says \"Restricted setting\", open app info, tap the three dots at the top, then \"Allow restricted settings\". No such option? Install DeskBridge from a PC with a USB cable instead, which Android does not restrict.", 15, Ui.DIM, false), Ui.row(this, 4));
            share.addView(Ui.button(this, "Open app info", false, () -> startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())))), Ui.row(this, 8));
        }
        share.addView(Ui.text(this, "Then turn on \"DeskBridge remote control\" in Accessibility settings.", 15, Ui.DIM, false), Ui.row(this, 8));
        share.addView(Ui.button(this, "Open Accessibility settings", false, () -> startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))), Ui.row(this, 8));
    }

    private void fill(String[] both) { id.setText(both[0]); password.setText(both[1]); id.setError(null); password.setError(null); }
    private void connect() {
        String target = id.getText().toString().replaceAll("\\s", ""), pw = password.getText().toString().trim();
        if (!target.matches("[1-9]\\d{8}|\\d{1,3}(\\.\\d{1,3}){3}(:\\d{1,5})?")) { id.setError("Enter a 9-digit ID or an IP address"); return; }
        if (pw.isEmpty()) { password.setError("Enter the password"); return; }
        getSharedPreferences("app", 0).edit().putString("last", target).apply();
        password.setText("");
        if (ViewerActivity.current != null) ViewerActivity.current.quit(); // one remote screen at a time
        startActivity(new Intent(this, ViewerActivity.class).putExtra("target", target).putExtra("password", pw));
    }

    private void render() {
        ViewerActivity v = ViewerActivity.current;
        session.removeAllViews();
        if (v != null) {
            session.addView(Ui.text(this, (v.live() ? "Connected to " : "Connecting to ") + v.target, 18, Ui.TEXT, true));
            session.addView(Ui.button(this, "Return to " + v.target, true, () -> { if (ViewerActivity.current != null) startActivity(new Intent(this, ViewerActivity.class).addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)); }), Ui.row(this, 12));
            session.addView(Ui.button(this, "Disconnect", false, v::quit), Ui.row(this, 8));
            session.addView(new Space(this), new LinearLayout.LayoutParams(1, Ui.dp(this, 40)));
        }
        share.removeAllViews();
        panel.setVisibility(HostService.running != null && !HostService.running.connected().isEmpty() ? android.view.View.VISIBLE : android.view.View.GONE);
        HostService h = HostService.running;
        if (asking != null && (h == null || h.asking == null)) { asking.dismiss(); asking = null; }
        if (h == null) {
            share.addView(Ui.text(this, "Let someone you trust see, hear and use this phone. You approve each person, and you can stop at any time. For sound, Android asks for audio recording. DeskBridge only sends what the phone plays and never uses the microphone.", 15, Ui.DIM, false));
            share.addView(Ui.button(this, "Start sharing", false, this::startSharing), Ui.row(this, 12));
            if (!ControlService.on()) helpControl();
            return;
        }
        share.addView(Ui.text(this, "ID", 14, Ui.DIM, false));
        share.addView(selectable(h.id.replaceAll("(...)(?=.)", "$1 ")));
        share.addView(Ui.text(this, "One-time password", 14, Ui.DIM, false), Ui.row(this, 8));
        share.addView(selectable(h.password));
        share.addView(Ui.button(this, "Copy ID and password", false, () -> {
            getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("DeskBridge", Invite.make(h.id, h.password)));
            Toast.makeText(this, "Copied. Send it to someone you trust.", Toast.LENGTH_SHORT).show();
        }), Ui.row(this, 8));
        share.addView(Ui.text(this, h.status(), 15, Ui.DIM, false), Ui.row(this, 8));
        for (HostService.Guest g : h.connected()) share.addView(Ui.button(this, "Disconnect " + g.name, false, g::end), Ui.row(this, 8));
        share.addView(Ui.button(this, "Stop sharing", true, h::stopSharing), Ui.row(this, 12));
        if (!ControlService.on()) helpControl();
        files.setText(h.fileStatus);
        log.setText(String.join("\n", h.chat));
        if (h.asking != null && asking == null) {
            asking = new AlertDialog.Builder(this)
                .setTitle("Allow " + h.asking.name + " to connect?")
                .setMessage(ControlService.on() ? "They will see and control this phone." : "They will see this phone's screen.")
                .setPositiveButton("Allow", (d, w) -> h.reply(true))
                .setNegativeButton("Decline", (d, w) -> h.reply(false))
                .setCancelable(false).show();
            // Another app drawing over this one must not be able to trick someone into pressing Allow.
            asking.getButton(AlertDialog.BUTTON_POSITIVE).setFilterTouchesWhenObscured(true);
        }
    }
    private TextView selectable(String s) {
        TextView t = Ui.text(this, s, 30, Ui.TEXT, true);
        t.setTextIsSelectable(true);
        return t;
    }
    private void startSharing() {
        java.util.List<String> need = new java.util.ArrayList<>();
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != 0) need.add("android.permission.POST_NOTIFICATIONS");
        // Android files "share what the phone is playing" under this permission. The microphone stays off.
        if (Build.VERSION.SDK_INT >= 29 && checkSelfPermission("android.permission.RECORD_AUDIO") != 0) need.add("android.permission.RECORD_AUDIO");
        if (need.isEmpty()) askCapture(); else requestPermissions(need.toArray(new String[0]), 1);
    }
    @Override public void onRequestPermissionsResult(int code, String[] p, int[] r) {
        if (r.length == 0) return;
        // Sound is optional. Without notifications there would be no way to approve people from other apps.
        if (Build.VERSION.SDK_INT < 33 || checkSelfPermission("android.permission.POST_NOTIFICATIONS") == 0) askCapture();
        else Toast.makeText(this, "Notifications are needed so you can approve people and stop sharing", Toast.LENGTH_LONG).show();
    }
    private void askCapture() { startActivityForResult(getSystemService(MediaProjectionManager.class).createScreenCaptureIntent(), 2); }
    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code == 2 && result == RESULT_OK) startForegroundService(new Intent(this, HostService.class).putExtra("capture", data));
    }
}
