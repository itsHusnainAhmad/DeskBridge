package app.deskbridge;

import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import java.io.*;
import java.nio.ByteBuffer;
import java.util.concurrent.*;
import org.json.JSONObject;
import org.webrtc.DataChannel;

/** File transfer matching public/link.js. Received files go to Downloads/DeskBridge. */
final class FileLink {
    private final Context app;
    private final DataChannel dc;
    private final Rtc.Text status;
    private final ExecutorService in = Executors.newSingleThreadExecutor(), out = Executors.newSingleThreadExecutor();
    private volatile boolean closed;
    private OutputStream file;
    private Uri uri;
    private String name;
    private long size, got;

    FileLink(Context c, DataChannel dc, Rtc.Text status) {
        app = c.getApplicationContext();
        this.dc = dc;
        this.status = s -> Rtc.MAIN.post(() -> status.accept(s));
        dc.registerObserver(new DataChannel.Observer() {
            @Override public void onBufferedAmountChange(long l) {}
            @Override public void onStateChange() {}
            @Override public void onMessage(DataChannel.Buffer b) {
                byte[] data = new byte[b.data.remaining()];
                b.data.get(data);
                boolean binary = b.binary;
                try { in.execute(() -> receive(data, binary)); } catch (RejectedExecutionException ignored) {}
            }
        });
    }
    private void receive(byte[] data, boolean binary) {
        try {
            if (binary) {
                if (file == null) return;
                if (got + data.length > size) throw new IOException("File is larger than announced");
                file.write(data);
                long before = got * 20 / Math.max(1, size);
                got += data.length;
                if (got * 20 / Math.max(1, size) != before) status.accept("Receiving " + name + ": " + got * 100 / size + "%");
                return;
            }
            JSONObject m = new JSONObject(new String(data, "UTF-8"));
            switch (m.optString("t")) {
                case "start":
                    drop();
                    name = safe(m.getString("name"));
                    size = m.getLong("size");
                    got = 0;
                    create();
                    break;
                case "end":
                    if (file == null) return;
                    if (got != size) throw new IOException("File arrived incomplete");
                    file.close();
                    file = null;
                    if (Build.VERSION.SDK_INT >= 29) {
                        ContentValues v = new ContentValues();
                        v.put(MediaStore.MediaColumns.IS_PENDING, 0);
                        app.getContentResolver().update(uri, v, null, null);
                    }
                    status.accept("Saved " + name + " in Downloads/DeskBridge");
                    break;
                case "failed": status.accept("The other side could not save the file: " + m.optString("error"));
            }
        } catch (Exception e) {
            drop();
            status.accept("File not received: " + e.getMessage());
            if (!closed) Rtc.send(dc, Rtc.json("t", "failed", "error", String.valueOf(e.getMessage())));
        }
    }
    private static String safe(String n) {
        n = n.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
        while (n.startsWith(".")) n = n.substring(1);
        return n.isEmpty() ? "file" : n.substring(Math.max(0, n.length() - 150));
    }
    private void create() throws IOException {
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/DeskBridge");
            v.put(MediaStore.MediaColumns.IS_PENDING, 1);
            uri = app.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (uri == null) throw new IOException("Could not create the file");
            file = new BufferedOutputStream(app.getContentResolver().openOutputStream(uri));
        } else {
            File f = new File(app.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), System.currentTimeMillis() + "-" + name);
            uri = Uri.fromFile(f);
            file = new BufferedOutputStream(new FileOutputStream(f));
        }
    }
    private void drop() {
        if (file == null) return;
        try { file.close(); } catch (IOException ignored) {}
        file = null;
        if ("file".equals(uri.getScheme())) new File(uri.getPath()).delete(); else app.getContentResolver().delete(uri, null, null);
    }
    void send(Uri u) {
        out.execute(() -> {
            String n = "file";
            try {
                long len = -1;
                try (Cursor c = app.getContentResolver().query(u, null, null, null, null)) {
                    if (c != null && c.moveToFirst()) {
                        n = c.getString(c.getColumnIndexOrThrow(OpenableColumns.DISPLAY_NAME));
                        int i = c.getColumnIndex(OpenableColumns.SIZE);
                        if (i >= 0 && !c.isNull(i)) len = c.getLong(i);
                    }
                }
                if (len < 0) throw new IOException("its size is unknown");
                Rtc.send(dc, Rtc.json("t", "start", "name", n, "size", len));
                byte[] buf = new byte[64 * 1024];
                long sent = 0;
                try (InputStream s = app.getContentResolver().openInputStream(u)) {
                    for (int r; (r = s.read(buf)) > 0; ) {
                        while (!closed && dc.bufferedAmount() > 4 * 1024 * 1024) Thread.sleep(10);
                        if (closed || !dc.send(new DataChannel.Buffer(ByteBuffer.wrap(buf.clone(), 0, r), true))) throw new IOException("disconnected");
                        long before = sent * 20 / Math.max(1, len);
                        sent += r;
                        if (sent * 20 / Math.max(1, len) != before) status.accept("Sending " + n + ": " + Math.min(100, sent * 100 / len) + "%");
                    }
                }
                Rtc.send(dc, Rtc.json("t", "end"));
                status.accept("Sent " + n);
            } catch (Exception e) { status.accept(n + " was not sent: " + e.getMessage()); }
        });
    }
    void close() { if (closed) return; closed = true; in.execute(this::drop); in.shutdown(); out.shutdownNow(); }
}
