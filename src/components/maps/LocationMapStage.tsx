import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import {
  Camera,
  Crosshair,
  Info,
  Layers,
  Map as MapIcon,
  Maximize2,
  Pause,
  Play,
  Radar,
  X,
} from 'lucide-react'
import { HisuiInteractiveMap } from '@/components/maps/HisuiInteractiveMap'
import { useBackHandler } from '@/lib/backHandler'
import { getShapeCenter } from '@/lib/locationResolver'
import {
  type AssetMediaCategory,
  buildAssetMediaUrl,
  getMediaPackVersion,
  hasBrowserImportedPackSync,
  resolveBrowserImportedAssetBlobUrl,
  subscribeMediaPackVersion,
} from '@/lib/mediaCache'
import type {
  LocationIndexItem,
  MapShape,
  RegionCanvasMeta,
} from '@/types/location'

type StageViewMode = 'interactive' | 'hisui-detail' | 'original-map' | 'scene'

interface MediaNaturalSize {
  key: string
  w: number
  h: number
}

interface MediaStatusState {
  key: string
  loaded: boolean
}

function useLocationMediaSrc(
  category: AssetMediaCategory | null,
  slug: string | null | undefined,
  packVersion: number,
): { src: string; proxyUrl: string; resolving: boolean; mediaKey: string } {
  const mediaKey = category && slug ? `${category}:${slug}:${packVersion}` : ''
  const proxyUrl = category && slug ? buildAssetMediaUrl(category, slug, packVersion) : ''
  const useBrowserPack = Boolean(category && proxyUrl) && hasBrowserImportedPackSync()
  const [resolved, setResolved] = useState<{ key: string; url: string }>({ key: '', url: '' })

  useEffect(() => {
    if (!useBrowserPack || !category || !slug) return
    let cancelled = false
    void resolveBrowserImportedAssetBlobUrl(category, slug).then((blobUrl) => {
      if (cancelled) return
      setResolved({ key: mediaKey, url: blobUrl || proxyUrl })
    })
    return () => {
      cancelled = true
    }
  }, [useBrowserPack, category, slug, proxyUrl, mediaKey])

  if (!category || !proxyUrl) {
    return { src: '', proxyUrl: '', resolving: false, mediaKey }
  }
  if (!useBrowserPack) {
    return { src: proxyUrl, proxyUrl, resolving: false, mediaKey }
  }
  if (resolved.key !== mediaKey) {
    return { src: '', proxyUrl, resolving: true, mediaKey }
  }
  return { src: resolved.url, proxyUrl, resolving: false, mediaKey }
}

function getOriginalMapFormatLabel(
  animated: boolean | undefined,
  sourceFile: string | undefined,
): string {
  if (!animated) return '静态定位图'
  return sourceFile?.toLowerCase().endsWith('.gif') ? 'GIF 动图' : 'APNG 动图'
}

export interface LocationMapStageProps {
  canvas: RegionCanvasMeta
  allCanvases: Record<string, RegionCanvasMeta>
  activeLocation: LocationIndexItem
  canvasLocations?: LocationIndexItem[]
  onSelectLocation?: (locationId: string) => void
  onNavigatePokemon?: (pokemonId: number, formKey?: string) => void
  compact?: boolean
  className?: string
}

function renderSvgShape(
  shape: MapShape,
  key: string,
  props: {
    fill: string
    stroke: string
    strokeWidth: number
    className?: string
    strokeLinejoin?: 'round' | 'miter' | 'bevel'
    strokeLinecap?: 'round' | 'butt' | 'square'
    vectorEffect?: 'non-scaling-stroke'
  },
) {
  if (shape.type === 'rect') {
    const [x1, y1, x2, y2] = shape.coords
    const x = Math.min(x1, x2)
    const y = Math.min(y1, y2)
    const width = Math.max(1, Math.abs(x2 - x1))
    const height = Math.max(1, Math.abs(y2 - y1))
    return (
      <rect
        key={key}
        x={x}
        y={y}
        width={width}
        height={height}
        rx={Math.min(width, height) * 0.08}
        {...props}
      />
    )
  }
  if (shape.type === 'circle') {
    const [cx, cy, r] = shape.coords
    return <circle key={key} cx={cx} cy={cy} r={Math.max(1, r)} {...props} />
  }
  if (shape.type === 'poly' && shape.coords.length >= 6) {
    const pts: string[] = []
    for (let i = 0; i + 1 < shape.coords.length; i += 2) {
      pts.push(`${shape.coords[i]},${shape.coords[i + 1]}`)
    }
    return <polygon key={key} points={pts.join(' ')} {...props} />
  }
  return null
}

/**
 * 地区地图舞台：支持「互动总图 / 原版定位图（含闪烁动图）/ 游戏实景图」三态切换，
 * 锁定真实坐标 viewBox，严格单视口最多挂载 1 张原版动图/实景图，并在加载失败时平滑降级回互动总图。
 */
export function LocationMapStage({
  canvas,
  allCanvases,
  activeLocation,
  canvasLocations,
  onSelectLocation,
  onNavigatePokemon,
  compact = false,
  className = '',
}: LocationMapStageProps) {
  const [viewCanvasId, setViewCanvasId] = useState<string>(canvas.id)
  const [motionPaused, setMotionPaused] = useState(false)
  const [hoveredLoc, setHoveredLoc] = useState<LocationIndexItem | null>(null)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [viewMode, setViewMode] = useState<StageViewMode>(() =>
    activeLocation.coordinateType === 'region_only' &&
    Boolean(activeLocation.hasOriginalMap) &&
    !activeLocation.hisuiZoneId
      ? 'original-map'
      : 'interactive',
  )
  const autoSwitchedToOriginalRef = useRef<boolean>(
    activeLocation.coordinateType === 'region_only' &&
      Boolean(activeLocation.hasOriginalMap) &&
      !activeLocation.hisuiZoneId,
  )
  const [mediaNotice, setMediaNotice] = useState<string | null>(null)
  const [mediaNaturalSize, setMediaNaturalSize] = useState<MediaNaturalSize | null>(null)
  const [mediaStatus, setMediaStatus] = useState<MediaStatusState>({ key: '', loaded: false })
  const mediaImgRef = useRef<HTMLImageElement>(null)

  const packVersion = useSyncExternalStore(subscribeMediaPackVersion, getMediaPackVersion, () => 0)

  const hasHisuiDetail = Boolean(activeLocation.hisuiZoneId)
  const hasOriginalMap = Boolean(activeLocation.hasOriginalMap)
  const hasSceneImage = Boolean(activeLocation.hasSceneImage)
  const hasAnyMediaView = hasHisuiDetail || hasOriginalMap || hasSceneImage
  const originalMapLabel = activeLocation.originalMapAnimated ? '原版闪烁动图' : '原版定位图'
  const originalMapFormatLabel = getOriginalMapFormatLabel(
    activeLocation.originalMapAnimated,
    activeLocation.originalMapSourceFile,
  )

  // 即时收敛有效视角：切点到无对应能力/非洗翠主区的地点时零闪烁、零多余请求
  const effectiveViewMode: StageViewMode =
    viewMode === 'hisui-detail' && hasHisuiDetail
      ? 'hisui-detail'
      : viewMode === 'original-map' && hasOriginalMap
        ? 'original-map'
        : viewMode === 'scene' && hasSceneImage
          ? 'scene'
          : 'interactive'

  const activeMediaCategory: AssetMediaCategory | null =
    effectiveViewMode === 'original-map'
      ? 'location-map'
      : effectiveViewMode === 'scene'
        ? 'location-scene'
        : null

  const activeMediaLabel =
    effectiveViewMode === 'original-map'
      ? originalMapLabel
      : effectiveViewMode === 'scene'
        ? '游戏实景图'
        : ''

  const { src: mediaSrc, proxyUrl: mediaProxyUrl, resolving: mediaResolving, mediaKey: activeMediaKey } =
    useLocationMediaSrc(activeMediaCategory, activeLocation.id, packVersion)

  const activeMediaKeyRef = useRef(activeMediaKey)
  activeMediaKeyRef.current = activeMediaKey

  // 切换地点或默认画布时：回到目标地点所在画布、清空失败提示；
  // 无互动坐标且有原版定位图（非洗翠精细图）时智能默认切至原版定位图，切回有坐标地点时自动恢复互动总图
  useEffect(() => {
    setViewCanvasId(canvas.id)
    setHoveredLoc(null)
    setMediaNotice(null)
    setMediaNaturalSize(null)
    setMediaStatus({ key: '', loaded: false })
    const shouldAutoOriginal =
      activeLocation.coordinateType === 'region_only' && hasOriginalMap && !hasHisuiDetail
    setViewMode((prev) => {
      if (shouldAutoOriginal && prev === 'interactive') {
        autoSwitchedToOriginalRef.current = true
        return 'original-map'
      }
      if (!shouldAutoOriginal && prev === 'original-map' && autoSwitchedToOriginalRef.current) {
        autoSwitchedToOriginalRef.current = false
        return 'interactive'
      }
      if (prev === 'hisui-detail' && !hasHisuiDetail) {
        autoSwitchedToOriginalRef.current = shouldAutoOriginal
        return shouldAutoOriginal ? 'original-map' : 'interactive'
      }
      if (prev === 'original-map' && !hasOriginalMap) {
        autoSwitchedToOriginalRef.current = false
        return 'interactive'
      }
      if (prev === 'scene' && !hasSceneImage) {
        autoSwitchedToOriginalRef.current = shouldAutoOriginal
        return shouldAutoOriginal ? 'original-map' : 'interactive'
      }
      return prev
    })
  }, [activeLocation.id, activeLocation.coordinateType, canvas.id, hasHisuiDetail, hasOriginalMap, hasSceneImage])

  // 切换图包版本时清理已加载态，确保热刷新平滑衔接
  useEffect(() => {
    setMediaNotice(null)
    setMediaNaturalSize(null)
    setMediaStatus({ key: '', loaded: false })
  }, [packVersion])

  const handleFallbackToInteractive = useCallback(
    (targetKey: string, label: string) => {
      if (targetKey && activeMediaKeyRef.current !== targetKey) return
      setViewMode('interactive')
      setMediaNaturalSize(null)
      setMediaStatus({ key: '', loaded: false })
      setMediaNotice(`${label}需联网或导入新版离线图包，已自动显示离线互动地图`)
    },
    [],
  )

  // slug 不合法导致无法构造受控地址时立即优雅降级，绝不展示空 src 破图
  useEffect(() => {
    if (effectiveViewMode === 'interactive' || effectiveViewMode === 'hisui-detail' || mediaResolving) return
    if (!mediaProxyUrl || !mediaSrc) {
      handleFallbackToInteractive(activeMediaKey, activeMediaLabel)
    }
  }, [effectiveViewMode, mediaResolving, mediaProxyUrl, mediaSrc, activeMediaKey, activeMediaLabel, handleFallbackToInteractive])

  // 浏览器缓存命中时可能跳过 onLoad，主动检测 complete 状态
  useEffect(() => {
    if (effectiveViewMode === 'interactive' || effectiveViewMode === 'hisui-detail' || !mediaSrc) return
    const img = mediaImgRef.current
    if (img && img.complete) {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        setMediaNaturalSize({ key: activeMediaKey, w: img.naturalWidth, h: img.naturalHeight })
        setMediaStatus({ key: activeMediaKey, loaded: true })
      } else {
        handleFallbackToInteractive(activeMediaKey, activeMediaLabel)
      }
    }
  }, [effectiveViewMode, mediaSrc, activeMediaKey, activeMediaLabel, lightboxOpen, handleFallbackToInteractive])

  const handleSelectViewMode = useCallback((nextMode: StageViewMode) => {
    autoSwitchedToOriginalRef.current = false
    setMediaNotice(null)
    setHoveredLoc(null)
    setViewMode(nextMode)
  }, [])

  const displayCanvas = allCanvases[viewCanvasId] ?? canvas
  const isShowingPrimaryCanvas = displayCanvas.id === canvas.id

  // 查找父总览画布或子岛画布（用于阿罗拉 总览图 ↔ 子岛详图 胶囊切换）
  const parentCanvas = canvas.parentCanvasId
    ? (allCanvases[canvas.parentCanvasId] ?? null)
    : null
  const siblingOrChildCanvases = useMemo(() => {
    const rootId = canvas.parentCanvasId ?? canvas.id
    return Object.values(allCanvases).filter((c) => c.parentCanvasId === rootId)
  }, [allCanvases, canvas.id, canvas.parentCanvasId])

  const hasSubViewToggle =
    effectiveViewMode === 'interactive' &&
    (Boolean(parentCanvas) || siblingOrChildCanvases.length > 0)

  useBackHandler(
    lightboxOpen,
    () => {
      setLightboxOpen(false)
      return true
    },
    { priority: 15, id: 'location-map-lightbox' },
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
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [lightboxOpen])

  const scaleUnit = Math.max(displayCanvas.coordWidth, displayCanvas.coordHeight) / 320
  const outerStrokeW = Math.max(1.8, scaleUnit * 3.2)
  const innerStrokeW = Math.max(1.1, scaleUnit * 1.9)
  const reticleR = Math.max(4.5, scaleUnit * 9)

  const coordType = activeLocation.coordinateType
  const isRegionOnly = coordType === 'region_only'
  const isParentInherited = coordType === 'parent_inherited'
  const activeShapes = isShowingPrimaryCanvas && !isRegionOnly ? (activeLocation.shapes ?? []) : []
  const activeCenter = useMemo<[number, number] | null>(() => {
    if (!isShowingPrimaryCanvas || isRegionOnly) return null
    if (activeLocation.center && activeLocation.center.length === 2) {
      return activeLocation.center
    }
    return getShapeCenter(activeLocation.shapes)
  }, [isShowingPrimaryCanvas, isRegionOnly, activeLocation.center, activeLocation.shapes])

  const interactiveNeighbors = useMemo(() => {
    if (!onSelectLocation || !isShowingPrimaryCanvas || !canvasLocations) return []
    return canvasLocations.filter(
      (loc) =>
        loc.id !== activeLocation.id &&
        loc.coordinateType === 'exact_polygon' &&
        Array.isArray(loc.shapes) &&
        loc.shapes.length > 0,
    )
  }, [onSelectLocation, isShowingPrimaryCanvas, canvasLocations, activeLocation.id])

  const currentNaturalSize =
    mediaNaturalSize && mediaNaturalSize.key === activeMediaKey ? mediaNaturalSize : null
  const isCurrentMediaLoaded = mediaStatus.key === activeMediaKey && mediaStatus.loaded
  // 早期低分像素定位图（最大边 <= 280，如 212×145 GIF）保持 pixelated 边缘清晰；其余 APNG 与实景图保持 auto
  const usePixelatedOriginalMap =
    effectiveViewMode === 'original-map' &&
    Boolean(currentNaturalSize) &&
    Math.max(currentNaturalSize!.w, currentNaturalSize!.h) <= 280

  const renderMediaViewport = (inLightbox: boolean) => {
    const isDeferredToLightbox = !inLightbox && lightboxOpen
    const baseMaxH = inLightbox ? '78dvh' : compact ? '256px' : '456px'
    const isOriginalMap = effectiveViewMode === 'original-map'
    const upscaleCap = inLightbox ? 3 : 2
    const mediaImgStyle = currentNaturalSize
      ? isOriginalMap
        ? {
            width: `min(100%, ${currentNaturalSize.w * upscaleCap}px, calc(${baseMaxH} * ${currentNaturalSize.w / currentNaturalSize.h}))`,
            height: 'auto',
            imageRendering: usePixelatedOriginalMap ? ('pixelated' as const) : ('auto' as const),
          }
        : {
            width: `min(100%, calc(${baseMaxH} * ${currentNaturalSize.w / currentNaturalSize.h}))`,
            height: 'auto',
            imageRendering: 'auto' as const,
          }
      : {
          maxHeight: baseMaxH,
          maxWidth: '100%',
          imageRendering: 'auto' as const,
        }

    const mediaImgClass = `mx-auto block select-none rounded-lg object-contain transition-opacity duration-200 ${
      currentNaturalSize ? '' : 'size-auto'
    } ${isCurrentMediaLoaded ? 'opacity-100' : 'opacity-0'}`

    return (
      <div
        className={`relative flex w-full items-center justify-center overflow-hidden rounded-xl border border-[var(--dex-border)] bg-[var(--dex-stage-bg)] ${
          inLightbox
            ? 'min-h-[260px] max-h-[78dvh] max-w-[min(92vw,1080px)] p-3'
            : compact
              ? 'max-h-[260px] min-h-[168px] p-2'
              : 'max-h-[460px] min-h-[220px] p-3'
        }`}
      >
        {isDeferredToLightbox ? (
          <span className="text-xs font-medium text-[var(--dex-text-muted)]">
            正在全屏灯箱中预览{activeMediaLabel}…
          </span>
        ) : (
          <>
            {!isCurrentMediaLoaded && (
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs font-medium text-[var(--dex-text-muted)]">
                正在加载{activeMediaLabel}…
              </span>
            )}

            {mediaSrc &&
              (inLightbox ? (
                <img
                  key={`${activeMediaKey}-lb`}
                  ref={mediaImgRef}
                  src={mediaSrc}
                  alt={`${activeLocation.fullNameZh} ${activeMediaLabel}`}
                  draggable={false}
                  decoding="async"
                  onLoad={(e) => {
                    const img = e.currentTarget
                    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                      setMediaNaturalSize({
                        key: activeMediaKey,
                        w: img.naturalWidth,
                        h: img.naturalHeight,
                      })
                      setMediaStatus({ key: activeMediaKey, loaded: true })
                    } else {
                      handleFallbackToInteractive(activeMediaKey, activeMediaLabel)
                    }
                  }}
                  onError={() => handleFallbackToInteractive(activeMediaKey, activeMediaLabel)}
                  className={mediaImgClass}
                  style={mediaImgStyle}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  aria-label={`放大查看${activeLocation.fullNameZh}${activeMediaLabel}`}
                  title={`点击放大查看${activeMediaLabel}`}
                  className="flex size-full cursor-zoom-in items-center justify-center rounded-lg outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--dex-accent)]"
                >
                  <img
                    key={`${activeMediaKey}-stage`}
                    ref={mediaImgRef}
                    src={mediaSrc}
                    alt={`${activeLocation.fullNameZh} ${activeMediaLabel}`}
                    draggable={false}
                    decoding="async"
                    onLoad={(e) => {
                      const img = e.currentTarget
                      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                        setMediaNaturalSize({
                          key: activeMediaKey,
                          w: img.naturalWidth,
                          h: img.naturalHeight,
                        })
                        setMediaStatus({ key: activeMediaKey, loaded: true })
                      } else {
                        handleFallbackToInteractive(activeMediaKey, activeMediaLabel)
                      }
                    }}
                    onError={() => handleFallbackToInteractive(activeMediaKey, activeMediaLabel)}
                    className={mediaImgClass}
                    style={mediaImgStyle}
                  />
                </button>
              ))}
          </>
        )}

        {/* 右上角放大按钮 */}
        {!inLightbox && (
          <div className="absolute top-2 right-2 z-10 flex items-center gap-1">
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              title={`放大查看${activeMediaLabel}`}
              aria-label={`放大查看${activeMediaLabel}`}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 text-[var(--dex-text)] shadow-xs transition-colors hover:border-[var(--dex-accent)] hover:text-[var(--dex-accent)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--dex-accent)]"
            >
              <Maximize2 className="size-3.5" />
            </button>
          </div>
        )}
      </div>
    )
  }

  const renderMapViewport = (inLightbox: boolean) => (
    <div
      data-map-motion={motionPaused ? 'paused' : 'running'}
      className={`relative flex w-full items-center justify-center overflow-hidden rounded-xl border border-[var(--dex-border)] bg-[var(--dex-stage-bg)] ${
        inLightbox
          ? 'max-h-[78dvh] max-w-[min(92vw,1080px)]'
          : compact
            ? 'max-h-[260px] min-h-[168px]'
            : 'max-h-[460px] min-h-[220px]'
      }`}
    >
      <div
        className="relative mx-auto w-full"
        style={{
          aspectRatio: `${displayCanvas.coordWidth} / ${displayCanvas.coordHeight}`,
          maxHeight: inLightbox ? '78dvh' : compact ? '256px' : '456px',
          maxWidth: inLightbox
            ? `calc(78dvh * ${displayCanvas.coordWidth / displayCanvas.coordHeight})`
            : compact
              ? `calc(256px * ${displayCanvas.coordWidth / displayCanvas.coordHeight})`
              : `calc(456px * ${displayCanvas.coordWidth / displayCanvas.coordHeight})`,
        }}
      >
        <img
          src={displayCanvas.file}
          alt={`${displayCanvas.labelZh}底图`}
          draggable={false}
          className="block size-full select-none object-contain"
          style={
            displayCanvas.renderMode === 'pixelated'
              ? { imageRendering: 'pixelated' }
              : undefined
          }
        />

        <svg
          viewBox={`0 0 ${displayCanvas.coordWidth} ${displayCanvas.coordHeight}`}
          preserveAspectRatio="xMidYMid meet"
          aria-label={`${displayCanvas.labelZh}定位标注层`}
          className="absolute inset-0 size-full"
        >
          {/* 同画布可点击相邻热区（严格不加 tabIndex，避免键盘 Tab 灾难） */}
          {interactiveNeighbors.map((loc) =>
            loc.shapes!.map((shape, sIdx) => {
              const isHovered = hoveredLoc?.id === loc.id
              return (
                <g
                  key={`neighbor-${loc.id}-${sIdx}`}
                  onMouseEnter={() => setHoveredLoc(loc)}
                  onMouseLeave={() =>
                    setHoveredLoc((prev) => (prev?.id === loc.id ? null : prev))
                  }
                  onClick={(e) => {
                    e.stopPropagation()
                    onSelectLocation?.(loc.id)
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  <title>{loc.fullNameZh}</title>
                  {renderSvgShape(shape, `n-${loc.id}-${sIdx}`, {
                    fill: isHovered ? 'rgba(255, 255, 255, 0.34)' : 'rgba(255, 255, 255, 0.01)',
                    stroke: isHovered ? '#ffffff' : 'transparent',
                    strokeWidth: innerStrokeW * 0.9,
                    strokeLinejoin: 'round',
                    strokeLinecap: 'round',
                  })}
                </g>
              )
            }),
          )}

          {/* 当前激活地点双色高对比多边形高亮 */}
          {activeShapes.length > 0 && (
            <g pointerEvents="none">
              {/* 外层白色/深色高对比衬底描边 */}
              {activeShapes.map((shape, idx) =>
                renderSvgShape(shape, `outer-${idx}`, {
                  fill: 'none',
                  stroke: 'rgba(255, 255, 255, 0.96)',
                  strokeWidth: outerStrokeW,
                  strokeLinejoin: 'round',
                  strokeLinecap: 'round',
                }),
              )}
              {/* 脉冲半透明填充 */}
              {activeShapes.map((shape, idx) =>
                renderSvgShape(shape, `fill-${idx}`, {
                  fill: 'var(--dex-accent)',
                  stroke: 'none',
                  strokeWidth: 0,
                  className: 'dex-map-pulse',
                }),
              )}
              {/* 内层强调色主描边 */}
              {activeShapes.map((shape, idx) =>
                renderSvgShape(shape, `inner-${idx}`, {
                  fill: 'none',
                  stroke: 'var(--dex-accent)',
                  strokeWidth: innerStrokeW,
                  strokeLinejoin: 'round',
                  strokeLinecap: 'round',
                }),
              )}
            </g>
          )}

          {/* 脉冲准星中心点（exact_polygon / exact_point / parent_inherited；region_only 绝不打假钉） */}
          {activeCenter && (
            <g pointerEvents="none">
              <circle
                cx={activeCenter[0]}
                cy={activeCenter[1]}
                r={reticleR * 1.15}
                fill="none"
                stroke="#ffffff"
                strokeWidth={outerStrokeW * 0.75}
                className="dex-map-reticle-ring"
              />
              <circle
                cx={activeCenter[0]}
                cy={activeCenter[1]}
                r={reticleR * 1.15}
                fill="none"
                stroke="var(--dex-accent)"
                strokeWidth={innerStrokeW * 0.85}
                className="dex-map-reticle-ring"
              />
              <circle
                cx={activeCenter[0]}
                cy={activeCenter[1]}
                r={reticleR * 0.42}
                fill="var(--dex-accent)"
                stroke="#ffffff"
                strokeWidth={Math.max(1, scaleUnit * 1.4)}
                className="dex-map-reticle"
              />
            </g>
          )}
        </svg>
      </div>

      {/* 悬浮热区地名提示 */}
      {hoveredLoc && (
        <div
          className="pointer-events-none absolute top-2 left-2 z-10 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--dex-text)] shadow-sm"
        >
          点击切换：{hoveredLoc.fullNameZh}
        </div>
      )}

      {/* 右上角控制按钮组：动效播放/暂停 + 全屏放大 */}
      <div className="absolute top-2 right-2 z-10 flex items-center gap-1">
        {!isRegionOnly && isShowingPrimaryCanvas && (
          <button
            type="button"
            onClick={() => setMotionPaused((prev) => !prev)}
            title={motionPaused ? '播放定位脉冲动效' : '暂停定位脉冲动效'}
            aria-label={motionPaused ? '播放定位脉冲动效' : '暂停定位脉冲动效'}
            aria-pressed={motionPaused}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 text-[var(--dex-text)] shadow-xs transition-colors hover:border-[var(--dex-accent)] hover:text-[var(--dex-accent)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--dex-accent)]"
          >
            {motionPaused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
          </button>
        )}
        {!inLightbox && (
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            title="放大查看地区地图"
            aria-label="放大查看地区地图"
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 text-[var(--dex-text)] shadow-xs transition-colors hover:border-[var(--dex-accent)] hover:text-[var(--dex-accent)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--dex-accent)]"
          >
            <Maximize2 className="size-3.5" />
          </button>
        )}
      </div>

      {/* 诚实定位角标：parent_inherited 或 region_only */}
      {isParentInherited && isShowingPrimaryCanvas && (
        <div className="pointer-events-none absolute right-2 bottom-2 left-2 flex justify-start">
          <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--dex-accent-border)] bg-[var(--dex-panel-bg)]/95 px-2.5 py-0.5 text-[11px] font-medium text-[var(--dex-text)] shadow-xs">
            <Info aria-hidden className="size-3 shrink-0 text-[var(--dex-accent)]" />
            <span className="truncate">
              位于 {activeLocation.parentNameZh ?? '父地点'} 内 · 展示父地点位置
            </span>
          </span>
        </div>
      )}

      {isRegionOnly && (
        <div className="pointer-events-none absolute right-2 bottom-2 left-2 flex justify-start">
          <div className="pointer-events-auto inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-full border border-amber-400/70 bg-amber-50/95 px-2.5 py-0.5 text-[11px] font-medium text-amber-950 shadow-xs dark:border-amber-500/50 dark:bg-amber-950/90 dark:text-amber-100">
            <Info aria-hidden className="size-3 shrink-0 text-amber-600 dark:text-amber-400" />
            <span className="truncate">
              {activeLocation.coordinateNote ?? '展示地区总图 · 百科暂未提供单点坐标'}
            </span>
            {hasOriginalMap && (
              <button
                type="button"
                onClick={() => handleSelectViewMode('original-map')}
                className="cursor-pointer rounded-full bg-amber-200/80 px-2 py-px text-[10px] font-semibold text-amber-950 transition-colors hover:bg-amber-300 dark:bg-amber-800/80 dark:text-amber-100 dark:hover:bg-amber-700"
              >
                查看{originalMapLabel} →
              </button>
            )}
            {!hasOriginalMap && hasHisuiDetail && (
              <button
                type="button"
                onClick={() => handleSelectViewMode('hisui-detail')}
                className="cursor-pointer rounded-full bg-amber-200/80 px-2 py-px text-[10px] font-semibold text-amber-950 transition-colors hover:bg-amber-300 dark:bg-amber-800/80 dark:text-amber-100 dark:hover:bg-amber-700"
              >
                打开精细刷新图 →
              </button>
            )}
          </div>
        </div>
      )}

      {!isShowingPrimaryCanvas && (
        <div className="pointer-events-none absolute bottom-2 left-2">
          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 px-2.5 py-0.5 text-[11px] font-medium text-[var(--dex-text-muted)] shadow-xs">
            当前浏览：{displayCanvas.labelZh}（非目标地点所在分图）
          </span>
        </div>
      )}
    </div>
  )

  const stageSubtitle =
    effectiveViewMode === 'original-map'
      ? `${originalMapLabel}${
          activeLocation.originalMapSourceFile
            ? ` · 源自 ${activeLocation.originalMapSourceFile}`
            : ''
        }`
      : effectiveViewMode === 'scene'
        ? `游戏实景图${
            activeLocation.sceneSourceFile ? ` · 源自 ${activeLocation.sceneSourceFile}` : ''
          }`
        : `${displayCanvas.labelZh} · 源自 ${displayCanvas.sourceFile}`

  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      {/* 三态视角切换胶囊组：仅当当前地点存在原版定位图或实景图时展示 */}
      {hasAnyMediaView && (
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="切换地图视角"
        >
          <button
            type="button"
            aria-pressed={effectiveViewMode === 'interactive'}
            onClick={() => handleSelectViewMode('interactive')}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--dex-accent)] ${
              effectiveViewMode === 'interactive'
                ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
            }`}
          >
            <MapIcon className="size-3 shrink-0" aria-hidden="true" />
            <span>互动总图</span>
          </button>

          {hasHisuiDetail && (
            <button
              type="button"
              aria-pressed={effectiveViewMode === 'hisui-detail'}
              onClick={() => handleSelectViewMode('hisui-detail')}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--dex-accent)] ${
                effectiveViewMode === 'hisui-detail'
                  ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                  : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
              }`}
            >
              <Crosshair className="size-3 shrink-0" aria-hidden="true" />
              <span>精细刷新图</span>
            </button>
          )}

          {hasOriginalMap && (
            <button
              type="button"
              aria-pressed={effectiveViewMode === 'original-map'}
              onClick={() => handleSelectViewMode('original-map')}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--dex-accent)] ${
                effectiveViewMode === 'original-map'
                  ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                  : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
              }`}
            >
              <Radar className="size-3 shrink-0" aria-hidden="true" />
              <span>{originalMapLabel}</span>
            </button>
          )}

          {hasSceneImage && (
            <button
              type="button"
              aria-pressed={effectiveViewMode === 'scene'}
              onClick={() => handleSelectViewMode('scene')}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--dex-accent)] ${
                effectiveViewMode === 'scene'
                  ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                  : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
              }`}
            >
              <Camera className="size-3 shrink-0" aria-hidden="true" />
              <span>游戏实景图</span>
            </button>
          )}
        </div>
      )}

      {/* 阿罗拉/关都等多画布地区提供快捷切换胶囊 */}
      {hasSubViewToggle && (
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="切换地区底图或分图"
        >
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--dex-text-muted)]">
            <Layers className="size-3" />
            图幅：
          </span>
          {parentCanvas ? (
            <>
              <button
                type="button"
                onClick={() => setViewCanvasId(canvas.id)}
                className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                  displayCanvas.id === canvas.id
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                {canvas.regionId === 'alola' ? `子岛详图 · ${canvas.labelZh}` : canvas.labelZh}
              </button>
              <button
                type="button"
                onClick={() => setViewCanvasId(parentCanvas.id)}
                className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                  displayCanvas.id === parentCanvas.id
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                {canvas.regionId === 'alola' ? `总览图 · ${parentCanvas.labelZh}` : `主图 · ${parentCanvas.labelZh}`}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setViewCanvasId(canvas.id)}
                className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                  displayCanvas.id === canvas.id
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                {canvas.regionId === 'alola' ? `总览图 · ${canvas.labelZh}` : `主图 · ${canvas.labelZh}`}
              </button>
              {siblingOrChildCanvases.map((child) => (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => setViewCanvasId(child.id)}
                  className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                    displayCanvas.id === child.id
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                  }`}
                >
                  {child.labelZh}
                </button>
              ))}
            </>
          )}
        </div>
      )}

      {effectiveViewMode === 'hisui-detail' && activeLocation.hisuiZoneId ? (
        <HisuiInteractiveMap
          zoneId={activeLocation.hisuiZoneId}
          locationNameZh={activeLocation.fullNameZh}
          compact={compact}
          onNavigatePokemon={onNavigatePokemon}
        />
      ) : effectiveViewMode === 'interactive' ? (
        renderMapViewport(false)
      ) : (
        renderMediaViewport(false)
      )}

      {/* 图幅说明行（精细刷新图自带归档与点位统计行，避免重复） */}
      {effectiveViewMode !== 'hisui-detail' && (
        <div className="flex flex-wrap items-center justify-between gap-1.5 px-0.5 text-[11px] text-[var(--dex-text-muted)]">
          {mediaNotice ? (
            <span
              role="status"
              className="inline-flex min-w-0 items-center gap-1 text-amber-700 dark:text-amber-300"
            >
              <Info className="size-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{mediaNotice}</span>
            </span>
          ) : effectiveViewMode === 'original-map' ? (
            <span className="truncate">{originalMapLabel}</span>
          ) : effectiveViewMode === 'scene' ? (
            <span className="truncate">游戏实景图</span>
          ) : (
            <span className="truncate">{displayCanvas.labelZh}</span>
          )}
          <span className="lg-num shrink-0 opacity-80">
            {effectiveViewMode === 'original-map'
              ? `${currentNaturalSize ? `${currentNaturalSize.w}×${currentNaturalSize.h} · ` : ''}${originalMapFormatLabel}${usePixelatedOriginalMap ? ' · 像素锐化' : ''}`
              : effectiveViewMode === 'scene'
                ? `${currentNaturalSize ? `${currentNaturalSize.w}×${currentNaturalSize.h} · ` : ''}游戏实景`
                : `${displayCanvas.coordWidth}×${displayCanvas.coordHeight}${displayCanvas.renderMode === 'pixelated' ? ' · 像素原图' : ''}`}
          </span>
        </div>
      )}

      {/* 全屏放大灯箱（原生轻浮层，接入 useBackHandler priority: 15） */}
      {lightboxOpen &&
        effectiveViewMode !== 'hisui-detail' &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${activeLocation.fullNameZh} 地图放大预览`}
            onClick={() => setLightboxOpen(false)}
            className="fixed inset-0 z-[120] flex flex-col items-center justify-center gap-3 bg-black/80 p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex w-full max-w-[min(94vw,1120px)] flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3 shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-[var(--dex-text)]">
                    {activeLocation.fullNameZh}
                  </p>
                  <p className="truncate text-xs text-[var(--dex-text-muted)]">
                    {stageSubtitle}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setLightboxOpen(false)}
                  aria-label="关闭大图预览"
                  className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-[var(--dex-accent)] hover:text-[var(--dex-accent)]"
                >
                  <X className="size-4" />
                </button>
              </div>
              {effectiveViewMode === 'interactive'
                ? renderMapViewport(true)
                : renderMediaViewport(true)}
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
