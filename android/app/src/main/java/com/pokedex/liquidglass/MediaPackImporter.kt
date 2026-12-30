package com.pokedex.liquidglass

import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.channels.FileChannel
import java.nio.charset.StandardCharsets
import java.nio.file.StandardOpenOption
import java.time.Instant
import java.util.Locale
import java.util.UUID
import java.util.zip.DataFormatException
import java.util.zip.Inflater

class MediaPackException(
    val errorCode: String,
    override val message: String,
    cause: Throwable? = null,
) : Exception(message, cause)

data class ZipCdEntry(
    val rawName: String,
    val isEncrypted: Boolean,
    val isSymlink: Boolean,
    val method: Int,
    val compressedSize: Long,
    val uncompressedSize: Long,
    val localHeaderOffset: Long,
)

sealed class WhitelistTarget {
    data object Manifest : WhitelistTarget()
    data class Media(
        val kind: String,
        val variant: String,
        val idOrSlug: String,
        val ext: String,
    ) : WhitelistTarget() {
        val canonicalKey: String get() = "$kind/$variant/$idOrSlug"
    }
}

data class MediaPackInspectResult(
    val seekable: Boolean,
    val fileSize: Long,
    val entryCount: Int = 0,
    val validEntryCount: Int = 0,
    val estimatedBytes: Long = 0L,
    val requiredBytes: Long = 0L,
    val availableBytes: Long = 0L,
    val hasSpace: Boolean = false,
    val error: String? = null,
    val errorCode: String? = null,
    val detectedSlot: String? = null,
)

data class MediaPackImportProgressEvent(
    val phase: String,
    val processed: Int,
    val total: Int,
    val imported: Int,
    val skipped: Int,
    val bytesWritten: Long,
    val currentFile: String,
)

data class MediaPackImportOutcome(
    val ok: Boolean,
    val importedFiles: Int,
    val skippedFiles: Int,
    val totalBytes: Long,
    val snapshot: ActivePackSnapshot,
    val targetSlot: String = PackSlot.CORE.id,
)

/**
 * 基于 seekable FileChannel 的单容器离线图包预检与流式导入引擎：
 * - 毫秒级读取 EOCD / ZIP64 / Central Directory
 * - 按实际写出字节计数执行硬熔断（单条 ≤ 25MiB，manifest ≤ 2MiB，总条目 ≤ 30,000，总写出 ≤ 4GiB）
 * - 严格魔数校验与真实 MIME 编码、规范化目标键去重、自动剥离单顶层目录与 __MACOSX/.DS_Store
 * - 只读打开原 ZIP，绝不修改或删除用户源文件
 */
object MediaPackImporter {
    const val MAX_ENTRY_BYTES = 25L * 1024L * 1024L
    const val MAX_MANIFEST_BYTES = 2L * 1024L * 1024L
    const val MAX_COMPRESSED_BYTES = 32L * 1024L * 1024L
    const val MAX_TOTAL_ENTRIES = 30_000
    const val MAX_TOTAL_WRITTEN_BYTES = 4L * 1024L * 1024L * 1024L
    const val SPACE_BUFFER_BYTES = 314_572_800L // 300 MiB

    private const val MAX_CD_BYTES = 128L * 1024L * 1024L
    private const val MAX_EOCD_SEARCH = 65_557L
    private const val STREAM_BUFFER_SIZE = 64 * 1024

    private const val SIG_EOCD = 0x06054b50
    private const val SIG_ZIP64_LOCATOR = 0x07064b50
    private const val SIG_ZIP64_EOCD = 0x06044b50
    private const val SIG_CDH = 0x02014b50
    private const val SIG_LFH = 0x04034b50

    private val DRIVE_LETTER_RE = Regex("^[a-zA-Z]:")
    private val ASSET_ENTRY_RE = Regex("^image/(trainer|badge|item|location-map|location-scene)/([a-z0-9][a-z0-9-]{0,63})\\.([a-z0-9]+)$")
    private val MEDIA_ENTRY_RE = Regex("^(image|audio)/([a-z0-9-]+)/([1-9]\\d{0,5})\\.([a-z0-9]+)$")
    private val LOCATION_VARIANT_SET = setOf("location-map", "location-scene")

    /**
     * 若有效条目分类全部落在 location-map / location-scene 内则归入独立 locations 槽位，否则归入 core 主槽位。
     */
    fun detectPackSlotFromVariants(variants: Collection<String>): PackSlot {
        return if (variants.isNotEmpty() && variants.all { LOCATION_VARIANT_SET.contains(it) }) {
            PackSlot.LOCATIONS
        } else {
            PackSlot.CORE
        }
    }

    /**
     * 探测 FileChannel 是否支持随机 seek 读取，返回文件大小；不可 seek 时返回 null。
     */
    fun probeSeekableSize(channel: FileChannel): Long? {
        return try {
            val size = channel.size()
            if (size <= 0L) return null
            val probeBuf = ByteBuffer.allocate(1)
            val n = channel.read(probeBuf, size - 1L)
            if (n != 1) null else size
        } catch (_: Exception) {
            null
        }
    }

    fun normalizeRawEntryPath(name: String?): String? {
        if (name.isNullOrEmpty() || name.contains('\u0000')) return null
        val normalized = name.replace('\\', '/')
        if (normalized.endsWith("/")) return null
        if (normalized.startsWith("/") || DRIVE_LETTER_RE.containsMatchIn(normalized)) return null
        val segments = normalized.split('/')
        if (segments.any { it.isEmpty() || it == "." || it == ".." }) return null
        if (segments.first() == "__MACOSX" || segments.last() == ".DS_Store") return null
        return normalized
    }

    fun detectCommonTopPrefix(paths: List<String>): String? {
        if (paths.isEmpty()) return null
        var candidate: String? = null
        for (p in paths) {
            val slashIdx = p.indexOf('/')
            if (slashIdx <= 0) return null
            val first = p.substring(0, slashIdx)
            if (first == "image" || first == "audio") return null
            if (candidate == null) {
                candidate = first
            } else if (candidate != first) {
                return null
            }
        }
        return candidate?.let { "$it/" }
    }

    fun parseWhitelistTarget(relPath: String): WhitelistTarget? {
        if (relPath == "manifest.json") {
            return WhitelistTarget.Manifest
        }
        val assetMatch = ASSET_ENTRY_RE.matchEntire(relPath)
        if (assetMatch != null) {
            val category = assetMatch.groupValues[1]
            val slug = assetMatch.groupValues[2]
            val ext = assetMatch.groupValues[3].lowercase(Locale.ROOT)
            if (!MediaSpec.ASSET_CATEGORIES.contains(category)) return null
            if (!MediaSpec.ASSET_IMAGE_EXTS.contains(ext)) return null
            return WhitelistTarget.Media(kind = "image", variant = category, idOrSlug = slug, ext = ext)
        }
        val match = MEDIA_ENTRY_RE.matchEntire(relPath) ?: return null
        val kind = match.groupValues[1]
        val variant = match.groupValues[2]
        val idStr = match.groupValues[3]
        val ext = match.groupValues[4].lowercase(Locale.ROOT)
        if (!MediaSpec.ALL_MEDIA_EXTS.contains(ext)) return null
        val idNum = idStr.toIntOrNull() ?: return null
        if (idNum < 1 || idNum > MediaSpec.POKEMON_MAX_MEDIA_ID) return null
        if (kind == "image" && !MediaSpec.IMAGE_VARIANTS.contains(variant)) return null
        if (kind == "audio" && !MediaSpec.AUDIO_VARIANTS.contains(variant)) return null
        return WhitelistTarget.Media(kind = kind, variant = variant, idOrSlug = idNum.toString(), ext = ext)
    }

    /**
     * 毫秒级读取 ZIP Central Directory 预检图包（含空间与有效条目校验）。
     */
    fun inspectZipChannel(
        channel: FileChannel,
        availableBytes: Long,
    ): MediaPackInspectResult {
        val fileSize = probeSeekableSize(channel)
            ?: return MediaPackInspectResult(
                seekable = false,
                fileSize = 0L,
                availableBytes = availableBytes,
                hasSpace = false,
                error = "当前文件来源不支持随机读取（可能是云盘流式文件），请先将图包 ZIP 保存到本地“下载”目录后再选择导入",
                errorCode = "UNSEEKABLE_URI",
            )

        val entries = try {
            parseCentralDirectory(channel, fileSize)
        } catch (e: MediaPackException) {
            return MediaPackInspectResult(
                seekable = true,
                fileSize = fileSize,
                availableBytes = availableBytes,
                hasSpace = false,
                error = e.message,
                errorCode = e.errorCode,
            )
        } catch (e: Exception) {
            return MediaPackInspectResult(
                seekable = true,
                fileSize = fileSize,
                availableBytes = availableBytes,
                hasSpace = false,
                error = e.message ?: "ZIP 文件已损坏或格式无效",
                errorCode = "CORRUPT_ZIP",
            )
        }

        val safeCandidates = ArrayList<Pair<ZipCdEntry, String>>(entries.size)
        for (entry in entries) {
            val norm = normalizeRawEntryPath(entry.rawName) ?: continue
            safeCandidates.add(entry to norm)
        }
        val commonPrefix = detectCommonTopPrefix(safeCandidates.map { it.second })

        val seenKeys = HashSet<String>()
        val validVariants = HashSet<String>()
        var validEntryCount = 0
        var estimatedBytes = 0L

        for ((entry, normalized) in safeCandidates) {
            val relPath = if (commonPrefix != null && normalized.startsWith(commonPrefix)) {
                normalized.substring(commonPrefix.length)
            } else {
                normalized
            }
            val target = parseWhitelistTarget(relPath) ?: continue
            if (target !is WhitelistTarget.Media) continue
            if (
                entry.isEncrypted ||
                entry.isSymlink ||
                (entry.method != 0 && entry.method != 8) ||
                entry.compressedSize < 0L ||
                entry.compressedSize > MAX_COMPRESSED_BYTES ||
                entry.uncompressedSize < MediaSpec.MIN_MEDIA_BYTES ||
                entry.uncompressedSize > MAX_ENTRY_BYTES
            ) {
                continue
            }
            if (!seenKeys.add(target.canonicalKey)) {
                continue
            }
            validVariants.add(target.variant)
            validEntryCount += 1
            estimatedBytes += entry.uncompressedSize
            if (validEntryCount > MAX_TOTAL_ENTRIES || estimatedBytes > MAX_TOTAL_WRITTEN_BYTES) {
                return MediaPackInspectResult(
                    seekable = true,
                    fileSize = fileSize,
                    entryCount = entries.size,
                    validEntryCount = validEntryCount,
                    estimatedBytes = estimatedBytes,
                    requiredBytes = estimatedBytes + SPACE_BUFFER_BYTES,
                    availableBytes = availableBytes,
                    hasSpace = false,
                    error = "图包条目数或体积超出安全上限（最多 30,000 条且总大小 ≤ 4 GiB）",
                    errorCode = "CORRUPT_ZIP",
                )
            }
        }

        val requiredBytes = estimatedBytes + SPACE_BUFFER_BYTES
        val hasSpace = availableBytes >= requiredBytes

        if (validEntryCount == 0) {
            return MediaPackInspectResult(
                seekable = true,
                fileSize = fileSize,
                entryCount = entries.size,
                validEntryCount = 0,
                estimatedBytes = 0L,
                requiredBytes = SPACE_BUFFER_BYTES,
                availableBytes = availableBytes,
                hasSpace = hasSpace,
                error = "未在 ZIP 中检测到可识别的宝可梦离线媒体文件（支持 20 类图片与 2 类叫声）",
                errorCode = "NO_VALID_ENTRIES",
            )
        }

        val detectedSlot = detectPackSlotFromVariants(validVariants).id

        if (!hasSpace) {
            return MediaPackInspectResult(
                seekable = true,
                fileSize = fileSize,
                entryCount = entries.size,
                validEntryCount = validEntryCount,
                estimatedBytes = estimatedBytes,
                requiredBytes = requiredBytes,
                availableBytes = availableBytes,
                hasSpace = false,
                error = "设备可用存储空间不足（导入需要约 ${formatMiB(requiredBytes)}，当前可用 ${formatMiB(availableBytes)}）",
                errorCode = "INSUFFICIENT_SPACE",
                detectedSlot = detectedSlot,
            )
        }

        return MediaPackInspectResult(
            seekable = true,
            fileSize = fileSize,
            entryCount = entries.size,
            validEntryCount = validEntryCount,
            estimatedBytes = estimatedBytes,
            requiredBytes = requiredBytes,
            availableBytes = availableBytes,
            hasSpace = true,
            error = null,
            errorCode = null,
            detectedSlot = detectedSlot,
        )
    }

    /**
     * 从 seekable FileChannel 流式导入至单容器 staging 并原子切换至 MediaPackStore。
     */
    fun importFromChannel(
        channel: FileChannel,
        displayName: String,
        packNameOverride: String?,
        store: MediaPackStore,
        isCancelled: () -> Boolean = { false },
        onProgress: ((MediaPackImportProgressEvent) -> Unit)? = null,
    ): MediaPackImportOutcome {
        val fileSize = probeSeekableSize(channel)
            ?: throw MediaPackException("UNSEEKABLE_URI", "文件来源不支持随机读取，请先保存至本地存储后导入")

        var lastEmitAt = 0L
        fun emit(event: MediaPackImportProgressEvent, force: Boolean = false) {
            val cb = onProgress ?: return
            val now = System.currentTimeMillis()
            if (!force && now - lastEmitAt < 80L) return
            lastEmitAt = now
            try {
                cb(event)
            } catch (_: Exception) {
            }
        }

        fun checkCancelled() {
            if (isCancelled()) {
                throw MediaPackException("CANCELED", "已取消图包导入")
            }
        }

        emit(
            MediaPackImportProgressEvent(
                phase = "scanning",
                processed = 0,
                total = 0,
                imported = 0,
                skipped = 0,
                bytesWritten = 0L,
                currentFile = displayName,
            ),
            force = true,
        )

        checkCancelled()
        val rawEntries = parseCentralDirectory(channel, fileSize)
        if (rawEntries.size > MAX_TOTAL_ENTRIES) {
            throw MediaPackException("CORRUPT_ZIP", "图包条目数（${rawEntries.size}）超出安全上限 $MAX_TOTAL_ENTRIES")
        }

        var skipped = 0
        val safeCandidates = ArrayList<Pair<ZipCdEntry, String>>(rawEntries.size)
        for (entry in rawEntries) {
            val normalized = normalizeRawEntryPath(entry.rawName)
            if (normalized == null) {
                if (!entry.rawName.endsWith("/")) skipped += 1
                continue
            }
            safeCandidates.add(entry to normalized)
        }

        val commonPrefix = detectCommonTopPrefix(safeCandidates.map { it.second })
        val total = safeCandidates.size

        emit(
            MediaPackImportProgressEvent(
                phase = "importing",
                processed = 0,
                total = total,
                imported = 0,
                skipped = skipped,
                bytesWritten = 0L,
                currentFile = "",
            ),
            force = true,
        )

        val uuid = UUID.randomUUID().toString().replace("-", "").take(16)
        val packId = "pack-$uuid"
        val stagedDir = store.createStagingDirectory(uuid)

        var imported = 0
        var processed = 0
        var totalWritten = 0L
        var lastManifestJson: String? = null
        val indexEntries = ArrayList<Pair<String, PackIndexEntry>>()
        val seenKeys = HashSet<String>()
        val variantsCount = LinkedHashMap<String, Int>()

        val packBinFile = File(stagedDir, MediaPackStore.PACK_BIN_NAME)
        val packIdxFile = File(stagedDir, MediaPackStore.PACK_IDX_NAME)
        val packMetaFile = File(stagedDir, MediaPackStore.PACK_META_NAME)

        val readBuffer = ByteArray(STREAM_BUFFER_SIZE)
        val inflateBuffer = ByteArray(STREAM_BUFFER_SIZE)

        var success = false
        try {
            FileChannel.open(
                packBinFile.toPath(),
                StandardOpenOption.CREATE,
                StandardOpenOption.WRITE,
                StandardOpenOption.TRUNCATE_EXISTING,
            ).use { outChannel ->
                for ((entry, normalized) in safeCandidates) {
                    checkCancelled()
                    processed += 1

                    val relPath = if (commonPrefix != null && normalized.startsWith(commonPrefix)) {
                        normalized.substring(commonPrefix.length)
                    } else {
                        normalized
                    }

                    val target = parseWhitelistTarget(relPath)
                    if (
                        target == null ||
                        entry.isEncrypted ||
                        entry.isSymlink ||
                        (entry.method != 0 && entry.method != 8) ||
                        entry.compressedSize < 0L ||
                        entry.compressedSize > MAX_COMPRESSED_BYTES ||
                        entry.localHeaderOffset < 0L ||
                        entry.localHeaderOffset + 30L > fileSize
                    ) {
                        skipped += 1
                        emit(
                            MediaPackImportProgressEvent(
                                phase = "importing",
                                processed = processed,
                                total = total,
                                imported = imported,
                                skipped = skipped,
                                bytesWritten = totalWritten,
                                currentFile = relPath,
                            ),
                        )
                        continue
                    }

                    // 规范化目标键重复时直接跳过后续并计入 skipped
                    if (target is WhitelistTarget.Media && seenKeys.contains(target.canonicalKey)) {
                        skipped += 1
                        emit(
                            MediaPackImportProgressEvent(
                                phase = "importing",
                                processed = processed,
                                total = total,
                                imported = imported,
                                skipped = skipped,
                                bytesWritten = totalWritten,
                                currentFile = relPath,
                            ),
                        )
                        continue
                    }

                    val dataOffset = readLocalHeaderDataOffset(channel, entry.localHeaderOffset, fileSize)
                    if (dataOffset < 0L || dataOffset + entry.compressedSize > fileSize) {
                        skipped += 1
                        continue
                    }

                    if (target is WhitelistTarget.Manifest) {
                        val manifestBytes = readEntryToMemoryWithLimit(
                            channel = channel,
                            dataOffset = dataOffset,
                            compressedSize = entry.compressedSize,
                            method = entry.method,
                            maxOutputBytes = MAX_MANIFEST_BYTES,
                            readBuffer = readBuffer,
                            inflateBuffer = inflateBuffer,
                            isCancelled = isCancelled,
                        )
                        if (manifestBytes != null) {
                            try {
                                val parsed = JSONObject(String(manifestBytes, StandardCharsets.UTF_8))
                                lastManifestJson = parsed.toString()
                            } catch (_: Exception) {
                                skipped += 1
                            }
                        } else {
                            skipped += 1
                        }
                        emit(
                            MediaPackImportProgressEvent(
                                phase = "importing",
                                processed = processed,
                                total = total,
                                imported = imported,
                                skipped = skipped,
                                bytesWritten = totalWritten,
                                currentFile = relPath,
                            ),
                        )
                        continue
                    }

                    val mediaTarget = target as WhitelistTarget.Media
                    val entryStartPos = outChannel.position()
                    val streamResult = streamEntryToPackBin(
                        zipChannel = channel,
                        dataOffset = dataOffset,
                        compressedSize = entry.compressedSize,
                        method = entry.method,
                        kind = mediaTarget.kind,
                        outChannel = outChannel,
                        currentTotalWritten = totalWritten,
                        readBuffer = readBuffer,
                        inflateBuffer = inflateBuffer,
                        isCancelled = isCancelled,
                    )

                    when (streamResult) {
                        is StreamEntryResult.GlobalLimitExceeded -> {
                            outChannel.truncate(entryStartPos)
                            outChannel.position(entryStartPos)
                            throw MediaPackException(
                                "SIZE_LIMIT_EXCEEDED",
                                "图包实际解压体积超过 4 GiB 安全上限，已中止导入并保留原有图包",
                            )
                        }
                        is StreamEntryResult.Rejected -> {
                            outChannel.truncate(entryStartPos)
                            outChannel.position(entryStartPos)
                            skipped += 1
                        }
                        is StreamEntryResult.Written -> {
                            seenKeys.add(mediaTarget.canonicalKey)
                            indexEntries.add(
                                mediaTarget.canonicalKey to PackIndexEntry(
                                    offset = entryStartPos,
                                    length = streamResult.bytesWritten,
                                    mimeCode = streamResult.mimeCode,
                                ),
                            )
                            imported += 1
                            totalWritten += streamResult.bytesWritten
                            variantsCount[mediaTarget.variant] =
                                (variantsCount[mediaTarget.variant] ?: 0) + 1
                        }
                    }

                    emit(
                        MediaPackImportProgressEvent(
                            phase = "importing",
                            processed = processed,
                            total = total,
                            imported = imported,
                            skipped = skipped,
                            bytesWritten = totalWritten,
                            currentFile = relPath,
                        ),
                    )
                }

                outChannel.force(true)
            }

            checkCancelled()

            if (imported == 0) {
                throw MediaPackException(
                    "NO_VALID_ENTRIES",
                    "图包中没有可导入的有效媒体文件，已保留原有图包",
                )
            }

            emit(
                MediaPackImportProgressEvent(
                    phase = "finalizing",
                    processed = processed,
                    total = total,
                    imported = imported,
                    skipped = skipped,
                    bytesWritten = totalWritten,
                    currentFile = MediaPackStore.PACK_IDX_NAME,
                ),
                force = true,
            )

            MediaPackStore.writeIndexFile(
                idxFile = packIdxFile,
                entries = indexEntries,
                dataFileSize = totalWritten,
            )

            val manifestPackName = lastManifestJson?.let { raw ->
                try {
                    JSONObject(raw).optString("packName", "").trim().takeIf { it.isNotEmpty() }
                } catch (_: Exception) {
                    null
                }
            }
            val resolvedPackName = packNameOverride?.trim()?.takeIf { it.isNotEmpty() }
                ?: manifestPackName
                ?: displayName.ifBlank { "离线图包.zip" }

            val meta = PackMeta(
                schemaVersion = 1,
                packId = packId,
                packName = resolvedPackName,
                importedAt = Instant.now().toString(),
                fileCount = imported,
                skippedCount = skipped,
                totalBytes = totalWritten,
                variants = variantsCount,
                lastManifestJson = lastManifestJson,
            )
            MediaPackStore.writeMetaFile(packMetaFile, meta)

            checkCancelled()

            val targetSlot = detectPackSlotFromVariants(variantsCount.keys)
            val clearOverlappingLocations =
                targetSlot == PackSlot.CORE && variantsCount.keys.any { LOCATION_VARIANT_SET.contains(it) }
            val activatedSnapshot = store.activateStagedPack(
                stagedDir = stagedDir,
                packId = packId,
                slot = targetSlot,
                clearLocationsSlotIfOverlapping = clearOverlappingLocations,
            )
            success = true

            emit(
                MediaPackImportProgressEvent(
                    phase = "done",
                    processed = processed,
                    total = total,
                    imported = imported,
                    skipped = skipped,
                    bytesWritten = totalWritten,
                    currentFile = "",
                ),
                force = true,
            )

            return MediaPackImportOutcome(
                ok = true,
                importedFiles = imported,
                skippedFiles = skipped,
                totalBytes = totalWritten,
                snapshot = activatedSnapshot,
                targetSlot = targetSlot.id,
            )
        } finally {
            if (!success && stagedDir.exists()) {
                MediaPackStore.deleteRecursively(stagedDir)
            }
        }
    }

    internal fun parseCentralDirectory(channel: FileChannel, fileSize: Long): List<ZipCdEntry> {
        if (fileSize < 22L) {
            throw MediaPackException("CORRUPT_ZIP", "文件过小，不是有效的 ZIP 压缩包")
        }

        val tailLen = minOf(fileSize, MAX_EOCD_SEARCH).toInt()
        val tailPos = fileSize - tailLen
        val tailBytes = readExact(channel, tailPos, tailLen)
        val tailBuf = ByteBuffer.wrap(tailBytes).order(ByteOrder.LITTLE_ENDIAN)

        var eocdLocalPos = -1
        for (i in (tailBytes.size - 22) downTo 0) {
            if (tailBuf.getInt(i) != SIG_EOCD) continue
            val commentLen = tailBuf.getShort(i + 20).toInt() and 0xFFFF
            if (i + 22 + commentLen == tailBytes.size) {
                eocdLocalPos = i
                break
            }
        }
        if (eocdLocalPos == -1) {
            throw MediaPackException("CORRUPT_ZIP", "未找到 ZIP 目录结束记录（EOCD），文件可能已损坏")
        }

        val eocdFilePos = tailPos + eocdLocalPos
        var totalEntries = (tailBuf.getShort(eocdLocalPos + 10).toInt() and 0xFFFF).toLong()
        var cdSize = tailBuf.getInt(eocdLocalPos + 12).toLong() and 0xFFFFFFFFL
        var cdOffset = tailBuf.getInt(eocdLocalPos + 16).toLong() and 0xFFFFFFFFL

        val needsZip64 =
            totalEntries == 0xFFFFL || cdSize == 0xFFFFFFFFL || cdOffset == 0xFFFFFFFFL

        if (eocdFilePos >= 20L) {
            val locBytes = readExact(channel, eocdFilePos - 20L, 20)
            val locBuf = ByteBuffer.wrap(locBytes).order(ByteOrder.LITTLE_ENDIAN)
            if (locBuf.getInt(0) == SIG_ZIP64_LOCATOR) {
                val zip64EocdOffset = locBuf.getLong(8)
                if (zip64EocdOffset < 0L || zip64EocdOffset + 56L > fileSize) {
                    throw MediaPackException("CORRUPT_ZIP", "ZIP64 结束记录偏移越界")
                }
                val z64Bytes = readExact(channel, zip64EocdOffset, 56)
                val z64Buf = ByteBuffer.wrap(z64Bytes).order(ByteOrder.LITTLE_ENDIAN)
                if (z64Buf.getInt(0) != SIG_ZIP64_EOCD) {
                    throw MediaPackException("CORRUPT_ZIP", "ZIP64 结束记录签名无效")
                }
                totalEntries = z64Buf.getLong(32)
                cdSize = z64Buf.getLong(40)
                cdOffset = z64Buf.getLong(48)
            } else if (needsZip64) {
                throw MediaPackException("CORRUPT_ZIP", "ZIP 标记为 ZIP64 但缺少定位记录")
            }
        } else if (needsZip64) {
            throw MediaPackException("CORRUPT_ZIP", "ZIP 标记为 ZIP64 但文件过短")
        }

        if (totalEntries < 0L || totalEntries > MAX_TOTAL_ENTRIES) {
            throw MediaPackException("CORRUPT_ZIP", "ZIP 条目总数超出安全上限：$totalEntries")
        }
        if (cdSize < 0L || cdSize > MAX_CD_BYTES) {
            throw MediaPackException("CORRUPT_ZIP", "ZIP 中央目录体积超出限制")
        }
        if (cdOffset < 0L || cdOffset + cdSize > fileSize) {
            throw MediaPackException("CORRUPT_ZIP", "ZIP 中央目录边界越界")
        }

        val cdBytes = readExact(channel, cdOffset, cdSize.toInt())
        val cdBuf = ByteBuffer.wrap(cdBytes).order(ByteOrder.LITTLE_ENDIAN)
        val entries = ArrayList<ZipCdEntry>(totalEntries.toInt().coerceAtMost(4096))
        var ptr = 0

        while (ptr < cdBytes.size && entries.size < totalEntries) {
            if (ptr + 46 > cdBytes.size || cdBuf.getInt(ptr) != SIG_CDH) {
                throw MediaPackException("CORRUPT_ZIP", "ZIP 中央目录条目签名损坏")
            }

            val versionMadeBy = cdBuf.getShort(ptr + 4).toInt() and 0xFFFF
            val flags = cdBuf.getShort(ptr + 8).toInt() and 0xFFFF
            val method = cdBuf.getShort(ptr + 10).toInt() and 0xFFFF
            var compressedSize = cdBuf.getInt(ptr + 20).toLong() and 0xFFFFFFFFL
            var uncompressedSize = cdBuf.getInt(ptr + 24).toLong() and 0xFFFFFFFFL
            val fileNameLen = cdBuf.getShort(ptr + 28).toInt() and 0xFFFF
            val extraLen = cdBuf.getShort(ptr + 30).toInt() and 0xFFFF
            val commentLen = cdBuf.getShort(ptr + 32).toInt() and 0xFFFF
            val externalAttrs = cdBuf.getInt(ptr + 38).toLong() and 0xFFFFFFFFL
            var localHeaderOffset = cdBuf.getInt(ptr + 42).toLong() and 0xFFFFFFFFL

            val nameStart = ptr + 46
            val extraStart = nameStart + fileNameLen
            val nextPtr = extraStart + extraLen + commentLen
            if (nextPtr > cdBytes.size) {
                throw MediaPackException("CORRUPT_ZIP", "ZIP 中央目录记录截断")
            }

            val rawName = String(cdBytes, nameStart, fileNameLen, StandardCharsets.UTF_8)

            // 解析 ZIP64 扩展字段
            var extraPtr = extraStart
            val extraEnd = extraStart + extraLen
            while (extraPtr + 4 <= extraEnd) {
                val headerId = cdBuf.getShort(extraPtr).toInt() and 0xFFFF
                val dataSize = cdBuf.getShort(extraPtr + 2).toInt() and 0xFFFF
                val dataStart = extraPtr + 4
                val dataEnd = dataStart + dataSize
                if (dataEnd > extraEnd) break
                if (headerId == 0x0001) {
                    var zPtr = dataStart
                    if (uncompressedSize == 0xFFFFFFFFL && zPtr + 8 <= dataEnd) {
                        uncompressedSize = cdBuf.getLong(zPtr)
                        zPtr += 8
                    }
                    if (compressedSize == 0xFFFFFFFFL && zPtr + 8 <= dataEnd) {
                        compressedSize = cdBuf.getLong(zPtr)
                        zPtr += 8
                    }
                    if (localHeaderOffset == 0xFFFFFFFFL && zPtr + 8 <= dataEnd) {
                        localHeaderOffset = cdBuf.getLong(zPtr)
                    }
                    break
                }
                extraPtr = dataEnd
            }

            val isEncrypted = (flags and 0x1) != 0
            val isUnix = (versionMadeBy ushr 8) == 3
            val unixMode = (externalAttrs ushr 16) and 0xF000L
            val isSymlink = isUnix && unixMode == 0xA000L

            entries.add(
                ZipCdEntry(
                    rawName = rawName,
                    isEncrypted = isEncrypted,
                    isSymlink = isSymlink,
                    method = method,
                    compressedSize = compressedSize,
                    uncompressedSize = uncompressedSize,
                    localHeaderOffset = localHeaderOffset,
                ),
            )

            ptr = nextPtr
        }

        return entries
    }

    private fun readLocalHeaderDataOffset(
        channel: FileChannel,
        localHeaderOffset: Long,
        fileSize: Long,
    ): Long {
        if (localHeaderOffset < 0L || localHeaderOffset + 30L > fileSize) return -1L
        val lfh = try {
            readExact(channel, localHeaderOffset, 30)
        } catch (_: Exception) {
            return -1L
        }
        val buf = ByteBuffer.wrap(lfh).order(ByteOrder.LITTLE_ENDIAN)
        if (buf.getInt(0) != SIG_LFH) return -1L
        val nameLen = buf.getShort(26).toInt() and 0xFFFF
        val extraLen = buf.getShort(28).toInt() and 0xFFFF
        return localHeaderOffset + 30L + nameLen + extraLen
    }

    private sealed class StreamEntryResult {
        data class Written(val bytesWritten: Int, val mimeCode: Byte) : StreamEntryResult()
        data object Rejected : StreamEntryResult()
        data object GlobalLimitExceeded : StreamEntryResult()
    }

    /**
     * 按实际写出字节流式写入 pack.bin（不信 ZIP uncompressedSize），支持 STORE(0) 与 DEFLATE(8)。
     */
    private fun streamEntryToPackBin(
        zipChannel: FileChannel,
        dataOffset: Long,
        compressedSize: Long,
        method: Int,
        kind: String,
        outChannel: FileChannel,
        currentTotalWritten: Long,
        readBuffer: ByteArray,
        inflateBuffer: ByteArray,
        isCancelled: () -> Boolean,
    ): StreamEntryResult {
        val headerSample = ByteArray(12)
        var headerFilled = 0
        var headerVerified = false
        var detectedMime = MediaSpec.MIME_UNKNOWN
        var entryWritten = 0L

        fun consumeChunk(chunk: ByteArray, chunkLen: Int): Int {
            if (chunkLen <= 0) return 0
            if (isCancelled()) {
                throw MediaPackException("CANCELED", "已取消图包导入")
            }

            if (headerFilled < headerSample.size) {
                val copyLen = minOf(chunkLen, headerSample.size - headerFilled)
                System.arraycopy(chunk, 0, headerSample, headerFilled, copyLen)
                headerFilled += copyLen
                if (headerFilled >= headerSample.size && !headerVerified) {
                    detectedMime = MediaSpec.detectMagicMimeCode(kind, headerSample, headerFilled)
                    headerVerified = true
                    if (detectedMime == MediaSpec.MIME_UNKNOWN) {
                        return -1 // 魔数无效，立刻中止
                    }
                }
            }

            entryWritten += chunkLen
            if (entryWritten > MAX_ENTRY_BYTES) {
                return -1 // 单条目超 25 MiB 硬熔断
            }
            if (currentTotalWritten + entryWritten > MAX_TOTAL_WRITTEN_BYTES) {
                return -2 // 总写出超 4 GiB 硬熔断
            }

            writeFully(outChannel, chunk, 0, chunkLen)
            return 0
        }

        if (method == 0) {
            if (compressedSize > MAX_ENTRY_BYTES) return StreamEntryResult.Rejected
            var pos = dataOffset
            var remaining = compressedSize
            while (remaining > 0L) {
                val toRead = minOf(readBuffer.size.toLong(), remaining).toInt()
                val n = readExactInto(zipChannel, pos, readBuffer, toRead)
                if (n <= 0) return StreamEntryResult.Rejected
                pos += n
                remaining -= n
                val status = consumeChunk(readBuffer, n)
                if (status == -2) return StreamEntryResult.GlobalLimitExceeded
                if (status < 0) return StreamEntryResult.Rejected
            }
        } else {
            val inflater = Inflater(true)
            try {
                var pos = dataOffset
                var remaining = compressedSize
                while (!inflater.finished()) {
                    if (isCancelled()) {
                        throw MediaPackException("CANCELED", "已取消图包导入")
                    }
                    if (inflater.needsInput()) {
                        if (remaining <= 0L) {
                            return StreamEntryResult.Rejected
                        }
                        val toRead = minOf(readBuffer.size.toLong(), remaining).toInt()
                        val n = readExactInto(zipChannel, pos, readBuffer, toRead)
                        if (n <= 0) return StreamEntryResult.Rejected
                        pos += n
                        remaining -= n
                        inflater.setInput(readBuffer, 0, n)
                    }
                    val produced = try {
                        inflater.inflate(inflateBuffer)
                    } catch (_: DataFormatException) {
                        return StreamEntryResult.Rejected
                    }
                    if (produced > 0) {
                        val status = consumeChunk(inflateBuffer, produced)
                        if (status == -2) return StreamEntryResult.GlobalLimitExceeded
                        if (status < 0) return StreamEntryResult.Rejected
                    } else if (inflater.needsDictionary()) {
                        return StreamEntryResult.Rejected
                    } else if (inflater.needsInput() && remaining <= 0L && !inflater.finished()) {
                        return StreamEntryResult.Rejected
                    }
                }
            } finally {
                inflater.end()
            }
        }

        if (entryWritten < MediaSpec.MIN_MEDIA_BYTES) {
            return StreamEntryResult.Rejected
        }
        if (!headerVerified) {
            detectedMime = MediaSpec.detectMagicMimeCode(kind, headerSample, headerFilled)
        }
        if (detectedMime == MediaSpec.MIME_UNKNOWN) {
            return StreamEntryResult.Rejected
        }

        return StreamEntryResult.Written(
            bytesWritten = entryWritten.toInt(),
            mimeCode = detectedMime,
        )
    }

    private fun readEntryToMemoryWithLimit(
        channel: FileChannel,
        dataOffset: Long,
        compressedSize: Long,
        method: Int,
        maxOutputBytes: Long,
        readBuffer: ByteArray,
        inflateBuffer: ByteArray,
        isCancelled: () -> Boolean,
    ): ByteArray? {
        val baos = ByteArrayOutputStream()
        var totalOut = 0L
        if (method == 0) {
            if (compressedSize > maxOutputBytes) return null
            var pos = dataOffset
            var remaining = compressedSize
            while (remaining > 0L) {
                if (isCancelled()) throw MediaPackException("CANCELED", "已取消图包导入")
                val toRead = minOf(readBuffer.size.toLong(), remaining).toInt()
                val n = readExactInto(channel, pos, readBuffer, toRead)
                if (n <= 0) return null
                pos += n
                remaining -= n
                totalOut += n
                if (totalOut > maxOutputBytes) return null
                baos.write(readBuffer, 0, n)
            }
            return baos.toByteArray()
        }

        val inflater = Inflater(true)
        try {
            var pos = dataOffset
            var remaining = compressedSize
            while (!inflater.finished()) {
                if (isCancelled()) throw MediaPackException("CANCELED", "已取消图包导入")
                if (inflater.needsInput()) {
                    if (remaining <= 0L) return null
                    val toRead = minOf(readBuffer.size.toLong(), remaining).toInt()
                    val n = readExactInto(channel, pos, readBuffer, toRead)
                    if (n <= 0) return null
                    pos += n
                    remaining -= n
                    inflater.setInput(readBuffer, 0, n)
                }
                val produced = try {
                    inflater.inflate(inflateBuffer)
                } catch (_: DataFormatException) {
                    return null
                }
                if (produced > 0) {
                    totalOut += produced
                    if (totalOut > maxOutputBytes) return null
                    baos.write(inflateBuffer, 0, produced)
                } else if (inflater.needsDictionary() || (inflater.needsInput() && remaining <= 0L && !inflater.finished())) {
                    return null
                }
            }
            return baos.toByteArray()
        } finally {
            inflater.end()
        }
    }

    private fun readExact(channel: FileChannel, position: Long, length: Int): ByteArray {
        val out = ByteArray(length)
        val n = readExactInto(channel, position, out, length)
        if (n != length) {
            throw MediaPackException("CORRUPT_ZIP", "ZIP 文件读取意外结束，文件可能已损坏")
        }
        return out
    }

    private fun readExactInto(channel: FileChannel, position: Long, dest: ByteArray, length: Int): Int {
        var offset = 0
        while (offset < length) {
            val buf = ByteBuffer.wrap(dest, offset, length - offset)
            val n = channel.read(buf, position + offset)
            if (n <= 0) {
                return offset
            }
            offset += n
        }
        return offset
    }

    private fun writeFully(channel: FileChannel, src: ByteArray, off: Int, len: Int) {
        val buf = ByteBuffer.wrap(src, off, len)
        while (buf.hasRemaining()) {
            channel.write(buf)
        }
    }

    private fun formatMiB(bytes: Long): String {
        val mib = bytes.toDouble() / (1024.0 * 1024.0)
        return String.format(Locale.US, "%.1f MiB", mib)
    }
}
