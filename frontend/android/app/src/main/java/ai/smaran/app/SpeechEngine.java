package ai.smaran.app;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.speech.RecognitionSupport;
import android.speech.RecognitionSupportCallback;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Log;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/** Prefer installed offline recognition; unsupported locales fall back without a download. */
final class SpeechEngine {
    private static final String TAG = "SpeechEngine";
    private static final Set<String> systemLocales=ConcurrentHashMap.newKeySet();
    private static final Set<String> installedOnDeviceLocales=ConcurrentHashMap.newKeySet();
    private static volatile boolean supportChecked;
    static final class Choice {
        final SpeechRecognizer recognizer; final boolean local; final String language;
        Choice(SpeechRecognizer r,boolean l,String lang) { recognizer=r; local=l; language=lang; }
    }
    /**
     * Asking for an offline engine merely because one exists caused error 13 on
     * phones where the requested language had not been downloaded. Query once
     * without recording audio, then use offline recognition only for a known
     * installed locale. Until that query completes, the configured system
     * recognizer is the safe default.
     */
    static void warm(Context context) {
        if (Build.VERSION.SDK_INT < 33 || supportChecked) return;
        synchronized (SpeechEngine.class) {
            if (supportChecked) return;
            supportChecked = true;
        }
        SpeechRecognizer probe = null;
        try {
            if (!SpeechRecognizer.isOnDeviceRecognitionAvailable(context)) return;
            probe = SpeechRecognizer.createOnDeviceSpeechRecognizer(context);
            final SpeechRecognizer recognizer = probe;
            Intent request = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            recognizer.checkRecognitionSupport(request, context.getMainExecutor(), new RecognitionSupportCallback() {
                @Override public void onSupportResult(RecognitionSupport support) {
                    installedOnDeviceLocales.addAll(support.getInstalledOnDeviceLanguages());
                    Log.i(TAG, "Offline recognition languages ready: " + installedOnDeviceLocales.size());
                    recognizer.destroy();
                }
                @Override public void onError(int code) {
                    Log.i(TAG, "Offline recognition support unavailable: " + code);
                    recognizer.destroy();
                }
            });
        } catch (RuntimeException unavailable) {
            if (probe != null) probe.destroy();
        }
    }

    static Choice open(Context context,String language) {
        // Another country's pack of the same language is a last resort for
        // when there is no internet: asked for en-IN, the on-device en-GB pack
        // was taken and Hinglish came back as nonsense (OnePlus, 2026-12-12).
        // Online, the system service listens in the language asked for.
        String effective = chooseInstalledLanguage(language, !online(context));
        if(effective != null && Build.VERSION.SDK_INT>=31 && !systemLocales.contains(effective)) {
            try {
                if(SpeechRecognizer.isOnDeviceRecognitionAvailable(context))
                    return new Choice(SpeechRecognizer.createOnDeviceSpeechRecognizer(context),true,effective);
            } catch(RuntimeException unavailable) { /* configured system service below */ }
        }
        return new Choice(SpeechRecognizer.createSpeechRecognizer(context),false,language);
    }

    static String chooseInstalledLanguage(String requested, boolean anyCountry) {
        for (String installed : installedOnDeviceLocales) {
            if (installed.equalsIgnoreCase(requested)) return installed;
        }
        if (!anyCountry) return null;
        String wantedBase = Locale.forLanguageTag(requested).getLanguage();
        for (String installed : installedOnDeviceLocales) {
            if (!wantedBase.isEmpty() && wantedBase.equalsIgnoreCase(Locale.forLanguageTag(installed).getLanguage())) {
                return installed;
            }
        }
        return null;
    }
    /** Whether the phone has a working internet connection right now. */
    static boolean online(Context context) {
        try {
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            android.net.NetworkCapabilities caps = cm.getNetworkCapabilities(cm.getActiveNetwork());
            return caps != null && caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED);
        } catch (RuntimeException e) {
            return true;
        }
    }

    static boolean retrySystem(Choice choice,int code) {
        if(choice.local && (code==12 || code==13 || code==5)) {
            systemLocales.add(choice.language); return true;
        }
        return false;
    }
}
