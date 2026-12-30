import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Copy,
  Disc3,
  ExternalLink,
  List,
  MapPin,
  RefreshCw,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Swords,
  X,
} from 'lucide-react'
import { AndroidFilterSheet } from '@/components/AndroidFilterSheet'
import { GameVersionPillSelect } from '@/components/GameVersionPillSelect'
import { toast } from '@/components/liquid-glass/glass-toast'
import {
  type LocationBreadcrumbEntry,
  LocationCompassNav,
} from '@/components/maps/LocationCompassNav'
import { LocationItemsSection } from '@/components/maps/LocationItemsSection'
import { LocationMapStage } from '@/components/maps/LocationMapStage'
import { LocationWildTable } from '@/components/maps/LocationWildTable'
import { getGameVersionById } from '@/data/gameVersions'
import { copyTextSafely } from '@/lib/androidNative'
import { centerHorizontalTabInContainer } from '@/lib/androidScroll'
import { useBackHandler } from '@/lib/backHandler'
import { loadBossBattles } from '@/lib/dataLoader'
import { useGameContext } from '@/lib/gameContext'
import {
  getCachedLocationsIndex,
  getCachedRegionLocations,
  getLocationsDerivedIndex,
  loadLocationsIndex,
  loadRegionLocations,
  LOCATION_CATEGORY_LABELS,
  resolveCanonicalLocationId,
  searchLocations,
} from '@/lib/locationsLoader'
import { isAndroidApp } from '@/lib/platform'
import type { BossTrainer } from '@/types/battle'
import type {
  CoordinateType,
  LocationCategory,
  LocationDetail,
  LocationIndexItem,
  LocationsIndexDataset,
  RegionId,
} from '@/types/location'

type DetailTabKey = 'wild' | 'items' | 'facilities'
type CategoryFilterKey = 'all' | Exclude<LocationCategory, 'other'> | 'other'
type ContentFilterKey = 'wild' | 'items' | 'tm'

const MAX_BREADCRUMBS = 5

const CATEGORY_FILTER_OPTIONS: ReadonlyArray<{ key: CategoryFilterKey; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'town', label: '城镇' },
  { key: 'route', label: '道路' },
  { key: 'water', label: '水路' },
  { key: 'dungeon', label: '洞窟森林' },
  { key: 'facility', label: '设施' },
  { key: 'wild_area', label: '旷野' },
]

const CONTENT_FILTER_OPTIONS: ReadonlyArray<{ key: ContentFilterKey; label: string }> = [
  { key: 'wild', label: '含野生' },
  { key: 'items', label: '含道具' },
  { key: 'tm', label: '含 TM' },
]

const COORDINATE_TYPE_META: Record<
  CoordinateType,
  { label: string; desc: string; className: string }
> = {
  exact_polygon: {
    label: '精准区域热区',
    desc: '对应地区地图官方可交互多边形坐标',
    className:
      'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  },
  exact_point: {
    label: '精准点位坐标',
    desc: '对应地区底图精确点位标记',
    className:
      'border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300',
  },
  parent_inherited: {
    label: '继承父地点位置',
    desc: '属于子区域/子设施，定位复用父地点坐标',
    className:
      'border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300',
  },
  region_only: {
    label: '仅地区总图',
    desc: '百科暂未提供单点坐标，仅展示所属地区全图',
    className:
      'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]',
  },
}

/** 游戏版本 ID 到默认地区与关联子域的映射 */
const VERSION_TO_REGIONS: Readonly<Record<string, { primary: RegionId; related: RegionId[] }>> = {
  scarlet: { primary: 'paldea', related: ['paldea', 'kitakami', 'blueberry'] },
  violet: { primary: 'paldea', related: ['paldea', 'kitakami', 'blueberry'] },
  'legends-za': { primary: 'lumiose-za', related: ['lumiose-za'] },
  'legends-arceus': { primary: 'hisui', related: ['hisui'] },
  'brilliant-diamond': { primary: 'sinnoh', related: ['sinnoh'] },
  'shining-pearl': { primary: 'sinnoh', related: ['sinnoh'] },
  sword: { primary: 'galar', related: ['galar'] },
  shield: { primary: 'galar', related: ['galar'] },
  'lets-go-pikachu': { primary: 'kanto', related: ['kanto'] },
  'lets-go-eevee': { primary: 'kanto', related: ['kanto'] },
  'ultra-sun': { primary: 'alola', related: ['alola'] },
  'ultra-moon': { primary: 'alola', related: ['alola'] },
  sun: { primary: 'alola', related: ['alola'] },
  moon: { primary: 'alola', related: ['alola'] },
  'omega-ruby': { primary: 'hoenn', related: ['hoenn'] },
  'alpha-sapphire': { primary: 'hoenn', related: ['hoenn'] },
  x: { primary: 'kalos', related: ['kalos'] },
  y: { primary: 'kalos', related: ['kalos'] },
  'black-2': { primary: 'unova', related: ['unova'] },
  'white-2': { primary: 'unova', related: ['unova'] },
  black: { primary: 'unova', related: ['unova'] },
  white: { primary: 'unova', related: ['unova'] },
  heartgold: { primary: 'johto', related: ['johto', 'kanto'] },
  soulsilver: { primary: 'johto', related: ['johto', 'kanto'] },
  platinum: { primary: 'sinnoh', related: ['sinnoh'] },
  diamond: { primary: 'sinnoh', related: ['sinnoh'] },
  pearl: { primary: 'sinnoh', related: ['sinnoh'] },
  firered: { primary: 'kanto', related: ['kanto', 'sevii'] },
  leafgreen: { primary: 'kanto', related: ['kanto', 'sevii'] },
  emerald: { primary: 'hoenn', related: ['hoenn'] },
  ruby: { primary: 'hoenn', related: ['hoenn'] },
  sapphire: { primary: 'hoenn', related: ['hoenn'] },
  crystal: { primary: 'johto', related: ['johto', 'kanto'] },
  gold: { primary: 'johto', related: ['johto', 'kanto'] },
  silver: { primary: 'johto', related: ['johto', 'kanto'] },
  yellow: { primary: 'kanto', related: ['kanto'] },
  red: { primary: 'kanto', related: ['kanto'] },
  green: { primary: 'kanto', related: ['kanto'] },
  blue: { primary: 'kanto', related: ['kanto'] },
}

const REGION_REPRESENTATIVE_IDS: Partial<Record<RegionId, string[]>> = {
  sinnoh: ['sinnoh-route-221'],
  johto: ['johto-national-park'],
}

function pickRepresentativeLocation(
  dataset: LocationsIndexDataset,
  regionId: RegionId,
): LocationIndexItem | null {
  const { byId, byRegion } = getLocationsDerivedIndex(dataset)
  const list = byRegion.get(regionId) ?? []
  if (list.length === 0) return dataset.locations[0] ?? null

  const preferredIds = REGION_REPRESENTATIVE_IDS[regionId]
  if (preferredIds) {
    for (const id of preferredIds) {
      const hit = byId.get(id)
      if (hit && hit.regionId === regionId) return hit
    }
  }

  const exactRich = list.find(
    (loc) =>
      loc.coordinateType === 'exact_polygon' &&
      (loc.category === 'route' || loc.category === 'town' || loc.category === 'facility') &&
      loc.wildCount + loc.itemCount > 0,
  )
  if (exactRich) return exactRich

  const anyExact = list.find((loc) => loc.coordinateType === 'exact_polygon')
  if (anyExact) return anyExact

  const anyPoint = list.find((loc) => loc.coordinateType === 'exact_point')
  if (anyPoint) return anyPoint

  const anyRich = list.find((loc) => loc.wildCount + loc.itemCount > 0)
  return anyRich ?? list[0]
}

function parseDetailTab(raw: string | null): DetailTabKey {
  if (raw === 'items' || raw === 'facilities' || raw === 'wild') return raw
  return 'wild'
}

export function WorldMapPage() {
  const isAndroid = isAndroidApp()
  const navigate = useNavigate()
  const location = useLocation()
  const { locationId: rawLocationParam } = useParams<{ locationId?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const gameCtx = useGameContext()

  const queryVer = searchParams.get('ver')?.trim() || null
  const effectiveVersionId = queryVer ?? gameCtx.selectedVersionId ?? null
  const activeVersionInfo = useMemo(
    () => getGameVersionById(effectiveVersionId) ?? null,
    [effectiveVersionId],
  )
  const versionRegions = activeVersionInfo
    ? VERSION_TO_REGIONS[activeVersionInfo.id] ?? null
    : null

  const highlightPokemonId = useMemo(() => {
    const raw = Number.parseInt(searchParams.get('pokemon') ?? '', 10)
    return Number.isInteger(raw) && raw > 0 ? raw : undefined
  }, [searchParams])

  // 全局地点索引
  const [indexDataset, setIndexDataset] = useState<LocationsIndexDataset | null>(() =>
    getCachedLocationsIndex(),
  )
  const [indexLoading, setIndexLoading] = useState<boolean>(() => !getCachedLocationsIndex())
  const [indexError, setIndexError] = useState<string | null>(null)

  // 地区与筛选状态
  const [activeRegionId, setActiveRegionId] = useState<RegionId>('sinnoh')
  const [searchQuery, setSearchQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilterKey>('all')
  const [contentFilters, setContentFilters] = useState<Set<ContentFilterKey>>(() => new Set())
  const [onlyUncaught, setOnlyUncaught] = useState(false)
  const [detailTab, setDetailTab] = useState<DetailTabKey>(() =>
    parseDetailTab(searchParams.get('tab')),
  )

  // 当前选中地点与足迹面包屑（纯内存，最多 5 步，不落盘）
  const [activeLocationId, setActiveLocationId] = useState<string | null>(null)
  const [missingNotice, setMissingNotice] = useState<string | null>(null)
  const [breadcrumbs, setBreadcrumbs] = useState<LocationBreadcrumbEntry[]>([])

  // 地区分片详情状态
  const [regionDetailMap, setRegionDetailMap] = useState<Record<string, LocationDetail> | null>(
    null,
  )
  const [regionDetailRegion, setRegionDetailRegion] = useState<RegionId | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

  // 懒加载 Boss 信息（仅切换到设施/Boss 标签且存在 relatedBossIds 时）
  const [bossMap, setBossMap] = useState<Map<string, BossTrainer> | null>(null)
  const [bossLoading, setBossLoading] = useState(false)

  // 安卓专属弹层
  const [filterSheetOpen, setFilterSheetOpen] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)

  const regionScrollRef = useRef<HTMLDivElement | null>(null)
  const regionChipRefs = useRef<Partial<Record<RegionId, HTMLButtonElement | null>>>({})
  const listContainerRef = useRef<HTMLDivElement | null>(null)

  useBackHandler(
    pickerOpen,
    () => {
      setPickerOpen(false)
      return true
    },
    { priority: 10, id: 'world-map-location-picker' },
  )

  // 加载地点索引
  const reloadIndex = useCallback(async (force = false) => {
    setIndexLoading(true)
    setIndexError(null)
    try {
      const data = await loadLocationsIndex(force)
      setIndexDataset(data)
    } catch (err) {
      setIndexError(err instanceof Error ? err.message : '地点索引加载失败，请稍后重试。')
    } finally {
      setIndexLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!indexDataset) {
      void reloadIndex(false)
    }
  }, [indexDataset, reloadIndex])

  const derived = useMemo(
    () => (indexDataset ? getLocationsDerivedIndex(indexDataset) : null),
    [indexDataset],
  )

  // 解析路由参数 / 初始默认地点
  useEffect(() => {
    if (!indexDataset || !derived) return

    if (rawLocationParam) {
      let decoded = rawLocationParam
      try {
        decoded = decodeURIComponent(rawLocationParam)
      } catch {
        decoded = rawLocationParam
      }
      const canonicalId = resolveCanonicalLocationId(decoded, indexDataset)
      if (canonicalId) {
        const target = derived.byId.get(canonicalId)
        if (target) {
          setMissingNotice(null)
          setActiveLocationId(target.id)
          setActiveRegionId(target.regionId)
          if (canonicalId !== decoded) {
            navigate(`/maps/${encodeURIComponent(canonicalId)}${location.search}`, {
              replace: true,
            })
          }
          return
        }
      }

      // 无法解析时优雅回退并提示
      const fallbackRegion: RegionId =
        (versionRegions?.primary && derived.byRegion.has(versionRegions.primary)
          ? versionRegions.primary
          : indexDataset.regions[0]?.id) ?? 'sinnoh'
      const fallback = pickRepresentativeLocation(indexDataset, fallbackRegion)
      setMissingNotice(`未找到地点「${decoded}」，已为你展示 ${fallback?.fullNameZh ?? '代表地点'}。`)
      if (fallback) {
        setActiveLocationId(fallback.id)
        setActiveRegionId(fallback.regionId)
      }
      return
    }

    // 无 :locationId 时：若当前已有合法选中地点则保留，否则按游玩版本选默认代表地点
    if (activeLocationId && derived.byId.has(activeLocationId)) {
      return
    }

    setMissingNotice(null)
    const targetRegion: RegionId =
      versionRegions?.primary && derived.byRegion.has(versionRegions.primary)
        ? versionRegions.primary
        : indexDataset.regions.some((r) => r.id === 'sinnoh')
          ? 'sinnoh'
          : indexDataset.regions[0]?.id ?? 'sinnoh'
    const representative = pickRepresentativeLocation(indexDataset, targetRegion)
    if (representative) {
      setActiveRegionId(representative.regionId)
      setActiveLocationId(representative.id)
    }
  }, [
    indexDataset,
    derived,
    rawLocationParam,
    versionRegions,
    activeLocationId,
    navigate,
    location.search,
  ])

  // 当 activeRegionId 变化时加载该地区详情分片
  const reloadRegionDetail = useCallback(async (regionId: RegionId, force = false) => {
    const cached = !force ? getCachedRegionLocations(regionId) : null
    if (cached) {
      setRegionDetailMap(cached.locations)
      setRegionDetailRegion(regionId)
      setDetailError(null)
      setDetailLoading(false)
      return
    }
    setDetailLoading(true)
    setDetailError(null)
    try {
      const data = await loadRegionLocations(regionId, force)
      setRegionDetailMap(data.locations)
      setRegionDetailRegion(regionId)
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : '地区详情加载失败，请稍后重试。')
      setRegionDetailMap(null)
      setRegionDetailRegion(null)
    } finally {
      setDetailLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!indexDataset) return
    void reloadRegionDetail(activeRegionId, false)
  }, [indexDataset, activeRegionId, reloadRegionDetail])

  // 安卓端地区胶囊切换后水平居中
  useEffect(() => {
    if (!isAndroid) return
    const chip = regionChipRefs.current[activeRegionId]
    if (chip && regionScrollRef.current) {
      centerHorizontalTabInContainer(regionScrollRef.current, chip)
    }
  }, [isAndroid, activeRegionId])

  const activeIndexItem = useMemo<LocationIndexItem | null>(() => {
    if (!derived || !activeLocationId) return null
    return derived.byId.get(activeLocationId) ?? null
  }, [derived, activeLocationId])

  const activeDetail = useMemo<LocationDetail | null>(() => {
    if (!activeIndexItem || !regionDetailMap || regionDetailRegion !== activeIndexItem.regionId) {
      return null
    }
    return regionDetailMap[activeIndexItem.id] ?? null
  }, [activeIndexItem, regionDetailMap, regionDetailRegion])

  const parentLocationRef = useMemo<{ id: string; nameZh: string } | undefined>(() => {
    if (!activeIndexItem?.parentLocationId || !derived) return undefined
    const parentItem = derived.byId.get(activeIndexItem.parentLocationId)
    return {
      id: activeIndexItem.parentLocationId,
      nameZh: parentItem?.nameZh ?? activeIndexItem.parentNameZh ?? activeIndexItem.parentLocationId,
    }
  }, [activeIndexItem, derived])

  // 懒加载 Boss 数据（仅切到设施机制与关联 Boss 且存在 relatedBossIds 时触发）
  useEffect(() => {
    if (detailTab !== 'facilities') return
    if (!activeDetail?.relatedBossIds || activeDetail.relatedBossIds.length === 0) return
    if (bossMap || bossLoading) return
    let cancelled = false
    setBossLoading(true)
    void loadBossBattles()
      .then((dataset) => {
        if (cancelled) return
        const map = new Map<string, BossTrainer>()
        for (const trainer of dataset.trainers) {
          map.set(trainer.id, trainer)
        }
        setBossMap(map)
      })
      .catch(() => {
        // 静默降级：保留 Boss ID 跳转按钮
      })
      .finally(() => {
        if (!cancelled) setBossLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [detailTab, activeDetail, bossMap, bossLoading])

  // 过滤当前地区地点列表
  const filteredLocations = useMemo<LocationIndexItem[]>(() => {
    if (!indexDataset || !derived) return []
    const base = searchQuery.trim()
      ? searchLocations(indexDataset, searchQuery.trim(), 200, activeRegionId)
      : derived.byRegion.get(activeRegionId) ?? []

    return base.filter((loc) => {
      if (categoryFilter !== 'all' && loc.category !== categoryFilter) return false
      if (contentFilters.has('wild') && loc.wildCount <= 0) return false
      if (contentFilters.has('items') && loc.itemCount <= 0) return false
      if (contentFilters.has('tm') && loc.tmCount <= 0) return false
      return true
    })
  }, [indexDataset, derived, searchQuery, activeRegionId, categoryFilter, contentFilters])

  // 同画布地点（用于地图热区点选）
  const canvasLocations = useMemo<LocationIndexItem[]>(() => {
    if (!derived || !activeIndexItem) return []
    return derived.byCanvas.get(activeIndexItem.mapCanvasId) ?? []
  }, [derived, activeIndexItem])

  // 站内切换地点（带内存足迹面包屑）
  const navigateToLocation = useCallback(
    (targetId: string, options?: { pushBreadcrumb?: boolean; skipUrl?: boolean }) => {
      if (!indexDataset || !derived) return
      const canonical = resolveCanonicalLocationId(targetId, indexDataset) ?? targetId
      const target = derived.byId.get(canonical)
      if (!target) return

      const shouldPush = options?.pushBreadcrumb !== false
      if (shouldPush && activeIndexItem && activeIndexItem.id !== target.id) {
        setBreadcrumbs((prev) => {
          const filtered = prev.filter((item) => item.id !== activeIndexItem.id)
          const next: LocationBreadcrumbEntry[] = [
            ...filtered,
            {
              id: activeIndexItem.id,
              nameZh: activeIndexItem.nameZh,
              regionId: activeIndexItem.regionId,
            },
          ]
          return next.slice(-MAX_BREADCRUMBS)
        })
      }

      setMissingNotice(null)
      setActiveRegionId(target.regionId)
      setActiveLocationId(target.id)

      if (!options?.skipUrl) {
        const nextSearch = searchParams.toString()
        navigate(`/maps/${encodeURIComponent(target.id)}${nextSearch ? `?${nextSearch}` : ''}`)
      }
    },
    [indexDataset, derived, activeIndexItem, navigate, searchParams],
  )

  const handleBackBreadcrumb = useCallback(() => {
    if (breadcrumbs.length === 0) return
    const prev = breadcrumbs[breadcrumbs.length - 1]
    setBreadcrumbs((list) => list.slice(0, -1))
    navigateToLocation(prev.id, { pushBreadcrumb: false })
  }, [breadcrumbs, navigateToLocation])

  const handleRegionSelect = useCallback(
    (regionId: RegionId) => {
      if (!indexDataset) return
      setActiveRegionId(regionId)
      const nextLoc = pickRepresentativeLocation(indexDataset, regionId)
      if (nextLoc) {
        navigateToLocation(nextLoc.id, { pushBreadcrumb: true })
      }
    },
    [indexDataset, navigateToLocation],
  )

  const handleVersionChange = useCallback(
    (nextVer: string | null) => {
      gameCtx.setSelectedGameVersion(nextVer)
      const nextParams = new URLSearchParams(searchParams)
      if (nextVer) nextParams.set('ver', nextVer)
      else nextParams.delete('ver')
      setSearchParams(nextParams, { replace: true })
    },
    [gameCtx, searchParams, setSearchParams],
  )

  const handleToggleContentFilter = useCallback((key: ContentFilterKey) => {
    setContentFilters((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  const handleResetFilters = useCallback(() => {
    setSearchQuery('')
    setCategoryFilter('all')
    setContentFilters(new Set())
    setOnlyUncaught(false)
  }, [])

  const handleNavigatePokemon = useCallback(
    (pokemonId: number, formKey?: string) => {
      const params = new URLSearchParams()
      params.set('tab', 'distribution')
      if (formKey && formKey !== 'default') {
        params.set('form', formKey)
      }
      navigate(`/pokemon/${pokemonId}?${params.toString()}`, {
        state: { backTo: `${location.pathname}${location.search}` },
      })
    },
    [navigate, location.pathname, location.search],
  )

  const handleListKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (filteredLocations.length === 0) return
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      e.preventDefault()
      const idx = filteredLocations.findIndex((loc) => loc.id === activeLocationId)
      const delta = e.key === 'ArrowDown' ? 1 : -1
      const nextIdx =
        idx < 0
          ? delta > 0
            ? 0
            : filteredLocations.length - 1
          : (idx + delta + filteredLocations.length) % filteredLocations.length
      const nextLoc = filteredLocations[nextIdx]
      if (nextLoc) {
        navigateToLocation(nextLoc.id, { pushBreadcrumb: false })
        const el = listContainerRef.current?.querySelector<HTMLElement>(
          `[data-loc-id="${nextLoc.id}"]`,
        )
        el?.scrollIntoView({ block: 'nearest' })
      }
    },
    [filteredLocations, activeLocationId, navigateToLocation],
  )

  const handleStepLocation = useCallback(
    (delta: -1 | 1) => {
      if (filteredLocations.length <= 1) return
      const idx = filteredLocations.findIndex((loc) => loc.id === activeLocationId)
      const nextIdx =
        idx < 0
          ? 0
          : (idx + delta + filteredLocations.length) % filteredLocations.length
      const nextLoc = filteredLocations[nextIdx]
      if (nextLoc) {
        navigateToLocation(nextLoc.id, { pushBreadcrumb: false })
      }
    },
    [filteredLocations, activeLocationId, navigateToLocation],
  )

  const activeFilterCount = useMemo(() => {
    let count = 0
    if (categoryFilter !== 'all') count += 1
    count += contentFilters.size
    if (onlyUncaught) count += 1
    if (searchQuery.trim()) count += 1
    return count
  }, [categoryFilter, contentFilters, onlyUncaught, searchQuery])

  const activeRegionMeta = useMemo(
    () => indexDataset?.regions.find((r) => r.id === activeRegionId) ?? null,
    [indexDataset, activeRegionId],
  )

  const activeCanvas = useMemo(() => {
    if (!indexDataset || !activeIndexItem) return null
    return (
      indexDataset.canvases[activeIndexItem.mapCanvasId] ??
      (activeRegionMeta ? indexDataset.canvases[activeRegionMeta.defaultCanvasId] : null) ??
      null
    )
  }, [indexDataset, activeIndexItem, activeRegionMeta])

  const handleCopyLocationInfo = useCallback(async () => {
    if (!activeIndexItem) return
    const archiveDate = activeDetail?.verification.archiveDate ?? indexDataset?.archiveDate ?? '2026-09-27'
    const coordMeta = COORDINATE_TYPE_META[activeIndexItem.coordinateType]
    const lines = [
      `【地区地图】${activeIndexItem.fullNameZh}`,
      `所属地区：${activeRegionMeta?.nameZh ?? activeIndexItem.regionId}（${LOCATION_CATEGORY_LABELS[activeIndexItem.category]}）`,
      `百科词条：${activeDetail?.verification.wikiTitle ?? activeIndexItem.wikiTitle}（52poke 归档 ${archiveDate}）`,
      `坐标类型：${coordMeta.label}${activeIndexItem.coordinateNote ? ` · ${activeIndexItem.coordinateNote}` : ''}`,
      activeDetail?.mapDesc ? `地图简介：${activeDetail.mapDesc}` : '',
      activeIndexItem.summary ? `地点概要：${activeIndexItem.summary}` : '',
      `统计：野生 ${activeIndexItem.wildCount} 条 ｜ 道具 ${activeIndexItem.itemCount} 项 ｜ 招式机 ${activeIndexItem.tmCount} 项 ｜ 连通 ${activeIndexItem.connectionCount} 处`,
    ].filter(Boolean)

    const ok = await copyTextSafely(lines.join('\n'), activeIndexItem.fullNameZh)
    if (ok) {
      toast.success('地点信息已复制到剪贴板', { description: activeIndexItem.fullNameZh })
    } else {
      toast.warning('当前环境限制了自动复制', { description: '请手动选取页面中的地点信息' })
    }
  }, [activeIndexItem, activeDetail, activeRegionMeta, indexDataset])

  const currentIdxInFiltered = useMemo(
    () => filteredLocations.findIndex((loc) => loc.id === activeLocationId),
    [filteredLocations, activeLocationId],
  )

  const coordMeta = activeIndexItem
    ? COORDINATE_TYPE_META[activeIndexItem.coordinateType]
    : null

  const archiveDate =
    activeDetail?.verification.archiveDate ?? indexDataset?.archiveDate ?? '2026-09-27'

  const relatedBosses = useMemo(() => {
    const ids = activeDetail?.relatedBossIds ?? []
    return ids.map((id) => ({ id, trainer: bossMap?.get(id) ?? null }))
  }, [activeDetail, bossMap])

  // 加载态
  if (indexLoading && !indexDataset) {
    return (
      <div className="mx-auto flex w-full max-w-[1380px] flex-col gap-4 px-3 py-5 sm:px-5">
        <div className="flex items-center gap-2.5 text-sm font-semibold text-[var(--dex-text)]">
          <Compass className="size-5 animate-spin text-[var(--dex-accent-text)]" aria-hidden="true" />
          正在载入地区地图与地点图鉴…
        </div>
        <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
          <div className="h-[420px] animate-pulse rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70" />
          <div className="h-[420px] animate-pulse rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70" />
        </div>
      </div>
    )
  }

  // 错误态
  if (indexError || !indexDataset) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col items-center justify-center gap-3 px-4 py-16 text-center">
        <AlertCircle className="size-10 text-amber-500" aria-hidden="true" />
        <h1 className="text-lg font-bold text-[var(--dex-text)]">地区地图数据暂未就绪</h1>
        <p className="text-sm text-[var(--dex-text-muted)]">
          {indexError ?? '未获取到离线地点索引文件，请确认数据构建完成后重试。'}
        </p>
        <button
          type="button"
          onClick={() => void reloadIndex(true)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--dex-accent)] px-4 py-2 text-xs font-bold text-[var(--dex-accent-contrast)] shadow-xs transition active:scale-95"
        >
          <RefreshCw className="size-3.5" aria-hidden="true" />
          重新加载
        </button>
      </div>
    )
  }

  // 通用：右栏详情下区 3 标签内容
  const renderDetailTabsSection = () => (
    <section className="overflow-hidden rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]">
      <div
        role="tablist"
        aria-label="地点详情标签"
        className={`flex items-center gap-1 border-b border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 p-1.5 ${
          isAndroid ? 'android-no-scrollbar overflow-x-auto' : 'flex-wrap'
        }`}
      >
        {(
          [
            {
              key: 'wild' as const,
              label: '野生宝可梦',
              count: activeDetail?.wildEncounters.length ?? activeIndexItem?.wildCount ?? 0,
              icon: Sparkles,
            },
            {
              key: 'items' as const,
              label: '道具与招式机',
              count:
                activeDetail?.items.length ??
                (activeIndexItem ? activeIndexItem.itemCount + activeIndexItem.tmCount : 0),
              icon: Disc3,
            },
            {
              key: 'facilities' as const,
              label: '设施机制与关联 Boss',
              count:
                (activeDetail?.facilities?.length ?? 0) +
                (activeDetail?.specialNotes?.length ?? 0) +
                (activeDetail?.relatedBossIds?.length ?? 0),
              icon: Shield,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon
          const selected = detailTab === tab.key
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setDetailTab(tab.key)}
              className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                selected
                  ? 'bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                  : 'text-[var(--dex-text-muted)] hover:bg-[var(--dex-panel-bg)] hover:text-[var(--dex-text)]'
              }`}
            >
              <Icon className="size-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
              <span
                className={`rounded-full px-1.5 py-px text-[10px] font-bold tabular-nums ${
                  selected
                    ? 'bg-white/20 text-[var(--dex-accent-contrast)]'
                    : 'bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          )
        })}
      </div>

      <div className={isAndroid ? 'p-3' : 'p-4'}>
        {detailLoading && !activeDetail ? (
          <div className="flex flex-col gap-2 py-8">
            <div className="h-8 animate-pulse rounded-xl bg-[var(--dex-panel-subtle)]" />
            <div className="h-24 animate-pulse rounded-xl bg-[var(--dex-panel-subtle)]/70" />
          </div>
        ) : detailError && !activeDetail ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--dex-border)] px-4 py-8 text-center">
            <p className="text-xs text-[var(--dex-text-muted)]">{detailError}</p>
            <button
              type="button"
              onClick={() => void reloadRegionDetail(activeRegionId, true)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--dex-accent-text)]"
            >
              <RefreshCw className="size-3" aria-hidden="true" />
              重试加载该地区详情
            </button>
          </div>
        ) : detailTab === 'wild' ? (
          <LocationWildTable
            encounters={activeDetail?.wildEncounters ?? []}
            defaultVersionId={effectiveVersionId}
            highlightPokemonId={highlightPokemonId}
            onNavigatePokemon={handleNavigatePokemon}
            onlyUncaught={onlyUncaught}
            onOnlyUncaughtChange={setOnlyUncaught}
            compact={isAndroid}
          />
        ) : detailTab === 'items' ? (
          <LocationItemsSection
            items={activeDetail?.items ?? []}
            defaultVersionId={effectiveVersionId}
            currentLocationId={activeIndexItem?.id}
            currentLocationNameZh={activeIndexItem?.fullNameZh}
            compact={isAndroid}
          />
        ) : (
          <div className="flex flex-col gap-4">
            {/* 设施标签 */}
            {activeDetail?.facilities && activeDetail.facilities.length > 0 && (
              <div>
                <h3 className="mb-2 text-xs font-bold text-[var(--dex-text)]">地点设施与功能</h3>
                <div className="flex flex-wrap gap-1.5">
                  {activeDetail.facilities.map((fac, idx) => (
                    <span
                      key={`${fac}-${idx}`}
                      className="inline-flex items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--dex-text)]"
                    >
                      {fac}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* 特殊机制/备注 */}
            {activeDetail?.specialNotes && activeDetail.specialNotes.length > 0 && (
              <div>
                <h3 className="mb-2 text-xs font-bold text-[var(--dex-text)]">特色机制与备注</h3>
                <ul className="space-y-1.5 rounded-xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/40 p-3 text-xs leading-relaxed text-[var(--dex-text)]">
                  {activeDetail.specialNotes.map((note, idx) => (
                    <li key={idx} className="flex gap-2">
                      <span
                        aria-hidden="true"
                        className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[var(--dex-accent)]"
                      />
                      <span>{note}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* 关联子活动页面 */}
            {activeDetail?.linkedSubPages && activeDetail.linkedSubPages.length > 0 && (
              <div>
                <h3 className="mb-2 text-xs font-bold text-[var(--dex-text)]">已聚合子活动</h3>
                <div className="flex flex-wrap gap-1.5">
                  {activeDetail.linkedSubPages.map((sub, idx) => (
                    <span
                      key={`${sub}-${idx}`}
                      className="inline-flex items-center rounded-full border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--dex-accent-text)]"
                    >
                      {sub}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* 关联 Boss 战斗 */}
            <div>
              <h3 className="mb-2 inline-flex items-center gap-1.5 text-xs font-bold text-[var(--dex-text)]">
                <Swords className="size-3.5 text-[var(--dex-accent-text)]" aria-hidden="true" />
                关联 Boss 战
              </h3>
              {relatedBosses.length > 0 ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {relatedBosses.map(({ id, trainer }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => navigate(`/battle?tab=boss&boss=${encodeURIComponent(id)}`)}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 px-3 py-2.5 text-left transition-colors hover:border-[var(--dex-accent-border)] hover:bg-[var(--dex-accent-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-[var(--dex-text)]">
                          {trainer?.nameZh ?? id}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-[var(--dex-text-muted)]">
                          {trainer
                            ? `${trainer.summary || `王牌 · ${trainer.aceName}`}`
                            : bossLoading
                              ? '正在载入头目资料…'
                              : '查看 Boss 战斗配置'}
                        </div>
                      </div>
                      <ExternalLink className="size-3.5 shrink-0 text-[var(--dex-accent-text)]" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              ) : (
                <p className="rounded-xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/35 px-3 py-4 text-xs text-[var(--dex-text-muted)]">
                  该地点暂无直连的道馆/冠军/头目战记录。
                </p>
              )}
            </div>

            {!activeDetail?.facilities?.length &&
              !activeDetail?.specialNotes?.length &&
              !activeDetail?.linkedSubPages?.length &&
              relatedBosses.length === 0 && (
                <p className="text-center text-xs text-[var(--dex-text-muted)]">
                  暂无额外设施机制与关联 Boss 说明。
                </p>
              )}
          </div>
        )}
      </div>
    </section>
  )

  // 通用：底部核准溯源栏
  const renderVerificationFooter = () => {
    if (!activeIndexItem || !coordMeta) return null
    const originalMapFormatNote = activeIndexItem.originalMapAnimated
      ? activeIndexItem.originalMapSourceFile?.toLowerCase().endsWith('.gif')
        ? 'GIF 动图'
        : 'APNG 动图'
      : ''
    return (
      <footer className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 px-3.5 py-2.5 text-[11px] text-[var(--dex-text-muted)]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="size-3.5" aria-hidden="true" />
            52poke 核准
          </span>
          <span>归档日期：{archiveDate}</span>
          <span>
            百科词条：
            <strong className="font-semibold text-[var(--dex-text)]">
              {activeDetail?.verification.wikiTitle ?? activeIndexItem.wikiTitle}
            </strong>
          </span>
          <span title={coordMeta.desc}>
            坐标类型：{coordMeta.label}（{activeIndexItem.coordinateType}）
          </span>
          {activeIndexItem.coordinateNote && (
            <span className="text-[var(--dex-text)]">{activeIndexItem.coordinateNote}</span>
          )}
          {activeIndexItem.hasOriginalMap && activeIndexItem.originalMapSourceFile && (
            <span>
              原版定位图：{activeIndexItem.originalMapSourceFile}
              {originalMapFormatNote ? `（${originalMapFormatNote}）` : ''}
            </span>
          )}
          {activeIndexItem.hasSceneImage && activeIndexItem.sceneSourceFile && (
            <span>实景图：{activeIndexItem.sceneSourceFile}</span>
          )}
        </div>
        <button
          type="button"
          onClick={() => void handleCopyLocationInfo()}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--dex-text)] transition-colors hover:border-[var(--dex-accent-border)] hover:text-[var(--dex-accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
        >
          <Copy className="size-3" aria-hidden="true" />
          复制地点信息
        </button>
      </footer>
    )
  }

  // ====================== 安卓端专属视图 ======================
  if (isAndroid) {
    return (
      <div className="flex flex-col gap-3 px-2.5 pb-6 pt-2">
        {/* 吸顶条：横向地区胶囊 + 紧凑搜索 + 筛选抽屉按钮 */}
        <div className="dex-android-sticky-bar -mx-2.5 -mt-2 border-b border-[var(--dex-border)]/80 bg-[var(--dex-screen-bg)]/95 px-2.5 py-2 shadow-xs">
          <div
            ref={regionScrollRef}
            className="android-no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1.5"
          >
            {indexDataset.regions.map((region) => {
              const active = region.id === activeRegionId
              const isPlaying = versionRegions?.related.includes(region.id) ?? false
              return (
                <button
                  key={region.id}
                  ref={(el) => {
                    regionChipRefs.current[region.id] = el
                  }}
                  type="button"
                  onClick={() => handleRegionSelect(region.id)}
                  className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                  }`}
                >
                  {isPlaying && (
                    <span
                      aria-label="当前游玩版本地区"
                      className={`size-1.5 rounded-full ${
                        active ? 'bg-amber-200' : 'bg-[var(--dex-accent)]'
                      }`}
                    />
                  )}
                  <span>{region.nameZh}</span>
                </button>
              )
            })}
          </div>

          <div className="flex items-center gap-2">
            <label className="relative flex min-w-0 flex-1 items-center">
              <Search
                className="pointer-events-none absolute left-2.5 size-3.5 text-[var(--dex-text-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜地名、221 或首字母 zrgy…"
                className="h-9 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] pl-8 pr-3 text-xs text-[var(--dex-text)] placeholder:text-[var(--dex-text-muted)] focus:border-[var(--dex-accent)] focus:outline-none"
              />
            </label>
            <button
              type="button"
              onClick={() => setFilterSheetOpen(true)}
              className={`inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-semibold ${
                activeFilterCount > 0
                  ? 'border-[var(--dex-accent)] bg-[var(--dex-accent-soft)] text-[var(--dex-accent-text)]'
                  : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
              }`}
            >
              <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              筛选
              {activeFilterCount > 0 && (
                <span className="rounded-full bg-[var(--dex-accent)] px-1.5 py-px text-[10px] font-bold text-[var(--dex-accent-contrast)]">
                  {activeFilterCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {missingNotice && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
            <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
            <span>{missingNotice}</span>
          </div>
        )}

        {/* 紧凑地点选择器（上/下一处 + 展开底部列表） */}
        <div className="flex items-center gap-1.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-1.5">
          <button
            type="button"
            disabled={filteredLocations.length <= 1}
            onClick={() => handleStepLocation(-1)}
            aria-label="上一处地点"
            className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 text-[var(--dex-text)] disabled:opacity-40"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-xl px-2 py-1 text-left"
          >
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-[var(--dex-text)]">
                {activeIndexItem?.fullNameZh ?? '选择地点'}
              </div>
              <div className="truncate text-[10px] text-[var(--dex-text-muted)]">
                {activeRegionMeta?.nameZh ?? ''} ·{' '}
                {filteredLocations.length > 0
                  ? `${Math.max(1, currentIdxInFiltered + 1)} / ${filteredLocations.length} 处`
                  : '0 处匹配'}
              </div>
            </div>
            <List className="size-4 shrink-0 text-[var(--dex-accent-text)]" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={filteredLocations.length <= 1}
            onClick={() => handleStepLocation(1)}
            aria-label="下一处地点"
            className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 text-[var(--dex-text)] disabled:opacity-40"
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* 地图舞台 */}
        {activeCanvas && activeIndexItem && (
          <LocationMapStage
            canvas={activeCanvas}
            allCanvases={indexDataset.canvases}
            activeLocation={activeIndexItem}
            canvasLocations={canvasLocations}
            onSelectLocation={(id: string) => navigateToLocation(id, { pushBreadcrumb: true })}
            onNavigatePokemon={handleNavigatePokemon}
            compact
          />
        )}

        {/* 简介 + 紧凑罗盘 */}
        {activeIndexItem && (
          <section className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h1 className="text-base font-extrabold text-[var(--dex-text)]">
                  {activeIndexItem.fullNameZh}
                </h1>
                <p className="mt-0.5 text-[11px] text-[var(--dex-text-muted)]">
                  {activeRegionMeta?.nameZh} · {LOCATION_CATEGORY_LABELS[activeIndexItem.category]}
                </p>
              </div>
              {coordMeta && (
                <span
                  className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${coordMeta.className}`}
                >
                  {coordMeta.label}
                </span>
              )}
            </div>
            {(activeDetail?.mapDesc || activeIndexItem.summary) && (
              <p className="text-xs leading-relaxed text-[var(--dex-text-muted)]">
                {activeDetail?.mapDesc || activeIndexItem.summary}
              </p>
            )}
            <LocationCompassNav
              currentNameZh={activeIndexItem.nameZh}
              connections={activeDetail?.connections ?? []}
              breadcrumbs={breadcrumbs}
              parentLocation={parentLocationRef}
              subLocations={activeDetail?.subLocations}
              onNavigateLocation={(id) => navigateToLocation(id, { pushBreadcrumb: true })}
              onBackBreadcrumb={handleBackBreadcrumb}
              compact
            />
          </section>
        )}

        {renderDetailTabsSection()}
        {renderVerificationFooter()}

        {/* 安卓底部筛选抽屉：完整同步全部筛选项 */}
        <AndroidFilterSheet
          open={filterSheetOpen}
          onClose={() => setFilterSheetOpen(false)}
          title="地区地图筛选"
          subtitle="世界地图与地点图鉴 · 筛选结果实时同步"
          activeCount={activeFilterCount}
          resultCount={filteredLocations.length}
          resultUnit="处地点"
          onReset={handleResetFilters}
        >
          <div className="flex flex-col gap-4">
            <div>
              <h3 className="mb-2 text-xs font-bold text-[var(--dex-dialog-text)]">游玩版本</h3>
              <GameVersionPillSelect
                value={effectiveVersionId}
                onChange={handleVersionChange}
                className="w-full justify-between"
              />
            </div>

            <div>
              <h3 className="mb-2 text-xs font-bold text-[var(--dex-dialog-text)]">所属地区</h3>
              <div className="flex flex-wrap gap-1.5">
                {indexDataset.regions.map((region) => {
                  const active = region.id === activeRegionId
                  return (
                    <button
                      key={region.id}
                      type="button"
                      onClick={() => handleRegionSelect(region.id)}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold ${
                        active
                          ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                      }`}
                    >
                      {region.nameZh}
                    </button>
                  )
                })}
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-bold text-[var(--dex-dialog-text)]">地点类别</h3>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORY_FILTER_OPTIONS.map((opt) => {
                  const active = categoryFilter === opt.key
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setCategoryFilter(opt.key)}
                      className={`cursor-pointer rounded-full border px-3 py-1.5 text-xs font-semibold ${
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

            <div>
              <h3 className="mb-2 text-xs font-bold text-[var(--dex-dialog-text)]">包含内容</h3>
              <div className="flex flex-wrap gap-1.5">
                {CONTENT_FILTER_OPTIONS.map((opt) => {
                  const active = contentFilters.has(opt.key)
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => handleToggleContentFilter(opt.key)}
                      className={`cursor-pointer rounded-full border px-3 py-1.5 text-xs font-semibold ${
                        active
                          ? 'border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] text-[var(--dex-accent-text)]'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="border-t border-[var(--dex-dialog-border)] pt-3">
              <button
                type="button"
                aria-pressed={onlyUncaught}
                onClick={() => setOnlyUncaught((v) => !v)}
                className={`flex w-full cursor-pointer items-center justify-between rounded-2xl border px-3.5 py-2.5 text-xs font-semibold ${
                  onlyUncaught
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent-soft)] text-[var(--dex-accent-text)]'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                }`}
              >
                <span>野生表仅看我还没收服</span>
                <span>{onlyUncaught ? '已开启' : '已关闭'}</span>
              </button>
            </div>
          </div>
        </AndroidFilterSheet>

        {/* 安卓底部选点列表抽屉（接入返回键栈） */}
        {pickerOpen &&
          typeof document !== 'undefined' &&
          createPortal(
            <div className="fixed inset-0 z-50 flex items-end justify-center" role="presentation">
              <div
                aria-hidden="true"
                onClick={() => setPickerOpen(false)}
                className="absolute inset-0 bg-black/50"
              />
              <section
                role="dialog"
                aria-modal="true"
                aria-label="选择当前地区地点"
                data-glass-skip
                className="relative z-10 flex max-h-[82dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[24px] border-t border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-surface)] text-[var(--dex-dialog-text)] shadow-2xl"
              >
                <div className="shrink-0 border-b border-[var(--dex-dialog-border)] px-4 pb-2.5 pt-2.5">
                  <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-[var(--dex-border)]" />
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold">
                      {activeRegionMeta?.nameZh} · 地点列表 ({filteredLocations.length})
                    </h2>
                    <button
                      type="button"
                      onClick={() => setPickerOpen(false)}
                      aria-label="关闭地点列表"
                      className="flex size-9 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]"
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div
                  className="min-h-0 flex-1 overflow-y-auto px-3 py-2"
                  style={{
                    paddingBottom: 'calc(0.75rem + var(--safe-area-bottom, 0px))',
                  }}
                >
                  {filteredLocations.length === 0 ? (
                    <p className="py-10 text-center text-xs text-[var(--dex-text-muted)]">
                      当前筛选下无匹配地点。
                    </p>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      {filteredLocations.map((loc) => {
                        const selected = loc.id === activeLocationId
                        return (
                          <button
                            key={loc.id}
                            type="button"
                            onClick={() => {
                              navigateToLocation(loc.id, { pushBreadcrumb: true })
                              setPickerOpen(false)
                            }}
                            style={{
                              contentVisibility: 'auto',
                              containIntrinsicSize: '0 54px',
                            }}
                            className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left ${
                              selected
                                ? 'border-[var(--dex-accent)] bg-[var(--dex-accent-soft)]'
                                : 'border-[var(--dex-border)]/75 bg-[var(--dex-panel-bg)]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="truncate text-xs font-bold text-[var(--dex-text)]">
                                {loc.nameZh}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--dex-text-muted)]">
                                <span>{LOCATION_CATEGORY_LABELS[loc.category]}</span>
                                {loc.wildCount > 0 && <span>· 野生 {loc.wildCount}</span>}
                                {loc.itemCount > 0 && <span>· 道具 {loc.itemCount}</span>}
                              </div>
                            </div>
                            <MapPin
                              className={`size-3.5 shrink-0 ${
                                selected
                                  ? 'text-[var(--dex-accent-text)]'
                                  : 'text-[var(--dex-text-muted)]/60'
                              }`}
                              aria-hidden="true"
                            />
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              </section>
            </div>,
            document.body,
          )}
      </div>
    )
  }

  // ====================== 桌面 / Web 指挥台布局 ======================
  return (
    <div className="mx-auto flex w-full max-w-[1380px] flex-col gap-4 px-3 py-4 sm:px-5 lg:py-5">
      {/* 抬头与地区切换带 */}
      <header className="flex flex-col gap-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] text-[var(--dex-accent-text)]">
              <Compass className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 className="text-lg font-extrabold tracking-tight text-[var(--dex-text)]">
                地区地图
              </h1>
              <p className="text-xs text-[var(--dex-text-muted)]">
                世界地图与地点图鉴 · 14 地区 · 共 {indexDataset.locationCount.toLocaleString('zh-CN')} 处核准地点
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-3 size-3.5 text-[var(--dex-text-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜地名 / 221 / zrgy…"
                aria-label="搜索当前地区地点"
                className="h-9 w-56 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 pl-8.5 pr-3 text-xs text-[var(--dex-text)] placeholder:text-[var(--dex-text-muted)] focus:border-[var(--dex-accent)] focus:bg-[var(--dex-panel-bg)] focus:outline-none sm:w-64"
              />
            </label>
            <GameVersionPillSelect value={effectiveVersionId} onChange={handleVersionChange} />
          </div>
        </div>

        {/* 14 个正作地区/子域切换胶囊 */}
        <nav
          aria-label="切换地区"
          className="flex flex-wrap items-center gap-1.5 border-t border-[var(--dex-border)]/70 pt-3"
        >
          {indexDataset.regions.map((region) => {
            const active = region.id === activeRegionId
            const isPlaying = versionRegions?.related.includes(region.id) ?? false
            return (
              <button
                key={region.id}
                type="button"
                onClick={() => handleRegionSelect(region.id)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                  active
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/50 text-[var(--dex-text)] hover:border-[var(--dex-accent-border)] hover:bg-[var(--dex-accent-soft)]'
                }`}
              >
                {isPlaying && (
                  <span
                    title="当前游玩版本所属地区"
                    className={`size-1.5 shrink-0 rounded-full ${
                      active ? 'bg-amber-200' : 'bg-[var(--dex-accent)]'
                    }`}
                  />
                )}
                <span>{region.nameZh}</span>
                <span
                  className={`text-[10px] font-medium tabular-nums ${
                    active ? 'opacity-85' : 'text-[var(--dex-text-muted)]'
                  }`}
                >
                  {region.locationCount}
                </span>
              </button>
            )
          })}
        </nav>
      </header>

      {missingNotice && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-200">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
            {missingNotice}
          </span>
          <button
            type="button"
            onClick={() => setMissingNotice(null)}
            aria-label="关闭提示"
            className="cursor-pointer rounded p-0.5 opacity-80 hover:opacity-100"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* 主体双栏：左栏 300px + 右栏 Town Map 沉浸视窗 */}
      <div className="grid items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
        {/* 左栏筛选与地点列表 */}
        <aside className="flex flex-col overflow-hidden rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] lg:sticky lg:top-20 lg:max-h-[calc(100vh-6.5rem)]">
          <div className="flex flex-col gap-2.5 border-b border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/50 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">
                {activeRegionMeta?.nameZh ?? activeRegionId} · {filteredLocations.length} 处
              </span>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="cursor-pointer text-[11px] font-semibold text-[var(--dex-accent-text)] hover:underline"
                >
                  重置筛选
                </button>
              )}
            </div>

            {/* 类别快筛 */}
            <div className="flex flex-wrap gap-1">
              {CATEGORY_FILTER_OPTIONS.map((opt) => {
                const active = categoryFilter === opt.key
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setCategoryFilter(opt.key)}
                    className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                        : 'border-[var(--dex-border)]/80 bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>

            {/* 内容快筛 */}
            <div className="flex flex-wrap gap-1">
              {CONTENT_FILTER_OPTIONS.map((opt) => {
                const active = contentFilters.has(opt.key)
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => handleToggleContentFilter(opt.key)}
                    className={`cursor-pointer rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                      active
                        ? 'border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] text-[var(--dex-accent-text)]'
                        : 'border-[var(--dex-border)]/80 bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>

          {/* 轻量原生列表，支持 ↑/↓ 键盘巡览 */}
          <div
            ref={listContainerRef}
            tabIndex={0}
            role="listbox"
            aria-label="地区地点列表（支持上下方向键切换）"
            onKeyDown={handleListKeyDown}
            className="dex-scroll min-h-[240px] flex-1 overflow-y-auto p-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#3291FF]"
          >
            {filteredLocations.length === 0 ? (
              <div className="px-3 py-10 text-center text-xs text-[var(--dex-text-muted)]">
                当前筛选下没有匹配的地点。
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {filteredLocations.map((loc) => {
                  const selected = loc.id === activeLocationId
                  const dotClass =
                    loc.coordinateType === 'exact_polygon'
                      ? 'bg-emerald-500'
                      : loc.coordinateType === 'exact_point'
                        ? 'bg-sky-500'
                        : loc.coordinateType === 'parent_inherited'
                          ? 'bg-amber-500'
                          : 'bg-[var(--dex-border)]'

                  return (
                    <button
                      key={loc.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      data-loc-id={loc.id}
                      onClick={() => navigateToLocation(loc.id, { pushBreadcrumb: true })}
                      style={{
                        contentVisibility: 'auto',
                        containIntrinsicSize: '0 62px',
                      }}
                      className={`flex w-full cursor-pointer items-start gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                        selected
                          ? 'border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)]'
                          : 'border-transparent hover:border-[var(--dex-border)] hover:bg-[var(--dex-panel-subtle)]/60'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`mt-1.5 size-2 shrink-0 rounded-full ${dotClass}`}
                      />
                      <div className="min-w-0 flex-1">
                        <div
                          className={`truncate text-xs font-bold ${
                            selected ? 'text-[var(--dex-accent-text)]' : 'text-[var(--dex-text)]'
                          }`}
                        >
                          {loc.nameZh}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-[var(--dex-text-muted)]">
                          <span>{LOCATION_CATEGORY_LABELS[loc.category]}</span>
                          {loc.wildCount > 0 && <span>· 野 {loc.wildCount}</span>}
                          {loc.itemCount > 0 && <span>· 物 {loc.itemCount}</span>}
                          {loc.tmCount > 0 && <span>· TM {loc.tmCount}</span>}
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
          <div className="border-t border-[var(--dex-border)]/70 bg-[var(--dex-panel-subtle)]/35 px-3 py-1.5 text-[10px] text-[var(--dex-text-muted)]">
            提示：聚焦列表可用 ↑ / ↓ 方向键快速巡览
          </div>
        </aside>

        {/* 右栏 Town Map 沉浸视窗 */}
        <main className="flex min-w-0 flex-col gap-4">
          {activeIndexItem ? (
            <>
              {/* 上区双格：左 58% 地图舞台 + 右 42% 档案与罗盘 */}
              <section className="grid items-stretch gap-4 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4 xl:grid-cols-[minmax(0,58fr)_minmax(0,42fr)]">
                <div className="flex min-w-0 flex-col justify-center">
                  {activeCanvas ? (
                    <LocationMapStage
                      canvas={activeCanvas}
                      allCanvases={indexDataset.canvases}
                      activeLocation={activeIndexItem}
                      canvasLocations={canvasLocations}
                      onSelectLocation={(id: string) => navigateToLocation(id, { pushBreadcrumb: true })}
                      onNavigatePokemon={handleNavigatePokemon}
                    />
                  ) : (
                    <div className="flex h-[280px] items-center justify-center rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/40 text-xs text-[var(--dex-text-muted)]">
                      该地区暂无可用地图画布。
                    </div>
                  )}
                </div>

                <div className="flex min-w-0 flex-col gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--dex-text-muted)]">
                        {activeRegionMeta?.nameZh} · {LOCATION_CATEGORY_LABELS[activeIndexItem.category]}
                      </span>
                      {coordMeta && (
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${coordMeta.className}`}
                        >
                          {coordMeta.label}
                        </span>
                      )}
                    </div>

                    <h2 className="mt-2 text-xl font-extrabold tracking-tight text-[var(--dex-text)]">
                      {activeIndexItem.fullNameZh}
                    </h2>

                    {activeIndexItem.generations.length > 0 && (
                      <p className="mt-1 text-[11px] text-[var(--dex-text-muted)]">
                        登场世代：{activeIndexItem.generations.map((g) => `Gen ${g}`).join(' / ')}
                      </p>
                    )}
                  </div>

                  {(activeDetail?.mapDesc || activeIndexItem.summary) && (
                    <div className="space-y-1.5 rounded-xl border border-[var(--dex-border)]/75 bg-[var(--dex-panel-subtle)]/45 p-3 text-xs leading-relaxed text-[var(--dex-text)]">
                      {activeDetail?.mapDesc && (
                        <p className="font-medium text-[var(--dex-text)]">{activeDetail.mapDesc}</p>
                      )}
                      {activeIndexItem.summary && activeIndexItem.summary !== activeDetail?.mapDesc && (
                        <p className="text-[var(--dex-text-muted)]">{activeIndexItem.summary}</p>
                      )}
                    </div>
                  )}

                  {activeDetail?.facilities && activeDetail.facilities.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {activeDetail.facilities.slice(0, 6).map((fac, idx) => (
                        <span
                          key={`${fac}-${idx}`}
                          className="inline-flex rounded-full border border-[var(--dex-border)]/80 bg-[var(--dex-panel-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--dex-text-muted)]"
                        >
                          {fac}
                        </span>
                      ))}
                      {activeDetail.facilities.length > 6 && (
                        <span className="inline-flex rounded-full px-1.5 py-0.5 text-[11px] text-[var(--dex-text-muted)]">
                          +{activeDetail.facilities.length - 6}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="mt-auto border-t border-[var(--dex-border)]/70 pt-3">
                    <LocationCompassNav
                      currentNameZh={activeIndexItem.nameZh}
                      connections={activeDetail?.connections ?? []}
                      breadcrumbs={breadcrumbs}
                      parentLocation={parentLocationRef}
                      subLocations={activeDetail?.subLocations}
                      onNavigateLocation={(id) => navigateToLocation(id, { pushBreadcrumb: true })}
                      onBackBreadcrumb={handleBackBreadcrumb}
                    />
                  </div>
                </div>
              </section>

              {/* 下区 3 标签 */}
              {renderDetailTabsSection()}

              {/* 底部核准溯源栏 */}
              {renderVerificationFooter()}
            </>
          ) : (
            <div className="flex h-[320px] items-center justify-center rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-sm text-[var(--dex-text-muted)]">
              请在左侧选择一处地点开始探索。
            </div>
          )}
        </main>
      </div>
    </div>
  )
}

export default WorldMapPage
