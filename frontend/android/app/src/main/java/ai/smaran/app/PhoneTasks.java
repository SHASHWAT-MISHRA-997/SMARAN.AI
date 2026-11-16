package ai.smaran.app;

import android.accessibilityservice.AccessibilityService;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.ContactsContract;
import android.view.accessibility.AccessibilityNodeInfo;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Doing things on the phone that were asked for in words: a WhatsApp message,
 * a UPI payment, a few steps in the app in front.
 *
 * THE LAST STEP IS ALWAYS THE PERSON'S
 *
 * A message is written into WhatsApp and the chat is opened - Send is pressed
 * by the person. A payment is filled into their UPI app - the PIN is entered by
 * the person, and the UPI app asks for it every time. Nothing here can press a
 * control that sends, pays, deletes, installs or grants a permission, whatever
 * a model asks for: those labels are refused before anything is touched.
 *
 * Contacts are read only when a name is looked up, with the READ_CONTACTS
 * permission the person grants, and only the matches are returned. Nothing is
 * stored or sent anywhere from here.
 */
final class PhoneTasks {
    private PhoneTasks() { }

    // ── contacts ────────────────────────────────────────────────────────────

    /** Up to eight people whose name contains `name`, each with their numbers. */
    static JSObject findContacts(Context context, String name) {
        JSObject out = new JSObject();
        JSArray people = new JSArray();
        String wanted = name == null ? "" : name.trim();
        if (wanted.isEmpty()) return out.put("people", people);
        Map<String, JSObject> byPerson = new LinkedHashMap<>();
        ContentResolver resolver = context.getContentResolver();
        String[] columns = {
            ContactsContract.CommonDataKinds.Phone.CONTACT_ID,
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER,
        };
        try (Cursor cursor = resolver.query(ContactsContract.CommonDataKinds.Phone.CONTENT_URI, columns,
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " LIKE ?",
                new String[] {"%" + wanted + "%"},
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC")) {
            while (cursor != null && cursor.moveToNext() && byPerson.size() <= 8) {
                String id = cursor.getString(0);
                String display = cursor.getString(1);
                String number = cursor.getString(2);
                if (display == null || number == null) continue;
                JSObject person = byPerson.get(id);
                if (person == null) {
                    person = new JSObject().put("name", display).put("numbers", new JSArray());
                    byPerson.put(id, person);
                }
                JSArray numbers = (JSArray) person.opt("numbers");
                String digits = number.replaceAll("[^0-9+]", "");
                boolean seen = false;
                for (int i = 0; numbers != null && i < numbers.length(); i++) {
                    if (digits.equals(numbers.optString(i))) seen = true;
                }
                if (!seen && numbers != null) numbers.put(digits);
            }
        } catch (RuntimeException failure) {
            return out.put("people", people).put("error", "contacts-unreadable");
        }
        int kept = 0;
        for (JSObject person : byPerson.values()) {
            if (kept++ >= 8) break;
            people.put(person);
        }
        return out.put("people", people);
    }

    // ── WhatsApp ────────────────────────────────────────────────────────────

    /** Digits with the country code; an Indian 10-digit number gets 91. */
    static String internationalDigits(String number) {
        String digits = number == null ? "" : number.replaceAll("[^0-9]", "");
        if (digits.startsWith("00")) digits = digits.substring(2);
        if (digits.length() == 11 && digits.startsWith("0")) digits = digits.substring(1);
        if (digits.length() == 10) digits = "91" + digits;
        return digits;
    }

    /** Open the chat with the message typed in. Never sends. */
    static JSObject openWhatsAppDraft(Context context, String number, String text) {
        String digits = internationalDigits(number);
        if (digits.length() < 11 || digits.length() > 15) {
            return new JSObject().put("opened", false).put("reason", "bad-number");
        }
        Uri uri = Uri.parse("https://api.whatsapp.com/send?phone=" + digits
            + "&text=" + Uri.encode(text == null ? "" : text));
        for (String pkg : new String[] {"com.whatsapp", "com.whatsapp.w4b", null}) {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (pkg != null) intent.setPackage(pkg);
            try {
                context.startActivity(intent);
                return new JSObject().put("opened", true).put("app", pkg == null ? "browser" : pkg);
            } catch (RuntimeException notThere) {
                // next one
            }
        }
        return new JSObject().put("opened", false).put("reason", "no-whatsapp");
    }

    // ── UPI ─────────────────────────────────────────────────────────────────

    private static final Pattern UPI_ID = Pattern.compile("^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{1,63}$");

    static boolean validUpiId(String vpa) {
        return vpa != null && UPI_ID.matcher(vpa.trim()).matches();
    }

    /**
     * The person's UPI app, with payee and amount filled in. They choose the
     * app, check the details and enter their PIN; nothing is paid from here.
     */
    static JSObject openUpiPayment(Context context, String vpa, String name, String amount, String note) {
        if (!validUpiId(vpa)) return new JSObject().put("opened", false).put("reason", "bad-upi-id");
        double value;
        try {
            value = Double.parseDouble(amount == null ? "" : amount.trim());
        } catch (NumberFormatException bad) {
            return new JSObject().put("opened", false).put("reason", "bad-amount");
        }
        if (!(value > 0) || value > 100000) return new JSObject().put("opened", false).put("reason", "bad-amount");
        Uri uri = new Uri.Builder().scheme("upi").authority("pay")
            .appendQueryParameter("pa", vpa.trim())
            .appendQueryParameter("pn", name == null || name.trim().isEmpty() ? vpa.trim() : name.trim())
            .appendQueryParameter("am", String.format(Locale.ROOT, "%.2f", value))
            .appendQueryParameter("cu", "INR")
            .appendQueryParameter("tn", note == null || note.trim().isEmpty() ? "Payment" : note.trim())
            .build();
        Intent pay = new Intent(Intent.ACTION_VIEW, uri);
        if (pay.resolveActivity(context.getPackageManager()) == null) {
            return new JSObject().put("opened", false).put("reason", "no-upi-app");
        }
        Intent chooser = Intent.createChooser(pay, "Pay with").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            context.startActivity(chooser);
            return new JSObject().put("opened", true);
        } catch (RuntimeException failure) {
            return new JSObject().put("opened", false).put("reason", "no-upi-app");
        }
    }

    // ── the app in front, one step at a time ────────────────────────────────

    /** What can be seen and used in the app in front, numbered for one step. */
    static JSObject readScreen() {
        ScreenAccess.Scene scene = ScreenAccess.current();
        if (scene == null) {
            return new JSObject().put("available", false)
                .put("reason", SmaranAccessibility.enabled() ? "no-app" : "not-enabled");
        }
        if (ScreenAccess.sensitive(scene)) {
            return new JSObject().put("available", false).put("reason", "sensitive").put("app", scene.pkg);
        }
        JSArray items = new JSArray();
        List<AccessibilityNodeInfo> nodes = ScreenAccess.nodes(scene);
        for (int i = 0; i < nodes.size() && items.length() < 140; i++) {
            AccessibilityNodeInfo node = nodes.get(i);
            if (!node.isVisibleToUser()) continue;
            String text = node.getText() == null ? "" : node.getText().toString().trim();
            String desc = node.getContentDescription() == null ? "" : node.getContentDescription().toString().trim();
            boolean click = node.isClickable(), edit = node.isEditable(), scroll = node.isScrollable();
            if (text.isEmpty() && desc.isEmpty() && !edit && !scroll) continue;
            JSObject item = new JSObject().put("i", i);
            if (!text.isEmpty()) item.put("text", text.length() > 120 ? text.substring(0, 120) : text);
            if (!desc.isEmpty() && !desc.equals(text)) item.put("desc", desc.length() > 80 ? desc.substring(0, 80) : desc);
            if (click) item.put("click", true);
            if (edit) item.put("edit", true);
            if (scroll) item.put("scroll", true);
            items.put(item);
        }
        return new JSObject().put("available", true).put("app", scene.pkg)
            .put("fingerprint", scene.fingerprint).put("items", items);
    }

    /**
     * One step on the screen that was read: tap, type, scroll, back or home.
     * Refused if the screen changed since it was read, if it shows a password,
     * or if the control would send, pay, delete, install or grant something.
     */
    static JSObject screenStep(String action, int index, String text, int fingerprint) {
        SmaranAccessibility service = SmaranAccessibility.instance();
        if (service == null) return fail("Phone actions are off. Turn on SMARAN.AI in Accessibility settings.");
        if ("back".equals(action) || "home".equals(action)) {
            boolean done = service.performGlobalAction("back".equals(action)
                ? AccessibilityService.GLOBAL_ACTION_BACK : AccessibilityService.GLOBAL_ACTION_HOME);
            return new JSObject().put("ok", done).put("said", done ? "Went " + action + "." : "Android refused that.");
        }
        ScreenAccess.Scene scene = ScreenAccess.current();
        if (scene == null || scene.fingerprint != fingerprint) {
            return fail("The screen changed before the step. Nothing was pressed.");
        }
        if (ScreenAccess.sensitive(scene)) return fail("This screen shows a password or security code. I will not touch it.");
        List<AccessibilityNodeInfo> nodes = ScreenAccess.nodes(scene);
        if ("scroll".equals(action)) {
            AccessibilityNodeInfo target = index >= 0 && index < nodes.size() && nodes.get(index).isScrollable()
                ? nodes.get(index) : null;
            for (int i = 0; target == null && i < nodes.size(); i++) {
                if (nodes.get(i).isScrollable() && nodes.get(i).isVisibleToUser()) target = nodes.get(i);
            }
            if (target == null) return fail("There is nothing to scroll here.");
            boolean done = target.performAction("up".equalsIgnoreCase(text)
                ? AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD : AccessibilityNodeInfo.ACTION_SCROLL_FORWARD);
            return new JSObject().put("ok", done).put("said", done ? "Scrolled." : "It would not scroll.");
        }
        if (index < 0 || index >= nodes.size()) return fail("That item is not on the screen any more.");
        AccessibilityNodeInfo node = nodes.get(index);
        String label = (String.valueOf(node.getText()) + " " + String.valueOf(node.getContentDescription())).trim();
        if ("type".equals(action)) {
            if (!node.isEditable() || node.isPassword()) return fail("That is not a text box I may type into.");
            Bundle args = new Bundle();
            args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text == null ? "" : text);
            boolean done = node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
            return new JSObject().put("ok", done).put("said", done ? "Typed it (not sent)." : "The app did not take the text.");
        }
        if (!"tap".equals(action)) return fail("Unknown step.");
        if (PhoneRequest.blockedLabel(label)) {
            return fail("\"" + label + "\" would send, pay, delete or change permissions - that is yours to press.");
        }
        AccessibilityNodeInfo target = node;
        for (int up = 0; up < 4 && target != null && !target.isClickable(); up++) target = target.getParent();
        if (target == null || !target.isEnabled()) return fail("That cannot be pressed.");
        String targetLabel = (String.valueOf(target.getText()) + " " + String.valueOf(target.getContentDescription())).trim();
        if (PhoneRequest.blockedLabel(targetLabel)) {
            return fail("That button would send, pay, delete or change permissions - that is yours to press.");
        }
        boolean done = target.performAction(AccessibilityNodeInfo.ACTION_CLICK);
        return new JSObject().put("ok", done).put("said", done ? "Pressed \"" + label + "\"." : "The app did not let me press it.");
    }

    private static JSObject fail(String why) {
        return new JSObject().put("ok", false).put("said", why);
    }
}
