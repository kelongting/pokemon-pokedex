/**
 * 培育、努力值（EV）、个体值（IV）与特殊进化离线引擎
 *
 * - 纯 TypeScript、零第三方依赖，复用 src/lib/natures.ts 的性格倍率与官方实数公式；
 * - 提供：
 *   1) 刷 EV 筛选排序（filterEvTargets）
 *   2) EV 培育预算与刷怪/洗点树果方案计算（calculateEvTrainingPlan / validateEvSpread）
 *   3) 实数逆推精确 IV 区间（inferIvRange / inferAllIvRanges）
 *   4) 孵蛋步数全世代计算（calculateHatchSteps）与官方遗传规则速查表（BREEDING_RULES_REFERENCE）
 *   5) evolution-index.json 与 ev-yields.json 按需加载缓存工具
 */

import {
  calcHpStat,
  calcOtherStat,
  getNatureMultiplier,
  type BattleStatKey,
  type NatureEntry,
} from './natures.ts'
import type { PokemonTypeZh } from '../types/pokemon.ts'

// ---------------------------------------------------------------------------
// 1. 数据结构定义（对应 evolution-index.json 与 ev-yields.json）
// ---------------------------------------------------------------------------

export type EvolutionCategory =
  | 'level'
  | 'stone'
  | 'item-use'
  | 'item-hold'
  | 'trade'
  | 'friendship'
  | 'move'
  | 'time'
  | 'weather'
  | 'location'
  | 'gender'
  | 'party'
  | 'special'

export const EVOLUTION_CATEGORY_ORDER: readonly EvolutionCategory[] = [
  'level',
  'stone',
  'item-use',
  'item-hold',
  'trade',
  'friendship',
  'move',
  'time',
  'weather',
  'location',
  'gender',
  'party',
  'special',
] as const

export const EVOLUTION_CATEGORY_LABELS: Record<EvolutionCategory, string> = {
  level: '等级提升',
  stone: '进化石',
  'item-use': '使用道具',
  'item-hold': '携带道具',
  trade: '通讯交换',
  friendship: '亲密度/友好度',
  move: '特定招式',
  time: '昼夜/时间',
  weather: '特定天气',
  location: '地点/地区',
  gender: '性别限定',
  party: '同行队伍',
  special: '特殊操作',
}

export interface EvolutionEdge {
  id: string
  fromId: number
  fromNameZh: string
  fromForm?: string
  fromTypes: PokemonTypeZh[]
  toId: number
  toNameZh: string
  toForm?: string
  toTypes: PokemonTypeZh[]
  condition: string
  categories: EvolutionCategory[]
  mentionedItems: string[]
  mentionedMoves: string[]
  singlePlayerAlt?: string
  isSpecial: boolean
}

export interface EvolutionIndexDataset {
  version: number
  generatedAt: string
  sourceNodesScanned?: number
  totalEdges: number
  specialEdgesCount: number
  regularLevelEdgesCount?: number
  categoryCounts: Record<EvolutionCategory, number>
  edges: EvolutionEdge[]
}

export type EvYieldMap = Record<BattleStatKey, number>

export interface EvYieldRecord {
  id: number
  paddedId: string
  nameZh: string
  formKey?: string
  formName?: string
  mediaId: number
  types: PokemonTypeZh[]
  evYield: EvYieldMap
  totalEv: number
  isPure: boolean
  primaryStat: BattleStatKey
  hatchCycles: number | null
  eggGroups: string[]
  genderRatio: string
  versionsByGen: Record<string, string[]>
}

export interface EvYieldsDataset {
  version: number
  generatedAt: string
  totalRecords: number
  baseSpeciesCount?: number
  formVariantCount?: number
  pureCount: number
  records: EvYieldRecord[]
}

// ---------------------------------------------------------------------------
// 2. 努力值道具/树果常量映射
// ---------------------------------------------------------------------------

export const MAX_SINGLE_EV = 252
export const MAX_TOTAL_EV = 510
export const DEFAULT_VITAMIN_PRICE = 10000
export const VITAMIN_EV_GAIN = 10
export const FEATHER_EV_GAIN = 1
export const EV_REDUCING_BERRY_DROP = 10

export const EV_STAT_ORDER: readonly BattleStatKey[] = [
  'hp',
  'atk',
  'def',
  'spa',
  'spd',
  'spe',
] as const

export interface EvStatMeta {
  stat: BattleStatKey
  labelZh: string
  shortLabelZh: string
  vitaminNameZh: string
  featherNameZh: string
  powerItemNameZh: string
  reducingBerryNameZh: string
}

export const EV_STAT_META: Record<BattleStatKey, EvStatMeta> = {
  hp: {
    stat: 'hp',
    labelZh: 'HP',
    shortLabelZh: 'HP',
    vitaminNameZh: 'HP增强剂',
    featherNameZh: '体力之羽',
    powerItemNameZh: '力量负重',
    reducingBerryNameZh: '榴石果',
  },
  atk: {
    stat: 'atk',
    labelZh: '攻击',
    shortLabelZh: '攻',
    vitaminNameZh: '攻击增强剂',
    featherNameZh: '肌力之羽',
    powerItemNameZh: '力量护腕',
    reducingBerryNameZh: '藻根果',
  },
  def: {
    stat: 'def',
    labelZh: '防御',
    shortLabelZh: '防',
    vitaminNameZh: '防御增强剂',
    featherNameZh: '抵抗之羽',
    powerItemNameZh: '力量腰带',
    reducingBerryNameZh: '比巴果',
  },
  spa: {
    stat: 'spa',
    labelZh: '特攻',
    shortLabelZh: '特攻',
    vitaminNameZh: '特攻增强剂',
    featherNameZh: '智力之羽',
    powerItemNameZh: '力量镜',
    reducingBerryNameZh: '哈密果',
  },
  spd: {
    stat: 'spd',
    labelZh: '特防',
    shortLabelZh: '特防',
    vitaminNameZh: '特防增强剂',
    featherNameZh: '精神之羽',
    powerItemNameZh: '力量束带',
    reducingBerryNameZh: '萄葡果',
  },
  spe: {
    stat: 'spe',
    labelZh: '速度',
    shortLabelZh: '速',
    vitaminNameZh: '速度增强剂',
    featherNameZh: '瞬发之羽',
    powerItemNameZh: '力量护踝',
    reducingBerryNameZh: '茄番果',
  },
}

// ---------------------------------------------------------------------------
// 3. 离线索引按需加载与缓存（与 natures.ts 一致）
// ---------------------------------------------------------------------------

let evoIndexCache: EvolutionIndexDataset | null = null
let evoIndexPromise: Promise<EvolutionIndexDataset> | null = null

let evYieldsCache: EvYieldsDataset | null = null
let evYieldsPromise: Promise<EvYieldsDataset> | null = null

export function clearEvolutionIndexCache(): void {
  evoIndexCache = null
  evoIndexPromise = null
}

export function clearEvYieldsCache(): void {
  evYieldsCache = null
  evYieldsPromise = null
}

export async function loadEvolutionIndex(force = false): Promise<EvolutionIndexDataset> {
  if (!force && evoIndexCache) return evoIndexCache
  if (!force && evoIndexPromise) return evoIndexPromise

  evoIndexPromise = fetch('/data/evolution-index.json', {
    headers: { Accept: 'application/json' },
  })
    .then(async (res) => {
      if (!res.ok) throw new Error(`特殊进化索引暂未就绪（HTTP ${res.status}）。`)
      const data = (await res.json()) as EvolutionIndexDataset
      if (!data || !Array.isArray(data.edges)) {
        throw new Error('特殊进化索引数据格式不完整。')
      }
      evoIndexCache = data
      return data
    })
    .catch((err) => {
      evoIndexPromise = null
      throw err
    })

  return evoIndexPromise
}

export async function loadEvYields(force = false): Promise<EvYieldsDataset> {
  if (!force && evYieldsCache) return evYieldsCache
  if (!force && evYieldsPromise) return evYieldsPromise

  evYieldsPromise = fetch('/data/ev-yields.json', {
    headers: { Accept: 'application/json' },
  })
    .then(async (res) => {
      if (!res.ok) throw new Error(`努力值刷点索引暂未就绪（HTTP ${res.status}）。`)
      const data = (await res.json()) as EvYieldsDataset
      if (!data || !Array.isArray(data.records)) {
        throw new Error('努力值刷点索引数据格式不完整。')
      }
      evYieldsCache = data
      return data
    })
    .catch((err) => {
      evYieldsPromise = null
      throw err
    })

  return evYieldsPromise
}

// ---------------------------------------------------------------------------
// 4. 刷 EV 筛选器（filterEvTargets）
// ---------------------------------------------------------------------------

export interface FilterEvTargetsOptions {
  stat: BattleStatKey
  /** 是否仅返回纯产出单一维度努力值的宝可梦（避免杂项 EV 污染） */
  pureOnly?: boolean
  /** 目标维度最低单次产出（1..3，默认 1） */
  minYield?: number
  /** 按世代筛选（1..9 或 'all'） */
  gen?: number | 'all'
  /** 按版本关键词筛选（如 '朱'、'紫'、'朱紫'、'剑'、'盾'、'BDSP'、'阿尔宙斯' 等） */
  versionKeyword?: string
  /** 搜索宝可梦中文名、形态名、编号、地点或蛋群 */
  search?: string
}

/** 常见版本俗称/缩写 -> 规范版本名列表（严格避免“红”误匹配“红宝石/火红”） */
const VERSION_ALIAS_MAP: Record<string, readonly string[]> = {
  sv: ['朱', '紫'],
  朱紫: ['朱', '紫'],
  scarlet: ['朱'],
  violet: ['紫'],
  swsh: ['剑', '盾'],
  剑盾: ['剑', '盾'],
  sword: ['剑'],
  shield: ['盾'],
  la: ['传说 阿尔宙斯'],
  pla: ['传说 阿尔宙斯'],
  阿尔宙斯: ['传说 阿尔宙斯'],
  传说阿尔宙斯: ['传说 阿尔宙斯'],
  za: ['传说 Z-A'],
  lza: ['传说 Z-A'],
  bdsp: ['晶灿钻石', '明亮珍珠'],
  珍钻复刻: ['晶灿钻石', '明亮珍珠'],
  lgpe: ["Let's Go！皮卡丘", "Let's Go！伊布"],
  去皮: ["Let's Go！皮卡丘"],
  去伊: ["Let's Go！伊布"],
  usum: ['究极之日', '究极之月'],
  究极日月: ['究极之日', '究极之月'],
  sm: ['太阳', '月亮'],
  日月: ['太阳', '月亮'],
  oras: ['欧米加红宝石', '阿尔法蓝宝石'],
  xy: ['X', 'Y'],
  bw2: ['黑2', '白2'],
  b2w2: ['黑2', '白2'],
  黑白2: ['黑2', '白2'],
  bw: ['黑', '白'],
  黑白: ['黑', '白'],
  hgss: ['心金', '魂银'],
  心金魂银: ['心金', '魂银'],
  dppt: ['钻石', '珍珠', '白金'],
  dp: ['钻石', '珍珠'],
  珍钻: ['钻石', '珍珠', '白金'],
  frlg: ['火红', '叶绿'],
  火红叶绿: ['火红', '叶绿'],
  rse: ['红宝石', '蓝宝石', '绿宝石'],
  rs: ['红宝石', '蓝宝石'],
  gsc: ['金', '银', '水晶版'],
  gs: ['金', '银'],
  rgby: ['红', '绿', '蓝', '皮卡丘'],
}

function extractEntryVersionTokens(entry: string): string[] {
  const colonIdx = entry.indexOf('：')
  const verPart = colonIdx >= 0 ? entry.slice(0, colonIdx) : entry
  return verPart
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)
}

function matchesVersionEntry(entry: string, rawKeyword: string): boolean {
  const trimmed = rawKeyword.trim()
  if (!trimmed) return true
  const compactKey = trimmed.replace(/[\s/·・\-_《》]/g, '').toLowerCase()
  const tokens = extractEntryVersionTokens(entry)

  // 1. 常见版本组合别名精确匹配
  const aliasTargets = VERSION_ALIAS_MAP[compactKey]
  if (aliasTargets) {
    return tokens.some((tok) => aliasTargets.includes(tok))
  }

  // 2. 支持用户用 `/` 或空格输入多个版本关键词（任一命中即符合）
  const queryParts = trimmed
    .split(/[/,，、\s]+/)
    .map((p) => p.trim())
    .filter(Boolean)

  for (const part of queryParts) {
    const partLower = part.toLowerCase()
    const mapped = VERSION_ALIAS_MAP[partLower]
    if (mapped && tokens.some((tok) => mapped.includes(tok))) {
      return true
    }
    // 严格版本名匹配（单字版本名如“红”“金”“黑”“朱”必须完整等于版本 token，避免“红”误伤“红宝石/火红”）
    if (tokens.some((tok) => tok.toLowerCase() === partLower)) {
      return true
    }
    // 长度 >= 2 的关键词允许子串匹配版本名或地点（例如输入“阿尔宙斯”、“蓝宝石”或具体地图名）
    if (part.length >= 2 && tokens.some((tok) => tok.toLowerCase().includes(partLower))) {
      return true
    }
  }
  return false
}

/**
 * 刷 EV 目标筛选器：
 * - 按目标维度努力值产出降序；
 * - 同产出下纯产出（isPure=true，无杂项污染）优先；
 * - 其次按总杂项更少（totalEv 升序）、图鉴编号升序、基础形态优先排列。
 */
export function filterEvTargets(
  records: readonly EvYieldRecord[],
  options: FilterEvTargetsOptions,
): EvYieldRecord[] {
  const stat = options.stat
  const minYield = Math.max(1, Math.floor(options.minYield ?? 1))
  const pureOnly = Boolean(options.pureOnly)
  const gen = options.gen ?? 'all'
  const versionKw = (options.versionKeyword ?? '').trim()
  const searchKw = (options.search ?? '').trim().toLowerCase()

  const filtered = records.filter((rec) => {
    const statYield = rec.evYield[stat] ?? 0
    if (statYield < minYield) return false
    if (pureOnly && !rec.isPure) return false

    if (gen !== 'all') {
      const genEntries = rec.versionsByGen[String(gen)]
      if (!genEntries || genEntries.length === 0) return false
      if (versionKw && !genEntries.some((entry) => matchesVersionEntry(entry, versionKw))) {
        return false
      }
    } else if (versionKw) {
      const allEntries = Object.values(rec.versionsByGen).flat()
      if (!allEntries.some((entry) => matchesVersionEntry(entry, versionKw))) {
        return false
      }
    }

    if (searchKw) {
      const haystacks: string[] = [
        rec.nameZh,
        rec.paddedId,
        String(rec.id),
        rec.formName ?? '',
        ...rec.types,
        ...rec.eggGroups,
      ]
      if (gen !== 'all') {
        haystacks.push(...(rec.versionsByGen[String(gen)] ?? []))
      } else {
        for (const list of Object.values(rec.versionsByGen)) {
          haystacks.push(...list)
        }
      }
      if (!haystacks.some((h) => h && h.toLowerCase().includes(searchKw))) {
        return false
      }
    }

    return true
  })

  filtered.sort((a, b) => {
    const ya = a.evYield[stat] ?? 0
    const yb = b.evYield[stat] ?? 0
    if (ya !== yb) return yb - ya
    if (a.isPure !== b.isPure) return a.isPure ? -1 : 1
    if (a.totalEv !== b.totalEv) return a.totalEv - b.totalEv
    if (a.id !== b.id) return a.id - b.id
    const aIsForm = a.formKey ? 1 : 0
    const bIsForm = b.formKey ? 1 : 0
    if (aIsForm !== bIsForm) return aIsForm - bIsForm
    return (a.formKey ?? '').localeCompare(b.formKey ?? '')
  })

  return filtered
}

// ---------------------------------------------------------------------------
// 5. EV 培育预算与方案计算器（calculateEvTrainingPlan）
// ---------------------------------------------------------------------------

export interface EvTrainingPlanOptions {
  /** 可选指定能力维度，用于自动填充对应的营养饮料/羽毛/护具/树果名称 */
  stat?: BattleStatKey
  /** 是否感染宝可病毒（战斗获取努力值 ×2，默认 false） */
  hasPokerus?: boolean
  /** 是否携带对应力量护具（Gen 7–9 为 +8，Gen 4–6 为 +4，默认 false） */
  powerItem?: boolean
  /** 单次击败目标宝可梦的基础努力值产出（1..3，默认 1） */
  battleYield?: number
  /** 单瓶营养饮料价格（默认 10,000 金币） */
  vitaminPrice?: number
  /** 所属世代（影响力量护具加成：Gen 7–9 为 +8，Gen 4–6 为 +4，默认 9） */
  gen?: number
}

export interface EvTrainingPlan {
  stat?: BattleStatKey
  statMeta?: EvStatMeta
  currentEv: number
  targetEv: number
  /** targetEv - currentEv；正数需提升、负数需清洗、0 已达标 */
  delta: number
  direction: 'increase' | 'decrease' | 'none'

  /** 方案一：最省钱精确营养饮料（10点/瓶）+ 羽毛（1点/根）组合 */
  vitamins: number
  feathers: number
  vitaminCost: number
  /** 仅纯用营养饮料（向上取整）对比数据，仅在需要增加时有意义 */
  vitaminsOnlyCount: number
  vitaminsOnlyCost: number
  /** 使用「饮料 + 羽毛」相对纯买饮料节省的金币（正数表示省钱或避免溢出） */
  savedByFeathers: number

  /** 方案二：实战打怪刷努力值（含力量护具与宝可病毒） */
  battleYield: number
  powerItemBonus: number
  pokerusMultiplier: 1 | 2
  evPerBattle: number
  /** 达到/覆盖目标所需的总战斗次数（向上取整） */
  battlesNeeded: number
  /** 保证不超过目标的整场战斗次数（向下取整） */
  exactBattles: number
  /** 整场战斗后剩余需用羽毛或摘护具微调的零头 EV（当 targetEv === 252 时封顶自动截断无需防超标） */
  remainderEvAfterExactBattles: number
  /** 若按 battlesNeeded 打满是否会正好精准命中（或 252 封顶自动截断） */
  battleHitsExactOrCap: boolean

  /** 方案三：洗旧努力值/超出回退所需的降努力值树果（每颗 -10，最低归 0） */
  berriesNeeded: number
  evAfterBerries: number
  /** 吃树果降过头后，若目标非 0 需用羽毛/战斗补回的 EV 点数 */
  refillEvAfterBerries: number
}

function clampInt(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min
  return Math.max(min, Math.min(max, Math.round(val)))
}

/**
 * 计算单项努力值从 currentEv 调整至 targetEv 的完整预算与实战方案：
 * 1. 营养饮料（10点/瓶，10,000金币）+ 羽毛（1点/根）最省钱精确配比；
 * 2. 力量护具（+8 / Gen4–6 +4）+ 宝可病毒（×2）的精确战斗次数；
 * 3. 超标清洗所需的降努力值树果（每颗 -10）及降过头回补量。
 */
export function calculateEvTrainingPlan(
  currentEv: number,
  targetEv: number,
  opts: EvTrainingPlanOptions = {},
): EvTrainingPlan {
  const curr = clampInt(currentEv, 0, MAX_SINGLE_EV)
  const target = clampInt(targetEv, 0, MAX_SINGLE_EV)
  const delta = target - curr
  const stat = opts.stat
  const statMeta = stat ? EV_STAT_META[stat] : undefined

  const vitaminPrice = Math.max(0, Math.round(opts.vitaminPrice ?? DEFAULT_VITAMIN_PRICE))
  const gen = opts.gen ?? 9
  const battleYield = Math.max(1, Math.round(opts.battleYield ?? 1))
  const powerItemBonus = opts.powerItem ? (gen <= 6 ? 4 : 8) : 0
  const pokerusMultiplier: 1 | 2 = opts.hasPokerus ? 2 : 1
  const evPerBattle = (battleYield + powerItemBonus) * pokerusMultiplier

  if (delta === 0) {
    return {
      stat,
      statMeta,
      currentEv: curr,
      targetEv: target,
      delta: 0,
      direction: 'none',
      vitamins: 0,
      feathers: 0,
      vitaminCost: 0,
      vitaminsOnlyCount: 0,
      vitaminsOnlyCost: 0,
      savedByFeathers: 0,
      battleYield,
      powerItemBonus,
      pokerusMultiplier,
      evPerBattle,
      battlesNeeded: 0,
      exactBattles: 0,
      remainderEvAfterExactBattles: 0,
      battleHitsExactOrCap: true,
      berriesNeeded: 0,
      evAfterBerries: curr,
      refillEvAfterBerries: 0,
    }
  }

  if (delta > 0) {
    const vitamins = Math.floor(delta / VITAMIN_EV_GAIN)
    const feathers = delta % VITAMIN_EV_GAIN
    const vitaminCost = vitamins * vitaminPrice
    const vitaminsOnlyCount = Math.ceil(delta / VITAMIN_EV_GAIN)
    const vitaminsOnlyCost = vitaminsOnlyCount * vitaminPrice
    const savedByFeathers = vitaminsOnlyCost - vitaminCost

    const battlesNeeded = Math.ceil(delta / evPerBattle)
    const exactBattles = Math.floor(delta / evPerBattle)
    const remainderEvAfterExactBattles = delta % evPerBattle
    const battleHitsExactOrCap =
      remainderEvAfterExactBattles === 0 || target === MAX_SINGLE_EV

    return {
      stat,
      statMeta,
      currentEv: curr,
      targetEv: target,
      delta,
      direction: 'increase',
      vitamins,
      feathers,
      vitaminCost,
      vitaminsOnlyCount,
      vitaminsOnlyCost,
      savedByFeathers,
      battleYield,
      powerItemBonus,
      pokerusMultiplier,
      evPerBattle,
      battlesNeeded,
      exactBattles,
      remainderEvAfterExactBattles,
      battleHitsExactOrCap,
      berriesNeeded: 0,
      evAfterBerries: curr,
      refillEvAfterBerries: 0,
    }
  }

  // delta < 0：超出目标或洗旧努力值，消耗对应降努力值树果（每颗 -10）
  const excess = -delta
  const berriesNeeded = Math.ceil(excess / EV_REDUCING_BERRY_DROP)
  const evAfterBerries = Math.max(0, curr - berriesNeeded * EV_REDUCING_BERRY_DROP)
  const refillEvAfterBerries = Math.max(0, target - evAfterBerries)

  return {
    stat,
    statMeta,
    currentEv: curr,
    targetEv: target,
    delta,
    direction: 'decrease',
    vitamins: 0,
    feathers: refillEvAfterBerries,
    vitaminCost: 0,
    vitaminsOnlyCount: 0,
    vitaminsOnlyCost: 0,
    savedByFeathers: 0,
    battleYield,
    powerItemBonus,
    pokerusMultiplier,
    evPerBattle,
    battlesNeeded: refillEvAfterBerries > 0 ? Math.ceil(refillEvAfterBerries / evPerBattle) : 0,
    exactBattles: refillEvAfterBerries > 0 ? Math.floor(refillEvAfterBerries / evPerBattle) : 0,
    remainderEvAfterExactBattles:
      refillEvAfterBerries > 0 ? refillEvAfterBerries % evPerBattle : 0,
    battleHitsExactOrCap:
      refillEvAfterBerries === 0 || refillEvAfterBerries % evPerBattle === 0,
    berriesNeeded,
    evAfterBerries,
    refillEvAfterBerries,
  }
}

export interface EvSpreadValidation {
  valid: boolean
  totalEv: number
  remainingEv: number
  overflowTotal: number
  overflowStats: BattleStatKey[]
  wastedRemainderStats: BattleStatKey[]
}

/** 校验 6 维努力值分配（单维 0..252、总和 ≤ 510，并标注非 4 倍数余数点） */
export function validateEvSpread(
  spread: Partial<Record<BattleStatKey, number>>,
): EvSpreadValidation {
  let totalEv = 0
  const overflowStats: BattleStatKey[] = []
  const wastedRemainderStats: BattleStatKey[] = []

  for (const stat of EV_STAT_ORDER) {
    const v = spread[stat] ?? 0
    if (v < 0 || v > MAX_SINGLE_EV || !Number.isFinite(v)) {
      overflowStats.push(stat)
    }
    const clean = Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0
    totalEv += clean
    if (clean % 4 !== 0) {
      wastedRemainderStats.push(stat)
    }
  }

  const overflowTotal = Math.max(0, totalEv - MAX_TOTAL_EV)
  return {
    valid: overflowStats.length === 0 && overflowTotal === 0,
    totalEv,
    remainingEv: Math.max(0, MAX_TOTAL_EV - totalEv),
    overflowTotal,
    overflowStats,
    wastedRemainderStats,
  }
}

// ---------------------------------------------------------------------------
// 6. 个体值（IV）实数逆推器（inferIvRange / inferAllIvRanges）
// ---------------------------------------------------------------------------

export interface InferIvRangeInput {
  baseStat: number
  statKey: BattleStatKey
  level: number
  observedStat: number
  ev?: number
  /** 直接传入性格倍率（0.9 / 1.0 / 1.1）；若省略但传了 nature 则自动查表 */
  natureMultiplier?: number
  /** 可选性格名或 NatureEntry，当 natureMultiplier 未指定时自动计算倍率 */
  nature?: NatureEntry | string | null
}

export interface IvInferenceResult {
  statKey: BattleStatKey
  valid: boolean
  minIv: number | null
  maxIv: number | null
  matchingIvs: number[]
  isExact: boolean
  possibleStatMin: number
  possibleStatMax: number
  natureMultiplier: number
  judgeLabel: string
  reason?: string
}

function getIvJudgeLabel(minIv: number | null, maxIv: number | null): string {
  if (minIv === null || maxIv === null) return '无合法匹配'
  if (minIv === maxIv) {
    if (minIv === 31) return '31（最棒 / V）'
    if (minIv === 30) return '30（了不起 / U）'
    if (minIv === 0) return '0（也许不行 / 0）'
    if (minIv >= 26) return `${minIv}（非常好）`
    if (minIv >= 16) return `${minIv}（相当好）`
    return `${minIv}（一般）`
  }
  return `${minIv}–${maxIv}`
}

/**
 * 个体值（IV）实数逆推器：
 * 给定种族值、能力项、等级、努力值、性格倍率与游戏内实数，
 * 反向枚举 0..31 全部整数个体值，严格复用 natures.ts 官方实数公式，返回精确合法 IV 区间。
 */
export function inferIvRange(input: InferIvRangeInput): IvInferenceResult {
  const { statKey } = input
  const baseStat = Math.floor(input.baseStat)
  const level = Math.floor(input.level)
  const observedStat = Math.floor(input.observedStat)
  const ev = Math.floor(input.ev ?? 0)

  const natureMultiplier =
    statKey === 'hp'
      ? 1.0
      : input.natureMultiplier !== undefined
        ? input.natureMultiplier
        : getNatureMultiplier(input.nature, statKey)

  if (!Number.isFinite(baseStat) || baseStat < 1) {
    return {
      statKey,
      valid: false,
      minIv: null,
      maxIv: null,
      matchingIvs: [],
      isExact: false,
      possibleStatMin: 0,
      possibleStatMax: 0,
      natureMultiplier,
      judgeLabel: '无合法匹配',
      reason: '种族值必须为正整数。',
    }
  }
  if (!Number.isFinite(level) || level < 1 || level > 100) {
    return {
      statKey,
      valid: false,
      minIv: null,
      maxIv: null,
      matchingIvs: [],
      isExact: false,
      possibleStatMin: 0,
      possibleStatMax: 0,
      natureMultiplier,
      judgeLabel: '无合法匹配',
      reason: '等级必须在 1–100 之间。',
    }
  }
  if (!Number.isFinite(ev) || ev < 0 || ev > MAX_SINGLE_EV) {
    return {
      statKey,
      valid: false,
      minIv: null,
      maxIv: null,
      matchingIvs: [],
      isExact: false,
      possibleStatMin: 0,
      possibleStatMax: 0,
      natureMultiplier,
      judgeLabel: '无合法匹配',
      reason: `努力值必须在 0–${MAX_SINGLE_EV} 之间。`,
    }
  }
  if (
    statKey !== 'hp' &&
    natureMultiplier !== 0.9 &&
    natureMultiplier !== 1.0 &&
    natureMultiplier !== 1.1
  ) {
    return {
      statKey,
      valid: false,
      minIv: null,
      maxIv: null,
      matchingIvs: [],
      isExact: false,
      possibleStatMin: 0,
      possibleStatMax: 0,
      natureMultiplier,
      judgeLabel: '无合法匹配',
      reason: '性格修正倍率必须为 0.9、1.0 或 1.1。',
    }
  }

  const compute = (iv: number): number =>
    statKey === 'hp'
      ? calcHpStat(baseStat, iv, ev, level)
      : calcOtherStat(baseStat, iv, ev, level, natureMultiplier)

  const possibleStatMin = compute(0)
  const possibleStatMax = compute(31)

  const matchingIvs: number[] = []
  for (let iv = 0; iv <= 31; iv++) {
    if (compute(iv) === observedStat) {
      matchingIvs.push(iv)
    }
  }

  if (matchingIvs.length === 0) {
    return {
      statKey,
      valid: false,
      minIv: null,
      maxIv: null,
      matchingIvs: [],
      isExact: false,
      possibleStatMin,
      possibleStatMax,
      natureMultiplier,
      judgeLabel: '无合法匹配',
      reason: `在 Lv.${level}、EV=${ev}、倍率 ${natureMultiplier}× 下，${EV_STAT_META[statKey].labelZh}合法实数范围为 ${possibleStatMin}–${possibleStatMax}，输入实数 ${observedStat} 不可能出现（请核对性格、薄荷修正或已投入的努力值）。`,
    }
  }

  const minIv = matchingIvs[0]
  const maxIv = matchingIvs[matchingIvs.length - 1]
  return {
    statKey,
    valid: true,
    minIv,
    maxIv,
    matchingIvs,
    isExact: matchingIvs.length === 1,
    possibleStatMin,
    possibleStatMax,
    natureMultiplier,
    judgeLabel: getIvJudgeLabel(minIv, maxIv),
  }
}

export interface InferAllIvRangesInput {
  baseStats: Record<BattleStatKey, number>
  level: number
  observedStats: Record<BattleStatKey, number>
  evs?: Partial<Record<BattleStatKey, number>>
  nature?: NatureEntry | string | null
}

export interface AllIvInferenceResult {
  allValid: boolean
  invalidStats: BattleStatKey[]
  totalEv: number
  evSpreadValid: boolean
  results: Record<BattleStatKey, IvInferenceResult>
}

/** 6 维批量逆推个体值区间，同时校验总努力值上限（≤ 510）并标记不可能组合 */
export function inferAllIvRanges(input: InferAllIvRangesInput): AllIvInferenceResult {
  const evValidation = validateEvSpread(input.evs ?? {})
  const results = {} as Record<BattleStatKey, IvInferenceResult>
  const invalidStats: BattleStatKey[] = []

  for (const statKey of EV_STAT_ORDER) {
    const mult = getNatureMultiplier(input.nature, statKey)
    const r = inferIvRange({
      baseStat: input.baseStats[statKey],
      statKey,
      level: input.level,
      observedStat: input.observedStats[statKey],
      ev: input.evs?.[statKey] ?? 0,
      natureMultiplier: mult,
    })
    results[statKey] = r
    if (!r.valid) {
      invalidStats.push(statKey)
    }
  }

  return {
    allValid: invalidStats.length === 0 && evValidation.valid,
    invalidStats,
    totalEv: evValidation.totalEv,
    evSpreadValid: evValidation.valid,
    results,
  }
}

// ---------------------------------------------------------------------------
// 7. 孵蛋步数计算器与官方遗传规则速查表
// ---------------------------------------------------------------------------

/** 具有孵蛋减半效果的特性（均已核对 abilities.json 官方简体名） */
export const HATCH_ACCELERATION_ABILITIES: readonly string[] = [
  '火焰之躯',
  '熔岩铠甲',
  '蒸汽机',
] as const

export interface GenHatchCycleSpec {
  gen: number
  label: string
  stepsPerCycle: number
  /** Gen 3/4 判定逻辑为周期归零后还需再触发 1 轮检查 */
  extraTriggerCycle: boolean
  note: string
}

/** 严格依据 52poke 百科《孵化周期》条目整理的各世代每周期步数 */
export const HATCH_CYCLE_SPECS_BY_GEN: readonly GenHatchCycleSpec[] = [
  { gen: 2, label: '第 2 世代（金/银/水晶）', stepsPerCycle: 256, extraTriggerCycle: false, note: '每 256 步减 1 周期；尚无火焰之躯加速。' },
  { gen: 3, label: '第 3 世代（红蓝绿宝石/火红叶绿）', stepsPerCycle: 256, extraTriggerCycle: true, note: '每 256 步判定，绿宝石起火焰之躯/熔岩铠甲生效。' },
  { gen: 4, label: '第 4 世代（珍钻白金/心金魂银/BDSP）', stepsPerCycle: 255, extraTriggerCycle: true, note: '每 255 步判定（特定纪念日降至 230 步）。' },
  { gen: 5, label: '第 5 世代（黑/白/黑2/白2）', stepsPerCycle: 257, extraTriggerCycle: false, note: '每 257 步减 1 周期（百科默认标注基准）。' },
  { gen: 6, label: '第 6 世代（X/Y/ORAS）', stepsPerCycle: 257, extraTriggerCycle: false, note: '每 257 步减 1 周期，可叠加 O 能量。' },
  { gen: 7, label: '第 7 世代（日月/究极日月）', stepsPerCycle: 256, extraTriggerCycle: false, note: '每 256 步减 1 周期，可叠加孵蛋碰碰。' },
  { gen: 8, label: '第 8 世代（剑/盾）', stepsPerCycle: 128, extraTriggerCycle: false, note: '每 128 步减 1 周期，蒸汽机同样触发减半。' },
  { gen: 9, label: '第 9 世代（朱/紫）', stepsPerCycle: 128, extraTriggerCycle: false, note: '每 128 步减 1 周期，可与蛋蛋力料理叠加提速。' },
] as const

export interface HatchStepsByGenEntry {
  gen: number
  label: string
  stepsPerCycle: number
  baseSteps: number
  effectiveSteps: number
  effectiveCycles: number
}

export interface HatchStepsResult {
  canHatch: boolean
  cycles: number | null
  gen: number
  hasFlameBody: boolean
  stepsPerCycle: number
  effectiveCycles: number | null
  baseSteps: number | null
  effectiveSteps: number | null
  stepsSaved: number
  accelerationAbilities: readonly string[]
  stepsByGen: HatchStepsByGenEntry[]
}

/**
 * 计算孵蛋所需步数：
 * - `cycles` 为孵化周期数（如 20）；若为 null 或 <= 0 则返回不可孵蛋状态；
 * - `hasFlameBody` 表示同行队伍含「火焰之躯 / 熔岩铠甲 / 蒸汽机」特性，使每周期减 2（有效周期向上取整减半）；
 * - `gen` 默认为 9（128 步/周期），同时输出 Gen 2–9 完整对照表方便跨世代查阅。
 */
export function calculateHatchSteps(
  cycles: number | null,
  hasFlameBody = false,
  gen = 9,
): HatchStepsResult {
  if (cycles === null || !Number.isFinite(cycles) || cycles <= 0) {
    return {
      canHatch: false,
      cycles: null,
      gen,
      hasFlameBody,
      stepsPerCycle: 128,
      effectiveCycles: null,
      baseSteps: null,
      effectiveSteps: null,
      stepsSaved: 0,
      accelerationAbilities: HATCH_ACCELERATION_ABILITIES,
      stepsByGen: [],
    }
  }

  const cleanCycles = Math.round(cycles)
  const stepsByGen: HatchStepsByGenEntry[] = HATCH_CYCLE_SPECS_BY_GEN.map((spec) => {
    // 第 2 世代不存在特性系统，火焰之躯不生效
    const accelActive = hasFlameBody && spec.gen >= 3
    const baseCycleCount = spec.extraTriggerCycle ? cleanCycles + 1 : cleanCycles
    const accelCycles = accelActive
      ? Math.max(1, Math.ceil(cleanCycles / 2)) + (spec.extraTriggerCycle ? 1 : 0)
      : baseCycleCount

    return {
      gen: spec.gen,
      label: spec.label,
      stepsPerCycle: spec.stepsPerCycle,
      baseSteps: baseCycleCount * spec.stepsPerCycle,
      effectiveSteps: accelCycles * spec.stepsPerCycle,
      effectiveCycles: accelCycles,
    }
  })

  const matched =
    stepsByGen.find((e) => e.gen === gen) ?? stepsByGen[stepsByGen.length - 1]

  return {
    canHatch: true,
    cycles: cleanCycles,
    gen: matched.gen,
    hasFlameBody,
    stepsPerCycle: matched.stepsPerCycle,
    effectiveCycles: matched.effectiveCycles,
    baseSteps: matched.baseSteps,
    effectiveSteps: matched.effectiveSteps,
    stepsSaved: Math.max(0, matched.baseSteps - matched.effectiveSteps),
    accelerationAbilities: HATCH_ACCELERATION_ABILITIES,
    stepsByGen,
  }
}

export type BreedingRuleCategory =
  | 'iv'
  | 'nature'
  | 'ability'
  | 'ball'
  | 'eggMove'
  | 'hatch'

export interface BreedingRuleItem {
  id: string
  category: BreedingRuleCategory
  title: string
  itemOrMechanic: string
  sinceGen: number
  summary: string
  pitfallNote?: string
}

/** 结构化遗传规则速查表（供孵蛋与培育中心直接展示） */
export const BREEDING_RULES_REFERENCE: readonly BreedingRuleItem[] = [
  {
    id: 'destiny-knot',
    category: 'iv',
    title: '红线锁定 5 项个体值',
    itemOrMechanic: '红线',
    sinceGen: 6,
    summary: '任意一方亲代携带「红线」时，子代从父母双方共 12 项个体值中随机继承 5 项（而非默认 3 项），第 6 项在 0–31 间随机生成。',
    pitfallNote: '双亲同时携带红线不会叠加为 6 项，只需一方携带即可，另一方可腾出位置带不变之石或力量护具。',
  },
  {
    id: 'power-items-iv',
    category: 'iv',
    title: '力量护具定向锁单项个体值',
    itemOrMechanic: '力量负重 / 护腕 / 腰带 / 镜 / 束带 / 护踝',
    sinceGen: 4,
    summary: '携带对应力量护具的亲代，必然将其对应维度的个体值（如 0 速、0 攻或 31 V）100% 遗传给子代。',
    pitfallNote: '与红线同用时，力量护具锁定的那 1 项占去红线 5 项名额中的 1 项，剩余 4 项再从其他 5 维随机继承。',
  },
  {
    id: 'everstone-nature-form',
    category: 'nature',
    title: '不变之石锁原生性格与地区形态',
    itemOrMechanic: '不变之石',
    sinceGen: 5,
    summary: '携带「不变之石」的亲代 100% 将自身性格遗传给子代；同时非本土地区形态（如在帕底亚孵阿罗拉六尾、洗翠卡蒂狗）必须由对应地区形态亲代携带不变之石才能保留该地区形态。',
    pitfallNote: '使用「薄荷」仅修改能力修正，不会改变原生性格——携带不变之石孵蛋仍严格按最初原生性格遗传！',
  },
  {
    id: 'hidden-ability',
    category: 'ability',
    title: '隐藏特性（梦特）60% 遗传规则',
    itemOrMechanic: '母方 / 雄性+百变怪',
    sinceGen: 6,
    summary: '母方拥有隐藏特性时，子代有 60% 概率继承梦特（40% 为普通特性）；雄性或无性别梦特宝可梦仅在「与百变怪配对」时才以 60% 概率遗传梦特。',
    pitfallNote: '普通特性宝可梦绝不会生出隐藏特性子代；非百变怪配对时雄性梦特无法遗传。',
  },
  {
    id: 'pokeball-inheritance',
    category: 'ball',
    title: '精灵球球种遗传（同种 50/50 · 异种随母方）',
    itemOrMechanic: '球种遗传',
    sinceGen: 7,
    summary: '同物种双亲（含不同地区形态）配对时，子代各 50% 概率继承父方或母方的精灵球；异种配对随母方；与百变怪配对时随非百变怪一方。',
    pitfallNote: '大师球、贵重球与奇异球无法通过孵蛋遗传，子代将自动降级为普通红白「精灵球」。',
  },
  {
    id: 'gen9-mirror-herb',
    category: 'eggMove',
    title: '第 9 世代野餐「模仿香草」跨蛋群直传蛋招式',
    itemOrMechanic: '模仿香草',
    sinceGen: 9,
    summary: '在《朱/紫》中无需同蛋群也无需生蛋：让目标宝可梦忘掉至少 1 个招式腾出空位并携带「模仿香草」，与任意已学会该招式的同伴一起开野餐（几秒后收摊），目标即可直接学会对应蛋招式！',
    pitfallNote: '不限性别、不限蛋群、甚至无性别/未发现蛋群只要该招在其蛋招式列表内也能直接习得；模仿香草不会被消耗。',
  },
  {
    id: 'same-species-daycare-transfer',
    category: 'eggMove',
    title: '第 8 世代寄放屋同种直接传蛋招',
    itemOrMechanic: '同种寄放传招',
    sinceGen: 8,
    summary: '在《剑/盾》与《BDSP》中，将两只同图鉴编号（进化阶段相同）的宝可梦同放寄放屋，若其中一方留有空招式格，另一方已掌握的蛋招式可直接跨性别传授给它。',
  },
  {
    id: 'hatch-acceleration',
    category: 'hatch',
    title: '孵蛋提速特性（步数减半）',
    itemOrMechanic: '火焰之躯 / 熔岩铠甲 / 蒸汽机',
    sinceGen: 3,
    summary: '同行队伍中携带拥有「火焰之躯」「熔岩铠甲」或「蒸汽机」特性的宝可梦时，每完成 1 个步数周期减少 2 点孵化周期，总步数直接减半。',
    pitfallNote: '多只提速特性宝可梦不会叠加；在《朱/紫》中可与三明治「蛋蛋力」叠加进一步大幅加快产蛋与孵化速度。',
  },
] as const
