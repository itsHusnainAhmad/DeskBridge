package app.deskbridge;

import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import org.json.JSONObject;

/** Finds a PC by its ID on the same Wi-Fi, like src/discovery.js. Blocking; call off the main thread. */
final class Lan {
    static String find(String id) {
        try (DatagramSocket s = new DatagramSocket()) {
            s.setBroadcast(true);
            byte[] q = Rtc.json("app", "deskbridge", "find", id).toString().getBytes(StandardCharsets.UTF_8);
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback()) continue;
                for (InterfaceAddress a : n.getInterfaceAddresses())
                    if (a.getBroadcast() != null) try { s.send(new DatagramPacket(q, q.length, a.getBroadcast(), 47801)); } catch (Exception ignored) {}
            }
            long end = System.currentTimeMillis() + 1200;
            byte[] buf = new byte[512];
            for (long left; (left = end - System.currentTimeMillis()) > 0; ) {
                s.setSoTimeout((int) left);
                DatagramPacket p = new DatagramPacket(buf, buf.length);
                s.receive(p);
                try {
                    JSONObject m = new JSONObject(new String(buf, 0, p.getLength(), StandardCharsets.UTF_8));
                    if (id.equals(m.optString("id"))) return "ws://" + p.getAddress().getHostAddress() + ":" + m.getInt("port") + "/ws";
                } catch (org.json.JSONException ignored) {}
            }
        } catch (Exception ignored) {}
        return null;
    }
}
