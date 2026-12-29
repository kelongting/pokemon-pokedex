import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Compass,
  CornerUpLeft,
  Layers,
  MapPin,
  Undo2,
} from 'lucide-react'
import type { LocationConnection } from '@/types/location'

export interface LocationBreadcrumbEntry {
  id: string
  nameZh: string
  regionId: string
}

export interface LocationCompassNavProps {
  currentNameZh: string
  connections: LocationConnection[]
  breadcrumbs?: LocationBreadcrumbEntry[]
  onNavigateLocation: (locationId: string) => void
  onBackBreadcrumb?: () => void
  compact?: boolean
  className?: string
}

function getDirBadgeLabel(conn: LocationConnection): string {
  if (conn.dirLabel?.trim()) return conn.dirLabel.trim()
  switch (conn.dir) {
    case 'north':
      return '北'
    case 'south':
      return '南'
    case 'east':
      return '东'
    case 'west':
      return '西'
    case 'up':
      return '上层'
    case 'down':
      return '下层'
    case 'sub':
      return '子区'
    default:
      return '连通'
  }
}

function renderDirArrow(dir: LocationConnection['dir'], className = 'size-3.5') {
  switch (dir) {
    case 'north':
      return <ArrowUp className={className} aria-hidden="true" />
    case 'south':
      return <ArrowDown className={className} aria-hidden="true" />
    case 'west':
      return <ArrowLeft className={className} aria-hidden="true" />
    case 'east':
      return <ArrowRight className={className} aria-hidden="true" />
    case 'up':
    case 'down':
      return <Layers className={className} aria-hidden="true" />
    default:
      return <MapPin className={className} aria-hidden="true" />
  }
}

interface CompassSlotProps {
  dir: 'north' | 'south' | 'east' | 'west'
  title: string
  items: LocationConnection[]
  compact: boolean
  onNavigateLocation: (locationId: string) => void
}

function CompassSlot({
  dir,
  title,
  items,
  compact,
  onNavigateLocation,
}: CompassSlotProps) {
  if (items.length === 0) {
    return (
      <div
        className={`flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--dex-border)]/70 bg-[var(--dex-panel-subtle)]/40 text-[var(--dex-text-muted)]/60 ${
          compact ? 'min-h-[54px] px-1.5 py-1.5' : 'min-h-[66px] px-2 py-2'
        }`}
        aria-label={`${title}方向暂无直接连通地点`}
      >
        <span className="inline-flex items-center gap-0.5 text-[10px] font-medium">
          {renderDirArrow(dir, 'size-3 opacity-60')}
          {title}
        </span>
        <span className="mt-0.5 text-[10px] opacity-60">—</span>
      </div>
    )
  }

  return (
    <div
      className={`flex flex-col gap-1 rounded-xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/55 ${
        compact ? 'min-h-[54px] p-1.5' : 'min-h-[66px] p-1.5'
      }`}
    >
      <div className="flex items-center justify-center gap-1 text-[10px] font-semibold tracking-wide text-[var(--dex-text-muted)]">
        {renderDirArrow(dir, 'size-3 text-[var(--dex-accent-text)]')}
        <span>{title}</span>
      </div>
      <div className="flex flex-col gap-1">
        {items.map((conn, idx) => {
          const key = `${dir}-${conn.locationId ?? conn.label}-${idx}`
          if (conn.locationId) {
            return (
              <button
                key={key}
                type="button"
                onClick={() => onNavigateLocation(conn.locationId!)}
                className="group flex w-full cursor-pointer flex-col items-center justify-center rounded-lg border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 py-1 text-center transition-colors hover:border-[var(--dex-accent-border)] hover:bg-[var(--dex-accent-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] active:scale-[0.98]"
                title={`前往 ${conn.label}${conn.versionNote ? `（${conn.versionNote}）` : ''}`}
              >
                <span className="line-clamp-2 w-full text-[11px] font-semibold leading-tight text-[var(--dex-text)] group-hover:text-[var(--dex-accent-text)]">
                  {conn.label}
                </span>
                {conn.versionNote && (
                  <span className="mt-0.5 inline-flex items-center rounded bg-[var(--dex-panel-subtle)] px-1 py-px text-[9px] font-medium text-[var(--dex-text-muted)]">
                    {conn.versionNote}
                  </span>
                )}
              </button>
            )
          }

          return (
            <div
              key={key}
              className="flex w-full flex-col items-center justify-center rounded-lg border border-transparent bg-[var(--dex-panel-bg)]/45 px-2 py-1 text-center text-[var(--dex-text-muted)]"
              title={conn.versionNote ? `${conn.label}（${conn.versionNote}）` : conn.label}
            >
              <span className="line-clamp-2 w-full text-[11px] leading-tight">
                {conn.label}
              </span>
              {conn.versionNote && (
                <span className="mt-0.5 text-[9px] opacity-75">{conn.versionNote}</span>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function LocationCompassNav({
  currentNameZh,
  connections,
  breadcrumbs = [],
  onNavigateLocation,
  onBackBreadcrumb,
  compact = false,
  className = '',
}: LocationCompassNavProps) {
  const north: LocationConnection[] = []
  const south: LocationConnection[] = []
  const east: LocationConnection[] = []
  const west: LocationConnection[] = []
  const extra: LocationConnection[] = []

  for (const conn of connections) {
    if (conn.dir === 'north') north.push(conn)
    else if (conn.dir === 'south') south.push(conn)
    else if (conn.dir === 'east') east.push(conn)
    else if (conn.dir === 'west') west.push(conn)
    else extra.push(conn)
  }

  const visibleBreadcrumbs = breadcrumbs.slice(-5)
  const hasCardinal =
    north.length > 0 || south.length > 0 || east.length > 0 || west.length > 0

  return (
    <div className={`flex flex-col gap-2.5 ${className}`}>
      {/* 内存足迹面包屑（最多 5 步，不落盘） */}
      {visibleBreadcrumbs.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--dex-border)]/75 bg-[var(--dex-panel-subtle)]/55 px-2.5 py-1.5">
          {onBackBreadcrumb && (
            <button
              type="button"
              onClick={onBackBreadcrumb}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--dex-accent-text)] transition-colors hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#3291FF]"
            >
              <Undo2 className="size-3" aria-hidden="true" />
              退回上一处
            </button>
          )}
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-[11px] text-[var(--dex-text-muted)]">
            <span className="shrink-0 text-[10px] opacity-80">足迹：</span>
            {visibleBreadcrumbs.map((step, idx) => (
              <span key={`${step.id}-${idx}`} className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onNavigateLocation(step.id)}
                  className="max-w-[7.5rem] cursor-pointer truncate rounded px-1 py-0.5 text-[11px] font-medium text-[var(--dex-text-muted)] transition-colors hover:bg-[var(--dex-panel-bg)] hover:text-[var(--dex-accent-text)]"
                  title={`回到 ${step.nameZh}`}
                >
                  {step.nameZh}
                </button>
                <span aria-hidden="true" className="opacity-45">
                  ›
                </span>
              </span>
            ))}
            <span
              className="max-w-[8rem] truncate font-semibold text-[var(--dex-text)]"
              title={currentNameZh}
            >
              {currentNameZh}
            </span>
          </div>
        </div>
      )}

      {/* 标题行 */}
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--dex-text)]">
          <Compass className="size-3.5 text-[var(--dex-accent-text)]" aria-hidden="true" />
          <span>漫步罗盘</span>
        </div>
        <span className="text-[11px] text-[var(--dex-text-muted)]">
          {connections.length > 0 ? `共 ${connections.length} 处连通` : '暂无连通记录'}
        </span>
      </div>

      {/* 3×3 十字罗盘网格 */}
      {hasCardinal ? (
        <div className="grid grid-cols-3 items-stretch gap-1.5" role="group" aria-label="东南西北相邻地点罗盘">
          <div aria-hidden="true" />
          <CompassSlot
            dir="north"
            title="北"
            items={north}
            compact={compact}
            onNavigateLocation={onNavigateLocation}
          />
          <div aria-hidden="true" />

          <CompassSlot
            dir="west"
            title="西"
            items={west}
            compact={compact}
            onNavigateLocation={onNavigateLocation}
          />

          {/* 中心当前地点 */}
          <div
            className={`flex flex-col items-center justify-center rounded-xl border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] text-center ${
              compact ? 'min-h-[54px] px-1.5 py-1.5' : 'min-h-[66px] px-2 py-2'
            }`}
          >
            <span className="inline-flex items-center justify-center rounded-full bg-[var(--dex-accent)] p-1 text-[var(--dex-accent-contrast)] shadow-xs">
              <MapPin className="size-3" aria-hidden="true" />
            </span>
            <span
              className="mt-1 line-clamp-2 text-[11px] font-bold leading-tight text-[var(--dex-accent-text)]"
              title={currentNameZh}
            >
              {currentNameZh}
            </span>
          </div>

          <CompassSlot
            dir="east"
            title="东"
            items={east}
            compact={compact}
            onNavigateLocation={onNavigateLocation}
          />

          <div aria-hidden="true" />
          <CompassSlot
            dir="south"
            title="南"
            items={south}
            compact={compact}
            onNavigateLocation={onNavigateLocation}
          />
          <div aria-hidden="true" />
        </div>
      ) : connections.length === 0 ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/40 px-3 py-4 text-xs text-[var(--dex-text-muted)]">
          <CornerUpLeft className="size-3.5 opacity-60" aria-hidden="true" />
          <span>百科暂未录入该地点的相邻连通路径</span>
        </div>
      ) : null}

      {/* 其他方向（上/下/子区/其他）胶囊栏 */}
      {extra.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {extra.map((conn, idx) => {
            const dirLabel = getDirBadgeLabel(conn)
            const key = `extra-${conn.dir}-${conn.locationId ?? conn.label}-${idx}`
            if (conn.locationId) {
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onNavigateLocation(conn.locationId!)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--dex-text)] transition-colors hover:border-[var(--dex-accent-border)] hover:bg-[var(--dex-accent-soft)] hover:text-[var(--dex-accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
                  title={`前往 ${conn.label}${conn.versionNote ? `（${conn.versionNote}）` : ''}`}
                >
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[var(--dex-accent-text)]">
                    {renderDirArrow(conn.dir, 'size-3')}
                    {dirLabel}
                  </span>
                  <span>{conn.label}</span>
                  {conn.versionNote && (
                    <span className="rounded bg-[var(--dex-panel-subtle)] px-1 py-px text-[9px] text-[var(--dex-text-muted)]">
                      {conn.versionNote}
                    </span>
                  )}
                </button>
              )
            }
            return (
              <span
                key={key}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--dex-border)]/70 bg-[var(--dex-panel-subtle)]/50 px-2.5 py-1 text-[11px] text-[var(--dex-text-muted)]"
              >
                <span className="inline-flex items-center gap-0.5 text-[10px] opacity-80">
                  {renderDirArrow(conn.dir, 'size-3')}
                  {dirLabel}
                </span>
                <span>{conn.label}</span>
                {conn.versionNote && <span className="text-[9px] opacity-75">({conn.versionNote})</span>}
              </span>
            )
          })}
        </div>
      )}
    </div>
  )
}
