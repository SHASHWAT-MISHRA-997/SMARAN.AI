package ai.smaran.app

import android.content.Context
import android.util.Base64
import android.util.Log
import com.getcapacitor.JSObject
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.regex.Pattern

/**
 * On-device image generation bridge for SMARAN.AI Android.
 *
 * Detects the packaged native ARM64 diffusion runtimes:
 *  - `libstable_diffusion_core.so` (Local Dream MNN/QNN HTTP+SSE core) + QNN shared libraries
 *  - `libsd_cli.so` (stable-diffusion.cpp CLI for single-file `.safetensors` / `.gguf` weights)
 */
object LocalImageEngine {
    private const val TAG = "LocalImageEngine"
    private const val CORE_PORT = 18081
    private val worker = Executors.newSingleThreadExecutor()
    private val stepPattern = Pattern.compile("(?:step[^0-9]{0,8})?(\\d+)\\s*/\\s*(\\d+)")

    @Volatile
    private var activeProcess: Process? = null

    @Volatile
    private var activeConnection: HttpURLConnection? = null

    @Volatile
    private var stopRequested = false

    interface Listener {
        fun onProgress(step: Int, total: Int, detail: String)
        fun onDone(dataUrl: String, filePath: String)
        fun onError(message: String)
    }

    private fun findBinaryByNames(context: Context, names: List<String>): File? {
        val nativeDir = File(context.applicationInfo.nativeLibraryDir)
        for (name in names) {
            val f = File(nativeDir, name)
            if (f.isFile && f.canExecute()) return f
        }
        val localBin = File(context.filesDir, "sd_bin/sd-cli")
        if ("sd-cli" in names && localBin.isFile && localBin.canExecute()) return localBin
        return null
    }

    /* The Snapdragon NPU runtime (Qualcomm QNN libraries, 138 MB) is not in
     * the app: every phone downloaded it and only Snapdragon phones can use it
     * (Play: "significantly increases the size", 2026-11-24). On first NPU use
     * the phone fetches Local Dream's own published release (57 MB) from its
     * GitHub page, checks it against this fingerprint, unpacks only
     * the qnnlibs .so files and deletes the rest. SMARAN never hosts the files. */
    private const val QNN_SOURCE =
        "https://github.com/xororz/local-dream/releases/download/v2.8.1/LocalDream_armv8a_2.8.1.apk"
    private const val QNN_SOURCE_SHA256 = "c8ba61769564ed13bcfb7e13cc48bb3bf6e3f9fd26db132a0bb2d6aa00a31edb"
    private const val QNN_SOURCE_BYTES = 56_669_009L
    private const val QNN_FILE_COUNT = 20

    private fun qnnDir(context: Context) = File(context.filesDir, "qnnlibs")

    @JvmStatic
    fun qnnRuntimeReady(context: Context): Boolean {
        val dir = qnnDir(context)
        return File(dir, ".ready").isFile && File(dir, "libQnnHtp.so").isFile
    }


    /** Copies every .so in `from` into the runtime folder and marks it ready. */
    private fun installQnnFrom(context: Context, from: File): Boolean {
        val libs = from.listFiles { f -> f.isFile && f.name.endsWith(".so") }.orEmpty()
        if (libs.size < QNN_FILE_COUNT) return false
        val dir = qnnDir(context).apply { mkdirs() }
        for (lib in libs) {
            val out = File(dir, lib.name)
            lib.inputStream().use { input -> out.outputStream().use { input.copyTo(it) } }
            out.setReadable(true, true)
            out.setExecutable(true, true)
        }
        File(dir, ".ready").writeText("local-dream v2.8.1\n")
        return true
    }

    /** 1. Inside this APK (Play's universal APK on the website, older builds). */
    private fun qnnFromApk(context: Context): Boolean {
        val names = try { context.assets.list("qnnlibs")?.filter { it.endsWith(".so") }.orEmpty() } catch (_: Throwable) { emptyList() }
        if (names.size < QNN_FILE_COUNT) return false
        val dir = qnnDir(context).apply { mkdirs() }
        for (name in names) {
            val out = File(dir, name)
            context.assets.open("qnnlibs/$name").use { input -> out.outputStream().use { input.copyTo(it) } }
            out.setReadable(true, true)
            out.setExecutable(true, true)
        }
        File(dir, ".ready").writeText("local-dream v2.8.1\n")
        return true
    }

    /** 2. Google Play's on-demand asset pack "qnnpack", sent only when asked for. */
    private fun qnnFromPlay(context: Context, listener: Listener?): Boolean {
        return try {
            val apm = com.google.android.play.core.assetpacks.AssetPackManagerFactory.getInstance(context)
            var location = apm.getPackLocation("qnnpack")
            if (location == null) {
                com.google.android.gms.tasks.Tasks.await(apm.fetch(listOf("qnnpack")), 60, TimeUnit.SECONDS)
                val deadline = System.currentTimeMillis() + 20 * 60 * 1000L
                while (System.currentTimeMillis() < deadline) {
                    val states = com.google.android.gms.tasks.Tasks.await(apm.getPackStates(listOf("qnnpack")), 30, TimeUnit.SECONDS)
                    val st = states.packStates()["qnnpack"] ?: return false
                    when (st.status()) {
                        com.google.android.play.core.assetpacks.model.AssetPackStatus.COMPLETED -> break
                        com.google.android.play.core.assetpacks.model.AssetPackStatus.FAILED,
                        com.google.android.play.core.assetpacks.model.AssetPackStatus.CANCELED,
                        com.google.android.play.core.assetpacks.model.AssetPackStatus.NOT_INSTALLED -> {
                            if (st.status() != com.google.android.play.core.assetpacks.model.AssetPackStatus.NOT_INSTALLED || st.errorCode() != 0) return false
                        }
                        else -> {
                            val total = st.totalBytesToDownload()
                            if (total > 0) listener?.onProgress(0, 0, "One-time Snapdragon NPU setup from Google Play: ${st.bytesDownloaded() / 1_000_000} of ${total / 1_000_000} MB")
                        }
                    }
                    Thread.sleep(1000L)
                }
                location = apm.getPackLocation("qnnpack")
            }
            val assets = location?.assetsPath() ?: return false
            installQnnFrom(context, File(assets, "qnnlibs"))
        } catch (t: Throwable) {
            // Not installed from Play (sideloaded, Demo build): use the next source.
            Log.i(TAG, "Play asset pack unavailable: ${t.message}")
            false
        }
    }

    /** The NPU runtime folder, downloading it once when missing. Null on failure. */
    private fun ensureQnnLibsUnpacked(context: Context, listener: Listener? = null): File? {
        val dir = qnnDir(context)
        if (qnnRuntimeReady(context)) return dir
        if (qnnFromApk(context) || qnnFromPlay(context, listener)) return dir
        // 3. Local Dream's own GitHub release (sideloaded installs).
        val part = File(context.cacheDir, "qnn-runtime.apk.part")
        try {
            dir.mkdirs()
            var attempt = 0
            while (true) {
                try {
                    var have = if (part.isFile) part.length() else 0L
                    if (have > QNN_SOURCE_BYTES) { part.delete(); have = 0L }
                    if (have < QNN_SOURCE_BYTES) {
                        var url = URL(QNN_SOURCE)
                        var conn: HttpURLConnection
                        var hops = 0
                        while (true) {
                            conn = url.openConnection() as HttpURLConnection
                            conn.instanceFollowRedirects = false
                            conn.connectTimeout = 20000
                            conn.readTimeout = 60000
                            if (have > 0) conn.setRequestProperty("Range", "bytes=$have-")
                            val code = conn.responseCode
                            if (code in 300..399 && hops++ < 8) {
                                url = URL(url, conn.getHeaderField("Location"))
                                conn.disconnect()
                                continue
                            }
                            if (code != 200 && code != 206) throw IllegalStateException("download refused (HTTP $code)")
                            if (code == 200) have = 0L
                            break
                        }
                        conn.inputStream.use { input ->
                            java.io.FileOutputStream(part, have > 0).use { out ->
                                val buf = ByteArray(1 shl 16)
                                var got = have
                                var lastNote = 0L
                                while (true) {
                                    val n = input.read(buf)
                                    if (n <= 0) break
                                    out.write(buf, 0, n)
                                    got += n
                                    if (got - lastNote > 2_000_000L) {
                                        lastNote = got
                                        listener?.onProgress(0, 0, "One-time Snapdragon NPU setup: ${got / 1_000_000} of ${QNN_SOURCE_BYTES / 1_000_000} MB")
                                    }
                                }
                            }
                        }
                    }
                    break
                } catch (io: java.io.IOException) {
                    // A stalled mobile connection: resume from what arrived.
                    if (++attempt >= 6) throw io
                    listener?.onProgress(0, 0, "Connection slow - resuming the NPU setup (try ${attempt + 1} of 6)…")
                    Thread.sleep(3000L)
                }
            }
            listener?.onProgress(0, 0, "Checking and unpacking the NPU runtime…")
            val digest = java.security.MessageDigest.getInstance("SHA-256")
            part.inputStream().use { input ->
                val buf = ByteArray(1 shl 16)
                while (true) { val n = input.read(buf); if (n <= 0) break; digest.update(buf, 0, n) }
            }
            val hex = digest.digest().joinToString("") { "%02x".format(it) }
            if (hex != QNN_SOURCE_SHA256) {
                part.delete()
                throw IllegalStateException("the downloaded file did not match its fingerprint")
            }
            var count = 0
            java.util.zip.ZipFile(part).use { zip ->
                for (entry in zip.entries()) {
                    val name = entry.name
                    if (entry.isDirectory || !name.startsWith("assets/qnnlibs/") || !name.endsWith(".so")) continue
                    val base = name.substringAfterLast('/')
                    if (base.isEmpty() || base.contains("..")) continue
                    val out = File(dir, base)
                    zip.getInputStream(entry).use { input -> out.outputStream().use { input.copyTo(it) } }
                    out.setReadable(true, true)
                    out.setExecutable(true, true)
                    count++
                }
            }
            part.delete()
            if (count < QNN_FILE_COUNT) throw IllegalStateException("only $count of $QNN_FILE_COUNT runtime files were found")
            dir.setReadable(true, true)
            dir.setExecutable(true, true)
            File(dir, ".ready").writeText("local-dream v2.8.1\n")
            return dir
        } catch (t: Throwable) {
            Log.w(TAG, "NPU runtime setup failed: ${t.message}")
            return null
        }
    }

    private fun resolveModelDir(dir: File): File {
        if (!dir.isDirectory) return dir
        var current = dir
        repeat(4) {
            val entries = current.listFiles() ?: return current
            val hasDirectFiles = entries.any { entry ->
                if (!entry.isFile) return@any false
                val lower = entry.name.lowercase()
                lower.endsWith(".mnn") || lower.endsWith(".bin") || lower.endsWith(".txt") || lower.endsWith(".json")
            }
            if (hasDirectFiles) return current
            val subDirs = entries.filter { it.isDirectory }
            if (subDirs.size != 1) return current
            current = subDirs[0]
        }
        return current
    }

    @JvmStatic
    fun runtimeStatus(context: Context): JSObject {
        val chip = LocalImageModels.detectChipInfo()
        val mnnQnnBin = findBinaryByNames(context, listOf("libstable_diffusion_core.so"))
        val sdCliBin = findBinaryByNames(context, listOf("libsd_cli.so", "sd-cli"))
        val installed = mnnQnnBin != null || sdCliBin != null
        val backendLabel = when {
            mnnQnnBin != null && chip.snapdragon -> "mnn-qnn"
            mnnQnnBin != null -> "mnn-cpu"
            sdCliBin != null -> "sd-cli"
            else -> ""
        }
        val note = if (installed) {
            "On-device native diffusion runtime ready ($backendLabel)."
        } else {
            "Model downloader is ready on this phone. Package libsd_cli.so / libstable_diffusion_core.so (scripts/build_sd_runtime.sh or scripts/build_mnn_qnn_runtime.sh) or link a PC."
        }
        return JSObject()
            .put("installed", installed)
            .put("sd_cli_ready", sdCliBin != null)
            .put("mnn_qnn_ready", mnnQnnBin != null)
            .put("active_backend", backendLabel)
            .put("soc", chip.soc)
            .put("is_snapdragon", chip.snapdragon)
            .put("qnn_tier", chip.qnnTier)
            .put("supports_sdxl_npu", chip.supportsSdxlNpu)
            .put("note", note)
    }

    private fun resolveCheckpointFile(dir: File): File? {
        if (dir.isFile) return dir
        if (!dir.isDirectory) return null
        val files = dir.listFiles() ?: return null
        for (f in files) {
            val lower = f.name.lowercase()
            if (f.isFile && (lower.endsWith(".safetensors") || lower.endsWith(".gguf") || lower.endsWith(".ckpt"))) {
                return f
            }
        }
        return null
    }

    @JvmStatic
    fun generate(
        context: Context,
        model: LocalImageModels.Model,
        prompt: String,
        negativePrompt: String,
        width: Int,
        height: Int,
        steps: Int,
        cfgScale: Double,
        seed: Int,
        listener: Listener
    ) {
        stopRequested = false
        worker.execute {
            try {
                val modelLocation = if (model.localPath.isNotEmpty()) {
                    File(model.localPath)
                } else {
                    LocalImageModels.modelDir(context, model.id)
                }
                if (!modelLocation.exists()) {
                    listener.onError("${model.name} is not downloaded yet.")
                    return@execute
                }
                val singleWeight = resolveCheckpointFile(modelLocation)
                val outDir = File(context.cacheDir, "sd_out").apply { mkdirs() }
                val outFile = File(outDir, "img_${System.currentTimeMillis()}.png")

                if (singleWeight != null) {
                    val bin = findBinaryByNames(context, listOf("libsd_cli.so", "sd-cli"))
                    if (bin == null) {
                        listener.onError(
                            "Single-file checkpoint requires libsd_cli.so in the APK. Trigger Android CI Build or link a PC in Settings → Local PC."
                        )
                        return@execute
                    }
                    runSdCli(
                        context, bin, singleWeight, model,
                        prompt, negativePrompt, width, height, steps, cfgScale, seed,
                        outFile, listener
                    )
                } else {
                    val bin = findBinaryByNames(context, listOf("libstable_diffusion_core.so"))
                    if (bin == null) {
                        val hasSdCli = findBinaryByNames(context, listOf("libsd_cli.so", "sd-cli")) != null
                        listener.onError(
                            if (hasSdCli) {
                                "MNN/QNN models require libstable_diffusion_core.so (built with scripts/build_mnn_qnn_runtime.sh). Single .safetensors/.gguf custom models use libsd_cli.so."
                            } else {
                                "On-device native diffusion binary is not bundled in this APK yet. Trigger Android CI Build or link a PC in Settings → Local PC."
                            }
                        )
                        return@execute
                    }
                    runLocalDreamCore(
                        context, bin, modelLocation, model,
                        prompt, negativePrompt, width, height, steps, cfgScale, seed,
                        outFile, listener
                    )
                }
            } catch (t: Throwable) {
                Log.w(TAG, "generate failed", t)
                listener.onError(t.message ?: "On-device generation failed.")
            } finally {
                destroyActiveProcess()
            }
        }
    }

    private fun runSdCli(
        context: Context,
        bin: File,
        singleWeight: File,
        model: LocalImageModels.Model,
        prompt: String,
        negativePrompt: String,
        width: Int,
        height: Int,
        steps: Int,
        cfgScale: Double,
        seed: Int,
        outFile: File,
        listener: Listener
    ) {
        val cmd = listOf(
            bin.absolutePath,
            "-m", singleWeight.absolutePath,
            "-p", prompt,
            "-n", negativePrompt.ifBlank { "blurry, low quality, distorted, watermark" },
            "-W", width.coerceIn(128, 1024).toString(),
            "-H", height.coerceIn(128, 1024).toString(),
            "--steps", steps.coerceIn(1, 50).toString(),
            "--cfg-scale", cfgScale.coerceIn(0.5, 15.0).toString(),
            "--sampling-method", if (model.dmd2) "lcm" else "euler_a",
            "-s", seed.toString(),
            "--vae-tiling",
            "-o", outFile.absolutePath
        )

        val pb = ProcessBuilder(cmd).redirectErrorStream(true)
        pb.environment()["LD_LIBRARY_PATH"] = context.applicationInfo.nativeLibraryDir
        destroyActiveProcess()
        val proc = pb.start()
        activeProcess = proc
        val tail = ArrayList<String>()
        BufferedReader(InputStreamReader(proc.inputStream)).use { reader ->
            var line: String?
            while (reader.readLine().also { line = it } != null) {
                if (stopRequested) {
                    proc.destroyForcibly()
                    listener.onError("Stopped.")
                    return
                }
                val trimmed = line?.trim().orEmpty()
                if (trimmed.isNotEmpty()) {
                    tail.add(trimmed)
                    if (tail.size > 6) tail.removeAt(0)
                }
                val m = stepPattern.matcher(trimmed)
                if (m.find()) {
                    val s = m.group(1)?.toIntOrNull() ?: 0
                    val tot = m.group(2)?.toIntOrNull() ?: steps
                    if (tot in 1..150 && s in 0..tot) {
                        listener.onProgress(s, tot, "Sampling step $s/$tot")
                    }
                }
            }
        }
        val rc = proc.waitFor()
        if (stopRequested) {
            listener.onError("Stopped.")
            return
        }
        if (rc != 0 || !outFile.isFile || outFile.length() < 100L) {
            val reason = if (tail.isNotEmpty()) tail.joinToString(" | ") else "exit code $rc"
            listener.onError("On-device image generation failed ($reason)")
            return
        }
        val bytes = outFile.readBytes()
        val dataUrl = "data:image/png;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP)
        listener.onDone(dataUrl, outFile.absolutePath)
    }

    private fun runLocalDreamCore(
        context: Context,
        bin: File,
        modelLocation: File,
        model: LocalImageModels.Model,
        prompt: String,
        negativePrompt: String,
        width: Int,
        height: Int,
        steps: Int,
        cfgScale: Double,
        seed: Int,
        outFile: File,
        listener: Listener
    ) {
        val resolvedDir = resolveModelDir(modelLocation)
        val backendType = when {
            model.backend == "npu" && model.category == "sdxl" -> "sdxl"
            model.backend == "npu" -> "sd15npu"
            else -> "sd15cpu"
        }
        val safeWidth = width.coerceIn(128, 1024)
        val safeHeight = height.coerceIn(128, 1024)
        val qnnDir = if (model.backend == "npu") ensureQnnLibsUnpacked(context, listener) else null
        if (model.backend == "npu" && qnnDir == null) {
            listener.onError("The one-time Snapdragon NPU setup (57 MB) could not finish. Connect to the internet and try again, or pick a CPU model.")
            return
        }
        val cmd = mutableListOf(
            bin.absolutePath,
            "--type", backendType,
            "--model_dir", resolvedDir.absolutePath,
            "--port", CORE_PORT.toString(),
            "--no_img2img"
        )
        if (backendType != "sd15cpu" && qnnDir != null) {
            cmd += listOf("--lib_dir", qnnDir.absolutePath)
        }
        if (backendType == "sd15npu" && (safeWidth != 512 || safeHeight != 512)) {
            val patchFile = if (safeWidth == safeHeight) {
                val square = File(resolvedDir, "$safeWidth.patch")
                if (square.isFile) square else File(resolvedDir, "${safeWidth}x${safeHeight}.patch")
            } else {
                File(resolvedDir, "${safeWidth}x${safeHeight}.patch")
            }
            if (patchFile.isFile) {
                cmd += listOf("--patch", patchFile.absolutePath)
            }
        }
        if (backendType == "sdxl") {
            cmd += "--lowram"
        }
        if (File(resolvedDir, "V_PRED").isFile) {
            cmd += "--use_v_pred"
        }

        val nativeDir = context.applicationInfo.nativeLibraryDir
        Log.i(TAG, "Starting local diffusion core: modelDir=${resolvedDir.absolutePath}, cmd=${cmd.joinToString(" ")}")
        val pb = ProcessBuilder(cmd)
            .directory(File(nativeDir))
            .redirectErrorStream(true)
        pb.environment()["LD_LIBRARY_PATH"] = listOfNotNull(
            qnnDir?.absolutePath,
            nativeDir,
            "/system/lib64",
            "/vendor/lib64",
            "/vendor/lib64/egl"
        ).joinToString(":")
        if (qnnDir != null) {
            pb.environment()["DSP_LIBRARY_PATH"] = qnnDir.absolutePath
            pb.environment()["ADSP_LIBRARY_PATH"] =
                "${qnnDir.absolutePath};/vendor/lib/rfsa/adsp;/vendor/dsp/cdsp;/dsp"
        }

        destroyActiveProcess()
        val proc = pb.start()
        activeProcess = proc

        val tail = ArrayList<String>()
        val tailLock = Any()
        fun tailSummary(): String = synchronized(tailLock) { tail.joinToString(" | ") }

        Thread {
            try {
                BufferedReader(InputStreamReader(proc.inputStream)).use { reader ->
                    var line: String?
                    while (reader.readLine().also { line = it } != null) {
                        val trimmed = line?.trim().orEmpty()
                        if (trimmed.isNotEmpty()) {
                            Log.d(TAG, trimmed)
                            synchronized(tailLock) {
                                tail.add(trimmed)
                                if (tail.size > 12) tail.removeAt(0)
                            }
                        }
                    }
                }
            } catch (_: Throwable) { }
        }.apply {
            isDaemon = true
            name = "sd-core-drain"
            start()
        }

        val accelLabel = if (model.backend == "npu") "Snapdragon NPU" else "CPU"
        listener.onProgress(0, steps, "Loading ${model.name} on $accelLabel…")

        val deadline = System.currentTimeMillis() + 120_000L
        var healthy = false
        while (System.currentTimeMillis() < deadline) {
            if (stopRequested) {
                listener.onError("Stopped.")
                return
            }
            if (!proc.isAlive) {
                break
            }
            var hc: HttpURLConnection? = null
            try {
                hc = (URL("http://127.0.0.1:$CORE_PORT/health").openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 1000
                    readTimeout = 1000
                }
                if (hc.responseCode == 200) {
                    healthy = true
                    break
                }
            } catch (_: Throwable) {
                // Server still booting
            } finally {
                try { hc?.disconnect() } catch (_: Throwable) { }
            }
            try {
                Thread.sleep(500L)
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                listener.onError("Interrupted while starting engine.")
                return
            }
        }

        if (!healthy) {
            if (stopRequested) {
                listener.onError("Stopped.")
            } else {
                val exitInfo = if (!proc.isAlive) "exit code ${proc.exitValue()}" else "health check timed out"
                val detail = tailSummary()
                val reason = if (detail.isNotEmpty()) "$exitInfo: $detail" else exitInfo
                listener.onError("On-device engine failed to start ($reason)")
            }
            return
        }

        var conn: HttpURLConnection? = null
        try {
            val payload = JSONObject().apply {
                put("prompt", prompt)
                put("negative_prompt", negativePrompt.ifBlank { "blurry, low quality, distorted, watermark" })
                put("steps", steps.coerceIn(1, 50))
                put("cfg", cfgScale.coerceIn(0.5, 15.0))
                put("scheduler", if (model.dmd2) "lcm" else "dpm")
                put("width", width.coerceIn(128, 1024))
                put("height", height.coerceIn(128, 1024))
                put("output_format", "png")
                put("show_diffusion_process", false)
                if (seed >= 0) {
                    put("seed", seed)
                }
            }
            val payloadBytes = payload.toString().toByteArray(StandardCharsets.UTF_8)
            conn = (URL("http://127.0.0.1:$CORE_PORT/generate").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                doOutput = true
                connectTimeout = 15_000
                readTimeout = 600_000
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("Accept", "text/event-stream")
                setFixedLengthStreamingMode(payloadBytes.size)
            }
            activeConnection = conn
            conn.outputStream.use { it.write(payloadBytes) }

            val status = conn.responseCode
            if (status !in 200..299) {
                val errBody = try {
                    (conn.errorStream ?: conn.inputStream)?.bufferedReader(StandardCharsets.UTF_8)?.use { it.readText() }.orEmpty()
                } catch (_: Throwable) { "" }
                val detail = errBody.ifBlank { tailSummary() }
                listener.onError("On-device image generation failed (HTTP $status${if (detail.isNotEmpty()) ": $detail" else ""})")
                return
            }

            var completed = false
            var errored = false
            BufferedReader(InputStreamReader(conn.inputStream, StandardCharsets.UTF_8)).use { reader ->
                var line: String?
                while (reader.readLine().also { line = it } != null) {
                    if (stopRequested) {
                        listener.onError("Stopped.")
                        return
                    }
                    val trimmed = line?.trim().orEmpty()
                    if (!trimmed.startsWith("data:")) continue
                    val dataJson = trimmed.substring(5).trim()
                    if (dataJson.isEmpty()) continue
                    val obj = try {
                        JSONObject(dataJson)
                    } catch (_: Throwable) {
                        continue
                    }
                    when (obj.optString("type", "")) {
                        "progress" -> {
                            val s = obj.optInt("step", 0)
                            val tot = obj.optInt("total_steps", steps)
                            listener.onProgress(s, tot, "Sampling step $s/$tot")
                        }
                        "complete" -> {
                            val rawImg = obj.optString("image", "")
                            val cleanBase64 = rawImg.replace("\\s+".toRegex(), "")
                            if (cleanBase64.isEmpty()) {
                                listener.onError("On-device image generation returned an empty image.")
                                errored = true
                                break
                            }
                            val decoded = Base64.decode(cleanBase64, Base64.DEFAULT)
                            if (decoded.isEmpty()) {
                                listener.onError("On-device image generation returned invalid image data.")
                                errored = true
                                break
                            }
                            outFile.writeBytes(decoded)
                            if (!outFile.isFile || outFile.length() == 0L) {
                                listener.onError("Failed to save generated image to cache.")
                                errored = true
                                break
                            }
                            listener.onDone("data:image/png;base64,$cleanBase64", outFile.absolutePath)
                            completed = true
                            break
                        }
                        "error" -> {
                            val msg = obj.optString("message", obj.optString("error", "On-device generation failed."))
                            listener.onError(msg)
                            errored = true
                            break
                        }
                    }
                }
            }
            if (!completed && !errored) {
                if (stopRequested) {
                    listener.onError("Stopped.")
                } else {
                    val detail = tailSummary()
                    listener.onError(
                        if (detail.isNotEmpty()) "On-device image generation interrupted ($detail)"
                        else "On-device image generation did not return an image."
                    )
                }
            }
        } finally {
            activeConnection = null
            try { conn?.disconnect() } catch (_: Throwable) { }
        }
    }

    private fun destroyActiveProcess() {
        val proc = activeProcess ?: return
        activeProcess = null
        try {
            proc.destroy()
            if (!proc.waitFor(2, TimeUnit.SECONDS)) {
                proc.destroyForcibly()
            }
        } catch (_: Throwable) {
            try { proc.destroyForcibly() } catch (_: Throwable) { }
        }
    }

    @JvmStatic
    fun stop() {
        stopRequested = true
        try {
            activeConnection?.disconnect()
        } catch (_: Throwable) { }
        activeConnection = null
        try {
            activeProcess?.destroyForcibly()
        } catch (_: Throwable) { }
    }
}
