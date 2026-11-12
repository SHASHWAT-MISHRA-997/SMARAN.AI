package ai.smaran.app;

import android.content.Context;
import android.content.Intent;
import android.app.Instrumentation;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.Assert.*;

/** Owner-authorized Calculator-only component test; never runs on original app. */
@RunWith(AndroidJUnit4.class)
public class CalculatorScreenTest {
    @Test public void calculatorWindowCanBeCapturedAfterExplicitTestConsent() throws Exception {
        Instrumentation test=InstrumentationRegistry.getInstrumentation();
        // The test runner must preserve the owner's already-enabled service.
        // UiAutomation otherwise suppresses Accessibility while testing.
        assertNotNull(test.getUiAutomation(android.app.UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES));
        Context app=test.getTargetContext();
        assertEquals("ai.smaran.app.review",app.getPackageName());
        android.app.Activity foreground=test.startActivitySync(new Intent(app,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        test.waitForIdleSync();
        boolean testVision=Boolean.parseBoolean(InstrumentationRegistry.getArguments().getString("testVision","false"));
        if(testVision) {
            // Use the normal app voice-opening event. Runtime provider keys
            // stay inside the app and are never extracted or printed.
            Thread.sleep(4000);
            test.runOnMainSync(() -> ((MainActivity)foreground).getBridge().getWebView().evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('smaran:toggle-voice'));",null));
            for(int i=0;i<60 && VoiceAI.key.isEmpty();i++) Thread.sleep(250);
            assertFalse("Select a provider in the demo before the vision test",VoiceAI.key.isEmpty());
        }
        Intent launch=app.getPackageManager().getLaunchIntentForPackage("com.oneplus.calculator");
        assertNotNull("Calculator missing",launch);
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        test.runOnMainSync(() -> foreground.startActivity(launch));
        ScreenAccess.Scene scene=null;
        android.os.Bundle progress=new android.os.Bundle();
        progress.putString("stream","Waiting for the already approved demo Accessibility service to reconnect.\n");
        test.sendStatus(0,progress);
        for(int i=0;i<400;i++) {
            AtomicReference<ScreenAccess.Scene> current=new AtomicReference<>();
            test.runOnMainSync(() -> current.set(ScreenAccess.current()));
            if(current.get()!=null && current.get().pkg.equals("com.oneplus.calculator")) { scene=current.get(); break; }
            Thread.sleep(250);
        }
        assertNotNull("Approved Calculator window unavailable; service connected=" + SmaranAccessibility.enabled() + "; display=" + VoiceAI.displayId,scene);
        assertEquals("com.oneplus.calculator",scene.pkg);
        assertFalse("Calculator is a protected screen",ScreenAccess.sensitive(scene));
        // This dedicated test is the owner's explicit Calculator-only capture
        // approval. It captures in memory, does not save or transmit the image.
        final ScreenAccess.Scene approved=scene;
        CountDownLatch captured=new CountDownLatch(1);
        AtomicReference<String> bytes=new AtomicReference<>();
        test.runOnMainSync(() -> ScreenAccess.capture(approved,image -> { bytes.set(image); captured.countDown(); }));
        assertTrue("Capture callback timed out",captured.await(8,TimeUnit.SECONDS));
        assertNotNull("Capture refused or failed",bytes.get());
        assertTrue("Capture returned empty image",bytes.get().length()>1024);
        bytes.set(null);
        if(testVision) {
            // Android rate-limits Accessibility screenshots. A real consent
            // prompt takes time; this test must not fire two captures at once.
            Thread.sleep(1200);
            CountDownLatch asked=new CountDownLatch(1);
            AtomicReference<PhoneAssistant.Reply> consent=new AtomicReference<>();
            test.runOnMainSync(() -> {
                PhoneAssistant.clear();
                PhoneAssistant.process(app,"Describe my screen",true,value -> { consent.set(value); asked.countDown(); });
            });
            assertTrue("No screen consent prompt",asked.await(5,TimeUnit.SECONDS));
            assertTrue("Screen request did not ask permission",consent.get().awaiting);
            assertTrue("Wrong screen in consent prompt",consent.get().spoken.contains("com.oneplus.calculator"));
            CountDownLatch answered=new CountDownLatch(1);
            AtomicReference<String> answer=new AtomicReference<>();
            // The owner explicitly approved sharing only Calculator for this
            // test. Use the production per-request approval/capture pipeline.
            test.runOnMainSync(() -> PhoneAssistant.process(app,"Yes",true,value -> { answer.set(value.spoken); answered.countDown(); }));
            assertTrue("Provider screen reply timed out",answered.await(65,TimeUnit.SECONDS));
            System.out.println("CALCULATOR_VISION_REPLY: "+answer.get());
            android.os.Bundle result=new android.os.Bundle();
            result.putString("stream","Calculator vision reply: "+answer.get()+"\n");
            test.sendStatus(0,result);
            assertTrue("Provider did not identify Calculator: "+answer.get(),answer.get().toLowerCase(java.util.Locale.ROOT).contains("calculator"));
        }
    }
}
