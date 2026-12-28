package com.pokedex.liquidglass

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong

data class OnlineCacheEntry(
    val key: String,
    val hash: String,
    val size: Long,
    val mimeCode: Byte,
    var lastAccessMs: Long,
)

data class OnlineCacheHit(
    val blobFile: File,
    val size: Long,
    val mimeCode: Byte,
)

data class OnlineCacheStats(
    val fileCount: Int,
    val totalBytes: Long,
    val maxBytes: Long,
    val cacheDir: String,
    val source: String = "proxy",
) {
    fun toJsonObject(): JSONObject {
        val obj = JSONObject()
        obj.put("fileCount", fileCount)
        obj.put("totalBytes", totalBytes)
        obj.put("maxBytes", maxBytes)
        obj.put("cacheDir", cacheDir)
        obj.put("source", source)
        return obj
    }
}

data class OnlineCacheClearResult(
    val cleared: Boolean,
    val deletedFiles: Int,
    val deletedBytes: Long,
    val stats: OnlineCacheStats,
) {
    fun toJsonObject(): JSONObject {
        val obj = stats.toJsonObject()
        obj.put("cleared", cleared)
        obj.put("deletedFiles", deletedFiles)
        obj.put("deletedBytes", deletedBytes)
        return obj
    }
}

/**
 * 400 MiB LRU 原生在线媒体缓存：
 * - 目录结构：cacheDir/media-cache/blobs/<sha256前2位>/<sha256>.bin + lru-index.json
 * - 启动 O(1) 加载进 accessOrder=true 的 LinkedHashMap
 * - clear() 递增 cacheEpoch，阻断并发在途请求脏回写
 */
class OnlineMediaCache(
    val cacheRoot: File,
    val maxBytes: Long = DEFAULT_MAX_BYTES,
    private val flushDelayMs: Long = 1_500L,
) {
    val blobsDir: File = File(cacheRoot, "blobs")
    val indexFile: File = File(cacheRoot, "lru-index.json")

    private val lock = Any()
    private val epoch = AtomicLong(0L)
    private val entries = LinkedHashMap<String, OnlineCacheEntry>(128, 0.75f, true)
    private var totalBytes: Long = 0L

    private val persistExecutor = Executors.newSingleThreadScheduledExecutor { r ->
        Thread(r, "pokedex-cache-index").apply { isDaemon = true }
    }
    private var pendingFlush: ScheduledFuture<*>? = null

    init {
        initialize()
    }

    fun currentEpoch(): Long = epoch.get()

    private fun initialize() {
        synchronized(lock) {
            cacheRoot.mkdirs()
            blobsDir.mkdirs()
            entries.clear()
            totalBytes = 0L

            if (!indexFile.isFile) {
                // 索引丢失时清理孤儿 blob 防止磁盘泄漏
                cleanupBlobsDirectory()
                persistIndexSyncLocked()
                return
            }

            try {
                val root = JSONObject(indexFile.readText(StandardCharsets.UTF_8))
                val arr = root.optJSONArray("entries")
                if (arr != null) {
                    for (i in 0 until arr.length()) {
                        val item = arr.optJSONObject(i) ?: continue
                        val key = item.optString("key", "")
                        val hash = item.optString("hash", "")
                        val size = item.optLong("size", 0L)
                        val mimeCode = item.optInt("mimeCode", 0).toByte()
                        val lastAccessMs = item.optLong("lastAccessMs", 0L)
                        if (
                            key.isEmpty() ||
                            hash.length != 64 ||
                            size <= 0L ||
                            !MediaSpec.isValidMimeCode(mimeCode)
                        ) {
                            continue
                        }
                        val blob = blobFileForHash(hash)
                        if (blob.isFile && blob.length() == size) {
                            entries[key] = OnlineCacheEntry(
                                key = key,
                                hash = hash,
                                size = size,
                                mimeCode = mimeCode,
                                lastAccessMs = lastAccessMs,
                            )
                            totalBytes += size
                        }
                    }
                }
                evictIfNeededLocked()
            } catch (_: Exception) {
                entries.clear()
                totalBytes = 0L
                cleanupBlobsDirectory()
                persistIndexSyncLocked()
            }
        }
    }

    fun get(cacheKey: String): OnlineCacheHit? {
        synchronized(lock) {
            val entry = entries[cacheKey] ?: return null
            val blob = blobFileForHash(entry.hash)
            if (!blob.isFile || blob.length() != entry.size) {
                entries.remove(cacheKey)
                totalBytes = (totalBytes - entry.size).coerceAtLeast(0L)
                schedulePersistLocked()
                return null
            }
            entry.lastAccessMs = System.currentTimeMillis()
            schedulePersistLocked()
            return OnlineCacheHit(
                blobFile = blob,
                size = entry.size,
                mimeCode = entry.mimeCode,
            )
        }
    }

    /**
     * 原子写入缓存并触发 LRU 淘汰。若写入期间发生过 clear()（cacheEpoch 不一致），直接放弃写入返回 null。
     */
    fun put(
        cacheKey: String,
        data: ByteArray,
        mimeCode: Byte,
        expectedEpoch: Long,
    ): OnlineCacheHit? {
        if (data.size < MediaSpec.MIN_MEDIA_BYTES || data.size.toLong() > maxBytes) return null
        if (!MediaSpec.isValidMimeCode(mimeCode)) return null
        if (epoch.get() != expectedEpoch) return null

        val hash = sha256Hex(cacheKey)
        val blobFile = blobFileForHash(hash)
        val parentDir = blobFile.parentFile ?: return null
        parentDir.mkdirs()

        val tmpFile = File(parentDir, "$hash.${UUID.randomUUID().toString().take(8)}.tmp")
        try {
            FileOutputStream(tmpFile).use { fos ->
                fos.write(data)
                fos.flush()
            }

            synchronized(lock) {
                if (epoch.get() != expectedEpoch) {
                    tmpFile.delete()
                    return null
                }
                MediaPackStore.atomicReplaceFile(tmpFile, blobFile)

                val existing = entries.remove(cacheKey)
                if (existing != null) {
                    totalBytes = (totalBytes - existing.size).coerceAtLeast(0L)
                }

                val now = System.currentTimeMillis()
                val newEntry = OnlineCacheEntry(
                    key = cacheKey,
                    hash = hash,
                    size = data.size.toLong(),
                    mimeCode = mimeCode,
                    lastAccessMs = now,
                )
                entries[cacheKey] = newEntry
                totalBytes += newEntry.size

                evictIfNeededLocked()
                schedulePersistLocked()

                return OnlineCacheHit(
                    blobFile = blobFile,
                    size = newEntry.size,
                    mimeCode = mimeCode,
                )
            }
        } catch (_: Exception) {
            tmpFile.delete()
            return null
        }
    }

    fun getStats(): OnlineCacheStats {
        synchronized(lock) {
            return OnlineCacheStats(
                fileCount = entries.size,
                totalBytes = totalBytes,
                maxBytes = maxBytes,
                cacheDir = cacheRoot.absolutePath,
                source = "proxy",
            )
        }
    }

    fun clear(): OnlineCacheClearResult {
        val deletedFiles: Int
        val deletedBytes: Long
        synchronized(lock) {
            epoch.incrementAndGet()
            pendingFlush?.cancel(false)
            pendingFlush = null

            deletedFiles = entries.size
            deletedBytes = totalBytes
            entries.clear()
            totalBytes = 0L

            cleanupBlobsDirectory()
            persistIndexSyncLocked()
        }

        return OnlineCacheClearResult(
            cleared = true,
            deletedFiles = deletedFiles,
            deletedBytes = deletedBytes,
            stats = getStats(),
        )
    }

    fun flushIndexNow() {
        synchronized(lock) {
            pendingFlush?.cancel(false)
            pendingFlush = null
            persistIndexSyncLocked()
        }
    }

    private fun evictIfNeededLocked() {
        val iterator = entries.entries.iterator()
        while (totalBytes > maxBytes && iterator.hasNext()) {
            val oldest = iterator.next().value
            iterator.remove()
            totalBytes = (totalBytes - oldest.size).coerceAtLeast(0L)
            blobFileForHash(oldest.hash).delete()
        }
    }

    private fun schedulePersistLocked() {
        if (flushDelayMs <= 0L) {
            persistIndexSyncLocked()
            return
        }
        if (pendingFlush != null && !pendingFlush!!.isDone) return
        pendingFlush = persistExecutor.schedule({
            synchronized(lock) {
                pendingFlush = null
                persistIndexSyncLocked()
            }
        }, flushDelayMs, TimeUnit.MILLISECONDS)
    }

    private fun persistIndexSyncLocked() {
        try {
            cacheRoot.mkdirs()
            val arr = JSONArray()
            for (entry in entries.values) {
                val obj = JSONObject()
                obj.put("key", entry.key)
                obj.put("hash", entry.hash)
                obj.put("size", entry.size)
                obj.put("mimeCode", entry.mimeCode.toInt())
                obj.put("lastAccessMs", entry.lastAccessMs)
                arr.put(obj)
            }
            val root = JSONObject()
            root.put("schemaVersion", 1)
            root.put("fileCount", entries.size)
            root.put("totalBytes", totalBytes)
            root.put("entries", arr)

            val tmpFile = File(cacheRoot, "lru-index.json.tmp")
            MediaPackStore.writeUtf8WithFsync(tmpFile, root.toString())
            MediaPackStore.atomicReplaceFile(tmpFile, indexFile)
        } catch (_: Exception) {
        }
    }

    private fun cleanupBlobsDirectory() {
        if (blobsDir.exists()) {
            MediaPackStore.deleteRecursively(blobsDir)
        }
        blobsDir.mkdirs()
    }

    internal fun blobFileForKey(cacheKey: String): File = blobFileForHash(sha256Hex(cacheKey))

    private fun blobFileForHash(hash: String): File {
        val prefix = hash.substring(0, 2)
        return File(File(blobsDir, prefix), "$hash.bin")
    }

    companion object {
        const val DEFAULT_MAX_BYTES: Long = 419_430_400L // 400 MiB

        fun sha256Hex(input: String): String {
            val digest = MessageDigest.getInstance("SHA-256")
                .digest(input.toByteArray(StandardCharsets.UTF_8))
            val sb = StringBuilder(digest.size * 2)
            for (b in digest) {
                val v = b.toInt() and 0xFF
                sb.append(HEX_CHARS[v ushr 4])
                sb.append(HEX_CHARS[v and 0x0F])
            }
            return sb.toString()
        }

        private val HEX_CHARS = "0123456789abcdef".toCharArray()
    }
}
