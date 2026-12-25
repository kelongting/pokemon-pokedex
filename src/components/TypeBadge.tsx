import { getTypeStyle, normalizeTypeZh } from '@/lib/typeColors'
import { useTheme } from '@/hooks/useTheme'

interface TypeBadgeProps {
  type: string
  size?: 'sm' | 'md'
  className?: string
}

export function TypeBadge({ type, size = 'md', className = '' }: TypeBadgeProps) {
  const { isDark } = useTheme()
  const normalized = normalizeTypeZh(type)
  const label = normalized ?? type
  const style = getTypeStyle(label)

  const sizeClass =
    size === 'sm'
      ? 'px-2 py-0.5 text-[11px] leading-4 gap-1'
      : 'px-2.5 py-0.5 text-xs leading-5 gap-1.5'

  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border font-medium whitespace-nowrap ${sizeClass} ${className}`}
      style={{
        backgroundColor: isDark ? style.bgDark : style.bgLight,
        color: isDark ? style.textDark : style.textLight,
        borderColor: isDark ? style.borderDark : style.borderLight,
      }}
    >
      <span
        aria-hidden
        className="size-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: style.hex }}
      />
      {label}
    </span>
  )
}
