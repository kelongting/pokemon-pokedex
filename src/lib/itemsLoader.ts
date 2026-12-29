import type { GameVersionInfo } from '@/data/gameVersions'
import { normalizeZhKey } from '@/lib/dataLoader'
import { matchPinyinScore } from '@/lib/pinyinMatch'
import type { MoveEntryDict } from '@/types/pokemon'

export type ItemCategory =
  | 'pokeball'
  | 'berry'
  | 'battle'
  | 'evolution'
  | 'breeding'
  | 'vitamin'
  | 'medicine'
  | 'treasure'
  | 'other'

export interface ItemBerryInfo {
  flavors?: string[]
  growthHours?: number
  maxYield?: number
  naturalGiftType?: string
  naturalGiftPower?: number
  confusedNatures?: string[]
}

export interface ItemWildHolder {
  pokemonId: number
  formKey?: string
  versions: string
  chance: string
}

export interface ItemEntry {
  id: string
  nameZh: string
  nameEn: string
  nameJa: string
  aliases?: string[]
  category: ItemCategory
  subCategory?: string
  gen?: number
  desc: string
  battleEffect?: string
  flingPower?: number
  berryInfo?: ItemBerryInfo
  wildHolders?: ItemWildHolder[]
  usedByBossCount?: number
}

export interface ItemsDataset {
  version: number
  source: string
  archiveDate: string
  itemCount: number
  categoryCounts: Record<ItemCategory, number>
  items: ItemEntry[]
}

export type TmKind = 'TM' | 'TR' | 'HM'

export interface TmGenerationGroup {
  gen: number
  gameGroup: string
  kinds: TmKind[]
  count: number
}

export interface TmCatalogEntry {
  id: string
  gen: number
  gameGroup: string
  kind: TmKind
  code: string
  number: number
  moveId: number
  moveNameZh: string
  obtain: string
  obtainMissing?: boolean
  locSpans?: Array<string | [string, number]>
}

export interface TmCatalogDataset {
  version: number
  source: string
  archiveDate: string
  entryCount: number
  generations: TmGenerationGroup[]
  locPool?: string[]
  entries: TmCatalogEntry[]
}

export const ITEM_CATEGORY_ORDER: readonly ItemCategory[] = [
  'pokeball',
  'berry',
  'battle',
  'evolution',
  'breeding',
  'vitamin',
  'medicine',
  'treasure',
  'other',
] as const

export const ITEM_CATEGORY_LABELS: Readonly<Record<ItemCategory, string>> = {
  pokeball: '精灵球',
  berry: '树果',
  battle: '对战携带',
  evolution: '进化道具',
  breeding: '培育道具',
  vitamin: '营养强化',
  medicine: '回复道具',
  treasure: '珍宝化石',
  other: '其他',
}

/**
 * 按道具分类返回语义贴切的具体作用区块标题（避免进化石或化石顶着“对战与实战机制”）。
 */
export function getItemEffectHeading(category: ItemCategory): string {
  if (category === 'battle' || category === 'berry') {
    return '对战与实战机制'
  }
  if (category === 'evolution') {
    return '进化与使用效果'
  }
  return '具体作用与机制'
}

export interface ItemCategoryVisual {
  label: string
  badgeClass: string
  dotClass: string
  activeChipClass: string
}

export const ITEM_CATEGORY_VISUALS: Readonly<Record<ItemCategory, ItemCategoryVisual>> = {
  pokeball: {
    label: '精灵球',
    badgeClass:
      'border-rose-300/85 bg-rose-50 text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200',
    dotClass: 'bg-rose-500',
    activeChipClass: 'border-rose-500 bg-rose-500 text-white shadow-xs',
  },
  berry: {
    label: '树果',
    badgeClass:
      'border-emerald-300/85 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200',
    dotClass: 'bg-emerald-500',
    activeChipClass: 'border-emerald-500 bg-emerald-500 text-white shadow-xs',
  },
  battle: {
    label: '对战携带',
    badgeClass:
      'border-sky-300/85 bg-sky-50 text-sky-800 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200',
    dotClass: 'bg-sky-500',
    activeChipClass: 'border-sky-500 bg-sky-500 text-white shadow-xs',
  },
  evolution: {
    label: '进化道具',
    badgeClass:
      'border-violet-300/85 bg-violet-50 text-violet-800 dark:border-violet-500/40 dark:bg-violet-500/15 dark:text-violet-200',
    dotClass: 'bg-violet-500',
    activeChipClass: 'border-violet-500 bg-violet-500 text-white shadow-xs',
  },
  breeding: {
    label: '培育道具',
    badgeClass:
      'border-teal-300/85 bg-teal-50 text-teal-800 dark:border-teal-500/40 dark:bg-teal-500/15 dark:text-teal-200',
    dotClass: 'bg-teal-500',
    activeChipClass: 'border-teal-500 bg-teal-500 text-white shadow-xs',
  },
  vitamin: {
    label: '营养强化',
    badgeClass:
      'border-orange-300/85 bg-orange-50 text-orange-800 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-200',
    dotClass: 'bg-orange-500',
    activeChipClass: 'border-orange-500 bg-orange-500 text-white shadow-xs',
  },
  medicine: {
    label: '回复道具',
    badgeClass:
      'border-cyan-300/85 bg-cyan-50 text-cyan-800 dark:border-cyan-500/40 dark:bg-cyan-500/15 dark:text-cyan-200',
    dotClass: 'bg-cyan-500',
    activeChipClass: 'border-cyan-500 bg-cyan-500 text-white shadow-xs',
  },
  treasure: {
    label: '珍宝化石',
    badgeClass:
      'border-amber-300/85 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200',
    dotClass: 'bg-amber-500',
    activeChipClass: 'border-amber-500 bg-amber-500 text-white shadow-xs',
  },
  other: {
    label: '其他',
    badgeClass:
      'border-neutral-300/85 bg-neutral-100 text-neutral-700 dark:border-white/15 dark:bg-white/10 dark:text-slate-200',
    dotClass: 'bg-neutral-400',
    activeChipClass: 'border-neutral-700 bg-neutral-700 text-white dark:border-slate-300 dark:bg-slate-200 dark:text-slate-900 shadow-xs',
  },
}

const ITEM_EXTRA_TRAD_TO_SIMP: Readonly<Record<string, string>> = {
  攜: '携',
  帶: '带',
  飾: '饰',
  鈴: '铃',
  鐘: '钟',
  鱗: '鳞',
  塊: '块',
  餅: '饼',
  鑰: '钥',
  壺: '壶',
  籠: '笼',
  傘: '伞',
  緞: '缎',
  紙: '纸',
  筆: '笔',
  書: '书',
  冊: '册',
  錄: '录',
  號: '号',
  碼: '码',
  鉛: '铅',
  錫: '锡',
  瑪: '玛',
  貝: '贝',
  實: '实',
  醬: '酱',
  湯: '汤',
  劑: '剂',
  膠: '胶',
  繩: '绳',
  藥: '药',
  補: '补',
  復: '复',
  純: '纯',
  紋: '纹',
  獎: '奖',
  證: '证',
  殘: '残',
  樹: '树',
  櫻: '樱',
  檸: '柠',
  蘋: '苹',
  棗: '枣',
  蓮: '莲',
  蘭: '兰',
  華: '华',
  葉: '叶',
  莖: '茎',
  殼: '壳',
}

let itemsCache: ItemsDataset | null = null
let itemsPromise: Promise<ItemsDataset> | null = null
let tmCatalogCache: TmCatalogDataset | null = null
let tmCatalogPromise: Promise<TmCatalogDataset> | null = null

interface TmMoveReverseIndex {
  byMoveId: Map<number, readonly TmCatalogEntry[]>
  byMoveName: Map<string, readonly TmCatalogEntry[]>
  moveIdSet: ReadonlySet<number>
}

interface MoveDictLookupIndex {
  byId: Map<number, MoveEntryDict>
  byName: Map<string, MoveEntryDict>
}

const itemLookupIndexCache = new WeakMap<readonly ItemEntry[], Map<string, ItemEntry>>()
const tmsByMoveIdCache = new WeakMap<readonly TmCatalogEntry[], Map<number, TmCatalogEntry[]>>()
const tmMoveReverseIndexCache = new WeakMap<readonly TmCatalogEntry[], TmMoveReverseIndex>()
const moveDictLookupCache = new WeakMap<readonly MoveEntryDict[], MoveDictLookupIndex>()

const EMPTY_TM_LIST: readonly TmCatalogEntry[] = Object.freeze([])
const EMPTY_MOVE_ID_SET: ReadonlySet<number> = new Set<number>()

async function fetchJson<T>(url: string, label: string): Promise<T> {
  const res = await fetch(url, { headers: { Accept: 'application/json' } })
  const contentType = res.headers.get('content-type') ?? ''
  if (!res.ok) {
    throw new Error(`${label}暂未就绪（HTTP ${res.status}），请检查离线数据文件。`)
  }
  if (!contentType.includes('json')) {
    throw new Error(`${label}返回了非 JSON 内容，可能是离线数据文件尚未生成。`)
  }
  return (await res.json()) as T
}

export function normalizeItemKey(raw: string): string {
  if (!raw) return ''
  const nfkc = raw.normalize('NFKC')
  let mapped = ''
  for (const ch of nfkc) {
    mapped += ITEM_EXTRA_TRAD_TO_SIMP[ch] ?? ch
  }
  return normalizeZhKey(mapped)
}

export function getCachedItemsDataset(): ItemsDataset | null {
  return itemsCache
}

export async function loadItemsDataset(force = false): Promise<ItemsDataset> {
  if (!force && itemsCache) return itemsCache
  if (!force && itemsPromise) return itemsPromise

  itemsPromise = fetchJson<ItemsDataset>('/data/items.json', '道具与树果百科数据')
    .then((data) => {
      if (!data || !Array.isArray(data.items) || data.items.length === 0) {
        throw new Error('道具与树果百科数据为空或格式不正确。')
      }
      itemsCache = data
      return data
    })
    .catch((err) => {
      itemsPromise = null
      throw err
    })

  return itemsPromise
}

export function getCachedTmCatalogDataset(): TmCatalogDataset | null {
  return tmCatalogCache
}

export async function loadTmCatalogDataset(force = false): Promise<TmCatalogDataset> {
  if (!force && tmCatalogCache) return tmCatalogCache
  if (!force && tmCatalogPromise) return tmCatalogPromise

  tmCatalogPromise = fetchJson<TmCatalogDataset>('/data/tm-catalog.json', '全世代招式机总库数据')
    .then((data) => {
      if (!data || !Array.isArray(data.entries) || data.entries.length === 0) {
        throw new Error('全世代招式机总库数据为空或格式不正确。')
      }
      tmCatalogCache = data
      return data
    })
    .catch((err) => {
      tmCatalogPromise = null
      throw err
    })

  return tmCatalogPromise
}

function getOrBuildItemLookupIndex(items: readonly ItemEntry[]): Map<string, ItemEntry> {
  const cached = itemLookupIndexCache.get(items)
  if (cached) return cached

  const map = new Map<string, ItemEntry>()
  // 第一轮：优先写入精确 ID 与规范简体中文名，避免被别名覆盖
  for (const item of items) {
    if (!item) continue
    if (item.id) {
      map.set(item.id.toLowerCase(), item)
      const normId = normalizeItemKey(item.id)
      if (normId && !map.has(normId)) map.set(normId, item)
    }
    if (item.nameZh) {
      map.set(item.nameZh.trim(), item)
      const normZh = normalizeItemKey(item.nameZh)
      if (normZh && !map.has(normZh)) map.set(normZh, item)
    }
  }

  // 第二轮：补充英文名、日文名与别名
  for (const item of items) {
    if (!item) continue
    if (item.nameEn) {
      const lowerEn = item.nameEn.trim().toLowerCase()
      if (lowerEn && !map.has(lowerEn)) map.set(lowerEn, item)
      const normEn = normalizeItemKey(item.nameEn)
      if (normEn && !map.has(normEn)) map.set(normEn, item)
    }
    if (item.nameJa) {
      const trimJa = item.nameJa.trim()
      if (trimJa && !map.has(trimJa)) map.set(trimJa, item)
      const normJa = normalizeItemKey(item.nameJa)
      if (normJa && !map.has(normJa)) map.set(normJa, item)
    }
    if (Array.isArray(item.aliases)) {
      for (const alias of item.aliases) {
        const trimAlias = alias.trim()
        if (!trimAlias) continue
        if (!map.has(trimAlias)) map.set(trimAlias, item)
        const normAlias = normalizeItemKey(trimAlias)
        if (normAlias && !map.has(normAlias)) map.set(normAlias, item)
      }
    }
  }

  itemLookupIndexCache.set(items, map)
  return map
}

function stripItemAnnotations(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/[*†‡※]/g, '')
    .replace(/\s+\d+%.*$/, '')
    .trim()
}

/**
 * 按中文名、繁简/全角归一、别名、英文名、日文名或 ID 查找道具。
 */
export function lookupItem(items: readonly ItemEntry[], nameOrId: string): ItemEntry | null {
  const raw = (nameOrId ?? '').trim()
  if (!raw || items.length === 0) return null

  const index = getOrBuildItemLookupIndex(items)
  const direct =
    index.get(raw) ??
    index.get(raw.toLowerCase()) ??
    index.get(normalizeItemKey(raw))
  if (direct) return direct

  // 容错剥离尾部括号备注/概率/星标（例如野生携带表中的脏后缀）
  const stripped = stripItemAnnotations(raw)
  if (stripped && stripped !== raw) {
    const byStripped =
      index.get(stripped) ??
      index.get(stripped.toLowerCase()) ??
      index.get(normalizeItemKey(stripped))
    if (byStripped) return byStripped
  }

  // 兜底：长度 >= 2 时尝试最短名称包含匹配
  const normTarget = normalizeItemKey(stripped || raw)
  if (normTarget.length >= 2) {
    let best: ItemEntry | null = null
    let bestLen = Number.POSITIVE_INFINITY
    for (const item of items) {
      const normZh = normalizeItemKey(item.nameZh)
      if (normZh && (normZh.includes(normTarget) || normTarget.includes(normZh))) {
        if (normZh.length < bestLen) {
          best = item
          bestLen = normZh.length
        }
      }
    }
    if (best) return best
  }

  return null
}

/**
 * 按招式 ID 获取全世代对应的招式机（TM / TR / HM）记录（按世代升序，兼容既有调用）。
 */
export function getTmsByMoveId(
  entries: readonly TmCatalogEntry[],
  moveId: number,
): TmCatalogEntry[] {
  if (!Number.isFinite(moveId) || moveId <= 0 || entries.length === 0) return []
  let map = tmsByMoveIdCache.get(entries)
  if (!map) {
    map = new Map<number, TmCatalogEntry[]>()
    for (const entry of entries) {
      const bucket = map.get(entry.moveId)
      if (bucket) {
        bucket.push(entry)
      } else {
        map.set(entry.moveId, [entry])
      }
    }
    for (const bucket of map.values()) {
      bucket.sort((a, b) => a.gen - b.gen || a.number - b.number || a.code.localeCompare(b.code))
    }
    tmsByMoveIdCache.set(entries, map)
  }
  return map.get(moveId) ?? []
}

export interface TmGameGroupRef {
  gen: number
  gameGroup: string
}

/**
 * 全世代游玩版本 ID（src/data/gameVersions.ts）与招式机总库（tm-catalog.json）12 个版本分组的精确映射。
 * 《宝可梦传说 阿尔宙斯》不存在招式机系统，显式映射为 null，避免按世代误匹配。
 */
export const GAME_VERSION_TO_TM_GROUP: Readonly<Record<string, TmGameGroupRef | null>> = {
  // 第 9 世代
  scarlet: { gen: 9, gameGroup: '朱/紫' },
  violet: { gen: 9, gameGroup: '朱/紫' },
  'legends-za': { gen: 9, gameGroup: '传说 Z-A' },
  // 第 8 世代
  'legends-arceus': null,
  'brilliant-diamond': { gen: 8, gameGroup: '晶灿钻石/明亮珍珠' },
  'shining-pearl': { gen: 8, gameGroup: '晶灿钻石/明亮珍珠' },
  sword: { gen: 8, gameGroup: '剑/盾' },
  shield: { gen: 8, gameGroup: '剑/盾' },
  // 第 7 世代
  'lets-go-pikachu': { gen: 7, gameGroup: "Let's Go! 皮卡丘/伊布" },
  'lets-go-eevee': { gen: 7, gameGroup: "Let's Go! 皮卡丘/伊布" },
  'ultra-sun': { gen: 7, gameGroup: '太阳/月亮/究极日月' },
  'ultra-moon': { gen: 7, gameGroup: '太阳/月亮/究极日月' },
  sun: { gen: 7, gameGroup: '太阳/月亮/究极日月' },
  moon: { gen: 7, gameGroup: '太阳/月亮/究极日月' },
  // 第 6 世代
  'omega-ruby': { gen: 6, gameGroup: 'X/Y/ORAS' },
  'alpha-sapphire': { gen: 6, gameGroup: 'X/Y/ORAS' },
  x: { gen: 6, gameGroup: 'X/Y/ORAS' },
  y: { gen: 6, gameGroup: 'X/Y/ORAS' },
  // 第 5 世代
  'black-2': { gen: 5, gameGroup: '黑/白/黑2/白2' },
  'white-2': { gen: 5, gameGroup: '黑/白/黑2/白2' },
  black: { gen: 5, gameGroup: '黑/白/黑2/白2' },
  white: { gen: 5, gameGroup: '黑/白/黑2/白2' },
  // 第 4 世代
  heartgold: { gen: 4, gameGroup: '钻石/珍珠/白金/心金/魂银' },
  soulsilver: { gen: 4, gameGroup: '钻石/珍珠/白金/心金/魂银' },
  platinum: { gen: 4, gameGroup: '钻石/珍珠/白金/心金/魂银' },
  diamond: { gen: 4, gameGroup: '钻石/珍珠/白金/心金/魂银' },
  pearl: { gen: 4, gameGroup: '钻石/珍珠/白金/心金/魂银' },
  // 第 3 世代
  firered: { gen: 3, gameGroup: '红/蓝/绿宝石/火红/叶绿' },
  leafgreen: { gen: 3, gameGroup: '红/蓝/绿宝石/火红/叶绿' },
  emerald: { gen: 3, gameGroup: '红/蓝/绿宝石/火红/叶绿' },
  ruby: { gen: 3, gameGroup: '红/蓝/绿宝石/火红/叶绿' },
  sapphire: { gen: 3, gameGroup: '红/蓝/绿宝石/火红/叶绿' },
  // 第 2 世代
  crystal: { gen: 2, gameGroup: '金/银/水晶' },
  gold: { gen: 2, gameGroup: '金/银/水晶' },
  silver: { gen: 2, gameGroup: '金/银/水晶' },
  // 第 1 世代
  yellow: { gen: 1, gameGroup: '红/绿/蓝/皮卡丘' },
  red: { gen: 1, gameGroup: '红/绿/蓝/皮卡丘' },
  green: { gen: 1, gameGroup: '红/绿/蓝/皮卡丘' },
  blue: { gen: 1, gameGroup: '红/绿/蓝/皮卡丘' },
}

/**
 * 同一大分组内明确仅属于部分子版本的招式机白名单（避免同编号分叉或单子版本独有秘传机误高亮）。
 */
const TM_ENTRY_ALLOWED_VERSIONS: Readonly<Record<string, ReadonlySet<string>>> = {
  'gen3-hm08': new Set(['ruby', 'sapphire', 'emerald']),
  'gen4-hm05-dppt': new Set(['diamond', 'pearl', 'platinum']),
  'gen4-hm05-hgss': new Set(['heartgold', 'soulsilver']),
  'gen6-tm94-xy': new Set(['x', 'y']),
  'gen6-tm94-oras': new Set(['omega-ruby', 'alpha-sapphire']),
  'gen6-hm06': new Set(['omega-ruby', 'alpha-sapphire']),
  'gen6-hm07': new Set(['omega-ruby', 'alpha-sapphire']),
}

/**
 * 同世代多个招式机版本分组的展示顺位（主线本传在前，重制/衍生在后）。
 */
const TM_GAME_GROUP_RANK: Readonly<Record<string, number>> = {
  '朱/紫': 0,
  '传说 Z-A': 1,
  '剑/盾': 0,
  '晶灿钻石/明亮珍珠': 1,
  '太阳/月亮/究极日月': 0,
  "Let's Go! 皮卡丘/伊布": 1,
  'X/Y/ORAS': 0,
  '黑/白/黑2/白2': 0,
  '钻石/珍珠/白金/心金/魂银': 0,
  '红/蓝/绿宝石/火红/叶绿': 0,
  '金/银/水晶': 0,
  '红/绿/蓝/皮卡丘': 0,
}

const TM_KIND_ORDER: Readonly<Record<TmKind, number>> = {
  TM: 0,
  TR: 1,
  HM: 2,
}

function compareTmEntryForMove(a: TmCatalogEntry, b: TmCatalogEntry): number {
  if (a.gen !== b.gen) return b.gen - a.gen
  const rankA = TM_GAME_GROUP_RANK[a.gameGroup] ?? 99
  const rankB = TM_GAME_GROUP_RANK[b.gameGroup] ?? 99
  if (rankA !== rankB) return rankA - rankB
  if (a.gameGroup !== b.gameGroup) return a.gameGroup.localeCompare(b.gameGroup, 'zh-Hans-CN')
  const kindDiff = TM_KIND_ORDER[a.kind] - TM_KIND_ORDER[b.kind]
  if (kindDiff !== 0) return kindDiff
  if (a.number !== b.number) return a.number - b.number
  return a.code.localeCompare(b.code) || a.id.localeCompare(b.id)
}

function resolveTmEntries(
  dataset: TmCatalogDataset | readonly TmCatalogEntry[] | null | undefined,
): readonly TmCatalogEntry[] | null {
  if (!dataset) return null
  if (Array.isArray(dataset)) return dataset as readonly TmCatalogEntry[]
  const entries = (dataset as TmCatalogDataset).entries
  return Array.isArray(entries) ? entries : null
}

function getOrBuildTmMoveReverseIndex(entries: readonly TmCatalogEntry[]): TmMoveReverseIndex {
  const cached = tmMoveReverseIndexCache.get(entries)
  if (cached) return cached

  const byMoveIdMutable = new Map<number, TmCatalogEntry[]>()
  const byNormNameMutable = new Map<string, TmCatalogEntry[]>()
  const moveIdSet = new Set<number>()

  for (const entry of entries) {
    if (!entry) continue
    if (Number.isFinite(entry.moveId) && entry.moveId > 0) {
      moveIdSet.add(entry.moveId)
      const bucket = byMoveIdMutable.get(entry.moveId)
      if (bucket) {
        bucket.push(entry)
      } else {
        byMoveIdMutable.set(entry.moveId, [entry])
      }
    }
    const normName = normalizeZhKey(entry.moveNameZh ?? '')
    if (normName) {
      const bucket = byNormNameMutable.get(normName)
      if (bucket) {
        bucket.push(entry)
      } else {
        byNormNameMutable.set(normName, [entry])
      }
    }
  }

  const byMoveId = new Map<number, readonly TmCatalogEntry[]>()
  for (const [id, bucket] of byMoveIdMutable) {
    bucket.sort(compareTmEntryForMove)
    byMoveId.set(id, bucket)
  }

  const byMoveName = new Map<string, readonly TmCatalogEntry[]>()
  for (const [normName, bucket] of byNormNameMutable) {
    bucket.sort(compareTmEntryForMove)
    byMoveName.set(normName, bucket)
    const exactName = bucket[0]?.moveNameZh?.trim()
    if (exactName && !byMoveName.has(exactName)) {
      byMoveName.set(exactName, bucket)
    }
  }

  const index: TmMoveReverseIndex = {
    byMoveId,
    byMoveName,
    moveIdSet,
  }
  tmMoveReverseIndexCache.set(entries, index)
  return index
}

/**
 * 按招式 ID（可选中文名兜底）反查该招式在全世代的所有 TM / TR / HM 招式机条目。
 * 返回结果带内存缓存，按世代降序、同世代版本顺位、类型（TM -> TR -> HM）与编号升序排列。
 */
export function findTmsForMove(
  dataset: TmCatalogDataset | readonly TmCatalogEntry[] | null | undefined,
  moveId: number | null | undefined,
  moveNameZh?: string | null,
): readonly TmCatalogEntry[] {
  const entries = resolveTmEntries(dataset)
  if (!entries || entries.length === 0) return EMPTY_TM_LIST

  const index = getOrBuildTmMoveReverseIndex(entries)
  if (typeof moveId === 'number' && Number.isFinite(moveId) && moveId > 0) {
    const byId = index.byMoveId.get(moveId)
    if (byId) return byId
  }

  const trimmedName = moveNameZh?.trim()
  if (trimmedName) {
    const byExact = index.byMoveName.get(trimmedName)
    if (byExact) return byExact
    const norm = normalizeZhKey(trimmedName)
    if (norm) {
      const byNorm = index.byMoveName.get(norm)
      if (byNorm) return byNorm
    }
  }

  return EMPTY_TM_LIST
}

/**
 * 获取全世代招式机覆盖的全部独立招式 ID 集合（带 WeakMap 内存缓存），用于快速判断招式是否存在招式机。
 */
export function getTmMoveIdSet(
  dataset: TmCatalogDataset | readonly TmCatalogEntry[] | null | undefined,
): ReadonlySet<number> {
  const entries = resolveTmEntries(dataset)
  if (!entries || entries.length === 0) return EMPTY_MOVE_ID_SET
  return getOrBuildTmMoveReverseIndex(entries).moveIdSet
}

function getOrBuildMoveDictLookup(moves: readonly MoveEntryDict[]): MoveDictLookupIndex {
  const cached = moveDictLookupCache.get(moves)
  if (cached) return cached

  const byId = new Map<number, MoveEntryDict>()
  const byName = new Map<string, MoveEntryDict>()

  // 第一轮：优先写入招式 ID 与规范简体中文名，避免被别名覆盖
  for (const move of moves) {
    if (!move) continue
    if (Number.isFinite(move.id) && move.id > 0) {
      byId.set(move.id, move)
    }
    const trimmed = move.nameZh?.trim()
    if (trimmed) {
      if (!byName.has(trimmed)) byName.set(trimmed, move)
      const norm = normalizeZhKey(trimmed)
      if (norm && !byName.has(norm)) byName.set(norm, move)
    }
  }

  // 第二轮：补充别名索引作为名称兜底
  for (const move of moves) {
    if (!move || !Array.isArray(move.aliases)) continue
    for (const alias of move.aliases) {
      const trimmed = alias?.trim()
      if (!trimmed) continue
      if (!byName.has(trimmed)) byName.set(trimmed, move)
      const norm = normalizeZhKey(trimmed)
      if (norm && !byName.has(norm)) byName.set(norm, move)
    }
  }

  const index: MoveDictLookupIndex = { byId, byName }
  moveDictLookupCache.set(moves, index)
  return index
}

/**
 * 根据招式机条目反查 moves.json 中的招式基础资料（属性、分类、威力、命中、PP 等）。
 * 优先按 moveId 精确命中，未命中时按 moveNameZh / aliases 规范化兜底；兼容 MoveEntryDict[] 与 loadMovesMap() 返回的 Map。
 */
export function findMoveForTm(
  entry: Pick<TmCatalogEntry, 'moveId' | 'moveNameZh'> | null | undefined,
  movesSource: readonly MoveEntryDict[] | ReadonlyMap<string, MoveEntryDict> | null | undefined,
): MoveEntryDict | null {
  if (!entry || !movesSource) return null

  if (movesSource instanceof Map) {
    if (Number.isFinite(entry.moveId) && entry.moveId > 0) {
      const byId = movesSource.get(String(entry.moveId))
      if (byId) return byId
    }
    const trimmed = entry.moveNameZh?.trim()
    if (!trimmed) return null
    return movesSource.get(trimmed) ?? movesSource.get(normalizeZhKey(trimmed)) ?? null
  }

  const moves = movesSource as readonly MoveEntryDict[]
  if (moves.length === 0) return null
  const index = getOrBuildMoveDictLookup(moves)

  if (Number.isFinite(entry.moveId) && entry.moveId > 0) {
    const byId = index.byId.get(entry.moveId)
    if (byId) return byId
  }

  const trimmed = entry.moveNameZh?.trim()
  if (!trimmed) return null
  return index.byName.get(trimmed) ?? index.byName.get(normalizeZhKey(trimmed)) ?? null
}

function extractGameVersionId(
  version: GameVersionInfo | string | null | undefined,
): string | null {
  if (!version) return null
  const raw = typeof version === 'string' ? version : version.id
  const trimmed = raw.trim()
  return trimmed || null
}

/**
 * 获取全局游玩版本对应的招式机版本分组（gen + gameGroup）。
 * 若该版本无招式机系统（如《宝可梦传说 阿尔宙斯》）或未登记，则返回 null。
 */
export function getTmGameGroupForVersion(
  version: GameVersionInfo | string | null | undefined,
): TmGameGroupRef | null {
  const versionId = extractGameVersionId(version)
  if (!versionId) return null
  return GAME_VERSION_TO_TM_GROUP[versionId] ?? null
}

/**
 * 精确判断一条招式机记录（或版本分组）是否属于指定全局游玩版本。
 * 不按世代盲猜：精确核对 gen + gameGroup，并对同组内分叉编号（如 Gen4 HM05、Gen6 TM94/HM06/HM07、Gen3 HM08）做子版本过滤。
 */
export function matchesTmGameVersion(
  entry: (Pick<TmCatalogEntry, 'gen' | 'gameGroup'> & { id?: string }) | null | undefined,
  version: GameVersionInfo | string | null | undefined,
): boolean {
  if (!entry) return false
  const versionId = extractGameVersionId(version)
  if (!versionId) return false
  const target = GAME_VERSION_TO_TM_GROUP[versionId]
  if (!target) return false
  if (entry.gen !== target.gen || entry.gameGroup !== target.gameGroup) return false
  if (entry.id) {
    const allowedVersions = TM_ENTRY_ALLOWED_VERSIONS[entry.id]
    if (allowedVersions && !allowedVersions.has(versionId)) return false
  }
  return true
}

/**
 * 解析宝可梦详情页招式表 `extra` 字段中的 TM / TR / HM 编号。
 * 兼容“招式学习器01 / 招式学习器001 / 招式记录00 / 秘传学习器01 / TM149 / TR00 / HM01”等写法。
 */
export function parseTmCodeFromExtra(
  extra: string | undefined,
  gen?: number,
): { kind: TmKind; code: string; number: number } | null {
  if (!extra) return null
  const text = extra.normalize('NFKC')

  const patterns: Array<{ regex: RegExp; kind: TmKind }> = [
    { regex: /招式学习器\s*0*(\d+)/, kind: 'TM' },
    { regex: /招式(?:记录|纪录)\s*0*(\d+)/, kind: 'TR' },
    { regex: /秘传学习器\s*0*(\d+)/, kind: 'HM' },
    { regex: /\bTM\s*0*(\d+)/i, kind: 'TM' },
    { regex: /\bTR\s*0*(\d+)/i, kind: 'TR' },
    { regex: /\bHM\s*0*(\d+)/i, kind: 'HM' },
  ]

  for (const { regex, kind } of patterns) {
    const match = text.match(regex)
    if (!match) continue
    const num = Number.parseInt(match[1], 10)
    if (!Number.isFinite(num) || num < 0) continue
    const padWidth = kind === 'TM' && (gen === 9 || match[0].replace(/\D+/g, '').length >= 3) ? 3 : 2
    const code = `${kind}${String(num).padStart(padWidth, '0')}`
    return { kind, code, number: num }
  }

  return null
}

const ITEM_PINYIN_PROXY_CHAR: Readonly<Record<string, string>> = {
  饵: '耳',
  纪: '记',
  竞: '静',
  靛: '电',
  莓: '梅',
  蚕: '灿',
  蒲: '普',
  黍: '树',
  芝: '之',
  勿: '无',
  蕉: '焦',
  萄: '桃',
  葡: '普',
  榴: '流',
  啤: '皮',
  柑: '甘',
  荔: '力',
  岳: '月',
  檬: '梦',
  柠: '宁',
  禄: '路',
  柿: '石',
  玫: '梅',
  腰: '要',
  柚: '又',
  茄: '切',
  扁: '变',
  讲: '降',
  粽: '总',
  篷: '蓬',
  键: '剑',
  披: '皮',
  薰: '寻',
  靴: '雪',
  鞋: '谢',
  闲: '先',
  凭: '平',
  剩: '胜',
  骰: '头',
  苔: '太',
  膜: '魔',
  部: '布',
  套: '桃',
  靶: '八',
  凸: '突',
  房: '方',
  务: '无',
  绸: '丑',
  喉: '后',
  缺: '确',
  损: '隼',
  疑: '一',
  补: '布',
  蔻: '口',
  碗: '万',
  浑: '魂',
  胶: '交',
  膏: '高',
  执: '之',
  慎: '深',
  寞: '魔',
  敛: '连',
  踝: '坏',
  涟: '连',
  漪: '一',
  剂: '记',
  糕: '高',
  经: '精',
  验: '岩',
  淇: '奇',
  淋: '林',
  项: '向',
  厉: '力',
  芬: '分',
  釜: '福',
  饼: '冰',
  羹: '更',
  馒: '满',
  娑: '索',
  笋: '隼',
  琥: '虎',
  珀: '破',
  镯: '桌',
  摆: '白',
  簧: '黄',
  楔: '谢',
  硕: '说',
  滩: '炭',
  匿: '尼',
}

function toItemPinyinText(text: string): string {
  if (!text) return ''
  let out = ''
  for (const ch of text) {
    out += ITEM_PINYIN_PROXY_CHAR[ch] ?? ch
  }
  return out
}

function scoreSingleItemToken(
  item: ItemEntry,
  tokenRaw: string,
  extraSearchText?: string,
  extraNormalized?: string,
): number {
  const lower = tokenRaw.normalize('NFKC').toLowerCase()
  const norm = normalizeItemKey(tokenRaw)
  let best = 0

  // 1. 中文主名
  const normZh = normalizeItemKey(item.nameZh)
  if (norm && normZh === norm) {
    best = Math.max(best, 120)
  } else if (norm && normZh.startsWith(norm)) {
    best = Math.max(best, 102)
  } else if (item.nameZh.includes(tokenRaw) || (norm && normZh.includes(norm))) {
    best = Math.max(best, 88)
  }

  // 2. 拼音匹配（中文名与别名，兼容道具专属汉字补齐）
  const pyMain = Math.max(
    matchPinyinScore(tokenRaw, item.nameZh),
    matchPinyinScore(tokenRaw, toItemPinyinText(item.nameZh)),
  )
  if (pyMain > 0) {
    best = Math.max(best, 50 + Math.round(pyMain * 0.5))
  }

  // 3. 别名匹配
  if (item.aliases?.length) {
    for (const alias of item.aliases) {
      const normAlias = normalizeItemKey(alias)
      if (norm && normAlias === norm) {
        best = Math.max(best, 112)
      } else if (alias.includes(tokenRaw) || (norm && normAlias.includes(norm))) {
        best = Math.max(best, 85)
      }
      const pyAlias = Math.max(
        matchPinyinScore(tokenRaw, alias),
        matchPinyinScore(tokenRaw, toItemPinyinText(alias)),
      )
      if (pyAlias > 0) {
        best = Math.max(best, 46 + Math.round(pyAlias * 0.48))
      }
    }
  }

  // 4. 英文名 / ID / 日文名
  const lowerEn = (item.nameEn || '').toLowerCase()
  const lowerId = (item.id || '').toLowerCase()
  const lowerJa = (item.nameJa || '').toLowerCase()
  if (lowerId === lower || lowerEn === lower) {
    best = Math.max(best, 110)
  } else if (lowerEn.startsWith(lower) || lowerId.startsWith(lower)) {
    best = Math.max(best, 90)
  } else if (lowerEn.includes(lower) || lowerId.includes(lower) || (norm && normalizeItemKey(item.nameEn).includes(norm))) {
    best = Math.max(best, 76)
  }
  if (lowerJa && lowerJa.includes(lower)) {
    best = Math.max(best, 82)
  }

  // 5. 分类名 / 子分类 / 口味 / 自然之恩属性 / 混乱性格
  const catLabel = ITEM_CATEGORY_LABELS[item.category]
  if (catLabel.includes(tokenRaw) || (item.subCategory && item.subCategory.includes(tokenRaw))) {
    best = Math.max(best, 60)
  }
  if (item.berryInfo) {
    if (item.berryInfo.flavors?.some((f) => f.includes(tokenRaw))) {
      best = Math.max(best, 58)
    }
    if (item.berryInfo.naturalGiftType && item.berryInfo.naturalGiftType.includes(tokenRaw)) {
      best = Math.max(best, 56)
    }
    if (item.berryInfo.confusedNatures?.some((n) => n.includes(tokenRaw))) {
      best = Math.max(best, 56)
    }
  }

  // 6. 描述与对战效果
  if (
    item.desc.toLowerCase().includes(lower) ||
    (norm && normalizeItemKey(item.desc).includes(norm))
  ) {
    best = Math.max(best, 42)
  }
  if (
    item.battleEffect &&
    (item.battleEffect.toLowerCase().includes(lower) ||
      (norm && normalizeItemKey(item.battleEffect).includes(norm)))
  ) {
    best = Math.max(best, 46)
  }

  // 7. 获取途径商店 / 地点反查（权重低于名称/别名精确命中，高于未命中）
  if (extraSearchText) {
    if (extraSearchText.toLowerCase().includes(lower)) {
      best = Math.max(best, 52)
    } else if (norm && extraNormalized && extraNormalized.includes(norm)) {
      best = Math.max(best, 50)
    }
  }

  return best
}

/**
 * 计算道具与检索词的综合相关性得分（支持多词空格 AND、中文、别名、繁简、英日、拼音首字母/全拼、效果描述、商店与获取地点）。
 * 返回 0 表示不匹配。
 */
export function scoreItemSearch(
  item: ItemEntry,
  rawQuery: string,
  extraSearch?: { raw: string; normalized?: string } | string,
): number {
  const tokens = rawQuery
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (tokens.length === 0) return 1

  const extraRaw = typeof extraSearch === 'string' ? extraSearch : extraSearch?.raw
  const extraNorm =
    typeof extraSearch === 'string'
      ? normalizeItemKey(extraSearch)
      : extraSearch?.normalized ?? (extraRaw ? normalizeItemKey(extraRaw) : undefined)

  let total = 0
  for (const token of tokens) {
    const score = scoreSingleItemToken(item, token, extraRaw, extraNorm)
    if (score <= 0) return 0
    total += score
  }
  return Math.round(total / tokens.length)
}

function parseTmQueryCode(tokenRaw: string): { kind: TmKind | null; num: number } | null {
  const clean = tokenRaw.normalize('NFKC').trim()
  const withKind = clean.match(/^(TM|TR|HM)\s*0*(\d+)$/i)
  if (withKind) {
    return {
      kind: withKind[1].toUpperCase() as TmKind,
      num: Number.parseInt(withKind[2], 10),
    }
  }
  const zhKind = clean.match(/^(?:招式学习器|招式记录|招式纪录|秘传学习器)\s*0*(\d+)$/)
  if (zhKind) {
    const kind: TmKind = clean.startsWith('秘传')
      ? 'HM'
      : clean.includes('记录') || clean.includes('纪录')
        ? 'TR'
        : 'TM'
    return { kind, num: Number.parseInt(zhKind[1], 10) }
  }
  if (/^\d{1,3}$/.test(clean)) {
    return { kind: null, num: Number.parseInt(clean, 10) }
  }
  return null
}

function scoreSingleTmToken(entry: TmCatalogEntry, tokenRaw: string): number {
  const lower = tokenRaw.normalize('NFKC').toLowerCase()
  const norm = normalizeItemKey(tokenRaw)
  let best = 0

  // 1. 精确/归一编号匹配（兼容 TM1 / TM01 / TM001 / 149 / TR00 / HM01）
  const parsedCode = parseTmQueryCode(tokenRaw)
  if (parsedCode) {
    if (parsedCode.kind) {
      if (entry.kind === parsedCode.kind && entry.number === parsedCode.num) {
        best = Math.max(best, 130)
      }
    } else if (entry.number === parsedCode.num) {
      best = Math.max(best, 118)
    } else if (entry.code.toLowerCase().includes(lower)) {
      best = Math.max(best, 80)
    }
  } else if (entry.code.toLowerCase().includes(lower)) {
    best = Math.max(best, 95)
  }

  // 2. 招式中文名与拼音匹配
  const normMove = normalizeItemKey(entry.moveNameZh)
  if (norm && normMove === norm) {
    best = Math.max(best, 120)
  } else if (norm && normMove.startsWith(norm)) {
    best = Math.max(best, 100)
  } else if (entry.moveNameZh.includes(tokenRaw) || (norm && normMove.includes(norm))) {
    best = Math.max(best, 86)
  }
  const pyMove = matchPinyinScore(tokenRaw, entry.moveNameZh)
  if (pyMove > 0) {
    best = Math.max(best, 52 + Math.round(pyMove * 0.5))
  }

  // 3. 版本分组与获取途径/制作材料
  if (entry.gameGroup.toLowerCase().includes(lower)) {
    best = Math.max(best, 54)
  }
  if (
    entry.obtain.toLowerCase().includes(lower) ||
    (norm && normalizeItemKey(entry.obtain).includes(norm))
  ) {
    best = Math.max(best, 48)
  }

  return best
}

/**
 * 计算招式机条目的检索得分（支持编号如 TM149/149/TR00/HM01、招式名含拼音、版本分组、获取地点/材料）。
 * 返回 0 表示不匹配。
 */
export function scoreTmSearch(entry: TmCatalogEntry, rawQuery: string): number {
  const tokens = rawQuery
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (tokens.length === 0) return 1

  let total = 0
  for (const token of tokens) {
    const score = scoreSingleTmToken(entry, token)
    if (score <= 0) return 0
    total += score
  }
  return Math.round(total / tokens.length)
}
