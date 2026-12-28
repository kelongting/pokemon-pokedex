package com.pokedex.liquidglass

import android.content.Context
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import org.json.JSONObject
import java.util.Locale
import java.util.UUID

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
 * 原生中文 TTS 控制器：封装 android.speech.tts.TextToSpeech + AudioFocus + 状态事件推送。
 */
class NativeTtsController(
    context: Context,
    private val audioFocusController: AudioFocusController,
    private val onStateChanged: (NativeTtsStateEvent) -> Unit,
) {
    private val appContext = context.applicationContext
    private val lock = Any()

    private var tts: TextToSpeech? = null
    private var ready = false
    private var supported = false
    private var zhAvailable = false
    private var speaking = false
    private var engineName: String? = null
    private var reason: String? = "正在初始化系统语音引擎..."
    private var activeUtteranceId: String? = null
    private var initializedRequested = false

    fun ensureInitialized() {
        synchronized(lock) {
            if (initializedRequested) return
            initializedRequested = true
            try {
                tts = TextToSpeech(appContext) { initStatus ->
                    handleInitResult(initStatus)
                }
            } catch (_: Exception) {
                ready = true
                supported = false
                zhAvailable = false
                speaking = false
                reason = "系统未安装可用的文字转语音引擎"
                emitState("error", null)
            }
        }
    }

    private fun handleInitResult(initStatus: Int) {
        synchronized(lock) {
            val engine = tts
            ready = true
            if (initStatus != TextToSpeech.SUCCESS || engine == null) {
                supported = false
                zhAvailable = false
                speaking = false
                engineName = null
                reason = "系统语音引擎初始化失败，设备可能未安装可用的文字转语音服务"
                emitState("error", null)
                return
            }

            engineName = try {
                engine.defaultEngine?.takeIf { it.isNotBlank() }
            } catch (_: Exception) {
                null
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

            if (bestLocale != null) {
                val setRes = try {
                    engine.setLanguage(bestLocale)
                } catch (_: Exception) {
                    TextToSpeech.LANG_NOT_SUPPORTED
                }
                if (setRes >= TextToSpeech.LANG_AVAILABLE) {
                    zhAvailable = true
                    supported = true
                    reason = null
                } else {
                    zhAvailable = false
                    supported = false
                    reason = "无法切换到中文语音包，请在系统设置中检查文字转语音配置"
                }
            } else {
                zhAvailable = false
                supported = false
                reason = if (bestAvailability == TextToSpeech.LANG_MISSING_DATA) {
                    "系统语音引擎缺少中文语音数据，请在系统设置中下载中文语音包"
                } else {
                    "当前系统语音引擎不支持中文朗读，请在系统设置中切换支持中文的语音引擎"
                }
            }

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
        synchronized(lock) {
            activeUtteranceId = null
            speaking = false
            try {
                tts?.stop()
                tts?.shutdown()
            } catch (_: Exception) {
            }
            tts = null
            ready = false
            initializedRequested = false
        }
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
