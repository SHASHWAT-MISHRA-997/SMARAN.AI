package ai.smaran.app

import android.content.Context
import android.util.Log
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Content
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.Conversation
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.Message
import com.google.ai.edge.litertlm.MessageCallback
import java.io.File
import java.util.concurrent.Executors

/**
 * A language model running on the phone itself - no internet, no key, no quota.
 *
 * The model file (.litertlm, from Hugging Face's litert-community) is
 * downloaded once by LocalModels; this keeps one loaded at a time, because each
 * holds gigabytes. Loading tries the GPU first (Adreno on the owner's
 * Snapdragon 8 Gen 3) and falls back to the CPU, and says which it got.
 *
 * Everything runs on one background thread: LiteRT-LM is not to be used from
 * several threads at once, and initialize() takes seconds.
 */
object LocalLlm {
    private const val TAG = "LocalLlm"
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
    }

    /** "gpu" / "cpu" of what is loaded now, or "" when nothing is. */
    @JvmStatic
    fun loadedBackend(): String = if (engine != null) backendName else ""

    @Synchronized
    private fun load(context: Context, path: String, vision: Boolean) {
        if (loadedPath == path && engine != null) return
        unload()
        val cache = File(context.cacheDir, "litertlm").apply { mkdirs() }.path
        var lastError: Throwable? = null
        for (name in listOf("gpu", "cpu")) {
            try {
                val backend = if (name == "gpu") Backend.GPU() else Backend.CPU()
                val config = if (vision) {
                    EngineConfig(modelPath = path, backend = backend, visionBackend = Backend.GPU(),
                        audioBackend = Backend.CPU(), cacheDir = cache)
                } else {
                    EngineConfig(modelPath = path, backend = backend, cacheDir = cache)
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

    /**
     * One turn. `history` is the whole conversation as plain text the page
     * built (the engine keeps no memory between calls, so a fresh conversation
     * each turn gives the same answers whichever screen asked).
     */
    @JvmStatic
    fun chat(context: Context, path: String, system: String, prompt: String, imagePath: String?,
             vision: Boolean, listener: Listener) {
        worker.execute {
            val started = System.currentTimeMillis()
            try {
                load(context, path, vision)
                val current = engine ?: throw IllegalStateException("The model is not loaded.")
                try { conversation?.close() } catch (_: Throwable) {}
                val config = ConversationConfig(systemInstruction = Contents.of(system))
                val talk = current.createConversation(config)
                conversation = talk
                val contents = if (imagePath != null && multimodal) {
                    Contents.of(Content.ImageFile(imagePath), Content.Text(prompt))
                } else {
                    Contents.of(Content.Text(prompt))
                }
                val done = java.util.concurrent.CountDownLatch(1)
                var firstAt = 0L
                talk.sendMessageAsync(contents, object : MessageCallback {
                    override fun onMessage(message: Message) {
                        if (firstAt == 0L) firstAt = System.currentTimeMillis()
                        listener.onToken(message.toString())
                    }

                    override fun onDone() {
                        val total = (System.currentTimeMillis() - started) / 1000.0
                        listener.onDone("on this phone (%s) · %.1f s".format(backendName.uppercase(), total))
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
