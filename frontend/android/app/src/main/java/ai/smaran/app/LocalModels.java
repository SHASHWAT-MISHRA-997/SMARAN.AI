package ai.smaran.app;

import android.content.Context;
import android.os.StatFs;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Consumer;

/**
 * The models that run on the phone, and their files.
 *
 * Only models that really fit a phone and are recent (all from Hugging Face's
 * litert-community, Apache/open licences, no sign-in needed). Kimi, GLM and
 * MiniMax have nothing that fits a phone; Meta's only phone build is Llama
 * 3.2 (2024), so it is not offered as "latest".
 *
 * A download resumes where it stopped (HTTP Range) - these are 2-3.5 GB on a
 * phone that may lose Wi-Fi - and is written as .part, renamed only when
 * complete, so a half file is never loaded.
 */
final class LocalModels {
    private LocalModels() { }

    static final class Model {
        final String id, name, maker, strengths, file, url;
        final long bytes;
        final boolean vision;

        Model(String id, String name, String maker, String strengths, String repo, String file, long bytes, boolean vision) {
            this.id = id; this.name = name; this.maker = maker; this.strengths = strengths;
            this.file = file; this.bytes = bytes; this.vision = vision;
            this.url = "https://huggingface.co/litert-community/" + repo + "/resolve/main/" + file;
        }
    }

    static final Model[] CATALOG = {
        new Model("gemma-4-e4b", "Gemma 4 E4B", "Google", "All-rounder: text, images and audio; 32k context",
            "gemma-4-E4B-it-litert-lm", "gemma-4-E4B-it.litertlm", 3_660_000_000L, true),
        new Model("gemma-4-e2b", "Gemma 4 E2B", "Google", "Lighter and faster: text, images and audio; for phones with less memory",
            "gemma-4-E2B-it-litert-lm", "gemma-4-E2B-it.litertlm", 2_588_147_712L, true),
        new Model("qwen-3.5-4b", "Qwen 3.5 4B", "Alibaba", "Reasoning, code, Hindi and many languages",
            "Qwen3.5-4B", "Qwen3.5-4B_mixed_int4.litertlm", 2_760_000_000L, false),
        new Model("ministral-3-3b", "Ministral 3 3B", "Mistral AI", "Fast, sharp writing and answers",
            "Ministral-3-3B-Instruct-2512", "Ministral-3-3B-Instruct-2512_q4_block32_ekv4096.litertlm", 2_340_000_000L, false),
        new Model("lfm2.5-vl-3b", "LFM2.5-VL 3B", "Liquid AI", "Understands photos and screenshots",
            "LFM2.5-VL-3B", "LFM2.5-VL-3B_int4.litertlm", 2_350_000_000L, true),
    };

    static Model byId(String id) {
        for (Model m : CATALOG) if (m.id.equals(id)) return m;
        return null;
    }

    static File dir(Context context) {
        File d = new File(context.getFilesDir(), "models");
        d.mkdirs();
        return d;
    }

    static File extDir(Context context) {
        File ext = context.getExternalFilesDir("models");
        if (ext != null) ext.mkdirs();
        return ext;
    }

    static File fileOf(Context context, Model m) {
        File internal = new File(dir(context), m.file);
        if (internal.isFile()) return internal;
        File ext = extDir(context);
        if (ext != null) {
            File extFile = new File(ext, m.file);
            if (extFile.isFile()) return extFile;
        }
        return internal;
    }

    private static final ConcurrentHashMap<String, long[]> progress = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, Boolean> queued = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, Boolean> cancelled = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, String> lastErrors = new ConcurrentHashMap<>();

    static void markQueued(String id) {
        if (id == null) return;
        queued.put(id, Boolean.TRUE);
        lastErrors.remove(id);
    }

    static void clearQueued(String id) {
        if (id != null) queued.remove(id);
    }

    static JSObject list(Context context) {
        JSArray items = new JSArray();
        for (Model m : CATALOG) {
            File f = fileOf(context, m);
            File part = new File(f.getPath() + ".part");
            long[] p = progress.get(m.id);
            boolean isDownloading = p != null || queued.containsKey(m.id);
            long partialBytes = (!f.isFile() && part.isFile()) ? part.length() : 0L;
            items.put(new JSObject().put("id", m.id).put("name", m.name).put("maker", m.maker)
                .put("strengths", m.strengths).put("bytes", m.bytes).put("vision", m.vision)
                .put("downloaded", f.isFile())
                .put("downloading", isDownloading)
                .put("partialBytes", partialBytes)
                .put("error", lastErrors.getOrDefault(m.id, ""))
                .put("done", p != null ? p[0] : partialBytes)
                .put("total", p != null ? p[1] : m.bytes));
        }
        StatFs fs = new StatFs(context.getFilesDir().getPath());
        return new JSObject().put("models", items).put("freeBytes", fs.getAvailableBytes())
            .put("loaded", LocalLlm.loadedBackend());
    }

    /** Download (or resume). `onProgress` gets done/total; returns the error, or null. */
    static String download(Context context, Model m, Consumer<long[]> onProgress) {
        File done = fileOf(context, m);
        if (done.isFile()) {
            queued.remove(m.id);
            lastErrors.remove(m.id);
            return null;
        }
        File part = new File(done.getPath() + ".part");
        if (!SpeechEngine.online(context)) {
            queued.remove(m.id);
            String msg = "No internet connection. Downloading needs the internet once - it continues by itself when you are back online.";
            lastErrors.put(m.id, msg);
            return msg;
        }
        StatFs fs = new StatFs(context.getFilesDir().getPath());
        if (fs.getAvailableBytes() < m.bytes - part.length() + 300_000_000L) {
            queued.remove(m.id);
            String msg = "Not enough free space on the phone for " + m.name + ".";
            lastErrors.put(m.id, msg);
            return msg;
        }
        cancelled.remove(m.id);
        lastErrors.remove(m.id);
        String finalError = null;
        try {
            for (int attempt = 0; attempt < 3; attempt++) {
                if (cancelled.containsKey(m.id)) {
                    finalError = "Paused.";
                    return finalError;
                }
                finalError = downloadOnce(m, done, part, onProgress);
                if (finalError == null || cancelled.containsKey(m.id)) return finalError;
                if (!SpeechEngine.online(context)) break;
                try { Thread.sleep(2500L); } catch (InterruptedException ie) { Thread.currentThread().interrupt(); break; }
            }
            if (finalError != null) lastErrors.put(m.id, finalError);
            return finalError;
        } finally {
            progress.remove(m.id);
            queued.remove(m.id);
        }
    }

    private static String downloadOnce(Model m, File done, File part, Consumer<long[]> onProgress) {
        try {
            URL url = new URL(m.url);
            boolean skipRange = false;
            for (int hop = 0; hop < 8; hop++) {
                HttpURLConnection c = (HttpURLConnection) url.openConnection();
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(20000);
                c.setReadTimeout(60000);
                long have = skipRange ? 0L : part.length();
                if (have > 0) c.setRequestProperty("Range", "bytes=" + have + "-");
                int code = c.getResponseCode();
                if (code >= 300 && code < 400) {
                    url = new URL(url, c.getHeaderField("Location"));
                    c.disconnect();
                    continue;
                }
                if (code == 416) {
                    c.disconnect();
                    if (part.length() >= (long) (m.bytes * 0.98) && part.renameTo(done)) {
                        onProgress.accept(new long[] {done.length(), done.length()});
                        return null;
                    }
                    part.delete();
                    skipRange = true;
                    continue;
                }
                if (code != 200 && code != 206) return "The download was refused (HTTP " + code + ").";
                boolean append = code == 206;
                long contentLen = c.getContentLengthLong();
                long total = contentLen > 0 ? ((append ? have : 0) + contentLen) : Math.max(m.bytes, have);
                long got = append ? have : 0;
                progress.put(m.id, new long[] {got, total});
                onProgress.accept(new long[] {got, total});
                try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(part, append)) {
                    byte[] buf = new byte[1 << 16];
                    long lastNote = got;
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        if (cancelled.containsKey(m.id)) return "Paused.";
                        out.write(buf, 0, n);
                        got += n;
                        progress.put(m.id, new long[] {got, total});
                        if (got - lastNote > 2_000_000L) { lastNote = got; onProgress.accept(new long[] {got, total}); }
                    }
                }
                if (contentLen > 0 && got < total) return "The download paused early - tap Resume to continue.";
                if (!part.renameTo(done)) return "The file could not be saved.";
                onProgress.accept(new long[] {done.length(), done.length()});
                return null;
            }
            return "Too many redirects.";
        } catch (java.net.UnknownHostException | java.net.ConnectException | java.net.SocketTimeoutException e) {
            return "No internet connection. Downloading needs the internet once - it continues by itself when you are back online.";
        } catch (Exception e) {
            return "The download paused (" + e.getMessage() + ") - tap Resume to continue where it left off.";
        }
    }

    static void cancel(String id) { cancelled.put(id, true); }

    static boolean delete(Context context, Model m) {
        LocalLlm.INSTANCE.unload();
        File f = fileOf(context, m);
        new File(f.getPath() + ".part").delete();
        return !f.exists() || f.delete();
    }
}
