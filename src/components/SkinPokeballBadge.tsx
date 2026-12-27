import { useId } from 'react'
import type { SkinBadgeVariant } from '@/lib/skins'

interface SkinPokeballBadgeProps {
  variant: SkinBadgeVariant
  active?: boolean
  headerInk?: 'light' | 'dark'
  size?: 'sm' | 'md'
}

interface BallPalette {
  topStops: readonly [string, string, string]
  bottomStops: readonly [string, string, string]
  bandColor: string
  ringStroke: string
  centerRingStops: readonly [string, string]
  coreIdleFill: string
  coreIdleStroke: string
  coreActiveFill: string
  accentStripe?: string
  hasFacet?: boolean
  doubleGoldBand?: boolean
}

const BALL_PALETTES: Record<SkinBadgeVariant, BallPalette> = {
  gen1: {
    topStops: ['#ff6b6b', '#ee2722', '#b91c1c'],
    bottomStops: ['#ffffff', '#f4f6f9', '#e2e8f0'],
    bandColor: '#1c1f26',
    ringStroke: '#1c1f26',
    centerRingStops: ['#ffffff', '#e2e8f0'],
    coreIdleFill: '#f8fafc',
    coreIdleStroke: '#94a3b8',
    coreActiveFill: '#ef4444',
  },
  premier: {
    topStops: ['#ffffff', '#f1f5f9', '#dce3ed'],
    bottomStops: ['#f8fafc', '#e6ebf3', '#cfd8e4'],
    bandColor: '#d62839',
    ringStroke: '#8f9bad',
    centerRingStops: ['#ffffff', '#e2e8f0'],
    coreIdleFill: '#fff5f5',
    coreIdleStroke: '#d62839',
    coreActiveFill: '#d62839',
  },
  hisui: {
    topStops: ['#386b66', '#214441', '#142b2a'],
    bottomStops: ['#fdfaf2', '#efe6d2', '#d7cab0'],
    bandColor: '#b5945b',
    ringStroke: '#132625',
    centerRingStops: ['#f6ecd7', '#cfb07a'],
    coreIdleFill: '#fcf4e3',
    coreIdleStroke: '#b5945b',
    coreActiveFill: '#c94e3c',
    accentStripe: '#b93b2a',
  },
  terastal: {
    topStops: ['#67e8f9', '#3b82f6', '#4c1d95'],
    bottomStops: ['#e0f2fe', '#c4b5fd', '#475569'],
    bandColor: '#131829',
    ringStroke: '#22d3ee',
    centerRingStops: ['#f0f9ff', '#a78bfa'],
    coreIdleFill: '#cffafe',
    coreIdleStroke: '#22d3ee',
    coreActiveFill: '#f472b6',
    hasFacet: true,
  },
  luxury: {
    topStops: ['#403932', '#211d19', '#0e0c0a'],
    bottomStops: ['#2e2924', '#181512', '#090807'],
    bandColor: '#c9a96e',
    ringStroke: '#c9a96e',
    centerRingStops: ['#efe0be', '#b89456'],
    coreIdleFill: '#fbf2dc',
    coreIdleStroke: '#a98548',
    coreActiveFill: '#d65050',
    accentStripe: '#a82a34',
    doubleGoldBand: true,
  },
}

export function SkinPokeballBadge({
  variant,
  active = false,
  headerInk = 'light',
  size = 'md',
}: SkinPokeballBadgeProps) {
  const uid = useId().replace(/:/g, '')
  const clipId = `dex-pb-clip-${uid}`
  const topGradId = `dex-pb-top-${uid}`
  const bottomGradId = `dex-pb-bot-${uid}`
  const ringGradId = `dex-pb-ring-${uid}`
  const palette = BALL_PALETTES[variant]

  const sizeClass =
    size === 'sm' ? 'size-6' : 'size-9 sm:size-11'

  const shadowClass = active
    ? 'dex-pokeball-active'
    : headerInk === 'dark'
      ? 'shadow-[0_0_0_2px_rgba(255,255,255,0.92),0_0_0_3.5px_rgba(15,23,42,0.18),0_3px_8px_rgba(15,23,42,0.16)]'
      : 'dex-pokeball-idle'

  return (
    <span
      aria-hidden
      className={`relative grid shrink-0 place-items-center rounded-full ${sizeClass} ${shadowClass}`}
    >
      <svg viewBox="0 0 64 64" className="size-full overflow-visible" aria-hidden="true">
        <defs>
          <clipPath id={clipId}>
            <circle cx="32" cy="32" r="29" />
          </clipPath>
          <radialGradient id={topGradId} cx="35%" cy="28%" r="72%">
            <stop offset="0%" stopColor={palette.topStops[0]} />
            <stop offset="48%" stopColor={palette.topStops[1]} />
            <stop offset="100%" stopColor={palette.topStops[2]} />
          </radialGradient>
          <radialGradient id={bottomGradId} cx="42%" cy="56%" r="65%">
            <stop offset="0%" stopColor={palette.bottomStops[0]} />
            <stop offset="68%" stopColor={palette.bottomStops[1]} />
            <stop offset="100%" stopColor={palette.bottomStops[2]} />
          </radialGradient>
          <radialGradient id={ringGradId} cx="40%" cy="35%" r="70%">
            <stop offset="0%" stopColor={palette.centerRingStops[0]} />
            <stop offset="100%" stopColor={palette.centerRingStops[1]} />
          </radialGradient>
        </defs>

        <g clipPath={`url(#${clipId})`}>
          <rect x="0" y="0" width="64" height="32" fill={`url(#${topGradId})`} />
          <rect x="0" y="32" width="64" height="32" fill={`url(#${bottomGradId})`} />

          {/* 太晶星晶多面体高光切面 */}
          {palette.hasFacet && (
            <g fillOpacity="0.28">
              <polygon points="32,3 48,18 32,26 16,18" fill="#ffffff" />
              <polygon points="16,18 32,26 12,32" fill="#22d3ee" />
              <polygon points="48,18 52,32 32,26" fill="#c4b5fd" />
            </g>
          )}

          {/* 豪华球/洗翠古卷双线工艺腰饰 */}
          {palette.doubleGoldBand && palette.accentStripe ? (
            <>
              <rect x="0" y="26.4" width="64" height="11.2" fill={palette.bandColor} />
              <rect x="0" y="30.2" width="64" height="3.6" fill={palette.accentStripe} />
            </>
          ) : (
            <>
              <rect x="0" y="28.5" width="64" height="7" fill={palette.bandColor} />
              {palette.accentStripe && (
                <rect x="0" y="30.8" width="64" height="2.4" fill={palette.accentStripe} />
              )}
            </>
          )}

          {/* 经典弧面高光 */}
          <ellipse
            cx="22.5"
            cy="17.5"
            rx="7.6"
            ry="3.8"
            transform="rotate(-28 22.5 17.5)"
            fill="#ffffff"
            fillOpacity={variant === 'premier' ? '0.72' : '0.46'}
          />
          <ellipse
            cx="21.6"
            cy="16.9"
            rx="4.2"
            ry="1.8"
            transform="rotate(-28 21.6 16.9)"
            fill="#ffffff"
            fillOpacity={variant === 'premier' ? '0.8' : '0.52'}
          />
          <circle cx="14.2" cy="24.2" r="1.9" fill="#ffffff" fillOpacity="0.42" />
        </g>

        <circle cx="32" cy="32" r="29" fill="none" stroke={palette.ringStroke} strokeWidth="3.2" />
        <circle cx="32" cy="32" r="10.2" fill={palette.ringStroke} />
        <circle cx="32" cy="32" r="6.8" fill={`url(#${ringGradId})`} />
        <circle
          cx="32"
          cy="32"
          r="4.1"
          fill={active ? palette.coreActiveFill : palette.coreIdleFill}
          stroke={active ? '#ffffff' : palette.coreIdleStroke}
          strokeWidth="1"
          className={active ? 'dex-pokeball-core-active' : undefined}
        />
      </svg>
    </span>
  )
}
