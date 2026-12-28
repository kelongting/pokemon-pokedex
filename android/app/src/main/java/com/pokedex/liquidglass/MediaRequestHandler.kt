package com.pokedex.liquidglass

import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.nio.charset.StandardCharsets
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap

data class UpstreamFetchResponse(
    val statusCode: Int,
    val contentType: String?,
    val body: ByteArray?,
)

fun interface UpstreamHttpClient {
    fun fetch(uri: URI, headers: Map<String, String>, timeoutMs: Int, maxBytes: Int): UpstreamFetchResponse?
}

/**
 * 基于 HttpURLConnection 的受控上游拉取器：
 * - 强制超时、单文件字节上限流式熔断
 * - 手动校验重定向目标仍在批准域名白名单内，杜绝开放重定向绕过
 */
object DefaultUpstreamHttpClient : UpstreamHttpClient {
    private const val MAX_REDIRECTS = 3

    override fun fetch(
        uri: URI,
        headers: Map<String, String>,
        timeoutMs: Int,
        maxBytes: Int,
    ): UpstreamFetchResponse? {
        var currentUri = uri
        var redirects = 0
        while (redirects <= MAX_REDIRECTS) {
            val conn = (URL(currentUri.toString()).openConnection() as? HttpURLConnection) ?: return null
            try {
                conn.requestMethod = "GET"
                conn.connectTimeout = timeoutMs
                conn.readTimeout = timeoutMs
                conn.instanceFollowRedirects = false
                conn.useCaches = false
                for ((k, v) in headers) {
                    conn.setRequestProperty(k, v)
                }

                val code = conn.responseCode
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    val location = conn.getHeaderField("Location") ?: return null
                    val nextRaw = try {
                        currentUri.resolve(location).toString()
                    } catch (_: Exception) {
                        return null
                    }
                    val approvedNext = UpstreamPolicy.parseApprovedUrl(nextRaw) ?: return null
                    currentUri = approvedNext
                    redirects += 1
                    continue
                }

                val contentType = conn.contentType
                if (code !in 200..299) {
                    return UpstreamFetchResponse(statusCode = code, contentType = contentType, body = null)
                }

                val declaredLength = conn.contentLengthLong
                if (declaredLength > maxBytes.toLong()) {
                    return null
                }

                val bodyBytes = conn.inputStream.use { input ->
                    readStreamWithLimit(input, maxBytes)
                } ?: return null

                return UpstreamFetchResponse(
                    statusCode = code,
                    contentType = contentType,
                    body = bodyBytes,
                )
            } catch (_: Exception) {
                return null
            } finally {
                conn.disconnect()
            }
        }
        return null
    }

    private fun readStreamWithLimit(input: InputStream, maxBytes: Int): ByteArray? {
        val baos = ByteArrayOutputStream()
        val buf = ByteArray(16 * 1024)
        var total = 0
        while (true) {
            val n = input.read(buf)
            if (n == -1) break
            if (n == 0) continue
            total += n
            if (total > maxBytes) {
                return null
            }
            baos.write(buf, 0, n)
        }
        return baos.toByteArray()
    }
}

data class MediaHttpResponse(
    val statusCode: Int,
    val reasonPhrase: String,
    val mimeType: String,
    val encoding: String?,
    val headers: Map<String, String>,
    val bodyStream: InputStream,
)

// 纯 Kotlin 媒体请求核心处理器：
// - 三级命中：PACK（单容器） -> HIT（400 MiB LRU 缓存） -> MISS（白名单回源 + inFlight 去重）
// - HTTP 200 / 206 Partial Content / 416 Range Not Satisfiable，支持 FileChannel 零堆拷贝切片读取
// - 路由校验与 /api/cache/*、/api/media-pack/* 短路 404 JSON
class MediaRequestHandler(
    private val mediaPackStore: MediaPackStore,
    private val onlineMediaCache: OnlineMediaCache,
    private val assetManifestRepository: AssetManifestRepository,
    private val upstreamClient: UpstreamHttpClient = DefaultUpstreamHttpClient,
) {
    private data class FetchedMedia(
        val bytes: ByteArray,
        val mimeCode: Byte,
    )

    private val inFlight = ConcurrentHashMap<String, CompletableFuture<FetchedMedia?>>()

    fun handle(
        method: String?,
        path: String?,
        querySlug: String?,
        requestHeaders: Map<String, String> = emptyMap(),
    ): MediaHttpResponse? {
        val route = MediaRouteParser.parse(path, querySlug)
        if (route is MediaRouteResult.Passthrough) {
            return null
        }

        val upperMethod = (method ?: "GET").uppercase()
        val headOnly = upperMethod == "HEAD"

        if (route is MediaRouteResult.ShortCircuit404) {
            return jsonResponse(404, "Not Found", JSONObject().put("error", route.message), headOnly)
        }

        if (upperMethod != "GET" && !headOnly) {
            return jsonResponse(405, "Method Not Allowed", JSONObject().put("error", "不支持的请求方法"), headOnly)
        }

        when (route) {
            is MediaRouteResult.BadRequest -> {
                return jsonResponse(400, "Bad Request", JSONObject().put("error", route.message), headOnly)
            }
            is MediaRouteResult.NotFound -> {
                return jsonResponse(404, "Not Found", JSONObject().put("error", route.message), headOnly)
            }
            is MediaRouteResult.PokemonMedia -> {
                return handleMediaLookup(
                    kind = route.kind,
                    cacheKey = route.cacheKey,
                    flightKey = route.flightKey,
                    rangeHeader = findRangeHeader(requestHeaders),
                    headOnly = headOnly,
                    timeoutMs = MediaSpec.POKEMON_FETCH_TIMEOUT_MS,
                    maxBytes = MediaSpec.MAX_POKEMON_MEDIA_BYTES,
                    upstreamCandidatesProvider = {
                        MediaSpec.buildPokemonUpstreamUrls(
                            kind = route.kind,
                            numericId = route.numericId,
                            variant = route.variant,
                            slug = route.slug,
                        ) to null
                    },
                    notFoundMeta = JSONObject()
                        .put("error", "所有上游媒体源均未命中")
                        .put("kind", route.kind)
                        .put("id", route.numericId.toString())
                        .put("variant", route.variant),
                )
            }
            is MediaRouteResult.AssetMedia -> {
                return handleMediaLookup(
                    kind = "image",
                    cacheKey = route.cacheKey,
                    flightKey = route.flightKey,
                    rangeHeader = findRangeHeader(requestHeaders),
                    headOnly = headOnly,
                    timeoutMs = MediaSpec.ASSET_FETCH_TIMEOUT_MS,
                    maxBytes = MediaSpec.MAX_ASSET_MEDIA_BYTES,
                    upstreamCandidatesProvider = {
                        val resolved = assetManifestRepository.resolve(route.category, route.slug)
                        if (resolved == null) {
                            emptyList<String>() to null
                        } else {
                            resolved.entry.urls to resolved.allowedHosts
                        }
                    },
                    notFoundMeta = JSONObject()
                        .put("error", "未找到对应的资源记录或上游均未命中")
                        .put("category", route.category)
                        .put("slug", route.slug),
                )
            }
            MediaRouteResult.Passthrough,
            is MediaRouteResult.ShortCircuit404,
            -> return null
        }
    }

    private fun handleMediaLookup(
        kind: String,
        cacheKey: String,
        flightKey: String,
        rangeHeader: String?,
        headOnly: Boolean,
        timeoutMs: Int,
        maxBytes: Int,
        upstreamCandidatesProvider: () -> Pair<List<String>, Set<String>?>,
        notFoundMeta: JSONObject,
    ): MediaHttpResponse {
        try {
            // 第 1 级：单容器图包（PACK）
            val packed = mediaPackStore.lookup(cacheKey)
            if (packed != null && packed.packBinFile.isFile) {
                return buildFileSliceResponse(
                    file = packed.packBinFile,
                    baseOffset = packed.offset,
                    totalLength = packed.length.toLong(),
                    mimeCode = packed.mimeCode,
                    cacheState = "PACK",
                    rangeHeader = rangeHeader,
                    headOnly = headOnly,
                )
            }

            // 第 2 级：400 MiB LRU 原生缓存（HIT）
            val cached = onlineMediaCache.get(cacheKey)
            if (cached != null && cached.blobFile.isFile) {
                return buildFileSliceResponse(
                    file = cached.blobFile,
                    baseOffset = 0L,
                    totalLength = cached.size,
                    mimeCode = cached.mimeCode,
                    cacheState = "HIT",
                    rangeHeader = rangeHeader,
                    headOnly = headOnly,
                )
            }

            // 第 3 级：按白名单回源 + inFlight 去重（MISS）
            val fetched = fetchWithInFlightDedup(
                flightKey = flightKey,
                kind = kind,
                cacheKey = cacheKey,
                timeoutMs = timeoutMs,
                maxBytes = maxBytes,
                upstreamCandidatesProvider = upstreamCandidatesProvider,
            ) ?: return jsonResponse(404, "Not Found", notFoundMeta, headOnly)

            return buildBytesResponse(
                bytes = fetched.bytes,
                mimeCode = fetched.mimeCode,
                cacheState = "MISS",
                rangeHeader = rangeHeader,
                headOnly = headOnly,
            )
        } catch (e: Exception) {
            return jsonResponse(
                502,
                "Bad Gateway",
                JSONObject().put("error", e.message ?: "媒体代理异常"),
                headOnly,
            )
        }
    }

    private fun fetchWithInFlightDedup(
        flightKey: String,
        kind: String,
        cacheKey: String,
        timeoutMs: Int,
        maxBytes: Int,
        upstreamCandidatesProvider: () -> Pair<List<String>, Set<String>?>,
    ): FetchedMedia? {
        val ownFuture = CompletableFuture<FetchedMedia?>()
        val existing = inFlight.putIfAbsent(flightKey, ownFuture)
        if (existing != null) {
            return existing.get()
        }

        try {
            val result = fetchFromUpstreamAndCache(
                kind = kind,
                cacheKey = cacheKey,
                timeoutMs = timeoutMs,
                maxBytes = maxBytes,
                upstreamCandidatesProvider = upstreamCandidatesProvider,
            )
            ownFuture.complete(result)
            return result
        } catch (t: Throwable) {
            ownFuture.complete(null)
            return null
        } finally {
            inFlight.remove(flightKey, ownFuture)
        }
    }

    private fun fetchFromUpstreamAndCache(
        kind: String,
        cacheKey: String,
        timeoutMs: Int,
        maxBytes: Int,
        upstreamCandidatesProvider: () -> Pair<List<String>, Set<String>?>,
    ): FetchedMedia? {
        val (candidates, manifestAllowedHosts) = upstreamCandidatesProvider()
        if (candidates.isEmpty()) return null

        val startedEpoch = onlineMediaCache.currentEpoch()
        for (rawUrl in candidates) {
            val uri = UpstreamPolicy.parseApprovedUrl(rawUrl, manifestAllowedHosts) ?: continue
            val headers = UpstreamPolicy.buildRequestHeaders(uri, kind)
            val response = upstreamClient.fetch(uri, headers, timeoutMs, maxBytes) ?: continue
            if (response.statusCode !in 200..299) continue
            if (!MediaSpec.isAcceptableUpstreamContentType(kind, response.contentType)) continue
            val bytes = response.body ?: continue
            if (bytes.size < MediaSpec.MIN_MEDIA_BYTES || bytes.size > maxBytes) continue
            val mimeCode = MediaSpec.detectMagicMimeCode(kind, bytes)
            if (mimeCode == MediaSpec.MIME_UNKNOWN) continue

            // 回写前按 cacheEpoch 校验，若期间清过缓存则只返回本次结果不脏回写
            if (onlineMediaCache.currentEpoch() == startedEpoch) {
                onlineMediaCache.put(cacheKey, bytes, mimeCode, startedEpoch)
            }
            return FetchedMedia(bytes = bytes, mimeCode = mimeCode)
        }
        return null
    }

    private fun buildFileSliceResponse(
        file: File,
        baseOffset: Long,
        totalLength: Long,
        mimeCode: Byte,
        cacheState: String,
        rangeHeader: String?,
        headOnly: Boolean,
    ): MediaHttpResponse {
        val contentType = MediaSpec.mimeCodeToContentType(mimeCode)
        val cacheControl = if (cacheState == "PACK") {
            "no-cache"
        } else {
            "public, max-age=31536000, immutable"
        }

        val headers = LinkedHashMap<String, String>()
        headers["Content-Type"] = contentType
        headers["Cache-Control"] = cacheControl
        headers["X-Pokedex-Cache"] = cacheState
        headers["Accept-Ranges"] = "bytes"

        return when (val range = HttpRangeParser.parse(rangeHeader, totalLength)) {
            is HttpRangeResult.Unsatisfiable -> {
                headers["Content-Range"] = "bytes */$totalLength"
                headers["Content-Length"] = "0"
                MediaHttpResponse(
                    statusCode = 416,
                    reasonPhrase = "Range Not Satisfiable",
                    mimeType = contentType,
                    encoding = null,
                    headers = headers,
                    bodyStream = ByteArrayInputStream(ByteArray(0)),
                )
            }
            is HttpRangeResult.Partial -> {
                val sliceLen = range.contentLength
                headers["Content-Range"] = "bytes ${range.start}-${range.end}/$totalLength"
                headers["Content-Length"] = sliceLen.toString()
                val stream: InputStream = if (headOnly) {
                    ByteArrayInputStream(ByteArray(0))
                } else {
                    FileChannelSliceInputStream(file, baseOffset + range.start, sliceLen)
                }
                MediaHttpResponse(
                    statusCode = 206,
                    reasonPhrase = "Partial Content",
                    mimeType = contentType,
                    encoding = null,
                    headers = headers,
                    bodyStream = stream,
                )
            }
            is HttpRangeResult.Full -> {
                headers["Content-Length"] = totalLength.toString()
                val stream: InputStream = if (headOnly) {
                    ByteArrayInputStream(ByteArray(0))
                } else {
                    FileChannelSliceInputStream(file, baseOffset, totalLength)
                }
                MediaHttpResponse(
                    statusCode = 200,
                    reasonPhrase = "OK",
                    mimeType = contentType,
                    encoding = null,
                    headers = headers,
                    bodyStream = stream,
                )
            }
        }
    }

    private fun buildBytesResponse(
        bytes: ByteArray,
        mimeCode: Byte,
        cacheState: String,
        rangeHeader: String?,
        headOnly: Boolean,
    ): MediaHttpResponse {
        val contentType = MediaSpec.mimeCodeToContentType(mimeCode)
        val totalLength = bytes.size.toLong()
        val headers = LinkedHashMap<String, String>()
        headers["Content-Type"] = contentType
        headers["Cache-Control"] = "public, max-age=31536000, immutable"
        headers["X-Pokedex-Cache"] = cacheState
        headers["Accept-Ranges"] = "bytes"

        return when (val range = HttpRangeParser.parse(rangeHeader, totalLength)) {
            is HttpRangeResult.Unsatisfiable -> {
                headers["Content-Range"] = "bytes */$totalLength"
                headers["Content-Length"] = "0"
                MediaHttpResponse(
                    statusCode = 416,
                    reasonPhrase = "Range Not Satisfiable",
                    mimeType = contentType,
                    encoding = null,
                    headers = headers,
                    bodyStream = ByteArrayInputStream(ByteArray(0)),
                )
            }
            is HttpRangeResult.Partial -> {
                val sliceLen = range.contentLength.toInt()
                headers["Content-Range"] = "bytes ${range.start}-${range.end}/$totalLength"
                headers["Content-Length"] = sliceLen.toString()
                val stream = if (headOnly) {
                    ByteArrayInputStream(ByteArray(0))
                } else {
                    ByteArrayInputStream(bytes, range.start.toInt(), sliceLen)
                }
                MediaHttpResponse(
                    statusCode = 206,
                    reasonPhrase = "Partial Content",
                    mimeType = contentType,
                    encoding = null,
                    headers = headers,
                    bodyStream = stream,
                )
            }
            is HttpRangeResult.Full -> {
                headers["Content-Length"] = totalLength.toString()
                val stream = if (headOnly) {
                    ByteArrayInputStream(ByteArray(0))
                } else {
                    ByteArrayInputStream(bytes)
                }
                MediaHttpResponse(
                    statusCode = 200,
                    reasonPhrase = "OK",
                    mimeType = contentType,
                    encoding = null,
                    headers = headers,
                    bodyStream = stream,
                )
            }
        }
    }

    private fun findRangeHeader(requestHeaders: Map<String, String>): String? {
        for ((k, v) in requestHeaders) {
            if (k.equals("Range", ignoreCase = true)) {
                return v
            }
        }
        return null
    }

    private fun jsonResponse(
        statusCode: Int,
        reasonPhrase: String,
        payload: JSONObject,
        headOnly: Boolean,
    ): MediaHttpResponse {
        val bytes = payload.toString().toByteArray(StandardCharsets.UTF_8)
        val headers = LinkedHashMap<String, String>()
        headers["Content-Type"] = "application/json; charset=utf-8"
        headers["Cache-Control"] = "no-store"
        headers["Content-Length"] = bytes.size.toString()
        return MediaHttpResponse(
            statusCode = statusCode,
            reasonPhrase = reasonPhrase,
            mimeType = "application/json",
            encoding = "utf-8",
            headers = headers,
            bodyStream = if (headOnly) ByteArrayInputStream(ByteArray(0)) else ByteArrayInputStream(bytes),
        )
    }
}
