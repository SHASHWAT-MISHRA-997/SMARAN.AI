package ai.smaran.app;

import android.content.Context;
import android.os.Build;
import android.os.StatFs;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Consumer;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Offline Local Dream image models for SMARAN.AI Android.
 *
 * Mirrors Local Dream's catalog:
 *  - CPU Models (xororz/sd-mnn): Anything V5.0, QteaMix, Absolute Reality, CuteYukiMix, ChilloutMix
 *  - NPU Models (xororz/sdxl-qnn & xororz/sd-qnn): Illustrious v16 (+DMD2), CyberRealistic v10 (+DMD2), plus SD 1.5 QNN series
 *  - Custom Models (+ Add Custom Model)
 */
public final class LocalImageModels {
    private LocalImageModels() { }

    static final class ChipInfo {
        final String soc;
        final boolean snapdragon;
        final String qnnTier; // "8gen3", "8gen2", "8gen1", "min", or "none"
        final boolean supportsSdxlNpu;

        ChipInfo(String soc, boolean snapdragon, String qnnTier, boolean supportsSdxlNpu) {
            this.soc = soc;
            this.snapdragon = snapdragon;
            this.qnnTier = qnnTier;
            this.supportsSdxlNpu = supportsSdxlNpu;
        }
    }

    static ChipInfo detectChipInfo() {
        String soc = "";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            soc = Build.SOC_MODEL != null ? Build.SOC_MODEL : "";
        }
        String hw = (soc + " " + Build.HARDWARE + " " + Build.BOARD).toUpperCase(Locale.US);
        boolean isQcom = hw.contains("SM") || hw.contains("QCOM") || hw.contains("QUALCOMM") || hw.contains("KONA")
            || hw.contains("LAHAINA") || hw.contains("TARO") || hw.contains("KALAMA") || hw.contains("PINEAPPLE")
            || hw.contains("SUN") || hw.contains("SNAPDRAGON");
        if (!isQcom) {
            return new ChipInfo(soc.isEmpty() ? Build.HARDWARE : soc, false, "none", false);
        }
        if (hw.contains("SM8650") || hw.contains("SM8750") || hw.contains("SM8635") || hw.contains("PINEAPPLE") || hw.contains("8 GEN 3") || hw.contains("ELITE")) {
            return new ChipInfo(soc.isEmpty() ? "Snapdragon 8 Gen 3+" : soc, true, "8gen3", true);
        }
        if (hw.contains("SM8550") || hw.contains("KALAMA") || hw.contains("8 GEN 2")) {
            return new ChipInfo(soc.isEmpty() ? "Snapdragon 8 Gen 2" : soc, true, "8gen2", false);
        }
        if (hw.contains("SM8450") || hw.contains("SM8475") || hw.contains("TARO") || hw.contains("8 GEN 1")) {
            return new ChipInfo(soc.isEmpty() ? "Snapdragon 8 Gen 1" : soc, true, "8gen1", false);
        }
        return new ChipInfo(soc.isEmpty() ? "Snapdragon" : soc, true, "min", false);
    }

    public static final class Model {
        final String id, name, description, backend, category, resolution, url, localPath;
        final long bytes;
        final boolean dmd2, custom;
        final int defaultWidth, defaultHeight, defaultSteps;
        final double defaultCfg;

        Model(String id, String name, String description, String backend, String category,
              String resolution, int w, int h, int steps, double cfg, boolean dmd2,
              long bytes, String url, String localPath, boolean custom) {
            this.id = id;
            this.name = name;
            this.description = description;
            this.backend = backend;
            this.category = category;
            this.resolution = resolution;
            this.defaultWidth = w;
            this.defaultHeight = h;
            this.defaultSteps = steps;
            this.defaultCfg = cfg;
            this.dmd2 = dmd2;
            this.bytes = bytes;
            this.url = url;
            this.localPath = localPath;
            this.custom = custom;
        }
    }

    private static String sd15QnnZip(String stem, ChipInfo chip) {
        String tier = "min";
        if ("8gen3".equals(chip.qnnTier) || "8gen2".equals(chip.qnnTier)) tier = "8gen2";
        else if ("8gen1".equals(chip.qnnTier)) tier = "8gen1";
        return "https://huggingface.co/xororz/sd-qnn/resolve/main/" + stem + "_qnn2.28_" + tier + ".zip";
    }

    private static List<Model> builtInCatalog() {
        ChipInfo chip = detectChipInfo();
        List<Model> list = new ArrayList<>();

        // CPU Models (xororz/sd-mnn)
        list.add(new Model("cpu-anything-v5", "Anything V5.0", "Anime Image Generation", "cpu", "sd15", "128~512", 512, 512, 20, 7.0, false,
            1_191_044_427L, "https://huggingface.co/xororz/sd-mnn/resolve/main/AnythingV5.zip", "", false));
        list.add(new Model("cpu-qteamix", "QteaMix", "Chibi Style Anime", "cpu", "sd15", "128~512", 512, 512, 20, 7.0, false,
            1_200_000_000L, "https://huggingface.co/xororz/sd-mnn/resolve/main/QteaMix.zip", "", false));
        list.add(new Model("cpu-absolute-reality", "Absolute Reality", "Realistic Image Generation", "cpu", "sd15", "128~512", 512, 512, 20, 7.0, false,
            1_200_000_000L, "https://huggingface.co/xororz/sd-mnn/resolve/main/AbsoluteReality.zip", "", false));
        list.add(new Model("cpu-cuteyukimix", "CuteYukiMix", "Cute Style Anime", "cpu", "sd15", "128~512", 512, 512, 20, 7.0, false,
            1_200_000_000L, "https://huggingface.co/xororz/sd-mnn/resolve/main/CuteYukiMix.zip", "", false));
        list.add(new Model("cpu-chilloutmix", "ChilloutMix", "ChilloutMix Series", "cpu", "sd15", "128~512", 512, 512, 20, 7.0, false,
            1_200_000_000L, "https://huggingface.co/xororz/sd-mnn/resolve/main/ChilloutMix.zip", "", false));

        // NPU Models - SDXL (xororz/sdxl-qnn)
        list.add(new Model("npu-illustrious-v16", "Illustrious v16", "WAI Illustrious SDXL v16", "npu", "sdxl", "1024\u00d71024", 1024, 1024, 20, 6.0, false,
            4_200_000_000L, "https://huggingface.co/xororz/sdxl-qnn/resolve/main/illustrious_v16_qnn2.28_8gen3.zip", "", false));
        list.add(new Model("npu-illustrious-v16-dmd2", "Illustrious v16 DMD2", "Merged with DMD2 LoRA", "npu", "sdxl", "1024\u00d71024", 1024, 1024, 6, 1.2, true,
            3_722_127_035L, "https://huggingface.co/xororz/sdxl-qnn/resolve/main/illustrious_v16_dmd2_qnn2.28_8gen3.zip", "", false));
        list.add(new Model("npu-cyberrealistic-v10", "CyberRealistic v10", "Realistic Image Generation", "npu", "sdxl", "1024\u00d71024", 1024, 1024, 20, 6.0, false,
            4_200_000_000L, "https://huggingface.co/xororz/sdxl-qnn/resolve/main/cyber_realistic_v10_qnn2.28_8gen3.zip", "", false));
        list.add(new Model("npu-cyberrealistic-v10-dmd2", "CyberRealistic v10 DMD2", "Merged with DMD2 LoRA", "npu", "sdxl", "1024\u00d71024", 1024, 1024, 6, 1.2, true,
            3_745_395_451L, "https://huggingface.co/xororz/sdxl-qnn/resolve/main/cyber_realistic_v10_dmd2_qnn2.28_8gen3.zip", "", false));

        // NPU Models - SD 1.5 (xororz/sd-qnn)
        list.add(new Model("npu-anything-v5", "Anything V5.0", "Anime Image Generation", "npu", "sd15", "512\u00d7512", 512, 512, 20, 7.0, false,
            995_100_213L, sd15QnnZip("AnythingV5", chip), "", false));
        list.add(new Model("npu-qteamix", "QteaMix", "Chibi Style Anime", "npu", "sd15", "512\u00d7512", 512, 512, 20, 7.0, false,
            1_100_000_000L, sd15QnnZip("QteaMix", chip), "", false));
        list.add(new Model("npu-absolute-reality", "Absolute Reality", "Realistic Image Generation", "npu", "sd15", "512\u00d7512", 512, 512, 20, 7.0, false,
            1_100_000_000L, sd15QnnZip("AbsoluteReality", chip), "", false));
        list.add(new Model("npu-cuteyukimix", "CuteYukiMix", "Cute Style Anime", "npu", "sd15", "512\u00d7512", 512, 512, 20, 7.0, false,
            1_100_000_000L, sd15QnnZip("CuteYukiMix", chip), "", false));
        list.add(new Model("npu-chilloutmix", "ChilloutMix", "ChilloutMix Series", "npu", "sd15", "512\u00d7512", 512, 512, 20, 7.0, false,
            1_100_000_000L, sd15QnnZip("ChilloutMix", chip), "", false));

        return list;
    }

    static File rootDir(Context context) {
        File ext = context.getExternalFilesDir("sd_models");
        File dir = ext != null ? ext : new File(context.getFilesDir(), "sd_models");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    static File modelDir(Context context, String id) {
        return new File(rootDir(context), id);
    }

    private static File customJsonFile(Context context) {
        return new File(rootDir(context), "custom_models.json");
    }

    private static List<Model> loadCustom(Context context) {
        List<Model> out = new ArrayList<>();
        File f = customJsonFile(context);
        if (!f.isFile() || f.length() > 262_144L) return out;
        try (FileInputStream in = new FileInputStream(f); ByteArrayOutputStream buf = new ByteArrayOutputStream()) {
            byte[] b = new byte[4096];
            int n;
            while ((n = in.read(b)) > 0) buf.write(b, 0, n);
            JSONArray arr = new JSONArray(buf.toString(StandardCharsets.UTF_8.name()));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                String cat = o.optString("category", "sd15");
                int dim = "sdxl".equals(cat) ? 1024 : 512;
                out.add(new Model(
                    o.optString("id"),
                    o.optString("name"),
                    o.optString("description", "Custom Model"),
                    o.optString("backend", "cpu"),
                    cat,
                    o.optString("resolution", dim + "x" + dim),
                    dim, dim, 20, "sdxl".equals(cat) ? 6.0 : 7.0, false,
                    o.optLong("bytes", 0L),
                    o.optString("url", ""),
                    o.optString("local_path", ""),
                    true
                ));
            }
        } catch (Exception ignored) { }
        return out;
    }

    private static void saveCustom(Context context, List<Model> list) throws IOException {
        JSONArray arr = new JSONArray();
        for (Model m : list) {
            if (!m.custom) continue;
            JSONObject o = new JSONObject();
            try {
                o.put("id", m.id);
                o.put("name", m.name);
                o.put("description", m.description);
                o.put("backend", m.backend);
                o.put("category", m.category);
                o.put("resolution", m.resolution);
                o.put("bytes", m.bytes);
                o.put("url", m.url);
                o.put("local_path", m.localPath);
                arr.put(o);
            } catch (Exception ignored) { }
        }
        try (FileOutputStream out = new FileOutputStream(customJsonFile(context))) {
            out.write(arr.toString().getBytes(StandardCharsets.UTF_8));
        }
    }

    static List<Model> allModels(Context context) {
        List<Model> all = builtInCatalog();
        all.addAll(loadCustom(context));
        return all;
    }

    static Model byId(Context context, String id) {
        for (Model m : allModels(context)) {
            if (m.id.equals(id)) return m;
        }
        return null;
    }

    static boolean isDownloaded(Context context, Model m) {
        if (m.localPath != null && !m.localPath.isEmpty()) {
            return new File(m.localPath).exists();
        }
        File dir = modelDir(context, m.id);
        return new File(dir, ".ready").isFile();
    }

    private static final ConcurrentHashMap<String, long[]> progress = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, Boolean> queued = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, Boolean> cancelled = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, String> lastErrors = new ConcurrentHashMap<>();

    static void markQueued(String id) {
        if (id != null) {
            queued.put(id, Boolean.TRUE);
            lastErrors.remove(id);
        }
    }

    static void clearQueued(String id) {
        if (id != null) queued.remove(id);
    }

    static JSObject list(Context context) {
        JSArray items = new JSArray();
        File root = rootDir(context);
        for (Model m : allModels(context)) {
            File part = new File(root, m.id + ".dl.part");
            boolean doneFlag = isDownloaded(context, m);
            long[] p = progress.get(m.id);
            boolean downloading = p != null || queued.containsKey(m.id);
            long partialBytes = (!doneFlag && part.isFile()) ? part.length() : 0L;
            items.put(new JSObject()
                .put("id", m.id)
                .put("name", m.name)
                .put("description", m.description)
                .put("backend", m.backend)
                .put("category", m.category)
                .put("resolution", m.resolution)
                .put("default_width", m.defaultWidth)
                .put("default_height", m.defaultHeight)
                .put("default_steps", m.defaultSteps)
                .put("default_cfg", m.defaultCfg)
                .put("dmd2", m.dmd2)
                .put("custom", m.custom)
                .put("bytes", m.bytes)
                .put("downloaded", doneFlag)
                .put("downloading", downloading)
                .put("partial_bytes", partialBytes)
                .put("error", lastErrors.getOrDefault(m.id, ""))
                .put("done", p != null ? p[0] : partialBytes)
                .put("total", p != null && p[1] > 0 ? p[1] : m.bytes));
        }
        StatFs fs = new StatFs(root.getPath());
        return new JSObject()
            .put("engine", LocalImageEngine.INSTANCE.runtimeStatus(context))
            .put("models", items)
            .put("free_bytes", fs.getAvailableBytes())
            .put("data_dir", root.getAbsolutePath());
    }

    static String download(Context context, Model m, Consumer<long[]> onProgress) {
        if (isDownloaded(context, m)) {
            queued.remove(m.id);
            lastErrors.remove(m.id);
            return null;
        }
        if (m.url == null || m.url.isEmpty()) {
            queued.remove(m.id);
            return "No download URL for this custom model.";
        }
        if (!SpeechEngine.online(context)) {
            queued.remove(m.id);
            String msg = "No internet connection. Connect to Wi-Fi and tap Download to resume.";
            lastErrors.put(m.id, msg);
            return msg;
        }
        File root = rootDir(context);
        File part = new File(root, m.id + ".dl.part");
        StatFs fs = new StatFs(root.getPath());
        long need = m.bytes > 0 ? (m.bytes - part.length() + 400_000_000L) : 500_000_000L;
        if (fs.getAvailableBytes() < need) {
            queued.remove(m.id);
            String msg = "Not enough free storage space for " + m.name + ".";
            lastErrors.put(m.id, msg);
            return msg;
        }
        cancelled.remove(m.id);
        lastErrors.remove(m.id);
        String finalErr = null;
        try {
            File dlFile = new File(root, m.id + ".dl");
            for (int attempt = 0; attempt < 3; attempt++) {
                if (cancelled.containsKey(m.id)) {
                    finalErr = "Paused.";
                    return finalErr;
                }
                finalErr = downloadOnce(m, dlFile, part, onProgress);
                if (finalErr == null || cancelled.containsKey(m.id)) break;
                if (!SpeechEngine.online(context)) break;
                try { Thread.sleep(2000L); } catch (InterruptedException ie) { Thread.currentThread().interrupt(); break; }
            }
            if (finalErr == null) {
                File destDir = modelDir(context, m.id);
                if (!destDir.exists()) destDir.mkdirs();
                if (m.url.toLowerCase(Locale.US).contains(".zip")) {
                    safeUnzip(dlFile, destDir);
                    dlFile.delete();
                } else {
                    String fname = m.url.substring(m.url.lastIndexOf('/') + 1).split("\\?")[0];
                    if (fname.isEmpty()) fname = m.id + ".safetensors";
                    File target = new File(destDir, fname);
                    if (!dlFile.renameTo(target)) finalErr = "Could not move downloaded model.";
                }
                if (finalErr == null) {
                    new File(destDir, ".ready").createNewFile();
                }
            }
            if (finalErr != null) lastErrors.put(m.id, finalErr);
            return finalErr;
        } catch (Exception e) {
            finalErr = e.getMessage() != null ? e.getMessage() : "Download failed.";
            lastErrors.put(m.id, finalErr);
            return finalErr;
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
                    if (m.bytes > 0 && part.length() >= (long) (m.bytes * 0.98) && part.renameTo(done)) {
                        onProgress.accept(new long[] {done.length(), done.length()});
                        return null;
                    }
                    part.delete();
                    skipRange = true;
                    continue;
                }
                if (code != 200 && code != 206) return "Download refused (HTTP " + code + ").";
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
                        if (got - lastNote > 1_500_000L) {
                            lastNote = got;
                            onProgress.accept(new long[] {got, total});
                        }
                    }
                }
                if (contentLen > 0 && got < total) return "Download interrupted - tap Download to resume.";
                if (!part.renameTo(done)) return "Could not save downloaded file.";
                onProgress.accept(new long[] {done.length(), done.length()});
                return null;
            }
            return "Too many redirects.";
        } catch (Exception e) {
            return "Download paused (" + e.getMessage() + ") - tap Download to resume.";
        }
    }

    private static void safeUnzip(File zipFile, File destDir) throws IOException {
        String destCanonical = destDir.getCanonicalPath() + File.separator;
        byte[] buf = new byte[1 << 16];
        try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(new FileInputStream(zipFile)))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                File out = new File(destDir, entry.getName());
                if (!out.getCanonicalPath().startsWith(destCanonical)) {
                    throw new IOException("Blocked invalid zip path entry.");
                }
                if (entry.isDirectory()) {
                    out.mkdirs();
                } else {
                    File parent = out.getParentFile();
                    if (parent != null) parent.mkdirs();
                    try (FileOutputStream fos = new FileOutputStream(out)) {
                        int n;
                        while ((n = zis.read(buf)) > 0) fos.write(buf, 0, n);
                    }
                }
                zis.closeEntry();
            }
        }
    }

    static void cancel(String id) {
        if (id != null) cancelled.put(id, Boolean.TRUE);
    }

    static boolean delete(Context context, String id) {
        cancel(id);
        progress.remove(id);
        File root = rootDir(context);
        new File(root, id + ".dl.part").delete();
        new File(root, id + ".dl").delete();
        deleteRecursively(modelDir(context, id));
        List<Model> custom = loadCustom(context);
        boolean changed = custom.removeIf(m -> m.id.equals(id));
        if (changed) {
            try { saveCustom(context, custom); } catch (IOException ignored) { }
        }
        return true;
    }

    private static void deleteRecursively(File f) {
        if (f == null || !f.exists()) return;
        File[] children = f.listFiles();
        if (children != null) {
            for (File c : children) deleteRecursively(c);
        }
        f.delete();
    }

    static Model addCustom(Context context, String name, String description, String backend,
                           String category, String source, String resolution) throws IOException {
        String cleanName = name == null ? "" : name.trim().replaceAll("\\s+", " ");
        if (cleanName.length() < 2 || cleanName.length() > 80) {
            throw new IllegalArgumentException("Enter a model name (2-80 characters).");
        }
        String src = source == null ? "" : source.trim();
        if (src.isEmpty()) throw new IllegalArgumentException("Provide an HTTPS URL or local model folder/file.");
        String slug = cleanName.toLowerCase(Locale.US).replaceAll("[^a-z0-9]+", "-").replaceAll("(^-|-$)", "");
        if (slug.isEmpty()) slug = "custom";
        String id = "custom-" + (slug.length() > 36 ? slug.substring(0, 36) : slug);
        List<Model> all = allModels(context);
        int n = 2;
        while (true) {
            String probe = id;
            if (all.stream().noneMatch(m -> m.id.equals(probe))) break;
            id = "custom-" + (slug.length() > 30 ? slug.substring(0, 30) : slug) + "-" + (n++);
        }
        String cat = "sdxl".equals(category) ? "sdxl" : "sd15";
        String be = "npu".equals(backend) ? "npu" : "cpu";
        int dim = "sdxl".equals(cat) ? 1024 : 512;
        String res = (resolution != null && !resolution.trim().isEmpty()) ? resolution.trim() : (dim + "x" + dim);

        String url = "";
        String localPath = "";
        long size = 0L;
        if (src.toLowerCase(Locale.US).startsWith("https://")) {
            url = src;
        } else if (src.toLowerCase(Locale.US).startsWith("http://")) {
            throw new IllegalArgumentException("Only HTTPS URLs or local paths are accepted.");
        } else {
            File f = new File(src);
            if (!f.exists()) throw new IllegalArgumentException("Custom path does not exist on phone storage.");
            localPath = f.getAbsolutePath();
            size = f.isFile() ? f.length() : 0L;
        }
        Model created = new Model(
            id, cleanName,
            description != null && !description.trim().isEmpty() ? description.trim() : "Custom Model",
            be, cat, res, dim, dim, 20, "sdxl".equals(cat) ? 6.0 : 7.0, false,
            size, url, localPath, true
        );
        List<Model> custom = loadCustom(context);
        custom.add(created);
        saveCustom(context, custom);
        return created;
    }
}
