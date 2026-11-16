package ai.smaran.app;
import java.util.Locale;
import java.util.regex.*;
/** Human commands only; model output is never passed to this parser. */
final class PhoneRequest {
    final String action,value;
    PhoneRequest(String a,String v) { action=a; value=v; }
    static boolean yes(String s) { return s.trim().toLowerCase(Locale.ROOT).matches("(?:yes|yes please|confirm|haan|ha|han|हाँ|हां|जी हाँ|kar do|karo)[.!।]?"); }
    static boolean no(String s) { return s.trim().toLowerCase(Locale.ROOT).matches("(?:no|cancel|stop|nahi|nahin|mat karo|नहीं|रद्द)[.!।]?"); }
    static PhoneRequest parse(String s) {
        String text=s.trim();
        String lower=text.toLowerCase(Locale.ROOT);
        if (lower.matches("(?s).*(can you see my screen|see my screen|what.?s on my screen|describe (?:my |the )?screen|screen (?:dikhta|dikh raha|dekho|dekh)|स्क्रीन.*(?:देख|दिख)).*")) return new PhoneRequest("screen",text);
        Matcher m=Pattern.compile("(?is)^(?:tap|click|open chat with|open message from|खोलो|क्लिक)\\s+[\"“](.+?)[\"”]\\s*$").matcher(text);
        if(m.matches()) return new PhoneRequest("tap",m.group(1));
        m=Pattern.compile("(?is)^(?:type|write|टाइप करो|लिखो)\\s+[\"“](.{1,2000})[\"”]\\s*$").matcher(text);
        if(m.matches()) return new PhoneRequest("type",m.group(1));
        m=Pattern.compile("(?is)^(?:tap|click|open chat with|open message from)\s+(.{1,60})$").matcher(text);
        if(m.matches() && !m.group(1).matches("(?is)(?:this|that|this person|that person|it|him|her|on|a|an|the|me)\\b.*")) return new PhoneRequest("tap",m.group(1));
        // Unquoted, only a short "type <words>" that is not a request. "Write a
        // Python function to ..." was taken as "type this into the screen", so
        // every coding question on the phone vanished into "I cannot see
        // another app" (2026-11-17). "write" now needs quotes.
        m=Pattern.compile("(?is)^type\\s+(.{1,80})$").matcher(text);
        if(m.matches() && !m.group(1).matches("(?is)(?:a|an|me|some|the|my|your|this|that|out|up)\\b.*")) return new PhoneRequest("type",m.group(1));
        if(lower.matches("scroll (?:up|down)")) return new PhoneRequest("scroll",lower.endsWith("up")?"up":"down");
        if(lower.matches("send (?:this |the )?(?:message|draft)|send it|भेजो")) return new PhoneRequest("send","Send");
        return null;
    }
    static boolean blockedLabel(String s) {
        return s.toLowerCase(Locale.ROOT).matches("(?s).*(send|pay|purchase|buy|delete|remove|install|allow|grant|password|sign.?in|log.?in|checkout|transfer|subscribe|भेज|भुगतान|डिलीट).*");
    }
}
