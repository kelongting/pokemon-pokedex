/**
 * 道具获取途径离线数据加载器、WeakMap 派生索引与核心业务纯函数。
 *
 * 严格遵循：
 * - 独立于 public/data/items.json，按需懒加载 /data/item-acquisitions.json；
 * - 零 @/ 别名依赖，既兼容 Vite 构建，也支持 Node `node --test` 直接导入单元测试；
 * - 精确对齐 src/data/gameVersions.ts 的 39 个正作版本 ID。
 */

export type AcquisitionMethod =
  | 'shop'
  | 'exchange'
  | 'battle_facility'
  | 'pickup'
  | 'npc'
  | 'raid'
  | 'craft'
  | 'minigame'
  | 'farm'
  | 'other'

export type AcquisitionBucket = 'shop' | 'pickup' | 'repeatable' | 'wild' | 'other'

export type AcquisitionFilterKey =
  | 'all'
  | 'shop'
  | 'exchange'
  | 'pickup'
  | 'repeatable'
  | 'wild'

export type AcquisitionCurrency =
  | '₽'
  | 'BP'
  | 'LP'
  | 'W'
  | 'FP'
  | 'P'
  | '代币'
  | '矿石'
  | '碎片'

export type DlcName =
  | '碧之假面'
  | '蓝之圆盘'
  | '铠之孤岛'
  | '冠之雪原'
  | '异次元密阿雷'

export type VersionAvailabilityStatus =
  | 'buyable'
  | 'limited'
  | 'dlc_only'
  | 'counterpart_only'
  | 'unavailable'

export interface ItemPriceEntry {
  gen: number
  vg: string
  buy?: number
  sell?: number
  currency: AcquisitionCurrency
}

export interface ItemAcquisitionEntry {
  gen: number
  vg: string
  method: AcquisitionMethod
  repeatable?: boolean | null
  location: string
  shopKey?: string
  price?: number
  currency?: AcquisitionCurrency
  isDlc?: boolean
  dlcName?: DlcName
  condition?: string
  rawText?: string
  confidence?: 1 | 2 | 3
  locSpans?: Array<string | [string, number]>
  condLocSpans?: Array<string | [string, number]>
}

export interface ItemPickupAbilityEntry {
  gen: number
  vg: string
  levelRange: string
  chance: string
}

export interface NormalizedWildHolder {
  pokemonId: number
  formKey?: string
  vg: string
  chance: string
  isDlc?: boolean
  dlcName?: DlcName
}

export interface TimeCapsuleEntry {
  pokemonId: number
  vg: string
}

export interface ItemAcquisitionRecord {
  status: 'available' | 'text_only' | 'unobtainable'
  prices?: ItemPriceEntry[]
  entries?: ItemAcquisitionEntry[]
  pickupAbility?: ItemPickupAbilityEntry[]
  wildHolders?: NormalizedWildHolder[]
  timeCapsule?: TimeCapsuleEntry[]
  eventSummaryCount?: number
  fallbackNote?: string
}

export interface ItemAcquisitionsDataset {
  version: number
  source: string
  archiveDate: string
  itemCount: number
  coveredCount: number
  versionGroups: Record<string, string[]>
  locPool?: string[]
  items: Record<string, ItemAcquisitionRecord>
}

export interface MinimalGameVersion {
  id: string
  name: string
  shortName: string
  gen: number
  counterpartVersionId?: string
  accentColor: string
}

export interface MinimalItemRef {
  id: string
  nameZh: string
  category?: string
  gen?: number
}

export interface BestPriceInfo {
  price: number
  currency: AcquisitionCurrency
  location: string
  shopKey?: string
}

export interface BestSellInfo {
  price: number
  currency: AcquisitionCurrency
}

export const CURRENCY_ORDER: readonly AcquisitionCurrency[] = [
  '₽',
  'BP',
  'LP',
  'W',
  'FP',
  'P',
  '代币',
  '矿石',
  '碎片',
] as const

const VERSION_GEN_MAP: Readonly<Record<string, number>> = {
  scarlet: 9, violet: 9, 'legends-za': 9,
  'legends-arceus': 8, 'brilliant-diamond': 8, 'shining-pearl': 8, sword: 8, shield: 8,
  'lets-go-pikachu': 7, 'lets-go-eevee': 7, 'ultra-sun': 7, 'ultra-moon': 7, sun: 7, moon: 7,
  'omega-ruby': 6, 'alpha-sapphire': 6, x: 6, y: 6,
  'black-2': 5, 'white-2': 5, black: 5, white: 5,
  heartgold: 4, soulsilver: 4, platinum: 4, diamond: 4, pearl: 4,
  firered: 3, leafgreen: 3, emerald: 3, ruby: 3, sapphire: 3,
  crystal: 2, gold: 2, silver: 2,
  yellow: 1, red: 1, green: 1, blue: 1,
}

const CURRENCY_RANK = new Map<string, number>(
  CURRENCY_ORDER.map((c, idx) => [c, idx]),
)

export const METHOD_TO_BUCKET: Readonly<Record<AcquisitionMethod, AcquisitionBucket>> = {
  shop: 'shop',
  exchange: 'shop',
  battle_facility: 'shop',
  pickup: 'pickup',
  npc: 'pickup',
  raid: 'repeatable',
  craft: 'repeatable',
  minigame: 'repeatable',
  farm: 'repeatable',
  other: 'other',
}

export const ACQ_METHOD_LABELS: Readonly<Record<AcquisitionMethod, string>> = {
  shop: '商店直购',
  exchange: '点数/拍卖',
  battle_facility: '对战设施',
  pickup: '定点拾取',
  npc: 'NPC/任务',
  raid: '团体战',
  craft: '制作/合成',
  minigame: '小游戏/挖掘',
  farm: '种植/采集',
  other: '其他说明',
}

export const ACQ_BUCKET_LABELS: Readonly<Record<AcquisitionBucket, string>> = {
  shop: '商店购买 / 点数兑换',
  pickup: '定点拾取 / 剧情与 NPC 赠送',
  repeatable: '玩法产出 / 重复刷取',
  wild: '野生宝可梦携带',
  other: '其他说明',
}

export const ACQ_MASK = {
  SHOP: 1 << 0,
  EXCHANGE: 1 << 1,
  PICKUP: 1 << 2,
  REPEATABLE: 1 << 3,
  WILD: 1 << 4,
  DLC: 1 << 5,
  POSTGAME: 1 << 6,
  HAS_BASE_BUYABLE: 1 << 7,
  HAS_BASE_LIMITED: 1 << 8,
  HAS_ANY_DLC: 1 << 9,
} as const

export interface ItemVersionSummary {
  status: 'buyable' | 'limited' | 'dlc_only' | 'unavailable'
  methodMask: number
  bestBuyPrice?: BestPriceInfo
  bestSellPrice?: BestSellInfo
  hasFloatingShop: boolean
  entryCount: number
  baseEntryCount: number
  dlcEntryCount: number
  dlcNames: string[]
  pickupAbilityCount: number
  wildHolderCount: number
  maxWildChancePct: number
  topPreviewLines: string[]
}

export interface AcquisitionDerivedIndex {
  expandedGroups: Map<string, readonly string[]>
  byItemAndVersion: Map<string, Map<string, ItemVersionSummary>>
  anyVersionMaskByItem: Map<string, number>
  availableGensByItem: Map<string, readonly number[]>
  latestAvailableGenByItem: Map<string, number>
  latestPriceByItem: Map<string, BestPriceInfo>
  latestSellByItem: Map<string, BestSellInfo>
  hasAnyFloatingShopByItem: Map<string, boolean>
  searchBlobByItem: Map<string, { raw: string; normalized: string; shopKeys: readonly string[] }>
  itemsByShopKey: Map<string, readonly string[]>
}

export interface ResolvedVersionStatusResult {
  status: VersionAvailabilityStatus
  headline: string
  subline?: string
  counterpartIsDlcOnly?: boolean
  nearestAvailableGens: readonly number[]
  summary: ItemVersionSummary | null
  counterpartSummary: ItemVersionSummary | null
}

export interface VersionPairComparison {
  isIdentical: boolean
  sharedEntries: ItemAcquisitionEntry[]
  onlyAEntries: ItemAcquisitionEntry[]
  onlyBEntries: ItemAcquisitionEntry[]
  sharedPickupAbility: ItemPickupAbilityEntry[]
  onlyAPickupAbility: ItemPickupAbilityEntry[]
  onlyBPickupAbility: ItemPickupAbilityEntry[]
  sharedWildHolders: NormalizedWildHolder[]
  onlyAWildHolders: NormalizedWildHolder[]
  onlyBWildHolders: NormalizedWildHolder[]
}

let acqCache: ItemAcquisitionsDataset | null = null
let acqPromise: Promise<ItemAcquisitionsDataset> | null = null
const derivedIndexCache = new WeakMap<ItemAcquisitionsDataset, AcquisitionDerivedIndex>()

function normalizeSimple(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s·•\-—–()（）[\]【】《》「」『』、，,。；;：:!?！？'"“”‘’/\\]+/g, '')
}

export function formatPrice(price: number, currency: AcquisitionCurrency | string): string {
  const formatted = price.toLocaleString('en-US')
  if (currency === '₽') return `₽${formatted}`
  return `${formatted} ${currency}`
}

export function getCachedItemAcquisitions(): ItemAcquisitionsDataset | null {
  return acqCache
}

/**
 * 无损水合 compact-v1 紧凑数组格式为完整语义化对象（也向后兼容已展开的对象数组）。
 */
export function hydrateItemAcquisitionsDataset(raw: unknown): ItemAcquisitionsDataset {
  const doc = raw as Record<string, unknown>
  if (!doc || typeof doc !== 'object' || !doc.items || !doc.versionGroups) {
    throw new Error('道具获取途径数据格式异常。')
  }
  const isCompact = doc.format === 'compact-v1'
  const rawItems = doc.items as Record<string, Record<string, unknown>>
  const hydratedItems: Record<string, ItemAcquisitionRecord> = {}

  for (const [itemId, rawRec] of Object.entries(rawItems)) {
    const rec: ItemAcquisitionRecord = {
      status: (rawRec.status as ItemAcquisitionRecord['status']) ?? 'unobtainable',
    }
    if (Array.isArray(rawRec.prices)) {
      rec.prices = rawRec.prices.map((p): ItemPriceEntry => {
        if (isCompact && Array.isArray(p)) {
          const out: ItemPriceEntry = {
            gen: p[0] as number,
            vg: p[1] as string,
            currency: p[4] as AcquisitionCurrency,
          }
          if (typeof p[2] === 'number') out.buy = p[2]
          if (typeof p[3] === 'number') out.sell = p[3]
          return out
        }
        return p as ItemPriceEntry
      })
    }
    if (Array.isArray(rawRec.entries)) {
      rec.entries = rawRec.entries.map((e): ItemAcquisitionEntry => {
        if (isCompact && Array.isArray(e)) {
          const repRaw = e[3]
          const out: ItemAcquisitionEntry = {
            gen: e[0] as number,
            vg: e[1] as string,
            method: e[2] as AcquisitionMethod,
            repeatable: repRaw === 1 ? true : repRaw === 0 ? false : null,
            location: (e[4] as string) ?? '',
            confidence: (e[11] as 1 | 2 | 3 | undefined) ?? 1,
          }
          if (typeof e[5] === 'string') out.shopKey = e[5]
          if (typeof e[6] === 'number') out.price = e[6]
          if (typeof e[7] === 'string') out.currency = e[7] as AcquisitionCurrency
          if (typeof e[8] === 'string') {
            out.dlcName = e[8] as DlcName
            out.isDlc = true
          }
          if (typeof e[9] === 'string') out.condition = e[9]
          if (typeof e[10] === 'string') out.rawText = e[10]
          if (Array.isArray(e[12])) {
            out.locSpans = e[12] as Array<string | [string, number]>
          }
          if (Array.isArray(e[13])) {
            out.condLocSpans = e[13] as Array<string | [string, number]>
          }
          return out
        }
        return e as ItemAcquisitionEntry
      })
    }
    if (Array.isArray(rawRec.pickupAbility)) {
      rec.pickupAbility = rawRec.pickupAbility as ItemPickupAbilityEntry[]
    }
    if (Array.isArray(rawRec.wildHolders)) {
      rec.wildHolders = rawRec.wildHolders as NormalizedWildHolder[]
    }
    if (Array.isArray(rawRec.timeCapsule)) {
      rec.timeCapsule = rawRec.timeCapsule as TimeCapsuleEntry[]
    }
    if (typeof rawRec.eventSummaryCount === 'number' && rawRec.eventSummaryCount > 0) {
      rec.eventSummaryCount = rawRec.eventSummaryCount
    }
    if (typeof rawRec.fallbackNote === 'string' && rawRec.fallbackNote) {
      rec.fallbackNote = rawRec.fallbackNote
    }
    hydratedItems[itemId] = rec
  }

  const result: ItemAcquisitionsDataset = {
    version: Number(doc.version ?? 1),
    source: String(doc.source ?? '52poke-wiki'),
    archiveDate: String(doc.archiveDate ?? '2026-09-27'),
    itemCount: Number(doc.itemCount ?? Object.keys(hydratedItems).length),
    coveredCount: Number(doc.coveredCount ?? 0),
    versionGroups: doc.versionGroups as Record<string, string[]>,
    items: hydratedItems,
  }
  if (Array.isArray(doc.locPool)) {
    result.locPool = doc.locPool.filter((v): v is string => typeof v === 'string')
  }
  return result
}

export async function loadItemAcquisitions(force = false): Promise<ItemAcquisitionsDataset> {
  if (!force && acqCache) return acqCache
  if (!force && acqPromise) return acqPromise

  acqPromise = fetch('/data/item-acquisitions.json', {
    headers: { Accept: 'application/json' },
  })
    .then(async (res) => {
      const contentType = res.headers.get('content-type') ?? ''
      if (!res.ok) {
        throw new Error(`道具获取途径数据暂未就绪（HTTP ${res.status}）。`)
      }
      if (!contentType.includes('json')) {
        throw new Error('道具获取途径返回了非 JSON 内容，请确认离线数据文件已生成。')
      }
      const data = hydrateItemAcquisitionsDataset(await res.json())
      acqCache = data
      return data
    })
    .catch((err) => {
      acqPromise = null
      throw err
    })

  return acqPromise
}

function compareBestPrice(
  a: BestPriceInfo | undefined,
  b: BestPriceInfo,
): BestPriceInfo {
  if (!a) return b
  const ra = CURRENCY_RANK.get(a.currency) ?? 99
  const rb = CURRENCY_RANK.get(b.currency) ?? 99
  if (ra !== rb) return rb < ra ? b : a
  return b.price < a.price ? b : a
}

function parseChancePct(raw: string): number {
  const m = raw.match(/(\d+(?:\.\d+)?)/)
  return m ? Number.parseFloat(m[1]) : 0
}

function isPostgameCondition(text: string | undefined): boolean {
  if (!text) return false
  return /通关后|殿堂|二周目|名人堂|冠军后/.test(text)
}

function computeSummaryForVersion(
  record: ItemAcquisitionRecord,
  versionId: string,
  expandedGroups: Map<string, readonly string[]>,
): ItemVersionSummary | null {
  let methodMask = 0
  let bestBuyPrice: BestPriceInfo | undefined
  let bestSellPrice: BestSellInfo | undefined
  let hasFloatingShop = false
  let entryCount = 0
  let baseEntryCount = 0
  let dlcEntryCount = 0
  const dlcNameSet = new Set<string>()
  let pickupAbilityCount = 0
  let wildHolderCount = 0
  let maxWildChancePct = 0
  const previewLines: { priority: number; text: string }[] = []

  // 售出价
  for (const pr of record.prices ?? []) {
    const vers = expandedGroups.get(pr.vg)
    if (!vers || !vers.includes(versionId)) continue
    if (typeof pr.sell === 'number' && pr.sell > 0) {
      if (!bestSellPrice || pr.sell > bestSellPrice.price) {
        bestSellPrice = { price: pr.sell, currency: pr.currency }
      }
    }
  }

  for (const e of record.entries ?? []) {
    const vers = expandedGroups.get(e.vg)
    if (!vers || !vers.includes(versionId)) continue
    entryCount += 1
    const isDlc = Boolean(e.isDlc || e.dlcName)
    if (isDlc) {
      dlcEntryCount += 1
      methodMask |= ACQ_MASK.DLC | ACQ_MASK.HAS_ANY_DLC
      if (e.dlcName) dlcNameSet.add(e.dlcName)
    } else {
      baseEntryCount += 1
    }

    if (isPostgameCondition(e.condition) || isPostgameCondition(e.location)) {
      methodMask |= ACQ_MASK.POSTGAME
    }

    const isShopLike = e.method === 'shop'
    const isExchangeLike = e.method === 'exchange' || e.method === 'battle_facility'
    const isPickupLike = e.method === 'pickup' || e.method === 'npc'
    const isRepeatMethod =
      e.method === 'raid' ||
      e.method === 'craft' ||
      e.method === 'minigame' ||
      e.method === 'farm'

    if (isShopLike) methodMask |= ACQ_MASK.SHOP
    if (isExchangeLike) methodMask |= ACQ_MASK.EXCHANGE
    if (isPickupLike) methodMask |= ACQ_MASK.PICKUP
    if (isRepeatMethod) methodMask |= ACQ_MASK.REPEATABLE

    if ((isShopLike || isExchangeLike) && typeof e.price === 'number' && e.price > 0 && e.currency) {
      const candidate: BestPriceInfo = {
        price: e.price,
        currency: e.currency,
        location: e.shopKey ?? e.location,
        shopKey: e.shopKey,
      }
      bestBuyPrice = compareBestPrice(bestBuyPrice, candidate)
    } else if (isShopLike || isExchangeLike) {
      hasFloatingShop = true
    }

    // 判定本体可重复 / 本体限量
    if (!isDlc) {
      if (isShopLike || isExchangeLike || isRepeatMethod || e.repeatable === true) {
        methodMask |= ACQ_MASK.HAS_BASE_BUYABLE
      } else if (e.repeatable === false || (isPickupLike && (e.repeatable === null || e.repeatable === undefined))) {
        methodMask |= ACQ_MASK.HAS_BASE_LIMITED
      }
    }

    const prio = isDlc
      ? 60
      : isShopLike
        ? 10
        : isExchangeLike
          ? 20
          : isRepeatMethod
            ? 30
            : 40
    const priceSuffix =
      typeof e.price === 'number' && e.currency ? ` ${formatPrice(e.price, e.currency)}` : ''
    const dlcTag = isDlc && e.dlcName ? `[${e.dlcName}] ` : ''
    const lineLabel = `${dlcTag}${e.shopKey && e.location.length > 18 ? e.shopKey : e.location}${priceSuffix}`
    if (!previewLines.some((l) => l.text === lineLabel)) {
      previewLines.push({ priority: prio, text: lineLabel })
    }
  }

  for (const pa of record.pickupAbility ?? []) {
    const vers = expandedGroups.get(pa.vg)
    if (!vers || !vers.includes(versionId)) continue
    pickupAbilityCount += 1
    methodMask |= ACQ_MASK.REPEATABLE | ACQ_MASK.HAS_BASE_BUYABLE
    if (previewLines.length < 4) {
      previewLines.push({ priority: 45, text: `拾荒特性 Lv.${pa.levelRange} (${pa.chance})` })
    }
  }

  for (const wh of record.wildHolders ?? []) {
    const vers = expandedGroups.get(wh.vg)
    if (!vers || !vers.includes(versionId)) continue
    wildHolderCount += 1
    methodMask |= ACQ_MASK.WILD
    if (wh.isDlc) {
      methodMask |= ACQ_MASK.DLC | ACQ_MASK.HAS_ANY_DLC
      if (wh.dlcName) dlcNameSet.add(wh.dlcName)
    } else {
      methodMask |= ACQ_MASK.HAS_BASE_BUYABLE
    }
    const pct = parseChancePct(wh.chance)
    if (pct > maxWildChancePct) maxWildChancePct = pct
  }

  const totalSignal = entryCount + pickupAbilityCount + wildHolderCount
  if (totalSignal === 0 && !bestSellPrice) return null

  let status: ItemVersionSummary['status'] = 'unavailable'
  if ((methodMask & ACQ_MASK.HAS_BASE_BUYABLE) !== 0) {
    status = 'buyable'
  } else if ((methodMask & ACQ_MASK.HAS_BASE_LIMITED) !== 0) {
    status = 'limited'
  } else if ((methodMask & ACQ_MASK.HAS_ANY_DLC) !== 0) {
    status = 'dlc_only'
  }

  previewLines.sort((a, b) => a.priority - b.priority)

  return {
    status,
    methodMask,
    bestBuyPrice,
    bestSellPrice,
    hasFloatingShop,
    entryCount,
    baseEntryCount,
    dlcEntryCount,
    dlcNames: Array.from(dlcNameSet),
    pickupAbilityCount,
    wildHolderCount,
    maxWildChancePct,
    topPreviewLines: previewLines.slice(0, 3).map((l) => l.text),
  }
}

/**
 * 一次性基于 WeakMap 预构建 4 张查询索引（~2–4ms），后续筛选/搜索/反查均为 O(N) 内存查表。
 */
export function getAcquisitionDerivedIndex(
  dataset: ItemAcquisitionsDataset,
): AcquisitionDerivedIndex {
  const cached = derivedIndexCache.get(dataset)
  if (cached) return cached

  const expandedGroups = new Map<string, readonly string[]>()
  for (const [key, list] of Object.entries(dataset.versionGroups)) {
    expandedGroups.set(key, list)
  }

  const byItemAndVersion = new Map<string, Map<string, ItemVersionSummary>>()
  const anyVersionMaskByItem = new Map<string, number>()
  const availableGensByItem = new Map<string, readonly number[]>()
  const latestAvailableGenByItem = new Map<string, number>()
  const latestPriceByItem = new Map<string, BestPriceInfo>()
  const latestSellByItem = new Map<string, BestSellInfo>()
  const hasAnyFloatingShopByItem = new Map<string, boolean>()
  const searchBlobByItem = new Map<
    string,
    { raw: string; normalized: string; shopKeys: readonly string[] }
  >()
  const shopKeySets = new Map<string, Set<string>>()

  for (const [itemId, record] of Object.entries(dataset.items)) {
    const versionSet = new Set<string>()
    const genSet = new Set<number>()
    const rawParts: string[] = []
    const shopKeySet = new Set<string>()
    let anyMask = 0
    let latestPrice: { gen: number; info: BestPriceInfo } | undefined
    let latestSell: { gen: number; info: BestSellInfo } | undefined
    let anyFloating = false

    for (const pr of record.prices ?? []) {
      const vers = expandedGroups.get(pr.vg)
      if (vers) {
        for (const v of vers) versionSet.add(v)
      }
      if (typeof pr.sell === 'number' && pr.sell > 0) {
        if (!latestSell || pr.gen > latestSell.gen || (pr.gen === latestSell.gen && pr.sell > latestSell.info.price)) {
          latestSell = { gen: pr.gen, info: { price: pr.sell, currency: pr.currency } }
        }
      }
    }

    for (const e of record.entries ?? []) {
      const vers = expandedGroups.get(e.vg)
      if (vers) {
        for (const v of vers) versionSet.add(v)
      }
      genSet.add(e.gen)
      rawParts.push(e.location)
      if (e.rawText && e.rawText !== e.location) rawParts.push(e.rawText)
      if (e.condition) rawParts.push(e.condition)
      if (e.dlcName) rawParts.push(e.dlcName)
      if (e.shopKey) {
        rawParts.push(e.shopKey)
        shopKeySet.add(e.shopKey)
        let bucket = shopKeySets.get(e.shopKey)
        if (!bucket) {
          bucket = new Set<string>()
          shopKeySets.set(e.shopKey, bucket)
        }
        bucket.add(itemId)
      }

      if (e.method === 'shop') anyMask |= ACQ_MASK.SHOP
      if (e.method === 'exchange' || e.method === 'battle_facility') anyMask |= ACQ_MASK.EXCHANGE
      if (e.method === 'pickup' || e.method === 'npc') anyMask |= ACQ_MASK.PICKUP
      if (
        e.method === 'raid' ||
        e.method === 'craft' ||
        e.method === 'minigame' ||
        e.method === 'farm'
      ) {
        anyMask |= ACQ_MASK.REPEATABLE
      }
      if (e.isDlc || e.dlcName) anyMask |= ACQ_MASK.DLC
      if (isPostgameCondition(e.condition) || isPostgameCondition(e.location)) {
        anyMask |= ACQ_MASK.POSTGAME
      }

      if (
        (e.method === 'shop' || e.method === 'exchange' || e.method === 'battle_facility') &&
        typeof e.price === 'number' &&
        e.price > 0 &&
        e.currency
      ) {
        const info: BestPriceInfo = {
          price: e.price,
          currency: e.currency,
          location: e.shopKey ?? e.location,
          shopKey: e.shopKey,
        }
        if (
          !latestPrice ||
          e.gen > latestPrice.gen ||
          (e.gen === latestPrice.gen && compareBestPrice(latestPrice.info, info) === info)
        ) {
          latestPrice = { gen: e.gen, info }
        }
      } else if (
        e.method === 'shop' ||
        e.method === 'exchange' ||
        e.method === 'battle_facility'
      ) {
        anyFloating = true
      }
    }

    for (const pa of record.pickupAbility ?? []) {
      const vers = expandedGroups.get(pa.vg)
      if (vers) {
        for (const v of vers) versionSet.add(v)
      }
      genSet.add(pa.gen)
      anyMask |= ACQ_MASK.REPEATABLE
      rawParts.push('拾荒 捡拾')
    }

    for (const wh of record.wildHolders ?? []) {
      const vers = expandedGroups.get(wh.vg)
      if (vers) {
        for (const v of vers) {
          versionSet.add(v)
          const g = VERSION_GEN_MAP[v]
          if (g) genSet.add(g)
        }
      }
      anyMask |= ACQ_MASK.WILD
      if (wh.dlcName) {
        rawParts.push(wh.dlcName)
        anyMask |= ACQ_MASK.DLC
      }
    }

    if (record.fallbackNote) {
      rawParts.push(record.fallbackNote)
    }

    const verMap = new Map<string, ItemVersionSummary>()
    for (const vid of versionSet) {
      const summary = computeSummaryForVersion(record, vid, expandedGroups)
      if (summary) {
        verMap.set(vid, summary)
      }
    }

    // 若只有野生携带且没有显式 entries 的世代，依据已知版本补充可选世代列表
    const sortedGens = Array.from(genSet).sort((a, b) => b - a)
    byItemAndVersion.set(itemId, verMap)
    anyVersionMaskByItem.set(itemId, anyMask)
    availableGensByItem.set(itemId, sortedGens)
    if (sortedGens.length > 0) {
      latestAvailableGenByItem.set(itemId, sortedGens[0])
    }
    if (latestPrice) {
      latestPriceByItem.set(itemId, latestPrice.info)
    }
    if (latestSell) {
      latestSellByItem.set(itemId, latestSell.info)
    }
    hasAnyFloatingShopByItem.set(itemId, anyFloating)

    const dedupRaw = Array.from(new Set(rawParts.filter(Boolean))).join(' ')
    searchBlobByItem.set(itemId, {
      raw: dedupRaw,
      normalized: normalizeSimple(dedupRaw),
      shopKeys: Array.from(shopKeySet),
    })
  }

  const itemsByShopKey = new Map<string, readonly string[]>()
  for (const [k, set] of shopKeySets.entries()) {
    itemsByShopKey.set(k, Array.from(set))
  }

  const index: AcquisitionDerivedIndex = {
    expandedGroups,
    byItemAndVersion,
    anyVersionMaskByItem,
    availableGensByItem,
    latestAvailableGenByItem,
    latestPriceByItem,
    latestSellByItem,
    hasAnyFloatingShopByItem,
    searchBlobByItem,
    itemsByShopKey,
  }
  derivedIndexCache.set(dataset, index)
  return index
}

/**
 * 判断道具在指定游玩版本下的五类状态与结论文案（严格遵循 5 级优先级）。
 */
export function resolveItemVersionStatus(
  item: MinimalItemRef,
  record: ItemAcquisitionRecord | undefined,
  version: MinimalGameVersion,
  derived: AcquisitionDerivedIndex,
): ResolvedVersionStatusResult {
  const nearestAvailableGens = derived.availableGensByItem.get(item.id) ?? []
  const verMap = derived.byItemAndVersion.get(item.id)
  const summary = verMap?.get(version.id) ?? null
  const counterpartSummary = version.counterpartVersionId
    ? (verMap?.get(version.counterpartVersionId) ?? null)
    : null

  if (!record || record.status === 'unobtainable') {
    return {
      status: 'unavailable',
      headline: '官方游戏未实装常规获取途径',
      nearestAvailableGens,
      summary,
      counterpartSummary,
    }
  }

  if (summary) {
    if (summary.status === 'buyable') {
      const priceText = summary.bestBuyPrice
        ? ` · ${formatPrice(summary.bestBuyPrice.price, summary.bestBuyPrice.currency)}`
        : ''
      const headline =
        summary.bestBuyPrice && (summary.methodMask & (ACQ_MASK.SHOP | ACQ_MASK.EXCHANGE)) !== 0
          ? `《${version.shortName}》可直接购买/兑换${priceText}`
          : `《${version.shortName}》本版可重复获取`
      return {
        status: 'buyable',
        headline,
        nearestAvailableGens,
        summary,
        counterpartSummary,
      }
    }

    if (summary.status === 'limited') {
      return {
        status: 'limited',
        headline: `《${version.shortName}》仅限量获取（${summary.baseEntryCount} 处一次性/剧情，注意勿误售）`,
        nearestAvailableGens,
        summary,
        counterpartSummary,
      }
    }

    if (summary.status === 'dlc_only') {
      const dlcLabel = summary.dlcNames.length > 0 ? `（${summary.dlcNames.join(' / ')}）` : ''
      return {
        status: 'dlc_only',
        headline: `《${version.shortName}》需 DLC ${dlcLabel}获取`,
        nearestAvailableGens,
        summary,
        counterpartSummary,
      }
    }
  }

  // 对版独占判定
  if (
    version.counterpartVersionId &&
    counterpartSummary &&
    counterpartSummary.status !== 'unavailable'
  ) {
    const isDlcOnly = counterpartSummary.status === 'dlc_only'
    return {
      status: 'counterpart_only',
      headline: isDlcOnly ? '对版 DLC 独占 · 需联机携带交换' : '对版独占 · 需联机携带交换',
      counterpartIsDlcOnly: isDlcOnly,
      nearestAvailableGens,
      summary,
      counterpartSummary,
    }
  }

  // 未登场 / 暂未收录常规途径
  if (item.gen && version.gen < item.gen) {
    return {
      status: 'unavailable',
      headline: `第 ${item.gen} 世代新增道具，在《${version.shortName}》尚未登场`,
      nearestAvailableGens,
      summary,
      counterpartSummary,
    }
  }

  const subNotes: string[] = []
  if (record.timeCapsule && record.timeCapsule.length > 0 && version.gen === 2) {
    subNotes.push('可通过时光胶囊从第 1 世代携带传入')
  }
  if (record.eventSummaryCount && record.eventSummaryCount > 0) {
    subNotes.push(`历史共 ${record.eventSummaryCount} 条官方活动赠送记录`)
  }

  return {
    status: 'unavailable',
    headline: `《${version.shortName}》暂未收录常规获取途径`,
    subline: subNotes.length > 0 ? subNotes.join(' · ') : undefined,
    nearestAvailableGens,
    summary,
    counterpartSummary,
  }
}

function entryFingerprint(e: ItemAcquisitionEntry): string {
  return [
    e.method,
    e.location,
    e.price ?? '',
    e.currency ?? '',
    e.dlcName ?? '',
    e.repeatable === null || e.repeatable === undefined ? '' : e.repeatable ? '1' : '0',
    e.condition ?? '',
  ].join('|')
}

function pickupFingerprint(p: ItemPickupAbilityEntry): string {
  return `${p.levelRange}|${p.chance}`
}

function wildFingerprint(w: NormalizedWildHolder): string {
  return `${w.pokemonId}|${w.formKey ?? ''}|${w.chance}`
}

/**
 * 计算同世代双版本的获取途径交集（共有）与差集（各自独有）。
 */
export function buildVersionPairComparison(
  record: ItemAcquisitionRecord | undefined,
  versionAId: string,
  versionBId: string,
  dataset: ItemAcquisitionsDataset,
): VersionPairComparison {
  const empty: VersionPairComparison = {
    isIdentical: true,
    sharedEntries: [],
    onlyAEntries: [],
    onlyBEntries: [],
    sharedPickupAbility: [],
    onlyAPickupAbility: [],
    onlyBPickupAbility: [],
    sharedWildHolders: [],
    onlyAWildHolders: [],
    onlyBWildHolders: [],
  }
  if (!record) return empty

  const derived = getAcquisitionDerivedIndex(dataset)
  const containsVer = (vg: string, vid: string) =>
    derived.expandedGroups.get(vg)?.includes(vid) ?? false

  // Entries
  const aMap = new Map<string, ItemAcquisitionEntry>()
  const bMap = new Map<string, ItemAcquisitionEntry>()
  for (const e of record.entries ?? []) {
    const fp = entryFingerprint(e)
    if (containsVer(e.vg, versionAId) && !aMap.has(fp)) aMap.set(fp, e)
    if (containsVer(e.vg, versionBId) && !bMap.has(fp)) bMap.set(fp, e)
  }
  const sharedEntries: ItemAcquisitionEntry[] = []
  const onlyAEntries: ItemAcquisitionEntry[] = []
  const onlyBEntries: ItemAcquisitionEntry[] = []
  for (const [fp, e] of aMap.entries()) {
    if (bMap.has(fp)) sharedEntries.push(e)
    else onlyAEntries.push(e)
  }
  for (const [fp, e] of bMap.entries()) {
    if (!aMap.has(fp)) onlyBEntries.push(e)
  }

  // Pickup ability
  const paMap = new Map<string, ItemPickupAbilityEntry>()
  const pbMap = new Map<string, ItemPickupAbilityEntry>()
  for (const p of record.pickupAbility ?? []) {
    const fp = pickupFingerprint(p)
    if (containsVer(p.vg, versionAId) && !paMap.has(fp)) paMap.set(fp, p)
    if (containsVer(p.vg, versionBId) && !pbMap.has(fp)) pbMap.set(fp, p)
  }
  const sharedPickupAbility: ItemPickupAbilityEntry[] = []
  const onlyAPickupAbility: ItemPickupAbilityEntry[] = []
  const onlyBPickupAbility: ItemPickupAbilityEntry[] = []
  for (const [fp, p] of paMap.entries()) {
    if (pbMap.has(fp)) sharedPickupAbility.push(p)
    else onlyAPickupAbility.push(p)
  }
  for (const [fp, p] of pbMap.entries()) {
    if (!paMap.has(fp)) onlyBPickupAbility.push(p)
  }

  // Wild holders
  const waMap = new Map<string, NormalizedWildHolder>()
  const wbMap = new Map<string, NormalizedWildHolder>()
  for (const w of record.wildHolders ?? []) {
    const fp = wildFingerprint(w)
    if (containsVer(w.vg, versionAId) && !waMap.has(fp)) waMap.set(fp, w)
    if (containsVer(w.vg, versionBId) && !wbMap.has(fp)) wbMap.set(fp, w)
  }
  const sharedWildHolders: NormalizedWildHolder[] = []
  const onlyAWildHolders: NormalizedWildHolder[] = []
  const onlyBWildHolders: NormalizedWildHolder[] = []
  for (const [fp, w] of waMap.entries()) {
    if (wbMap.has(fp)) sharedWildHolders.push(w)
    else onlyAWildHolders.push(w)
  }
  for (const [fp, w] of wbMap.entries()) {
    if (!waMap.has(fp)) onlyBWildHolders.push(w)
  }

  const isIdentical =
    onlyAEntries.length === 0 &&
    onlyBEntries.length === 0 &&
    onlyAPickupAbility.length === 0 &&
    onlyBPickupAbility.length === 0 &&
    onlyAWildHolders.length === 0 &&
    onlyBWildHolders.length === 0

  return {
    isIdentical,
    sharedEntries,
    onlyAEntries,
    onlyBEntries,
    sharedPickupAbility,
    onlyAPickupAbility,
    onlyBPickupAbility,
    sharedWildHolders,
    onlyAWildHolders,
    onlyBWildHolders,
  }
}

/**
 * 判断某道具在指定版本口径（或全世代口径）下是否匹配获取途径筛选键。
 */
export function matchesAcquisitionFilter(
  itemId: string,
  filterKey: AcquisitionFilterKey,
  versionId: string | null | undefined,
  derived: AcquisitionDerivedIndex,
): boolean {
  if (filterKey === 'all') return true
  const mask = versionId
    ? (derived.byItemAndVersion.get(itemId)?.get(versionId)?.methodMask ?? 0)
    : (derived.anyVersionMaskByItem.get(itemId) ?? 0)

  switch (filterKey) {
    case 'shop':
      return (mask & ACQ_MASK.SHOP) !== 0
    case 'exchange':
      return (mask & ACQ_MASK.EXCHANGE) !== 0
    case 'pickup':
      return (mask & ACQ_MASK.PICKUP) !== 0
    case 'repeatable':
      return (mask & ACQ_MASK.REPEATABLE) !== 0
    case 'wild':
      return (mask & ACQ_MASK.WILD) !== 0
  }
}

/**
 * 四档多货币价格升序比较器（严禁跨货币换算）：
 * 桶 0：常规货币 ₽ 升序；
 * 桶 1：点数/特殊货币按 CURRENCY_ORDER 固定桶序，同桶内升序；
 * 桶 2：可购/兑换但价格浮动或未知；
 * 桶 3：当前口径不可购统一沉底。
 */
function getPriceSortTuple(
  itemId: string,
  versionId: string | null | undefined,
  derived: AcquisitionDerivedIndex,
): [number, number, number] {
  if (versionId) {
    const s = derived.byItemAndVersion.get(itemId)?.get(versionId)
    if (s?.bestBuyPrice) {
      const cRank = CURRENCY_RANK.get(s.bestBuyPrice.currency) ?? 99
      return [cRank === 0 ? 0 : 1, cRank, s.bestBuyPrice.price]
    }
    if (s?.hasFloatingShop) return [2, 0, 0]
    return [3, 0, 0]
  }

  const p = derived.latestPriceByItem.get(itemId)
  if (p) {
    const cRank = CURRENCY_RANK.get(p.currency) ?? 99
    return [cRank === 0 ? 0 : 1, cRank, p.price]
  }
  if (derived.hasAnyFloatingShopByItem.get(itemId)) return [2, 0, 0]
  return [3, 0, 0]
}

export function compareItemsByPriceAsc(
  a: MinimalItemRef,
  b: MinimalItemRef,
  versionId: string | null | undefined,
  derived: AcquisitionDerivedIndex,
): number {
  const ta = getPriceSortTuple(a.id, versionId, derived)
  const tb = getPriceSortTuple(b.id, versionId, derived)
  if (ta[0] !== tb[0]) return ta[0] - tb[0]
  if (ta[1] !== tb[1]) return ta[1] - tb[1]
  if (ta[2] !== tb[2]) return ta[2] - tb[2]
  return a.nameZh.localeCompare(b.nameZh, 'zh-CN')
}

/**
 * 在列表/卡片搜索命中商店或地点时，提取简洁的“命中途径：信使鸟包包 · ₽20,000”高亮提示。
 */
export function findMatchedAcquisitionHint(
  itemId: string,
  rawQuery: string,
  dataset: ItemAcquisitionsDataset | null,
  versionId?: string | null,
): string | null {
  if (!dataset) return null
  const q = rawQuery.trim()
  if (!q) return null
  const rec = dataset.items[itemId]
  if (!rec?.entries?.length) return null
  const derived = getAcquisitionDerivedIndex(dataset)
  const qLower = q.toLowerCase()
  const qNorm = normalizeSimple(q)

  const matchEntry = (e: ItemAcquisitionEntry): boolean => {
    const blob = `${e.shopKey ?? ''} ${e.location} ${e.rawText ?? ''} ${e.dlcName ?? ''}`
    return (
      blob.toLowerCase().includes(qLower) ||
      (qNorm.length > 0 && normalizeSimple(blob).includes(qNorm))
    )
  }

  let best: ItemAcquisitionEntry | undefined
  if (versionId) {
    best = rec.entries.find(
      (e) => (derived.expandedGroups.get(e.vg)?.includes(versionId) ?? false) && matchEntry(e),
    )
  }
  if (!best) {
    best = rec.entries.find(matchEntry)
  }
  if (!best) return null

  const label = best.shopKey && best.location.length > 16 ? best.shopKey : best.location
  const priceText =
    typeof best.price === 'number' && best.currency
      ? ` · ${formatPrice(best.price, best.currency)}`
      : ''
  return `${label}${priceText}`
}

/**
 * 生成单条获取途径的一键复制文案。
 */
export function formatAcquisitionCopyLine(
  itemName: string,
  versionLabel: string,
  entry: Pick<ItemAcquisitionEntry, 'location' | 'price' | 'currency' | 'dlcName' | 'condition'>,
): string {
  const dlcPart = entry.dlcName ? `[${entry.dlcName}] ` : ''
  const pricePart =
    typeof entry.price === 'number' && entry.currency
      ? ` - ${formatPrice(entry.price, entry.currency)}`
      : ''
  const condPart = entry.condition ? `（${entry.condition}）` : ''
  return `${itemName}｜《${versionLabel}》${dlcPart}${entry.location}${condPart}${pricePart}`
}
