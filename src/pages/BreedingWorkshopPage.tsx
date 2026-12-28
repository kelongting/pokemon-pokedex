import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Calculator,
  CheckCircle2,
  Coins,
  Egg,
  Flame,
  Footprints,
  GitBranch,
  Grid3x3,
  Info,
  Leaf,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sprout,
  Swords,
  X,
} from 'lucide-react'
import { useAbilityDialog } from '@/components/AbilityDetailDialog'
import { AndroidFilterSheet } from '@/components/AndroidFilterSheet'
import { useItemDialog } from '@/components/ItemDetailDialog'
import { ItemIcon } from '@/components/ItemIcon'
import { GlassButton, GlassTabs } from '@/components/liquid-glass'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { RangeSlider, Switch } from '@/components/liquid-glass-safe-controls'
import { MediaImage } from '@/components/MediaImage'
import { useNatureDialog } from '@/components/NatureMatrixDialog'
import { TypeBadge } from '@/components/TypeBadge'
import {
  BREEDING_RULES_REFERENCE,
  EV_STAT_META,
  EV_STAT_ORDER,
  HATCH_ACCELERATION_ABILITIES,
  HATCH_CYCLE_SPECS_BY_GEN,
  MAX_SINGLE_EV,
  MAX_TOTAL_EV,
  calculateEvTrainingPlan,
  calculateHatchSteps,
  filterEvTargets,
  inferAllIvRanges,
  loadEvYields,
  type BreedingRuleCategory,
  type BreedingRuleItem,
  type EvYieldRecord,
  type EvYieldsDataset,
} from '@/lib/breedingEngine'
import { loadPokedexIndex } from '@/lib/dataLoader'
import {
  COMMON_NATURE_PRESETS,
  DEFAULT_NATURE_NAME,
  calcHpStat,
  calcOtherStat,
  formatNatureEffectLabel,
  formatNatureShortTag,
  getCachedNaturesDataset,
  getFallbackNaturesDataset,
  getMintForNature,
  getNatureByName,
  getNatureMultiplier,
  loadNaturesDataset,
  type BattleStatKey,
  type NaturesDataset,
} from '@/lib/natures'
import { matchPinyinScore } from '@/lib/pinyinMatch'
import { isAndroidApp } from '@/lib/platform'
import {
  buildFormDetailUrl,
  getSpeciesForms,
  searchPokemonForms,
  type PokemonFormEntry,
} from '@/lib/pokemonSearch'
import { getTypeStyle } from '@/lib/typeColors'
import type { PokemonIndexItem, PokemonTypeZh } from '@/types/pokemon'

export type BreedingTab = 'ev' | 'plan' | 'iv' | 'hatch'

export interface BreedingWorkshopPageProps {
  /** 可选传入全图鉴索引；缺省时页面自动懒加载并缓存 */
  items?: PokemonIndexItem[]
}

const DEFAULT_POKEMON_ID = 445 // 烈咬陆鲨：热门对战与孵蛋（40 周期）代表
const EV_PAGE_SIZE = 36

const QUICK_EV_PRESETS = [0, 4, 128, 252] as const
const QUICK_LEVEL_PRESETS = [1, 25, 50, 100] as const
const QUICK_CYCLE_PRESETS = [10, 15, 20, 25, 35, 40] as const

const FEATURED_IV_POKEMON_IDS = [
  445, // 烈咬陆鲨
  987, // 振翼发
  149, // 快龙
  887, // 多龙巴鲁托
  143, // 卡比兽
  292, // 脱壳忍者（HP 恒为 1 经典边界）
]

const VERSION_QUICK_FILTERS: ReadonlyArray<{ label: string; keyword: string }> = [
  { label: '全部版本', keyword: '' },
  { label: '朱/紫', keyword: '朱紫' },
  { label: '剑/盾', keyword: '剑盾' },
  { label: '晶灿钻石/明亮珍珠', keyword: 'BDSP' },
  { label: '传说 阿尔宙斯', keyword: '阿尔宙斯' },
  { label: '究极日月', keyword: '究极日月' },
  { label: 'X/Y', keyword: 'XY' },
  { label: '欧米加/阿尔法', keyword: 'ORAS' },
  { label: '绿宝石', keyword: '绿宝石' },
  { label: '心金/魂银', keyword: '心金魂银' },
]

const GEN_SELECT_OPTIONS = [
  { value: 'all', label: '全世代' },
  { value: '9', label: '第 9 世代（朱/紫）' },
  { value: '8', label: '第 8 世代（剑/盾·BDSP·阿尔宙斯）' },
  { value: '7', label: '第 7 世代（日月·究极日月·LGPE）' },
  { value: '6', label: '第 6 世代（X/Y·ORAS）' },
  { value: '5', label: '第 5 世代（黑白·黑白2）' },
  { value: '4', label: '第 4 世代（珍钻白金·心金魂银）' },
  { value: '3', label: '第 3 世代（红蓝绿宝石·火红叶绿）' },
  { value: '2', label: '第 2 世代（金/银/水晶）' },
  { value: '1', label: '第 1 世代（红/绿/蓝/皮卡丘）' },
]

const STAT_VISUAL_STYLES: Record<
  BattleStatKey,
  {
    activePill: string
    softBadge: string
    accentText: string
    barColor: string
  }
> = {
  hp: {
    activePill:
      'border-emerald-500 bg-emerald-600 text-white shadow-xs dark:border-emerald-400 dark:bg-emerald-500 dark:text-slate-950',
    softBadge:
      'border-emerald-300/80 bg-emerald-50 text-emerald-900 dark:border-emerald-500/45 dark:bg-emerald-950/60 dark:text-emerald-200',
    accentText: 'text-emerald-700 dark:text-emerald-300',
    barColor: '#10b981',
  },
  atk: {
    activePill:
      'border-orange-500 bg-orange-600 text-white shadow-xs dark:border-orange-400 dark:bg-orange-500 dark:text-slate-950',
    softBadge:
      'border-orange-300/80 bg-orange-50 text-orange-900 dark:border-orange-500/45 dark:bg-orange-950/60 dark:text-orange-200',
    accentText: 'text-orange-700 dark:text-orange-300',
    barColor: '#f97316',
  },
  def: {
    activePill:
      'border-amber-500 bg-amber-500 text-slate-950 shadow-xs dark:border-amber-400 dark:bg-amber-400 dark:text-slate-950',
    softBadge:
      'border-amber-300/80 bg-amber-50 text-amber-900 dark:border-amber-500/45 dark:bg-amber-950/60 dark:text-amber-200',
    accentText: 'text-amber-700 dark:text-amber-300',
    barColor: '#eab308',
  },
  spa: {
    activePill:
      'border-sky-500 bg-sky-600 text-white shadow-xs dark:border-sky-400 dark:bg-sky-500 dark:text-slate-950',
    softBadge:
      'border-sky-300/80 bg-sky-50 text-sky-900 dark:border-sky-500/45 dark:bg-sky-950/60 dark:text-sky-200',
    accentText: 'text-sky-700 dark:text-sky-300',
    barColor: '#0ea5e9',
  },
  spd: {
    activePill:
      'border-violet-500 bg-violet-600 text-white shadow-xs dark:border-violet-400 dark:bg-violet-500 dark:text-slate-950',
    softBadge:
      'border-violet-300/80 bg-violet-50 text-violet-900 dark:border-violet-500/45 dark:bg-violet-950/60 dark:text-violet-200',
    accentText: 'text-violet-700 dark:text-violet-300',
    barColor: '#8b5cf6',
  },
  spe: {
    activePill:
      'border-pink-500 bg-pink-600 text-white shadow-xs dark:border-pink-400 dark:bg-pink-500 dark:text-slate-950',
    softBadge:
      'border-pink-300/80 bg-pink-50 text-pink-900 dark:border-pink-500/45 dark:bg-pink-950/60 dark:text-pink-200',
    accentText: 'text-pink-700 dark:text-pink-300',
    barColor: '#ec4899',
  },
}

const RULE_CATEGORY_STYLE: Record<
  BreedingRuleCategory,
  { label: string; badgeClass: string; borderClass: string }
> = {
  iv: {
    label: '个体值遗传',
    badgeClass: 'bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-200',
    borderClass: 'border-sky-300/70 dark:border-sky-500/35',
  },
  nature: {
    label: '性格与形态',
    badgeClass: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200',
    borderClass: 'border-emerald-300/70 dark:border-emerald-500/35',
  },
  ability: {
    label: '隐藏特性',
    badgeClass: 'bg-violet-100 text-violet-900 dark:bg-violet-500/20 dark:text-violet-200',
    borderClass: 'border-violet-300/70 dark:border-violet-500/35',
  },
  ball: {
    label: '精灵球球种',
    badgeClass: 'bg-rose-100 text-rose-900 dark:bg-rose-500/20 dark:text-rose-200',
    borderClass: 'border-rose-300/70 dark:border-rose-500/35',
  },
  eggMove: {
    label: '蛋招式遗传',
    badgeClass: 'bg-amber-100 text-amber-900 dark:bg-amber-500/25 dark:text-amber-200',
    borderClass: 'border-amber-300/70 dark:border-amber-500/35',
  },
  hatch: {
    label: '孵蛋加速',
    badgeClass: 'bg-orange-100 text-orange-900 dark:bg-orange-500/20 dark:text-orange-200',
    borderClass: 'border-orange-300/70 dark:border-orange-500/35',
  },
}

/** 每条遗传规则关联的真实 items.json 道具名（均已校验 100% 命中） */
const RULE_LINKED_ITEMS: Record<string, readonly string[]> = {
  'destiny-knot': ['红线'],
  'power-items-iv': ['力量负重', '力量护腕', '力量腰带', '力量镜', '力量束带', '力量护踝'],
  'everstone-nature-form': ['不变之石'],
  'hidden-ability': ['特性膏药', '特性胶囊'],
  'pokeball-inheritance': ['大师球', '贵重球', '精灵球'],
  'gen9-mirror-herb': ['模仿香草'],
  'same-species-daycare-transfer': [],
  'hatch-acceleration': [],
}

function parseTabParam(raw: string | null): BreedingTab {
  if (raw === 'ev' || raw === 'plan' || raw === 'iv' || raw === 'hatch') return raw
  return 'ev'
}

function parseStatParam(raw: string | null): BattleStatKey {
  if (raw === 'hp' || raw === 'atk' || raw === 'def' || raw === 'spa' || raw === 'spd' || raw === 'spe') {
    return raw
  }
  return 'atk'
}

function parsePokemonIdParam(raw: string | null): number | null {
  if (!raw) return null
  const digits = raw.replace(/\D+/g, '')
  if (!digits) return null
  const num = Number.parseInt(digits, 10)
  if (!Number.isInteger(num) || num < 1 || num > 1025) return null
  return num
}

function clampInteger(raw: number, min: number, max: number): number {
  if (!Number.isFinite(raw)) return min
  return Math.max(min, Math.min(max, Math.round(raw)))
}

function computeStatsForFixedIv(
  baseStats: Record<BattleStatKey, number>,
  iv: number,
  evs: Record<BattleStatKey, number>,
  level: number,
  natureName: string,
  dataset: NaturesDataset,
): Record<BattleStatKey, number> {
  const out = {} as Record<BattleStatKey, number>
  for (const stat of EV_STAT_ORDER) {
    const mult = getNatureMultiplier(natureName, stat, dataset)
    out[stat] =
      stat === 'hp'
        ? calcHpStat(baseStats.hp, iv, evs.hp, level)
        : calcOtherStat(baseStats[stat], iv, evs[stat], level, mult)
  }
  return out
}

function buildEvRecordDisplayName(rec: EvYieldRecord): string {
  if (!rec.formName) return rec.nameZh
  if (rec.formName.includes(rec.nameZh)) return rec.formName
  return `${rec.nameZh}（${rec.formName}）`
}

function getEvLocationsToDisplay(
  rec: EvYieldRecord,
  gen: number | 'all',
  versionKeyword: string,
): { rows: Array<{ gen: number; text: string }>; hiddenCount: number } {
  const allRows: Array<{ gen: number; text: string }> = []
  const genKeys = Object.keys(rec.versionsByGen)
    .map((g) => Number.parseInt(g, 10))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => b - a)

  for (const g of genKeys) {
    if (gen !== 'all' && g !== gen) continue
    for (const line of rec.versionsByGen[String(g)] ?? []) {
      allRows.push({ gen: g, text: line })
    }
  }

  if (allRows.length === 0) return { rows: [], hiddenCount: 0 }

  const kw = versionKeyword.trim().toLowerCase()
  if (kw) {
    const prioritized = allRows.filter((r) => {
      const lower = r.text.toLowerCase()
      if (kw === '朱紫') return lower.includes('朱') || lower.includes('紫')
      if (kw === '剑盾') return lower.includes('剑') || lower.includes('盾')
      if (kw === 'bdsp') return lower.includes('晶灿钻石') || lower.includes('明亮珍珠')
      if (kw === '阿尔宙斯') return lower.includes('阿尔宙斯')
      if (kw === '究极日月') return lower.includes('究极之日') || lower.includes('究极之月')
      if (kw === 'oras') return lower.includes('欧米加') || lower.includes('阿尔法')
      if (kw === '心金魂银') return lower.includes('心金') || lower.includes('魂银')
      if (kw === 'xy') return lower.startsWith('x') || lower.includes('/y') || lower.startsWith('y')
      return lower.includes(kw)
    })
    if (prioritized.length > 0) {
      return {
        rows: prioritized.slice(0, 3),
        hiddenCount: Math.max(0, allRows.length - Math.min(3, prioritized.length)),
      }
    }
  }

  return {
    rows: allRows.slice(0, 3),
    hiddenCount: Math.max(0, allRows.length - 3),
  }
}

/** 轻量可点击道具胶囊（一键打开全局 ItemDetailDialog） */
function ItemPillButton({
  name,
  roleLabel,
  onOpenItem,
  tone = 'neutral',
}: {
  name: string
  roleLabel?: string
  onOpenItem: (name: string) => void
  tone?: 'neutral' | 'emerald' | 'amber' | 'sky' | 'violet' | 'rose'
}) {
  const toneClass =
    tone === 'emerald'
      ? 'border-emerald-300/80 bg-emerald-50 text-emerald-900 hover:border-emerald-500 hover:bg-emerald-100 dark:border-emerald-500/45 dark:bg-emerald-950/55 dark:text-emerald-200 dark:hover:bg-emerald-900/60'
      : tone === 'amber'
        ? 'border-amber-300/80 bg-amber-50 text-amber-900 hover:border-amber-500 hover:bg-amber-100 dark:border-amber-500/45 dark:bg-amber-950/55 dark:text-amber-200 dark:hover:bg-amber-900/60'
        : tone === 'sky'
          ? 'border-sky-300/80 bg-sky-50 text-sky-900 hover:border-sky-500 hover:bg-sky-100 dark:border-sky-500/45 dark:bg-sky-950/55 dark:text-sky-200 dark:hover:bg-sky-900/60'
          : tone === 'violet'
            ? 'border-violet-300/80 bg-violet-50 text-violet-900 hover:border-violet-500 hover:bg-violet-100 dark:border-violet-500/45 dark:bg-violet-950/55 dark:text-violet-200 dark:hover:bg-violet-900/60'
            : tone === 'rose'
              ? 'border-rose-300/80 bg-rose-50 text-rose-900 hover:border-rose-500 hover:bg-rose-100 dark:border-rose-500/45 dark:bg-rose-950/55 dark:text-rose-200 dark:hover:bg-rose-900/60'
              : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-sky-400 hover:bg-sky-50/70 dark:hover:bg-sky-950/40'

  return (
    <button
      type="button"
      onClick={() => onOpenItem(name)}
      aria-label={`查看道具「${name}」百科详情`}
      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${toneClass}`}
    >
      <ItemIcon itemName={name} size="xs" />
      {roleLabel && <span className="text-[10px] font-medium opacity-75">{roleLabel}</span>}
      <span>{name}</span>
    </button>
  )
}

/** 复用型宝可梦/形态搜索联想框（支持中文、编号、形态、俗称与拼音） */
function PokemonFormSearchBox({
  items,
  placeholder,
  ariaLabel,
  onSelect,
}: {
  items: PokemonIndexItem[]
  placeholder: string
  ariaLabel: string
  onSelect: (entry: PokemonFormEntry) => void
}) {
  const [query, setQuery] = useState('')
  const [focused, setFocused] = useState(false)
  const wrapperRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setFocused(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [])

  const matches = useMemo(() => {
    if (!query.trim()) return []
    return searchPokemonForms(items, query, { limit: 12 })
  }, [items, query])

  const handlePick = (entry: PokemonFormEntry) => {
    onSelect(entry)
    setQuery('')
    setFocused(false)
  }

  return (
    <div ref={wrapperRef} className="relative flex-1">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
        <input
          type="search"
          value={query}
          onFocus={() => setFocused(true)}
          onChange={(e) => {
            setQuery(e.target.value)
            setFocused(true)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setQuery('')
              setFocused(false)
            } else if (e.key === 'Enter' && matches.length > 0) {
              e.preventDefault()
              handlePick(matches[0].entry)
            }
          }}
          placeholder={placeholder}
          aria-label={ariaLabel}
          className="h-11 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-9 pl-10 text-sm text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
        />
        {query && (
          <button
            type="button"
            aria-label="清空搜索词"
            onClick={() => setQuery('')}
            className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded-full p-1 text-[var(--dex-text-muted)] hover:bg-black/5 hover:text-[var(--dex-text)] dark:hover:bg-white/10"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      {focused && query.trim().length > 0 && (
        <div className="absolute top-full right-0 left-0 z-40 mt-1.5 overflow-hidden rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] shadow-xl">
          {matches.length > 0 ? (
            <ul className="dex-scroll max-h-72 divide-y divide-[var(--dex-border)]/70 overflow-y-auto">
              {matches.map(({ entry }) => (
                <li key={`${entry.id}:${entry.formKey}`}>
                  <button
                    type="button"
                    onClick={() => handlePick(entry)}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-black/5 dark:hover:bg-white/5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <MediaImage
                        id={entry.mediaId}
                        fallbackId={entry.id}
                        variant="artwork"
                        alt={entry.displayName}
                        className="size-9 shrink-0 rounded-xl bg-[var(--dex-panel-subtle)] p-0.5"
                        eager
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="lg-num font-mono text-[11px] text-[var(--dex-text-muted)]">
                            {entry.dexNumber}
                          </span>
                          <span className="truncate font-semibold text-[var(--dex-text)]">
                            {entry.displayName}
                          </span>
                        </div>
                        <span className="lg-num block truncate text-[11px] text-[var(--dex-text-muted)]">
                          种族值 {entry.baseStats.total} · 攻 {entry.baseStats.atk} / 特攻{' '}
                          {entry.baseStats.spa} / 速 {entry.baseStats.spe}
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {entry.types.map((t) => (
                        <TypeBadge key={t} type={t} size="sm" />
                      ))}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-4 py-4 text-center text-xs text-[var(--dex-text-muted)]">
              未找到匹配宝可梦，试试输入编号、中文名、俗称（如 地龙、振翼发）或拼音首字母。
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function BreedingWorkshopPage({ items: externalItems }: BreedingWorkshopPageProps = {}) {
  const isAndroid = isAndroidApp()
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const { openItem } = useItemDialog()
  const { openNatureMatrix } = useNatureDialog()
  const { openAbility } = useAbilityDialog()
  const [evFilterSheetOpen, setEvFilterSheetOpen] = useState(false)
  const androidTabRefs = useRef<Partial<Record<BreedingTab, HTMLButtonElement | null>>>({})

  // ---- URL 双向同步核心状态 ----
  const [tab, setTab] = useState<BreedingTab>(() => parseTabParam(searchParams.get('tab')))
  const [evStat, setEvStat] = useState<BattleStatKey>(() => parseStatParam(searchParams.get('stat')))
  const [selectedPokemonId, setSelectedPokemonId] = useState<number>(
    () => parsePokemonIdParam(searchParams.get('pokemon')) ?? DEFAULT_POKEMON_ID,
  )
  const [selectedFormKey, setSelectedFormKey] = useState<string>(
    () => searchParams.get('form')?.trim() || 'default',
  )

  // ---- 全图鉴索引 & 离线数据集 ----
  const [loadedItems, setLoadedItems] = useState<PokemonIndexItem[]>([])
  const [indexLoading, setIndexLoading] = useState<boolean>(
    () => !(externalItems && externalItems.length > 0),
  )
  const [indexError, setIndexError] = useState<string | null>(null)

  const items = useMemo(
    () => (externalItems && externalItems.length > 0 ? externalItems : loadedItems),
    [externalItems, loadedItems],
  )

  const [evDataset, setEvDataset] = useState<EvYieldsDataset | null>(null)
  const [evLoading, setEvLoading] = useState<boolean>(true)
  const [evError, setEvError] = useState<string | null>(null)

  const [naturesDataset, setNaturesDataset] = useState<NaturesDataset>(
    () => getCachedNaturesDataset() ?? getFallbackNaturesDataset(),
  )

  const loadIndex = useCallback(async (force = false) => {
    setIndexLoading(true)
    setIndexError(null)
    try {
      const data = await loadPokedexIndex(force)
      setLoadedItems(data)
    } catch (err) {
      setIndexError(err instanceof Error ? err.message : '载入全图鉴索引失败')
    } finally {
      setIndexLoading(false)
    }
  }, [])

  const loadEvData = useCallback(async (force = false) => {
    setEvLoading(true)
    setEvError(null)
    try {
      const data = await loadEvYields(force)
      setEvDataset(data)
    } catch (err) {
      setEvError(err instanceof Error ? err.message : '载入努力值刷点索引失败')
    } finally {
      setEvLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!externalItems || externalItems.length === 0) {
      void loadIndex(false)
    } else {
      setIndexLoading(false)
    }
  }, [externalItems, loadIndex])

  useEffect(() => {
    void loadEvData(false)
  }, [loadEvData])

  useEffect(() => {
    let cancelled = false
    void loadNaturesDataset()
      .then((loaded) => {
        if (!cancelled) setNaturesDataset(loaded)
      })
      .catch(() => {
        // 兜底数据已与 natures.json 保持一致
      })
    return () => {
      cancelled = true
    }
  }, [])

  // ---- URL 双向同步（防旧 state 反写竞态） ----
  const lastSearchRef = useRef<string>(searchParams.toString())
  useEffect(() => {
    const cur = searchParams.toString()
    if (cur === lastSearchRef.current) return
    lastSearchRef.current = cur
    setTab(parseTabParam(searchParams.get('tab')))
    if (searchParams.has('stat')) {
      setEvStat(parseStatParam(searchParams.get('stat')))
    }
    const parsedPid = parsePokemonIdParam(searchParams.get('pokemon'))
    if (parsedPid !== null) {
      setSelectedPokemonId(parsedPid)
      setSelectedFormKey(searchParams.get('form')?.trim() || 'default')
    }
  }, [searchParams])

  useEffect(() => {
    const next = new URLSearchParams()
    next.set('tab', tab)
    if (tab === 'ev' || tab === 'plan') {
      next.set('stat', evStat)
    } else {
      next.set('pokemon', String(selectedPokemonId))
      if (selectedFormKey && selectedFormKey !== 'default') {
        next.set('form', selectedFormKey)
      }
    }
    const nextStr = next.toString()
    if (nextStr !== lastSearchRef.current) {
      lastSearchRef.current = nextStr
      setSearchParams(next, { replace: true })
    }
  }, [tab, evStat, selectedPokemonId, selectedFormKey, setSearchParams])

  // ---- Tab 1：刷努力值地点状态 ----
  const [evPureOnly, setEvPureOnly] = useState<boolean>(true)
  const [evMinYield, setEvMinYield] = useState<number>(1)
  const [evGen, setEvGen] = useState<number | 'all'>('all')
  const [evVersionKeyword, setEvVersionKeyword] = useState<string>('')
  const [evSearch, setEvSearch] = useState<string>('')
  const [evVisibleCount, setEvVisibleCount] = useState<number>(EV_PAGE_SIZE)

  useEffect(() => {
    setEvVisibleCount(EV_PAGE_SIZE)
  }, [evStat, evPureOnly, evMinYield, evGen, evVersionKeyword, evSearch])

  // 统计六维纯产出记录数，显示在六维切换胶囊上
  const pureCountsByStat = useMemo(() => {
    const counts: Record<BattleStatKey, number> = {
      hp: 0,
      atk: 0,
      def: 0,
      spa: 0,
      spd: 0,
      spe: 0,
    }
    for (const rec of evDataset?.records ?? []) {
      if (rec.isPure) counts[rec.primaryStat] += 1
    }
    return counts
  }, [evDataset])

  const filteredEvTargets = useMemo(() => {
    const records = evDataset?.records ?? []
    if (records.length === 0) return []
    const trimmedSearch = evSearch.trim()
    // 先调用引擎完成维度、纯产出、最低产出、世代与版本的严格筛选与权威排序
    const baseFiltered = filterEvTargets(records, {
      stat: evStat,
      pureOnly: evPureOnly,
      minYield: evMinYield,
      gen: evGen,
      versionKeyword: evVersionKeyword,
    })
    if (!trimmedSearch) return baseFiltered

    // 搜索词存在时，融合名称、编号、地点、蛋群 + 俗称与拼音检索
    const lower = trimmedSearch.toLowerCase()
    const formMatchedIds = new Set(
      items.length > 0 ? searchPokemonForms(items, trimmedSearch, { limit: 80 }).map((m) => m.entry.id) : [],
    )
    return baseFiltered.filter((rec) => {
      if (formMatchedIds.has(rec.id)) return true
      if (rec.nameZh.toLowerCase().includes(lower)) return true
      if (rec.formName && rec.formName.toLowerCase().includes(lower)) return true
      if (rec.paddedId.includes(lower) || String(rec.id) === lower) return true
      if (matchPinyinScore(rec.nameZh, trimmedSearch) !== null) return true
      if (rec.formName && matchPinyinScore(rec.formName, trimmedSearch) !== null) return true
      if (rec.eggGroups.some((eg) => eg.toLowerCase().includes(lower))) return true
      const locLines =
        evGen !== 'all'
          ? (rec.versionsByGen[String(evGen)] ?? [])
          : Object.values(rec.versionsByGen).flat()
      return locLines.some((line) => line.toLowerCase().includes(lower))
    })
  }, [evDataset, evStat, evPureOnly, evMinYield, evGen, evVersionKeyword, evSearch, items])

  const visibleEvTargets = useMemo(
    () => filteredEvTargets.slice(0, evVisibleCount),
    [filteredEvTargets, evVisibleCount],
  )

  // ---- Tab 2：EV 培育预算与洗点状态 ----
  const [planCurrentEv, setPlanCurrentEv] = useState<number>(0)
  const [planTargetEv, setPlanTargetEv] = useState<number>(252)
  const [planPowerItem, setPlanPowerItem] = useState<boolean>(true)
  const [planPokerus, setPlanPokerus] = useState<boolean>(false)
  const [planBattleYield, setPlanBattleYield] = useState<number>(2)
  const [planGen, setPlanGen] = useState<number>(9)
  const [planVitaminPrice, setPlanVitaminPrice] = useState<number>(10000)

  const evPlan = useMemo(
    () =>
      calculateEvTrainingPlan(planCurrentEv, planTargetEv, {
        stat: evStat,
        hasPokerus: planPokerus,
        powerItem: planPowerItem,
        battleYield: planBattleYield,
        vitaminPrice: planVitaminPrice,
        gen: planGen,
      }),
    [
      planCurrentEv,
      planTargetEv,
      evStat,
      planPokerus,
      planPowerItem,
      planBattleYield,
      planVitaminPrice,
      planGen,
    ],
  )

  // ---- Tab 3 & Tab 4 共用选中的宝可梦与形态 ----
  const selectedSpecies = useMemo(() => {
    if (items.length === 0) return null
    return (
      items.find((it) => it.id === selectedPokemonId) ??
      items.find((it) => it.id === DEFAULT_POKEMON_ID) ??
      items[0]
    )
  }, [items, selectedPokemonId])

  const selectedForms = useMemo<PokemonFormEntry[]>(() => {
    if (!selectedSpecies) return []
    return getSpeciesForms(selectedSpecies)
  }, [selectedSpecies])

  const activeFormEntry = useMemo<PokemonFormEntry | null>(() => {
    if (selectedForms.length === 0) return null
    if (!selectedFormKey || selectedFormKey === 'default') return selectedForms[0]
    return selectedForms.find((f) => f.formKey === selectedFormKey) ?? selectedForms[0]
  }, [selectedForms, selectedFormKey])

  // 默认烈咬陆鲨种族值兜底，确保首帧无闪烁
  const activeBaseStats = useMemo<Record<BattleStatKey, number>>(() => {
    if (activeFormEntry) {
      return {
        hp: activeFormEntry.baseStats.hp,
        atk: activeFormEntry.baseStats.atk,
        def: activeFormEntry.baseStats.def,
        spa: activeFormEntry.baseStats.spa,
        spd: activeFormEntry.baseStats.spd,
        spe: activeFormEntry.baseStats.spe,
      }
    }
    return { hp: 108, atk: 130, def: 95, spa: 80, spd: 85, spe: 102 }
  }, [activeFormEntry])

  // ---- Tab 3：个体值逆推状态 ----
  const [ivLevel, setIvLevel] = useState<number>(50)
  const [ivNature, setIvNature] = useState<string>('爽朗')
  const [ivEvs, setIvEvs] = useState<Record<BattleStatKey, number>>({
    hp: 4,
    atk: 252,
    def: 0,
    spa: 0,
    spd: 0,
    spe: 252,
  })
  const [ivObserved, setIvObserved] = useState<Record<BattleStatKey, number>>(() =>
    computeStatsForFixedIv(
      { hp: 108, atk: 130, def: 95, spa: 80, spd: 85, spe: 102 },
      31,
      { hp: 4, atk: 252, def: 0, spa: 0, spd: 0, spe: 252 },
      50,
      '爽朗',
      getFallbackNaturesDataset(),
    ),
  )

  // 当切换目标宝可梦或形态时，自动按当前等级/性格/EV 填入新形态的 31V 参考实数，避免旧宝可梦实数造成满屏报错
  const lastEntityKeyRef = useRef<string>(`${DEFAULT_POKEMON_ID}:default`)
  useEffect(() => {
    if (!activeFormEntry) return
    const entityKey = `${activeFormEntry.id}:${activeFormEntry.formKey}`
    if (entityKey === lastEntityKeyRef.current) return
    lastEntityKeyRef.current = entityKey
    setIvObserved(
      computeStatsForFixedIv(activeBaseStats, 31, ivEvs, ivLevel, ivNature, naturesDataset),
    )
  }, [activeFormEntry, activeBaseStats, ivEvs, ivLevel, ivNature, naturesDataset])

  const ivInference = useMemo(
    () =>
      inferAllIvRanges({
        baseStats: activeBaseStats,
        level: ivLevel,
        observedStats: ivObserved,
        evs: ivEvs,
        nature: ivNature,
      }),
    [activeBaseStats, ivLevel, ivObserved, ivEvs, ivNature],
  )

  const activeNatureObj = useMemo(
    () =>
      getNatureByName(ivNature, naturesDataset) ??
      getNatureByName(DEFAULT_NATURE_NAME, naturesDataset) ??
      naturesDataset.natures[0],
    [ivNature, naturesDataset],
  )

  const activeMintObj = useMemo(
    () => getMintForNature(activeNatureObj, naturesDataset),
    [activeNatureObj, naturesDataset],
  )

  const natureSelectOptions = useMemo(
    () =>
      naturesDataset.natures.map((n) => ({
        value: n.nameZh,
        label: `${n.nameZh}（${formatNatureShortTag(n)}）`,
      })),
    [naturesDataset],
  )

  const handleFillFixedIv = useCallback(
    (iv: number) => {
      setIvObserved(
        computeStatsForFixedIv(activeBaseStats, iv, ivEvs, ivLevel, ivNature, naturesDataset),
      )
    },
    [activeBaseStats, ivEvs, ivLevel, ivNature, naturesDataset],
  )

  const handleSelectPokemonEntry = useCallback((entry: PokemonFormEntry) => {
    setSelectedPokemonId(entry.id)
    setSelectedFormKey(entry.isDefault ? 'default' : entry.formKey)
  }, [])

  // ---- Tab 4：孵蛋步数状态 ----
  const [hatchGen, setHatchGen] = useState<number>(9)
  const [hatchFlameBody, setHatchFlameBody] = useState<boolean>(true)
  const [customCyclesOverride, setCustomCyclesOverride] = useState<number | null>(null)

  useEffect(() => {
    setCustomCyclesOverride(null)
  }, [selectedPokemonId])

  const selectedEvRecord = useMemo<EvYieldRecord | null>(() => {
    const records = evDataset?.records ?? []
    return records.find((r) => r.id === selectedPokemonId && !r.formKey) ?? null
  }, [evDataset, selectedPokemonId])

  const effectiveHatchCycles = customCyclesOverride ?? selectedEvRecord?.hatchCycles ?? null
  const hatchResult = useMemo(
    () => calculateHatchSteps(effectiveHatchCycles, hatchFlameBody, hatchGen),
    [effectiveHatchCycles, hatchFlameBody, hatchGen],
  )
  const activeHatchSpec = useMemo(
    () =>
      HATCH_CYCLE_SPECS_BY_GEN.find((s) => s.gen === hatchGen) ??
      HATCH_CYCLE_SPECS_BY_GEN[HATCH_CYCLE_SPECS_BY_GEN.length - 1],
    [hatchGen],
  )

  const activeStatMeta = EV_STAT_META[evStat]
  const activeStatStyle = STAT_VISUAL_STYLES[evStat]
  const backTo = `${location.pathname}${location.search}`

  const speciesDisplayName =
    activeFormEntry?.displayName ?? selectedSpecies?.nameZh ?? '烈咬陆鲨'
  const speciesDexNumber =
    activeFormEntry?.dexNumber ??
    selectedSpecies?.dexNumber ??
    `#${String(selectedPokemonId).padStart(4, '0')}`
  const speciesPaddedId =
    activeFormEntry?.paddedId ??
    selectedSpecies?.paddedId ??
    String(selectedPokemonId).padStart(4, '0')
  const speciesMediaId = activeFormEntry?.mediaId ?? selectedPokemonId
  const speciesTypes: PokemonTypeZh[] = activeFormEntry?.types ?? ['龙', '地面']
  const speciesAccentHex = getTypeStyle(speciesTypes[0] ?? '一般').hex
  const speciesDetailUrl = buildFormDetailUrl(
    speciesPaddedId,
    activeFormEntry && !activeFormEntry.isDefault ? activeFormEntry.formKey : null,
  )

  // 安卓端切换子 Tab 时平滑居中
  useEffect(() => {
    if (!isAndroid) return
    const el = androidTabRefs.current[tab]
    if (!el || typeof el.scrollIntoView !== 'function') return
    el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
  }, [isAndroid, tab])

  const evAndroidFilterCount =
    (evGen !== 'all' ? 1 : 0) +
    (evMinYield !== 1 ? 1 : 0) +
    (!evPureOnly ? 1 : 0) +
    (evVersionKeyword.trim() ? 1 : 0)

  // P03 门控：安卓手机端紧凑布局，隐藏重复返回大头卡，顶部横向单行 Tab + 抽屉筛选 + 结果紧贴首屏，桌面/Web 零改动
  if (isAndroid) {
    return (
      <div className="flex flex-col gap-2.5">
        {/* 单行横向平滑滚动子 Tab 胶囊条 */}
        <nav
          aria-label="培育工作台功能切换"
          className="android-no-scrollbar -mx-1 flex items-center gap-1.5 overflow-x-auto px-1 py-0.5"
        >
          {(
            [
              { value: 'ev', label: '刷 EV 地点', icon: Sprout },
              { value: 'plan', label: '预算与洗点', icon: Coins },
              { value: 'iv', label: 'IV 实数逆推', icon: Calculator },
              { value: 'hatch', label: '孵蛋与遗传', icon: Egg },
            ] as const
          ).map((item) => {
            const IconComp = item.icon
            const active = tab === item.value
            return (
              <button
                key={item.value}
                ref={(el) => {
                  androidTabRefs.current[item.value] = el
                }}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.value)}
                className={`inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold whitespace-nowrap transition-colors active:scale-[0.98] ${
                  active
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]'
                }`}
              >
                <IconComp className="size-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            )
          })}
        </nav>

        {/* ==================== Tab 1：刷努力值地点（安卓紧凑版） ==================== */}
        {tab === 'ev' && (
          <div className="flex flex-col gap-2.5">
            {/* 6 列单行维度选择 + 横向道具胶囊 */}
            <section
              aria-label="目标努力值维度选择"
              className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-2.5"
            >
              <div className="grid grid-cols-6 gap-1">
                {EV_STAT_ORDER.map((stat) => {
                  const meta = EV_STAT_META[stat]
                  const style = STAT_VISUAL_STYLES[stat]
                  const active = evStat === stat
                  return (
                    <button
                      key={stat}
                      type="button"
                      onClick={() => setEvStat(stat)}
                      aria-pressed={active}
                      className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border px-1 py-1.5 text-center transition-colors ${
                        active
                          ? style.activePill
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                      }`}
                    >
                      <span className="text-xs font-bold whitespace-nowrap">{meta.labelZh}</span>
                      <span
                        className={`lg-num text-[10px] leading-tight ${
                          active ? 'opacity-90' : 'text-[var(--dex-text-muted)]'
                        }`}
                      >
                        {pureCountsByStat[stat]}
                      </span>
                    </button>
                  )
                })}
              </div>

              {/* 配套道具单行横向条 + 去算预算 */}
              <div className="android-no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => setTab('plan')}
                  className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-sky-400/70 bg-sky-50 px-2.5 text-[11px] font-bold whitespace-nowrap text-sky-800 dark:border-sky-500/45 dark:bg-sky-950/60 dark:text-sky-200"
                >
                  算预算
                  <ArrowRight className="size-3" />
                </button>
                <div className="flex shrink-0 items-center gap-1.5 [&_button]:whitespace-nowrap">
                  <ItemPillButton
                    name={activeStatMeta.vitaminNameZh}
                    roleLabel="+10"
                    tone="emerald"
                    onOpenItem={openItem}
                  />
                  <ItemPillButton
                    name={activeStatMeta.featherNameZh}
                    roleLabel="+1"
                    tone="sky"
                    onOpenItem={openItem}
                  />
                  <ItemPillButton
                    name={activeStatMeta.powerItemNameZh}
                    roleLabel="+8"
                    tone="violet"
                    onOpenItem={openItem}
                  />
                  <ItemPillButton
                    name={activeStatMeta.reducingBerryNameZh}
                    roleLabel="-10"
                    tone="rose"
                    onOpenItem={openItem}
                  />
                </div>
              </div>
            </section>

            {/* 单行搜索 + 筛选抽屉按钮 */}
            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
                <input
                  type="search"
                  value={evSearch}
                  onChange={(e) => setEvSearch(e.target.value)}
                  placeholder="搜宝可梦 / 刷怪地点 / 拼音…"
                  aria-label="搜索刷努力值宝可梦或地点"
                  className="h-10 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] pr-8 pl-9 text-sm text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)] focus-visible:border-[var(--dex-accent)]"
                />
                {evSearch && (
                  <button
                    type="button"
                    aria-label="清空搜索"
                    onClick={() => setEvSearch('')}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded-full p-1 text-[var(--dex-text-muted)]"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setEvFilterSheetOpen(true)}
                aria-label="打开努力值刷点筛选抽屉"
                className={`inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold whitespace-nowrap active:scale-[0.98] ${
                  evAndroidFilterCount > 0
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                }`}
              >
                <SlidersHorizontal className="size-3.5 shrink-0" />
                <span>筛选</span>
                {evAndroidFilterCount > 0 && (
                  <span className="lg-num inline-flex min-w-4.5 items-center justify-center rounded-full bg-white/25 px-1 text-[10px] font-extrabold leading-4">
                    {evAndroidFilterCount}
                  </span>
                )}
              </button>
            </div>

            {/* 紧凑匹配统计行 */}
            <div className="android-no-scrollbar flex items-center gap-1.5 overflow-x-auto px-0.5 text-[11px] text-[var(--dex-text-muted)]">
              <span className="shrink-0 whitespace-nowrap">
                匹配 <strong className="lg-num font-bold text-[var(--dex-text)]">{filteredEvTargets.length}</strong> 只「{activeStatMeta.labelZh}」刷点
              </span>
              {evPureOnly && (
                <span className="shrink-0 rounded-full border border-emerald-400/50 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap text-emerald-700 dark:text-emerald-300">
                  纯产出
                </span>
              )}
              {evGen !== 'all' && (
                <span className="shrink-0 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap text-[var(--dex-text)]">
                  Gen {evGen}
                </span>
              )}
              {evVersionKeyword && (
                <span className="shrink-0 rounded-full border border-sky-400/50 bg-sky-500/12 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap text-sky-800 dark:text-sky-200">
                  {evVersionKeyword}
                </span>
              )}
              {evMinYield > 1 && (
                <span className="shrink-0 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap text-[var(--dex-text)]">
                  单只 {evMinYield}+
                </span>
              )}
            </div>

            {/* 刷怪结果列表 */}
            {evLoading ? (
              <section className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-6 text-center">
                <Sprout className="size-7 animate-pulse text-emerald-500" />
                <p className="text-xs font-semibold text-[var(--dex-text)]">正在载入努力值刷点…</p>
              </section>
            ) : evError ? (
              <section className="flex min-h-44 flex-col items-center justify-center gap-2.5 rounded-2xl border border-rose-300/70 bg-rose-50/75 p-6 text-center dark:border-rose-500/40 dark:bg-rose-950/35">
                <p className="text-xs font-bold text-rose-900 dark:text-rose-100">{evError}</p>
                <GlassButton size="sm" icon={<RefreshCw />} onClick={() => void loadEvData(true)}>
                  重新加载
                </GlassButton>
              </section>
            ) : filteredEvTargets.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-6 text-center">
                <AlertCircle className="size-6 text-[var(--dex-text-muted)]" />
                <p className="text-xs font-semibold text-[var(--dex-text)]">未找到匹配刷怪目标</p>
                <button
                  type="button"
                  onClick={() => {
                    setEvPureOnly(true)
                    setEvMinYield(1)
                    setEvGen('all')
                    setEvVersionKeyword('')
                    setEvSearch('')
                  }}
                  className="cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 py-1 text-xs font-semibold whitespace-nowrap text-[var(--dex-text)]"
                >
                  重置筛选
                </button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-2">
                  {visibleEvTargets.map((rec) => {
                    const targetYield = rec.evYield[evStat]
                    const displayName = buildEvRecordDisplayName(rec)
                    const otherYields = EV_STAT_ORDER.filter(
                      (s) => s !== evStat && rec.evYield[s] > 0,
                    )
                    const locInfo = getEvLocationsToDisplay(rec, evGen, evVersionKeyword)
                    const detailHref = buildFormDetailUrl(rec.paddedId, rec.formKey)

                    return (
                      <Link
                        key={`${rec.id}:${rec.formKey ?? 'default'}`}
                        to={detailHref}
                        state={{ backTo, backLabel: '返回培育工作台' }}
                        className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-2.5"
                      >
                        <div className="flex items-center gap-2.5">
                          <div className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)] p-0.5">
                            <MediaImage
                              id={rec.mediaId}
                              fallbackId={rec.id}
                              variant="artwork"
                              alt={`${displayName} 立绘`}
                              className="size-full"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="flex min-w-0 items-baseline gap-1">
                                <span className="lg-num font-mono text-[10.5px] text-[var(--dex-text-muted)]">
                                  #{rec.paddedId}
                                </span>
                                <h3 className="truncate text-sm font-bold text-[var(--dex-text)]">
                                  {displayName}
                                </h3>
                              </div>
                              <span
                                className={`lg-num shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-extrabold whitespace-nowrap ${activeStatStyle.softBadge}`}
                              >
                                {activeStatMeta.labelZh} +{targetYield}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1">
                              {rec.types.map((t) => (
                                <TypeBadge key={t} type={t} size="sm" />
                              ))}
                              {rec.isPure ? (
                                <span className="rounded-full border border-emerald-300/80 bg-emerald-50 px-1.5 py-0 text-[10px] font-bold text-emerald-800 dark:border-emerald-500/45 dark:bg-emerald-950/60 dark:text-emerald-200">
                                  纯产出
                                </span>
                              ) : (
                                <span className="rounded-full border border-amber-300/80 bg-amber-50 px-1.5 py-0 text-[10px] font-semibold text-amber-900 dark:border-amber-500/45 dark:bg-amber-950/60 dark:text-amber-200">
                                  附：{otherYields.map((s) => `${EV_STAT_META[s].shortLabelZh}+${rec.evYield[s]}`).join(' ')}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {locInfo.rows.length > 0 && (
                          <div className="rounded-xl border border-[var(--dex-border)]/70 bg-[var(--dex-panel-subtle)]/55 px-2.5 py-1.5 text-[11px]">
                            <ul className="flex flex-col gap-0.5">
                              {locInfo.rows.slice(0, 2).map((row, idx) => (
                                <li key={`${row.gen}-${idx}`} className="flex items-start gap-1.5 leading-snug">
                                  <span className="lg-num mt-0.5 shrink-0 rounded bg-black/[0.06] px-1 text-[9.5px] font-bold text-[var(--dex-text-muted)] dark:bg-white/[0.1]">
                                    G{row.gen}
                                  </span>
                                  <span className="line-clamp-1 text-[var(--dex-text)]">{row.text}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </Link>
                    )
                  })}
                </div>

                {filteredEvTargets.length > visibleEvTargets.length && (
                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      onClick={() => setEvVisibleCount((c) => c + EV_PAGE_SIZE)}
                      className="inline-flex h-9 cursor-pointer items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-4 text-xs font-semibold whitespace-nowrap text-[var(--dex-text)]"
                    >
                      加载更多（剩余 {filteredEvTargets.length - visibleEvTargets.length} 只）
                    </button>
                  </div>
                )}
              </>
            )}

            {/* 刷点筛选底部抽屉 */}
            <AndroidFilterSheet
              open={evFilterSheetOpen}
              onClose={() => setEvFilterSheetOpen(false)}
              title="筛选努力值刷点"
              subtitle={`当前维度：${activeStatMeta.labelZh}`}
              activeCount={evAndroidFilterCount}
              resultCount={filteredEvTargets.length}
              resultUnit="只宝可梦"
              onReset={() => {
                setEvPureOnly(true)
                setEvMinYield(1)
                setEvGen('all')
                setEvVersionKeyword('')
              }}
            >
              <div className="space-y-4">
                {/* 纯产出与单只最低产出 */}
                <div className="space-y-2">
                  <span className="block text-xs font-bold text-[var(--dex-dialog-text)]">
                    产出纯度与单只保底
                  </span>
                  <div className="rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 py-2">
                    <Switch
                      checked={evPureOnly}
                      onChange={setEvPureOnly}
                      label="仅看纯产出（无杂项污染）"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {[1, 2, 3].map((v) => {
                      const active = evMinYield === v
                      return (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setEvMinYield(v)}
                          aria-pressed={active}
                          className={`lg-num min-h-9 cursor-pointer rounded-xl border text-xs font-bold whitespace-nowrap transition-colors ${
                            active
                              ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                          }`}
                        >
                          单只 {v}+ EV
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* 世代筛选 */}
                <div className="space-y-2">
                  <span className="block text-xs font-bold text-[var(--dex-dialog-text)]">
                    所属世代
                  </span>
                  <div className="grid grid-cols-5 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEvGen('all')}
                      className={`min-h-9 cursor-pointer rounded-xl border text-xs font-semibold whitespace-nowrap ${
                        evGen === 'all'
                          ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                      }`}
                    >
                      全部
                    </button>
                    {[9, 8, 7, 6, 5, 4, 3, 2, 1].map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setEvGen(g)}
                        className={`lg-num min-h-9 cursor-pointer rounded-xl border text-xs font-semibold whitespace-nowrap ${
                          evGen === g
                            ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                        }`}
                      >
                        Gen {g}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 游玩版本快捷选择 + 自定义词 */}
                <div className="space-y-2">
                  <span className="block text-xs font-bold text-[var(--dex-dialog-text)]">
                    游玩版本地点优先
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {VERSION_QUICK_FILTERS.map((preset) => {
                      const active = evVersionKeyword === preset.keyword
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => setEvVersionKeyword(active ? '' : preset.keyword)}
                          className={`min-h-8 cursor-pointer rounded-full border px-2.5 text-xs font-semibold whitespace-nowrap ${
                            active
                              ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      )
                    })}
                  </div>
                  <input
                    type="text"
                    value={evVersionKeyword}
                    onChange={(e) => setEvVersionKeyword(e.target.value)}
                    placeholder="或输入版本关键词（如 白金、红宝石）"
                    className="h-10 w-full rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 text-xs text-[var(--dex-text)] outline-none"
                  />
                </div>
              </div>
            </AndroidFilterSheet>
          </div>
        )}

        {/* ==================== Tab 2：预算与洗点（安卓紧凑版，结论前置） ==================== */}
        {tab === 'plan' && (
          <div className="flex flex-col gap-2.5">
            {/* 6 维切换 + 前置实时计算结论摘要条 */}
            <section className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-2.5">
              <div className="grid grid-cols-6 gap-1">
                {EV_STAT_ORDER.map((stat) => {
                  const meta = EV_STAT_META[stat]
                  const style = STAT_VISUAL_STYLES[stat]
                  const active = evStat === stat
                  return (
                    <button
                      key={stat}
                      type="button"
                      onClick={() => setEvStat(stat)}
                      aria-pressed={active}
                      className={`cursor-pointer rounded-xl border px-1 py-1.5 text-center text-xs font-bold whitespace-nowrap transition-colors ${
                        active
                          ? style.activePill
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                      }`}
                    >
                      {meta.labelZh}
                    </button>
                  )
                })}
              </div>

              {/* 实时核心结果 3 格结论摘要（调滑块立刻看到结果） */}
              <div className="grid grid-cols-3 gap-1.5">
                {evPlan.direction === 'increase' ? (
                  <>
                    <div className="rounded-xl border border-emerald-300/70 bg-emerald-50/75 px-2 py-1.5 text-center dark:border-emerald-500/35 dark:bg-emerald-950/35">
                      <span className="block text-[10px] font-medium whitespace-nowrap text-emerald-800 dark:text-emerald-200">
                        吃药+羽毛
                      </span>
                      <span className="lg-num block text-xs font-extrabold whitespace-nowrap text-emerald-950 dark:text-emerald-100">
                        {evPlan.vitamins}瓶+{evPlan.feathers}羽
                      </span>
                      <span className="lg-num block text-[10px] text-emerald-800/80 dark:text-emerald-200/80">
                        {evPlan.vitaminCost.toLocaleString()}金
                      </span>
                    </div>
                    <div className="rounded-xl border border-sky-300/70 bg-sky-50/75 px-2 py-1.5 text-center dark:border-sky-500/35 dark:bg-sky-950/35">
                      <span className="block text-[10px] font-medium whitespace-nowrap text-sky-800 dark:text-sky-200">
                        刷怪场次
                      </span>
                      <span className="lg-num block text-sm font-extrabold whitespace-nowrap text-sky-950 dark:text-sky-100">
                        {evPlan.battlesNeeded} 场
                      </span>
                      <span className="lg-num block text-[10px] text-sky-800/80 dark:text-sky-200/80">
                        单场 +{evPlan.evPerBattle}
                      </span>
                    </div>
                    <div className="rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-1.5 text-center">
                      <span className="block text-[10px] font-medium whitespace-nowrap text-[var(--dex-text-muted)]">
                        提升目标
                      </span>
                      <span className="lg-num block text-sm font-extrabold whitespace-nowrap text-[var(--dex-text)]">
                        +{evPlan.delta}
                      </span>
                      <span className="lg-num block text-[10px] text-[var(--dex-text-muted)]">
                        {planCurrentEv}→{planTargetEv}
                      </span>
                    </div>
                  </>
                ) : evPlan.direction === 'decrease' ? (
                  <>
                    <div className="rounded-xl border border-rose-300/70 bg-rose-50/75 px-2 py-1.5 text-center dark:border-rose-500/35 dark:bg-rose-950/35">
                      <span className="block text-[10px] font-medium whitespace-nowrap text-rose-800 dark:text-rose-200">
                        {activeStatMeta.reducingBerryNameZh}
                      </span>
                      <span className="lg-num block text-sm font-extrabold whitespace-nowrap text-rose-950 dark:text-rose-100">
                        {evPlan.berriesNeeded} 颗
                      </span>
                      <span className="lg-num block text-[10px] text-rose-800/80 dark:text-rose-200/80">
                        降至 {evPlan.evAfterBerries}
                      </span>
                    </div>
                    <div className="rounded-xl border border-sky-300/70 bg-sky-50/75 px-2 py-1.5 text-center dark:border-sky-500/35 dark:bg-sky-950/35">
                      <span className="block text-[10px] font-medium whitespace-nowrap text-sky-800 dark:text-sky-200">
                        回补羽毛
                      </span>
                      <span className="lg-num block text-sm font-extrabold whitespace-nowrap text-sky-950 dark:text-sky-100">
                        {evPlan.refillEvAfterBerries} 根
                      </span>
                      <span className="block text-[10px] text-sky-800/80 dark:text-sky-200/80">
                        精准落点
                      </span>
                    </div>
                    <div className="rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-1.5 text-center">
                      <span className="block text-[10px] font-medium whitespace-nowrap text-[var(--dex-text-muted)]">
                        清洗差值
                      </span>
                      <span className="lg-num block text-sm font-extrabold whitespace-nowrap text-rose-600 dark:text-rose-300">
                        {evPlan.delta}
                      </span>
                      <span className="lg-num block text-[10px] text-[var(--dex-text-muted)]">
                        {planCurrentEv}→{planTargetEv}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="col-span-3 flex items-center justify-center gap-1.5 rounded-xl border border-emerald-300/60 bg-emerald-50/60 py-2 text-xs font-semibold text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-950/30 dark:text-emerald-200">
                    <CheckCircle2 className="size-4 shrink-0" />
                    当前与目标一致（{planCurrentEv} EV），无需调整
                  </div>
                )}
              </div>
            </section>

            {/* 紧凑参数调节卡 */}
            <section className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3">
              {/* 快捷情景横向滚条 */}
              <div className="android-no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                {[
                  { label: '0→252 拉满', curr: 0, target: 252 },
                  { label: '252→0 洗空', curr: 252, target: 0 },
                  { label: '128→4 留尾', curr: 128, target: 4 },
                  { label: '0→128 耐力', curr: 0, target: 128 },
                ].map((scene) => (
                  <button
                    key={scene.label}
                    type="button"
                    onClick={() => {
                      setPlanCurrentEv(scene.curr)
                      setPlanTargetEv(scene.target)
                    }}
                    className="shrink-0 cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap text-[var(--dex-text)]"
                  >
                    {scene.label}
                  </button>
                ))}
              </div>

              {/* 当前 EV */}
              <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/55 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="plan-current-ev" className="text-xs font-bold whitespace-nowrap text-[var(--dex-text)]">
                    当前 {activeStatMeta.labelZh} EV
                  </label>
                  <div className="flex items-center gap-1">
                    {QUICK_EV_PRESETS.map((v) => (
                      <button
                        key={`curr-${v}`}
                        type="button"
                        onClick={() => setPlanCurrentEv(v)}
                        className={`lg-num cursor-pointer rounded-full border px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap ${
                          planCurrentEv === v
                            ? 'border-sky-500 bg-sky-600 text-white'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                    <input
                      id="plan-current-ev"
                      type="number"
                      min={0}
                      max={MAX_SINGLE_EV}
                      value={planCurrentEv}
                      onChange={(e) =>
                        setPlanCurrentEv(clampInteger(Number(e.target.value), 0, MAX_SINGLE_EV))
                      }
                      className="lg-num h-7 w-13 rounded-lg border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-1 text-center text-xs font-bold text-[var(--dex-text)] outline-none"
                    />
                  </div>
                </div>
                <RangeSlider
                  min={0}
                  max={MAX_SINGLE_EV}
                  step={1}
                  value={planCurrentEv}
                  onChange={setPlanCurrentEv}
                  label={`当前 ${activeStatMeta.labelZh} EV`}
                  color={activeStatStyle.barColor}
                  showValue={false}
                />
              </div>

              {/* 目标 EV */}
              <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/55 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="plan-target-ev" className="text-xs font-bold whitespace-nowrap text-[var(--dex-text)]">
                    目标 {activeStatMeta.labelZh} EV
                  </label>
                  <div className="flex items-center gap-1">
                    {QUICK_EV_PRESETS.map((v) => (
                      <button
                        key={`target-${v}`}
                        type="button"
                        onClick={() => setPlanTargetEv(v)}
                        className={`lg-num cursor-pointer rounded-full border px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap ${
                          planTargetEv === v
                            ? 'border-sky-500 bg-sky-600 text-white'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                    <input
                      id="plan-target-ev"
                      type="number"
                      min={0}
                      max={MAX_SINGLE_EV}
                      value={planTargetEv}
                      onChange={(e) =>
                        setPlanTargetEv(clampInteger(Number(e.target.value), 0, MAX_SINGLE_EV))
                      }
                      className="lg-num h-7 w-13 rounded-lg border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-1 text-center text-xs font-bold text-[var(--dex-text)] outline-none"
                    />
                  </div>
                </div>
                <RangeSlider
                  min={0}
                  max={MAX_SINGLE_EV}
                  step={1}
                  value={planTargetEv}
                  onChange={setPlanTargetEv}
                  label={`目标 ${activeStatMeta.labelZh} EV`}
                  color={activeStatStyle.barColor}
                  showValue={false}
                />
              </div>

              {/* 实战刷怪加成 + 商店单价 */}
              <div className="flex flex-col gap-2 rounded-xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/55 p-2.5">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                  <Switch
                    checked={planPowerItem}
                    onChange={setPlanPowerItem}
                    label={`护具 (+${planGen <= 6 ? 4 : 8})`}
                  />
                  <Switch checked={planPokerus} onChange={setPlanPokerus} label="宝可病毒 (×2)" />
                </div>

                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="shrink-0 whitespace-nowrap text-[var(--dex-text-muted)]">野怪基础</span>
                  <div className="flex gap-1">
                    {[1, 2, 3].map((y) => (
                      <button
                        key={y}
                        type="button"
                        onClick={() => setPlanBattleYield(y)}
                        className={`lg-num cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap ${
                          planBattleYield === y
                            ? 'border-sky-500 bg-sky-600 text-white'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                        }`}
                      >
                        +{y} EV
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="shrink-0 whitespace-nowrap text-[var(--dex-text-muted)]">护具/单价</span>
                  <div className="android-no-scrollbar flex items-center gap-1 overflow-x-auto">
                    {[
                      { gen: 9, label: 'G7–9(+8)' },
                      { gen: 6, label: 'G4–6(+4)' },
                    ].map((opt) => (
                      <button
                        key={opt.gen}
                        type="button"
                        onClick={() => setPlanGen(opt.gen)}
                        className={`shrink-0 cursor-pointer rounded-full border px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap ${
                          planGen === opt.gen
                            ? 'border-violet-500 bg-violet-600 text-white'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                    {[
                      { price: 10000, label: '1万金' },
                      { price: 5000, label: '5千半价' },
                    ].map((opt) => (
                      <button
                        key={opt.price}
                        type="button"
                        onClick={() => setPlanVitaminPrice(opt.price)}
                        className={`lg-num shrink-0 cursor-pointer rounded-full border px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap ${
                          planVitaminPrice === opt.price
                            ? 'border-emerald-500 bg-emerald-600 text-white'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 关键防溢出 / 省钱提醒与直达按钮 */}
              {evPlan.direction === 'increase' && !evPlan.battleHitsExactOrCap && (
                <div className="flex items-start gap-1.5 rounded-xl border border-amber-300/80 bg-amber-50/90 px-2.5 py-2 text-[11px] leading-snug text-amber-950 dark:border-amber-500/45 dark:bg-amber-950/45 dark:text-amber-100">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
                  <span>
                    防溢出：建议先打 <strong>{evPlan.exactBattles} 场</strong>，剩余{' '}
                    <strong>{evPlan.remainderEvAfterExactBattles} 点</strong>喂{activeStatMeta.featherNameZh}。
                  </span>
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEvMinYield(planBattleYield)
                    setTab('ev')
                  }}
                  className="inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-1 rounded-full border border-sky-300/80 bg-sky-50 px-3 text-xs font-bold whitespace-nowrap text-sky-800 dark:border-sky-500/45 dark:bg-sky-950/60 dark:text-sky-200"
                >
                  查「{activeStatMeta.labelZh} +{planBattleYield}」刷点
                  <ArrowRight className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => openItem(activeStatMeta.vitaminNameZh)}
                  className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 text-xs font-semibold whitespace-nowrap text-[var(--dex-text)]"
                >
                  <ItemIcon itemName={activeStatMeta.vitaminNameZh} size="xs" />
                  道具百科
                </button>
              </div>
            </section>
          </div>
        )}

        {/* ==================== Tab 3：IV 实数逆推（安卓紧凑版） ==================== */}
        {tab === 'iv' && (
          <div className="flex flex-col gap-2.5">
            {indexLoading && items.length === 0 ? (
              <section className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-6 text-center">
                <Calculator className="size-7 animate-pulse text-sky-500" />
                <p className="text-xs font-semibold text-[var(--dex-text)]">正在载入全图鉴种族值数据…</p>
              </section>
            ) : indexError && items.length === 0 ? (
              <section className="flex min-h-44 flex-col items-center justify-center gap-2.5 rounded-2xl border border-rose-300/70 bg-rose-50/75 p-6 text-center dark:border-rose-500/40 dark:bg-rose-950/35">
                <p className="text-xs font-bold text-rose-900 dark:text-rose-100">{indexError}</p>
                <GlassButton size="sm" icon={<RefreshCw />} onClick={() => void loadIndex(true)}>
                  重新加载
                </GlassButton>
              </section>
            ) : (
              <>
                {/* 紧凑头部参数卡：搜宝可梦 + 当前宝可梦 + 等级 + 性格 */}
                <section className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3">
                  <PokemonFormSearchBox
                    items={items}
                    placeholder="搜宝可梦 / 编号 / 形态 / 拼音…"
                    ariaLabel="搜索待测个体值的宝可梦"
                    onSelect={handleSelectPokemonEntry}
                  />

                  {/* 热门快捷宝可梦单行横向条 */}
                  <div className="android-no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                    {FEATURED_IV_POKEMON_IDS.map((pid) => {
                      const it = items.find((x) => x.id === pid)
                      if (!it) return null
                      const active = selectedPokemonId === pid
                      return (
                        <button
                          key={pid}
                          type="button"
                          onClick={() => {
                            setSelectedPokemonId(pid)
                            setSelectedFormKey('default')
                          }}
                          className={`shrink-0 cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${
                            active
                              ? 'border-sky-500 bg-sky-600 text-white'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                          }`}
                        >
                          {it.nameZh}
                        </button>
                      )
                    })}
                  </div>

                  {/* 当前宝可梦信息行 + 多形态 */}
                  <div className="flex items-center justify-between gap-2.5 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 p-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-0.5">
                        <MediaImage
                          id={speciesMediaId}
                          fallbackId={selectedPokemonId}
                          variant="artwork"
                          alt={speciesDisplayName}
                          className="size-full"
                          eager
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-1">
                          <span className="lg-num font-mono text-[10.5px] text-[var(--dex-text-muted)]">
                            {speciesDexNumber}
                          </span>
                          <span className="truncate text-sm font-bold text-[var(--dex-text)]">
                            {speciesDisplayName}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1">
                          {speciesTypes.map((t) => (
                            <TypeBadge key={t} type={t} size="sm" />
                          ))}
                          <span className="lg-num text-[10.5px] font-semibold text-[var(--dex-text-muted)]">
                            总 {EV_STAT_ORDER.reduce((sum, k) => sum + activeBaseStats[k], 0)}
                          </span>
                        </div>
                      </div>
                    </div>
                    <Link
                      to={speciesDetailUrl}
                      state={{ backTo, backLabel: '返回培育工作台' }}
                      className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap text-sky-700 dark:text-sky-300"
                    >
                      图鉴
                      <ArrowUpRight className="size-3" />
                    </Link>
                  </div>

                  {selectedForms.length > 1 && (
                    <div className="android-no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                      {selectedForms.map((f) => {
                        const active = (activeFormEntry?.formKey ?? 'default') === f.formKey
                        return (
                          <button
                            key={f.formKey}
                            type="button"
                            onClick={() => setSelectedFormKey(f.isDefault ? 'default' : f.formKey)}
                            className={`shrink-0 cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${
                              active
                                ? 'border-sky-600 bg-sky-600 text-white'
                                : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                            }`}
                          >
                            {f.isDefault ? '默认形态' : f.formName}
                          </button>
                        )
                      })}
                    </div>
                  )}

                  {/* 等级 + 性格 紧凑一行两列 */}
                  <div className="grid grid-cols-[135px_minmax(0,1fr)] gap-2">
                    <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/55 p-2">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-bold text-[var(--dex-text)]">等级</span>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={ivLevel}
                          aria-label="当前等级"
                          onChange={(e) =>
                            setIvLevel(clampInteger(Number(e.target.value), 1, 100))
                          }
                          className="lg-num h-7 w-13 rounded-lg border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-1 text-center text-xs font-bold text-[var(--dex-text)] outline-none"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        {[50, 100].map((lv) => (
                          <button
                            key={lv}
                            type="button"
                            onClick={() => setIvLevel(lv)}
                            className={`lg-num cursor-pointer rounded-lg border py-0.5 text-[10.5px] font-bold whitespace-nowrap ${
                              ivLevel === lv
                                ? 'border-sky-500 bg-sky-600 text-white'
                                : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                            }`}
                          >
                            Lv.{lv}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/55 p-2">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-bold text-[var(--dex-text)]">性格</span>
                        <button
                          type="button"
                          onClick={() =>
                            openNatureMatrix({
                              selectedNature: ivNature,
                              onSelectNature: (name) => setIvNature(name),
                            })
                          }
                          className="inline-flex cursor-pointer items-center gap-0.5 rounded-full border border-violet-300/80 bg-violet-50 px-2 py-0 text-[10px] font-bold whitespace-nowrap text-violet-900 dark:border-violet-500/45 dark:bg-violet-950/60 dark:text-violet-200"
                        >
                          <Grid3x3 className="size-2.5" />
                          矩阵
                        </button>
                      </div>
                      <select
                        aria-label="选择 25 性格"
                        value={ivNature}
                        onChange={(e) => setIvNature(e.target.value)}
                        className="h-7 w-full cursor-pointer rounded-lg border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 text-xs font-semibold text-[var(--dex-text)] outline-none"
                      >
                        {natureSelectOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* 常用实战性格横向滚条 */}
                  <div className="android-no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                    {COMMON_NATURE_PRESETS.map((preset) => {
                      const active = ivNature === preset.nameZh
                      return (
                        <button
                          key={preset.nameZh}
                          type="button"
                          onClick={() => setIvNature(preset.nameZh)}
                          className={`shrink-0 cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${
                            active
                              ? 'border-violet-500 bg-violet-600 text-white'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                          }`}
                        >
                          {preset.nameZh} {preset.shortLabel}
                        </button>
                      )
                    })}
                  </div>
                </section>

                {/* 六维实数逆推主表（紧凑两行卡片） */}
                <section
                  aria-label="六维个体值逆推表"
                  className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`lg-num rounded-full border px-2 py-0.5 text-[11px] font-bold whitespace-nowrap ${
                        ivInference.evSpreadValid
                          ? 'border-emerald-300/80 bg-emerald-50 text-emerald-800 dark:border-emerald-500/45 dark:bg-emerald-950/60 dark:text-emerald-200'
                          : 'border-rose-400 bg-rose-50 text-rose-800 dark:border-rose-500/60 dark:bg-rose-950/60 dark:text-rose-200'
                      }`}
                    >
                      EV {ivInference.totalEv}/{MAX_TOTAL_EV}
                    </span>
                    <div className="android-no-scrollbar flex items-center gap-1 overflow-x-auto">
                      <button
                        type="button"
                        onClick={() => handleFillFixedIv(31)}
                        className="shrink-0 cursor-pointer rounded-full border border-emerald-400/80 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold whitespace-nowrap text-emerald-900 dark:border-emerald-500/50 dark:bg-emerald-950/60 dark:text-emerald-200"
                      >
                        填 31V
                      </button>
                      <button
                        type="button"
                        onClick={() => handleFillFixedIv(0)}
                        className="shrink-0 cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap text-[var(--dex-text)]"
                      >
                        填 0V
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setIvEvs({ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 })
                        }
                        className="shrink-0 cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap text-[var(--dex-text-muted)]"
                      >
                        EV清零
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    {EV_STAT_ORDER.map((stat) => {
                      const meta = EV_STAT_META[stat]
                      const r = ivInference.results[stat]
                      const baseVal = activeBaseStats[stat]
                      const isShedinjaHp = stat === 'hp' && baseVal <= 1
                      const mult = r.natureMultiplier
                      const isMaxV = r.valid && r.minIv === 31 && r.maxIv === 31
                      const isZeroV = r.valid && r.minIv === 0 && r.maxIv === 0
                      const isExactSingle = r.valid && r.isExact

                      return (
                        <div
                          key={stat}
                          className={`flex flex-col gap-1.5 rounded-xl border p-2.5 ${
                            r.valid
                              ? 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45'
                              : 'border-rose-400/90 bg-rose-50/75 dark:border-rose-500/60 dark:bg-rose-950/35'
                          }`}
                        >
                          {/* 第 1 行：维度 + 种族/性格 + 逆推结果徽章 */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span
                                aria-hidden
                                className="size-2 shrink-0 rounded-full"
                                style={{ backgroundColor: STAT_VISUAL_STYLES[stat].barColor }}
                              />
                              <span className="text-xs font-bold whitespace-nowrap text-[var(--dex-text)]">
                                {meta.labelZh}
                              </span>
                              <span className="lg-num text-[10.5px] whitespace-nowrap text-[var(--dex-text-muted)]">
                                种{baseVal}
                              </span>
                              {mult > 1 && (
                                <span className="rounded bg-rose-100 px-1 text-[9.5px] font-bold text-rose-700 dark:bg-rose-500/25 dark:text-rose-200">
                                  ↑
                                </span>
                              )}
                              {mult < 1 && (
                                <span className="rounded bg-sky-100 px-1 text-[9.5px] font-bold text-sky-700 dark:bg-sky-500/25 dark:text-sky-200">
                                  ↓
                                </span>
                              )}
                            </div>

                            {!r.valid ? (
                              <span className="rounded-full border border-rose-400 bg-rose-100 px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap text-rose-800 dark:bg-rose-900/60 dark:text-rose-200">
                                合法 {r.possibleStatMin}–{r.possibleStatMax}
                              </span>
                            ) : isShedinjaHp ? (
                              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
                                恒为 1
                              </span>
                            ) : isMaxV ? (
                              <span className="lg-num rounded-full border border-emerald-400/80 bg-emerald-100 px-2 py-0.5 text-[11px] font-extrabold whitespace-nowrap text-emerald-900 dark:bg-emerald-500/25 dark:text-emerald-200">
                                31 满V
                              </span>
                            ) : isZeroV ? (
                              <span className="lg-num rounded-full border border-indigo-400/80 bg-indigo-100 px-2 py-0.5 text-[11px] font-extrabold whitespace-nowrap text-indigo-900 dark:bg-indigo-500/25 dark:text-indigo-200">
                                0 {stat === 'spe' ? '零速' : stat === 'atk' ? '零攻' : '零V'}
                              </span>
                            ) : isExactSingle ? (
                              <span className="lg-num rounded-full border border-sky-300/80 bg-sky-50 px-2 py-0.5 text-[11px] font-bold whitespace-nowrap text-sky-900 dark:bg-sky-950/60 dark:text-sky-200">
                                精确 {r.judgeLabel}
                              </span>
                            ) : (
                              <span className="lg-num rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 py-0.5 text-[11px] font-bold whitespace-nowrap text-[var(--dex-text)]">
                                IV {r.minIv}–{r.maxIv}
                              </span>
                            )}
                          </div>

                          {/* 第 2 行：EV 输入 + 0/252 快捷 + 实数输入 */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1">
                              <span className="text-[10.5px] text-[var(--dex-text-muted)]">EV</span>
                              <input
                                type="number"
                                min={0}
                                max={MAX_SINGLE_EV}
                                value={ivEvs[stat]}
                                aria-label={`${meta.labelZh} 努力值`}
                                onChange={(e) => {
                                  const val = clampInteger(Number(e.target.value), 0, MAX_SINGLE_EV)
                                  setIvEvs((prev) => ({ ...prev, [stat]: val }))
                                }}
                                className="lg-num h-7.5 w-13 rounded-lg border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-1 text-center text-xs font-bold text-[var(--dex-text)] outline-none"
                              />
                              {[0, 252].map((evQuick) => (
                                <button
                                  key={evQuick}
                                  type="button"
                                  onClick={() =>
                                    setIvEvs((prev) => ({ ...prev, [stat]: evQuick }))
                                  }
                                  className={`lg-num cursor-pointer rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                                    ivEvs[stat] === evQuick
                                      ? 'border-sky-500 bg-sky-600 text-white'
                                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]'
                                  }`}
                                >
                                  {evQuick}
                                </button>
                              ))}
                            </div>

                            <div className="flex items-center gap-1">
                              <span className="text-[10.5px] text-[var(--dex-text-muted)]">实数</span>
                              <input
                                type="number"
                                min={1}
                                max={999}
                                value={ivObserved[stat]}
                                aria-label={`${meta.labelZh} 实测能力值`}
                                onChange={(e) => {
                                  const val = clampInteger(Number(e.target.value), 1, 999)
                                  setIvObserved((prev) => ({ ...prev, [stat]: val }))
                                }}
                                className={`lg-num h-7.5 w-15 rounded-lg border px-1 text-center text-xs font-extrabold outline-none ${
                                  r.valid
                                    ? 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                                    : 'border-rose-500 bg-white text-rose-700 dark:bg-slate-950 dark:text-rose-300'
                                }`}
                              />
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </section>
              </>
            )}
          </div>
        )}

        {/* ==================== Tab 4：孵蛋与遗传（安卓紧凑版） ==================== */}
        {tab === 'hatch' && (
          <div className="flex flex-col gap-2.5">
            {/* 孵蛋步数计算器紧凑卡 */}
            <section className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3">
              <PokemonFormSearchBox
                items={items}
                placeholder="搜宝可梦自动带入孵化周期…"
                ariaLabel="搜索待计算孵蛋步数的宝可梦"
                onSelect={handleSelectPokemonEntry}
              />

              {/* 当前宝可梦与蛋群/周期 */}
              <div className="flex items-center gap-2.5 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 p-2">
                <div className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-0.5">
                  <MediaImage
                    id={selectedPokemonId}
                    variant="artwork"
                    alt={selectedSpecies?.nameZh ?? '烈咬陆鲨'}
                    className="size-full"
                    eager
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="truncate text-sm font-bold text-[var(--dex-text)]">
                      {selectedSpecies?.nameZh ?? '烈咬陆鲨'}
                    </span>
                    <span className="lg-num shrink-0 rounded-md bg-black/[0.06] px-1.5 py-0.5 text-[10.5px] font-bold text-[var(--dex-text)] dark:bg-white/[0.1]">
                      {effectiveHatchCycles !== null ? `${effectiveHatchCycles} 周期` : '未知周期'}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px]">
                    <span className="rounded bg-amber-100 px-1.5 py-0 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">
                      蛋群：{(selectedEvRecord?.eggGroups ?? selectedSpecies?.eggGroups ?? []).join('/') || '未知'}
                    </span>
                    <span className="truncate text-[var(--dex-text-muted)]">
                      {selectedEvRecord?.genderRatio || selectedSpecies?.genderRatio || '—'}
                    </span>
                  </div>
                </div>
              </div>

              {/* 世代单行横向滚条 */}
              <div className="android-no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                {HATCH_CYCLE_SPECS_BY_GEN.map((spec) => {
                  const active = hatchGen === spec.gen
                  return (
                    <button
                      key={spec.gen}
                      type="button"
                      onClick={() => setHatchGen(spec.gen)}
                      className={`lg-num shrink-0 cursor-pointer rounded-full border px-2.5 py-1 text-xs font-bold whitespace-nowrap ${
                        active
                          ? 'border-orange-500 bg-orange-600 text-white'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                      }`}
                    >
                      Gen {spec.gen}
                    </button>
                  )
                })}
              </div>

              {/* 火焰之躯提速开关 */}
              <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/55 px-2.5 py-2">
                <Switch
                  checked={hatchFlameBody}
                  onChange={setHatchFlameBody}
                  disabled={hatchGen < 3}
                  label="队伍携带火焰之躯等提速特性（减半）"
                />
                <div className="android-no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                  {HATCH_ACCELERATION_ABILITIES.map((ab) => (
                    <button
                      key={ab}
                      type="button"
                      onClick={() => openAbility(ab)}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-orange-300/80 bg-orange-50 px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap text-orange-900 dark:border-orange-500/45 dark:bg-orange-950/60 dark:text-orange-200"
                    >
                      <Flame className="size-2.5" />
                      {ab}
                    </button>
                  ))}
                </div>
              </div>

              {/* 核心步数结果双卡 */}
              {hatchResult.canHatch && hatchResult.effectiveSteps !== null && hatchResult.baseSteps !== null ? (
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-orange-300/80 bg-orange-50/75 p-2.5 dark:border-orange-500/40 dark:bg-orange-950/35">
                    <span className="block text-[11px] font-semibold text-orange-900 dark:text-orange-200">
                      {hatchFlameBody && hatchGen >= 3 ? '提速实走步数' : '所需孵蛋步数'}
                    </span>
                    <div className="lg-num mt-0.5 text-xl font-extrabold text-orange-950 dark:text-orange-100">
                      {hatchResult.effectiveSteps.toLocaleString()}
                      <span className="ml-0.5 text-[11px] font-medium opacity-75">步</span>
                    </div>
                    <span className="lg-num text-[10px] text-orange-900/80 dark:text-orange-200/80">
                      {hatchResult.effectiveCycles}周期×{hatchResult.stepsPerCycle}步
                    </span>
                  </div>
                  <div className="rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/65 p-2.5">
                    <span className="block text-[11px] font-medium text-[var(--dex-text-muted)]">
                      无加速原步数
                    </span>
                    <div className="lg-num mt-0.5 text-lg font-bold text-[var(--dex-text)]">
                      {hatchResult.baseSteps.toLocaleString()}
                      <span className="ml-0.5 text-[11px] font-medium text-[var(--dex-text-muted)]">步</span>
                    </div>
                    <span className="lg-num text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                      {hatchResult.stepsSaved > 0
                        ? `省 ${hatchResult.stepsSaved.toLocaleString()} 步`
                        : '未开启加速'}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-[var(--dex-border)] p-3 text-center text-xs text-[var(--dex-text-muted)]">
                  当前物种无孵化周期记录，可点下方常用周期试算。
                </div>
              )}

              {/* 常用周期横向滚条 */}
              <div className="android-no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                <span className="shrink-0 text-[10.5px] font-medium whitespace-nowrap text-[var(--dex-text-muted)]">
                  试算：
                </span>
                {QUICK_CYCLE_PRESETS.map((c) => {
                  const active = effectiveHatchCycles === c
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCustomCyclesOverride(c)}
                      className={`lg-num shrink-0 cursor-pointer rounded-full border px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap ${
                        active
                          ? 'border-orange-500 bg-orange-600 text-white'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                      }`}
                    >
                      {c}周期
                    </button>
                  )
                })}
                {customCyclesOverride !== null && (
                  <button
                    type="button"
                    onClick={() => setCustomCyclesOverride(null)}
                    className="shrink-0 cursor-pointer text-[10.5px] font-semibold whitespace-nowrap text-sky-700 dark:text-sky-300"
                  >
                    恢复原值
                  </button>
                )}
              </div>

              {/* 全世代 4×2 步数速览 */}
              {hatchResult.stepsByGen.length > 0 && (
                <div className="grid grid-cols-4 gap-1.5 border-t border-[var(--dex-border)]/70 pt-2">
                  {hatchResult.stepsByGen.map((row) => {
                    const active = row.gen === hatchGen
                    return (
                      <button
                        key={row.gen}
                        type="button"
                        onClick={() => setHatchGen(row.gen)}
                        className={`flex cursor-pointer flex-col rounded-xl border px-2 py-1.5 text-left ${
                          active
                            ? 'border-orange-500 bg-orange-50 dark:border-orange-400 dark:bg-orange-950/50'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55'
                        }`}
                      >
                        <span className="lg-num text-[9.5px] font-bold text-[var(--dex-text-muted)]">
                          G{row.gen}
                        </span>
                        <span className="lg-num text-xs font-extrabold text-[var(--dex-text)]">
                          {row.effectiveSteps.toLocaleString()}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </section>

            {/* 蛋招式亲本 & 跨蛋群遗传链直达卡 */}
            <section className="flex flex-col gap-2 rounded-2xl border border-violet-300/75 bg-gradient-to-br from-violet-50/85 via-[var(--dex-panel-bg)] to-amber-50/65 p-3 dark:border-violet-500/35 dark:from-violet-950/35 dark:via-[var(--dex-panel-bg)] dark:to-amber-950/25">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-bold text-violet-900 dark:text-violet-200">
                  <GitBranch className="size-3.5 shrink-0" />
                  找蛋亲本 & 跨蛋群遗传链
                </span>
                <Link
                  to="/moves?tab=combo&mode=egg"
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-violet-600 px-3 py-1 text-[11px] font-bold whitespace-nowrap text-white dark:bg-violet-500"
                >
                  前往查遗传链
                  <ArrowUpRight className="size-3" />
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                <Link
                  to="/moves?tab=combo&mode=egg&target=0004&gen=6&move=%E5%8F%8C%E5%80%8D%E5%A5%89%E8%BF%98"
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-2.5 py-1.5 text-xs font-semibold text-[var(--dex-text)]"
                >
                  <span className="truncate">2 步链：Gen 6 小火龙 · 双倍奉还</span>
                  <ArrowUpRight className="size-3.5 shrink-0" />
                </Link>
                <Link
                  to="/moves?tab=combo&mode=egg&target=0001&gen=4&move=%E6%B1%A1%E6%B3%A5%E6%94%BB%E5%87%BB"
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-2.5 py-1.5 text-xs font-semibold text-[var(--dex-text)]"
                >
                  <span className="truncate">3 步链：Gen 4 妙蛙种子 · 污泥攻击</span>
                  <ArrowUpRight className="size-3.5 shrink-0" />
                </Link>
              </div>
            </section>

            {/* 8 条官方孵蛋遗传规则速查 */}
            <section className="flex flex-col gap-2">
              <h2 className="flex items-center gap-1.5 px-0.5 text-xs font-bold text-[var(--dex-text)]">
                <ShieldCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                官方孵蛋与遗传规则速查（{BREEDING_RULES_REFERENCE.length} 条）
              </h2>
              <div className="flex flex-col gap-2">
                {BREEDING_RULES_REFERENCE.map((rule: BreedingRuleItem) => {
                  const catStyle = RULE_CATEGORY_STYLE[rule.category]
                  const linkedItems = RULE_LINKED_ITEMS[rule.id] ?? []
                  const isHatchAccel = rule.id === 'hatch-acceleration'
                  return (
                    <article
                      key={rule.id}
                      className={`flex flex-col gap-2 rounded-2xl border bg-[var(--dex-panel-bg)] p-3 ${catStyle.borderClass}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap ${catStyle.badgeClass}`}>
                          {catStyle.label}
                        </span>
                        <span className="lg-num text-[10px] font-semibold whitespace-nowrap text-[var(--dex-text-muted)]">
                          Gen {rule.sinceGen}+
                        </span>
                      </div>
                      <div>
                        <h3 className="text-xs font-bold text-[var(--dex-text)]">{rule.title}</h3>
                        <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--dex-text)]/88">
                          {rule.summary}
                        </p>
                      </div>
                      {rule.pitfallNote && (
                        <div className="flex items-start gap-1.5 rounded-xl border border-amber-300/75 bg-amber-50/80 px-2.5 py-1.5 text-[11px] leading-snug text-amber-950 dark:border-amber-500/35 dark:bg-amber-950/40 dark:text-amber-200">
                          <AlertTriangle className="mt-0.5 size-3 shrink-0 text-amber-600" />
                          <span>{rule.pitfallNote}</span>
                        </div>
                      )}
                      {(linkedItems.length > 0 || isHatchAccel) && (
                        <div className="android-no-scrollbar flex items-center gap-1.5 overflow-x-auto border-t border-[var(--dex-border)]/65 pt-2 [&_button]:shrink-0 [&_button]:whitespace-nowrap">
                          {linkedItems.map((itemName) => (
                            <ItemPillButton key={itemName} name={itemName} onOpenItem={openItem} />
                          ))}
                          {isHatchAccel &&
                            HATCH_ACCELERATION_ABILITIES.map((ab) => (
                              <button
                                key={ab}
                                type="button"
                                onClick={() => openAbility(ab)}
                                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-orange-300/80 bg-orange-50 px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-orange-900 dark:border-orange-500/45 dark:bg-orange-950/60 dark:text-orange-200"
                              >
                                <Flame className="size-3" />
                                {ab}
                              </button>
                            ))}
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
            </section>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {/* 顶部标题与四面板切换 */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-4 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <GlassButton asChild size="lg" icon={<ArrowLeft />} iconPosition="start">
            <Link to="/">返回图鉴</Link>
          </GlassButton>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight text-[var(--dex-text)] sm:text-xl">
                培育与 EV/IV 工作台
              </h1>
              {evDataset && (
                <span className="lg-num rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
                  {evDataset.totalRecords} 条 EV 产出 · {evDataset.pureCount} 纯产出
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-[var(--dex-text-muted)]">
              一站搞定刷努力值地点反查、吃药/刷怪/树果洗点预算、实数精确逆推个体值与全世代孵蛋步数
            </p>
          </div>
        </div>

        <div className="w-full max-w-full overflow-x-auto overflow-y-hidden sm:w-auto sm:overflow-visible">
          <GlassTabs<BreedingTab>
            aria-label="培育工作台功能切换"
            value={tab}
            onValueChange={setTab}
            size="lg"
            className="w-full max-w-full justify-between !gap-0.5 sm:w-auto sm:justify-start sm:!gap-1 [&_[role=radio]]:min-w-0 [&_[role=radio]]:flex-1 [&_[role=radio]]:!gap-1 [&_[role=radio]]:!px-2 [&_[role=radio]]:!text-xs sm:[&_[role=radio]]:flex-none sm:[&_[role=radio]]:!gap-2 sm:[&_[role=radio]]:!px-3.5 sm:[&_[role=radio]]:!text-sm [&_[role=radio]_svg]:!size-3.5 sm:[&_[role=radio]_svg]:!size-4"
            options={[
              {
                value: 'ev',
                'aria-label': '刷努力值地点',
                label: (
                  <>
                    刷EV<span className="hidden sm:inline"> 地点</span>
                  </>
                ),
                icon: <Sprout />,
              },
              {
                value: 'plan',
                'aria-label': '努力值预算与洗点',
                label: (
                  <>
                    预算<span className="hidden sm:inline">与洗点</span>
                  </>
                ),
                icon: <Coins />,
              },
              {
                value: 'iv',
                'aria-label': '个体值实数逆推',
                label: (
                  <>
                    IV<span className="hidden sm:inline"> 实数逆推</span>
                  </>
                ),
                icon: <Calculator />,
              },
              {
                value: 'hatch',
                'aria-label': '孵蛋步数与遗传速查',
                label: (
                  <>
                    孵蛋<span className="hidden sm:inline">与遗传</span>
                  </>
                ),
                icon: <Egg />,
              },
            ]}
          />
        </div>
      </header>

      {/* ==================================================================== */}
      {/* Tab 1：刷努力值（EV）地点                                            */}
      {/* ==================================================================== */}
      {tab === 'ev' && (
        <div className="flex flex-col gap-4">
          {/* 六维目标胶囊 + 当前维度道具小贴士 */}
          <section
            aria-label="目标努力值维度选择"
            className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-4 shadow-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sprout className="size-4 text-emerald-600 dark:text-emerald-400" />
                <h2 className="text-sm font-bold text-[var(--dex-text)]">选择要刷的努力值维度</h2>
              </div>
              <button
                type="button"
                onClick={() => setTab('plan')}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-sky-300/80 bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-800 transition-colors hover:border-sky-500 hover:bg-sky-100 dark:border-sky-500/45 dark:bg-sky-950/60 dark:text-sky-200 dark:hover:bg-sky-900/60"
              >
                去算「{activeStatMeta.labelZh}」吃药 / 刷怪预算
                <ArrowRight className="size-3.5" />
              </button>
            </div>

            {/* 六维胶囊网格 */}
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {EV_STAT_ORDER.map((stat) => {
                const meta = EV_STAT_META[stat]
                const style = STAT_VISUAL_STYLES[stat]
                const active = evStat === stat
                return (
                  <button
                    key={stat}
                    type="button"
                    onClick={() => setEvStat(stat)}
                    aria-pressed={active}
                    className={`flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-2xl border px-3 py-2.5 text-center transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                      active
                        ? style.activePill
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75 text-[var(--dex-text)] hover:border-sky-400/70'
                    }`}
                  >
                    <span className="text-sm font-bold">{meta.labelZh}</span>
                    <span
                      className={`lg-num text-[11px] font-medium ${
                        active ? 'opacity-90' : 'text-[var(--dex-text-muted)]'
                      }`}
                    >
                      纯产出 {pureCountsByStat[stat]}
                    </span>
                  </button>
                )
              })}
            </div>

            {/* 当前维度的营养饮料 / 羽毛 / 力量护具 / 降努力值树果直达条 */}
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/60 px-3.5 py-2.5">
              <span className="text-xs font-semibold text-[var(--dex-text-muted)]">
                「{activeStatMeta.labelZh}」配套道具（点击看百科）：
              </span>
              <ItemPillButton
                name={activeStatMeta.vitaminNameZh}
                roleLabel="饮料 +10"
                tone="emerald"
                onOpenItem={openItem}
              />
              <ItemPillButton
                name={activeStatMeta.featherNameZh}
                roleLabel="羽毛 +1"
                tone="sky"
                onOpenItem={openItem}
              />
              <ItemPillButton
                name={activeStatMeta.powerItemNameZh}
                roleLabel="护具 +8"
                tone="violet"
                onOpenItem={openItem}
              />
              <ItemPillButton
                name={activeStatMeta.reducingBerryNameZh}
                roleLabel="洗点 -10"
                tone="rose"
                onOpenItem={openItem}
              />
            </div>
          </section>

          {/* 筛选条件面板 */}
          <section
            aria-label="刷努力值筛选栏"
            className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-4 shadow-xs"
          >
            <div className="flex flex-wrap items-center gap-3">
              {/* 宝可梦 / 地点搜索框 */}
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
                <input
                  type="search"
                  value={evSearch}
                  onChange={(e) => setEvSearch(e.target.value)}
                  placeholder="搜宝可梦名 / 编号 / 拼音 / 刷怪地点（如 大锅湖、东第1区、genggui）"
                  aria-label="搜索刷努力值宝可梦或地点"
                  className="h-11 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-9 pl-10 text-sm text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
                />
                {evSearch && (
                  <button
                    type="button"
                    aria-label="清空搜索"
                    onClick={() => setEvSearch('')}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded-full p-1 text-[var(--dex-text-muted)] hover:bg-black/5 hover:text-[var(--dex-text)] dark:hover:bg-white/10"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>

              {/* 世代下拉 */}
              <GlassSelect
                label="世代筛选"
                placeholder="全世代"
                options={GEN_SELECT_OPTIONS}
                value={String(evGen)}
                onValueChange={(val) => {
                  if (!val || val === 'all') setEvGen('all')
                  else setEvGen(Number.parseInt(val, 10))
                }}
                className="w-full sm:w-56 [&>*:first-child]:sr-only [&_button]:!h-11 [&_button]:!text-xs"
              />

              {/* 最低单只产出 */}
              <div
                role="group"
                aria-label="最低单只努力值产出"
                className="inline-flex h-11 items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] p-1"
              >
                <span className="px-2 text-xs font-medium text-[var(--dex-text-muted)]">单只产出</span>
                {[1, 2, 3].map((v) => {
                  const active = evMinYield === v
                  return (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setEvMinYield(v)}
                      aria-pressed={active}
                      className={`lg-num h-8 cursor-pointer rounded-full px-3 text-xs font-bold transition-colors ${
                        active
                          ? 'bg-[var(--dex-panel-bg)] text-[var(--dex-text)] shadow-xs'
                          : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                      }`}
                    >
                      {v}+
                    </button>
                  )
                })}
              </div>

              {/* 仅看纯产出开关 */}
              <div className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/80 px-3.5 py-1">
                <Switch
                  checked={evPureOnly}
                  onChange={setEvPureOnly}
                  label="仅看纯产出（无杂项污染）"
                />
              </div>
            </div>

            {/* 游玩版本快捷筛选条 + 自定义版本词 */}
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--dex-border)]/70 pt-3">
              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[var(--dex-text-muted)]">
                <MapPin className="size-3.5" />
                游玩版本：
              </span>
              {VERSION_QUICK_FILTERS.map((preset) => {
                const active = evVersionKeyword === preset.keyword
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setEvVersionKeyword(active ? '' : preset.keyword)}
                    aria-pressed={active}
                    className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                      active
                        ? 'border-sky-500 bg-sky-600 text-white dark:border-sky-400 dark:bg-sky-500 dark:text-slate-950'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-sky-400/70'
                    }`}
                  >
                    {preset.label}
                  </button>
                )
              })}
              <input
                type="text"
                value={evVersionKeyword}
                onChange={(e) => setEvVersionKeyword(e.target.value)}
                placeholder="或输入版本词（如 白金、红宝石）"
                aria-label="自定义版本关键词筛选"
                className="h-8 w-44 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 text-xs text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)] focus-visible:outline-2 focus-visible:outline-sky-500"
              />
              {(evVersionKeyword || evSearch || evGen !== 'all' || evMinYield !== 1 || !evPureOnly) && (
                <button
                  type="button"
                  onClick={() => {
                    setEvPureOnly(true)
                    setEvMinYield(1)
                    setEvGen('all')
                    setEvVersionKeyword('')
                    setEvSearch('')
                  }}
                  className="ml-auto cursor-pointer text-xs font-semibold text-sky-700 hover:underline dark:text-sky-300"
                >
                  重置筛选
                </button>
              )}
            </div>
          </section>

          {/* 刷怪结果列表 */}
          {evLoading ? (
            <section className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-8 text-center">
              <Sprout className="size-8 animate-pulse text-emerald-500" />
              <p className="text-sm font-semibold text-[var(--dex-text)]">正在载入全图鉴努力值刷点索引…</p>
            </section>
          ) : evError ? (
            <section className="flex min-h-56 flex-col items-center justify-center gap-3 rounded-3xl border border-rose-300/70 bg-rose-50/75 p-8 text-center dark:border-rose-500/40 dark:bg-rose-950/35">
              <p className="text-sm font-bold text-rose-900 dark:text-rose-100">{evError}</p>
              <GlassButton icon={<RefreshCw />} onClick={() => void loadEvData(true)}>
                重新加载
              </GlassButton>
            </section>
          ) : (
            <section aria-label="高产刷怪目标列表" className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[var(--dex-text-muted)]">
                <span>
                  共匹配{' '}
                  <strong className="lg-num font-bold text-[var(--dex-text)]">
                    {filteredEvTargets.length}
                  </strong>{' '}
                  只产出「{activeStatMeta.labelZh}」努力值的宝可梦（按单只产出降序 · 纯产出优先）
                </span>
                <span>点击任意卡片查看完整分布与图鉴详情</span>
              </div>

              {filteredEvTargets.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-3xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 px-6 py-12 text-center">
                  <AlertCircle className="size-7 text-[var(--dex-text-muted)]" />
                  <p className="text-sm font-semibold text-[var(--dex-text)]">
                    当前筛选条件下未找到可刷目标
                  </p>
                  <p className="text-xs text-[var(--dex-text-muted)]">
                    试试降低最低单只产出（如切回 1+）、关闭「仅看纯产出」或放宽版本与世代筛选。
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {visibleEvTargets.map((rec) => {
                      const targetYield = rec.evYield[evStat]
                      const displayName = buildEvRecordDisplayName(rec)
                      const otherYields = EV_STAT_ORDER.filter(
                        (s) => s !== evStat && rec.evYield[s] > 0,
                      )
                      const locInfo = getEvLocationsToDisplay(rec, evGen, evVersionKeyword)
                      const detailHref = buildFormDetailUrl(rec.paddedId, rec.formKey)

                      return (
                        <Link
                          key={`${rec.id}:${rec.formKey ?? 'default'}`}
                          to={detailHref}
                          state={{ backTo, backLabel: '返回培育工作台' }}
                          className="group flex flex-col gap-2.5 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-3.5 transition-all hover:-translate-y-0.5 hover:border-sky-400/80 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
                        >
                          <div className="flex items-start gap-3">
                            <div className="relative flex size-16 shrink-0 items-center justify-center rounded-2xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/75 p-1">
                              <MediaImage
                                id={rec.mediaId}
                                fallbackId={rec.id}
                                variant="artwork"
                                alt={`${displayName} 立绘`}
                                className="size-full"
                              />
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <span className="lg-num font-mono text-[11px] text-[var(--dex-text-muted)]">
                                    #{rec.paddedId}
                                  </span>
                                  <h3 className="truncate text-sm font-bold text-[var(--dex-text)] group-hover:text-sky-700 dark:group-hover:text-sky-300">
                                    {displayName}
                                  </h3>
                                </div>

                                <span
                                  className={`lg-num shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-extrabold ${activeStatStyle.softBadge}`}
                                >
                                  {activeStatMeta.labelZh} +{targetYield}
                                </span>
                              </div>

                              <div className="mt-1.5 flex flex-wrap items-center gap-1">
                                {rec.types.map((t) => (
                                  <TypeBadge key={t} type={t} size="sm" />
                                ))}
                                {rec.isPure ? (
                                  <span className="rounded-full border border-emerald-300/80 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:border-emerald-500/45 dark:bg-emerald-950/60 dark:text-emerald-200">
                                    纯产出
                                  </span>
                                ) : (
                                  <span className="rounded-full border border-amber-300/80 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-900 dark:border-amber-500/45 dark:bg-amber-950/60 dark:text-amber-200">
                                    附：
                                    {otherYields
                                      .map((s) => `${EV_STAT_META[s].shortLabelZh}+${rec.evYield[s]}`)
                                      .join(' ')}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* 各版本代表出没地点摘要 */}
                          <div className="mt-auto rounded-2xl border border-[var(--dex-border)]/75 bg-[var(--dex-panel-subtle)]/55 px-3 py-2 text-xs">
                            {locInfo.rows.length > 0 ? (
                              <ul className="flex flex-col gap-1">
                                {locInfo.rows.map((row, idx) => (
                                  <li
                                    key={`${row.gen}-${idx}`}
                                    className="flex items-start gap-1.5 leading-snug"
                                  >
                                    <span className="lg-num mt-0.5 shrink-0 rounded bg-black/[0.06] px-1.5 py-0.25 text-[10px] font-bold text-[var(--dex-text-muted)] dark:bg-white/[0.1]">
                                      G{row.gen}
                                    </span>
                                    <span className="line-clamp-1 text-[var(--dex-text)]">
                                      {row.text}
                                    </span>
                                  </li>
                                ))}
                                {locInfo.hiddenCount > 0 && (
                                  <li className="text-[11px] text-[var(--dex-text-muted)]">
                                    另有 {locInfo.hiddenCount} 个世代/版本出没记录，点进详情查看 →
                                  </li>
                                )}
                              </ul>
                            ) : (
                              <span className="text-[11px] text-[var(--dex-text-muted)]">
                                暂无常规野生刷点记录（多为进化/培育获得）
                              </span>
                            )}
                          </div>
                        </Link>
                      )
                    })}
                  </div>

                  {filteredEvTargets.length > visibleEvTargets.length && (
                    <div className="flex justify-center pt-1">
                      <GlassButton
                        size="md"
                        onClick={() => setEvVisibleCount((c) => c + EV_PAGE_SIZE)}
                      >
                        加载更多（剩余 {filteredEvTargets.length - visibleEvTargets.length} 只）
                      </GlassButton>
                    </div>
                  )}
                </>
              )}
            </section>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* Tab 2：努力值预算与洗点                                              */}
      {/* ==================================================================== */}
      {tab === 'plan' && (
        <div className="flex flex-col gap-4">
          {/* 维度选择与 4 件套道具卡 */}
          <section
            aria-label="努力值维度与配套道具"
            className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-4 shadow-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--dex-text)]">
                <Coins className="size-4 text-amber-500" />
                选择单项努力值维度与调整目标
              </h2>
              <span
                className={`lg-num rounded-full border px-3 py-0.5 text-xs font-bold ${
                  evPlan.direction === 'increase'
                    ? 'border-emerald-300/80 bg-emerald-50 text-emerald-900 dark:border-emerald-500/45 dark:bg-emerald-950/60 dark:text-emerald-200'
                    : evPlan.direction === 'decrease'
                      ? 'border-rose-300/80 bg-rose-50 text-rose-900 dark:border-rose-500/45 dark:bg-rose-950/60 dark:text-rose-200'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                }`}
              >
                {evPlan.direction === 'increase'
                  ? `需要提升 +${evPlan.delta} EV`
                  : evPlan.direction === 'decrease'
                    ? `需要清洗 ${evPlan.delta} EV`
                    : '已达成目标（差值 0）'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {EV_STAT_ORDER.map((stat) => {
                const meta = EV_STAT_META[stat]
                const style = STAT_VISUAL_STYLES[stat]
                const active = evStat === stat
                return (
                  <button
                    key={stat}
                    type="button"
                    onClick={() => setEvStat(stat)}
                    aria-pressed={active}
                    className={`cursor-pointer rounded-2xl border px-3 py-2 text-center text-sm font-bold transition-all ${
                      active
                        ? style.activePill
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75 text-[var(--dex-text)] hover:border-sky-400/70'
                    }`}
                  >
                    {meta.labelZh}
                  </button>
                )
              })}
            </div>

            {/* 4 种对应培育道具卡片（全支持点击打开 ItemDetailDialog） */}
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
              {[
                {
                  role: '营养饮料（+10 EV）',
                  name: activeStatMeta.vitaminNameZh,
                  desc: `单价 ${planVitaminPrice.toLocaleString()} 金币`,
                  tone: 'emerald' as const,
                },
                {
                  role: '对应羽毛（+1 EV）',
                  name: activeStatMeta.featherNameZh,
                  desc: '精准补零头，省钱不溢出',
                  tone: 'sky' as const,
                },
                {
                  role: `力量护具（+${planGen <= 6 ? 4 : 8} EV）`,
                  name: activeStatMeta.powerItemNameZh,
                  desc: '携带参战每场固定追加',
                  tone: 'violet' as const,
                },
                {
                  role: '降努力值树果（-10 EV）',
                  name: activeStatMeta.reducingBerryNameZh,
                  desc: '清洗旧点并同步提升亲密度',
                  tone: 'rose' as const,
                },
              ].map((card) => (
                <button
                  key={card.name}
                  type="button"
                  onClick={() => openItem(card.name)}
                  className="group flex cursor-pointer flex-col gap-1 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 p-3 text-left transition-colors hover:border-sky-400 hover:bg-sky-50/50 dark:hover:bg-sky-950/30"
                >
                  <span className="text-[11px] font-medium text-[var(--dex-text-muted)]">
                    {card.role}
                  </span>
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-sm font-bold text-[var(--dex-text)] group-hover:text-sky-700 dark:group-hover:text-sky-300">
                      <ItemIcon itemName={card.name} size="sm" />
                      <span className="truncate">{card.name}</span>
                    </span>
                    <ArrowUpRight className="size-3.5 shrink-0 text-[var(--dex-text-muted)] group-hover:text-sky-600 dark:group-hover:text-sky-300" />
                  </div>
                  <span className="text-[11px] text-[var(--dex-text-muted)]">{card.desc}</span>
                </button>
              ))}
            </div>
          </section>

          {/* 当前 EV / 目标 EV + 实战条件调节 */}
          <section
            aria-label="努力值参数调节"
            className="grid grid-cols-1 gap-4 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-4 shadow-xs lg:grid-cols-2"
          >
            {/* 左侧：当前值与目标值 */}
            <div className="flex flex-col gap-4">
              {/* 当前 EV */}
              <div className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/50 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="plan-current-ev"
                    className="text-xs font-bold text-[var(--dex-text)]"
                  >
                    当前已分配 {activeStatMeta.labelZh} EV
                  </label>
                  <div className="flex items-center gap-1.5">
                    {QUICK_EV_PRESETS.map((v) => (
                      <button
                        key={`curr-${v}`}
                        type="button"
                        onClick={() => setPlanCurrentEv(v)}
                        className={`lg-num cursor-pointer rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                          planCurrentEv === v
                            ? 'border-sky-500 bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                    <input
                      id="plan-current-ev"
                      type="number"
                      min={0}
                      max={MAX_SINGLE_EV}
                      value={planCurrentEv}
                      onChange={(e) =>
                        setPlanCurrentEv(clampInteger(Number(e.target.value), 0, MAX_SINGLE_EV))
                      }
                      className="lg-num h-8 w-16 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 text-center text-sm font-bold text-[var(--dex-text)] outline-none focus-visible:outline-2 focus-visible:outline-sky-500"
                    />
                  </div>
                </div>
                <RangeSlider
                  min={0}
                  max={MAX_SINGLE_EV}
                  step={1}
                  value={planCurrentEv}
                  onChange={setPlanCurrentEv}
                  label={`当前 ${activeStatMeta.labelZh} EV`}
                  color={activeStatStyle.barColor}
                  showValue={false}
                />
              </div>

              {/* 目标 EV */}
              <div className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/50 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="plan-target-ev"
                    className="text-xs font-bold text-[var(--dex-text)]"
                  >
                    目标 {activeStatMeta.labelZh} EV
                  </label>
                  <div className="flex items-center gap-1.5">
                    {QUICK_EV_PRESETS.map((v) => (
                      <button
                        key={`target-${v}`}
                        type="button"
                        onClick={() => setPlanTargetEv(v)}
                        className={`lg-num cursor-pointer rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                          planTargetEv === v
                            ? 'border-sky-500 bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                    <input
                      id="plan-target-ev"
                      type="number"
                      min={0}
                      max={MAX_SINGLE_EV}
                      value={planTargetEv}
                      onChange={(e) =>
                        setPlanTargetEv(clampInteger(Number(e.target.value), 0, MAX_SINGLE_EV))
                      }
                      className="lg-num h-8 w-16 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 text-center text-sm font-bold text-[var(--dex-text)] outline-none focus-visible:outline-2 focus-visible:outline-sky-500"
                    />
                  </div>
                </div>
                <RangeSlider
                  min={0}
                  max={MAX_SINGLE_EV}
                  step={1}
                  value={planTargetEv}
                  onChange={setPlanTargetEv}
                  label={`目标 ${activeStatMeta.labelZh} EV`}
                  color={activeStatStyle.barColor}
                  showValue={false}
                />
              </div>

              {/* 常用情景一键填入 */}
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-medium text-[var(--dex-text-muted)]">快捷情景：</span>
                {[
                  { label: '0 → 252 拉满', curr: 0, target: 252 },
                  { label: '252 → 0 彻底洗空', curr: 252, target: 0 },
                  { label: '128 → 4 回调留尾数', curr: 128, target: 4 },
                  { label: '0 → 128 耐力线', curr: 0, target: 128 },
                ].map((scene) => (
                  <button
                    key={scene.label}
                    type="button"
                    onClick={() => {
                      setPlanCurrentEv(scene.curr)
                      setPlanTargetEv(scene.target)
                    }}
                    className="cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-1 text-[11px] font-semibold text-[var(--dex-text)] transition-colors hover:border-sky-400"
                  >
                    {scene.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 右侧：实战刷怪与商店单价条件 */}
            <div className="flex flex-col gap-3 rounded-2xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/50 p-3.5">
              <h3 className="text-xs font-bold text-[var(--dex-text)]">实战刷怪加成与商店单价</h3>

              <div className="flex flex-wrap items-center gap-3">
                <Switch
                  checked={planPowerItem}
                  onChange={setPlanPowerItem}
                  label={`携带${activeStatMeta.powerItemNameZh}（+${planGen <= 6 ? 4 : 8}）`}
                />
                <Switch
                  checked={planPokerus}
                  onChange={setPlanPokerus}
                  label="感染宝可病毒（×2）"
                />
              </div>
              {planPokerus && planGen >= 9 && (
                <p className="rounded-xl border border-amber-300/75 bg-amber-50/90 px-3 py-1.5 text-[11px] text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/45 dark:text-amber-200">
                  提示：第 9 世代《朱/紫》已取消宝可病毒机制，若在《剑/盾》或更早世代刷怪则正常翻倍。
                </p>
              )}

              {/* 目标野怪基础产出 */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-xs font-medium text-[var(--dex-text-muted)]">
                  目标野怪单只基础产出
                </span>
                <div className="inline-flex gap-1.5">
                  {[1, 2, 3].map((y) => (
                    <button
                      key={y}
                      type="button"
                      onClick={() => setPlanBattleYield(y)}
                      aria-pressed={planBattleYield === y}
                      className={`lg-num cursor-pointer rounded-full border px-3 py-1 text-xs font-bold transition-colors ${
                        planBattleYield === y
                          ? 'border-sky-500 bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-sky-400'
                      }`}
                    >
                      +{y} EV
                    </button>
                  ))}
                </div>
              </div>

              {/* 护具世代规则 */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--dex-text-muted)]">力量护具世代规则</span>
                <div className="inline-flex gap-1.5">
                  {[
                    { gen: 9, label: 'Gen 7–9（+8）' },
                    { gen: 6, label: 'Gen 4–6（+4）' },
                  ].map((opt) => (
                    <button
                      key={opt.gen}
                      type="button"
                      onClick={() => setPlanGen(opt.gen)}
                      aria-pressed={planGen === opt.gen}
                      className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                        planGen === opt.gen
                          ? 'border-violet-500 bg-violet-600 text-white dark:bg-violet-500 dark:text-slate-950'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-violet-400'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 饮料单价 */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--dex-text-muted)]">营养饮料单瓶价格</span>
                <div className="inline-flex gap-1.5">
                  {[
                    { price: 10000, label: '10,000（常规商店）' },
                    { price: 5000, label: '5,000（剑盾武馆半价）' },
                  ].map((opt) => (
                    <button
                      key={opt.price}
                      type="button"
                      onClick={() => setPlanVitaminPrice(opt.price)}
                      aria-pressed={planVitaminPrice === opt.price}
                      className={`lg-num cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                        planVitaminPrice === opt.price
                          ? 'border-emerald-500 bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-emerald-400'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* 三栏方案结果卡片 */}
          <section
            aria-label="努力值三栏计算方案"
            className="grid grid-cols-1 gap-4 lg:grid-cols-3"
          >
            {/* 方案一：吃药 + 羽毛最省钱方案 */}
            <article className="flex flex-col gap-3 rounded-3xl border border-emerald-300/75 bg-[var(--dex-panel-bg)]/95 p-5 shadow-xs dark:border-emerald-500/35">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200">
                  <Coins className="size-3.5" />
                  方案一 · 吃药 + 羽毛最省钱
                </span>
                <span className="text-[11px] font-medium text-[var(--dex-text-muted)]">
                  零战斗耗时
                </span>
              </div>

              {evPlan.direction === 'increase' ? (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/65 p-3">
                      <button
                        type="button"
                        onClick={() => openItem(activeStatMeta.vitaminNameZh)}
                        className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-emerald-700 underline decoration-emerald-400/70 underline-offset-2 hover:text-emerald-900 dark:text-emerald-300"
                      >
                        <ItemIcon itemName={activeStatMeta.vitaminNameZh} category="vitamin" size="xs" />
                        <span>{activeStatMeta.vitaminNameZh}</span>
                      </button>
                      <div className="lg-num mt-1 text-2xl font-extrabold text-[var(--dex-text)]">
                        {evPlan.vitamins}
                        <span className="ml-1 text-xs font-medium text-[var(--dex-text-muted)]">瓶</span>
                      </div>
                      <span className="lg-num text-[11px] text-[var(--dex-text-muted)]">
                        提供 +{evPlan.vitamins * 10} EV
                      </span>
                    </div>

                    <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/65 p-3">
                      <button
                        type="button"
                        onClick={() => openItem(activeStatMeta.featherNameZh)}
                        className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-sky-700 underline decoration-sky-400/70 underline-offset-2 hover:text-sky-900 dark:text-sky-300"
                      >
                        <ItemIcon itemName={activeStatMeta.featherNameZh} category="vitamin" size="xs" />
                        <span>{activeStatMeta.featherNameZh}</span>
                      </button>
                      <div className="lg-num mt-1 text-2xl font-extrabold text-[var(--dex-text)]">
                        {evPlan.feathers}
                        <span className="ml-1 text-xs font-medium text-[var(--dex-text-muted)]">根</span>
                      </div>
                      <span className="lg-num text-[11px] text-[var(--dex-text-muted)]">
                        补齐零头 +{evPlan.feathers} EV
                      </span>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-emerald-300/70 bg-emerald-50/75 px-3.5 py-2.5 dark:border-emerald-500/35 dark:bg-emerald-950/35">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                        总计金币预算
                      </span>
                      <span className="lg-num text-xl font-extrabold text-emerald-800 dark:text-emerald-200">
                        {evPlan.vitaminCost.toLocaleString()}
                        <span className="ml-1 text-xs font-medium">金币</span>
                      </span>
                    </div>
                    {evPlan.savedByFeathers > 0 ? (
                      <p className="mt-1 text-[11px] leading-relaxed text-emerald-900/85 dark:text-emerald-200/85">
                        相比纯喝 {evPlan.vitaminsOnlyCount} 瓶饮料（
                        {evPlan.vitaminsOnlyCost.toLocaleString()} 金币），用 {evPlan.feathers}{' '}
                        根羽毛补零头直接省下{' '}
                        <strong className="lg-num">{evPlan.savedByFeathers.toLocaleString()}</strong>{' '}
                        金币！
                      </p>
                    ) : (
                      <p className="mt-1 text-[11px] text-emerald-900/80 dark:text-emerald-200/80">
                        目标增幅恰好为 10 的整数倍，喝完即精准落点。
                      </p>
                    )}
                  </div>
                </>
              ) : evPlan.direction === 'decrease' ? (
                <div className="flex flex-1 flex-col justify-center rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/40 p-4 text-xs leading-relaxed text-[var(--dex-text-muted)]">
                  当前为<strong className="mx-1 text-[var(--dex-text)]">清洗降低</strong>模式，无需购买营养饮料；若吃树果降过头需要精准回补，请看右侧「洗点回调方案」中的回补羽毛数。
                </div>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/40 p-4 text-center text-xs text-[var(--dex-text-muted)]">
                  <CheckCircle2 className="size-5 text-emerald-500" />
                  <span>当前努力值已与目标一致，无需消耗任何饮料或羽毛。</span>
                </div>
              )}
            </article>

            {/* 方案二：刷怪战斗次数方案 */}
            <article className="flex flex-col gap-3 rounded-3xl border border-sky-300/75 bg-[var(--dex-panel-bg)]/95 p-5 shadow-xs dark:border-sky-500/35">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-bold text-sky-900 dark:bg-sky-500/20 dark:text-sky-200">
                  <Swords className="size-3.5" />
                  方案二 · 实战刷怪战斗次数
                </span>
                <span className="lg-num text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                  单场 +{evPlan.evPerBattle} EV
                </span>
              </div>

              <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/65 p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--dex-text-muted)]">
                    {evPlan.direction === 'decrease'
                      ? '降过头回补需打'
                      : '达到目标共需战斗'}
                  </span>
                  <span className="lg-num text-2xl font-extrabold text-[var(--dex-text)]">
                    {evPlan.battlesNeeded}
                    <span className="ml-1 text-xs font-medium text-[var(--dex-text-muted)]">场</span>
                  </span>
                </div>
                <p className="lg-num mt-1 text-[11px] text-[var(--dex-text-muted)]">
                  公式：({evPlan.battleYield} 基础
                  {evPlan.powerItemBonus > 0 ? ` + ${evPlan.powerItemBonus} 护具` : ''})
                  {evPlan.pokerusMultiplier === 2 ? ' × 2 病毒' : ''} = 单场 +{evPlan.evPerBattle}{' '}
                  EV · 总获 +{evPlan.battlesNeeded * evPlan.evPerBattle} EV
                </p>
              </div>

              {evPlan.direction === 'increase' ? (
                evPlan.battleHitsExactOrCap ? (
                  <div className="flex items-start gap-2 rounded-2xl border border-emerald-300/75 bg-emerald-50/75 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-950/35 dark:text-emerald-200">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
                    <span>
                      {evPlan.remainderEvAfterExactBattles === 0
                        ? `恰好整除精准命中目标 ${evPlan.targetEv} EV，零溢出！`
                        : `目标为封顶 252 EV，第 ${evPlan.battlesNeeded} 场自动截断在 252，不会污染其他维度。`}
                    </span>
                  </div>
                ) : (
                  <div className="flex items-start gap-2 rounded-2xl border border-amber-300/80 bg-amber-50/90 px-3 py-2 text-xs text-amber-950 dark:border-amber-500/45 dark:bg-amber-950/45 dark:text-amber-100">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span className="leading-relaxed">
                      <strong>注意防溢出：</strong>按当前配置连打 {evPlan.battlesNeeded} 场会多出{' '}
                      {evPlan.battlesNeeded * evPlan.evPerBattle - evPlan.delta} 点。建议先打满{' '}
                      <strong>{evPlan.exactBattles} 场</strong>，剩余{' '}
                      <strong>{evPlan.remainderEvAfterExactBattles} 点</strong>改喂
                      <button
                        type="button"
                        onClick={() => openItem(activeStatMeta.featherNameZh)}
                        className="mx-1 cursor-pointer font-bold underline"
                      >
                        {activeStatMeta.featherNameZh}
                      </button>
                      或摘下护具补足。
                    </span>
                  </div>
                )
              ) : evPlan.direction === 'decrease' ? (
                <p className="text-xs leading-relaxed text-[var(--dex-text-muted)]">
                  {evPlan.refillEvAfterBerries > 0
                    ? `洗点后差 ${evPlan.refillEvAfterBerries} 点，优先用 ${evPlan.refillEvAfterBerries} 根羽毛微调，无需开打。`
                    : '洗点后无需额外刷怪。'}
                </p>
              ) : (
                <p className="text-xs text-[var(--dex-text-muted)]">无需额外战斗场次。</p>
              )}

              <button
                type="button"
                onClick={() => {
                  setEvMinYield(planBattleYield)
                  setTab('ev')
                }}
                className="mt-auto inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full border border-sky-300/80 bg-sky-50 px-3.5 py-2 text-xs font-bold text-sky-800 transition-colors hover:border-sky-500 hover:bg-sky-100 dark:border-sky-500/45 dark:bg-sky-950/60 dark:text-sky-200 dark:hover:bg-sky-900/60"
              >
                去查「{activeStatMeta.labelZh} +{planBattleYield}」高产纯刷点
                <ArrowRight className="size-3.5" />
              </button>
            </article>

            {/* 方案三：洗点清零 / 回调方案 */}
            <article className="flex flex-col gap-3 rounded-3xl border border-rose-300/75 bg-[var(--dex-panel-bg)]/95 p-5 shadow-xs dark:border-rose-500/35">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-900 dark:bg-rose-500/20 dark:text-rose-200">
                  <Leaf className="size-3.5" />
                  方案三 · 树果洗点 / 回调
                </span>
                <span className="text-[11px] font-medium text-[var(--dex-text-muted)]">
                  每颗 -10 EV
                </span>
              </div>

              {evPlan.direction === 'decrease' ? (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-2xl border border-rose-300/65 bg-rose-50/75 p-3 dark:border-rose-500/35 dark:bg-rose-950/35">
                      <button
                        type="button"
                        onClick={() => openItem(activeStatMeta.reducingBerryNameZh)}
                        className="inline-flex cursor-pointer items-center gap-1 text-xs font-bold text-rose-800 underline decoration-rose-400/70 underline-offset-2 dark:text-rose-200"
                      >
                        <ItemIcon itemName={activeStatMeta.reducingBerryNameZh} category="berry" size="xs" />
                        <span>{activeStatMeta.reducingBerryNameZh}</span>
                      </button>
                      <div className="lg-num mt-1 text-2xl font-extrabold text-rose-900 dark:text-rose-100">
                        {evPlan.berriesNeeded}
                        <span className="ml-1 text-xs font-medium opacity-75">颗</span>
                      </div>
                      <span className="lg-num text-[11px] text-rose-800/80 dark:text-rose-200/80">
                        吃后落点：{evPlan.evAfterBerries} EV
                      </span>
                    </div>

                    <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/65 p-3">
                      <button
                        type="button"
                        onClick={() => openItem(activeStatMeta.featherNameZh)}
                        className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-sky-700 underline decoration-sky-400/70 underline-offset-2 dark:text-sky-300"
                      >
                        <ItemIcon itemName={activeStatMeta.featherNameZh} category="vitamin" size="xs" />
                        <span>回补{activeStatMeta.featherNameZh}</span>
                      </button>
                      <div className="lg-num mt-1 text-2xl font-extrabold text-[var(--dex-text)]">
                        {evPlan.refillEvAfterBerries}
                        <span className="ml-1 text-xs font-medium text-[var(--dex-text-muted)]">根</span>
                      </div>
                      <span className="text-[11px] text-[var(--dex-text-muted)]">
                        {evPlan.refillEvAfterBerries > 0
                          ? `精准补回至 ${evPlan.targetEv} EV`
                          : '无需回补，正好到位'}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--dex-text-muted)]">
                    喂食 <strong>{evPlan.berriesNeeded}</strong> 颗{' '}
                    <button
                      type="button"
                      onClick={() => openItem(activeStatMeta.reducingBerryNameZh)}
                      className="cursor-pointer font-semibold text-rose-700 underline dark:text-rose-300"
                    >
                      {activeStatMeta.reducingBerryNameZh}
                    </button>{' '}
                    将当前项降至 <strong className="lg-num">{evPlan.evAfterBerries}</strong>
                    {evPlan.refillEvAfterBerries > 0
                      ? `，再喂 ${evPlan.refillEvAfterBerries} 根${activeStatMeta.featherNameZh}精准锁回 ${evPlan.targetEv}。`
                      : '，完美收工。'}
                  </p>
                </>
              ) : (
                <div className="flex flex-1 flex-col justify-between gap-2.5">
                  <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 p-3 text-xs leading-relaxed text-[var(--dex-text-muted)]">
                    <p>
                      当前为增点模式。若需将已分配的{' '}
                      <strong className="lg-num text-[var(--dex-text)]">{planCurrentEv}</strong>{' '}
                      点{activeStatMeta.labelZh}彻底清零，需喂食{' '}
                      <strong className="lg-num text-rose-700 dark:text-rose-300">
                        {Math.ceil(planCurrentEv / 10)} 颗
                      </strong>{' '}
                      <button
                        type="button"
                        onClick={() => openItem(activeStatMeta.reducingBerryNameZh)}
                        className="cursor-pointer font-semibold text-rose-700 underline dark:text-rose-300"
                      >
                        {activeStatMeta.reducingBerryNameZh}
                      </button>
                      （252 满项清零共需 26 颗）。
                    </p>
                  </div>
                  <div className="rounded-2xl border border-amber-300/70 bg-amber-50/70 px-3 py-2 text-[11px] leading-relaxed text-amber-950 dark:border-amber-500/35 dark:bg-amber-950/35 dark:text-amber-200">
                    <strong>全 6 维一键洗空小贴士：</strong>在《朱/紫》DLC 碧之假面游玩「鬼退治庆典」可获取「清新年糕」，1 个即可将全部 6 项努力值同时清零！
                  </div>
                </div>
              )}
            </article>
          </section>
        </div>
      )}

      {/* ==================================================================== */}
      {/* Tab 3：个体值（IV）实数逆推                                          */}
      {/* ==================================================================== */}
      {tab === 'iv' && (
        <div className="flex flex-col gap-4">
          {indexLoading && items.length === 0 ? (
            <section className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-8 text-center">
              <Calculator className="size-8 animate-pulse text-sky-500" />
              <p className="text-sm font-semibold text-[var(--dex-text)]">正在载入全图鉴种族值数据…</p>
            </section>
          ) : indexError && items.length === 0 ? (
            <section className="flex min-h-56 flex-col items-center justify-center gap-3 rounded-3xl border border-rose-300/70 bg-rose-50/75 p-8 text-center dark:border-rose-500/40 dark:bg-rose-950/35">
              <p className="text-sm font-bold text-rose-900 dark:text-rose-100">{indexError}</p>
              <GlassButton icon={<RefreshCw />} onClick={() => void loadIndex(true)}>
                重新加载
              </GlassButton>
            </section>
          ) : (
            <>
              {/* 顶部两栏：左侧选宝可梦/形态，右侧设等级/真 25 性格 */}
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-[420px_minmax(0,1fr)]">
                {/* 宝可梦与形态选择器 */}
                <section
                  aria-label="选择目标宝可梦与形态"
                  className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-4 shadow-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="flex items-center gap-1.5 text-sm font-bold text-[var(--dex-text)]">
                      <Calculator className="size-4 text-sky-500" />
                      目标宝可梦与形态
                    </h2>
                    <Link
                      to={speciesDetailUrl}
                      state={{ backTo, backLabel: '返回培育工作台' }}
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-0.5 text-[11px] font-semibold text-sky-700 hover:border-sky-400 dark:text-sky-300"
                    >
                      查看图鉴
                      <ArrowUpRight className="size-3" />
                    </Link>
                  </div>

                  <PokemonFormSearchBox
                    items={items}
                    placeholder="搜名称 / 编号 / 形态 / 俗称 / 拼音（如 地龙、振翼发）"
                    ariaLabel="搜索待测个体值的宝可梦"
                    onSelect={handleSelectPokemonEntry}
                  />

                  {/* 热门快捷目标 */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {FEATURED_IV_POKEMON_IDS.map((pid) => {
                      const it = items.find((x) => x.id === pid)
                      if (!it) return null
                      const active = selectedPokemonId === pid
                      return (
                        <button
                          key={pid}
                          type="button"
                          onClick={() => {
                            setSelectedPokemonId(pid)
                            setSelectedFormKey('default')
                          }}
                          className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                            active
                              ? 'border-sky-500 bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-sky-400'
                          }`}
                        >
                          {it.nameZh}
                        </button>
                      )
                    })}
                  </div>

                  {/* 当前宝可梦展示卡 */}
                  <div
                    className="rounded-2xl border border-[var(--dex-border)] p-3"
                    style={{
                      backgroundImage: `radial-gradient(circle at 88% 18%, ${speciesAccentHex}24 0%, transparent 64%)`,
                    }}
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex size-18 shrink-0 items-center justify-center rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 p-1">
                        <MediaImage
                          id={speciesMediaId}
                          fallbackId={selectedPokemonId}
                          variant="artwork"
                          alt={speciesDisplayName}
                          className="size-full"
                          eager
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-1.5">
                          <span className="lg-num font-mono text-xs text-[var(--dex-text-muted)]">
                            {speciesDexNumber}
                          </span>
                          <h3 className="truncate text-base font-bold text-[var(--dex-text)]">
                            {speciesDisplayName}
                          </h3>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {speciesTypes.map((t) => (
                            <TypeBadge key={t} type={t} size="sm" />
                          ))}
                          <span className="lg-num rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 px-2 py-0.5 text-[11px] font-semibold text-[var(--dex-text-muted)]">
                            种族和{' '}
                            {EV_STAT_ORDER.reduce((sum, k) => sum + activeBaseStats[k], 0)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {selectedForms.length > 1 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-[var(--dex-border)]/70 pt-2.5">
                        {selectedForms.map((f) => {
                          const active = (activeFormEntry?.formKey ?? 'default') === f.formKey
                          return (
                            <button
                              key={f.formKey}
                              type="button"
                              onClick={() => setSelectedFormKey(f.isDefault ? 'default' : f.formKey)}
                              aria-pressed={active}
                              className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                                active
                                  ? 'border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                                  : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-sky-400'
                              }`}
                            >
                              {f.isDefault ? '默认形态' : f.formName}
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                </section>

                {/* 等级与真 25 性格设置 */}
                <section
                  aria-label="等级与真 25 性格设置"
                  className="flex flex-col justify-between gap-3.5 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-4 shadow-xs"
                >
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {/* 等级调节 */}
                    <div className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/55 p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="iv-level-input"
                          className="text-xs font-bold text-[var(--dex-text)]"
                        >
                          当前等级（1–100）
                        </label>
                        <input
                          id="iv-level-input"
                          type="number"
                          min={1}
                          max={100}
                          value={ivLevel}
                          onChange={(e) =>
                            setIvLevel(clampInteger(Number(e.target.value), 1, 100))
                          }
                          className="lg-num h-8 w-16 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 text-center text-sm font-bold text-[var(--dex-text)] outline-none focus-visible:outline-2 focus-visible:outline-sky-500"
                        />
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {QUICK_LEVEL_PRESETS.map((lv) => (
                          <button
                            key={lv}
                            type="button"
                            onClick={() => setIvLevel(lv)}
                            aria-pressed={ivLevel === lv}
                            className={`lg-num cursor-pointer rounded-full border px-3 py-1 text-xs font-bold transition-colors ${
                              ivLevel === lv
                                ? 'border-sky-500 bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                                : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-sky-400'
                            }`}
                          >
                            Lv.{lv}
                          </button>
                        ))}
                      </div>
                      <p className="text-[11px] leading-relaxed text-[var(--dex-text-muted)]">
                        等级越高逆推越精确：Lv.50 通常锁定在 2 点内，Lv.100 多数维度可精确锁定唯一单点！
                      </p>
                    </div>

                    {/* 真 25 性格选择 + 5×5 矩阵按钮 */}
                    <div className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/55 p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[var(--dex-text)]">
                          性格修正（含薄荷效果）
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            openNatureMatrix({
                              selectedNature: ivNature,
                              onSelectNature: (name) => setIvNature(name),
                            })
                          }
                          className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-violet-300/80 bg-violet-50 px-2.5 py-0.5 text-[11px] font-bold text-violet-900 transition-colors hover:border-violet-500 hover:bg-violet-100 dark:border-violet-500/45 dark:bg-violet-950/60 dark:text-violet-200 dark:hover:bg-violet-900/60"
                        >
                          <Grid3x3 className="size-3" />
                          5×5 性格矩阵
                        </button>
                      </div>

                      <GlassSelect
                        label="选择 25 性格"
                        placeholder="选择性格"
                        options={natureSelectOptions}
                        value={ivNature}
                        onValueChange={(val) => {
                          if (val) setIvNature(val)
                        }}
                        className="w-full [&>*:first-child]:sr-only [&_button]:!h-10 [&_button]:!text-xs"
                      />

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--dex-text-muted)]">
                        <span>{formatNatureEffectLabel(activeNatureObj)}</span>
                        {activeMintObj && (
                          <>
                            <span>·</span>
                            <button
                              type="button"
                              onClick={() => openItem(activeMintObj.nameZh)}
                              className="inline-flex cursor-pointer items-center gap-1 font-semibold text-emerald-700 underline decoration-emerald-400/70 underline-offset-2 dark:text-emerald-300"
                            >
                              <ItemIcon itemName={activeMintObj.nameZh} category="breeding" size="xs" />
                              <span>{activeMintObj.nameZh}</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 高频实战性格快捷胶囊 */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-medium text-[var(--dex-text-muted)]">
                      常用实战性格：
                    </span>
                    {COMMON_NATURE_PRESETS.map((preset) => {
                      const active = ivNature === preset.nameZh
                      return (
                        <button
                          key={preset.nameZh}
                          type="button"
                          onClick={() => setIvNature(preset.nameZh)}
                          aria-pressed={active}
                          className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                            active
                              ? 'border-violet-500 bg-violet-600 text-white dark:bg-violet-500 dark:text-slate-950'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-violet-400'
                          }`}
                        >
                          {preset.nameZh}
                          <span className="ml-1 opacity-75">{preset.shortLabel}</span>
                        </button>
                      )
                    })}
                  </div>

                  {/* 极限特训王冠小贴士 */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--dex-border)]/75 bg-[var(--dex-panel-subtle)]/50 px-3.5 py-2 text-xs text-[var(--dex-text-muted)]">
                    <span className="inline-flex items-center gap-1.5">
                      <Info className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                      没拉满 31V？在极限特训使用王冠即可将任意个体值直接补至满 V 实战效果：
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <ItemPillButton name="银色王冠" roleLabel="单项" tone="sky" onOpenItem={openItem} />
                      <ItemPillButton name="金色王冠" roleLabel="六维" tone="amber" onOpenItem={openItem} />
                    </div>
                  </div>
                </section>
              </div>

              {/* 六维实数逆推主表 */}
              <section
                aria-label="六维个体值逆推表"
                className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-4 shadow-xs sm:p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-bold text-[var(--dex-text)] sm:text-base">
                      六维实测能力值 → 精确合法个体值（IV）区间
                    </h2>
                    <span
                      className={`lg-num rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                        ivInference.evSpreadValid
                          ? 'border-emerald-300/80 bg-emerald-50 text-emerald-800 dark:border-emerald-500/45 dark:bg-emerald-950/60 dark:text-emerald-200'
                          : 'border-rose-400 bg-rose-50 text-rose-800 dark:border-rose-500/60 dark:bg-rose-950/60 dark:text-rose-200'
                      }`}
                    >
                      已填 EV：{ivInference.totalEv} / {MAX_TOTAL_EV}
                      {!ivInference.evSpreadValid && '（超出上限！）'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleFillFixedIv(31)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-emerald-400/80 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-900 transition-colors hover:border-emerald-500 hover:bg-emerald-100 dark:border-emerald-500/50 dark:bg-emerald-950/60 dark:text-emerald-200 dark:hover:bg-emerald-900/60"
                    >
                      <Sparkles className="size-3.5" />
                      填入 31V 满个体参考值
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFillFixedIv(0)}
                      className="cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--dex-text)] transition-colors hover:border-sky-400"
                    >
                      填入 0V 参考值
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setIvEvs({ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 })
                      }
                      className="cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--dex-text-muted)] transition-colors hover:text-[var(--dex-text)]"
                    >
                      EV 全清零
                    </button>
                  </div>
                </div>

                {/* 6 维逆推卡片行 */}
                <div className="flex flex-col gap-2">
                  {EV_STAT_ORDER.map((stat) => {
                    const meta = EV_STAT_META[stat]
                    const r = ivInference.results[stat]
                    const baseVal = activeBaseStats[stat]
                    const isShedinjaHp = stat === 'hp' && baseVal <= 1
                    const mult = r.natureMultiplier

                    const isMaxV = r.valid && r.minIv === 31 && r.maxIv === 31
                    const isZeroV = r.valid && r.minIv === 0 && r.maxIv === 0
                    const isExactSingle = r.valid && r.isExact

                    return (
                      <div
                        key={stat}
                        className={`flex flex-col gap-2 rounded-2xl border p-3 transition-colors ${
                          r.valid
                            ? 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45'
                            : 'border-rose-400/90 bg-rose-50/75 dark:border-rose-500/60 dark:bg-rose-950/35'
                        }`}
                      >
                        <div className="grid grid-cols-1 items-center gap-3 md:grid-cols-[150px_190px_210px_minmax(0,1fr)]">
                          {/* 列 1：维度 + 种族值 + 性格倍率 */}
                          <div className="flex items-center justify-between md:justify-start md:gap-2.5">
                            <div className="flex items-center gap-2">
                              <span
                                aria-hidden
                                className="size-2.5 shrink-0 rounded-full"
                                style={{ backgroundColor: STAT_VISUAL_STYLES[stat].barColor }}
                              />
                              <span className="text-sm font-bold text-[var(--dex-text)]">
                                {meta.labelZh}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="lg-num rounded-md bg-black/[0.05] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--dex-text-muted)] dark:bg-white/[0.08]">
                                种族 {baseVal}
                              </span>
                              {mult > 1 && (
                                <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-500/25 dark:text-rose-200">
                                  1.1× ↑
                                </span>
                              )}
                              {mult < 1 && (
                                <span className="rounded-md bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:bg-sky-500/25 dark:text-sky-200">
                                  0.9× ↓
                                </span>
                              )}
                            </div>
                          </div>

                          {/* 列 2：已投入 EV */}
                          <div className="flex items-center gap-1.5">
                            <label
                              htmlFor={`iv-ev-${stat}`}
                              className="shrink-0 text-xs text-[var(--dex-text-muted)]"
                            >
                              EV
                            </label>
                            <input
                              id={`iv-ev-${stat}`}
                              type="number"
                              min={0}
                              max={MAX_SINGLE_EV}
                              value={ivEvs[stat]}
                              onChange={(e) => {
                                const val = clampInteger(Number(e.target.value), 0, MAX_SINGLE_EV)
                                setIvEvs((prev) => ({ ...prev, [stat]: val }))
                              }}
                              className="lg-num h-9 w-16 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 text-center text-sm font-bold text-[var(--dex-text)] outline-none focus-visible:outline-2 focus-visible:outline-sky-500"
                            />
                            <div className="flex items-center gap-1">
                              {[0, 252].map((evQuick) => (
                                <button
                                  key={evQuick}
                                  type="button"
                                  onClick={() =>
                                    setIvEvs((prev) => ({ ...prev, [stat]: evQuick }))
                                  }
                                  className={`lg-num cursor-pointer rounded-lg border px-1.5 py-1 text-[10px] font-semibold transition-colors ${
                                    ivEvs[stat] === evQuick
                                      ? 'border-sky-500 bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                                  }`}
                                >
                                  {evQuick}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* 列 3：实测能力值 */}
                          <div className="flex items-center gap-2">
                            <label
                              htmlFor={`iv-obs-${stat}`}
                              className="shrink-0 text-xs font-medium text-[var(--dex-text-muted)]"
                            >
                              实数
                            </label>
                            <input
                              id={`iv-obs-${stat}`}
                              type="number"
                              min={1}
                              max={999}
                              value={ivObserved[stat]}
                              onChange={(e) => {
                                const val = clampInteger(Number(e.target.value), 1, 999)
                                setIvObserved((prev) => ({ ...prev, [stat]: val }))
                              }}
                              aria-invalid={!r.valid}
                              className={`lg-num h-9 w-20 rounded-xl border px-2 text-center text-sm font-extrabold outline-none focus-visible:outline-2 ${
                                r.valid
                                  ? 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] focus-visible:outline-sky-500'
                                  : 'border-rose-500 bg-white text-rose-700 focus-visible:outline-rose-500 dark:bg-slate-950 dark:text-rose-300'
                              }`}
                            />
                            <span className="lg-num text-[11px] whitespace-nowrap text-[var(--dex-text-muted)]">
                              范围 {r.possibleStatMin}–{r.possibleStatMax}
                            </span>
                          </div>

                          {/* 列 4：逆推 IV 结果 */}
                          <div className="flex flex-wrap items-center justify-between gap-2 md:justify-end">
                            {!r.valid ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-rose-400 bg-rose-100 px-3 py-1 text-xs font-bold text-rose-800 dark:border-rose-500/60 dark:bg-rose-900/60 dark:text-rose-200">
                                <AlertCircle className="size-3.5" />
                                不可能数值（合法 {r.possibleStatMin}–{r.possibleStatMax}）
                              </span>
                            ) : isShedinjaHp ? (
                              <span className="rounded-full border border-amber-300/80 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900 dark:border-amber-500/45 dark:bg-amber-950/60 dark:text-amber-200">
                                0–31（脱壳忍者 HP 恒为 1）
                              </span>
                            ) : isMaxV ? (
                              <span className="lg-num inline-flex items-center gap-1 rounded-full border border-emerald-400/80 bg-emerald-100 px-3 py-1 text-xs font-extrabold text-emerald-900 dark:border-emerald-500/50 dark:bg-emerald-500/25 dark:text-emerald-200">
                                <Sparkles className="size-3.5" />
                                31（满 V · 最棒）
                              </span>
                            ) : isZeroV ? (
                              <span className="lg-num inline-flex items-center gap-1 rounded-full border border-indigo-400/80 bg-indigo-100 px-3 py-1 text-xs font-extrabold text-indigo-900 dark:border-indigo-500/50 dark:bg-indigo-500/25 dark:text-indigo-200">
                                0（{stat === 'spe' ? '零速' : stat === 'atk' ? '零攻' : '零个体'} · 也许不行）
                              </span>
                            ) : isExactSingle ? (
                              <span className="lg-num rounded-full border border-sky-300/80 bg-sky-50 px-3 py-1 text-xs font-bold text-sky-900 dark:border-sky-500/45 dark:bg-sky-950/60 dark:text-sky-200">
                                精确 {r.judgeLabel}
                              </span>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="lg-num rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 py-1 text-xs font-bold text-[var(--dex-text)]">
                                  IV {r.minIv}–{r.maxIv}
                                </span>
                                <span className="lg-num text-[11px] text-[var(--dex-text-muted)]">
                                  （{r.matchingIvs.length} 种可能
                                  {r.matchingIvs.includes(31) ? ' · 含满 V' : ''}
                                  {r.matchingIvs.includes(0) ? ' · 含 0' : ''}）
                                </span>
                              </div>
                            )}
                          </div>
                        </div>

                        {!r.valid && r.reason && (
                          <p className="text-xs font-medium text-rose-700 dark:text-rose-300">
                            {r.reason}
                          </p>
                        )}
                      </div>
                    )
                  })}
                </div>
              </section>
            </>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* Tab 4：孵蛋步数与遗传速查                                            */}
      {/* ==================================================================== */}
      {tab === 'hatch' && (
        <div className="flex flex-col gap-4">
          {/* 上半区：孵蛋步数计算器 + 招式工坊找蛋亲本联动卡 */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
            {/* 孵蛋步数计算器 */}
            <section
              aria-label="孵蛋步数计算器"
              className="flex flex-col gap-4 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-4 shadow-xs sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--dex-text)] sm:text-base">
                  <Footprints className="size-4 text-orange-500" />
                  全世代孵蛋步数计算器（Gen 2–9）
                </h2>
                <Link
                  to={speciesDetailUrl}
                  state={{ backTo, backLabel: '返回培育工作台' }}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-0.5 text-[11px] font-semibold text-sky-700 hover:border-sky-400 dark:text-sky-300"
                >
                  查看图鉴档案
                  <ArrowUpRight className="size-3" />
                </Link>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
                {/* 左侧：选宝可梦 + 蛋群/性别比/孵化周期 */}
                <div className="flex flex-col gap-3">
                  <PokemonFormSearchBox
                    items={items}
                    placeholder="搜宝可梦自动带入孵化周期（如 烈咬陆鲨、伊布、鲤鱼王）"
                    ariaLabel="搜索待计算孵蛋步数的宝可梦"
                    onSelect={handleSelectPokemonEntry}
                  />

                  <div className="flex items-center gap-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 p-3">
                    <div className="flex size-16 shrink-0 items-center justify-center rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-1">
                      <MediaImage
                        id={selectedPokemonId}
                        variant="artwork"
                        alt={selectedSpecies?.nameZh ?? '烈咬陆鲨'}
                        className="size-full"
                        eager
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-1.5">
                        <span className="lg-num font-mono text-xs text-[var(--dex-text-muted)]">
                          {speciesDexNumber}
                        </span>
                        <h3 className="truncate text-sm font-bold text-[var(--dex-text)]">
                          {selectedSpecies?.nameZh ?? '烈咬陆鲨'}
                        </h3>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
                        <span className="rounded-md bg-amber-100 px-2 py-0.5 font-semibold text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">
                          蛋群：
                          {(selectedEvRecord?.eggGroups ?? selectedSpecies?.eggGroups ?? []).join(
                            ' / ',
                          ) || '未知'}
                        </span>
                        <span className="lg-num rounded-md bg-black/[0.05] px-2 py-0.5 font-semibold text-[var(--dex-text-muted)] dark:bg-white/[0.08]">
                          周期：
                          {selectedEvRecord?.hatchCycles !== null &&
                          selectedEvRecord?.hatchCycles !== undefined
                            ? `${selectedEvRecord.hatchCycles} 周期`
                            : '未知'}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-[11px] text-[var(--dex-text-muted)]">
                        性别比：{selectedEvRecord?.genderRatio || selectedSpecies?.genderRatio || '—'}
                      </p>
                    </div>
                  </div>

                  {/* 未发现蛋群提示 */}
                  {(selectedEvRecord?.eggGroups ?? selectedSpecies?.eggGroups ?? []).some((eg) =>
                    eg.includes('未发现'),
                  ) && (
                    <div className="rounded-2xl border border-amber-300/80 bg-amber-50/85 px-3 py-2 text-xs text-amber-950 dark:border-amber-500/40 dark:bg-amber-950/45 dark:text-amber-200">
                      提示：该宝可梦属于「未发现」蛋群，无法直接产蛋（仅显示其理论孵化周期数据；幼年宝可梦需进化后再培育）。
                    </div>
                  )}

                  {/* 手动试算常用周期 */}
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-[11px] font-medium text-[var(--dex-text-muted)]">
                      常用周期试算：
                    </span>
                    {QUICK_CYCLE_PRESETS.map((c) => {
                      const active = effectiveHatchCycles === c
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setCustomCyclesOverride(c)}
                          className={`lg-num cursor-pointer rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                            active
                              ? 'border-orange-500 bg-orange-600 text-white dark:bg-orange-500 dark:text-slate-950'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-orange-400'
                          }`}
                        >
                          {c} 周期
                        </button>
                      )
                    })}
                    {customCyclesOverride !== null && (
                      <button
                        type="button"
                        onClick={() => setCustomCyclesOverride(null)}
                        className="cursor-pointer text-[11px] font-semibold text-sky-700 hover:underline dark:text-sky-300"
                      >
                        恢复物种原值
                      </button>
                    )}
                  </div>
                </div>

                {/* 右侧：世代切换 + 火焰之躯开关 + 减半步数大卡片 */}
                <div className="flex flex-col gap-3">
                  {/* 世代切换胶囊（Gen 2–9） */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-[var(--dex-text-muted)]">世代：</span>
                    {HATCH_CYCLE_SPECS_BY_GEN.map((spec) => {
                      const active = hatchGen === spec.gen
                      return (
                        <button
                          key={spec.gen}
                          type="button"
                          onClick={() => setHatchGen(spec.gen)}
                          aria-pressed={active}
                          className={`lg-num cursor-pointer rounded-full border px-2.5 py-1 text-xs font-bold transition-colors ${
                            active
                              ? 'border-orange-500 bg-orange-600 text-white dark:bg-orange-500 dark:text-slate-950'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-orange-400'
                          }`}
                        >
                          Gen {spec.gen}
                        </button>
                      )
                    })}
                  </div>

                  {/* 火焰之躯 / 熔岩铠甲 / 蒸汽机开关 */}
                  <div className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/55 p-3">
                    <Switch
                      checked={hatchFlameBody}
                      onChange={setHatchFlameBody}
                      disabled={hatchGen < 3}
                      label="队伍携带提速特性（步数直接减半）"
                      description={
                        hatchGen < 3
                          ? '第 2 世代尚无特性系统，加速特性自第 3 世代绿宝石起生效'
                          : '同行队伍带 1 只即生效，多只不叠加'
                      }
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-[var(--dex-text-muted)]">生效特性：</span>
                      {HATCH_ACCELERATION_ABILITIES.map((ab) => (
                        <button
                          key={ab}
                          type="button"
                          onClick={() => openAbility(ab)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-orange-300/80 bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-900 transition-colors hover:border-orange-500 hover:bg-orange-100 dark:border-orange-500/45 dark:bg-orange-950/60 dark:text-orange-200"
                        >
                          <Flame className="size-3" />
                          {ab}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 核心步数结果展示 */}
                  {hatchResult.canHatch && hatchResult.effectiveSteps !== null && hatchResult.baseSteps !== null ? (
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="rounded-2xl border border-orange-300/80 bg-orange-50/75 p-3.5 dark:border-orange-500/40 dark:bg-orange-950/35">
                        <span className="text-xs font-semibold text-orange-900 dark:text-orange-200">
                          {hatchFlameBody && hatchGen >= 3 ? '提速后实走步数' : '所需孵蛋步数'}
                        </span>
                        <div className="lg-num mt-1 text-2xl font-extrabold text-orange-950 dark:text-orange-100">
                          {hatchResult.effectiveSteps.toLocaleString()}
                          <span className="ml-1 text-xs font-medium opacity-75">步</span>
                        </div>
                        <span className="lg-num text-[11px] text-orange-900/80 dark:text-orange-200/80">
                          有效 {hatchResult.effectiveCycles} 周期 × {hatchResult.stepsPerCycle} 步/周期
                        </span>
                      </div>

                      <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/65 p-3.5">
                        <span className="text-xs font-medium text-[var(--dex-text-muted)]">
                          无加速原步数对比
                        </span>
                        <div className="lg-num mt-1 text-xl font-bold text-[var(--dex-text)]">
                          {hatchResult.baseSteps.toLocaleString()}
                          <span className="ml-1 text-xs font-medium text-[var(--dex-text-muted)]">
                            步
                          </span>
                        </div>
                        <span className="lg-num text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          {hatchResult.stepsSaved > 0
                            ? `节省 ${hatchResult.stepsSaved.toLocaleString()} 步（省约 ${Math.round(
                                (hatchResult.stepsSaved / hatchResult.baseSteps) * 100,
                              )}%）`
                            : '当前未开启特性加速'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-[var(--dex-border)] p-4 text-center text-xs text-[var(--dex-text-muted)]">
                      当前物种无孵化周期记录，可点击左侧「常用周期试算」胶囊体验步数对比。
                    </div>
                  )}

                  <p className="text-[11px] leading-relaxed text-[var(--dex-text-muted)]">
                    <strong className="text-[var(--dex-text)]">{activeHatchSpec.label}：</strong>
                    {activeHatchSpec.note}
                  </p>
                </div>
              </div>

              {/* Gen 2–9 全世代步数横向对照条 */}
              {hatchResult.stepsByGen.length > 0 && (
                <div className="border-t border-[var(--dex-border)]/70 pt-3">
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="font-bold text-[var(--dex-text)]">
                      全世代步数一览（点击任意世代切换）
                    </span>
                    <span className="text-[11px] text-[var(--dex-text-muted)]">
                      第 8/9 世代每周期减至 128 步，相比早期世代效率翻倍
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
                    {hatchResult.stepsByGen.map((row) => {
                      const active = row.gen === hatchGen
                      return (
                        <button
                          key={row.gen}
                          type="button"
                          onClick={() => setHatchGen(row.gen)}
                          className={`flex cursor-pointer flex-col rounded-2xl border px-2.5 py-2 text-left transition-colors ${
                            active
                              ? 'border-orange-500 bg-orange-50 dark:border-orange-400 dark:bg-orange-950/50'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 hover:border-orange-300'
                          }`}
                        >
                          <span className="lg-num text-[10px] font-bold text-[var(--dex-text-muted)]">
                            Gen {row.gen} · {row.stepsPerCycle}步
                          </span>
                          <span className="lg-num mt-0.5 text-sm font-extrabold text-[var(--dex-text)]">
                            {row.effectiveSteps.toLocaleString()}
                          </span>
                          {row.baseSteps !== row.effectiveSteps && (
                            <span className="lg-num text-[10px] text-[var(--dex-text-muted)] line-through">
                              {row.baseSteps.toLocaleString()}
                            </span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* 右侧：招式工坊「找蛋亲本 & 2–3 步跨蛋群遗传链」直达卡 */}
            <aside className="flex flex-col justify-between gap-4 rounded-3xl border border-violet-300/75 bg-gradient-to-br from-violet-50/85 via-[var(--dex-panel-bg)] to-amber-50/65 p-5 shadow-xs dark:border-violet-500/35 dark:from-violet-950/35 dark:via-[var(--dex-panel-bg)] dark:to-amber-950/25">
              <div className="flex flex-col gap-2.5">
                <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-violet-100 px-2.5 py-1 text-xs font-bold text-violet-900 dark:bg-violet-500/25 dark:text-violet-200">
                  <GitBranch className="size-3.5" />
                  蛋招式亲本 & 跨蛋群遗传链
                </span>
                <h3 className="text-base font-bold text-[var(--dex-text)]">
                  查谁能生出目标蛋招式？
                </h3>
                <p className="text-xs leading-relaxed text-[var(--dex-text-muted)]">
                  前往招式工坊「找蛋亲本」面板，一键定位 1 步直系父本，并自动推算第 8 世代及以前的{' '}
                  <strong className="text-[var(--dex-text)]">2–3 步双蛋群桥接遗传链</strong>；第 9 世代则直接提示野餐
                  <button
                    type="button"
                    onClick={() => openItem('模仿香草')}
                    className="mx-1 cursor-pointer font-bold text-emerald-700 underline dark:text-emerald-300"
                  >
                    模仿香草
                  </button>
                  跳过繁琐遗传！
                </p>

                {/* 经典实测多步链一键示范 */}
                <div className="mt-1 flex flex-col gap-1.5 rounded-2xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-bg)]/85 p-3">
                  <span className="text-[11px] font-bold text-[var(--dex-text-muted)]">
                    实测经典跨蛋群链一键体验：
                  </span>
                  <Link
                    to="/moves?tab=combo&mode=egg&target=0004&gen=6&move=%E5%8F%8C%E5%80%8D%E5%A5%89%E8%BF%98"
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 px-2.5 py-1.5 text-xs font-semibold text-[var(--dex-text)] transition-colors hover:border-violet-400 hover:text-violet-800 dark:hover:text-violet-200"
                  >
                    <span>2 步链：Gen 6 小火龙 · 双倍奉还</span>
                    <ArrowUpRight className="size-3.5 shrink-0" />
                  </Link>
                  <Link
                    to="/moves?tab=combo&mode=egg&target=0001&gen=4&move=%E6%B1%A1%E6%B3%A5%E6%94%BB%E5%87%BB"
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 px-2.5 py-1.5 text-xs font-semibold text-[var(--dex-text)] transition-colors hover:border-violet-400 hover:text-violet-800 dark:hover:text-violet-200"
                  >
                    <span>3 步链：Gen 4 妙蛙种子 · 污泥攻击</span>
                    <ArrowUpRight className="size-3.5 shrink-0" />
                  </Link>
                </div>
              </div>

              <GlassButton asChild size="lg" icon={<Egg />} iconPosition="start" className="w-full justify-center">
                <Link to="/moves?tab=combo&mode=egg">前往招式工坊找蛋亲本</Link>
              </GlassButton>
            </aside>
          </div>

          {/* 8 条高颜值官方遗传规则速查卡 */}
          <section aria-label="官方培育与遗传规则速查" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--dex-text)] sm:text-base">
                <ShieldCheck className="size-4 text-emerald-600 dark:text-emerald-400" />
                官方孵蛋与遗传规则速查（{BREEDING_RULES_REFERENCE.length} 条核心避坑指南）
              </h2>
              <span className="text-xs text-[var(--dex-text-muted)]">
                卡片内道具与特性均可直接点击查看百科详情
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {BREEDING_RULES_REFERENCE.map((rule: BreedingRuleItem) => {
                const catStyle = RULE_CATEGORY_STYLE[rule.category]
                const linkedItems = RULE_LINKED_ITEMS[rule.id] ?? []
                const isHatchAccel = rule.id === 'hatch-acceleration'

                return (
                  <article
                    key={rule.id}
                    className={`flex flex-col gap-2.5 rounded-3xl border bg-[var(--dex-panel-bg)]/95 p-4 shadow-xs ${catStyle.borderClass}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${catStyle.badgeClass}`}
                      >
                        {catStyle.label}
                      </span>
                      <span className="lg-num rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--dex-text-muted)]">
                        Gen {rule.sinceGen}+ 生效
                      </span>
                    </div>

                    <div>
                      <h3 className="text-sm font-bold text-[var(--dex-text)] sm:text-[15px]">
                        {rule.title}
                      </h3>
                      <p className="mt-1.5 text-xs leading-relaxed text-[var(--dex-text)]/90">
                        {rule.summary}
                      </p>
                    </div>

                    {rule.pitfallNote && (
                      <div className="flex items-start gap-2 rounded-2xl border border-amber-300/75 bg-amber-50/80 px-3 py-2 text-[11px] leading-relaxed text-amber-950 dark:border-amber-500/35 dark:bg-amber-950/40 dark:text-amber-200">
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                        <span>
                          <strong>避坑：</strong>
                          {rule.pitfallNote}
                        </span>
                      </div>
                    )}

                    {/* 关联可点击道具 / 特性胶囊 */}
                    {(linkedItems.length > 0 || isHatchAccel) && (
                      <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-[var(--dex-border)]/65 pt-2.5">
                        {linkedItems.map((itemName) => (
                          <ItemPillButton
                            key={itemName}
                            name={itemName}
                            onOpenItem={openItem}
                          />
                        ))}
                        {isHatchAccel &&
                          HATCH_ACCELERATION_ABILITIES.map((ab) => (
                            <button
                              key={ab}
                              type="button"
                              onClick={() => openAbility(ab)}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-orange-300/80 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-900 transition-colors hover:border-orange-500 hover:bg-orange-100 dark:border-orange-500/45 dark:bg-orange-950/60 dark:text-orange-200"
                            >
                              <Flame className="size-3" />
                              {ab}
                            </button>
                          ))}
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  )
}

export default BreedingWorkshopPage
