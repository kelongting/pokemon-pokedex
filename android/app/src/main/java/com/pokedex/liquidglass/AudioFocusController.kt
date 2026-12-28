package com.pokedex.liquidglass

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager

/**
 * 统一管理安卓媒体/语音音频焦点（minSdk=26）。
 * 在失去音频焦点或应用切入后台时回调通知上层停播 TTS 与 WebView 叫声。
 */
class AudioFocusController(
    context: Context,
    private val onFocusLost: (reason: String) -> Unit,
) {
    private val audioManager = context.applicationContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
    private val lock = Any()
    private var activeRequest: AudioFocusRequest? = null
    private var hasFocus = false

    private val focusChangeListener = AudioManager.OnAudioFocusChangeListener { focusChange ->
        when (focusChange) {
            AudioManager.AUDIOFOCUS_LOSS -> {
                synchronized(lock) { hasFocus = false }
                onFocusLost("loss")
            }
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT,
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK,
            -> {
                synchronized(lock) { hasFocus = false }
                onFocusLost("transient")
            }
            AudioManager.AUDIOFOCUS_GAIN -> {
                synchronized(lock) { hasFocus = true }
            }
        }
    }

    fun requestFocus(): Boolean {
        val am = audioManager ?: return false
        synchronized(lock) {
            val attrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build()
            val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(attrs)
                .setOnAudioFocusChangeListener(focusChangeListener)
                .build()
            activeRequest = req
            val result = am.requestAudioFocus(req)
            hasFocus = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
            return hasFocus
        }
    }

    fun abandonFocus(): Boolean {
        val am = audioManager ?: return false
        synchronized(lock) {
            val req = activeRequest
            activeRequest = null
            hasFocus = false
            if (req != null) {
                am.abandonAudioFocusRequest(req)
            }
            return true
        }
    }

    fun notifyBackgrounded() {
        abandonFocus()
        onFocusLost("background")
    }
}
