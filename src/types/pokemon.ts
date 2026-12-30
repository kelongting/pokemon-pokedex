export type PokemonTypeZh =
  | '一般'
  | '火'
  | '水'
  | '电'
  | '草'
  | '冰'
  | '格斗'
  | '毒'
  | '地面'
  | '飞行'
  | '超能力'
  | '虫'
  | '岩石'
  | '幽灵'
  | '龙'
  | '恶'
  | '钢'
  | '妖精'

export interface PokemonBaseStats {
  hp: number
  atk: number
  def: number
  spa: number
  spd: number
  spe: number
  total: number
}

export type PokemonFormKind = 'default' | 'regional' | 'mega' | 'gmax' | 'primal' | 'form'

export type PokemonIndexFormKind = Exclude<PokemonFormKind, 'default'>

export interface PokemonAbilityGroup {
  normal: string[]
  hidden: string[]
}

export interface PokemonIndexFormSummary {
  key: string
  name: string
  kind: PokemonIndexFormKind
  mediaId: number
  hasDistinctMedia?: boolean
  types: PokemonTypeZh[]
  baseStats: PokemonBaseStats
  abilities: PokemonAbilityGroup
  slug?: string
}

export interface AbilityHolderRef {
  id: number
  paddedId: string
  nameZh: string
  formKey?: string
  formName?: string
  mediaId: number
  isHidden: boolean
}

export interface AbilityChangeEntry {
  version: string
  text: string
}

export interface AbilityEntry {
  id: number
  nameZh: string
  nameJa: string
  nameEn: string
  generation: number
  shortDesc: string
  battleEffects: string[]
  overworldEffects: string[]
  affectedMoves: string[]
  changes: AbilityChangeEntry[]
  holders: AbilityHolderRef[]
  wikiUrl?: string
  permalink?: string
}

export interface PokemonFormProfile {
  key: string
  name: string
  kind: PokemonFormKind
  mediaId: number
  hasDistinctMedia: boolean
  pokeapiSlug?: string
  types: PokemonTypeZh[]
  category: string
  abilitiesDetail: PokemonAbilityDetail[]
  height: string
  weight: string
  bodyShape: string
  color: string
  catchRate: string
  genderRatio: string
  eggGroups: string[]
  hatchCycles: string
  expAt100: string
  evYield: string
  description?: string
  baseStatsIndex?: number
  typeEffIndex?: number
}

export interface PokemonRegionalForm {
  name: string
  types: PokemonTypeZh[]
  formKey?: string
  mediaId?: number
}

export interface PokemonIndexItem {
  id: number
  dexNumber: string
  paddedId: string
  nameZh: string
  nameJa: string
  nameEn: string
  slug: string
  generation: number
  originRegion: string
  types: PokemonTypeZh[]
  category: string
  /** 仅默认形态的简体特性名数组（普通在前、隐藏在后，已过滤“未知”） */
  abilities: string[]
  /** 默认形态区分普通与隐藏特性（简体，已过滤“未知”） */
  abilitiesDetail?: PokemonAbilityGroup
  /** 仅当默认形态名与 nameZh 不同时写出（简体，如“普通形态”、“雄性的样子”） */
  defaultFormName?: string
  /** 仅对多形态物种输出，包含所有非默认形态的独立属性/种族值/特性摘要 */
  forms?: PokemonIndexFormSummary[]
  tags: string[]
  regionalForms: PokemonRegionalForm[]
  regionalDex: Record<string, string>
  baseStats: PokemonBaseStats
  eggGroups?: string[]
  genderRatio?: string
  formCount?: number
  formMediaIds?: number[]
}

export type MoveMethodBucket = 'levelUp' | 'tm' | 'egg' | 'tutor' | 'preEvo'

export interface MoveFlags {
  contact: boolean
  protect: boolean
  magicCoat: boolean
  snatch: boolean
  mirrorMove: boolean
  kingsRock: boolean
}

export interface MoveChangeEntry {
  version: string
  text: string
}

export interface MoveEntryDict {
  id: number
  nameZh: string
  nameJa: string
  nameEn: string
  aliases: string[]
  generation: number
  type: PokemonTypeZh | string
  category: string
  power: string
  accuracy: string
  pp: string
  maxPp: string
  priority: number
  target: string
  shortDesc: string
  effects: string[]
  changes: MoveChangeEntry[]
  flags: MoveFlags
  tags: string[]
  relatedAbilities: string[]
  isZMove: boolean
  isMaxMove: boolean
  isGmaxMove: boolean
  wikiUrl?: string
  permalink?: string
}

/**
 * 紧凑习得倒排元组：[pid, formIdx, gen, methodMask, hint?]
 * - pid: 全国图鉴编号（1..1025）
 * - formIdx: 对应 MoveLearnsetData.formKeys 的下标（0 表示默认形态 ""）
 * - gen: 世代（1..9）
 * - methodMask: 位掩码 1=levelUp, 2=tm, 4=egg, 8=tutor, 16=preEvo
 * - hint?: 精简习得提示（如 "Lv.40 / TM057"），可选
 */
export type MoveLearnsetTuple =
  | [number, number, number, number]
  | [number, number, number, number, string]

export interface MoveLearnsetData {
  version: number
  formKeys: string[]
  byMove: Record<string, MoveLearnsetTuple[]>
}

export interface EggParentRecord {
  parents: number[]
  chain?: boolean
  preGen?: boolean
  wild?: boolean
}

/** 外层键为 String(targetPid)，内层键为 `${gen}:${moveId}` */
export type EggParentsMap = Record<string, Record<string, EggParentRecord>>

export interface MoveEntry {
  level?: string
  name: string
  moveId?: number
  type: PokemonTypeZh | string
  category: string
  power: string
  accuracy: string
  pp: string
  /** 同世代所属游戏分组（如 '朱/紫'、'传说Z-A'、'剑/盾'、'晶灿钻石/明亮珍珠'、'传说阿尔宙斯'、'日月/究极日月'、"Let's Go"；第 1–6 世代合表省略） */
  game?: string
  extra?: string
  formKey?: string
  eggParentCount?: number
}

export interface PokemonGenMoves {
  gen: number
  genLabel: string
  levelUp: MoveEntry[]
  tm: MoveEntry[]
  egg: MoveEntry[]
  tutor: MoveEntry[]
  preEvo?: MoveEntry[]
}

export interface PokemonAbilityDetail {
  name: string
  isHidden: boolean
  form?: string
}

export interface PokemonProfile {
  abilitiesDetail: PokemonAbilityDetail[]
  height: string
  weight: string
  bodyShape: string
  color: string
  catchRate: string
  genderRatio: string
  eggGroups: string[]
  hatchCycles: string
  expAt100: string
  evYield: string
  summaryParagraphs: string[]
}

export interface PokemonRegionalDexEntry {
  dexId?: string
  region: string
  subRegion?: string
  number: string
}

export interface PokemonAvailabilityRow {
  form?: string
  versions: string
  location: string
  method: string
  note: string
  locSpans?: Array<string | [string, string]>
}

export interface PokemonAvailabilityByGen {
  gen: number
  genLabel: string
  rows: PokemonAvailabilityRow[]
}

export interface PokemonFlavorTextEntry {
  versions: string
  text: string
}

export interface PokemonFlavorTextsByGen {
  gen: number
  genLabel: string
  entries: PokemonFlavorTextEntry[]
}

export interface PokemonDistributions {
  regionalDexList: PokemonRegionalDexEntry[]
  availabilityByGen: PokemonAvailabilityByGen[]
  flavorTextsByGen: PokemonFlavorTextsByGen[]
}

export interface PokemonEvolutionNode {
  stage: number
  name: string
  form?: string
  targetId?: number
  types: PokemonTypeZh[]
  conditionFromPrev?: string
}

export interface PokemonEvolutionForm {
  name: string
  types: PokemonTypeZh[]
  description: string
  mediaVariant?: string
}

export interface PokemonEvolution {
  note: string
  nodes: PokemonEvolutionNode[]
  forms: PokemonEvolutionForm[]
}

export interface PokemonBaseStatsSet extends PokemonBaseStats {
  label: string
}

export interface PokemonTypeEffectivenessSet {
  label: string
  multipliers: Record<string, number>
}

export interface PokemonHeldItem {
  versions: string
  item: string
  chance?: string
}

export interface PokemonBattle {
  baseStatsSets: PokemonBaseStatsSet[]
  typeEffectivenessSets: PokemonTypeEffectivenessSet[]
  heldItems: PokemonHeldItem[]
}

export interface PokemonLoreAnimeItem {
  title: string
  summary: string
}

export interface PokemonLoreSpinOffItem {
  title: string
  text: string
}

export interface PokemonLoreNameItem {
  language: string
  name: string
  meaning: string
}

export interface PokemonLore {
  anime: PokemonLoreAnimeItem[]
  spinOff: PokemonLoreSpinOffItem[]
  names: PokemonLoreNameItem[]
  origin: string[]
  trivia: string[]
}

export interface PokemonDetail extends Omit<PokemonIndexItem, 'forms'> {
  wikiUrl: string
  permalink: string
  archiveDate: string
  profile: PokemonProfile
  distributions: PokemonDistributions
  evolution: PokemonEvolution
  battle: PokemonBattle
  movesByGen: Record<string, PokemonGenMoves>
  lore: PokemonLore
  forms?: PokemonFormProfile[]
}

export interface PokedexMeta {
  archiveDate?: string
  total?: number
  countsByGen?: Record<string, number>
  generatedAt?: string
  coverage?: Record<string, number | string>
  abilitiesCount?: number
  movesCount?: number
  moveLearnsetTuplesCount?: number
  eggParentsSpeciesCount?: number
  multiFormSpeciesCount?: number
  extraFormsCount?: number
  mappedFormMediaCount?: number
}

export type MediaKind = 'image' | 'audio'

export type ImageVariant =
  | 'artwork'
  | 'artwork-shiny'
  | 'home'
  | 'home-shiny'
  | 'home-female'
  | 'showdown'
  | 'showdown-shiny'
  | 'sprite-gen1'
  | 'sprite-gen2'
  | 'sprite-gen3'
  | 'sprite-gen4'
  | 'sprite-gen5'
  | 'sprite-gen6'
  | 'sprite-gen7'
  | 'sprite-gen8'

export type AudioVariant = 'cry-latest' | 'cry-legacy'

export type MediaVariant = ImageVariant | AudioVariant

export interface CacheStats {
  fileCount: number
  totalBytes: number
  cacheDir: string
  maxBytes?: number
  source?: 'proxy' | 'browser' | 'empty'
}

export interface MediaPackManifest {
  format?: string
  version?: number
  packName?: string
  preset?: string
  createdAt?: string
  pokemonRange?: [number, number]
  variants?: Record<string, number>
  fileCount?: number
  totalBytes?: number
  includesForms?: boolean
  basePokemonCount?: number
  formMediaIdsCount?: number
  formFileCount?: number
  includesBattleAssets?: boolean
  trainerAssetCount?: number
  badgeAssetCount?: number
  includesItemAssets?: boolean
  itemAssetCount?: number
  includesLocationAssets?: boolean
  locationMapAssetCount?: number
  locationSceneAssetCount?: number
  [key: string]: unknown
}

export interface MediaPackSlotSummary {
  packName: string | null
  fileCount: number
  totalBytes: number
  importedAt: string | null
}

export interface MediaPackStats {
  fileCount: number
  totalBytes: number
  importedDir: string
  hasPack: boolean
  packName: string | null
  importedAt: string | null
  variants: Record<string, number>
  lastManifest: MediaPackManifest | null
  packVersion?: number
  availableBytes?: number
  source?: 'proxy' | 'browser' | 'empty'
  slots?: {
    core?: MediaPackSlotSummary
    locations?: MediaPackSlotSummary
  }
}

export type MediaPackImportPhase =
  | 'idle'
  | 'uploading'
  | 'scanning'
  | 'importing'
  | 'finalizing'
  | 'done'
  | 'error'
  | 'canceled'

export interface MediaPackImportProgress {
  taskId?: string | null
  importing?: boolean
  phase: MediaPackImportPhase
  processed: number
  total: number
  imported: number
  skipped: number
  bytesWritten: number
  currentFile: string
  error?: string | null
  packVersion?: number
  result?: MediaPackImportResult
  updatedAt?: string | null
}

export interface MediaPackImportResult {
  canceled?: boolean
  ok?: boolean
  importedFiles?: number
  skippedFiles?: number
  totalBytes?: number
  stats?: MediaPackStats
  error?: string
}

export interface ElectronAPI {
  platform?: string
  isElectron?: boolean
  getCacheStats?: () => Promise<CacheStats>
  clearCache?: () => Promise<{ cleared?: boolean; fileCount?: number; totalBytes?: number; cacheDir?: string }>
  getMediaPackStats?: () => Promise<MediaPackStats>
  clearMediaPack?: () => Promise<MediaPackStats & { cleared?: boolean; deletedFiles?: number; deletedBytes?: number }>
  pickAndImportMediaPack?: () => Promise<MediaPackImportResult>
  onMediaPackProgress?: (listener: (progress: MediaPackImportProgress) => void) => () => void
  syncAppearance?: (payload: { windowBgHex: string; polarity: 'light' | 'dark' }) => void
  windowControl?: (action: 'minimize' | 'maximize' | 'close') => void
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI
  }
}
