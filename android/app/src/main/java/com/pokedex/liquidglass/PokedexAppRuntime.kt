package com.pokedex.liquidglass

import android.content.Context
import android.os.StatFs
import org.json.JSONObject
import java.io.File
import java.lang.ref.WeakReference

data class WindowInsetsSnapshot(
    val top: Double = 0.0,
    val bottom: Double = 0.0,
    val left: Double = 0.0,
    val right: Double = 0.0,
    val imeBottom: Double = 0.0,
    val imeVisible: Boolean = false,
) {
    fun toJsonObject(): JSONObject {
        val obj = JSONObject()
        obj.put("top", top)
        obj.put("bottom", bottom)
        obj.put("left", left)
        obj.put("right", right)
        obj.put("imeBottom", imeBottom)
        obj.put("imeVisible", imeVisible)
        return obj
    }
}

/**
 * 进程级共享原生运行时，统一协调单容器存储、400 MiB LRU 缓存、媒体处理器、TTS/音频焦点与前台导入服务。
 */
class PokedexAppRuntime private constructor(private val appContext: Context) {
    val mediaPackStore: MediaPackStore = MediaPackStore(File(appContext.filesDir, "media-packs"))
    val onlineMediaCache: OnlineMediaCache = OnlineMediaCache(File(appContext.cacheDir, "media-cache"))

    val assetManifestRepository: AssetManifestRepository = AssetManifestRepository(
        listOf(
            {
                try {
                    appContext.assets.open("public/data/battle-media-manifest.json")
                } catch (_: Exception) {
                    null
                }
            },
            {
                try {
                    appContext.assets.open("public/data/item-media-manifest.json")
                } catch (_: Exception) {
                    null
                }
            },
            {
                try {
                    appContext.assets.open("public/data/location-media-manifest.json")
                } catch (_: Exception) {
                    null
                }
            },
        ),
    )

    val mediaRequestHandler: MediaRequestHandler = MediaRequestHandler(
        mediaPackStore = mediaPackStore,
        onlineMediaCache = onlineMediaCache,
        assetManifestRepository = assetManifestRepository,
    )

    val audioFocusController: AudioFocusController = AudioFocusController(
        context = appContext,
        onFocusLost = { reason ->
            if (reason != "background") {
                ttsController.stop()
            }
            dispatchEvent("audioFocusLost", JSONObject().put("reason", reason))
        },
    )

    val ttsController: NativeTtsController = NativeTtsController(
        context = appContext,
        audioFocusController = audioFocusController,
        onStateChanged = { state ->
            dispatchEvent("ttsState", state.toJsonObject())
        },
    )

    val importManager: MediaPackImportManager = MediaPackImportManager(
        mediaPackStore = mediaPackStore,
        availableBytesProvider = { queryAvailableInternalBytes() },
        onProgressEvent = { status ->
            dispatchEvent("mediaPackProgress", status.toJsonObject())
        },
        onPackUpdatedEvent = { packVersion, hasPack, fileCount, totalBytes ->
            val payload = JSONObject()
                .put("packVersion", packVersion)
                .put("hasPack", hasPack)
                .put("fileCount", fileCount)
                .put("totalBytes", totalBytes)
            dispatchEvent("packUpdated", payload)
        },
        onKeepScreenOnChanged = { keepOn ->
            activityRef.get()?.setKeepScreenOn(keepOn)
        },
    )

    @Volatile
    private var activityRef: WeakReference<MainActivity?> = WeakReference(null)

    @Volatile
    private var pluginRef: WeakReference<PokedexNativePlugin?> = WeakReference(null)

    @Volatile
    var latestWindowInsets: WindowInsetsSnapshot = WindowInsetsSnapshot()
        private set

    fun attachActivity(activity: MainActivity) {
        activityRef = WeakReference(activity)
        if (importManager.isImporting()) {
            activity.setKeepScreenOn(true)
        }
    }

    fun detachActivity(activity: MainActivity) {
        if (activityRef.get() === activity) {
            activityRef = WeakReference(null)
        }
    }

    fun getCurrentActivity(): MainActivity? = activityRef.get()

    fun attachPlugin(plugin: PokedexNativePlugin) {
        pluginRef = WeakReference(plugin)
    }

    fun detachPlugin(plugin: PokedexNativePlugin) {
        if (pluginRef.get() === plugin) {
            pluginRef = WeakReference(null)
        }
    }

    fun updateWindowInsets(next: WindowInsetsSnapshot) {
        val prev = latestWindowInsets
        latestWindowInsets = next
        if (prev != next) {
            dispatchEvent("windowInsetsChanged", next.toJsonObject())
        }
    }

    fun dispatchHardwareBack(imeWasOpen: Boolean) {
        dispatchEvent("hardwareBackPressed", JSONObject().put("imeWasOpen", imeWasOpen))
    }

    fun onAppBackgrounded() {
        ttsController.stop()
        audioFocusController.notifyBackgrounded()
    }

    fun dispatchEvent(eventName: String, payload: JSONObject) {
        pluginRef.get()?.emitNativeEvent(eventName, payload)
    }

    fun queryAvailableInternalBytes(): Long {
        return try {
            StatFs(appContext.filesDir.absolutePath).availableBytes
        } catch (_: Exception) {
            0L
        }
    }

    fun queryTotalInternalBytes(): Long {
        return try {
            StatFs(appContext.filesDir.absolutePath).totalBytes
        } catch (_: Exception) {
            0L
        }
    }

    companion object {
        @Volatile
        private var instance: PokedexAppRuntime? = null

        fun getInstance(context: Context): PokedexAppRuntime {
            val existing = instance
            if (existing != null) return existing
            return synchronized(this) {
                instance ?: PokedexAppRuntime(context.applicationContext).also { instance = it }
            }
        }
    }
}
