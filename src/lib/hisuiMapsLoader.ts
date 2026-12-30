import type {
  HisuiLayerKey,
  HisuiMapSpot,
  HisuiPokemonSummary,
  HisuiSpawnRecord,
  HisuiZoneId,
  HisuiZoneMapDataset,
} from '../types/location.ts'

export interface HisuiLayerMeta {
  key: HisuiLayerKey
  labelZh: string
  shortLabelZh: string
  color: string
  strokeColor: string
  defaultEnabled: boolean
  description: string
}

export const HISUI_LAYER_KEYS: readonly HisuiLayerKey[] = [
  'alpha',
  'distortion',
  'special',
  'ground',
  'water',
  'air',
  'outbreak',
  'tree_ore',
]

export const HISUI_LAYER_META: Readonly<Record<HisuiLayerKey, HisuiLayerMeta>> = {
  alpha: {
    key: 'alpha',
    labelZh: '头目宝可梦',
    shortLabelZh: '头目',
    color: '#e11d48',
    strokeColor: '#881337',
    defaultEnabled: true,
    description: '固定或高频出现的头目个体点位',
  },
  distortion: {
    key: 'distortion',
    labelZh: '时空歪曲',
    shortLabelZh: '时空歪曲',
    color: '#8b5cf6',
    strokeColor: '#4c1d95',
    defaultEnabled: true,
    description: '时空歪曲发生区域与限定遇敌列表',
  },
  special: {
    key: 'special',
    labelZh: '特殊出现',
    shortLabelZh: '特殊',
    color: '#d97706',
    strokeColor: '#78350f',
    defaultEnabled: true,
    description: '传说、幻之、任务与特殊事件点位',
  },
  ground: {
    key: 'ground',
    labelZh: '地面刷新',
    shortLabelZh: '地面',
    color: '#10b981',
    strokeColor: '#065f46',
    defaultEnabled: false,
    description: '陆地草丛与常见野生宝可梦刷新圈',
  },
  water: {
    key: 'water',
    labelZh: '水域刷新',
    shortLabelZh: '水域',
    color: '#0284c7',
    strokeColor: '#0c4a6e',
    defaultEnabled: false,
    description: '河流、湖泊与海域水面刷新点',
  },
  air: {
    key: 'air',
    labelZh: '空中刷新',
    shortLabelZh: '空中',
    color: '#0891b2',
    strokeColor: '#164e63',
    defaultEnabled: false,
    description: '高空盘旋与飞行宝可梦点位',
  },
  outbreak: {
    key: 'outbreak',
    labelZh: '大量出现',
    shortLabelZh: '大量出现',
    color: '#ea580c',
    strokeColor: '#7c2d12',
    defaultEnabled: false,
    description: '大大大量出现或常规大量出现点位',
  },
  tree_ore: {
    key: 'tree_ore',
    labelZh: '树木与矿石',
    shortLabelZh: '树/矿',
    color: '#78716c',
    strokeColor: '#292524',
    defaultEnabled: false,
    description: '晃动树木与矿石采集遇敌点位',
  },
}

const MAX_HISUI_MAP_LRU = 3

const zoneCacheLru = new Map<HisuiZoneId, HisuiZoneMapDataset>()
const zonePromises = new Map<HisuiZoneId, Promise<HisuiZoneMapDataset>>()

function touchZoneLru(zoneId: HisuiZoneId, data: HisuiZoneMapDataset): void {
  if (zoneCacheLru.has(zoneId)) {
    zoneCacheLru.delete(zoneId)
  }
  zoneCacheLru.set(zoneId, data)
  while (zoneCacheLru.size > MAX_HISUI_MAP_LRU) {
    const oldestKey = zoneCacheLru.keys().next().value
    if (oldestKey === undefined) break
    zoneCacheLru.delete(oldestKey)
  }
}

export function getDefaultHisuiEnabledLayers(): Set<HisuiLayerKey> {
  const set = new Set<HisuiLayerKey>()
  for (const key of HISUI_LAYER_KEYS) {
    if (HISUI_LAYER_META[key].defaultEnabled) {
      set.add(key)
    }
  }
  return set
}

export function clearHisuiZoneMapCache(): void {
  zoneCacheLru.clear()
  zonePromises.clear()
}

export function getCachedHisuiZoneMap(zoneId: HisuiZoneId): HisuiZoneMapDataset | null {
  const hit = zoneCacheLru.get(zoneId) ?? null
  if (hit) {
    touchZoneLru(zoneId, hit)
  }
  return hit
}

/**
 * 按需加载洗翠五大主区精细刷新图数据（容量 3 的 LRU 缓存，首屏 0 请求）。
 */
export async function loadHisuiZoneMap(
  zoneId: HisuiZoneId,
  force = false,
): Promise<HisuiZoneMapDataset> {
  if (!force) {
    const cached = getCachedHisuiZoneMap(zoneId)
    if (cached) return cached
    const inflight = zonePromises.get(zoneId)
    if (inflight) return inflight
  }

  const url = `/data/hisui-maps/${zoneId}.json`
  const promise = fetch(url, { headers: { Accept: 'application/json' } })
    .then(async (res) => {
      const contentType = res.headers.get('content-type') ?? ''
      if (!res.ok) {
        throw new Error(`洗翠精细刷新图暂未就绪（HTTP ${res.status}），请确认数据已构建。`)
      }
      if (contentType && !contentType.includes('json')) {
        throw new Error('洗翠精细刷新图返回了非 JSON 内容，请确认离线数据文件完整。')
      }
      const data = (await res.json()) as HisuiZoneMapDataset
      if (
        !data ||
        !Array.isArray(data.spots) ||
        !Array.isArray(data.pokemonList) ||
        typeof data.imageFile !== 'string'
      ) {
        throw new Error(`${zoneId} 精细刷新图数据格式异常。`)
      }
      touchZoneLru(zoneId, data)
      zonePromises.delete(zoneId)
      return data
    })
    .catch((err) => {
      zonePromises.delete(zoneId)
      throw err
    })

  zonePromises.set(zoneId, promise)
  return promise
}

function normalizeFormKey(raw?: string | null): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed === 'default') return null
  return trimmed
}

/**
 * 生成洗翠精细图宝可梦唯一键：带非默认 formKey 返回 `${pokemonId}:${formKey}`，否则返回 `${pokemonId}`。
 */
export function getHisuiPokemonKey(pokemonId: number, formKey?: string | null): string {
  const normForm = normalizeFormKey(formKey)
  return normForm ? `${pokemonId}:${normForm}` : String(pokemonId)
}

/**
 * 精确形态收服判定：非默认形态只检查 formCaughtSet[`${pokemonId}:${formKey}`]，绝不把普通形态误算为已收服。
 */
export function isHisuiPokemonCaught(
  pokemonId: number,
  formKey: string | undefined | null,
  caughtSet: ReadonlySet<number>,
  formCaughtSet: ReadonlySet<string>,
): boolean {
  const normForm = normalizeFormKey(formKey)
  if (normForm) {
    return formCaughtSet.has(`${pokemonId}:${normForm}`)
  }
  return caughtSet.has(pokemonId) || formCaughtSet.has(String(pokemonId))
}

/**
 * 读取刷新点的可遇宝可梦列表：优先使用 spot.spawns，若为空则回退读取去重字典 dataset.spawnsBySpot[spot.spotId]。
 */
export function getHisuiSpotSpawns(
  dataset: HisuiZoneMapDataset,
  spot: HisuiMapSpot,
): HisuiSpawnRecord[] {
  if (Array.isArray(spot.spawns) && spot.spawns.length > 0) {
    return spot.spawns
  }
  const shared = dataset.spawnsBySpot?.[spot.spotId]
  return Array.isArray(shared) ? shared : []
}

export interface FilterHisuiSpotsOptions {
  enabledLayers: ReadonlySet<HisuiLayerKey>
  selectedPokemonKey?: string | null
}

export interface FilterHisuiSpotsResult {
  visibleSpots: HisuiMapSpot[]
  highlightedSpotIds: Set<string>
}

/**
 * 过滤并高亮洗翠刷新点：
 * - 未选中宝可梦时，仅保留当前开启图层的点位；
 * - 选中宝可梦时，优先保留并点亮该宝可梦涉及的全部 spotIds（即使对应图层当前未开启，也不误藏）。
 */
export function filterHisuiSpots(
  dataset: HisuiZoneMapDataset,
  options: FilterHisuiSpotsOptions,
): FilterHisuiSpotsResult {
  const { enabledLayers, selectedPokemonKey } = options
  const cleanKey = selectedPokemonKey?.trim() || null
  const highlightedSpotIds = new Set<string>()

  if (cleanKey) {
    const matchedSummary = dataset.pokemonList.find(
      (item) => getHisuiPokemonKey(item.pokemonId, item.formKey) === cleanKey,
    )
    if (matchedSummary) {
      for (const spotId of matchedSummary.spotIds) {
        highlightedSpotIds.add(spotId)
      }
    } else {
      for (const spot of dataset.spots) {
        if (
          getHisuiSpotSpawns(dataset, spot).some(
            (sp) => getHisuiPokemonKey(sp.pokemonId, sp.formKey) === cleanKey,
          )
        ) {
          highlightedSpotIds.add(spot.spotId)
        }
      }
    }
  }

  const visibleSpots = dataset.spots.filter(
    (spot) => enabledLayers.has(spot.layer) || highlightedSpotIds.has(spot.spotId),
  )

  return { visibleSpots, highlightedSpotIds }
}

/**
 * 在洗翠主区宝可梦清单中检索：支持中文名、形态标签、拼音首字母与图鉴编号。
 */
export function searchHisuiPokemon(
  dataset: HisuiZoneMapDataset,
  query: string,
  limit = 40,
): HisuiPokemonSummary[] {
  const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 40
  const raw = (query ?? '').normalize('NFKC').trim()
  if (!raw) {
    return dataset.pokemonList
      .slice()
      .sort(
        (a, b) =>
          Number(b.hasAlpha) - Number(a.hasAlpha) ||
          a.pokemonId - b.pokemonId ||
          getHisuiPokemonKey(a.pokemonId, a.formKey).localeCompare(
            getHisuiPokemonKey(b.pokemonId, b.formKey),
          ),
      )
      .slice(0, safeLimit)
  }

  const lower = raw.toLowerCase()
  const compact = lower.replace(/[\s#·•\-—–()（）]/g, '')
  const isPureDigits = /^\d+$/.test(compact)
  const numericQuery = isPureDigits ? Number.parseInt(compact, 10) : null

  const scored: Array<{ item: HisuiPokemonSummary; score: number }> = []

  for (const item of dataset.pokemonList) {
    const nameLower = item.nameZh.normalize('NFKC').toLowerCase()
    const formLower = (item.formLabel ?? '').normalize('NFKC').toLowerCase()
    const pyLower = (item.pinyinInitials ?? '').toLowerCase()
    const idStr = String(item.pokemonId)
    const paddedStr = idStr.padStart(4, '0')
    let score = 0

    if (isPureDigits) {
      if (numericQuery !== null && item.pokemonId === numericQuery) score = 100
      else if (paddedStr.includes(compact) || idStr.includes(compact)) score = 70
    } else if (/^[a-z0-9]+$/.test(compact)) {
      if (pyLower === compact) score = 95
      else if (pyLower.startsWith(compact)) score = 82
      else if (pyLower.includes(compact)) score = 58
      else if (formLower.includes(lower)) score = 50
    } else {
      if (nameLower === lower) score = 100
      else if (nameLower.startsWith(lower)) score = 88
      else if (nameLower.includes(lower)) score = 72
      else if (formLower && formLower.includes(lower)) score = 60
      else if (formLower && `${nameLower}(${formLower})`.includes(lower)) score = 64
    }

    if (score > 0) {
      scored.push({ item, score })
    }
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      Number(b.item.hasAlpha) - Number(a.item.hasAlpha) ||
      a.item.pokemonId - b.item.pokemonId ||
      getHisuiPokemonKey(a.item.pokemonId, a.item.formKey).localeCompare(
        getHisuiPokemonKey(b.item.pokemonId, b.item.formKey),
      ),
  )

  return scored.slice(0, safeLimit).map((entry) => entry.item)
}
