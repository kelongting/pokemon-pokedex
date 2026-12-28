package com.pokedex.liquidglass

import org.json.JSONObject
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.channels.FileChannel
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.nio.file.StandardOpenOption
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

data class PackIndexEntry(
    val offset: Long,
    val length: Int,
    val mimeCode: Byte,
)

data class PackMeta(
    val schemaVersion: Int = 1,
    val packId: String,
    val packName: String,
    val importedAt: String,
    val fileCount: Int,
    val skippedCount: Int,
    val totalBytes: Long,
    val variants: Map<String, Int>,
    val lastManifestJson: String? = null,
) {
    fun toJsonObject(): JSONObject {
        val obj = JSONObject()
        obj.put("schemaVersion", schemaVersion)
        obj.put("packId", packId)
        obj.put("packName", packName)
        obj.put("importedAt", importedAt)
        obj.put("fileCount", fileCount)
        obj.put("skippedCount", skippedCount)
        obj.put("totalBytes", totalBytes)
        val variantsObj = JSONObject()
        for ((k, v) in variants) {
            variantsObj.put(k, v)
        }
        obj.put("variants", variantsObj)
        if (!lastManifestJson.isNullOrBlank()) {
            try {
                obj.put("lastManifest", JSONObject(lastManifestJson))
            } catch (_: Exception) {
                obj.put("lastManifest", JSONObject.NULL)
            }
        } else {
            obj.put("lastManifest", JSONObject.NULL)
        }
        return obj
    }

    companion object {
        fun fromJsonObject(obj: JSONObject): PackMeta {
            val variantsMap = LinkedHashMap<String, Int>()
            val variantsObj = obj.optJSONObject("variants")
            if (variantsObj != null) {
                val keys = variantsObj.keys()
                while (keys.hasNext()) {
                    val key = keys.next()
                    variantsMap[key] = variantsObj.optInt(key, 0)
                }
            }
            val manifestObj = obj.optJSONObject("lastManifest")
            return PackMeta(
                schemaVersion = obj.optInt("schemaVersion", 1),
                packId = obj.optString("packId", ""),
                packName = obj.optString("packName", ""),
                importedAt = obj.optString("importedAt", ""),
                fileCount = obj.optInt("fileCount", 0),
                skippedCount = obj.optInt("skippedCount", 0),
                totalBytes = obj.optLong("totalBytes", 0L),
                variants = variantsMap,
                lastManifestJson = manifestObj?.toString(),
            )
        }
    }
}

data class ActivePackSnapshot(
    val packId: String,
    val packDir: File,
    val packBinFile: File,
    val index: Map<String, PackIndexEntry>,
    val meta: PackMeta,
    val packVersion: Long,
)

data class PackLookupResult(
    val packBinFile: File,
    val offset: Long,
    val length: Int,
    val mimeCode: Byte,
)

data class MediaPackStatsSnapshot(
    val fileCount: Int,
    val totalBytes: Long,
    val importedDir: String,
    val hasPack: Boolean,
    val packName: String?,
    val importedAt: String?,
    val variants: Map<String, Int>,
    val lastManifestJson: String?,
    val packVersion: Long,
    val availableBytes: Long,
    val source: String = "proxy",
) {
    fun toJsonObject(): JSONObject {
        val obj = JSONObject()
        obj.put("fileCount", fileCount)
        obj.put("totalBytes", totalBytes)
        obj.put("importedDir", importedDir)
        obj.put("hasPack", hasPack)
        obj.put("packName", packName ?: JSONObject.NULL)
        obj.put("importedAt", importedAt ?: JSONObject.NULL)
        val variantsObj = JSONObject()
        for ((k, v) in variants) {
            variantsObj.put(k, v)
        }
        obj.put("variants", variantsObj)
        if (!lastManifestJson.isNullOrBlank()) {
            try {
                obj.put("lastManifest", JSONObject(lastManifestJson))
            } catch (_: Exception) {
                obj.put("lastManifest", JSONObject.NULL)
            }
        } else {
            obj.put("lastManifest", JSONObject.NULL)
        }
        obj.put("packVersion", packVersion)
        obj.put("availableBytes", availableBytes)
        obj.put("source", source)
        return obj
    }
}

data class MediaPackClearResult(
    val cleared: Boolean,
    val deletedFiles: Int,
    val deletedBytes: Long,
    val stats: MediaPackStatsSnapshot,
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
 * 单容器图包存储管理器（PKIX Little-Endian + current.ptr 原子切换 + 启动校验后清理残留）。
 */
class MediaPackStore(
    val baseDir: File,
    private val delayedCleanupMs: Long = 15_000L,
) {
    val packsDir: File = File(baseDir, "packs")
    val stagingDir: File = File(baseDir, "staging")
    val currentPtrFile: File = File(baseDir, "current.ptr")
    private val versionFile: File = File(baseDir, "pack-version.txt")

    private val lock = Any()
    private val cleanupScheduler = Executors.newSingleThreadScheduledExecutor { r ->
        Thread(r, "pokedex-pack-cleanup").apply { isDaemon = true }
    }

    @Volatile
    private var activeSnapshot: ActivePackSnapshot? = null

    @Volatile
    private var packVersion: Long = 0L

    init {
        initialize()
    }

    fun initialize() {
        synchronized(lock) {
            baseDir.mkdirs()
            packsDir.mkdirs()
            stagingDir.mkdirs()

            packVersion = readPersistedVersion()
            var loaded: ActivePackSnapshot? = null

            // 先验证 current.ptr 指向的生效包完整合法，再清理残留 staging 和旧包
            val ptrText = readPointerText()
            if (!ptrText.isNullOrBlank() && isValidPackDirName(ptrText)) {
                val candidateDir = File(packsDir, ptrText)
                if (candidateDir.isDirectory) {
                    loaded = try {
                        if (packVersion <= 0L) {
                            packVersion = 1L
                            writePersistedVersion(packVersion)
                        }
                        loadPackFromDir(ptrText, candidateDir, packVersion)
                    } catch (_: Exception) {
                        null
                    }
                }
            }

            activeSnapshot = loaded

            // 清理残留 staging 目录
            cleanupDirectoryChildren(stagingDir, keepName = null)
            // 仅在确认 current.ptr 校验状态后，清扫非活跃旧包目录
            cleanupDirectoryChildren(packsDir, keepName = loaded?.packId)
        }
    }

    fun getCurrentPackVersion(): Long = packVersion

    fun getActiveSnapshot(): ActivePackSnapshot? = activeSnapshot

    fun lookup(cacheKey: String): PackLookupResult? {
        val snap = activeSnapshot ?: return null
        val entry = snap.index[cacheKey] ?: return null
        return PackLookupResult(
            packBinFile = snap.packBinFile,
            offset = entry.offset,
            length = entry.length,
            mimeCode = entry.mimeCode,
        )
    }

    fun getStats(availableBytes: Long): MediaPackStatsSnapshot {
        val snap = activeSnapshot
        return if (snap != null) {
            MediaPackStatsSnapshot(
                fileCount = snap.meta.fileCount,
                totalBytes = snap.meta.totalBytes,
                importedDir = baseDir.absolutePath,
                hasPack = snap.meta.fileCount > 0,
                packName = snap.meta.packName.ifBlank { null },
                importedAt = snap.meta.importedAt.ifBlank { null },
                variants = snap.meta.variants,
                lastManifestJson = snap.meta.lastManifestJson,
                packVersion = packVersion,
                availableBytes = availableBytes,
                source = "proxy",
            )
        } else {
            MediaPackStatsSnapshot(
                fileCount = 0,
                totalBytes = 0L,
                importedDir = baseDir.absolutePath,
                hasPack = false,
                packName = null,
                importedAt = null,
                variants = emptyMap(),
                lastManifestJson = null,
                packVersion = packVersion,
                availableBytes = availableBytes,
                source = "proxy",
            )
        }
    }

    fun createStagingDirectory(uuid: String): File {
        stagingDir.mkdirs()
        val dir = File(stagingDir, uuid)
        if (dir.exists()) {
            deleteRecursively(dir)
        }
        if (!dir.mkdirs()) {
            throw IOException("无法创建暂存目录：${dir.absolutePath}")
        }
        return dir
    }

    /**
     * 校验暂存目录单容器完整性 -> 原子移入 packs/<packId> -> fsync 切换 current.ptr -> 延迟清理旧包。
     */
    fun activateStagedPack(stagedDir: File, packId: String): ActivePackSnapshot {
        require(isValidPackDirName(packId)) { "非法的图包目录名：$packId" }
        // 切换前先做完整索引与 Footer 验收
        val preValidated = loadPackFromDir(packId, stagedDir, packVersion + 1L)
        if (preValidated.index.isEmpty()) {
            throw IOException("图包索引为空，拒绝切换")
        }

        val previousPackDir: File?
        val activated: ActivePackSnapshot

        synchronized(lock) {
            packsDir.mkdirs()
            val finalDir = File(packsDir, packId)
            if (finalDir.exists()) {
                deleteRecursively(finalDir)
            }
            moveDirectoryAtomically(stagedDir, finalDir)

            // 写 current.ptr.tmp -> fsync -> 原子重命名覆盖 current.ptr
            writePointerAtomically(packId)

            val nextVersion = packVersion + 1L
            packVersion = nextVersion
            writePersistedVersion(nextVersion)

            previousPackDir = activeSnapshot?.packDir?.takeIf { it.name != packId }
            activated = ActivePackSnapshot(
                packId = packId,
                packDir = finalDir,
                packBinFile = File(finalDir, PACK_BIN_NAME),
                index = preValidated.index,
                meta = preValidated.meta,
                packVersion = nextVersion,
            )
            activeSnapshot = activated
        }

        // 旧包延迟清理，避免正在进行的 WebView 切片读取瞬时出错
        if (previousPackDir != null && previousPackDir.exists()) {
            if (delayedCleanupMs <= 0L) {
                deleteRecursively(previousPackDir)
            } else {
                cleanupScheduler.schedule({
                    synchronized(lock) {
                        if (activeSnapshot?.packDir?.name != previousPackDir.name) {
                            deleteRecursively(previousPackDir)
                        }
                    }
                }, delayedCleanupMs, TimeUnit.MILLISECONDS)
            }
        }

        return activated
    }

    fun clearPack(availableBytes: Long): MediaPackClearResult {
        val deletedFiles: Int
        val deletedBytes: Long
        synchronized(lock) {
            val prev = activeSnapshot
            deletedFiles = prev?.meta?.fileCount ?: 0
            deletedBytes = prev?.meta?.totalBytes ?: 0L

            if (currentPtrFile.exists()) {
                currentPtrFile.delete()
            }
            val tmpPtr = File(baseDir, "current.ptr.tmp")
            if (tmpPtr.exists()) {
                tmpPtr.delete()
            }

            activeSnapshot = null
            packVersion += 1L
            writePersistedVersion(packVersion)

            cleanupDirectoryChildren(packsDir, keepName = null)
            cleanupDirectoryChildren(stagingDir, keepName = null)
        }

        return MediaPackClearResult(
            cleared = true,
            deletedFiles = deletedFiles,
            deletedBytes = deletedBytes,
            stats = getStats(availableBytes),
        )
    }

    private fun readPointerText(): String? {
        if (!currentPtrFile.isFile) return null
        return try {
            currentPtrFile.readText(StandardCharsets.UTF_8).trim()
        } catch (_: Exception) {
            null
        }
    }

    private fun writePointerAtomically(packId: String) {
        val tmpFile = File(baseDir, "current.ptr.tmp")
        writeUtf8WithFsync(tmpFile, packId)
        atomicReplaceFile(tmpFile, currentPtrFile)
    }

    private fun readPersistedVersion(): Long {
        if (!versionFile.isFile) return 0L
        return try {
            versionFile.readText(StandardCharsets.UTF_8).trim().toLongOrNull() ?: 0L
        } catch (_: Exception) {
            0L
        }
    }

    private fun writePersistedVersion(version: Long) {
        try {
            val tmp = File(baseDir, "pack-version.txt.tmp")
            writeUtf8WithFsync(tmp, version.toString())
            atomicReplaceFile(tmp, versionFile)
        } catch (_: Exception) {
        }
    }

    private fun cleanupDirectoryChildren(dir: File, keepName: String?) {
        val children = dir.listFiles() ?: return
        for (child in children) {
            if (keepName != null && child.name == keepName) continue
            deleteRecursively(child)
        }
    }

    companion object {
        const val PACK_BIN_NAME = "pack.bin"
        const val PACK_IDX_NAME = "pack.idx"
        const val PACK_META_NAME = "pack.meta.json"
        private const val PKIX_MAGIC_0: Byte = 'P'.code.toByte()
        private const val PKIX_MAGIC_1: Byte = 'K'.code.toByte()
        private const val PKIX_MAGIC_2: Byte = 'I'.code.toByte()
        private const val PKIX_MAGIC_3: Byte = 'X'.code.toByte()
        private const val PKIX_VERSION = 1
        private const val PKIX_HEADER_SIZE = 16
        private const val PKIX_FOOTER_SIZE = 8
        private val PACK_DIR_NAME_RE = Regex("^pack-[a-zA-Z0-9_-]{4,64}$")

        fun isValidPackDirName(name: String): Boolean = PACK_DIR_NAME_RE.matches(name)

        /**
         * 写出 Little-Endian PKIX 索引文件（Header 16B + Records + Footer 8B）并 fsync。
         */
        fun writeIndexFile(
            idxFile: File,
            entries: List<Pair<String, PackIndexEntry>>,
            dataFileSize: Long,
        ) {
            FileOutputStream(idxFile).use { fos ->
                BufferedOutputStream(fos, 64 * 1024).use { bos ->
                    val header = ByteBuffer.allocate(PKIX_HEADER_SIZE).order(ByteOrder.LITTLE_ENDIAN)
                    header.put(PKIX_MAGIC_0)
                    header.put(PKIX_MAGIC_1)
                    header.put(PKIX_MAGIC_2)
                    header.put(PKIX_MAGIC_3)
                    header.putShort(PKIX_VERSION.toShort())
                    header.putShort(0)
                    header.putInt(entries.size)
                    header.putInt(0)
                    bos.write(header.array())

                    val fixedBuf = ByteBuffer.allocate(15).order(ByteOrder.LITTLE_ENDIAN)
                    val lenBuf = ByteBuffer.allocate(2).order(ByteOrder.LITTLE_ENDIAN)
                    for ((key, entry) in entries) {
                        val keyBytes = key.toByteArray(StandardCharsets.UTF_8)
                        require(keyBytes.isNotEmpty() && keyBytes.size <= 0xFFFF) { "索引键长度越界：$key" }
                        lenBuf.clear()
                        lenBuf.putShort(keyBytes.size.toShort())
                        bos.write(lenBuf.array())
                        bos.write(keyBytes)

                        fixedBuf.clear()
                        fixedBuf.putLong(entry.offset)
                        fixedBuf.putInt(entry.length)
                        fixedBuf.put(entry.mimeCode)
                        bos.write(fixedBuf.array(), 0, 13)
                    }

                    val footer = ByteBuffer.allocate(PKIX_FOOTER_SIZE).order(ByteOrder.LITTLE_ENDIAN)
                    footer.putLong(dataFileSize)
                    bos.write(footer.array())
                    bos.flush()
                    fos.fd.sync()
                }
            }
        }

        fun writeMetaFile(metaFile: File, meta: PackMeta) {
            writeUtf8WithFsync(metaFile, meta.toJsonObject().toString(2))
        }

        /**
         * 加载并严格校验单容器目录（Magic/Version/EntryCount/边界/Footer dataFileSize == pack.bin.length()）。
         */
        fun loadPackFromDir(packId: String, dir: File, packVersion: Long): ActivePackSnapshot {
            val packBin = File(dir, PACK_BIN_NAME)
            val packIdx = File(dir, PACK_IDX_NAME)
            val packMeta = File(dir, PACK_META_NAME)
            if (!packBin.isFile || !packIdx.isFile || !packMeta.isFile) {
                throw IOException("图包单容器文件不完整")
            }

            val actualBinSize = packBin.length()
            val idxBytes = packIdx.readBytes()
            if (idxBytes.size < PKIX_HEADER_SIZE + PKIX_FOOTER_SIZE) {
                throw IOException("pack.idx 文件过短")
            }

            val buf = ByteBuffer.wrap(idxBytes).order(ByteOrder.LITTLE_ENDIAN)
            if (
                buf.get() != PKIX_MAGIC_0 ||
                buf.get() != PKIX_MAGIC_1 ||
                buf.get() != PKIX_MAGIC_2 ||
                buf.get() != PKIX_MAGIC_3
            ) {
                throw IOException("pack.idx 魔数不匹配")
            }
            val version = buf.short.toInt() and 0xFFFF
            if (version != PKIX_VERSION) {
                throw IOException("不支持的 pack.idx 版本：$version")
            }
            buf.short // reserved u16
            val entryCount = buf.int.toLong() and 0xFFFFFFFFL
            buf.int // reserved u32

            if (entryCount > MediaPackImporter.MAX_TOTAL_ENTRIES) {
                throw IOException("pack.idx 条目数超限：$entryCount")
            }

            val indexMap = HashMap<String, PackIndexEntry>(entryCount.toInt().coerceAtLeast(16))
            for (i in 0L until entryCount) {
                if (buf.remaining() < 2 + 13 + PKIX_FOOTER_SIZE) {
                    throw IOException("pack.idx 记录截断")
                }
                val keyLen = buf.short.toInt() and 0xFFFF
                if (keyLen <= 0 || buf.remaining() < keyLen + 13 + PKIX_FOOTER_SIZE) {
                    throw IOException("pack.idx 键长度异常")
                }
                val keyBytes = ByteArray(keyLen)
                buf.get(keyBytes)
                val key = String(keyBytes, StandardCharsets.UTF_8)
                val offset = buf.long
                val lengthUnsigned = buf.int.toLong() and 0xFFFFFFFFL
                val mimeCode = buf.get()

                if (
                    offset < 0L ||
                    lengthUnsigned <= 0L ||
                    lengthUnsigned > MediaPackImporter.MAX_ENTRY_BYTES ||
                    offset + lengthUnsigned > actualBinSize ||
                    !MediaSpec.isValidMimeCode(mimeCode)
                ) {
                    throw IOException("pack.idx 记录越界或 MIME 非法：$key")
                }

                indexMap[key] = PackIndexEntry(
                    offset = offset,
                    length = lengthUnsigned.toInt(),
                    mimeCode = mimeCode,
                )
            }

            if (buf.remaining() != PKIX_FOOTER_SIZE) {
                throw IOException("pack.idx Footer 长度校验失败")
            }
            val footerDataSize = buf.long
            if (footerDataSize != actualBinSize) {
                throw IOException("pack.idx dataFileSize($footerDataSize) 与 pack.bin($actualBinSize) 不一致")
            }

            val metaObj = JSONObject(packMeta.readText(StandardCharsets.UTF_8))
            val meta = PackMeta.fromJsonObject(metaObj)

            return ActivePackSnapshot(
                packId = packId,
                packDir = dir,
                packBinFile = packBin,
                index = indexMap,
                meta = meta,
                packVersion = packVersion,
            )
        }

        fun writeUtf8WithFsync(file: File, text: String) {
            file.parentFile?.mkdirs()
            FileOutputStream(file).use { fos ->
                fos.write(text.toByteArray(StandardCharsets.UTF_8))
                fos.flush()
                fos.fd.sync()
            }
        }

        fun atomicReplaceFile(source: File, target: File) {
            try {
                Files.move(
                    source.toPath(),
                    target.toPath(),
                    StandardCopyOption.REPLACE_EXISTING,
                    StandardCopyOption.ATOMIC_MOVE,
                )
            } catch (_: Exception) {
                try {
                    Files.move(source.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING)
                } catch (_: Exception) {
                    if (target.exists()) target.delete()
                    if (!source.renameTo(target)) {
                        throw IOException("原子替换文件失败：${target.absolutePath}")
                    }
                }
            }
        }

        fun moveDirectoryAtomically(source: File, target: File) {
            try {
                Files.move(
                    source.toPath(),
                    target.toPath(),
                    StandardCopyOption.ATOMIC_MOVE,
                )
            } catch (_: Exception) {
                if (!source.renameTo(target)) {
                    Files.move(source.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING)
                }
            }
        }

        fun deleteRecursively(file: File) {
            if (!file.exists()) return
            if (file.isDirectory) {
                file.listFiles()?.forEach { deleteRecursively(it) }
            }
            file.delete()
        }

        fun fsyncFile(file: File) {
            FileChannel.open(file.toPath(), StandardOpenOption.WRITE).use { ch ->
                ch.force(true)
            }
        }
    }
}
