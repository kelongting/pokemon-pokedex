import { useId } from 'react'

export type PokeballCatchPhase = 'idle' | 'shaking' | 'caught'

export interface PokeballToastMeta {
  kind: 'pokeball-catch'
  phase: Exclude<PokeballCatchPhase, 'idle'>
}

export function isPokeballToastMeta(value: unknown): value is PokeballToastMeta {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return (
    v.kind === 'pokeball-catch' &&
    (v.phase === 'shaking' || v.phase === 'caught')
  )
}

interface PokeballCatchBadgeProps {
  phase: PokeballCatchPhase
  size?: number
  className?: string
}

/**
 * 经典红白精灵球矢量微动效组件：
 * - idle：按钮内静置（悬停时轻歪头跃跃欲试）
 * - shaking：游戏同款三段左右摇晃 + 中央红灯闪烁
 * - caught：咔哒微压锁定 + 球顶三颗金色四角星芒绽放 + 扩散光环
 */
export function PokeballCatchBadge({
  phase,
  size = 18,
  className = '',
}: PokeballCatchBadgeProps) {
  const uid = useId().replace(/:/g, '')
  const topGradId = `pb-catch-top-${uid}`
  const botGradId = `pb-catch-bot-${uid}`
  const clipId = `pb-catch-clip-${uid}`

  const isShaking = phase === 'shaking'
  const isCaught = phase === 'caught'

  return (
    <span
      aria-hidden="true"
      data-phase={phase}
      style={{ width: size, height: size }}
      className={`dex-pb-catch-wrap relative inline-flex shrink-0 items-center justify-center overflow-visible ${className}`}
    >
      {/* 收服成功扩散光环 */}
      {isCaught && <span className="dex-pb-catch-ring" />}

      {/* 收服成功：球顶三颗经典金色四角星芒 */}
      {isCaught && (
        <span className="pointer-events-none absolute inset-0 overflow-visible">
          <svg
            viewBox="0 0 16 16"
            className="dex-pb-sparkle dex-pb-sparkle-1"
          >
            <path
              d="M8 0.6 L9.9 6.1 L15.4 8 L9.9 9.9 L8 15.4 L6.1 9.9 L0.6 8 L6.1 6.1 Z"
              fill="#fbbf24"
              stroke="#fffbeb"
              strokeWidth="0.7"
            />
          </svg>
          <svg
            viewBox="0 0 16 16"
            className="dex-pb-sparkle dex-pb-sparkle-2"
          >
            <path
              d="M8 0.6 L9.9 6.1 L15.4 8 L9.9 9.9 L8 15.4 L6.1 9.9 L0.6 8 L6.1 6.1 Z"
              fill="#fde047"
              stroke="#ffffff"
              strokeWidth="0.7"
            />
          </svg>
          <svg
            viewBox="0 0 16 16"
            className="dex-pb-sparkle dex-pb-sparkle-3"
          >
            <path
              d="M8 0.6 L9.9 6.1 L15.4 8 L9.9 9.9 L8 15.4 L6.1 9.9 L0.6 8 L6.1 6.1 Z"
              fill="#f59e0b"
              stroke="#fffbeb"
              strokeWidth="0.7"
            />
          </svg>
        </span>
      )}

      {/* 经典红白精灵球本体 */}
      <svg
        viewBox="0 0 32 32"
        width={size}
        height={size}
        className={`dex-pb-catch-ball ${
          isShaking
            ? 'dex-pb-catch-ball--shaking'
            : isCaught
              ? 'dex-pb-catch-ball--caught'
              : 'dex-pb-catch-ball--idle'
        }`}
      >
        <defs>
          <clipPath id={clipId}>
            <circle cx="16" cy="16" r="13.5" />
          </clipPath>
          <linearGradient id={topGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ff6b6b" />
            <stop offset="52%" stopColor="#ef2323" />
            <stop offset="100%" stopColor="#b91c1c" />
          </linearGradient>
          <linearGradient id={botGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="65%" stopColor="#f1f5f9" />
            <stop offset="100%" stopColor="#cbd5e1" />
          </linearGradient>
        </defs>

        <g clipPath={`url(#${clipId})`}>
          {/* 上半经典红盖 */}
          <rect x="2" y="2" width="28" height="14" fill={`url(#${topGradId})`} />
          {/* 下半象牙白底 */}
          <rect x="2" y="16" width="28" height="14" fill={`url(#${botGradId})`} />
          {/* 顶部清透高光 */}
          <ellipse
            cx="11.2"
            cy="8.6"
            rx="4.6"
            ry="2.2"
            transform="rotate(-24 11.2 8.6)"
            fill="#ffffff"
            opacity="0.38"
          />
          {/* 黑色中腰带 */}
          <rect x="2" y="14.2" width="28" height="3.6" fill="#18181b" />
        </g>

        {/* 外轮廓环 */}
        <circle
          cx="16"
          cy="16"
          r="13.5"
          fill="none"
          stroke="#18181b"
          strokeWidth="2.2"
        />

        {/* 中心外环 */}
        <circle
          cx="16"
          cy="16"
          r="5"
          fill="#f8fafc"
          stroke="#18181b"
          strokeWidth="2.1"
        />

        {/* 中心按钮核心（摇晃时闪烁鲜红捕光，成功后锁亮琥珀微光） */}
        <circle
          cx="16"
          cy="16"
          r="2.4"
          className={
            isShaking
              ? 'dex-pb-catch-core--shaking'
              : isCaught
                ? 'dex-pb-catch-core--caught'
                : ''
          }
          fill={isCaught ? '#fbbf24' : '#e2e8f0'}
          stroke="#475569"
          strokeWidth="0.7"
        />
      </svg>
    </span>
  )
}
