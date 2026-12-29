import crypto from 'node:crypto'
import fsp from 'node:fs/promises'
import path from 'node:path'
import {
  ASSET_IMAGE_CATEGORIES,
  detectImageMagicExt,
  detectMediaContentType,
  isAcceptableUpstreamContentType,
} from './mediaRegistry.mjs'

export const ASSET_MEDIA_PATH_RE = /^\/api\/media\/(trainer|badge|item|location-map|location-scene)\/([a-z0-9][a-z0-9-]{0,63})$/
export const ASSET_MEDIA_MAX_BYTES = 5 * 1024 * 1024
const ASSET_FETCH_TIMEOUT_MS = 12000
const ASSET_MIN_BYTES = 32
const ASSET_IMAGE_EXTS = Object.freeze(['png', 'webp', 'gif', 'jpg', 'jpeg'])
const DEFAULT_ALLOWED_HOST = 'media.52poke.com'
const HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/
const ALLOWED_CATEGORIES = new Set(ASSET_IMAGE_CATEGORIES)

/**
 * @typedef {{ urls: string[], ext?: string }} AssetManifestEntry
 * @typedef {{
 *   mtimeMs: number,
 *   size: number,
 *   allowedHosts: Set<string>,
 * } & Record<string, Record<string, AssetManifestEntry>>} CachedManifest
 */

/** @type {Map<string, CachedManifest>} */
const manifestCache = new Map()
/** @type {Map<string, Promise<{ buf: Buffer, contentType: string } | null>>} */
const fallbackInFlight = new Map()

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isSafeChild(base, target) {
  const resolvedBase = path.resolve(base)
  const resolvedTarget = path.resolve(target)
  return resolvedTarget.startsWith(resolvedBase + path.sep)
}

function defaultSendJson(res, status, payload, headOnly = false) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8')
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Length', String(body.length))
  res.end(headOnly ? undefined : body)
}

/**
 * 判断请求路径是否归属训练家立绘、徽章、道具图标或地区地图/场景媒体路由命名空间。
 * 只要落在受控资产前缀下即由此模块接管，畸形路径统一返回 400。
 */
export function isAssetMediaPath(pathname) {
  if (typeof pathname !== 'string') return false
  for (const category of ASSET_IMAGE_CATEGORIES) {
    const prefix = `/api/media/${category}`
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      return true
    }
  }
  return false
}

function normalizeCategoryMap(rawMap) {
  /** @type {Record<string, AssetManifestEntry>} */
  const clean = Object.create(null)
  if (!isPlainObject(rawMap)) return clean

  for (const [slug, entry] of Object.entries(rawMap)) {
    if (!SLUG_RE.test(slug) || !isPlainObject(entry)) continue
    if (!Array.isArray(entry.urls)) continue
    const urls = entry.urls.filter((u) => typeof u === 'string' && u.length > 0 && u.length <= 1024)
    if (urls.length === 0) continue
    clean[slug] = {
      urls,
      ext: typeof entry.ext === 'string' ? entry.ext.toLowerCase() : undefined,
    }
  }

  return clean
}

function buildEmptyManifest(mtimeMs = -1, size = -1) {
  /** @type {CachedManifest} */
  const empty = {
    mtimeMs,
    size,
    allowedHosts: new Set([DEFAULT_ALLOWED_HOST]),
  }
  for (const category of ASSET_IMAGE_CATEGORIES) {
    empty[category] = Object.create(null)
  }
  return empty
}

async function loadManifest(manifestPath) {
  const resolved = path.resolve(manifestPath)
  let stat
  try {
    stat = await fsp.stat(resolved)
    if (!stat.isFile()) return buildEmptyManifest()
  } catch {
    manifestCache.delete(resolved)
    return buildEmptyManifest()
  }

  const cached = manifestCache.get(resolved)
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    return cached
  }

  try {
    const rawText = await fsp.readFile(resolved, 'utf8')
    const parsed = JSON.parse(rawText)
    if (!isPlainObject(parsed)) {
      const empty = buildEmptyManifest(stat.mtimeMs, stat.size)
      manifestCache.set(resolved, empty)
      return empty
    }

    const allowedHosts = new Set([DEFAULT_ALLOWED_HOST])
    if (Array.isArray(parsed.allowedHosts)) {
      for (const host of parsed.allowedHosts) {
        if (typeof host !== 'string') continue
        const normalized = host.trim().toLowerCase()
        if (HOSTNAME_RE.test(normalized)) {
          allowedHosts.add(normalized)
        }
      }
    }

    /** @type {CachedManifest} */
    const next = {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      allowedHosts,
    }
    for (const category of ASSET_IMAGE_CATEGORIES) {
      next[category] = normalizeCategoryMap(parsed[category])
    }
    manifestCache.set(resolved, next)
    return next
  } catch {
    return buildEmptyManifest(stat.mtimeMs, stat.size)
  }
}

function collectManifestPaths(manifestPath, manifestPaths, itemManifestPath) {
  const rawList = []
  if (typeof manifestPath === 'string' && manifestPath.trim()) {
    rawList.push(manifestPath)
  } else if (Array.isArray(manifestPath)) {
    rawList.push(...manifestPath)
  }
  if (Array.isArray(manifestPaths)) {
    rawList.push(...manifestPaths)
  }
  if (typeof itemManifestPath === 'string' && itemManifestPath.trim()) {
    rawList.push(itemManifestPath)
  }

  const deduped = []
  const seen = new Set()
  for (const item of rawList) {
    if (typeof item !== 'string' || !item.trim()) continue
    const resolved = path.resolve(item)
    if (seen.has(resolved)) continue
    seen.add(resolved)
    deduped.push(resolved)
  }
  return deduped
}

async function resolveAssetManifestEntry(paths, category, slug) {
  /** @type {{ entry: AssetManifestEntry, allowedHosts: Set<string> } | null} */
  let matched = null
  for (const filePath of paths) {
    const manifest = await loadManifest(filePath)
    const entry = manifest[category]?.[slug]
    if (entry) {
      matched = { entry, allowedHosts: manifest.allowedHosts }
    }
  }
  return matched
}

function parseAllowedUpstreamUrl(rawUrl, allowedHosts) {
  let parsed
  try {
    parsed = new URL(rawUrl)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:') return null
  if (parsed.username || parsed.password) return null
  const host = parsed.hostname.toLowerCase()
  if (host !== DEFAULT_ALLOWED_HOST && !allowedHosts.has(host)) return null
  return parsed
}

function getUpstreamHeaders(parsedUrl) {
  const host = parsedUrl.hostname.toLowerCase()
  /** @type {Record<string, string>} */
  const headers = {
    'User-Agent': 'Mozilla/5.0 (compatible; PokedexDesktop/1.0)',
    Accept: 'image/webp,image/png,image/*,*/*;q=0.8',
  }
  if (host === DEFAULT_ALLOWED_HOST || host.endsWith('.52poke.com')) {
    headers.Referer = 'https://wiki.52poke.com/'
  }
  return headers
}

async function readResponseBufferWithLimit(response, maxBytes) {
  const contentLengthHeader = response.headers.get('content-length')
  if (contentLengthHeader) {
    const declaredLength = Number.parseInt(contentLengthHeader, 10)
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      await response.body?.cancel?.().catch(() => {})
      return null
    }
  }

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader()
    /** @type {Uint8Array[]} */
    const chunks = []
    let total = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value || value.byteLength === 0) continue
        total += value.byteLength
        if (total > maxBytes) {
          await reader.cancel().catch(() => {})
          return null
        }
        chunks.push(value)
      }
    } finally {
      reader.releaseLock?.()
    }
    return Buffer.concat(chunks, total)
  }

  const arrayBuf = await response.arrayBuffer()
  if (arrayBuf.byteLength > maxBytes) return null
  return Buffer.from(arrayBuf)
}

async function findAssetInDir(rootDir, category, slug) {
  const categoryDir = path.join(rootDir, 'image', category)
  if (!isSafeChild(rootDir, categoryDir)) return null

  for (const ext of ASSET_IMAGE_EXTS) {
    const candidate = path.join(categoryDir, `${slug}.${ext}`)
    if (!isSafeChild(rootDir, candidate)) return null
    try {
      const stat = await fsp.stat(candidate)
      if (stat.isFile() && stat.size >= ASSET_MIN_BYTES) {
        return candidate
      }
    } catch {
      // 尝试下一个扩展名
    }
  }

  return null
}

async function fetchAndCacheAsset(category, slug, entry, allowedHosts, cacheDir, getCacheEpoch) {
  const startedEpoch = getCacheEpoch()
  const categoryDir = path.join(cacheDir, 'image', category)
  if (!isSafeChild(cacheDir, categoryDir)) return null

  for (const rawUrl of entry.urls) {
    const parsedUrl = parseAllowedUpstreamUrl(rawUrl, allowedHosts)
    if (!parsedUrl) continue

    let tmpPath = null
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), ASSET_FETCH_TIMEOUT_MS)

    try {
      const response = await fetch(parsedUrl.toString(), {
        signal: controller.signal,
        headers: getUpstreamHeaders(parsedUrl),
      })

      if (!response.ok) {
        await response.body?.cancel?.().catch(() => {})
        continue
      }

      const headerType = response.headers.get('content-type') ?? ''
      if (!isAcceptableUpstreamContentType('image', headerType)) {
        await response.body?.cancel?.().catch(() => {})
        continue
      }

      const buf = await readResponseBufferWithLimit(response, ASSET_MEDIA_MAX_BYTES)
      if (!buf || buf.length < ASSET_MIN_BYTES) continue

      const realExt = detectImageMagicExt(buf)
      if (!realExt) continue

      const finalPath = path.join(categoryDir, `${slug}.${realExt}`)
      if (!isSafeChild(cacheDir, finalPath)) return null

      const contentType = detectMediaContentType(finalPath, 'image/webp')

      if (getCacheEpoch() === startedEpoch) {
        await fsp.mkdir(categoryDir, { recursive: true })
        const nonce = crypto.randomBytes(4).toString('hex')
        tmpPath = `${finalPath}.${process.pid}.${Date.now()}.${nonce}.tmp`
        await fsp.writeFile(tmpPath, buf)
        if (getCacheEpoch() === startedEpoch) {
          await fsp.rename(tmpPath, finalPath)
          tmpPath = null
        }
      }

      return { buf, contentType }
    } catch {
      // 尝试下一个上游地址
    } finally {
      clearTimeout(timer)
      if (tmpPath) {
        await fsp.rm(tmpPath, { force: true }).catch(() => {})
      }
    }
  }

  return null
}

/**
 * 处理 /api/media/(trainer|badge|item|location-map|location-scene)/:slug 的 3 级查询、并发去重与原子缓存落盘。
 * 严格依赖服务端本地 manifest 查表（支持单份 manifestPath 或多份 manifestPaths/itemManifestPath），绝不开放任意 URL 代理。
 */
export async function handleAssetMediaRequest({
  req,
  res,
  pathname,
  manifestPath,
  manifestPaths,
  itemManifestPath,
  importedDir,
  cacheDir,
  inFlight,
  getCacheEpoch = () => 0,
  serveBufferWithRange,
  sendJson = defaultSendJson,
}) {
  const headOnly = req.method === 'HEAD'
  if (req.method !== 'GET' && !headOnly) {
    sendJson(res, 405, { error: '不支持的请求方法' }, headOnly)
    return
  }

  if (typeof pathname !== 'string' || pathname.includes('\0')) {
    sendJson(res, 400, { error: '非法的静态资源请求路径' }, headOnly)
    return
  }

  const match = pathname.match(ASSET_MEDIA_PATH_RE)
  if (!match) {
    sendJson(res, 400, { error: '非法的静态资源请求路径' }, headOnly)
    return
  }

  const [, category, slug] = match
  if (!ALLOWED_CATEGORIES.has(category)) {
    sendJson(res, 400, { error: '不支持的资源分类' }, headOnly)
    return
  }

  const resolvedImportedDir = path.resolve(importedDir)
  const resolvedCacheDir = path.resolve(cacheDir)

  try {
    // 第 1 级：离线图包（image/trainer、image/badge、image/item、image/location-map、image/location-scene）
    const packed = await findAssetInDir(resolvedImportedDir, category, slug)
    if (packed) {
      const buf = await fsp.readFile(packed)
      serveBufferWithRange(req, res, buf, detectMediaContentType(packed, 'image/webp'), 'PACK')
      return
    }

    // 第 2 级：本地在线缓存
    const existing = await findAssetInDir(resolvedCacheDir, category, slug)
    if (existing) {
      const buf = await fsp.readFile(existing)
      serveBufferWithRange(req, res, buf, detectMediaContentType(existing, 'image/webp'), 'HIT')
      return
    }

    // 第 3 级：查受控 manifest（支持单份或多份合并）后按需拉取并缓存
    const resolvedManifestPaths = collectManifestPaths(manifestPath, manifestPaths, itemManifestPath)
    const matched = await resolveAssetManifestEntry(resolvedManifestPaths, category, slug)
    if (!matched) {
      sendJson(res, 404, { error: '未找到对应的资源记录', category, slug }, headOnly)
      return
    }

    const flights = inFlight ?? fallbackInFlight
    const flightKey = `asset:${category}:${slug}`
    let task = flights.get(flightKey)
    if (!task) {
      task = fetchAndCacheAsset(
        category,
        slug,
        matched.entry,
        matched.allowedHosts,
        resolvedCacheDir,
        getCacheEpoch,
      ).finally(() => {
        flights.delete(flightKey)
      })
      flights.set(flightKey, task)
    }

    const fetched = await task
    if (!fetched) {
      sendJson(res, 404, { error: '所有上游资源源均未命中', category, slug }, headOnly)
      return
    }

    serveBufferWithRange(req, res, fetched.buf, fetched.contentType, 'MISS')
  } catch (err) {
    sendJson(res, 502, { error: err instanceof Error ? err.message : '静态资源代理异常' }, headOnly)
  }
}
