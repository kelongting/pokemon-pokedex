import type { BattleRosterEntry, CoverageTargetRef, TypeChartEra } from './battle.ts'
import type { PokemonTypeZh } from './pokemon.ts'

export type TeamRoleTag =
  | '本命核心'
  | '物攻核'
  | '特攻核'
  | '联防盾'
  | '中转辅攻'
  | '天气手'
  | '场地手'
  | '控速手'
  | '辅助控场'
  | '均衡攻手'

export interface TeamMemberSlot {
  /** battle-roster.json 精确主键，格式 `${id}:${formKey}` */
  entryKey: string
  /** 特性官方简体中文名（部分 Z-A 新 Mega 无特性时为 null） */
  ability: string | null
  /** 最多 4 招精确官方简体中文名 */
  moves: string[]
  /** 推荐携带道具简体中文名（可选） */
  item: string | null
  /** 队内定位短标签 */
  roleLabel?: string
  /** 一句话入队理由或玩法提示 */
  reason?: string
  /** 锁定后不会被「一键修复短板」替换 */
  locked?: boolean
}

export interface SavedTeam {
  id: string
  name: string
  /** 固定长度 6 的阵容槽 */
  members: Array<TeamMemberSlot | null>
  sourceTemplateId?: string | null
  /** 队伍锁定的游玩世代（1..9，null 表示全世代自由混搭，undefined 兼容旧数据/智能跟随） */
  targetGen?: number | null
  /** 是否仅使用该世代初登场的新宝可梦 */
  nativeGenOnly?: boolean
  updatedAt: number
  notes?: string
}

export interface CustomTeamsStoreState {
  version: number
  activeTeamId: string
  teams: SavedTeam[]
}

export type TeamTemplateCategory = 'beginner' | 'archetype' | 'meta'

export type TeamTemplateModeTag = 'story' | 'single' | 'double' | 'tower' | 'restricted'

export type TeamTemplateDifficulty = '入门' | '进阶' | '硬核'

export type TeamTemplateTheme = 'emerald' | 'sky' | 'amber' | 'violet' | 'rose' | 'slate'

export interface TeamTemplateMember {
  entryKey: string
  roleLabel: string
  ability: string
  moves: [string, string, string, string]
  item: string
  reason: string
}

export interface TeamTemplate {
  id: string
  name: string
  category: TeamTemplateCategory
  modeTags: TeamTemplateModeTag[]
  modeLabel: string
  difficulty: TeamTemplateDifficulty
  genLabel: string
  archetype: string
  theme: TeamTemplateTheme
  pitch: string
  tags: string[]
  /** 是否允许重复道具（仅单机通关 / Smogon 66 等规则为 true） */
  allowDuplicateItems?: boolean
  members: [
    TeamTemplateMember,
    TeamTemplateMember,
    TeamTemplateMember,
    TeamTemplateMember,
    TeamTemplateMember,
    TeamTemplateMember,
  ]
  playstyleSteps: [string, string]
  weaknessNote: string
  sourceNote: string
}

export type DefenseLampLevel = 'danger' | 'warn' | 'safe' | 'ironwall'

export interface TeamDefenseMemberCell {
  slotIndex: number
  entryKey: string
  nameZh: string
  mediaId: number
  dexId: number
  multiplier: number
  abilityBlocked: boolean
  itemNote: string | null
}

export interface TeamDefenseTypeSummary {
  type: PokemonTypeZh
  weakCount: number
  quadWeakCount: number
  resistCount: number
  immuneCount: number
  neutralCount: number
  level: DefenseLampLevel
  cells: TeamDefenseMemberCell[]
}

export interface TeamDefenseReport {
  era: TypeChartEra
  memberCount: number
  summaries: TeamDefenseTypeSummary[]
  dangerTypes: PokemonTypeZh[]
  warnTypes: PokemonTypeZh[]
  ironwallTypes: PokemonTypeZh[]
  coveredCount: number
}

export interface TeamOffenseReport {
  attackTypes: PokemonTypeZh[]
  usedMovesData: boolean
  poolCount: number
  superEffectiveCount: number
  neutralCount: number
  resistedCount: number
  immuneCount: number
  superEffectiveRate: number
  neutralOrBetterRate: number
  blindSpots: CoverageTargetRef[]
  immuneSpots: CoverageTargetRef[]
  missingSuperEffectiveTypes: PokemonTypeZh[]
  specialMoveNotes: string[]
}

export type TeamSynergyKind = 'weather' | 'terrain' | 'speed' | 'pivot' | 'defense' | 'offense' | 'conflict'

export interface TeamSynergyBadge {
  id: string
  kind: TeamSynergyKind
  label: string
  detail: string
  isWarning?: boolean
}

export interface TeamSpeedEntry {
  slotIndex: number
  entryKey: string
  nameZh: string
  mediaId: number
  dexId: number
  spe: number
  tier: 'slow' | 'mid' | 'fast' | 'ultra'
}

export interface TeamBalanceReport {
  physicalCount: number
  specialCount: number
  supportOrTankCount: number
  avgTotalStats: number
  avgBulkIndex: number
  speedEntries: TeamSpeedEntry[]
  hasHighSpeed: boolean
  hasPriorityMove: boolean
  hasSpeedControl: boolean
  hasPivotMove: boolean
  hasHazardRemoval: boolean
  hasHazardSetter: boolean
  hasRecoveryMove: boolean
  hasProtectOrRedirect: boolean
  hasSetupMove: boolean
  totalMovesCount: number
  statusMovesCount: number
}

export type TeamDiagnosticSeverity = 'danger' | 'warn' | 'good'

export interface TeamDiagnosticItem {
  id: string
  severity: TeamDiagnosticSeverity
  title: string
  detail: string
  focusType?: PokemonTypeZh
  actionHint?: string
}

export type TeamGrade = 'S' | 'A' | 'B' | 'C'

export interface TeamHealthReport {
  memberCount: number
  score: number
  grade: TeamGrade
  summaryLine: string
  isSpecializedArchetype: boolean
  archetypeLabel: string | null
  breakdown: {
    defense: number
    offense: number
    balance: number
    synergy: number
  }
  defense: TeamDefenseReport
  offense: TeamOffenseReport
  balance: TeamBalanceReport
  synergies: TeamSynergyBadge[]
  diagnostics: TeamDiagnosticItem[]
}

export type TeamRecommendFocus = 'balanced' | 'defense' | 'offense' | 'speed-role'

export interface TeamRecommendOptions {
  focus?: TeamRecommendFocus
  /** 指定优先抵抗/免疫的目标属性（如点击防线红灯“找抗地面补位”） */
  targetResistType?: PokemonTypeZh | null
  finalEvoOnly?: boolean
  excludeLegendary?: boolean
  includeSpecialBattleForms?: boolean
  caughtOnly?: boolean
  caughtSet?: ReadonlySet<number>
  genFilter?: number | null
  /** 为 true 时仅推荐该世代初登场的新宝可梦（需搭配 genFilter 使用） */
  nativeGenOnly?: boolean
  /** 为 true 且有 coreEntry 时，自动以本命初登场世代作为配队世代 */
  autoMatchCoreGen?: boolean
  limit?: number
  movesMap?: ReadonlyMap<string, import('./battle.ts').MoveDictLike> | null
  learnsetData?: import('./battle.ts').MoveLearnsetLike | null
}

export interface TeamRecommendationCandidate {
  entry: BattleRosterEntry
  score: number
  roleLabel: string
  reason: string
  highlights: string[]
  recommendedAbility: string | null
  recommendedMoves: string[]
  recommendedItem: string | null
  resolvedDangerTypes: PokemonTypeZh[]
  coveredBlindTypes: PokemonTypeZh[]
  isCaught: boolean
  isInGen: boolean
}

export interface TeamFixProposal {
  slotIndex: number
  oldEntry: BattleRosterEntry
  oldSlot: TeamMemberSlot
  newEntry: BattleRosterEntry
  newSlot: TeamMemberSlot
  beforeScore: number
  afterScore: number
  scoreDelta: number
  summary: string
  improvements: string[]
}

export interface CoreGenerationResult {
  members: TeamMemberSlot[]
  teamName: string
  fallbackNote: string | null
  /** 本次生成实际采用的游玩世代（null 表示全世代混搭） */
  resolvedGen: number | null
  /** 自动匹配或世代兼容切换提示 */
  genNotice?: string | null
}

export interface TeamVsBossMemberMatch {
  bossIndex: number
  bossNameZh: string
  bossDexId: number
  bossMediaId: number
  bossTypes: PokemonTypeZh[]
  bossTeraType: PokemonTypeZh | null
  bestCounterSlotIndex: number | null
  bestCounterEntry: BattleRosterEntry | null
  bestCounterName: string | null
  bestAttackType: PokemonTypeZh | null
  bestAttackMultiplier: number
  worstIncomingMultiplier: number
  worstIncomingType: PokemonTypeZh | null
  verdict: 'dominate' | 'advantage' | 'even' | 'risky'
}

export type TeamVsBossRating = '优势稳赢' | '势均力敌' | '存在翻车风险'

export interface TeamVsBossReport {
  battleId: string
  rating: TeamVsBossRating
  summaryText: string
  coveredCount: number
  totalBossCount: number
  safeCount: number
  riskyCount: number
  aceWarning: string | null
  matches: TeamVsBossMemberMatch[]
}

export interface CompetitiveItemInfo {
  nameZh: string
  category: '输出' | '耐久' | '控场' | '专属' | '树果'
  shortDesc: string
  /** 讲究系锁招标记（供单测与体检提示） */
  isChoiceLock?: boolean
}
