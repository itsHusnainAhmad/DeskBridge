package app.deskbridge;

import java.util.regex.*;

/** One text that carries both the ID and the password. Same rules as shared/invite.js. */
final class Invite {
    private static final Pattern ID = Pattern.compile("\\bID\\s*[:=]?\\s*([1-9]\\d{2}[ -]?\\d{3}[ -]?\\d{3})(?!\\d)", Pattern.CASE_INSENSITIVE),
        PW = Pattern.compile("\\bpassword\\s*[:=]?\\s*(\\S{8,})", Pattern.CASE_INSENSITIVE),
        BARE = Pattern.compile("^\\s*([1-9]\\d{2}[ -]?\\d{3}[ -]?\\d{3})\\s+([a-z2-9]{8})\\s*$");
    static String make(String id, String password) { return "DeskBridge\nID: " + id.replaceAll("(...)(?=.)", "$1 ") + "\nPassword: " + password; }
    /** The ID and the password, or null when the text does not hold both. */
    static String[] parse(CharSequence text) {
        Matcher id = ID.matcher(text), pw = PW.matcher(text), bare = BARE.matcher(text);
        if (id.find() && pw.find()) return new String[] {id.group(1).replaceAll("\\D", ""), pw.group(1)};
        return bare.find() ? new String[] {bare.group(1).replaceAll("\\D", ""), bare.group(2)} : null;
    }
}
