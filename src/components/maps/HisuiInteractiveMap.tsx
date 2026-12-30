import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  Crosshair,
  ExternalLink,
  Filter,
  Loader2,
  Maximize2,
  Pause,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import { MediaImage } from '@/components/MediaImage'
import { usePokedexIndex } from '@/hooks/usePokedexData'
import { useTrainerProgress } from '@/hooks/useTrainerProgress'
import { useBackHandler } from '@/lib/backHandler'
import {
  filterHisuiSpots,
  getCachedHisuiZoneMap,
  getDefaultHisuiEnabledLayers,
  getHisuiPokemonKey,
  getHisuiSpotSpawns,
  HISUI_LAYER_KEYS,
  HISUI_LAYER_META,
  isHisuiPokemonCaught,
  loadHisuiZoneMap,
  searchHisuiPokemon,
} from '@/lib/hisuiMapsLoader'
import { isAndroidApp } from '@/lib/platform'
import type {
  HisuiLayerKey,
  HisuiMapSpot,
  HisuiPokemonSummary,
  HisuiZoneId,
  HisuiZoneMapDataset,
} from '@/types/location'
import type { PokemonIndexItem } from '@/types/pokemon'

export interface HisuiInteractiveMapProps {
  zoneId: HisuiZoneId
  locationNameZh: string
  compact?: boolean
  onNavigatePokemon?: (pokemonId: number, formKey?: string) => void
  className?: string
}

type ZoomLevel = 1 | 1.5 | 2
const ZOOM_OPTIONS: readonly ZoomLevel[] = [1, 1.5, 2]

function resolveMediaId(
  pokemonId: number,
  formKey: string | undefined,
  indexMap: ReadonlyMap<number, PokemonIndexItem>,
): number {
  const item = indexMap.get(pokemonId)
  if (!item) return pokemonId
  const cleanForm = formKey?.trim()
  if (!cleanForm || cleanForm === 'default') return item.id
  const hit = item.forms?.find((f) => f.key === cleanForm)
  return hit?.mediaId ?? item.id
}

function getSpotVisualRadius(spot: HisuiMapSpot): number {
  if (spot.isIconMarker) return 10
  return Math.max(8, Math.min(spot.radius > 0 ? spot.radius : 12, 95))
}

function getSpotHitRadius(spot: HisuiMapSpot): number {
  return Math.max(getSpotVisualRadius(spot), 14)
}

function getSpotTitle(dataset: HisuiZoneMapDataset, spot: HisuiMapSpot): string {
  const layerLabel = HISUI_LAYER_META[spot.layer]?.shortLabelZh ?? spot.layer
  const spawns = getHisuiSpotSpawns(dataset, spot)
  const count = spawns.length
  const head = spot.rawType || layerLabel
  if (count === 0) return `${head}（坐标 ${Math.round(spot.x)}, ${Math.round(spot.y)}）`
  const names = spawns
    .slice(0, 3)
    .map((s) => s.nameZh)
    .join('、')
  return `${head} · ${names}${count > 3 ? ` 等 ${count} 条` : ''}`
}

function spotHasUncaughtSpawn(
  dataset: HisuiZoneMapDataset,
  spot: HisuiMapSpot,
  caughtSet: ReadonlySet<number>,
  formCaughtSet: ReadonlySet<string>,
): boolean {
  const spawns = getHisuiSpotSpawns(dataset, spot)
  if (spawns.length === 0) return false
  return spawns.some((sp) => !isHisuiPokemonCaught(sp.pokemonId, sp.formKey, caughtSet, formCaughtSet))
}

function getSpotInstanceKey(spot: HisuiMapSpot, index: number): string {
  return `${spot.spotId}@${index}`
}

/**
 * 洗翠五大主区精细交互刷怪地图：
 * - 8 大图层独立开关（默认开启头目/时空歪曲/特殊，其余按需一键开启）
 * - 按宝可梦定位搜索/快选 + 直连收服进度「仅看未收服」（精确区分 formCaughtSet 与 caughtSet）
 * - 1024×1024 矢量叠加画布（单视口、零 backdrop-blur、零 WebGL 玻璃、刷怪点不加 tabIndex）
 * - 刷新点详情卡宽表包裹 .dex-table-scroll，支持跳往精灵分布页（带 backTo）
 */
export function HisuiInteractiveMap({
  zoneId,
  locationNameZh,
  compact = false,
  onNavigatePokemon,
  className = '',
}: HisuiInteractiveMapProps) {
  const android = isAndroidApp()
  const { items: pokemonIndex } = usePokedexIndex()
  const { caughtSet, formCaughtSet } = useTrainerProgress()

  const [dataset, setDataset] = useState<HisuiZoneMapDataset | null>(() =>
    getCachedHisuiZoneMap(zoneId),
  )
  const [loading, setLoading] = useState<boolean>(() => !getCachedHisuiZoneMap(zoneId))
  const [error, setError] = useState<string | null>(null)
  const [bgImageError, setBgImageError] = useState(false)

  const [enabledLayers, setEnabledLayers] = useState<Set<HisuiLayerKey>>(() =>
    getDefaultHisuiEnabledLayers(),
  )
  const [selectedPokemonKey, setSelectedPokemonKey] = useState<string | null>(null)
  const [selectedSpotKey, setSelectedSpotKey] = useState<string | null>(null)
  const [onlyUncaught, setOnlyUncaught] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [zoom, setZoom] = useState<ZoomLevel>(1)
  const [motionPaused, setMotionPaused] = useState(false)
  const [lightboxOpen, setLightboxOpen] = useState(false)

  const searchBoxRef = useRef<HTMLDivElement | null>(null)

  const pokemonIndexMap = useMemo(() => {
    const map = new Map<number, PokemonIndexItem>()
    for (const item of pokemonIndex) map.set(item.id, item)
    return map
  }, [pokemonIndex])

  const loadZone = useCallback(
    async (targetZone: HisuiZoneId, force = false) => {
      if (!force) {
        const cached = getCachedHisuiZoneMap(targetZone)
        if (cached) {
          setDataset(cached)
          setLoading(false)
          setError(null)
          return
        }
      }
      setLoading(true)
      setError(null)
      try {
        const data = await loadHisuiZoneMap(targetZone, force)
        setDataset(data)
      } catch (err) {
        setError(err instanceof Error ? err.message : '精细刷新图加载失败，请稍后重试。')
      } finally {
        setLoading(false)
      }
    },
    [],
  )

  useEffect(() => {
    setSelectedPokemonKey(null)
    setSelectedSpotKey(null)
    setSearchQuery('')
    setDropdownOpen(false)
    setZoom(1)
    setBgImageError(false)
    setLightboxOpen(false)
    void loadZone(zoneId, false)
  }, [zoneId, loadZone])

  useBackHandler(
    lightboxOpen,
    () => {
      setLightboxOpen(false)
      return true
    },
    { priority: 15, id: 'hisui-map-lightbox' },
  )

  useEffect(() => {
    if (!lightboxOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setLightboxOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [lightboxOpen])

  useEffect(() => {
    if (!dropdownOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [dropdownOpen])

  const activeDataset = dataset?.zoneId === zoneId ? dataset : null

  const uncaughtPokemonCount = useMemo(() => {
    if (!activeDataset) return 0
    let count = 0
    for (const item of activeDataset.pokemonList) {
      if (!isHisuiPokemonCaught(item.pokemonId, item.formKey, caughtSet, formCaughtSet)) {
        count += 1
      }
    }
    return count
  }, [activeDataset, caughtSet, formCaughtSet])

  const selectedPokemonSummary = useMemo<HisuiPokemonSummary | null>(() => {
    if (!activeDataset || !selectedPokemonKey) return null
    return (
      activeDataset.pokemonList.find(
        (item) => getHisuiPokemonKey(item.pokemonId, item.formKey) === selectedPokemonKey,
      ) ?? null
    )
  }, [activeDataset, selectedPokemonKey])

  const searchResults = useMemo<HisuiPokemonSummary[]>(() => {
    if (!activeDataset) return []
    const raw = searchHisuiPokemon(activeDataset, searchQuery, 60)
    if (!onlyUncaught) return raw.slice(0, 30)
    return raw
      .filter((item) => !isHisuiPokemonCaught(item.pokemonId, item.formKey, caughtSet, formCaughtSet))
      .slice(0, 30)
  }, [activeDataset, searchQuery, onlyUncaught, caughtSet, formCaughtSet])

  const { visibleSpots, highlightedSpotIds } = useMemo(() => {
    if (!activeDataset) {
      return { visibleSpots: [] as HisuiMapSpot[], highlightedSpotIds: new Set<string>() }
    }
    return filterHisuiSpots(activeDataset, { enabledLayers, selectedPokemonKey })
  }, [activeDataset, enabledLayers, selectedPokemonKey])

  const selectedPokemonLayerSet = useMemo(() => {
    const set = new Set<HisuiLayerKey>()
    if (selectedPokemonSummary) {
      for (const layer of selectedPokemonSummary.layers) set.add(layer)
    }
    return set
  }, [selectedPokemonSummary])

  const spotInstanceKeyMap = useMemo(() => {
    const map = new WeakMap<HisuiMapSpot, string>()
    if (!activeDataset) return map
    activeDataset.spots.forEach((spot, idx) => {
      map.set(spot, getSpotInstanceKey(spot, idx))
    })
    return map
  }, [activeDataset])

  const selectedSpot = useMemo<HisuiMapSpot | null>(() => {
    if (!activeDataset || !selectedSpotKey) return null
    return activeDataset.spots.find((s, idx) => getSpotInstanceKey(s, idx) === selectedSpotKey) ?? null
  }, [activeDataset, selectedSpotKey])

  const selectedSpotSpawns = useMemo(() => {
    if (!activeDataset || !selectedSpot) return []
    return getHisuiSpotSpawns(activeDataset, selectedSpot)
  }, [activeDataset, selectedSpot])

  const isFilteringPokemon = highlightedSpotIds.size > 0

  // 分层排列刷怪点：底层压暗 → 中层正常 → 顶层高亮脉冲 → 最顶层当前选中点位
  const orderedSpots = useMemo(() => {
    const dimmed: HisuiMapSpot[] = []
    const normal: HisuiMapSpot[] = []
    const highlighted: HisuiMapSpot[] = []
    const selected: HisuiMapSpot[] = []
    if (!activeDataset) return { dimmed, normal, highlighted, selected }

    for (const spot of visibleSpots) {
      const instanceKey = spotInstanceKeyMap.get(spot)
      if (instanceKey && instanceKey === selectedSpotKey) {
        selected.push(spot)
        continue
      }
      if (isFilteringPokemon) {
        if (highlightedSpotIds.has(spot.spotId)) highlighted.push(spot)
        else dimmed.push(spot)
        continue
      }
      if (onlyUncaught) {
        if (spotHasUncaughtSpawn(activeDataset, spot, caughtSet, formCaughtSet)) normal.push(spot)
        else dimmed.push(spot)
        continue
      }
      normal.push(spot)
    }

    return { dimmed, normal, highlighted, selected }
  }, [
    activeDataset,
    visibleSpots,
    spotInstanceKeyMap,
    selectedSpotKey,
    isFilteringPokemon,
    highlightedSpotIds,
    onlyUncaught,
    caughtSet,
    formCaughtSet,
  ])

  const activeSpotCount = isFilteringPokemon
    ? visibleSpots.filter((s) => highlightedSpotIds.has(s.spotId)).length
    : onlyUncaught && activeDataset
      ? orderedSpots.normal.length +
        (selectedSpot && spotHasUncaughtSpawn(activeDataset, selectedSpot, caughtSet, formCaughtSet)
          ? 1
          : 0)
      : visibleSpots.length

  const toggleLayer = useCallback((layer: HisuiLayerKey) => {
    setEnabledLayers((prev) => {
      const next = new Set(prev)
      if (next.has(layer)) next.delete(layer)
      else next.add(layer)
      return next
    })
  }, [])

  const handleEnableAllLayers = useCallback(() => {
    setEnabledLayers(new Set(HISUI_LAYER_KEYS))
  }, [])

  const handleResetDefaultLayers = useCallback(() => {
    setEnabledLayers(getDefaultHisuiEnabledLayers())
  }, [])

  const handleSelectPokemon = useCallback(
    (item: HisuiPokemonSummary) => {
      const key = getHisuiPokemonKey(item.pokemonId, item.formKey)
      setSelectedPokemonKey(key)
      setSearchQuery('')
      setDropdownOpen(false)
      if (item.spotIds.length > 0 && selectedSpot && !item.spotIds.includes(selectedSpot.spotId)) {
        setSelectedSpotKey(null)
      }
    },
    [selectedSpot],
  )

  const handleClearSelectedPokemon = useCallback(() => {
    setSelectedPokemonKey(null)
  }, [])

  const renderSpotSvgNode = (
    datasetRef: HisuiZoneMapDataset,
    spot: HisuiMapSpot,
    state: 'dimmed' | 'normal' | 'highlighted' | 'selected',
  ) => {
    const instanceKey = spotInstanceKeyMap.get(spot) ?? spot.spotId
    const meta = HISUI_LAYER_META[spot.layer]
    const r = getSpotVisualRadius(spot)
    const hitR = getSpotHitRadius(spot)
    const fillOpacity =
      state === 'dimmed' ? 0.08 : state === 'highlighted' || state === 'selected' ? 0.34 : 0.2
    const strokeOpacity = state === 'dimmed' ? 0.22 : state === 'normal' ? 0.85 : 1
    const baseStrokeW = state === 'selected' ? 3.5 : state === 'highlighted' ? 3 : spot.isIconMarker ? 2.2 : 2
    const isIcon = Boolean(spot.isIconMarker)

    return (
      <g
        key={instanceKey}
        onClick={(e) => {
          e.stopPropagation()
          setSelectedSpotKey((prev) => (prev === instanceKey ? null : instanceKey))
        }}
        style={{ cursor: 'pointer', opacity: state === 'dimmed' ? 0.22 : 1 }}
      >
        <title>{getSpotTitle(datasetRef, spot)}</title>

        {/* 扩大的隐形触控热区，保证小图标点位在移动端也易点击 */}
        {hitR > r && <circle cx={spot.x} cy={spot.y} r={hitR} fill="rgba(0,0,0,0.001)" stroke="none" />}

        {/* 高亮双色脉冲外环（选中宝可梦命中点位） */}
        {(state === 'highlighted' || state === 'selected') && (
          <>
            <circle
              cx={spot.x}
              cy={spot.y}
              r={r + 4}
              fill="none"
              stroke="#ffffff"
              strokeWidth={4.5}
              className={state === 'highlighted' ? 'dex-map-reticle-ring' : undefined}
              pointerEvents="none"
            />
            <circle
              cx={spot.x}
              cy={spot.y}
              r={r + 4}
              fill="none"
              stroke={state === 'selected' ? 'var(--dex-accent)' : meta.color}
              strokeWidth={2.5}
              className={state === 'highlighted' ? 'dex-map-reticle-ring' : undefined}
              pointerEvents="none"
            />
          </>
        )}

        {/* 主体图形：图标标记使用菱形，其余刷新圈使用圆 */}
        {isIcon ? (
          <g transform={`translate(${spot.x}, ${spot.y}) rotate(45)`}>
            <rect
              x={-r * 0.72}
              y={-r * 0.72}
              width={r * 1.44}
              height={r * 1.44}
              rx={2}
              fill={meta.color}
              fillOpacity={Math.min(1, fillOpacity + 0.55)}
              stroke="#ffffff"
              strokeWidth={state === 'dimmed' ? 1 : 2}
              strokeOpacity={strokeOpacity}
              className={state === 'highlighted' ? 'dex-map-pulse' : undefined}
            />
          </g>
        ) : (
          <>
            <circle
              cx={spot.x}
              cy={spot.y}
              r={r}
              fill={meta.color}
              fillOpacity={fillOpacity}
              stroke="#ffffff"
              strokeWidth={baseStrokeW + 1.5}
              strokeOpacity={state === 'dimmed' ? 0.14 : 0.72}
              className={state === 'highlighted' ? 'dex-map-pulse' : undefined}
            />
            <circle
              cx={spot.x}
              cy={spot.y}
              r={r}
              fill="none"
              stroke={state === 'selected' ? 'var(--dex-accent)' : meta.color}
              strokeWidth={baseStrokeW}
              strokeOpacity={strokeOpacity}
            />
          </>
        )}

        {/* 中心定位实心小点 */}
        {state !== 'dimmed' && !isIcon && (
          <circle
            cx={spot.x}
            cy={spot.y}
            r={state === 'highlighted' || state === 'selected' ? 4.2 : 2.8}
            fill={state === 'selected' ? 'var(--dex-accent)' : meta.color}
            stroke="#ffffff"
            strokeWidth={1.3}
            pointerEvents="none"
          />
        )}
      </g>
    )
  }

  const renderCanvasViewport = (inLightbox: boolean) => {
    if (!activeDataset) return null
    const isDeferredToLightbox = !inLightbox && lightboxOpen
    const containerMaxH = inLightbox ? '68dvh' : compact ? '300px' : '460px'
    const zoomWidthPercent = zoom * 100

    return (
      <div
        data-map-motion={motionPaused ? 'paused' : 'running'}
        className={`relative w-full overflow-auto rounded-xl border border-[var(--dex-border)] bg-[var(--dex-stage-bg)] ${
          inLightbox ? 'max-h-[68dvh]' : compact ? 'max-h-[300px] min-h-[210px]' : 'max-h-[460px] min-h-[260px]'
        }`}
        style={{ maxHeight: containerMaxH }}
      >
        {isDeferredToLightbox ? (
          <div className="flex h-[220px] items-center justify-center text-xs font-medium text-[var(--dex-text-muted)]">
            正在全屏灯箱中预览洗翠精细刷新图…
          </div>
        ) : bgImageError ? (
          <div className="flex h-[220px] flex-col items-center justify-center gap-2 px-4 text-center text-xs text-[var(--dex-text-muted)]">
            <AlertCircle className="size-6 text-amber-500" aria-hidden="true" />
            <span>洗翠区域底图暂未加载（{activeDataset.imageFile}）</span>
          </div>
        ) : (
          <div
            className="relative mx-auto select-none"
            style={{
              width: zoom === 1 ? '100%' : `${zoomWidthPercent}%`,
              maxWidth: zoom === 1 ? `${Math.min(activeDataset.coordWidth, inLightbox ? 960 : 720)}px` : 'none',
              aspectRatio: `${activeDataset.coordWidth} / ${activeDataset.coordHeight}`,
            }}
          >
            <img
              src={activeDataset.imageFile}
              alt={`${activeDataset.nameZh}精细刷怪底图`}
              draggable={false}
              decoding="async"
              onError={() => setBgImageError(true)}
              className="block size-full select-none object-contain"
            />

            <svg
              viewBox={`0 0 ${activeDataset.coordWidth} ${activeDataset.coordHeight}`}
              preserveAspectRatio="xMidYMid meet"
              aria-label={`${activeDataset.nameZh}刷怪点位交互层`}
              onClick={() => setSelectedSpotKey(null)}
              className="absolute inset-0 size-full"
            >
              {orderedSpots.dimmed.map((spot) => renderSpotSvgNode(activeDataset, spot, 'dimmed'))}
              {orderedSpots.normal.map((spot) => renderSpotSvgNode(activeDataset, spot, 'normal'))}
              {orderedSpots.highlighted.map((spot) =>
                renderSpotSvgNode(activeDataset, spot, 'highlighted'),
              )}
              {orderedSpots.selected.map((spot) =>
                renderSpotSvgNode(activeDataset, spot, 'selected'),
              )}
            </svg>
          </div>
        )}
      </div>
    )
  }

  const renderSpotDetailCard = (inLightbox: boolean) => {
    if (!selectedSpot) return null
    const meta = HISUI_LAYER_META[selectedSpot.layer]

    return (
      <section
        aria-label="刷新点详情"
        className={`flex flex-col gap-2 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3 ${
          inLightbox ? 'max-h-[24dvh] overflow-y-auto' : ''
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span
              className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold text-[var(--dex-text)]"
              style={{
                borderColor: meta.color,
                backgroundColor: `${meta.color}1a`,
              }}
            >
              <span
                aria-hidden="true"
                className="size-2 rounded-full"
                style={{ backgroundColor: meta.color }}
              />
              {meta.labelZh}
            </span>
            {selectedSpot.rawType && selectedSpot.rawType !== meta.labelZh && (
              <span className="inline-flex items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--dex-text)]">
                {selectedSpot.rawType}
              </span>
            )}
            {selectedSpot.isIconMarker && (
              <span className="inline-flex items-center rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-200">
                定点图标
              </span>
            )}
            <span className="font-mono text-[10px] text-[var(--dex-text-muted)]">
              ({Math.round(selectedSpot.x)}, {Math.round(selectedSpot.y)})
              {selectedSpot.radius > 0 ? ` · r=${Math.round(selectedSpot.radius)}` : ''}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setSelectedSpotKey(null)}
            aria-label="关闭刷新点详情"
            className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>

        {selectedSpotSpawns.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/40 px-3 py-3 text-xs text-[var(--dex-text-muted)]">
            该点位为互动采集或特殊事件标记，百科暂未拆分具体出现概率表。
          </p>
        ) : (
          <div className="dex-table-scroll rounded-lg border border-[var(--dex-border)]/80">
            <table className="w-full min-w-[560px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[var(--dex-border)]/70 bg-[var(--dex-panel-subtle)]/65 text-[11px] font-semibold text-[var(--dex-text-muted)]">
                  <th className="px-2.5 py-1.5">宝可梦</th>
                  <th className="px-2 py-1.5">时间</th>
                  <th className="px-2 py-1.5">天气</th>
                  <th className="px-2 py-1.5">普通等级 / 概率</th>
                  <th className="px-2 py-1.5">头目等级 / 概率</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dex-border)]/50 text-xs">
                {selectedSpotSpawns.map((sp, idx) => {
                  const key = getHisuiPokemonKey(sp.pokemonId, sp.formKey)
                  const isCaught = isHisuiPokemonCaught(
                    sp.pokemonId,
                    sp.formKey,
                    caughtSet,
                    formCaughtSet,
                  )
                  const mediaId = resolveMediaId(sp.pokemonId, sp.formKey, pokemonIndexMap)
                  const isTarget = selectedPokemonKey === key
                  const normalText = [sp.level, sp.rate].filter(Boolean).join(' · ') || '—'
                  const alphaText = [sp.alphaLevel, sp.alphaRate].filter(Boolean).join(' · ') || '—'
                  const clickable = Boolean(onNavigatePokemon)

                  return (
                    <tr
                      key={`${key}-${sp.time}-${sp.weather}-${idx}`}
                      onClick={
                        clickable
                          ? () => onNavigatePokemon?.(sp.pokemonId, sp.formKey)
                          : undefined
                      }
                      className={`transition-colors ${
                        clickable ? 'cursor-pointer hover:bg-[var(--dex-panel-subtle)]/60' : ''
                      } ${isTarget ? 'bg-[var(--dex-accent-soft)]' : ''}`}
                    >
                      <td className="px-2.5 py-1.5">
                        <div className="flex items-center gap-2">
                          <div className="size-8 shrink-0 rounded-md border border-[var(--dex-border)]/60 bg-[var(--dex-panel-subtle)]/60 p-0.5">
                            <MediaImage
                              id={mediaId}
                              variant="artwork"
                              fallbackId={sp.pokemonId}
                              alt={sp.nameZh}
                              className="size-full"
                              imgClassName="size-full object-contain"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="font-mono text-[10px] text-[var(--dex-text-muted)]">
                                #{String(sp.pokemonId).padStart(4, '0')}
                              </span>
                              <span className="font-bold text-[var(--dex-text)]">{sp.nameZh}</span>
                              {sp.formLabel && (
                                <span className="rounded bg-[var(--dex-panel-subtle)] px-1 py-px text-[10px] text-[var(--dex-text-muted)]">
                                  {sp.formLabel}
                                </span>
                              )}
                              {isCaught ? (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-px text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                  <CheckCircle2 className="size-2.5" aria-hidden="true" />
                                  已收服
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--dex-panel-subtle)] px-1.5 py-px text-[10px] text-[var(--dex-text-muted)]">
                                  <Circle className="size-2.5" aria-hidden="true" />
                                  未收服
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-1.5 whitespace-nowrap text-[var(--dex-text)]">
                        {sp.time || '全天'}
                      </td>
                      <td className="px-2 py-1.5 whitespace-nowrap text-[var(--dex-text)]">
                        {sp.weather || '全天气'}
                      </td>
                      <td className="px-2 py-1.5 whitespace-nowrap tabular-nums text-[var(--dex-text)]">
                        {normalText}
                      </td>
                      <td className="px-2 py-1.5 whitespace-nowrap tabular-nums font-medium text-rose-700 dark:text-rose-300">
                        {alphaText}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    )
  }

  if (loading && !activeDataset) {
    return (
      <div
        className={`flex min-h-[260px] flex-col items-center justify-center gap-2 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-stage-bg)] px-4 py-8 text-xs text-[var(--dex-text-muted)] ${className}`}
      >
        <Loader2 className="size-5 animate-spin text-[var(--dex-accent-text)]" aria-hidden="true" />
        <span>正在加载 {locationNameZh} 精细刷新图…</span>
      </div>
    )
  }

  if (error || !activeDataset) {
    return (
      <div
        className={`flex min-h-[240px] flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/40 px-4 py-8 text-center ${className}`}
      >
        <AlertCircle className="size-6 text-amber-500" aria-hidden="true" />
        <p className="text-xs font-medium text-[var(--dex-text)]">
          {error ?? '洗翠精细刷新图数据尚未就绪。'}
        </p>
        <button
          type="button"
          onClick={() => void loadZone(zoneId, true)}
          className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--dex-accent-text)]"
        >
          <RefreshCw className="size-3" aria-hidden="true" />
          重新加载
        </button>
      </div>
    )
  }

  const allLayersEnabled = enabledLayers.size === HISUI_LAYER_KEYS.length

  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      {/* 第一行工具条：8 大图层独立开关胶囊 */}
      <div
        className={`flex items-center gap-1.5 ${
          android ? 'android-no-scrollbar flex-nowrap overflow-x-auto pb-0.5' : 'flex-wrap'
        }`}
        role="group"
        aria-label="洗翠刷怪图层开关"
      >
        {HISUI_LAYER_KEYS.map((layerKey) => {
          const meta = HISUI_LAYER_META[layerKey]
          const active = enabledLayers.has(layerKey)
          const count = activeDataset.layerCounts[layerKey] ?? 0
          const hasSelectedMatchHidden = !active && selectedPokemonLayerSet.has(layerKey)

          return (
            <button
              key={layerKey}
              type="button"
              aria-pressed={active}
              onClick={() => toggleLayer(layerKey)}
              title={`${meta.labelZh}（${count} 处）：${meta.description}`}
              className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--dex-accent)] ${
                active
                  ? 'text-[var(--dex-text)] shadow-xs'
                  : hasSelectedMatchHidden
                    ? 'border-dashed text-[var(--dex-text)]'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
              } ${count === 0 && !active ? 'opacity-60' : ''}`}
              style={
                active
                  ? { borderColor: meta.color, backgroundColor: `${meta.color}1f` }
                  : hasSelectedMatchHidden
                    ? { borderColor: meta.color, backgroundColor: `${meta.color}0d` }
                    : undefined
              }
            >
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full"
                style={{
                  backgroundColor: active || hasSelectedMatchHidden ? meta.color : 'var(--dex-border)',
                }}
              />
              <span>{meta.shortLabelZh}</span>
              <span className="tabular-nums text-[10px] opacity-75">{count}</span>
            </button>
          )
        })}

        <button
          type="button"
          onClick={allLayersEnabled ? handleResetDefaultLayers : handleEnableAllLayers}
          className="inline-flex shrink-0 cursor-pointer items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
        >
          {allLayersEnabled ? '恢复默认' : '全开'}
        </button>
      </div>

      {/* 第二行工具条：按宝可梦定位搜索/快选器（外层不裁切下拉）+ 仅看未收服 + 缩放与全屏 */}
      <div className="flex flex-col gap-1.5">
        <div ref={searchBoxRef} className="relative z-20 flex flex-wrap items-center gap-1.5">
          <label className="relative flex min-w-[170px] flex-1 items-center">
            <Search
              className="pointer-events-none absolute left-2.5 size-3.5 text-[var(--dex-text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onFocus={() => setDropdownOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value)
                setDropdownOpen(true)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  setDropdownOpen(false)
                }
              }}
              placeholder="按宝可梦定位（名 / 首字母 / 编号）…"
              aria-label="按宝可梦定位洗翠刷新点"
              className="h-8 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] pl-8 pr-3 text-xs text-[var(--dex-text)] placeholder:text-[var(--dex-text-muted)] focus:border-[var(--dex-accent)] focus:outline-none"
            />
          </label>

          {/* 快捷操作条：安卓端横向防溢出 */}
          <div
            className={`flex items-center gap-1.5 ${
              android ? 'android-no-scrollbar w-full flex-nowrap overflow-x-auto pb-0.5' : 'flex-wrap'
            }`}
          >
            <button
              type="button"
              aria-pressed={onlyUncaught}
              onClick={() => setOnlyUncaught((v) => !v)}
              className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                onlyUncaught
                  ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                  : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-[var(--dex-accent-border)]'
              }`}
            >
              <Filter className="size-3 shrink-0" aria-hidden="true" />
              <span>仅看未收服</span>
              <span
                className={`rounded-full px-1.5 py-px text-[10px] font-bold tabular-nums ${
                  onlyUncaught
                    ? 'bg-white/20 text-[var(--dex-accent-contrast)]'
                    : 'bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                }`}
              >
                {uncaughtPokemonCount}
              </span>
            </button>

            <div
              className="inline-flex h-8 shrink-0 items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 p-0.5"
              role="group"
              aria-label="缩放地图比例"
            >
              {ZOOM_OPTIONS.map((z) => (
                <button
                  key={z}
                  type="button"
                  aria-pressed={zoom === z}
                  onClick={() => setZoom(z)}
                  className={`h-7 cursor-pointer rounded-full px-2 text-[11px] font-semibold tabular-nums whitespace-nowrap transition-colors ${
                    zoom === z
                      ? 'bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                      : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                  }`}
                >
                  {z}×
                </button>
              ))}
            </div>

            {isFilteringPokemon && (
              <button
                type="button"
                onClick={() => setMotionPaused((p) => !p)}
                title={motionPaused ? '播放高亮脉冲' : '暂停高亮脉冲'}
                aria-label={motionPaused ? '播放高亮脉冲' : '暂停高亮脉冲'}
                aria-pressed={motionPaused}
                className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-[var(--dex-accent)]"
              >
                {motionPaused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
              </button>
            )}

            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              title="全屏放大查看洗翠精细刷新图"
              aria-label="全屏放大查看洗翠精细刷新图"
              className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-[var(--dex-accent)] hover:text-[var(--dex-accent)]"
            >
              <Maximize2 className="size-3.5" />
            </button>
          </div>

          {/* 宝可梦快选下拉列表（零 backdrop-blur，确保安卓性能与不裁切） */}
          {dropdownOpen && (
            <div
              role="listbox"
              aria-label="选择要定位的洗翠宝可梦"
              className="dex-scroll absolute top-9 right-0 left-0 z-30 max-h-[260px] overflow-y-auto rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-1.5 shadow-lg"
            >
              {searchResults.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-[var(--dex-text-muted)]">
                  {onlyUncaught ? '当前检索范围内已无未收服宝可梦。' : '未匹配到该区域的宝可梦。'}
                </div>
              ) : (
                <div className="flex flex-col gap-0.5">
                  {searchResults.map((item) => {
                    const key = getHisuiPokemonKey(item.pokemonId, item.formKey)
                    const active = key === selectedPokemonKey
                    const caught = isHisuiPokemonCaught(
                      item.pokemonId,
                      item.formKey,
                      caughtSet,
                      formCaughtSet,
                    )
                    const mediaId = resolveMediaId(item.pokemonId, item.formKey, pokemonIndexMap)
                    return (
                      <button
                        key={key}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => handleSelectPokemon(item)}
                        className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                          active
                            ? 'bg-[var(--dex-accent-soft)] text-[var(--dex-accent-text)]'
                            : 'hover:bg-[var(--dex-panel-subtle)]'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <div className="size-7 shrink-0 rounded border border-[var(--dex-border)]/60 bg-[var(--dex-panel-subtle)]/50 p-0.5">
                            <MediaImage
                              id={mediaId}
                              variant="artwork"
                              fallbackId={item.pokemonId}
                              alt={item.nameZh}
                              className="size-full"
                              imgClassName="size-full object-contain"
                            />
                          </div>
                          <div className="flex min-w-0 flex-wrap items-center gap-1">
                            <span className="font-mono text-[10px] text-[var(--dex-text-muted)]">
                              #{String(item.pokemonId).padStart(4, '0')}
                            </span>
                            <span className="truncate font-bold text-[var(--dex-text)]">
                              {item.nameZh}
                            </span>
                            {item.formLabel && (
                              <span className="rounded bg-[var(--dex-panel-subtle)] px-1 py-px text-[9px] text-[var(--dex-text-muted)]">
                                {item.formLabel}
                              </span>
                            )}
                            {item.hasAlpha && (
                              <span className="rounded bg-rose-500/15 px-1 py-px text-[9px] font-bold text-rose-700 dark:text-rose-300">
                                头目
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5 text-[10px]">
                          <span className="tabular-nums text-[var(--dex-text-muted)]">
                            {item.spotIds.length} 处
                          </span>
                          {caught ? (
                            <CheckCircle2
                              className="size-3.5 text-emerald-600 dark:text-emerald-400"
                              aria-label="已收服"
                            />
                          ) : (
                            <Circle className="size-3 text-[var(--dex-text-muted)]/60" aria-label="未收服" />
                          )}
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 已锁定定位宝可梦提示条 */}
        {selectedPokemonSummary && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] px-2.5 py-1.5 text-xs">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <Crosshair className="size-3.5 shrink-0 text-[var(--dex-accent-text)]" aria-hidden="true" />
              <span className="font-bold text-[var(--dex-accent-text)]">
                正在定位：{selectedPokemonSummary.nameZh}
                {selectedPokemonSummary.formLabel ? `（${selectedPokemonSummary.formLabel}）` : ''}
              </span>
              <span className="rounded-full bg-[var(--dex-panel-bg)] px-2 py-px text-[10px] font-semibold tabular-nums text-[var(--dex-text)]">
                共 {highlightedSpotIds.size} 处刷新点
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {onNavigatePokemon && (
                <button
                  type="button"
                  onClick={() =>
                    onNavigatePokemon(
                      selectedPokemonSummary.pokemonId,
                      selectedPokemonSummary.formKey,
                    )
                  }
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-accent-border)] bg-[var(--dex-panel-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--dex-accent-text)] hover:brightness-95"
                >
                  <ExternalLink className="size-3" aria-hidden="true" />
                  分布详情
                </button>
              )}
              <button
                type="button"
                onClick={handleClearSelectedPokemon}
                aria-label="取消宝可梦定位"
                className="inline-flex cursor-pointer items-center gap-0.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
              >
                <X className="size-3" aria-hidden="true" />
                清除
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 1024×1024 叠加画布 */}
      {renderCanvasViewport(false)}

      {/* 统计与操作提示行 */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 px-0.5 text-[11px] text-[var(--dex-text-muted)]">
        <span className="inline-flex items-center gap-1">
          <Sparkles className="size-3 shrink-0 text-[var(--dex-accent-text)]" aria-hidden="true" />
          {isFilteringPokemon
            ? `已点亮 ${highlightedSpotIds.size} 处目标刷新点 · 点击圆圈查看时间与头目概率`
            : onlyUncaught
              ? `高亮 ${activeSpotCount} 处含未收服物种刷新点（共 ${activeDataset.spots.length} 处）`
              : `显示 ${activeSpotCount} / ${activeDataset.spots.length} 处刷新点 · 点击圆圈查看可遇宝可梦`}
        </span>
        <span className="tabular-nums opacity-80">
          {activeDataset.coordWidth}×{activeDataset.coordHeight} · 归档 {activeDataset.archiveDate}
        </span>
      </div>

      {/* 刷新点详情卡 */}
      {!lightboxOpen && renderSpotDetailCard(false)}

      {/* 全屏灯箱（原生轻浮层，零 backdrop-blur，priority: 15） */}
      {lightboxOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${activeDataset.nameZh} 精细刷新图全屏预览`}
            onClick={() => setLightboxOpen(false)}
            className="fixed inset-0 z-[120] flex flex-col items-center justify-center gap-2 bg-black/82 p-3 sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[94dvh] w-full max-w-[min(96vw,1160px)] flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3 shadow-2xl"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-[var(--dex-text)]">
                    {activeDataset.nameZh} · 精细刷新图
                  </p>
                  <p className="truncate text-[11px] text-[var(--dex-text-muted)]">
                    {selectedPokemonSummary
                      ? `定位：${selectedPokemonSummary.nameZh}（${highlightedSpotIds.size} 处）`
                      : `显示 ${activeSpotCount} / ${activeDataset.spots.length} 处刷新点`}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="inline-flex h-8 items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 p-0.5">
                    {ZOOM_OPTIONS.map((z) => (
                      <button
                        key={z}
                        type="button"
                        aria-pressed={zoom === z}
                        onClick={() => setZoom(z)}
                        className={`h-7 cursor-pointer rounded-full px-2 text-[11px] font-semibold tabular-nums ${
                          zoom === z
                            ? 'bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                            : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                        }`}
                      >
                        {z}×
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setLightboxOpen(false)}
                    aria-label="关闭全屏精细刷新图"
                    className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-[var(--dex-accent)] hover:text-[var(--dex-accent)]"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {renderCanvasViewport(true)}
              {renderSpotDetailCard(true)}
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}

export default HisuiInteractiveMap
