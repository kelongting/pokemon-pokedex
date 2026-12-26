/**
 * 25 种性格 + 21 种薄荷离线数据与实战计算工具库
 *
 * 数据源：本地神奇宝贝百科（52poke）离线归档（public/data/natures.json）
 * - 内置与 natures.json 完全一致的同步兜底数据，确保组件首帧零闪烁；
 * - 提供 loadNaturesDataset() 按需拉取并缓存 /data/natures.json。
 */

export type NatureStatKey = 'atk' | 'def' | 'spa' | 'spd' | 'spe'
export type BattleStatKey = 'hp' | NatureStatKey
export type NatureFlavor = '辣' | '酸' | '涩' | '苦' | '甜'

export interface NatureFlavorInfo {
  flavor: NatureFlavor
  stat: NatureStatKey
  confusedBerry: string
  berryEn: string
}

export interface NatureEntry {
  id: string
  nameZh: string
  nameJa: string
  nameEn: string
  increasedStat: NatureStatKey | null
  decreasedStat: NatureStatKey | null
  isNeutral: boolean
  favoriteFlavor: NatureFlavor | null
  dislikedFlavor: NatureFlavor | null
  confusedBerry: string | null
  mintNameZh: string
}

export interface MintEntry {
  nameZh: string
  nameJa: string
  nameEn: string
  increasedStat: NatureStatKey | null
  decreasedStat: NatureStatKey | null
  correspondingNatures: string[]
  description: string
}

export interface NaturesDataset {
  version: number
  source: string
  archiveDate: string
  statOrder: NatureStatKey[]
  mintNote: string
  flavors: NatureFlavorInfo[]
  natures: NatureEntry[]
  mints: MintEntry[]
}

export interface NaturePreset {
  nameZh: string
  shortLabel: string
  role: string
}

export interface ConfusedBerryHint {
  isNeutral: boolean
  confusedBerry: string | null
  berryEn: string | null
  dislikedFlavor: NatureFlavor | null
  favoriteFlavor: NatureFlavor | null
  summary: string
  shortAlert: string
  mintWarning: string
}

export const DEFAULT_NATURE_NAME = '认真'

export const NATURE_STAT_ORDER: readonly NatureStatKey[] = [
  'atk',
  'def',
  'spa',
  'spd',
  'spe',
] as const

export const NATURE_STAT_LABELS: Record<NatureStatKey, string> = {
  atk: '攻击',
  def: '防御',
  spa: '特攻',
  spd: '特防',
  spe: '速度',
}

export const NATURE_STAT_SHORT_LABELS: Record<NatureStatKey, string> = {
  atk: '攻',
  def: '防',
  spa: '特攻',
  spd: '特防',
  spe: '速',
}

export const NEUTRAL_DIAGONAL_BY_STAT: Record<NatureStatKey, string> = {
  atk: '勤奋',
  def: '坦率',
  spa: '害羞',
  spd: '浮躁',
  spe: '认真',
}

/** 常用实战性格快捷预设（用于详情页一键切换与矩阵高亮标记） */
export const COMMON_NATURE_PRESETS: readonly NaturePreset[] = [
  { nameZh: '认真', shortLabel: '中性', role: '无修正' },
  { nameZh: '固执', shortLabel: '+攻 -特攻', role: '物攻手' },
  { nameZh: '爽朗', shortLabel: '+速 -特攻', role: '高速物攻' },
  { nameZh: '内敛', shortLabel: '+特攻 -攻', role: '特攻手' },
  { nameZh: '胆小', shortLabel: '+速 -攻', role: '高速特攻' },
  { nameZh: '大胆', shortLabel: '+防 -攻', role: '物盾' },
  { nameZh: '温和', shortLabel: '+特防 -攻', role: '特盾' },
  { nameZh: '勇敢', shortLabel: '+攻 -速', role: '空间物攻' },
  { nameZh: '冷静', shortLabel: '+特攻 -速', role: '空间特攻' },
] as const

export const COMMON_NATURE_NAME_SET: ReadonlySet<string> = new Set(
  COMMON_NATURE_PRESETS.filter((p) => p.nameZh !== '认真').map((p) => p.nameZh),
)

const TRAD_TO_SIMP_NATURE: Record<string, string> = {
  頑: '顽',
  內: '内',
  斂: '敛',
  溫: '温',
  膽: '胆',
  靜: '静',
  樂: '乐',
  閒: '闲',
  馬: '马',
  順: '顺',
  謹: '谨',
  執: '执',
  奮: '奋',
  澀: '涩',
  擊: '击',
  禦: '御',
  異: '异',
  認: '认',
  氣: '气',
}

function normalizeQueryText(raw: string): string {
  const compact = raw.replace(/[\s\u3000·・\-_（）()【】]/g, '').trim()
  let out = ''
  for (const ch of compact) {
    out += TRAD_TO_SIMP_NATURE[ch] ?? ch
  }
  return out.toLowerCase()
}

const FALLBACK_MINT_NOTE =
  '薄荷仅改变宝可梦能力值的 +10% / -10% 成长修正，不会改变其原本性格；讨厌的树果口味（半血混乱果判定）与携带不变之石孵蛋遗传仍以最初原生性格为准。'

/** 与 public/data/natures.json 严格一致的内置同步兜底数据（源自 52poke 2026-09-27 归档） */
const FALLBACK_NATURES_DATASET: NaturesDataset = {
  version: 1,
  source: '52poke-wiki',
  archiveDate: '2026-09-27',
  statOrder: ['atk', 'def', 'spa', 'spd', 'spe'],
  mintNote: FALLBACK_MINT_NOTE,
  flavors: [
    { flavor: '辣', stat: 'atk', confusedBerry: '勿花果', berryEn: 'Figy Berry' },
    { flavor: '酸', stat: 'def', confusedBerry: '芭亚果', berryEn: 'Iapapa Berry' },
    { flavor: '涩', stat: 'spa', confusedBerry: '异奇果', berryEn: 'Wiki Berry' },
    { flavor: '苦', stat: 'spd', confusedBerry: '乐芭果', berryEn: 'Aguav Berry' },
    { flavor: '甜', stat: 'spe', confusedBerry: '芒芒果', berryEn: 'Mago Berry' },
  ],
  natures: [
    { id: 'hardy', nameZh: '勤奋', nameJa: 'がんばりや', nameEn: 'Hardy', increasedStat: null, decreasedStat: null, isNeutral: true, favoriteFlavor: null, dislikedFlavor: null, confusedBerry: null, mintNameZh: '认真薄荷' },
    { id: 'lonely', nameZh: '怕寂寞', nameJa: 'さみしがり', nameEn: 'Lonely', increasedStat: 'atk', decreasedStat: 'def', isNeutral: false, favoriteFlavor: '辣', dislikedFlavor: '酸', confusedBerry: '芭亚果', mintNameZh: '怕寂寞薄荷' },
    { id: 'adamant', nameZh: '固执', nameJa: 'いじっぱり', nameEn: 'Adamant', increasedStat: 'atk', decreasedStat: 'spa', isNeutral: false, favoriteFlavor: '辣', dislikedFlavor: '涩', confusedBerry: '异奇果', mintNameZh: '固执薄荷' },
    { id: 'naughty', nameZh: '顽皮', nameJa: 'やんちゃ', nameEn: 'Naughty', increasedStat: 'atk', decreasedStat: 'spd', isNeutral: false, favoriteFlavor: '辣', dislikedFlavor: '苦', confusedBerry: '乐芭果', mintNameZh: '顽皮薄荷' },
    { id: 'brave', nameZh: '勇敢', nameJa: 'ゆうかん', nameEn: 'Brave', increasedStat: 'atk', decreasedStat: 'spe', isNeutral: false, favoriteFlavor: '辣', dislikedFlavor: '甜', confusedBerry: '芒芒果', mintNameZh: '勇敢薄荷' },
    { id: 'bold', nameZh: '大胆', nameJa: 'ずぶとい', nameEn: 'Bold', increasedStat: 'def', decreasedStat: 'atk', isNeutral: false, favoriteFlavor: '酸', dislikedFlavor: '辣', confusedBerry: '勿花果', mintNameZh: '大胆薄荷' },
    { id: 'docile', nameZh: '坦率', nameJa: 'すなお', nameEn: 'Docile', increasedStat: null, decreasedStat: null, isNeutral: true, favoriteFlavor: null, dislikedFlavor: null, confusedBerry: null, mintNameZh: '认真薄荷' },
    { id: 'impish', nameZh: '淘气', nameJa: 'わんぱく', nameEn: 'Impish', increasedStat: 'def', decreasedStat: 'spa', isNeutral: false, favoriteFlavor: '酸', dislikedFlavor: '涩', confusedBerry: '异奇果', mintNameZh: '淘气薄荷' },
    { id: 'lax', nameZh: '乐天', nameJa: 'のうてんき', nameEn: 'Lax', increasedStat: 'def', decreasedStat: 'spd', isNeutral: false, favoriteFlavor: '酸', dislikedFlavor: '苦', confusedBerry: '乐芭果', mintNameZh: '乐天薄荷' },
    { id: 'relaxed', nameZh: '悠闲', nameJa: 'のんき', nameEn: 'Relaxed', increasedStat: 'def', decreasedStat: 'spe', isNeutral: false, favoriteFlavor: '酸', dislikedFlavor: '甜', confusedBerry: '芒芒果', mintNameZh: '悠闲薄荷' },
    { id: 'modest', nameZh: '内敛', nameJa: 'ひかえめ', nameEn: 'Modest', increasedStat: 'spa', decreasedStat: 'atk', isNeutral: false, favoriteFlavor: '涩', dislikedFlavor: '辣', confusedBerry: '勿花果', mintNameZh: '内敛薄荷' },
    { id: 'mild', nameZh: '慢吞吞', nameJa: 'おっとり', nameEn: 'Mild', increasedStat: 'spa', decreasedStat: 'def', isNeutral: false, favoriteFlavor: '涩', dislikedFlavor: '酸', confusedBerry: '芭亚果', mintNameZh: '慢吞吞薄荷' },
    { id: 'bashful', nameZh: '害羞', nameJa: 'てれや', nameEn: 'Bashful', increasedStat: null, decreasedStat: null, isNeutral: true, favoriteFlavor: null, dislikedFlavor: null, confusedBerry: null, mintNameZh: '认真薄荷' },
    { id: 'rash', nameZh: '马虎', nameJa: 'うっかりや', nameEn: 'Rash', increasedStat: 'spa', decreasedStat: 'spd', isNeutral: false, favoriteFlavor: '涩', dislikedFlavor: '苦', confusedBerry: '乐芭果', mintNameZh: '马虎薄荷' },
    { id: 'quiet', nameZh: '冷静', nameJa: 'れいせい', nameEn: 'Quiet', increasedStat: 'spa', decreasedStat: 'spe', isNeutral: false, favoriteFlavor: '涩', dislikedFlavor: '甜', confusedBerry: '芒芒果', mintNameZh: '冷静薄荷' },
    { id: 'calm', nameZh: '温和', nameJa: 'おだやか', nameEn: 'Calm', increasedStat: 'spd', decreasedStat: 'atk', isNeutral: false, favoriteFlavor: '苦', dislikedFlavor: '辣', confusedBerry: '勿花果', mintNameZh: '温和薄荷' },
    { id: 'gentle', nameZh: '温顺', nameJa: 'おとなしい', nameEn: 'Gentle', increasedStat: 'spd', decreasedStat: 'def', isNeutral: false, favoriteFlavor: '苦', dislikedFlavor: '酸', confusedBerry: '芭亚果', mintNameZh: '温顺薄荷' },
    { id: 'careful', nameZh: '慎重', nameJa: 'しんちょう', nameEn: 'Careful', increasedStat: 'spd', decreasedStat: 'spa', isNeutral: false, favoriteFlavor: '苦', dislikedFlavor: '涩', confusedBerry: '异奇果', mintNameZh: '慎重薄荷' },
    { id: 'quirky', nameZh: '浮躁', nameJa: 'きまぐれ', nameEn: 'Quirky', increasedStat: null, decreasedStat: null, isNeutral: true, favoriteFlavor: null, dislikedFlavor: null, confusedBerry: null, mintNameZh: '认真薄荷' },
    { id: 'sassy', nameZh: '自大', nameJa: 'なまいき', nameEn: 'Sassy', increasedStat: 'spd', decreasedStat: 'spe', isNeutral: false, favoriteFlavor: '苦', dislikedFlavor: '甜', confusedBerry: '芒芒果', mintNameZh: '自大薄荷' },
    { id: 'timid', nameZh: '胆小', nameJa: 'おくびょう', nameEn: 'Timid', increasedStat: 'spe', decreasedStat: 'atk', isNeutral: false, favoriteFlavor: '甜', dislikedFlavor: '辣', confusedBerry: '勿花果', mintNameZh: '胆小薄荷' },
    { id: 'hasty', nameZh: '急躁', nameJa: 'せっかち', nameEn: 'Hasty', increasedStat: 'spe', decreasedStat: 'def', isNeutral: false, favoriteFlavor: '甜', dislikedFlavor: '酸', confusedBerry: '芭亚果', mintNameZh: '急躁薄荷' },
    { id: 'jolly', nameZh: '爽朗', nameJa: 'ようき', nameEn: 'Jolly', increasedStat: 'spe', decreasedStat: 'spa', isNeutral: false, favoriteFlavor: '甜', dislikedFlavor: '涩', confusedBerry: '异奇果', mintNameZh: '爽朗薄荷' },
    { id: 'naive', nameZh: '天真', nameJa: 'むじゃき', nameEn: 'Naive', increasedStat: 'spe', decreasedStat: 'spd', isNeutral: false, favoriteFlavor: '甜', dislikedFlavor: '苦', confusedBerry: '乐芭果', mintNameZh: '天真薄荷' },
    { id: 'serious', nameZh: '认真', nameJa: 'まじめ', nameEn: 'Serious', increasedStat: null, decreasedStat: null, isNeutral: true, favoriteFlavor: null, dislikedFlavor: null, confusedBerry: null, mintNameZh: '认真薄荷' },
  ],
  mints: [
    { nameZh: '怕寂寞薄荷', nameJa: 'さみしがりミント', nameEn: 'Lonely Mint', increasedStat: 'atk', decreasedStat: 'def', correspondingNatures: ['怕寂寞'], description: '宝可梦闻了这种薄荷之后，攻击会易于提高，而防御则难以提高。' },
    { nameZh: '固执薄荷', nameJa: 'いじっぱりミント', nameEn: 'Adamant Mint', increasedStat: 'atk', decreasedStat: 'spa', correspondingNatures: ['固执'], description: '宝可梦闻了这种薄荷之后，攻击会易于提高，而特攻则难以提高。' },
    { nameZh: '顽皮薄荷', nameJa: 'やんちゃミント', nameEn: 'Naughty Mint', increasedStat: 'atk', decreasedStat: 'spd', correspondingNatures: ['顽皮'], description: '宝可梦闻了这种薄荷之后，会令攻击容易提高，而特防则难以提高。' },
    { nameZh: '勇敢薄荷', nameJa: 'ゆうかんミント', nameEn: 'Brave Mint', increasedStat: 'atk', decreasedStat: 'spe', correspondingNatures: ['勇敢'], description: '宝可梦闻了这种薄荷之后，会令攻击容易提高，而速度则难以提高。' },
    { nameZh: '大胆薄荷', nameJa: 'ずぶといミント', nameEn: 'Bold Mint', increasedStat: 'def', decreasedStat: 'atk', correspondingNatures: ['大胆'], description: '宝可梦闻了这种薄荷之后，会令防御容易提高，而攻击则难以提高。' },
    { nameZh: '淘气薄荷', nameJa: 'わんぱくミント', nameEn: 'Impish Mint', increasedStat: 'def', decreasedStat: 'spa', correspondingNatures: ['淘气'], description: '宝可梦闻了这种薄荷之后，会令防御容易提高，而特攻则难以提高。' },
    { nameZh: '乐天薄荷', nameJa: 'のうてんきミント', nameEn: 'Lax Mint', increasedStat: 'def', decreasedStat: 'spd', correspondingNatures: ['乐天'], description: '宝可梦闻了这种薄荷之后，会令防御容易提高，而特防则难以提高。' },
    { nameZh: '悠闲薄荷', nameJa: 'のんきミント', nameEn: 'Relaxed Mint', increasedStat: 'def', decreasedStat: 'spe', correspondingNatures: ['悠闲'], description: '宝可梦闻了这种薄荷之后，会令防御容易提高，而速度则难以提高。' },
    { nameZh: '内敛薄荷', nameJa: 'ひかえめミント', nameEn: 'Modest Mint', increasedStat: 'spa', decreasedStat: 'atk', correspondingNatures: ['内敛'], description: '宝可梦闻了这种薄荷之后，会令特攻容易提高，而攻击则难以提高。' },
    { nameZh: '慢吞吞薄荷', nameJa: 'おっとりミント', nameEn: 'Mild Mint', increasedStat: 'spa', decreasedStat: 'def', correspondingNatures: ['慢吞吞'], description: '宝可梦闻了这种薄荷之后，会令特攻容易提高，而防御则难以提高。' },
    { nameZh: '马虎薄荷', nameJa: 'うっかりやミント', nameEn: 'Rash Mint', increasedStat: 'spa', decreasedStat: 'spd', correspondingNatures: ['马虎'], description: '宝可梦闻了这种薄荷之后，会令特攻容易提高，而特防则难以提高。' },
    { nameZh: '冷静薄荷', nameJa: 'れいせいミント', nameEn: 'Quiet Mint', increasedStat: 'spa', decreasedStat: 'spe', correspondingNatures: ['冷静'], description: '宝可梦闻了这种薄荷之后，会令特攻容易提高，而速度则难以提高。' },
    { nameZh: '温和薄荷', nameJa: 'おだやかミント', nameEn: 'Calm Mint', increasedStat: 'spd', decreasedStat: 'atk', correspondingNatures: ['温和'], description: '宝可梦闻了这种薄荷之后，会令特防容易提高，而攻击则难以提高。' },
    { nameZh: '温顺薄荷', nameJa: 'おとなしいミント', nameEn: 'Gentle Mint', increasedStat: 'spd', decreasedStat: 'def', correspondingNatures: ['温顺'], description: '宝可梦闻了这种薄荷之后，会令特防容易提高，而防御则难以提高。' },
    { nameZh: '慎重薄荷', nameJa: 'しんちょうミント', nameEn: 'Careful Mint', increasedStat: 'spd', decreasedStat: 'spa', correspondingNatures: ['慎重'], description: '宝可梦闻了这种薄荷之后，会令特防容易提高，而特攻则难以提高。' },
    { nameZh: '自大薄荷', nameJa: 'なまいきミント', nameEn: 'Sassy Mint', increasedStat: 'spd', decreasedStat: 'spe', correspondingNatures: ['自大'], description: '宝可梦闻了这种薄荷之后，会令特防容易提高，而速度则难以提高。' },
    { nameZh: '胆小薄荷', nameJa: 'おくびょうミント', nameEn: 'Timid Mint', increasedStat: 'spe', decreasedStat: 'atk', correspondingNatures: ['胆小'], description: '宝可梦闻了这种薄荷之后，会令速度容易提高，而攻击则难以提高。' },
    { nameZh: '急躁薄荷', nameJa: 'せっかちミント', nameEn: 'Hasty Mint', increasedStat: 'spe', decreasedStat: 'def', correspondingNatures: ['急躁'], description: '宝可梦闻了这种薄荷之后，会令速度容易提高，而防御则难以提高。' },
    { nameZh: '爽朗薄荷', nameJa: 'ようきミント', nameEn: 'Jolly Mint', increasedStat: 'spe', decreasedStat: 'spa', correspondingNatures: ['爽朗'], description: '宝可梦闻了这种薄荷之后，会令速度容易提高，而特攻则难以提高。' },
    { nameZh: '天真薄荷', nameJa: 'むじゃきミント', nameEn: 'Naive Mint', increasedStat: 'spe', decreasedStat: 'spd', correspondingNatures: ['天真'], description: '宝可梦闻了这种薄荷之后，会令速度容易提高，而特防则难以提高。' },
    { nameZh: '认真薄荷', nameJa: 'まじめミント', nameEn: 'Serious Mint', increasedStat: null, decreasedStat: null, correspondingNatures: ['勤奋', '坦率', '害羞', '浮躁', '认真'], description: '宝可梦闻了这种薄荷之后，攻击、防御、速度、特防、特攻能全方位提高。' },
  ],
}

// ---------------------------------------------------------------------------
// 异步加载与缓存
// ---------------------------------------------------------------------------

let naturesDatasetCache: NaturesDataset | null = null
let naturesDatasetPromise: Promise<NaturesDataset> | null = null

export function getFallbackNaturesDataset(): NaturesDataset {
  return FALLBACK_NATURES_DATASET
}

export function getCachedNaturesDataset(): NaturesDataset | null {
  return naturesDatasetCache
}

export function clearNaturesCache(): void {
  naturesDatasetCache = null
  naturesDatasetPromise = null
}

function isValidNaturesDataset(raw: unknown): raw is NaturesDataset {
  if (!raw || typeof raw !== 'object') return false
  const obj = raw as Record<string, unknown>
  return (
    Array.isArray(obj.natures) &&
    obj.natures.length === 25 &&
    Array.isArray(obj.mints) &&
    obj.mints.length === 21 &&
    Array.isArray(obj.flavors) &&
    obj.flavors.length === 5
  )
}

/**
 * 按需从 /data/natures.json 加载并缓存 25 性格 + 21 薄荷离线数据集。
 * 并发调用自动复用同一 Promise；失败时允许重试。
 */
export async function loadNaturesDataset(force = false): Promise<NaturesDataset> {
  if (!force && naturesDatasetCache) return naturesDatasetCache
  if (!force && naturesDatasetPromise) return naturesDatasetPromise

  naturesDatasetPromise = fetch('/data/natures.json', {
    headers: { Accept: 'application/json' },
  })
    .then(async (res) => {
      const contentType = res.headers.get('content-type') ?? ''
      if (!res.ok) {
        throw new Error(`性格与薄荷离线数据暂未就绪（HTTP ${res.status}）。`)
      }
      if (!contentType.includes('json')) {
        throw new Error('性格与薄荷离线数据返回了非 JSON 内容。')
      }
      const data = (await res.json()) as unknown
      if (!isValidNaturesDataset(data)) {
        throw new Error('性格与薄荷离线数据格式不完整。')
      }
      naturesDatasetCache = data
      return data
    })
    .catch((err) => {
      naturesDatasetPromise = null
      throw err
    })

  return naturesDatasetPromise
}

function resolveDataset(dataset?: NaturesDataset): NaturesDataset {
  return dataset ?? naturesDatasetCache ?? FALLBACK_NATURES_DATASET
}

// ---------------------------------------------------------------------------
// 查询、反查与倍率辅助函数
// ---------------------------------------------------------------------------

/** 按中文名（兼容常见繁体）、英文名、日文名或 id 查找性格 */
export function getNatureByName(
  nameOrId: string | null | undefined,
  dataset?: NaturesDataset,
): NatureEntry | null {
  const raw = typeof nameOrId === 'string' ? nameOrId.trim() : ''
  if (!raw) return null
  const ds = resolveDataset(dataset)
  const exact = ds.natures.find(
    (n) => n.nameZh === raw || n.id === raw.toLowerCase() || n.nameEn === raw || n.nameJa === raw,
  )
  if (exact) return exact

  const norm = normalizeQueryText(raw)
  return (
    ds.natures.find(
      (n) =>
        normalizeQueryText(n.nameZh) === norm ||
        normalizeQueryText(n.nameEn) === norm ||
        normalizeQueryText(n.nameJa) === norm ||
        n.id === norm,
    ) ?? null
  )
}

/** 按中文名、英文名或日文名查找薄荷 */
export function getMintByName(
  name: string | null | undefined,
  dataset?: NaturesDataset,
): MintEntry | null {
  const raw = typeof name === 'string' ? name.trim() : ''
  if (!raw) return null
  const ds = resolveDataset(dataset)
  const norm = normalizeQueryText(raw)
  return (
    ds.mints.find(
      (m) =>
        m.nameZh === raw ||
        normalizeQueryText(m.nameZh) === norm ||
        normalizeQueryText(m.nameEn) === norm ||
        normalizeQueryText(m.nameJa) === norm,
    ) ?? null
  )
}

/** 获取指定性格对应的薄荷条目（5 种中性性格统一返回「认真薄荷」） */
export function getMintForNature(
  natureOrName: NatureEntry | string | null | undefined,
  dataset?: NaturesDataset,
): MintEntry | null {
  if (!natureOrName) return null
  const ds = resolveDataset(dataset)
  const entry =
    typeof natureOrName === 'string' ? getNatureByName(natureOrName, ds) : natureOrName
  if (!entry) return null
  return ds.mints.find((m) => m.nameZh === entry.mintNameZh) ?? null
}

/**
 * 计算某性格在指定能力项上的倍率：
 * - HP 永远返回 1.0
 * - 提升能力返回 1.1
 * - 降低能力返回 0.9
 * - 其余或中性性格返回 1.0
 */
export function getNatureMultiplier(
  natureOrName: NatureEntry | string | null | undefined,
  stat: BattleStatKey,
  dataset?: NaturesDataset,
): number {
  if (stat === 'hp' || !natureOrName) return 1.0
  const entry =
    typeof natureOrName === 'string' ? getNatureByName(natureOrName, dataset) : natureOrName
  if (!entry || entry.isNeutral) return 1.0
  if (entry.increasedStat === stat) return 1.1
  if (entry.decreasedStat === stat) return 0.9
  return 1.0
}

/** 获取 5×5 对角线位置对应的中性性格 */
export function getNeutralNatureForDiagonal(
  stat: NatureStatKey,
  dataset?: NaturesDataset,
): NatureEntry | null {
  const nameZh = NEUTRAL_DIAGONAL_BY_STAT[stat]
  return getNatureByName(nameZh, dataset)
}

/**
 * 按「提升能力 + 降低能力」反查性格：
 * - `up !== null && down !== null && up !== down`：返回唯一对应修正性格；
 * - `up !== null && up === down`：返回 5×5 对角线对应中性性格（攻=勤奋/防=坦率/特攻=害羞/特防=浮躁/速=认真）；
 * - `up === null && down === null`：返回默认中性性格「认真」；
 * - 仅一侧为 null 时返回 null。
 */
export function findNatureByStats(
  up: NatureStatKey | null,
  down: NatureStatKey | null,
  dataset?: NaturesDataset,
): NatureEntry | null {
  const ds = resolveDataset(dataset)
  if (up === null && down === null) {
    return getNatureByName(DEFAULT_NATURE_NAME, ds)
  }
  if (up === null || down === null) {
    return null
  }
  if (up === down) {
    return getNeutralNatureForDiagonal(up, ds)
  }
  return (
    ds.natures.find((n) => n.increasedStat === up && n.decreasedStat === down) ?? null
  )
}

/** 获取某性格的口味与半血混乱树果实战避坑提示 */
export function getConfusedBerryHint(
  natureOrName: NatureEntry | string | null | undefined,
  dataset?: NaturesDataset,
): ConfusedBerryHint {
  const ds = resolveDataset(dataset)
  const entry =
    typeof natureOrName === 'string' ? getNatureByName(natureOrName, ds) : natureOrName ?? null

  if (!entry || entry.isNeutral || !entry.confusedBerry || !entry.dislikedFlavor) {
    return {
      isNeutral: true,
      confusedBerry: null,
      berryEn: null,
      dislikedFlavor: null,
      favoriteFlavor: null,
      summary: '中性性格无口味偏好，携带任意半血回复果（勿花/异奇/芒芒/乐芭/芭亚）均不会陷入混乱。',
      shortAlert: '无口味偏好，吃任意半血果均不会混乱',
      mintWarning: ds.mintNote,
    }
  }

  const flavorInfo = ds.flavors.find((f) => f.flavor === entry.dislikedFlavor) ?? null
  const berryEn = flavorInfo?.berryEn ?? null

  return {
    isNeutral: false,
    confusedBerry: entry.confusedBerry,
    berryEn,
    dislikedFlavor: entry.dislikedFlavor,
    favoriteFlavor: entry.favoriteFlavor,
    summary: `讨厌${entry.dislikedFlavor}味，触发回复吃下【${entry.confusedBerry}】会陷入混乱（喜好${entry.favoriteFlavor}味，其余 4 种半血果安全）。`,
    shortAlert: `讨厌${entry.dislikedFlavor}味 · 吃【${entry.confusedBerry}】会陷入混乱`,
    mintWarning: ds.mintNote,
  }
}

/** 完整修正文案，如「+攻击 / -特攻」或「无能力修正（中性）」 */
export function formatNatureEffectLabel(nature: NatureEntry): string {
  if (nature.isNeutral || !nature.increasedStat || !nature.decreasedStat) {
    return '无能力修正（中性）'
  }
  return `+${NATURE_STAT_LABELS[nature.increasedStat]} / -${NATURE_STAT_LABELS[nature.decreasedStat]}`
}

/** 紧凑修正标签，如「+攻 -特攻」或「中性」 */
export function formatNatureShortTag(nature: NatureEntry): string {
  if (nature.isNeutral || !nature.increasedStat || !nature.decreasedStat) {
    return '中性'
  }
  return `+${NATURE_STAT_SHORT_LABELS[nature.increasedStat]} -${NATURE_STAT_SHORT_LABELS[nature.decreasedStat]}`
}

/** 根据口味或能力获取对应的口味信息（含混乱果） */
export function getFlavorInfoByStat(
  stat: NatureStatKey,
  dataset?: NaturesDataset,
): NatureFlavorInfo | null {
  const ds = resolveDataset(dataset)
  return ds.flavors.find((f) => f.stat === stat) ?? null
}

/** 实时搜索高亮：支持性格中/英/日名、薄荷名、口味、混乱树果与能力名 */
export function matchesNatureQuery(
  nature: NatureEntry,
  query: string,
  dataset?: NaturesDataset,
): boolean {
  const q = normalizeQueryText(query)
  if (!q) return true

  const ds = resolveDataset(dataset)
  const mint = getMintForNature(nature, ds)

  const tokens: string[] = [
    nature.nameZh,
    nature.nameEn,
    nature.nameJa,
    nature.id,
    nature.mintNameZh,
    mint?.nameEn ?? '',
    mint?.nameJa ?? '',
    nature.isNeutral ? '中性无修正平衡' : '',
    nature.favoriteFlavor ? `${nature.favoriteFlavor}味` : '',
    nature.dislikedFlavor ? `${nature.dislikedFlavor}味` : '',
    nature.confusedBerry ?? '',
  ]

  if (nature.increasedStat) {
    tokens.push(
      `+${NATURE_STAT_LABELS[nature.increasedStat]}`,
      `+${NATURE_STAT_SHORT_LABELS[nature.increasedStat]}`,
      NATURE_STAT_LABELS[nature.increasedStat],
      nature.increasedStat,
    )
  }
  if (nature.decreasedStat) {
    tokens.push(
      `-${NATURE_STAT_LABELS[nature.decreasedStat]}`,
      `-${NATURE_STAT_SHORT_LABELS[nature.decreasedStat]}`,
      NATURE_STAT_LABELS[nature.decreasedStat],
      nature.decreasedStat,
    )
  }

  return tokens.some((t) => t && normalizeQueryText(t).includes(q))
}

/** 实时匹配薄荷条目 */
export function matchesMintQuery(mint: MintEntry, query: string): boolean {
  const q = normalizeQueryText(query)
  if (!q) return true
  const tokens: string[] = [
    mint.nameZh,
    mint.nameEn,
    mint.nameJa,
    mint.description,
    ...mint.correspondingNatures,
    mint.increasedStat ? NATURE_STAT_LABELS[mint.increasedStat] : '中性无修正',
    mint.decreasedStat ? NATURE_STAT_LABELS[mint.decreasedStat] : '',
  ]
  return tokens.some((t) => t && normalizeQueryText(t).includes(q))
}

/** 标准官方 HP 实数公式（HP 种族值 <= 1 如脱壳忍者固定为 1） */
export function calcHpStat(base: number, iv: number, ev: number, level: number): number {
  if (base <= 1) return 1
  return Math.floor(((2 * base + iv + Math.floor(ev / 4)) * level) / 100) + level + 10
}

/** 标准官方非 HP 能力实数公式 */
export function calcOtherStat(
  base: number,
  iv: number,
  ev: number,
  level: number,
  natureMultiplier: number,
): number {
  const raw = Math.floor(((2 * base + iv + Math.floor(ev / 4)) * level) / 100) + 5
  return Math.floor(raw * natureMultiplier)
}
