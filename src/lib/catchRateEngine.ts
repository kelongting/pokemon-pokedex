import type {
  PokemonDetail,
  PokemonFormProfile,
  PokemonTypeZh,
} from '../types/pokemon.ts'

export type CatchGenGroup = 'gen1-2' | 'gen3-4' | 'gen5' | 'gen6-7' | 'gen8-9'

export type CatchStatus =
  | 'none'
  | 'sleep'
  | 'freeze'
  | 'paralysis'
  | 'burn'
  | 'poison'

export type PokeballCategory = 'standard' | 'tactical' | 'apricorn' | 'special'

export type PokeballId =
  | 'master'
  | 'poke'
  | 'great'
  | 'ultra'
  | 'luxury'
  | 'heal'
  | 'friend'
  | 'premier'
  | 'quick'
  | 'dusk'
  | 'timer'
  | 'repeat'
  | 'net'
  | 'dive'
  | 'nest'
  | 'dream'
  | 'heavy'
  | 'fast'
  | 'level'
  | 'lure'
  | 'moon'
  | 'love'
  | 'beast'

export interface CatchGenOption {
  value: CatchGenGroup
  label: string
  shortLabel: string
  formulaSummary: string
  supportsCritical: boolean
}

export interface PokedexTierOption {
  id: string
  label: string
  rangeText: string
  representativeCount: number
  multiplier: number
}

export interface PokeballMeta {
  id: PokeballId
  nameZh: string
  nameEn: string
  category: PokeballCategory
  introducedGen: number
  primaryColor: string
  secondaryColor: string
  accentColor: string
  bandColor: string
  shortCondition: string
  extraEffect?: string
}

export interface CatchTargetInfo {
  id?: number
  nameZh?: string
  /** 基础捕获率（1–255） */
  catchRate: number
  /** 真实体重（kg） */
  weightKg: number
  /** 属性列表 */
  types: PokemonTypeZh[]
  /** 速度种族值 */
  baseSpeed: number
  /** HP 种族值（用于按等级估算最大 HP，缺省按 80 估算） */
  baseHp?: number
  /** 是否为究极异兽 */
  isUltraBeast?: boolean
  /** 是否属于月之石进化链 */
  isMoonStoneFamily?: boolean
  /** 是否无性别（无性别无法触发甜蜜球异性 8×） */
  genderless?: boolean
}

export interface CatchSimulationInput {
  genGroup: CatchGenGroup
  target: CatchTargetInfo
  /** 目标剩余血量百分比（1–100）；当 isOneHp=true 时忽略此值，按精确 1 HP 计算 */
  hpPercent: number
  /** 刀背打 / 点到为止精确 1 HP 模式 */
  isOneHp?: boolean
  /** 目标异常状态 */
  status: CatchStatus
  /** 当前战斗回合数（>= 1） */
  turn: number
  /** 目标宝可梦等级（1–100） */
  targetLevel: number
  /** 我方出战宝可梦等级（1–100） */
  playerLevel: number
  /** 夜晚或洞窟场景（触发黑暗球） */
  isNightOrCave: boolean
  /** 水上冲浪 / 水下遭遇（触发潜水球） */
  isWaterEncounter: boolean
  /** 钓鱼遭遇（同时触发诱饵球与潜水球） */
  isFishing: boolean
  /** 图鉴已登录该物种（触发重复球） */
  isAlreadyCaught: boolean
  /** 我方与目标为同物种异性（触发甜蜜球） */
  isOppositeGender: boolean
  /** 已收服全国图鉴数量（决定 Gen 5–9 暴击捕获倍率） */
  pokedexCaughtCount: number
  /** Gen 8–9 捕获护符（使暴击捕获倍率翻倍） */
  hasCatchingCharm?: boolean
}

export interface BallCatchResult {
  meta: PokeballMeta
  /** 最终等效倍率（沉重球为按加减修正后换算的等效倍数，大师球为 Infinity） */
  effectiveMultiplier: number
  /** 倍率展示文案（如 "×5.0"、"+30 捕获率"、"必中"） */
  modifierText: string
  /** 沉重球专用：对基础捕获率的加减修正值 */
  catchRateDelta?: number
  /** 是否触发了该球的专属加成条件（常规球为 false，大师球为 true） */
  isTriggered: boolean
  /** 是否受到究极异兽普通球 0.1× 惩罚 */
  isUltraBeastPenalized: boolean
  /** 条件达成或未触发原因简明说明 */
  conditionNote: string
  /** 是否 100% 必中 */
  isGuaranteed: boolean
  /** 修正捕获率数值（沉重球增减后的基础捕获率） */
  effectiveCatchRate: number
  /** 公式中间捕获系数 a */
  modifiedA: number
  /** 普通 4 次摇晃单球捕获概率（0–1） */
  normalChance: number
  /** Gen 5–9 暴击捕获动画触发概率（0–1） */
  criticalTriggerChance: number
  /** 暴击捕获且成功锁球的联合概率（0–1） */
  criticalCaptureChance: number
  /** 综合单球捕获概率（含暴击捕获加权，0–1） */
  totalChance: number
  /** 达到 50% 累计成功率所需球数 */
  ballsFor50: number
  /** 达到 90% 累计成功率所需球数 */
  ballsFor90: number
  /** 达到 95% 累计成功率所需球数 */
  ballsFor95: number
  /** 平均期望耗球数（1 / totalChance） */
  expectedBalls: number
  /** 面向 Top 3 推荐卡片的简明理由 */
  recommendReason: string
}

export interface CatchSimulationSummary {
  input: CatchSimulationInput
  estimatedMaxHp: number
  currentHp: number
  effectiveHpPercent: number
  dexCritMultiplier: number
  /** 按综合单球捕获概率降序排列的全量 23 种球 */
  results: BallCatchResult[]
  /** 排除大师球后的 Top 3 最优实战球种推荐 */
  topRecommendations: BallCatchResult[]
}

/** 官方全部 16 只月之石进化链宝可梦全国图鉴编号（尼多兰/尼多朗/皮皮/胖丁/向尾喵/食梦梦家族） */
export const MOON_STONE_SPECIES_IDS = new Set<number>([
  29, 30, 31, 32, 33, 34, 35, 36, 39, 40, 173, 174, 300, 301, 517, 518,
])

/** 官方全部 11 只受究极球 5× 加成的究极异兽编号 */
export const ULTRA_BEAST_SPECIES_IDS = new Set<number>([
  793, 794, 795, 796, 797, 798, 799, 803, 804, 805, 806,
])

export const CATCH_GEN_OPTIONS: readonly CatchGenOption[] = [
  {
    value: 'gen1-2',
    label: 'Gen 1–2',
    shortLabel: 'Gen 1–2',
    formulaSummary: '怀旧简算：异常状态按固定加算（睡/冻 +10，麻/灼/毒 +5），无暴击捕获',
    supportsCritical: false,
  },
  {
    value: 'gen3-4',
    label: 'Gen 3–4',
    shortLabel: 'Gen 3–4',
    formulaSummary: '宝石 / 珍钻心金魂银：睡/冻 ×2.0，先机球 4×、黑暗球 3.5×，无暴击捕获',
    supportsCritical: false,
  },
  {
    value: 'gen5',
    label: 'Gen 5',
    shortLabel: 'Gen 5',
    formulaSummary: '黑白 / 黑2白2：睡/冻提升至 ×2.5，引入暴击捕获，先机球 5×、计时球 11 回合封顶 4×',
    supportsCritical: true,
  },
  {
    value: 'gen6-7',
    label: 'Gen 6–7',
    shortLabel: 'Gen 6–7',
    formulaSummary: 'XY / 日月口径：捕网与重复球升至 3.5×、黑暗球 3×（Gen 6 为 3.5×）、诱饵球 5×，支持究极球',
    supportsCritical: true,
  },
  {
    value: 'gen8-9',
    label: 'Gen 8–9',
    shortLabel: 'Gen 8–9',
    formulaSummary: '剑盾 / 朱紫最新口径：梦境球对睡眠目标 4×、黑暗球 3×、诱饵球 4×，支持暴击捕获与捕获护符',
    supportsCritical: true,
  },
]

export const POKEDEX_TIER_OPTIONS: readonly PokedexTierOption[] = [
  { id: 'tier-0', label: '0–30 只（×0.0）', rangeText: '0–30 只', representativeCount: 15, multiplier: 0 },
  { id: 'tier-1', label: '31–150 只（×0.5）', rangeText: '31–150 只', representativeCount: 100, multiplier: 0.5 },
  { id: 'tier-2', label: '151–300 只（×1.0）', rangeText: '151–300 只', representativeCount: 220, multiplier: 1.0 },
  { id: 'tier-3', label: '301–450 只（×1.5）', rangeText: '301–450 只', representativeCount: 380, multiplier: 1.5 },
  { id: 'tier-4', label: '451–600 只（×2.0）', rangeText: '451–600 只', representativeCount: 520, multiplier: 2.0 },
  { id: 'tier-5', label: '601+ 只（×2.5）', rangeText: '601+ 只', representativeCount: 650, multiplier: 2.5 },
]

export const POKEBALL_CATALOG: readonly PokeballMeta[] = [
  {
    id: 'master',
    nameZh: '大师球',
    nameEn: 'Master Ball',
    category: 'special',
    introducedGen: 1,
    primaryColor: '#7c3aed',
    secondaryColor: '#f8fafc',
    accentColor: '#ec4899',
    bandColor: '#1f2937',
    shortCondition: '必定捕获野生宝可梦（100% 必中）',
    extraEffect: '无视一切血量、状态与究极异兽抗性',
  },
  {
    id: 'quick',
    nameZh: '先机球',
    nameEn: 'Quick Ball',
    category: 'tactical',
    introducedGen: 4,
    primaryColor: '#0284c7',
    secondaryColor: '#f8fafc',
    accentColor: '#facc15',
    bandColor: '#1e293b',
    shortCondition: '第 1 回合投掷：Gen 5+ 为 5×，Gen 4 为 4×',
  },
  {
    id: 'dusk',
    nameZh: '黑暗球',
    nameEn: 'Dusk Ball',
    category: 'tactical',
    introducedGen: 4,
    primaryColor: '#15803d',
    secondaryColor: '#18181b',
    accentColor: '#ea580c',
    bandColor: '#09090b',
    shortCondition: '夜晚或洞窟中：Gen 7+ 为 3×，Gen 4–6 为 3.5×',
  },
  {
    id: 'timer',
    nameZh: '计时球',
    nameEn: 'Timer Ball',
    category: 'tactical',
    introducedGen: 3,
    primaryColor: '#f8fafc',
    secondaryColor: '#f8fafc',
    accentColor: '#dc2626',
    bandColor: '#18181b',
    shortCondition: '按战斗回合递增，Gen 5+ 第 11 回合封顶 4×',
  },
  {
    id: 'repeat',
    nameZh: '重复球',
    nameEn: 'Repeat Ball',
    category: 'tactical',
    introducedGen: 3,
    primaryColor: '#dc2626',
    secondaryColor: '#f8fafc',
    accentColor: '#facc15',
    bandColor: '#18181b',
    shortCondition: '图鉴已登录该物种：Gen 7+ 为 3.5×，Gen 3–6 为 3×',
  },
  {
    id: 'net',
    nameZh: '捕网球',
    nameEn: 'Net Ball',
    category: 'tactical',
    introducedGen: 3,
    primaryColor: '#0d9488',
    secondaryColor: '#f8fafc',
    accentColor: '#1e293b',
    bandColor: '#1e293b',
    shortCondition: '目标含水或虫属性：Gen 7+ 为 3.5×，Gen 3–6 为 3×',
  },
  {
    id: 'dive',
    nameZh: '潜水球',
    nameEn: 'Dive Ball',
    category: 'tactical',
    introducedGen: 3,
    primaryColor: '#2563eb',
    secondaryColor: '#e0f2fe',
    accentColor: '#38bdf8',
    bandColor: '#0f172a',
    shortCondition: '水上冲浪、水下或钓鱼遭遇：3.5×',
  },
  {
    id: 'nest',
    nameZh: '巢穴球',
    nameEn: 'Nest Ball',
    category: 'tactical',
    introducedGen: 3,
    primaryColor: '#65a30d',
    secondaryColor: '#fef9c3',
    accentColor: '#ca8a04',
    bandColor: '#365314',
    shortCondition: '目标等级 ≤ 30 时按 (41 − 等级) / 10 加成，最高 4×',
  },
  {
    id: 'dream',
    nameZh: '梦境球',
    nameEn: 'Dream Ball',
    category: 'tactical',
    introducedGen: 5,
    primaryColor: '#ec4899',
    secondaryColor: '#fdf2f8',
    accentColor: '#9333ea',
    bandColor: '#581c87',
    shortCondition: 'Gen 8+ 目标处于睡眠状态时 4×',
  },
  {
    id: 'heavy',
    nameZh: '沉重球',
    nameEn: 'Heavy Ball',
    category: 'apricorn',
    introducedGen: 2,
    primaryColor: '#475569',
    secondaryColor: '#e2e8f0',
    accentColor: '#38bdf8',
    bandColor: '#1e293b',
    shortCondition: '按真实体重分段加减基础捕获率（≥300kg 时 +30）',
  },
  {
    id: 'fast',
    nameZh: '速度球',
    nameEn: 'Fast Ball',
    category: 'apricorn',
    introducedGen: 2,
    primaryColor: '#ea580c',
    secondaryColor: '#f8fafc',
    accentColor: '#facc15',
    bandColor: '#1f2937',
    shortCondition: '目标基础速度种族值 ≥ 100 时 4×',
  },
  {
    id: 'level',
    nameZh: '等级球',
    nameEn: 'Level Ball',
    category: 'apricorn',
    introducedGen: 2,
    primaryColor: '#d97706',
    secondaryColor: '#fef3c7',
    accentColor: '#dc2626',
    bandColor: '#1c1917',
    shortCondition: '我方等级高于目标：>1倍 2× / ≥2倍 4× / ≥4倍 8×',
  },
  {
    id: 'lure',
    nameZh: '诱饵球',
    nameEn: 'Lure Ball',
    category: 'apricorn',
    introducedGen: 2,
    primaryColor: '#0284c7',
    secondaryColor: '#f8fafc',
    accentColor: '#ef4444',
    bandColor: '#0f172a',
    shortCondition: '钓鱼遭遇时：Gen 8–9 为 4×，Gen 7 为 5×，Gen 2–6 为 3×',
  },
  {
    id: 'moon',
    nameZh: '月亮球',
    nameEn: 'Moon Ball',
    category: 'apricorn',
    introducedGen: 2,
    primaryColor: '#1e3a8a',
    secondaryColor: '#f8fafc',
    accentColor: '#facc15',
    bandColor: '#0f172a',
    shortCondition: '目标属于月之石进化链时 4×',
  },
  {
    id: 'love',
    nameZh: '甜蜜球',
    nameEn: 'Love Ball',
    category: 'apricorn',
    introducedGen: 2,
    primaryColor: '#f472b6',
    secondaryColor: '#fff1f2',
    accentColor: '#fda4af',
    bandColor: '#9d174d',
    shortCondition: '己方与目标同物种且为异性时 8×',
  },
  {
    id: 'beast',
    nameZh: '究极球',
    nameEn: 'Beast Ball',
    category: 'special',
    introducedGen: 7,
    primaryColor: '#1d4ed8',
    secondaryColor: '#0f172a',
    accentColor: '#facc15',
    bandColor: '#38bdf8',
    shortCondition: '究极异兽专属 5×；非究极异兽倍率降至 0.1×',
  },
  {
    id: 'ultra',
    nameZh: '高级球',
    nameEn: 'Ultra Ball',
    category: 'standard',
    introducedGen: 1,
    primaryColor: '#1f2937',
    secondaryColor: '#f8fafc',
    accentColor: '#facc15',
    bandColor: '#111827',
    shortCondition: '全场景稳定 2× 倍率',
  },
  {
    id: 'great',
    nameZh: '超级球',
    nameEn: 'Great Ball',
    category: 'standard',
    introducedGen: 1,
    primaryColor: '#2563eb',
    secondaryColor: '#f8fafc',
    accentColor: '#ef4444',
    bandColor: '#1f2937',
    shortCondition: '全场景稳定 1.5× 倍率',
  },
  {
    id: 'poke',
    nameZh: '精灵球',
    nameEn: 'Poké Ball',
    category: 'standard',
    introducedGen: 1,
    primaryColor: '#dc2626',
    secondaryColor: '#f8fafc',
    accentColor: '#ffffff',
    bandColor: '#1f2937',
    shortCondition: '标准 1× 基准倍率',
  },
  {
    id: 'luxury',
    nameZh: '豪华球',
    nameEn: 'Luxury Ball',
    category: 'standard',
    introducedGen: 3,
    primaryColor: '#18181b',
    secondaryColor: '#27272a',
    accentColor: '#f59e0b',
    bandColor: '#dc2626',
    shortCondition: '1× 倍率',
    extraEffect: '捕获后更易提升亲密度',
  },
  {
    id: 'heal',
    nameZh: '治愈球',
    nameEn: 'Heal Ball',
    category: 'standard',
    introducedGen: 4,
    primaryColor: '#f472b6',
    secondaryColor: '#fdf2f8',
    accentColor: '#38bdf8',
    bandColor: '#fbbf24',
    shortCondition: '1× 倍率',
    extraEffect: '捕获后立即恢复满 HP、PP 与异常状态',
  },
  {
    id: 'friend',
    nameZh: '友友球',
    nameEn: 'Friend Ball',
    category: 'apricorn',
    introducedGen: 2,
    primaryColor: '#16a34a',
    secondaryColor: '#f8fafc',
    accentColor: '#ef4444',
    bandColor: '#14532d',
    shortCondition: '1× 倍率',
    extraEffect: '捕获后初始亲密度直接设为 150 / 200',
  },
  {
    id: 'premier',
    nameZh: '纪念球',
    nameEn: 'Premier Ball',
    category: 'standard',
    introducedGen: 3,
    primaryColor: '#f8fafc',
    secondaryColor: '#f1f5f9',
    accentColor: '#dc2626',
    bandColor: '#dc2626',
    shortCondition: '1× 倍率',
    extraEffect: '纯白纪念涂装与专属红光入场特效',
  },
]

const POKEBALL_MAP = new Map<PokeballId, PokeballMeta>(
  POKEBALL_CATALOG.map((ball) => [ball.id, ball]),
)

/** 同概率下的性价比 / 实用度排序权重（越小越靠前） */
const TIE_BREAK_PRIORITY: Record<PokeballId, number> = {
  master: 0,
  quick: 1,
  dusk: 2,
  timer: 3,
  repeat: 4,
  net: 5,
  dive: 6,
  nest: 7,
  dream: 8,
  beast: 9,
  poke: 10,
  great: 11,
  ultra: 12,
  premier: 13,
  luxury: 14,
  heal: 15,
  heavy: 16,
  fast: 17,
  level: 18,
  lure: 19,
  moon: 20,
  love: 21,
  friend: 22,
}

export function getPokeballMeta(ballId: PokeballId): PokeballMeta {
  const meta = POKEBALL_MAP.get(ballId)
  if (!meta) {
    throw new Error(`未知精灵球 ID: ${ballId}`)
  }
  return meta
}

/** 从类似 "3 （0.4%）" 或 "150" 解析 1–255 的合法捕获率整数 */
export function parseCatchRateValue(
  raw: string | number | undefined | null,
  fallback = 45,
): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.min(255, Math.max(1, Math.round(raw)))
  }
  if (typeof raw === 'string') {
    const match = raw.replace(/,/g, '').match(/(\d+)/)
    if (match) {
      const parsed = Number.parseInt(match[1], 10)
      if (Number.isFinite(parsed) && parsed > 0) {
        return Math.min(255, Math.max(1, parsed))
      }
    }
  }
  return Math.min(255, Math.max(1, Math.round(fallback)))
}

/** 从类似 "122.0kg" 或 "???.?kg" 解析正数体重（kg），无效时使用回退值 */
export function parseWeightKgValue(
  raw: string | number | undefined | null,
  fallback = 50,
): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw
  }
  if (typeof raw === 'string') {
    const match = raw.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/)
    if (match) {
      const parsed = Number.parseFloat(match[1])
      if (Number.isFinite(parsed) && parsed > 0) {
        return parsed
      }
    }
  }
  return fallback > 0 ? fallback : 50
}

export function isGenderlessRatio(raw: string | undefined | null): boolean {
  if (!raw) return false
  return raw.includes('无性别') || raw.includes('不明')
}

export function isMoonStoneSpecies(
  detail: Pick<PokemonDetail, 'id' | 'evolution'>,
): boolean {
  if (MOON_STONE_SPECIES_IDS.has(detail.id)) return true
  const nodes = detail.evolution?.nodes ?? []
  return nodes.some((node) => (node.conditionFromPrev ?? '').includes('月之石'))
}

/** 从项目本地离线 PokemonDetail + 当前形态提取精准捕获参数（含缺失字段平滑回退） */
export function extractCatchTargetFromDetail(
  detail: PokemonDetail,
  activeForm?: PokemonFormProfile | null,
): CatchTargetInfo {
  const baseCatchRate = parseCatchRateValue(detail.profile?.catchRate, 45)
  const formCatchRate = activeForm?.catchRate
    ? parseCatchRateValue(activeForm.catchRate, baseCatchRate)
    : baseCatchRate

  const baseWeight = parseWeightKgValue(detail.profile?.weight, 50)
  const formWeight = activeForm?.weight
    ? parseWeightKgValue(activeForm.weight, baseWeight)
    : baseWeight

  const types =
    activeForm?.types && activeForm.types.length > 0
      ? activeForm.types
      : detail.types && detail.types.length > 0
        ? detail.types
        : (['一般'] as PokemonTypeZh[])

  // 根据 activeForm.baseStatsIndex 取对应形态的速度与 HP 种族值
  const statSets = detail.battle?.baseStatsSets ?? []
  const statIdx =
    typeof activeForm?.baseStatsIndex === 'number' &&
    activeForm.baseStatsIndex >= 0 &&
    activeForm.baseStatsIndex < statSets.length
      ? activeForm.baseStatsIndex
      : 0
  const matchedStats = statSets[statIdx] ?? detail.baseStats

  const baseSpeed = matchedStats?.spe ?? detail.baseStats?.spe ?? 50
  const baseHp = matchedStats?.hp ?? detail.baseStats?.hp ?? 80

  const genderRaw = activeForm?.genderRatio || detail.profile?.genderRatio || detail.genderRatio
  const isUltraBeast =
    (detail.tags ?? []).some((t) => t.includes('究极异兽')) ||
    ULTRA_BEAST_SPECIES_IDS.has(detail.id)

  return {
    id: detail.id,
    nameZh: detail.nameZh,
    catchRate: formCatchRate,
    weightKg: formWeight,
    types,
    baseSpeed,
    baseHp,
    isUltraBeast,
    isMoonStoneFamily: isMoonStoneSpecies(detail),
    genderless: isGenderlessRatio(genderRaw),
  }
}

/** 估算目标在指定等级下的满 HP（按 31 个体、0 努力标准公式；脱壳忍者特殊固定 1 HP） */
export function estimateMaxHpAtLevel(baseHp: number, level: number): number {
  const lv = Math.min(100, Math.max(1, Math.round(level)))
  const safeBaseHp = Math.max(1, Math.round(baseHp))
  if (safeBaseHp === 1) return 1
  return Math.floor(((2 * safeBaseHp + 31) * lv) / 100) + lv + 10
}

/** 根据已收服图鉴数和世代计算 Gen 5–9 暴击捕获倍率 */
export function getPokedexCritMultiplier(
  caughtCount: number,
  genGroup: CatchGenGroup,
  hasCatchingCharm = false,
): number {
  if (genGroup === 'gen1-2' || genGroup === 'gen3-4') return 0
  const count = Math.max(0, Math.floor(caughtCount))
  let base = 0
  if (count > 600) base = 2.5
  else if (count > 450) base = 2.0
  else if (count > 300) base = 1.5
  else if (count > 150) base = 1.0
  else if (count > 30) base = 0.5
  else base = 0

  if (genGroup === 'gen8-9' && hasCatchingCharm) {
    return base * 2
  }
  return base
}

/** 映射到最近的图鉴档位 ID（用于 UI 下拉框同步） */
export function findPokedexTierForCount(caughtCount: number): PokedexTierOption {
  const count = Math.max(0, Math.floor(caughtCount))
  if (count > 600) return POKEDEX_TIER_OPTIONS[5]
  if (count > 450) return POKEDEX_TIER_OPTIONS[4]
  if (count > 300) return POKEDEX_TIER_OPTIONS[3]
  if (count > 150) return POKEDEX_TIER_OPTIONS[2]
  if (count > 30) return POKEDEX_TIER_OPTIONS[1]
  return POKEDEX_TIER_OPTIONS[0]
}

/** 计算给定单球综合捕获概率达到目标累计概率所需的球数 */
export function calculateRequiredBalls(
  singleBallChance: number,
  targetProbability: number,
): number {
  if (singleBallChance >= 1) return 1
  if (singleBallChance <= 0 || !Number.isFinite(singleBallChance)) {
    return Number.POSITIVE_INFINITY
  }
  if (targetProbability <= 0) return 1
  if (singleBallChance >= targetProbability) return 1
  return Math.max(
    1,
    Math.ceil(Math.log(1 - targetProbability) / Math.log(1 - singleBallChance)),
  )
}

interface BallModifierEvaluation {
  ballMultiplier: number
  catchRateDelta: number
  isTriggered: boolean
  isUltraBeastPenalized: boolean
  modifierText: string
  conditionNote: string
}

function formatMultiplier(val: number): string {
  if (!Number.isFinite(val)) return '必中'
  const rounded = Math.round(val * 100) / 100
  if (Number.isInteger(rounded)) return `×${rounded}`
  return `×${rounded.toFixed(rounded * 10 === Math.round(rounded * 10) ? 1 : 2)}`
}

function evaluateHeavyBallDelta(weightKg: number, genGroup: CatchGenGroup): number {
  // Gen 2 / Gen 4 早期分段（按 204.8 / 307.2 / 409.6 kg）
  if (genGroup === 'gen1-2' || genGroup === 'gen3-4') {
    if (weightKg >= 409.6) return 40
    if (weightKg >= 307.2) return 30
    if (weightKg >= 204.8) return 20
    if (weightKg < 102.4) return -20
    return 0
  }
  // Gen 7+ 官方最新分段（100 / 200 / 300 kg）
  if (weightKg >= 300) return 30
  if (weightKg >= 200) return 20
  if (weightKg >= 100) return 0
  return -20
}

function evaluateBallModifier(
  ballId: PokeballId,
  input: CatchSimulationInput,
): BallModifierEvaluation {
  const { genGroup, target } = input
  const isUB = Boolean(target.isUltraBeast)
  const turn = Math.max(1, Math.floor(input.turn))
  const targetLv = Math.min(100, Math.max(1, Math.floor(input.targetLevel)))
  const playerLv = Math.min(100, Math.max(1, Math.floor(input.playerLevel)))
  const isGen7Plus = genGroup === 'gen6-7' || genGroup === 'gen8-9'
  const isGen5Plus = genGroup === 'gen5' || isGen7Plus

  if (ballId === 'master') {
    return {
      ballMultiplier: Number.POSITIVE_INFINITY,
      catchRateDelta: 0,
      isTriggered: true,
      isUltraBeastPenalized: false,
      modifierText: '必中 100%',
      conditionNote: '100% 必定捕获，不受血量、状态或究极异兽抗性影响',
    }
  }

  if (ballId === 'beast') {
    if (isUB) {
      return {
        ballMultiplier: 5,
        catchRateDelta: 0,
        isTriggered: true,
        isUltraBeastPenalized: false,
        modifierText: '×5',
        conditionNote: '究极异兽专属加成 5×（远高于普通球的 0.1×）',
      }
    }
    return {
      ballMultiplier: 0.1,
      catchRateDelta: 0,
      isTriggered: false,
      isUltraBeastPenalized: false,
      modifierText: '×0.1',
      conditionNote: '非究极异兽目标，究极球倍率强制降至 0.1×',
    }
  }

  // 非大师球、非究极球在面对究极异兽时，倍率按 Gen 7–9 规则强制 0.1×
  if (isUB) {
    const heavyDelta = ballId === 'heavy' ? evaluateHeavyBallDelta(target.weightKg, genGroup) : 0
    return {
      ballMultiplier: 0.1,
      catchRateDelta: heavyDelta,
      isTriggered: false,
      isUltraBeastPenalized: true,
      modifierText: '×0.1',
      conditionNote: '究极异兽抗性：除究极球/大师球外，倍率统一降至 0.1×',
    }
  }

  switch (ballId) {
    case 'poke':
      return {
        ballMultiplier: 1,
        catchRateDelta: 0,
        isTriggered: false,
        isUltraBeastPenalized: false,
        modifierText: '×1',
        conditionNote: '标准基准精灵球',
      }

    case 'great':
      return {
        ballMultiplier: 1.5,
        catchRateDelta: 0,
        isTriggered: true,
        isUltraBeastPenalized: false,
        modifierText: '×1.5',
        conditionNote: '全场景稳定 1.5× 倍率',
      }

    case 'ultra':
      return {
        ballMultiplier: 2,
        catchRateDelta: 0,
        isTriggered: true,
        isUltraBeastPenalized: false,
        modifierText: '×2',
        conditionNote: '全场景稳定 2× 倍率',
      }

    case 'luxury':
      return {
        ballMultiplier: 1,
        catchRateDelta: 0,
        isTriggered: false,
        isUltraBeastPenalized: false,
        modifierText: '×1',
        conditionNote: '基础 1×，附加效果：亲密度更容易提升',
      }

    case 'heal':
      return {
        ballMultiplier: 1,
        catchRateDelta: 0,
        isTriggered: false,
        isUltraBeastPenalized: false,
        modifierText: '×1',
        conditionNote: '基础 1×，附加效果：捕获后自动回满 HP/PP 与异常',
      }

    case 'friend':
      return {
        ballMultiplier: 1,
        catchRateDelta: 0,
        isTriggered: false,
        isUltraBeastPenalized: false,
        modifierText: '×1',
        conditionNote: '基础 1×，附加效果：捕获后初始亲密度设为 150 / 200',
      }

    case 'premier':
      return {
        ballMultiplier: 1,
        catchRateDelta: 0,
        isTriggered: false,
        isUltraBeastPenalized: false,
        modifierText: '×1',
        conditionNote: '基础 1×，纯白纪念球外观与专属出场特效',
      }

    case 'quick': {
      const mult = isGen5Plus ? 5 : 4
      if (turn === 1) {
        return {
          ballMultiplier: mult,
          catchRateDelta: 0,
          isTriggered: true,
          isUltraBeastPenalized: false,
          modifierText: formatMultiplier(mult),
          conditionNote: `第 1 回合开局触发 ${mult}× 高倍率`,
        }
      }
      return {
        ballMultiplier: 1,
        catchRateDelta: 0,
        isTriggered: false,
        isUltraBeastPenalized: false,
        modifierText: '×1',
        conditionNote: `未触发（当前第 ${turn} 回合，仅第 1 回合生效 ${mult}×）`,
      }
    }

    case 'dusk': {
      // Gen 7+ 为 3×，Gen 4–6 为 3.5×
      const mult = isGen7Plus ? 3 : 3.5
      if (input.isNightOrCave) {
        return {
          ballMultiplier: mult,
          catchRateDelta: 0,
          isTriggered: true,
          isUltraBeastPenalized: false,
          modifierText: formatMultiplier(mult),
          conditionNote:
            genGroup === 'gen6-7'
              ? '夜晚/洞窟生效 3×（注：Gen 6 为 3.5×，Gen 7 起调整为 3×）'
              : `夜晚/洞窟场景生效 ${mult}×`,
        }
      }
      return {
        ballMultiplier: 1,
        catchRateDelta: 0,
        isTriggered: false,
        isUltraBeastPenalized: false,
        modifierText: '×1',
        conditionNote: `未触发（需开启“夜晚 / 洞窟”条件，生效时 ${mult}×）`,
      }
    }

    case 'timer': {
      const rawMult = isGen5Plus
        ? Math.min(4, 1 + (turn - 1) * (1229 / 4096))
        : Math.min(4, 1 + (turn - 1) / 10)
      const mult = Math.round(rawMult * 100) / 100
      const capTurn = isGen5Plus ? 11 : 31
      if (turn > 1) {
        return {
          ballMultiplier: rawMult,
          catchRateDelta: 0,
          isTriggered: true,
          isUltraBeastPenalized: false,
          modifierText: formatMultiplier(mult),
          conditionNote:
            turn >= capTurn
              ? `第 ${turn} 回合已达上限封顶 4×`
              : `第 ${turn} 回合生效 ${formatMultiplier(mult)}（第 ${capTurn} 回合封顶 4×）`,
        }
      }
      return {
        ballMultiplier: 1,
        catchRateDelta: 0,
        isTriggered: false,
        isUltraBeastPenalized: false,
        modifierText: '×1',
        conditionNote: `第 1 回合无加成（随回合提升，第 ${capTurn} 回合达 4×）`,
      }
    }

    case 'repeat': {
      const mult = isGen7Plus ? 3.5 : 3
      if (input.isAlreadyCaught) {
        return {
          ballMultiplier: mult,
          catchRateDelta: 0,
          isTriggered: true,
          isUltraBeastPenalized: false,
          modifierText: formatMultiplier(mult),
          conditionNote: `图鉴已登录该物种，触发 ${mult}× 倍率`,
        }
      }
      return {
        ballMultiplier: 1,
        catchRateDelta: 0,
        isTriggered: false,
        isUltraBeastPenalized: false,
        modifierText: '×1',
        conditionNote: `未触发（需图鉴已收服该物种，生效时 ${mult}×）`,
      }
    }

    case 'net': {
      const mult = isGen7Plus ? 3.5 : 3
      const matchedTypes = target.types.filter((t) => t === '水' || t === '虫')
      if (matchedTypes.length > 0) {
        return {
          ballMultiplier: mult,
          catchRateDelta: 0,
          isTriggered: true,
          isUltraBeastPenalized: false,
          modifierText: formatMultiplier(mult),
          conditionNote: `命中目标「${matchedTypes.join('/')}」属性，触发 ${mult}×`,
        }
      }
      return {
        ballMultiplier: 1,
        catchRateDelta: 0,
        isTriggered: false,
        isUltraBeastPenalized: false,
        modifierText: '×1',
        conditionNote: `未触发（仅对水/虫属性生效 ${mult}×）`,
      }
    }

    case 'dive': {
      if (input.isWaterEncounter || input.isFishing) {
        return {
          ballMultiplier: 3.5,
          catchRateDelta: 0,
          isTriggered: true,
          isUltraBeastPenalized: false,
          modifierText: '×3.5',
          conditionNote: input.isFishing
            ? '钓鱼属于水域遭遇，触发 3.5×'
            : '水上冲浪 / 水下遭遇，触发 3.5×',
        }
      }
      return {
        ballMultiplier: 1,
        catchRateDelta: 0,
        isTriggered: false,
        isUltraBeastPenalized: false,
        modifierText: '×1',
        conditionNote: '未触发（需水上冲浪、水下或钓鱼遭遇，生效时 3.5×）',
      }
    }

    case 'nest': {
      const maxLv = isGen5Plus ? 30 : 29
      if (targetLv <= maxLv) {
        const mult = isGen5Plus
          ? Math.max(1, (41 - targetLv) / 10)
          : Math.max(1, (40 - targetLv) / 10)
        return {
          ballMultiplier: mult,
          catchRateDelta: 0,
          isTriggered: mult > 1,
          isUltraBeastPenalized: false,
          modifierText: formatMultiplier(mult),
          conditionNote: `目标 Lv.${targetLv} 触发低等级加成 ${formatMultiplier(mult)}`,
        }
      }
      return {
        ballMultiplier: 1,
        catchRateDelta: 0,
        isTriggered: false,
        isUltraBeastPenalized: false,
        modifierText: '×1',
        conditionNote: `未触发（当前目标 Lv.${targetLv}，仅 Lv.${maxLv} 及以下生效）`,
      }
    }

    case 'dream': {
      if (genGroup !== 'gen8-9') {
        return {
          ballMultiplier: 1,
          catchRateDelta: 0,
          isTriggered: false,
          isUltraBeastPenalized: false,
          modifierText: '×1',
          conditionNote: 'Gen 8 起野外对睡眠目标生效 4×（当前世代无常规野外加成）',
        }
      }
      if (input.status === 'sleep') {
        return {
          ballMultiplier: 4,
          catchRateDelta: 0,
          isTriggered: true,
          isUltraBeastPenalized: false,
          modifierText: '×4',
          conditionNote: '目标处于睡眠状态，触发 Gen 8–9 专属 4×',
        }
      }
      return {
        ballMultiplier: 1,
        catchRateDelta: 0,
        isTriggered: false,
        isUltraBeastPenalized: false,
        modifierText: '×1',
        conditionNote: '未触发（仅目标处于睡眠状态时生效 4×，冰冻不触发）',
      }
    }

    case 'heavy': {
      const delta = evaluateHeavyBallDelta(target.weightKg, genGroup)
      const sign = delta > 0 ? `+${delta}` : `${delta}`
      const effectiveRate = Math.min(255, Math.max(1, target.catchRate + delta))
      const eqMult = effectiveRate / Math.max(1, target.catchRate)
      if (delta > 0) {
        return {
          ballMultiplier: 1,
          catchRateDelta: delta,
          isTriggered: true,
          isUltraBeastPenalized: false,
          modifierText: `${sign} 捕获率`,
          conditionNote: `体重 ${target.weightKg.toFixed(1)}kg，捕获率 ${target.catchRate} → ${effectiveRate}（等效 ${formatMultiplier(eqMult)}）`,
        }
      }
      if (delta < 0) {
        return {
          ballMultiplier: 1,
          catchRateDelta: delta,
          isTriggered: false,
          isUltraBeastPenalized: false,
          modifierText: `${sign} 捕获率`,
          conditionNote: `体重仅 ${target.weightKg.toFixed(1)}kg（过轻惩罚），捕获率 ${target.catchRate} → ${effectiveRate}`,
        }
      }
      return {
        ballMultiplier: 1,
        catchRateDelta: 0,
        isTriggered: false,
        isUltraBeastPenalized: false,
        modifierText: '+0 捕获率',
        conditionNote: `体重 ${target.weightKg.toFixed(1)}kg（中量级无增减，≥200kg 起加分）`,
      }
    }

    case 'fast': {
      if (target.baseSpeed >= 100) {
        return {
          ballMultiplier: 4,
          catchRateDelta: 0,
          isTriggered: true,
          isUltraBeastPenalized: false,
          modifierText: '×4',
          conditionNote: `速度种族值 ${target.baseSpeed} ≥ 100，触发 4×`,
        }
      }
      return {
        ballMultiplier: 1,
        catchRateDelta: 0,
        isTriggered: false,
        isUltraBeastPenalized: false,
        modifierText: '×1',
        conditionNote: `未触发（速度种族值 ${target.baseSpeed}，需 ≥ 100 才触发 4×）`,
      }
    }

    case 'level': {
      if (playerLv >= targetLv * 4) {
        return {
          ballMultiplier: 8,
          catchRateDelta: 0,
          isTriggered: true,
          isUltraBeastPenalized: false,
          modifierText: '×8',
          conditionNote: `我方 Lv.${playerLv} ≥ 目标 Lv.${targetLv} 的 4 倍，触发顶格 8×`,
        }
      }
      if (playerLv >= targetLv * 2) {
        return {
          ballMultiplier: 4,
          catchRateDelta: 0,
          isTriggered: true,
          isUltraBeastPenalized: false,
          modifierText: '×4',
          conditionNote: `我方 Lv.${playerLv} ≥ 目标 Lv.${targetLv} 的 2 倍，触发 4×`,
        }
      }
      if (playerLv > targetLv) {
        return {
          ballMultiplier: 2,
          catchRateDelta: 0,
          isTriggered: true,
          isUltraBeastPenalized: false,
          modifierText: '×2',
          conditionNote: `我方 Lv.${playerLv} 高于目标 Lv.${targetLv}，触发 2×`,
        }
      }
      return {
        ballMultiplier: 1,
        catchRateDelta: 0,
        isTriggered: false,
        isUltraBeastPenalized: false,
        modifierText: '×1',
        conditionNote: `未触发（我方 Lv.${playerLv} 需高于目标 Lv.${targetLv}）`,
      }
    }

    case 'lure': {
      const mult = genGroup === 'gen6-7' ? 5 : genGroup === 'gen8-9' ? 4 : 3
      if (input.isFishing) {
        return {
          ballMultiplier: mult,
          catchRateDelta: 0,
          isTriggered: true,
          isUltraBeastPenalized: false,
          modifierText: formatMultiplier(mult),
          conditionNote: `钓鱼遭遇触发 ${mult}×（Gen 7 为 5×，Gen 8–9 为 4×）`,
        }
      }
      return {
        ballMultiplier: 1,
        catchRateDelta: 0,
        isTriggered: false,
        isUltraBeastPenalized: false,
        modifierText: '×1',
        conditionNote: `未触发（仅钓鱼遭遇生效 ${mult}×）`,
      }
    }

    case 'moon': {
      if (target.isMoonStoneFamily) {
        return {
          ballMultiplier: 4,
          catchRateDelta: 0,
          isTriggered: true,
          isUltraBeastPenalized: false,
          modifierText: '×4',
          conditionNote: '目标属于月之石进化链，触发 4×',
        }
      }
      return {
        ballMultiplier: 1,
        catchRateDelta: 0,
        isTriggered: false,
        isUltraBeastPenalized: false,
        modifierText: '×1',
        conditionNote: '未触发（仅对皮皮/胖丁/尼多家族等月之石进化链生效 4×）',
      }
    }

    case 'love': {
      if (target.genderless) {
        return {
          ballMultiplier: 1,
          catchRateDelta: 0,
          isTriggered: false,
          isUltraBeastPenalized: false,
          modifierText: '×1',
          conditionNote: '目标为无性别宝可梦，无法触发异性 8× 加成',
        }
      }
      if (input.isOppositeGender) {
        return {
          ballMultiplier: 8,
          catchRateDelta: 0,
          isTriggered: true,
          isUltraBeastPenalized: false,
          modifierText: '×8',
          conditionNote: '己方出战同物种异性宝可梦，触发顶格 8×',
        }
      }
      return {
        ballMultiplier: 1,
        catchRateDelta: 0,
        isTriggered: false,
        isUltraBeastPenalized: false,
        modifierText: '×1',
        conditionNote: '未触发（需己方出战同物种异性宝可梦才生效 8×）',
      }
    }
  }
}

function getStatusMultiplier(status: CatchStatus, genGroup: CatchGenGroup): number {
  if (status === 'none') return 1
  if (status === 'sleep' || status === 'freeze') {
    return genGroup === 'gen3-4' ? 2.0 : 2.5
  }
  return 1.5
}

function getGen12StatusBonus(status: CatchStatus): number {
  if (status === 'sleep' || status === 'freeze') return 10
  if (status === 'paralysis' || status === 'burn' || status === 'poison') return 5
  return 0
}

function buildRecommendReason(
  meta: PokeballMeta,
  evalMod: BallModifierEvaluation,
  ballsFor90: number,
  totalChance: number,
): string {
  if (meta.id === 'master') return '必中 100%，适合极稀有闪光或高风险自爆神兽兜底'
  if (totalChance >= 1) {
    return evalMod.isTriggered
      ? `${evalMod.modifierText} 加成下已实现 1 球必抓`
      : '当前残血/状态下已达 100% 必抓，性价比最高'
  }
  const ballsHint = Number.isFinite(ballsFor90) ? `90% 稳抓约备 ${ballsFor90} 颗` : '建议先压血加异常'
  if (evalMod.isTriggered) {
    return `${evalMod.conditionNote.split('，')[0]}（${evalMod.modifierText}），${ballsHint}`
  }
  return `${meta.shortCondition}，${ballsHint}`
}

/** 计算指定单个精灵球在当前战况下的精准捕获率与耗球统计 */
export function calculateBallCatchResult(
  ballId: PokeballId,
  input: CatchSimulationInput,
): BallCatchResult {
  const meta = getPokeballMeta(ballId)
  const hpMax = estimateMaxHpAtLevel(input.target.baseHp ?? 80, input.targetLevel)
  const hpPercentClamped = Math.min(100, Math.max(1, input.hpPercent))
  const hpCur = input.isOneHp
    ? 1
    : Math.min(hpMax, Math.max(1, Math.round((hpMax * hpPercentClamped) / 100)))

  const baseRate = Math.min(255, Math.max(1, Math.round(input.target.catchRate)))
  const evalMod = evaluateBallModifier(ballId, input)
  const effectiveCatchRate = Math.min(255, Math.max(1, baseRate + evalMod.catchRateDelta))

  // 大师球直接返回必中
  if (ballId === 'master') {
    return {
      meta,
      effectiveMultiplier: Number.POSITIVE_INFINITY,
      modifierText: evalMod.modifierText,
      isTriggered: true,
      isUltraBeastPenalized: false,
      conditionNote: evalMod.conditionNote,
      isGuaranteed: true,
      effectiveCatchRate: baseRate,
      modifiedA: 255,
      normalChance: 1,
      criticalTriggerChance: 0,
      criticalCaptureChance: 0,
      totalChance: 1,
      ballsFor50: 1,
      ballsFor90: 1,
      ballsFor95: 1,
      expectedBalls: 1,
      recommendReason: buildRecommendReason(meta, evalMod, 1, 1),
    }
  }

  const effectiveMultiplier =
    ballId === 'heavy'
      ? (effectiveCatchRate / baseRate) * evalMod.ballMultiplier
      : evalMod.ballMultiplier

  const hpFactor = (3 * hpMax - 2 * hpCur) / (3 * hpMax)
  const dexCritMult = getPokedexCritMultiplier(
    input.pokedexCaughtCount,
    input.genGroup,
    Boolean(input.hasCatchingCharm),
  )

  let modifiedA = 1
  let normalChance = 0
  let criticalTriggerChance = 0
  let criticalCaptureChance = 0
  let totalChance = 0

  if (input.genGroup === 'gen1-2') {
    // Gen 1–2 怀旧经典公式（接近 Gen 2 修正捕获率算法）
    const baseA = Math.floor(
      ((3 * hpMax - 2 * hpCur) * effectiveCatchRate * evalMod.ballMultiplier) / (3 * hpMax),
    )
    modifiedA = Math.min(255, Math.max(1, baseA + getGen12StatusBonus(input.status)))
    normalChance = modifiedA >= 255 ? 1 : Math.min(1, (modifiedA + 1) / 256)
    totalChance = normalChance
  } else if (input.genGroup === 'gen3-4') {
    // Gen 3–4 官方整数截断与 4 次 16-bit 摇晃判定（单次 b ≈ 65536 * (a/255)^(1/4)）
    const statusMult = getStatusMultiplier(input.status, 'gen3-4')
    const rawA = Math.floor(
      Math.floor(((3 * hpMax - 2 * hpCur) * effectiveCatchRate * evalMod.ballMultiplier) / (3 * hpMax)) *
        statusMult,
    )
    modifiedA = Math.max(1, rawA)
    if (modifiedA >= 255) {
      normalChance = 1
      totalChance = 1
    } else {
      const inner1 = Math.floor(16711680 / modifiedA)
      const inner2 = Math.floor(Math.sqrt(inner1))
      const inner3 = Math.floor(Math.sqrt(inner2))
      const b = Math.min(65536, Math.floor(1048560 / Math.max(1, inner3)))
      const shakeProb = b / 65536
      normalChance = Math.min(1, Math.max(0, Math.pow(shakeProb, 4)))
      totalChance = normalChance
    }
  } else {
    // Gen 5 / Gen 6–7 / Gen 8–9 官方公式：
    // a = ((3M - 2H) * r * B * S) / (3M)，单次摇晃阈值 b = floor(65536 * (a / 255)^(3/16))
    // 暴击触发概率 pCrit = floor(min(255, a) * critMult / 6) / 256，暴击只需过 1 次摇晃检查
    const statusMult = getStatusMultiplier(input.status, input.genGroup)
    const rawA = hpFactor * effectiveCatchRate * evalMod.ballMultiplier * statusMult
    // 官方定点数最低保留约 1/4096（究极异兽 0.1× 场景下 a 可能小于 1，不可强行抬高到 1）
    modifiedA = Math.max(1 / 4096, rawA)

    if (modifiedA >= 255) {
      normalChance = 1
      const c = Math.floor((255 * dexCritMult) / 6)
      criticalTriggerChance = Math.min(1, Math.max(0, c / 256))
      criticalCaptureChance = criticalTriggerChance
      totalChance = 1
    } else {
      const b = Math.min(
        65536,
        Math.floor(65536 * Math.pow(modifiedA / 255, 3 / 16)),
      )
      const singleShake = Math.min(1, Math.max(0, b / 65536))
      normalChance = Math.pow(singleShake, 4)

      const c = Math.floor((Math.min(255, modifiedA) * dexCritMult) / 6)
      criticalTriggerChance = Math.min(1, Math.max(0, c / 256))
      criticalCaptureChance = criticalTriggerChance * singleShake
      totalChance = Math.min(
        1,
        Math.max(0, criticalCaptureChance + (1 - criticalTriggerChance) * normalChance),
      )
    }
  }

  const isGuaranteed = totalChance >= 1 - 1e-12
  const finalTotal = isGuaranteed ? 1 : totalChance
  const ballsFor50 = calculateRequiredBalls(finalTotal, 0.5)
  const ballsFor90 = calculateRequiredBalls(finalTotal, 0.9)
  const ballsFor95 = calculateRequiredBalls(finalTotal, 0.95)
  const expectedBalls = finalTotal > 0 ? 1 / finalTotal : Number.POSITIVE_INFINITY

  return {
    meta,
    effectiveMultiplier,
    modifierText: evalMod.modifierText,
    catchRateDelta: ballId === 'heavy' ? evalMod.catchRateDelta : undefined,
    isTriggered: evalMod.isTriggered,
    isUltraBeastPenalized: evalMod.isUltraBeastPenalized,
    conditionNote: evalMod.conditionNote,
    isGuaranteed,
    effectiveCatchRate,
    modifiedA,
    normalChance,
    criticalTriggerChance,
    criticalCaptureChance,
    totalChance: finalTotal,
    ballsFor50,
    ballsFor90,
    ballsFor95,
    expectedBalls,
    recommendReason: buildRecommendReason(meta, evalMod, ballsFor90, finalTotal),
  }
}

/** 一次性计算全部 23 种精灵球的捕获率并生成降序排行与 Top 3 实战推荐（排除大师球） */
export function simulateAllPokeballs(
  input: CatchSimulationInput,
): CatchSimulationSummary {
  const estimatedMaxHp = estimateMaxHpAtLevel(
    input.target.baseHp ?? 80,
    input.targetLevel,
  )
  const hpPercentClamped = Math.min(100, Math.max(1, input.hpPercent))
  const currentHp = input.isOneHp
    ? 1
    : Math.min(estimatedMaxHp, Math.max(1, Math.round((estimatedMaxHp * hpPercentClamped) / 100)))
  const effectiveHpPercent = (currentHp / estimatedMaxHp) * 100
  const dexCritMultiplier = getPokedexCritMultiplier(
    input.pokedexCaughtCount,
    input.genGroup,
    Boolean(input.hasCatchingCharm),
  )

  const results = POKEBALL_CATALOG.map((ball) =>
    calculateBallCatchResult(ball.id, input),
  )

  results.sort((a, b) => {
    // 综合单球捕获概率降序（误差 1e-9 内视为同级）
    const diff = b.totalChance - a.totalChance
    if (Math.abs(diff) > 1e-9) return diff
    // 大师球在全量榜保持第 1
    if (a.meta.id === 'master') return -1
    if (b.meta.id === 'master') return 1
    // 同概率时，有效倍率更高或更常用的球靠前
    const multDiff =
      (Number.isFinite(b.effectiveMultiplier) ? b.effectiveMultiplier : 999) -
      (Number.isFinite(a.effectiveMultiplier) ? a.effectiveMultiplier : 999)
    if (Math.abs(multDiff) > 1e-9 && !a.isGuaranteed) return multDiff
    return TIE_BREAK_PRIORITY[a.meta.id] - TIE_BREAK_PRIORITY[b.meta.id]
  })

  // Top 3 实战推荐排除大师球；若全部非大师球已 100%，优先推精灵球/已触发战术球等高性价比球种
  const practicalPool = results.filter((r) => r.meta.id !== 'master')
  const topRecommendations = [...practicalPool]
    .sort((a, b) => {
      const diff = b.totalChance - a.totalChance
      if (Math.abs(diff) > 1e-9) return diff
      // 如果都能 100% 必抓，优先推荐最廉价常规球（精灵球 > 超级球 > 高级球）
      if (a.isGuaranteed && b.isGuaranteed) {
        const cheapOrder: Partial<Record<PokeballId, number>> = {
          poke: 0,
          premier: 1,
          great: 2,
          ultra: 3,
          quick: 4,
          dusk: 5,
          net: 6,
          repeat: 7,
          dive: 8,
          nest: 9,
          timer: 10,
        }
        const ca = cheapOrder[a.meta.id] ?? 50 + TIE_BREAK_PRIORITY[a.meta.id]
        const cb = cheapOrder[b.meta.id] ?? 50 + TIE_BREAK_PRIORITY[b.meta.id]
        return ca - cb
      }
      return TIE_BREAK_PRIORITY[a.meta.id] - TIE_BREAK_PRIORITY[b.meta.id]
    })
    .slice(0, 3)

  return {
    input,
    estimatedMaxHp,
    currentHp,
    effectiveHpPercent,
    dexCritMultiplier,
    results,
    topRecommendations,
  }
}
