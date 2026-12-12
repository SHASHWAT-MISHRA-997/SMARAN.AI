package ai.smaran.app

import android.app.ActivityManager
import android.content.Context
import android.os.Debug
import android.util.Log
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Content
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.Conversation
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.ExperimentalApi
import com.google.ai.edge.litertlm.ExperimentalFlags
import com.google.ai.edge.litertlm.Message
import com.google.ai.edge.litertlm.MessageCallback
import com.google.ai.edge.litertlm.SamplerConfig
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

/**
 * A language model running on the phone itself - no internet, no key, no quota.
 *
 * The model file (.litertlm, from Hugging Face's litert-community) is
 * downloaded once by LocalModels; this keeps one loaded at a time, because each
 * holds gigabytes. Loading tries the GPU first and falls back to the CPU, and
 * says which it got.
 *
 * It runs a model the way Google AI Edge Gallery does, because the same model
 * gave clearly worse answers here (owner, 2026-11-22):
 *  - earlier turns are real user/model messages, not one block of quoted text;
 *  - Gemma's own sampling (top-k 64, top-p 0.95, temperature 1.0);
 *  - a 4096-token context;
 *  - and the engine's own measurements come back with every answer, so the
 *    app can show speed, time to first token, tokens and memory.
 *
 * Everything runs on one background thread: LiteRT-LM is not to be used from
 * several threads at once, and initialize() takes seconds.
 */
@OptIn(ExperimentalApi::class)
object LocalLlm {
    private const val TAG = "LocalLlm"
    private const val MAX_TOKENS = 4096
    private val worker = Executors.newSingleThreadExecutor()

    private var engine: Engine? = null
    private var conversation: Conversation? = null
    private var loadedPath: String? = null
    private var backendName: String = ""
    private var multimodal = false

    interface Listener {
        fun onToken(text: String)
        fun onDone(info: String)
        fun onError(message: String)
        /** "loading" while the model is put into memory (tens of seconds the
         *  first time), then "reading" while it takes in the prompt and picture,
         *  so the screen can say which - not one unchanging "Thinking...". */
        fun onStage(stage: String)
    }

    /** "gpu" / "cpu" of what is loaded now, or "" when nothing is. */
    @JvmStatic
    fun loadedBackend(): String = if (engine != null) backendName else ""

    @Synchronized
    private fun load(context: Context, path: String, vision: Boolean) {
        if (loadedPath == path && engine != null && multimodal == vision) return
        unload()
        ExperimentalFlags.enableBenchmark = true
        val cache = File(context.cacheDir, "litertlm").apply { mkdirs() }.path
        var lastError: Throwable? = null
        // Gemma's .litertlm runs on the GPU within the phone's per-app memory
        // limit. Qwen, Ministral and LFM copied ~2.4 GB into the app on the
        // GPU, and ColorOS killed the app for LOW_MEMORY the moment they
        // loaded ("khali gemma ka model kaam karta hai", owner 2026-11-24).
        // On the CPU their weights stay memory-mapped from the file.
        val isGemma = File(path).name.lowercase().startsWith("gemma")
        val order = if (isGemma) listOf("gpu", "cpu") else listOf("cpu", "gpu")
        for (name in order) {
            try {
                val backend = if (name == "gpu") Backend.GPU() else Backend.CPU()
                // Only Gemma carries an audio encoder: asking LFM2.5-VL for one
                // failed every photo with "tf_lite_audio_encoder_hw not found".
                val config = if (vision && isGemma) {
                    EngineConfig(modelPath = path, backend = backend, visionBackend = Backend.GPU(),
                        audioBackend = Backend.CPU(), maxNumTokens = MAX_TOKENS, cacheDir = cache)
                } else if (vision) {
                    // LFM's image encoder fails on the GPU delegate ("Failed to
                    // modify graph with delegate"); the CPU reads it.
                    EngineConfig(modelPath = path, backend = backend, visionBackend = Backend.CPU(),
                        maxNumTokens = MAX_TOKENS, cacheDir = cache)
                } else {
                    EngineConfig(modelPath = path, backend = backend, maxNumTokens = MAX_TOKENS, cacheDir = cache)
                }
                val created = Engine(config)
                created.initialize()
                engine = created
                backendName = name
                multimodal = vision
                loadedPath = path
                Log.i(TAG, "loaded $path on $name")
                return
            } catch (t: Throwable) {
                lastError = t
                Log.w(TAG, "could not load on $name: ${t.message}")
            }
        }
        throw IllegalStateException(lastError?.message ?: "The model could not be loaded.")
    }

    @Synchronized
    fun unload() {
        try { conversation?.close() } catch (_: Throwable) {}
        try { engine?.close() } catch (_: Throwable) {}
        conversation = null
        engine = null
        loadedPath = null
        backendName = ""
    }

    /** Earlier turns, as the engine's own user/model messages. */
    private fun historyFrom(json: String?): List<Message> {
        if (json.isNullOrBlank()) return emptyList()
        return try {
            val array = JSONArray(json)
            (0 until array.length()).mapNotNull { i ->
                val turn = array.optJSONObject(i) ?: return@mapNotNull null
                val text = turn.optString("text", "")
                if (text.isBlank()) null
                else if (turn.optString("role") == "model") Message.model(text) else Message.user(text)
            }
        } catch (_: Throwable) { emptyList() }
    }

    /** What the engine measured, plus this app's memory - for the stats under an answer. */
    private fun statsOf(context: Context, talk: Conversation, seconds: Double): String {
        val stats = JSONObject()
            .put("backend", backendName)
            .put("seconds", seconds)
            .put("maxTokens", MAX_TOKENS)
        try {
            val info = talk.getBenchmarkInfo()
            stats.put("ttft", info.timeToFirstTokenInSecond)
                .put("prefillTokens", info.lastPrefillTokenCount)
                .put("decodeTokens", info.lastDecodeTokenCount)
                .put("prefillSpeed", info.lastPrefillTokensPerSecond)
                .put("decodeSpeed", info.lastDecodeTokensPerSecond)
            if (info.maxNumTokens > 0) stats.put("maxTokens", info.maxNumTokens)
        } catch (t: Throwable) {
            Log.w(TAG, "no benchmark info: ${t.message}")
        }
        try {
            val mine = Debug.MemoryInfo().also { Debug.getMemoryInfo(it) }
            val usedMb = mine.totalPss / 1024
            val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            val total = ActivityManager.MemoryInfo().also { am.getMemoryInfo(it) }.totalMem
            stats.put("ramMb", usedMb)
            if (total > 0) stats.put("ramPercent", Math.round(usedMb * 1024.0 * 1024.0 * 100.0 / total))
        } catch (_: Throwable) {}
        return stats.toString()
    }

    /**
     * One turn. `historyJson` is the earlier turns as [{role: user|model, text}];
     * `audioPath` a recorded WAV clip that is the message itself (models that
     * take audio, as in Edge Gallery's "Ask audio").
     */
    @JvmStatic
    fun chat(context: Context, path: String, system: String, historyJson: String?, prompt: String,
             imagePath: String?, audioPath: String?, vision: Boolean, listener: Listener) {
        worker.execute {
            val started = System.currentTimeMillis()
            try {
                val want = vision || audioPath != null
                val ready = loadedPath == path && engine != null && multimodal == want
                if (!ready) listener.onStage("loading")
                load(context, path, want)
                listener.onStage("reading")
                val current = engine ?: throw IllegalStateException("The model is not loaded.")
                try { conversation?.close() } catch (_: Throwable) {}
                val config = ConversationConfig(
                    systemInstruction = if (system.isBlank()) null else Contents.of(system),
                    initialMessages = historyFrom(historyJson),
                    samplerConfig = SamplerConfig(topK = 64, topP = 0.95, temperature = 1.0, seed = 0),
                )
                val talk = current.createConversation(config)
                conversation = talk
                val parts = mutableListOf<Content>()
                if (imagePath != null && multimodal) parts.add(Content.ImageFile(imagePath))
                if (audioPath != null && multimodal) parts.add(Content.AudioFile(audioPath))
                if (prompt.isNotBlank() || parts.isEmpty()) parts.add(Content.Text(prompt))
                val contents = Contents.of(*parts.toTypedArray())
                val done = java.util.concurrent.CountDownLatch(1)
                talk.sendMessageAsync(contents, object : MessageCallback {
                    override fun onMessage(message: Message) {
                        listener.onToken(message.toString())
                    }

                    override fun onDone() {
                        val total = (System.currentTimeMillis() - started) / 1000.0
                        listener.onDone(statsOf(context, talk, total))
                        done.countDown()
                    }

                    override fun onError(throwable: Throwable) {
                        listener.onError(throwable.message ?: "The model stopped.")
                        done.countDown()
                    }
                })
                done.await()
            } catch (t: Throwable) {
                Log.w(TAG, "chat failed", t)
                listener.onError(t.message ?: "The model could not run.")
            }
        }
    }

    /** Stop the answer being written now. */
    @JvmStatic
    fun stop() {
        try { conversation?.cancelProcess() } catch (_: Throwable) {}
    }
}
