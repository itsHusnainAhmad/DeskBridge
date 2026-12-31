package app.deskbridge;

import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/** Same password proof as shared/auth.js in the desktop app. */
final class Auth {
    private static final Pattern FP = Pattern.compile("^a=fingerprint:(\\S+) (\\S+)", Pattern.MULTILINE | Pattern.CASE_INSENSITIVE);

    static String derive(String password, String salt) throws Exception {
        Mac mac = mac(password.getBytes(StandardCharsets.UTF_8));
        mac.update(salt.getBytes(StandardCharsets.UTF_8));
        byte[] u = mac.doFinal(new byte[] {0, 0, 0, 1}), out = u.clone();
        for (int i = 1; i < 20000; i++) {
            u = mac.doFinal(u);
            for (int j = 0; j < 32; j++) out[j] ^= u[j];
        }
        return hex(out);
    }
    static String viewerProof(String key, String nonce, String offer) throws Exception {
        return sign(key, "viewer|" + nonce + "|" + fingerprint(offer));
    }
    static String hostProof(String key, String nonce, String offer, String answer) throws Exception {
        return sign(key, "host|" + nonce + "|" + fingerprint(offer) + "|" + fingerprint(answer));
    }
    private static String sign(String key, String text) throws Exception {
        byte[] k = new byte[key.length() / 2];
        for (int i = 0; i < k.length; i++) k[i] = (byte) Integer.parseInt(key.substring(i * 2, i * 2 + 2), 16);
        return hex(mac(k).doFinal(text.getBytes(StandardCharsets.UTF_8)));
    }
    private static String fingerprint(String sdp) {
        TreeSet<String> all = new TreeSet<>();
        Matcher m = FP.matcher(sdp);
        while (m.find()) all.add((m.group(1) + " " + m.group(2)).toLowerCase(Locale.ROOT));
        if (all.isEmpty()) throw new IllegalArgumentException("SDP has no fingerprint");
        return String.join(",", all);
    }
    private static Mac mac(byte[] key) throws Exception {
        Mac m = Mac.getInstance("HmacSHA256");
        m.init(new SecretKeySpec(key, "HmacSHA256"));
        return m;
    }
    static String hex(byte[] b) {
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format("%02x", x));
        return s.toString();
    }
}
