package app.deskbridge;

import android.app.Activity;
import android.content.*;
import android.net.Uri;
import android.os.Bundle;
import java.util.*;

/** Picks files over whatever app is open and sends them to everyone watching this phone. */
public class PickActivity extends Activity {
    @Override protected void onCreate(Bundle b) { super.onCreate(b); if (b == null) startActivityForResult(chooser(), 1); }
    static Intent chooser() { return new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true); }
    static List<Uri> picked(Intent data) {
        List<Uri> list = new ArrayList<>();
        ClipData c = data.getClipData();
        if (c == null) list.add(data.getData()); else for (int i = 0; i < c.getItemCount(); i++) list.add(c.getItemAt(i).getUri());
        return list;
    }
    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (result == RESULT_OK && data != null && HostService.running != null) {
            List<Uri> list = picked(data);
            // Keep read access after this screen closes. HostService gives it back when sharing stops.
            for (Uri u : list) try { getContentResolver().takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (SecurityException ignored) {}
            HostService.running.sendFiles(list);
        }
        finish();
    }
}
