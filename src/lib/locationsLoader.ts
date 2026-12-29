import type {
  LocationCategory,
  LocationIndexItem,
  LocationsIndexDataset,
  RegionId,
  RegionLocationsDetailDataset,
} from '../types/location.ts'
import { normalizeLocationQueryText } from './locationResolver.ts'

export const LOCATION_CATEGORY_LABELS: Record<LocationCategory, string> = {
  town: '城镇',
  route: '道路',
  water: '水路',
  dungeon: '洞窟与森林',
  facility: '设施',
  wild_area: '旷野区域',
  other: '其他地点',
}

export interface LocationsDerivedIndex {
  byId: Map<string, LocationIndexItem>
  byRegion: Map<RegionId, LocationIndexItem[]>
  byCanvas: Map<string, LocationIndexItem[]>
}

const MAX_REGION_LRU = 4

let indexCache: LocationsIndexDataset | null = null
let indexPromise: Promise<LocationsIndexDataset> | null = null

const regionCacheLru = new Map<RegionId, RegionLocationsDetailDataset>()
const regionPromises = new Map<RegionId, Promise<RegionLocationsDetailDataset>>()
const derivedCache = new WeakMap<LocationsIndexDataset, LocationsDerivedIndex>()

function touchRegionLru(regionId: RegionId, data: RegionLocationsDetailDataset): void {
  if (regionCacheLru.has(regionId)) {
    regionCacheLru.delete(regionId)
  }
  regionCacheLru.set(regionId, data)
  while (regionCacheLru.size > MAX_REGION_LRU) {
    const oldestKey = regionCacheLru.keys().next().value
    if (oldestKey === undefined) break
    regionCacheLru.delete(oldestKey)
  }
}

async function fetchLocationJson<T>(url: string, label: string): Promise<T> {
  const res = await fetch(url, { headers: { Accept: 'application/json' } })
  const contentType = res.headers.get('content-type') ?? ''
  if (!res.ok) {
    throw new Error(`${label}暂未就绪（HTTP ${res.status}），请确认离线地点数据已生成。`)
  }
  if (!contentType.includes('json')) {
    throw new Error(`${label}返回了非 JSON 内容，请确认离线地点数据文件完整。`)
  }
  return (await res.json()) as T
}

export function getCachedLocationsIndex(): LocationsIndexDataset | null {
  return indexCache
}

/**
 * 懒加载全局地点索引（单例 Promise 缓存，首屏零自动请求）。
 */
export async function loadLocationsIndex(force = false): Promise<LocationsIndexDataset> {
  if (!force && indexCache) return indexCache
  if (!force && indexPromise) return indexPromise

  indexPromise = fetchLocationJson<LocationsIndexDataset>(
    '/data/locations-index.json',
    '地点索引数据',
  )
    .then((data) => {
      if (!data || !Array.isArray(data.locations) || !data.canvases) {
        throw new Error('地点索引数据格式异常。')
      }
      indexCache = data
      return data
    })
    .catch((err) => {
      indexPromise = null
      throw err
    })

  return indexPromise
}

export function getCachedRegionLocations(
  regionId: RegionId,
): RegionLocationsDetailDataset | null {
  const hit = regionCacheLru.get(regionId) ?? null
  if (hit) {
    touchRegionLru(regionId, hit)
  }
  return hit
}

/**
 * 按地区懒加载地点详情分片（容量 4 个地区的 LRU 缓存）。
 */
export async function loadRegionLocations(
  regionId: RegionId,
  force = false,
): Promise<RegionLocationsDetailDataset> {
  if (!force) {
    const cached = getCachedRegionLocations(regionId)
    if (cached) return cached
    const inflight = regionPromises.get(regionId)
    if (inflight) return inflight
  }

  const promise = fetchLocationJson<RegionLocationsDetailDataset>(
    `/data/locations/region-${regionId}.json`,
    `${regionId} 地区地点详情`,
  )
    .then((data) => {
      if (!data || typeof data.locations !== 'object' || data.locations === null) {
        throw new Error(`${regionId} 地区地点详情格式异常。`)
      }
      touchRegionLru(regionId, data)
      regionPromises.delete(regionId)
      return data
    })
    .catch((err) => {
      regionPromises.delete(regionId)
      throw err
    })

  regionPromises.set(regionId, promise)
  return promise
}

export function getLocationsDerivedIndex(
  dataset: LocationsIndexDataset,
): LocationsDerivedIndex {
  const cached = derivedCache.get(dataset)
  if (cached) return cached

  const byId = new Map<string, LocationIndexItem>()
  const byRegion = new Map<RegionId, LocationIndexItem[]>()
  const byCanvas = new Map<string, LocationIndexItem[]>()

  for (const loc of dataset.locations) {
    byId.set(loc.id, loc)

    let regList = byRegion.get(loc.regionId)
    if (!regList) {
      regList = []
      byRegion.set(loc.regionId, regList)
    }
    regList.push(loc)

    let canvasList = byCanvas.get(loc.mapCanvasId)
    if (!canvasList) {
      canvasList = []
      byCanvas.set(loc.mapCanvasId, canvasList)
    }
    canvasList.push(loc)
  }

  const derived: LocationsDerivedIndex = { byId, byRegion, byCanvas }
  derivedCache.set(dataset, derived)
  return derived
}

/**
 * 解析标准地点 ID（兼容子页面/巢穴/捕虫大赛通过 subPageToParent 回退到父地点）。
 */
export function resolveCanonicalLocationId(
  idOrSubPage: string,
  dataset: LocationsIndexDataset,
): string | null {
  const raw = (idOrSubPage ?? '').trim()
  if (!raw) return null
  const { byId } = getLocationsDerivedIndex(dataset)
  if (byId.has(raw)) return raw

  const subMap = dataset.subPageToParent
  if (subMap) {
    const directParent = subMap[raw]
    if (directParent && byId.has(directParent)) return directParent

    const normalized = normalizeLocationQueryText(raw)
    if (normalized && normalized !== raw) {
      const normParent = subMap[normalized]
      if (normParent && byId.has(normParent)) return normParent
    }

    // 尝试解码 URL 组件后再次匹配（如 %E6%8D%95%E8%99%AB%E5%A4%A7%E8%B5%9B）
    try {
      const decoded = decodeURIComponent(raw)
      if (decoded !== raw) {
        if (byId.has(decoded)) return decoded
        const decParent = subMap[decoded] ?? subMap[normalizeLocationQueryText(decoded)]
        if (decParent && byId.has(decParent)) return decParent
      }
    } catch {
      // 忽略畸形 URI 编码
    }
  }

  return null
}

function compactAlphaNum(raw: string): string {
  return normalizeLocationQueryText(raw)
    .toLowerCase()
    .replace(/[\s·•\-—–()（）[\]【】、，,。；;：:/／]+/g, '')
}

function scoreLocationMatch(
  loc: LocationIndexItem,
  normQuery: string,
  compactQuery: string,
  isPureNumber: boolean,
): number {
  if (!normQuery) return 1

  const nameNorm = normalizeLocationQueryText(loc.nameZh).toLowerCase()
  const fullNorm = normalizeLocationQueryText(loc.fullNameZh).toLowerCase()
  const wikiNorm = normalizeLocationQueryText(loc.wikiTitle).toLowerCase()
  const nameCompact = compactAlphaNum(loc.nameZh)
  const fullCompact = compactAlphaNum(loc.fullNameZh)
  const py = (loc.pinyinInitials ?? '').toLowerCase()

  // 精确匹配
  if (fullNorm === normQuery || nameNorm === normQuery || wikiNorm === normQuery) return 100
  if (fullCompact === compactQuery || nameCompact === compactQuery) return 96

  // 纯道路数字（如 221 -> 221号道路）
  if (isPureNumber) {
    const routePattern = new RegExp(`(^|\\D)${compactQuery}号(道路|水道|海路)?($|\\D)`)
    if (routePattern.test(nameNorm)) return 94
    const numBoundary = new RegExp(`(^|\\D)${compactQuery}(\\D|$)`)
    if (numBoundary.test(nameNorm)) return 80
    if (fullNorm.includes(compactQuery)) return 52
    return 0
  }

  // 拼音首字母匹配（如 zrgy -> 自然公园）
  if (/^[a-z0-9]+$/.test(compactQuery)) {
    if (py === compactQuery) return 90
    if (py.startsWith(compactQuery)) return 76
    if (loc.id.toLowerCase() === compactQuery) return 88
    if (loc.id.toLowerCase().includes(compactQuery)) return 46
  }

  // 前缀与包含
  if (nameNorm.startsWith(normQuery)) return 84
  if (fullNorm.startsWith(normQuery)) return 80
  if (nameNorm.includes(normQuery)) return 68
  if (fullNorm.includes(normQuery)) return 62
  if (wikiNorm.includes(normQuery)) return 56

  // 别名匹配
  if (loc.aliases && loc.aliases.length > 0) {
    for (const alias of loc.aliases) {
      const aNorm = normalizeLocationQueryText(alias).toLowerCase()
      const aCompact = compactAlphaNum(alias)
      if (aNorm === normQuery || aCompact === compactQuery) return 86
      if (aNorm.startsWith(normQuery)) return 66
      if (aNorm.includes(normQuery)) return 54
    }
  }

  // 紧凑去符号包含兜底
  if (compactQuery.length >= 2 && (nameCompact.includes(compactQuery) || fullCompact.includes(compactQuery))) {
    return 48
  }

  return 0
}

/**
 * 轻量高性能地点搜索：兼容全半角数字、简繁常用字归一化、纯道路数字（如 221）、拼音首字母（如 zrgy）与别名。
 */
export function searchLocations(
  dataset: LocationsIndexDataset,
  query: string,
  limit = 20,
  regionFilter: RegionId | 'all' = 'all',
): LocationIndexItem[] {
  const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 20
  const pool =
    regionFilter === 'all'
      ? dataset.locations
      : (getLocationsDerivedIndex(dataset).byRegion.get(regionFilter) ?? [])

  const normQuery = normalizeLocationQueryText(query).toLowerCase()
  if (!normQuery) {
    return pool.slice(0, safeLimit)
  }

  const compactQuery = compactAlphaNum(normQuery)
  if (!compactQuery) {
    return pool.slice(0, safeLimit)
  }
  const isPureNumber = /^\d+$/.test(compactQuery)

  const scored: Array<{ loc: LocationIndexItem; score: number }> = []
  for (const loc of pool) {
    const score = scoreLocationMatch(loc, normQuery, compactQuery, isPureNumber)
    if (score > 0) {
      // 有精确坐标或野生/道具内容的条目在同分时微幅加权
      const bonus =
        (loc.coordinateType === 'exact_polygon' || loc.coordinateType === 'exact_point' ? 2 : 0) +
        (loc.wildCount > 0 ? 1 : 0)
      scored.push({ loc, score: score + bonus * 0.1 })
    }
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.loc.fullNameZh.length - b.loc.fullNameZh.length ||
      a.loc.fullNameZh.localeCompare(b.loc.fullNameZh, 'zh-Hans-CN'),
  )

  return scored.slice(0, safeLimit).map((item) => item.loc)
}
