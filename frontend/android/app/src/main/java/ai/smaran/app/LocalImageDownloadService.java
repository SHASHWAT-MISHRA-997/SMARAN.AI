package ai.smaran.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/** Foreground service keeping multi-GB offline image model downloads active across app switches. */
public class LocalImageDownloadService extends Service {
    private static final String TAG = "LocalImageDownloadSvc";
    private static final String CHANNEL_ID = "smaran_image_model_downloads";
    private static final int NOTIFICATION_ID = 4109;

    public static final String ACTION_START = "ai.smaran.app.IMAGE_MODEL_DOWNLOAD_START";
    public static final String ACTION_CANCEL = "ai.smaran.app.IMAGE_MODEL_DOWNLOAD_CANCEL";
    public static final String EXTRA_MODEL_ID = "model_id";

    public interface Callback {
        void onProgress(String id, long done, long total);
        void onFinished(String id, boolean ok, String error);
    }

    private static volatile Callback callback;
    private static final ConcurrentHashMap<String, Boolean> activeIds = new ConcurrentHashMap<>();
    private final AtomicInteger pendingCount = new AtomicInteger(0);
    private ExecutorService executor;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;

    public static void setCallback(Callback cb) {
        callback = cb;
    }

    public static void enqueue(Context context, String modelId) {
        if (context == null || modelId == null || modelId.isEmpty()) return;
        activeIds.put(modelId, Boolean.TRUE);
        LocalImageModels.markQueued(modelId);
        Intent intent = new Intent(context, LocalImageDownloadService.class)
            .setAction(ACTION_START)
            .putExtra(EXTRA_MODEL_ID, modelId);
        try {
            ContextCompat.startForegroundService(context, intent);
        } catch (RuntimeException e) {
            Log.w(TAG, "Foreground service refused; starting normally", e);
            try {
                context.startService(intent);
            } catch (RuntimeException ignored) {
                activeIds.remove(modelId);
                LocalImageModels.clearQueued(modelId);
            }
        }
    }

    public static void cancel(Context context, String modelId) {
        LocalImageModels.cancel(modelId);
        activeIds.remove(modelId);
        if (context == null) return;
        try {
            Intent intent = new Intent(context, LocalImageDownloadService.class)
                .setAction(ACTION_CANCEL)
                .putExtra(EXTRA_MODEL_ID, modelId);
            context.startService(intent);
        } catch (RuntimeException ignored) { }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        executor = Executors.newSingleThreadExecutor();
        createChannel();
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "smaran:image-model-dl");
            wakeLock.setReferenceCounted(false);
        }
        WifiManager wm = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
        if (wm != null) {
            int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
            wifiLock = wm.createWifiLock(mode, "smaran:image-model-wifi");
            wifiLock.setReferenceCounted(false);
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelfIfIdle();
            return START_NOT_STICKY;
        }
        String action = intent.getAction();
        String modelId = intent.getStringExtra(EXTRA_MODEL_ID);
        if (ACTION_CANCEL.equals(action)) {
            if (modelId != null && !modelId.isEmpty()) LocalImageModels.cancel(modelId);
            stopSelfIfIdle();
            return START_NOT_STICKY;
        }
        LocalImageModels.Model m = LocalImageModels.byId(getApplicationContext(), modelId == null ? "" : modelId);
        if (m == null) {
            stopSelfIfIdle();
            return START_NOT_STICKY;
        }
        // A redelivered intent after the process was killed skips enqueue(),
        // so mark it again for the panel to show it as downloading.
        activeIds.put(m.id, Boolean.TRUE);
        LocalImageModels.markQueued(m.id);
        promoteForeground("Preparing " + m.name + "\u2026", 0, 0, true, m.id);
        acquireLocks();
        pendingCount.incrementAndGet();
        executor.execute(() -> {
            long[] lastUpdate = new long[] { 0L };
            String error = null;
            try {
                error = LocalImageModels.download(getApplicationContext(), m, p -> {
                    long now = System.currentTimeMillis();
                    if (now - lastUpdate[0] >= 750 || p[0] >= p[1]) {
                        lastUpdate[0] = now;
                        int pct = p[1] > 0 ? (int) Math.min(100, (p[0] * 100L) / p[1]) : 0;
                        String sub = formatMb(p[0]) + " / " + formatMb(p[1]) + " (" + pct + "%)";
                        updateNotification("Downloading " + m.name, sub, pct, 100, false, m.id);
                    }
                    Callback cb = callback;
                    if (cb != null) cb.onProgress(m.id, p[0], p[1]);
                });
            } finally {
                activeIds.remove(m.id);
                Callback cb = callback;
                if (cb != null) cb.onFinished(m.id, error == null, error == null ? "" : error);
                if (pendingCount.decrementAndGet() <= 0) {
                    releaseLocks();
                    stopForegroundCompat();
                    stopSelf();
                }
            }
        });
        // Some phones (OPPO/ColorOS seen 2026-11-24) kill the app process even
        // while this foreground service runs. Redelivering the start intent
        // makes Android restart the download, which resumes from the .part
        // file with an HTTP Range request instead of stopping silently.
        return START_REDELIVER_INTENT;
    }

    private void stopSelfIfIdle() {
        if (pendingCount.get() <= 0 && activeIds.isEmpty()) {
            releaseLocks();
            stopForegroundCompat();
            stopSelf();
        }
    }

    private void promoteForeground(String title, int progress, int max, boolean indeterminate, String modelId) {
        Notification n = buildNotification(title, "Download continues in background", progress, max, indeterminate, modelId);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } else {
                startForeground(NOTIFICATION_ID, n);
            }
        } catch (RuntimeException e) {
            Log.w(TAG, "startForeground failed", e);
        }
    }

    private void updateNotification(String title, String text, int progress, int max, boolean indeterminate, String modelId) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) {
            nm.notify(NOTIFICATION_ID, buildNotification(title, text, progress, max, indeterminate, modelId));
        }
    }

    private Notification buildNotification(String title, String text, int progress, int max, boolean indeterminate, String modelId) {
        Intent open = new Intent(this, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tap = PendingIntent.getActivity(this, 0, open,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Intent cancel = new Intent(this, LocalImageDownloadService.class)
            .setAction(ACTION_CANCEL)
            .putExtra(EXTRA_MODEL_ID, modelId);
        PendingIntent cancelPi = PendingIntent.getService(this, 3, cancel,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(title)
            .setContentText(text)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentIntent(tap)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setProgress(max, progress, indeterminate)
            .addAction(0, "Pause", cancelPi)
            .build();
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null && nm.getNotificationChannel(CHANNEL_ID) == null) {
                NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID, "Image model downloads", NotificationManager.IMPORTANCE_LOW);
                ch.setDescription("Keeps offline image model downloads active across apps.");
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
        }
    }

    private void acquireLocks() {
        try { if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire(4 * 60 * 60 * 1000L); } catch (Exception ignored) { }
        try { if (wifiLock != null && !wifiLock.isHeld()) wifiLock.acquire(); } catch (Exception ignored) { }
    }

    private void releaseLocks() {
        try { if (wakeLock != null && wakeLock.isHeld()) wakeLock.release(); } catch (Exception ignored) { }
        try { if (wifiLock != null && wifiLock.isHeld()) wifiLock.release(); } catch (Exception ignored) { }
    }

    private void stopForegroundCompat() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
    }

    private static String formatMb(long bytes) {
        if (bytes >= 1_000_000_000L) return String.format(java.util.Locale.US, "%.2f GB", bytes / 1e9);
        return (bytes / 1_000_000L) + " MB";
    }

    @Override
    public void onDestroy() {
        releaseLocks();
        if (executor != null) executor.shutdownNow();
        super.onDestroy();
    }
}
