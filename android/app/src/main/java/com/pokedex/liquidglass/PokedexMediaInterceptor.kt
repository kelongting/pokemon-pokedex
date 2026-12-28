package com.pokedex.liquidglass

import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import com.getcapacitor.Bridge
import com.getcapacitor.BridgeWebViewClient

// 原生媒体拦截器：
// 继承 Capacitor BridgeWebViewClient，只拦截本机来源的 /api/media/*、/api/cache/*、/api/media-pack/*；
// 其余所有请求（含 /data/*.json 与 SPA 静态资源）一律透传 super.shouldInterceptRequest，确保 MIME 完整。
class PokedexMediaInterceptor(
    private val bridge: Bridge,
    private val mediaRequestHandler: MediaRequestHandler,
) : BridgeWebViewClient(bridge) {

    override fun shouldInterceptRequest(
        view: WebView,
        request: WebResourceRequest,
    ): WebResourceResponse? {
        val uri = request.url ?: return super.shouldInterceptRequest(view, request)
        val host = uri.host
        val expectedHost = bridge.host
        if (!host.isNullOrEmpty() && !host.equals(expectedHost, ignoreCase = true)) {
            return super.shouldInterceptRequest(view, request)
        }

        val path = uri.path ?: return super.shouldInterceptRequest(view, request)
        if (
            !path.startsWith("/api/media") &&
            !path.startsWith("/api/cache") &&
            !path.startsWith("/api/media-pack")
        ) {
            return super.shouldInterceptRequest(view, request)
        }

        val querySlug = try {
            uri.getQueryParameter("slug")
        } catch (_: Exception) {
            null
        }
        val headers = request.requestHeaders ?: emptyMap()

        val handled = mediaRequestHandler.handle(
            method = request.method,
            path = path,
            querySlug = querySlug,
            requestHeaders = headers,
        ) ?: return super.shouldInterceptRequest(view, request)

        return WebResourceResponse(
            handled.mimeType,
            handled.encoding,
            handled.statusCode,
            handled.reasonPhrase,
            handled.headers,
            handled.bodyStream,
        )
    }
}
