package com.pokedex.liquidglass

import java.io.File
import java.io.InputStream
import java.net.URI
import java.nio.ByteBuffer
import java.nio.channels.FileChannel
import java.nio.file.StandardOpenOption
import java.util.Locale

object MediaSpec {
    const val MIME_UNKNOWN: Byte = 0
    const val MIME_PNG: Byte = 1
    const val MIME_WEBP: Byte = 2
    const val MIME_GIF: Byte = 3
    const val MIME_JPEG: Byte = 4
    const val MIME_OGG: Byte = 5
    const val MIME_MPEG: Byte = 6

    const val LEGACY_CRY_MAX_ID = 649
    const val POKEMON_MAX_MEDIA_ID = 100_000
    const val MIN_MEDIA_BYTES = 32
    const val MAX_POKEMON_MEDIA_BYTES = 25 * 1024 * 1024
    const val MAX_ASSET_MEDIA_BYTES = 5 * 1024 * 1024
    const val POKEMON_FETCH_TIMEOUT_MS = 10_000
    const val ASSET_FETCH_TIMEOUT_MS = 12_000

    private const val SPRITE_JSDELIVR = "https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/pokemon"
    private const val SPRITE_RAW = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon"
    private const val CRIES_JSDELIVR_MAIN = "https://cdn.jsdelivr.net/gh/PokeAPI/cries@main/cries/pokemon"
    private const val CRIES_JSDELIVR_MASTER = "https://cdn.jsdelivr.net/gh/PokeAPI/cries@master/cries/pokemon"
    private const val CRIES_RAW_MAIN = "https://raw.githubusercontent.com/PokeAPI/cries/main/cries/pokemon"
    private const val CRIES_RAW_MASTER = "https://raw.githubusercontent.com/PokeAPI/cries/master/cries/pokemon"

    val IMAGE_VARIANTS: Set<String> = linkedSetOf(
        "artwork",
        "artwork-shiny",
        "home",
        "home-shiny",
        "home-female",
        "showdown",
        "showdown-shiny",
        "sprite-gen1",
        "sprite-gen2",
        "sprite-gen3",
        "sprite-gen4",
        "sprite-gen5",
        "sprite-gen6",
        "sprite-gen7",
        "sprite-gen8",
    )

    val AUDIO_VARIANTS: Set<String> = linkedSetOf(
        "cry-latest",
        "cry-legacy",
    )

    val ASSET_CATEGORIES: Set<String> = linkedSetOf(
        "trainer",
        "badge",
        "item",
        "location-map",
        "location-scene",
    )

    val ALL_MEDIA_EXTS: Set<String> = setOf("png", "gif", "webp", "jpg", "jpeg", "ogg", "mp3")
    val ASSET_IMAGE_EXTS: Set<String> = setOf("png", "webp", "gif", "jpg", "jpeg")

    val APPROVED_UPSTREAM_HOSTS: Set<String> = setOf(
        "cdn.jsdelivr.net",
        "raw.githubusercontent.com",
        "play.pokemonshowdown.com",
        "media.52poke.com",
    )

    fun mimeCodeToContentType(code: Byte): String = when (code) {
        MIME_PNG -> "image/png"
        MIME_WEBP -> "image/webp"
        MIME_GIF -> "image/gif"
        MIME_JPEG -> "image/jpeg"
        MIME_OGG -> "audio/ogg"
        MIME_MPEG -> "audio/mpeg"
        else -> "application/octet-stream"
    }

    fun isValidMimeCode(code: Byte): Boolean = code in MIME_PNG..MIME_MPEG

    /**
     * 按真实文件头魔数识别 MIME（忽略扩展名），自动兼容：
     * - .gif 实为 PNG 魔数（返回 MIME_PNG / image/png）
     * - .ogg 实为 MP3 MPEG 帧同步（FF FB 等）或 ID3 魔数（返回 MIME_MPEG / audio/mpeg）
     */
    fun detectMagicMimeCode(kind: String, header: ByteArray, length: Int = header.size): Byte {
        val len = minOf(length, header.size)
        if (len < 2) return MIME_UNKNOWN

        val b0 = header[0].toInt() and 0xFF
        val b1 = header[1].toInt() and 0xFF

        if (kind == "image") {
            if (len < 3) return MIME_UNKNOWN
            val b2 = header[2].toInt() and 0xFF
            // JPEG: FF D8 FF
            if (b0 == 0xFF && b1 == 0xD8 && b2 == 0xFF) return MIME_JPEG
            if (len < 4) return MIME_UNKNOWN
            val b3 = header[3].toInt() and 0xFF
            // PNG: 89 50 4E 47
            if (b0 == 0x89 && b1 == 0x50 && b2 == 0x4E && b3 == 0x47) return MIME_PNG
            // GIF: GIF8
            if (b0 == 0x47 && b1 == 0x49 && b2 == 0x46 && b3 == 0x38) return MIME_GIF
            // WebP: RIFF....WEBP
            if (
                len >= 12 &&
                b0 == 0x52 && b1 == 0x49 && b2 == 0x46 && b3 == 0x46 &&
                (header[8].toInt() and 0xFF) == 0x57 &&
                (header[9].toInt() and 0xFF) == 0x45 &&
                (header[10].toInt() and 0xFF) == 0x42 &&
                (header[11].toInt() and 0xFF) == 0x50
            ) {
                return MIME_WEBP
            }
            return MIME_UNKNOWN
        }

        if (kind == "audio") {
            // OGG: OggS (4F 67 67 53)
            if (
                len >= 4 &&
                b0 == 0x4F && b1 == 0x67 &&
                (header[2].toInt() and 0xFF) == 0x67 &&
                (header[3].toInt() and 0xFF) == 0x53
            ) {
                return MIME_OGG
            }
            // MP3: ID3 (49 44 33)
            if (len >= 3 && b0 == 0x49 && b1 == 0x44 && (header[2].toInt() and 0xFF) == 0x33) {
                return MIME_MPEG
            }
            // MP3: MPEG audio frame sync (FF E0..FF FF, e.g. FF FB 94 C4)
            if (b0 == 0xFF && (b1 and 0xE0) == 0xE0) {
                return MIME_MPEG
            }
            return MIME_UNKNOWN
        }

        return MIME_UNKNOWN
    }

    fun isAcceptableUpstreamContentType(kind: String, headerType: String?): Boolean {
        val lower = headerType?.trim()?.lowercase(Locale.ROOT).orEmpty()
        if (lower.isEmpty()) return true
        if (lower.contains("text/html") || lower.contains("application/json") || lower.contains("text/plain")) {
            return false
        }
        return if (kind == "image") {
            lower.startsWith("image/") || lower.contains("octet-stream")
        } else {
            lower.startsWith("audio/") ||
                lower.contains("ogg") ||
                lower.contains("mpeg") ||
                lower.contains("octet-stream")
        }
    }

    fun buildPokemonUpstreamUrls(kind: String, numericId: Int, variant: String, slug: String?): List<String> {
        val id = numericId.toString()
        if (kind == "image") {
            return when (variant) {
                "artwork" -> listOf(
                    "$SPRITE_JSDELIVR/other/official-artwork/$id.png",
                    "$SPRITE_RAW/other/official-artwork/$id.png",
                )
                "artwork-shiny" -> listOf(
                    "$SPRITE_JSDELIVR/other/official-artwork/shiny/$id.png",
                    "$SPRITE_RAW/other/official-artwork/shiny/$id.png",
                )
                "home" -> listOf(
                    "$SPRITE_JSDELIVR/other/home/$id.png",
                    "$SPRITE_RAW/other/home/$id.png",
                )
                "home-shiny" -> listOf(
                    "$SPRITE_JSDELIVR/other/home/shiny/$id.png",
                    "$SPRITE_RAW/other/home/shiny/$id.png",
                )
                "home-female" -> listOf(
                    "$SPRITE_JSDELIVR/other/home/female/$id.png",
                    "$SPRITE_RAW/other/home/female/$id.png",
                )
                "showdown" -> listOf(
                    "$SPRITE_JSDELIVR/other/showdown/$id.gif",
                    "$SPRITE_RAW/other/showdown/$id.gif",
                )
                "showdown-shiny" -> listOf(
                    "$SPRITE_JSDELIVR/other/showdown/shiny/$id.gif",
                    "$SPRITE_RAW/other/showdown/shiny/$id.gif",
                )
                "sprite-gen1" -> listOf(
                    "$SPRITE_JSDELIVR/versions/generation-i/red-blue/transparent/$id.png",
                    "$SPRITE_JSDELIVR/versions/generation-i/yellow/transparent/$id.png",
                    "$SPRITE_RAW/versions/generation-i/red-blue/$id.png",
                )
                "sprite-gen2" -> listOf(
                    "$SPRITE_JSDELIVR/versions/generation-ii/crystal/transparent/$id.png",
                    "$SPRITE_JSDELIVR/versions/generation-ii/gold/transparent/$id.png",
                    "$SPRITE_RAW/versions/generation-ii/crystal/$id.png",
                )
                "sprite-gen3" -> listOf(
                    "$SPRITE_JSDELIVR/versions/generation-iii/emerald/$id.png",
                    "$SPRITE_JSDELIVR/versions/generation-iii/ruby-sapphire/$id.png",
                    "$SPRITE_RAW/versions/generation-iii/emerald/$id.png",
                )
                "sprite-gen4" -> listOf(
                    "$SPRITE_JSDELIVR/versions/generation-iv/platinum/$id.png",
                    "$SPRITE_JSDELIVR/versions/generation-iv/diamond-pearl/$id.png",
                    "$SPRITE_RAW/versions/generation-iv/platinum/$id.png",
                )
                "sprite-gen5" -> listOf(
                    "$SPRITE_JSDELIVR/versions/generation-v/black-white/animated/$id.gif",
                    "$SPRITE_RAW/versions/generation-v/black-white/animated/$id.gif",
                    "$SPRITE_JSDELIVR/versions/generation-v/black-white/$id.png",
                )
                "sprite-gen6" -> listOf(
                    "$SPRITE_JSDELIVR/versions/generation-vi/x-y/$id.png",
                    "$SPRITE_JSDELIVR/versions/generation-vi/omega-ruby-alpha-sapphire/$id.png",
                    "$SPRITE_RAW/versions/generation-vi/x-y/$id.png",
                    "$SPRITE_RAW/versions/generation-vi/omega-ruby-alpha-sapphire/$id.png",
                )
                "sprite-gen7" -> listOf(
                    "$SPRITE_JSDELIVR/versions/generation-vii/ultra-sun-ultra-moon/$id.gif",
                    "$SPRITE_JSDELIVR/versions/generation-vii/icons/$id.png",
                    "$SPRITE_RAW/versions/generation-vii/ultra-sun-ultra-moon/$id.gif",
                    "$SPRITE_RAW/versions/generation-vii/icons/$id.png",
                )
                "sprite-gen8" -> listOf(
                    "$SPRITE_JSDELIVR/versions/generation-viii/sword-shield/$id.webp",
                    "$SPRITE_JSDELIVR/versions/generation-viii/brilliant-diamond-shining-pearl/$id.webp",
                    "$SPRITE_JSDELIVR/$id.png",
                    "$SPRITE_RAW/versions/generation-viii/sword-shield/$id.webp",
                    "$SPRITE_RAW/$id.png",
                )
                else -> emptyList()
            }
        }

        if (kind == "audio") {
            return when (variant) {
                "cry-latest" -> buildList {
                    add("$CRIES_JSDELIVR_MAIN/latest/$id.ogg")
                    add("$CRIES_JSDELIVR_MASTER/latest/$id.ogg")
                    add("$CRIES_RAW_MAIN/latest/$id.ogg")
                    add("$CRIES_RAW_MASTER/latest/$id.ogg")
                    if (!slug.isNullOrEmpty()) {
                        add("https://play.pokemonshowdown.com/audio/cries/$slug.mp3")
                    }
                }
                "cry-legacy" -> {
                    if (numericId <= 0 || numericId > LEGACY_CRY_MAX_ID) {
                        emptyList()
                    } else {
                        listOf(
                            "$CRIES_JSDELIVR_MAIN/legacy/$id.ogg",
                            "$CRIES_JSDELIVR_MASTER/legacy/$id.ogg",
                            "$CRIES_RAW_MAIN/legacy/$id.ogg",
                            "$CRIES_RAW_MASTER/legacy/$id.ogg",
                        )
                    }
                }
                else -> emptyList()
            }
        }

        return emptyList()
    }
}

object UpstreamPolicy {
    private const val DEFAULT_USER_AGENT = "Mozilla/5.0 (compatible; PokedexAndroid/1.0)"
    private const val WIKI_52POKE_REFERER = "https://wiki.52poke.com/"

    fun parseApprovedUrl(rawUrl: String, manifestAllowedHosts: Set<String>? = null): URI? {
        if (rawUrl.isBlank() || rawUrl.length > 2048) return null
        val uri = try {
            URI(rawUrl)
        } catch (_: Exception) {
            return null
        }
        if (!"https".equals(uri.scheme, ignoreCase = true)) return null
        if (!uri.userInfo.isNullOrEmpty()) return null
        val host = uri.host?.lowercase(Locale.ROOT) ?: return null
        if (!MediaSpec.APPROVED_UPSTREAM_HOSTS.contains(host)) return null
        if (manifestAllowedHosts != null && !manifestAllowedHosts.contains(host)) return null
        return uri
    }

    fun shouldInject52PokeReferer(host: String): Boolean {
        val lower = host.lowercase(Locale.ROOT)
        return lower == "media.52poke.com" || lower.endsWith(".52poke.com")
    }

    fun buildRequestHeaders(uri: URI, kind: String): Map<String, String> {
        val headers = LinkedHashMap<String, String>()
        headers["User-Agent"] = DEFAULT_USER_AGENT
        if (kind == "image") {
            headers["Accept"] = "image/webp,image/png,image/*,*/*;q=0.8"
        }
        val host = uri.host?.lowercase(Locale.ROOT).orEmpty()
        if (shouldInject52PokeReferer(host)) {
            headers["Referer"] = WIKI_52POKE_REFERER
        }
        return headers
    }
}

sealed class MediaRouteResult {
    data object Passthrough : MediaRouteResult()
    data class ShortCircuit404(val message: String) : MediaRouteResult()
    data class BadRequest(val message: String) : MediaRouteResult()
    data class NotFound(val message: String) : MediaRouteResult()
    data class PokemonMedia(
        val kind: String,
        val numericId: Int,
        val variant: String,
        val slug: String?,
        val cacheKey: String,
        val flightKey: String,
    ) : MediaRouteResult()

    data class AssetMedia(
        val category: String,
        val slug: String,
        val cacheKey: String,
        val flightKey: String,
    ) : MediaRouteResult()
}

object MediaRouteParser {
    private val MANAGEMENT_API_RE = Regex("^/api/(cache|media-pack)(/.*)?$")
    private val POKEMON_MEDIA_RE = Regex("^/api/media/(image|audio)/([0-9]{1,5})/([a-z0-9-]+)$")
    private val ASSET_MEDIA_RE = Regex("^/api/media/(trainer|badge|item|location-map|location-scene)/([a-z0-9][a-z0-9-]{0,63})$")
    private val SLUG_RE = Regex("^[a-z0-9-]{1,48}$")

    fun isAssetNamespace(path: String): Boolean {
        for (cat in MediaSpec.ASSET_CATEGORIES) {
            val prefix = "/api/media/$cat"
            if (path == prefix || path.startsWith("$prefix/")) return true
        }
        return false
    }

    fun parse(path: String?, querySlug: String? = null): MediaRouteResult {
        if (path.isNullOrEmpty()) return MediaRouteResult.Passthrough
        if (MANAGEMENT_API_RE.matches(path)) {
            return MediaRouteResult.ShortCircuit404("该管理接口在安卓原生端不可用，请调用原生插件接口")
        }

        if (isAssetNamespace(path)) {
            if (path.contains('\u0000')) {
                return MediaRouteResult.BadRequest("非法的静态资源请求路径")
            }
            val match = ASSET_MEDIA_RE.matchEntire(path)
                ?: return MediaRouteResult.BadRequest("非法的静态资源请求路径")
            val category = match.groupValues[1]
            val slug = match.groupValues[2]
            return MediaRouteResult.AssetMedia(
                category = category,
                slug = slug,
                cacheKey = "image/$category/$slug",
                flightKey = "asset:$category:$slug",
            )
        }

        if (path.startsWith("/api/media/") || path == "/api/media") {
            if (path.contains('\u0000')) {
                return MediaRouteResult.BadRequest("非法的媒体请求路径")
            }
            val match = POKEMON_MEDIA_RE.matchEntire(path)
                ?: return MediaRouteResult.BadRequest("非法的媒体请求路径")
            val kind = match.groupValues[1]
            val rawId = match.groupValues[2]
            val variant = match.groupValues[3]

            val numericId = rawId.toIntOrNull()
                ?: return MediaRouteResult.BadRequest("非法的宝可梦编号")
            if (numericId < 1 || numericId > MediaSpec.POKEMON_MAX_MEDIA_ID) {
                return MediaRouteResult.BadRequest("编号超出有效范围")
            }

            if (kind == "image" && !MediaSpec.IMAGE_VARIANTS.contains(variant)) {
                return MediaRouteResult.BadRequest("不支持的图片变体")
            }
            if (kind == "audio" && !MediaSpec.AUDIO_VARIANTS.contains(variant)) {
                return MediaRouteResult.BadRequest("不支持的音频变体")
            }
            if (kind == "audio" && variant == "cry-legacy" && numericId > MediaSpec.LEGACY_CRY_MAX_ID) {
                return MediaRouteResult.NotFound("该宝可梦无旧世代叫声")
            }

            val cleanSlug = querySlug
                ?.trim()
                ?.lowercase(Locale.ROOT)
                ?.takeIf { SLUG_RE.matches(it) }

            return MediaRouteResult.PokemonMedia(
                kind = kind,
                numericId = numericId,
                variant = variant,
                slug = cleanSlug,
                cacheKey = "$kind/$variant/$numericId",
                flightKey = "$kind:$numericId:$variant:${cleanSlug.orEmpty()}",
            )
        }

        return MediaRouteResult.Passthrough
    }
}

sealed class HttpRangeResult {
    data class Full(val totalLength: Long) : HttpRangeResult()
    data class Partial(val start: Long, val end: Long, val totalLength: Long) : HttpRangeResult() {
        val contentLength: Long get() = end - start + 1L
    }

    data class Unsatisfiable(val totalLength: Long) : HttpRangeResult()
}

object HttpRangeParser {
    private val SINGLE_RANGE_RE = Regex("^bytes=(\\d+)-(\\d*)$", RegexOption.IGNORE_CASE)

    fun parse(rangeHeader: String?, totalLength: Long): HttpRangeResult {
        if (rangeHeader.isNullOrBlank()) {
            return HttpRangeResult.Full(totalLength)
        }
        val trimmed = rangeHeader.trim()
        val match = SINGLE_RANGE_RE.matchEntire(trimmed)
        if (match == null) {
            return if (trimmed.startsWith("bytes=", ignoreCase = true)) {
                HttpRangeResult.Unsatisfiable(totalLength)
            } else {
                HttpRangeResult.Full(totalLength)
            }
        }
        if (totalLength <= 0L) {
            return HttpRangeResult.Unsatisfiable(0L)
        }
        val start = match.groupValues[1].toLongOrNull() ?: return HttpRangeResult.Unsatisfiable(totalLength)
        val endRaw = match.groupValues[2]
        val end = if (endRaw.isEmpty()) {
            totalLength - 1L
        } else {
            val parsedEnd = endRaw.toLongOrNull() ?: return HttpRangeResult.Unsatisfiable(totalLength)
            minOf(parsedEnd, totalLength - 1L)
        }
        if (start < 0L || start >= totalLength || start > end) {
            return HttpRangeResult.Unsatisfiable(totalLength)
        }
        return HttpRangeResult.Partial(start = start, end = end, totalLength = totalLength)
    }
}

/**
 * 基于 FileChannel 的定长切片流，支持零整文件堆拷贝流式读取（服务 pack.bin 与 LRU 缓存 200/206 响应）。
 */
class FileChannelSliceInputStream(
    private val file: File,
    private val baseOffset: Long,
    length: Long,
) : InputStream() {
    private var channel: FileChannel? = null
    private var position: Long = baseOffset
    private var remaining: Long = maxOf(0L, length)
    private var closed: Boolean = false
    private val singleByte = ByteArray(1)

    private fun ensureOpen(): FileChannel {
        val existing = channel
        if (existing != null) return existing
        val opened = FileChannel.open(file.toPath(), StandardOpenOption.READ)
        channel = opened
        return opened
    }

    override fun read(): Int {
        val n = read(singleByte, 0, 1)
        return if (n <= 0) -1 else (singleByte[0].toInt() and 0xFF)
    }

    override fun read(b: ByteArray, off: Int, len: Int): Int {
        if (closed || remaining <= 0L) {
            closeQuietly()
            return -1
        }
        if (len == 0) return 0
        val toRead = minOf(len.toLong(), remaining).toInt()
        val ch = ensureOpen()
        val buffer = ByteBuffer.wrap(b, off, toRead)
        val n = ch.read(buffer, position)
        if (n <= 0) {
            remaining = 0L
            closeQuietly()
            return -1
        }
        position += n
        remaining -= n
        if (remaining <= 0L) {
            closeQuietly()
        }
        return n
    }

    override fun skip(n: Long): Long {
        if (closed || n <= 0L || remaining <= 0L) return 0L
        val skipped = minOf(n, remaining)
        position += skipped
        remaining -= skipped
        if (remaining <= 0L) {
            closeQuietly()
        }
        return skipped
    }

    override fun available(): Int = minOf(remaining, Int.MAX_VALUE.toLong()).toInt()

    override fun close() {
        closed = true
        closeQuietly()
    }

    private fun closeQuietly() {
        val ch = channel
        channel = null
        if (ch != null) {
            try {
                ch.close()
            } catch (_: Exception) {
            }
        }
    }
}
