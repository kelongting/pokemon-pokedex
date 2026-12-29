import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Info,
  Layers,
  Maximize2,
  Pause,
  Play,
  X,
} from 'lucide-react'
import { useBackHandler } from '@/lib/backHandler'
import { getShapeCenter } from '@/lib/locationResolver'
import type {
  LocationIndexItem,
  MapShape,
  RegionCanvasMeta,
} from '@/types/location'

export interface LocationMapStageProps {
  canvas: RegionCanvasMeta
  allCanvases: Record<string, RegionCanvasMeta>
  activeLocation: LocationIndexItem
  canvasLocations?: LocationIndexItem[]
  onSelectLocation?: (locationId: string) => void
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
 * 地区地图舞台：锁定真实坐标 viewBox，像素图保持 pixelated 锐利渲染，
 * 叠加双色高对比脉冲定位层、子岛/总览切换、可点击热区与全屏灯箱。
 */
export function LocationMapStage({
  canvas,
  allCanvases,
  activeLocation,
  canvasLocations,
  onSelectLocation,
  compact = false,
  className = '',
}: LocationMapStageProps) {
  const [viewCanvasId, setViewCanvasId] = useState<string>(canvas.id)
  const [motionPaused, setMotionPaused] = useState(false)
  const [hoveredLoc, setHoveredLoc] = useState<LocationIndexItem | null>(null)
  const [lightboxOpen, setLightboxOpen] = useState(false)

  // 切换地点或默认画布时自动回到目标地点所在画布
  useEffect(() => {
    setViewCanvasId(canvas.id)
    setHoveredLoc(null)
  }, [activeLocation.id, canvas.id])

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

  const hasSubViewToggle = Boolean(parentCanvas) || siblingOrChildCanvases.length > 0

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
          <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-amber-400/70 bg-amber-50/95 px-2.5 py-0.5 text-[11px] font-medium text-amber-950 shadow-xs dark:border-amber-500/50 dark:bg-amber-950/90 dark:text-amber-100">
            <Info aria-hidden className="size-3 shrink-0 text-amber-600 dark:text-amber-400" />
            <span className="truncate">
              {activeLocation.coordinateNote ?? '展示地区总图 · 百科暂未提供单点坐标'}
            </span>
          </span>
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

  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      {/* 阿罗拉等存在总览图/子岛详图层级时提供快捷切换胶囊 */}
      {hasSubViewToggle && (
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="切换总览图或子岛详图"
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
                子岛详图 · {canvas.labelZh}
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
                总览图 · {parentCanvas.labelZh}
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
                总览图 · {canvas.labelZh}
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

      {renderMapViewport(false)}

      {/* 图幅说明行 */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 px-0.5 text-[11px] text-[var(--dex-text-muted)]">
        <span className="truncate">{displayCanvas.labelZh}</span>
        <span className="lg-num shrink-0 opacity-80">
          {displayCanvas.coordWidth}×{displayCanvas.coordHeight}
          {displayCanvas.renderMode === 'pixelated' ? ' · 像素原图' : ''}
        </span>
      </div>

      {/* 全屏放大灯箱（原生轻浮层，接入 useBackHandler priority: 15） */}
      {lightboxOpen &&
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
                    {displayCanvas.labelZh} · 源自 {displayCanvas.sourceFile}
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
              {renderMapViewport(true)}
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
