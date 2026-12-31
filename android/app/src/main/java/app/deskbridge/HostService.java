package app.deskbridge;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.content.res.Configuration;
import android.graphics.Point;
import android.media.projection.MediaProjection;
import android.os.Build;
import android.os.IBinder;
import android.os.SystemClock;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.*;
import okhttp3.*;
import org.json.JSONObject;
import org.webrtc.*;

/** Shares this phone's screen while its notification is showing. Mirrors src/gate.js and src/main.js. */
public class HostService extends Service {
    static HostService running;
    static Runnable watcher;
    String id, password;
    Guest asking;
    final List<String> chat = new ArrayList<>();
    String fileStatus = "";
    private String key, token, relay = "Connecting to the internet";
    private WebSocket ws;
    private boolean stopped;
    private long retry = 1000;
    private ScreenCapturerAndroid capturer;
    private SurfaceTextureHelper helper;
    private VideoSource source;
    private VideoTrack track;
    private AudioSource audioSource;
    private AudioTrack audio; // null when this phone may not share its sound
    private final Map<String, Guest> guests = new LinkedHashMap<>();
    private final ArrayDeque<Long> wrong = new ArrayDeque<>();
    private final SecureRandom random = new SecureRandom();

    @Override public IBinder onBind(Intent i) { return null; }
    static void controlChanged() { Rtc.MAIN.post(() -> { if (running != null) { for (Guest g : running.guests.values()) g.info(); running.changed(); } }); }

    @Override public int onStartCommand(Intent i, int flags, int startId) {
        String action = i == null ? null : i.getAction();
        if ("stop".equals(action)) { stopSharing(); return START_NOT_STICKY; }
        if ("allow".equals(action) || "deny".equals(action)) { if (asking != null && asking.sid.equals(i.getStringExtra("sid"))) reply("allow".equals(action)); return START_NOT_STICKY; }
        Intent capture = i == null ? null : i.getParcelableExtra("capture");
        if (capture == null || running != null) { if (running == null) stopSelf(); return START_NOT_STICKY; }
        running = this;
        SharedPreferences p = getSharedPreferences("host", 0);
        id = p.getString("id", null);
        token = p.getString("token", null);
        if (id == null) {
            byte[] t = new byte[24];
            random.nextBytes(t);
            p.edit().putString("id", id = String.valueOf(100000000 + random.nextInt(900000000))).putString("token", token = Auth.hex(t)).apply();
        }
        String abc = "abcdefghjkmnpqrstuvwxyz23456789";
        StringBuilder pw = new StringBuilder();
        for (int n = 0; n < 8; n++) pw.append(abc.charAt(random.nextInt(abc.length())));
        password = pw.toString();

        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel("share", "Screen sharing", NotificationManager.IMPORTANCE_LOW));
        nm.createNotificationChannel(new NotificationChannel("ask", "Connection requests", NotificationManager.IMPORTANCE_HIGH));
        if (Build.VERSION.SDK_INT >= 29) startForeground(1, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION); else startForeground(1, notification());

        PeerConnectionFactory f = Rtc.factory(this);
        capturer = new ScreenCapturerAndroid(capture, new MediaProjection.Callback() { @Override public void onStop() { Rtc.MAIN.post(HostService.this::stopSharing); } });
        helper = SurfaceTextureHelper.create("capture", Rtc.egl().getEglBaseContext());
        source = f.createVideoSource(true);
        capturer.initialize(helper, this, source.getCapturerObserver());
        Point s = size();
        capturer.startCapture(s.x, s.y, 30);
        track = f.createVideoTrack("screen", source);
        if (checkSelfPermission("android.permission.RECORD_AUDIO") == 0 && Sound.SHARED.start(capturer.getMediaProjection())) {
            MediaConstraints plain = new MediaConstraints(); // voice filters would spoil music
            for (String k : new String[] {"googEchoCancellation", "googAutoGainControl", "googNoiseSuppression", "googHighpassFilter"}) plain.mandatory.add(new MediaConstraints.KeyValuePair(k, "false"));
            audioSource = f.createAudioSource(plain);
            audio = f.createAudioTrack("sound", audioSource);
        }
        String salt = id, secret = password;
        new Thread(() -> {
            try { String k = Auth.derive(secret, salt); Rtc.MAIN.post(() -> { key = k; connect(); }); }
            catch (Exception e) { Rtc.MAIN.post(this::stopSharing); }
        }).start();
        changed();
        return START_NOT_STICKY;
    }
    private Point size() {
        Point s = ControlService.screen(this);
        double k = Math.min(1, 1600.0 / Math.max(s.x, s.y));
        return new Point((int) (s.x * k) / 16 * 16, (int) (s.y * k) / 16 * 16);
    }
    @Override public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        if (capturer == null) return;
        Point s = size();
        capturer.changeCaptureFormat(s.x, s.y, 30);
        for (Guest g : guests.values()) g.info();
    }
    void stopSharing() {
        if (stopped) return;
        stopped = true;
        for (UriPermission u : getContentResolver().getPersistedUriPermissions()) getContentResolver().releasePersistableUriPermission(u.getUri(), Intent.FLAG_GRANT_READ_URI_PERMISSION);
        getSystemService(NotificationManager.class).cancel(3);
        for (Guest g : new ArrayList<>(guests.values())) g.end();
        if (ws != null) ws.close(1000, null);
        if (capturer != null) {
            capturer.stopCapture();
            capturer.dispose();
            // Guests release their connections in posted tasks; free the shared track after those.
            Sound.SHARED.stop();
            Rtc.MAIN.post(() -> { track.dispose(); source.dispose(); helper.dispose(); if (audio != null) { audio.dispose(); audioSource.dispose(); } });
        }
        ControlService.handle(Rtc.json("t", "up"));
        getSystemService(NotificationManager.class).cancel(2);
        running = null;
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
        if (watcher != null) watcher.run();
    }
    @Override public void onDestroy() { if (running == this) stopSharing(); super.onDestroy(); }

    /* ---------- relay ---------- */
    private void connect() {
        if (stopped) return;
        ws = Rtc.HTTP.newWebSocket(new Request.Builder().url(Rtc.RELAY + "/host?id=" + id).build(), new WebSocketListener() {
            @Override public void onOpen(WebSocket s, Response r) { s.send(Rtc.json("t", "register", "id", id, "token", token).toString()); }
            @Override public void onMessage(WebSocket s, String text) {
                Rtc.MAIN.post(() -> { if (s == ws && !stopped) try { onRelay(new JSONObject(text)); } catch (org.json.JSONException ignored) {} });
            }
            @Override public void onClosing(WebSocket s, int c, String r) { s.close(1000, null); lost(s); }
            @Override public void onFailure(WebSocket s, Throwable t, Response r) { lost(s); }
        });
    }
    private void lost(WebSocket s) {
        Rtc.MAIN.post(() -> {
            if (s != ws || stopped) return;
            ws = null;
            for (Guest g : new ArrayList<>(guests.values())) if (!g.live) g.end();
            relay = "No internet connection. Trying again.";
            changed();
            Rtc.MAIN.postDelayed(this::connect, retry);
            retry = Math.min(30000, retry * 2);
        });
    }
    private void onRelay(JSONObject m) {
        String sid = m.optString("sid");
        Guest g = guests.get(sid);
        switch (m.optString("t")) {
            case "registered": retry = 1000; relay = null; changed(); break;
            case "error":
                // The ID belongs to someone else, so take a new one next time.
                getSharedPreferences("host", 0).edit().clear().apply();
                relay = "This ID could not be registered. Stop and start sharing again.";
                ws = null;
                changed();
                break;
            case "open": if (guests.size() < 8) { g = new Guest(sid); guests.put(sid, g); Guest fresh = g; Rtc.MAIN.postDelayed(() -> { if (!fresh.used) fresh.end(); }, 20000); g.signal(Rtc.json("t", "challenge", "nonce", g.nonce, "salt", id)); } break;
            case "msg": if (g != null) g.onSignal(m.optJSONObject("d")); break;
            case "close": if (g != null && !g.live) g.end();
        }
    }
    void reply(boolean yes) {
        Guest g = asking;
        if (g == null) return;
        asking = null;
        getSystemService(NotificationManager.class).cancel(2);
        if (yes) g.accept(); else g.refuse("The other person declined");
        changed();
    }

    /* ---------- one connected person ---------- */
    final class Guest {
        final String sid, nonce;
        String name = "Unknown device";
        boolean live;
        private boolean used;
        private String offer;
        private Rtc.Peer peer;
        private DataChannel ctl;
        private FileLink files;
        private RtpSender video;

        Guest(String sid) { this.sid = sid; byte[] n = new byte[16]; random.nextBytes(n); nonce = Auth.hex(n); }
        void signal(JSONObject d) { if (ws != null) ws.send(Rtc.json("t", "msg", "sid", sid, "d", d).toString()); }
        void refuse(String why) { signal(Rtc.json("t", "error", "error", why)); end(); }

        void onSignal(JSONObject m) {
            if (m == null || used || !"offer".equals(m.optString("t"))) return;
            used = true;
            long now = SystemClock.elapsedRealtime();
            while (!wrong.isEmpty() && now - wrong.peek() > 60000) wrong.poll();
            if (wrong.size() >= 5) { refuse("Too many wrong passwords. Wait one minute."); return; }
            offer = m.optString("sdp");
            boolean ok;
            try { ok = MessageDigest.isEqual(Auth.viewerProof(key, nonce, offer).getBytes(), m.optString("proof").getBytes()); } catch (Exception e) { ok = false; }
            if (!ok) { wrong.add(now); refuse("Wrong password"); return; }
            if (asking != null) { refuse("Someone else is asking to connect. Try again."); return; }
            name = m.optString("name", name);
            if (name.length() > 60) name = name.substring(0, 60);
            signal(Rtc.json("t", "waiting"));
            asking = this;
            if (watcher == null) ask(this); // otherwise the open app asks
            changed();
            Rtc.MAIN.postDelayed(() -> { if (asking == this) reply(false); }, 45000);
        }
        void accept() {
            peer = new Rtc.Peer(HostService.this) {
                @Override void failed(String why) { end(); }
                @Override public void onDataChannel(DataChannel d) {
                    String label = d.label();
                    if (label.equals("file")) { files = new FileLink(HostService.this, d, HostService.this::fileStatus); return; }
                    if (label.equals("ctl")) ctl = d;
                    Rtc.listen(d, Guest.this::onControl, null, label.equals("ctl") ? Guest.this::end : null);
                }
            };
            peer.pc.setRemoteDescription(peer, new SessionDescription(SessionDescription.Type.OFFER, offer));
            video = peer.pc.addTrack(track, Collections.singletonList("screen"));
            if (audio != null) peer.pc.addTrack(audio, Collections.singletonList("screen"));
            peer.pc.setBitrate(null, 4000000, null); // start sharp instead of building up from very little
            peer.describe(false, sdp -> {
                try { signal(Rtc.json("t", "answer", "sdp", sdp, "proof", Auth.hostProof(key, nonce, offer, sdp))); } catch (Exception e) { end(); }
            });
            Rtc.MAIN.postDelayed(() -> { if (!live) end(); }, 30000);
        }
        void onControl(JSONObject m) {
            if (!guests.containsKey(sid)) return;
            switch (m.optString("t")) {
                case "ready": live = true; tune(true); info(); changed(); break;
                case "quality": tune(!"smooth".equals(m.optString("mode"))); break;
                case "clip": getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("DeskBridge", m.optString("s"))); break;
                case "chat": heard(name, m.optString("s")); break;
                default: ControlService.handle(m);
            }
        }
        private void tune(boolean sharp) {
            RtpParameters p = video.getParameters();
            if (p == null || p.encodings.isEmpty()) return;
            p.degradationPreference = sharp ? RtpParameters.DegradationPreference.BALANCED : RtpParameters.DegradationPreference.MAINTAIN_FRAMERATE;
            for (RtpParameters.Encoding e : p.encodings) { e.maxBitrateBps = sharp ? 10000000 : 4000000; e.maxFramerate = 30; e.scaleResolutionDownBy = sharp ? 1.0 : 1.5; }
            video.setParameters(p);
        }
        void info() {
            if (!live || ctl == null) return;
            Point s = ControlService.screen(HostService.this);
            JSONObject display = Rtc.json("id", 0, "label", "Phone screen", "width", s.x, "height", s.y, "primary", true, "virtual", false);
            Rtc.send(ctl, Rtc.json("t", "info", "platform", "android", "name", Build.MODEL, "current", 0, "displays", new org.json.JSONArray().put(display),
                "perms", Rtc.json("control", ControlService.on(), "clipboard", true, "files", true, "audio", audio != null)));
        }
        void end() {
            if (guests.remove(sid) == null) return;
            if (asking == this) { asking = null; getSystemService(NotificationManager.class).cancel(2); }
            if (ws != null) ws.send(Rtc.json("t", "close", "sid", sid).toString());
            if (files != null) files.close();
            if (peer != null) peer.close();
            ctl = null;
            ControlService.handle(Rtc.json("t", "up"));
            if (!stopped) changed();
        }
    }

    /* ---------- what the owner can do for the people connected ---------- */
    List<Guest> connected() { List<Guest> l = new ArrayList<>(); for (Guest g : guests.values()) if (g.live) l.add(g); return l; }
    void say(String s) { for (Guest g : connected()) Rtc.send(g.ctl, Rtc.json("t", "chat", "s", s)); note("You: " + s); }
    void sendClip(String s) { for (Guest g : connected()) Rtc.send(g.ctl, Rtc.json("t", "clip", "s", s)); }
    void sendFiles(List<android.net.Uri> list) { for (Guest g : connected()) if (g.files != null) for (android.net.Uri u : list) g.files.send(u); }
    private void note(String line) { chat.add(line); if (chat.size() > 50) chat.remove(0); if (watcher != null) watcher.run(); }
    private void heard(String who, String s) {
        if (s.length() > 4000) s = s.substring(0, 4000);
        note(who + ": " + s);
        if (watcher == null) getSystemService(NotificationManager.class).notify(3, new Notification.Builder(this, "ask").setSmallIcon(R.drawable.screens).setColor(Ui.ORANGE)
            .setContentTitle(who).setContentText(s).setContentIntent(open()).setAutoCancel(true).build());
    }
    private void fileStatus(String s) {
        fileStatus = s;
        if (watcher != null) watcher.run(); else if (!s.endsWith("%")) toast(s);
    }

    /* ---------- notifications ---------- */
    String status() {
        if (relay != null) return relay;
        StringBuilder s = new StringBuilder();
        for (Guest g : guests.values()) if (g.live) s.append(s.length() == 0 ? "Connected: " : ", ").append(g.name);
        return s.length() == 0 ? "Ready. Nobody is connected." : s.toString();
    }
    private void toast(String s) { android.widget.Toast.makeText(this, s, android.widget.Toast.LENGTH_LONG).show(); }
    private void changed() {
        if (stopped) return;
        getSystemService(NotificationManager.class).notify(1, notification());
        if (watcher != null) watcher.run();
    }
    private PendingIntent act(String action, String sid, int code) {
        return PendingIntent.getService(this, code, new Intent(this, HostService.class).setAction(action).putExtra("sid", sid), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
    private PendingIntent open() { return Ui.openApp(this); }
    private Notification notification() {
        Notification.Builder n = new Notification.Builder(this, "share").setSmallIcon(R.drawable.screens).setColor(Ui.ORANGE).setContentTitle("Sharing this phone").setContentText(status())
            .setContentIntent(open()).setOngoing(true);
        if (!connected().isEmpty()) n.addAction(new Notification.Action.Builder(null, "Send file", PendingIntent.getActivity(this, 4, new Intent(this, PickActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE)).build());
        return n.addAction(new Notification.Action.Builder(null, "Stop sharing", act("stop", "", 1)).build()).build();
    }
    void ask(Guest g) {
        getSystemService(NotificationManager.class).notify(2, new Notification.Builder(this, "ask").setSmallIcon(R.drawable.screens).setColor(Ui.ORANGE)
            .setContentTitle("Allow " + g.name + " to connect?").setContentText(ControlService.on() ? "They will see and control this phone." : "They will see this phone's screen.")
            .setContentIntent(open()).setTimeoutAfter(45000)
            .addAction(new Notification.Action.Builder(null, "Decline", act("deny", g.sid, 2)).build())
            .addAction(new Notification.Action.Builder(null, "Allow", act("allow", g.sid, 3)).build()).build());
    }
}
