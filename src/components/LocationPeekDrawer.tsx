import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Backpack,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Disc3,
  ExternalLink,
  MapPin,
  Navigation,
  RefreshCw,
  Sparkles,
  Store,
  X,
} from 'lucide-react'
import { LocationMapStage } from '@/components/maps/LocationMapStage'
import { MediaImage } from '@/components/MediaImage'
import { useBackHandler } from '@/lib/backHandler'
import {
  buildFullMapUrl,
  PEEK_ITEMS_PREVIEW_LIMIT,
  PEEK_WILD_PREVIEW_LIMIT,
  prioritizeLocationItems,
  prioritizeLocationWild,
} from '@/lib/locationPeekHelpers'
import {
  clearEncyclopediaHistory,
  ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT,
  getEncyclopediaHistorySnapshot,
  goBackEncyclopedia,
  notifyEncyclopediaOpen,
  OPEN_LOCATION_DIALOG_EVENT,
  openItemFromBridge,
  openMoveFromBridge,
  pushEncyclopediaHistory,
  subscribeEncyclopediaHistory,
  type EncyclopediaHistoryItem,
  type OpenLocationBridgeOptions,
  type OpenLocationEventDetail,
} from '@/lib/encyclopediaBridge'
import {
  getCachedLocationsIndex,
  getCachedRegionLocations,
  getLocationsDerivedIndex,
  loadLocationsIndex,
  loadRegionLocations,
  LOCATION_CATEGORY_LABELS,
  resolveCanonicalLocationId,
} from '@/lib/locationsLoader'
import { isAndroidApp } from '@/lib/platform'
import type {
  LocationDetail,
  LocationSourceContext,
  LocationsIndexDataset,
} from '@/types/location'

export interface LocationDialogContextValue {
  openLocation: (locationId: string, options?: OpenLocationBridgeOptions) => void
  closeLocation: () => void
}

const LocationDialogContext = createContext<LocationDialogContextValue>({
  openLocation: () => {},
  closeLocation: () => {},
})

export function useLocationDialog(): LocationDialogContextValue {
  return useContext(LocationDialogContext)
}

export interface LocationPeekDrawerProps {
  open: boolean
  locationId: string | null
  versionId?: string
  sourceContext?: LocationSourceContext
  onOpenChange: (open: boolean) => void
  onSelectLocation?: (locationId: string) => void
}

type DrawerTab = 'wild' | 'items' | 'connections'

const EMPTY_HISTORY: EncyclopediaHistoryItem[] = []

function formatCoordinateBadge(type: LocationDetail['coordinateType'] | undefined): {
  label: string
  className: string
} {
  switch (type) {
    case 'exact_polygon':
      return {
        label: '精确区域定位',
        className:
          'border-emerald-300/85 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200',
      }
    case 'exact_point':
      return {
        label: '精确坐标定位',
        className:
          'border-emerald-300/85 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200',
      }
    case 'parent_inherited':
      return {
        label: '继承父地点位置',
        className:
          'border-sky-300/85 bg-sky-50 text-sky-800 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200',
      }
    default:
      return {
        label: '仅展示地区总图',
        className:
          'border-amber-300/85 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200',
      }
  }
}

/**
 * 地点速览抽屉（桌面端右侧滑出约 620px，安卓端底部圆角抽屉）。
 * 性能铁律：100% 原生轻 DOM + 皮肤语义 CSS 变量，零 backdrop-blur 堆砌，零 WebGL 玻璃嵌套。
 */
export function LocationPeekDrawer({
  open,
  locationId,
  versionId,
  sourceContext,
  onOpenChange,
  onSelectLocation,
}: LocationPeekDrawerProps) {
  const navigate = useNavigate()
  const isAndroid = isAndroidApp()
  const history = useSyncExternalStore(
    subscribeEncyclopediaHistory,
    getEncyclopediaHistorySnapshot,
    () => EMPTY_HISTORY,
  )
  const prevHistory = history.length > 0 ? history[history.length - 1] : null

  const [indexData, setIndexData] = useState<LocationsIndexDataset | null>(() =>
    getCachedLocationsIndex(),
  )
  const [detail, setDetail] = useState<LocationDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<DrawerTab>('wild')
  const [expandedItems, setExpandedItems] = useState(false)
  const [expandedWild, setExpandedWild] = useState(false)
  const [walkTrail, setWalkTrail] = useState<string[]>([])
  const [localLocId, setLocalLocId] = useState<string | null>(locationId)
  const [retryNonce, setRetryNonce] = useState(0)

  useEffect(() => {
    setLocalLocId(locationId)
    setWalkTrail([])
  }, [locationId, open])

  useEffect(() => {
    setExpandedItems(false)
    setExpandedWild(false)
  }, [open, localLocId, sourceContext?.kind, sourceContext?.id])

  const isAtSourceLocation = Boolean(
    sourceContext &&
      locationId &&
      localLocId === locationId,
  )

  // 打开期间注册全局返回栈（priority: 10）、Esc 关闭与五方互斥
  useBackHandler(
    open,
    () => {
      onOpenChange(false)
      return true
    },
    { priority: 10, id: 'location-peek-drawer' },
  )

  useEffect(() => {
    if (!open) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onOpenChange(false)
      }
    }
    const onActiveChanged = (e: Event) => {
      const custom = e as CustomEvent<{ kind?: string }>
      if (custom.detail?.kind && custom.detail.kind !== 'location') {
        onOpenChange(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener(ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT, onActiveChanged)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener(ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT, onActiveChanged)
    }
  }, [open, onOpenChange])

  // 懒加载地点索引与对应地区详情分片
  useEffect(() => {
    if (!open || !localLocId) return
    let cancelled = false
    setError(null)

    const run = async () => {
      try {
        let idx = getCachedLocationsIndex()
        if (!idx) {
          setLoading(true)
          idx = await loadLocationsIndex(false)
          if (cancelled) return
        }
        setIndexData(idx)

        const canonicalId = resolveCanonicalLocationId(localLocId, idx)
        if (!canonicalId) {
          setDetail(null)
          setError(`未在本地核准地点库中找到“${localLocId}”。`)
          setLoading(false)
          return
        }

        const derived = getLocationsDerivedIndex(idx)
        const itemMeta = derived.byId.get(canonicalId)
        if (!itemMeta) {
          setDetail(null)
          setError(`未在本地核准地点库中找到“${canonicalId}”。`)
          setLoading(false)
          return
        }

        const cachedRegion = getCachedRegionLocations(itemMeta.regionId)
        if (cachedRegion?.locations[canonicalId]) {
          setDetail(cachedRegion.locations[canonicalId])
          setLoading(false)
          return
        }

        setLoading(true)
        const regionData = await loadRegionLocations(itemMeta.regionId, false)
        if (cancelled) return
        const foundDetail = regionData.locations[canonicalId] ?? null
        setDetail(foundDetail)
        if (!foundDetail) {
          setError(`地点「${itemMeta.fullNameZh}」的详情分片数据暂未就绪。`)
        }
        setLoading(false)
      } catch (err) {
        if (cancelled) return
        setError(err instanceof Error ? err.message : '加载地点地图数据失败。')
        setLoading(false)
      }
    }

    void run()
    return () => {
      cancelled = true
    }
  }, [open, localLocId, retryNonce])

  // 根据来源上下文自动聚焦合适的速览标签页（仅在来源地点生效，漫步后恢复默认顺序）
  useEffect(() => {
    if (!open || !detail) return
    if (isAtSourceLocation && (sourceContext?.kind === 'item' || sourceContext?.kind === 'tm')) {
      if (detail.items.length > 0) {
        setActiveTab('items')
        return
      }
    }
    if (isAtSourceLocation && sourceContext?.kind === 'pokemon') {
      if (detail.wildEncounters.length > 0) {
        setActiveTab('wild')
        return
      }
    }
    if (detail.wildEncounters.length > 0) setActiveTab('wild')
    else if (detail.items.length > 0) setActiveTab('items')
    else setActiveTab('connections')
  }, [open, detail?.id, isAtSourceLocation, sourceContext?.kind, sourceContext?.id])

  const prioritizedItems = useMemo(
    () =>
      prioritizeLocationItems(
        detail?.items ?? [],
        isAtSourceLocation ? sourceContext : undefined,
        expandedItems,
      ),
    [detail?.items, isAtSourceLocation, sourceContext, expandedItems],
  )

  const prioritizedWild = useMemo(
    () =>
      prioritizeLocationWild(
        detail?.wildEncounters ?? [],
        isAtSourceLocation ? sourceContext : undefined,
        expandedWild,
      ),
    [detail?.wildEncounters, isAtSourceLocation, sourceContext, expandedWild],
  )

  const derived = useMemo(
    () => (indexData ? getLocationsDerivedIndex(indexData) : null),
    [indexData],
  )

  const canonicalId = useMemo(() => {
    if (!indexData || !localLocId) return null
    return resolveCanonicalLocationId(localLocId, indexData)
  }, [indexData, localLocId])

  const indexItem = canonicalId && derived ? (derived.byId.get(canonicalId) ?? null) : null
  const activeCanvas =
    indexItem && indexData
      ? (indexData.canvases[indexItem.mapCanvasId] ?? null)
      : null
  const regionMeta = useMemo(() => {
    if (!indexData || !indexItem) return null
    return indexData.regions.find((r) => r.id === indexItem.regionId) ?? null
  }, [indexData, indexItem])
  const canvasLocations = useMemo(() => {
    if (!derived || !activeCanvas) return []
    return derived.byCanvas.get(activeCanvas.id) ?? []
  }, [derived, activeCanvas])

  const handleWalkTo = useCallback(
    (nextLocId: string) => {
      if (!nextLocId || nextLocId === localLocId) return
      if (localLocId) {
        setWalkTrail((prev) => [...prev.slice(-4), localLocId])
      }
      setLocalLocId(nextLocId)
      onSelectLocation?.(nextLocId)
    },
    [localLocId, onSelectLocation],
  )

  const handleWalkBack = useCallback(() => {
    setWalkTrail((prev) => {
      if (prev.length === 0) return prev
      const last = prev[prev.length - 1]
      setLocalLocId(last)
      return prev.slice(0, -1)
    })
  }, [])

  const handleOpenFullMap = () => {
    const targetId = indexItem?.id ?? canonicalId ?? localLocId
    if (!targetId) return
    const url = buildFullMapUrl(targetId, {
      versionId,
      activeTab,
      sourceContext,
      isAtSourceLocation,
    })
    onOpenChange(false)
    navigate(url)
  }

  const makeCurrentHistory = (): EncyclopediaHistoryItem | undefined => {
    const target = indexItem ?? detail
    if (!target) return undefined
    return {
      kind: 'location',
      name: target.fullNameZh,
      locationId: target.id,
      versionId,
      sourceContext: isAtSourceLocation ? sourceContext : undefined,
    }
  }

  const handleOpenItem = (itemRef: string) => {
    openItemFromBridge(itemRef, { pushFrom: makeCurrentHistory() })
  }

  const handleOpenMove = (moveRef: string) => {
    openMoveFromBridge(moveRef, { pushFrom: makeCurrentHistory() })
  }

  const handleOpenPokemon = (pokemonId: number, formKey?: string) => {
    const padded = String(pokemonId).padStart(4, '0')
    onOpenChange(false)
    const params = new URLSearchParams({ tab: 'distribution' })
    if (formKey) params.set('form', formKey)
    navigate(`/pokemon/${padded}?${params.toString()}`)
  }

  if (!open || typeof document === 'undefined') {
    return null
  }

  const coordBadge = formatCoordinateBadge(indexItem?.coordinateType ?? detail?.coordinateType)
  const displayName = indexItem?.fullNameZh ?? detail?.fullNameZh ?? '地点速览'
  const showWikiTitleHint = Boolean(
    indexItem?.wikiTitle &&
      indexItem.wikiTitle !== indexItem.fullNameZh &&
      indexItem.wikiTitle !== indexItem.nameZh,
  )

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${displayName} 地点速览抽屉`}
      className="fixed inset-0 z-[105] flex justify-end bg-black/50"
      onClick={() => onOpenChange(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={
          isAndroid
            ? 'dex-android-sheet-panel mt-auto flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] shadow-2xl'
            : 'flex h-full w-full max-w-[620px] flex-col overflow-hidden border-l border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] shadow-2xl'
        }
      >
        {/* 安卓底部抽屉拖拽指示条 */}
        {isAndroid && (
          <div className="flex justify-center pt-2 pb-1">
            <span className="h-1 w-10 rounded-full bg-[var(--dex-border)]" />
          </div>
        )}

        {/* 顶栏：返回上一词条 / 抽屉内漫步回退 / 标题与核准徽章 / 关闭 */}
        <header className="flex shrink-0 flex-col gap-2 border-b border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-4 py-3">
          {(prevHistory || walkTrail.length > 0) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {prevHistory && (
                <button
                  type="button"
                  onClick={() => goBackEncyclopedia()}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--dex-text)] hover:border-[var(--dex-accent)] hover:text-[var(--dex-accent)]"
                >
                  <ArrowLeft className="size-3.5" />
                  <span>返回：{prevHistory.name}</span>
                </button>
              )}
              {walkTrail.length > 0 && (
                <button
                  type="button"
                  onClick={handleWalkBack}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--dex-text-muted)] hover:border-[var(--dex-accent)] hover:text-[var(--dex-text)]"
                >
                  <Navigation className="size-3" />
                  <span>退回上一地点</span>
                </button>
              )}
            </div>
          )}

          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <MapPin className="size-4 shrink-0 text-[var(--dex-accent)]" />
                <h2 className="truncate text-base font-bold text-[var(--dex-text)] sm:text-lg">
                  {displayName}
                </h2>
                {regionMeta && (
                  <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--dex-text-muted)]">
                    {regionMeta.nameZh}
                  </span>
                )}
                {indexItem && (
                  <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
                    {LOCATION_CATEGORY_LABELS[indexItem.category]}
                  </span>
                )}
              </div>

              {/* 核准徽章与百科原名提示 */}
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/80 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200">
                  <CheckCircle2 className="size-3" />
                  <span>52poke 核准 · {indexData?.archiveDate ?? '2026-09-27'}</span>
                </span>
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 font-medium ${coordBadge.className}`}
                >
                  {coordBadge.label}
                </span>
                {showWikiTitleHint && (
                  <span className="truncate text-[var(--dex-text-muted)]">
                    百科原名：{indexItem?.wikiTitle}
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label="关闭地点速览"
              className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] transition-colors hover:border-[var(--dex-accent)] hover:text-[var(--dex-accent)]"
            >
              <X className="size-4" />
            </button>
          </div>
        </header>

        {/* 主体滚动区 */}
        <div className="dex-scroll flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-4 py-3.5">
          {error ? (
            <div className="flex flex-col items-start gap-2.5 rounded-2xl border border-rose-300/80 bg-rose-50/90 p-4 text-sm text-rose-900 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-100">
              <p>{error}</p>
              <button
                type="button"
                onClick={() => setRetryNonce((n) => n + 1)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-50 dark:border-rose-500/40 dark:bg-white/10 dark:text-rose-100"
              >
                <RefreshCw className="size-3.5" />
                重试加载
              </button>
            </div>
          ) : (
            <>
              {/* 地区地图舞台（优先用索引元数据即刻渲染） */}
              {indexItem && activeCanvas && indexData ? (
                <LocationMapStage
                  canvas={activeCanvas}
                  allCanvases={indexData.canvases}
                  activeLocation={indexItem}
                  canvasLocations={canvasLocations}
                  onSelectLocation={handleWalkTo}
                  compact={isAndroid}
                />
              ) : (
                <div className="flex h-48 items-center justify-center rounded-xl border border-[var(--dex-border)] bg-[var(--dex-stage-bg)] text-xs text-[var(--dex-text-muted)]">
                  正在载入地区地图与坐标…
                </div>
              )}

              {/* 来源锚定高光卡 */}
              {isAtSourceLocation && sourceContext && (
                <section className="flex items-start gap-2.5 rounded-xl border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] px-3 py-2.5 text-xs">
                  <Sparkles className="mt-0.5 size-4 shrink-0 text-[var(--dex-accent)]" />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-[var(--dex-text)]">
                      来源定位：
                      {sourceContext.kind === 'pokemon'
                        ? `宝可梦「${sourceContext.nameZh}」`
                        : sourceContext.kind === 'tm'
                          ? `招式机「${sourceContext.nameZh}」`
                          : `道具「${sourceContext.nameZh}」`}
                    </p>
                    <p className="mt-0.5 leading-relaxed text-[var(--dex-text-muted)]">
                      {sourceContext.versions ? `${sourceContext.versions} · ` : ''}
                      {sourceContext.detailText || `正在查看其在「${displayName}」的获取记录`}
                    </p>
                  </div>
                </section>
              )}

              {/* 地点简述 */}
              {(detail?.mapDesc || indexItem?.summary) && (
                <p className="rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/65 px-3 py-2 text-xs leading-relaxed text-[var(--dex-text)]">
                  {detail?.mapDesc || indexItem?.summary}
                </p>
              )}

              {/* 3 栏速览切换 */}
              <div
                className="flex items-center gap-1.5"
                role="tablist"
                aria-label="地点速览内容切换"
              >
                {(
                  [
                    {
                      key: 'wild' as const,
                      label: '野生宝可梦',
                      count: detail?.wildEncounters.length ?? indexItem?.wildCount ?? 0,
                      icon: <Backpack className="size-3.5" />,
                    },
                    {
                      key: 'items' as const,
                      label: '道具与招式机',
                      count:
                        detail?.items.length ??
                        ((indexItem?.itemCount ?? 0) + (indexItem?.tmCount ?? 0)),
                      icon: <Store className="size-3.5" />,
                    },
                    {
                      key: 'connections' as const,
                      label: '相连地点',
                      count: detail?.connections.length ?? indexItem?.connectionCount ?? 0,
                      icon: <Compass className="size-3.5" />,
                    },
                  ] as const
                ).map((tab) => {
                  const active = activeTab === tab.key
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveTab(tab.key)}
                      className={`inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-full border px-2 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                        active
                          ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                      }`}
                    >
                      {tab.icon}
                      <span className="truncate">{tab.label}</span>
                      <span className="lg-num text-[10.5px] opacity-80">({tab.count})</span>
                    </button>
                  )
                })}
              </div>

              {/* 详情内容区 */}
              {loading && !detail ? (
                <div className="flex flex-col gap-2">
                  <div className="h-10 animate-pulse rounded-xl bg-black/[0.05] dark:bg-white/[0.06]" />
                  <div className="h-10 animate-pulse rounded-xl bg-black/[0.05] dark:bg-white/[0.06]" />
                  <div className="h-10 animate-pulse rounded-xl bg-black/[0.05] dark:bg-white/[0.06]" />
                </div>
              ) : activeTab === 'wild' ? (
                detail && detail.wildEncounters.length > 0 ? (
                  <div className="flex flex-col gap-1.5">
                    {prioritizedWild.visible.map(({ entry: enc, originalIndex, isSourceMatch }, idx) => {
                      const showRestDivider =
                        prioritizedWild.matchedCount > 0 && idx === prioritizedWild.matchedCount
                      return (
                        <div
                          key={`${enc.pokemonId}-${enc.formKey ?? 'base'}-${enc.gen}-${originalIndex}`}
                          className="contents"
                        >
                          {showRestDivider && (
                            <div className="flex items-center gap-2 pt-1.5 pb-0.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
                              <span className="h-px flex-1 bg-[var(--dex-border)]/70" />
                              <span className="lg-num shrink-0">
                                其余野生宝可梦（{detail.wildEncounters.length - prioritizedWild.matchedCount}）
                              </span>
                              <span className="h-px flex-1 bg-[var(--dex-border)]/70" />
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenPokemon(enc.pokemonId, enc.formKey)}
                            className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                              isSourceMatch
                                ? 'border-[var(--dex-accent)] bg-[var(--dex-accent-soft)]'
                                : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] hover:border-[var(--dex-accent)]/60'
                            }`}
                          >
                            <MediaImage
                              id={enc.pokemonId}
                              variant="artwork"
                              alt={enc.nameZh}
                              className="size-9 shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`text-xs font-bold text-[var(--dex-text)] ${
                                    isSourceMatch ? '' : 'truncate'
                                  }`}
                                >
                                  {enc.nameZh}
                                </span>
                                {isSourceMatch && (
                                  <span className="shrink-0 rounded-full bg-[var(--dex-accent)] px-1.5 py-0 text-[10px] font-semibold text-[var(--dex-accent-contrast)]">
                                    定位命中
                                  </span>
                                )}
                                <span className="text-[11px] text-[var(--dex-text-muted)]">
                                  {enc.method}
                                </span>
                                {enc.sourceSubPage && (
                                  <span className="rounded-full bg-[var(--dex-panel-subtle)] px-1.5 py-0 text-[10px] text-[var(--dex-text-muted)]">
                                    {enc.sourceSubPage}
                                  </span>
                                )}
                              </div>
                              <p
                                className={`mt-0.5 text-[11px] ${
                                  isSourceMatch
                                    ? 'whitespace-normal break-words leading-relaxed text-[var(--dex-text)]/85'
                                    : 'truncate text-[var(--dex-text-muted)]'
                                }`}
                              >
                                {enc.versions}
                                {enc.level ? ` · Lv.${enc.level}` : ''}
                                {enc.condition ? ` · ${enc.condition}` : ''}
                              </p>
                            </div>
                            {enc.rate && (
                              <span className="lg-num shrink-0 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[11px] font-bold text-[var(--dex-text)]">
                                {enc.rate}
                              </span>
                            )}
                          </button>
                        </div>
                      )
                    })}
                    {detail.wildEncounters.length >
                      Math.max(PEEK_WILD_PREVIEW_LIMIT, prioritizedWild.matchedCount) && (
                      <button
                        type="button"
                        aria-expanded={expandedWild}
                        onClick={() => setExpandedWild((prev) => !prev)}
                        className="mt-1 inline-flex w-full cursor-pointer items-center justify-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--dex-text)] transition-colors hover:border-[var(--dex-accent)]/60 hover:text-[var(--dex-accent)]"
                      >
                        {expandedWild ? (
                          <>
                            <span>收起其余条目</span>
                            <ChevronUp className="size-3.5" />
                          </>
                        ) : (
                          <>
                            <span className="lg-num">
                              展开其余 {prioritizedWild.hiddenCount} 条（共{' '}
                              {detail.wildEncounters.length} 条）
                            </span>
                            <ChevronDown className="size-3.5" />
                          </>
                        )}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-[var(--dex-border)] p-4 text-center text-xs text-[var(--dex-text-muted)]">
                    当前地点暂未收录野生宝可梦遇敌表。
                  </div>
                )
              ) : activeTab === 'items' ? (
                detail && detail.items.length > 0 ? (
                  <div className="flex flex-col gap-1.5">
                    {prioritizedItems.visible.map(({ entry: it, originalIndex, isSourceMatch }, idx) => {
                      const isTm = it.bucket === 'tm' || Boolean(it.tmCode)
                      const showRestDivider =
                        prioritizedItems.matchedCount > 0 && idx === prioritizedItems.matchedCount
                      return (
                        <div
                          key={`${it.nameZh}-${it.tmCode ?? ''}-${it.gen}-${originalIndex}`}
                          className="contents"
                        >
                          {showRestDivider && (
                            <div className="flex items-center gap-2 pt-1.5 pb-0.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
                              <span className="h-px flex-1 bg-[var(--dex-border)]/70" />
                              <span className="lg-num shrink-0">
                                其余道具与招式机（{detail.items.length - prioritizedItems.matchedCount}）
                              </span>
                              <span className="h-px flex-1 bg-[var(--dex-border)]/70" />
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (isTm && (it.moveNameZh || it.tmCode)) {
                                handleOpenMove(it.moveNameZh ?? it.tmCode ?? it.nameZh)
                              } else {
                                handleOpenItem(it.itemId ?? it.nameZh)
                              }
                            }}
                            className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
                              isSourceMatch
                                ? 'border-[var(--dex-accent)] bg-[var(--dex-accent-soft)]'
                                : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] hover:border-[var(--dex-accent)]/60'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {isTm && (
                                  <Disc3 className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                                )}
                                <span
                                  className={`text-xs font-bold text-[var(--dex-text)] ${
                                    isSourceMatch ? '' : 'truncate'
                                  }`}
                                >
                                  {it.tmCode ? `${it.tmCode} ${it.moveNameZh ?? it.nameZh}` : it.nameZh}
                                </span>
                                {isSourceMatch && (
                                  <span className="shrink-0 rounded-full bg-[var(--dex-accent)] px-1.5 py-0 text-[10px] font-semibold text-[var(--dex-accent-contrast)]">
                                    定位命中
                                  </span>
                                )}
                                {it.sourceSubPage && (
                                  <span className="rounded-full bg-[var(--dex-panel-subtle)] px-1.5 py-0 text-[10px] text-[var(--dex-text-muted)]">
                                    {it.sourceSubPage}
                                  </span>
                                )}
                              </div>
                              <p
                                className={`mt-0.5 text-[11px] ${
                                  isSourceMatch
                                    ? 'whitespace-normal break-words leading-relaxed text-[var(--dex-text)]/85'
                                    : 'truncate text-[var(--dex-text-muted)]'
                                }`}
                              >
                                {it.versions}
                                {it.condition ? ` · ${it.condition}` : ''}
                              </p>
                            </div>
                            {it.price && (
                              <span className="lg-num shrink-0 font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                                {it.price}
                              </span>
                            )}
                          </button>
                        </div>
                      )
                    })}
                    {detail.items.length >
                      Math.max(PEEK_ITEMS_PREVIEW_LIMIT, prioritizedItems.matchedCount) && (
                      <button
                        type="button"
                        aria-expanded={expandedItems}
                        onClick={() => setExpandedItems((prev) => !prev)}
                        className="mt-1 inline-flex w-full cursor-pointer items-center justify-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--dex-text)] transition-colors hover:border-[var(--dex-accent)]/60 hover:text-[var(--dex-accent)]"
                      >
                        {expandedItems ? (
                          <>
                            <span>收起其余条目</span>
                            <ChevronUp className="size-3.5" />
                          </>
                        ) : (
                          <>
                            <span className="lg-num">
                              展开其余 {prioritizedItems.hiddenCount} 条（共{' '}
                              {detail.items.length} 条）
                            </span>
                            <ChevronDown className="size-3.5" />
                          </>
                        )}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-[var(--dex-border)] p-4 text-center text-xs text-[var(--dex-text-muted)]">
                    当前地点暂未收录道具或招式机条目。
                  </div>
                )
              ) : detail && detail.connections.length > 0 ? (
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {detail.connections.map((conn, idx) =>
                    conn.locationId ? (
                      <button
                        key={`${conn.dir}-${conn.locationId}-${idx}`}
                        type="button"
                        onClick={() => handleWalkTo(conn.locationId!)}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 py-2 text-left text-xs transition-colors hover:border-[var(--dex-accent)]"
                      >
                        <div className="min-w-0">
                          <span className="mr-1.5 rounded bg-[var(--dex-panel-subtle)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--dex-text-muted)]">
                            {conn.dirLabel}
                          </span>
                          <span className="font-semibold text-[var(--dex-text)]">
                            {conn.label}
                          </span>
                        </div>
                        <Navigation className="size-3.5 shrink-0 text-[var(--dex-accent)]" />
                      </button>
                    ) : (
                      <div
                        key={`${conn.dir}-${conn.label}-${idx}`}
                        className="flex items-center gap-1.5 rounded-xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/40 px-3 py-2 text-xs text-[var(--dex-text-muted)]"
                      >
                        <span className="rounded bg-[var(--dex-panel-subtle)] px-1.5 py-0.5 text-[10px] font-semibold">
                          {conn.dirLabel}
                        </span>
                        <span className="truncate">{conn.label}</span>
                      </div>
                    ),
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-[var(--dex-border)] p-4 text-center text-xs text-[var(--dex-text-muted)]">
                  当前地点暂无相邻连通数据。
                </div>
              )}
            </>
          )}
        </div>

        {/* 吸底主按钮 */}
        <footer
          className={`shrink-0 border-t border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-4 py-3 ${
            isAndroid ? 'pb-[calc(0.75rem+var(--safe-area-bottom))]' : ''
          }`}
        >
          <button
            type="button"
            disabled={!canonicalId && !localLocId}
            onClick={handleOpenFullMap}
            className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--dex-accent)] px-4 text-sm font-bold text-[var(--dex-accent-contrast)] transition-opacity hover:opacity-92 disabled:opacity-50"
          >
            <Compass className="size-4" />
            <span>在地区地图中探索</span>
            <ExternalLink className="size-3.5 opacity-85" />
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}

export function LocationDialogProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [locationId, setLocationId] = useState<string | null>(null)
  const [versionId, setVersionId] = useState<string | undefined>(undefined)
  const [sourceContext, setSourceContext] = useState<LocationSourceContext | undefined>(undefined)

  const openLocationInternal = useCallback(
    (
      nextId: string,
      opts?: {
        versionId?: string
        sourceContext?: LocationSourceContext
        fromHistory?: boolean
        preserveHistory?: boolean
      },
    ) => {
      const clean = (nextId ?? '').trim()
      if (!clean) return
      if (!opts?.fromHistory && !opts?.preserveHistory) {
        clearEncyclopediaHistory()
      }
      notifyEncyclopediaOpen('location')
      setLocationId(clean)
      setVersionId(opts?.versionId)
      setSourceContext(opts?.sourceContext)
      setOpen(true)
    },
    [],
  )

  const openLocation = useCallback(
    (nextId: string, options: OpenLocationBridgeOptions = {}) => {
      if (options.clearHistory) {
        clearEncyclopediaHistory()
      }
      if (options.pushFrom) {
        pushEncyclopediaHistory(options.pushFrom)
      }
      openLocationInternal(nextId, {
        versionId: options.versionId,
        sourceContext: options.sourceContext,
        fromHistory: options.fromHistory,
        preserveHistory: Boolean(options.pushFrom || options.fromHistory),
      })
    },
    [openLocationInternal],
  )

  const closeLocation = useCallback(() => {
    setOpen(false)
  }, [])

  // 监听跨弹窗桥接事件 OPEN_LOCATION_DIALOG_EVENT
  useEffect(() => {
    const onOpenLocation = (e: Event) => {
      const detail = (e as CustomEvent<OpenLocationEventDetail>).detail
      if (!detail?.locationId) return
      openLocationInternal(detail.locationId, {
        versionId: detail.versionId,
        sourceContext: detail.sourceContext,
        fromHistory: detail.fromHistory,
        preserveHistory: detail.preserveHistory,
      })
    }
    window.addEventListener(OPEN_LOCATION_DIALOG_EVENT, onOpenLocation)
    return () => {
      window.removeEventListener(OPEN_LOCATION_DIALOG_EVENT, onOpenLocation)
    }
  }, [openLocationInternal])

  const contextValue = useMemo<LocationDialogContextValue>(
    () => ({ openLocation, closeLocation }),
    [openLocation, closeLocation],
  )

  return (
    <LocationDialogContext.Provider value={contextValue}>
      {children}
      <LocationPeekDrawer
        open={open}
        locationId={locationId}
        versionId={versionId}
        sourceContext={sourceContext}
        onOpenChange={setOpen}
      />
    </LocationDialogContext.Provider>
  )
}
