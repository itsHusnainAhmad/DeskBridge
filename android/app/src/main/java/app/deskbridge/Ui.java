package app.deskbridge;

import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.content.res.ColorStateList;
import android.graphics.Insets;
import android.os.Build;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.widget.*;

final class Ui {
    static final int DARK = 0xFF1A110C, PANEL = 0xFF2C1F17, ORANGE = 0xFFFF6A00, TEXT = 0xFFFAF7F4, DIM = 0xFFDCCDC2;

    /** Brings the app back exactly as it was left. */
    static android.app.PendingIntent openApp(Context c) { return android.app.PendingIntent.getActivity(c, 0, c.getPackageManager().getLaunchIntentForPackage(c.getPackageName()), android.app.PendingIntent.FLAG_IMMUTABLE); }
    static int dp(Context c, float v) { return Math.round(v * c.getResources().getDisplayMetrics().density); }
    static TextView text(Context c, String s, float size, int color, boolean bold) {
        TextView t = new TextView(c);
        t.setText(s);
        t.setTextSize(size);
        t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }
    static Button button(Context c, String s, boolean primary, Runnable click) {
        Button b = new Button(c);
        b.setText(s);
        b.setAllCaps(false);
        b.setTextSize(15);
        b.setTextColor(primary ? DARK : TEXT);
        b.setStateListAnimator(null);
        GradientDrawable g = new GradientDrawable();
        g.setCornerRadius(dp(c, 8));
        g.setColor(primary ? ORANGE : PANEL);
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x55FFFFFF), g, null));
        b.setPadding(dp(c, 14), 0, dp(c, 14), 0);
        b.setMinWidth(dp(c, 48));
        b.setMinimumWidth(dp(c, 48));
        b.setOnClickListener(v -> click.run());
        return b;
    }
    static EditText field(Context c, String hint, int type) {
        EditText e = new EditText(c);
        e.setHint(hint);
        e.setInputType(type);
        e.setSingleLine();
        e.setTextColor(TEXT);
        e.setHintTextColor(0xFFA8968A);
        return e;
    }
    static LinearLayout.LayoutParams row(Context c, int top) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = dp(c, top);
        return p;
    }
    /** Keeps content clear of system bars, the camera cutout and the keyboard. */
    static void insets(Activity a, View root) {
        a.getWindow().setStatusBarColor(DARK);
        a.getWindow().setNavigationBarColor(DARK);
        if (Build.VERSION.SDK_INT < 30) { root.setFitsSystemWindows(true); return; }
        a.getWindow().setDecorFitsSystemWindows(false);
        root.setOnApplyWindowInsetsListener((v, w) -> {
            Insets i = w.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        });
    }
}
