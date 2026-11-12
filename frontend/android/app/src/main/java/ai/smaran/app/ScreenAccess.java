package ai.smaran.app;

import android.accessibilityservice.AccessibilityService;
import android.graphics.Bitmap;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

/** Only the explicitly selected display and visible app. No screen history or disk captures. */
final class ScreenAccess {
    static final class Scene {
        final int window; final String pkg; final AccessibilityNodeInfo root; final int fingerprint;
        Scene(int w, String p, AccessibilityNodeInfo r) { window=w; pkg=p; root=r; fingerprint=signature(r); }
    }
    private static int signature(AccessibilityNodeInfo root) {
        java.util.ArrayDeque<AccessibilityNodeInfo> queue=new java.util.ArrayDeque<>(); queue.add(root);
        int value=1, count=0;
        while(!queue.isEmpty() && count++<2000) {
            AccessibilityNodeInfo node=queue.remove();
            if(node.isVisibleToUser()) value=31*value+java.util.Objects.hash(String.valueOf(node.getText()),String.valueOf(node.getContentDescription()),node.getViewIdResourceName());
            for(int i=0;i<node.getChildCount();i++) { AccessibilityNodeInfo child=node.getChild(i); if(child!=null) queue.add(child); }
        }
        return value;
    }
    static Scene current() {
        SmaranAccessibility service = SmaranAccessibility.instance();
        if (service == null || Build.VERSION.SDK_INT < 30) return null;
        List<AccessibilityWindowInfo> windows = service.getWindowsOnAllDisplays().get(VoiceAI.displayId);
        if (windows == null) return null;
        for (AccessibilityWindowInfo window : windows) {
            if (window.getType() != AccessibilityWindowInfo.TYPE_APPLICATION || !(window.isActive() || window.isFocused()) || window.isInPictureInPictureMode()) continue;
            AccessibilityNodeInfo root = window.getRoot();
            if (root == null || root.getPackageName() == null) continue;
            String pkg = root.getPackageName().toString();
            if (pkg.equals(service.getPackageName()) || pkg.contains("permissioncontroller") || pkg.contains("systemui") || pkg.contains("settings") || pkg.contains("authenticator")) continue;
            return new Scene(window.getId(),pkg,root);
        }
        return null;
    }
    static List<AccessibilityNodeInfo> nodes(Scene scene) {
        ArrayList<AccessibilityNodeInfo> nodes = new ArrayList<>();
        if (scene == null) return nodes;
        nodes.add(scene.root);
        for (int i=0;i<nodes.size() && nodes.size()<2000;i++) {
            AccessibilityNodeInfo parent = nodes.get(i);
            for (int c=0;c<parent.getChildCount();c++) { AccessibilityNodeInfo child=parent.getChild(c); if(child!=null) nodes.add(child); }
        }
        return nodes;
    }
    static boolean sensitive(Scene scene) {
        for (AccessibilityNodeInfo node : nodes(scene)) {
            if (!node.isVisibleToUser()) continue;
            String text = (String.valueOf(node.getText()) + " " + String.valueOf(node.getContentDescription())).toLowerCase(java.util.Locale.ROOT);
            if (node.isPassword() || text.matches("(?s).*(password|passcode|api.?key|one.time.password|verification code|credit card|cvv|otp|sign in with google|choose an account).*$")) return true;
        }
        return false;
    }
    static boolean same(Scene expected) {
        Scene now = current();
        return now != null && expected != null && now.window == expected.window && now.pkg.equals(expected.pkg) && now.fingerprint==expected.fingerprint && !sensitive(now);
    }
    static void capture(Scene expected, Consumer<String> done) {
        SmaranAccessibility service = SmaranAccessibility.instance();
        if (service == null || Build.VERSION.SDK_INT < 34 || !same(expected)) { done.accept(null); return; }
        service.takeScreenshotOfWindow(expected.window, service.getMainExecutor(), new AccessibilityService.TakeScreenshotCallback() {
            @Override public void onSuccess(AccessibilityService.ScreenshotResult result) {
                try (android.hardware.HardwareBuffer buffer = result.getHardwareBuffer()) {
                    if (!same(expected)) { done.accept(null); return; }
                    Bitmap hardware = Bitmap.wrapHardwareBuffer(buffer, result.getColorSpace());
                    if (hardware == null) { done.accept(null); return; }
                    Bitmap copy = hardware.copy(Bitmap.Config.ARGB_8888, false); hardware.recycle();
                    float scale = Math.min(1f,1280f/Math.max(copy.getWidth(),copy.getHeight()));
                    Bitmap image = Bitmap.createScaledBitmap(copy, Math.max(1,Math.round(copy.getWidth()*scale)), Math.max(1,Math.round(copy.getHeight()*scale)), true);
                    ByteArrayOutputStream bytes = new ByteArrayOutputStream(); image.compress(Bitmap.CompressFormat.JPEG,70,bytes);
                    String jpeg = Base64.encodeToString(bytes.toByteArray(),Base64.NO_WRAP);
                    if (image != copy) image.recycle(); copy.recycle(); done.accept(jpeg);
                } catch (Exception failure) { done.accept(null); }
            }
            @Override public void onFailure(int error) { done.accept(null); }
        });
    }
    static String act(Scene expected, String action, String value) {
        if (!same(expected)) return "The app or screen changed. Please ask again; nothing was changed.";
        Scene scene = current();
        List<AccessibilityNodeInfo> targets = new ArrayList<>();
        for (AccessibilityNodeInfo node : nodes(scene)) {
            if (!node.isVisibleToUser() || !node.isEnabled()) continue;
            if (action.equals("type")) { if (node.isEditable() && !node.isPassword()) targets.add(node); }
            else if (action.equals("scroll")) { if (node.isScrollable()) targets.add(node); }
            else {
                String text=String.valueOf(node.getText()).trim(), label=String.valueOf(node.getContentDescription()).trim();
                if (text.equalsIgnoreCase(value) || label.equalsIgnoreCase(value)) {
                    AccessibilityNodeInfo target=node;
                    for (int up=0;up<3 && target!=null && !target.isClickable();up++) target=target.getParent();
                    if(target!=null && target.isClickable() && targets.stream().noneMatch(target::equals)) targets.add(target);
                }
            }
        }
        if (targets.size()!=1) return "I cannot identify exactly one visible target. Please say the exact label or choose the field yourself.";
        AccessibilityNodeInfo target=targets.get(0);
        if (!same(expected)) return "The screen changed. Nothing was changed.";
        boolean worked;
        if (action.equals("type")) {
            Bundle args=new Bundle(); args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,value);
            worked=target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,args);
        } else if (action.equals("scroll")) worked=target.performAction(value.equals("up")?AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD:AccessibilityNodeInfo.ACTION_SCROLL_FORWARD);
        else worked=target.performAction(AccessibilityNodeInfo.ACTION_CLICK);
        return worked ? (action.equals("type") ? "The draft is typed. It has not been sent. Review it, then separately ask to send." : "Done.") : "The app did not allow that action. Nothing else was tried.";
    }
}
