import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useBackHandler } from '@/lib/backHandler'
import {
  ArrowLeft,
  Backpack,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Flame,
  Gift,
  LayoutGrid,
  List,
  Package,
  RefreshCw,
  Repeat2,
  RotateCcw,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Swords,
  Ticket,
  Trophy,
  X,
} from 'lucide-react'
import { AndroidFilterSheet } from '@/components/AndroidFilterSheet'
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassTabs,
} from '@/components/liquid-glass'
import { GlassSelect, type GlassSelectOption } from '@/components/liquid-glass/glass-select'
import { GameVersionPillSelect } from '@/components/GameVersionPillSelect'
import {
  ItemDetailDialog,
  useHasItemDialogProvider,
  useItemDialog,
} from '@/components/ItemDetailDialog'
import { ItemIcon } from '@/components/ItemIcon'
import { type AcquisitionLoadStatus } from '@/components/items/ItemAcquisitionPanel'
import { ItemListPreview } from '@/components/items/ItemListPreview'
import { LocationRichText } from '@/components/maps/LocationRichText'
import { useMoveDialog } from '@/components/MoveDetailDialog'
import { QuickPageScrubber } from '@/components/QuickPageScrubber'
import { TypeBadge } from '@/components/TypeBadge'
import { loadMovesList } from '@/lib/dataLoader'
import { useGameContext } from '@/lib/gameContext'
import { isAndroidApp } from '@/lib/platform'
import {
  compareItemsByPriceAsc,
  findMatchedAcquisitionHint,
  formatPrice,
  getAcquisitionDerivedIndex,
  getCachedItemAcquisitions,
  loadItemAcquisitions,
  matchesAcquisitionFilter,
  resolveItemVersionStatus,
  type AcquisitionFilterKey,
  type ItemAcquisitionsDataset,
} from '@/lib/itemAcquisitions'
import {
  formatItemPageRangeLabel,
  ITEMS_GRID_PAGE_SIZE,
  ITEMS_LIST_PAGE_SIZE,
  readStoredItemsViewMode,
  writeStoredItemsViewMode,
  type ItemSortKey,
  type ItemsViewMode,
} from '@/lib/itemListHelpers'
import {
  findMoveForTm,
  getTmGameGroupForVersion,
  ITEM_CATEGORY_LABELS,
  ITEM_CATEGORY_ORDER,
  ITEM_CATEGORY_VISUALS,
  loadItemsDataset,
  loadTmCatalogDataset,
  matchesTmGameVersion,
  scoreItemSearch,
  scoreTmSearch,
  type ItemCategory,
  type ItemEntry,
  type ItemsDataset,
  type TmCatalogDataset,
  type TmCatalogEntry,
  type TmKind,
} from '@/lib/itemsLoader'
import { getCategoryStyle, getGenLabel, getGenRegion } from '@/lib/typeColors'
import type { MoveEntryDict } from '@/types/pokemon'

type ItemsPageTab = 'items' | 'tm'
type ItemCategoryFilter = 'all' | ItemCategory
type TmKindFilter = 'all' | TmKind

interface ItemsPageUrlState {
  tab: ItemsPageTab
  view: ItemsViewMode
  hasExplicitView: boolean
  q: string
  cat: ItemCategoryFilter
  acq: AcquisitionFilterKey
  bossOnly: boolean
  onlyOwn: boolean
  gen: string
  group: string
  kind: TmKindFilter
  tmId: string
  sort: ItemSortKey
  page: number
}

const TM_PAGE_SIZE = 50

const VALID_CATEGORIES = new Set<string>(['all', ...ITEM_CATEGORY_ORDER])
const VALID_ACQ_FILTERS = new Set<string>(['all', 'shop', 'exchange', 'pickup', 'repeatable', 'wild'])
const VALID_SORTS = new Set<string>([
  'default',
  'price-asc',
  'wild-desc',
  'boss-desc',
  'fling-desc',
  'gen-asc',
  'gen-desc',
])
const VALID_TM_KINDS = new Set<string>(['all', 'TM', 'TR', 'HM'])

const ITEM_SORT_OPTIONS: GlassSelectOption[] = [
  { value: 'default', label: '分类默认排序' },
  { value: 'price-asc', label: '商店价格从低到高' },
  { value: 'boss-desc', label: 'Boss 常用频次最高' },
  { value: 'wild-desc', label: '野生携带记录最多' },
  { value: 'fling-desc', label: '投掷威力最高' },
  { value: 'gen-asc', label: '初登场世代从早到新' },
  { value: 'gen-desc', label: '初登场世代从新到早' },
]

interface AcqFilterMeta {
  value: AcquisitionFilterKey
  label: string
  title: string
  icon?: ReactNode
}

const ITEM_ACQ_OPTIONS: AcqFilterMeta[] = [
  { value: 'all', label: '全部途径', title: '显示当前分类下所有道具' },
  {
    value: 'shop',
    label: '商店直购',
    title: '可通过友好商店、百货、信使鸟包包等直接购买',
    icon: <ShoppingBag className="size-3.5" />,
  },
  {
    value: 'exchange',
    label: '点数兑换',
    title: '可通过 BP / LP / 瓦特 / 代币 / 拍卖等方式兑换',
    icon: <Ticket className="size-3.5" />,
  },
  {
    value: 'pickup',
    label: '拾取赠送',
    title: '可通过地图拾取或 NPC / 任务赠送获取',
    icon: <Gift className="size-3.5" />,
  },
  {
    value: 'repeatable',
    label: '玩法拾荒',
    title: '可通过团体战、道具打印机、机器鹕、挖掘或拾荒特性重复产出',
    icon: <Repeat2 className="size-3.5" />,
  },
  {
    value: 'wild',
    label: '野生可刷',
    title: '野生宝可梦有概率携带、可通过小偷/渴望/复眼刷取的道具',
    icon: <Backpack className="size-3.5" />,
  },
]

const TM_KIND_BADGE_CLASS: Readonly<Record<TmKind, string>> = {
  TM: 'border-sky-300/85 bg-sky-50 text-sky-800 dark:border-sky-500/40 dark:bg-sky-500/18 dark:text-sky-200',
  TR: 'border-violet-300/85 bg-violet-50 text-violet-800 dark:border-violet-500/40 dark:bg-violet-500/18 dark:text-violet-200',
  HM: 'border-amber-300/85 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/18 dark:text-amber-200',
}

function parseUrlState(params: URLSearchParams): ItemsPageUrlState {
  const rawTab = (params.get('tab') ?? '').trim().toLowerCase()
  const tab: ItemsPageTab = rawTab === 'tm' ? 'tm' : 'items'

  const rawView = (params.get('view') ?? '').trim().toLowerCase()
  const hasExplicitView = rawView === 'grid' || rawView === 'list'
  const view: ItemsViewMode = hasExplicitView
    ? (rawView as ItemsViewMode)
    : readStoredItemsViewMode()

  const q = params.get('q') ?? ''

  const rawCat = (params.get('cat') ?? '').trim().toLowerCase()
  let cat: ItemCategoryFilter = VALID_CATEGORIES.has(rawCat)
    ? (rawCat as ItemCategoryFilter)
    : 'all'

  // 兼容旧链接 feature=wild / boss / berry / evolution
  const rawFeature = (params.get('feature') ?? '').trim().toLowerCase()
  const rawAcq = (params.get('acq') ?? '').trim().toLowerCase()
  let acq: AcquisitionFilterKey = VALID_ACQ_FILTERS.has(rawAcq)
    ? (rawAcq as AcquisitionFilterKey)
    : 'all'
  let bossOnly = params.get('boss') === '1'
  const onlyOwn = params.get('onlyOwn') === '1'

  if (rawFeature === 'wild' && acq === 'all') {
    acq = 'wild'
  } else if (rawFeature === 'boss') {
    bossOnly = true
  } else if (rawFeature === 'berry' && cat === 'all') {
    cat = 'berry'
  } else if (rawFeature === 'evolution' && cat === 'all') {
    cat = 'evolution'
  }

  const rawGen = (params.get('gen') ?? '').trim()
  const genNum = Number.parseInt(rawGen, 10)
  const gen = Number.isFinite(genNum) && genNum >= 1 && genNum <= 9 && String(genNum) === rawGen
    ? rawGen
    : 'all'

  const group = (params.get('group') ?? '').trim() || 'all'

  const rawKind = (params.get('kind') ?? '').trim().toUpperCase()
  const kind: TmKindFilter = VALID_TM_KINDS.has(rawKind) ? (rawKind as TmKindFilter) : 'all'

  const tmId = (params.get('tmId') ?? '').trim()

  const rawSort = (params.get('sort') ?? '').trim().toLowerCase()
  const sort: ItemSortKey = VALID_SORTS.has(rawSort) ? (rawSort as ItemSortKey) : 'default'

  const rawPage = Number.parseInt(params.get('page') ?? '', 10)
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1

  return {
    tab,
    view,
    hasExplicitView,
    q,
    cat,
    acq,
    bossOnly,
    onlyOwn,
    gen,
    group,
    kind,
    tmId,
    sort,
    page,
  }
}

function buildUrlParams(state: Omit<ItemsPageUrlState, 'hasExplicitView'>): URLSearchParams {
  const params = new URLSearchParams()
  if (state.tab !== 'items') params.set('tab', state.tab)
  const trimmedQ = state.q.trim()
  if (trimmedQ) params.set('q', trimmedQ)
  if (state.gen !== 'all') params.set('gen', state.gen)

  if (state.tab === 'items') {
    if (state.view === 'list') params.set('view', 'list')
    if (state.cat !== 'all') params.set('cat', state.cat)
    if (state.acq !== 'all') params.set('acq', state.acq)
    if (state.bossOnly) params.set('boss', '1')
    if (state.onlyOwn) params.set('onlyOwn', '1')
    if (state.sort !== 'default') params.set('sort', state.sort)
  } else {
    if (state.group !== 'all') params.set('group', state.group)
    if (state.kind !== 'all') params.set('kind', state.kind)
    if (state.tmId) params.set('tmId', state.tmId)
  }

  if (state.page > 1) params.set('page', String(state.page))
  return params
}

function formatMoveMetric(raw: string | undefined): string {
  const cleaned = (raw ?? '').trim()
  if (!cleaned || cleaned === '-' || cleaned === '—' || cleaned === '变化') return '—'
  return cleaned
}

function countUniqueTmMoves(entries: readonly TmCatalogEntry[]): number {
  if (entries.length === 0) return 0
  const seen = new Set<string>()
  for (const entry of entries) {
    if (entry.moveId > 0) {
      seen.add(`id:${entry.moveId}`)
    } else if (entry.moveNameZh) {
      seen.add(`name:${entry.moveNameZh}`)
    }
  }
  return seen.size
}

export function ItemsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { openItem } = useItemDialog()
  const hasItemProvider = useHasItemDialogProvider()
  const { openMove } = useMoveDialog()
  const { versionInfo: currentGameVersion } = useGameContext()

  const initial = useMemo(() => parseUrlState(searchParams), [])
  const [tab, setTab] = useState<ItemsPageTab>(initial.tab)
  const [viewMode, setViewMode] = useState<ItemsViewMode>(initial.view)
  const [listShowAll, setListShowAll] = useState<boolean>(false)
  const [query, setQuery] = useState<string>(initial.q)
  const [catFilter, setCatFilter] = useState<ItemCategoryFilter>(initial.cat)
  const [acqFilter, setAcqFilter] = useState<AcquisitionFilterKey>(initial.acq)
  const [bossOnly, setBossOnly] = useState<boolean>(initial.bossOnly)
  const [onlyOwn, setOnlyOwn] = useState<boolean>(initial.onlyOwn)
  const [genFilter, setGenFilter] = useState<string>(initial.gen)
  const [groupFilter, setGroupFilter] = useState<string>(initial.group)
  const [tmKindFilter, setTmKindFilter] = useState<TmKindFilter>(initial.kind)
  const [highlightedTmId, setHighlightedTmId] = useState<string>(initial.tmId)
  const [highlightScrollNonce, setHighlightScrollNonce] = useState<number>(initial.tmId ? 1 : 0)
  const [sortBy, setSortBy] = useState<ItemSortKey>(initial.sort)
  const [page, setPage] = useState<number>(initial.page)
  const [pagePickerOpen, setPagePickerOpen] = useState(false)
  const [filterSheetOpen, setFilterSheetOpen] = useState(false)
  const isAndroid = isAndroidApp()

  // 外层未挂载全局 Provider 时的局部兜底弹窗状态
  const [fallbackDialogOpen, setFallbackDialogOpen] = useState(false)
  const [fallbackItemQuery, setFallbackItemQuery] = useState<string | null>(null)

  const [itemsDataset, setItemsDataset] = useState<ItemsDataset | null>(null)
  const [tmDataset, setTmDataset] = useState<TmCatalogDataset | null>(null)
  const [acqDataset, setAcqDataset] = useState<ItemAcquisitionsDataset | null>(() =>
    getCachedItemAcquisitions(),
  )
  const [acqStatus, setAcqStatus] = useState<AcquisitionLoadStatus>(() =>
    getCachedItemAcquisitions() ? 'ready' : 'idle',
  )
  const [movesList, setMovesList] = useState<MoveEntryDict[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const lastSearchRef = useRef<string>(searchParams.toString())
  const skipNextUrlWriteRef = useRef<boolean>(false)
  const pagePickerRef = useRef<HTMLElement>(null)
  const highlightedRowRef = useRef<HTMLElement | null>(null)
  const locatedHighlightKeyRef = useRef<string>('')
  const scrolledHighlightKeyRef = useRef<string>('')

  const currentTmGroupRef = useMemo(
    () => getTmGameGroupForVersion(currentGameVersion),
    [currentGameVersion],
  )

  const loadAcq = useCallback(async (force = false) => {
    setAcqStatus('loading')
    try {
      const loaded = await loadItemAcquisitions(force)
      setAcqDataset(loaded)
      setAcqStatus('ready')
    } catch {
      setAcqStatus('error')
    }
  }, [])

  const loadData = useCallback(async (force = false) => {
    setLoading(true)
    setError(null)
    try {
      const [itemsData, tmData] = await Promise.all([
        loadItemsDataset(force),
        loadTmCatalogDataset(force),
      ])
      setItemsDataset(itemsData)
      setTmDataset(tmData)
    } catch (err) {
      setError(err instanceof Error ? err.message : '道具与招式机百科数据加载失败，请重试。')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData(false)
  }, [loadData])

  // 仅在 Tab 1 并行懒加载获取途径数据集（切至 Tab 2 不主动拉取）
  useEffect(() => {
    if (tab !== 'items') return
    const cached = getCachedItemAcquisitions()
    if (cached) {
      setAcqDataset(cached)
      setAcqStatus('ready')
      return
    }
    let cancelled = false
    setAcqStatus('loading')
    void loadItemAcquisitions(false)
      .then((loaded) => {
        if (!cancelled) {
          setAcqDataset(loaded)
          setAcqStatus('ready')
        }
      })
      .catch(() => {
        if (!cancelled) setAcqStatus('error')
      })
    return () => {
      cancelled = true
    }
  }, [tab])

  // Tab 2 懒加载招式百科数据，用于渲染「招式参数」合并列（不阻塞首屏）
  useEffect(() => {
    if (tab !== 'tm' || movesList !== null) return
    let cancelled = false
    loadMovesList()
      .then((list) => {
        if (!cancelled) setMovesList(list)
      })
      .catch(() => {
        // 招式参数为增强展示，静默降级为占位符，不阻断招式机总库正常浏览
      })
    return () => {
      cancelled = true
    }
  }, [tab, movesList])

  // 响应外部 URL 变更（如从招式详情弹窗点击单条招式机直达 /items?tab=tm&gen=9&group=...&q=TM149&tmId=...）
  useEffect(() => {
    const currentStr = searchParams.toString()
    if (currentStr === lastSearchRef.current) return
    lastSearchRef.current = currentStr
    skipNextUrlWriteRef.current = true
    const parsed = parseUrlState(searchParams)
    setTab(parsed.tab)
    if (parsed.hasExplicitView) {
      setViewMode(parsed.view)
      writeStoredItemsViewMode(parsed.view)
    }
    setQuery(parsed.q)
    setCatFilter(parsed.cat)
    setAcqFilter(parsed.acq)
    setBossOnly(parsed.bossOnly)
    setOnlyOwn(parsed.onlyOwn)
    setGenFilter(parsed.gen)
    setGroupFilter(parsed.group)
    setTmKindFilter(parsed.kind)
    setHighlightedTmId(parsed.tmId)
    if (parsed.tmId) {
      setHighlightScrollNonce((prev) => prev + 1)
    }
    setSortBy(parsed.sort)
    setPage(parsed.page)
    setPagePickerOpen(false)
  }, [searchParams])

  // 本地筛选状态双向同步回 URL
  useEffect(() => {
    if (skipNextUrlWriteRef.current) {
      skipNextUrlWriteRef.current = false
      return
    }
    const nextParams = buildUrlParams({
      tab,
      view: viewMode,
      q: query,
      cat: catFilter,
      acq: acqFilter,
      bossOnly,
      onlyOwn,
      gen: genFilter,
      group: groupFilter,
      kind: tmKindFilter,
      tmId: tab === 'tm' ? highlightedTmId : '',
      sort: sortBy,
      page,
    })
    const nextStr = nextParams.toString()
    if (nextStr !== searchParams.toString()) {
      lastSearchRef.current = nextStr
      setSearchParams(nextParams, { replace: true })
    }
  }, [
    tab,
    viewMode,
    query,
    catFilter,
    acqFilter,
    bossOnly,
    onlyOwn,
    genFilter,
    groupFilter,
    tmKindFilter,
    highlightedTmId,
    sortBy,
    page,
    searchParams,
    setSearchParams,
  ])

  useEffect(() => {
    if (!highlightedTmId) {
      locatedHighlightKeyRef.current = ''
      scrolledHighlightKeyRef.current = ''
    }
  }, [highlightedTmId])

  useBackHandler(
    pagePickerOpen,
    () => {
      setPagePickerOpen(false)
      return true
    },
    { priority: 10, id: 'items-page-picker' },
  )

  // 分页弹层外部点击或 Esc 关闭
  useEffect(() => {
    if (!pagePickerOpen) return
    const handlePointerDown = (e: MouseEvent) => {
      if (pagePickerRef.current && !pagePickerRef.current.contains(e.target as Node)) {
        setPagePickerOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPagePickerOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [pagePickerOpen])

  const handleOpenItemDetail = useCallback(
    (nameOrId: string) => {
      if (hasItemProvider) {
        openItem(nameOrId)
      } else {
        setFallbackItemQuery(nameOrId)
        setFallbackDialogOpen(true)
      }
    },
    [hasItemProvider, openItem],
  )

  const clearTmHighlight = useCallback(() => {
    setHighlightedTmId('')
  }, [])

  const handleTabChange = useCallback((nextTab: ItemsPageTab) => {
    setTab(nextTab)
    setPage(1)
    setPagePickerOpen(false)
    if (nextTab !== 'tm') {
      setHighlightedTmId('')
    }
  }, [])

  const handleViewModeChange = useCallback((nextMode: ItemsViewMode) => {
    setViewMode(nextMode)
    writeStoredItemsViewMode(nextMode)
    setPage(1)
    setPagePickerOpen(false)
  }, [])

  const handleListSortChange = useCallback((nextSort: ItemSortKey) => {
    setSortBy(nextSort)
    setPage(1)
  }, [])

  const handleSelectCategoryQuick = useCallback((nextCat: ItemCategory) => {
    setCatFilter(nextCat)
    setPage(1)
  }, [])

  const handleShopClickFromPreview = useCallback((shopKey: string) => {
    setTab('items')
    setQuery(shopKey)
    setCatFilter('all')
    setAcqFilter('all')
    setPage(1)
  }, [])

  // ---------------- 世代选项（按口径拆分：道具初登场世代 vs 招式机作品版本世代） ----------------
  const itemGenOptions = useMemo<GlassSelectOption[]>(() => {
    const list: GlassSelectOption[] = [{ value: 'all', label: '初登场：全部世代' }]
    for (let g = 1; g <= 9; g += 1) {
      const region = getGenRegion(g)
      list.push({
        value: String(g),
        label: region ? `初登场 · ${getGenLabel(g)}（${region}）` : `初登场 · ${getGenLabel(g)}`,
      })
    }
    return list
  }, [])

  const tmGenOptions = useMemo<GlassSelectOption[]>(() => {
    const list: GlassSelectOption[] = [{ value: 'all', label: '版本世代：全部' }]
    for (let g = 1; g <= 9; g += 1) {
      const region = getGenRegion(g)
      list.push({
        value: String(g),
        label: region ? `版本 · ${getGenLabel(g)}（${region}）` : `版本 · ${getGenLabel(g)}`,
      })
    }
    return list
  }, [])

  // ---------------- Tab 1：道具与树果筛选 ----------------
  const allItems = itemsDataset?.items ?? []
  const acqDerived = useMemo(
    () => (acqDataset ? getAcquisitionDerivedIndex(acqDataset) : null),
    [acqDataset],
  )
  const effectiveVersionId = currentGameVersion?.id ?? null
  const effectiveOnlyOwn = Boolean(onlyOwn && effectiveVersionId)

  const matchesAcqAndFlags = useCallback(
    (item: ItemEntry, targetAcq: AcquisitionFilterKey, targetBoss: boolean, targetOnlyOwn: boolean) => {
      if (targetBoss && !(item.usedByBossCount && item.usedByBossCount > 0)) {
        return false
      }
      if (targetAcq === 'wild') {
        if (acqDerived) {
          if (!matchesAcquisitionFilter(item.id, 'wild', effectiveVersionId, acqDerived)) {
            return false
          }
        } else if (!(item.wildHolders && item.wildHolders.length > 0)) {
          return false
        }
      } else if (targetAcq !== 'all' && acqDerived) {
        if (!matchesAcquisitionFilter(item.id, targetAcq, effectiveVersionId, acqDerived)) {
          return false
        }
      }
      if (targetOnlyOwn && effectiveVersionId && acqDerived) {
        const rec = acqDataset?.items[item.id]
        const verStatus = resolveItemVersionStatus(item, rec, currentGameVersion!, acqDerived)
        if (verStatus.status === 'unavailable' || verStatus.status === 'counterpart_only') {
          return false
        }
      }
      return true
    },
    [acqDerived, acqDataset, effectiveVersionId, currentGameVersion],
  )

  // 先按搜索词（含商店/地点反查）+ 世代筛选，再计算分类与途径计数
  const itemsBaseMatched = useMemo(() => {
    const q = query.trim()
    const out: Array<{ item: ItemEntry; score: number }> = []
    for (const item of allItems) {
      if (genFilter !== 'all' && String(item.gen ?? '') !== genFilter) continue
      const extraSearch = q && acqDerived ? acqDerived.searchBlobByItem.get(item.id) : undefined
      const score = q ? scoreItemSearch(item, q, extraSearch) : 1
      if (score > 0) out.push({ item, score })
    }
    return out
  }, [allItems, genFilter, query, acqDerived])

  // 竞态防闪跳与防误空态判定
  const needsAcqForStrictFilter =
    acqFilter !== 'all' || effectiveOnlyOwn || sortBy === 'price-asc'
  const isWaitingAcqStrict =
    tab === 'items' && acqStatus === 'loading' && !acqDataset && needsAcqForStrictFilter
  const isWaitingAcqSearch =
    tab === 'items' &&
    acqStatus === 'loading' &&
    !acqDataset &&
    query.trim().length > 0 &&
    itemsBaseMatched.length === 0

  const categoryCounts = useMemo<Record<ItemCategoryFilter, number>>(() => {
    const counts: Record<ItemCategoryFilter, number> = {
      all: 0,
      pokeball: 0,
      berry: 0,
      battle: 0,
      evolution: 0,
      breeding: 0,
      vitamin: 0,
      medicine: 0,
      treasure: 0,
      other: 0,
    }
    for (const { item } of itemsBaseMatched) {
      if (!matchesAcqAndFlags(item, acqFilter, bossOnly, effectiveOnlyOwn)) continue
      counts.all += 1
      counts[item.category] = (counts[item.category] ?? 0) + 1
    }
    return counts
  }, [itemsBaseMatched, matchesAcqAndFlags, acqFilter, bossOnly, effectiveOnlyOwn])

  const acqCounts = useMemo<Record<AcquisitionFilterKey, number>>(() => {
    const counts: Record<AcquisitionFilterKey, number> = {
      all: 0,
      shop: 0,
      exchange: 0,
      pickup: 0,
      repeatable: 0,
      wild: 0,
    }
    for (const { item } of itemsBaseMatched) {
      if (catFilter !== 'all' && item.category !== catFilter) continue
      if (bossOnly && !(item.usedByBossCount && item.usedByBossCount > 0)) continue
      if (effectiveOnlyOwn && currentGameVersion && acqDerived) {
        const rec = acqDataset?.items[item.id]
        const verStatus = resolveItemVersionStatus(item, rec, currentGameVersion, acqDerived)
        if (verStatus.status === 'unavailable' || verStatus.status === 'counterpart_only') {
          continue
        }
      }
      counts.all += 1
      if (acqDerived) {
        if (matchesAcquisitionFilter(item.id, 'shop', effectiveVersionId, acqDerived)) counts.shop += 1
        if (matchesAcquisitionFilter(item.id, 'exchange', effectiveVersionId, acqDerived)) counts.exchange += 1
        if (matchesAcquisitionFilter(item.id, 'pickup', effectiveVersionId, acqDerived)) counts.pickup += 1
        if (matchesAcquisitionFilter(item.id, 'repeatable', effectiveVersionId, acqDerived)) counts.repeatable += 1
        if (matchesAcquisitionFilter(item.id, 'wild', effectiveVersionId, acqDerived)) counts.wild += 1
      } else if (item.wildHolders && item.wildHolders.length > 0) {
        counts.wild += 1
      }
    }
    return counts
  }, [itemsBaseMatched, catFilter, bossOnly, effectiveOnlyOwn, currentGameVersion, acqDerived, acqDataset, effectiveVersionId])

  const ownVersionCount = useMemo(() => {
    if (!currentGameVersion || !acqDerived || !acqDataset) return 0
    let count = 0
    for (const { item } of itemsBaseMatched) {
      if (catFilter !== 'all' && item.category !== catFilter) continue
      const rec = acqDataset.items[item.id]
      const vs = resolveItemVersionStatus(item, rec, currentGameVersion, acqDerived)
      if (vs.status !== 'unavailable' && vs.status !== 'counterpart_only') count += 1
    }
    return count
  }, [itemsBaseMatched, catFilter, currentGameVersion, acqDerived, acqDataset])

  const categoryRank = useMemo(
    () => new Map<ItemCategory, number>(ITEM_CATEGORY_ORDER.map((c, idx) => [c, idx])),
    [],
  )

  const filteredItems = useMemo(() => {
    const hasQuery = query.trim().length > 0
    const list = itemsBaseMatched.filter(
      ({ item }) =>
        (catFilter === 'all' || item.category === catFilter) &&
        matchesAcqAndFlags(item, acqFilter, bossOnly, effectiveOnlyOwn),
    )

    list.sort((a, b) => {
      if (hasQuery && sortBy === 'default' && b.score !== a.score) {
        return b.score - a.score
      }
      const ia = a.item
      const ib = b.item
      switch (sortBy) {
        case 'price-asc': {
          if (acqDerived) {
            return compareItemsByPriceAsc(ia, ib, effectiveVersionId, acqDerived)
          }
          return ia.nameZh.localeCompare(ib.nameZh, 'zh-Hans-CN')
        }
        case 'boss-desc': {
          const diff = (ib.usedByBossCount ?? 0) - (ia.usedByBossCount ?? 0)
          if (diff !== 0) return diff
          return ia.nameZh.localeCompare(ib.nameZh, 'zh-Hans-CN')
        }
        case 'wild-desc': {
          const diff = (ib.wildHolders?.length ?? 0) - (ia.wildHolders?.length ?? 0)
          if (diff !== 0) return diff
          return ia.nameZh.localeCompare(ib.nameZh, 'zh-Hans-CN')
        }
        case 'fling-desc': {
          const diff = (ib.flingPower ?? -1) - (ia.flingPower ?? -1)
          if (diff !== 0) return diff
          return ia.nameZh.localeCompare(ib.nameZh, 'zh-Hans-CN')
        }
        case 'gen-asc': {
          const diff = (ia.gen ?? 99) - (ib.gen ?? 99)
          if (diff !== 0) return diff
          return ia.nameZh.localeCompare(ib.nameZh, 'zh-Hans-CN')
        }
        case 'gen-desc': {
          const diff = (ib.gen ?? 0) - (ia.gen ?? 0)
          if (diff !== 0) return diff
          return ia.nameZh.localeCompare(ib.nameZh, 'zh-Hans-CN')
        }
        case 'default':
        default: {
          const rankDiff =
            (categoryRank.get(ia.category) ?? 99) - (categoryRank.get(ib.category) ?? 99)
          if (rankDiff !== 0) return rankDiff
          const bossDiff = (ib.usedByBossCount ?? 0) - (ia.usedByBossCount ?? 0)
          if (bossDiff !== 0) return bossDiff
          return ia.nameZh.localeCompare(ib.nameZh, 'zh-Hans-CN')
        }
      }
    })

    return list.map((row) => row.item)
  }, [
    itemsBaseMatched,
    catFilter,
    matchesAcqAndFlags,
    acqFilter,
    bossOnly,
    effectiveOnlyOwn,
    sortBy,
    query,
    categoryRank,
    acqDerived,
    effectiveVersionId,
  ])

  const getMatchedAcqHint = useCallback(
    (itemId: string) =>
      findMatchedAcquisitionHint(itemId, query, acqDataset, effectiveVersionId),
    [query, acqDataset, effectiveVersionId],
  )

  // 空态跨 Tab 引导：在 Tab 1 搜不到道具时，探测招式机总库是否命中
  const crossTabTmMatchCount = useMemo(() => {
    const q = query.trim()
    if (tab !== 'items' || !q || filteredItems.length > 0 || !tmDataset) return 0
    let count = 0
    for (const e of tmDataset.entries) {
      if (scoreTmSearch(e, q) > 0) count += 1
    }
    return count
  }, [tab, query, filteredItems.length, tmDataset])

  // ---------------- Tab 2：全世代招式机筛选 ----------------
  const allTmEntries = tmDataset?.entries ?? []
  const allTmGroups = tmDataset?.generations ?? []

  const visibleTmGroups = useMemo(() => {
    if (genFilter === 'all') return allTmGroups
    const gNum = Number.parseInt(genFilter, 10)
    return allTmGroups.filter((g) => g.gen === gNum)
  }, [allTmGroups, genFilter])

  // 当切换世代导致当前 groupFilter 不在该世代中时，视觉与筛选自动降级为 'all'
  const effectiveGroupFilter = useMemo(() => {
    if (groupFilter === 'all') return 'all'
    return visibleTmGroups.some((g) => g.gameGroup === groupFilter) ? groupFilter : 'all'
  }, [groupFilter, visibleTmGroups])

  const tmBaseMatched = useMemo(() => {
    const q = query.trim()
    const out: Array<{ entry: TmCatalogEntry; score: number }> = []
    for (const entry of allTmEntries) {
      if (genFilter !== 'all' && String(entry.gen) !== genFilter) continue
      if (effectiveGroupFilter !== 'all' && entry.gameGroup !== effectiveGroupFilter) continue
      const score = q ? scoreTmSearch(entry, q) : 1
      if (score > 0) out.push({ entry, score })
    }
    return out
  }, [allTmEntries, genFilter, effectiveGroupFilter, query])

  const tmKindCounts = useMemo<Record<TmKindFilter, number>>(() => {
    let tm = 0
    let tr = 0
    let hm = 0
    for (const { entry } of tmBaseMatched) {
      if (entry.kind === 'TM') tm += 1
      else if (entry.kind === 'TR') tr += 1
      else if (entry.kind === 'HM') hm += 1
    }
    return { all: tmBaseMatched.length, TM: tm, TR: tr, HM: hm }
  }, [tmBaseMatched])

  const filteredTmEntries = useMemo(() => {
    const hasQuery = query.trim().length > 0
    const list =
      tmKindFilter === 'all'
        ? [...tmBaseMatched]
        : tmBaseMatched.filter(({ entry }) => entry.kind === tmKindFilter)

    const kindRank: Record<TmKind, number> = { TM: 0, TR: 1, HM: 2 }
    list.sort((a, b) => {
      if (hasQuery && b.score !== a.score) return b.score - a.score
      const ea = a.entry
      const eb = b.entry
      if (eb.gen !== ea.gen) return eb.gen - ea.gen
      if (ea.gameGroup !== eb.gameGroup) return ea.gameGroup.localeCompare(eb.gameGroup, 'zh-Hans-CN')
      if (kindRank[ea.kind] !== kindRank[eb.kind]) return kindRank[ea.kind] - kindRank[eb.kind]
      if (ea.number !== eb.number) return ea.number - eb.number
      return ea.code.localeCompare(eb.code)
    })

    return list.map((row) => row.entry)
  }, [tmBaseMatched, tmKindFilter, query])

  const totalUniqueMoveCount = useMemo(() => countUniqueTmMoves(allTmEntries), [allTmEntries])
  const uniqueMoveCount = useMemo(
    () => countUniqueTmMoves(filteredTmEntries),
    [filteredTmEntries],
  )

  const isViewingCurrentGameGroup = Boolean(
    currentTmGroupRef &&
      genFilter === String(currentTmGroupRef.gen) &&
      effectiveGroupFilter === currentTmGroupRef.gameGroup,
  )

  // ---------------- 统一分页计算 ----------------
  const activeTotalCount = tab === 'items' ? filteredItems.length : filteredTmEntries.length
  const effectiveItemsPageSize =
    viewMode === 'list'
      ? listShowAll
        ? Math.max(1, filteredItems.length)
        : ITEMS_LIST_PAGE_SIZE
      : ITEMS_GRID_PAGE_SIZE
  const pageSize = tab === 'items' ? effectiveItemsPageSize : TM_PAGE_SIZE
  const totalPages = Math.max(1, Math.ceil(activeTotalCount / pageSize))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const listOffsetIndex =
    tab === 'items' && viewMode === 'list' && !listShowAll ? (safePage - 1) * pageSize : 0

  const pagedItems = useMemo(() => {
    if (tab !== 'items') return []
    if (viewMode === 'list' && listShowAll) return filteredItems
    const start = (safePage - 1) * effectiveItemsPageSize
    return filteredItems.slice(start, start + effectiveItemsPageSize)
  }, [tab, filteredItems, viewMode, listShowAll, safePage, effectiveItemsPageSize])

  const getItemsPageRangeLabel = useCallback(
    (targetPage: number) =>
      formatItemPageRangeLabel(filteredItems, targetPage, effectiveItemsPageSize),
    [filteredItems, effectiveItemsPageSize],
  )

  const pagedTms = useMemo(() => {
    if (tab !== 'tm') return []
    const start = (safePage - 1) * TM_PAGE_SIZE
    return filteredTmEntries.slice(start, start + TM_PAGE_SIZE)
  }, [tab, filteredTmEntries, safePage])

  // 命中 URL tmId 时自动定位到所在页码（不干扰用户后续主动翻页）
  useEffect(() => {
    if (tab !== 'tm' || !highlightedTmId || loading || filteredTmEntries.length === 0) return
    const locateKey = `${highlightedTmId}:${highlightScrollNonce}`
    if (locatedHighlightKeyRef.current === locateKey) return
    const targetIdx = filteredTmEntries.findIndex((entry) => entry.id === highlightedTmId)
    locatedHighlightKeyRef.current = locateKey
    if (targetIdx < 0) return
    const targetPage = Math.floor(targetIdx / TM_PAGE_SIZE) + 1
    if (page !== targetPage) {
      setPage(targetPage)
    }
  }, [tab, highlightedTmId, highlightScrollNonce, loading, filteredTmEntries, page])

  // 高亮行在当前页渲染就绪后平滑滚入视口中央
  useEffect(() => {
    if (tab !== 'tm' || !highlightedTmId || loading) return
    const scrollKey = `${highlightedTmId}:${highlightScrollNonce}`
    if (scrolledHighlightKeyRef.current === scrollKey) return
    if (!pagedTms.some((entry) => entry.id === highlightedTmId)) return
    const rowEl = highlightedRowRef.current
    if (!rowEl) return
    scrolledHighlightKeyRef.current = scrollKey
    if (typeof rowEl.scrollIntoView === 'function') {
      rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [tab, highlightedTmId, highlightScrollNonce, loading, pagedTms])

  const hasActiveFilters =
    tab === 'items'
      ? Boolean(
          query.trim() ||
            catFilter !== 'all' ||
            acqFilter !== 'all' ||
            bossOnly ||
            onlyOwn ||
            genFilter !== 'all' ||
            sortBy !== 'default',
        )
      : Boolean(
          query.trim() ||
            genFilter !== 'all' ||
            effectiveGroupFilter !== 'all' ||
            tmKindFilter !== 'all',
        )

  const handleResetFilters = useCallback(() => {
    setQuery('')
    setGenFilter('all')
    if (tab === 'items') {
      setCatFilter('all')
      setAcqFilter('all')
      setBossOnly(false)
      setOnlyOwn(false)
      setSortBy('default')
    } else {
      setGroupFilter('all')
      setTmKindFilter('all')
      setHighlightedTmId('')
    }
    setPage(1)
    setPagePickerOpen(false)
  }, [tab])

  const handlePageChange = useCallback((nextPage: number) => {
    setPage(nextPage)
    setPagePickerOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  const handleScrubberPageChange = useCallback((nextPage: number) => {
    setPage(nextPage)
    setPagePickerOpen(false)
  }, [])

  const handleResetAndroidSheet = useCallback(() => {
    setGenFilter('all')
    if (tab === 'items') {
      setCatFilter('all')
      setAcqFilter('all')
      setBossOnly(false)
      setOnlyOwn(false)
      setSortBy('default')
    } else {
      setGroupFilter('all')
      setTmKindFilter('all')
      setHighlightedTmId('')
    }
    setPage(1)
    setPagePickerOpen(false)
  }, [tab])

  const currentItemSortLabel =
    ITEM_SORT_OPTIONS.find((opt) => opt.value === sortBy)?.label ?? '分类默认排序'

  const androidActiveChips = useMemo(() => {
    if (!isAndroid) return [] as Array<{ key: string; label: ReactNode; onClear: () => void }>
    const chips: Array<{ key: string; label: ReactNode; onClear: () => void }> = []
    if (tab === 'items') {
      if (effectiveOnlyOwn && currentGameVersion) {
        chips.push({
          key: 'onlyOwn',
          label: `仅《${currentGameVersion.shortName}》可得`,
          onClear: () => {
            setOnlyOwn(false)
            setPage(1)
          },
        })
      }
      if (catFilter !== 'all') {
        chips.push({
          key: 'cat',
          label: ITEM_CATEGORY_LABELS[catFilter],
          onClear: () => {
            setCatFilter('all')
            setPage(1)
          },
        })
      }
      if (acqFilter !== 'all') {
        const meta = ITEM_ACQ_OPTIONS.find((o) => o.value === acqFilter)
        chips.push({
          key: 'acq',
          label: meta?.label ?? acqFilter,
          onClear: () => {
            setAcqFilter('all')
            setPage(1)
          },
        })
      }
      if (bossOnly) {
        chips.push({
          key: 'boss',
          label: 'Boss 常用',
          onClear: () => {
            setBossOnly(false)
            setPage(1)
          },
        })
      }
      if (genFilter !== 'all') {
        chips.push({
          key: 'gen',
          label: `第 ${genFilter} 代`,
          onClear: () => {
            setGenFilter('all')
            setPage(1)
          },
        })
      }
      if (sortBy !== 'default') {
        chips.push({
          key: 'sort',
          label: currentItemSortLabel,
          onClear: () => {
            setSortBy('default')
            setPage(1)
          },
        })
      }
    } else {
      if (effectiveGroupFilter !== 'all') {
        chips.push({
          key: 'group',
          label: effectiveGroupFilter,
          onClear: () => {
            setGroupFilter('all')
            setPage(1)
            clearTmHighlight()
          },
        })
      } else if (genFilter !== 'all') {
        chips.push({
          key: 'gen',
          label: `第 ${genFilter} 代`,
          onClear: () => {
            setGenFilter('all')
            setPage(1)
            clearTmHighlight()
          },
        })
      }
      if (tmKindFilter !== 'all') {
        chips.push({
          key: 'kind',
          label: tmKindFilter,
          onClear: () => {
            setTmKindFilter('all')
            setPage(1)
            clearTmHighlight()
          },
        })
      }
    }
    return chips
  }, [
    isAndroid,
    tab,
    effectiveOnlyOwn,
    currentGameVersion,
    catFilter,
    acqFilter,
    bossOnly,
    genFilter,
    sortBy,
    currentItemSortLabel,
    effectiveGroupFilter,
    tmKindFilter,
    clearTmHighlight,
  ])

  if (isAndroid) {
    const activeFilterCount = androidActiveChips.length
    const showVersionChipInBar =
      tab === 'items' && Boolean(currentGameVersion) && !effectiveOnlyOwn
    const hasChipRow = activeFilterCount > 0 || showVersionChipInBar

    return (
      <div className="flex flex-col gap-2.5">
        {/* 安卓吸顶控制栏：紧凑双段切换 + 单行搜索与筛选角标 + 单行横滑已选胶囊 */}
        <section
          aria-label="道具与招式机导航与筛选"
          className="dex-android-sticky-bar -mx-2.5 -mt-2 border-b border-[var(--dex-border)]/70 bg-[var(--dex-screen-bg)]/95 px-2.5 py-2"
        >
          {/* 双段切换：道具百科 / 招式机总库 */}
          <div
            role="tablist"
            aria-label="道具与招式机视图切换"
            className="grid grid-cols-2 gap-1 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'items'}
              onClick={() => handleTabChange('items')}
              className={`inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-bold whitespace-nowrap transition-colors ${
                tab === 'items'
                  ? 'bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                  : 'text-[var(--dex-text-muted)]'
              }`}
            >
              <BookOpen className="size-3.5 shrink-0" />
              <span>道具百科</span>
              {itemsDataset && (
                <span
                  className={`lg-num rounded-full px-1.5 py-0 text-[10px] font-semibold ${
                    tab === 'items'
                      ? 'bg-white/20 text-current'
                      : 'bg-black/[0.06] text-[var(--dex-text-muted)] dark:bg-white/10'
                  }`}
                >
                  {itemsDataset.itemCount}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'tm'}
              onClick={() => handleTabChange('tm')}
              className={`inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-bold whitespace-nowrap transition-colors ${
                tab === 'tm'
                  ? 'bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                  : 'text-[var(--dex-text-muted)]'
              }`}
            >
              <Disc3 className="size-3.5 shrink-0" />
              <span>招式机总库</span>
              {tmDataset && (
                <span
                  className={`lg-num rounded-full px-1.5 py-0 text-[10px] font-semibold ${
                    tab === 'tm'
                      ? 'bg-white/20 text-current'
                      : 'bg-black/[0.06] text-[var(--dex-text-muted)] dark:bg-white/10'
                  }`}
                >
                  {tmDataset.entryCount}
                </span>
              )}
            </button>
          </div>

          {/* 单行搜索 + 筛选角标按钮 */}
          {!loading && !error && (
            <div className="mt-2 flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value)
                    setPage(1)
                    if (tab === 'tm') clearTmHighlight()
                  }}
                  placeholder={
                    tab === 'items'
                      ? '搜道具名 / 别名 / 效果 / 商店地点'
                      : '搜 TM149 / 招式名 / 拼音 / 获取地点'
                  }
                  aria-label={tab === 'items' ? '搜索道具与树果百科' : '搜索招式机总库'}
                  className="h-10 w-full rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] pr-8 pl-9 text-sm text-[var(--dex-text)] outline-none placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#3291FF] dark:placeholder:text-slate-400"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('')
                      setPage(1)
                      if (tab === 'tm') clearTmHighlight()
                    }}
                    aria-label="清空搜索词"
                    className="absolute top-1/2 right-2 inline-flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)]"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setFilterSheetOpen(true)}
                aria-label={
                  activeFilterCount > 0 ? `打开筛选抽屉（已选 ${activeFilterCount} 项）` : '打开筛选抽屉'
                }
                className={`inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-2xl border px-3 text-xs font-semibold whitespace-nowrap transition active:scale-[0.98] ${
                  activeFilterCount > 0
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent-soft)] text-[var(--dex-accent-text)]'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                }`}
              >
                <SlidersHorizontal className="size-3.5 shrink-0" />
                <span>筛选</span>
                {activeFilterCount > 0 && (
                  <span className="lg-num inline-flex min-w-4.5 items-center justify-center rounded-full bg-[var(--dex-accent)] px-1 text-[10px] font-bold text-[var(--dex-accent-contrast)]">
                    {activeFilterCount}
                  </span>
                )}
              </button>
            </div>
          )}

          {/* 已选条件单行横滑胶囊 */}
          {!loading && !error && hasChipRow && (
            <div className="android-no-scrollbar mt-2 flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
              {showVersionChipInBar && currentGameVersion && (
                <button
                  type="button"
                  onClick={() => setFilterSheetOpen(true)}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--dex-text)] whitespace-nowrap"
                >
                  <span
                    aria-hidden
                    className="size-1.5 rounded-full"
                    style={{ backgroundColor: currentGameVersion.accentColor }}
                  />
                  <span>《{currentGameVersion.shortName}》</span>
                </button>
              )}
              {androidActiveChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={chip.onClear}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--dex-accent-text)] whitespace-nowrap active:scale-95"
                >
                  <span>{chip.label}</span>
                  <X className="size-3 shrink-0 opacity-75" />
                </button>
              ))}
              {activeFilterCount > 1 && (
                <button
                  type="button"
                  onClick={handleResetAndroidSheet}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--dex-text-muted)] whitespace-nowrap"
                >
                  <RotateCcw className="size-3" />
                  <span>清空</span>
                </button>
              )}
            </div>
          )}
        </section>

        {/* 主体：加载 / 错误 / 道具 / 招式机 */}
        {loading ? (
          <section
            aria-label="正在加载道具与招式机百科"
            className="flex min-h-60 flex-col items-center justify-center gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-6 text-center"
          >
            <Package className="size-7 animate-pulse text-sky-500/80" />
            <p className="text-sm font-semibold text-[var(--dex-text)]">
              正在加载全世代道具与招式机总库…
            </p>
          </section>
        ) : error ? (
          <section
            aria-label="道具与招式机百科加载失败"
            className="flex min-h-52 flex-col items-center justify-center gap-3 rounded-2xl border border-rose-300/70 bg-rose-50/75 p-6 text-center dark:border-rose-500/40 dark:bg-rose-950/35"
          >
            <p className="text-sm font-bold text-rose-900 dark:text-rose-100">{error}</p>
            <button
              type="button"
              onClick={() => void loadData(true)}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--dex-accent)] px-4 text-xs font-semibold text-[var(--dex-accent-contrast)] whitespace-nowrap"
            >
              <RefreshCw className="size-3.5" />
              重新加载
            </button>
          </section>
        ) : tab === 'items' ? (
          <>
            {/* 极简统计微行 */}
            <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] text-[var(--dex-text-muted)]">
              <span className="lg-num truncate">
                共 <strong className="text-[var(--dex-text)]">{filteredItems.length}</strong> /{' '}
                {allItems.length} 项
                {totalPages > 1 ? ` · 第 ${safePage}/${totalPages} 页` : ''}
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                {acqStatus === 'error' && (
                  <button
                    type="button"
                    onClick={() => void loadAcq(true)}
                    className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-rose-800 whitespace-nowrap dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-200"
                  >
                    <RefreshCw className="size-2.5" />
                    重试途径
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleViewModeChange(viewMode === 'grid' ? 'list' : 'grid')}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--dex-text)] whitespace-nowrap"
                >
                  {viewMode === 'grid' ? (
                    <>
                      <List className="size-3" />
                      <span>切列表</span>
                    </>
                  ) : (
                    <>
                      <LayoutGrid className="size-3" />
                      <span>切卡片</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {isWaitingAcqStrict ? (
              <section
                aria-label="正在加载获取途径筛选索引"
                className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
              >
                {Array.from({ length: 6 }, (_, idx) => (
                  <div
                    key={idx}
                    className="h-32 animate-pulse rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/75"
                  />
                ))}
              </section>
            ) : isWaitingAcqSearch ? (
              <section
                aria-label="正在检索获取途径索引"
                className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-4 py-10 text-center"
              >
                <Search className="size-6 animate-pulse text-sky-500/80" />
                <p className="text-xs font-semibold text-[var(--dex-text)]">
                  正在检索商店与获取地点索引…
                </p>
              </section>
            ) : filteredItems.length === 0 ? (
              <section
                aria-label="无匹配道具"
                className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-4 py-10 text-center"
              >
                <Package className="size-7 text-[var(--dex-text-muted)]/60" />
                <p className="text-sm font-semibold text-[var(--dex-text)]">
                  未找到符合条件的道具或树果
                </p>
                <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                  {crossTabTmMatchCount > 0 && (
                    <button
                      type="button"
                      onClick={() => handleTabChange('tm')}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-violet-300/85 bg-violet-50 px-3.5 text-xs font-semibold text-violet-900 whitespace-nowrap dark:border-violet-500/40 dark:bg-violet-500/15 dark:text-violet-200"
                    >
                      <Disc3 className="size-3.5" />
                      在招式机中查 {crossTabTmMatchCount} 条 →
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-sky-300/80 bg-sky-50 px-3.5 text-xs font-semibold text-sky-800 whitespace-nowrap dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200"
                  >
                    <RotateCcw className="size-3.5" />
                    清空筛选
                  </button>
                </div>
              </section>
            ) : viewMode === 'list' ? (
              <ItemListPreview
                items={pagedItems}
                totalMatchedCount={filteredItems.length}
                offsetIndex={listOffsetIndex}
                categoryTotalCounts={categoryCounts}
                sortBy={sortBy}
                hasQuery={Boolean(query.trim())}
                onSortChange={handleListSortChange}
                onOpenDetailDialog={handleOpenItemDetail}
                onSelectCategory={handleSelectCategoryQuick}
                acquisitions={acqDataset}
                acqStatus={acqStatus}
                currentGameVersion={currentGameVersion}
                onRetryAcquisitions={() => void loadAcq(true)}
                onShopClick={handleShopClickFromPreview}
                matchedHintFn={getMatchedAcqHint}
              />
            ) : (
              <section aria-label="道具与树果卡片网格">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {pagedItems.map((item) => {
                    const visual = ITEM_CATEGORY_VISUALS[item.category]
                    const wildCount = item.wildHolders?.length ?? 0
                    const bossCount = item.usedByBossCount ?? 0
                    const matchedHint = query.trim() ? getMatchedAcqHint(item.id) : null
                    let footText = ''
                    let footClass = 'text-[var(--dex-text-muted)]'
                    if (matchedHint) {
                      footText = `命中：${matchedHint}`
                      footClass = 'text-sky-700 dark:text-sky-300 font-semibold'
                    } else if (acqDerived && acqDataset) {
                      const rec = acqDataset.items[item.id]
                      if (currentGameVersion) {
                        const vs = resolveItemVersionStatus(item, rec, currentGameVersion, acqDerived)
                        if (vs.status === 'buyable') {
                          const p = vs.summary?.bestBuyPrice
                          footText = p
                            ? `${p.location} ${formatPrice(p.price, p.currency)}`
                            : `《${currentGameVersion.shortName}》可重复获取`
                          footClass = 'text-emerald-700 dark:text-emerald-300 font-semibold'
                        } else if (vs.status === 'limited') {
                          footText = `《${currentGameVersion.shortName}》限量获取`
                          footClass = 'text-amber-700 dark:text-amber-300 font-semibold'
                        } else if (vs.status === 'dlc_only') {
                          footText = `《${currentGameVersion.shortName}》需 DLC`
                          footClass = 'text-violet-700 dark:text-violet-300 font-semibold'
                        } else if (vs.status === 'counterpart_only') {
                          footText = vs.headline.split(' · ')[0]
                          footClass = 'text-orange-700 dark:text-orange-300 font-semibold'
                        } else {
                          footText = `《${currentGameVersion.shortName}》暂未收录`
                        }
                      } else {
                        const lp = acqDerived.latestPriceByItem.get(item.id)
                        const lg = acqDerived.latestAvailableGenByItem.get(item.id)
                        const parts: string[] = []
                        if (lp) parts.push(`${formatPrice(lp.price, lp.currency)} · ${lp.location}`)
                        else if (lg) parts.push(`最新 G${lg} 有记录`)
                        if (wildCount > 0) parts.push(`野生 ${wildCount}`)
                        footText = parts.join(' · ')
                      }
                    }

                    return (
                      <article
                        key={item.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`查看道具 ${item.nameZh} 详情`}
                        onClick={() => handleOpenItemDetail(item.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            handleOpenItemDetail(item.id)
                          }
                        }}
                        className="flex cursor-pointer flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-3 text-left transition active:scale-[0.99]"
                      >
                        {/* 图标 + 名称 + 分类与世代 */}
                        <div className="flex items-start gap-2.5">
                          <ItemIcon
                            itemId={item.id}
                            category={item.category}
                            size="md"
                            framed
                            className="!size-10 !rounded-xl shrink-0 [&>img]:!size-7"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1.5">
                              <h2 className="truncate text-[15px] font-bold tracking-tight text-[var(--dex-text)]">
                                {item.nameZh}
                              </h2>
                              {item.gen && item.gen > 0 && (
                                <span className="lg-num shrink-0 rounded-full border border-sky-300/75 bg-sky-50 px-1.5 py-0 text-[10px] font-medium text-sky-800 whitespace-nowrap dark:border-sky-500/35 dark:bg-sky-500/15 dark:text-sky-200">
                                  G{item.gen}
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0 text-[10px] font-semibold whitespace-nowrap ${visual.badgeClass}`}
                              >
                                <span className={`size-1.5 rounded-full ${visual.dotClass}`} />
                                {ITEM_CATEGORY_LABELS[item.category]}
                              </span>
                              {typeof item.flingPower === 'number' && (
                                <span className="lg-num inline-flex items-center gap-0.5 rounded-full border border-orange-300/75 bg-orange-50 px-1.5 py-0 text-[10px] font-semibold text-orange-800 whitespace-nowrap dark:border-orange-500/35 dark:bg-orange-500/15 dark:text-orange-200">
                                  投掷 {item.flingPower}
                                </span>
                              )}
                              {wildCount > 0 && (
                                <span className="lg-num inline-flex items-center rounded-full border border-emerald-300/75 bg-emerald-50 px-1.5 py-0 text-[10px] font-semibold text-emerald-800 whitespace-nowrap dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-200">
                                  野 {wildCount}
                                </span>
                              )}
                              {bossCount > 0 && (
                                <span className="lg-num inline-flex items-center rounded-full border border-amber-300/75 bg-amber-50 px-1.5 py-0 text-[10px] font-semibold text-amber-900 whitespace-nowrap dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-200">
                                  B×{bossCount}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <p className="line-clamp-2 text-xs leading-relaxed text-[var(--dex-text-muted)]">
                          {item.desc || item.battleEffect || '点击查看道具完整说明与关联信息。'}
                        </p>

                        <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--dex-border)]/50 pt-1.5 text-[11px]">
                          <span className={`lg-num min-w-0 flex-1 truncate ${footClass}`}>
                            {footText || item.nameEn || item.id}
                          </span>
                          <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-sky-700 whitespace-nowrap dark:text-sky-300">
                            <span>详情</span>
                            <ChevronRight className="size-3.5" />
                          </span>
                        </div>
                      </article>
                    )
                  })}
                </div>
              </section>
            )}
          </>
        ) : (
          <>
            {/* Tab 2：招式机极简统计微行 */}
            <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] text-[var(--dex-text-muted)]">
              <span className="lg-num truncate">
                命中 <strong className="text-[var(--dex-text)]">{filteredTmEntries.length}</strong> 条
                （涵盖 {uniqueMoveCount} 招）
                {filteredTmEntries.length > TM_PAGE_SIZE ? ` · 第 ${safePage}/${totalPages} 页` : ''}
              </span>
              {currentTmGroupRef && (
                <button
                  type="button"
                  onClick={() => {
                    if (isViewingCurrentGameGroup) {
                      setGenFilter('all')
                      setGroupFilter('all')
                    } else {
                      setGenFilter(String(currentTmGroupRef.gen))
                      setGroupFilter(currentTmGroupRef.gameGroup)
                    }
                    setPage(1)
                    clearTmHighlight()
                  }}
                  className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap ${
                    isViewingCurrentGameGroup
                      ? 'border-sky-500 bg-sky-500 text-white'
                      : 'border-sky-300/80 bg-sky-50 text-sky-800 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200'
                  }`}
                >
                  <span>{isViewingCurrentGameGroup ? '已滤当前' : currentTmGroupRef.gameGroup}</span>
                </button>
              )}
            </div>

            {filteredTmEntries.length === 0 ? (
              <section
                aria-label="无匹配招式机"
                className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-4 py-10 text-center"
              >
                <Disc3 className="size-7 text-[var(--dex-text-muted)]/60" />
                <p className="text-sm font-semibold text-[var(--dex-text)]">
                  未找到符合条件的招式机记录
                </p>
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="mt-1 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-sky-300/80 bg-sky-50 px-4 text-xs font-semibold text-sky-800 whitespace-nowrap dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200"
                >
                  <RotateCcw className="size-3.5" />
                  清空全部筛选
                </button>
              </section>
            ) : (
              <section aria-label="全世代招式机列表" className="flex flex-col gap-2">
                {pagedTms.map((entry) => {
                  const isHighlighted = highlightedTmId === entry.id
                  const move = findMoveForTm(entry, movesList)
                  const isCurrentVersionEntry = matchesTmGameVersion(entry, currentGameVersion)
                  const powerText =
                    !move || move.category === '变化' ? '—' : formatMoveMetric(move.power)
                  const accuracyText = move ? formatMoveMetric(move.accuracy) : '—'
                  const ppText = move ? formatMoveMetric(move.pp) : '—'

                  return (
                    <article
                      key={entry.id}
                      ref={
                        isHighlighted
                          ? (el) => {
                              highlightedRowRef.current = el
                            }
                          : undefined
                      }
                      data-highlighted={isHighlighted ? 'true' : undefined}
                      className={`flex flex-col gap-1.5 rounded-2xl border p-3 transition ${
                        isHighlighted
                          ? 'border-sky-400 bg-sky-50/90 ring-1 ring-sky-400/50 dark:border-sky-400/70 dark:bg-sky-500/15'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95'
                      }`}
                    >
                      {/* 第 1 行：TM 编号 + 招式名按钮 + 版本组 */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className={`lg-num inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-bold whitespace-nowrap ${TM_KIND_BADGE_CLASS[entry.kind]}`}
                          >
                            {entry.code}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              openMove(entry.moveId || entry.moveNameZh, { gen: entry.gen })
                            }
                            className="inline-flex min-w-0 cursor-pointer items-center gap-1 text-left text-[15px] font-bold text-[var(--dex-text)] active:text-sky-600"
                          >
                            <span className="truncate">{entry.moveNameZh}</span>
                            <ChevronRight className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                          </button>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {isCurrentVersionEntry && (
                            <span className="rounded-full border border-sky-300/80 bg-sky-50 px-1.5 py-0 text-[10px] font-semibold text-sky-700 whitespace-nowrap dark:border-sky-500/40 dark:bg-sky-500/18 dark:text-sky-200">
                              当前
                            </span>
                          )}
                          <span className="lg-num rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--dex-text-muted)] whitespace-nowrap">
                            G{entry.gen} · {entry.gameGroup}
                          </span>
                        </div>
                      </div>

                      {/* 第 2 行：属性 + 分类 + 威力/命中/PP */}
                      {move && (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <TypeBadge type={move.type} size="sm" />
                            <span
                              className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0 text-[10.5px] font-medium leading-4 whitespace-nowrap ${getCategoryStyle(move.category)}`}
                            >
                              {move.category}
                            </span>
                          </div>
                          <div className="lg-num flex items-center gap-2.5 text-[11px] text-[var(--dex-text-muted)] whitespace-nowrap">
                            <span>
                              威 <strong className="text-[var(--dex-text)]">{powerText}</strong>
                            </span>
                            <span>
                              命 <strong className="text-[var(--dex-text)]">{accuracyText}</strong>
                            </span>
                            <span>
                              PP <strong className="text-[var(--dex-text)]">{ppText}</strong>
                            </span>
                          </div>
                        </div>
                      )}

                      {/* 第 3 行：获取方式 / 制作材料 */}
                      <div
                        className={`text-xs leading-relaxed text-[var(--dex-text-muted)] ${
                          entry.obtainMissing ? 'italic opacity-75' : ''
                        }`}
                      >
                        {entry.obtainMissing ? (
                          <span>{entry.obtain}</span>
                        ) : (
                          <LocationRichText
                            text={entry.obtain}
                            pooledSpans={entry.locSpans}
                            locPool={tmDataset?.locPool}
                            context={{
                              gen: entry.gen,
                              versions: entry.gameGroup,
                              versionId: isCurrentVersionEntry ? currentGameVersion?.id : undefined,
                            }}
                            sourceContext={{
                              kind: 'tm',
                              id: entry.id,
                              nameZh: `${entry.code} ${entry.moveNameZh}`,
                              versionId: isCurrentVersionEntry ? currentGameVersion?.id : undefined,
                              versions: entry.gameGroup,
                              gen: entry.gen,
                              detailText: entry.obtain,
                            }}
                          />
                        )}
                      </div>
                    </article>
                  )
                })}
              </section>
            )}
          </>
        )}

        {/* 紧凑单行分页条 */}
        {!loading && !error && activeTotalCount > pageSize && (
          <nav
            ref={pagePickerRef}
            aria-label={tab === 'items' ? '道具百科分页' : '招式机总库分页'}
            className="relative flex items-center justify-center pt-2"
          >
            {pagePickerOpen && (
              <div
                role="dialog"
                aria-label="选择跳转页数"
                className="absolute bottom-full left-1/2 z-30 mb-2 w-60 -translate-x-1/2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/98 p-3 shadow-xl"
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
                        onClick={() => handlePageChange(target)}
                        className={`lg-num h-8 cursor-pointer rounded-xl text-xs font-semibold ${
                          active
                            ? 'bg-sky-500 text-white'
                            : 'text-[var(--dex-text)] active:bg-black/10 dark:active:bg-white/10'
                        }`}
                      >
                        {target}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="inline-flex items-center overflow-hidden rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => handlePageChange(Math.max(1, safePage - 1))}
                className="inline-flex h-10 cursor-pointer items-center gap-1 px-3 text-xs font-semibold text-[var(--dex-text)] whitespace-nowrap disabled:opacity-40"
              >
                <ChevronLeft className="size-4" />
                <span>上一页</span>
              </button>
              <button
                type="button"
                aria-haspopup="dialog"
                aria-expanded={pagePickerOpen}
                onClick={() => setPagePickerOpen((prev) => !prev)}
                className="lg-num inline-flex h-10 cursor-pointer items-center gap-1 border-x border-[var(--dex-border)] px-3.5 text-xs font-bold text-[var(--dex-text)] whitespace-nowrap"
              >
                <span>
                  {safePage} / {totalPages}
                </span>
                <ChevronDown
                  className={`size-3.5 opacity-65 transition-transform ${
                    pagePickerOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => handlePageChange(Math.min(totalPages, safePage + 1))}
                className="inline-flex h-10 cursor-pointer items-center gap-1 px-3 text-xs font-semibold text-[var(--dex-text)] whitespace-nowrap disabled:opacity-40"
              >
                <span>下一页</span>
                <ChevronRight className="size-4" />
              </button>
            </div>
          </nav>
        )}

        {/* 安卓底部筛选抽屉（按当前 Tab 渲染对应筛选项） */}
        <AndroidFilterSheet
          open={filterSheetOpen}
          onClose={() => setFilterSheetOpen(false)}
          title={tab === 'items' ? '筛选道具与树果' : '筛选全世代招式机'}
          subtitle={
            tab === 'items'
              ? '按游玩版本、9 大分类、获取途径、世代、排序与视图模式筛选'
              : '按作品世代、游戏版本组、当前游玩与学习器类型筛选'
          }
          activeCount={activeFilterCount}
          resultCount={activeTotalCount}
          resultUnit={tab === 'items' ? '项道具' : '条招式机'}
          onReset={handleResetAndroidSheet}
        >
          {tab === 'items' ? (
            <div className="flex flex-col gap-4">
              {/* 1. 游玩版本与仅看本作可得 */}
              <div className="flex flex-col gap-2">
                <span className="text-xs font-bold text-[var(--dex-text)]">游玩版本口径</span>
                <GameVersionPillSelect
                  className="h-10 w-full justify-between px-3.5"
                  placeholder="游玩版本：全世代"
                />
                {currentGameVersion && (
                  <button
                    type="button"
                    aria-pressed={effectiveOnlyOwn}
                    onClick={() => {
                      setOnlyOwn((v) => !v)
                      setPage(1)
                    }}
                    className={`inline-flex h-9 w-fit cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold whitespace-nowrap transition ${
                      effectiveOnlyOwn
                        ? 'border-transparent text-white shadow-xs'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                    }`}
                    style={
                      effectiveOnlyOwn
                        ? { backgroundColor: currentGameVersion.accentColor }
                        : undefined
                    }
                  >
                    <span
                      aria-hidden
                      className="size-1.5 rounded-full"
                      style={{
                        backgroundColor: effectiveOnlyOwn
                          ? '#ffffff'
                          : currentGameVersion.accentColor,
                      }}
                    />
                    <span>仅看《{currentGameVersion.shortName}》可得</span>
                    {acqDataset && (
                      <span className="lg-num rounded-full bg-black/15 px-1.5 text-[10px]">
                        {ownVersionCount}
                      </span>
                    )}
                  </button>
                )}
              </div>

              {/* 2. 视图与列表密度 */}
              <div className="flex flex-col gap-2">
                <span className="text-xs font-bold text-[var(--dex-text)]">展示视图</span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleViewModeChange('grid')}
                    className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold whitespace-nowrap ${
                      viewMode === 'grid'
                        ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                    }`}
                  >
                    <LayoutGrid className="size-3.5" />
                    <span>卡片视图</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleViewModeChange('list')}
                    className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold whitespace-nowrap ${
                      viewMode === 'list'
                        ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                    }`}
                  >
                    <List className="size-3.5" />
                    <span>列表预览</span>
                  </button>
                  {viewMode === 'list' && filteredItems.length > ITEMS_LIST_PAGE_SIZE && (
                    <button
                      type="button"
                      onClick={() => {
                        setListShowAll((v) => !v)
                        setPage(1)
                      }}
                      className={`h-9 cursor-pointer rounded-full border px-3 text-xs font-semibold whitespace-nowrap ${
                        listShowAll
                          ? 'border-sky-500 bg-sky-500 text-white'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                      }`}
                    >
                      {listShowAll ? `已展开全部 (${filteredItems.length})` : `切换展开全部 (${filteredItems.length})`}
                    </button>
                  )}
                </div>
              </div>

              {/* 3. 9 大分类 */}
              <div className="flex flex-col gap-2">
                <span className="text-xs font-bold text-[var(--dex-text)]">道具分类</span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCatFilter('all')
                      setPage(1)
                    }}
                    className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-semibold whitespace-nowrap ${
                      catFilter === 'all'
                        ? 'border-sky-500 bg-sky-500 text-white'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                    }`}
                  >
                    <span>全部</span>
                    <span className="lg-num text-[10px] opacity-80">{categoryCounts.all}</span>
                  </button>
                  {ITEM_CATEGORY_ORDER.map((cat) => {
                    const active = catFilter === cat
                    const visual = ITEM_CATEGORY_VISUALS[cat]
                    const count = categoryCounts[cat] ?? 0
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          setCatFilter(active ? 'all' : cat)
                          setPage(1)
                        }}
                        className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap ${
                          active
                            ? visual.activeChipClass
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                        }`}
                      >
                        {!active && <span className={`size-1.5 rounded-full ${visual.dotClass}`} />}
                        <span>{ITEM_CATEGORY_LABELS[cat]}</span>
                        <span className="lg-num text-[10px] opacity-80">{count}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* 4. 获取途径（6 枚）+ Boss 常用 */}
              <div className="flex flex-col gap-2">
                <span className="text-xs font-bold text-[var(--dex-text)]">获取途径与实战</span>
                <div className="flex flex-wrap gap-1.5">
                  {ITEM_ACQ_OPTIONS.map((opt) => {
                    const active = acqFilter === opt.value
                    const count = acqCounts[opt.value]
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setAcqFilter(active && opt.value !== 'all' ? 'all' : opt.value)
                          setPage(1)
                        }}
                        className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap ${
                          active
                            ? 'border-sky-500 bg-sky-500 text-white'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                        }`}
                      >
                        {opt.icon}
                        <span>{opt.label}</span>
                        <span className="lg-num text-[10px] opacity-80">{count}</span>
                      </button>
                    )
                  })}
                  <button
                    type="button"
                    aria-pressed={bossOnly}
                    onClick={() => {
                      setBossOnly((v) => !v)
                      setPage(1)
                    }}
                    className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap ${
                      bossOnly
                        ? 'border-amber-500 bg-amber-500 text-white'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                    }`}
                  >
                    <Trophy className="size-3.5" />
                    <span>Boss 常用</span>
                  </button>
                </div>
              </div>

              {/* 5. 排序方式 */}
              <div className="flex flex-col gap-2">
                <span className="text-xs font-bold text-[var(--dex-text)]">排序方式</span>
                <div className="flex flex-wrap gap-1.5">
                  {ITEM_SORT_OPTIONS.map((opt) => {
                    const active = sortBy === opt.value
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setSortBy(opt.value as ItemSortKey)
                          setPage(1)
                        }}
                        className={`h-8 cursor-pointer rounded-full border px-3 text-xs font-medium whitespace-nowrap ${
                          active
                            ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* 6. 初登场世代 */}
              <div className="flex flex-col gap-2">
                <span className="text-xs font-bold text-[var(--dex-text)]">初登场世代</span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setGenFilter('all')
                      setPage(1)
                    }}
                    className={`h-8 cursor-pointer rounded-full border px-3 text-xs font-medium whitespace-nowrap ${
                      genFilter === 'all'
                        ? 'border-sky-500 bg-sky-500 text-white'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                    }`}
                  >
                    全部世代
                  </button>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((g) => {
                    const val = String(g)
                    const active = genFilter === val
                    return (
                      <button
                        key={g}
                        type="button"
                        onClick={() => {
                          setGenFilter(active ? 'all' : val)
                          setPage(1)
                        }}
                        className={`h-8 cursor-pointer rounded-full border px-2.5 text-xs font-medium whitespace-nowrap ${
                          active
                            ? 'border-sky-500 bg-sky-500 text-white'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                        }`}
                      >
                        第 {g} 代
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {/* 1. 当前游玩版本快捷定位 */}
              {currentTmGroupRef && (
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-bold text-[var(--dex-text)]">当前游玩快捷筛选</span>
                  <button
                    type="button"
                    aria-pressed={isViewingCurrentGameGroup}
                    onClick={() => {
                      if (isViewingCurrentGameGroup) {
                        setGenFilter('all')
                        setGroupFilter('all')
                      } else {
                        setGenFilter(String(currentTmGroupRef.gen))
                        setGroupFilter(currentTmGroupRef.gameGroup)
                      }
                      setPage(1)
                      clearTmHighlight()
                    }}
                    className={`inline-flex h-10 w-fit cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold whitespace-nowrap ${
                      isViewingCurrentGameGroup
                        ? 'border-sky-500 bg-sky-500 text-white'
                        : 'border-sky-300/80 bg-sky-50 text-sky-800 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200'
                    }`}
                  >
                    <span
                      aria-hidden
                      className={`size-1.5 rounded-full ${
                        isViewingCurrentGameGroup ? 'bg-white' : 'bg-sky-500'
                      }`}
                    />
                    <span>仅看当前游玩（{currentTmGroupRef.gameGroup}）</span>
                  </button>
                </div>
              )}

              {/* 2. 作品世代 */}
              <div className="flex flex-col gap-2">
                <span className="text-xs font-bold text-[var(--dex-text)]">作品世代</span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setGenFilter('all')
                      setGroupFilter('all')
                      setPage(1)
                      clearTmHighlight()
                    }}
                    className={`h-8 cursor-pointer rounded-full border px-3 text-xs font-medium whitespace-nowrap ${
                      genFilter === 'all'
                        ? 'border-sky-500 bg-sky-500 text-white'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                    }`}
                  >
                    全部世代
                  </button>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((g) => {
                    const val = String(g)
                    const active = genFilter === val
                    return (
                      <button
                        key={g}
                        type="button"
                        onClick={() => {
                          setGenFilter(active ? 'all' : val)
                          setGroupFilter('all')
                          setPage(1)
                          clearTmHighlight()
                        }}
                        className={`h-8 cursor-pointer rounded-full border px-2.5 text-xs font-medium whitespace-nowrap ${
                          active
                            ? 'border-sky-500 bg-sky-500 text-white'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                        }`}
                      >
                        第 {g} 代
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* 3. 游戏版本组 */}
              <div className="flex flex-col gap-2">
                <span className="text-xs font-bold text-[var(--dex-text)]">游戏版本分组</span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setGroupFilter('all')
                      setPage(1)
                      clearTmHighlight()
                    }}
                    className={`h-8 cursor-pointer rounded-full border px-3 text-xs font-medium whitespace-nowrap ${
                      effectiveGroupFilter === 'all'
                        ? 'border-sky-500 bg-sky-500 text-white'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                    }`}
                  >
                    全部版本
                  </button>
                  {visibleTmGroups.map((g) => {
                    const active = effectiveGroupFilter === g.gameGroup
                    return (
                      <button
                        key={`${g.gen}-${g.gameGroup}`}
                        type="button"
                        onClick={() => {
                          if (active) {
                            setGroupFilter('all')
                          } else {
                            setGroupFilter(g.gameGroup)
                            setGenFilter(String(g.gen))
                          }
                          setPage(1)
                          clearTmHighlight()
                        }}
                        className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap ${
                          active
                            ? 'border-sky-500 bg-sky-500 text-white'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                        }`}
                      >
                        <span className="opacity-70">G{g.gen}</span>
                        <span>{g.gameGroup}</span>
                        <span className="lg-num text-[10px] opacity-80">{g.count}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* 4. 学习器类型 */}
              <div className="flex flex-col gap-2">
                <span className="text-xs font-bold text-[var(--dex-text)]">学习器类型</span>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { value: 'all' as const, label: '全部' },
                      { value: 'TM' as const, label: 'TM 招式学习器' },
                      { value: 'TR' as const, label: 'TR 招式记录' },
                      { value: 'HM' as const, label: 'HM 秘传学习器' },
                    ] as const
                  ).map((opt) => {
                    const active = tmKindFilter === opt.value
                    const count = tmKindCounts[opt.value]
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setTmKindFilter(active && opt.value !== 'all' ? 'all' : opt.value)
                          setPage(1)
                          clearTmHighlight()
                        }}
                        className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-medium whitespace-nowrap ${
                          active
                            ? 'border-sky-500 bg-sky-500 text-white'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                        }`}
                      >
                        <span>{opt.label}</span>
                        <span className="lg-num text-[10px] opacity-80">{count}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* 5. 相关入口 */}
              <div className="flex flex-col gap-2 border-t border-[var(--dex-border)]/70 pt-3">
                <span className="text-xs font-bold text-[var(--dex-text)]">相关入口</span>
                <Link
                  to="/moves?tab=catalog"
                  onClick={() => setFilterSheetOpen(false)}
                  className="inline-flex min-h-10 items-center justify-between gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3.5 text-xs font-semibold text-[var(--dex-text)] whitespace-nowrap"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Swords className="size-4 text-sky-600 dark:text-sky-400" />
                    前往全量招式百科
                  </span>
                  <ChevronRight className="size-4 opacity-60" />
                </Link>
              </div>
            </div>
          )}
        </AndroidFilterSheet>

        {/* 外层未挂载全局 ItemDialogProvider 时的安全兜底弹窗 */}
        {!hasItemProvider && (
          <ItemDetailDialog
            open={fallbackDialogOpen}
            itemQuery={fallbackItemQuery}
            onOpenChange={setFallbackDialogOpen}
          />
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {/* 顶部紧凑概览头 + 双视图 GlassTabs */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <GlassButton asChild size="lg" icon={<ArrowLeft />} iconPosition="start">
            <Link to="/">返回图鉴</Link>
          </GlassButton>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="inline-flex items-center gap-1.5 text-lg font-bold tracking-tight sm:text-xl">
                <Package className="size-5 text-sky-600 dark:text-sky-400" />
                <span>道具与招式机百科</span>
              </h1>
              {itemsDataset && tmDataset && (
                <span className="lg-num rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
                  {itemsDataset.itemCount.toLocaleString('en-US')} 道具 ·{' '}
                  {tmDataset.entryCount.toLocaleString('en-US')} 条历代招式机
                </span>
              )}
              {!loading && !error && (
                <span className="lg-num rounded-full border border-sky-300/80 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-800 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200">
                  当前命中 {activeTotalCount.toLocaleString('en-US')}{' '}
                  {tab === 'items' ? '项' : '条'}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-[var(--dex-text-muted)]">
              {tab === 'items'
                ? '全世代精灵球、树果口味与混乱预警、常驻护符与形态道具、野生可刷与 Boss 常用道具速查'
                : '按历代作品整理的 TM 招式学习器 / TR 招式记录 / HM 秘传学习器编号与获取地点速查'}
            </p>
          </div>
        </div>

        <GlassTabs<ItemsPageTab>
          aria-label="道具与招式机视图切换"
          value={tab}
          onValueChange={handleTabChange}
          size="lg"
          className="max-w-full [&_[role=radio]]:!gap-1.5 [&_[role=radio]]:!px-3 [&_[role=radio]]:!text-xs sm:[&_[role=radio]]:!gap-2 sm:[&_[role=radio]]:!px-4 sm:[&_[role=radio]]:!text-sm"
          options={[
            {
              value: 'items',
              label: (
                <>
                  <span>道具与树果</span>
                  <span className="hidden sm:inline">
                    {' '}
                    ({(itemsDataset?.itemCount ?? 771).toLocaleString('en-US')})
                  </span>
                </>
              ),
              'aria-label': `道具与树果 (${(itemsDataset?.itemCount ?? 771).toLocaleString('en-US')})`,
              icon: <BookOpen />,
            },
            {
              value: 'tm',
              label: (
                <>
                  <span>全世代招式机</span>
                  <span className="hidden sm:inline">
                    {' '}
                    ({(tmDataset?.entryCount ?? 1329).toLocaleString('en-US')})
                  </span>
                </>
              ),
              'aria-label': `全世代招式机 (${(tmDataset?.entryCount ?? 1329).toLocaleString('en-US')})`,
              icon: <Disc3 />,
            },
          ]}
        />
      </header>

      {/* 加载中 / 错误 / 双视图内容 */}
      {loading ? (
        <section
          aria-label="正在加载道具与招式机百科"
          className="flex min-h-72 flex-col items-center justify-center gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 p-8 text-center"
        >
          <Package className="size-8 animate-pulse text-sky-500/80" />
          <p className="text-sm font-semibold text-[var(--dex-text)]">
            正在加载全世代道具、树果与招式机总库…
          </p>
          <p className="text-xs text-[var(--dex-text-muted)]">
            首次加载后自动缓存在内存，后续检索与切换秒开。
          </p>
        </section>
      ) : error ? (
        <section
          aria-label="道具与招式机百科加载失败"
          className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-3xl border border-rose-300/70 bg-rose-50/75 p-8 text-center dark:border-rose-500/40 dark:bg-rose-950/35"
        >
          <p className="text-sm font-bold text-rose-900 dark:text-rose-100">{error}</p>
          <GlassButton icon={<RefreshCw />} onClick={() => void loadData(true)}>
            重新加载
          </GlassButton>
        </section>
      ) : tab === 'items' ? (
        <>
          {/* Tab 1：道具与树果多维筛选面板 */}
          <section
            aria-label="道具与树果筛选条件"
            className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4 backdrop-blur-md"
          >
            {/* 第 1 行：搜索框 + 轻量药丸版本选择器 + 初登场世代 + 排序 */}
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-[minmax(220px,1.5fr)_auto_minmax(190px,0.9fr)_minmax(180px,0.9fr)] lg:items-center">
              <div className="relative md:col-span-2 lg:col-span-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value)
                    setPage(1)
                  }}
                  placeholder="搜道具名 / 拼音 / 别名 / 效果 / 商店或获取地点（如：信使鸟包包）"
                  aria-label="搜索道具与树果百科"
                  className="h-12 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-9 pl-10 text-sm text-[var(--dex-text)] outline-none placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:placeholder:text-slate-400"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('')
                      setPage(1)
                    }}
                    aria-label="清空道具搜索词"
                    className="absolute top-1/2 right-3 inline-flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] hover:bg-black/10 hover:text-[var(--dex-text)] dark:hover:bg-white/10"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>

              <GameVersionPillSelect
                className="h-12 w-full justify-between px-3.5 sm:w-auto"
                placeholder="游玩版本：全世代"
              />

              <GlassSelect
                label="道具初登场世代"
                options={itemGenOptions}
                value={genFilter}
                onValueChange={(val) => {
                  setGenFilter(val ?? 'all')
                  setPage(1)
                }}
                className="w-full [&>*:first-child]:sr-only"
              />

              <GlassSelect
                label="排序方式"
                options={ITEM_SORT_OPTIONS}
                value={sortBy}
                onValueChange={(val) => {
                  const next = (val as ItemSortKey) || 'default'
                  setSortBy(VALID_SORTS.has(next) ? next : 'default')
                  setPage(1)
                }}
                className="w-full [&>*:first-child]:sr-only"
              />
            </div>

            {/* 9 大分类胶囊（附实时计数） */}
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="道具分类筛选">
              <span className="mr-1 text-xs font-medium text-[var(--dex-text-muted)]">分类：</span>
              <button
                type="button"
                aria-pressed={catFilter === 'all'}
                onClick={() => {
                  setCatFilter('all')
                  setPage(1)
                }}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                  catFilter === 'all'
                    ? 'border-sky-500 bg-sky-500 text-white shadow-xs'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:border-sky-400/60 hover:text-[var(--dex-text)]'
                }`}
              >
                <span>全部</span>
                <span
                  className={`lg-num rounded-full px-1.5 py-0 text-[10px] font-semibold ${
                    catFilter === 'all'
                      ? 'bg-white/20 text-white'
                      : 'bg-black/[0.06] text-[var(--dex-text-muted)] dark:bg-white/10'
                  }`}
                >
                  {categoryCounts.all}
                </span>
              </button>

              {ITEM_CATEGORY_ORDER.map((cat) => {
                const active = catFilter === cat
                const visual = ITEM_CATEGORY_VISUALS[cat]
                const count = categoryCounts[cat] ?? 0
                return (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setCatFilter(active ? 'all' : cat)
                      setPage(1)
                    }}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                      active
                        ? visual.activeChipClass
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:border-sky-400/60 hover:text-[var(--dex-text)]'
                    }`}
                  >
                    {!active && <span className={`size-1.5 rounded-full ${visual.dotClass}`} />}
                    <span>{ITEM_CATEGORY_LABELS[cat]}</span>
                    <span
                      className={`lg-num rounded-full px-1.5 py-0 text-[10px] font-semibold ${
                        active
                          ? 'bg-white/20 text-current'
                          : 'bg-black/[0.06] text-[var(--dex-text-muted)] dark:bg-white/10'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                )
              })}
            </div>

            {/* 第 3 行：仅看本作可得 + 6 枚途径单选胶囊 + 分隔线 + Boss 常用开关 */}
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="获取途径筛选">
              {currentGameVersion && (
                <>
                  <button
                    type="button"
                    aria-pressed={effectiveOnlyOwn}
                    onClick={() => {
                      setOnlyOwn((v) => !v)
                      setPage(1)
                    }}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                      effectiveOnlyOwn
                        ? 'border-transparent text-white shadow-xs'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-[var(--dex-accent)]/60'
                    }`}
                    style={
                      effectiveOnlyOwn
                        ? { backgroundColor: currentGameVersion.accentColor }
                        : undefined
                    }
                  >
                    <span
                      aria-hidden
                      className="size-1.5 rounded-full"
                      style={{
                        backgroundColor: effectiveOnlyOwn
                          ? '#ffffff'
                          : currentGameVersion.accentColor,
                      }}
                    />
                    <span>仅看《{currentGameVersion.shortName}》可得</span>
                    {acqDataset && (
                      <span
                        className={`lg-num rounded-full px-1.5 py-0 text-[10px] font-semibold ${
                          effectiveOnlyOwn
                            ? 'bg-white/25 text-white'
                            : 'bg-black/[0.06] text-[var(--dex-text-muted)] dark:bg-white/10'
                        }`}
                      >
                        {ownVersionCount}
                      </span>
                    )}
                  </button>
                  <span aria-hidden className="mx-0.5 h-4 w-px bg-[var(--dex-border)]" />
                </>
              )}

              {ITEM_ACQ_OPTIONS.map((opt) => {
                const active = acqFilter === opt.value
                const count = acqCounts[opt.value]
                return (
                  <button
                    key={opt.value}
                    type="button"
                    title={opt.title}
                    aria-pressed={active}
                    onClick={() => {
                      setAcqFilter(active && opt.value !== 'all' ? 'all' : opt.value)
                      setPage(1)
                    }}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                      active
                        ? 'border-sky-500 bg-sky-500 text-white shadow-xs'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:border-sky-400/60 hover:text-[var(--dex-text)]'
                    }`}
                  >
                    {opt.icon}
                    <span>{opt.label}</span>
                    <span
                      className={`lg-num rounded-full px-1.5 py-0 text-[10px] font-semibold ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-black/[0.06] text-[var(--dex-text-muted)] dark:bg-white/10'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                )
              })}

              <span aria-hidden className="mx-0.5 h-4 w-px bg-[var(--dex-border)]" />

              <button
                type="button"
                aria-pressed={bossOnly}
                title="仅显示历代道馆馆主、四天王与冠军等重要 Boss 携带过的实战道具"
                onClick={() => {
                  setBossOnly((v) => !v)
                  setPage(1)
                }}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                  bossOnly
                    ? 'border-amber-500 bg-amber-500 text-white shadow-xs'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:border-amber-400/60 hover:text-[var(--dex-text)]'
                }`}
              >
                <Trophy className="size-3.5" />
                <span>Boss 常用</span>
              </button>

              {acqStatus === 'error' && (
                <button
                  type="button"
                  onClick={() => void loadAcq(true)}
                  className="ml-auto inline-flex cursor-pointer items-center gap-1 rounded-full border border-rose-300 bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-200"
                >
                  <RefreshCw className="size-3" />
                  获取途径加载失败，点击重试
                </button>
              )}
            </div>

            {/* 筛选统计、快速跳页滑块与视图切换栏 */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--dex-border)]/60 pt-2.5 text-xs text-[var(--dex-text-muted)]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="lg-num">
                  共筛选出{' '}
                  <strong className="text-[var(--dex-text)]">{filteredItems.length}</strong> /{' '}
                  {allItems.length} 项道具
                  {currentGameVersion ? ` · 按《${currentGameVersion.shortName}》途径口径` : ''}
                  {totalPages > 1
                    ? ` · 第 ${safePage} / ${totalPages} 页`
                    : viewMode === 'list' && listShowAll && filteredItems.length > ITEMS_LIST_PAGE_SIZE
                      ? ' · 已展开全部'
                      : ''}
                </span>

                {totalPages > 1 && (
                  <QuickPageScrubber
                    page={safePage}
                    totalPages={totalPages}
                    getPageRangeLabel={getItemsPageRangeLabel}
                    rangeTitlePrefix="道具范围"
                    onPageChange={handleScrubberPageChange}
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 py-1 text-xs font-medium text-[var(--dex-text)] transition-colors hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:hover:bg-white/10"
                  >
                    <RotateCcw className="size-3.5" />
                    重置筛选
                  </button>
                )}

                {viewMode === 'list' && filteredItems.length > ITEMS_LIST_PAGE_SIZE && (
                  <div
                    role="group"
                    aria-label="列表显示密度"
                    className="inline-flex items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] p-0.5 text-[11px]"
                  >
                    <button
                      type="button"
                      aria-pressed={!listShowAll}
                      onClick={() => {
                        setListShowAll(false)
                        setPage(1)
                      }}
                      className={`cursor-pointer rounded-full px-2.5 py-0.5 font-medium transition-colors ${
                        !listShowAll
                          ? 'bg-[var(--dex-panel-bg)] text-[var(--dex-text)] shadow-xs'
                          : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                      }`}
                    >
                      {ITEMS_LIST_PAGE_SIZE}/页
                    </button>
                    <button
                      type="button"
                      aria-pressed={listShowAll}
                      onClick={() => {
                        setListShowAll(true)
                        setPage(1)
                      }}
                      className={`lg-num cursor-pointer rounded-full px-2.5 py-0.5 font-medium transition-colors ${
                        listShowAll
                          ? 'bg-sky-500 text-white shadow-xs'
                          : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                      }`}
                    >
                      全部 ({filteredItems.length})
                    </button>
                  </div>
                )}

                <GlassTabs<ItemsViewMode>
                  aria-label="道具视图模式切换"
                  size="sm"
                  value={viewMode}
                  onValueChange={handleViewModeChange}
                  className="max-w-full [&_[role=radio]]:!gap-1.5 [&_[role=radio]]:!px-2.5 [&_[role=radio]]:!text-xs"
                  options={[
                    { value: 'grid', label: '卡片', icon: <LayoutGrid /> },
                    { value: 'list', label: '列表预览', icon: <List /> },
                  ]}
                />
              </div>
            </div>
          </section>

          {/* 道具展示区：竞态防闪跳/防误空态 + 卡片画廊 / 双栏列表预览 */}
          {isWaitingAcqStrict ? (
            <section
              aria-label="正在加载获取途径筛选索引"
              className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3"
            >
              {Array.from({ length: 6 }, (_, idx) => (
                <div
                  key={idx}
                  className="h-44 animate-pulse rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/75"
                />
              ))}
            </section>
          ) : isWaitingAcqSearch ? (
            <section
              aria-label="正在检索获取途径索引"
              className="flex min-h-60 flex-col items-center justify-center gap-2.5 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-6 py-12 text-center backdrop-blur-md"
            >
              <Search className="size-7 animate-pulse text-sky-500/80" />
              <p className="text-sm font-semibold text-[var(--dex-text)]">
                正在检索全世代商店与获取地点索引…
              </p>
              <p className="text-xs text-[var(--dex-text-muted)]">
                稍候片刻即可呈现包含“{query.trim()}”的道具与商店匹配结果。
              </p>
            </section>
          ) : filteredItems.length === 0 ? (
            <section
              aria-label="无匹配道具"
              className="flex min-h-60 flex-col items-center justify-center gap-2.5 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-6 py-12 text-center backdrop-blur-md"
            >
              <Package className="size-8 text-[var(--dex-text-muted)]/60" />
              <p className="text-sm font-semibold text-[var(--dex-text)]">
                未找到符合条件的道具或树果
              </p>
              <p className="max-w-md text-xs text-[var(--dex-text-muted)]">
                尝试更换关键词、拼音首字母、商店/地点名，或放宽分类与途径筛选条件，也可一键恢复全部 {allItems.length} 项道具。
              </p>
              <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                {crossTabTmMatchCount > 0 && (
                  <button
                    type="button"
                    onClick={() => handleTabChange('tm')}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-violet-300/85 bg-violet-50 px-4 py-1.5 text-xs font-semibold text-violet-900 transition-colors hover:bg-violet-100 dark:border-violet-500/40 dark:bg-violet-500/15 dark:text-violet-200 dark:hover:bg-violet-500/25"
                  >
                    <Disc3 className="size-3.5" />
                    在「全世代招式机」中查看 {crossTabTmMatchCount} 条匹配 →
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-sky-300/80 bg-sky-50 px-4 py-1.5 text-xs font-semibold text-sky-800 transition-colors hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25"
                >
                  <RotateCcw className="size-3.5" />
                  清空全部筛选
                </button>
              </div>
            </section>
          ) : viewMode === 'list' ? (
            <ItemListPreview
              items={pagedItems}
              totalMatchedCount={filteredItems.length}
              offsetIndex={listOffsetIndex}
              categoryTotalCounts={categoryCounts}
              sortBy={sortBy}
              hasQuery={Boolean(query.trim())}
              onSortChange={handleListSortChange}
              onOpenDetailDialog={handleOpenItemDetail}
              onSelectCategory={handleSelectCategoryQuick}
              acquisitions={acqDataset}
              acqStatus={acqStatus}
              currentGameVersion={currentGameVersion}
              onRetryAcquisitions={() => void loadAcq(true)}
              onShopClick={handleShopClickFromPreview}
              matchedHintFn={getMatchedAcqHint}
            />
          ) : (
            <section aria-label="道具与树果卡片网格">
              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
                {pagedItems.map((item) => {
                  const visual = ITEM_CATEGORY_VISUALS[item.category]
                  const subName = [item.nameEn, item.nameJa].filter(Boolean).join(' · ')
                  const wildCount = item.wildHolders?.length ?? 0
                  const bossCount = item.usedByBossCount ?? 0

                  return (
                    <article
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`查看道具 ${item.nameZh} 详情`}
                      onClick={() => handleOpenItemDetail(item.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          handleOpenItemDetail(item.id)
                        }
                      }}
                      className="group relative flex h-full cursor-pointer flex-col gap-2.5 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4 text-left backdrop-blur-md transition-all duration-200 hover:-translate-y-0.5 hover:border-sky-400/75 hover:shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:hover:border-sky-400/55"
                    >
                      {/* 顶部：分类色标 + 子分类 + 世代 */}
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${visual.badgeClass}`}
                          >
                            <span className={`size-1.5 rounded-full ${visual.dotClass}`} />
                            {ITEM_CATEGORY_LABELS[item.category]}
                          </span>
                          {item.subCategory &&
                            item.subCategory !== ITEM_CATEGORY_LABELS[item.category] && (
                              <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--dex-text-muted)]">
                                {item.subCategory}
                              </span>
                            )}
                        </div>

                        {item.gen && item.gen > 0 && (
                          <span className="rounded-full border border-sky-300/80 bg-sky-50 px-2 py-0.5 text-[10.5px] font-medium text-sky-800 dark:border-sky-500/35 dark:bg-sky-500/15 dark:text-sky-200">
                            {getGenLabel(item.gen)}
                          </span>
                        )}
                      </div>

                      {/* 道具图标 + 标题与英/日副名 + 别名 */}
                      <div className="flex items-center gap-3">
                        <ItemIcon
                          itemId={item.id}
                          category={item.category}
                          size="md"
                          framed
                          className="transition-transform duration-200 group-hover:scale-105"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-1.5">
                            <h2 className="truncate text-base font-bold tracking-tight text-[var(--dex-text)] transition-colors group-hover:text-sky-700 dark:group-hover:text-sky-300">
                              {item.nameZh}
                            </h2>
                            {item.aliases && item.aliases.length > 0 && (
                              <span className="truncate text-[11px] font-medium text-[var(--dex-text-muted)]">
                                （又称：{item.aliases.slice(0, 2).join(' / ')}）
                              </span>
                            )}
                          </div>
                          {subName && (
                            <p className="mt-0.5 truncate text-xs text-[var(--dex-text-muted)]">
                              {subName}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* 关键数值徽标条 */}
                      {(typeof item.flingPower === 'number' ||
                        wildCount > 0 ||
                        bossCount > 0 ||
                        item.berryInfo?.naturalGiftType) && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {typeof item.flingPower === 'number' && (
                            <span className="lg-num inline-flex items-center gap-1 rounded-full border border-orange-300/80 bg-orange-50 px-2 py-0.5 text-[10.5px] font-semibold text-orange-800 dark:border-orange-500/35 dark:bg-orange-500/15 dark:text-orange-200">
                              <Flame className="size-3" />
                              投掷 {item.flingPower}
                            </span>
                          )}
                          {wildCount > 0 && (
                            <span className="lg-num inline-flex items-center gap-1 rounded-full border border-emerald-300/80 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-200">
                              <Backpack className="size-3" />
                              野生 {wildCount}
                            </span>
                          )}
                          {bossCount > 0 && (
                            <span className="lg-num inline-flex items-center gap-1 rounded-full border border-amber-300/80 bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-200">
                              <Trophy className="size-3" />
                              Boss ×{bossCount}
                            </span>
                          )}
                          {item.berryInfo?.naturalGiftType && (
                            <span className="inline-flex items-center gap-1">
                              <TypeBadge type={item.berryInfo.naturalGiftType} size="sm" />
                              {typeof item.berryInfo.naturalGiftPower === 'number' && (
                                <span className="lg-num text-[10.5px] font-semibold text-[var(--dex-text-muted)]">
                                  自然之恩 {item.berryInfo.naturalGiftPower}
                                </span>
                              )}
                            </span>
                          )}
                        </div>
                      )}

                      {/* 精炼效果描述 */}
                      <p className="line-clamp-3 text-[13px] leading-relaxed text-[var(--dex-text-muted)]">
                        {item.desc || item.battleEffect || '点击查看道具完整说明与关联信息。'}
                      </p>

                      {/* 底部引导行（固定高度 h-5 获取途径速签，零高度跳动） */}
                      {(() => {
                        const matchedHint = query.trim() ? getMatchedAcqHint(item.id) : null
                        let footText = ''
                        let footClass = 'text-[var(--dex-text-muted)]'
                        if (matchedHint) {
                          footText = `命中途径：${matchedHint}`
                          footClass = 'text-sky-700 dark:text-sky-300 font-semibold'
                        } else if (acqDerived && acqDataset) {
                          const rec = acqDataset.items[item.id]
                          if (currentGameVersion) {
                            const vs = resolveItemVersionStatus(item, rec, currentGameVersion, acqDerived)
                            if (vs.status === 'buyable') {
                              const p = vs.summary?.bestBuyPrice
                              footText = p
                                ? `${p.location} ${formatPrice(p.price, p.currency)}${vs.summary && vs.summary.entryCount > 1 ? ` · +${vs.summary.entryCount - 1}处` : ''}`
                                : `《${currentGameVersion.shortName}》可重复获取`
                              footClass = 'text-emerald-700 dark:text-emerald-300 font-semibold'
                            } else if (vs.status === 'limited') {
                              footText = `《${currentGameVersion.shortName}》仅限量获取`
                              footClass = 'text-amber-700 dark:text-amber-300 font-semibold'
                            } else if (vs.status === 'dlc_only') {
                              footText = `《${currentGameVersion.shortName}》需 DLC 获取`
                              footClass = 'text-violet-700 dark:text-violet-300 font-semibold'
                            } else if (vs.status === 'counterpart_only') {
                              footText = vs.headline.split(' · ')[0]
                              footClass = 'text-orange-700 dark:text-orange-300 font-semibold'
                            } else {
                              footText =
                                item.gen && currentGameVersion.gen < item.gen
                                  ? `第 ${item.gen} 代新增 · 本作未登场`
                                  : `《${currentGameVersion.shortName}》暂未收录`
                            }
                          } else {
                            const lp = acqDerived.latestPriceByItem.get(item.id)
                            const lg = acqDerived.latestAvailableGenByItem.get(item.id)
                            const parts: string[] = []
                            if (lp) parts.push(`${formatPrice(lp.price, lp.currency)}（${lp.location}）`)
                            else if (lg) parts.push(`最新 G${lg} 有记录`)
                            if (wildCount > 0) parts.push(`野生 ${wildCount}`)
                            footText = parts.join(' · ') || item.id
                          }
                        } else if (acqStatus !== 'loading') {
                          footText = item.berryInfo?.confusedNatures?.length
                            ? `易混乱性格：${item.berryInfo.confusedNatures.join(' / ')}`
                            : item.battleEffect
                              ? '含对战实战详述'
                              : item.id
                        }
                        return (
                          <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--dex-border)]/60 pt-2.5 text-[11px]">
                            <div className="flex h-5 min-w-0 flex-1 items-center">
                              {footText ? (
                                <span className={`lg-num truncate ${footClass}`}>{footText}</span>
                              ) : (
                                <span className="h-3 w-28 animate-pulse rounded bg-black/[0.06] dark:bg-white/[0.08]" />
                              )}
                            </div>
                            <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-sky-700 dark:text-sky-300">
                              <span>详情</span>
                              <ChevronRight className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
                            </span>
                          </div>
                        )
                      })()}
                    </article>
                  )
                })}
              </div>
            </section>
          )}
        </>
      ) : (
        <>
          {/* Tab 2：全世代招式机总库筛选面板 */}
          <section
            aria-label="招式机总库筛选条件"
            className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4 backdrop-blur-md"
          >
            {/* 搜索 + 作品版本世代 */}
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-[minmax(260px,1.8fr)_minmax(230px,1fr)] md:items-center">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value)
                    setPage(1)
                    clearTmHighlight()
                  }}
                  placeholder="搜编号（如 TM149 / 149 / TR00 / HM01）、招式名（支持拼音如 dz / dizhen）或获取地点 / 材料"
                  aria-label="搜索招式机总库"
                  className="h-12 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-9 pl-10 text-sm text-[var(--dex-text)] outline-none placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:placeholder:text-slate-400"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('')
                      setPage(1)
                      clearTmHighlight()
                    }}
                    aria-label="清空招式机搜索词"
                    className="absolute top-1/2 right-3 inline-flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] hover:bg-black/10 hover:text-[var(--dex-text)] dark:hover:bg-white/10"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>

              <GlassSelect
                label="按作品世代筛选招式机"
                options={tmGenOptions}
                value={genFilter}
                onValueChange={(val) => {
                  setGenFilter(val ?? 'all')
                  setGroupFilter('all')
                  setPage(1)
                  clearTmHighlight()
                }}
                className="w-full [&>*:first-child]:sr-only"
              />
            </div>

            {/* 版本分组（gameGroup）快捷胶囊 */}
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="按版本分组筛选">
              <span className="mr-1 text-xs font-medium text-[var(--dex-text-muted)]">版本分组：</span>
              <button
                type="button"
                aria-pressed={genFilter === 'all' && effectiveGroupFilter === 'all'}
                onClick={() => {
                  setGenFilter('all')
                  setGroupFilter('all')
                  setPage(1)
                  clearTmHighlight()
                }}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                  genFilter === 'all' && effectiveGroupFilter === 'all'
                    ? 'border-sky-500 bg-sky-500 text-white shadow-xs'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:border-sky-400/60 hover:text-[var(--dex-text)]'
                }`}
              >
                <span>全部版本</span>
              </button>

              {currentTmGroupRef && (
                <button
                  type="button"
                  aria-pressed={isViewingCurrentGameGroup}
                  title={
                    currentGameVersion
                      ? `按当前游玩版本《${currentGameVersion.name}》快捷筛选招式机`
                      : undefined
                  }
                  onClick={() => {
                    if (isViewingCurrentGameGroup) {
                      setGenFilter('all')
                      setGroupFilter('all')
                    } else {
                      setGenFilter(String(currentTmGroupRef.gen))
                      setGroupFilter(currentTmGroupRef.gameGroup)
                    }
                    setPage(1)
                    clearTmHighlight()
                  }}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                    isViewingCurrentGameGroup
                      ? 'border-sky-500 bg-sky-500 text-white shadow-xs'
                      : 'border-sky-300/80 bg-sky-50/90 text-sky-800 hover:border-sky-400 hover:bg-sky-100/80 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25'
                  }`}
                >
                  <span
                    aria-hidden
                    className={`size-1.5 shrink-0 rounded-full ${
                      isViewingCurrentGameGroup ? 'bg-white' : 'bg-sky-500 dark:bg-sky-400'
                    }`}
                  />
                  <span>仅看当前游玩（{currentTmGroupRef.gameGroup}）</span>
                </button>
              )}

              {visibleTmGroups.map((g) => {
                const active = effectiveGroupFilter === g.gameGroup
                const isCurrentGroup = Boolean(
                  currentTmGroupRef &&
                    g.gen === currentTmGroupRef.gen &&
                    g.gameGroup === currentTmGroupRef.gameGroup,
                )
                return (
                  <button
                    key={`${g.gen}-${g.gameGroup}`}
                    type="button"
                    aria-pressed={active}
                    title={
                      isCurrentGroup && currentGameVersion
                        ? `对应当前游玩版本《${currentGameVersion.name}》`
                        : undefined
                    }
                    onClick={() => {
                      if (active) {
                        setGroupFilter('all')
                      } else {
                        setGroupFilter(g.gameGroup)
                        setGenFilter(String(g.gen))
                      }
                      setPage(1)
                      clearTmHighlight()
                    }}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                      active
                        ? 'border-sky-500 bg-sky-500 text-white shadow-xs'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:border-sky-400/60 hover:text-[var(--dex-text)]'
                    }`}
                  >
                    {isCurrentGroup && (
                      <span
                        aria-hidden
                        className={`size-1.5 shrink-0 rounded-full ${
                          active ? 'bg-white' : 'bg-sky-500 dark:bg-sky-400'
                        }`}
                      />
                    )}
                    <span className="opacity-75">G{g.gen}</span>
                    <span>{g.gameGroup}</span>
                    <span
                      className={`lg-num rounded-full px-1.5 py-0 text-[10px] font-semibold ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-black/[0.06] text-[var(--dex-text-muted)] dark:bg-white/10'
                      }`}
                    >
                      {g.count}
                    </span>
                  </button>
                )
              })}
            </div>

            {/* 类型胶囊：全部 / TM / TR / HM */}
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="学习器类型筛选">
              <span className="mr-1 text-xs font-medium text-[var(--dex-text-muted)]">类型：</span>
              {(
                [
                  { value: 'all' as const, label: '全部' },
                  { value: 'TM' as const, label: 'TM 招式学习器' },
                  { value: 'TR' as const, label: 'TR 招式记录' },
                  { value: 'HM' as const, label: 'HM 秘传学习器' },
                ] as const
              ).map((opt) => {
                const active = tmKindFilter === opt.value
                const count = tmKindCounts[opt.value]
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setTmKindFilter(active && opt.value !== 'all' ? 'all' : opt.value)
                      setPage(1)
                      clearTmHighlight()
                    }}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                      active
                        ? 'border-sky-500 bg-sky-500 text-white shadow-xs'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:border-sky-400/60 hover:text-[var(--dex-text)]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span
                      className={`lg-num rounded-full px-1.5 py-0 text-[10px] font-semibold ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-black/[0.06] text-[var(--dex-text-muted)] dark:bg-white/10'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                )
              })}
            </div>

            {/* 统计行、操作区与一句话口径轻提示 */}
            <div className="flex flex-col gap-1.5 border-t border-[var(--dex-border)]/60 pt-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--dex-text-muted)]">
                <span className="lg-num">
                  {!hasActiveFilters && filteredTmEntries.length === allTmEntries.length ? (
                    <>
                      共{' '}
                      <strong className="text-[var(--dex-text)]">
                        {allTmEntries.length.toLocaleString('en-US')}
                      </strong>{' '}
                      条（{allTmGroups.length} 套历代编号 · 涵盖 {totalUniqueMoveCount} 招）
                    </>
                  ) : (
                    <>
                      命中{' '}
                      <strong className="text-[var(--dex-text)]">
                        {filteredTmEntries.length.toLocaleString('en-US')}
                      </strong>{' '}
                      / {allTmEntries.length.toLocaleString('en-US')} 条（涵盖 {uniqueMoveCount}{' '}
                      招）
                    </>
                  )}
                  {filteredTmEntries.length > TM_PAGE_SIZE
                    ? ` · 第 ${safePage} / ${totalPages} 页`
                    : ''}
                </span>

                <div className="flex flex-wrap items-center gap-2">
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 py-1 text-xs font-medium text-[var(--dex-text)] transition-colors hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:hover:bg-white/10"
                    >
                      <RotateCcw className="size-3.5" />
                      重置
                    </button>
                  )}
                  <Link
                    to="/moves?tab=catalog"
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 py-1 text-xs font-medium text-[var(--dex-text)] transition-colors hover:border-sky-400/60 hover:text-sky-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:hover:text-sky-300"
                  >
                    <Swords className="size-3.5 text-sky-600 dark:text-sky-400" />
                    <span>招式百科</span>
                  </Link>
                </div>
              </div>

              <p className="text-[11px] leading-relaxed text-[var(--dex-text-muted)]/85">
                仅收录历代做成 TM / TR / HM 的招式，同一招式在不同作品中会按各自编号分别列出。
              </p>
            </div>
          </section>

          {/* 招式机总表 */}
          {filteredTmEntries.length === 0 ? (
            <section
              aria-label="无匹配招式机"
              className="flex min-h-60 flex-col items-center justify-center gap-2.5 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-6 py-12 text-center backdrop-blur-md"
            >
              <Disc3 className="size-8 text-[var(--dex-text-muted)]/60" />
              <p className="text-sm font-semibold text-[var(--dex-text)]">
                未找到符合条件的招式机记录
              </p>
              <p className="max-w-md text-xs text-[var(--dex-text-muted)]">
                可尝试搜索编号（如 TM149、149、TR00、HM01）、招式名或拼音首字母，或放宽世代/版本筛选。
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                className="mt-1 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-sky-300/80 bg-sky-50 px-4 py-1.5 text-xs font-semibold text-sky-800 transition-colors hover:bg-sky-100 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25"
              >
                <RotateCcw className="size-3.5" />
                清空全部筛选
              </button>
            </section>
          ) : (
            <section
              aria-label="全世代招式机列表"
              className="overflow-hidden rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 backdrop-blur-md"
            >
              <div className="dex-table-scroll dex-scroll">
                <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/80 text-xs font-semibold text-[var(--dex-text-muted)]">
                      <th className="px-4 py-3 whitespace-nowrap">编号</th>
                      <th className="px-4 py-3 whitespace-nowrap">招式（点击查详情）</th>
                      <th className="px-4 py-3 whitespace-nowrap">招式参数</th>
                      <th className="px-4 py-3 whitespace-nowrap">世代与版本</th>
                      <th className="px-4 py-3">获取方式 / 制作材料</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--dex-border)]">
                    {pagedTms.map((entry) => {
                      const isHighlighted = highlightedTmId === entry.id
                      const move = findMoveForTm(entry, movesList)
                      const isCurrentVersionEntry = matchesTmGameVersion(entry, currentGameVersion)
                      const powerText =
                        !move || move.category === '变化' ? '—' : formatMoveMetric(move.power)
                      const accuracyText = move ? formatMoveMetric(move.accuracy) : '—'
                      const ppText = move ? formatMoveMetric(move.pp) : '—'
                      const moveParamTitle = move
                        ? `${move.type} · ${move.category}｜威力 ${powerText} / 命中 ${accuracyText} / PP ${ppText}`
                        : undefined

                      return (
                        <tr
                          key={entry.id}
                          ref={
                            isHighlighted
                              ? (el) => {
                                  highlightedRowRef.current = el
                                }
                              : undefined
                          }
                          data-highlighted={isHighlighted ? 'true' : undefined}
                          className={
                            isHighlighted
                              ? 'bg-sky-50/90 ring-1 ring-inset ring-sky-400/70 transition-colors dark:bg-sky-500/15 dark:ring-sky-400/50'
                              : 'bg-transparent transition-colors hover:bg-[var(--dex-panel-subtle)]/55'
                          }
                        >
                          <td className="px-4 py-3 align-top whitespace-nowrap">
                            <span
                              className={`lg-num inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-xs font-bold ${TM_KIND_BADGE_CLASS[entry.kind]}`}
                            >
                              {entry.code}
                            </span>
                          </td>
                          <td className="px-4 py-3 align-top whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() =>
                                openMove(entry.moveId || entry.moveNameZh, { gen: entry.gen })
                              }
                              title={`打开「${entry.moveNameZh}」招式百科与习得名单`}
                              className="inline-flex cursor-pointer items-center gap-1.5 text-left text-sm font-bold text-[var(--dex-text)] underline decoration-[var(--dex-text-muted)]/45 decoration-dotted underline-offset-4 transition-colors hover:text-sky-700 hover:decoration-sky-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:hover:text-sky-300"
                            >
                              <Swords className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                              <span>{entry.moveNameZh}</span>
                            </button>
                          </td>
                          <td
                            className="px-4 py-3 align-top whitespace-nowrap"
                            title={moveParamTitle}
                          >
                            {move ? (
                              <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                <TypeBadge type={move.type} size="sm" />
                                <span
                                  className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap ${getCategoryStyle(move.category)}`}
                                >
                                  {move.category}
                                </span>
                                <span
                                  className={`lg-num inline-block w-8 text-right text-xs font-semibold whitespace-nowrap ${
                                    powerText === '—'
                                      ? 'text-[var(--dex-text-muted)]'
                                      : 'text-[var(--dex-text)]'
                                  }`}
                                >
                                  {powerText}
                                </span>
                              </div>
                            ) : (
                              <span className="text-xs text-[var(--dex-text-muted)]">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3 align-top whitespace-nowrap">
                            <div className="flex flex-col gap-0.5">
                              <div className="inline-flex items-center gap-1.5">
                                <span className="text-xs font-semibold text-[var(--dex-text)]">
                                  {entry.gameGroup}
                                </span>
                                {isCurrentVersionEntry && (
                                  <span
                                    title={
                                      currentGameVersion
                                        ? `匹配当前游玩版本《${currentGameVersion.name}》`
                                        : '当前游玩版本'
                                    }
                                    className="inline-flex shrink-0 items-center rounded-full border border-sky-300/80 bg-sky-50 px-1.5 py-0 text-[10px] font-semibold leading-4 text-sky-700 dark:border-sky-500/40 dark:bg-sky-500/18 dark:text-sky-200"
                                  >
                                    当前
                                  </span>
                                )}
                              </div>
                              <span className="text-[11px] text-[var(--dex-text-muted)]">
                                {getGenLabel(entry.gen)}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3 align-top text-xs leading-relaxed text-[var(--dex-text-muted)]">
                            {entry.obtainMissing ? (
                              <span className="italic opacity-75">{entry.obtain}</span>
                            ) : (
                              <LocationRichText
                                text={entry.obtain}
                                pooledSpans={entry.locSpans}
                                locPool={tmDataset?.locPool}
                                context={{
                                  gen: entry.gen,
                                  versions: entry.gameGroup,
                                  versionId: isCurrentVersionEntry ? currentGameVersion?.id : undefined,
                                }}
                                sourceContext={{
                                  kind: 'tm',
                                  id: entry.id,
                                  nameZh: `${entry.code} ${entry.moveNameZh}`,
                                  versionId: isCurrentVersionEntry ? currentGameVersion?.id : undefined,
                                  versions: entry.gameGroup,
                                  gen: entry.gen,
                                  detailText: entry.obtain,
                                }}
                              />
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}

      {/* 公共紧凑分页条（双视图复用） */}
      {!loading && !error && activeTotalCount > pageSize && (
        <nav
          ref={pagePickerRef}
          aria-label={tab === 'items' ? '道具百科分页' : '招式机总库分页'}
          className="relative flex flex-wrap items-center justify-center gap-3 pt-3"
        >
          {pagePickerOpen && (
            <div
              role="dialog"
              aria-label="选择跳转页数"
              className="absolute bottom-full left-1/2 z-30 mb-2.5 w-60 -translate-x-1/2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-3 shadow-xl backdrop-blur-xl"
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
                      onClick={() => handlePageChange(target)}
                      className={`lg-num h-8 cursor-pointer rounded-xl text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                        active
                          ? 'bg-sky-500 text-white shadow-sm'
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
              onClick={() => handlePageChange(Math.max(1, safePage - 1))}
            >
              <ChevronLeft />
              上一页
            </GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <GlassButtonGroupItem
              aria-haspopup="dialog"
              aria-expanded={pagePickerOpen}
              aria-label={`当前第 ${safePage} 页，共 ${totalPages} 页，点击选择页数`}
              onClick={() => setPagePickerOpen((prev) => !prev)}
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
              onClick={() => handlePageChange(Math.min(totalPages, safePage + 1))}
            >
              下一页
              <ChevronRight />
            </GlassButtonGroupItem>
          </GlassButtonGroup>
        </nav>
      )}

      {/* 外层未挂载全局 ItemDialogProvider 时的安全兜底弹窗 */}
      {!hasItemProvider && (
        <ItemDetailDialog
          open={fallbackDialogOpen}
          itemQuery={fallbackItemQuery}
          onOpenChange={setFallbackDialogOpen}
        />
      )}
    </div>
  )
}

export default ItemsPage
