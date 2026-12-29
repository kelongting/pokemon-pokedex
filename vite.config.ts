import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
// @ts-expect-error shared/*.mjs 为零依赖 ESM 共享模块，无独立 .d.ts
import * as mediaRegistry from './shared/mediaRegistry.mjs'
// @ts-expect-error shared/*.mjs 为零依赖 ESM 共享模块，无独立 .d.ts
import * as mediaPackImporter from './shared/mediaPackImporter.mjs'
// @ts-expect-error shared/*.mjs 为零依赖 ESM 共享模块，无独立 .d.ts
import * as assetMedia from './shared/assetMedia.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CACHE_ROOT = path.resolve(__dirname, '.cache', 'media')
const IMPORTED_ROOT = path.resolve(__dirname, '.cache', 'imported-media')
const BATTLE_MANIFEST_PATH = path.resolve(__dirname, 'public', 'data', 'battle-media-manifest.json')
const ITEM_MANIFEST_PATH = path.resolve(__dirname, 'public', 'data', 'item-media-manifest.json')
const LOCATION_MANIFEST_PATH = path.resolve(__dirname, 'public', 'data', 'location-media-manifest.json')

type MediaKind = 'image' | 'audio'

interface MediaSpec {
  contentType: string
  ext: string
  maxId: number
  urls: (id: string, slug?: string) => string[]
}

const IMAGE_VARIANTS = mediaRegistry.IMAGE_VARIANTS as Record<string, MediaSpec>
const AUDIO_VARIANTS = mediaRegistry.AUDIO_VARIANTS as Record<string, MediaSpec>
const detectMediaContentType = mediaRegistry.detectMediaContentType as (filePath: string, fallback: string) => string
const extFromUrlAndHeader = mediaRegistry.extFromUrlAndHeader as (url: string, headerType: string, fallback: string) => string
const isAcceptableUpstreamContentType = mediaRegistry.isAcceptableUpstreamContentType as (kind: MediaKind, headerType: string) => boolean
const hasValidMediaMagic = mediaRegistry.hasValidMediaMagic as (kind: MediaKind, buf: Buffer) => boolean

const findMediaInDir = mediaPackImporter.findMediaInDir as (
  rootDir: string,
  kind: MediaKind,
  variant: string,
  numericId: string,
) => Promise<string | null>
const computeImportedPackStats = mediaPackImporter.computeImportedPackStats as (importedDir: string) => Promise<Record<string, unknown>>
const clearImportedPack = mediaPackImporter.clearImportedPack as (importedDir: string) => Promise<Record<string, unknown>>
const importMediaPackFromZip = mediaPackImporter.importMediaPackFromZip as (
  zipFilePath: string,
  importedDir: string,
  options?: {
    packName?: string
    onProgress?: (progress: Record<string, unknown>) => void
  },
) => Promise<Record<string, unknown>>
const isAssetMediaPath = assetMedia.isAssetMediaPath as (pathname: string) => boolean
const handleAssetMediaRequest = assetMedia.handleAssetMediaRequest as (ctx: {
  req: IncomingMessage
  res: ServerResponse
  pathname: string
  manifestPath?: string
  manifestPaths?: string[]
  itemManifestPath?: string
  importedDir: string
  cacheDir: string
  inFlight: Map<string, Promise<{ buf: Buffer; contentType: string } | null>>
  getCacheEpoch: () => number
  serveBufferWithRange: typeof serveBufferWithRange
  sendJson: typeof sendJson
}) => Promise<void>

let cacheEpoch = 0
let packEpoch = 0
let importingPack = false
const inFlight = new Map<string, Promise<{ buf: Buffer; contentType: string } | null>>()
let importProgress: Record<string, unknown> = {
  importing: false,
  phase: 'idle',
  processed: 0,
  total: 0,
  imported: 0,
  skipped: 0,
  bytesWritten: 0,
  currentFile: '',
  error: null,
  updatedAt: null,
}

function updateImportProgress(patch: Record<string, unknown>) {
  importProgress = {
    ...importProgress,
    ...patch,
    updatedAt: new Date().toISOString(),
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown, headOnly = false) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8')
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Length', String(body.length))
  res.end(headOnly ? undefined : body)
}

function isSafeChild(base: string, target: string): boolean {
  const resolvedBase = path.resolve(base)
  const resolvedTarget = path.resolve(target)
  return resolvedTarget.startsWith(resolvedBase + path.sep)
}

function decodeHeaderPackName(req: IncomingMessage, url: URL): string | undefined {
  const rawHeader = req.headers['x-pack-name']
  const headerVal = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader
  const raw = headerVal?.trim() || url.searchParams.get('name')?.trim() || ''
  if (!raw) return undefined
  try {
    return decodeURIComponent(raw).slice(0, 128)
  } catch {
    return raw.slice(0, 128)
  }
}

async function computeCacheStats(): Promise<{ fileCount: number; totalBytes: number; cacheDir: string }> {
  if (!fs.existsSync(CACHE_ROOT)) {
    return { fileCount: 0, totalBytes: 0, cacheDir: CACHE_ROOT }
  }
  let fileCount = 0
  let totalBytes = 0
  async function walk(dir: string) {
    const entries = await fsp.readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(full)
      } else if (entry.isFile() && !entry.name.endsWith('.tmp')) {
        const stat = await fsp.stat(full)
        fileCount += 1
        totalBytes += stat.size
      }
    }
  }
  await walk(CACHE_ROOT)
  return { fileCount, totalBytes, cacheDir: CACHE_ROOT }
}

function serveBufferWithRange(
  req: IncomingMessage,
  res: ServerResponse,
  buf: Buffer,
  contentType: string,
  cacheState: 'PACK' | 'HIT' | 'MISS',
) {
  const headOnly = req.method === 'HEAD'
  res.setHeader('Content-Type', contentType)
  res.setHeader('Cache-Control', cacheState === 'PACK' ? 'no-cache' : 'public, max-age=31536000, immutable')
  res.setHeader('X-Pokedex-Cache', cacheState)
  res.setHeader('Accept-Ranges', 'bytes')

  const range = req.headers.range
  if (range && range.startsWith('bytes=')) {
    const [startRaw, endRaw] = range.replace('bytes=', '').split('-')
    const start = Number.parseInt(startRaw, 10)
    const end = endRaw ? Number.parseInt(endRaw, 10) : buf.length - 1
    if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end >= start && end < buf.length) {
      res.statusCode = 206
      res.setHeader('Content-Range', `bytes ${start}-${end}/${buf.length}`)
      res.setHeader('Content-Length', String(end - start + 1))
      res.end(headOnly ? undefined : buf.subarray(start, end + 1))
      return
    }
  }

  res.statusCode = 200
  res.setHeader('Content-Length', String(buf.length))
  res.end(headOnly ? undefined : buf)
}

async function fetchAndCacheMedia(
  kind: MediaKind,
  numericId: string,
  slug: string | undefined,
  spec: MediaSpec,
  variantDir: string,
): Promise<{ buf: Buffer; contentType: string } | null> {
  const startedEpoch = cacheEpoch
  const candidates = spec.urls(numericId, slug)

  for (const upstream of candidates) {
    let tmpPath: string | null = null
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 10000)
      let response: Response
      try {
        response = await fetch(upstream, {
          signal: controller.signal,
          headers: { 'User-Agent': 'PokedexDesktop/1.0' },
        })
      } finally {
        clearTimeout(timer)
      }

      if (!response.ok) continue
      const headerType = response.headers.get('content-type') ?? ''
      if (!isAcceptableUpstreamContentType(kind, headerType)) continue

      const arrayBuf = await response.arrayBuffer()
      if (arrayBuf.byteLength < 32) continue

      const buf = Buffer.from(arrayBuf)
      if (!hasValidMediaMagic(kind, buf)) continue

      const ext = extFromUrlAndHeader(upstream, headerType, spec.ext)
      const finalPath = path.join(variantDir, `${numericId}.${ext}`)
      if (!isSafeChild(CACHE_ROOT, finalPath)) return null

      const contentType = detectMediaContentType(finalPath, spec.contentType)
      if (cacheEpoch === startedEpoch) {
        await fsp.mkdir(variantDir, { recursive: true })
        const nonce = crypto.randomBytes(4).toString('hex')
        tmpPath = `${finalPath}.${process.pid}.${Date.now()}.${nonce}.tmp`
        await fsp.writeFile(tmpPath, buf)
        if (cacheEpoch === startedEpoch) {
          await fsp.rename(tmpPath, finalPath)
          tmpPath = null
        }
      }

      return { buf, contentType }
    } catch {
      // 尝试下一个兜底源
    } finally {
      if (tmpPath) {
        await fsp.rm(tmpPath, { force: true }).catch(() => {})
      }
    }
  }

  return null
}

async function handleMediaPackImport(req: IncomingMessage, res: ServerResponse, url: URL) {
  if (importingPack) {
    sendJson(res, 409, { ok: false, error: '已有图包正在导入中，请稍候' })
    return
  }

  importingPack = true
  const packName = decodeHeaderPackName(req, url)
  const tmpZip = path.join(
    os.tmpdir(),
    `pokedex-vite-pack-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.zip`,
  )

  updateImportProgress({
    importing: true,
    phase: 'uploading',
    processed: 0,
    total: 0,
    imported: 0,
    skipped: 0,
    bytesWritten: 0,
    currentFile: packName ?? '',
    error: null,
  })

  try {
    await fsp.mkdir(IMPORTED_ROOT, { recursive: true })
    const writeStream = fs.createWriteStream(tmpZip)
    await pipeline(req, writeStream)

    const result = await importMediaPackFromZip(tmpZip, IMPORTED_ROOT, {
      packName,
      onProgress: (progress) => {
        updateImportProgress({
          importing: true,
          ...progress,
          error: null,
        })
      },
    })

    packEpoch += 1
    updateImportProgress({
      importing: false,
      phase: 'done',
      error: null,
    })

    sendJson(res, 200, result)
  } catch (err) {
    const message = err instanceof Error ? err.message : '导入离线图包失败'
    updateImportProgress({
      importing: false,
      phase: 'error',
      error: message,
    })
    sendJson(res, 400, { ok: false, error: message })
  } finally {
    importingPack = false
    await fsp.rm(tmpZip, { force: true }).catch(() => {})
  }
}

async function handleMediaProxy(req: IncomingMessage, res: ServerResponse, next: () => void) {
  const rawUrl = req.url ?? '/'
  const url = new URL(rawUrl, 'http://localhost')
  const pathname = url.pathname

  if (pathname === '/api/cache/stats' && req.method === 'GET') {
    try {
      const stats = await computeCacheStats()
      sendJson(res, 200, stats)
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : '无法读取缓存统计' })
    }
    return
  }

  if (pathname === '/api/cache' && req.method === 'DELETE') {
    try {
      cacheEpoch += 1
      const before = await computeCacheStats()
      if (fs.existsSync(CACHE_ROOT)) {
        await fsp.rm(CACHE_ROOT, { recursive: true, force: true })
      }
      await fsp.mkdir(CACHE_ROOT, { recursive: true })
      sendJson(res, 200, {
        cleared: true,
        deletedFiles: before.fileCount,
        deletedBytes: before.totalBytes,
        fileCount: 0,
        totalBytes: 0,
        cacheDir: CACHE_ROOT,
      })
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : '清空缓存失败' })
    }
    return
  }

  if (pathname === '/api/media-pack/stats' && req.method === 'GET') {
    try {
      const stats = await computeImportedPackStats(IMPORTED_ROOT)
      sendJson(res, 200, stats)
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : '无法读取离线图包统计' })
    }
    return
  }

  if (pathname === '/api/media-pack/progress' && req.method === 'GET') {
    sendJson(res, 200, { ...importProgress, packEpoch })
    return
  }

  if (pathname === '/api/media-pack/import' && req.method === 'POST') {
    await handleMediaPackImport(req, res, url)
    return
  }

  if (pathname === '/api/media-pack' && req.method === 'DELETE') {
    if (importingPack) {
      sendJson(res, 409, { error: '图包正在导入中，请等待导入完成后再移除' })
      return
    }
    try {
      packEpoch += 1
      const result = await clearImportedPack(IMPORTED_ROOT)
      updateImportProgress({
        importing: false,
        phase: 'idle',
        processed: 0,
        total: 0,
        imported: 0,
        skipped: 0,
        bytesWritten: 0,
        currentFile: '',
        error: null,
      })
      sendJson(res, 200, result)
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : '移除离线图包失败' })
    }
    return
  }

  if (isAssetMediaPath(pathname)) {
    await handleAssetMediaRequest({
      req,
      res,
      pathname,
      manifestPaths: [BATTLE_MANIFEST_PATH, ITEM_MANIFEST_PATH, LOCATION_MANIFEST_PATH],
      importedDir: IMPORTED_ROOT,
      cacheDir: CACHE_ROOT,
      inFlight,
      getCacheEpoch: () => cacheEpoch,
      serveBufferWithRange,
      sendJson,
    })
    return
  }

  const mediaMatch = pathname.match(/^\/api\/media\/([^/]+)\/([^/]+)\/([^/]+)$/)
  if (!mediaMatch || (req.method !== 'GET' && req.method !== 'HEAD')) {
    next()
    return
  }

  const [, rawKind, rawId, rawVariant] = mediaMatch
  const kind = rawKind as MediaKind
  const table = kind === 'image' ? IMAGE_VARIANTS : kind === 'audio' ? AUDIO_VARIANTS : null
  if (!table || !Object.prototype.hasOwnProperty.call(table, rawVariant)) {
    sendJson(res, 400, { error: '不支持的媒体类型或变体' })
    return
  }

  if (!/^\d{1,5}$/.test(rawId)) {
    sendJson(res, 400, { error: '非法的宝可梦编号' })
    return
  }
  const numericId = String(Number.parseInt(rawId, 10))
  if (numericId === '0' || Number(numericId) > 100000) {
    sendJson(res, 400, { error: '编号超出有效范围' })
    return
  }

  const rawSlug = url.searchParams.get('slug')?.trim().toLowerCase() ?? ''
  const slug = /^[a-z0-9-]{1,48}$/.test(rawSlug) ? rawSlug : undefined
  const spec = table[rawVariant]
  const variantDir = path.join(CACHE_ROOT, kind, rawVariant)
  if (!isSafeChild(CACHE_ROOT, variantDir)) {
    sendJson(res, 400, { error: '非法路径' })
    return
  }

  try {
    // 第 1 级：已导入离线图片包（PACK）
    const packed = await findMediaInDir(IMPORTED_ROOT, kind, rawVariant, numericId)
    if (packed) {
      const buf = await fsp.readFile(packed)
      serveBufferWithRange(req, res, buf, detectMediaContentType(packed, spec.contentType), 'PACK')
      return
    }

    // 第 2 级：本地在线缓存（HIT）
    const existing = await findMediaInDir(CACHE_ROOT, kind, rawVariant, numericId)
    if (existing) {
      const buf = await fsp.readFile(existing)
      serveBufferWithRange(req, res, buf, detectMediaContentType(existing, spec.contentType), 'HIT')
      return
    }

    // 第 3 级：按需拉取上游并写入在线缓存（MISS）
    const flightKey = `${kind}:${numericId}:${rawVariant}:${slug ?? ''}`
    let task = inFlight.get(flightKey)
    if (!task) {
      task = fetchAndCacheMedia(kind, numericId, slug, spec, variantDir).finally(() => {
        inFlight.delete(flightKey)
      })
      inFlight.set(flightKey, task)
    }

    const fetched = await task
    if (!fetched) {
      sendJson(res, 404, { error: '所有上游媒体源均未命中', kind, id: numericId, variant: rawVariant })
      return
    }

    serveBufferWithRange(req, res, fetched.buf, fetched.contentType, 'MISS')
  } catch (err) {
    sendJson(res, 502, { error: err instanceof Error ? err.message : '媒体代理异常' })
  }
}

function pokedexMediaProxyPlugin(): Plugin {
  return {
    name: 'pokedex-media-proxy',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void handleMediaProxy(req, res, next)
      })
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        void handleMediaProxy(req, res, next)
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), pokedexMediaProxyPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 5173,
    strictPort: false,
  },
})
