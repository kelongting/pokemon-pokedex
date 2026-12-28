import type { ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Database,
  Eye,
  FolderArchive,
  Gamepad2,
  GitCompareArrows,
  Heart,
  Layers,
  LayoutGrid,
  RefreshCw,
  RotateCcw,
  Rows2,
  ScanSearch,
  Search,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Table2,
  X,
} from 'lucide-react'
import {
  GlassActionButton,
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassTabs,
} from '@/components/liquid-glass'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { toast } from '@/components/liquid-glass/glass-toast'
import { useAbilityDialog } from '@/components/AbilityDetailDialog'
import { AndroidFilterSheet } from '@/components/AndroidFilterSheet'
import { MediaImage } from '@/components/MediaImage'
import { OPEN_MEDIA_DIALOG_EVENT } from '@/components/PokedexFrame'
import { PokeballCatchBadge, type PokeballToastMeta } from '@/components/PokeballCatchBadge'
import { QuickPageScrubber } from '@/components/QuickPageScrubber'
import { TypeBadge } from '@/components/TypeBadge'
import {
  GAME_VERSIONS,
  getGameVersionById,
  getGameVersionPairIds,
  type GameVersionInfo,
  type RegionalDexDataset,
  type VersionExclusivesDataset,
} from '@/data/gameVersions'
import { useTrainerProgress } from '@/hooks/useTrainerProgress'
import { useBackHandler } from '@/lib/backHandler'
import { loadPokemonDetail } from '@/lib/dataLoader'
import { isAndroidApp } from '@/lib/platform'
import {
  getCachedRegionalDexes,
  getCachedVersionExclusives,
  loadRegionalDexes,
  loadVersionExclusives,
  useGameContext,
} from '@/lib/gameContext'
import {
  formatBytes,
  getCacheStats,
  getMediaPackStats,
  getMediaPackVersion,
  subscribeMediaPackVersion,
} from '@/lib/mediaCache'
import {
  buildFormDetailUrl,
  getSpeciesForms,
  matchesAbilityOnForm,
  scoreFormSearchMatch,
  type AbilityMatchScope,
  type PokemonFormEntry,
} from '@/lib/pokemonSearch'
import {
  buildScanCatchFeedback,
  buildScanEncounter,
  SCAN_ENCOUNTER_CRY_VOLUME,
} from '@/lib/scanEncounter'
import { playPokemonCry, setScanningState } from '@/lib/speech'
import { buildCollectionKey, getProgressSnapshot, restoreProgress } from '@/lib/storage'
import {
  ALL_TYPES,
  GENERATIONS,
  getGenLabel,
  getTypeStyle,
  isFormSpecificTag,
  matchesSpecialTagForForm,
  SPECIAL_TAG_OPTIONS,
} from '@/lib/typeColors'
import type {
  CacheStats,
  MediaPackStats,
  PokedexMeta,
  PokemonFormKind,
  PokemonIndexItem,
  PokemonTypeZh,
} from '@/types/pokemon'

interface HomePageProps {
  items: PokemonIndexItem[]
  meta: PokedexMeta | null
  loading: boolean
  error: string | null
  onReload: (force?: boolean) => Promise<void>
}

type ProgressFilter = 'all' | 'favorite' | 'caught' | 'shiny' | 'uncaught'
type ViewMode = 'grid' | 'table'
type SortKey = 'id' | 'total' | 'hp' | 'atk' | 'def' | 'spa' | 'spd' | 'spe'

interface VersionExclusiveBadgeInfo {
  kind: 'own' | 'counterpart'
  label: string
  title: string
}

const HOME_VERSIONS_BY_GEN: ReadonlyArray<{ gen: number; versions: GameVersionInfo[] }> = [
  9, 8, 7, 6, 5, 4, 3, 2, 1,
].map((gen) => ({
  gen,
  versions: GAME_VERSIONS.filter((v) => v.gen === gen),
}))

function normalizeExclusiveFormKey(formKey?: string | null): string {
  if (!formKey) return ''
  const trimmed = formKey.trim()
  return trimmed === 'default' ? '' : trimmed
}

interface HomeDisplayEntry {
  entry: PokemonFormEntry
  totalForms: number
  matchedAbilityName?: string
  matchedAbilityIsHidden?: boolean
  searchScore?: number
}

const PAGE_SIZE = 48
const HOME_VIEW_STATE_STORAGE_KEY = 'pokedex-home-view-state-v1'

interface PersistedHomeViewState {
  keyword?: string
  selectedGen?: number
  selectedTag?: string
  progressFilter?: ProgressFilter
  expandAllForms?: boolean
  sortKey?: SortKey
  sortAsc?: boolean
  page?: number
  viewMode?: ViewMode
  onlyVersionDex?: boolean
  compactCols?: 1 | 2
  scrollY?: number
}

const VALID_PROGRESS_FILTERS: ReadonlySet<string> = new Set([
  'all',
  'favorite',
  'caught',
  'shiny',
  'uncaught',
])
const VALID_SORT_KEYS: ReadonlySet<string> = new Set([
  'id',
  'total',
  'hp',
  'atk',
  'def',
  'spa',
  'spd',
  'spe',
])

function readPersistedHomeState(): PersistedHomeViewState {
  if (typeof window === 'undefined' || !window.sessionStorage) return {}
  try {
    const raw = window.sessionStorage.getItem(HOME_VIEW_STATE_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as PersistedHomeViewState | null
    if (!parsed || typeof parsed !== 'object') return {}
    return {
      keyword: typeof parsed.keyword === 'string' ? parsed.keyword : undefined,
      selectedGen:
        typeof parsed.selectedGen === 'number' &&
        Number.isInteger(parsed.selectedGen) &&
        parsed.selectedGen >= 0 &&
        parsed.selectedGen <= 9
          ? parsed.selectedGen
          : undefined,
      selectedTag: typeof parsed.selectedTag === 'string' ? parsed.selectedTag : undefined,
      progressFilter:
        typeof parsed.progressFilter === 'string' && VALID_PROGRESS_FILTERS.has(parsed.progressFilter)
          ? (parsed.progressFilter as ProgressFilter)
          : undefined,
      expandAllForms:
        typeof parsed.expandAllForms === 'boolean' ? parsed.expandAllForms : undefined,
      sortKey:
        typeof parsed.sortKey === 'string' && VALID_SORT_KEYS.has(parsed.sortKey)
          ? (parsed.sortKey as SortKey)
          : undefined,
      sortAsc: typeof parsed.sortAsc === 'boolean' ? parsed.sortAsc : undefined,
      page:
        typeof parsed.page === 'number' && Number.isInteger(parsed.page) && parsed.page >= 1
          ? parsed.page
          : undefined,
      viewMode:
        parsed.viewMode === 'grid' || parsed.viewMode === 'table' ? parsed.viewMode : undefined,
      onlyVersionDex:
        typeof parsed.onlyVersionDex === 'boolean' ? parsed.onlyVersionDex : undefined,
      compactCols: parsed.compactCols === 1 || parsed.compactCols === 2 ? parsed.compactCols : undefined,
      scrollY:
        typeof parsed.scrollY === 'number' && Number.isFinite(parsed.scrollY) && parsed.scrollY >= 0
          ? parsed.scrollY
          : undefined,
    }
  } catch {
    return {}
  }
}

function writePersistedHomeState(next: PersistedHomeViewState): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return
  try {
    window.sessionStorage.setItem(HOME_VIEW_STATE_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // 忽略隐私模式或配额异常
  }
}

const SORT_LABELS: Record<SortKey, string> = {
  id: '按编号',
  total: '总种族值',
  hp: 'HP',
  atk: '攻击',
  def: '防御',
  spa: '特攻',
  spd: '特防',
  spe: '速度',
}

const ABILITY_SCOPE_OPTIONS: Array<{ value: AbilityMatchScope; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'normal', label: '仅普通特性' },
  { value: 'hidden', label: '仅隐藏特性' },
]

function parseTypeParam(raw: string | null): string {
  if (raw && ALL_TYPES.includes(raw as PokemonTypeZh)) return raw
  return 'all'
}

function parseAbilityScopeParam(raw: string | null): AbilityMatchScope {
  if (raw === 'normal' || raw === 'hidden') return raw
  return 'all'
}

function getFormKindBadge(kind: PokemonFormKind): { label: string; className: string } | null {
  switch (kind) {
    case 'mega':
      return {
        label: 'Mega',
        className:
          'border-fuchsia-300/80 bg-fuchsia-50 text-fuchsia-800 dark:border-fuchsia-600/60 dark:bg-fuchsia-950/65 dark:text-fuchsia-200',
      }
    case 'gmax':
      return {
        label: '超极巨',
        className:
          'border-rose-300/80 bg-rose-50 text-rose-800 dark:border-rose-600/60 dark:bg-rose-950/65 dark:text-rose-200',
      }
    case 'primal':
      return {
        label: '原始回归',
        className:
          'border-amber-400/80 bg-amber-50 text-amber-900 dark:border-amber-600/60 dark:bg-amber-950/65 dark:text-amber-200',
      }
    case 'regional':
      return {
        label: '地区形态',
        className:
          'border-indigo-300/80 bg-indigo-50 text-indigo-800 dark:border-indigo-600/60 dark:bg-indigo-950/65 dark:text-indigo-200',
      }
    case 'form':
      return {
        label: '形态变化',
        className:
          'border-sky-300/80 bg-sky-50 text-sky-800 dark:border-sky-600/60 dark:bg-sky-950/65 dark:text-sky-200',
      }
    default:
      return null
  }
}

function sameTypeSet(a: PokemonTypeZh[], b: PokemonTypeZh[]): boolean {
  if (a.length !== b.length) return false
  const sortedA = [...a].sort()
  const sortedB = [...b].sort()
  return sortedA.every((t, i) => t === sortedB[i])
}

function sameAbilityConfig(
  a: { normal: string[]; hidden: string[] },
  b: { normal: string[]; hidden: string[] },
): boolean {
  if (a.normal.length !== b.normal.length || a.hidden.length !== b.hidden.length) return false
  const an = [...a.normal].sort()
  const bn = [...b.normal].sort()
  const ah = [...a.hidden].sort()
  const bh = [...b.hidden].sort()
  return an.every((v, i) => v === bn[i]) && ah.every((v, i) => v === bh[i])
}

function TableActionTipButton({
  label,
  ariaLabel,
  activeClassName,
  align = 'center',
  onClick,
  children,
}: {
  label: string
  ariaLabel: string
  activeClassName: string
  align?: 'center' | 'right'
  onClick: () => void
  children: ReactNode
}) {
  const android = isAndroidApp()
  const [tapTipVisible, setTapTipVisible] = useState(false)
  const tipTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (tipTimerRef.current !== null) {
        window.clearTimeout(tipTimerRef.current)
      }
    }
  }, [])

  const handleClick = () => {
    onClick()
    if (android) {
      setTapTipVisible(true)
      if (tipTimerRef.current !== null) window.clearTimeout(tipTimerRef.current)
      tipTimerRef.current = window.setTimeout(() => {
        setTapTipVisible(false)
        tipTimerRef.current = null
      }, 1100)
    }
  }

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={handleClick}
      className={`group/tip relative inline-flex cursor-pointer items-center justify-center rounded-full hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:hover:bg-white/5 ${
        android ? 'min-h-12 min-w-12 p-2.5' : 'p-1.5'
      } ${activeClassName}`}
    >
      {children}
      <span
        role="tooltip"
        className={`pointer-events-none absolute bottom-full z-30 mb-1.5 whitespace-nowrap rounded-lg bg-stone-900/95 px-2 py-1 text-[11px] font-medium leading-none text-white shadow-md transition-all duration-100 dark:bg-slate-100/95 dark:text-slate-900 ${
          tapTipVisible
            ? 'translate-y-0 opacity-100 delay-0'
            : 'translate-y-1 opacity-0 delay-0 group-hover/tip:translate-y-0 group-hover/tip:opacity-100 group-hover/tip:delay-[80ms] group-focus-visible/tip:translate-y-0 group-focus-visible/tip:opacity-100 group-focus-visible/tip:delay-0'
        } ${align === 'right' ? 'right-0' : 'left-1/2 -translate-x-1/2'}`}
      >
        {label}
      </span>
    </button>
  )
}

export function HomePage({ items, meta, loading, error, onReload }: HomePageProps) {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { openAbility } = useAbilityDialog()
  const { selectedVersionId, versionInfo, setSelectedGameVersion } = useGameContext()
  const {
    favorites,
    seen,
    caught,
    shinyCaught,
    compareIds,
    favoriteSet,
    seenSet,
    caughtSet,
    shinyCaughtSet,
    compareEntrySet,
    toggleFavorite,
    toggleSeen,
    toggleCaught,
    toggleCompare,
    markSeen,
  } = useTrainerProgress()

  const isAndroid = isAndroidApp()
  const initialSavedRef = useRef<PersistedHomeViewState | null>(null)
  if (initialSavedRef.current === null) {
    initialSavedRef.current = readPersistedHomeState()
  }
  const initialSaved = initialSavedRef.current

  const [selectedGen, setSelectedGen] = useState<number>(() => initialSaved.selectedGen ?? 0)
  const [onlyVersionDex, setOnlyVersionDex] = useState<boolean>(
    () => initialSaved.onlyVersionDex ?? true,
  )
  const [regionalDexes, setRegionalDexes] = useState<RegionalDexDataset | null>(() =>
    getCachedRegionalDexes(),
  )
  const [versionExclusives, setVersionExclusives] = useState<VersionExclusivesDataset | null>(() =>
    getCachedVersionExclusives(),
  )
  const [versionDataLoading, setVersionDataLoading] = useState<boolean>(false)
  const [selectedType, setSelectedType] = useState<string>(() => parseTypeParam(searchParams.get('type')))
  const [selectedType2, setSelectedType2] = useState<string>(() => {
    const t1 = parseTypeParam(searchParams.get('type'))
    const t2 = parseTypeParam(searchParams.get('type2'))
    return t2 !== 'all' && t2 !== t1 ? t2 : 'all'
  })
  const [selectedTag, setSelectedTag] = useState<string>(() => initialSaved.selectedTag ?? 'all')
  const [abilityFilter, setAbilityFilter] = useState<string>(() => searchParams.get('ability') ?? '')
  const [abilityScope, setAbilityScope] = useState<AbilityMatchScope>(() =>
    parseAbilityScopeParam(searchParams.get('abilityScope')),
  )
  const [keyword, setKeyword] = useState<string>(() => initialSaved.keyword ?? '')
  const [progressFilter, setProgressFilter] = useState<ProgressFilter>(
    () => initialSaved.progressFilter ?? 'all',
  )
  const [expandAllForms, setExpandAllForms] = useState<boolean>(
    () => initialSaved.expandAllForms ?? false,
  )
  const [viewMode, setViewMode] = useState<ViewMode>(() => initialSaved.viewMode ?? 'grid')
  const [compactCols, setCompactCols] = useState<1 | 2>(() => initialSaved.compactCols ?? 2)
  const [sortKey, setSortKey] = useState<SortKey>(() => initialSaved.sortKey ?? 'id')
  const [sortAsc, setSortAsc] = useState<boolean>(() => initialSaved.sortAsc ?? true)
  const [page, setPage] = useState<number>(() => initialSaved.page ?? 1)
  const [scrubPreviewPage, setScrubPreviewPage] = useState<number | null>(null)
  const [pagePickerOpen, setPagePickerOpen] = useState(false)
  const [androidFilterOpen, setAndroidFilterOpen] = useState(false)
  const [androidPageSheetOpen, setAndroidPageSheetOpen] = useState(false)
  const [androidScanning, setAndroidScanning] = useState(false)
  const [activeBstKey, setActiveBstKey] = useState<string | null>(null)
  const pagePickerRef = useRef<HTMLElement>(null)
  const prevVersionIdRef = useRef<string | null>(selectedVersionId)
  const persistedScrollRef = useRef<number>(initialSaved.scrollY ?? 0)
  const restoredScrollDoneRef = useRef<boolean>(false)
  const persistedStateRef = useRef<PersistedHomeViewState>(initialSaved)
  const lastSearchStrRef = useRef<string>(searchParams.toString())
  const setSearchParamsRef = useRef(setSearchParams)
  setSearchParamsRef.current = setSearchParams
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null)
  const [packStats, setPackStats] = useState<MediaPackStats | null>(null)
  const [scanResetKey, setScanResetKey] = useState(0)
  const mediaPackVersion = useSyncExternalStore(
    subscribeMediaPackVersion,
    getMediaPackVersion,
    () => 0,
  )

  useBackHandler(
    pagePickerOpen,
    () => {
      setPagePickerOpen(false)
      return true
    },
    { priority: 10, id: 'home-page-picker' },
  )

  useBackHandler(
    activeBstKey !== null,
    () => {
      setActiveBstKey(null)
      return true
    },
    { priority: 5, id: 'home-bst-tooltip' },
  )

  // 点按外部关闭已展开的种族值六维气泡
  useEffect(() => {
    if (activeBstKey === null) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('[data-bst-trigger="true"]')) return
      setActiveBstKey(null)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [activeBstKey])

  // 持久化首页筛选条件、排序、页码与视图模式至 sessionStorage，返回首页自动还原
  useEffect(() => {
    const nextState: PersistedHomeViewState = {
      keyword,
      selectedGen,
      selectedTag,
      progressFilter,
      expandAllForms,
      sortKey,
      sortAsc,
      page,
      viewMode,
      onlyVersionDex,
      compactCols,
      scrollY: persistedScrollRef.current,
    }
    persistedStateRef.current = nextState
    writePersistedHomeState(nextState)
  }, [
    keyword,
    selectedGen,
    selectedTag,
    progressFilter,
    expandAllForms,
    sortKey,
    sortAsc,
    page,
    viewMode,
    onlyVersionDex,
    compactCols,
  ])

  // 节流记录滚动位置并在离开首页时落盘
  useEffect(() => {
    let rafId = 0
    const saveScroll = () => {
      rafId = 0
      const y = Math.max(0, Math.round(window.scrollY))
      persistedScrollRef.current = y
      writePersistedHomeState({
        ...persistedStateRef.current,
        scrollY: y,
      })
    }
    const onScroll = () => {
      if (rafId !== 0) return
      rafId = window.requestAnimationFrame(saveScroll)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (rafId !== 0) window.cancelAnimationFrame(rafId)
      const finalY = Math.max(0, Math.round(window.scrollY))
      persistedScrollRef.current = finalY
      writePersistedHomeState({
        ...persistedStateRef.current,
        scrollY: finalY,
      })
    }
  }, [])

  // 数据就绪后一次性恢复上次离开首页时的滚动位置
  useEffect(() => {
    if (restoredScrollDoneRef.current || items.length === 0) return
    restoredScrollDoneRef.current = true
    const targetY = initialSavedRef.current?.scrollY ?? 0
    if (targetY <= 0) return
    let raf2 = 0
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        window.scrollTo({ top: targetY, behavior: 'auto' })
      })
    })
    return () => {
      window.cancelAnimationFrame(raf1)
      if (raf2) window.cancelAnimationFrame(raf2)
    }
  }, [items.length])

  // 响应外部导航变更 URL（例如顶栏搜索选属性、特性弹窗点“在大厅筛选此特性”、浏览器前进/后退）
  useEffect(() => {
    const currentStr = searchParams.toString()
    if (currentStr === lastSearchStrRef.current) return
    lastSearchStrRef.current = currentStr

    const nextType = parseTypeParam(searchParams.get('type'))
    const rawType2 = parseTypeParam(searchParams.get('type2'))
    const nextType2 = rawType2 !== 'all' && rawType2 !== nextType ? rawType2 : 'all'
    const nextAbility = searchParams.get('ability') ?? ''
    const nextScope = parseAbilityScopeParam(searchParams.get('abilityScope'))

    setSelectedType(nextType)
    setSelectedType2(nextType2)
    setAbilityFilter(nextAbility)
    setAbilityScope(nextScope)
    setPage(1)
  }, [searchParams])

  // 页内筛选条件变化时双向同步 URL Query，杜绝旧参数残留；
  // 通过 ref 持有最新 setSearchParams，避免外部导航变更 URL 触发同一 Commit 内旧 state 反写竞态
  useEffect(() => {
    const next = new URLSearchParams()
    if (selectedType !== 'all') next.set('type', selectedType)
    if (selectedType2 !== 'all' && selectedType2 !== selectedType) next.set('type2', selectedType2)
    const trimmedAbility = abilityFilter.trim()
    if (trimmedAbility) next.set('ability', trimmedAbility)
    if (abilityScope !== 'all') next.set('abilityScope', abilityScope)

    const nextStr = next.toString()
    if (nextStr !== lastSearchStrRef.current) {
      lastSearchStrRef.current = nextStr
      setSearchParamsRef.current(next, { replace: true })
    }
  }, [selectedType, selectedType2, abilityFilter, abilityScope])

  useEffect(() => {
    let cancelled = false
    void Promise.all([getCacheStats(), getMediaPackStats()]).then(([cStats, pStats]) => {
      if (cancelled) return
      setCacheStats(cStats)
      setPackStats(pStats)
    })
    return () => {
      cancelled = true
    }
  }, [mediaPackVersion])

  useEffect(() => {
    if (!pagePickerOpen) return
    const handlePointerDown = (e: PointerEvent) => {
      if (pagePickerRef.current && !pagePickerRef.current.contains(e.target as Node)) {
        setPagePickerOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPagePickerOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [pagePickerOpen])

  // 仅选定游玩版本时按需懒加载地区图鉴与双版本限定数据，未选版本时零首屏负担
  useEffect(() => {
    const versionChanged = prevVersionIdRef.current !== selectedVersionId
    prevVersionIdRef.current = selectedVersionId
    if (!selectedVersionId) {
      setVersionDataLoading(false)
      return
    }
    if (versionChanged) {
      setPage(1)
    }
    if (regionalDexes && versionExclusives) {
      setVersionDataLoading(false)
      return
    }
    let cancelled = false
    setVersionDataLoading(true)
    void Promise.all([
      regionalDexes ? Promise.resolve(regionalDexes) : loadRegionalDexes(),
      versionExclusives ? Promise.resolve(versionExclusives) : loadVersionExclusives(),
    ])
      .then(([dexData, exclData]) => {
        if (cancelled) return
        setRegionalDexes(dexData)
        setVersionExclusives(exclData)
      })
      .catch(() => {
        // 离线文件异常时静默降级为浏览全部
      })
      .finally(() => {
        if (!cancelled) setVersionDataLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedVersionId, regionalDexes, versionExclusives])

  const versionDexSummary = useMemo(() => {
    if (!versionInfo || !regionalDexes) {
      return { dexNames: [] as string[], pokemonIds: new Set<number>() }
    }
    const dexById = new Map(regionalDexes.dexes.map((d) => [d.id, d]))
    const dexNames: string[] = []
    const pokemonIds = new Set<number>()
    for (const dexId of versionInfo.dexIds) {
      const dex = dexById.get(dexId)
      if (!dex) continue
      dexNames.push(dex.name.replace(/图鉴$/, ''))
      for (const entry of dex.entries) {
        pokemonIds.add(entry.pokemonId)
      }
    }
    return { dexNames, pokemonIds }
  }, [versionInfo, regionalDexes])

  const versionExclusiveBadgeMap = useMemo(() => {
    const map = new Map<string, VersionExclusiveBadgeInfo>()
    if (!versionInfo || !versionExclusives) return map

    const pairIds = getGameVersionPairIds(versionInfo)
    if (pairIds.length === 0) return map
    const pairById = new Map(versionExclusives.pairs.map((p) => [p.id, p]))

    // 第一轮：优先标记本版独占
    for (const pairId of pairIds) {
      const pair = pairById.get(pairId)
      if (!pair) continue
      const ownList = pair.exclusivesByVersion[versionInfo.id] ?? []
      for (const entry of ownList) {
        const key = `${entry.pokemonId}:${normalizeExclusiveFormKey(entry.formKey)}`
        if (!map.has(key)) {
          map.set(key, {
            kind: 'own',
            label: `${versionInfo.shortName}独占`,
            title: entry.note
              ? `《${versionInfo.name}》本版独占（${entry.note}）`
              : `《${versionInfo.name}》本版独占可获取`,
          })
        }
      }
    }

    // 第二轮：标记对方版本限定（仅当本版独占集合未覆盖同一键）
    const counterpartAcc = new Map<
      string,
      { names: string[]; notes: string[] }
    >()
    for (const pairId of pairIds) {
      const pair = pairById.get(pairId)
      if (!pair) continue
      for (const verOpt of pair.versions) {
        if (verOpt.id === versionInfo.id) continue
        const verShort = getGameVersionById(verOpt.id)?.shortName ?? verOpt.name
        const list = pair.exclusivesByVersion[verOpt.id] ?? []
        for (const entry of list) {
          const key = `${entry.pokemonId}:${normalizeExclusiveFormKey(entry.formKey)}`
          if (map.has(key)) continue
          const cur = counterpartAcc.get(key) ?? { names: [], notes: [] }
          if (!cur.names.includes(verShort)) cur.names.push(verShort)
          if (entry.note && !cur.notes.includes(entry.note)) cur.notes.push(entry.note)
          counterpartAcc.set(key, cur)
        }
      }
    }

    for (const [key, info] of counterpartAcc.entries()) {
      const shortNames =
        info.names.length <= 2 ? info.names.join('/') : `${info.names.slice(0, 2).join('/')}等`
      const fullNames = info.names.map((n) => `《${n}》`).join(' / ')
      map.set(key, {
        kind: 'counterpart',
        label: `${shortNames}限定·需交换`,
        title:
          info.notes.length > 0
            ? `${fullNames}限定，需跨版本交换（${info.notes[0]}）`
            : `${fullNames}限定，需跨版本交换获取`,
      })
    }

    return map
  }, [versionInfo, versionExclusives])

  const shinySpeciesIdSet = useMemo(() => {
    const ids = new Set<number>()
    for (const key of shinyCaught) {
      const colonIdx = key.indexOf(':')
      const idNum = Number.parseInt(colonIdx >= 0 ? key.slice(0, colonIdx) : key, 10)
      if (Number.isInteger(idNum) && idNum > 0) ids.add(idNum)
    }
    return ids
  }, [shinyCaught])

  const totalFormsCount = useMemo(
    () => items.reduce((sum, p) => sum + getSpeciesForms(p).length, 0),
    [items],
  )

  const filteredEntries = useMemo<HomeDisplayEntry[]>(() => {
    const requiredTypes: PokemonTypeZh[] = []
    if (selectedType !== 'all') requiredTypes.push(selectedType as PokemonTypeZh)
    if (selectedType2 !== 'all' && selectedType2 !== selectedType) {
      requiredTypes.push(selectedType2 as PokemonTypeZh)
    }
    const abQuery = abilityFilter.trim()
    const kwQuery = keyword.trim()
    const formTagActive = isFormSpecificTag(selectedTag)
    const filterByVersionDex =
      Boolean(versionInfo) && onlyVersionDex && versionDexSummary.pokemonIds.size > 0
    const hasFormCriterion =
      requiredTypes.length > 0 ||
      formTagActive ||
      abQuery.length > 0 ||
      abilityScope !== 'all' ||
      kwQuery.length > 0 ||
      progressFilter === 'shiny'

    const list: HomeDisplayEntry[] = []

    for (const p of items) {
      // 游玩版本地区图鉴过滤（仅在选定游玩版本且开启「仅看本版地区图鉴」时生效）
      if (filterByVersionDex && !versionDexSummary.pokemonIds.has(p.id)) continue
      // 物种级筛选
      if (selectedGen > 0 && p.generation !== selectedGen) continue
      if (progressFilter === 'favorite' && !favoriteSet.has(p.id)) continue
      if (progressFilter === 'caught' && !caughtSet.has(p.id)) continue
      if (progressFilter === 'shiny' && !shinySpeciesIdSet.has(p.id)) continue
      if (progressFilter === 'uncaught' && caughtSet.has(p.id)) continue
      if (selectedTag !== 'all' && !formTagActive) {
        if (!matchesSpecialTagForForm(p.tags ?? [], 'default', selectedTag)) continue
      }

      const forms = getSpeciesForms(p)
      const totalForms = forms.length

      // 未开启全展开且没有任何形态相关条件：保持 1,025 只默认图鉴
      if (!expandAllForms && !hasFormCriterion) {
        list.push({
          entry: forms[0],
          totalForms,
        })
        continue
      }

      // 逐形态计算匹配结果
      interface CandidateMatch {
        entry: PokemonFormEntry
        matchedAbilityName?: string
        matchedAbilityIsHidden?: boolean
        searchScore?: number
        matchedByFormName: boolean
      }
      const matched: CandidateMatch[] = []

      for (const form of forms) {
        if (
          progressFilter === 'shiny' &&
          !shinyCaughtSet.has(buildCollectionKey(form.id, form.formKey))
        ) {
          continue
        }
        if (requiredTypes.length > 0 && !requiredTypes.every((t) => form.types.includes(t))) {
          continue
        }
        if (formTagActive && !matchesSpecialTagForForm(p.tags ?? [], form.formKind, selectedTag)) {
          continue
        }

        let matchedAbilityName: string | undefined
        let matchedAbilityIsHidden: boolean | undefined
        if (abQuery) {
          const abHit = matchesAbilityOnForm(form.abilities, abQuery, abilityScope)
          if (!abHit.matched) continue
          matchedAbilityName = abHit.matchedName
          matchedAbilityIsHidden = abHit.isHidden
        } else if (abilityScope === 'hidden') {
          if (form.abilities.hidden.length === 0) continue
        } else if (abilityScope === 'normal') {
          if (form.abilities.normal.length === 0) continue
        }

        let searchScore: number | undefined
        let matchedByFormName = false
        if (kwQuery) {
          const scoreDetail = scoreFormSearchMatch(form, kwQuery)
          if (!Number.isFinite(scoreDetail.score)) continue
          searchScore = scoreDetail.score
          matchedByFormName = scoreDetail.matchedByFormName
        }

        matched.push({
          entry: form,
          matchedAbilityName,
          matchedAbilityIsHidden,
          searchScore,
          matchedByFormName,
        })
      }

      if (matched.length === 0) continue

      // 开启“展开全部形态”：所有命中形态直接展开
      if (expandAllForms) {
        for (const m of matched) {
          list.push({
            entry: m.entry,
            totalForms,
            matchedAbilityName: m.matchedAbilityName,
            matchedAbilityIsHidden: m.matchedAbilityIsHidden,
            searchScore: m.searchScore,
          })
        }
        continue
      }

      // 智能形态聚焦 / 展开模式：
      // 1) 关键词明确命中了特定非默认形态名（如“超级喷火龙 X”、“阿罗拉六尾”）-> 仅展示命中的具体形态
      const specificFormNameHits = matched.filter((m) => !m.entry.isDefault && m.matchedByFormName)
      if (specificFormNameHits.length > 0) {
        for (const m of specificFormNameHits) {
          list.push({
            entry: m.entry,
            totalForms,
            matchedAbilityName: m.matchedAbilityName,
            matchedAbilityIsHidden: m.matchedAbilityIsHidden,
            searchScore: m.searchScore,
          })
        }
        continue
      }

      const defaultHit = matched.find((m) => m.entry.isDefault)
      const nonDefaultHits = matched.filter((m) => !m.entry.isDefault)

      // 2) 仅非默认形态命中（如筛“硬爪”-> 超级喷火龙X，筛“火+龙”-> 超级喷火龙X，筛“超级进化”-> X/Y喷）
      if (!defaultHit) {
        for (const m of nonDefaultHits) {
          list.push({
            entry: m.entry,
            totalForms,
            matchedAbilityName: m.matchedAbilityName,
            matchedAbilityIsHidden: m.matchedAbilityIsHidden,
            searchScore: m.searchScore,
          })
        }
        continue
      }

      // 3) 默认形态与非默认形态同时命中：先放入默认形态，再按“实质差异”决定是否同步展开非默认形态，避免纯外观/同属性重复刷屏
      list.push({
        entry: defaultHit.entry,
        totalForms,
        matchedAbilityName: defaultHit.matchedAbilityName,
        matchedAbilityIsHidden: defaultHit.matchedAbilityIsHidden,
        searchScore: defaultHit.searchScore,
      })

      for (const m of nonDefaultHits) {
        const distinctTypes = !sameTypeSet(m.entry.types, defaultHit.entry.types)
        const distinctAbilities = !sameAbilityConfig(m.entry.abilities, defaultHit.entry.abilities)
        const shouldExpand =
          formTagActive ||
          progressFilter === 'shiny' ||
          (requiredTypes.length > 0 && distinctTypes) ||
          ((abQuery.length > 0 || abilityScope !== 'all') && (distinctAbilities || distinctTypes))
        if (shouldExpand) {
          list.push({
            entry: m.entry,
            totalForms,
            matchedAbilityName: m.matchedAbilityName,
            matchedAbilityIsHidden: m.matchedAbilityIsHidden,
            searchScore: m.searchScore,
          })
        }
      }
    }

    const sorted = [...list].sort((a, b) => {
      // 默认编号排序且有关键词输入时，优先展示精准/高相关命中项
      if (sortKey === 'id' && kwQuery && sortAsc) {
        const sa = a.searchScore ?? Number.POSITIVE_INFINITY
        const sb = b.searchScore ?? Number.POSITIVE_INFINITY
        if (sa !== sb) return sa - sb
      }
      const av = sortKey === 'id' ? a.entry.id : a.entry.baseStats?.[sortKey] ?? 0
      const bv = sortKey === 'id' ? b.entry.id : b.entry.baseStats?.[sortKey] ?? 0
      if (av !== bv) return sortAsc ? av - bv : bv - av
      if (a.entry.id !== b.entry.id) return a.entry.id - b.entry.id
      if (a.entry.isDefault !== b.entry.isDefault) return a.entry.isDefault ? -1 : 1
      return a.entry.formKey.localeCompare(b.entry.formKey)
    })

    return sorted
  }, [
    items,
    selectedGen,
    selectedType,
    selectedType2,
    selectedTag,
    abilityFilter,
    abilityScope,
    keyword,
    progressFilter,
    expandAllForms,
    favoriteSet,
    caughtSet,
    shinySpeciesIdSet,
    shinyCaughtSet,
    versionInfo,
    onlyVersionDex,
    versionDexSummary,
    sortKey,
    sortAsc,
  ])

  const totalCount = items.length || meta?.total || 1025
  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const displayPage = Math.min(totalPages, Math.max(1, scrubPreviewPage ?? safePage))
  const pageEntries = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE
    return filteredEntries.slice(start, start + PAGE_SIZE)
  }, [filteredEntries, safePage])

  const getPageRangeLabel = useCallback(
    (targetPage: number): string => {
      const start = (targetPage - 1) * PAGE_SIZE
      const end = Math.min(filteredEntries.length, start + PAGE_SIZE)
      if (start < 0 || start >= end) return ''
      const hasKeywordRank = sortKey === 'id' && keyword.trim().length > 0 && sortAsc
      if (sortKey === 'id' && !hasKeywordRank) {
        const first = filteredEntries[start].entry
        const last = filteredEntries[end - 1].entry
        if (first.id === last.id) return first.dexNumber
        return `${first.dexNumber}–${last.paddedId}`
      }
      let minEntry = filteredEntries[start].entry
      let maxEntry = minEntry
      for (let i = start + 1; i < end; i++) {
        const cur = filteredEntries[i].entry
        if (cur.id < minEntry.id) minEntry = cur
        if (cur.id > maxEntry.id) maxEntry = cur
      }
      if (minEntry.id === maxEntry.id) return minEntry.dexNumber
      return `${minEntry.dexNumber}–${maxEntry.paddedId}`
    },
    [filteredEntries, sortKey, sortAsc, keyword],
  )

  const hasNonDefaultShown = useMemo(
    () => filteredEntries.some((item) => !item.entry.isDefault),
    [filteredEntries],
  )

  const caughtPct =
    totalCount > 0 ? Math.min(100, Math.round((caught.length / totalCount) * 1000) / 10) : 0
  const hasActiveFilter =
    selectedGen > 0 ||
    selectedType !== 'all' ||
    selectedType2 !== 'all' ||
    selectedTag !== 'all' ||
    abilityFilter !== '' ||
    abilityScope !== 'all' ||
    keyword !== '' ||
    progressFilter !== 'all' ||
    expandAllForms ||
    sortKey !== 'id' ||
    !sortAsc

  const resetAllFilters = () => {
    setSelectedGen(0)
    setSelectedType('all')
    setSelectedType2('all')
    setSelectedTag('all')
    setAbilityFilter('')
    setAbilityScope('all')
    setKeyword('')
    setProgressFilter('all')
    setExpandAllForms(false)
    setSortKey('id')
    setSortAsc(true)
    setPage(1)
    setScrubPreviewPage(null)
  }

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev)
    } else {
      setSortKey(key)
      setSortAsc(key === 'id')
    }
    setPage(1)
  }

  const handlePrimaryTypeChange = (val: string | null) => {
    const next = val ?? 'all'
    if (next === 'all' && selectedType2 !== 'all') {
      // 清空主属性时，将副属性顺位提为主属性，避免留空副属性
      setSelectedType(selectedType2)
      setSelectedType2('all')
    } else {
      setSelectedType(next)
      if (next === selectedType2) setSelectedType2('all')
    }
    setPage(1)
  }

  const handleSecondaryTypeChange = (val: string | null) => {
    const next = val ?? 'all'
    if (selectedType === 'all' && next !== 'all') {
      setSelectedType(next)
      setSelectedType2('all')
    } else if (next === selectedType) {
      setSelectedType2('all')
    } else {
      setSelectedType2(next)
    }
    setPage(1)
  }

  const handleRandomScan = async () => {
    const pool =
      filteredEntries.length > 0
        ? filteredEntries.map((item) => item.entry)
        : items.map((p) => getSpeciesForms(p)[0])
    if (pool.length === 0) {
      throw new Error('图鉴索引尚未加载完成')
    }
    setScanningState(true)
    try {
      const target = pool[Math.floor(Math.random() * pool.length)]
      await loadPokemonDetail(target.paddedId)
      const prevSnap = getProgressSnapshot()
      const wasSeen = prevSnap.seen.includes(target.id)
      const wasCaught = prevSnap.caught.includes(target.id)
      markSeen(target.id)
      const encounter = buildScanEncounter(target, { wasSeen, wasCaught })
      void playPokemonCry(target.id, target.slug, 'latest', {
        trigger: 'auto',
        volume: SCAN_ENCOUNTER_CRY_VOLUME,
      }).catch((err: unknown) => {
        // WebView 自动播放限制（NotAllowedError）或跳转中断（AbortError）时安全静默降级
        if (err instanceof Error && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
          return
        }
      })
      const showEncounterToast =
        encounter.tone === 'warning'
          ? toast.warning
          : encounter.tone === 'info'
            ? toast.info
            : toast.success
      let encounterToastId = ''
      let catching = false
      let dismissed = false
      let catchTimer: number | null = null

      encounterToastId = showEncounterToast(encounter.title, {
        description: encounter.description,
        duration: encounter.duration,
        onDismiss: () => {
          dismissed = true
          if (catchTimer !== null) {
            window.clearTimeout(catchTimer)
            catchTimer = null
          }
        },
        action: encounter.canQuickCatch
          ? {
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <PokeballCatchBadge phase="idle" size={16} />
                  <span>{encounter.catchActionLabel}</span>
                </span>
              ),
              dismiss: false,
              onAction: () => {
                if (catching) return
                const currentSnap = getProgressSnapshot()
                if (currentSnap.caught.includes(target.id)) {
                  toast.update(encounterToastId, {
                    type: 'info',
                    title: `「${target.displayName}」已经在收服图鉴里啦`,
                    description: '这只宝可梦已盖上收服印章，无需重复收服。',
                    duration: 3600,
                    data: { kind: 'pokeball-catch', phase: 'caught' } satisfies PokeballToastMeta,
                    action: undefined,
                  })
                  return
                }
                catching = true
                toast.update(encounterToastId, {
                  type: 'info',
                  title: `正在收服「${target.displayName}」…`,
                  description: '精灵球晃动起来…… 1、2、3！',
                  duration: Infinity,
                  data: { kind: 'pokeball-catch', phase: 'shaking' } satisfies PokeballToastMeta,
                  action: {
                    label: (
                      <span className="inline-flex items-center gap-1.5">
                        <PokeballCatchBadge phase="shaking" size={16} />
                        <span>摇晃中…</span>
                      </span>
                    ),
                    dismiss: false,
                    onAction: () => {},
                  },
                })
                const prefersReduced =
                  typeof window !== 'undefined' &&
                  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
                const shakeMs = prefersReduced ? 260 : 1480
                catchTimer = window.setTimeout(() => {
                  catchTimer = null
                  if (dismissed) return
                  if (!getProgressSnapshot().caught.includes(target.id)) {
                    toggleCaught(target.id)
                  }
                  const caughtMsg = buildScanCatchFeedback(target.displayName, encounter.tier)
                  toast.update(encounterToastId, {
                    type: 'success',
                    title: caughtMsg.title,
                    description: caughtMsg.description,
                    duration: 5500,
                    data: { kind: 'pokeball-catch', phase: 'caught' } satisfies PokeballToastMeta,
                    action: {
                      label: '撤销',
                      onAction: () => restoreProgress(currentSnap),
                    },
                  })
                }, shakeMs)
              },
            }
          : undefined,
      })
      setTimeout(() => {
        navigate(buildFormDetailUrl(target.paddedId, target.formKey))
      }, 260)
    } finally {
      setTimeout(() => {
        setScanningState(false)
        setScanResetKey((n) => n + 1)
      }, 650)
    }
  }

  const handleCompareToggle = (entry: PokemonFormEntry) => {
    const res = toggleCompare(entry.id, entry.formKey)
    if (res.added) {
      toast.info(
        res.replacedId ? `已替换对比槽：${entry.displayName}` : `已加入对比：${entry.displayName}`,
        {
          description: `当前对比槽 ${res.compareIds.length}/2 只。`,
          action:
            res.compareIds.length === 2
              ? { label: '去对比', onAction: () => navigate('/compare') }
              : undefined,
        },
      )
    } else {
      toast(`已从对比移出：${entry.displayName}`)
    }
  }

  const typeOptions = useMemo(
    () => [
      { value: 'all', label: '全部属性' },
      ...ALL_TYPES.map((t) => ({ value: t, label: `${t}属性` })),
    ],
    [],
  )

  const secondaryTypeOptions = useMemo(
    () => [
      { value: 'all', label: '第二属性' },
      ...ALL_TYPES.filter((t) => t !== selectedType).map((t) => ({ value: t, label: `+ ${t}` })),
    ],
    [selectedType],
  )

  const tagOptions = useMemo(
    () => SPECIAL_TAG_OPTIONS.map((t) => ({ value: t.value, label: t.label })),
    [],
  )

  const sortOptions = useMemo(
    () =>
      (Object.entries(SORT_LABELS) as Array<[SortKey, string]>).map(([value, label]) => ({
        value,
        label,
      })),
    [],
  )

  const handleAndroidRandomScan = async () => {
    if (androidScanning) return
    setAndroidScanning(true)
    try {
      await handleRandomScan()
    } catch (err) {
      toast.error('随机扫描失败', {
        description: err instanceof Error ? err.message : '离线数据尚未就绪',
      })
    } finally {
      setAndroidScanning(false)
    }
  }

  const androidActiveChips = useMemo(() => {
    if (!isAndroid) return [] as Array<{ key: string; label: string; onClear: () => void }>
    const chips: Array<{ key: string; label: string; onClear: () => void }> = []
    if (versionInfo) {
      chips.push({
        key: 'version',
        label: `《${versionInfo.shortName}》·${onlyVersionDex ? '本版' : '全图'}`,
        onClear: () => {
          setSelectedGameVersion(null)
          setPage(1)
        },
      })
    }
    if (selectedGen > 0) {
      const genInfo = GENERATIONS.find((g) => g.gen === selectedGen)
      chips.push({
        key: 'gen',
        label: genInfo ? `${genInfo.shortLabel}·${genInfo.region}` : `第${selectedGen}世代`,
        onClear: () => {
          setSelectedGen(0)
          setPage(1)
        },
      })
    }
    if (selectedType !== 'all') {
      chips.push({
        key: 'type1',
        label: `${selectedType}属性`,
        onClear: () => handlePrimaryTypeChange('all'),
      })
    }
    if (selectedType2 !== 'all') {
      chips.push({
        key: 'type2',
        label: `+${selectedType2}`,
        onClear: () => handleSecondaryTypeChange('all'),
      })
    }
    if (selectedTag !== 'all') {
      const tagLabel = SPECIAL_TAG_OPTIONS.find((t) => t.value === selectedTag)?.label ?? selectedTag
      chips.push({
        key: 'tag',
        label: tagLabel,
        onClear: () => {
          setSelectedTag('all')
          setPage(1)
        },
      })
    }
    if (progressFilter !== 'all') {
      const progressLabels: Record<ProgressFilter, string> = {
        all: '全部',
        favorite: '收藏',
        caught: '已收服',
        shiny: '异色',
        uncaught: '未收服',
      }
      chips.push({
        key: 'progress',
        label: progressLabels[progressFilter],
        onClear: () => {
          setProgressFilter('all')
          setPage(1)
        },
      })
    }
    if (abilityFilter.trim()) {
      chips.push({
        key: 'ability',
        label: `特性:${abilityFilter.trim()}`,
        onClear: () => {
          setAbilityFilter('')
          setPage(1)
        },
      })
    }
    if (abilityScope !== 'all') {
      chips.push({
        key: 'abilityScope',
        label: abilityScope === 'hidden' ? '仅隐藏特性' : '仅普通特性',
        onClear: () => {
          setAbilityScope('all')
          setPage(1)
        },
      })
    }
    if (expandAllForms) {
      chips.push({
        key: 'forms',
        label: '展开全部形态',
        onClear: () => {
          setExpandAllForms(false)
          setPage(1)
        },
      })
    }
    if (sortKey !== 'id' || !sortAsc) {
      chips.push({
        key: 'sort',
        label: `${SORT_LABELS[sortKey]}${sortAsc ? '↑' : '↓'}`,
        onClear: () => {
          setSortKey('id')
          setSortAsc(true)
          setPage(1)
        },
      })
    }
    if (viewMode === 'table') {
      chips.push({
        key: 'view',
        label: '表格视图',
        onClear: () => setViewMode('grid'),
      })
    }
    return chips
  }, [
    isAndroid,
    versionInfo,
    onlyVersionDex,
    selectedGen,
    selectedType,
    selectedType2,
    selectedTag,
    progressFilter,
    abilityFilter,
    abilityScope,
    expandAllForms,
    sortKey,
    sortAsc,
    viewMode,
    setSelectedGameVersion,
  ])

  const androidFilterBadgeCount = androidActiveChips.length

  const resetAndroidFilters = () => {
    resetAllFilters()
    setViewMode('grid')
    if (selectedVersionId) {
      setSelectedGameVersion(null)
    }
  }

  return (
    <div className={`flex flex-col ${isAndroid ? 'gap-2' : 'gap-4'}`}>
      {isAndroid ? (
        <>
          {/* 安卓专属首屏 1：极简单行状态微条（~28px） */}
          <section
            aria-label="收集进度摘要"
            className="flex min-h-7 items-center justify-between gap-2 px-0.5 text-xs"
          >
            <div className="lg-num flex min-w-0 items-center gap-1.5 truncate text-[11.5px] font-medium text-[var(--dex-text-muted)]">
              <span>
                全国 <strong className="font-bold text-[var(--dex-text)]">{totalCount.toLocaleString('zh-CN')}</strong>
              </span>
              <span aria-hidden>·</span>
              <span>
                已收 <strong className="font-bold text-emerald-700 dark:text-emerald-400">{caught.length}</strong>
              </span>
              <span aria-hidden>·</span>
              <span>
                遇见 <strong className="font-bold text-sky-700 dark:text-sky-400">{seen.length}</strong>
              </span>
              {shinyCaught.length > 0 && (
                <>
                  <span aria-hidden>·</span>
                  <span>
                    异色 <strong className="font-bold text-amber-600 dark:text-amber-300">{shinyCaught.length}</strong>
                  </span>
                </>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {compareIds.length > 0 && (
                <Link
                  to="/compare"
                  className="inline-flex h-7 items-center gap-1 rounded-full border border-amber-400/70 bg-amber-50/90 px-2 text-[11px] font-bold whitespace-nowrap text-amber-900 dark:border-amber-500/50 dark:bg-amber-950/60 dark:text-amber-200"
                >
                  <GitCompareArrows className="size-3" />
                  <span>{compareIds.length}/2</span>
                </Link>
              )}
              <button
                type="button"
                disabled={androidScanning}
                onClick={() => void handleAndroidRandomScan()}
                aria-label="随机扫描一只宝可梦"
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-[var(--dex-accent)] px-2.5 text-[11px] font-bold whitespace-nowrap text-[var(--dex-accent-contrast)] shadow-xs transition active:scale-95 disabled:opacity-60"
              >
                <ScanSearch className={`size-3.5 ${androidScanning ? 'animate-spin' : ''}`} />
                <span>{androidScanning ? '扫描中' : '扫一只'}</span>
              </button>
            </div>
          </section>

          {/* 安卓专属首屏 2：吸顶单行核心控制栏（~52px） */}
          <div className="dex-android-sticky-bar -mx-2.5 border-b border-[var(--dex-border)]/70 bg-[var(--dex-screen-bg)]/96 px-2.5 py-1.5">
            <div className="flex items-center gap-1.5">
              <div className="relative flex min-w-0 flex-1 items-center">
                <Search className="pointer-events-none absolute left-3 size-4 text-[var(--dex-text-muted)]" />
                <input
                  type="search"
                  aria-label="在当前列表快速过滤"
                  value={keyword}
                  onChange={(e) => {
                    setKeyword(e.target.value)
                    setPage(1)
                  }}
                  placeholder="在列表中筛选宝可梦（名称 / 形态 / 编号）"
                  className="h-11 w-full min-w-0 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] pr-9 pl-9 text-sm text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
                />
                {keyword && (
                  <button
                    type="button"
                    onClick={() => {
                      setKeyword('')
                      setPage(1)
                    }}
                    aria-label="清空关键词"
                    className="absolute right-0 flex size-11 cursor-pointer items-center justify-center rounded-2xl text-[var(--dex-text-muted)] active:text-[var(--dex-text)]"
                  >
                    <X className="size-4" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setAndroidFilterOpen(true)}
                aria-label={
                  androidFilterBadgeCount > 0
                    ? `打开筛选与排序抽屉，已激活 ${androidFilterBadgeCount} 项条件`
                    : '打开筛选与排序抽屉'
                }
                className={`inline-flex h-11 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-2xl border px-3 text-xs font-bold whitespace-nowrap transition active:scale-95 ${
                  androidFilterBadgeCount > 0
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                }`}
              >
                <SlidersHorizontal className="size-3.5 shrink-0" />
                <span>筛选</span>
                {androidFilterBadgeCount > 0 && (
                  <span className="lg-num inline-flex min-w-4 items-center justify-center rounded-full bg-white/22 px-1 text-[11px] leading-4 font-extrabold">
                    {androidFilterBadgeCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (viewMode === 'table') {
                    setViewMode('grid')
                  } else {
                    setCompactCols((prev) => (prev === 2 ? 1 : 2))
                  }
                }}
                aria-label={
                  viewMode === 'table'
                    ? '切回画廊视图'
                    : compactCols === 2
                      ? '当前双列画廊，点击切换单列大卡'
                      : '当前单列大卡，点击切换双列画廊'
                }
                className="inline-flex h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 text-xs font-semibold whitespace-nowrap text-[var(--dex-text)] transition active:scale-95"
              >
                {viewMode === 'table' ? (
                  <LayoutGrid className="size-4" />
                ) : compactCols === 2 ? (
                  <LayoutGrid className="size-4" />
                ) : (
                  <Rows2 className="size-4" />
                )}
                <span>{viewMode === 'table' ? '画廊' : compactCols === 2 ? '双列' : '单列'}</span>
              </button>
            </div>
          </div>

          {/* 安卓专属首屏 3：已选条件单行横滑胶囊（仅存在条件时显示） */}
          {androidActiveChips.length > 0 && (
            <div
              aria-label="已选筛选条件"
              className="android-no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto py-0.5"
            >
              {androidActiveChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={chip.onClear}
                  className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] pr-2 pl-2.5 text-[11px] font-semibold whitespace-nowrap text-[var(--dex-accent-text)] active:scale-95"
                >
                  <span>{chip.label}</span>
                  <X className="size-3 opacity-80" />
                </button>
              ))}
              {abilityFilter.trim() && (
                <button
                  type="button"
                  onClick={() => openAbility(abilityFilter.trim())}
                  className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-sky-400/70 bg-sky-50 px-2.5 text-[11px] font-semibold whitespace-nowrap text-sky-800 dark:border-sky-600/60 dark:bg-sky-950/60 dark:text-sky-200"
                >
                  <span>特性百科 →</span>
                </button>
              )}
              <button
                type="button"
                onClick={resetAndroidFilters}
                className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 text-[11px] font-semibold whitespace-nowrap text-[var(--dex-text-muted)] active:text-[var(--dex-text)]"
              >
                <RotateCcw className="size-3" />
                <span>清空</span>
              </button>
            </div>
          )}

          {/* 安卓专属首屏 4：列表顶部极简 1 行匹配统计 + 紧凑翻页 */}
          <div className="flex min-h-7 items-center justify-between gap-2 px-0.5 text-[11.5px] text-[var(--dex-text-muted)]">
            <div className="lg-num flex min-w-0 items-center gap-1.5 truncate">
              <span>
                共{' '}
                <strong className="font-bold text-[var(--dex-text)]">
                  {filteredEntries.length.toLocaleString('zh-CN')}
                </strong>{' '}
                {expandAllForms || hasNonDefaultShown ? '个形态' : '只'}
              </span>
              {totalPages > 1 && (
                <>
                  <span aria-hidden>·</span>
                  <span>
                    第 <strong className="font-bold text-[var(--dex-text)]">{safePage}</strong>/{totalPages} 页
                  </span>
                </>
              )}
              {versionInfo && versionDataLoading && <span>· 载入版本中…</span>}
            </div>

            {totalPages > 1 && (
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  aria-label="上一页"
                  onClick={() => {
                    setPage((p) => Math.max(1, p - 1))
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  }}
                  className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] disabled:opacity-40"
                >
                  <ChevronLeft className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setAndroidPageSheetOpen(true)}
                  aria-label={`选择跳转页数，当前第 ${safePage} 页`}
                  className="lg-num inline-flex h-7 cursor-pointer items-center gap-0.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 text-[11px] font-semibold whitespace-nowrap text-[var(--dex-text)]"
                >
                  <span>跳页</span>
                  <ChevronDown className="size-3 opacity-70" />
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  aria-label="下一页"
                  onClick={() => {
                    setPage((p) => Math.min(totalPages, p + 1))
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  }}
                  className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] disabled:opacity-40"
                >
                  <ChevronRight className="size-3.5" />
                </button>
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          {/* 收集进度总览条 + 全屏唯一 GlassActionButton */}
          <section
            aria-label="收集进度总览"
            className="relative flex flex-col gap-4 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
          >
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <div className="flex items-baseline gap-1.5">
              <span className="text-xs font-medium text-[var(--dex-text-muted)]">全国图鉴</span>
              <span className="lg-num text-xl font-bold text-[var(--dex-text)]">{totalCount}</span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <Eye className="size-3.5 self-center text-sky-600 dark:text-sky-400" />
              <span className="text-xs font-medium text-[var(--dex-text-muted)]">已遇见</span>
              <span className="lg-num text-lg font-bold text-sky-700 dark:text-sky-300">
                {seen.length}
              </span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <CircleCheck className="size-3.5 self-center text-emerald-600 dark:text-emerald-400" />
              <span className="text-xs font-medium text-[var(--dex-text-muted)]">已收服</span>
              <span className="lg-num text-lg font-bold text-emerald-700 dark:text-emerald-300">
                {caught.length}
              </span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <Heart className="size-3.5 self-center text-rose-600 dark:text-rose-400" />
              <span className="text-xs font-medium text-[var(--dex-text-muted)]">收藏</span>
              <span className="lg-num text-lg font-bold text-rose-700 dark:text-rose-300">
                {favorites.length}
              </span>
            </div>
            {shinyCaught.length > 0 && (
              <div className="flex items-baseline gap-1.5">
                <Sparkles className="size-3.5 self-center text-amber-500 dark:text-amber-300" />
                <span className="text-xs font-medium text-[var(--dex-text-muted)]">异色</span>
                <span className="lg-num text-lg font-bold text-amber-600 dark:text-amber-300">
                  {shinyCaught.length}
                </span>
              </div>
            )}
            <div className="flex items-baseline gap-1.5 text-xs text-[var(--dex-text-muted)]">
              <Database className="size-3.5 self-center opacity-70" />
              <span>已缓存</span>
              <span className="lg-num font-semibold text-[var(--dex-text)]">
                {cacheStats ? `${cacheStats.fileCount} · ${formatBytes(cacheStats.totalBytes)}` : '按需加载'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div
              className="h-2.5 flex-1 overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.08]"
              role="progressbar"
              aria-label="收服进度"
              aria-valuenow={caught.length}
              aria-valuemin={0}
              aria-valuemax={totalCount}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-red-500 via-amber-400 to-emerald-500"
                style={{ width: `${caughtPct}%` }}
              />
            </div>
            <span className="lg-num shrink-0 text-xs font-semibold text-[var(--dex-text-muted)]">
              {caughtPct}% 收服
            </span>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <GlassButton
            size="lg"
            icon={<FolderArchive />}
            iconPosition="start"
            onClick={() => window.dispatchEvent(new CustomEvent(OPEN_MEDIA_DIALOG_EVENT))}
          >
            {packStats?.hasPack ? `离线图包 ${packStats.fileCount} 张` : '离线图包 · 一键导入'}
          </GlassButton>
          <GlassActionButton
            resetKey={scanResetKey}
            size="lg"
            material="tinted"
            className="bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]"
            icon={<ScanSearch />}
            pendingLabel="扫描中…"
            successLabel="已锁定"
            errorLabel="重试扫描"
            resetAfter={1600}
            onAction={handleRandomScan}
            onActionError={(err) =>
              toast.error('随机扫描失败', {
                description: err instanceof Error ? err.message : '离线数据尚未就绪',
              })
            }
          >
            随机扫描一只
          </GlassActionButton>
        </div>
      </section>

      {/* 多维筛选面板（普通布局面板，不裁切下拉菜单） */}
      <section
        aria-label="图鉴筛选"
        className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4"
      >
        {/* 游玩版本联动 + 世代切换条 */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* 轻巧游玩版本选择器（与全局 useGameContext 双向同步） */}
          <div
            className={`inline-flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-2.5 text-xs transition-colors ${
              versionInfo
                ? 'border-sky-400/70 bg-sky-50/90 text-sky-950 dark:border-sky-500/60 dark:bg-sky-950/60 dark:text-sky-100'
                : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
            }`}
          >
            <Gamepad2
              aria-hidden
              className="size-3.5 shrink-0"
              style={versionInfo ? { color: versionInfo.accentColor } : undefined}
            />
            <label htmlFor="home-game-version-select" className="sr-only">
              游玩版本
            </label>
            <div className="relative inline-flex items-center">
              <select
                id="home-game-version-select"
                aria-label="选择当前游玩版本"
                value={selectedVersionId ?? ''}
                onChange={(e) => {
                  const next = e.target.value || null
                  setSelectedGameVersion(next)
                  setPage(1)
                }}
                className="h-6 max-w-[168px] cursor-pointer appearance-none bg-transparent pr-5 pl-0.5 text-xs font-semibold text-current outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
              >
                <option value="" className="bg-white text-neutral-900 dark:bg-slate-900 dark:text-white">
                  游玩版本：全部（不限）
                </option>
                {HOME_VERSIONS_BY_GEN.map(({ gen, versions }) => (
                  <optgroup
                    key={gen}
                    label={getGenLabel(gen)}
                    className="bg-white text-neutral-900 dark:bg-slate-900 dark:text-white"
                  >
                    {versions.map((ver) => (
                      <option
                        key={ver.id}
                        value={ver.id}
                        className="bg-white text-neutral-900 dark:bg-slate-900 dark:text-white"
                      >
                        {ver.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <ChevronDown
                aria-hidden
                className="pointer-events-none absolute right-0.5 size-3 opacity-70"
              />
            </div>
            {versionInfo && (
              <button
                type="button"
                aria-label="退出当前游玩版本"
                title="清空游玩版本"
                onClick={() => {
                  setSelectedGameVersion(null)
                  setPage(1)
                }}
                className={`inline-flex cursor-pointer items-center justify-center rounded-full text-current opacity-75 hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/15 ${
                  isAndroid ? '-my-2 -mr-1 min-h-12 min-w-12' : 'size-5'
                }`}
              >
                <X className={isAndroid ? 'size-4' : 'size-3'} />
              </button>
            )}
          </div>

          <span
            aria-hidden
            className="mx-0.5 hidden h-4 w-px bg-[var(--dex-border)] sm:inline-block"
          />

          <button
            type="button"
            onClick={() => {
              setSelectedGen(0)
              setPage(1)
            }}
            className={`cursor-pointer rounded-full border font-medium ${
              isAndroid ? 'inline-flex min-h-12 items-center px-3.5 text-xs' : 'px-3 py-1 text-xs'
            } ${
              selectedGen === 0
                ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-red-400'
            }`}
          >
            全部世代
          </button>
          {GENERATIONS.map((g) => {
            const active = selectedGen === g.gen
            return (
              <button
                key={g.gen}
                type="button"
                onClick={() => {
                  setSelectedGen(g.gen)
                  setPage(1)
                }}
                className={`cursor-pointer rounded-full border font-medium ${
                  isAndroid ? 'inline-flex min-h-12 items-center px-3.5 text-xs' : 'px-3 py-1 text-xs'
                } ${
                  active
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-red-400'
                }`}
              >
                {g.shortLabel} · {g.region}
              </button>
            )
          })}
        </div>

        {/* 主玻璃筛选行：含双属性 GlassSelect，整行统一 48px (size="lg") */}
        <div className="flex flex-wrap items-center gap-2">
          <GlassSelect
            label="主属性筛选"
            placeholder="全部属性"
            options={typeOptions}
            value={selectedType}
            onValueChange={handlePrimaryTypeChange}
            className="w-[144px]! max-w-full [&>*:first-child]:sr-only"
          />

          <GlassSelect
            label="第二属性筛选"
            placeholder="第二属性"
            options={secondaryTypeOptions}
            value={selectedType2}
            onValueChange={handleSecondaryTypeChange}
            className="w-[136px]! max-w-full [&>*:first-child]:sr-only"
          />

          <GlassSelect
            label="特殊分类筛选"
            placeholder="全部分类"
            options={tagOptions}
            value={selectedTag}
            onValueChange={(val) => {
              setSelectedTag(val ?? 'all')
              setPage(1)
            }}
            className="w-[160px]! max-w-full [&>*:first-child]:sr-only"
          />

          <input
            type="search"
            aria-label="在当前列表快速过滤"
            value={keyword}
            onChange={(e) => {
              setKeyword(e.target.value)
              setPage(1)
            }}
            placeholder="搜名称 / 形态（如 超级喷火龙 X）/ 特性 / 编号"
            className="h-12 min-w-[200px] flex-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-4 text-sm text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
          />

          <GlassTabs
            aria-label="收集状态筛选"
            size="lg"
            value={progressFilter}
            onValueChange={(val) => {
              setProgressFilter(val as ProgressFilter)
              setPage(1)
            }}
            className="max-w-full !gap-0.5 sm:!gap-1 [&_[role=radio]]:!px-2 [&_[role=radio]]:!text-xs sm:[&_[role=radio]]:!px-3.5 sm:[&_[role=radio]]:!text-sm"
            options={[
              { value: 'all', label: '全部' },
              { value: 'favorite', label: '收藏' },
              { value: 'caught', label: '已收服' },
              {
                value: 'shiny',
                'aria-label': '异色已收服',
                label: (
                  <>
                    <span className="sm:hidden">异色</span>
                    <span className="hidden sm:inline">异色已收服</span>
                  </>
                ),
              },
              { value: 'uncaught', label: '未收服' },
            ]}
          />

          <GlassTabs
            aria-label="视图模式"
            size="lg"
            value={viewMode}
            onValueChange={(val) => setViewMode(val as ViewMode)}
            options={[
              { value: 'grid', label: '画廊', icon: <LayoutGrid /> },
              { value: 'table', label: '表格', icon: <Table2 /> },
            ]}
          />

          {isAndroid && viewMode === 'grid' && (
            <button
              type="button"
              onClick={() => setCompactCols((prev) => (prev === 2 ? 1 : 2))}
              aria-label={compactCols === 2 ? '当前双列画廊，点击切换单列大卡' : '当前单列大卡，点击切换双列画廊'}
              className="inline-flex min-h-12 min-w-12 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3.5 text-xs font-semibold text-[var(--dex-text)] active:scale-95 sm:hidden"
            >
              <LayoutGrid className="size-3.5" />
              <span>{compactCols === 2 ? '双列' : '单列'}</span>
            </button>
          )}

          {hasActiveFilter && (
            <GlassButton
              size="lg"
              icon={<RotateCcw />}
              iconPosition="start"
              onClick={resetAllFilters}
            >
              重置
            </GlassButton>
          )}
        </div>

        {/* 次级工具行：特性精准筛选（含普通/隐藏三态） + 展开全部形态开关 + 画廊/表格通用排序 */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--dex-border)]/70 pt-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* 特性名筛选输入 + 普通/隐藏三态 */}
            <div className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-1.5 pl-3 text-xs">
              <Sparkles className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
              <input
                type="text"
                aria-label="按特性名筛选"
                value={abilityFilter}
                onChange={(e) => {
                  setAbilityFilter(e.target.value)
                  setPage(1)
                }}
                placeholder="按特性筛选"
                className={`bg-transparent p-0 text-xs text-[var(--dex-text)] outline-none transition-[width] duration-150 placeholder:text-[var(--dex-text-muted)] focus:w-28 ${
                  abilityFilter ? 'w-28' : 'w-[72px]'
                }`}
              />
              {abilityFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setAbilityFilter('')
                    setPage(1)
                  }}
                  aria-label="清除特性名"
                  className={`inline-flex cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] hover:bg-black/10 hover:text-[var(--dex-text)] dark:hover:bg-white/10 ${
                    isAndroid ? '-my-2 min-h-12 min-w-12' : 'size-5'
                  }`}
                >
                  <X className={isAndroid ? 'size-4' : 'size-3'} />
                </button>
              )}
              <div
                role="group"
                aria-label="特性类型范围"
                className="inline-flex items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-0.5"
              >
                {ABILITY_SCOPE_OPTIONS.map((opt) => {
                  const active = abilityScope === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setAbilityScope(opt.value)
                        setPage(1)
                      }}
                      className={`cursor-pointer rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        active
                          ? opt.value === 'hidden'
                            ? 'bg-amber-500 text-white dark:bg-amber-500 dark:text-slate-950'
                            : 'bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                          : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 手动展开全部形态开关 */}
            <button
              type="button"
              aria-pressed={expandAllForms}
              onClick={() => {
                setExpandAllForms((prev) => !prev)
                setPage(1)
              }}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
                isAndroid ? 'min-h-12' : 'h-9'
              } ${
                expandAllForms
                  ? 'border-indigo-500 bg-indigo-600 text-white dark:border-indigo-400 dark:bg-indigo-500 dark:text-slate-950'
                  : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-indigo-400'
              }`}
            >
              <Layers className="size-3.5" />
              <span>展开全部形态</span>
              {totalFormsCount > totalCount && (
                <span className="lg-num opacity-80">({totalFormsCount.toLocaleString('zh-CN')})</span>
              )}
            </button>
          </div>

          {/* 排序控件（画廊与表格共用，按当前卡片独立种族值排序） */}
          <div className="flex flex-wrap items-center gap-1.5">
            <label htmlFor="home-sort-select" className="text-xs text-[var(--dex-text-muted)]">
              排序
            </label>
            <div className="relative inline-flex items-center">
              <select
                id="home-sort-select"
                value={sortKey}
                onChange={(e) => {
                  const nextKey = e.target.value as SortKey
                  setSortKey(nextKey)
                  setSortAsc(nextKey === 'id')
                  setPage(1)
                }}
                className="h-9 cursor-pointer appearance-none rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-8 pl-3.5 text-xs font-medium text-[var(--dex-text)] outline-none transition-colors hover:border-red-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
              >
                {sortOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                aria-hidden
                className="pointer-events-none absolute right-2.5 size-3.5 text-[var(--dex-text-muted)]"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setSortAsc((prev) => !prev)
                setPage(1)
              }}
              aria-label={sortAsc ? '当前升序，点击切换降序' : '当前降序，点击切换升序'}
              title={sortAsc ? '升序' : '降序'}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 text-xs font-medium text-[var(--dex-text)] hover:border-red-400 ${
                isAndroid ? 'min-h-12 min-w-12 justify-center' : 'h-9'
              }`}
            >
              {sortAsc ? <ArrowUp className="size-3.5" /> : <ArrowDown className="size-3.5" />}
              <span>{sortAsc ? '升序' : '降序'}</span>
            </button>
          </div>
        </div>

        {/* 命中统计与快捷跳转条 */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--dex-text-muted)]">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <span>
              当前匹配{' '}
              <strong className="lg-num text-[var(--dex-text)]">{filteredEntries.length}</strong>{' '}
              {expandAllForms || hasNonDefaultShown ? '个形态条目' : '只宝可梦'} · 第{' '}
              <strong className="lg-num text-[var(--dex-text)]">{displayPage}</strong> / {totalPages} 页
            </span>
            {totalPages > 1 && (
              <QuickPageScrubber
                page={safePage}
                totalPages={totalPages}
                getPageRangeLabel={getPageRangeLabel}
                onPreviewPageChange={setScrubPreviewPage}
                onPageChange={(nextPage) => {
                  setPagePickerOpen(false)
                  setPage(nextPage)
                }}
              />
            )}
            {abilityFilter.trim() && (
              <button
                type="button"
                onClick={() => openAbility(abilityFilter.trim())}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-sky-300/80 bg-sky-50 px-2.5 py-0.5 text-sky-900 hover:bg-sky-100 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-200 dark:hover:bg-sky-900/60"
              >
                <span>查看「{abilityFilter.trim()}」特性百科</span>
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {compareIds.length > 0 && (
              <Link
                to="/compare"
                className="inline-flex items-center gap-1.5 font-medium text-red-700 hover:underline dark:text-red-400"
              >
                <GitCompareArrows className="size-3.5" />
                对比槽已选 {compareIds.length}/2 只，点此并排对比
              </Link>
            )}
            <Link
              to="/moves?tab=combo"
              className="inline-flex items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-0.5 font-medium text-[var(--dex-text)] transition-colors hover:border-sky-400 hover:text-sky-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:hover:border-sky-500/60 dark:hover:text-sky-300"
            >
              <Swords className="size-3 shrink-0 opacity-75" />
              <span>多招式反查 →</span>
            </Link>
          </div>
        </div>
      </section>

      {/* 当前游玩版本联动轻提示栏（仅在选定游玩版本时渲染，未选版本时零侵入） */}
      {versionInfo && (
        <section
          aria-label="当前游玩版本模式"
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-4 py-2.5 text-xs"
          style={{
            borderColor: `${versionInfo.accentColor}44`,
            backgroundImage: `linear-gradient(90deg, ${versionInfo.accentColor}12 0%, transparent 55%)`,
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span
              aria-hidden
              className="size-2.5 shrink-0 rounded-full shadow-xs"
              style={{ backgroundColor: versionInfo.accentColor }}
            />
            <span className="font-bold text-[var(--dex-text)]">
              当前游玩版本：《{versionInfo.name}》
            </span>
            {versionDataLoading ? (
              <span className="text-[var(--dex-text-muted)]">正在载入本版地区图鉴与限定对照…</span>
            ) : versionDexSummary.dexNames.length > 0 ? (
              <span className="text-[var(--dex-text-muted)]">
                收录图鉴：{versionDexSummary.dexNames.join(' / ')}
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="切换版本图鉴范围"
              className="inline-flex items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] p-0.5"
            >
              <button
                type="button"
                aria-pressed={onlyVersionDex}
                onClick={() => {
                  setOnlyVersionDex(true)
                  setPage(1)
                }}
                className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  onlyVersionDex
                    ? 'text-white shadow-xs'
                    : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
                style={onlyVersionDex ? { backgroundColor: versionInfo.accentColor } : undefined}
              >
                仅看本版地区图鉴
                {versionDexSummary.pokemonIds.size > 0
                  ? ` (${versionDexSummary.pokemonIds.size})`
                  : ''}
              </button>
              <button
                type="button"
                aria-pressed={!onlyVersionDex}
                onClick={() => {
                  setOnlyVersionDex(false)
                  setPage(1)
                }}
                className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  !onlyVersionDex
                    ? 'bg-neutral-800 text-white shadow-xs dark:bg-slate-200 dark:text-slate-950'
                    : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                浏览全部 {totalCount.toLocaleString('zh-CN')} 只
              </button>
            </div>

            <Link
              to="/collection"
              className="inline-flex items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-1 text-[11px] font-semibold text-[var(--dex-text)] transition-colors hover:border-sky-400 hover:text-sky-700 dark:hover:border-sky-500/60 dark:hover:text-sky-300"
            >
              前往收集与换宠中心 →
            </Link>

            <button
              type="button"
              onClick={() => {
                setSelectedGameVersion(null)
                setPage(1)
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-transparent px-2.5 py-1 text-[11px] font-medium text-[var(--dex-text-muted)] transition-colors hover:border-rose-400 hover:text-rose-600 dark:hover:border-rose-500/60 dark:hover:text-rose-300"
            >
              <X className="size-3" />
              退出版本模式
            </button>
          </div>
        </section>
      )}
        </>
      )}

      {/* 数据加载/错误状态 */}
      {loading && items.length === 0 ? (
        <div
          className={
            isAndroid && compactCols === 2
              ? 'grid grid-cols-2 gap-2.5 sm:grid-cols-2 sm:gap-4 md:grid-cols-3 lg:grid-cols-4'
              : 'grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4'
          }
        >
          {Array.from({ length: 12 }, (_, idx) => (
            <div
              key={idx}
              className="h-64 animate-pulse rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4"
            >
              <div className="mx-auto size-28 rounded-2xl bg-black/[0.06] dark:bg-white/[0.06]" />
              <div className="mt-4 h-4 w-24 rounded bg-black/[0.06] dark:bg-white/[0.06]" />
              <div className="mt-2 h-3 w-40 rounded bg-black/[0.04] dark:bg-white/[0.04]" />
            </div>
          ))}
        </div>
      ) : error && items.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-4 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-6 py-14 text-center">
          <p className="text-base font-semibold text-[var(--dex-text)]">离线图鉴数据正在准备中</p>
          <p className="max-w-lg text-sm text-[var(--dex-text-muted)]">{error}</p>
          <GlassButton
            size="lg"
            material="tinted"
            className="bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]"
            icon={<RefreshCw />}
            iconPosition="start"
            onClick={() => void onReload(true)}
          >
            重新加载数据
          </GlassButton>
        </div>
      ) : pageEntries.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-6 py-14 text-center">
          <p className="text-base font-semibold">没有符合当前条件的宝可梦或形态</p>
          <p className="text-sm text-[var(--dex-text-muted)]">
            {progressFilter === 'shiny' && shinyCaught.length === 0
              ? '还没有标记任何异色已收服宝可梦，可前往「地区图鉴与盒位」记录闪光进度。'
              : versionInfo && onlyVersionDex
                ? `当前已限定为《${versionInfo.name}》地区图鉴，可尝试切换为浏览全部或清空其他筛选条件。`
                : '尝试清空部分筛选条件，或换个关键词再找找。'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {hasActiveFilter && (
              <GlassButton size="md" icon={<RotateCcw />} iconPosition="start" onClick={resetAllFilters}>
                清空全部筛选
              </GlassButton>
            )}
            {versionInfo && onlyVersionDex && (
              <button
                type="button"
                onClick={() => {
                  setOnlyVersionDex(false)
                  setPage(1)
                }}
                className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-4 text-xs font-semibold text-[var(--dex-text)] hover:border-sky-400"
              >
                切换为浏览全部 {totalCount.toLocaleString('zh-CN')} 只
              </button>
            )}
          </div>
        </div>
      ) : viewMode === 'grid' ? (
        /* 画廊卡片视图（安卓紧凑屏默认双列并支持单列回退；Web/macOS 严格保持原响应式列数） */
        <section
          aria-label="宝可梦画廊列表"
          className={
            isAndroid && compactCols === 2
              ? 'grid grid-cols-2 gap-2.5 sm:grid-cols-2 sm:gap-4 md:grid-cols-3 lg:grid-cols-4'
              : 'grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4'
          }
        >
          {pageEntries.map(({ entry, totalForms, matchedAbilityName, matchedAbilityIsHidden }) => {
            const p = entry.species
            const primaryStyle = getTypeStyle(entry.types[0] ?? '一般')
            const isFav = favoriteSet.has(entry.id)
            const isSeen = seenSet.has(entry.id)
            const isCaught = caughtSet.has(entry.id)
            const isShinyCaught = shinyCaughtSet.has(buildCollectionKey(entry.id, entry.formKey))
            const inCompare = compareEntrySet.has(`${entry.id}:${entry.formKey}`)
            const isLegend = (p.tags ?? []).some((t) => t.includes('传说') || t.includes('幻之'))
            const formBadge = !entry.isDefault ? getFormKindBadge(entry.formKind) : null
            const exclusiveBadge = versionInfo
              ? versionExclusiveBadgeMap.get(`${entry.id}:${entry.isDefault ? '' : entry.formKey}`)
              : undefined
            const detailUrl = buildFormDetailUrl(entry.paddedId, entry.formKey)
            const cardKey = `${entry.id}:${entry.formKey}`
            const isBstOpen = activeBstKey === cardKey
            const isCompactTwoCol = isAndroid && compactCols === 2

            return (
              <article
                key={cardKey}
                className="group relative flex flex-col overflow-hidden rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] transition-colors hover:border-red-400/70"
                style={{
                  backgroundImage: `radial-gradient(circle at 82% 18%, ${primaryStyle.softGlow}, transparent 58%)`,
                }}
              >
                <Link
                  to={detailUrl}
                  className={`flex flex-1 flex-col focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#3291FF] ${
                    isCompactTwoCol ? 'p-2.5 sm:p-4' : 'p-4'
                  }`}
                >
                  {/* 编号 + 版本限定/传说/形态角标 + 当前形态种族值总和 */}
                  <div className="relative z-20 flex items-center justify-between gap-1.5">
                    <span className="lg-num text-xs font-bold tracking-wider text-[var(--dex-text-muted)]">
                      {entry.dexNumber}
                    </span>
                    <div className="flex flex-wrap items-center justify-end gap-1">
                      {exclusiveBadge && (
                        <span
                          title={exclusiveBadge.title}
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            exclusiveBadge.kind === 'counterpart'
                              ? 'border-fuchsia-400/80 bg-fuchsia-50 text-fuchsia-900 dark:border-fuchsia-500/60 dark:bg-fuchsia-950/75 dark:text-fuchsia-200'
                              : 'border-emerald-400/80 bg-emerald-50 text-emerald-900 dark:border-emerald-500/60 dark:bg-emerald-950/75 dark:text-emerald-200'
                          }`}
                        >
                          {exclusiveBadge.label}
                        </span>
                      )}
                      {progressFilter === 'shiny' && isShinyCaught && (
                        <span className="rounded-full border border-amber-400/80 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900 dark:border-amber-500/60 dark:bg-amber-950/75 dark:text-amber-200">
                          异色
                        </span>
                      )}
                      {isLegend && (
                        <span className="rounded-full border border-amber-400/70 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900 dark:border-amber-500/60 dark:bg-amber-950/70 dark:text-amber-200">
                          传说
                        </span>
                      )}
                      {formBadge ? (
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${formBadge.className}`}
                        >
                          {formBadge.label}
                        </span>
                      ) : totalForms > 1 ? (
                        <span className="lg-num rounded-full border border-indigo-300/70 bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-800 dark:border-indigo-700/70 dark:bg-indigo-950/60 dark:text-indigo-200">
                          {totalForms} 形态
                        </span>
                      ) : null}
                      <button
                        type="button"
                        data-bst-trigger="true"
                        aria-expanded={isBstOpen}
                        aria-label={
                          entry.baseStats?.total != null
                            ? `${entry.displayName} 种族值总和 ${entry.baseStats.total}，点按查看六维分布`
                            : '暂无种族值数据'
                        }
                        onClick={(event) => {
                          event.preventDefault()
                          event.stopPropagation()
                          setActiveBstKey((prev) => (prev === cardKey ? null : cardKey))
                        }}
                        className={`group/bst relative inline-flex cursor-help items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                          isAndroid ? '-my-2 -mr-1.5 min-h-10 min-w-10 px-2' : ''
                        }`}
                      >
                        <span className="lg-num text-xs font-semibold text-[var(--dex-text-muted)] underline decoration-dotted underline-offset-2">
                          {entry.baseStats?.total ?? '—'}
                        </span>
                        <span
                          role="tooltip"
                          className={`absolute right-0 top-full z-30 mt-1.5 w-max max-w-[210px] rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 py-1.5 text-left text-[11px] leading-snug text-[var(--dex-text)] shadow-xl transition-opacity duration-150 ${
                            isBstOpen
                              ? 'pointer-events-auto visible opacity-100'
                              : 'pointer-events-none invisible opacity-0 group-hover/bst:visible group-hover/bst:opacity-100'
                          }`}
                        >
                          {entry.baseStats?.total != null ? (
                            <>
                              <span className="block font-semibold">
                                {!entry.isDefault ? `${entry.displayName} · ` : ''}种族总和{' '}
                                {entry.baseStats.total}
                              </span>
                              <span className="lg-num mt-0.5 block text-[10px] text-[var(--dex-text-muted)]">
                                HP {entry.baseStats.hp} · 攻 {entry.baseStats.atk} · 防{' '}
                                {entry.baseStats.def}
                              </span>
                              <span className="lg-num block text-[10px] text-[var(--dex-text-muted)]">
                                特攻 {entry.baseStats.spa} · 特防 {entry.baseStats.spd} · 速{' '}
                                {entry.baseStats.spe}
                              </span>
                            </>
                          ) : (
                            <span className="block text-[var(--dex-text-muted)]">
                              暂无种族值数据
                            </span>
                          )}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* 官方立绘（按当前形态 mediaId 渲染，异色筛选时优先展示异色立绘并平滑回退） */}
                  <div
                    className={`relative mx-auto ${
                      isCompactTwoCol ? 'my-1 size-24 sm:my-2 sm:size-40' : 'my-2 size-36 sm:size-40'
                    }`}
                  >
                    <span
                      aria-hidden
                      className="pointer-events-none absolute bottom-1.5 left-1/2 h-4 w-28 -translate-x-1/2 rounded-full"
                      style={{
                        background:
                          'radial-gradient(ellipse at center, rgba(0,0,0,0.16) 0%, transparent 72%)',
                      }}
                    />
                    <MediaImage
                      id={entry.mediaId}
                      fallbackId={entry.id}
                      variant={progressFilter === 'shiny' ? 'artwork-shiny' : 'artwork'}
                      fallbackVariant="artwork"
                      alt={`${entry.displayName} ${progressFilter === 'shiny' ? '异色' : '官方'}立绘`}
                      className="relative z-10 size-full"
                    />
                  </div>

                  {/* 名称与副标 */}
                  <div className="mt-1 flex flex-col gap-0.5">
                    <h2
                      className={`truncate font-bold tracking-tight text-[var(--dex-text)] ${
                        isCompactTwoCol ? 'text-[15px] leading-snug sm:text-lg' : 'text-lg'
                      }`}
                    >
                      {entry.displayName}
                    </h2>
                    <p className="truncate text-xs text-[var(--dex-text-muted)]">
                      {entry.isDefault
                        ? `${entry.nameJa} · ${entry.nameEn}`
                        : `${entry.nameZh} · ${entry.slug || entry.nameEn}`}
                    </p>
                  </div>

                  {/* 该形态专属特性（清晰标注普通 / 隐藏，命中特性高亮） */}
                  {(entry.abilities.normal.length > 0 || entry.abilities.hidden.length > 0) && (
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      {entry.abilities.normal.map((ab) => {
                        const isHit = matchedAbilityName === ab && matchedAbilityIsHidden !== true
                        return (
                          <span
                            key={`n-${ab}`}
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-medium leading-tight ${
                              isHit
                                ? 'border-sky-500 bg-sky-100 text-sky-900 dark:border-sky-400 dark:bg-sky-500/25 dark:text-sky-100'
                                : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                            }`}
                          >
                            {ab}
                          </span>
                        )
                      })}
                      {entry.abilities.hidden.map((ab) => {
                        const isHit = matchedAbilityName === ab && matchedAbilityIsHidden !== false
                        return (
                          <span
                            key={`h-${ab}`}
                            title={`隐藏特性：${ab}`}
                            className={`inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-[10px] font-medium leading-tight ${
                              isHit
                                ? 'border-amber-500 bg-amber-200/90 text-amber-950 dark:border-amber-400 dark:bg-amber-500/30 dark:text-amber-100'
                                : 'border-amber-300/80 bg-amber-50/85 text-amber-900 dark:border-amber-700/70 dark:bg-amber-950/50 dark:text-amber-200'
                            }`}
                          >
                            <span>{ab}</span>
                            <span className="text-[9px] opacity-80">隐</span>
                          </span>
                        )
                      })}
                    </div>
                  )}

                  {/* 属性徽章与来源地区 */}
                  <div
                    className={`mt-auto flex items-center justify-between gap-2 ${
                      isCompactTwoCol ? 'pt-2 sm:pt-3' : 'pt-3'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      {entry.types.map((t) => (
                        <TypeBadge key={t} type={t} size="sm" />
                      ))}
                    </div>
                    <span className="shrink-0 text-[11px] text-[var(--dex-text-muted)]">
                      {entry.originRegion}
                    </span>
                  </div>
                </Link>

                {/* 底部快捷状态与对比按钮条（安卓双列 2×2 保证每键舒适热区，桌面保持单行 4 键） */}
                <div
                  className={`grid border-t border-[var(--dex-border)] bg-black/[0.02] text-[11px] dark:bg-white/[0.02] ${
                    isCompactTwoCol ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-4'
                  }`}
                >
                  <button
                    type="button"
                    aria-label={isSeen ? `取消已遇见 ${entry.nameZh}` : `标记已遇见 ${entry.nameZh}`}
                    onClick={() => toggleSeen(entry.id)}
                    className={`flex cursor-pointer items-center justify-center gap-1 font-medium hover:bg-black/5 dark:hover:bg-white/5 ${
                      isCompactTwoCol
                        ? 'min-h-11 py-1.5 text-[11.5px]'
                        : isAndroid
                          ? 'min-h-12 py-2.5 text-xs'
                          : 'py-2'
                    } ${
                      isSeen ? 'text-sky-600 dark:text-sky-400' : 'text-[var(--dex-text-muted)]'
                    }`}
                  >
                    <Eye className="size-3.5" />
                    遇见
                  </button>
                  <button
                    type="button"
                    aria-label={isCaught ? `取消已收服 ${entry.nameZh}` : `标记已收服 ${entry.nameZh}`}
                    onClick={() => toggleCaught(entry.id)}
                    className={`flex cursor-pointer items-center justify-center gap-1 border-l border-[var(--dex-border)] font-medium hover:bg-black/5 dark:hover:bg-white/5 ${
                      isCompactTwoCol
                        ? 'min-h-11 py-1.5 text-[11.5px]'
                        : isAndroid
                          ? 'min-h-12 py-2.5 text-xs'
                          : 'py-2'
                    } ${
                      isCaught
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-[var(--dex-text-muted)]'
                    }`}
                  >
                    <CircleCheck className="size-3.5" />
                    收服
                  </button>
                  <button
                    type="button"
                    aria-label={isFav ? `取消收藏 ${entry.nameZh}` : `收藏 ${entry.nameZh}`}
                    onClick={() => {
                      const added = toggleFavorite(entry.id)
                      toast(added ? `已收藏 ${entry.nameZh}` : `已取消收藏 ${entry.nameZh}`)
                    }}
                    className={`flex cursor-pointer items-center justify-center gap-1 font-medium hover:bg-black/5 dark:hover:bg-white/5 ${
                      isCompactTwoCol
                        ? 'border-t border-[var(--dex-border)] sm:border-t-0 sm:border-l'
                        : 'border-l border-[var(--dex-border)]'
                    } ${
                      isCompactTwoCol
                        ? 'min-h-11 py-1.5 text-[11.5px]'
                        : isAndroid
                          ? 'min-h-12 py-2.5 text-xs'
                          : 'py-2'
                    } ${
                      isFav ? 'text-rose-600 dark:text-rose-400' : 'text-[var(--dex-text-muted)]'
                    }`}
                  >
                    <Heart className={`size-3.5 ${isFav ? 'fill-current' : ''}`} />
                    收藏
                  </button>
                  <button
                    type="button"
                    aria-label={inCompare ? `从对比移除 ${entry.nameZh}` : `加入对比 ${entry.nameZh}`}
                    onClick={() => handleCompareToggle(entry)}
                    className={`flex cursor-pointer items-center justify-center gap-1 border-l border-[var(--dex-border)] font-medium hover:bg-black/5 dark:hover:bg-white/5 ${
                      isCompactTwoCol ? 'border-t border-[var(--dex-border)] sm:border-t-0' : ''
                    } ${
                      isCompactTwoCol
                        ? 'min-h-11 py-1.5 text-[11.5px]'
                        : isAndroid
                          ? 'min-h-12 py-2.5 text-xs'
                          : 'py-2'
                    } ${
                      inCompare
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-[var(--dex-text-muted)]'
                    }`}
                  >
                    <GitCompareArrows className="size-3.5" />
                    对比
                  </button>
                </div>
              </article>
            )
          })}
        </section>
      ) : (
        /* 资料表格视图（可按编号 / 总种族值 / 六维排序，含形态标签与特性列） */
        <section
          aria-label="宝可梦资料表格"
          className="rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]"
        >
          <div className="dex-table-scroll">
            <table className="w-full min-w-[960px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-xs font-semibold text-[var(--dex-text-muted)]">
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => handleSort('id')}
                      className={`inline-flex cursor-pointer items-center gap-1 hover:text-[var(--dex-text)] ${
                        sortKey === 'id' ? 'text-[var(--dex-accent-text)]' : ''
                      }`}
                    >
                      编号 <ArrowUpDown className="size-3" />
                    </button>
                  </th>
                  <th className="px-3 py-3">宝可梦 / 形态</th>
                  <th className="px-3 py-3">属性</th>
                  <th className="px-3 py-3">特性（普通 / 隐藏）</th>
                  {(
                    [
                      ['total', '总和'],
                      ['hp', 'HP'],
                      ['atk', '攻击'],
                      ['def', '防御'],
                      ['spa', '特攻'],
                      ['spd', '特防'],
                      ['spe', '速度'],
                    ] as [SortKey, string][]
                  ).map(([key, label]) => (
                    <th key={key} className="px-2.5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort(key)}
                        className={`inline-flex cursor-pointer items-center gap-0.5 hover:text-[var(--dex-text)] ${
                          sortKey === key ? 'text-[var(--dex-accent-text)]' : ''
                        }`}
                      >
                        {label}
                        <ArrowUpDown className="size-3" />
                      </button>
                    </th>
                  ))}
                  <th className="px-4 py-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {pageEntries.map(({ entry, totalForms, matchedAbilityName, matchedAbilityIsHidden }) => {
                  const isFav = favoriteSet.has(entry.id)
                  const isCaught = caughtSet.has(entry.id)
                  const isShinyCaught = shinyCaughtSet.has(buildCollectionKey(entry.id, entry.formKey))
                  const inCompare = compareEntrySet.has(`${entry.id}:${entry.formKey}`)
                  const formBadge = !entry.isDefault ? getFormKindBadge(entry.formKind) : null
                  const exclusiveBadge = versionInfo
                    ? versionExclusiveBadgeMap.get(`${entry.id}:${entry.isDefault ? '' : entry.formKey}`)
                    : undefined
                  const detailUrl = buildFormDetailUrl(entry.paddedId, entry.formKey)

                  return (
                    <tr
                      key={`${entry.id}:${entry.formKey}`}
                      onClick={() => navigate(detailUrl)}
                      className="cursor-pointer border-b border-[var(--dex-border)]/70 last:border-b-0 hover:bg-black/[0.03] dark:hover:bg-white/[0.03]"
                    >
                      <td className="lg-num px-4 py-2.5 font-mono text-xs font-semibold text-[var(--dex-text-muted)]">
                        {entry.dexNumber}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-3">
                          <MediaImage
                            id={entry.mediaId}
                            fallbackId={entry.id}
                            variant={progressFilter === 'shiny' ? 'artwork-shiny' : 'home'}
                            fallbackVariant="artwork"
                            alt={entry.displayName}
                            className="size-10 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="truncate font-semibold text-[var(--dex-text)]">
                                {entry.displayName}
                              </p>
                              {exclusiveBadge && (
                                <span
                                  title={exclusiveBadge.title}
                                  className={`rounded-full border px-1.5 py-0 text-[10px] font-semibold ${
                                    exclusiveBadge.kind === 'counterpart'
                                      ? 'border-fuchsia-400/80 bg-fuchsia-50 text-fuchsia-900 dark:border-fuchsia-500/60 dark:bg-fuchsia-950/75 dark:text-fuchsia-200'
                                      : 'border-emerald-400/80 bg-emerald-50 text-emerald-900 dark:border-emerald-500/60 dark:bg-emerald-950/75 dark:text-emerald-200'
                                  }`}
                                >
                                  {exclusiveBadge.label}
                                </span>
                              )}
                              {progressFilter === 'shiny' && isShinyCaught && (
                                <span className="rounded-full border border-amber-400/80 bg-amber-100 px-1.5 py-0 text-[10px] font-semibold text-amber-900 dark:border-amber-500/60 dark:bg-amber-950/75 dark:text-amber-200">
                                  异色
                                </span>
                              )}
                              {formBadge ? (
                                <span
                                  className={`rounded-full border px-1.5 py-0 text-[10px] font-medium ${formBadge.className}`}
                                >
                                  {formBadge.label}
                                </span>
                              ) : totalForms > 1 ? (
                                <span className="lg-num rounded-full border border-indigo-300/70 bg-indigo-50 px-1.5 py-0 text-[10px] text-indigo-800 dark:border-indigo-700/60 dark:bg-indigo-950/60 dark:text-indigo-200">
                                  {totalForms} 形态
                                </span>
                              ) : null}
                            </div>
                            <p className="truncate text-[11px] text-[var(--dex-text-muted)]">
                              {entry.originRegion} ·{' '}
                              {entry.isDefault ? `${entry.nameJa} · ${entry.nameEn}` : entry.slug || entry.nameEn}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {entry.types.map((t) => (
                            <TypeBadge key={t} type={t} size="sm" />
                          ))}
                        </div>
                      </td>
                      <td
                        className="px-3 py-2.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex max-w-[220px] flex-wrap gap-1">
                          {entry.abilities.normal.map((ab) => (
                            <button
                              key={`tn-${ab}`}
                              type="button"
                              onClick={() => openAbility(ab)}
                              className={`cursor-pointer rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors hover:border-sky-500 ${
                                matchedAbilityName === ab && matchedAbilityIsHidden !== true
                                  ? 'border-sky-500 bg-sky-100 text-sky-900 dark:border-sky-400 dark:bg-sky-500/25 dark:text-sky-100'
                                  : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                              }`}
                            >
                              {ab}
                            </button>
                          ))}
                          {entry.abilities.hidden.map((ab) => (
                            <button
                              key={`th-${ab}`}
                              type="button"
                              onClick={() => openAbility(ab)}
                              title={`隐藏特性：${ab}`}
                              className={`inline-flex cursor-pointer items-center gap-0.5 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors hover:border-amber-500 ${
                                matchedAbilityName === ab && matchedAbilityIsHidden !== false
                                  ? 'border-amber-500 bg-amber-200/90 text-amber-950 dark:border-amber-400 dark:bg-amber-500/30 dark:text-amber-100'
                                  : 'border-amber-300/80 bg-amber-50 text-amber-900 dark:border-amber-700/70 dark:bg-amber-950/50 dark:text-amber-200'
                              }`}
                            >
                              <span>{ab}</span>
                              <span className="text-[9px] opacity-80">隐</span>
                            </button>
                          ))}
                          {entry.abilities.normal.length === 0 &&
                            entry.abilities.hidden.length === 0 && (
                              <span className="text-xs text-[var(--dex-text-muted)]">—</span>
                            )}
                        </div>
                      </td>
                      <td className="lg-num px-2.5 py-2.5 text-right font-bold">
                        {entry.baseStats?.total ?? '—'}
                      </td>
                      <td className="lg-num px-2.5 py-2.5 text-right">{entry.baseStats?.hp ?? '—'}</td>
                      <td className="lg-num px-2.5 py-2.5 text-right">{entry.baseStats?.atk ?? '—'}</td>
                      <td className="lg-num px-2.5 py-2.5 text-right">{entry.baseStats?.def ?? '—'}</td>
                      <td className="lg-num px-2.5 py-2.5 text-right">{entry.baseStats?.spa ?? '—'}</td>
                      <td className="lg-num px-2.5 py-2.5 text-right">{entry.baseStats?.spd ?? '—'}</td>
                      <td className="lg-num px-2.5 py-2.5 text-right">{entry.baseStats?.spe ?? '—'}</td>
                      <td
                        className="px-4 py-2.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <TableActionTipButton
                            label={isCaught ? '取消收服' : '标记收服'}
                            ariaLabel={isCaught ? `取消收服 ${entry.nameZh}` : `标记收服 ${entry.nameZh}`}
                            onClick={() => toggleCaught(entry.id)}
                            activeClassName={
                              isCaught ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--dex-text-muted)]'
                            }
                          >
                            <CircleCheck className="size-4" />
                          </TableActionTipButton>
                          <TableActionTipButton
                            label={isFav ? '取消收藏' : '加入收藏'}
                            ariaLabel={isFav ? `取消收藏 ${entry.nameZh}` : `收藏 ${entry.nameZh}`}
                            onClick={() => toggleFavorite(entry.id)}
                            activeClassName={
                              isFav ? 'text-rose-600 dark:text-rose-400' : 'text-[var(--dex-text-muted)]'
                            }
                          >
                            <Heart className={`size-4 ${isFav ? 'fill-current' : ''}`} />
                          </TableActionTipButton>
                          <TableActionTipButton
                            label={inCompare ? '移出对比' : '加入对比'}
                            ariaLabel={inCompare ? `移除对比 ${entry.nameZh}` : `加入对比 ${entry.nameZh}`}
                            align="right"
                            onClick={() => handleCompareToggle(entry)}
                            activeClassName={
                              inCompare ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--dex-text-muted)]'
                            }
                          >
                            <GitCompareArrows className="size-4" />
                          </TableActionTipButton>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 分页控件（GlassButtonGroup 共享一体玻璃，内部仅用 Item / Separator） */}
      {filteredEntries.length > PAGE_SIZE && (
        <nav
          ref={pagePickerRef}
          aria-label="图鉴分页"
          className="relative flex flex-wrap items-center justify-center gap-3 pt-2"
        >
          {pagePickerOpen && (
            <div
              role="dialog"
              aria-label="选择跳转页数"
              className="absolute bottom-full left-1/2 z-30 mb-2.5 w-64 -translate-x-1/2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-3 shadow-xl backdrop-blur-xl"
            >
              <div className="mb-2 flex items-center justify-between px-0.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
                <span>跳转页数</span>
                <span className="lg-num">共 {totalPages} 页</span>
              </div>
              <div className="dex-scroll grid max-h-52 grid-cols-5 gap-1.5 overflow-y-auto">
                {Array.from({ length: totalPages }, (_, idx) => {
                  const target = idx + 1
                  const active = target === safePage
                  return (
                    <button
                      key={target}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => {
                        setPage(target)
                        setPagePickerOpen(false)
                        window.scrollTo({ top: 0, behavior: 'smooth' })
                      }}
                      className={`lg-num h-8 cursor-pointer rounded-xl text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                        active
                          ? 'bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-sm'
                          : 'text-[var(--dex-text)] hover:bg-black/6 dark:hover:bg-white/10'
                      }`}
                    >
                      {target}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <GlassButtonGroup size="md" aria-label="翻页控制">
            <GlassButtonGroupItem
              disabled={safePage <= 1}
              onClick={() => {
                setPagePickerOpen(false)
                setPage((p) => Math.max(1, p - 1))
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }}
            >
              <ChevronLeft />
              上一页
            </GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <GlassButtonGroupItem
              aria-haspopup="dialog"
              aria-expanded={pagePickerOpen}
              aria-label={`当前第 ${safePage} 页，共 ${totalPages} 页，点击选择页数`}
              onClick={() => setPagePickerOpen((open) => !open)}
              className="lg-num gap-1 px-3 text-sm font-medium"
            >
              <span>
                {safePage} / {totalPages}
              </span>
              <ChevronDown
                className={`size-3.5 opacity-65 transition-transform duration-150 ${
                  pagePickerOpen ? 'rotate-180' : ''
                }`}
              />
            </GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <GlassButtonGroupItem
              disabled={safePage >= totalPages}
              onClick={() => {
                setPagePickerOpen(false)
                setPage((p) => Math.min(totalPages, p + 1))
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }}
            >
              下一页
              <ChevronRight />
            </GlassButtonGroupItem>
          </GlassButtonGroup>
        </nav>
      )}

      {/* 安卓专属：筛选与排序底部抽屉 */}
      {isAndroid && (
        <AndroidFilterSheet
          open={androidFilterOpen}
          onClose={() => setAndroidFilterOpen(false)}
          title="图鉴筛选与排序"
          subtitle="条件实时生效，收起后立即查看列表"
          activeCount={androidFilterBadgeCount}
          resultCount={filteredEntries.length}
          resultUnit={expandAllForms || hasNonDefaultShown ? '个形态' : '只宝可梦'}
          onReset={resetAndroidFilters}
        >
          <div className="flex flex-col gap-4">
            {/* 1. 游玩版本联动 */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--dex-text)]">
                  <Gamepad2
                    className="size-3.5"
                    style={versionInfo ? { color: versionInfo.accentColor } : undefined}
                  />
                  游玩版本
                </span>
                {versionInfo && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedGameVersion(null)
                      setPage(1)
                    }}
                    className="cursor-pointer text-xs font-semibold text-rose-600 dark:text-rose-400"
                  >
                    退出版本模式
                  </button>
                )}
              </div>
              <div className="relative flex items-center">
                <select
                  aria-label="选择当前游玩版本"
                  value={selectedVersionId ?? ''}
                  onChange={(e) => {
                    setSelectedGameVersion(e.target.value || null)
                    setPage(1)
                  }}
                  className="h-11 w-full cursor-pointer appearance-none rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] pr-9 pl-3.5 text-sm font-semibold text-[var(--dex-text)] outline-none"
                >
                  <option value="">全部版本（不限定）</option>
                  {HOME_VERSIONS_BY_GEN.map(({ gen, versions }) => (
                    <optgroup key={gen} label={getGenLabel(gen)}>
                      {versions.map((ver) => (
                        <option key={ver.id} value={ver.id}>
                          {ver.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <ChevronDown
                  aria-hidden
                  className="pointer-events-none absolute right-3 size-4 text-[var(--dex-text-muted)]"
                />
              </div>
              {versionInfo && (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    aria-pressed={onlyVersionDex}
                    onClick={() => {
                      setOnlyVersionDex(true)
                      setPage(1)
                    }}
                    className={`min-h-10 cursor-pointer rounded-xl border px-2.5 text-xs font-semibold whitespace-nowrap transition ${
                      onlyVersionDex
                        ? 'border-transparent text-white shadow-xs'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                    }`}
                    style={onlyVersionDex ? { backgroundColor: versionInfo.accentColor } : undefined}
                  >
                    仅本版图鉴
                    {versionDexSummary.pokemonIds.size > 0
                      ? ` (${versionDexSummary.pokemonIds.size})`
                      : ''}
                  </button>
                  <button
                    type="button"
                    aria-pressed={!onlyVersionDex}
                    onClick={() => {
                      setOnlyVersionDex(false)
                      setPage(1)
                    }}
                    className={`min-h-10 cursor-pointer rounded-xl border px-2.5 text-xs font-semibold whitespace-nowrap transition ${
                      !onlyVersionDex
                        ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                    }`}
                  >
                    浏览全部 {totalCount.toLocaleString('zh-CN')} 只
                  </button>
                </div>
              )}
            </div>

            {/* 2. 世代（3 列紧凑胶囊，绝不折行） */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">世代地区</span>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedGen(0)
                    setPage(1)
                  }}
                  className={`min-h-10 cursor-pointer rounded-xl border px-2 text-xs font-semibold whitespace-nowrap transition ${
                    selectedGen === 0
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                  }`}
                >
                  全部世代
                </button>
                {GENERATIONS.map((g) => {
                  const active = selectedGen === g.gen
                  return (
                    <button
                      key={g.gen}
                      type="button"
                      onClick={() => {
                        setSelectedGen(g.gen)
                        setPage(1)
                      }}
                      className={`min-h-10 cursor-pointer rounded-xl border px-2 text-xs font-semibold whitespace-nowrap transition ${
                        active
                          ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                      }`}
                    >
                      {g.shortLabel}·{g.region}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 3. 主副属性与特殊分类 */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">属性与分类</span>
              <div className="grid grid-cols-2 gap-2">
                <div className="relative flex items-center">
                  <select
                    aria-label="主属性筛选"
                    value={selectedType}
                    onChange={(e) => handlePrimaryTypeChange(e.target.value)}
                    className="h-11 w-full cursor-pointer appearance-none rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] pr-8 pl-3 text-xs font-semibold text-[var(--dex-text)] outline-none"
                  >
                    {typeOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    aria-hidden
                    className="pointer-events-none absolute right-2.5 size-3.5 text-[var(--dex-text-muted)]"
                  />
                </div>

                <div className="relative flex items-center">
                  <select
                    aria-label="第二属性筛选"
                    value={selectedType2}
                    onChange={(e) => handleSecondaryTypeChange(e.target.value)}
                    className="h-11 w-full cursor-pointer appearance-none rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] pr-8 pl-3 text-xs font-semibold text-[var(--dex-text)] outline-none"
                  >
                    {secondaryTypeOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    aria-hidden
                    className="pointer-events-none absolute right-2.5 size-3.5 text-[var(--dex-text-muted)]"
                  />
                </div>
              </div>

              <div className="relative flex items-center">
                <select
                  aria-label="特殊分类筛选"
                  value={selectedTag}
                  onChange={(e) => {
                    setSelectedTag(e.target.value)
                    setPage(1)
                  }}
                  className="h-11 w-full cursor-pointer appearance-none rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] pr-9 pl-3.5 text-xs font-semibold text-[var(--dex-text)] outline-none"
                >
                  {tagOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  aria-hidden
                  className="pointer-events-none absolute right-3 size-3.5 text-[var(--dex-text-muted)]"
                />
              </div>
            </div>

            {/* 4. 收集进度 */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">收集进度</span>
              <div className="grid grid-cols-5 gap-1.5">
                {(
                  [
                    { value: 'all', label: '全部' },
                    { value: 'favorite', label: '收藏' },
                    { value: 'caught', label: '已收服' },
                    { value: 'shiny', label: '异色' },
                    { value: 'uncaught', label: '未收服' },
                  ] as const
                ).map((opt) => {
                  const active = progressFilter === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setProgressFilter(opt.value)
                        setPage(1)
                      }}
                      className={`min-h-10 cursor-pointer rounded-xl border px-1.5 text-xs font-semibold whitespace-nowrap transition ${
                        active
                          ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 5. 特性筛选（单行三态不折行，彻底消灭折行丑态） */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-bold text-[var(--dex-text)]">
                  <Sparkles className="size-3.5 text-sky-600 dark:text-sky-400" />
                  特性筛选
                </span>
                {abilityFilter.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      setAndroidFilterOpen(false)
                      openAbility(abilityFilter.trim())
                    }}
                    className="cursor-pointer text-xs font-semibold text-sky-700 dark:text-sky-300"
                  >
                    查看「{abilityFilter.trim()}」百科 →
                  </button>
                )}
              </div>
              <div className="relative flex items-center">
                <input
                  type="text"
                  aria-label="按特性名筛选"
                  value={abilityFilter}
                  onChange={(e) => {
                    setAbilityFilter(e.target.value)
                    setPage(1)
                  }}
                  placeholder="输入特性名（如 威吓 / 变幻自如）"
                  className="h-11 w-full rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] pr-10 pl-3.5 text-sm text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)]"
                />
                {abilityFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setAbilityFilter('')
                      setPage(1)
                    }}
                    aria-label="清除特性名"
                    className="absolute right-0 flex size-11 cursor-pointer items-center justify-center rounded-2xl text-[var(--dex-text-muted)]"
                  >
                    <X className="size-4" />
                  </button>
                )}
              </div>
              <div role="group" aria-label="特性类型范围" className="grid grid-cols-3 gap-1.5">
                {ABILITY_SCOPE_OPTIONS.map((opt) => {
                  const active = abilityScope === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setAbilityScope(opt.value)
                        setPage(1)
                      }}
                      className={`min-h-10 cursor-pointer rounded-xl border px-2 text-xs font-semibold whitespace-nowrap transition ${
                        active
                          ? opt.value === 'hidden'
                            ? 'border-amber-500 bg-amber-500 text-white dark:text-slate-950'
                            : 'border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 6. 形态与视图模式 */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">形态与展示视图</span>
              <button
                type="button"
                aria-pressed={expandAllForms}
                onClick={() => {
                  setExpandAllForms((prev) => !prev)
                  setPage(1)
                }}
                className={`flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-2xl border px-3.5 text-xs font-semibold transition ${
                  expandAllForms
                    ? 'border-indigo-500 bg-indigo-600 text-white dark:border-indigo-400 dark:bg-indigo-500 dark:text-slate-950'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Layers className="size-4" />
                  展开全部形态（Mega / 地区 / 超极巨）
                </span>
                <span className="lg-num shrink-0 opacity-85">
                  {expandAllForms ? '已开启' : `${totalFormsCount.toLocaleString('zh-CN')} 个`}
                </span>
              </button>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('grid')
                    setCompactCols(2)
                  }}
                  className={`inline-flex min-h-10 cursor-pointer items-center justify-center gap-1 rounded-xl border px-2 text-xs font-semibold whitespace-nowrap ${
                    viewMode === 'grid' && compactCols === 2
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                  }`}
                >
                  <LayoutGrid className="size-3.5" />
                  双列画廊
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('grid')
                    setCompactCols(1)
                  }}
                  className={`inline-flex min-h-10 cursor-pointer items-center justify-center gap-1 rounded-xl border px-2 text-xs font-semibold whitespace-nowrap ${
                    viewMode === 'grid' && compactCols === 1
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                  }`}
                >
                  <Rows2 className="size-3.5" />
                  单列大卡
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={`inline-flex min-h-10 cursor-pointer items-center justify-center gap-1 rounded-xl border px-2 text-xs font-semibold whitespace-nowrap ${
                    viewMode === 'table'
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                  }`}
                >
                  <Table2 className="size-3.5" />
                  资料表格
                </button>
              </div>
            </div>

            {/* 7. 排序方式与升降序 */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[var(--dex-text)]">排序方式</span>
                <div className="inline-flex rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setSortAsc(true)
                      setPage(1)
                    }}
                    className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg px-2.5 font-semibold whitespace-nowrap ${
                      sortAsc
                        ? 'bg-[var(--dex-panel-bg)] text-[var(--dex-text)] shadow-xs'
                        : 'text-[var(--dex-text-muted)]'
                    }`}
                  >
                    <ArrowUp className="size-3.5" />
                    升序
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSortAsc(false)
                      setPage(1)
                    }}
                    className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg px-2.5 font-semibold whitespace-nowrap ${
                      !sortAsc
                        ? 'bg-[var(--dex-panel-bg)] text-[var(--dex-text)] shadow-xs'
                        : 'text-[var(--dex-text-muted)]'
                    }`}
                  >
                    <ArrowDown className="size-3.5" />
                    降序
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {sortOptions.map((opt) => {
                  const active = sortKey === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setSortKey(opt.value)
                        setSortAsc(opt.value === 'id')
                        setPage(1)
                      }}
                      className={`min-h-10 cursor-pointer rounded-xl border px-2 text-xs font-semibold whitespace-nowrap transition ${
                        active
                          ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 8. 快捷反查与联动入口 */}
            <div className="flex flex-col gap-1.5 border-t border-[var(--dex-border)]/70 pt-3">
              <Link
                to="/moves?tab=combo"
                onClick={() => setAndroidFilterOpen(false)}
                className="flex min-h-11 items-center justify-between rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3.5 text-xs font-semibold text-[var(--dex-text)]"
              >
                <span className="inline-flex items-center gap-2">
                  <Swords className="size-4 text-sky-600 dark:text-sky-400" />
                  多招式组合反查
                </span>
                <span className="text-[var(--dex-text-muted)]">前往 →</span>
              </Link>
              {versionInfo && (
                <Link
                  to="/collection"
                  onClick={() => setAndroidFilterOpen(false)}
                  className="flex min-h-11 items-center justify-between rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3.5 text-xs font-semibold text-[var(--dex-text)]"
                >
                  <span>前往《{versionInfo.shortName}》收集与换宠中心</span>
                  <span className="text-[var(--dex-text-muted)]">前往 →</span>
                </Link>
              )}
            </div>
          </div>
        </AndroidFilterSheet>
      )}

      {/* 安卓专属：快速跳页抽屉 */}
      {isAndroid && totalPages > 1 && (
        <AndroidFilterSheet
          open={androidPageSheetOpen}
          onClose={() => setAndroidPageSheetOpen(false)}
          title="快速跳页"
          subtitle={`共 ${filteredEntries.length.toLocaleString('zh-CN')} 项 · 第 ${safePage} / ${totalPages} 页`}
        >
          <div className="grid grid-cols-3 gap-2">
            {Array.from({ length: totalPages }, (_, idx) => {
              const target = idx + 1
              const active = target === safePage
              const range = getPageRangeLabel(target)
              return (
                <button
                  key={target}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    setPage(target)
                    setAndroidPageSheetOpen(false)
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  }}
                  className={`flex min-h-12 cursor-pointer flex-col items-center justify-center rounded-2xl border px-2 py-1.5 transition ${
                    active
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                  }`}
                >
                  <span className="lg-num text-xs font-bold">第 {target} 页</span>
                  {range && (
                    <span className={`lg-num text-[10px] ${active ? 'opacity-90' : 'text-[var(--dex-text-muted)]'}`}>
                      {range}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </AndroidFilterSheet>
      )}
    </div>
  )
}
