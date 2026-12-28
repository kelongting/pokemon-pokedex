package com.pokedex.liquidglass

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WebViewVersionGuardTest {

    @Test
    fun parsesMajorVersionSafely() {
        assertEquals(111, WebViewVersionGuard.parseMajorVersion("111.0.5563.116"))
        assertEquals(128, WebViewVersionGuard.parseMajorVersion("128.0.6613.88"))
        assertEquals(109, WebViewVersionGuard.parseMajorVersion("109.0.5414.117"))
        assertEquals(0, WebViewVersionGuard.parseMajorVersion(null))
        assertEquals(0, WebViewVersionGuard.parseMajorVersion(""))
        assertEquals(0, WebViewVersionGuard.parseMajorVersion("unknown"))
    }

    @Test
    fun blocksBelow111AndAllows111PlusAndHonorsDebugOverride() {
        val blockedLow = WebViewVersionGuard.evaluate("com.google.android.webview", "110.0.5481.153")
        assertFalse(blockedLow.allowed)
        assertEquals(110, blockedLow.majorVersion)

        val blockedMissingPkg = WebViewVersionGuard.evaluate(null, "120.0.0.0")
        assertFalse(blockedMissingPkg.allowed)

        val allowed111 = WebViewVersionGuard.evaluate("com.google.android.webview", "111.0.5563.116")
        assertTrue(allowed111.allowed)
        assertEquals(111, allowed111.majorVersion)

        val debugBlocked = WebViewVersionGuard.evaluate(
            packageName = "com.google.android.webview",
            versionName = "128.0.6613.88",
            debugForcedMajor = 109,
        )
        assertFalse(debugBlocked.allowed)
        assertTrue(debugBlocked.isDebugOverridden)
        assertEquals(109, debugBlocked.majorVersion)

        val debugAllowed = WebViewVersionGuard.evaluate(
            packageName = null,
            versionName = null,
            debugForcedMajor = 115,
        )
        assertTrue(debugAllowed.allowed)
        assertTrue(debugAllowed.isDebugOverridden)
        assertEquals(115, debugAllowed.majorVersion)
    }
}
