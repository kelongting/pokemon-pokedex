import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import {
  AUDIO_VARIANTS,
  IMAGE_VARIANTS,
  detectMediaContentType,
  extFromUrlAndHeader,
  hasValidMediaMagic,
  isAcceptableUpstreamContentType,
} from '../shared/mediaRegistry.mjs'
import {
  clearImportedPack,
  computeImportedPackStats,
  findMediaInDir,
  importMediaPackFromZip,
} from '../shared/mediaPackImporter.mjs'
import {
  handleAssetMediaRequest,
  isAssetMediaPath,
} from '../shared/assetMedia.mjs'

const STATIC_MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
}

function sendJson(res, status, payload, headOnly = false) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8')
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Length', String(body.length))
  res.end(headOnly ? undefined : body)
}

function isSafeChild(base, target) {
  const resolvedBase = path.resolve(base)
  const resolvedTarget = path.resolve(target)
  return resolvedTarget.startsWith(resolvedBase + path.sep)
}

function detectStaticContentType(filePath) {
  const ext = path.extname(filePath).toLowerCase()
  return STATIC_MIME_TYPES[ext] ?? 'application/octet-stream'
}

function decodeHeaderPackName(req, url) {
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

export async function computeCacheStats(cacheDir) {
  const resolvedDir = path.resolve(cacheDir)
  if (!fs.existsSync(resolvedDir)) {
    return { fileCount: 0, totalBytes: 0, cacheDir: resolvedDir }
  }
  let fileCount = 0
  let totalBytes = 0

  async function walk(dir) {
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

  await walk(resolvedDir)
  return { fileCount, totalBytes, cacheDir: resolvedDir }
}

export async function clearCacheDir(cacheDir) {
  const resolvedDir = path.resolve(cacheDir)
  const before = await computeCacheStats(resolvedDir)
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
    cacheDir: resolvedDir,
  }
}

function serveBufferWithRange(req, res, buf, contentType, cacheState) {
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

export async function startMediaServer({
  distDir,
  cacheDir,
  importedDir,
  host = '127.0.0.1',
  port = 0,
}) {
  const resolvedDistDir = path.resolve(distDir)
  const resolvedCacheDir = path.resolve(cacheDir)
  const resolvedImportedDir = path.resolve(
    importedDir ?? path.join(path.dirname(resolvedCacheDir), 'imported-media'),
  )
  const indexHtmlPath = path.join(resolvedDistDir, 'index.html')
  const battleManifestPath = path.join(resolvedDistDir, 'data', 'battle-media-manifest.json')
  const itemManifestPath = path.join(resolvedDistDir, 'data', 'item-media-manifest.json')
  const locationManifestPath = path.join(resolvedDistDir, 'data', 'location-media-manifest.json')

  await fsp.mkdir(resolvedCacheDir, { recursive: true })
  await fsp.mkdir(resolvedImportedDir, { recursive: true })

  /** @type {Map<string, Promise<{ buf: Buffer, contentType: string } | null>>} */
  const inFlight = new Map()
  let cacheEpoch = 0
  let packEpoch = 0
  let importing = false
  let importProgress = {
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

  function updateImportProgress(patch) {
    importProgress = {
      ...importProgress,
      ...patch,
      updatedAt: new Date().toISOString(),
    }
  }

  async function fetchAndCacheMedia(kind, numericId, slug, spec, variantDir) {
    const startedEpoch = cacheEpoch
    const candidates = spec.urls(numericId, slug)

    for (const upstream of candidates) {
      let tmpPath = null
      try {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 10000)
        let response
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
        if (!isSafeChild(resolvedCacheDir, finalPath)) {
          return null
        }

        const contentType = detectMediaContentType(finalPath, spec.contentType)

        // 若拉取期间未触发清空在线缓存，则原子写入磁盘；否则仅返回本次内容不回写旧数据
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

  async function handleMediaPackImport(req, res, url) {
    if (importing) {
      sendJson(res, 409, { ok: false, error: '已有图包正在导入中，请稍候' })
      return
    }

    importing = true
    const packName = decodeHeaderPackName(req, url)
    const tmpZip = path.join(
      os.tmpdir(),
      `pokedex-pack-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.zip`,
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
      const writeStream = fs.createWriteStream(tmpZip)
      await pipeline(req, writeStream)

      const result = await importMediaPackFromZip(tmpZip, resolvedImportedDir, {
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
      importing = false
      await fsp.rm(tmpZip, { force: true }).catch(() => {})
    }
  }

  async function handleStatic(req, res, pathname) {
    const headOnly = req.method === 'HEAD'
    if (req.method !== 'GET' && !headOnly) {
      sendJson(res, 405, { error: '不支持的请求方法' }, headOnly)
      return
    }

    let decodedPath
    try {
      decodedPath = decodeURIComponent(pathname)
    } catch {
      sendJson(res, 400, { error: '非法的请求路径编码' }, headOnly)
      return
    }

    if (decodedPath.includes('\0')) {
      sendJson(res, 400, { error: '非法的请求路径' }, headOnly)
      return
    }

    const relativePath = decodedPath.replace(/^[/\\]+/, '')
    const candidate = path.resolve(resolvedDistDir, relativePath || 'index.html')

    if (candidate !== resolvedDistDir && !isSafeChild(resolvedDistDir, candidate)) {
      sendJson(res, 403, { error: '禁止访问该路径' }, headOnly)
      return
    }

    let targetFile = null
    try {
      const stat = await fsp.stat(candidate)
      if (stat.isFile()) {
        const realDist = await fsp.realpath(resolvedDistDir)
        const realTarget = await fsp.realpath(candidate)
        if (!isSafeChild(realDist, realTarget)) {
          sendJson(res, 403, { error: '禁止访问该路径' }, headOnly)
          return
        }
        targetFile = realTarget
      } else if (stat.isDirectory()) {
        const nestedIndex = path.join(candidate, 'index.html')
        if (isSafeChild(resolvedDistDir, nestedIndex) && fs.existsSync(nestedIndex)) {
          targetFile = nestedIndex
        }
      }
    } catch {
      targetFile = null
    }

    if (targetFile) {
      try {
        const stat = await fsp.stat(targetFile)
        const contentType = detectStaticContentType(targetFile)
        const isHtml = path.extname(targetFile).toLowerCase() === '.html'
        const isHashedAsset = relativePath.startsWith('assets/') || relativePath.startsWith('assets\\')
        const isDataJson =
          (relativePath.startsWith('data/') || relativePath.startsWith('data\\')) &&
          path.extname(targetFile).toLowerCase() === '.json'

        res.statusCode = 200
        res.setHeader('Content-Type', contentType)
        res.setHeader('Content-Length', String(stat.size))
        res.setHeader(
          'Cache-Control',
          isHtml || isDataJson
            ? 'no-cache'
            : isHashedAsset
              ? 'public, max-age=31536000, immutable'
              : 'public, max-age=3600',
        )
        if (headOnly) {
          res.end()
          return
        }
        const stream = fs.createReadStream(targetFile)
        stream.on('error', () => {
          if (!res.headersSent) {
            sendJson(res, 500, { error: '读取静态资源失败' })
          } else {
            res.destroy()
          }
        })
        stream.pipe(res)
        return
      } catch {
        sendJson(res, 500, { error: '读取静态资源失败' }, headOnly)
        return
      }
    }

    // 带明确扩展名的静态资源或 /data/ 下文件缺失时直接返回 404，避免误返回 HTML
    const hasExtension = path.extname(decodedPath).length > 0
    if (decodedPath.startsWith('/data/') || hasExtension) {
      sendJson(res, 404, { error: '静态资源不存在' }, headOnly)
      return
    }

    // SPA history fallback（如 /pokemon/0025、/compare）
    try {
      const htmlBuf = await fsp.readFile(indexHtmlPath)
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.setHeader('Cache-Control', 'no-cache')
      res.setHeader('Content-Length', String(htmlBuf.length))
      res.end(headOnly ? undefined : htmlBuf)
    } catch {
      sendJson(res, 500, { error: '未找到前端构建产物 dist/index.html' }, headOnly)
    }
  }

  async function handleRequest(req, res) {
    const rawUrl = req.url ?? '/'
    let url
    try {
      url = new URL(rawUrl, 'http://127.0.0.1')
    } catch {
      sendJson(res, 400, { error: '无效的请求 URL' }, req.method === 'HEAD')
      return
    }

    const pathname = url.pathname
    const headOnly = req.method === 'HEAD'

    if (pathname === '/api/cache/stats' && (req.method === 'GET' || headOnly)) {
      try {
        const stats = await computeCacheStats(resolvedCacheDir)
        sendJson(res, 200, stats, headOnly)
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : '无法读取缓存统计' }, headOnly)
      }
      return
    }

    if (pathname === '/api/cache' && req.method === 'DELETE') {
      try {
        cacheEpoch += 1
        const result = await clearCacheDir(resolvedCacheDir)
        sendJson(res, 200, result)
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : '清空缓存失败' })
      }
      return
    }

    if (pathname === '/api/media-pack/stats' && (req.method === 'GET' || headOnly)) {
      try {
        const stats = await computeImportedPackStats(resolvedImportedDir)
        sendJson(res, 200, stats, headOnly)
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : '无法读取离线图包统计' }, headOnly)
      }
      return
    }

    if (pathname === '/api/media-pack/progress' && (req.method === 'GET' || headOnly)) {
      sendJson(res, 200, { ...importProgress, packEpoch }, headOnly)
      return
    }

    if (pathname === '/api/media-pack/import' && req.method === 'POST') {
      await handleMediaPackImport(req, res, url)
      return
    }

    if (pathname === '/api/media-pack' && req.method === 'DELETE') {
      if (importing) {
        sendJson(res, 409, { error: '图包正在导入中，请等待导入完成后再移除' })
        return
      }
      try {
        packEpoch += 1
        const result = await clearImportedPack(resolvedImportedDir)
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
        manifestPaths: [battleManifestPath, itemManifestPath, locationManifestPath],
        importedDir: resolvedImportedDir,
        cacheDir: resolvedCacheDir,
        inFlight,
        getCacheEpoch: () => cacheEpoch,
        serveBufferWithRange,
        sendJson,
      })
      return
    }

    if (pathname.startsWith('/api/media/')) {
      const mediaMatch = pathname.match(/^\/api\/media\/([^/]+)\/([^/]+)\/([^/]+)$/)
      if (!mediaMatch) {
        sendJson(res, 400, { error: '非法的媒体请求路径' }, headOnly)
        return
      }
      if (req.method !== 'GET' && !headOnly) {
        sendJson(res, 405, { error: '不支持的请求方法' }, headOnly)
        return
      }

      const [, rawKind, rawId, rawVariant] = mediaMatch
      const table = rawKind === 'image' ? IMAGE_VARIANTS : rawKind === 'audio' ? AUDIO_VARIANTS : null
      if (!table || !Object.prototype.hasOwnProperty.call(table, rawVariant)) {
        sendJson(res, 400, { error: '不支持的媒体类型或变体' }, headOnly)
        return
      }

      if (!/^\d{1,5}$/.test(rawId)) {
        sendJson(res, 400, { error: '非法的宝可梦编号' }, headOnly)
        return
      }
      const numericId = String(Number.parseInt(rawId, 10))
      if (numericId === '0' || Number(numericId) > 100000) {
        sendJson(res, 400, { error: '编号超出有效范围' }, headOnly)
        return
      }

      const rawSlug = url.searchParams.get('slug')?.trim().toLowerCase() ?? ''
      const slug = /^[a-z0-9-]{1,48}$/.test(rawSlug) ? rawSlug : undefined
      const spec = table[rawVariant]
      const variantDir = path.join(resolvedCacheDir, rawKind, rawVariant)
      if (!isSafeChild(resolvedCacheDir, variantDir)) {
        sendJson(res, 400, { error: '非法路径' }, headOnly)
        return
      }

      try {
        // 第 1 级：已导入的离线图包（PACK）
        const packed = await findMediaInDir(resolvedImportedDir, rawKind, rawVariant, numericId)
        if (packed) {
          const buf = await fsp.readFile(packed)
          serveBufferWithRange(req, res, buf, detectMediaContentType(packed, spec.contentType), 'PACK')
          return
        }

        // 第 2 级：本地在线缓存（HIT）
        const existing = await findMediaInDir(resolvedCacheDir, rawKind, rawVariant, numericId)
        if (existing) {
          const buf = await fsp.readFile(existing)
          serveBufferWithRange(req, res, buf, detectMediaContentType(existing, spec.contentType), 'HIT')
          return
        }

        // 第 3 级：按需拉取上游并写入在线缓存（MISS）
        const flightKey = `${rawKind}:${numericId}:${rawVariant}:${slug ?? ''}`
        let task = inFlight.get(flightKey)
        if (!task) {
          task = fetchAndCacheMedia(rawKind, numericId, slug, spec, variantDir).finally(() => {
            inFlight.delete(flightKey)
          })
          inFlight.set(flightKey, task)
        }

        const fetched = await task
        if (!fetched) {
          sendJson(
            res,
            404,
            { error: '所有上游媒体源均未命中', kind: rawKind, id: numericId, variant: rawVariant },
            headOnly,
          )
          return
        }

        serveBufferWithRange(req, res, fetched.buf, fetched.contentType, 'MISS')
      } catch (err) {
        sendJson(res, 502, { error: err instanceof Error ? err.message : '媒体代理异常' }, headOnly)
      }
      return
    }

    if (pathname.startsWith('/api/')) {
      sendJson(res, 404, { error: '接口不存在' }, headOnly)
      return
    }

    const rawPathname = rawUrl.split('?')[0].split('#')[0] || '/'
    await handleStatic(req, res, rawPathname)
  }

  const server = http.createServer((req, res) => {
    void handleRequest(req, res).catch((err) => {
      if (!res.headersSent) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : '服务内部错误' }, req.method === 'HEAD')
      } else {
        res.destroy()
      }
    })
  })

  await new Promise((resolve, reject) => {
    const onError = (err) => reject(err)
    server.once('error', onError)
    server.listen(port, host, () => {
      server.off('error', onError)
      resolve()
    })
  })

  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('未能获取本地服务监听端口')
  }

  const actualPort = address.port
  const origin = `http://${host}:${actualPort}`

  const close = async () => {
    if (!server.listening) return
    await new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()))
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections()
      }
    })
  }

  return {
    server,
    host,
    port: actualPort,
    origin,
    url: origin,
    distDir: resolvedDistDir,
    cacheDir: resolvedCacheDir,
    importedDir: resolvedImportedDir,
    close,
  }
}
