package com.pokedex.liquidglass

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.w3c.dom.Element
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory

class NativeTtsControllerTest {

    @Test
    fun manifestDeclaresTtsServicePackageVisibilityQuery() {
        val candidates = listOf(
            File("src/main/AndroidManifest.xml"),
            File("android/app/src/main/AndroidManifest.xml"),
            File("app/src/main/AndroidManifest.xml"),
        )
        val manifest = candidates.firstOrNull { it.isFile }
            ?: error("找不到 AndroidManifest.xml，当前工作目录: ${File(".").absolutePath}")

        val doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(manifest)
        val queriesNodes = doc.getElementsByTagName("queries")
        assertTrue("AndroidManifest.xml 必须包含 <queries> 声明以适配 Android 11+", queriesNodes.length > 0)

        var foundTtsAction = false
        for (i in 0 until queriesNodes.length) {
            val queriesEl = queriesNodes.item(i) as? Element ?: continue
            val intentNodes = queriesEl.getElementsByTagName("intent")
            for (j in 0 until intentNodes.length) {
                val intentEl = intentNodes.item(j) as? Element ?: continue
                val actionNodes = intentEl.getElementsByTagName("action")
                for (k in 0 until actionNodes.length) {
                    val actionEl = actionNodes.item(k) as? Element ?: continue
                    if (actionEl.getAttribute("android:name") == "android.intent.action.TTS_SERVICE") {
                        foundTtsAction = true
                    }
                }
            }
        }

        assertTrue("AndroidManifest.xml 的 <queries> 必须包含 android.intent.action.TTS_SERVICE", foundTtsAction)
    }

    @Test
    fun buildFallbackEngineQueueDeduplicatesAndSkipsDefaultAndTried() {
        val queue = buildFallbackEngineQueue(
            defaultEngine = "com.vendor.default.tts",
            installedPackages = listOf(
                "",
                "   ",
                "com.vendor.default.tts",
                "com.google.android.tts",
                "com.iflytek.speechsuite",
                "com.google.android.tts",
                "com.tried.tts",
                " com.backup.tts ",
            ),
            triedPackages = setOf("com.tried.tts", " "),
        )
        assertEquals(
            listOf("com.google.android.tts", "com.iflytek.speechsuite", "com.backup.tts"),
            queue,
        )

        assertTrue(
            buildFallbackEngineQueue(
                defaultEngine = null,
                installedPackages = emptyList(),
                triedPackages = emptySet(),
            ).isEmpty(),
        )
    }

    @Test
    fun shouldRetryInitRespectsStateAndCooldown() {
        // 首次未开始：应发起初始化
        assertTrue(
            shouldRetryInit(
                initializing = false,
                ready = false,
                supported = false,
                zhAvailable = false,
                lastFailedAtMs = 0L,
                nowMs = 10_000L,
            ),
        )

        // 正在初始化中：不重复发起
        assertFalse(
            shouldRetryInit(
                initializing = true,
                ready = false,
                supported = false,
                zhAvailable = false,
                lastFailedAtMs = 0L,
                nowMs = 10_000L,
            ),
        )

        // 已就绪且可用：不重复初始化
        assertFalse(
            shouldRetryInit(
                initializing = false,
                ready = true,
                supported = true,
                zhAvailable = true,
                lastFailedAtMs = 0L,
                nowMs = 10_000L,
            ),
        )

        // 失败未满冷却期：暂不重试
        assertFalse(
            shouldRetryInit(
                initializing = false,
                ready = true,
                supported = false,
                zhAvailable = false,
                lastFailedAtMs = 10_000L,
                nowMs = 12_999L,
                cooldownMs = 3_000L,
            ),
        )

        // 失败达到冷却期：允许自动重试自愈
        assertTrue(
            shouldRetryInit(
                initializing = false,
                ready = true,
                supported = false,
                zhAvailable = false,
                lastFailedAtMs = 10_000L,
                nowMs = 13_000L,
                cooldownMs = 3_000L,
            ),
        )
    }
}
