package com.pokedex.liquidglass

import android.content.Context
import android.content.Intent
import androidx.webkit.WebViewCompat

data class WebViewCheckResult(
    val allowed: Boolean,
    val packageName: String,
    val versionName: String,
    val majorVersion: Int,
    val isDebugOverridden: Boolean = false,
)

/**
 * 冷启动 WebView 版本检测器（要求 Chromium 111+）。
 * 仅在 BuildConfig.DEBUG 下支持通过 Intent extra 或 SharedPreferences 的 debug_force_webview_major 覆盖主版本号用于 T01 验证。
 */
object WebViewVersionGuard {
    const val MIN_WEBVIEW_MAJOR = 111
    const val DEBUG_PREFS_NAME = "pokedex_debug_prefs"
    const val DEBUG_EXTRA_FORCE_MAJOR = "debug_force_webview_major"
    const val DEFAULT_WEBVIEW_PACKAGE = "com.google.android.webview"

    fun parseMajorVersion(versionName: String?): Int {
        if (versionName.isNullOrBlank()) return 0
        return versionName.trim().substringBefore('.').toIntOrNull() ?: 0
    }

    fun evaluate(
        packageName: String?,
        versionName: String?,
        debugForcedMajor: Int? = null,
    ): WebViewCheckResult {
        val resolvedPkg = packageName?.trim().orEmpty()
        val resolvedVersion = versionName?.trim().orEmpty()
        val parsedMajor = parseMajorVersion(resolvedVersion)

        val effectiveMajor = debugForcedMajor ?: parsedMajor
        val overridden = debugForcedMajor != null
        val allowed = if (overridden) {
            effectiveMajor >= MIN_WEBVIEW_MAJOR
        } else {
            resolvedPkg.isNotEmpty() && effectiveMajor >= MIN_WEBVIEW_MAJOR
        }

        return WebViewCheckResult(
            allowed = allowed,
            packageName = resolvedPkg.ifEmpty { DEFAULT_WEBVIEW_PACKAGE },
            versionName = if (overridden) "$effectiveMajor.0.0-debug-override ($resolvedVersion)" else resolvedVersion,
            majorVersion = effectiveMajor,
            isDebugOverridden = overridden,
        )
    }

    fun check(context: Context, intent: Intent?): WebViewCheckResult {
        val pkgInfo = try {
            WebViewCompat.getCurrentWebViewPackage(context)
        } catch (_: Exception) {
            null
        }

        var forcedMajor: Int? = null
        if (BuildConfig.DEBUG) {
            if (intent != null && intent.hasExtra(DEBUG_EXTRA_FORCE_MAJOR)) {
                val fromIntent = intent.getIntExtra(DEBUG_EXTRA_FORCE_MAJOR, -1)
                if (fromIntent >= 0) {
                    forcedMajor = fromIntent
                }
            }
            if (forcedMajor == null) {
                val prefs = context.getSharedPreferences(DEBUG_PREFS_NAME, Context.MODE_PRIVATE)
                if (prefs.contains(DEBUG_EXTRA_FORCE_MAJOR)) {
                    val fromPrefs = prefs.getInt(DEBUG_EXTRA_FORCE_MAJOR, -1)
                    if (fromPrefs >= 0) {
                        forcedMajor = fromPrefs
                    }
                }
            }
        }

        return evaluate(
            packageName = pkgInfo?.packageName,
            versionName = pkgInfo?.versionName,
            debugForcedMajor = forcedMajor,
        )
    }
}
