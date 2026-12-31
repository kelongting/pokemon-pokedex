package com.pokedex.liquidglass

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Assume
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.channels.FileChannel
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.StandardOpenOption
import java.security.MessageDigest
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import java.util.zip.ZipOutputStream

class MediaPackEngineTest {

    @get:Rule
    val tempFolder = TemporaryFolder()

    private val testPacksDir: File = System.getenv("POKEDEX_TEST_PACKS_DIR")
        ?.takeIf { it.isNotBlank() }
        ?.let(::File)
        ?: File(System.getProperty("user.home"), "work/test-packs")

    @Test
    fun miniPackInspectImportMagicAndSliceVerification() {
        val miniZip = File(testPacksDir, "pokedex-mini-test-pack.zip")
        Assume.assumeTrue("未找到外部测试图包（可通过环境变量 POKEDEX_TEST_PACKS_DIR 指定）", miniZip.isFile)
        val zipShaBefore = sha256File(miniZip)

        val packBaseDir = tempFolder.newFolder("media-packs")
        val store = MediaPackStore(packBaseDir, delayedCleanupMs = 0L)

        // 1. 毫秒级 CD 预检（空间充足 vs 空间不足）
        FileChannel.open(miniZip.toPath(), StandardOpenOption.READ).use { ch ->
            val okInspect = MediaPackImporter.inspectZipChannel(ch, availableBytes = 2L * 1024 * 1024 * 1024)
            assertTrue(okInspect.seekable)
            assertEquals(16, okInspect.validEntryCount)
            assertTrue(okInspect.estimatedBytes > 0L)
            assertEquals(okInspect.estimatedBytes + MediaPackImporter.SPACE_BUFFER_BYTES, okInspect.requiredBytes)
            assertTrue(okInspect.hasSpace)
            assertNull(okInspect.errorCode)

            val lowSpaceInspect = MediaPackImporter.inspectZipChannel(ch, availableBytes = 1024L)
            assertFalse(lowSpaceInspect.hasSpace)
            assertEquals("INSUFFICIENT_SPACE", lowSpaceInspect.errorCode)
        }

        // 2. 真实导入至单容器
        val phases = mutableListOf<String>()
        val outcome = FileChannel.open(miniZip.toPath(), StandardOpenOption.READ).use { ch ->
            MediaPackImporter.importFromChannel(
                channel = ch,
                displayName = miniZip.name,
                packNameOverride = null,
                store = store,
                onProgress = { phases.add(it.phase) },
            )
        }

        assertTrue(outcome.ok)
        assertEquals(16, outcome.importedFiles)
        assertEquals(0, outcome.skippedFiles)
        assertTrue(outcome.totalBytes > 0L)
        assertTrue(phases.contains("scanning"))
        assertTrue(phases.contains("importing"))
        assertTrue(phases.contains("finalizing"))
        assertTrue(phases.contains("done"))

        val stats = store.getStats(availableBytes = 1_000_000_000L)
        assertTrue(stats.hasPack)
        assertEquals(16, stats.fileCount)
        assertEquals(outcome.totalBytes, stats.totalBytes)
        assertEquals(1L, stats.packVersion)
        assertNotNull(stats.lastManifestJson)

        // 3. 验证关键真实魔数映射（含 #17 发现的伪装 .gif -> PNG 与伪装 .ogg -> MP3）
        val spriteGen7 = store.lookup("image/sprite-gen7/123")
        assertNotNull("应存在 sprite-gen7/123", spriteGen7)
        assertEquals(MediaSpec.MIME_PNG, spriteGen7!!.mimeCode)
        assertEquals("image/png", MediaSpec.mimeCodeToContentType(spriteGen7.mimeCode))

        val cryLatest25 = store.lookup("audio/cry-latest/25")
        assertNotNull("应存在 audio/cry-latest/25", cryLatest25)
        assertEquals(MediaSpec.MIME_MPEG, cryLatest25!!.mimeCode)
        assertEquals("audio/mpeg", MediaSpec.mimeCodeToContentType(cryLatest25.mimeCode))

        val cryLegacy25 = store.lookup("audio/cry-legacy/25")
        assertNotNull("应存在 audio/cry-legacy/25", cryLegacy25)
        assertEquals(MediaSpec.MIME_OGG, cryLegacy25!!.mimeCode)
        assertEquals("audio/ogg", MediaSpec.mimeCodeToContentType(cryLegacy25.mimeCode))

        val cryLatest1 = store.lookup("audio/cry-latest/1")
        assertNotNull(cryLatest1)
        assertEquals(MediaSpec.MIME_OGG, cryLatest1!!.mimeCode)

        val trainerAaron = store.lookup("image/trainer/aaron")
        assertNotNull(trainerAaron)
        assertEquals(MediaSpec.MIME_WEBP, trainerAaron!!.mimeCode)

        val badgeGalar = store.lookup("image/badge/galar-dark")
        assertNotNull(badgeGalar)
        assertEquals(MediaSpec.MIME_WEBP, badgeGalar!!.mimeCode)

        val itemCapsule = store.lookup("image/item/ability-capsule")
        assertNotNull(itemCapsule)
        assertEquals(MediaSpec.MIME_PNG, itemCapsule!!.mimeCode)

        val showdown25 = store.lookup("image/showdown/25")
        assertNotNull(showdown25)
        assertEquals(MediaSpec.MIME_GIF, showdown25!!.mimeCode)

        val spriteGen8 = store.lookup("image/sprite-gen8/25")
        assertNotNull(spriteGen8)
        assertEquals(MediaSpec.MIME_WEBP, spriteGen8!!.mimeCode)

        // 4. 验证 FileChannel 切片读取与原 ZIP 字节逐位一致 + 206 Range 切片
        ZipFile(miniZip).use { zf ->
            val expectedArtwork25 = zf.getInputStream(zf.getEntry("image/artwork/25.png")).readBytes()
            val lookup25 = store.lookup("image/artwork/25")!!
            assertEquals(expectedArtwork25.size, lookup25.length)

            val fullRead = FileChannelSliceInputStream(
                lookup25.packBinFile,
                lookup25.offset,
                lookup25.length.toLong(),
            ).use { it.readBytes() }
            assertArrayEquals(expectedArtwork25, fullRead)

            // 验证部分 Range 切片
            val sliceStart = 128L
            val sliceLen = 512L
            val sliceRead = FileChannelSliceInputStream(
                lookup25.packBinFile,
                lookup25.offset + sliceStart,
                sliceLen,
            ).use { it.readBytes() }
            assertArrayEquals(
                expectedArtwork25.copyOfRange(128, 128 + 512),
                sliceRead,
            )
        }

        // 5. 冷启动重载验证（重新实例化 MediaPackStore）
        val reloadedStore = MediaPackStore(packBaseDir, delayedCleanupMs = 0L)
        val reloadedStats = reloadedStore.getStats(availableBytes = 1_000_000_000L)
        assertTrue(reloadedStats.hasPack)
        assertEquals(16, reloadedStats.fileCount)
        assertEquals(outcome.totalBytes, reloadedStats.totalBytes)
        assertNotNull(reloadedStore.lookup("audio/cry-latest/1025"))

        // 6. 验证 clearPack
        val cleared = reloadedStore.clearPack(availableBytes = 1_000_000_000L)
        assertTrue(cleared.cleared)
        assertEquals(16, cleared.deletedFiles)
        assertEquals(outcome.totalBytes, cleared.deletedBytes)
        assertFalse(cleared.stats.hasPack)
        assertEquals(0, cleared.stats.fileCount)
        assertEquals(2L, cleared.stats.packVersion)
        assertNull(reloadedStore.lookup("image/artwork/25"))

        // 原 ZIP 未被修改
        assertEquals(zipShaBefore, sha256File(miniZip))
    }

    @Test
    fun locationAssetsImportMagicAndSliceVerification() {
        val fakeGif = ByteArray(96) { 0x47 }.apply {
            "GIF89a".toByteArray(StandardCharsets.US_ASCII).copyInto(this, 0)
        }
        // APNG 文件使用标准 PNG 魔数头，并携带 acTL chunk
        val fakeApng = ByteArray(96) { 0x11 }.apply {
            byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A).copyInto(this, 0)
            byteArrayOf(0x00, 0x00, 0x00, 0x08).copyInto(this, 8)
            "acTL".toByteArray(StandardCharsets.US_ASCII).copyInto(this, 12)
        }
        val fakeWebp = ByteArray(96) { 0x57 }.apply {
            "RIFF".toByteArray(StandardCharsets.US_ASCII).copyInto(this, 0)
            "WEBP".toByteArray(StandardCharsets.US_ASCII).copyInto(this, 8)
        }
        val fakePng = ByteArray(96) { 0x22 }.apply {
            byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A).copyInto(this, 0)
        }
        val manifestJson = """
            {"format":"pokedex-image-pack","version":1,"packName":"地区测试包","includesLocationAssets":true,"locationMapAssetCount":2,"locationSceneAssetCount":2}
        """.trimIndent().toByteArray(StandardCharsets.UTF_8)

        val locationZip = File(tempFolder.root, "location-assets-pack.zip")
        ZipOutputStream(FileOutputStream(locationZip)).use { zos ->
            zos.putNextEntry(ZipEntry("manifest.json"))
            zos.write(manifestJson)
            zos.closeEntry()

            zos.putNextEntry(ZipEntry("image/location-map/kanto-gen1.gif"))
            zos.write(fakeGif)
            zos.closeEntry()

            zos.putNextEntry(ZipEntry("image/location-map/paldea-animated.png"))
            zos.write(fakeApng)
            zos.closeEntry()

            zos.putNextEntry(ZipEntry("image/location-scene/vermilion-city.webp"))
            zos.write(fakeWebp)
            zos.closeEntry()

            zos.putNextEntry(ZipEntry("image/location-scene/pallet-town.png"))
            zos.write(fakePng)
            zos.closeEntry()

            zos.putNextEntry(ZipEntry("image/location-map/InvalidSlug.gif"))
            zos.write(fakeGif)
            zos.closeEntry()
        }

        val packBaseDir = tempFolder.newFolder("location-media-packs")
        val store = MediaPackStore(packBaseDir, delayedCleanupMs = 0L)

        FileChannel.open(locationZip.toPath(), StandardOpenOption.READ).use { ch ->
            val inspect = MediaPackImporter.inspectZipChannel(ch, availableBytes = 1024L * 1024 * 1024)
            assertTrue(inspect.seekable)
            assertEquals(4, inspect.validEntryCount)
            assertEquals("locations", inspect.detectedSlot)
            assertTrue(inspect.hasSpace)
        }

        val outcome = FileChannel.open(locationZip.toPath(), StandardOpenOption.READ).use { ch ->
            MediaPackImporter.importFromChannel(ch, locationZip.name, null, store)
        }
        assertTrue(outcome.ok)
        assertEquals("locations", outcome.targetSlot)
        assertEquals(4, outcome.importedFiles)
        assertEquals(1, outcome.skippedFiles)
        assertEquals(2, outcome.snapshot.meta.variants["location-map"])
        assertEquals(2, outcome.snapshot.meta.variants["location-scene"])

        val gifMap = store.lookup("image/location-map/kanto-gen1")
        assertNotNull(gifMap)
        assertEquals(MediaSpec.MIME_GIF, gifMap!!.mimeCode)
        assertEquals("image/gif", MediaSpec.mimeCodeToContentType(gifMap.mimeCode))
        assertArrayEquals(
            fakeGif,
            FileChannelSliceInputStream(gifMap.packBinFile, gifMap.offset, gifMap.length.toLong()).use { it.readBytes() },
        )

        val apngMap = store.lookup("image/location-map/paldea-animated")
        assertNotNull(apngMap)
        assertEquals(MediaSpec.MIME_PNG, apngMap!!.mimeCode)
        assertEquals("image/png", MediaSpec.mimeCodeToContentType(apngMap.mimeCode))
        assertArrayEquals(
            fakeApng,
            FileChannelSliceInputStream(apngMap.packBinFile, apngMap.offset, apngMap.length.toLong()).use { it.readBytes() },
        )

        val webpScene = store.lookup("image/location-scene/vermilion-city")
        assertNotNull(webpScene)
        assertEquals(MediaSpec.MIME_WEBP, webpScene!!.mimeCode)
        assertEquals("image/webp", MediaSpec.mimeCodeToContentType(webpScene.mimeCode))
        assertArrayEquals(
            fakeWebp,
            FileChannelSliceInputStream(webpScene.packBinFile, webpScene.offset, webpScene.length.toLong()).use { it.readBytes() },
        )

        val pngScene = store.lookup("image/location-scene/pallet-town")
        assertNotNull(pngScene)
        assertEquals(MediaSpec.MIME_PNG, pngScene!!.mimeCode)
        assertEquals("image/png", MediaSpec.mimeCodeToContentType(pngScene.mimeCode))

        // 空包提示文案应同步为 20 类图片
        val emptyZip = File(tempFolder.root, "empty-location.zip")
        ZipOutputStream(FileOutputStream(emptyZip)).use { zos ->
            zos.putNextEntry(ZipEntry("image/unknown/foo.png"))
            zos.write(fakePng)
            zos.closeEntry()
        }
        FileChannel.open(emptyZip.toPath(), StandardOpenOption.READ).use { ch ->
            val inspect = MediaPackImporter.inspectZipChannel(ch, availableBytes = 1024L * 1024 * 1024)
            assertEquals("NO_VALID_ENTRIES", inspect.errorCode)
            assertTrue(inspect.error?.contains("20 类图片") == true)
        }
    }

    @Test
    fun allSixBadPacksAreSafelyBlockedOrDeduplicatedWithoutHarmingExistingPack() {
        val miniZip = File(testPacksDir, "pokedex-mini-test-pack.zip")
        val badCorrupt = File(testPacksDir, "bad-corrupt.zip")
        val badTraversal = File(testPacksDir, "bad-path-traversal.zip")
        val badSymlink = File(testPacksDir, "bad-symlink.zip")
        val badZeroValid = File(testPacksDir, "bad-zero-valid-entries.zip")
        val badOversized = File(testPacksDir, "bad-oversized-entry-26mb.zip")
        val badDuplicate = File(testPacksDir, "bad-duplicate-target.zip")

        val allSourceFiles = listOf(
            miniZip,
            badCorrupt,
            badTraversal,
            badSymlink,
            badZeroValid,
            badOversized,
            badDuplicate,
        )
        Assume.assumeTrue(
            "未找到外部安全异常测试包（可通过环境变量 POKEDEX_TEST_PACKS_DIR 指定）",
            allSourceFiles.all { it.isFile },
        )
        val originalHashes = allSourceFiles.associateWith { sha256File(it) }

        val sandboxRoot = tempFolder.newFolder("sandbox")
        val packBaseDir = File(sandboxRoot, "media-packs")
        val store = MediaPackStore(packBaseDir, delayedCleanupMs = 0L)

        // 先导入一份完好的旧包
        val initialOutcome = FileChannel.open(miniZip.toPath(), StandardOpenOption.READ).use { ch ->
            MediaPackImporter.importFromChannel(ch, miniZip.name, null, store)
        }
        val oldPackId = initialOutcome.snapshot.packId
        val oldVersion = initialOutcome.snapshot.packVersion
        assertEquals(16, store.getStats(0L).fileCount)

        // 依次攻击 5 个必须整包失败的恶意/异常包
        val failingCases = listOf(
            badCorrupt to "CORRUPT_ZIP",
            badTraversal to "NO_VALID_ENTRIES",
            badSymlink to "NO_VALID_ENTRIES",
            badZeroValid to "NO_VALID_ENTRIES",
            badOversized to "NO_VALID_ENTRIES",
        )

        for ((badZip, expectedCode) in failingCases) {
            try {
                FileChannel.open(badZip.toPath(), StandardOpenOption.READ).use { ch ->
                    MediaPackImporter.importFromChannel(ch, badZip.name, null, store)
                }
                fail("异常包 ${badZip.name} 不应导入成功")
            } catch (e: MediaPackException) {
                assertEquals("异常包 ${badZip.name} 错误码不符", expectedCode, e.errorCode)
            }

            // 断言旧包完好无损、staging 零残留、沙盒外零逃逸文件
            assertEquals(oldPackId, store.getActiveSnapshot()?.packId)
            assertEquals(oldVersion, store.getCurrentPackVersion())
            assertEquals(16, store.getStats(0L).fileCount)
            assertNotNull(store.lookup("image/artwork/25"))
            assertEquals(0, store.stagingDir.listFiles()?.size ?: 0)
            assertFalse(File(sandboxRoot, "escape.png").exists())
            assertFalse(File(sandboxRoot, "evil.png").exists())
            assertFalse(File(packBaseDir, "escape.png").exists())
            assertFalse(File(packBaseDir, "evil.png").exists())
        }

        // 测试第 6 个包：bad-duplicate-target.zip（3 条同目标键，导入首条、跳过后续 2 条）
        val dupOutcome = FileChannel.open(badDuplicate.toPath(), StandardOpenOption.READ).use { ch ->
            MediaPackImporter.importFromChannel(ch, badDuplicate.name, null, store)
        }
        assertTrue(dupOutcome.ok)
        assertEquals(1, dupOutcome.importedFiles)
        assertEquals(2, dupOutcome.skippedFiles)
        val keptEntry = store.lookup("image/artwork/25")
        assertNotNull(keptEntry)
        assertEquals(118_057, keptEntry!!.length)
        assertEquals(MediaSpec.MIME_PNG, keptEntry.mimeCode)

        // 验证全部源 ZIP 文件未被修改或删除（SHA-256 100% 不变）
        for ((file, expectedHash) in originalHashes) {
            assertTrue("源 ZIP 不应被删除: ${file.name}", file.isFile)
            assertEquals("源 ZIP 不应被修改: ${file.name}", expectedHash, sha256File(file))
        }
    }

    @Test
    fun stripsCommonTopFolderAndSkipsMacOsJunkAndEncryptedEntries() {
        val fakePng = ByteArray(128).apply {
            this[0] = 0x89.toByte()
            this[1] = 0x50
            this[2] = 0x4E
            this[3] = 0x47
        }
        val wrappedZip = File(tempFolder.root, "wrapped-pack.zip")
        ZipOutputStream(FileOutputStream(wrappedZip)).use { zos ->
            zos.putNextEntry(ZipEntry("__MACOSX/._image.png"))
            zos.write(fakePng)
            zos.closeEntry()

            zos.putNextEntry(ZipEntry("custom-pack-root/.DS_Store"))
            zos.write("junk".toByteArray())
            zos.closeEntry()

            zos.putNextEntry(ZipEntry("custom-pack-root/image/artwork/25.png"))
            zos.write(fakePng)
            zos.closeEntry()
        }

        val store = MediaPackStore(tempFolder.newFolder("wrapped-store"), delayedCleanupMs = 0L)
        val outcome = FileChannel.open(wrappedZip.toPath(), StandardOpenOption.READ).use { ch ->
            MediaPackImporter.importFromChannel(ch, wrappedZip.name, "自定义包装包", store)
        }
        assertEquals(1, outcome.importedFiles)
        assertNotNull(store.lookup("image/artwork/25"))
        assertEquals("自定义包装包", store.getStats(0L).packName)

        // 构造一个带加密标志 (general purpose bit 0 = 1) 的单条目 ZIP，验证被跳过并因 0 有效条目拒入
        val encryptedZip = createMinimalEncryptedZip(File(tempFolder.root, "encrypted.zip"))
        try {
            FileChannel.open(encryptedZip.toPath(), StandardOpenOption.READ).use { ch ->
                MediaPackImporter.importFromChannel(ch, encryptedZip.name, null, store)
            }
            fail("加密条目 ZIP 应因 0 有效条目被拒")
        } catch (e: MediaPackException) {
            assertEquals("NO_VALID_ENTRIES", e.errorCode)
        }
    }

    @Test
    fun corruptedPkixFooterIsRejectedSafelyOnReload() {
        val miniZip = File(testPacksDir, "pokedex-mini-test-pack.zip")
        Assume.assumeTrue("未找到外部测试图包（可通过环境变量 POKEDEX_TEST_PACKS_DIR 指定）", miniZip.isFile)
        val packBaseDir = tempFolder.newFolder("corrupt-footer-store")
        val store = MediaPackStore(packBaseDir, delayedCleanupMs = 0L)
        val outcome = FileChannel.open(miniZip.toPath(), StandardOpenOption.READ).use { ch ->
            MediaPackImporter.importFromChannel(ch, miniZip.name, null, store)
        }

        // 篡改 pack.bin 末尾追加 4 字节，使 Footer dataFileSize 不一致
        FileOutputStream(outcome.snapshot.packBinFile, true).use { fos ->
            fos.write(byteArrayOf(1, 2, 3, 4))
        }

        val reloaded = MediaPackStore(packBaseDir, delayedCleanupMs = 0L)
        assertNull("Footer 校验不通过时应安全忽略损坏包", reloaded.getActiveSnapshot())
        assertFalse(reloaded.getStats(0L).hasPack)
    }

    @Test
    fun midImportCancelAndImportManagerStateMachinePreserveOldPack() {
        val miniZip = File(testPacksDir, "pokedex-mini-test-pack.zip")
        Assume.assumeTrue("未找到外部测试图包（可通过环境变量 POKEDEX_TEST_PACKS_DIR 指定）", miniZip.isFile)
        val packBaseDir = tempFolder.newFolder("cancel-store")
        val store = MediaPackStore(packBaseDir, delayedCleanupMs = 0L)

        // 先导入旧包
        val initial = FileChannel.open(miniZip.toPath(), StandardOpenOption.READ).use { ch ->
            MediaPackImporter.importFromChannel(ch, miniZip.name, "初始旧包", store)
        }
        val oldPackId = initial.snapshot.packId

        val progressEvents = mutableListOf<MediaPackImportStatusSnapshot>()
        val packUpdatedCount = mutableListOf<Long>()
        val screenStates = mutableListOf<Boolean>()

        val manager = MediaPackImportManager(
            mediaPackStore = store,
            availableBytesProvider = { 2L * 1024 * 1024 * 1024 },
            onProgressEvent = { progressEvents.add(it) },
            onPackUpdatedEvent = { v, _, _, _ -> packUpdatedCount.add(v) },
            onKeepScreenOnChanged = { screenStates.add(it) },
        )

        val taskId = manager.tryBeginTask("待取消导入.zip")
        assertNotNull(taskId)
        assertTrue(manager.isImporting())
        // 并发启动必须被拒
        assertNull(manager.tryBeginTask("重复任务.zip"))

        var seenItems = 0
        try {
            FileChannel.open(miniZip.toPath(), StandardOpenOption.READ).use { ch ->
                MediaPackImporter.importFromChannel(
                    channel = ch,
                    displayName = miniZip.name,
                    packNameOverride = "被取消的新包",
                    store = store,
                    isCancelled = { manager.isCancelRequested() },
                    onProgress = { ev ->
                        manager.updateProgress(taskId!!, ev)
                        if (ev.phase == "importing") {
                            seenItems += 1
                            if (seenItems >= 1) {
                                manager.requestCancel()
                            }
                        }
                    },
                )
            }
            fail("取消信号触发后导入应中止")
        } catch (e: MediaPackException) {
            assertEquals("CANCELED", e.errorCode)
            manager.completeCanceled(taskId!!)
        }

        assertFalse(manager.isImporting())
        val canceledStatus = manager.getStatusSnapshot()
        assertEquals("canceled", canceledStatus.phase)
        assertEquals(oldPackId, store.getActiveSnapshot()?.packId)
        assertEquals("初始旧包", store.getStats(0L).packName)
        assertEquals(0, store.stagingDir.listFiles()?.size ?: 0)
        assertEquals(listOf(true, false), screenStates)
        assertTrue(packUpdatedCount.isEmpty())
        assertTrue(progressEvents.last().phase == "canceled")
    }

    @Test
    fun dualSlotCoexistenceSelectiveClearOverlapCleanupAndLegacyUpgrade() {
        val fakePngCore = ByteArray(128) { 0x11 }.apply {
            byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A).copyInto(this, 0)
        }
        val fakePngNewCore = ByteArray(160) { 0x33 }.apply {
            byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A).copyInto(this, 0)
        }
        val fakeGifLoc = ByteArray(96) { 0x47 }.apply {
            "GIF89a".toByteArray(StandardCharsets.US_ASCII).copyInto(this, 0)
        }
        val fakeWebpScene = ByteArray(96) { 0x57 }.apply {
            "RIFF".toByteArray(StandardCharsets.US_ASCII).copyInto(this, 0)
            "WEBP".toByteArray(StandardCharsets.US_ASCII).copyInto(this, 8)
        }
        val fakePngSceneAlt = ByteArray(120) { 0x66 }.apply {
            byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A).copyInto(this, 0)
        }

        // 构造老版主包（无地点资产）
        val coreOnlyZip = File(tempFolder.root, "core-only.zip")
        ZipOutputStream(FileOutputStream(coreOnlyZip)).use { zos ->
            zos.putNextEntry(ZipEntry("manifest.json"))
            zos.write(
                """{"format":"pokedex-image-pack","version":1,"packName":"旧版主包","includesLocationAssets":false}"""
                    .toByteArray(StandardCharsets.UTF_8),
            )
            zos.closeEntry()

            zos.putNextEntry(ZipEntry("image/artwork/25.png"))
            zos.write(fakePngCore)
            zos.closeEntry()

            zos.putNextEntry(ZipEntry("image/item/master-ball.png"))
            zos.write(fakePngCore)
            zos.closeEntry()
        }

        // 构造纯地点扩展包
        val locationsZip = File(tempFolder.root, "locations-addon.zip")
        ZipOutputStream(FileOutputStream(locationsZip)).use { zos ->
            zos.putNextEntry(ZipEntry("manifest.json"))
            zos.write(
                """{"format":"pokedex-image-pack","version":1,"preset":"locations","packName":"地区地图增强包","includesLocationAssets":true,"locationMapAssetCount":1,"locationSceneAssetCount":1}"""
                    .toByteArray(StandardCharsets.UTF_8),
            )
            zos.closeEntry()

            zos.putNextEntry(ZipEntry("image/location-map/kanto-gen1.gif"))
            zos.write(fakeGifLoc)
            zos.closeEntry()

            zos.putNextEntry(ZipEntry("image/location-scene/vermilion-city.webp"))
            zos.write(fakeWebpScene)
            zos.closeEntry()
        }

        // 构造新版含地点资产全量主包
        val fullCoreZip = File(tempFolder.root, "core-with-locations.zip")
        ZipOutputStream(FileOutputStream(fullCoreZip)).use { zos ->
            zos.putNextEntry(ZipEntry("manifest.json"))
            zos.write(
                """{"format":"pokedex-image-pack","version":1,"preset":"all","packName":"新版全量主包","includesLocationAssets":true,"locationMapAssetCount":1,"locationSceneAssetCount":1}"""
                    .toByteArray(StandardCharsets.UTF_8),
            )
            zos.closeEntry()

            zos.putNextEntry(ZipEntry("image/artwork/25.png"))
            zos.write(fakePngNewCore)
            zos.closeEntry()

            zos.putNextEntry(ZipEntry("image/location-map/kanto-gen1.gif"))
            zos.write(fakeGifLoc)
            zos.closeEntry()

            zos.putNextEntry(ZipEntry("image/location-scene/vermilion-city.png"))
            zos.write(fakePngSceneAlt)
            zos.closeEntry()
        }

        // 场景④：老版仅 current.ptr（无 locations.ptr）启动兼容
        val legacyBaseDir = tempFolder.newFolder("legacy-single-slot")
        val legacyStore = MediaPackStore(legacyBaseDir, delayedCleanupMs = 0L)
        val coreOutcome = FileChannel.open(coreOnlyZip.toPath(), StandardOpenOption.READ).use { ch ->
            val inspect = MediaPackImporter.inspectZipChannel(ch, 2L * 1024 * 1024 * 1024)
            assertEquals("core", inspect.detectedSlot)
            MediaPackImporter.importFromChannel(ch, coreOnlyZip.name, null, legacyStore)
        }
        assertEquals("core", coreOutcome.targetSlot)
        assertTrue(legacyStore.currentPtrFile.isFile)
        assertFalse(legacyStore.locationsPtrFile.exists())

        val reloadedLegacy = MediaPackStore(legacyBaseDir, delayedCleanupMs = 0L)
        val legacyStats = reloadedLegacy.getStats(1_000_000_000L)
        assertTrue(legacyStats.hasPack)
        assertEquals(2, legacyStats.fileCount)
        assertEquals("旧版主包", legacyStats.packName)
        assertEquals(1, legacyStats.slots.size)
        assertNotNull(legacyStats.slots["core"])
        assertNull(legacyStats.slots["locations"])
        assertNotNull(reloadedLegacy.lookup("image/artwork/25"))

        // 场景①：先导 core 再导纯 locations 扩展包 -> 双槽共存不覆盖
        val locOutcome = FileChannel.open(locationsZip.toPath(), StandardOpenOption.READ).use { ch ->
            val inspect = MediaPackImporter.inspectZipChannel(ch, 2L * 1024 * 1024 * 1024)
            assertEquals("locations", inspect.detectedSlot)
            MediaPackImporter.importFromChannel(ch, locationsZip.name, null, reloadedLegacy)
        }
        assertEquals("locations", locOutcome.targetSlot)
        assertTrue(reloadedLegacy.currentPtrFile.isFile)
        assertTrue(reloadedLegacy.locationsPtrFile.isFile)
        assertEquals(coreOutcome.snapshot.packId, reloadedLegacy.getSlotSnapshot(PackSlot.CORE)?.packId)
        assertEquals(locOutcome.snapshot.packId, reloadedLegacy.getSlotSnapshot(PackSlot.LOCATIONS)?.packId)

        val dualStats = reloadedLegacy.getStats(1_000_000_000L)
        assertTrue(dualStats.hasPack)
        assertEquals(4, dualStats.fileCount)
        assertEquals(coreOutcome.totalBytes + locOutcome.totalBytes, dualStats.totalBytes)
        assertEquals("旧版主包", dualStats.packName)
        assertEquals(1, dualStats.variants["artwork"])
        assertEquals(1, dualStats.variants["item"])
        assertEquals(1, dualStats.variants["location-map"])
        assertEquals(1, dualStats.variants["location-scene"])
        assertEquals(2, dualStats.slots.size)
        assertEquals("旧版主包", dualStats.slots["core"]?.packName)
        assertEquals(2, dualStats.slots["core"]?.fileCount)
        assertEquals("地区地图增强包", dualStats.slots["locations"]?.packName)
        assertEquals(2, dualStats.slots["locations"]?.fileCount)
        val mergedManifest = org.json.JSONObject(dualStats.lastManifestJson!!)
        assertTrue(mergedManifest.getBoolean("includesLocationAssets"))
        assertEquals(1, mergedManifest.getInt("locationMapAssetCount"))
        assertEquals(1, mergedManifest.getInt("locationSceneAssetCount"))

        // 冷启动重载：双槽目录均不得被清扫误删
        val reloadedDual = MediaPackStore(legacyBaseDir, delayedCleanupMs = 0L)
        assertNotNull(reloadedDual.lookup("image/artwork/25"))
        assertNotNull(reloadedDual.lookup("image/location-map/kanto-gen1"))
        assertNotNull(reloadedDual.lookup("image/location-scene/vermilion-city"))
        assertEquals(2, reloadedDual.packsDir.listFiles()?.size ?: 0)

        // 场景②：仅清 locations 槽 -> core 主包纹丝不动
        val clearLocResult = reloadedDual.clearPack(1_000_000_000L, slot = "locations")
        assertTrue(clearLocResult.cleared)
        assertEquals(2, clearLocResult.deletedFiles)
        assertEquals(locOutcome.totalBytes, clearLocResult.deletedBytes)
        assertFalse(reloadedDual.locationsPtrFile.exists())
        assertTrue(reloadedDual.currentPtrFile.isFile)
        assertTrue(clearLocResult.stats.hasPack)
        assertEquals(2, clearLocResult.stats.fileCount)
        assertEquals(coreOutcome.totalBytes, clearLocResult.stats.totalBytes)
        assertEquals(1, clearLocResult.stats.slots.size)
        assertNotNull(clearLocResult.stats.slots["core"])
        assertNull(clearLocResult.stats.slots["locations"])
        assertNotNull(reloadedDual.lookup("image/artwork/25"))
        assertNull(reloadedDual.lookup("image/location-map/kanto-gen1"))
        assertEquals(1, reloadedDual.packsDir.listFiles()?.size ?: 0)

        // 场景③：重新导入纯 locations，验证 locations 优先命中，再导含地点图的新版全量 core -> 自动清理旧 locations 槽
        val locOutcome2 = FileChannel.open(locationsZip.toPath(), StandardOpenOption.READ).use { ch ->
            MediaPackImporter.importFromChannel(ch, locationsZip.name, null, reloadedDual)
        }
        val oldLocDir = locOutcome2.snapshot.packDir
        assertTrue(oldLocDir.isDirectory)
        assertTrue(reloadedDual.locationsPtrFile.isFile)

        // 非法槽位参数拒绝执行，确保不会误删
        try {
            reloadedDual.clearPack(1_000_000_000L, slot = "unknown")
            fail("非法 slot 参数应抛出异常")
        } catch (_: IllegalArgumentException) {
            assertNotNull(reloadedDual.lookup("image/artwork/25"))
            assertNotNull(reloadedDual.lookup("image/location-map/kanto-gen1"))
        }

        val fullCoreOutcome = FileChannel.open(fullCoreZip.toPath(), StandardOpenOption.READ).use { ch ->
            val inspect = MediaPackImporter.inspectZipChannel(ch, 2L * 1024 * 1024 * 1024)
            assertEquals("core", inspect.detectedSlot)
            MediaPackImporter.importFromChannel(ch, fullCoreZip.name, null, reloadedDual)
        }
        assertEquals("core", fullCoreOutcome.targetSlot)
        assertFalse("含地点资产的新 core 包应清理 locations.ptr", reloadedDual.locationsPtrFile.exists())
        assertFalse("旧 locations 目录应被清理", oldLocDir.exists())
        assertNull(reloadedDual.getSlotSnapshot(PackSlot.LOCATIONS))
        assertEquals(fullCoreOutcome.snapshot.packId, reloadedDual.getSlotSnapshot(PackSlot.CORE)?.packId)
        assertEquals(1, reloadedDual.packsDir.listFiles()?.size ?: 0)

        // 新 core 的实景图（PNG）生效，不再被旧 locations 的 WEBP 遮蔽
        val sceneLookup = reloadedDual.lookup("image/location-scene/vermilion-city")
        assertNotNull(sceneLookup)
        assertEquals(MediaSpec.MIME_PNG, sceneLookup!!.mimeCode)

        val finalStats = reloadedDual.getStats(1_000_000_000L)
        assertEquals(3, finalStats.fileCount)
        assertEquals("新版全量主包", finalStats.packName)
        assertEquals(1, finalStats.slots.size)
        assertNotNull(finalStats.slots["core"])
        assertNull(finalStats.slots["locations"])
    }

    @Test
    fun fullPack1903MbEndToEndBenchmark() {
        Assume.assumeTrue(
            "跳过 1.903 GB 全量包压测（设置环境变量 RUN_FULL_PACK_BENCH=1 开启）",
            System.getenv("RUN_FULL_PACK_BENCH") == "1",
        )

        val fullZip = System.getenv("POKEDEX_FULL_PACK_PATH")
            ?.takeIf { it.isNotBlank() }
            ?.let(::File)
            ?: listOf(
                File("../packs/pokemon-all-images-gen1-9.zip"),
                File("packs/pokemon-all-images-gen1-9.zip"),
            ).firstOrNull { it.isFile }
            ?: File("../packs/pokemon-all-images-gen1-9.zip")
        assertTrue("未找到 1.903 GB 真实全量离线图包: ${fullZip.absolutePath}", fullZip.isFile)

        val sizeBefore = fullZip.length()
        val mtimeBefore = fullZip.lastModified()
        val shaBefore = sha256File(fullZip)

        val benchDir = Files.createTempDirectory("pokedex-full-pack-bench-").toFile()
        try {
            val store = MediaPackStore(benchDir, delayedCleanupMs = 0L)

            // 1. 毫秒级 CD 预检
            val inspectStartNs = System.nanoTime()
            val inspect = FileChannel.open(fullZip.toPath(), StandardOpenOption.READ).use { ch ->
                MediaPackImporter.inspectZipChannel(ch, availableBytes = 10L * 1024 * 1024 * 1024)
            }
            val inspectMs = (System.nanoTime() - inspectStartNs) / 1_000_000.0

            assertTrue("全量包应支持随机读取", inspect.seekable)
            assertEquals("CD 预检有效条目数应为 13203", 13_203, inspect.validEntryCount)
            assertTrue("10 GiB 可用空间下应通过空间校验", inspect.hasSpace)
            assertNull("CD 预检不应报错", inspect.errorCode)

            // 2. 完整写入 PKIX 单容器（pack.bin + pack.idx + pack.meta.json + current.ptr）
            val importStartNs = System.nanoTime()
            val outcome = FileChannel.open(fullZip.toPath(), StandardOpenOption.READ).use { ch ->
                MediaPackImporter.importFromChannel(
                    channel = ch,
                    displayName = fullZip.name,
                    packNameOverride = null,
                    store = store,
                )
            }
            val importMs = (System.nanoTime() - importStartNs) / 1_000_000.0

            assertTrue(outcome.ok)
            assertEquals(13_203, outcome.importedFiles)
            assertEquals(0, outcome.skippedFiles)

            val packBinFile = outcome.snapshot.packBinFile
            val packIdxFile = File(outcome.snapshot.packDir, MediaPackStore.PACK_IDX_NAME)
            val packMetaFile = File(outcome.snapshot.packDir, MediaPackStore.PACK_META_NAME)
            val packBinBytes = packBinFile.length()
            val packIdxBytes = packIdxFile.length()
            val packMetaBytes = packMetaFile.length()
            assertEquals(outcome.totalBytes, packBinBytes)

            // 3. 冷启动 O(1) 加载验证
            val reloadStartNs = System.nanoTime()
            val reloadedStore = MediaPackStore(benchDir, delayedCleanupMs = 0L)
            val reloadMs = (System.nanoTime() - reloadStartNs) / 1_000_000.0
            assertEquals(13_203, reloadedStore.getStats(0L).fileCount)

            // 4. 抽查新补道具 image/item/acro-bike
            val acroBike = reloadedStore.lookup("image/item/acro-bike")
            assertNotNull("应包含 image/item/acro-bike", acroBike)
            assertEquals(MediaSpec.MIME_PNG, acroBike!!.mimeCode)
            assertEquals("image/png", MediaSpec.mimeCodeToContentType(acroBike.mimeCode))

            // 5. 抽查全部 5 张伪装 PNG 魔数的 .gif（必须按真实魔数映射为 image/png）
            val fakeGifIds = listOf(123, 212, 251, 488, 795)
            for (id in fakeGifIds) {
                val entry = reloadedStore.lookup("image/sprite-gen7/$id")
                assertNotNull("应包含伪装 .gif 条目 image/sprite-gen7/$id", entry)
                assertEquals("sprite-gen7/$id 应识别为 PNG 魔数", MediaSpec.MIME_PNG, entry!!.mimeCode)
                assertEquals("image/png", MediaSpec.mimeCodeToContentType(entry.mimeCode))
            }

            // 6. 抽查 14.43 MiB 大图 image/sprite-gen8/718：流式切片 SHA-256 与原 ZIP 无损一致 + HTTP 206 Range 切片
            val big718 = reloadedStore.lookup("image/sprite-gen8/718")
            assertNotNull("应包含 14.43 MiB image/sprite-gen8/718", big718)
            assertEquals(15_131_690, big718!!.length)
            assertEquals(MediaSpec.MIME_WEBP, big718.mimeCode)
            assertEquals("image/webp", MediaSpec.mimeCodeToContentType(big718.mimeCode))

            val container718Sha = FileChannelSliceInputStream(
                big718.packBinFile,
                big718.offset,
                big718.length.toLong(),
            ).use { sha256Stream(it) }

            val containerAcroBytes = FileChannelSliceInputStream(
                acroBike.packBinFile,
                acroBike.offset,
                acroBike.length.toLong(),
            ).use { it.readBytes() }

            ZipFile(fullZip).use { zf ->
                val zip718Sha = zf.getInputStream(zf.getEntry("image/sprite-gen8/718.webp")).use { sha256Stream(it) }
                assertEquals("718.webp 单容器流式切片读取必须与原 ZIP 逐字节一致", zip718Sha, container718Sha)

                val zipAcroBytes = zf.getInputStream(zf.getEntry("image/item/acro-bike.png")).use { it.readBytes() }
                assertArrayEquals("acro-bike 字节必须与原 ZIP 一致", zipAcroBytes, containerAcroBytes)

                // 通过 MediaRequestHandler 实测 1 MiB Range 206 切片响应
                val dummyCache = OnlineMediaCache(File(benchDir, "bench-cache"), flushDelayMs = 0L)
                val handler = MediaRequestHandler(reloadedStore, dummyCache, AssetManifestRepository(emptyList()))
                val rangeResp = handler.handle(
                    method = "GET",
                    path = "/api/media/image/718/sprite-gen8",
                    querySlug = null,
                    requestHeaders = mapOf("Range" to "bytes=1048576-2097151"),
                )!!
                assertEquals(206, rangeResp.statusCode)
                assertEquals("PACK", rangeResp.headers["X-Pokedex-Cache"])
                assertEquals("image/webp", rangeResp.headers["Content-Type"])
                assertEquals("bytes 1048576-2097151/15131690", rangeResp.headers["Content-Range"])
                assertEquals("1048576", rangeResp.headers["Content-Length"])
                val rangeSliceBytes = rangeResp.bodyStream.use { it.readBytes() }
                assertEquals(1_048_576, rangeSliceBytes.size)

                val expectedSlice = ByteArray(1_048_576)
                zf.getInputStream(zf.getEntry("image/sprite-gen8/718.webp")).use { ins ->
                    var toSkip = 1_048_576L
                    while (toSkip > 0L) {
                        val skipped = ins.skip(toSkip)
                        if (skipped <= 0L) break
                        toSkip -= skipped
                    }
                    var readOff = 0
                    while (readOff < expectedSlice.size) {
                        val n = ins.read(expectedSlice, readOff, expectedSlice.size - readOff)
                        if (n <= 0) break
                        readOff += n
                    }
                    assertEquals(expectedSlice.size, readOff)
                }
                assertArrayEquals("718.webp 206 Range 1 MiB 切片应逐字节一致", expectedSlice, rangeSliceBytes)
            }

            // 7. 校验原 1.903 GB ZIP 零修改
            assertEquals("原 ZIP 文件大小不得变化", sizeBefore, fullZip.length())
            assertEquals("原 ZIP 修改时间不得变化", mtimeBefore, fullZip.lastModified())
            assertEquals("原 ZIP SHA-256 必须完全不变", shaBefore, sha256File(fullZip))

            println(
                "[FULL_PACK_BENCH] zipBytes=$sizeBefore inspectMs=${"%.1f".format(inspectMs)} " +
                    "importMs=${"%.1f".format(importMs)} reloadMs=${"%.1f".format(reloadMs)} " +
                    "imported=${outcome.importedFiles} skipped=${outcome.skippedFiles} " +
                    "packBinBytes=$packBinBytes packIdxBytes=$packIdxBytes packMetaBytes=$packMetaBytes " +
                    "fakePngInGif=${fakeGifIds.size}/5 big718Bytes=${big718.length} " +
                    "big718Sha256=$container718Sha zipSha256=$shaBefore",
            )
        } finally {
            MediaPackStore.deleteRecursively(benchDir)
            assertFalse("系统临时目录必须在 finally 中彻底清理", benchDir.exists())
        }
    }

    private fun createMinimalEncryptedZip(target: File): File {
        val nameBytes = "image/artwork/25.png".toByteArray(StandardCharsets.UTF_8)
        val payload = ByteArray(64) { 0x41 }
        val crc = CRC32().apply { update(payload) }.value.toInt()

        val baos = ByteArrayOutputStream()
        // Local File Header (30 + nameLen)
        val lfh = ByteBuffer.allocate(30).order(ByteOrder.LITTLE_ENDIAN)
        lfh.putInt(0x04034b50)
        lfh.putShort(20) // version needed
        lfh.putShort(0x0001) // encrypted flag bit 0
        lfh.putShort(0) // STORE
        lfh.putShort(0) // mod time
        lfh.putShort(0) // mod date
        lfh.putInt(crc)
        lfh.putInt(payload.size)
        lfh.putInt(payload.size)
        lfh.putShort(nameBytes.size.toShort())
        lfh.putShort(0)
        baos.write(lfh.array())
        baos.write(nameBytes)
        baos.write(payload)

        val cdOffset = baos.size()
        // Central Directory Header (46 + nameLen)
        val cdh = ByteBuffer.allocate(46).order(ByteOrder.LITTLE_ENDIAN)
        cdh.putInt(0x02014b50)
        cdh.putShort(((3 shl 8) or 20).toShort())
        cdh.putShort(20)
        cdh.putShort(0x0001) // encrypted flag bit 0
        cdh.putShort(0) // STORE
        cdh.putShort(0)
        cdh.putShort(0)
        cdh.putInt(crc)
        cdh.putInt(payload.size)
        cdh.putInt(payload.size)
        cdh.putShort(nameBytes.size.toShort())
        cdh.putShort(0)
        cdh.putShort(0)
        cdh.putShort(0)
        cdh.putShort(0)
        cdh.putInt(0)
        cdh.putInt(0) // local header offset
        baos.write(cdh.array())
        baos.write(nameBytes)

        val cdSize = baos.size() - cdOffset
        // EOCD (22 bytes)
        val eocd = ByteBuffer.allocate(22).order(ByteOrder.LITTLE_ENDIAN)
        eocd.putInt(0x06054b50)
        eocd.putShort(0)
        eocd.putShort(0)
        eocd.putShort(1)
        eocd.putShort(1)
        eocd.putInt(cdSize)
        eocd.putInt(cdOffset)
        eocd.putShort(0)
        baos.write(eocd.array())

        target.writeBytes(baos.toByteArray())
        return target
    }

    private fun sha256File(file: File): String {
        return file.inputStream().use { sha256Stream(it) }
    }

    private fun sha256Stream(input: InputStream): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val buf = ByteArray(256 * 1024)
        while (true) {
            val n = input.read(buf)
            if (n <= 0) break
            digest.update(buf, 0, n)
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }
}
