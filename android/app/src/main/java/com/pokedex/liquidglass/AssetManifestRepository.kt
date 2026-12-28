package com.pokedex.liquidglass

import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.nio.charset.StandardCharsets
import java.util.Locale

data class AssetManifestEntry(
    val urls: List<String>,
    val ext: String?,
)

data class ResolvedAssetEntry(
    val entry: AssetManifestEntry,
    val allowedHosts: Set<String>,
)

/**
 * 懒加载并缓存 APK 内置的 battle-media-manifest.json 与 item-media-manifest.json，
 * 用于资产媒体（trainer/badge/item）三级回源时的受控查表。
 */
class AssetManifestRepository(
    private val manifestOpeners: List<() -> InputStream?>,
) {
    private data class ParsedManifest(
        val allowedHosts: Set<String>,
        val trainer: Map<String, AssetManifestEntry>,
        val badge: Map<String, AssetManifestEntry>,
        val item: Map<String, AssetManifestEntry>,
    )

    private val lock = Any()

    @Volatile
    private var loaded: List<ParsedManifest>? = null

    fun resolve(category: String, slug: String): ResolvedAssetEntry? {
        if (!MediaSpec.ASSET_CATEGORIES.contains(category)) return null
        val manifests = ensureLoaded()
        var matched: ResolvedAssetEntry? = null
        for (manifest in manifests) {
            val map = when (category) {
                "trainer" -> manifest.trainer
                "badge" -> manifest.badge
                "item" -> manifest.item
                else -> emptyMap()
            }
            val entry = map[slug]
            if (entry != null) {
                matched = ResolvedAssetEntry(entry = entry, allowedHosts = manifest.allowedHosts)
            }
        }
        return matched
    }

    private fun ensureLoaded(): List<ParsedManifest> {
        loaded?.let { return it }
        synchronized(lock) {
            loaded?.let { return it }
            val result = ArrayList<ParsedManifest>(manifestOpeners.size)
            for (opener in manifestOpeners) {
                val parsed = try {
                    opener()?.use { stream ->
                        parseManifestStream(stream)
                    }
                } catch (_: Exception) {
                    null
                }
                if (parsed != null) {
                    result.add(parsed)
                }
            }
            loaded = result
            return result
        }
    }

    companion object {
        private const val DEFAULT_ALLOWED_HOST = "media.52poke.com"
        private val HOSTNAME_RE =
            Regex("^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$")
        private val SLUG_RE = Regex("^[a-z0-9][a-z0-9-]{0,63}$")

        fun fromFiles(vararg files: File): AssetManifestRepository {
            return AssetManifestRepository(
                files.map { file ->
                    { if (file.isFile) file.inputStream() else null }
                },
            )
        }

        private fun parseManifestStream(stream: InputStream): ParsedManifest? {
            val rawText = stream.readBytes().toString(StandardCharsets.UTF_8)
            val root = JSONObject(rawText)
            val allowedHosts = LinkedHashSet<String>()
            allowedHosts.add(DEFAULT_ALLOWED_HOST)
            val rawHosts = root.optJSONArray("allowedHosts")
            if (rawHosts != null) {
                for (i in 0 until rawHosts.length()) {
                    val host = rawHosts.optString(i, "").trim().lowercase(Locale.ROOT)
                    if (HOSTNAME_RE.matches(host) && MediaSpec.APPROVED_UPSTREAM_HOSTS.contains(host)) {
                        allowedHosts.add(host)
                    }
                }
            }
            return ParsedManifest(
                allowedHosts = allowedHosts,
                trainer = parseCategoryMap(root.optJSONObject("trainer")),
                badge = parseCategoryMap(root.optJSONObject("badge")),
                item = parseCategoryMap(root.optJSONObject("item")),
            )
        }

        private fun parseCategoryMap(rawMap: JSONObject?): Map<String, AssetManifestEntry> {
            if (rawMap == null) return emptyMap()
            val out = HashMap<String, AssetManifestEntry>()
            val keys = rawMap.keys()
            while (keys.hasNext()) {
                val slug = keys.next()
                if (!SLUG_RE.matches(slug)) continue
                val entryObj = rawMap.optJSONObject(slug) ?: continue
                val urlsArr = entryObj.optJSONArray("urls") ?: continue
                val urls = ArrayList<String>(urlsArr.length())
                for (i in 0 until urlsArr.length()) {
                    val u = urlsArr.optString(i, "").trim()
                    if (u.isNotEmpty() && u.length <= 1024) {
                        urls.add(u)
                    }
                }
                if (urls.isEmpty()) continue
                val ext = entryObj.optString("ext", "").trim().lowercase(Locale.ROOT).takeIf { it.isNotEmpty() }
                out[slug] = AssetManifestEntry(urls = urls, ext = ext)
            }
            return out
        }
    }
}
