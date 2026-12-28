import { type ReactNode, useEffect, useId } from 'react'
import { createPortal } from 'react-dom'
import { RotateCcw, X } from 'lucide-react'
import { useBackHandler } from '@/lib/backHandler'

export interface AndroidFilterSheetProps {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  activeCount?: number
  resultCount?: number
  resultUnit?: string
  onReset?: () => void
  children: ReactNode
}

let bodyScrollLockCount = 0
let savedBodyOverflow = ''

function lockBodyScroll(): () => void {
  if (typeof document === 'undefined') return () => {}
  if (bodyScrollLockCount === 0) {
    savedBodyOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
  }
  bodyScrollLockCount += 1

  let released = false
  return () => {
    if (released) return
    released = true
    bodyScrollLockCount = Math.max(0, bodyScrollLockCount - 1)
    if (bodyScrollLockCount === 0) {
      document.body.style.overflow = savedBodyOverflow
    }
  }
}

export function AndroidFilterSheet({
  open,
  onClose,
  title,
  subtitle,
  activeCount = 0,
  resultCount,
  resultUnit = '项结果',
  onReset,
  children,
}: AndroidFilterSheetProps) {
  const titleId = useId()

  useBackHandler(
    open,
    () => {
      onClose()
      return true
    },
    { priority: 10, id: 'android-filter-sheet' },
  )

  useEffect(() => {
    if (!open) return
    const unlock = lockBodyScroll()
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      unlock()
    }
  }, [open, onClose])

  if (!open || typeof document === 'undefined') return null

  const canReset = Boolean(onReset && activeCount > 0)
  const confirmLabel =
    typeof resultCount === 'number'
      ? `查看 ${resultCount.toLocaleString('zh-CN')} ${resultUnit}`
      : '完成'

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      role="presentation"
    >
      {/* 半透明遮罩 */}
      <div
        aria-hidden
        onClick={onClose}
        className="absolute inset-0 bg-black/52 transition-opacity"
      />

      {/* 底部圆角抽屉面板 */}
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-glass-skip
        className="dex-android-sheet-panel relative z-10 flex max-h-[84dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[24px] border-t border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-surface)] text-[var(--dex-dialog-text)] shadow-[0_-12px_40px_rgba(15,23,42,0.28)]"
      >
        {/* 顶部拖动把手 + 标题栏 */}
        <div className="shrink-0 border-b border-[var(--dex-dialog-border)] px-4 pt-2.5 pb-2.5">
          <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-[var(--dex-border)] opacity-80" />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2
                  id={titleId}
                  className="truncate text-base font-bold text-[var(--dex-dialog-text)]"
                >
                  {title}
                </h2>
                {activeCount > 0 && (
                  <span className="inline-flex shrink-0 items-center rounded-full bg-[var(--dex-accent-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--dex-accent-text)]">
                    已选 {activeCount}
                  </span>
                )}
              </div>
              {subtitle && (
                <p className="mt-0.5 truncate text-xs text-[var(--dex-dialog-text-muted)]">
                  {subtitle}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭筛选抽屉"
              className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] transition active:scale-95"
            >
              <X className="size-4.5" />
            </button>
          </div>
        </div>

        {/* 可滚动筛选内容区 */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3.5">
          {children}
        </div>

        {/* 底部固定操作栏 */}
        <div
          className="shrink-0 border-t border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-surface)] px-4 pt-3"
          style={{
            paddingBottom: 'calc(0.75rem + var(--safe-area-bottom, 0px) + var(--keyboard-inset, 0px))',
          }}
        >
          <div className="flex items-center gap-2.5">
            {onReset && (
              <button
                type="button"
                disabled={!canReset}
                onClick={onReset}
                className={`inline-flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-2xl border px-4 text-sm font-semibold whitespace-nowrap transition ${
                  canReset
                    ? 'cursor-pointer border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] text-[var(--dex-accent-text)] active:scale-[0.98]'
                    : 'cursor-not-allowed border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] opacity-55'
                }`}
              >
                <RotateCcw className="size-4" />
                重置
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-12 flex-1 cursor-pointer items-center justify-center rounded-2xl bg-[var(--dex-accent)] px-4 text-sm font-bold text-[var(--dex-accent-contrast)] shadow-sm transition active:scale-[0.99]"
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </section>
    </div>,
    document.body,
  )
}

export default AndroidFilterSheet
