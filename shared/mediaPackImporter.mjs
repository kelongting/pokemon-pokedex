import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import zlib from 'node:zlib'
import {
  ALL_MEDIA_EXTS,
  ASSET_IMAGE_CATEGORIES,
  AUDIO_VARIANT_NAMES,
  IMAGE_VARIANT_NAMES,
  hasValidMediaMagic,
} from './mediaRegistry.mjs'

const PACK_META_FILENAME = 'pack-meta.json'
const MAX_ENTRY_BYTES = 25 * 1024 * 1024
const MAX_COMPRESSED_BYTES = 32 * 1024 * 1024
const MAX_MANIFEST_BYTES = 2 * 1024 * 1024
const MAX_CD_BYTES = 128 * 1024 * 1024
const MAX_EOCD_SEARCH = 65557

const SIG_EOCD = 0x06054b50
const SIG_ZIP64_LOCATOR = 0x07064b50
const SIG_ZIP64_EOCD = 0x06044b50
const SIG_CDH = 0x02014b50
const SIG_LFH = 0x04034b50

const VALID_IMAGE_SET = new Set(IMAGE_VARIANT_NAMES)
const VALID_AUDIO_SET = new Set(AUDIO_VARIANT_NAMES)
const VALID_ASSET_CATEGORY_SET = new Set(ASSET_IMAGE_CATEGORIES)
const VALID_EXT_SET = new Set(ALL_MEDIA_EXTS)
const VALID_ASSET_IMAGE_EXTS = Object.freeze(['png', 'webp', 'gif', 'jpg', 'jpeg'])
const VALID_ASSET_IMAGE_EXT_SET = new Set(VALID_ASSET_IMAGE_EXTS)
const MEDIA_ENTRY_RE = /^(image|audio)\/([a-z0-9-]+)\/([1-9]\d{0,5})\.([a-z0-9]+)$/
const ASSET_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/
const ASSET_ENTRY_RE = /^image\/(trainer|badge|item|location-map|location-scene)\/([a-z0-9][a-z0-9-]{0,63})\.([a-z0-9]+)$/

function isSafeChild(base, target) {
  const resolvedBase = path.resolve(base)
  const resolvedTarget = path.resolve(target)
  return resolvedTarget.startsWith(resolvedBase + path.sep)
}

async function readExact(fh, position, length) {
  const buf = Buffer.allocUnsafe(length)
  let offset = 0
  while (offset < length) {
    const { bytesRead } = await fh.read(buf, offset, length - offset, position + offset)
    if (bytesRead === 0) {
      throw new Error('ZIP 文件读取意外结束，文件可能已损坏')
    }
    offset += bytesRead
  }
  return buf
}

function normalizeRawEntryPath(name) {
  if (!name || name.includes('\0')) return null
  const normalized = name.replace(/\\/g, '/')
  if (normalized.endsWith('/')) return null
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return null
  const segments = normalized.split('/')
  if (segments.some((seg) => seg === '' || seg === '.' || seg === '..')) return null
  if (segments[0] === '__MACOSX' || segments[segments.length - 1] === '.DS_Store') return null
  return normalized
}

function detectCommonTopPrefix(paths) {
  if (paths.length === 0) return null
  let candidate = null
  for (const p of paths) {
    const slashIdx = p.indexOf('/')
    if (slashIdx <= 0) return null
    const first = p.slice(0, slashIdx)
    if (first === 'image' || first === 'audio') return null
    if (candidate === null) candidate = first
    else if (candidate !== first) return null
  }
  return candidate ? `${candidate}/` : null
}

function parseWhitelistTarget(relPath) {
  if (relPath === 'manifest.json') {
    return { type: 'manifest' }
  }
  const assetMatch = relPath.match(ASSET_ENTRY_RE)
  if (assetMatch) {
    const [, category, slug, ext] = assetMatch
    if (!VALID_ASSET_CATEGORY_SET.has(category)) return null
    if (!VALID_ASSET_IMAGE_EXT_SET.has(ext)) return null
    return { type: 'media', kind: 'image', variant: category, id: slug, ext }
  }
  const match = relPath.match(MEDIA_ENTRY_RE)
  if (!match) return null
  const [, kind, variant, idStr, ext] = match
  if (!VALID_EXT_SET.has(ext)) return null
  const idNum = Number.parseInt(idStr, 10)
  if (!Number.isFinite(idNum) || idNum < 1 || idNum > 100000) return null
  if (kind === 'image' && !VALID_IMAGE_SET.has(variant)) return null
  if (kind === 'audio' && !VALID_AUDIO_SET.has(variant)) return null
  return { type: 'media', kind, variant, id: String(idNum), ext }
}

async function parseZipCentralDirectory(fh, fileSize) {
  if (fileSize < 22) {
    throw new Error('文件过小，不是有效的 ZIP 压缩包')
  }

  const tailLen = Math.min(fileSize, MAX_EOCD_SEARCH)
  const tailPos = fileSize - tailLen
  const tailBuf = await readExact(fh, tailPos, tailLen)

  let eocdLocalPos = -1
  for (let i = tailBuf.length - 22; i >= 0; i -= 1) {
    if (tailBuf.readUInt32LE(i) !== SIG_EOCD) continue
    const commentLen = tailBuf.readUInt16LE(i + 20)
    if (i + 22 + commentLen === tailBuf.length) {
      eocdLocalPos = i
      break
    }
  }
  if (eocdLocalPos === -1) {
    throw new Error('未找到 ZIP 目录结束记录（EOCD），文件可能已损坏')
  }

  const eocdFilePos = tailPos + eocdLocalPos
  let totalEntries = tailBuf.readUInt16LE(eocdLocalPos + 10)
  let cdSize = tailBuf.readUInt32LE(eocdLocalPos + 12)
  let cdOffset = tailBuf.readUInt32LE(eocdLocalPos + 16)

  const needsZip64 =
    totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff

  if (eocdFilePos >= 20) {
    const locBuf = await readExact(fh, eocdFilePos - 20, 20)
    if (locBuf.readUInt32LE(0) === SIG_ZIP64_LOCATOR) {
      const zip64EocdOffsetBig = locBuf.readBigUInt64LE(8)
      const zip64EocdOffset = Number(zip64EocdOffsetBig)
      if (!Number.isSafeInteger(zip64EocdOffset) || zip64EocdOffset < 0 || zip64EocdOffset + 56 > fileSize) {
        throw new Error('ZIP64 结束记录偏移越界')
      }
      const z64 = await readExact(fh, zip64EocdOffset, 56)
      if (z64.readUInt32LE(0) !== SIG_ZIP64_EOCD) {
        throw new Error('ZIP64 结束记录签名无效')
      }
      const zTotal = Number(z64.readBigUInt64LE(32))
      const zSize = Number(z64.readBigUInt64LE(40))
      const zOffset = Number(z64.readBigUInt64LE(48))
      if (!Number.isSafeInteger(zTotal) || !Number.isSafeInteger(zSize) || !Number.isSafeInteger(zOffset)) {
        throw new Error('ZIP64 元数据超出安全整数范围')
      }
      totalEntries = zTotal
      cdSize = zSize
      cdOffset = zOffset
    } else if (needsZip64) {
      throw new Error('ZIP 标记为 ZIP64 但缺少 ZIP64 定位记录')
    }
  } else if (needsZip64) {
    throw new Error('ZIP 标记为 ZIP64 但文件过短缺少定位记录')
  }

  if (cdSize < 0 || cdSize > MAX_CD_BYTES) {
    throw new Error('ZIP 中央目录体积超出限制')
  }
  if (cdOffset < 0 || cdOffset + cdSize > fileSize) {
    throw new Error('ZIP 中央目录边界越界')
  }

  const cdBuf = await readExact(fh, cdOffset, cdSize)
  const entries = []
  let ptr = 0

  while (ptr < cdBuf.length && entries.length < totalEntries) {
    if (ptr + 46 > cdBuf.length || cdBuf.readUInt32LE(ptr) !== SIG_CDH) {
      throw new Error('ZIP 中央目录条目签名损坏')
    }

    const versionMadeBy = cdBuf.readUInt16LE(ptr + 4)
    const flags = cdBuf.readUInt16LE(ptr + 8)
    const method = cdBuf.readUInt16LE(ptr + 10)
    let compressedSize = cdBuf.readUInt32LE(ptr + 20)
    let uncompressedSize = cdBuf.readUInt32LE(ptr + 24)
    const fileNameLen = cdBuf.readUInt16LE(ptr + 28)
    const extraLen = cdBuf.readUInt16LE(ptr + 30)
    const commentLen = cdBuf.readUInt16LE(ptr + 32)
    const externalAttrs = cdBuf.readUInt32LE(ptr + 38)
    let localHeaderOffset = cdBuf.readUInt32LE(ptr + 42)

    const nameStart = ptr + 46
    const extraStart = nameStart + fileNameLen
    const nextPtr = extraStart + extraLen + commentLen
    if (nextPtr > cdBuf.length) {
      throw new Error('ZIP 中央目录记录截断')
    }

    const rawName = cdBuf.subarray(nameStart, extraStart).toString('utf8')

    // 解析 ZIP64 扩展字段
    let extraPtr = extraStart
    const extraEnd = extraStart + extraLen
    while (extraPtr + 4 <= extraEnd) {
      const headerId = cdBuf.readUInt16LE(extraPtr)
      const dataSize = cdBuf.readUInt16LE(extraPtr + 2)
      const dataStart = extraPtr + 4
      const dataEnd = dataStart + dataSize
      if (dataEnd > extraEnd) break
      if (headerId === 0x0001) {
        let zPtr = dataStart
        if (uncompressedSize === 0xffffffff && zPtr + 8 <= dataEnd) {
          uncompressedSize = Number(cdBuf.readBigUInt64LE(zPtr))
          zPtr += 8
        }
        if (compressedSize === 0xffffffff && zPtr + 8 <= dataEnd) {
          compressedSize = Number(cdBuf.readBigUInt64LE(zPtr))
          zPtr += 8
        }
        if (localHeaderOffset === 0xffffffff && zPtr + 8 <= dataEnd) {
          localHeaderOffset = Number(cdBuf.readBigUInt64LE(zPtr))
          zPtr += 8
        }
        break
      }
      extraPtr = dataEnd
    }

    const isEncrypted = (flags & 0x1) !== 0
    const isUnix = (versionMadeBy >>> 8) === 3
    const unixMode = (externalAttrs >>> 16) & 0xf000
    const isSymlink = isUnix && unixMode === 0xa000

    entries.push({
      rawName,
      isEncrypted,
      isSymlink,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    })

    ptr = nextPtr
  }

  return entries
}

export async function findMediaInDir(rootDir, kind, variant, idOrSlug) {
  if (!rootDir || (kind !== 'image' && kind !== 'audio')) return null

  const idStr = String(idOrSlug ?? '')
  const isAssetCategory = kind === 'image' && VALID_ASSET_CATEGORY_SET.has(variant)

  let extsToCheck = ALL_MEDIA_EXTS
  if (isAssetCategory) {
    if (!ASSET_SLUG_RE.test(idStr)) return null
    extsToCheck = VALID_ASSET_IMAGE_EXTS
  } else {
    if (kind === 'image' && !VALID_IMAGE_SET.has(variant)) return null
    if (kind === 'audio' && !VALID_AUDIO_SET.has(variant)) return null
    if (!/^\d{1,6}$/.test(idStr)) return null
  }

  const resolvedRoot = path.resolve(rootDir)
  const dir = path.join(resolvedRoot, kind, variant)
  if (!isSafeChild(resolvedRoot, dir)) return null

  for (const ext of extsToCheck) {
    const candidate = path.join(dir, `${idStr}.${ext}`)
    if (!isSafeChild(resolvedRoot, candidate)) return null
    if (fs.existsSync(candidate)) return candidate
  }
  return null
}

async function readPackMeta(resolvedDir) {
  const metaPath = path.join(resolvedDir, PACK_META_FILENAME)
  if (!fs.existsSync(metaPath)) return null
  try {
    const raw = await fsp.readFile(metaPath, 'utf8')
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

export async function computeImportedPackStats(importedDir) {
  const resolvedDir = path.resolve(importedDir)
  if (!fs.existsSync(resolvedDir)) {
    return {
      fileCount: 0,
      totalBytes: 0,
      importedDir: resolvedDir,
      hasPack: false,
      packName: null,
      importedAt: null,
      variants: {},
      lastManifest: null,
    }
  }

  let fileCount = 0
  let totalBytes = 0
  /** @type {Record<string, number>} */
  const variants = {}

  async function walk(dir, relParts) {
    const entries = await fsp.readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.name.endsWith('.tmp')) continue
      if (relParts.length === 0 && (entry.name === PACK_META_FILENAME || entry.name === 'manifest.json')) {
        continue
      }
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(full, [...relParts, entry.name])
      } else if (entry.isFile()) {
        const stat = await fsp.stat(full)
        fileCount += 1
        totalBytes += stat.size
        if (relParts.length === 2 && (relParts[0] === 'image' || relParts[0] === 'audio')) {
          const variant = relParts[1]
          variants[variant] = (variants[variant] ?? 0) + 1
        }
      }
    }
  }

  await walk(resolvedDir, [])
  const meta = await readPackMeta(resolvedDir)

  return {
    fileCount,
    totalBytes,
    importedDir: resolvedDir,
    hasPack: fileCount > 0,
    packName: typeof meta?.packName === 'string' ? meta.packName : null,
    importedAt: typeof meta?.importedAt === 'string' ? meta.importedAt : null,
    variants,
    lastManifest: meta?.lastManifest ?? null,
  }
}

export async function clearImportedPack(importedDir) {
  const resolvedDir = path.resolve(importedDir)
  const before = await computeImportedPackStats(resolvedDir)
  if (fs.existsSync(resolvedDir)) {
    await fsp.rm(resolvedDir, { recursive: true, force: true })
  }
  await fsp.mkdir(resolvedDir, { recursive: true })
  return {
    cleared: true,
    deletedFiles: before.fileCount,
    deletedBytes: before.totalBytes,
    fileCount: 0,
    totalBytes: 0,
    importedDir: resolvedDir,
    hasPack: false,
    packName: null,
    importedAt: null,
    variants: {},
    lastManifest: null,
  }
}

export async function importMediaPackFromZip(zipFilePath, importedDir, options = {}) {
  const { packName, onProgress, signal } = options
  const resolvedZip = path.resolve(zipFilePath)
  const resolvedDir = path.resolve(importedDir)

  const checkAborted = () => {
    if (signal?.aborted) {
      throw new Error('已取消图包导入')
    }
  }

  let lastEmitAt = 0
  const emitProgress = (payload, force = false) => {
    if (typeof onProgress !== 'function') return
    const now = Date.now()
    if (!force && now - lastEmitAt < 80) return
    lastEmitAt = now
    try {
      onProgress(payload)
    } catch {
      // 忽略进度监听回调异常
    }
  }

  await fsp.mkdir(resolvedDir, { recursive: true })
  const stat = await fsp.stat(resolvedZip)
  if (!stat.isFile()) {
    throw new Error('所选路径不是有效文件')
  }

  emitProgress(
    {
      phase: 'scanning',
      processed: 0,
      total: 0,
      imported: 0,
      skipped: 0,
      bytesWritten: 0,
      currentFile: path.basename(resolvedZip),
    },
    true,
  )

  const fh = await fsp.open(resolvedZip, 'r')
  let imported = 0
  let skipped = 0
  let bytesWritten = 0
  let processed = 0
  let lastManifest = null

  try {
    checkAborted()
    const rawEntries = await parseZipCentralDirectory(fh, stat.size)

    // 先过滤掉目录/macOS 垃圾项，检测统一顶层单目录前缀
    const safeCandidates = []
    for (const entry of rawEntries) {
      const normalized = normalizeRawEntryPath(entry.rawName)
      if (!normalized) {
        if (!entry.rawName.endsWith('/')) skipped += 1
        continue
      }
      safeCandidates.push({ entry, normalized })
    }

    const commonPrefix = detectCommonTopPrefix(safeCandidates.map((item) => item.normalized))
    const total = safeCandidates.length

    emitProgress(
      {
        phase: 'importing',
        processed: 0,
        total,
        imported: 0,
        skipped,
        bytesWritten: 0,
        currentFile: '',
      },
      true,
    )

    for (const { entry, normalized } of safeCandidates) {
      checkAborted()
      processed += 1
      const relPath = commonPrefix && normalized.startsWith(commonPrefix)
        ? normalized.slice(commonPrefix.length)
        : normalized

      const target = parseWhitelistTarget(relPath)
      if (
        !target ||
        entry.isEncrypted ||
        entry.isSymlink ||
        (entry.method !== 0 && entry.method !== 8) ||
        !Number.isSafeInteger(entry.compressedSize) ||
        !Number.isSafeInteger(entry.uncompressedSize) ||
        !Number.isSafeInteger(entry.localHeaderOffset) ||
        entry.compressedSize < 0 ||
        entry.compressedSize > MAX_COMPRESSED_BYTES ||
        entry.uncompressedSize < 0 ||
        entry.uncompressedSize > (target.type === 'manifest' ? MAX_MANIFEST_BYTES : MAX_ENTRY_BYTES)
      ) {
        skipped += 1
        emitProgress({
          phase: 'importing',
          processed,
          total,
          imported,
          skipped,
          bytesWritten,
          currentFile: relPath,
        })
        continue
      }

      if (entry.localHeaderOffset < 0 || entry.localHeaderOffset + 30 > stat.size) {
        skipped += 1
        continue
      }

      const lfh = await readExact(fh, entry.localHeaderOffset, 30)
      if (lfh.readUInt32LE(0) !== SIG_LFH) {
        skipped += 1
        continue
      }
      const lfhNameLen = lfh.readUInt16LE(26)
      const lfhExtraLen = lfh.readUInt16LE(28)
      const dataOffset = entry.localHeaderOffset + 30 + lfhNameLen + lfhExtraLen
      if (dataOffset < 0 || dataOffset + entry.compressedSize > stat.size) {
        skipped += 1
        continue
      }

      const compBuf = entry.compressedSize > 0
        ? await readExact(fh, dataOffset, entry.compressedSize)
        : Buffer.alloc(0)

      let rawBuf
      const maxOut = target.type === 'manifest' ? MAX_MANIFEST_BYTES : MAX_ENTRY_BYTES
      try {
        if (entry.method === 0) {
          if (compBuf.length > maxOut) {
            skipped += 1
            continue
          }
          rawBuf = compBuf
        } else {
          rawBuf = zlib.inflateRawSync(compBuf, { maxOutputLength: maxOut })
        }
      } catch {
        skipped += 1
        continue
      }

      if (target.type === 'manifest') {
        try {
          const parsed = JSON.parse(rawBuf.toString('utf8'))
          if (parsed && typeof parsed === 'object') {
            lastManifest = parsed
          }
        } catch {
          skipped += 1
        }
        emitProgress({
          phase: 'importing',
          processed,
          total,
          imported,
          skipped,
          bytesWritten,
          currentFile: relPath,
        })
        continue
      }

      if (rawBuf.length < 32 || !hasValidMediaMagic(target.kind, rawBuf)) {
        skipped += 1
        emitProgress({
          phase: 'importing',
          processed,
          total,
          imported,
          skipped,
          bytesWritten,
          currentFile: relPath,
        })
        continue
      }

      const targetDir = path.join(resolvedDir, target.kind, target.variant)
      const finalPath = path.join(targetDir, `${target.id}.${target.ext}`)
      if (!isSafeChild(resolvedDir, finalPath)) {
        skipped += 1
        continue
      }

      await fsp.mkdir(targetDir, { recursive: true })
      const nonce = crypto.randomBytes(4).toString('hex')
      const tmpPath = `${finalPath}.${process.pid}.${Date.now()}.${nonce}.tmp`
      try {
        await fsp.writeFile(tmpPath, rawBuf)
        await fsp.rename(tmpPath, finalPath)
        // 若同 id 存在其他扩展名旧文件，移除避免扩展名顺序阴影
        for (const otherExt of ALL_MEDIA_EXTS) {
          if (otherExt === target.ext) continue
          const altPath = path.join(targetDir, `${target.id}.${otherExt}`)
          if (isSafeChild(resolvedDir, altPath) && fs.existsSync(altPath)) {
            await fsp.rm(altPath, { force: true }).catch(() => {})
          }
        }
      } catch {
        await fsp.rm(tmpPath, { force: true }).catch(() => {})
        skipped += 1
        continue
      }

      imported += 1
      bytesWritten += rawBuf.length
      emitProgress({
        phase: 'importing',
        processed,
        total,
        imported,
        skipped,
        bytesWritten,
        currentFile: relPath,
      })
    }

    emitProgress(
      {
        phase: 'finalizing',
        processed,
        total,
        imported,
        skipped,
        bytesWritten,
        currentFile: PACK_META_FILENAME,
      },
      true,
    )

    const prevMeta = await readPackMeta(resolvedDir)
    const statsBeforeMeta = await computeImportedPackStats(resolvedDir)
    const resolvedPackName =
      (typeof packName === 'string' && packName.trim()) ||
      (typeof lastManifest?.packName === 'string' && lastManifest.packName.trim()) ||
      path.basename(resolvedZip)

    const nextMeta = {
      packName: resolvedPackName,
      importedAt: new Date().toISOString(),
      fileCount: statsBeforeMeta.fileCount,
      totalBytes: statsBeforeMeta.totalBytes,
      variants: statsBeforeMeta.variants,
      lastManifest: lastManifest ?? prevMeta?.lastManifest ?? null,
    }

    const metaPath = path.join(resolvedDir, PACK_META_FILENAME)
    const metaTmp = `${metaPath}.${process.pid}.${Date.now()}.tmp`
    await fsp.writeFile(metaTmp, JSON.stringify(nextMeta, null, 2), 'utf8')
    await fsp.rename(metaTmp, metaPath)

    const finalStats = {
      ...statsBeforeMeta,
      packName: nextMeta.packName,
      importedAt: nextMeta.importedAt,
      lastManifest: nextMeta.lastManifest,
    }

    emitProgress(
      {
        phase: 'done',
        processed,
        total,
        imported,
        skipped,
        bytesWritten,
        currentFile: '',
      },
      true,
    )

    return {
      ok: true,
      importedFiles: imported,
      skippedFiles: skipped,
      totalBytes: bytesWritten,
      stats: finalStats,
    }
  } finally {
    await fh.close().catch(() => {})
  }
}
