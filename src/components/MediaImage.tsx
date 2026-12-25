import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { RefreshCw } from 'lucide-react'
import {
  buildMediaUrl,
  getMediaPackVersion,
  hasBrowserImportedPackSync,
  resolveBrowserImportedBlobUrl,
  resolveMediaFallbackBlobUrl,
  subscribeMediaPackVersion,
} from '@/lib/mediaCache'
import type { ImageVariant } from '@/types/pokemon'

interface MediaImageProps {
  id: number
  variant?: ImageVariant
  alt: string
  className?: string
  imgClassName?: string
  eager?: boolean
  pixelated?: boolean
  fallbackVariant?: ImageVariant
}

type LoadStage = 'proxy' | 'fallback-variant' | 'blob' | 'error'

function PokeballSilhouette({ label }: { label: string }) {
  return (
    <div
      className="flex size-full flex-col items-center justify-center gap-1.5 text-[var(--dex-text-muted)]"
      role="img"
      aria-label={label}
    >
      <svg
        viewBox="0 0 64 64"
        className="size-10 opacity-45"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        aria-hidden="true"
      >
        <circle cx="32" cy="32" r="24" />
        <line x1="8" y1="32" x2="24" y2="32" />
        <line x1="40" y1="32" x2="56" y2="32" />
        <circle cx="32" cy="32" r="7" />
      </svg>
      <span className="text-[11px] opacity-75">暂无图像</span>
    </div>
  )
}

export function MediaImage({
  id,
  variant = 'artwork',
  alt,
  className = '',
  imgClassName = '',
  eager = false,
  pixelated = false,
  fallbackVariant = 'home',
}: MediaImageProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const packVersion = useSyncExternalStore(subscribeMediaPackVersion, getMediaPackVersion, () => 0)
  const [visible, setVisible] = useState(eager)
  const [retryKey, setRetryKey] = useState(0)
  const requestKey = `${id}:${variant}:${retryKey}:${packVersion}`
  const [trackedKey, setTrackedKey] = useState(requestKey)
  const [stage, setStage] = useState<LoadStage>('proxy')
  const [src, setSrc] = useState<string>(() => buildMediaUrl('image', id, variant, undefined, packVersion))
  const [loaded, setLoaded] = useState(false)

  if (trackedKey !== requestKey) {
    setTrackedKey(requestKey)
    setStage('proxy')
    setSrc(buildMediaUrl('image', id, variant, undefined, packVersion))
    setLoaded(false)
  }

  useEffect(() => {
    if (!hasBrowserImportedPackSync()) return
    let cancelled = false
    void resolveBrowserImportedBlobUrl('image', id, variant).then((blobUrl) => {
      if (cancelled || !blobUrl) return
      setSrc((prev) => {
        if (prev === blobUrl) return prev
        setLoaded(false)
        return blobUrl
      })
    })
    return () => {
      cancelled = true
    }
  }, [id, variant, retryKey, packVersion])

  useEffect(() => {
    if (!visible || stage === 'error') return
    const img = imgRef.current
    if (img && img.complete && img.naturalWidth > 0) {
      setLoaded(true)
    }
  }, [src, visible, stage])

  useEffect(() => {
    if (eager || visible) return
    const el = containerRef.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: '180px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [eager, visible])

  useEffect(() => {
    if (!visible || stage !== 'blob') return
    let cancelled = false
    void resolveMediaFallbackBlobUrl('image', id, variant).then((blobUrl) => {
      if (cancelled) return
      if (blobUrl) {
        setSrc(blobUrl)
        return
      }
      if (fallbackVariant && fallbackVariant !== variant) {
        return resolveMediaFallbackBlobUrl('image', id, fallbackVariant).then((altBlob) => {
          if (cancelled) return
          if (altBlob) {
            setSrc(altBlob)
          } else {
            setStage('error')
          }
        })
      }
      setStage('error')
    })
    return () => {
      cancelled = true
    }
  }, [visible, stage, id, variant, fallbackVariant, retryKey, packVersion])

  const handleError = () => {
    if (stage === 'proxy') {
      if (fallbackVariant && fallbackVariant !== variant) {
        setStage('fallback-variant')
        setSrc(buildMediaUrl('image', id, fallbackVariant, undefined, packVersion))
        return
      }
      setStage('blob')
      return
    }
    if (stage === 'fallback-variant') {
      setStage('blob')
      return
    }
    setStage('error')
  }

  return (
    <div
      ref={containerRef}
      className={`relative flex items-center justify-center overflow-hidden ${className}`}
    >
      {!loaded && stage !== 'error' && (
        <div
          aria-hidden
          className="absolute inset-3 animate-pulse rounded-2xl bg-black/5 dark:bg-white/5"
        />
      )}

      {visible && stage !== 'error' ? (
        <img
          key={retryKey}
          ref={imgRef}
          src={src}
          alt={alt}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={handleError}
          className={`size-full object-contain transition-opacity duration-200 ${
            loaded ? 'opacity-100' : 'opacity-0'
          } ${pixelated ? '[image-rendering:pixelated]' : ''} ${imgClassName}`}
        />
      ) : stage === 'error' ? (
        <div className="flex size-full flex-col items-center justify-center gap-1">
          <PokeballSilhouette label={alt} />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              e.preventDefault()
              setRetryKey((n) => n + 1)
            }}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 py-0.5 text-[11px] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
          >
            <RefreshCw className="size-3" />
            重试
          </button>
        </div>
      ) : (
        <div aria-hidden className="size-full rounded-2xl bg-black/[0.03] dark:bg-white/[0.03]" />
      )}
    </div>
  )
}
