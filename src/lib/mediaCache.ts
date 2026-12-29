import type {
  CacheStats,
  MediaKind,
  MediaPackImportProgress,
  MediaPackImportResult,
  MediaPackStats,
  MediaVariant,
} from '../types/pokemon.ts'
import {
  cancelAndroidMediaPackImport as nativeCancelAndroidMediaPackImport,
  clearAndroidCache,
  clearAndroidMediaPack,
  getAndroidCacheStats,
  getAndroidMediaPackImportStatus as nativeGetAndroidMediaPackImportStatus,
  getAndroidMediaPackStats,
  pickAndroidMediaPack,
  startAndroidMediaPackImport as nativeStartAndroidMediaPackImport,
  type AndroidPickMediaPackResult,
} from './androidNative.ts'
import { isAndroidApp } from './platform.ts'
import {
  clearBrowserImportedPack,
  getBrowserImportedPackStats,
  hasBrowserImportedPackSync,
  importMediaPackToBrowserCache,
  resolveBrowserImportedAssetBlobUrl,
  resolveBrowserImportedBlobUrl,
} from './zipBrowserImporter.ts'

const BROWSER_CACHE_NAME = 'pokedex-media-v1'
const FALLBACK_FETCH_TIMEOUT_MS = 10_000
const objectUrlCache = new Map<string, string>()

let mediaPackVersion = 0
const mediaPackListeners = new Set<() => void>()

export function getMediaPackVersion(): number {
  return mediaPackVersion
}

export function subscribeMediaPackVersion(listener: () => void): () => void {
  mediaPackListeners.add(listener)
  return () => mediaPackListeners.delete(listener)
}

function revokeAllObjectUrls(): void {
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    for (const url of objectUrlCache.values()) {
      URL.revokeObjectURL(url)
    }
  }
  objectUrlCache.clear()
}

export function notifyMediaPackUpdated(): void {
  revokeAllObjectUrls()
  mediaPackVersion += 1
  for (const listener of mediaPackListeners) listener()
}

export function syncAndroidMediaPackVersion(nextVersion?: number): number {
  revokeAllObjectUrls()
  if (
    typeof nextVersion === 'number' &&
    Number.isFinite(nextVersion) &&
    Math.floor(nextVersion) > mediaPackVersion
  ) {
    mediaPackVersion = Math.floor(nextVersion)
  } else {
    mediaPackVersion += 1
  }
  for (const listener of mediaPackListeners) listener()
  return mediaPackVersion
}

export {
  hasBrowserImportedPackSync,
  resolveBrowserImportedAssetBlobUrl,
  resolveBrowserImportedBlobUrl,
}

const SPRITE_JSDELIVR = 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/pokemon'
const SPRITE_RAW = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon'
const CRIES_JSDELIVR_MAIN = 'https://cdn.jsdelivr.net/gh/PokeAPI/cries@main/cries/pokemon'
const CRIES_JSDELIVR_MASTER = 'https://cdn.jsdelivr.net/gh/PokeAPI/cries@master/cries/pokemon'
const CRIES_RAW_MAIN = 'https://raw.githubusercontent.com/PokeAPI/cries/main/cries/pokemon'
const CRIES_RAW_MASTER = 'https://raw.githubusercontent.com/PokeAPI/cries/master/cries/pokemon'
const LEGACY_CRY_MAX_ID = 649
const inFlightAudioPreloads = new Map<string, Promise<boolean>>()

async function fetchWithTimeout(
  url: string,
  init: RequestInit | undefined,
  timeoutMs = FALLBACK_FETCH_TIMEOUT_MS,
): Promise<Response> {
  if (typeof AbortController === 'undefined') {
    return fetch(url, init)
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

function normalizeNumericId(id: number | string): string {
  const num = Number.parseInt(String(id).replace(/\D+/g, ''), 10)
  return Number.isFinite(num) && num > 0 ? String(num) : '1'
}

export type AssetMediaCategory = 'trainer' | 'badge' | 'item' | 'location-map' | 'location-scene'

const ASSET_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/

export function buildMediaUrl(
  kind: MediaKind,
  id: number | string,
  variant: MediaVariant,
  slug?: string,
  packVersion = 0,
): string {
  const numericId = normalizeNumericId(id)
  const params = new URLSearchParams()
  if (kind === 'audio' && slug) {
    const cleanSlug = slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, '')
    if (cleanSlug) params.set('slug', cleanSlug)
  }
  if (packVersion > 0) {
    params.set('pv', String(packVersion))
  }
  const qs = params.toString()
  return `/api/media/${kind}/${numericId}/${variant}${qs ? `?${qs}` : ''}`
}

/**
 * 构造受控训练家立绘、主题徽章或道具图标代理 URL（仅接受小写字母/数字/连字符 slug，不合法时返回空串）。
 * 当纯静态部署无本地媒体代理时，上层组件通过 img onError 与降级视觉优雅兜底；
 * 预留 packVersion 与 subscribeMediaPackVersion 联动，便于导入离线包后自动热刷新。
 */
export function buildAssetMediaUrl(
  category: AssetMediaCategory,
  slug: string | null | undefined,
  packVersion = 0,
): string {
  const cleanSlug = String(slug ?? '').trim().toLowerCase()
  if (!ASSET_SLUG_RE.test(cleanSlug)) return ''
  const qs = packVersion > 0 ? `?pv=${encodeURIComponent(String(packVersion))}` : ''
  return `/api/media/${category}/${cleanSlug}${qs}`
}

/**
 * 判断当前运行环境是否明确内置本地媒体代理（Electron 桌面端与安卓 Capacitor 端必然有原生代理；
 * 浏览器端无法仅靠同步环境判断是 Vite/反代 还是 纯静态托管，交由图片加载结果触发降级）。
 */
export function hasLocalMediaProxySync(): boolean {
  if (isAndroidApp()) return true
  return typeof window !== 'undefined' && Boolean(window.electronAPI?.isElectron)
}

export function buildUpstreamUrls(
  kind: MediaKind,
  id: number | string,
  variant: MediaVariant,
  slug?: string,
): string[] {
  const numericId = normalizeNumericId(id)
  if (kind === 'audio') {
    if (variant === 'cry-legacy') {
      if (Number(numericId) > LEGACY_CRY_MAX_ID) {
        return []
      }
      return [
        `${CRIES_JSDELIVR_MAIN}/legacy/${numericId}.ogg`,
        `${CRIES_JSDELIVR_MASTER}/legacy/${numericId}.ogg`,
        `${CRIES_RAW_MAIN}/legacy/${numericId}.ogg`,
        `${CRIES_RAW_MASTER}/legacy/${numericId}.ogg`,
      ]
    }
    const list = [
      `${CRIES_JSDELIVR_MAIN}/latest/${numericId}.ogg`,
      `${CRIES_JSDELIVR_MASTER}/latest/${numericId}.ogg`,
      `${CRIES_RAW_MAIN}/latest/${numericId}.ogg`,
      `${CRIES_RAW_MASTER}/latest/${numericId}.ogg`,
    ]
    if (slug) {
      const cleanSlug = slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, '')
      if (cleanSlug) list.push(`https://play.pokemonshowdown.com/audio/cries/${cleanSlug}.mp3`)
    }
    return list
  }

  switch (variant) {
    case 'artwork':
      return [`${SPRITE_JSDELIVR}/other/official-artwork/${numericId}.png`, `${SPRITE_RAW}/other/official-artwork/${numericId}.png`]
    case 'artwork-shiny':
      return [`${SPRITE_JSDELIVR}/other/official-artwork/shiny/${numericId}.png`, `${SPRITE_RAW}/other/official-artwork/shiny/${numericId}.png`]
    case 'home':
      return [`${SPRITE_JSDELIVR}/other/home/${numericId}.png`, `${SPRITE_RAW}/other/home/${numericId}.png`]
    case 'home-shiny':
      return [`${SPRITE_JSDELIVR}/other/home/shiny/${numericId}.png`, `${SPRITE_RAW}/other/home/shiny/${numericId}.png`]
    case 'home-female':
      return [`${SPRITE_JSDELIVR}/other/home/female/${numericId}.png`, `${SPRITE_RAW}/other/home/female/${numericId}.png`]
    case 'showdown':
      return [`${SPRITE_JSDELIVR}/other/showdown/${numericId}.gif`, `${SPRITE_RAW}/other/showdown/${numericId}.gif`]
    case 'showdown-shiny':
      return [`${SPRITE_JSDELIVR}/other/showdown/shiny/${numericId}.gif`, `${SPRITE_RAW}/other/showdown/shiny/${numericId}.gif`]
    case 'sprite-gen1':
      return [`${SPRITE_JSDELIVR}/versions/generation-i/red-blue/transparent/${numericId}.png`, `${SPRITE_JSDELIVR}/versions/generation-i/yellow/transparent/${numericId}.png`, `${SPRITE_RAW}/versions/generation-i/red-blue/${numericId}.png`]
    case 'sprite-gen2':
      return [`${SPRITE_JSDELIVR}/versions/generation-ii/crystal/transparent/${numericId}.png`, `${SPRITE_JSDELIVR}/versions/generation-ii/gold/transparent/${numericId}.png`, `${SPRITE_RAW}/versions/generation-ii/crystal/${numericId}.png`]
    case 'sprite-gen3':
      return [`${SPRITE_JSDELIVR}/versions/generation-iii/emerald/${numericId}.png`, `${SPRITE_JSDELIVR}/versions/generation-iii/ruby-sapphire/${numericId}.png`, `${SPRITE_RAW}/versions/generation-iii/emerald/${numericId}.png`]
    case 'sprite-gen4':
      return [`${SPRITE_JSDELIVR}/versions/generation-iv/platinum/${numericId}.png`, `${SPRITE_JSDELIVR}/versions/generation-iv/diamond-pearl/${numericId}.png`, `${SPRITE_RAW}/versions/generation-iv/platinum/${numericId}.png`]
    case 'sprite-gen5':
      return [`${SPRITE_JSDELIVR}/versions/generation-v/black-white/animated/${numericId}.gif`, `${SPRITE_RAW}/versions/generation-v/black-white/animated/${numericId}.gif`, `${SPRITE_JSDELIVR}/versions/generation-v/black-white/${numericId}.png`]
    case 'sprite-gen6':
      return [`${SPRITE_JSDELIVR}/versions/generation-vi/x-y/${numericId}.png`, `${SPRITE_JSDELIVR}/versions/generation-vi/omega-ruby-alpha-sapphire/${numericId}.png`, `${SPRITE_RAW}/versions/generation-vi/x-y/${numericId}.png`, `${SPRITE_RAW}/versions/generation-vi/omega-ruby-alpha-sapphire/${numericId}.png`]
    case 'sprite-gen7':
      return [`${SPRITE_JSDELIVR}/versions/generation-vii/ultra-sun-ultra-moon/${numericId}.gif`, `${SPRITE_JSDELIVR}/versions/generation-vii/icons/${numericId}.png`, `${SPRITE_RAW}/versions/generation-vii/ultra-sun-ultra-moon/${numericId}.gif`, `${SPRITE_RAW}/versions/generation-vii/icons/${numericId}.png`]
    case 'sprite-gen8':
      return [`${SPRITE_JSDELIVR}/versions/generation-viii/sword-shield/${numericId}.webp`, `${SPRITE_JSDELIVR}/versions/generation-viii/brilliant-diamond-shining-pearl/${numericId}.webp`, `${SPRITE_JSDELIVR}/${numericId}.png`, `${SPRITE_RAW}/versions/generation-viii/sword-shield/${numericId}.webp`, `${SPRITE_RAW}/${numericId}.png`]
    default:
      return [`${SPRITE_JSDELIVR}/other/official-artwork/${numericId}.png`]
  }
}

function isMatchingContentType(kind: MediaKind, contentType: string): boolean {
  const lower = contentType.toLowerCase()
  return kind === 'image' ? lower.startsWith('image/') : lower.startsWith('audio/') || lower.includes('ogg') || lower.includes('mpeg')
}

/**
 * 浏览器回退解析：优先读取浏览器离线导入包（pokedex-imported-media-v1），
 * 其次读取浏览器在线缓存（pokedex-media-v1），最后按同源代理 -> 上游 CORS 拉取并转 Blob URL。
 */
export async function resolveMediaFallbackBlobUrl(
  kind: MediaKind,
  id: number | string,
  variant: MediaVariant,
  slug?: string,
): Promise<string | null> {
  // 安卓端全量媒体由原生 PokedexMediaInterceptor 承接（单容器 + 400MB LRU + 原生回源），
  // 严禁走浏览器 Cache Storage 或创建 Blob URL，彻底杜绝内存与 Blob 泄漏。
  if (isAndroidApp()) return null

  const numericId = normalizeNumericId(id)

  // 经典怀旧叫声严格限定 1–5 世代（#1–649），越界直接返回 null 避免命中历史脏缓存
  if (kind === 'audio' && variant === 'cry-legacy' && Number(numericId) > LEGACY_CRY_MAX_ID) {
    return null
  }

  // 第 1 级：纯浏览器离线导入包
  const importedBlobUrl = await resolveBrowserImportedBlobUrl(kind, numericId, variant)
  if (importedBlobUrl) return importedBlobUrl

  const key = `${kind}:${numericId}:${variant}`
  if (objectUrlCache.has(key)) return objectUrlCache.get(key)!

  const hasCaches = typeof window !== 'undefined' && 'caches' in window
  const cache = hasCaches ? await window.caches.open(BROWSER_CACHE_NAME).catch(() => null) : null
  const cacheKeyUrl = `${window.location.origin}/__pokedex_blob__/${kind}/${numericId}/${variant}`

  if (cache) {
    const cached = await cache.match(cacheKeyUrl).catch(() => undefined)
    if (cached) {
      const blob = await cached.blob()
      const objectUrl = URL.createObjectURL(blob)
      objectUrlCache.set(key, objectUrl)
      return objectUrl
    }
  }

  const candidates = [
    buildMediaUrl(kind, numericId, variant, slug, mediaPackVersion),
    ...buildUpstreamUrls(kind, numericId, variant, slug),
  ]
  for (const url of candidates) {
    try {
      const isCrossOrigin = /^https?:\/\//i.test(url)
      const res = await fetchWithTimeout(
        url,
        isCrossOrigin ? { mode: 'cors', credentials: 'omit' } : undefined,
      )
      if (!res.ok) continue
      const contentType = res.headers.get('content-type') ?? ''
      if (!isMatchingContentType(kind, contentType)) continue
      const blob = await res.blob()
      if (blob.size < 32) continue

      if (cache) {
        await cache
          .put(
            cacheKeyUrl,
            new Response(blob, {
              headers: { 'Content-Type': contentType || blob.type },
            }),
          )
          .catch(() => undefined)
      }

      const objectUrl = URL.createObjectURL(blob)
      objectUrlCache.set(key, objectUrl)
      return objectUrl
    } catch {
      // 尝试下一个候选源
    }
  }

  return null
}

/**
 * 静默预拉并缓存指定宝可梦叫声音频，便于小游戏切题秒播。
 * 任何网络/边界失败均安全返回 false，绝不抛异常。
 */
export async function preloadAudioMedia(
  id: number,
  variant: 'cry-latest' | 'cry-legacy',
  slug?: string,
): Promise<boolean> {
  if (!Number.isFinite(id) || id <= 0) return false
  const numericId = normalizeNumericId(id)
  if (variant === 'cry-legacy' && Number(numericId) > LEGACY_CRY_MAX_ID) {
    return false
  }

  const key = `${numericId}:${variant}`
  const existing = inFlightAudioPreloads.get(key)
  if (existing) return existing

  const task = (
    isAndroidApp()
      ? fetchWithTimeout(buildMediaUrl('audio', numericId, variant, slug, mediaPackVersion), {
          method: 'GET',
        })
          .then((res) => {
            const ok = res.ok
            void res.body?.cancel?.().catch(() => undefined)
            return ok
          })
          .catch(() => false)
      : resolveMediaFallbackBlobUrl('audio', numericId, variant, slug)
          .then((url) => Boolean(url))
          .catch(() => false)
  ).finally(() => {
    inFlightAudioPreloads.delete(key)
  })

  inFlightAudioPreloads.set(key, task)
  return task
}

async function getBrowserCacheStats(): Promise<CacheStats> {
  if (typeof window === 'undefined' || !('caches' in window)) {
    return { fileCount: 0, totalBytes: 0, cacheDir: '浏览器 Cache Storage（不可用）', source: 'empty' }
  }
  try {
    const cache = await window.caches.open(BROWSER_CACHE_NAME)
    const keys = await cache.keys()
    let totalBytes = 0
    for (const req of keys) {
      const res = await cache.match(req)
      if (res) {
        const blob = await res.blob()
        totalBytes += blob.size
      }
    }
    return {
      fileCount: keys.length,
      totalBytes,
      cacheDir: `浏览器 Cache Storage (${BROWSER_CACHE_NAME})`,
      source: 'browser',
    }
  } catch {
    return { fileCount: 0, totalBytes: 0, cacheDir: '浏览器缓存', source: 'empty' }
  }
}

export async function getCacheStats(): Promise<CacheStats> {
  if (isAndroidApp()) {
    return getAndroidCacheStats()
  }

  if (typeof window !== 'undefined' && window.electronAPI?.getCacheStats) {
    try {
      const stats = await window.electronAPI.getCacheStats()
      return { ...stats, source: 'proxy' }
    } catch {
      // 继续尝试 HTTP 代理
    }
  }

  try {
    const res = await fetch('/api/cache/stats', { headers: { Accept: 'application/json' } })
    if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) {
      const stats = (await res.json()) as CacheStats
      return { ...stats, source: 'proxy' }
    }
  } catch {
    // 无本地代理时回退浏览器缓存统计
  }

  return getBrowserCacheStats()
}

export async function clearLocalCache(): Promise<CacheStats> {
  if (isAndroidApp()) {
    revokeAllObjectUrls()
    const res = await clearAndroidCache()
    return {
      fileCount: res.fileCount ?? 0,
      totalBytes: res.totalBytes ?? 0,
      cacheDir: res.cacheDir ?? 'media-cache',
      maxBytes: res.maxBytes,
      source: 'proxy',
    }
  }

  revokeAllObjectUrls()

  if (typeof window !== 'undefined' && 'caches' in window) {
    await window.caches.delete(BROWSER_CACHE_NAME).catch(() => undefined)
  }

  if (typeof window !== 'undefined' && window.electronAPI?.clearCache) {
    try {
      const res = await window.electronAPI.clearCache()
      return {
        fileCount: res.fileCount ?? 0,
        totalBytes: res.totalBytes ?? 0,
        cacheDir: res.cacheDir ?? '.cache/media',
        source: 'proxy',
      }
    } catch {
      // 继续尝试 HTTP DELETE
    }
  }

  try {
    const res = await fetch('/api/cache', { method: 'DELETE', headers: { Accept: 'application/json' } })
    if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) {
      const data = (await res.json()) as CacheStats
      return {
        fileCount: data.fileCount ?? 0,
        totalBytes: data.totalBytes ?? 0,
        cacheDir: data.cacheDir ?? '.cache/media',
        source: 'proxy',
      }
    }
  } catch {
    // 忽略无代理环境
  }

  return { fileCount: 0, totalBytes: 0, cacheDir: '本地缓存', source: 'browser' }
}

export async function getMediaPackStats(): Promise<MediaPackStats> {
  if (isAndroidApp()) {
    const stats = await getAndroidMediaPackStats()
    if (
      typeof stats.packVersion === 'number' &&
      Number.isFinite(stats.packVersion) &&
      Math.floor(stats.packVersion) > mediaPackVersion
    ) {
      mediaPackVersion = Math.floor(stats.packVersion)
    }
    return { ...stats, source: 'proxy' }
  }

  if (typeof window !== 'undefined' && window.electronAPI?.getMediaPackStats) {
    try {
      const stats = await window.electronAPI.getMediaPackStats()
      return { ...stats, source: 'proxy' }
    } catch {
      // 继续尝试 HTTP 代理
    }
  }

  try {
    const res = await fetch('/api/media-pack/stats', { headers: { Accept: 'application/json' } })
    if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) {
      const stats = (await res.json()) as MediaPackStats
      return { ...stats, source: 'proxy' }
    }
  } catch {
    // 无代理时回退浏览器离线包
  }

  return getBrowserImportedPackStats()
}

export async function pickMediaPackViaAndroid(): Promise<AndroidPickMediaPackResult> {
  return pickAndroidMediaPack()
}

export async function startAndroidMediaPackImport(
  uri: string,
  packName?: string,
): Promise<{ started: boolean; taskId: string }> {
  return nativeStartAndroidMediaPackImport(uri, packName)
}

export async function cancelAndroidMediaPackImport(): Promise<{ canceled: boolean }> {
  return nativeCancelAndroidMediaPackImport()
}

export async function getAndroidMediaPackImportStatus(): Promise<
  MediaPackImportProgress & {
    taskId: string | null
    packVersion: number
    result?: MediaPackImportResult
  }
> {
  return nativeGetAndroidMediaPackImportStatus()
}

export async function importMediaPackViaElectron(options?: {
  onProgress?: (progress: MediaPackImportProgress) => void
}): Promise<MediaPackImportResult> {
  if (!window.electronAPI?.pickAndImportMediaPack) {
    throw new Error('当前环境不支持桌面原生图包导入')
  }
  const unsubscribe = window.electronAPI.onMediaPackProgress?.((progress) => {
    options?.onProgress?.(progress)
  })
  try {
    const result = await window.electronAPI.pickAndImportMediaPack()
    if (!result.canceled && result.ok) {
      notifyMediaPackUpdated()
    }
    return result
  } finally {
    unsubscribe?.()
  }
}

export async function importMediaPackFromBrowserFile(
  file: File,
  options?: { onProgress?: (progress: MediaPackImportProgress) => void },
): Promise<MediaPackImportResult> {
  if (isAndroidApp()) {
    throw new Error('安卓端请通过系统文件选择器导入单容器离线图包')
  }

  // 探测本地磁盘代理（Vite / Electron 内置服务）
  let hasProxy = false
  try {
    const probe = await fetch('/api/media-pack/stats', { headers: { Accept: 'application/json' } })
    hasProxy = probe.ok && (probe.headers.get('content-type') ?? '').includes('json')
  } catch {
    hasProxy = false
  }

  if (!hasProxy) {
    const result = await importMediaPackToBrowserCache(file, options)
    if (result.ok) notifyMediaPackUpdated()
    return result
  }

  options?.onProgress?.({
    importing: true,
    phase: 'uploading',
    processed: 0,
    total: 0,
    imported: 0,
    skipped: 0,
    bytesWritten: 0,
    currentFile: file.name,
  })

  let polling = true
  const poll = async () => {
    while (polling) {
      try {
        const res = await fetch('/api/media-pack/progress', { headers: { Accept: 'application/json' } })
        if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) {
          const data = (await res.json()) as MediaPackImportProgress
          if (polling && data.phase !== 'idle') {
            options?.onProgress?.(data)
          }
        }
      } catch {
        // 忽略单次轮询波动
      }
      await new Promise((resolve) => setTimeout(resolve, 180))
    }
  }
  const pollPromise = poll()

  try {
    const res = await fetch('/api/media-pack/import', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/zip',
        'X-Pack-Name': encodeURIComponent(file.name),
      },
      body: file,
    })

    const isJson = (res.headers.get('content-type') ?? '').includes('json')
    const data = isJson ? ((await res.json()) as MediaPackImportResult) : null
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || `导入离线图包失败（HTTP ${res.status}）`)
    }

    notifyMediaPackUpdated()
    return {
      ...data,
      stats: data.stats ? { ...data.stats, source: 'proxy' } : undefined,
    }
  } finally {
    polling = false
    await pollPromise.catch(() => {})
  }
}

export async function clearMediaPack(): Promise<MediaPackStats> {
  if (isAndroidApp()) {
    const res = await clearAndroidMediaPack()
    syncAndroidMediaPackVersion(res.packVersion)
    return { ...res, source: 'proxy' }
  }

  if (typeof window !== 'undefined' && window.electronAPI?.clearMediaPack) {
    try {
      const res = await window.electronAPI.clearMediaPack()
      await clearBrowserImportedPack().catch(() => undefined)
      notifyMediaPackUpdated()
      return { ...res, source: 'proxy' }
    } catch {
      // 继续尝试 HTTP DELETE
    }
  }

  try {
    const res = await fetch('/api/media-pack', { method: 'DELETE', headers: { Accept: 'application/json' } })
    if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) {
      const data = (await res.json()) as MediaPackStats
      await clearBrowserImportedPack().catch(() => undefined)
      notifyMediaPackUpdated()
      return { ...data, source: 'proxy' }
    }
  } catch {
    // 无代理时仅清理浏览器端导入包
  }

  const cleared = await clearBrowserImportedPack()
  notifyMediaPackUpdated()
  return cleared
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / Math.pow(1024, idx)
  return `${idx === 0 ? value.toFixed(0) : value.toFixed(value >= 10 ? 1 : 2)} ${units[idx]}`
}
