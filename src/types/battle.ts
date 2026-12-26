import type { PokemonBaseStats, PokemonTypeZh } from './pokemon.ts'

export type TypeChartEra = 'gen1' | 'gen2-5' | 'gen6+' | 'inverse'

export type WeatherKind = 'none' | 'sun' | 'rain' | 'sand' | 'snow'

export type TerrainKind = 'none' | 'electric' | 'grassy' | 'psychic' | 'misty'

export type FormKind = 'default' | 'regional' | 'mega' | 'gmax' | 'primal' | 'form'

export type TrainerRole =
  | 'gym'
  | 'elite4'
  | 'champion'
  | 'villain'
  | 'rival'
  | 'trial'
  | 'star'
  | 'titan'
  | 'frontier'
  | 'noble'
  | 'raid7'

export type BadgeKind =
  | 'gym'
  | 'star'
  | 'titan'
  | 'zcrystal'
  | 'symbol'
  | 'print'
  | 'plate'
  | 'mark'

export type BattleFormat = 'single' | 'double' | 'multi' | 'raid' | 'noble'

export type BattleGimmick = 'tera' | 'mega' | 'gmax' | 'zmove' | 'noble'

export type StarterBranch = 'grass' | 'fire' | 'water'

export type BattleDifficulty = 'normal' | 'challenge'

export interface BattleRosterAbilities {
  normal: string[]
  hidden: string[]
}

export interface BattleRosterEntry {
  key: string
  id: number
  formKey: string
  formName: string
  speciesName: string
  formKind: FormKind
  mediaId: number
  generation: number
  types: PokemonTypeZh[]
  baseStats: PokemonBaseStats
  abilities: BattleRosterAbilities
  isFinalEvo: boolean
  isDefault: boolean
  gens: number[]
  tags: string[]
}

export interface BattleRosterDataset {
  version: number
  generatedAt: string
  count: number
  entries: BattleRosterEntry[]
}

export interface BossBadge {
  slug: string
  nameZh: string
  kind: BadgeKind
}

export interface BossPokemon {
  dexId: number
  formKey: string
  mediaId: number
  nameZh: string
  level: number
  types: PokemonTypeZh[]
  ability: string | null
  item: string | null
  teraType: PokemonTypeZh | null
  isMega: boolean
  isGmax: boolean
  moves: string[]
  extraMoves: string[]
  branch?: StarterBranch | null
}

export interface BossBattle {
  id: string
  title: string
  games: string[]
  gen: number
  typeChartEra: TypeChartEra
  role: TrainerRole
  battleFormat: BattleFormat
  isSignature: boolean
  isRematch: boolean
  difficulty: BattleDifficulty
  branch: StarterBranch | null
  badge: BossBadge | null
  gimmick: BattleGimmick | null
  gimmickNotes: string[]
  teraBadgeSlug: string | null
  isSequentialBoss: boolean
  team: BossPokemon[]
}

export interface BossTrainer {
  id: string
  nameZh: string
  wikiTitle: string
  primaryGen: number
  region: string
  roles: TrainerRole[]
  primaryRole: TrainerRole
  specialtyType: PokemonTypeZh | null
  portraitSlug: string | null
  defaultBadge: BossBadge | null
  aceMediaId: number
  aceSpeciesId: number
  aceName: string
  summary: string
  battles: BossBattle[]
}

export interface BossBattlesDataset {
  version: number
  archiveDate: string
  trainerCount: number
  battleCount: number
  trainers: BossTrainer[]
}

export interface BattleMediaAssetEntry {
  urls: string[]
  ext: string
}

export interface BattleMediaManifest {
  version: number
  allowedHosts: string[]
  trainer: Record<string, BattleMediaAssetEntry>
  badge: Record<string, BattleMediaAssetEntry>
}

export type AbilityModifierCategory = 'immune' | 'resist' | 'weak' | 'special'

export interface AbilityDefenseModifier {
  nameZh: string
  category: AbilityModifierCategory
  /** 受影响的属性；空数组表示依赖通用规则（如过滤/多重鳞片/神奇守护） */
  affectedTypes: PokemonTypeZh[]
  /** 单属性乘数（如 0、0.5、1.25、2）；条件型特性用 null 表示特殊逻辑 */
  multiplier: number | null
  /** 若受其他属性联动（如干燥皮肤火×1.25），额外映射 */
  extraMultipliers?: Partial<Record<PokemonTypeZh, number>>
  /** 是否可被破格/涡轮火焰/兆级电压/菌丝之力无视 */
  ignorableByMoldBreaker: boolean
  note: string
}

export interface ResistBerryInfo {
  nameZh: string
  nameEn: string
  type: PokemonTypeZh
  /** true 表示无需效果绝佳即可触发（仅一般系的灯浆果） */
  alwaysTrigger?: boolean
  note: string
}

export interface TypeSpecialTrait {
  type: PokemonTypeZh
  summary: string
  details: string[]
}

export interface DefensePreset {
  id: string
  label: string
  group: 'ironwall' | 'resistance-king' | 'fragile'
  types: PokemonTypeZh[]
  description: string
}

export interface WeatherRuleInfo {
  kind: WeatherKind
  label: string
  notes: string[]
}

export interface TerrainRuleInfo {
  kind: TerrainKind
  label: string
  notes: string[]
}

export interface SpecialMoveCoverageFlags {
  /** 冷冻干燥：对水属性相性强制改为 2×（反转模式随之反转） */
  freezeDry?: boolean
  /** 千箭齐发：击落飞行属性，使其对地面不再免疫 */
  thousandArrows?: boolean
  /** 飞身重压：格斗 + 飞行双属性复合判定 */
  flyingPress?: boolean
}

export interface BattleEnvOptions {
  era?: TypeChartEra
  weather?: WeatherKind
  terrain?: TerrainKind
  /** 防守方特性名（精确简体中文名，如「飘浮」「厚脂肪」「洁净之盐」） */
  targetAbility?: string | null
  /** 防守方携带道具（用于识别 18 种抗性果预警） */
  targetItem?: string | null
  /** 进攻方是否无视对手可忽略特性（破格 / 涡轮火焰 / 兆级电压 / 菌丝之力） */
  ignoreTargetAbility?: boolean
  /** 是否将飞行系视为已落地（重力 / 铁球 / 千箭齐发） */
  grounded?: boolean
}

export type MatchupBucketKey = '4x' | '2x' | '1x' | '0.5x' | '0.25x' | '0x'

export interface MatchupBuckets {
  '4x': PokemonTypeZh[]
  '2x': PokemonTypeZh[]
  '1x': PokemonTypeZh[]
  '0.5x': PokemonTypeZh[]
  '0.25x': PokemonTypeZh[]
  '0x': PokemonTypeZh[]
}

export interface MatchupDefenseResult {
  defendTypes: PokemonTypeZh[]
  era: TypeChartEra
  activeTypes: PokemonTypeZh[]
  multipliers: Partial<Record<PokemonTypeZh, number>>
  buckets: MatchupBuckets
  hints: string[]
  weatherNotes: string[]
  terrainNotes: string[]
  abilityEffect: AbilityDefenseModifier | null
  berryEffect: ResistBerryInfo | null
}

export interface CounterTargetSpec {
  types: PokemonTypeZh[]
  teraType?: PokemonTypeZh | null
  ability?: string | null
  item?: string | null
  /** 对手真实配招属性（包含 4 招 + 额外招式），用于核算非本系补盲威胁 */
  opponentMoveTypes?: PokemonTypeZh[]
  /** 偏好打击物理防端还是特防防端（缺省自动均衡） */
  preferDefSide?: 'physical' | 'special' | 'both'
}

export interface CounterMoveHint {
  id: number
  nameZh: string
  type: PokemonTypeZh
  category: '物理' | '特殊'
  power: number
  accuracy: number | null
  isStab: boolean
  multiplier: number
  easeScore: number
  methodHint?: string
  specialRule?: string
}

export interface CounterRecommendation {
  entry: BattleRosterEntry
  score: number
  offenseScore: number
  defenseScore: number
  utilityScore: number
  bestAttackType: PokemonTypeZh
  bestAttackMultiplier: number
  isStabBest: boolean
  worstIncomingMultiplier: number
  worstIncomingType: PokemonTypeZh
  worstIncomingSource: 'orig-stab' | 'tera-stab' | 'tera-adapt-stab' | 'coverage'
  matchedAbility: string | null
  matchedAbilityIsHidden: boolean
  highlights: string[]
  recommendedMoves: CounterMoveHint[]
  isInGen: boolean
}

export interface MoveLearnsetLike {
  version: number
  formKeys: string[]
  byMove: Record<string, Array<[number, number, number, number] | [number, number, number, number, string]>>
}

export interface MoveDictLike {
  id: number
  nameZh: string
  type: string
  category: string
  power: string
  accuracy: string
  priority?: number
  isZMove?: boolean
  isMaxMove?: boolean
  isGmaxMove?: boolean
}

export type CounterSortMode = 'balanced' | 'defense' | 'offense' | 'speed'

export interface RecommendCountersOptions {
  env?: BattleEnvOptions
  finalEvoOnly?: boolean
  excludeLegendary?: boolean
  /** 是否包含 Mega / 超极巨化 / 原始回归等跨游戏特殊战斗形态（默认 false，避免 Z-A Mega 混入朱紫等作品） */
  includeSpecialBattleForms?: boolean
  caughtOnly?: boolean
  caughtSet?: ReadonlySet<number>
  /** 指定世代时按 entry.gens 过签过滤，并限定推荐招式查询世代 */
  genFilter?: number | null
  /** 即使不过滤也用于标注 entry.gens 是否包含目标世代 */
  referenceGen?: number | null
  limit?: number
  /** 为 true 时优先仅保留最佳攻击倍率 >= 2× 的有效克制打手；若为 0 则自动回退返回稳健等倍前 48 只 */
  effectiveOnly?: boolean
  /** 仅对前 N 条执行实招反查（缺省与结果长度一致） */
  moveLookupLimit?: number
  movesMap?: ReadonlyMap<string, MoveDictLike>
  learnsetData?: MoveLearnsetLike
}

export interface CoverageTargetRef {
  key: string
  id: number
  nameZh: string
  types: PokemonTypeZh[]
  mediaId: number
  bestMultiplier: number
}

export interface CoverageAdditionSuggestion {
  type: PokemonTypeZh
  gainedSuperEffective: number
  resolvedBlindSpots: number
  newSuperEffectiveRate: number
  newNeutralOrBetterRate: number
  reason: string
}

export interface CoverageResult {
  attackTypes: PokemonTypeZh[]
  era: TypeChartEra
  poolCount: number
  superEffectiveCount: number
  neutralCount: number
  resistedCount: number
  immuneCount: number
  superEffectiveRate: number
  neutralOrBetterRate: number
  blindSpots: CoverageTargetRef[]
  immuneSpots: CoverageTargetRef[]
  singleTypeMultipliers: Partial<Record<PokemonTypeZh, number>>
  suggestedAdditions: CoverageAdditionSuggestion[]
  summaryText: string
}

export interface AnalyzeCoverageOptions {
  era?: TypeChartEra
  genFilter?: number | null
  finalEvoOnly?: boolean
  includeNonDefaultForms?: boolean
  specialMoves?: SpecialMoveCoverageFlags
  weather?: WeatherKind
  terrain?: TerrainKind
  /** 限制参与打击面计算的最大攻击属性数（默认 4 兼容单宠面板；全队评估传 18） */
  maxAttackTypes?: number
}

export interface BossMemberHeatCell {
  nameZh: string
  dexId: number
  mediaId: number
  multiplier: number
  rawMultiplier: number
  usesTeraType: boolean
  blockedByAbility: string | null
  weakenedByBerry: string | null
}

export interface BossTeamTypeHeat {
  type: PokemonTypeZh
  superEffectiveCount: number
  quadEffectiveCount: number
  neutralCount: number
  resistedCount: number
  immuneCount: number
  berryBlockedNames: string[]
  abilityBlockedNames: string[]
  perMember: BossMemberHeatCell[]
}

export interface BossMvpMemberMatch {
  nameZh: string
  dexId: number
  bestAttackType: PokemonTypeZh
  bestMultiplier: number
  worstIncomingMultiplier: number
  worstIncomingType: PokemonTypeZh
  verdict: 'dominate' | 'advantage' | 'even' | 'risky'
}

export interface BossMvpRecommendation {
  entry: BattleRosterEntry
  score: number
  coveredCount: number
  quadCount: number
  safeCount: number
  riskyCount: number
  matchedAbility: string | null
  highlights: string[]
  bestMatchDetails: BossMvpMemberMatch[]
  recommendedMoves: CounterMoveHint[]
  isInGen: boolean
}

export interface BossTeamAnalysis {
  battleId: string
  era: TypeChartEra
  branch: StarterBranch | null
  teamMembers: BossPokemon[]
  typeHeat: BossTeamTypeHeat[]
  warnings: string[]
  mvpCounters: BossMvpRecommendation[]
}

export interface AnalyzeBossOptions {
  branch?: StarterBranch | null
  onlyInGen?: boolean
  excludeLegendary?: boolean
  /** 是否包含 Mega / 超极巨化 / 原始回归等跨游戏特殊战斗形态（默认 false） */
  includeSpecialBattleForms?: boolean
  caughtOnly?: boolean
  caughtSet?: ReadonlySet<number>
  limit?: number
  movesMap?: ReadonlyMap<string, MoveDictLike>
  learnsetData?: MoveLearnsetLike
  weather?: WeatherKind
  terrain?: TerrainKind
}
