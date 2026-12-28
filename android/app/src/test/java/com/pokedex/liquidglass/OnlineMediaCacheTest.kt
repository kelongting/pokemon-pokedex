package com.pokedex.liquidglass

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class OnlineMediaCacheTest {

    @get:Rule
    val tempFolder = TemporaryFolder()

    private fun makePngPayload(size: Int, tag: Byte): ByteArray {
        val bytes = ByteArray(size) { tag }
        bytes[0] = 0x89.toByte()
        bytes[1] = 0x50
        bytes[2] = 0x4E
        bytes[3] = 0x47
        return bytes
    }

    @Test
    fun defaultMaxBytesMatches400MiBContract() {
        assertEquals(419_430_400L, OnlineMediaCache.DEFAULT_MAX_BYTES)
    }

    @Test
    fun lruEvictionAndPersistenceAcrossRestart() {
        val cacheDir = tempFolder.newFolder("media-cache")
        val cache = OnlineMediaCache(cacheRoot = cacheDir, maxBytes = 1_000L, flushDelayMs = 0L)
        val ep = cache.currentEpoch()

        val hitA = cache.put("image/artwork/1", makePngPayload(400, 1), MediaSpec.MIME_PNG, ep)
        val hitB = cache.put("image/artwork/2", makePngPayload(400, 2), MediaSpec.MIME_PNG, ep)
        assertNotNull(hitA)
        assertNotNull(hitB)

        // 验证分桶目录 blobs/<sha256前2位>/<sha256>.bin
        val hashA = OnlineMediaCache.sha256Hex("image/artwork/1")
        assertEquals(hashA.substring(0, 2), hitA!!.blobFile.parentFile?.name)
        assertEquals("$hashA.bin", hitA.blobFile.name)

        // 访问 A，使其成为 MRU，B 成为最老条目
        assertNotNull(cache.get("image/artwork/1"))

        // 写入 C (400B)，总体积 1200 > 1000，应淘汰 B 保留 A 和 C
        val hitC = cache.put("image/artwork/3", makePngPayload(400, 3), MediaSpec.MIME_PNG, ep)
        assertNotNull(hitC)

        assertNull("最久未访问的 B 应被淘汰", cache.get("image/artwork/2"))
        assertFalse("被淘汰的 B 对应 blob 文件应被删除", hitB!!.blobFile.exists())
        assertNotNull("最近访问过的 A 应保留", cache.get("image/artwork/1"))
        assertNotNull("刚写入的 C 应保留", cache.get("image/artwork/3"))

        val stats = cache.getStats()
        assertEquals(2, stats.fileCount)
        assertEquals(800L, stats.totalBytes)
        assertEquals(1_000L, stats.maxBytes)

        cache.flushIndexNow()
        assertTrue(cache.indexFile.isFile)

        // 模拟冷启动重载 O(1) 加载 lru-index.json
        val reloaded = OnlineMediaCache(cacheRoot = cacheDir, maxBytes = 1_000L, flushDelayMs = 0L)
        assertEquals(2, reloaded.getStats().fileCount)
        assertEquals(800L, reloaded.getStats().totalBytes)
        assertNotNull(reloaded.get("image/artwork/1"))
        assertNotNull(reloaded.get("image/artwork/3"))
        assertNull(reloaded.get("image/artwork/2"))
    }

    @Test
    fun clearIncrementsEpochAndBlocksStaleWriteBack() {
        val cacheDir = tempFolder.newFolder("media-cache-epoch")
        val cache = OnlineMediaCache(cacheRoot = cacheDir, maxBytes = 10_000L, flushDelayMs = 0L)

        val epochBeforeClear = cache.currentEpoch()
        assertNotNull(cache.put("image/artwork/25", makePngPayload(512, 7), MediaSpec.MIME_PNG, epochBeforeClear))
        assertEquals(1, cache.getStats().fileCount)

        // 清空缓存：递增 cacheEpoch
        val clearResult = cache.clear()
        assertTrue(clearResult.cleared)
        assertEquals(1, clearResult.deletedFiles)
        assertEquals(512L, clearResult.deletedBytes)
        assertEquals(0, clearResult.stats.fileCount)
        assertEquals(0L, clearResult.stats.totalBytes)
        assertTrue(cache.currentEpoch() > epochBeforeClear)

        // 使用清空前的旧 epoch 回写（模拟并发在途请求返回）必须被拒绝，杜绝脏回写
        val stalePut = cache.put(
            "image/artwork/150",
            makePngPayload(512, 9),
            MediaSpec.MIME_PNG,
            expectedEpoch = epochBeforeClear,
        )
        assertNull(stalePut)
        assertEquals(0, cache.getStats().fileCount)
        assertNull(cache.get("image/artwork/150"))

        // 使用最新 epoch 正常写入
        val freshPut = cache.put(
            "image/artwork/150",
            makePngPayload(512, 9),
            MediaSpec.MIME_PNG,
            expectedEpoch = cache.currentEpoch(),
        )
        assertNotNull(freshPut)
        assertEquals(1, cache.getStats().fileCount)
    }
}
