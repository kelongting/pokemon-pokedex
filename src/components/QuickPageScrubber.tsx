import {
  startTransition,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { RangeSlider } from '@/components/liquid-glass-safe-controls'
import { useTheme } from '@/hooks/useTheme'

export interface QuickPageScrubberProps {
  page: number
  totalPages: number
  getPageRangeLabel: (targetPage: number) => string
  rangeTitlePrefix?: string
  onPreviewPageChange?: (previewPage: number | null) => void
  onPageChange: (nextPage: number) => void
}

const DRAG_COMMIT_DELAY_MS = 90

export function QuickPageScrubber({
  page,
  totalPages,
  getPageRangeLabel,
  rangeTitlePrefix = '宝可梦编号范围',
  onPreviewPageChange,
  onPageChange,
}: QuickPageScrubberProps) {
  const { skin } = useTheme()
  const [scrubPage, setScrubPage] = useState<number | null>(null)
  const [isDragging, setIsDragging] = useState(false)

  const draggingRef = useRef(false)
  const latestPageRef = useRef(page)
  const commitTimerRef = useRef<number | null>(null)
  const cleanupWindowRef = useRef<(() => void) | null>(null)

  const pageRef = useRef(page)
  pageRef.current = page
  const totalPagesRef = useRef(totalPages)
  totalPagesRef.current = totalPages
  const onPageChangeRef = useRef(onPageChange)
  onPageChangeRef.current = onPageChange
  const onPreviewPageChangeRef = useRef(onPreviewPageChange)
  onPreviewPageChangeRef.current = onPreviewPageChange

  const clearCommitTimer = useCallback(() => {
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current)
      commitTimerRef.current = null
    }
  }, [])

  const finishDrag = useCallback(() => {
    if (!draggingRef.current) return
    clearCommitTimer()
    draggingRef.current = false
    cleanupWindowRef.current?.()
    cleanupWindowRef.current = null

    setIsDragging(false)
    setScrubPage(null)
    onPreviewPageChangeRef.current?.(null)

    const maxPage = Math.max(1, totalPagesRef.current)
    const finalPage = Math.min(maxPage, Math.max(1, latestPageRef.current))
    if (finalPage !== pageRef.current) {
      onPageChangeRef.current(finalPage)
    }
  }, [clearCommitTimer])

  const handlePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return
      if (draggingRef.current) {
        if (e.pointerType !== 'mouse') return
        finishDrag()
      }
      cleanupWindowRef.current?.()
      cleanupWindowRef.current = null
      draggingRef.current = true
      latestPageRef.current = pageRef.current
      setIsDragging(true)

      const onWindowEnd = () => {
        finishDrag()
      }
      const onWindowMove = (ev: PointerEvent) => {
        if (ev.pointerType === 'mouse' && (ev.buttons & 1) === 0) finishDrag()
      }
      const onWindowBlur = () => {
        finishDrag()
      }
      const onVisibilityChange = () => {
        if (document.hidden) finishDrag()
      }
      window.addEventListener('pointerup', onWindowEnd, { capture: true })
      window.addEventListener('pointercancel', onWindowEnd, { capture: true })
      window.addEventListener('pointermove', onWindowMove, { capture: true })
      window.addEventListener('blur', onWindowBlur)
      document.addEventListener('visibilitychange', onVisibilityChange)
      cleanupWindowRef.current = () => {
        window.removeEventListener('pointerup', onWindowEnd, { capture: true })
        window.removeEventListener('pointercancel', onWindowEnd, { capture: true })
        window.removeEventListener('pointermove', onWindowMove, { capture: true })
        window.removeEventListener('blur', onWindowBlur)
        document.removeEventListener('visibilitychange', onVisibilityChange)
      }
    },
    [finishDrag],
  )

  const handleSliderChange = useCallback(
    (rawNext: number) => {
      const maxPage = Math.max(1, totalPagesRef.current)
      const next = Math.min(maxPage, Math.max(1, Math.round(rawNext)))
      latestPageRef.current = next

      if (draggingRef.current) {
        setScrubPage(next)
        onPreviewPageChangeRef.current?.(next)
        clearCommitTimer()
        commitTimerRef.current = window.setTimeout(() => {
          commitTimerRef.current = null
          startTransition(() => {
            if (next !== pageRef.current) {
              onPageChangeRef.current(next)
            }
          })
        }, DRAG_COMMIT_DELAY_MS)
        return
      }

      onPageChangeRef.current(next)
    },
    [clearCommitTimer],
  )

  useEffect(() => {
    clearCommitTimer()
    if (totalPages <= 1) {
      draggingRef.current = false
      cleanupWindowRef.current?.()
      cleanupWindowRef.current = null
      setIsDragging(false)
      setScrubPage(null)
      onPreviewPageChangeRef.current?.(null)
      return
    }
    if (!draggingRef.current) {
      setScrubPage(null)
      onPreviewPageChangeRef.current?.(null)
    }
  }, [totalPages, clearCommitTimer])

  useEffect(() => {
    return () => {
      clearCommitTimer()
      cleanupWindowRef.current?.()
      cleanupWindowRef.current = null
      draggingRef.current = false
    }
  }, [clearCommitTimer])

  if (totalPages <= 1) return null

  const displayPage = Math.min(totalPages, Math.max(1, scrubPage ?? page))
  const fraction = totalPages > 1 ? (displayPage - 1) / (totalPages - 1) : 0
  const rangeLabel = getPageRangeLabel(displayPage)

  return (
    <div
      role="group"
      aria-label="快速跳转页数"
      style={{ '--glass-surface': skin.scrubberSurfaceHex } as CSSProperties}
      className="relative inline-flex max-w-full items-center gap-2 rounded-full border border-[var(--dex-border)]/80 bg-[var(--dex-scrubber-bg)] py-0.5 pr-2.5 pl-2.5"
    >
      <div
        onPointerDownCapture={handlePointerDown}
        className="relative w-24 shrink-0 sm:w-32 [&>div]:gap-0 [&>div>div:first-child]:sr-only [&_[data-glass-fallback=slider]_input]:h-6"
      >
        {isDragging && (
          <span
            aria-hidden="true"
            style={{ left: `clamp(12px, ${fraction * 100}%, calc(100% - 12px))` }}
            className="lg-num pointer-events-none absolute top-full z-30 mt-2 -translate-x-1/2 whitespace-nowrap rounded-full bg-stone-900/92 px-2 py-0.5 text-[10px] font-semibold leading-tight text-white shadow-sm dark:bg-slate-100/95 dark:text-slate-900"
          >
            第 {displayPage} 页{rangeLabel ? ` · ${rangeLabel}` : ''}
          </span>
        )}
        <RangeSlider
          label="快速跳转页数"
          size="sm"
          lensScale={0.74}
          min={1}
          max={totalPages}
          step={1}
          value={displayPage}
          onChange={handleSliderChange}
          color={skin.accentHex}
          showValue={false}
        />
      </div>

      {rangeLabel && (
        <>
          <span
            aria-hidden="true"
            className="h-3 w-px shrink-0 bg-[var(--dex-border)]/80"
          />
          <span
            title={`第 ${displayPage} 页${rangeTitlePrefix} ${rangeLabel}`}
            className={`lg-num shrink-0 font-mono text-[11px] font-semibold tracking-tight transition-colors ${
              isDragging
                ? 'text-[var(--dex-accent-text)]'
                : 'text-[var(--dex-text-muted)]'
            }`}
          >
            {rangeLabel}
          </span>
        </>
      )}
    </div>
  )
}
