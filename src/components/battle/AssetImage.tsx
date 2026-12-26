import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { RefreshCw } from 'lucide-react'
import { MediaImage } from '@/components/MediaImage'
import {
  type AssetMediaCategory,
  buildAssetMediaUrl,
  getMediaPackVersion,
  hasBrowserImportedPackSync,
  resolveBrowserImportedAssetBlobUrl,
  subscribeMediaPackVersion,
} from '@/lib/mediaCache'
import { getTypeStyle } from '@/lib/typeColors'

export type TrainerRole =
  | 'gym'
  | 'elite4'
  | 'champion'
  | 'villain'
  | 'rival'
  | 'trial'
  | 'star'
  | 'titan'
  | 'frontier'
  | 'noble'
  | 'raid7'

export type BadgeKind =
  | 'gym'
  | 'star'
  | 'titan'
  | 'zcrystal'
  | 'symbol'
  | 'print'
  | 'plate'
  | 'mark'

export interface BadgeInfo {
  slug: string
  nameZh: string
  kind: BadgeKind
}

type EmblemVariant =
  | 'champion'
  | 'elite4'
  | 'villain'
  | 'rival'
  | 'raid7'
  | 'gym'
  | 'star'
  | 'titan'
  | 'zcrystal'
  | 'symbol'
  | 'plate'
  | 'noble'
  | 'trial'

interface RoleVisualTheme {
  label: string
  hex: string
  accent: string
  softGlow: string
}

const ROLE_THEME_MAP: Record<TrainerRole, RoleVisualTheme> = {
  champion: {
    label: '冠军',
    hex: '#D97706',
    accent: '#FDE68A',
    softGlow: 'rgba(217, 119, 6, 0.28)',
  },
  elite4: {
    label: '四天王',
    hex: '#4F46E5',
    accent: '#C7D2FE',
    softGlow: 'rgba(79, 70, 229, 0.26)',
  },
  gym: {
    label: '道馆馆主',
    hex: '#0D9488',
    accent: '#99F6E4',
    softGlow: 'rgba(13, 148, 136, 0.24)',
  },
  villain: {
    label: '敌对核心',
    hex: '#DC2626',
    accent: '#FECACA',
    softGlow: 'rgba(220, 38, 38, 0.26)',
  },
  rival: {
    label: '劲敌',
    hex: '#0284C7',
    accent: '#BAE6FD',
    softGlow: 'rgba(2, 132, 199, 0.24)',
  },
  trial: {
    label: '诸岛巡礼',
    hex: '#EA580C',
    accent: '#FED7AA',
    softGlow: 'rgba(234, 88, 12, 0.25)',
  },
  star: {
    label: '天星队',
    hex: '#E11D48',
    accent: '#FECDD3',
    softGlow: 'rgba(225, 29, 72, 0.25)',
  },
  titan: {
    label: '宝主',
    hex: '#059669',
    accent: '#A7F3D0',
    softGlow: 'rgba(5, 150, 105, 0.25)',
  },
  frontier: {
    label: '开拓头脑',
    hex: '#0F766E',
    accent: '#99F6E4',
    softGlow: 'rgba(15, 118, 110, 0.26)',
  },
  noble: {
    label: '狂暴王',
    hex: '#B45309',
    accent: '#FDE68A',
    softGlow: 'rgba(180, 83, 9, 0.28)',
  },
  raid7: {
    label: '7星太晶',
    hex: '#7C3AED',
    accent: '#DDD6FE',
    softGlow: 'rgba(124, 58, 237, 0.30)',
  },
}

const DEFAULT_ROLE_THEME: RoleVisualTheme = {
  label: '训练家',
  hex: '#64748B',
  accent: '#CBD5E1',
  softGlow: 'rgba(100, 116, 139, 0.24)',
}

const PORTRAIT_SIZE_CLASS: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'h-20 w-16',
  md: 'h-28 w-24',
  lg: 'h-44 w-36',
}

const EMBLEM_SIZE_PX: Record<'sm' | 'md' | 'lg', number> = {
  sm: 22,
  md: 30,
  lg: 42,
}

function resolveVisualPalette(role?: TrainerRole, specialtyType?: string | null) {
  const roleTheme = role ? ROLE_THEME_MAP[role] : DEFAULT_ROLE_THEME
  if (specialtyType) {
    const typeStyle = getTypeStyle(specialtyType)
    return {
      hex: typeStyle.hex,
      accent: roleTheme.accent,
      softGlow: typeStyle.softGlow,
      roleLabel: roleTheme.label,
    }
  }
  return {
    hex: roleTheme.hex,
    accent: roleTheme.accent,
    softGlow: roleTheme.softGlow,
    roleLabel: roleTheme.label,
  }
}

function resolveEmblemVariant(badge?: BadgeInfo | null, role?: TrainerRole): EmblemVariant {
  if (badge?.kind) {
    switch (badge.kind) {
      case 'mark':
        return 'raid7'
      case 'symbol':
      case 'print':
        return 'symbol'
      case 'gym':
        return 'gym'
      case 'star':
        return 'star'
      case 'titan':
        return 'titan'
      case 'zcrystal':
        return 'zcrystal'
      case 'plate':
        return 'plate'
    }
  }
  if (role === 'frontier') return 'symbol'
  if (role) return role
  return 'gym'
}

function hasExplicitSizeClass(className: string): boolean {
  return /(^|\s)(?:[a-z]+:)?(?:w|h|size)-/.test(className)
}

function EmblemSvg({ variant, color }: { variant: EmblemVariant; color: string }) {
  const common = {
    viewBox: '0 0 32 32',
    fill: 'none',
    className: 'size-[74%]',
    'aria-hidden': true as const,
  }

  switch (variant) {
    case 'champion':
      return (
        <svg {...common}>
          {/* 两侧月桂枝 */}
          <path
            d="M8.5 23.5c-2.6-2.3-3.6-6.2-2.6-10M23.5 23.5c2.6-2.3 3.6-6.2 2.6-10"
            stroke={color}
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <path
            d="M6.3 18.2l2.1-.6M6.5 14.3l2 .4M25.7 18.2l-2.1-.6M25.5 14.3l-2 .4"
            stroke={color}
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          {/* 联盟皇冠 */}
          <path
            d="M10 21l-1-8.5 4.2 3.8L16 10l2.8 6.3 4.2-3.8-1 8.5H10z"
            fill={color}
            fillOpacity="0.22"
            stroke={color}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M11 24h10" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      )

    case 'elite4':
      return (
        <svg {...common}>
          <circle cx="16" cy="16" r="11.5" stroke={color} strokeOpacity="0.45" strokeWidth="1.4" />
          <path
            d="M16 4.8l2.7 8.5L27.2 16l-8.5 2.7L16 27.2l-2.7-8.5L4.8 16l8.5-2.7L16 4.8z"
            fill={color}
            fillOpacity="0.24"
            stroke={color}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <circle cx="16" cy="16" r="2.2" fill={color} />
        </svg>
      )

    case 'villain':
      return (
        <svg {...common}>
          <path
            d="M16 4.5l10 3.8v7.6c0 5.6-4.1 10-10 11.8-5.9-1.8-10-6.2-10-11.8V8.3l10-3.8z"
            fill={color}
            fillOpacity="0.2"
            stroke={color}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path
            d="M16 10.5l3.6 5.2-3.6 5.3-3.6-5.3 3.6-5.2z"
            fill={color}
            fillOpacity="0.32"
            stroke={color}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <path d="M16 13.4v3.4" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="16" cy="19" r="0.95" fill={color} />
        </svg>
      )

    case 'rival':
      return (
        <svg {...common}>
          <path
            d="M12.2 6.5l1.8 5.2 5.2 1.8-5.2 1.8-1.8 5.2-1.8-5.2-5.2-1.8 5.2-1.8 1.8-5.2z"
            fill={color}
            fillOpacity="0.22"
            stroke={color}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M21.2 13.5l1.3 3.6 3.6 1.3-3.6 1.3-1.3 3.6-1.3-3.6-3.6-1.3 3.6-1.3 1.3-3.6z"
            fill={color}
            fillOpacity="0.32"
            stroke={color}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
      )

    case 'raid7':
      return (
        <svg {...common}>
          {/* 黑结晶太晶六角底座 */}
          <path
            d="M16 4l9.8 5.6v11.8L16 27 6.2 21.4V9.6L16 4z"
            fill="#1E1B4B"
            fillOpacity="0.72"
            stroke={color}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          {/* 太晶棱面晶冠 */}
          <path
            d="M16 7.5l5.8 6.8L16 24l-5.8-9.7L16 7.5z"
            fill={color}
            fillOpacity="0.36"
            stroke="#E9D5FF"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <path d="M10.2 14.3H21.8M16 7.5V24" stroke="#E9D5FF" strokeOpacity="0.72" strokeWidth="1.2" />
        </svg>
      )

    case 'star':
      return (
        <svg {...common}>
          <circle cx="16" cy="16" r="11.5" stroke={color} strokeOpacity="0.45" strokeWidth="1.4" />
          <path
            d="M16 5.6l2.9 6.2 6.8.8-5 4.7 1.3 6.7-6-3.3-6 3.3 1.3-6.7-5-4.7 6.8-.8L16 5.6z"
            fill={color}
            fillOpacity="0.24"
            stroke={color}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      )

    case 'titan':
      return (
        <svg {...common}>
          <path
            d="M16 5l9.5 4.5v7.5c0 4.8-3.8 8.6-9.5 10.2C10.3 25.6 6.5 21.8 6.5 17V9.5L16 5z"
            fill={color}
            fillOpacity="0.2"
            stroke={color}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path
            d="M16 21.5c0-4.2 3-7.6 6-9.2-3.4.2-6 1.6-6 4.4 0-2.8-2.6-4.2-6-4.4 3 1.6 6 5 6 9.2z"
            fill={color}
            fillOpacity="0.34"
            stroke={color}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
      )

    case 'zcrystal':
      return (
        <svg {...common}>
          <path
            d="M16 3.5l8.8 7.5v10L16 28.5 7.2 21V11L16 3.5z"
            fill={color}
            fillOpacity="0.22"
            stroke={color}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path
            d="M12.2 12h7.6l-7.2 8h7.2"
            stroke={color}
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )

    case 'symbol':
      return (
        <svg {...common}>
          <path
            d="M16 4l11.5 12L16 28 4.5 16 16 4z"
            fill={color}
            fillOpacity="0.18"
            stroke={color}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path
            d="M16 8.5l7 7.5-7 7.5-7-7.5 7-7.5z"
            fill={color}
            fillOpacity="0.26"
            stroke={color}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <circle cx="16" cy="16" r="2.2" fill={color} />
        </svg>
      )

    case 'plate':
      return (
        <svg {...common}>
          <rect
            x="6.5"
            y="8"
            width="19"
            height="16"
            rx="3.2"
            fill={color}
            fillOpacity="0.22"
            stroke={color}
            strokeWidth="1.7"
          />
          <rect
            x="9.8"
            y="11.2"
            width="12.4"
            height="9.6"
            rx="1.6"
            stroke={color}
            strokeOpacity="0.55"
            strokeWidth="1.2"
          />
          <path d="M12.6 16h6.8M16 13.4v5.2" stroke={color} strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      )

    case 'noble':
      return (
        <svg {...common}>
          <circle cx="16" cy="16" r="11.5" fill={color} fillOpacity="0.18" stroke={color} strokeWidth="1.7" />
          <circle cx="16" cy="16" r="8" stroke={color} strokeOpacity="0.55" strokeWidth="1.2" strokeDasharray="2.5 2" />
          <path
            d="M16 9.5l1.9 4.6 4.6 1.9-4.6 1.9L16 22.5l-1.9-4.6-4.6-1.9 4.6-1.9L16 9.5z"
            fill={color}
            fillOpacity="0.34"
            stroke={color}
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
        </svg>
      )

    case 'trial':
      return (
        <svg {...common}>
          <circle cx="16" cy="10.2" r="4.2" fill={color} fillOpacity="0.24" stroke={color} strokeWidth="1.4" />
          <circle cx="21.8" cy="16" r="4.2" fill={color} fillOpacity="0.24" stroke={color} strokeWidth="1.4" />
          <circle cx="16" cy="21.8" r="4.2" fill={color} fillOpacity="0.24" stroke={color} strokeWidth="1.4" />
          <circle cx="10.2" cy="16" r="4.2" fill={color} fillOpacity="0.24" stroke={color} strokeWidth="1.4" />
          <circle cx="16" cy="16" r="2.6" fill={color} />
        </svg>
      )

    case 'gym':
    default:
      return (
        <svg {...common}>
          <path
            d="M16 4.2L26.5 16 16 27.8 5.5 16 16 4.2z"
            fill={color}
            fillOpacity="0.22"
            stroke={color}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path
            d="M16 9.2L21.5 16 16 22.8 10.5 16 16 9.2z"
            fill={color}
            fillOpacity="0.28"
            stroke={color}
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          <path d="M16 4.2v5M16 22.8v5" stroke={color} strokeOpacity="0.6" strokeWidth="1.2" />
        </svg>
      )
  }
}

export interface TrainerPortraitProps {
  slug?: string | null
  nameZh: string
  aceMediaId?: number
  aceSpeciesId?: number
  specialtyType?: string | null
  role?: TrainerRole
  size?: 'sm' | 'md' | 'lg' | number
  className?: string
  imgClassName?: string
  eager?: boolean
}

function useAssetMediaSrc(
  category: AssetMediaCategory,
  slug: string | null | undefined,
  packVersion: number,
  retryKey = 0,
): string {
  const proxyUrl = buildAssetMediaUrl(category, slug, packVersion)
  const useBrowserPack = Boolean(proxyUrl) && hasBrowserImportedPackSync()
  const [resolved, setResolved] = useState<{ key: string; url: string }>({ key: '', url: '' })
  const effectKey = `${category}:${slug ?? ''}:${packVersion}:${retryKey}`

  useEffect(() => {
    if (!useBrowserPack) return
    let cancelled = false
    void resolveBrowserImportedAssetBlobUrl(category, slug).then((blobUrl) => {
      if (cancelled) return
      setResolved({ key: effectKey, url: blobUrl || proxyUrl })
    })
    return () => {
      cancelled = true
    }
  }, [useBrowserPack, category, slug, proxyUrl, effectKey])

  if (!proxyUrl) return ''
  if (!useBrowserPack) return proxyUrl
  return resolved.key === effectKey ? resolved.url : ''
}

export function TrainerPortrait({
  slug,
  nameZh,
  aceMediaId,
  aceSpeciesId,
  specialtyType,
  role,
  size,
  className = '',
  imgClassName = '',
  eager = false,
}: TrainerPortraitProps) {
  const imgRef = useRef<HTMLImageElement>(null)
  const packVersion = useSyncExternalStore(subscribeMediaPackVersion, getMediaPackVersion, () => 0)
  const [retryKey, setRetryKey] = useState(0)

  const url = useAssetMediaSrc('trainer', slug, packVersion, retryKey)
  const requestKey = `${url}:${retryKey}`
  const [trackedKey, setTrackedKey] = useState(requestKey)
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>(() =>
    url ? 'loading' : 'error',
  )

  if (trackedKey !== requestKey) {
    setTrackedKey(requestKey)
    setStatus(url ? 'loading' : 'error')
  }

  useEffect(() => {
    if (!url || status !== 'loading') return
    const img = imgRef.current
    if (img && img.complete && img.naturalWidth > 0) {
      setStatus('loaded')
    }
  }, [url, status, retryKey])

  const palette = resolveVisualPalette(role, specialtyType)
  const aceId = aceMediaId && aceMediaId > 0 ? aceMediaId : aceSpeciesId && aceSpeciesId > 0 ? aceSpeciesId : undefined
  const isCompact = size === 'sm' || (typeof size === 'number' && size < 72)

  const sizeClass =
    typeof size === 'string'
      ? PORTRAIT_SIZE_CLASS[size]
      : typeof size === 'number'
        ? ''
        : hasExplicitSizeClass(className)
          ? ''
          : PORTRAIT_SIZE_CLASS.md

  const inlineStyle: React.CSSProperties = {
    background: `linear-gradient(160deg, ${palette.softGlow} 0%, rgba(148, 163, 184, 0.12) 56%, rgba(15, 23, 42, 0.12) 100%)`,
    borderColor: `${palette.hex}40`,
    ...(typeof size === 'number' ? { width: size, height: Math.round(size * 1.18) } : null),
  }

  return (
    <div
      className={`relative flex shrink-0 flex-col items-center justify-end overflow-hidden rounded-2xl border backdrop-blur-md ${sizeClass} ${className}`}
      style={inlineStyle}
    >
      {/* 柔和径向底光 */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-5 left-1/2 size-24 -translate-x-1/2 rounded-full blur-2xl"
        style={{ background: palette.softGlow }}
      />

      {url && status !== 'error' ? (
        <>
          {status === 'loading' && (
            <div
              aria-hidden
              className="absolute inset-2 animate-pulse rounded-xl bg-black/[0.06] dark:bg-white/[0.07]"
            />
          )}
          <img
            key={retryKey}
            ref={imgRef}
            src={url}
            alt={nameZh}
            loading={eager ? 'eager' : 'lazy'}
            decoding="async"
            onLoad={() => setStatus('loaded')}
            onError={() => setStatus('error')}
            className={`relative z-10 size-full object-contain object-bottom px-1 pt-1 transition-opacity duration-200 ${
              status === 'loaded' ? 'opacity-100' : 'opacity-0'
            } ${imgClassName}`}
          />
        </>
      ) : (
        <div className="relative z-10 flex size-full flex-col items-center justify-center p-1.5">
          {aceId ? (
            <MediaImage
              id={aceId}
              fallbackId={aceSpeciesId}
              alt={`${nameZh}王牌`}
              className="size-[82%] drop-shadow-sm"
              imgClassName="object-contain object-center"
              eager={eager}
            />
          ) : (
            <div
              className="flex aspect-square w-[58%] items-center justify-center rounded-full border font-semibold text-white shadow-sm"
              style={{
                background: `linear-gradient(135deg, ${palette.hex}dd, ${palette.hex}99)`,
                borderColor: `${palette.accent}66`,
              }}
            >
              <span className={isCompact ? 'text-sm' : 'text-xl'}>
                {nameZh.trim().slice(0, 1) || '?'}
              </span>
            </div>
          )}

          {!isCompact && (
            <span
              className="absolute bottom-1.5 left-1.5 right-1.5 truncate rounded-full border border-white/25 bg-[var(--dex-panel-bg)]/85 px-1.5 py-0.5 text-center text-[10px] font-medium text-[var(--dex-text)] backdrop-blur-sm"
              title={`${nameZh} · ${palette.roleLabel}`}
            >
              {nameZh}
            </span>
          )}

          {url && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                e.preventDefault()
                setRetryKey((n) => n + 1)
              }}
              aria-label={`重试加载${nameZh}立绘`}
              title="重试加载立绘"
              className="absolute right-1.5 top-1.5 z-20 inline-flex size-6 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 text-[var(--dex-text-muted)] shadow-sm transition-colors hover:text-[var(--dex-text)]"
            >
              <RefreshCw className="size-3" />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export interface BadgeEmblemProps {
  badge?: BadgeInfo | null
  role?: TrainerRole
  specialtyType?: string | null
  size?: 'sm' | 'md' | 'lg' | number
  showLabel?: boolean
  className?: string
}

export function BadgeEmblem({
  badge,
  role,
  specialtyType,
  size = 'md',
  showLabel = false,
  className = '',
}: BadgeEmblemProps) {
  const imgRef = useRef<HTMLImageElement>(null)
  const packVersion = useSyncExternalStore(subscribeMediaPackVersion, getMediaPackVersion, () => 0)

  const url = useAssetMediaSrc('badge', badge?.slug, packVersion)
  const [trackedUrl, setTrackedUrl] = useState(url)
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>(() =>
    url ? 'loading' : 'error',
  )

  if (trackedUrl !== url) {
    setTrackedUrl(url)
    setStatus(url ? 'loading' : 'error')
  }

  useEffect(() => {
    if (!url || status !== 'loading') return
    const img = imgRef.current
    if (img && img.complete && img.naturalWidth > 0) {
      setStatus('loaded')
    }
  }, [url, status])

  const palette = resolveVisualPalette(role, specialtyType)
  const variant = resolveEmblemVariant(badge, role)
  const px = typeof size === 'number' ? size : EMBLEM_SIZE_PX[size]
  const label = badge?.nameZh || palette.roleLabel
  const showOfficialImg = Boolean(url) && status !== 'error'

  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 ${className}`}>
      <span
        className="relative inline-flex shrink-0 items-center justify-center rounded-full border shadow-sm backdrop-blur-sm"
        style={{
          width: px,
          height: px,
          background: `radial-gradient(circle at 30% 28%, ${palette.softGlow}, rgba(148, 163, 184, 0.14))`,
          borderColor: `${palette.hex}4d`,
        }}
        title={label}
        role="img"
        aria-label={label}
      >
        {showOfficialImg ? (
          <>
            {status === 'loading' && (
              <span
                aria-hidden
                className="absolute inset-1 animate-pulse rounded-full bg-black/[0.06] dark:bg-white/[0.08]"
              />
            )}
            <img
              ref={imgRef}
              src={url}
              alt={label}
              loading="lazy"
              decoding="async"
              onLoad={() => setStatus('loaded')}
              onError={() => setStatus('error')}
              className={`size-[78%] object-contain transition-opacity duration-200 ${
                status === 'loaded' ? 'opacity-100' : 'opacity-0'
              }`}
            />
          </>
        ) : (
          <EmblemSvg variant={variant} color={palette.hex} />
        )}
      </span>

      {showLabel && (
        <span className="truncate text-xs font-medium text-[var(--dex-text-muted)]" title={label}>
          {label}
        </span>
      )}
    </span>
  )
}
