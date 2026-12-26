import type { PokemonTypeZh } from '../types/pokemon.ts'
import type {
  AbilityDefenseModifier,
  AnalyzeBossOptions,
  AnalyzeCoverageOptions,
  BattleEnvOptions,
  BattleRosterEntry,
  BossBattle,
  BossMemberHeatCell,
  BossMvpMemberMatch,
  BossMvpRecommendation,
  BossPokemon,
  BossTeamAnalysis,
  BossTeamTypeHeat,
  CounterMoveHint,
  CounterRecommendation,
  CounterSortMode,
  CounterTargetSpec,
  CoverageAdditionSuggestion,
  CoverageResult,
  CoverageTargetRef,
  DefensePreset,
  MatchupBuckets,
  MatchupDefenseResult,
  MoveDictLike,
  MoveLearnsetLike,
  RecommendCountersOptions,
  ResistBerryInfo,
  SpecialMoveCoverageFlags,
  TerrainKind,
  TerrainRuleInfo,
  TypeChartEra,
  TypeSpecialTrait,
  WeatherKind,
  WeatherRuleInfo,
} from '../types/battle.ts'
import { ALL_TYPES, ATTACK_TYPE_CHART, normalizeTypeZh } from './typeColors.ts'
import type { TypeEffectivenessChart } from './typeColors.ts'

// ---------------------------------------------------------------------------
// 1. 世代相克表与规则常量（兼容 Gen1 / Gen2-5 / Gen6+ / 反转对战）
// ---------------------------------------------------------------------------

const GEN1_EXCLUDED = new Set<PokemonTypeZh>(['恶', '钢', '妖精'])
const GEN2_5_EXCLUDED = new Set<PokemonTypeZh>(['妖精'])

export const ERA_ACTIVE_TYPES: Record<TypeChartEra, PokemonTypeZh[]> = {
  gen1: ALL_TYPES.filter((t) => !GEN1_EXCLUDED.has(t)),
  'gen2-5': ALL_TYPES.filter((t) => !GEN2_5_EXCLUDED.has(t)),
  'gen6+': [...ALL_TYPES],
  inverse: [...ALL_TYPES],
}

export const ERA_LABELS: Record<TypeChartEra, string> = {
  gen1: '第 1 世代（红绿蓝黄）',
  'gen2-5': '第 2～5 世代（金银～黑白2）',
  'gen6+': '第 6～9 世代（标准 18 属性）',
  inverse: '反转对战',
}

function buildFilteredChart(
  activeTypes: readonly PokemonTypeZh[],
  overrides: Partial<Record<PokemonTypeZh, Partial<Record<PokemonTypeZh, number>>>>,
): TypeEffectivenessChart {
  const activeSet = new Set(activeTypes)
  const chart = {} as TypeEffectivenessChart
  for (const atk of ALL_TYPES) {
    if (!activeSet.has(atk)) {
      chart[atk] = {}
      continue
    }
    const baseRow = ATTACK_TYPE_CHART[atk] ?? {}
    const row: Partial<Record<PokemonTypeZh, number>> = {}
    for (const def of activeTypes) {
      const val = baseRow[def]
      if (val !== undefined && val !== 1) row[def] = val
    }
    const rowOverrides = overrides[atk]
    if (rowOverrides) {
      for (const [defKey, mult] of Object.entries(rowOverrides) as Array<[PokemonTypeZh, number]>) {
        if (!activeSet.has(defKey)) continue
        if (mult === 1) delete row[defKey]
        else row[defKey] = mult
      }
    }
    chart[atk] = row
  }
  return chart
}

function buildInverseChart(): TypeEffectivenessChart {
  const chart = {} as TypeEffectivenessChart
  for (const atk of ALL_TYPES) {
    const baseRow = ATTACK_TYPE_CHART[atk] ?? {}
    const row: Partial<Record<PokemonTypeZh, number>> = {}
    for (const def of ALL_TYPES) {
      const base = baseRow[def] ?? 1
      let inv = 1
      if (base === 0 || base < 1) inv = 2
      else if (base >= 2) inv = 0.5
      if (inv !== 1) row[def] = inv
    }
    chart[atk] = row
  }
  return chart
}

const CHART_GEN1: TypeEffectivenessChart = buildFilteredChart(ERA_ACTIVE_TYPES.gen1, {
  // Gen1 著名差异：幽灵打超能力 0×，虫毒互克 2×，冰打火 1×
  幽灵: { 超能力: 0 },
  虫: { 毒: 2 },
  毒: { 虫: 2 },
  冰: { 火: 1 },
})

const CHART_GEN2_5: TypeEffectivenessChart = buildFilteredChart(ERA_ACTIVE_TYPES['gen2-5'], {
  // Gen2-5 无妖精属性，且钢系抗恶与幽灵 0.5×
  恶: { 钢: 0.5 },
  幽灵: { 钢: 0.5 },
})

const CHART_INVERSE: TypeEffectivenessChart = buildInverseChart()

export function getTypeChartForEra(era: TypeChartEra = 'gen6+'): TypeEffectivenessChart {
  if (era === 'gen1') return CHART_GEN1
  if (era === 'gen2-5') return CHART_GEN2_5
  if (era === 'inverse') return CHART_INVERSE
  return ATTACK_TYPE_CHART
}

function roundMult(value: number): number {
  if (value === 0) return 0
  return Math.round(value * 1000) / 1000
}

function invertSingle(mult: number): number {
  if (mult === 0 || mult < 1) return 2
  if (mult >= 2) return 0.5
  return 1
}

export function getSingleTypeMultiplier(
  attackType: PokemonTypeZh,
  defendType: PokemonTypeZh,
  era: TypeChartEra = 'gen6+',
): number {
  const chart = getTypeChartForEra(era)
  return chart[attackType]?.[defendType] ?? 1
}

function normalizeUniqueTypes(types: readonly string[], era: TypeChartEra): PokemonTypeZh[] {
  const activeSet = new Set(ERA_ACTIVE_TYPES[era])
  const out: PokemonTypeZh[] = []
  for (const raw of types) {
    const norm = normalizeTypeZh(raw)
    if (!norm || !activeSet.has(norm)) continue
    if (!out.includes(norm)) out.push(norm)
  }
  return out
}

export function getEffectiveMultiplier(
  attackType: string,
  defendTypes: readonly string[],
  era: TypeChartEra = 'gen6+',
  options?: { grounded?: boolean },
): number {
  const atk = normalizeTypeZh(attackType)
  if (!atk) return 1
  const activeSet = new Set(ERA_ACTIVE_TYPES[era])
  if (!activeSet.has(atk)) return 1
  const defs = normalizeUniqueTypes(defendTypes, era)
  if (defs.length === 0) return 1
  const chart = getTypeChartForEra(era)
  const row = chart[atk] ?? {}

  let mult = 1
  for (const def of defs) {
    let single = row[def] ?? 1
    if (options?.grounded && atk === '地面' && def === '飞行') {
      single = 1
    }
    mult *= single
  }
  return roundMult(mult)
}

/**
 * 计算具体招式的属性倍率，内置 3 个著名特例：
 * - 冷冻干燥：对水属性固定视为 2×（反转模式视为 0.5×）
 * - 千箭齐发：击落飞行属性，对飞行系按 1× 结算
 * - 飞身重压：格斗 + 飞行双属性复合相乘
 */
export function calculateMoveMultiplier(
  attackType: PokemonTypeZh,
  defendTypes: readonly string[],
  era: TypeChartEra = 'gen6+',
  options?: {
    moveName?: string | null
    specialMoves?: SpecialMoveCoverageFlags
    grounded?: boolean
  },
): number {
  const name = options?.moveName ?? ''
  const flags = options?.specialMoves
  const defs = normalizeUniqueTypes(defendTypes, era)
  if (defs.length === 0) return 1

  const isFreezeDry = name === '冷冻干燥' || (flags?.freezeDry && attackType === '冰')
  const isThousandArrows = name === '千箭齐发' || (flags?.thousandArrows && attackType === '地面')
  const isFlyingPress = name === '飞身重压' || (flags?.flyingPress && attackType === '格斗')

  if (isFreezeDry) {
    let mult = 1
    for (const def of defs) {
      if (def === '水') {
        mult *= era === 'inverse' ? invertSingle(2) : 2
      } else {
        mult *= getSingleTypeMultiplier(attackType, def, era)
      }
    }
    return roundMult(mult)
  }

  if (isThousandArrows) {
    let mult = 1
    for (const def of defs) {
      if (def === '飞行') {
        mult *= 1
      } else {
        mult *= getSingleTypeMultiplier('地面', def, era)
      }
    }
    return roundMult(mult)
  }

  if (isFlyingPress) {
    let mult = 1
    for (const def of defs) {
      const fightMult = getSingleTypeMultiplier('格斗', def, era)
      const flyMult = getSingleTypeMultiplier('飞行', def, era)
      mult *= fightMult * flyMult
    }
    return roundMult(mult)
  }

  return getEffectiveMultiplier(attackType, defs, era, { grounded: options?.grounded })
}

// ---------------------------------------------------------------------------
// 2. 精确特性防线修正表（全部中文名核验自 public/data/abilities.json）
// ---------------------------------------------------------------------------

export const ABILITY_DEFENSE_MODIFIERS: readonly AbilityDefenseModifier[] = [
  // —— 属性免疫（12 项） ——
  {
    nameZh: '飘浮',
    category: 'immune',
    affectedTypes: ['地面'],
    multiplier: 0,
    ignorableByMoldBreaker: true,
    note: '免疫地面属性招式与撒菱/毒菱/场地效果（重力、铁球、千箭齐发、破格除外）',
  },
  {
    nameZh: '储水',
    category: 'immune',
    affectedTypes: ['水'],
    multiplier: 0,
    ignorableByMoldBreaker: true,
    note: '免疫水属性招式，并回复最大 HP 的 1/4',
  },
  {
    nameZh: '引水',
    category: 'immune',
    affectedTypes: ['水'],
    multiplier: 0,
    ignorableByMoldBreaker: true,
    note: '免疫水属性招式并吸招，特攻提升 1 阶',
  },
  {
    nameZh: '干燥皮肤',
    category: 'immune',
    affectedTypes: ['水'],
    multiplier: 0,
    extraMultipliers: { 火: 1.25 },
    ignorableByMoldBreaker: true,
    note: '免疫水属性招式并回复 1/4 HP，但受到火属性招式伤害 ×1.25',
  },
  {
    nameZh: '引火',
    category: 'immune',
    affectedTypes: ['火'],
    multiplier: 0,
    ignorableByMoldBreaker: true,
    note: '免疫火属性招式，自身火属性招式威力提升 50%',
  },
  {
    nameZh: '焦香之躯',
    category: 'immune',
    affectedTypes: ['火'],
    multiplier: 0,
    ignorableByMoldBreaker: true,
    note: '免疫火属性招式，并使防御提升 2 阶',
  },
  {
    nameZh: '蓄电',
    category: 'immune',
    affectedTypes: ['电'],
    multiplier: 0,
    ignorableByMoldBreaker: true,
    note: '免疫电属性招式，并回复最大 HP 的 1/4',
  },
  {
    nameZh: '避雷针',
    category: 'immune',
    affectedTypes: ['电'],
    multiplier: 0,
    ignorableByMoldBreaker: true,
    note: '免疫电属性招式并吸招，特攻提升 1 阶',
  },
  {
    nameZh: '电气引擎',
    category: 'immune',
    affectedTypes: ['电'],
    multiplier: 0,
    ignorableByMoldBreaker: true,
    note: '免疫电属性招式，并使速度提升 1 阶',
  },
  {
    nameZh: '食草',
    category: 'immune',
    affectedTypes: ['草'],
    multiplier: 0,
    ignorableByMoldBreaker: true,
    note: '免疫草属性招式，并使攻击提升 1 阶',
  },
  {
    nameZh: '食土',
    category: 'immune',
    affectedTypes: ['地面'],
    multiplier: 0,
    ignorableByMoldBreaker: true,
    note: '免疫地面属性招式，并回复最大 HP 的 1/4',
  },
  {
    nameZh: '鳗鳗高升',
    category: 'immune',
    affectedTypes: ['地面'],
    multiplier: 0,
    ignorableByMoldBreaker: true,
    note: '浮空免疫地面属性招式与场地陷阱（击败对手时最高一项能力 +1 阶）',
  },
  // —— 减伤与增伤（6 项） ——
  {
    nameZh: '厚脂肪',
    category: 'resist',
    affectedTypes: ['火', '冰'],
    multiplier: 0.5,
    ignorableByMoldBreaker: true,
    note: '火属性与冰属性招式伤害减半（×0.5）',
  },
  {
    nameZh: '耐热',
    category: 'resist',
    affectedTypes: ['火'],
    multiplier: 0.5,
    ignorableByMoldBreaker: true,
    note: '火属性招式与灼伤伤害减半（×0.5）',
  },
  {
    nameZh: '洁净之盐',
    category: 'resist',
    affectedTypes: ['幽灵'],
    multiplier: 0.5,
    ignorableByMoldBreaker: true,
    note: '免疫所有异常状态，且幽灵属性招式伤害减半（×0.5）',
  },
  {
    nameZh: '水泡',
    category: 'resist',
    affectedTypes: ['火'],
    multiplier: 0.5,
    ignorableByMoldBreaker: true,
    note: '火属性招式伤害减半（×0.5），免疫灼伤且自身水招威力翻倍',
  },
  {
    nameZh: '毛茸茸',
    category: 'weak',
    affectedTypes: ['火'],
    multiplier: 2,
    ignorableByMoldBreaker: true,
    note: '直接接触招式伤害减半，但火属性招式伤害翻倍（×2）',
  },
  // —— 条件减伤与特殊防御（6 项） ——
  {
    nameZh: '过滤',
    category: 'special',
    affectedTypes: [],
    multiplier: 0.75,
    ignorableByMoldBreaker: true,
    note: '受到效果绝佳招式时伤害减少 25%（×0.75）',
  },
  {
    nameZh: '坚硬岩石',
    category: 'special',
    affectedTypes: [],
    multiplier: 0.75,
    ignorableByMoldBreaker: true,
    note: '受到效果绝佳招式时伤害减少 25%（×0.75）',
  },
  {
    nameZh: '棱镜装甲',
    category: 'special',
    affectedTypes: [],
    multiplier: 0.75,
    ignorableByMoldBreaker: false,
    note: '受到效果绝佳招式时伤害减少 25%（×0.75），且不可被破格无视',
  },
  {
    nameZh: '多重鳞片',
    category: 'special',
    affectedTypes: [],
    multiplier: null,
    ignorableByMoldBreaker: true,
    note: '满 HP 时所受招式伤害减半（×0.5，破格可无视）',
  },
  {
    nameZh: '幻影防守',
    category: 'special',
    affectedTypes: [],
    multiplier: null,
    ignorableByMoldBreaker: false,
    note: '满 HP 时所受招式伤害减半（×0.5），且不可被破格无视',
  },
  {
    nameZh: '神奇守护',
    category: 'special',
    affectedTypes: [],
    multiplier: null,
    ignorableByMoldBreaker: true,
    note: '只有效果绝佳的招式才能命中（其余属性招式全部无效）',
  },
]

export const ABILITY_DEFENSE_MODIFIER_MAP: ReadonlyMap<string, AbilityDefenseModifier> = new Map(
  ABILITY_DEFENSE_MODIFIERS.map((rule) => [rule.nameZh, rule]),
)

export const MOLD_BREAKER_ABILITIES = new Set<string>(['破格', '涡轮火焰', '兆级电压', '菌丝之力'])

// ---------------------------------------------------------------------------
// 3. 11 条官方属性隐性特殊能力与避坑提示（核验自 52poke「属性#特殊能力」）
// ---------------------------------------------------------------------------

export const TYPE_SPECIAL_TRAITS: readonly TypeSpecialTrait[] = [
  {
    type: '火',
    summary: '免疫灼伤',
    details: ['不会陷入灼伤状态'],
  },
  {
    type: '电',
    summary: '免疫麻痹',
    details: ['不会陷入麻痹状态（电磁波、静电等均无效）'],
  },
  {
    type: '草',
    summary: '免疫粉末与寄生种子',
    details: ['不会陷入寄生种子状态', '催眠粉、蘑菇孢子、麻痹粉等粉末类招式及孢子特性无效'],
  },
  {
    type: '冰',
    summary: '免疫冰冻与绝对零度，雪天物防×1.5',
    details: ['不会陷入冰冻状态', '下雪时防御变为 1.5 倍', '免疫冰雹伤害与绝对零度'],
  },
  {
    type: '毒',
    summary: '免疫中毒，出场扫毒菱',
    details: ['不会陷入中毒或剧毒状态', '接地替换出场时会清除己方场上的毒菱'],
  },
  {
    type: '地面',
    summary: '免疫沙暴伤害',
    details: ['免疫沙暴天气造成的每回合伤害'],
  },
  {
    type: '飞行',
    summary: '不处于地面状态',
    details: ['不受撒菱、毒菱、黏黏网及多数场地增益/减伤影响'],
  },
  {
    type: '岩石',
    summary: '沙暴特防×1.5，免疫沙暴伤害',
    details: ['沙暴时特防变为 1.5 倍', '免疫沙暴天气造成的每回合伤害'],
  },
  {
    type: '幽灵',
    summary: '免疫抓人锁定',
    details: ['不会陷入无法逃走状态，束缚状态下仍可正常替换或逃走'],
  },
  {
    type: '恶',
    summary: '免疫恶作剧之心',
    details: ['因恶作剧之心提高优先度的变化招式对其无效'],
  },
  {
    type: '钢',
    summary: '免疫中毒与沙暴伤害',
    details: ['不会陷入中毒或剧毒状态', '免疫沙暴天气造成的每回合伤害'],
  },
]

const TYPE_SPECIAL_TRAIT_MAP = new Map<PokemonTypeZh, TypeSpecialTrait>(
  TYPE_SPECIAL_TRAITS.map((item) => [item.type, item]),
)

// ---------------------------------------------------------------------------
// 4. 全部 18 种官方抗性果字典（经 52poke ZIM「树果」页逐条核验）
// ---------------------------------------------------------------------------

export const RESIST_BERRIES: readonly ResistBerryInfo[] = [
  { nameZh: '巧可果', nameEn: 'Occa Berry', type: '火', note: '首次受到效果绝佳的火属性招式伤害减半' },
  { nameZh: '千香果', nameEn: 'Passho Berry', type: '水', note: '首次受到效果绝佳的水属性招式伤害减半' },
  { nameZh: '烛木果', nameEn: 'Wacan Berry', type: '电', note: '首次受到效果绝佳的电属性招式伤害减半' },
  { nameZh: '罗子果', nameEn: 'Rindo Berry', type: '草', note: '首次受到效果绝佳的草属性招式伤害减半' },
  { nameZh: '番荔果', nameEn: 'Yache Berry', type: '冰', note: '首次受到效果绝佳的冰属性招式伤害减半' },
  { nameZh: '莲蒲果', nameEn: 'Chople Berry', type: '格斗', note: '首次受到效果绝佳的格斗属性招式伤害减半' },
  { nameZh: '通通果', nameEn: 'Kebia Berry', type: '毒', note: '首次受到效果绝佳的毒属性招式伤害减半' },
  { nameZh: '腰木果', nameEn: 'Shuca Berry', type: '地面', note: '首次受到效果绝佳的地面属性招式伤害减半' },
  { nameZh: '棱瓜果', nameEn: 'Coba Berry', type: '飞行', note: '首次受到效果绝佳的飞行属性招式伤害减半' },
  { nameZh: '福禄果', nameEn: 'Payapa Berry', type: '超能力', note: '首次受到效果绝佳的超能力属性招式伤害减半' },
  { nameZh: '扁樱果', nameEn: 'Tanga Berry', type: '虫', note: '首次受到效果绝佳的虫属性招式伤害减半' },
  { nameZh: '草蚕果', nameEn: 'Charti Berry', type: '岩石', note: '首次受到效果绝佳的岩石属性招式伤害减半' },
  { nameZh: '佛柑果', nameEn: 'Kasib Berry', type: '幽灵', note: '首次受到效果绝佳的幽灵属性招式伤害减半' },
  { nameZh: '莓榴果', nameEn: 'Haban Berry', type: '龙', note: '首次受到效果绝佳的龙属性招式伤害减半' },
  { nameZh: '刺耳果', nameEn: 'Colbur Berry', type: '恶', note: '首次受到效果绝佳的恶属性招式伤害减半' },
  { nameZh: '霹霹果', nameEn: 'Babiri Berry', type: '钢', note: '首次受到效果绝佳的钢属性招式伤害减半' },
  { nameZh: '灯浆果', nameEn: 'Chilan Berry', type: '一般', alwaysTrigger: true, note: '首次受到一般属性招式伤害减半（无需克制）' },
  { nameZh: '洛玫果', nameEn: 'Roseli Berry', type: '妖精', note: '首次受到效果绝佳的妖精属性招式伤害减半' },
]

export const RESIST_BERRY_MAP: ReadonlyMap<string, ResistBerryInfo> = new Map(
  RESIST_BERRIES.map((berry) => [berry.nameZh, berry]),
)

// ---------------------------------------------------------------------------
// 5. 百科极值快捷预设列表（核验自 52poke「属性相克表#细节」）
// ---------------------------------------------------------------------------

export const DEFENSE_EXTREME_PRESETS: readonly DefensePreset[] = [
  // 仅 1 弱点铁桶
  { id: 'poison-dark', label: '毒 + 恶', group: 'ironwall', types: ['毒', '恶'], description: '仅弱地面 1 项，免疫超能力' },
  { id: 'bug-steel', label: '虫 + 钢', group: 'ironwall', types: ['虫', '钢'], description: '仅弱火（4×），共 8 抗 1 免' },
  { id: 'water-ground', label: '水 + 地面', group: 'ironwall', types: ['水', '地面'], description: '仅弱草（4×），免疫电' },
  { id: 'dark-ghost', label: '恶 + 幽灵', group: 'ironwall', types: ['恶', '幽灵'], description: '仅弱妖精 1 项，3 属性免疫' },
  { id: 'normal-ghost', label: '一般 + 幽灵', group: 'ironwall', types: ['一般', '幽灵'], description: '仅弱恶 1 项，一般/格斗/幽灵 3 免' },
  // 抗性王（11 抗 1 免）
  { id: 'electric-steel', label: '电 + 钢', group: 'resistance-king', types: ['电', '钢'], description: '全游最多抗性组合：11 抗 + 1 免' },
  // 最多 7 弱点脆皮
  { id: 'grass-ice', label: '草 + 冰', group: 'fragile', types: ['草', '冰'], description: '7 弱点脆皮，火系 4× 重击' },
  { id: 'grass-psychic', label: '草 + 超能力', group: 'fragile', types: ['草', '超能力'], description: '7 弱点脆皮，虫系 4× 重击' },
  { id: 'grass-dark', label: '草 + 恶', group: 'fragile', types: ['草', '恶'], description: '7 弱点脆皮，虫系 4× 重击' },
  { id: 'rock-fighting', label: '岩石 + 格斗', group: 'fragile', types: ['岩石', '格斗'], description: '7 弱点组合，无 4× 但弱面极广' },
  { id: 'dark-rock', label: '恶 + 岩石', group: 'fragile', types: ['恶', '岩石'], description: '7 弱点脆皮，格斗 4× 重击' },
]

// ---------------------------------------------------------------------------
// 6. 天气与场地修正规则
// ---------------------------------------------------------------------------

export const WEATHER_RULES: Record<WeatherKind, WeatherRuleInfo> = {
  none: { kind: 'none', label: '无天气', notes: [] },
  sun: { kind: 'sun', label: '大晴天', notes: ['火属性招式威力 ×1.5', '水属性招式威力 ×0.5'] },
  rain: { kind: 'rain', label: '下雨', notes: ['水属性招式威力 ×1.5', '火属性招式威力 ×0.5'] },
  sand: { kind: 'sand', label: '沙暴', notes: ['岩石属性特防 ×1.5', '非岩/地/钢属性每回合扣血'] },
  snow: { kind: 'snow', label: '下雪', notes: ['冰属性防御 ×1.5（提升物耐）'] },
}

export const TERRAIN_RULES: Record<TerrainKind, TerrainRuleInfo> = {
  none: { kind: 'none', label: '无场地', notes: [] },
  electric: { kind: 'electric', label: '电气场地', notes: ['地面目标电属性招式 ×1.3', '地面目标不会陷入睡眠'] },
  grassy: { kind: 'grassy', label: '青草场地', notes: ['地面目标草属性招式 ×1.3', '地震/重踏/震级威力减半（×0.5）'] },
  psychic: { kind: 'psychic', label: '精神场地', notes: ['地面目标超能力招式 ×1.3', '封锁针对地面目标的先制招式'] },
  misty: { kind: 'misty', label: '薄雾场地', notes: ['地面目标龙属性招式威力 ×0.5', '地面目标不会陷入异常状态'] },
}

function isTargetAirborne(defendTypes: readonly PokemonTypeZh[], ability: string | null | undefined, grounded?: boolean): boolean {
  if (grounded) return false
  if (defendTypes.includes('飞行')) return true
  if (ability === '飘浮' || ability === '鳗鳗高升') return true
  return false
}

function getEnvAttackMultiplier(
  atkType: PokemonTypeZh,
  weather: WeatherKind,
  terrain: TerrainKind,
  targetIsAirborne: boolean,
): number {
  let factor = 1
  if (weather === 'sun') {
    if (atkType === '火') factor *= 1.5
    else if (atkType === '水') factor *= 0.5
  } else if (weather === 'rain') {
    if (atkType === '水') factor *= 1.5
    else if (atkType === '火') factor *= 0.5
  }
  if (!targetIsAirborne && terrain === 'misty' && atkType === '龙') {
    factor *= 0.5
  }
  return factor
}

function applyAbilityDefenseMultiplier(
  baseMult: number,
  atkType: PokemonTypeZh,
  abilityRule: AbilityDefenseModifier | null,
  ignoreTargetAbility: boolean,
): number {
  if (!abilityRule) return baseMult
  if (ignoreTargetAbility && abilityRule.ignorableByMoldBreaker) return baseMult

  let mult = baseMult
  if (abilityRule.category === 'immune') {
    if (abilityRule.affectedTypes.includes(atkType)) {
      return 0
    }
    const extra = abilityRule.extraMultipliers?.[atkType]
    if (extra !== undefined) {
      mult *= extra
    }
    return roundMult(mult)
  }

  if (abilityRule.category === 'resist' || abilityRule.category === 'weak') {
    if (abilityRule.affectedTypes.includes(atkType) && abilityRule.multiplier !== null) {
      mult *= abilityRule.multiplier
    }
    return roundMult(mult)
  }

  if (abilityRule.nameZh === '神奇守护') {
    return mult >= 2 ? roundMult(mult) : 0
  }

  if (
    (abilityRule.nameZh === '过滤' ||
      abilityRule.nameZh === '坚硬岩石' ||
      abilityRule.nameZh === '棱镜装甲') &&
    mult >= 2
  ) {
    return roundMult(mult * 0.75)
  }

  return roundMult(mult)
}

function classifyBucket(mult: number): keyof MatchupBuckets {
  if (mult === 0) return '0x'
  if (mult >= 3) return '4x'
  if (mult > 1) return '2x'
  if (mult === 1) return '1x'
  if (mult <= 0.3) return '0.25x'
  return '0.5x'
}

// ---------------------------------------------------------------------------
// 7. 核心函数 1：防御相性计算 calculateDefenseMatchups
// ---------------------------------------------------------------------------

export function calculateDefenseMatchups(
  defendTypes: readonly PokemonTypeZh[],
  options: BattleEnvOptions = {},
): MatchupDefenseResult {
  const era: TypeChartEra = options.era ?? 'gen6+'
  const weather: WeatherKind = options.weather ?? 'none'
  const terrain: TerrainKind = options.terrain ?? 'none'
  const activeTypes = ERA_ACTIVE_TYPES[era]
  const normalizedDefs = normalizeUniqueTypes(defendTypes, era)

  const abilityEffect = options.targetAbility
    ? ABILITY_DEFENSE_MODIFIER_MAP.get(options.targetAbility.trim()) ?? null
    : null
  const berryEffect = options.targetItem
    ? RESIST_BERRY_MAP.get(options.targetItem.trim()) ?? null
    : null
  const ignoreAbility = Boolean(options.ignoreTargetAbility)
  const effectiveAirborne = isTargetAirborne(
    normalizedDefs,
    ignoreAbility && abilityEffect?.ignorableByMoldBreaker ? null : abilityEffect?.nameZh,
    options.grounded,
  )

  const multipliers: Partial<Record<PokemonTypeZh, number>> = {}
  const buckets: MatchupBuckets = {
    '4x': [],
    '2x': [],
    '1x': [],
    '0.5x': [],
    '0.25x': [],
    '0x': [],
  }

  for (const atk of activeTypes) {
    const typeMult = getEffectiveMultiplier(atk, normalizedDefs, era, {
      grounded: options.grounded,
    })
    const abilityMult = applyAbilityDefenseMultiplier(typeMult, atk, abilityEffect, ignoreAbility)
    const envFactor =
      abilityMult === 0 ? 1 : getEnvAttackMultiplier(atk, weather, terrain, effectiveAirborne)
    const finalMult = roundMult(abilityMult * envFactor)
    multipliers[atk] = finalMult
    buckets[classifyBucket(finalMult)].push(atk)
  }

  const hints: string[] = []
  if (era === 'gen1') {
    hints.push('第 1 世代规则：无恶/钢/妖精，幽灵打超能力 0×，虫毒互克 2×，冰打火 1×')
  } else if (era === 'gen2-5') {
    hints.push('第 2～5 世代规则：无妖精属性，钢系仍抵抗恶与幽灵（×0.5）')
  } else if (era === 'inverse') {
    hints.push('反转对战规则：克制与抗性互换，免疫变为效果绝佳（×2）')
  }

  if (abilityEffect) {
    if (ignoreAbility && abilityEffect.ignorableByMoldBreaker) {
      hints.push(`破格类特性生效：已忽略对手「${abilityEffect.nameZh}」防线效果`)
    } else {
      hints.push(`特性「${abilityEffect.nameZh}」：${abilityEffect.note}`)
    }
  }

  if (berryEffect) {
    const baseAgainstBerry = multipliers[berryEffect.type] ?? 1
    if (berryEffect.alwaysTrigger || baseAgainstBerry >= 2) {
      hints.push(`抗性果预警：携带「${berryEffect.nameZh}」，${berryEffect.note}`)
    } else {
      hints.push(`携带「${berryEffect.nameZh}」（当前未受${berryEffect.type}属性克制，暂不触发）`)
    }
  }

  for (const defType of normalizedDefs) {
    const trait = TYPE_SPECIAL_TRAIT_MAP.get(defType)
    if (trait) {
      hints.push(`${defType}属性：${trait.summary}`)
    }
  }

  const weatherNotes = [...WEATHER_RULES[weather].notes]
  if (weather === 'sand' && normalizedDefs.includes('岩石')) {
    hints.push('沙暴增益：岩石属性特防提升至 1.5 倍')
  }
  if (weather === 'snow' && normalizedDefs.includes('冰')) {
    hints.push('下雪增益：冰属性防御提升至 1.5 倍')
  }

  const terrainNotes = [...TERRAIN_RULES[terrain].notes]
  if (terrain !== 'none' && effectiveAirborne) {
    terrainNotes.push('当前目标不处于地面，不受场地增益/减伤效果影响')
  }

  return {
    defendTypes: normalizedDefs,
    era,
    activeTypes,
    multipliers,
    buckets,
    hints,
    weatherNotes,
    terrainNotes,
    abilityEffect,
    berryEffect,
  }
}

// ---------------------------------------------------------------------------
// 8. 招式倒排索引缓存与实用克制招推荐
// ---------------------------------------------------------------------------

interface IndexedMoveLearner {
  moveId: number
  gen: number
  mask: number
  hint?: string
}

interface LearnsetReverseIndex {
  bySpeciesForm: Map<string, IndexedMoveLearner[]>
  /** 记录同物种下出现在任意非默认形态（formIdx !== 0）中的 moveId 集合，避免合并默认形态时串入其他形态专属招式 */
  nonDefaultFormMovesByPid: Map<number, Set<number>>
}

const learnsetIndexCache = new WeakMap<MoveLearnsetLike, LearnsetReverseIndex>()
const movesByIdCache = new WeakMap<ReadonlyMap<string, MoveDictLike>, Map<number, MoveDictLike>>()

const SELF_KO_MOVES = new Set<string>(['玉石俱碎', '大爆炸', '薄雾炸裂', '搏命'])
const DRAWBACK_RECHARGE_MOVES = new Set<string>([
  '破坏光线',
  '终极冲击',
  '爆炸烈焰',
  '加农水炮',
  '疯狂植物',
  '时光咆哮',
  '岩石炮',
  '日光束',
  '日光刃',
  '神鸟猛击',
])

function getMoveByIdMap(movesMap: ReadonlyMap<string, MoveDictLike>): Map<number, MoveDictLike> {
  let cached = movesByIdCache.get(movesMap)
  if (!cached) {
    cached = new Map<number, MoveDictLike>()
    for (const move of movesMap.values()) {
      if (move && typeof move.id === 'number' && !cached.has(move.id)) {
        cached.set(move.id, move)
      }
    }
    movesByIdCache.set(movesMap, cached)
  }
  return cached
}

export function getOrBuildLearnsetReverseIndex(
  learnsetData: MoveLearnsetLike,
): LearnsetReverseIndex {
  let cached = learnsetIndexCache.get(learnsetData)
  if (cached) return cached

  const bySpeciesForm = new Map<string, IndexedMoveLearner[]>()
  const nonDefaultFormMovesByPid = new Map<number, Set<number>>()
  for (const [moveKey, tuples] of Object.entries(learnsetData.byMove)) {
    const moveId = Number.parseInt(moveKey, 10)
    if (!Number.isFinite(moveId)) continue
    for (const tuple of tuples) {
      const pid = tuple[0]
      const formIdx = tuple[1]
      const gen = tuple[2]
      const mask = tuple[3]
      const hint = tuple.length > 4 ? tuple[4] : undefined
      const key = `${pid}:${formIdx}`
      let list = bySpeciesForm.get(key)
      if (!list) {
        list = []
        bySpeciesForm.set(key, list)
      }
      list.push({ moveId, gen, mask, hint })
      if (formIdx !== 0) {
        let nonDefSet = nonDefaultFormMovesByPid.get(pid)
        if (!nonDefSet) {
          nonDefSet = new Set<number>()
          nonDefaultFormMovesByPid.set(pid, nonDefSet)
        }
        nonDefSet.add(moveId)
      }
    }
  }
  cached = { bySpeciesForm, nonDefaultFormMovesByPid }
  learnsetIndexCache.set(learnsetData, cached)
  return cached
}

function easeFromMask(mask: number): number {
  let score = 0
  if (mask & 1) score = Math.max(score, 100) // levelUp
  if (mask & 2) score = Math.max(score, 90) // tm
  if (mask & 8) score = Math.max(score, 70) // tutor
  if (mask & 16) score = Math.max(score, 55) // preEvo
  if (mask & 4) score = Math.max(score, 40) // egg
  return score
}

export function resolveFormIndex(entry: BattleRosterEntry, formKeys: readonly string[]): number {
  if (entry.formKey === 'default' || entry.isDefault) return 0
  const idx = formKeys.indexOf(entry.formKey)
  return idx >= 0 ? idx : 0
}

const SPECIAL_BATTLE_FORM_KINDS = new Set<string>(['mega', 'gmax', 'primal'])

export function isSpecialBattleForm(entry: BattleRosterEntry): boolean {
  return SPECIAL_BATTLE_FORM_KINDS.has(entry.formKind)
}

function findMoldBreakerAbility(
  entry: BattleRosterEntry,
): { name: string; isHidden: boolean } | null {
  for (const ab of entry.abilities.normal) {
    if (MOLD_BREAKER_ABILITIES.has(ab)) return { name: ab, isHidden: false }
  }
  for (const ab of entry.abilities.hidden) {
    if (MOLD_BREAKER_ABILITIES.has(ab)) return { name: ab, isHidden: true }
  }
  return null
}

function lookupTopCounterMoves(
  entry: BattleRosterEntry,
  targetDefendTypes: readonly PokemonTypeZh[],
  era: TypeChartEra,
  targetAbilityRule: AbilityDefenseModifier | null,
  env: { weather: WeatherKind; terrain: TerrainKind; grounded?: boolean; ignoreTargetAbility: boolean },
  movesMap: ReadonlyMap<string, MoveDictLike>,
  learnsetData: MoveLearnsetLike,
  genFilter: number | null,
  maxCount = 2,
): CounterMoveHint[] {
  const reverseIndex = getOrBuildLearnsetReverseIndex(learnsetData)
  const formIdx = resolveFormIndex(entry, learnsetData.formKeys)
  const formRecords = reverseIndex.bySpeciesForm.get(`${entry.id}:${formIdx}`)
  const defaultRecords = formIdx !== 0 ? reverseIndex.bySpeciesForm.get(`${entry.id}:0`) : undefined
  const records: IndexedMoveLearner[] = []
  if (formRecords) records.push(...formRecords)
  // 非地区形态（如洛托姆家电形态 / Mega / 超极巨）合并默认形态通用招式，
  // 并剔除同物种其他非默认形态已独立持有、但当前形态未持有的专属招式（如避免加热/旋转洛托姆串入结冰洛托姆的暴风雪）
  if (defaultRecords && (entry.formKind !== 'regional' || !formRecords)) {
    const ownMoveIds = new Set<number>()
    if (formRecords) {
      for (const rec of formRecords) ownMoveIds.add(rec.moveId)
    }
    const otherFormMoves = reverseIndex.nonDefaultFormMovesByPid.get(entry.id)
    for (const rec of defaultRecords) {
      if (otherFormMoves && otherFormMoves.has(rec.moveId) && !ownMoveIds.has(rec.moveId)) {
        continue
      }
      records.push(rec)
    }
  }
  if (records.length === 0) return []

  const moveById = getMoveByIdMap(movesMap)
  const hasMoldBreaker = Boolean(findMoldBreakerAbility(entry))
  const ignoreAbility = env.ignoreTargetAbility || hasMoldBreaker
  const targetAirborne = isTargetAirborne(
    targetDefendTypes,
    ignoreAbility && targetAbilityRule?.ignorableByMoldBreaker ? null : targetAbilityRule?.nameZh,
    env.grounded,
  )

  const prefersPhysical = entry.baseStats.atk >= entry.baseStats.spa
  const bestByMoveId = new Map<number, { ease: number; hint?: string }>()
  for (const rec of records) {
    if (genFilter !== null && rec.gen !== genFilter) continue
    const ease = easeFromMask(rec.mask)
    const prev = bestByMoveId.get(rec.moveId)
    if (!prev || ease > prev.ease) {
      bestByMoveId.set(rec.moveId, { ease, hint: rec.hint && rec.hint !== '-' ? rec.hint : undefined })
    }
  }

  const scored: Array<{ move: CounterMoveHint; rank: number }> = []
  for (const [moveId, learnInfo] of bestByMoveId.entries()) {
    const def = moveById.get(moveId)
    if (!def) continue
    if (def.isZMove || def.isMaxMove || def.isGmaxMove) continue
    if (def.category !== '物理' && def.category !== '特殊') continue
    if (SELF_KO_MOVES.has(def.nameZh)) continue

    const powerNum = Number.parseInt(def.power, 10)
    if (!Number.isFinite(powerNum) || powerNum <= 0) continue

    const moveType = normalizeTypeZh(def.type)
    if (!moveType || !ERA_ACTIVE_TYPES[era].includes(moveType)) continue

    const accParsed = Number.parseInt(def.accuracy, 10)
    const accuracy = Number.isFinite(accParsed) ? accParsed : null

    const rawMult = calculateMoveMultiplier(moveType, targetDefendTypes, era, {
      moveName: def.nameZh,
      grounded: env.grounded,
    })
    const abilityMult = applyAbilityDefenseMultiplier(rawMult, moveType, targetAbilityRule, ignoreAbility)
    const envFactor =
      abilityMult === 0 ? 1 : getEnvAttackMultiplier(moveType, env.weather, env.terrain, targetAirborne)
    const effectiveMult = roundMult(abilityMult * envFactor)
    if (effectiveMult <= 1) continue

    const isStab = entry.types.includes(moveType)
    const stabFactor = isStab ? 1.5 : 1
    const accFactor = accuracy === null ? 1 : Math.min(1, accuracy / 100)
    const statFit =
      (def.category === '物理' && prefersPhysical) || (def.category === '特殊' && !prefersPhysical)
        ? 1.18
        : 0.78
    const drawbackPenalty = DRAWBACK_RECHARGE_MOVES.has(def.nameZh) ? 0.55 : 1
    const grassPenalty =
      env.terrain === 'grassy' &&
      !targetAirborne &&
      (def.nameZh === '地震' || def.nameZh === '重踏' || def.nameZh === '震级')
        ? 0.55
        : 1

    const effectivePower = powerNum * stabFactor * effectiveMult * accFactor * statFit * drawbackPenalty * grassPenalty
    const rank = effectivePower + learnInfo.ease * 0.08 + (def.priority && def.priority > 0 ? 12 : 0)

    let specialRule: string | undefined
    if (def.nameZh === '冷冻干燥') specialRule = '对水属性强制 2×'
    else if (def.nameZh === '千箭齐发') specialRule = '击落飞行系'
    else if (def.nameZh === '飞身重压') specialRule = '格斗+飞行双判定'
    else if (DRAWBACK_RECHARGE_MOVES.has(def.nameZh)) specialRule = '需蓄力或硬直'

    scored.push({
      rank,
      move: {
        id: def.id,
        nameZh: def.nameZh,
        type: moveType,
        category: def.category,
        power: powerNum,
        accuracy,
        isStab,
        multiplier: effectiveMult,
        easeScore: learnInfo.ease,
        methodHint: learnInfo.hint,
        specialRule,
      },
    })
  }

  scored.sort((a, b) => b.rank - a.rank)
  return scored.slice(0, maxCount).map((item) => item.move)
}

// ---------------------------------------------------------------------------
// 9. 核心函数 2：推荐打手引擎 recommendCounters（真·太晶攻防分离）
// ---------------------------------------------------------------------------

const LEGENDARY_TAGS = new Set<string>(['传说的宝可梦', '幻之宝可梦'])

export function isLegendaryEntry(entry: BattleRosterEntry): boolean {
  return entry.tags.some((t) => LEGENDARY_TAGS.has(t))
}

export interface IncomingThreat {
  type: PokemonTypeZh
  stabFactor: number
  source: CounterRecommendation['worstIncomingSource']
}

export function buildIncomingThreats(
  target: CounterTargetSpec,
  era: TypeChartEra,
): IncomingThreat[] {
  const activeSet = new Set(ERA_ACTIVE_TYPES[era])
  const origTypes = normalizeUniqueTypes(target.types, era)
  const teraType =
    target.teraType && activeSet.has(target.teraType) ? target.teraType : null

  const map = new Map<PokemonTypeZh, IncomingThreat>()
  const upsert = (threat: IncomingThreat) => {
    const prev = map.get(threat.type)
    if (!prev || threat.stabFactor > prev.stabFactor) {
      map.set(threat.type, threat)
    }
  }

  for (const t of origTypes) {
    const isSameTera = teraType === t
    upsert({
      type: t,
      stabFactor: isSameTera ? 2.0 : 1.5,
      source: isSameTera ? 'tera-adapt-stab' : 'orig-stab',
    })
  }

  if (teraType && !origTypes.includes(teraType)) {
    upsert({
      type: teraType,
      stabFactor: 1.5,
      source: 'tera-stab',
    })
  }

  for (const raw of target.opponentMoveTypes ?? []) {
    const mt = normalizeTypeZh(raw)
    if (!mt || !activeSet.has(mt)) continue
    if (!map.has(mt)) {
      upsert({
        type: mt,
        stabFactor: 1.0,
        source: 'coverage',
      })
    }
  }

  return [...map.values()]
}

function pickBestAbilityAndWorstIncoming(
  entry: BattleRosterEntry,
  threats: readonly IncomingThreat[],
  era: TypeChartEra,
  weather: WeatherKind,
  terrain: TerrainKind,
): {
  abilityName: string | null
  isHidden: boolean
  worstWeighted: number
  worstRawMult: number
  worstType: PokemonTypeZh
  worstSource: CounterRecommendation['worstIncomingSource']
  avgWeighted: number
  immuneTypes: PokemonTypeZh[]
  resistAbilityRule: AbilityDefenseModifier | null
  allResisted: boolean
} {
  const candidates: Array<{ name: string | null; isHidden: boolean }> = []
  for (const ab of entry.abilities.normal) {
    candidates.push({ name: ab, isHidden: false })
  }
  for (const ab of entry.abilities.hidden) {
    if (!candidates.some((c) => c.name === ab)) {
      candidates.push({ name: ab, isHidden: true })
    }
  }
  if (candidates.length === 0) {
    candidates.push({ name: null, isHidden: false })
  }

  let best: ReturnType<typeof pickBestAbilityAndWorstIncoming> | null = null
  let bestThreatScore = Number.POSITIVE_INFINITY

  for (const cand of candidates) {
    const rule = cand.name ? ABILITY_DEFENSE_MODIFIER_MAP.get(cand.name) ?? null : null
    const airborne = isTargetAirborne(entry.types, rule?.nameZh, false)
    let worstWeighted = -1
    let worstRawMult = 0
    let worstType: PokemonTypeZh = threats[0]?.type ?? '一般'
    let worstSource: CounterRecommendation['worstIncomingSource'] = threats[0]?.source ?? 'orig-stab'
    let sumWeighted = 0
    const immuneTypes: PokemonTypeZh[] = []
    let allResisted = true

    for (const thr of threats) {
      const baseMult = getEffectiveMultiplier(thr.type, entry.types, era)
      const abMult = applyAbilityDefenseMultiplier(baseMult, thr.type, rule, false)
      const envFactor = abMult === 0 ? 1 : getEnvAttackMultiplier(thr.type, weather, terrain, airborne)
      const finalMult = roundMult(abMult * envFactor)
      const weighted = finalMult * thr.stabFactor
      sumWeighted += weighted
      if (finalMult === 0) {
        if (rule?.category === 'immune' && rule.affectedTypes.includes(thr.type)) {
          immuneTypes.push(thr.type)
        }
      }
      if (finalMult >= 1) allResisted = false
      if (weighted > worstWeighted) {
        worstWeighted = weighted
        worstRawMult = finalMult
        worstType = thr.type
        worstSource = thr.source
      }
    }

    const avgWeighted = threats.length > 0 ? sumWeighted / threats.length : 1
    // 同分优先非梦特
    const score = worstWeighted * 1.4 + avgWeighted * 0.6 + (cand.isHidden ? 0.01 : 0)
    if (score < bestThreatScore) {
      bestThreatScore = score
      best = {
        abilityName: cand.name,
        isHidden: cand.isHidden,
        worstWeighted: roundMult(worstWeighted),
        worstRawMult,
        worstType,
        worstSource,
        avgWeighted: roundMult(avgWeighted),
        immuneTypes,
        resistAbilityRule: rule,
        allResisted: threats.length > 0 && allResisted,
      }
    }
  }

  return best!
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val))
}

function scoreDefenseFromIncoming(worstRawMult: number, worstWeighted: number, avgWeighted: number): number {
  let base = 13
  if (worstRawMult === 0) base = 28
  else if (worstRawMult <= 0.25) base = 25
  else if (worstRawMult <= 0.5) base = 21
  else if (worstRawMult < 1) base = 17
  else if (worstRawMult === 1) base = 13
  else if (worstRawMult < 2) base = 7
  else if (worstRawMult < 4) base = 2
  else base = -12

  // 叠加本系 / 太晶 2.0× 的额外承伤惩罚
  if (worstWeighted >= 3.5) base -= 4
  else if (worstWeighted >= 2.5) base -= 2

  // 兼顾整体威胁均值
  base += clamp((1.5 - avgWeighted) * 4, -6, 6)
  return base
}

function scoreBulkStat(
  entry: BattleRosterEntry,
  weather: WeatherKind,
  preferDefSide: CounterTargetSpec['preferDefSide'],
): number {
  const { hp, def, spd } = entry.baseStats
  const effDef = weather === 'snow' && entry.types.includes('冰') ? def * 1.5 : def
  const effSpd = weather === 'sand' && entry.types.includes('岩石') ? spd * 1.5 : spd
  const bulk =
    preferDefSide === 'physical'
      ? hp + effDef
      : preferDefSide === 'special'
        ? hp + effSpd
        : hp + (effDef + effSpd) / 2
  return clamp(((bulk - 110) / 140) * 12, 0, 12)
}

function scoreOffenseMultiplier(mult: number, isStab: boolean): number {
  let score = 8
  if (mult === 0) score = -18
  else if (mult <= 0.25) score = 0.5
  else if (mult < 1) score = 2.5
  else if (mult === 1) score = 8
  else if (mult < 2) score = 15
  else if (mult < 4) score = 22
  else score = 30
  if (isStab && mult >= 2) score += mult >= 4 ? 8 : 6
  else if (isStab && mult >= 1) score += 2
  return score
}

export function evaluateCounterCore(
  entry: BattleRosterEntry,
  targetDefendTypes: readonly PokemonTypeZh[],
  targetAbilityRule: AbilityDefenseModifier | null,
  threats: readonly IncomingThreat[],
  era: TypeChartEra,
  weather: WeatherKind,
  terrain: TerrainKind,
  preferDefSide: CounterTargetSpec['preferDefSide'],
  ignoreTargetAbility: boolean,
  grounded: boolean,
  referenceGen: number | null,
): Omit<CounterRecommendation, 'recommendedMoves'> {
  const moldBreakerInfo = findMoldBreakerAbility(entry)
  const effectiveIgnoreAbility = ignoreTargetAbility || Boolean(moldBreakerInfo)
  const targetAirborne = isTargetAirborne(
    targetDefendTypes,
    effectiveIgnoreAbility && targetAbilityRule?.ignorableByMoldBreaker ? null : targetAbilityRule?.nameZh,
    grounded,
  )

  let bestAttackType: PokemonTypeZh = entry.types[0] ?? '一般'
  let bestAttackMultiplier = -1
  let isStabBest = true
  let bestAttackPiercedAbility = false

  for (const atkType of entry.types) {
    if (!ERA_ACTIVE_TYPES[era].includes(atkType)) continue
    const raw = getEffectiveMultiplier(atkType, targetDefendTypes, era, { grounded })
    const blockedMult = applyAbilityDefenseMultiplier(raw, atkType, targetAbilityRule, false)
    const abMult = applyAbilityDefenseMultiplier(raw, atkType, targetAbilityRule, effectiveIgnoreAbility)
    const envFactor = abMult === 0 ? 1 : getEnvAttackMultiplier(atkType, weather, terrain, targetAirborne)
    const finalMult = roundMult(abMult * envFactor)
    if (finalMult > bestAttackMultiplier) {
      bestAttackMultiplier = finalMult
      bestAttackType = atkType
      isStabBest = true
      bestAttackPiercedAbility = Boolean(
        !ignoreTargetAbility &&
          moldBreakerInfo &&
          targetAbilityRule?.ignorableByMoldBreaker &&
          abMult > blockedMult,
      )
    }
  }
  if (bestAttackMultiplier < 0) bestAttackMultiplier = 1

  const incoming = pickBestAbilityAndWorstIncoming(entry, threats, era, weather, terrain)

  const offStat = Math.max(entry.baseStats.atk, entry.baseStats.spa)
  const offenseScore = roundMult(
    scoreOffenseMultiplier(bestAttackMultiplier, isStabBest) + clamp(((offStat - 50) / 100) * 10, 0, 10),
  )
  let defenseScore =
    scoreDefenseFromIncoming(incoming.worstRawMult, incoming.worstWeighted, incoming.avgWeighted) +
    scoreBulkStat(entry, weather, preferDefSide)
  if (incoming.immuneTypes.length > 0) defenseScore += 4
  if (incoming.resistAbilityRule?.nameZh === '神奇守护' && incoming.worstRawMult === 0) defenseScore += 8
  defenseScore = roundMult(defenseScore)

  const isInGen = referenceGen === null ? true : entry.gens.includes(referenceGen)
  const speedScore = clamp(((entry.baseStats.spe - 35) / 100) * 8, 0, 8)
  const bstScore = clamp(((entry.baseStats.total - 350) / 280) * 5, 0, 5)
  const utilityScore = roundMult(speedScore + bstScore + (incoming.isHidden ? 0 : 1) + (isInGen ? 1 : 0))

  const highlights: string[] = []
  if (bestAttackPiercedAbility && moldBreakerInfo && targetAbilityRule) {
    highlights.push(`${moldBreakerInfo.name}穿${targetAbilityRule.nameZh}`)
  }
  if (incoming.immuneTypes.length > 0) {
    highlights.push(`免疫${incoming.immuneTypes.slice(0, 2).join('/')}`)
  } else if (incoming.resistAbilityRule && incoming.resistAbilityRule.category === 'resist') {
    highlights.push(`${incoming.resistAbilityRule.nameZh}减伤`)
  }
  if (bestAttackMultiplier >= 4) {
    highlights.push(`4×本系${bestAttackType}`)
  } else if (bestAttackMultiplier >= 2) {
    highlights.push(`2×本系${bestAttackType}`)
  } else if (bestAttackMultiplier >= 1.5) {
    highlights.push(`本系${bestAttackType}强化`)
  }
  if (incoming.allResisted && incoming.immuneTypes.length === 0) {
    highlights.push(threats.length >= 2 ? '抗全威胁本系' : `抗${incoming.worstType}`)
  }
  if (entry.baseStats.spe >= 105 && highlights.length < 3) {
    highlights.push('高速先手')
  }
  if (highlights.length === 0 && entry.baseStats.total >= 520) {
    highlights.push('高种族均衡')
  }
  if (incoming.isHidden && incoming.immuneTypes.length > 0 && highlights.length < 3) {
    highlights.push('需梦特')
  }

  const resolvedAbilityName =
    bestAttackPiercedAbility && moldBreakerInfo ? moldBreakerInfo.name : incoming.abilityName
  const resolvedAbilityIsHidden =
    bestAttackPiercedAbility && moldBreakerInfo ? moldBreakerInfo.isHidden : incoming.isHidden

  return {
    entry,
    score: roundMult(offenseScore + defenseScore + utilityScore),
    offenseScore,
    defenseScore,
    utilityScore,
    bestAttackType,
    bestAttackMultiplier,
    isStabBest,
    worstIncomingMultiplier: incoming.worstRawMult,
    worstIncomingType: incoming.worstType,
    worstIncomingSource: incoming.worstSource,
    matchedAbility: resolvedAbilityName,
    matchedAbilityIsHidden: resolvedAbilityIsHidden,
    highlights: highlights.slice(0, 3),
    isInGen,
  }
}

export interface EnrichCounterOptions {
  env?: BattleEnvOptions
  genFilter?: number | null
  movesMap?: ReadonlyMap<string, MoveDictLike>
  learnsetData?: MoveLearnsetLike
  maxMoves?: number
}

/**
 * 为已排序的推荐打手批次按需补充可学克制实招与破格回写信息。
 * 不修改传入数组中的原始对象，返回新数组与浅拷贝条目。
 */
export function enrichCounterRecommendations(
  items: readonly CounterRecommendation[],
  target: CounterTargetSpec,
  options: EnrichCounterOptions = {},
): CounterRecommendation[] {
  if (!options.movesMap || !options.learnsetData || items.length === 0) {
    return [...items]
  }
  const env = options.env ?? {}
  const era: TypeChartEra = env.era ?? 'gen6+'
  const weather: WeatherKind = env.weather ?? 'none'
  const terrain: TerrainKind = env.terrain ?? 'none'
  const ignoreTargetAbility = Boolean(env.ignoreTargetAbility)
  const grounded = Boolean(env.grounded)
  const genFilter = options.genFilter ?? null
  const maxMoves = options.maxMoves ?? 2

  const activeSet = new Set(ERA_ACTIVE_TYPES[era])
  const defendTypes =
    target.teraType && activeSet.has(target.teraType)
      ? [target.teraType]
      : normalizeUniqueTypes(target.types, era)
  if (defendTypes.length === 0) return [...items]

  const targetAbilityName = target.ability ?? env.targetAbility ?? null
  const targetAbilityRule = targetAbilityName
    ? ABILITY_DEFENSE_MODIFIER_MAP.get(targetAbilityName.trim()) ?? null
    : null

  return items.map((src) => {
    const item: CounterRecommendation = {
      ...src,
      highlights: [...src.highlights],
    }
    const moves = lookupTopCounterMoves(
      item.entry,
      defendTypes,
      era,
      targetAbilityRule,
      { weather, terrain, grounded, ignoreTargetAbility },
      options.movesMap!,
      options.learnsetData!,
      genFilter,
      maxMoves,
    )
    item.recommendedMoves = moves
    if (moves.length > 0 && moves[0].multiplier > item.bestAttackMultiplier) {
      item.bestAttackType = moves[0].type
      item.bestAttackMultiplier = moves[0].multiplier
      item.isStabBest = moves[0].isStab
      const moldInfo = findMoldBreakerAbility(item.entry)
      if (
        !ignoreTargetAbility &&
        moldInfo &&
        targetAbilityRule?.ignorableByMoldBreaker
      ) {
        const rawMoveMult = calculateMoveMultiplier(moves[0].type, defendTypes, era, {
          moveName: moves[0].nameZh,
          grounded,
        })
        const blockedMoveMult = applyAbilityDefenseMultiplier(
          rawMoveMult,
          moves[0].type,
          targetAbilityRule,
          false,
        )
        const piercedMoveMult = applyAbilityDefenseMultiplier(
          rawMoveMult,
          moves[0].type,
          targetAbilityRule,
          true,
        )
        if (piercedMoveMult > blockedMoveMult) {
          item.matchedAbility = moldInfo.name
          item.matchedAbilityIsHidden = moldInfo.isHidden
          const pierceTag = `${moldInfo.name}穿${targetAbilityRule.nameZh}`
          if (!item.highlights.includes(pierceTag)) {
            item.highlights = [pierceTag, ...item.highlights].slice(0, 3)
          }
        }
      }
      if (!moves[0].isStab && item.highlights.length < 3) {
        item.highlights.push(`补盲${moves[0].type}`)
      }
    }
    return item
  })
}

/**
 * 按指定战术维度对推荐打手列表排序（返回新数组，不修改传入数组）。
 */
export function sortCounterRecommendations(
  items: readonly CounterRecommendation[],
  sortMode: CounterSortMode,
): CounterRecommendation[] {
  const next = [...items]
  switch (sortMode) {
    case 'defense':
      next.sort(
        (a, b) =>
          b.defenseScore - a.defenseScore ||
          a.worstIncomingMultiplier - b.worstIncomingMultiplier ||
          b.score - a.score,
      )
      break
    case 'offense':
      next.sort(
        (a, b) =>
          b.bestAttackMultiplier - a.bestAttackMultiplier ||
          b.offenseScore - a.offenseScore ||
          b.score - a.score,
      )
      break
    case 'speed':
      next.sort(
        (a, b) =>
          b.entry.baseStats.spe - a.entry.baseStats.spe ||
          b.bestAttackMultiplier - a.bestAttackMultiplier ||
          b.score - a.score,
      )
      break
    case 'balanced':
    default:
      next.sort((a, b) => b.score - a.score || b.entry.baseStats.total - a.entry.baseStats.total)
      break
  }
  return next
}

export function recommendCounters(
  target: CounterTargetSpec,
  roster: readonly BattleRosterEntry[],
  options: RecommendCountersOptions = {},
): CounterRecommendation[] {
  const env = options.env ?? {}
  const era: TypeChartEra = env.era ?? 'gen6+'
  const weather: WeatherKind = env.weather ?? 'none'
  const terrain: TerrainKind = env.terrain ?? 'none'
  const finalEvoOnly = options.finalEvoOnly ?? true
  const excludeLegendary = options.excludeLegendary ?? true
  const includeSpecialBattleForms = options.includeSpecialBattleForms ?? false
  const caughtOnly = options.caughtOnly ?? false
  const caughtSet = options.caughtSet
  const genFilter = options.genFilter ?? null
  const referenceGen = options.referenceGen ?? genFilter
  const limit = options.limit ?? 48
  const effectiveOnly = options.effectiveOnly ?? false
  const ignoreTargetAbility = Boolean(env.ignoreTargetAbility)
  const grounded = Boolean(env.grounded)

  // 真·太晶攻防分离：防守端仅看太晶单属性，进攻威胁端保留原双本 + 太晶（同属 2.0×）+ 真实招式
  const activeSet = new Set(ERA_ACTIVE_TYPES[era])
  const defendTypes =
    target.teraType && activeSet.has(target.teraType)
      ? [target.teraType]
      : normalizeUniqueTypes(target.types, era)
  if (defendTypes.length === 0) return []

  const targetAbilityName = target.ability ?? env.targetAbility ?? null
  const targetAbilityRule = targetAbilityName
    ? ABILITY_DEFENSE_MODIFIER_MAP.get(targetAbilityName.trim()) ?? null
    : null
  const threats = buildIncomingThreats(target, era)

  const filtered = roster.filter((entry) => {
    if (finalEvoOnly && !entry.isFinalEvo) return false
    if (excludeLegendary && isLegendaryEntry(entry)) return false
    if (!includeSpecialBattleForms && isSpecialBattleForm(entry)) return false
    if (caughtOnly && caughtSet && !caughtSet.has(entry.id)) return false
    if (genFilter !== null && !entry.gens.includes(genFilter)) return false
    // 排除与时代不兼容的属性形态（例如 Gen1/Gen2-5 下不推荐含妖精/钢/恶的宝可梦）
    if (era === 'gen1' && entry.types.some((t) => GEN1_EXCLUDED.has(t))) return false
    if (era === 'gen2-5' && entry.types.some((t) => GEN2_5_EXCLUDED.has(t))) return false
    return true
  })

  const prelim: CounterRecommendation[] = filtered.map((entry) => ({
    ...evaluateCounterCore(
      entry,
      defendTypes,
      targetAbilityRule,
      threats,
      era,
      weather,
      terrain,
      target.preferDefSide,
      ignoreTargetAbility,
      grounded,
      referenceGen,
    ),
    recommendedMoves: [],
  }))

  prelim.sort((a, b) => b.score - a.score || b.entry.baseStats.total - a.entry.baseStats.total)

  let pool = prelim
  if (effectiveOnly) {
    const effective = prelim.filter((r) => r.bestAttackMultiplier >= 2)
    pool = effective.length > 0 ? effective : prelim.slice(0, 48)
  }

  const topSlice = Number.isFinite(limit) ? pool.slice(0, limit) : pool

  if (options.movesMap && options.learnsetData) {
    const lookupCount =
      options.moveLookupLimit !== undefined && Number.isFinite(options.moveLookupLimit)
        ? Math.max(0, Math.min(topSlice.length, options.moveLookupLimit))
        : topSlice.length
    if (lookupCount === topSlice.length) {
      return enrichCounterRecommendations(topSlice, target, {
        env,
        genFilter,
        movesMap: options.movesMap,
        learnsetData: options.learnsetData,
        maxMoves: 2,
      })
    }
    const enrichedHead = enrichCounterRecommendations(topSlice.slice(0, lookupCount), target, {
      env,
      genFilter,
      movesMap: options.movesMap,
      learnsetData: options.learnsetData,
      maxMoves: 2,
    })
    return [...enrichedHead, ...topSlice.slice(lookupCount)]
  }

  return topSlice
}

// ---------------------------------------------------------------------------
// 10. 核心函数 3：打击面体检 analyzeOffensiveCoverage
// ---------------------------------------------------------------------------

function bestCoverageMultiplierForTarget(
  attackTypes: readonly PokemonTypeZh[],
  defendTypes: readonly PokemonTypeZh[],
  era: TypeChartEra,
  weather: WeatherKind,
  terrain: TerrainKind,
  specialMoves?: SpecialMoveCoverageFlags,
): number {
  let best = -1
  const airborne = isTargetAirborne(defendTypes, null, false)
  for (const atk of attackTypes) {
    const raw = calculateMoveMultiplier(atk, defendTypes, era, { specialMoves })
    const envFactor = raw === 0 ? 1 : getEnvAttackMultiplier(atk, weather, terrain, airborne)
    const mult = roundMult(raw * envFactor)
    if (mult > best) best = mult
  }
  return best < 0 ? 1 : best
}

export function analyzeOffensiveCoverage(
  attackTypes: readonly PokemonTypeZh[],
  roster: readonly BattleRosterEntry[],
  options: AnalyzeCoverageOptions = {},
): CoverageResult {
  const era: TypeChartEra = options.era ?? 'gen6+'
  const weather: WeatherKind = options.weather ?? 'none'
  const terrain: TerrainKind = options.terrain ?? 'none'
  const genFilter = options.genFilter ?? null
  const finalEvoOnly = options.finalEvoOnly ?? false
  const includeNonDefaultForms = options.includeNonDefaultForms ?? false
  const specialMoves = options.specialMoves

  const activeTypes = ERA_ACTIVE_TYPES[era]
  const maxAttackTypes = options.maxAttackTypes ?? 4
  const normalizedAttacks = normalizeUniqueTypes(attackTypes, era).slice(0, maxAttackTypes)

  const seenKeys = new Set<string>()
  const pool: BattleRosterEntry[] = []
  for (const entry of roster) {
    if (!includeNonDefaultForms && !entry.isDefault) continue
    if (finalEvoOnly && !entry.isFinalEvo) continue
    if (genFilter !== null && !entry.gens.includes(genFilter)) continue
    if (era === 'gen1' && entry.types.some((t) => GEN1_EXCLUDED.has(t))) continue
    if (era === 'gen2-5' && entry.types.some((t) => GEN2_5_EXCLUDED.has(t))) continue
    const dedupKey = includeNonDefaultForms ? entry.key : String(entry.id)
    if (seenKeys.has(dedupKey)) continue
    seenKeys.add(dedupKey)
    pool.push(entry)
  }

  let superEffectiveCount = 0
  let neutralCount = 0
  let resistedCount = 0
  let immuneCount = 0
  const blindSpots: CoverageTargetRef[] = []
  const immuneSpots: CoverageTargetRef[] = []

  for (const entry of pool) {
    const mult =
      normalizedAttacks.length === 0
        ? 1
        : bestCoverageMultiplierForTarget(
            normalizedAttacks,
            entry.types,
            era,
            weather,
            terrain,
            specialMoves,
          )
    if (mult === 0) {
      immuneCount += 1
      const ref: CoverageTargetRef = {
        key: entry.key,
        id: entry.id,
        nameZh: entry.isDefault ? entry.speciesName : entry.formName,
        types: entry.types,
        mediaId: entry.mediaId,
        bestMultiplier: mult,
      }
      immuneSpots.push(ref)
      blindSpots.push(ref)
    } else if (mult < 1) {
      resistedCount += 1
      blindSpots.push({
        key: entry.key,
        id: entry.id,
        nameZh: entry.isDefault ? entry.speciesName : entry.formName,
        types: entry.types,
        mediaId: entry.mediaId,
        bestMultiplier: mult,
      })
    } else if (mult > 1) {
      superEffectiveCount += 1
    } else {
      neutralCount += 1
    }
  }

  const singleTypeMultipliers: Partial<Record<PokemonTypeZh, number>> = {}
  for (const defType of activeTypes) {
    singleTypeMultipliers[defType] =
      normalizedAttacks.length === 0
        ? 1
        : bestCoverageMultiplierForTarget(
            normalizedAttacks,
            [defType],
            era,
            weather,
            terrain,
            specialMoves,
          )
  }

  const poolCount = pool.length
  const superEffectiveRate = poolCount > 0 ? roundMult(superEffectiveCount / poolCount) : 0
  const neutralOrBetterRate =
    poolCount > 0 ? roundMult((superEffectiveCount + neutralCount) / poolCount) : 0

  // 模拟再加 1 个属性计算最佳补盲推荐（未满 4 属性或用于替换思路参考）
  const suggestedAdditions: CoverageAdditionSuggestion[] = []
  if (normalizedAttacks.length > 0 && poolCount > 0) {
    for (const candidate of activeTypes) {
      if (normalizedAttacks.includes(candidate)) continue
      let newSE = 0
      let newNeutralOrBetter = 0
      let resolvedBlind = 0
      for (const entry of pool) {
        const curMult = bestCoverageMultiplierForTarget(
          normalizedAttacks,
          entry.types,
          era,
          weather,
          terrain,
          specialMoves,
        )
        const candMult = bestCoverageMultiplierForTarget(
          [candidate],
          entry.types,
          era,
          weather,
          terrain,
          specialMoves,
        )
        const merged = Math.max(curMult, candMult)
        if (merged > 1) newSE += 1
        if (merged >= 1) newNeutralOrBetter += 1
        if (curMult < 1 && merged >= 1) resolvedBlind += 1
      }
      const gainedSuperEffective = newSE - superEffectiveCount
      const newSERate = roundMult(newSE / poolCount)
      const newNRate = roundMult(newNeutralOrBetter / poolCount)
      const reason =
        resolvedBlind > 0
          ? `补「${candidate}」可解决 ${resolvedBlind} 个盲点，新增 ${gainedSuperEffective} 只绝佳`
          : `补「${candidate}」可新增 ${gainedSuperEffective} 只绝佳打击`
      suggestedAdditions.push({
        type: candidate,
        gainedSuperEffective,
        resolvedBlindSpots: resolvedBlind,
        newSuperEffectiveRate: newSERate,
        newNeutralOrBetterRate: newNRate,
        reason,
      })
    }
    suggestedAdditions.sort(
      (a, b) =>
        b.resolvedBlindSpots - a.resolvedBlindSpots ||
        b.gainedSuperEffective - a.gainedSuperEffective,
    )
  }

  let summaryText = ''
  if (normalizedAttacks.length === 0) {
    summaryText = '请选择 1～4 个攻击属性查看打击面覆盖率与盲点'
  } else if (blindSpots.length === 0) {
    summaryText = `当前组合对目标池 ${poolCount} 只实现零盲点全覆盖，绝佳率 ${(superEffectiveRate * 100).toFixed(1)}%`
  } else {
    const topHint = suggestedAdditions[0] ? `；${suggestedAdditions[0].reason}` : ''
    summaryText = `绝佳覆盖 ${superEffectiveCount}/${poolCount}（${(superEffectiveRate * 100).toFixed(1)}%），尚有 ${blindSpots.length} 只盲点${topHint}`
  }

  return {
    attackTypes: normalizedAttacks,
    era,
    poolCount,
    superEffectiveCount,
    neutralCount,
    resistedCount,
    immuneCount,
    superEffectiveRate,
    neutralOrBetterRate,
    blindSpots,
    immuneSpots,
    singleTypeMultipliers,
    suggestedAdditions: suggestedAdditions.slice(0, 3),
    summaryText,
  }
}

// ---------------------------------------------------------------------------
// 11. 核心函数 4：Boss 整队分析与一穿多 MVP 推荐 analyzeBossTeam
// ---------------------------------------------------------------------------

function extractMemberMoveTypes(
  member: BossPokemon,
  era: TypeChartEra,
  movesMap?: ReadonlyMap<string, MoveDictLike>,
): PokemonTypeZh[] {
  if (!movesMap) return []
  const activeSet = new Set(ERA_ACTIVE_TYPES[era])
  const out: PokemonTypeZh[] = []
  for (const moveName of [...member.moves, ...member.extraMoves]) {
    const def = movesMap.get(moveName)
    if (!def) continue
    if (def.category === '变化') continue
    const typeNorm = normalizeTypeZh(def.type)
    if (typeNorm && activeSet.has(typeNorm) && !out.includes(typeNorm)) {
      out.push(typeNorm)
    }
  }
  return out
}

export function analyzeBossTeam(
  battle: BossBattle,
  roster: readonly BattleRosterEntry[],
  options: AnalyzeBossOptions = {},
): BossTeamAnalysis {
  const era: TypeChartEra = battle.typeChartEra
  const weather: WeatherKind = options.weather ?? 'none'
  const terrain: TerrainKind = options.terrain ?? 'none'
  const branch = options.branch ?? battle.branch ?? null
  const onlyInGen = options.onlyInGen ?? false
  const excludeLegendary = options.excludeLegendary ?? true
  const includeSpecialBattleForms = options.includeSpecialBattleForms ?? false
  const caughtOnly = options.caughtOnly ?? false
  const caughtSet = options.caughtSet
  const limit = options.limit ?? 12

  const teamMembers = battle.team.filter((member) => {
    if (!branch || !member.branch) return true
    return member.branch === branch
  })

  const activeTypes = ERA_ACTIVE_TYPES[era]
  const warnings: string[] = []
  const warningSet = new Set<string>()
  const addWarning = (msg: string) => {
    if (!warningSet.has(msg)) {
      warningSet.add(msg)
      warnings.push(msg)
    }
  }

  if (era === 'gen1') {
    addWarning('本场适用第 1 世代相克表：无恶/钢/妖精，幽灵打超能力 0×，虫毒互克 2×')
  } else if (era === 'gen2-5') {
    addWarning('本场适用第 2～5 世代相克表：无妖精属性，钢系仍抵抗恶与幽灵')
  }
  for (const note of battle.gimmickNotes ?? []) {
    if (note) addWarning(note)
  }

  const memberMeta = teamMembers.map((member) => {
    const defendTypes =
      member.teraType && activeTypes.includes(member.teraType)
        ? [member.teraType]
        : normalizeUniqueTypes(member.types, era)
    const abilityRule = member.ability
      ? ABILITY_DEFENSE_MODIFIER_MAP.get(member.ability.trim()) ?? null
      : null
    const berryRule = member.item ? RESIST_BERRY_MAP.get(member.item.trim()) ?? null : null
    const moveTypes = extractMemberMoveTypes(member, era, options.movesMap)
    const threats = buildIncomingThreats(
      {
        types: member.types,
        teraType: member.teraType,
        ability: member.ability,
        item: member.item,
        opponentMoveTypes: moveTypes,
      },
      era,
    )

    if (member.teraType) {
      addWarning(
        `${member.nameZh}太晶化为「${member.teraType}」：防守按纯${member.teraType}计算，进攻仍保留${member.types.join('/')}本系威胁`,
      )
    }
    if (abilityRule) {
      addWarning(`${member.nameZh}特性「${abilityRule.nameZh}」：${abilityRule.note}`)
    }
    if (berryRule) {
      const berryRaw = getEffectiveMultiplier(berryRule.type, defendTypes, era)
      if (berryRule.alwaysTrigger || berryRaw >= 2) {
        addWarning(`${member.nameZh}携带「${berryRule.nameZh}」：${berryRule.note}`)
      }
    }
    if (member.extraMoves.length > 0) {
      addWarning(`${member.nameZh}额外招式：${member.extraMoves.join('、')}`)
    }

    return { member, defendTypes, abilityRule, berryRule, threats }
  })

  // 1) 计算 18（或当世代）属性对全队的打击热力
  const typeHeat: BossTeamTypeHeat[] = activeTypes.map((atkType) => {
    let superEffectiveCount = 0
    let quadEffectiveCount = 0
    let neutralCount = 0
    let resistedCount = 0
    let immuneCount = 0
    const berryBlockedNames: string[] = []
    const abilityBlockedNames: string[] = []
    const perMember: BossMemberHeatCell[] = []

    for (const meta of memberMeta) {
      const rawMultiplier = getEffectiveMultiplier(atkType, meta.defendTypes, era)
      const abMult = applyAbilityDefenseMultiplier(rawMultiplier, atkType, meta.abilityRule, false)
      const airborne = isTargetAirborne(meta.defendTypes, meta.abilityRule?.nameZh, false)
      const envFactor = abMult === 0 ? 1 : getEnvAttackMultiplier(atkType, weather, terrain, airborne)
      const finalMult = roundMult(abMult * envFactor)

      let blockedByAbility: string | null = null
      if (rawMultiplier > 0 && abMult === 0 && meta.abilityRule) {
        blockedByAbility = meta.abilityRule.nameZh
        abilityBlockedNames.push(meta.member.nameZh)
      }

      let weakenedByBerry: string | null = null
      if (
        meta.berryRule &&
        meta.berryRule.type === atkType &&
        (meta.berryRule.alwaysTrigger || finalMult >= 2)
      ) {
        weakenedByBerry = meta.berryRule.nameZh
        berryBlockedNames.push(meta.member.nameZh)
      }

      if (finalMult === 0) immuneCount += 1
      else if (finalMult >= 4) {
        superEffectiveCount += 1
        quadEffectiveCount += 1
      } else if (finalMult >= 2) {
        superEffectiveCount += 1
      } else if (finalMult < 1) {
        resistedCount += 1
      } else {
        neutralCount += 1
      }

      perMember.push({
        nameZh: meta.member.nameZh,
        dexId: meta.member.dexId,
        mediaId: meta.member.mediaId,
        multiplier: finalMult,
        rawMultiplier,
        usesTeraType: Boolean(meta.member.teraType),
        blockedByAbility,
        weakenedByBerry,
      })
    }

    return {
      type: atkType,
      superEffectiveCount,
      quadEffectiveCount,
      neutralCount,
      resistedCount,
      immuneCount,
      berryBlockedNames,
      abilityBlockedNames,
      perMember,
    }
  })

  typeHeat.sort(
    (a, b) =>
      b.superEffectiveCount - a.superEffectiveCount ||
      b.quadEffectiveCount - a.quadEffectiveCount ||
      a.immuneCount - b.immuneCount,
  )

  // 2) 筛选一穿多 MVP 打手
  const candidatePool = roster.filter((entry) => {
    if (!entry.isFinalEvo) return false
    if (excludeLegendary && isLegendaryEntry(entry)) return false
    if (!includeSpecialBattleForms && isSpecialBattleForm(entry)) return false
    if (caughtOnly && caughtSet && !caughtSet.has(entry.id)) return false
    if (onlyInGen && !entry.gens.includes(battle.gen)) return false
    if (era === 'gen1' && entry.types.some((t) => GEN1_EXCLUDED.has(t))) return false
    if (era === 'gen2-5' && entry.types.some((t) => GEN2_5_EXCLUDED.has(t))) return false
    return true
  })

  const scoredMvps: BossMvpRecommendation[] = candidatePool.map((entry) => {
    let totalScore = 0
    let coveredCount = 0
    let quadCount = 0
    let safeCount = 0
    let riskyCount = 0
    let matchedAbility: string | null = null
    const bestMatchDetails: BossMvpMemberMatch[] = []
    const immuneSet = new Set<string>()

    for (const meta of memberMeta) {
      const core = evaluateCounterCore(
        entry,
        meta.defendTypes,
        meta.abilityRule,
        meta.threats,
        era,
        weather,
        terrain,
        'both',
        false,
        false,
        battle.gen,
      )
      if (!matchedAbility && core.matchedAbility) {
        matchedAbility = core.matchedAbility
      }
      if (core.worstIncomingMultiplier === 0 && core.matchedAbility) {
        const rule = ABILITY_DEFENSE_MODIFIER_MAP.get(core.matchedAbility)
        if (rule?.category === 'immune') immuneSet.add(core.matchedAbility)
      }

      totalScore += core.score
      if (core.bestAttackMultiplier >= 2) coveredCount += 1
      if (core.bestAttackMultiplier >= 4) quadCount += 1
      if (core.worstIncomingMultiplier < 1) safeCount += 1
      if (core.worstIncomingMultiplier >= 2) riskyCount += 1

      let verdict: BossMvpMemberMatch['verdict'] = 'even'
      if (core.bestAttackMultiplier >= 2 && core.worstIncomingMultiplier < 1) verdict = 'dominate'
      else if (core.bestAttackMultiplier >= 2 && core.worstIncomingMultiplier < 2) verdict = 'advantage'
      else if (core.worstIncomingMultiplier >= 2) verdict = 'risky'

      bestMatchDetails.push({
        nameZh: meta.member.nameZh,
        dexId: meta.member.dexId,
        bestAttackType: core.bestAttackType,
        bestMultiplier: core.bestAttackMultiplier,
        worstIncomingMultiplier: core.worstIncomingMultiplier,
        worstIncomingType: core.worstIncomingType,
        verdict,
      })
    }

    const memberCount = memberMeta.length || 1
    const avgScore = roundMult(totalScore / memberCount + coveredCount * 4 + quadCount * 3 - riskyCount * 2.5)
    const highlights: string[] = []
    if (coveredCount > 0) highlights.push(`克制 ${coveredCount}/${memberMeta.length} 只`)
    if (quadCount > 0) highlights.push(`${quadCount} 只 4× 重创`)
    if (safeCount >= Math.ceil(memberCount / 2)) highlights.push(`稳扛 ${safeCount} 只`)
    if (immuneSet.size > 0 && highlights.length < 3) highlights.push([...immuneSet][0])
    if (riskyCount === 0 && memberCount > 0 && highlights.length < 3) highlights.push('无被克风险')

    return {
      entry,
      score: avgScore,
      coveredCount,
      quadCount,
      safeCount,
      riskyCount,
      matchedAbility,
      highlights: highlights.slice(0, 3),
      bestMatchDetails,
      recommendedMoves: [],
      isInGen: entry.gens.includes(battle.gen),
    }
  })

  scoredMvps.sort((a, b) => b.score - a.score || b.coveredCount - a.coveredCount)
  const topMvps = scoredMvps.slice(0, limit)

  // 若传了招式字典，按首位王牌/成员汇总代表推荐招式
  if (options.movesMap && options.learnsetData && memberMeta.length > 0) {
    const aceMeta = memberMeta[memberMeta.length - 1]
    for (const mvp of topMvps) {
      mvp.recommendedMoves = lookupTopCounterMoves(
        mvp.entry,
        aceMeta.defendTypes,
        era,
        aceMeta.abilityRule,
        { weather, terrain, ignoreTargetAbility: false },
        options.movesMap,
        options.learnsetData,
        onlyInGen ? battle.gen : null,
        2,
      )
    }
  }

  return {
    battleId: battle.id,
    era,
    branch,
    teamMembers,
    typeHeat,
    warnings,
    mvpCounters: topMvps,
  }
}
