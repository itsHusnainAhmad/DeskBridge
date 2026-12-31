package app.deskbridge;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/** Keeps the connection to another device alive while this app is in the background. */
public class KeepService extends Service {
    static void start(Context c, String name) {
        try { c.startService(new Intent(c, KeepService.class).putExtra("name", name)); } catch (IllegalStateException ignored) {} // not in front any more
    }
    static void stop(Context c) { c.stopService(new Intent(c, KeepService.class)); }

    @Override public IBinder onBind(Intent i) { return null; }
    @Override public int onStartCommand(Intent i, int flags, int startId) {
        ViewerActivity v = ViewerActivity.current;
        if (i != null && "end".equals(i.getAction()) && v != null) v.quit();
        if (i == null || i.getAction() != null || v == null) { stopSelf(); return START_NOT_STICKY; }
        getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel("connected", "Connected to another device", NotificationManager.IMPORTANCE_LOW));
        Notification n = new Notification.Builder(this, "connected").setSmallIcon(R.drawable.screens).setColor(Ui.ORANGE)
            .setContentTitle("Connected to " + i.getStringExtra("name")).setContentText("Stays connected until you disconnect.").setOngoing(true)
            .setContentIntent(Ui.openApp(this))
            .addAction(new Notification.Action.Builder(null, "Disconnect", PendingIntent.getService(this, 5, new Intent(this, KeepService.class).setAction("end"), PendingIntent.FLAG_IMMUTABLE)).build()).build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(4, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE); else startForeground(4, n);
        return START_NOT_STICKY;
    }
}
