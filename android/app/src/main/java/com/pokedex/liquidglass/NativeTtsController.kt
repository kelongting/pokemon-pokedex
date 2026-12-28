package com.pokedex.liquidglass

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import org.json.JSONObject
import java.util.Locale
import java.util.UUID
import java.util.concurrent.atomic.AtomicReference

data class NativeTtsStatus(
    val ready: Boolean,
    val supported: Boolean,
    val zhAvailable: Boolean,
    val speaking: Boolean,
    val engineName: String?,
    val reason: String?,
) {
    fun toJsonObject(): JSONObject {
        val obj = JSONObject()
        obj.put("ready", ready)
        obj.put("supported", supported)
        obj.put("zhAvailable", zhAvailable)
        obj.put("speaking", speaking)
        obj.put("engineName", engineName ?: JSONObject.NULL)
        obj.put("reason", reason ?: JSONObject.NULL)
        return obj
    }
}

data class NativeTtsStateEvent(
    val status: String,
    val utteranceId: String?,
    val speaking: Boolean,
    val supported: Boolean,
    val reason: String?,
) {
    fun toJsonObject(): JSONObject {
        val obj = JSONObject()
        obj.put("status", status)
        if (utteranceId != null) {
            obj.put("utteranceId", utteranceId)
        }
        obj.put("speaking", speaking)
        obj.put("supported", supported)
        obj.put("reason", reason ?: JSONObject.NULL)
        return obj
    }
}

sealed class SpeakResult {
    data class Started(val utteranceId: String) : SpeakResult()
    data class Failed(val errorCode: String, val message: String) : SpeakResult()
}

/**
 * 构建待回退的已安装 TTS 引擎包名队列（去重保序，跳过默认引擎及已尝试项）。
 */
internal fun buildFallbackEngineQueue(
    defaultEngine: String?,
    installedPackages: List<String>,
    triedPackages: Set<String>,
): List<String> {
    val normalizedDefault = defaultEngine?.trim()?.takeIf { it.isNotEmpty() }
    val normalizedTried = triedPackages.mapNotNull { it.trim().takeIf(String::isNotEmpty) }.toSet()
    val seen = LinkedHashSet<String>()
    for (rawPkg in installedPackages) {
        val pkg = rawPkg.trim()
        if (pkg.isEmpty()) continue
        if (pkg == normalizedDefault) continue
        if (pkg in normalizedTried) continue
        seen.add(pkg)
    }
    return seen.toList()
}

/**
 * 判定当前是否应当发起（或冷却后自动重试）TTS 引擎初始化。
 */
internal fun shouldRetryInit(
    initializing: Boolean,
    ready: Boolean,
    supported: Boolean,
    zhAvailable: Boolean,
    lastFailedAtMs: Long,
    nowMs: Long,
    cooldownMs: Long = NativeTtsController.RETRY_COOLDOWN_MS,
): Boolean {
    if (initializing) return false
    if (supported && zhAvailable) return false
    if (!ready) return true
    if (lastFailedAtMs <= 0L) return true
    return nowMs - lastFailedAtMs >= cooldownMs
}

/**
 * 原生中文 TTS 控制器：封装 android.speech.tts.TextToSpeech + 包可见性多引擎自动回退 + 冷却重试 + AudioFocus。
 */
class NativeTtsController(
    context: Context,
    private val audioFocusController: AudioFocusController,
    private val onStateChanged: (NativeTtsStateEvent) -> Unit,
    private val clockMs: () -> Long = { System.currentTimeMillis() },
) {
    companion object {
        const val RETRY_COOLDOWN_MS = 3_000L
        private const val REASON_PRIORITY_NONE = 0
        private const val REASON_PRIORITY_INIT_FAIL = 1
        private const val REASON_PRIORITY_LANG_UNSUPPORTED = 2
        private const val REASON_PRIORITY_SET_LANG_FAIL = 3
        private const val REASON_PRIORITY_MISSING_DATA = 4
    }

    private val appContext = context.applicationContext
    private val lock = Any()

    private var tts: TextToSpeech? = null
    private var ready = false
    private var initializing = false
    private var supported = false
    private var zhAvailable = false
    private var speaking = false
    private var engineName: String? = null
    private var reason: String? = "正在初始化系统语音引擎..."
    private var activeUtteranceId: String? = null
    private var lastFailedAtMs = 0L

    private var attemptSeq = 0L
    private var activeAttemptId = 0L
    private val triedPackages = LinkedHashSet<String>()
    private val fallbackQueue = ArrayDeque<String>()
    private var bestFailureReason: String? = null
    private var bestFailurePriority = REASON_PRIORITY_NONE
    private var installedEnginePackagesCache: List<String> = emptyList()

    fun ensureInitialized() {
        val nextAttemptId: Long
        synchronized(lock) {
            if (!shouldRetryInit(initializing, ready, supported, zhAvailable, lastFailedAtMs, clockMs())) {
                return
            }
            nextAttemptId = beginNewRoundLocked()
        }
        startEngineAttempt(nextAttemptId, targetPackage = null)
    }

    private fun beginNewRoundLocked(): Long {
        ready = false
        initializing = true
        supported = false
        zhAvailable = false
        speaking = false
        activeUtteranceId = null
        engineName = null
        reason = "正在初始化系统语音引擎..."
        triedPackages.clear()
        fallbackQueue.clear()
        bestFailureReason = null
        bestFailurePriority = REASON_PRIORITY_NONE
        installedEnginePackagesCache = emptyList()
        attemptSeq += 1L
        activeAttemptId = attemptSeq
        return activeAttemptId
    }

    private fun startEngineAttempt(attemptId: Long, targetPackage: String?) {
        val localEngineRef = AtomicReference<TextToSpeech?>(null)
        val pendingEarlyStatus = AtomicReference<Int?>(null)

        val listener = TextToSpeech.OnInitListener { initStatus ->
            val created = localEngineRef.get()
            if (created == null) {
                pendingEarlyStatus.set(initStatus)
                return@OnInitListener
            }
            handleInitResult(attemptId, targetPackage, created, initStatus)
        }

        val engine = try {
            if (targetPackage.isNullOrBlank()) {
                TextToSpeech(appContext, listener)
            } else {
                TextToSpeech(appContext, listener, targetPackage)
            }
        } catch (_: Exception) {
            handleAttemptFailure(
                attemptId = attemptId,
                targetPackage = targetPackage,
                failedEngine = null,
                reportedDefaultEngine = null,
                failureReason = "系统语音引擎初始化失败，设备可能未安装可用的文字转语音服务",
                priority = REASON_PRIORITY_INIT_FAIL,
            )
            return
        }

        localEngineRef.set(engine)

        val stale = synchronized(lock) {
            if (attemptId != activeAttemptId) {
                true
            } else {
                tts = engine
                false
            }
        }

        if (stale) {
            safelyShutdownEngine(engine)
            return
        }

        val earlyStatus = pendingEarlyStatus.getAndSet(null)
        if (earlyStatus != null) {
            handleInitResult(attemptId, targetPackage, engine, earlyStatus)
        }
    }

    private fun handleInitResult(
        attemptId: Long,
        targetPackage: String?,
        engine: TextToSpeech,
        initStatus: Int,
    ) {
        val stillActive = synchronized(lock) { attemptId == activeAttemptId }
        if (!stillActive) {
            safelyShutdownEngine(engine)
            return
        }

        val reportedDefaultEngine = try {
            engine.defaultEngine?.takeIf { it.isNotBlank() }
        } catch (_: Exception) {
            null
        }

        if (initStatus != TextToSpeech.SUCCESS) {
            handleAttemptFailure(
                attemptId = attemptId,
                targetPackage = targetPackage,
                failedEngine = engine,
                reportedDefaultEngine = reportedDefaultEngine,
                failureReason = "系统语音引擎初始化失败，请检查系统设置中的文字转语音输出",
                priority = REASON_PRIORITY_INIT_FAIL,
            )
            return
        }

        val candidates = listOf(Locale.SIMPLIFIED_CHINESE, Locale.CHINA, Locale.CHINESE)
        var bestLocale: Locale? = null
        var bestAvailability = TextToSpeech.LANG_NOT_SUPPORTED
        for (locale in candidates) {
            val avail = try {
                engine.isLanguageAvailable(locale)
            } catch (_: Exception) {
                TextToSpeech.LANG_NOT_SUPPORTED
            }
            if (avail >= TextToSpeech.LANG_AVAILABLE) {
                bestLocale = locale
                bestAvailability = avail
                break
            }
            if (avail == TextToSpeech.LANG_MISSING_DATA) {
                bestAvailability = TextToSpeech.LANG_MISSING_DATA
            }
        }

        if (bestLocale == null) {
            val (msg, priority) = if (bestAvailability == TextToSpeech.LANG_MISSING_DATA) {
                "系统语音引擎缺少中文语音数据，请在系统设置中下载中文语音包" to REASON_PRIORITY_MISSING_DATA
            } else {
                "当前系统语音引擎不支持中文朗读，请在系统设置中切换支持中文的语音引擎" to REASON_PRIORITY_LANG_UNSUPPORTED
            }
            handleAttemptFailure(
                attemptId = attemptId,
                targetPackage = targetPackage,
                failedEngine = engine,
                reportedDefaultEngine = reportedDefaultEngine,
                failureReason = msg,
                priority = priority,
            )
            return
        }

        val setRes = try {
            engine.setLanguage(bestLocale)
        } catch (_: Exception) {
            TextToSpeech.LANG_NOT_SUPPORTED
        }

        if (setRes < TextToSpeech.LANG_AVAILABLE) {
            handleAttemptFailure(
                attemptId = attemptId,
                targetPackage = targetPackage,
                failedEngine = engine,
                reportedDefaultEngine = reportedDefaultEngine,
                failureReason = "无法切换到中文语音包，请在系统设置中检查文字转语音配置",
                priority = REASON_PRIORITY_SET_LANG_FAIL,
            )
            return
        }

        synchronized(lock) {
            if (attemptId != activeAttemptId) {
                safelyShutdownEngine(engine)
                return
            }

            tts = engine
            ready = true
            initializing = false
            zhAvailable = true
            supported = true
            engineName = targetPackage?.takeIf { it.isNotBlank() } ?: reportedDefaultEngine
            reason = null
            lastFailedAtMs = 0L

            engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {
                    synchronized(lock) {
                        if (utteranceId != null && utteranceId != activeUtteranceId) return
                        speaking = true
                        emitState("start", utteranceId)
                    }
                }

                override fun onDone(utteranceId: String?) {
                    synchronized(lock) {
                        if (utteranceId != null && utteranceId != activeUtteranceId) return
                        activeUtteranceId = null
                        speaking = false
                        audioFocusController.abandonFocus()
                        emitState("done", utteranceId)
                    }
                }

                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) {
                    handleUtteranceError(utteranceId)
                }

                override fun onError(utteranceId: String?, errorCode: Int) {
                    handleUtteranceError(utteranceId)
                }

                override fun onStop(utteranceId: String?, interrupted: Boolean) {
                    synchronized(lock) {
                        if (utteranceId != null && utteranceId != activeUtteranceId) return
                        activeUtteranceId = null
                        speaking = false
                        emitState("stopped", utteranceId)
                    }
                }
            })

            emitState("ready", null)
        }
    }

    private fun handleAttemptFailure(
        attemptId: Long,
        targetPackage: String?,
        failedEngine: TextToSpeech?,
        reportedDefaultEngine: String?,
        failureReason: String,
        priority: Int,
    ) {
        val nextPackage: String?
        val nextAttemptId: Long
        var finalizedError = false

        val needDiscover = synchronized(lock) {
            attemptId == activeAttemptId && targetPackage == null && installedEnginePackagesCache.isEmpty()
        }
        val discoveredPackages = if (needDiscover) discoverInstalledTtsEngines() else null

        synchronized(lock) {
            if (attemptId != activeAttemptId) {
                safelyShutdownEngine(failedEngine)
                return
            }

            if (tts === failedEngine) {
                tts = null
            }

            if (priority >= bestFailurePriority) {
                bestFailurePriority = priority
                bestFailureReason = failureReason
            }

            if (!targetPackage.isNullOrBlank()) {
                triedPackages.add(targetPackage)
            }
            if (!reportedDefaultEngine.isNullOrBlank()) {
                triedPackages.add(reportedDefaultEngine)
            }

            if (discoveredPackages != null) {
                installedEnginePackagesCache = discoveredPackages
                val queued = buildFallbackEngineQueue(
                    defaultEngine = reportedDefaultEngine,
                    installedPackages = discoveredPackages,
                    triedPackages = triedPackages,
                )
                for (pkg in queued) {
                    if (pkg !in fallbackQueue) {
                        fallbackQueue.addLast(pkg)
                    }
                }
            }

            nextPackage = fallbackQueue.removeFirstOrNull()
            if (nextPackage != null) {
                triedPackages.add(nextPackage)
                attemptSeq += 1L
                activeAttemptId = attemptSeq
                nextAttemptId = activeAttemptId
            } else {
                ready = true
                initializing = false
                supported = false
                zhAvailable = false
                speaking = false
                activeUtteranceId = null
                engineName = null
                lastFailedAtMs = clockMs()
                reason = if (installedEnginePackagesCache.isEmpty()) {
                    "设备未安装可用的文字转语音服务，请在系统设置中安装或启用语音引擎"
                } else {
                    bestFailureReason ?: "系统语音引擎初始化失败，请检查系统设置中的文字转语音输出"
                }
                nextAttemptId = 0L
                finalizedError = true
            }
        }

        safelyShutdownEngine(failedEngine)

        if (nextPackage != null) {
            startEngineAttempt(nextAttemptId, nextPackage)
        } else if (finalizedError) {
            emitState("error", null)
        }
    }

    private fun discoverInstalledTtsEngines(): List<String> {
        return try {
            val intent = Intent(TextToSpeech.Engine.INTENT_ACTION_TTS_SERVICE)
            val pm = appContext.packageManager
            val resolved = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.queryIntentServices(intent, PackageManager.ResolveInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                pm.queryIntentServices(intent, 0)
            }
            val result = LinkedHashSet<String>()
            for (info in resolved) {
                val pkg = info.serviceInfo?.packageName?.trim()
                if (!pkg.isNullOrEmpty()) {
                    result.add(pkg)
                }
            }
            result.toList()
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun safelyShutdownEngine(engine: TextToSpeech?) {
        if (engine == null) return
        try {
            engine.stop()
            engine.shutdown()
        } catch (_: Exception) {
        }
    }

    private fun handleUtteranceError(utteranceId: String?) {
        synchronized(lock) {
            if (utteranceId != null && utteranceId != activeUtteranceId) return
            activeUtteranceId = null
            speaking = false
            audioFocusController.abandonFocus()
            onStateChanged(
                NativeTtsStateEvent(
                    status = "error",
                    utteranceId = utteranceId,
                    speaking = false,
                    supported = supported,
                    reason = "语音朗读播放失败",
                ),
            )
        }
    }

    fun getStatus(): NativeTtsStatus {
        ensureInitialized()
        synchronized(lock) {
            return NativeTtsStatus(
                ready = ready,
                supported = supported,
                zhAvailable = zhAvailable,
                speaking = speaking,
                engineName = engineName,
                reason = reason,
            )
        }
    }

    fun speak(text: String, rate: Float?, pitch: Float?): SpeakResult {
        ensureInitialized()
        val cleanText = text.trim()
        if (cleanText.isEmpty()) {
            return SpeakResult.Failed("TTS_SPEAK_FAILED", "朗读文本不能为空")
        }

        synchronized(lock) {
            if (initializing) {
                return SpeakResult.Failed(
                    "TTS_INITIALIZING",
                    "正在重新连接系统语音引擎，请稍候再点一次朗读",
                )
            }
            val engine = tts
            if (!ready || !supported || !zhAvailable || engine == null) {
                return SpeakResult.Failed(
                    "TTS_UNAVAILABLE",
                    reason ?: "系统中文语音朗读暂不可用",
                )
            }

            audioFocusController.requestFocus()
            val safeRate = (rate ?: 1.0f).coerceIn(0.5f, 2.0f)
            val safePitch = (pitch ?: 1.0f).coerceIn(0.5f, 2.0f)
            engine.setSpeechRate(safeRate)
            engine.setPitch(safePitch)

            val utteranceId = "tts-${UUID.randomUUID().toString().replace("-", "").take(12)}"
            activeUtteranceId = utteranceId

            val res = try {
                engine.speak(cleanText, TextToSpeech.QUEUE_FLUSH, null, utteranceId)
            } catch (_: Exception) {
                TextToSpeech.ERROR
            }

            if (res != TextToSpeech.SUCCESS) {
                activeUtteranceId = null
                speaking = false
                audioFocusController.abandonFocus()
                return SpeakResult.Failed("TTS_SPEAK_FAILED", "启动系统语音朗读失败")
            }

            speaking = true
            return SpeakResult.Started(utteranceId)
        }
    }

    fun stop(): Boolean {
        synchronized(lock) {
            val wasSpeaking = speaking || activeUtteranceId != null
            val stoppedId = activeUtteranceId
            activeUtteranceId = null
            speaking = false
            try {
                tts?.stop()
            } catch (_: Exception) {
            }
            audioFocusController.abandonFocus()
            if (wasSpeaking) {
                emitState("stopped", stoppedId)
            }
            return true
        }
    }

    fun shutdown() {
        val engineToShutdown: TextToSpeech?
        synchronized(lock) {
            attemptSeq += 1L
            activeAttemptId = attemptSeq
            activeUtteranceId = null
            speaking = false
            ready = false
            initializing = false
            lastFailedAtMs = 0L
            triedPackages.clear()
            fallbackQueue.clear()
            engineToShutdown = tts
            tts = null
        }
        safelyShutdownEngine(engineToShutdown)
    }

    private fun emitState(status: String, utteranceId: String?) {
        onStateChanged(
            NativeTtsStateEvent(
                status = status,
                utteranceId = utteranceId,
                speaking = speaking,
                supported = supported,
                reason = reason,
            ),
        )
    }
}
