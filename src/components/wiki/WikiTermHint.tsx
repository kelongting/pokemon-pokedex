import type { MouseEvent } from 'react'
import { BookOpenText, HelpCircle } from 'lucide-react'
import {
  openWikiFromBridge,
  type EncyclopediaHistoryItem,
} from '@/lib/encyclopediaBridge'

export interface WikiTermHintProps {
  slug: string
  label?: string
  hint?: string
  pushFrom?: EncyclopediaHistoryItem
  variant?: 'icon' | 'pill' | 'inline'
  className?: string
}

/**
 * 轻量术语解释触发器：点击即在当前页唤起知识百科速览抽屉，不打断用户当前心流。
 */
export function WikiTermHint({
  slug,
  label,
  hint,
  pushFrom,
  variant = 'icon',
  className = '',
}: WikiTermHintProps) {
  const displayLabel = label?.trim() || '查看机制说明'
  const tooltip = hint?.trim() || `速览词条：${displayLabel}`

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault()
    event.stopPropagation()
    openWikiFromBridge(slug, { pushFrom })
  }

  if (variant === 'pill') {
    return (
      <button
        type="button"
        onClick={handleClick}
        title={tooltip}
        aria-label={tooltip}
        className={`inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-[var(--dex-accent-text)] transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${className}`}
      >
        <BookOpenText className="size-3 shrink-0" />
        <span>{displayLabel}</span>
      </button>
    )
  }

  if (variant === 'inline') {
    return (
      <button
        type="button"
        onClick={handleClick}
        title={tooltip}
        aria-label={tooltip}
        className={`inline cursor-pointer border-b border-dashed border-[var(--dex-accent-border)] bg-transparent p-0 font-medium text-[var(--dex-accent-text)] transition-opacity hover:opacity-80 focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${className}`}
      >
        {displayLabel}
      </button>
    )
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      title={tooltip}
      aria-label={tooltip}
      className={`inline-flex size-[18px] shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] transition-colors hover:bg-[var(--dex-accent-soft)] hover:text-[var(--dex-accent-text)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#3291FF] ${className}`}
    >
      <HelpCircle className="size-[15px]" />
    </button>
  )
}
