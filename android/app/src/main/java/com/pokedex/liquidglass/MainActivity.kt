package com.pokedex.liquidglass

import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.getcapacitor.BridgeActivity
import kotlin.math.max
import kotlin.math.round

class MainActivity : BridgeActivity() {

    private var webViewBlocked = false

    override fun onCreate(savedInstanceState: Bundle?) {
        // 1. 最早阶段检测 WebView 主版本（Chromium >= 111）；不满足时拦截且绝不启动 Capacitor Bridge 或主 WebView
        val webViewCheck = WebViewVersionGuard.check(this, intent)
        if (!webViewCheck.allowed) {
            webViewBlocked = true
            super.onCreate(savedInstanceState)
            runCatching { enableEdgeToEdge() }
            showWebViewBlockedScreen(webViewCheck)
            return
        }

        // 2. 严格先注册原生插件，再调用 super.onCreate 启动 Capacitor Bridge
        registerPlugin(PokedexNativePlugin::class.java)
        super.onCreate(savedInstanceState)

        runCatching { enableEdgeToEdge() }
        WindowCompat.setDecorFitsSystemWindows(window, false)

        val runtime = PokedexAppRuntime.getInstance(applicationContext)
        runtime.attachActivity(this)

        // 3. 挂载继承 BridgeWebViewClient 的原生媒体拦截器
        bridge?.let { capBridge ->
            capBridge.setWebViewClient(
                PokedexMediaInterceptor(
                    bridge = capBridge,
                    mediaRequestHandler = runtime.mediaRequestHandler,
                ),
            )
        }

        // 4. 监听 WindowInsets（系统栏 + 异形屏安全区 + IME 软键盘），转为 CSS px 推送给前端
        setupWindowInsetsListener(runtime)

        // 5. 注册系统返回键拦截：IME 打开时优先关闭键盘，否则发 hardwareBackPressed 给前端 LIFO 返回栈
        setupHardwareBackHandler(runtime)
    }

    override fun setContentView(layoutResID: Int) {
        if (webViewBlocked && layoutResID == com.getcapacitor.android.R.layout.capacitor_bridge_layout_main) {
            // WebView 版本不足时禁止 inflate CapacitorWebView 布局
            return
        }
        super.setContentView(layoutResID)
    }

    override fun load() {
        if (webViewBlocked) {
            // WebView 版本不足时禁止创建 Capacitor Bridge
            return
        }
        super.load()
    }

    override fun onStop() {
        super.onStop()
        if (!webViewBlocked) {
            PokedexAppRuntime.getInstance(applicationContext).onAppBackgrounded()
        }
    }

    override fun onDestroy() {
        if (!webViewBlocked) {
            PokedexAppRuntime.getInstance(applicationContext).detachActivity(this)
        }
        super.onDestroy()
    }

    fun setKeepScreenOn(keepOn: Boolean) {
        runOnUiThread {
            if (keepOn) {
                window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            } else {
                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }
    }

    fun applySystemBarsStyle(isDark: Boolean, headerBgHex: String?, navBgHex: String?) {
        runOnUiThread {
            val controller = WindowInsetsControllerCompat(window, window.decorView)
            controller.isAppearanceLightStatusBars = !isDark
            controller.isAppearanceLightNavigationBars = !isDark

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                window.isNavigationBarContrastEnforced = false
            }

            if (Build.VERSION.SDK_INT < 35) {
                @Suppress("DEPRECATION")
                window.statusBarColor = parseHexColorOrTransparent(headerBgHex)
                @Suppress("DEPRECATION")
                window.navigationBarColor = parseHexColorOrTransparent(navBgHex ?: headerBgHex)
            }
        }
    }

    private fun setupWindowInsetsListener(runtime: PokedexAppRuntime) {
        val decorView = window.decorView
        ViewCompat.setOnApplyWindowInsetsListener(decorView) { view, insets ->
            val density = resources.displayMetrics.density.coerceAtLeast(1f)
            val sysBars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            val cutout = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
            val imeInsets = insets.getInsets(WindowInsetsCompat.Type.ime())
            val imeVisible = insets.isVisible(WindowInsetsCompat.Type.ime())

            val topPx = max(sysBars.top, cutout.top)
            val bottomPx = max(sysBars.bottom, cutout.bottom)
            val leftPx = max(sysBars.left, cutout.left)
            val rightPx = max(sysBars.right, cutout.right)

            val snapshot = WindowInsetsSnapshot(
                top = toCssPx(topPx, density),
                bottom = toCssPx(bottomPx, density),
                left = toCssPx(leftPx, density),
                right = toCssPx(rightPx, density),
                imeBottom = toCssPx(if (imeVisible) imeInsets.bottom else 0, density),
                imeVisible = imeVisible,
            )
            runtime.updateWindowInsets(snapshot)
            ViewCompat.onApplyWindowInsets(view, insets)
        }
        ViewCompat.requestApplyInsets(decorView)
    }

    private fun setupHardwareBackHandler(runtime: PokedexAppRuntime) {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    val rootInsets = ViewCompat.getRootWindowInsets(window.decorView)
                    val imeOpen = rootInsets?.isVisible(WindowInsetsCompat.Type.ime()) == true
                    if (imeOpen) {
                        WindowInsetsControllerCompat(window, window.decorView)
                            .hide(WindowInsetsCompat.Type.ime())
                        val imm = getSystemService(INPUT_METHOD_SERVICE) as? InputMethodManager
                        val token = currentFocus?.windowToken ?: window.decorView.windowToken
                        imm?.hideSoftInputFromWindow(token, 0)
                        return
                    }
                    runtime.dispatchHardwareBack(imeWasOpen = false)
                }
            },
        )
    }

    private fun showWebViewBlockedScreen(check: WebViewCheckResult) {
        super.setContentView(R.layout.activity_webview_blocked)
        val detailsView = findViewById<TextView>(R.id.webviewBlockedDetails)
        val updateBtn = findViewById<Button>(R.id.btnUpdateWebView)
        val exitBtn = findViewById<Button>(R.id.btnExitApp)

        val currentVersionText = check.versionName.ifBlank { "未检测到系统 WebView" }
        detailsView.text = buildString {
            appendLine("当前 WebView 包名：${check.packageName}")
            appendLine("当前 WebView 版本：$currentVersionText（主版本 ${check.majorVersion}）")
            append("最低要求版本：Chromium ${WebViewVersionGuard.MIN_WEBVIEW_MAJOR} 及以上")
        }

        updateBtn.setOnClickListener {
            val targetPkg = check.packageName.ifBlank { WebViewVersionGuard.DEFAULT_WEBVIEW_PACKAGE }
            val marketIntent = Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$targetPkg"))
            val webIntent = Intent(
                Intent.ACTION_VIEW,
                Uri.parse("https://play.google.com/store/apps/details?id=$targetPkg"),
            )
            try {
                startActivity(marketIntent)
            } catch (_: Exception) {
                runCatching { startActivity(webIntent) }
            }
        }

        exitBtn.setOnClickListener {
            finishAffinity()
        }
    }

    private fun toCssPx(px: Int, density: Float): Double {
        val value = px.toDouble() / density.toDouble()
        return round(value * 100.0) / 100.0
    }

    private fun parseHexColorOrTransparent(rawHex: String?): Int {
        if (rawHex.isNullOrBlank()) return Color.TRANSPARENT
        return try {
            Color.parseColor(rawHex.trim())
        } catch (_: Exception) {
            Color.TRANSPARENT
        }
    }
}
