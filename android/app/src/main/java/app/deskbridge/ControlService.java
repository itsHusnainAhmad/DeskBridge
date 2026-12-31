package app.deskbridge;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.graphics.Path;
import android.graphics.Point;
import android.os.Build;
import android.os.Bundle;
import android.view.Display;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import org.json.JSONObject;

/** Taps, swipes and types on this phone for people the owner allowed. Only HostService calls it. */
public class ControlService extends AccessibilityService {
    private static ControlService me;
    private static final Map<String, String> CHARS = new HashMap<>();
    static {
        for (char c = 'A'; c <= 'Z'; c++) CHARS.put("Key" + c, "" + Character.toLowerCase(c) + c);
        String up = ")!@#$%^&*(";
        for (int i = 0; i < 10; i++) { CHARS.put("Digit" + i, "" + i + up.charAt(i)); CHARS.put("Numpad" + i, "" + i + i); }
        String[] rest = {"Space", "  ", "Minus", "-_", "Equal", "=+", "BracketLeft", "[{", "BracketRight", "]}", "Semicolon", ";:", "Quote", "'\"", "Backquote", "`~",
            "Backslash", "\\|", "Comma", ",<", "Period", ".>", "Slash", "/?", "NumpadAdd", "++", "NumpadSubtract", "--", "NumpadMultiply", "**", "NumpadDivide", "//", "NumpadDecimal", ".."};
        for (int i = 0; i < rest.length; i += 2) CHARS.put(rest[i], rest[i + 1]);
    }
    private Finger finger, wheel; // finger is the newest touch, which receives moves
    private Finger active; // the one on the screen now; Android allows one gesture at a time
    private final java.util.ArrayDeque<Finger> queue = new java.util.ArrayDeque<>();
    private final Runnable endWheel = () -> { if (wheel != null) wheel.up(); };
    private float x, y;
    private boolean caps;
    private final Set<String> held = new HashSet<>();

    static boolean on() { return me != null; }
    static void handle(JSONObject m) { if (me != null) me.run(m); }
    @Override protected void onServiceConnected() { me = this; HostService.controlChanged(); }
    @Override public boolean onUnbind(android.content.Intent i) { me = null; HostService.controlChanged(); return super.onUnbind(i); }
    @Override public void onDestroy() { me = null; super.onDestroy(); }
    @Override public void onAccessibilityEvent(AccessibilityEvent e) {}
    @Override public void onInterrupt() {}

    @SuppressWarnings("deprecation")
    static Point screen(android.content.Context c) {
        Point p = new Point();
        Display d = c.getSystemService(android.hardware.display.DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY);
        d.getRealSize(p);
        return p;
    }
    private void point(JSONObject m) {
        Point s = screen(this);
        x = (float) Math.max(0, Math.min(s.x - 1, m.optDouble("x", 0) * s.x));
        y = (float) Math.max(0, Math.min(s.y - 1, m.optDouble("y", 0) * s.y));
    }
    private void run(JSONObject m) {
        switch (m.optString("t")) {
            case "mv": point(m); if (finger != null && finger != wheel) finger.move(x, y); break;
            case "btn":
                point(m);
                boolean down = m.optBoolean("d");
                if (m.optInt("b") == 2) { if (!down) performGlobalAction(GLOBAL_ACTION_BACK); }
                else if (m.optInt("b") == 1) { if (!down) performGlobalAction(GLOBAL_ACTION_HOME); }
                else if (down) { finger = new Finger(x, y); finger.start(); }
                else if (finger != null) { finger.move(x, y); finger.up(); }
                break;
            case "wh": wheel(m.optDouble("dy", 0)); break;
            case "text": insert(m.optString("s")); break;
            case "key": key(m.optString("c"), m.optBoolean("d")); break;
            case "up": if (finger != null) finger.up(); held.clear();
        }
    }
    /**
     * One finger that follows the remote pointer live. Each short stroke continues the last one,
     * so the phone sees a single touch that moves while the button is still held.
     */
    private final class Finger {
        private GestureDescription.StrokeDescription last;
        private float atX, atY, toX, toY;
        private boolean lift, dead, resting;

        Finger(float x, float y) { atX = toX = x; atY = toY = y; }
        Finger start() {
            if (active == null) { active = this; step(); } else { active.up(); queue.add(this); }
            return this;
        }
        void move(float x, float y) { toX = x; toY = y; wake(); }
        void up() { lift = true; wake(); }
        private void wake() { if (resting) { resting = false; step(); } }
        private void step() {
            if (dead) return;
            // Android cancels a continued stroke that has nothing new in it, so a still finger just stays down.
            if (last != null && !lift && toX == atX && toY == atY) { resting = true; return; }
            Path p = new Path();
            p.moveTo(atX, atY);
            if (toX != atX || toY != atY) p.lineTo(toX, toY);
            boolean end = lift;
            last = last == null ? new GestureDescription.StrokeDescription(p, 0, 20, !end) : last.continueStroke(p, 0, 20, !end);
            atX = toX;
            atY = toY;
            boolean sent = dispatchGesture(new GestureDescription.Builder().addStroke(last).build(), new GestureResultCallback() {
                @Override public void onCompleted(GestureDescription g) { if (end) finished(); else step(); }
                @Override public void onCancelled(GestureDescription g) { finished(); } // the owner touched the screen
            }, null);
            if (!sent) finished();
        }
        private void finished() {
            dead = true;
            if (finger == this) finger = null;
            if (wheel == this) wheel = null;
            if (active != this) return;
            active = queue.poll();
            if (active != null) active.step();
        }
    }
    /** The wheel drags a finger along the page and lifts it once scrolling pauses. */
    private void wheel(double dy) {
        if (finger != null && finger != wheel) return;
        float h = screen(this).y;
        if (wheel == null || wheel.lift) {
            if (finger != null) return; // the last one is still lifting
            finger = wheel = new Finger(x, Math.max(h * .15f, Math.min(h * .85f, y)));
            wheel.start();
            if (wheel == null) return;
        }
        float next = wheel.toY - (float) dy;
        wheel.move(wheel.toX, Math.max(h * .06f, Math.min(h * .94f, next)));
        Rtc.MAIN.removeCallbacks(endWheel);
        if (next < h * .06f || next > h * .94f) endWheel.run(); else Rtc.MAIN.postDelayed(endWheel, 140);
    }
    private void key(String code, boolean down) {
        if (!down) { held.remove(code); return; }
        held.add(code);
        switch (code) {
            case "Escape": performGlobalAction(GLOBAL_ACTION_BACK); return;
            case "MetaLeft": case "Home": performGlobalAction(GLOBAL_ACTION_HOME); return;
            case "CapsLock": caps = !caps; return;
            case "AppSwitch": performGlobalAction(GLOBAL_ACTION_RECENTS); return;
            case "Backspace": edit("", 1); return;
            case "Enter": case "NumpadEnter": enter(); return;
        }
        if (held.contains("ControlLeft") || held.contains("ControlRight")) {
            AccessibilityNodeInfo n = field();
            if (n != null && code.equals("KeyV")) n.performAction(AccessibilityNodeInfo.ACTION_PASTE);
            if (n != null && code.equals("KeyC")) n.performAction(AccessibilityNodeInfo.ACTION_COPY);
            return;
        }
        String c = CHARS.get(code);
        if (c == null) return;
        boolean shift = held.contains("ShiftLeft") || held.contains("ShiftRight");
        if (caps && code.startsWith("Key")) shift = !shift;
        insert(c.substring(shift ? 1 : 0, shift ? 2 : 1));
    }
    private AccessibilityNodeInfo field() {
        AccessibilityNodeInfo n = findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        return n != null && n.isEditable() ? n : null;
    }
    private void insert(String s) { if (!s.isEmpty()) edit(s, 0); }
    private void edit(String add, int remove) {
        AccessibilityNodeInfo n = field();
        // Password fields only expose dots, so editing them this way would corrupt them.
        if (n == null || n.isPassword()) return;
        n.refresh();
        String old = n.getText() == null || n.isShowingHintText() ? "" : n.getText().toString();
        int a = n.getTextSelectionStart(), b = n.getTextSelectionEnd();
        if (a < 0 || b < 0 || a > old.length() || b > old.length()) a = b = old.length();
        int from = Math.min(a, b), to = Math.max(a, b);
        if (from == to) from = from > 0 && remove > 0 ? old.offsetByCodePoints(from, -1) : from;
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, old.substring(0, from) + add + old.substring(to));
        if (!n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) return;
        Bundle sel = new Bundle();
        sel.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, from + add.length());
        sel.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, from + add.length());
        n.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, sel);
    }
    private void enter() {
        AccessibilityNodeInfo n = field();
        if (n == null) return;
        if (n.isMultiLine() || Build.VERSION.SDK_INT < 30) insert("\n");
        else n.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.getId());
    }
}
