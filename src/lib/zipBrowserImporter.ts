import type {
  MediaKind,
  MediaPackImportProgress,
  MediaPackImportResult,
  MediaPackManifest,
  MediaPackStats,
  MediaVariant,
} from '../types/pokemon.ts'
import { isAndroidApp } from './platform.ts'

const IMPORTED_CACHE_NAME = 'pokedex-imported-media-v1'
const IMPORTED_META_STORAGE_KEY = 'pokedex-imported-media-meta-v1'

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

const VALID_IMAGE_VARIANTS = new Set<string>([
  'artwork',
  'artwork-shiny',
  'home',
  'home-shiny',
  'home-female',
  'showdown',
  'showdown-shiny',
  'sprite-gen1',
  'sprite-gen2',
  'sprite-gen3',
  'sprite-gen4',
  'sprite-gen5',
  'sprite-gen6',
  'sprite-gen7',
  'sprite-gen8',
])
const VALID_AUDIO_VARIANTS = new Set<string>(['cry-latest', 'cry-legacy'])
const VALID_ASSET_CATEGORIES = new Set<string>([
  'trainer',
  'badge',
  'item',
  'location-map',
  'location-scene',
])
const VALID_EXTS = new Set<string>(['png', 'gif', 'webp', 'jpg', 'jpeg', 'ogg', 'mp3'])
const VALID_ASSET_IMAGE_EXTS = new Set<string>(['png', 'gif', 'webp', 'jpg', 'jpeg'])
const MEDIA_ENTRY_RE = /^(image|audio)\/([a-z0-9-]+)\/([1-9]\d{0,5})\.([a-z0-9]+)$/
const ASSET_ENTRY_RE = /^image\/(trainer|badge|item|location-map|location-scene)\/([a-z0-9][a-z0-9-]{0,63})\.([a-z0-9]+)$/
const ASSET_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/
const MAX_LOCATION_BLOB_URLS = 48

const browserBlobCache = new Map<string, string>()
const locationBlobLruKeys: string[] = []

function isLocationAssetCategory(category: string): boolean {
  return category === 'location-map' || category === 'location-scene'
}

function removeLocationBlobKey(key: string): void {
  const idx = locationBlobLruKeys.indexOf(key)
  if (idx !== -1) {
    locationBlobLruKeys.splice(idx, 1)
  }
}

function touchLocationBlobKey(key: string): void {
  removeLocationBlobKey(key)
  locationBlobLruKeys.push(key)
  while (locationBlobLruKeys.length > MAX_LOCATION_BLOB_URLS) {
    const oldestKey = locationBlobLruKeys.shift()
    if (!oldestKey) break
    const oldestUrl = browserBlobCache.get(oldestKey)
    if (oldestUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(oldestUrl)
    }
    browserBlobCache.delete(oldestKey)
  }
}

interface ZipEntryRecord {
  rawName: string
  isEncrypted: boolean
  isSymlink: boolean
  method: number
  compressedSize: number
  uncompressedSize: number
  localHeaderOffset: number
}

interface StoredMeta {
  packName: string | null
  importedAt: string | null
  fileCount: number
  totalBytes: number
  variants: Record<string, number>
  lastManifest: MediaPackManifest | null
}

function getCacheKeyUrl(kind: MediaKind, numericId: string, variant: string): string {
  return `${window.location.origin}/__pokedex_imported__/${kind}/${numericId}/${variant}`
}

function detectMimeByExt(ext: string, kind: MediaKind): string {
  if (ext === 'png') return 'image/png'
  if (ext === 'gif') return 'image/gif'
  if (ext === 'webp') return 'image/webp'
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg'
  if (ext === 'ogg') return 'audio/ogg'
  if (ext === 'mp3') return 'audio/mpeg'
  return kind === 'image' ? 'image/png' : 'audio/ogg'
}

function hasValidMagic(kind: MediaKind, bytes: Uint8Array): boolean {
  if (bytes.byteLength < 3) return false
  if (kind === 'image') {
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return true
    if (bytes.byteLength < 4) return false
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return true
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return true
    if (
      bytes.byteLength >= 12 &&
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    ) {
      return true
    }
    return false
  }
  if (bytes.byteLength < 4) return false
  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) return true
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return true
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return true
  return false
}

function readStoredMeta(): StoredMeta | null {
  if (isAndroidApp() || typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(IMPORTED_META_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredMeta>
    if (!parsed || typeof parsed !== 'object') return null
    return {
      packName: typeof parsed.packName === 'string' ? parsed.packName : null,
      importedAt: typeof parsed.importedAt === 'string' ? parsed.importedAt : null,
      fileCount: typeof parsed.fileCount === 'number' ? parsed.fileCount : 0,
      totalBytes: typeof parsed.totalBytes === 'number' ? parsed.totalBytes : 0,
      variants: parsed.variants && typeof parsed.variants === 'object' ? parsed.variants : {},
      lastManifest: (parsed.lastManifest as MediaPackManifest | null) ?? null,
    }
  } catch {
    return null
  }
}

export function hasBrowserImportedPackSync(): boolean {
  if (isAndroidApp()) return false
  const meta = readStoredMeta()
  return Boolean(meta && meta.fileCount > 0)
}

function writeStoredMeta(meta: StoredMeta | null): void {
  if (isAndroidApp() || typeof window === 'undefined') return
  try {
    if (!meta) {
      window.localStorage.removeItem(IMPORTED_META_STORAGE_KEY)
    } else {
      window.localStorage.setItem(IMPORTED_META_STORAGE_KEY, JSON.stringify(meta))
    }
  } catch {
    // 忽略受限存储
  }
}

function readBigUInt64LE(view: DataView, offset: number): number {
  const lo = view.getUint32(offset, true)
  const hi = view.getUint32(offset + 4, true)
  return hi * 0x100000000 + lo
}

function normalizeRawEntryPath(name: string): string | null {
  if (!name || name.includes('\0')) return null
  const normalized = name.replace(/\\/g, '/')
  if (normalized.endsWith('/')) return null
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return null
  const segments = normalized.split('/')
  if (segments.some((seg) => seg === '' || seg === '.' || seg === '..')) return null
  if (segments[0] === '__MACOSX' || segments[segments.length - 1] === '.DS_Store') return null
  return normalized
}

function detectCommonTopPrefix(paths: string[]): string | null {
  if (paths.length === 0) return null
  let candidate: string | null = null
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

function parseWhitelistTarget(relPath: string):
  | { type: 'manifest' }
  | { type: 'media'; kind: MediaKind; variant: string; id: string; ext: string }
  | null {
  if (relPath === 'manifest.json') return { type: 'manifest' }
  const assetMatch = relPath.match(ASSET_ENTRY_RE)
  if (assetMatch) {
    const [, category, slug, ext] = assetMatch
    if (!VALID_ASSET_CATEGORIES.has(category)) return null
    if (!VALID_ASSET_IMAGE_EXTS.has(ext)) return null
    return { type: 'media', kind: 'image', variant: category, id: slug, ext }
  }
  const match = relPath.match(MEDIA_ENTRY_RE)
  if (!match) return null
  const [, kindRaw, variant, idStr, ext] = match
  if (!VALID_EXTS.has(ext)) return null
  const idNum = Number.parseInt(idStr, 10)
  if (!Number.isFinite(idNum) || idNum < 1 || idNum > 100000) return null
  const kind = kindRaw as MediaKind
  if (kind === 'image' && !VALID_IMAGE_VARIANTS.has(variant)) return null
  if (kind === 'audio' && !VALID_AUDIO_VARIANTS.has(variant)) return null
  return { type: 'media', kind, variant, id: String(idNum), ext }
}

async function readSlice(file: File, offset: number, length: number): Promise<Uint8Array> {
  const buf = await file.slice(offset, offset + length).arrayBuffer()
  if (buf.byteLength !== length) {
    throw new Error('ZIP 文件读取意外结束，压缩包可能已损坏')
  }
  return new Uint8Array(buf)
}

async function parseZipEntries(file: File): Promise<ZipEntryRecord[]> {
  const fileSize = file.size
  if (fileSize < 22) {
    throw new Error('文件过小，不是有效的 ZIP 压缩包')
  }

  const tailLen = Math.min(fileSize, MAX_EOCD_SEARCH)
  const tailPos = fileSize - tailLen
  const tailBytes = await readSlice(file, tailPos, tailLen)
  const tailView = new DataView(tailBytes.buffer, tailBytes.byteOffset, tailBytes.byteLength)

  let eocdLocalPos = -1
  for (let i = tailBytes.byteLength - 22; i >= 0; i -= 1) {
    if (tailView.getUint32(i, true) !== SIG_EOCD) continue
    const commentLen = tailView.getUint16(i + 20, true)
    if (i + 22 + commentLen === tailBytes.byteLength) {
      eocdLocalPos = i
      break
    }
  }
  if (eocdLocalPos === -1) {
    throw new Error('未找到 ZIP 目录结束记录（EOCD），文件可能已损坏')
  }

  const eocdFilePos = tailPos + eocdLocalPos
  let totalEntries = tailView.getUint16(eocdLocalPos + 10, true)
  let cdSize = tailView.getUint32(eocdLocalPos + 12, true)
  let cdOffset = tailView.getUint32(eocdLocalPos + 16, true)
  const needsZip64 =
    totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff

  if (eocdFilePos >= 20) {
    const locBytes = await readSlice(file, eocdFilePos - 20, 20)
    const locView = new DataView(locBytes.buffer, locBytes.byteOffset, locBytes.byteLength)
    if (locView.getUint32(0, true) === SIG_ZIP64_LOCATOR) {
      const zip64Offset = readBigUInt64LE(locView, 8)
      if (!Number.isSafeInteger(zip64Offset) || zip64Offset < 0 || zip64Offset + 56 > fileSize) {
        throw new Error('ZIP64 结束记录偏移越界')
      }
      const z64Bytes = await readSlice(file, zip64Offset, 56)
      const z64View = new DataView(z64Bytes.buffer, z64Bytes.byteOffset, z64Bytes.byteLength)
      if (z64View.getUint32(0, true) !== SIG_ZIP64_EOCD) {
        throw new Error('ZIP64 结束记录签名无效')
      }
      totalEntries = readBigUInt64LE(z64View, 32)
      cdSize = readBigUInt64LE(z64View, 40)
      cdOffset = readBigUInt64LE(z64View, 48)
    } else if (needsZip64) {
      throw new Error('ZIP 标记为 ZIP64 但缺少 ZIP64 定位记录')
    }
  }

  if (cdSize < 0 || cdSize > MAX_CD_BYTES || cdOffset < 0 || cdOffset + cdSize > fileSize) {
    throw new Error('ZIP 中央目录边界异常或超出限制')
  }

  const cdBytes = await readSlice(file, cdOffset, cdSize)
  const cdView = new DataView(cdBytes.buffer, cdBytes.byteOffset, cdBytes.byteLength)
  const decoder = new TextDecoder('utf-8')
  const entries: ZipEntryRecord[] = []
  let ptr = 0

  while (ptr < cdBytes.byteLength && entries.length < totalEntries) {
    if (ptr + 46 > cdBytes.byteLength || cdView.getUint32(ptr, true) !== SIG_CDH) {
      throw new Error('ZIP 中央目录条目签名损坏')
    }
    const versionMadeBy = cdView.getUint16(ptr + 4, true)
    const flags = cdView.getUint16(ptr + 8, true)
    const method = cdView.getUint16(ptr + 10, true)
    let compressedSize = cdView.getUint32(ptr + 20, true)
    let uncompressedSize = cdView.getUint32(ptr + 24, true)
    const fileNameLen = cdView.getUint16(ptr + 28, true)
    const extraLen = cdView.getUint16(ptr + 30, true)
    const commentLen = cdView.getUint16(ptr + 32, true)
    const externalAttrs = cdView.getUint32(ptr + 38, true)
    let localHeaderOffset = cdView.getUint32(ptr + 42, true)

    const nameStart = ptr + 46
    const extraStart = nameStart + fileNameLen
    const nextPtr = extraStart + extraLen + commentLen
    if (nextPtr > cdBytes.byteLength) {
      throw new Error('ZIP 中央目录记录截断')
    }

    const rawName = decoder.decode(cdBytes.subarray(nameStart, extraStart))

    let extraPtr = extraStart
    const extraEnd = extraStart + extraLen
    while (extraPtr + 4 <= extraEnd) {
      const headerId = cdView.getUint16(extraPtr, true)
      const dataSize = cdView.getUint16(extraPtr + 2, true)
      const dataStart = extraPtr + 4
      const dataEnd = dataStart + dataSize
      if (dataEnd > extraEnd) break
      if (headerId === 0x0001) {
        let zPtr = dataStart
        if (uncompressedSize === 0xffffffff && zPtr + 8 <= dataEnd) {
          uncompressedSize = readBigUInt64LE(cdView, zPtr)
          zPtr += 8
        }
        if (compressedSize === 0xffffffff && zPtr + 8 <= dataEnd) {
          compressedSize = readBigUInt64LE(cdView, zPtr)
          zPtr += 8
        }
        if (localHeaderOffset === 0xffffffff && zPtr + 8 <= dataEnd) {
          localHeaderOffset = readBigUInt64LE(cdView, zPtr)
          zPtr += 8
        }
        break
      }
      extraPtr = dataEnd
    }

    const isUnix = (versionMadeBy >>> 8) === 3
    const unixMode = (externalAttrs >>> 16) & 0xf000
    entries.push({
      rawName,
      isEncrypted: (flags & 0x1) !== 0,
      isSymlink: isUnix && unixMode === 0xa000,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    })
    ptr = nextPtr
  }

  return entries
}

async function inflateRawDeflate(compressed: Uint8Array, maxOut: number): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前浏览器不支持 Deflate 解压（请使用未压缩的 Store 图包或最新版 Chromium/Safari/Edge）')
  }
  const ds = new DecompressionStream('deflate-raw')
  const writer = ds.writable.getWriter()
  const copy = new Uint8Array(compressed.byteLength)
  copy.set(compressed)
  void writer.write(copy).then(() => writer.close())

  const reader = ds.readable.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    total += value.byteLength
    if (total > maxOut) {
      await reader.cancel().catch(() => {})
      throw new Error('解压体积超出单文件安全上限')
    }
    chunks.push(value)
  }

  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

export async function resolveBrowserImportedBlobUrl(
  kind: MediaKind,
  id: number | string,
  variant: MediaVariant,
): Promise<string | null> {
  if (isAndroidApp() || typeof window === 'undefined' || !('caches' in window)) return null
  const numericId = String(Number.parseInt(String(id).replace(/\D+/g, ''), 10) || 1)
  const key = `${kind}:${numericId}:${variant}`
  if (browserBlobCache.has(key)) return browserBlobCache.get(key)!

  try {
    const cache = await window.caches.open(IMPORTED_CACHE_NAME)
    const match = await cache.match(getCacheKeyUrl(kind, numericId, variant))
    if (!match) return null
    const blob = await match.blob()
    const blobUrl = URL.createObjectURL(blob)
    browserBlobCache.set(key, blobUrl)
    return blobUrl
  } catch {
    return null
  }
}

export async function resolveBrowserImportedAssetBlobUrl(
  category: 'trainer' | 'badge' | 'item' | 'location-map' | 'location-scene',
  slug: string | null | undefined,
): Promise<string | null> {
  if (isAndroidApp() || typeof window === 'undefined' || !('caches' in window)) return null
  const cleanSlug = String(slug ?? '').trim().toLowerCase()
  if (!ASSET_SLUG_RE.test(cleanSlug)) return null
  const key = `image:${cleanSlug}:${category}`
  const isLocation = isLocationAssetCategory(category)
  if (browserBlobCache.has(key)) {
    if (isLocation) touchLocationBlobKey(key)
    return browserBlobCache.get(key)!
  }

  try {
    const cache = await window.caches.open(IMPORTED_CACHE_NAME)
    const match = await cache.match(getCacheKeyUrl('image', cleanSlug, category))
    if (!match) return null
    const blob = await match.blob()
    const blobUrl = URL.createObjectURL(blob)
    browserBlobCache.set(key, blobUrl)
    if (isLocation) touchLocationBlobKey(key)
    return blobUrl
  } catch {
    return null
  }
}

export async function getBrowserImportedPackStats(): Promise<MediaPackStats> {
  if (isAndroidApp()) {
    return {
      fileCount: 0,
      totalBytes: 0,
      importedDir: 'media-packs',
      hasPack: false,
      packName: null,
      importedAt: null,
      variants: {},
      lastManifest: null,
      source: 'empty',
    }
  }
  const meta = readStoredMeta()
  if (typeof window === 'undefined' || !('caches' in window)) {
    return {
      fileCount: 0,
      totalBytes: 0,
      importedDir: '浏览器 Cache Storage（不可用）',
      hasPack: false,
      packName: null,
      importedAt: null,
      variants: {},
      lastManifest: null,
      source: 'empty',
    }
  }

  try {
    const cache = await window.caches.open(IMPORTED_CACHE_NAME)
    const keys = await cache.keys()
    const fileCount = keys.length
    const variants: Record<string, number> = {}
    let totalBytes = meta?.totalBytes ?? 0

    if (fileCount === 0) {
      return {
        fileCount: 0,
        totalBytes: 0,
        importedDir: `浏览器 Cache Storage (${IMPORTED_CACHE_NAME})`,
        hasPack: false,
        packName: null,
        importedAt: null,
        variants: {},
        lastManifest: null,
        source: 'browser',
      }
    }

    for (const req of keys) {
      const parts = new URL(req.url).pathname.split('/')
      const variant = parts[4]
      if (variant) variants[variant] = (variants[variant] ?? 0) + 1
    }

    if (!meta || meta.fileCount !== fileCount) {
      totalBytes = 0
      for (const req of keys) {
        const res = await cache.match(req)
        if (res) {
          const lenHeader = res.headers.get('content-length')
          if (lenHeader) {
            totalBytes += Number.parseInt(lenHeader, 10) || 0
          } else {
            const blob = await res.blob()
            totalBytes += blob.size
          }
        }
      }
    }

    return {
      fileCount,
      totalBytes,
      importedDir: `浏览器 Cache Storage (${IMPORTED_CACHE_NAME})`,
      hasPack: true,
      packName: meta?.packName ?? '浏览器离线图包',
      importedAt: meta?.importedAt ?? null,
      variants: Object.keys(variants).length > 0 ? variants : meta?.variants ?? {},
      lastManifest: meta?.lastManifest ?? null,
      source: 'browser',
    }
  } catch {
    return {
      fileCount: 0,
      totalBytes: 0,
      importedDir: `浏览器 Cache Storage (${IMPORTED_CACHE_NAME})`,
      hasPack: false,
      packName: null,
      importedAt: null,
      variants: {},
      lastManifest: null,
      source: 'empty',
    }
  }
}

export async function clearBrowserImportedPack(): Promise<MediaPackStats> {
  if (isAndroidApp()) {
    return {
      fileCount: 0,
      totalBytes: 0,
      importedDir: 'media-packs',
      hasPack: false,
      packName: null,
      importedAt: null,
      variants: {},
      lastManifest: null,
      source: 'empty',
    }
  }
  for (const url of browserBlobCache.values()) {
    URL.revokeObjectURL(url)
  }
  browserBlobCache.clear()
  locationBlobLruKeys.length = 0
  writeStoredMeta(null)
  if (typeof window !== 'undefined' && 'caches' in window) {
    await window.caches.delete(IMPORTED_CACHE_NAME).catch(() => undefined)
  }
  return {
    fileCount: 0,
    totalBytes: 0,
    importedDir: `浏览器 Cache Storage (${IMPORTED_CACHE_NAME})`,
    hasPack: false,
    packName: null,
    importedAt: null,
    variants: {},
    lastManifest: null,
    source: 'browser',
  }
}

export async function importMediaPackToBrowserCache(
  file: File,
  options?: { onProgress?: (progress: MediaPackImportProgress) => void },
): Promise<MediaPackImportResult> {
  if (isAndroidApp()) {
    throw new Error('安卓端请使用系统文件选择器导入单容器离线图包')
  }
  if (typeof window === 'undefined' || !('caches' in window)) {
    throw new Error('当前浏览器环境不支持 Cache Storage 离线存储')
  }

  let lastEmit = 0
  const emit = (progress: MediaPackImportProgress, force = false) => {
    const now = Date.now()
    if (!force && now - lastEmit < 80) return
    lastEmit = now
    options?.onProgress?.({ ...progress, updatedAt: new Date().toISOString() })
  }

  emit(
    {
      importing: true,
      phase: 'scanning',
      processed: 0,
      total: 0,
      imported: 0,
      skipped: 0,
      bytesWritten: 0,
      currentFile: file.name,
    },
    true,
  )

  const rawEntries = await parseZipEntries(file)
  const candidates: Array<{ entry: ZipEntryRecord; normalized: string }> = []
  let skipped = 0
  for (const entry of rawEntries) {
    const normalized = normalizeRawEntryPath(entry.rawName)
    if (!normalized) {
      if (!entry.rawName.endsWith('/')) skipped += 1
      continue
    }
    candidates.push({ entry, normalized })
  }

  const commonPrefix = detectCommonTopPrefix(candidates.map((c) => c.normalized))
  const total = candidates.length
  const cache = await window.caches.open(IMPORTED_CACHE_NAME)

  let processed = 0
  let imported = 0
  let bytesWritten = 0
  const manifestHolder: { value: MediaPackManifest | null } = { value: null }
  const prevMeta = readStoredMeta()
  const decoder = new TextDecoder('utf-8')
  const BATCH_SIZE = 12

  emit(
    {
      importing: true,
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

  for (let start = 0; start < candidates.length; start += BATCH_SIZE) {
    const batch = candidates.slice(start, start + BATCH_SIZE)
    await Promise.all(
      batch.map(async ({ entry, normalized }) => {
        const relPath =
          commonPrefix && normalized.startsWith(commonPrefix)
            ? normalized.slice(commonPrefix.length)
            : normalized
        const target = parseWhitelistTarget(relPath)

        if (
          !target ||
          entry.isEncrypted ||
          entry.isSymlink ||
          (entry.method !== 0 && entry.method !== 8) ||
          entry.compressedSize < 0 ||
          entry.compressedSize > MAX_COMPRESSED_BYTES ||
          entry.uncompressedSize < 0 ||
          entry.uncompressedSize > (target.type === 'manifest' ? MAX_MANIFEST_BYTES : MAX_ENTRY_BYTES)
        ) {
          skipped += 1
          processed += 1
          return
        }

        if (entry.localHeaderOffset < 0 || entry.localHeaderOffset + 30 > file.size) {
          skipped += 1
          processed += 1
          return
        }

        try {
          const lfh = await readSlice(file, entry.localHeaderOffset, 30)
          const lfhView = new DataView(lfh.buffer, lfh.byteOffset, lfh.byteLength)
          if (lfhView.getUint32(0, true) !== SIG_LFH) {
            skipped += 1
            processed += 1
            return
          }
          const nameLen = lfhView.getUint16(26, true)
          const extraLen = lfhView.getUint16(28, true)
          const dataOffset = entry.localHeaderOffset + 30 + nameLen + extraLen
          if (dataOffset + entry.compressedSize > file.size) {
            skipped += 1
            processed += 1
            return
          }

          const compressed =
            entry.compressedSize > 0
              ? await readSlice(file, dataOffset, entry.compressedSize)
              : new Uint8Array(0)
          const maxOut = target.type === 'manifest' ? MAX_MANIFEST_BYTES : MAX_ENTRY_BYTES
          const rawBytes =
            entry.method === 0 ? compressed : await inflateRawDeflate(compressed, maxOut)

          if (target.type === 'manifest') {
            try {
              const parsed = JSON.parse(decoder.decode(rawBytes)) as MediaPackManifest
              if (parsed && typeof parsed === 'object') manifestHolder.value = parsed
            } catch {
              skipped += 1
            }
            processed += 1
            return
          }

          if (rawBytes.byteLength < 32 || !hasValidMagic(target.kind, rawBytes)) {
            skipped += 1
            processed += 1
            return
          }

          const contentType = detectMimeByExt(target.ext, target.kind)
          const bodyBytes = new Uint8Array(rawBytes.byteLength)
          bodyBytes.set(rawBytes)
          await cache.put(
            getCacheKeyUrl(target.kind, target.id, target.variant),
            new Response(bodyBytes, {
              headers: {
                'Content-Type': contentType,
                'Content-Length': String(bodyBytes.byteLength),
              },
            }),
          )

          // 若此前生成过该条目的 Blob URL，立即失效以便刷新
          const cacheKey = `${target.kind}:${target.id}:${target.variant}`
          const oldUrl = browserBlobCache.get(cacheKey)
          if (oldUrl) {
            URL.revokeObjectURL(oldUrl)
            browserBlobCache.delete(cacheKey)
            removeLocationBlobKey(cacheKey)
          }

          imported += 1
          bytesWritten += rawBytes.byteLength
        } catch {
          skipped += 1
        }
        processed += 1
        emit({
          importing: true,
          phase: 'importing',
          processed,
          total,
          imported,
          skipped,
          bytesWritten,
          currentFile: relPath,
        })
      }),
    )

    emit({
      importing: true,
      phase: 'importing',
      processed,
      total,
      imported,
      skipped,
      bytesWritten,
      currentFile: '',
    })
  }

  emit(
    {
      importing: true,
      phase: 'finalizing',
      processed,
      total,
      imported,
      skipped,
      bytesWritten,
      currentFile: 'pack-meta.json',
    },
    true,
  )

  const lastManifest = manifestHolder.value
  const resolvedPackName =
    (typeof lastManifest?.packName === 'string' && lastManifest.packName.trim()) ||
    file.name

  const statsAfter = await getBrowserImportedPackStats()
  const finalMeta: StoredMeta = {
    packName: resolvedPackName,
    importedAt: new Date().toISOString(),
    fileCount: statsAfter.fileCount,
    totalBytes: statsAfter.totalBytes,
    variants: statsAfter.variants,
    lastManifest: lastManifest ?? prevMeta?.lastManifest ?? null,
  }
  writeStoredMeta(finalMeta)

  const finalStats: MediaPackStats = {
    ...statsAfter,
    packName: finalMeta.packName,
    importedAt: finalMeta.importedAt,
    lastManifest: finalMeta.lastManifest,
    hasPack: finalMeta.fileCount > 0,
    source: 'browser',
  }

  emit(
    {
      importing: false,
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
}
