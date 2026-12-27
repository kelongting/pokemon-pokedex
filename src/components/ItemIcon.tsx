import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  Cherry,
  Crown,
  Egg,
  FlaskConical,
  Gem,
  Heart,
  Package,
  Swords,
} from 'lucide-react'
import {
  getCachedItemsDataset,
  loadItemsDataset,
  lookupItem,
  type ItemCategory,
  type ItemEntry,
  type ItemsDataset,
} from '@/lib/itemsLoader'
import {
  buildAssetMediaUrl,
  getMediaPackVersion,
  hasBrowserImportedPackSync,
  resolveBrowserImportedAssetBlobUrl,
  subscribeMediaPackVersion,
} from '@/lib/mediaCache'

export type ItemIconSize = 'xs' | 'sm' | 'md' | 'lg'

export interface ItemIconProps {
  /** items.json 中的规范 slug（如 'master-ball'、'life-orb'），已知时零查表直接渲染 */
  itemId?: string | null
  /** 道具中文名、别名或英日名（如 '气势披带'、'火之石'），内部按需解析并缓存对应 slug 与分类 */
  itemName?: string | null
  /** 道具分类，用于降级占位配色与分类矢量图标；省略时自动继承解析出的分类 */
  category?: ItemCategory
  /** 展示尺寸：xs(16px 胶囊) | sm(20px 列表/搜索) | md(36–44px 卡片) | lg(56–64px 弹窗头) */
  size?: ItemIconSize
  /** 是否带精致圆角底框与分类淡色光晕（卡片与弹窗建议开启，紧凑胶囊关闭） */
  framed?: boolean
  /** 图片替代文本；若为空则作为纯装饰图标隐藏给读屏器 */
  alt?: string
  /** 是否立即加载（lg 默认为 true，其余默认 false） */
  eager?: boolean
  className?: string
}

// ---------------- 模块级道具索引轻量订阅与查表缓存 ----------------

let itemsDatasetVersion = 0
let itemsLoadInFlight = false
let itemsLoadFailedAt = 0
const ITEMS_RETRY_COOLDOWN_MS = 15_000
const itemsDatasetListeners = new Set<() => void>()
const resolvedByDatasetCache = new WeakMap<ItemsDataset, Map<string, ItemEntry | null>>()

function subscribeItemsDataset(listener: () => void): () => void {
  itemsDatasetListeners.add(listener)
  return () => {
    itemsDatasetListeners.delete(listener)
  }
}

function getItemsDatasetVersion(): number {
  return itemsDatasetVersion
}

function notifyItemsDatasetReady(): void {
  itemsDatasetVersion += 1
  for (const listener of itemsDatasetListeners) {
    listener()
  }
}

function ensureItemsDatasetRequested(): void {
  if (getCachedItemsDataset() || itemsLoadInFlight) return
  if (itemsLoadFailedAt > 0 && Date.now() - itemsLoadFailedAt < ITEMS_RETRY_COOLDOWN_MS) return

  itemsLoadInFlight = true
  void loadItemsDataset(false)
    .then(() => {
      itemsLoadInFlight = false
      itemsLoadFailedAt = 0
      notifyItemsDatasetReady()
    })
    .catch(() => {
      itemsLoadInFlight = false
      itemsLoadFailedAt = Date.now()
    })
}

function lookupItemCached(dataset: ItemsDataset, query: string): ItemEntry | null {
  const key = query.trim()
  if (!key) return null
  let bucket = resolvedByDatasetCache.get(dataset)
  if (!bucket) {
    bucket = new Map<string, ItemEntry | null>()
    resolvedByDatasetCache.set(dataset, bucket)
  }
  if (bucket.has(key)) {
    return bucket.get(key) ?? null
  }
  const hit = lookupItem(dataset.items, key)
  bucket.set(key, hit)
  return hit
}

// ---------------- 双端离线优先 + 热刷新媒体地址解析 ----------------

function useItemMediaSrc(slug: string | null | undefined, packVersion: number): string {
  const proxyUrl = buildAssetMediaUrl('item', slug, packVersion)
  const useBrowserPack = Boolean(proxyUrl) && hasBrowserImportedPackSync()
  const [resolved, setResolved] = useState<{ key: string; url: string }>({ key: '', url: '' })
  const effectKey = `item:${slug ?? ''}:${packVersion}`

  useEffect(() => {
    if (!useBrowserPack) return
    let cancelled = false
    void resolveBrowserImportedAssetBlobUrl('item', slug).then((blobUrl) => {
      if (cancelled) return
      setResolved({ key: effectKey, url: blobUrl || proxyUrl })
    })
    return () => {
      cancelled = true
    }
  }, [useBrowserPack, slug, proxyUrl, effectKey])

  if (!proxyUrl) return ''
  if (!useBrowserPack) return proxyUrl
  return resolved.key === effectKey ? resolved.url : ''
}

// ---------------- 9 大分类高颜值视觉配置（明/暗双主题适配） ----------------

interface ItemCategoryPalette {
  iconColorClass: string
  frameClass: string
  glowColor: string
  borderColor: string
}

const ITEM_CATEGORY_PALETTE: Readonly<Record<ItemCategory, ItemCategoryPalette>> = {
  pokeball: {
    iconColorClass: 'text-rose-600 dark:text-rose-300',
    frameClass: 'bg-rose-50/80 dark:bg-rose-950/35',
    glowColor: 'rgba(244, 63, 94, 0.22)',
    borderColor: 'rgba(244, 63, 94, 0.30)',
  },
  berry: {
    iconColorClass: 'text-emerald-600 dark:text-emerald-300',
    frameClass: 'bg-emerald-50/80 dark:bg-emerald-950/35',
    glowColor: 'rgba(16, 185, 129, 0.22)',
    borderColor: 'rgba(16, 185, 129, 0.30)',
  },
  battle: {
    iconColorClass: 'text-sky-600 dark:text-sky-300',
    frameClass: 'bg-sky-50/80 dark:bg-sky-950/35',
    glowColor: 'rgba(14, 165, 233, 0.22)',
    borderColor: 'rgba(14, 165, 233, 0.30)',
  },
  evolution: {
    iconColorClass: 'text-violet-600 dark:text-violet-300',
    frameClass: 'bg-violet-50/80 dark:bg-violet-950/35',
    glowColor: 'rgba(139, 92, 246, 0.22)',
    borderColor: 'rgba(139, 92, 246, 0.30)',
  },
  breeding: {
    iconColorClass: 'text-teal-600 dark:text-teal-300',
    frameClass: 'bg-teal-50/80 dark:bg-teal-950/35',
    glowColor: 'rgba(20, 184, 166, 0.22)',
    borderColor: 'rgba(20, 184, 166, 0.30)',
  },
  vitamin: {
    iconColorClass: 'text-orange-600 dark:text-orange-300',
    frameClass: 'bg-orange-50/80 dark:bg-orange-950/35',
    glowColor: 'rgba(249, 115, 22, 0.22)',
    borderColor: 'rgba(249, 115, 22, 0.30)',
  },
  medicine: {
    iconColorClass: 'text-cyan-600 dark:text-cyan-300',
    frameClass: 'bg-cyan-50/80 dark:bg-cyan-950/35',
    glowColor: 'rgba(6, 182, 212, 0.22)',
    borderColor: 'rgba(6, 182, 212, 0.30)',
  },
  treasure: {
    iconColorClass: 'text-amber-600 dark:text-amber-300',
    frameClass: 'bg-amber-50/80 dark:bg-amber-950/35',
    glowColor: 'rgba(245, 158, 11, 0.24)',
    borderColor: 'rgba(245, 158, 11, 0.32)',
  },
  other: {
    iconColorClass: 'text-slate-600 dark:text-slate-300',
    frameClass: 'bg-slate-100/80 dark:bg-white/[0.08]',
    glowColor: 'rgba(100, 116, 139, 0.18)',
    borderColor: 'rgba(148, 163, 184, 0.30)',
  },
}

interface SizeMetric {
  plainClass: string
  framedClass: string
  imgFramedClass: string
  fallbackPlainPx: number
  fallbackFramedPx: number
  allowPixelatedUpscale: boolean
}

const SIZE_METRICS: Readonly<Record<ItemIconSize, SizeMetric>> = {
  xs: {
    plainClass: 'size-4',
    framedClass: 'size-5 rounded-md',
    imgFramedClass: 'size-3.5',
    fallbackPlainPx: 13,
    fallbackFramedPx: 12,
    allowPixelatedUpscale: false,
  },
  sm: {
    plainClass: 'size-5',
    framedClass: 'size-7 rounded-lg',
    imgFramedClass: 'size-5',
    fallbackPlainPx: 16,
    fallbackFramedPx: 15,
    allowPixelatedUpscale: false,
  },
  md: {
    plainClass: 'size-9',
    framedClass: 'size-11 rounded-2xl',
    imgFramedClass: 'size-8',
    fallbackPlainPx: 22,
    fallbackFramedPx: 22,
    allowPixelatedUpscale: true,
  },
  lg: {
    plainClass: 'size-14',
    framedClass: 'size-16 rounded-2xl',
    imgFramedClass: 'size-12',
    fallbackPlainPx: 30,
    fallbackFramedPx: 30,
    allowPixelatedUpscale: true,
  },
}

function PokeballGlyph({ px, className }: { px: number; className: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
      style={{ width: px, height: px }}
    >
      <path
        d="M3.5 12a8.5 8.5 0 0 1 17 0H3.5Z"
        fill="currentColor"
        fillOpacity="0.22"
      />
      <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.8" />
      <path d="M3.5 12h5.2M15.3 12h5.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="1.15" fill="currentColor" />
    </svg>
  )
}

function CategoryFallbackGlyph({
  category,
  px,
  className,
}: {
  category: ItemCategory
  px: number
  className: string
}) {
  const iconStyle = { width: px, height: px }
  switch (category) {
    case 'pokeball':
      return <PokeballGlyph px={px} className={className} />
    case 'berry':
      return <Cherry aria-hidden="true" className={className} style={iconStyle} />
    case 'battle':
      return <Swords aria-hidden="true" className={className} style={iconStyle} />
    case 'evolution':
      return <Gem aria-hidden="true" className={className} style={iconStyle} />
    case 'breeding':
      return <Egg aria-hidden="true" className={className} style={iconStyle} />
    case 'vitamin':
      return <FlaskConical aria-hidden="true" className={className} style={iconStyle} />
    case 'medicine':
      return <Heart aria-hidden="true" className={className} style={iconStyle} />
    case 'treasure':
      return <Crown aria-hidden="true" className={className} style={iconStyle} />
    case 'other':
    default:
      return <Package aria-hidden="true" className={className} style={iconStyle} />
  }
}

/**
 * 统一高颜值道具图标组件（纯轻 DOM，0 玻璃嵌套）：
 * - 支持直接传 `itemId`（零查表）或传中文名/别名 `itemName`（内部按需加载并缓存映射）；
 * - 严格按浏览器离线包 blob URL → `/api/media/item/<slug>` 代理 → 分类配色矢量图标降级，绝不出现裂图；
 * - 订阅 `mediaPackVersion`，用户导入新版离线图包后自动热刷新。
 */
export function ItemIcon({
  itemId,
  itemName,
  category,
  size = 'sm',
  framed = false,
  alt,
  eager,
  className = '',
}: ItemIconProps) {
  const imgRef = useRef<HTMLImageElement>(null)
  const packVersion = useSyncExternalStore(subscribeMediaPackVersion, getMediaPackVersion, () => 0)
  const datasetVersion = useSyncExternalStore(
    subscribeItemsDataset,
    getItemsDatasetVersion,
    () => 0,
  )

  const cleanItemId = (itemId ?? '').trim().toLowerCase()
  const cleanItemName = (itemName ?? '').trim()

  // 当未提供明确 itemId 但提供了 itemName 时，确保按需拉取一次全局 items.json
  useEffect(() => {
    if (!cleanItemId && cleanItemName) {
      ensureItemsDatasetRequested()
    }
  }, [cleanItemId, cleanItemName])

  const resolvedEntry = useMemo<ItemEntry | null>(() => {
    // 显式读取 datasetVersion，确保异步就绪后重新解析
    void datasetVersion
    const dataset = getCachedItemsDataset()
    if (!dataset) return null
    if (cleanItemId) {
      return category ? null : lookupItemCached(dataset, cleanItemId)
    }
    if (cleanItemName) {
      return lookupItemCached(dataset, cleanItemName)
    }
    return null
  }, [cleanItemId, cleanItemName, category, datasetVersion])

  const slug = cleanItemId || resolvedEntry?.id || ''
  const resolvedCategory: ItemCategory = category ?? resolvedEntry?.category ?? 'other'
  const url = useItemMediaSrc(slug, packVersion)

  const [trackedUrl, setTrackedUrl] = useState(url)
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>(() =>
    url ? 'loading' : 'error',
  )
  const [isSmallPixelSource, setIsSmallPixelSource] = useState(false)

  if (trackedUrl !== url) {
    setTrackedUrl(url)
    setStatus(url ? 'loading' : 'error')
    setIsSmallPixelSource(false)
  }

  useEffect(() => {
    if (!url || status !== 'loading') return
    const img = imgRef.current
    if (img && img.complete && img.naturalWidth > 0) {
      setIsSmallPixelSource(Math.max(img.naturalWidth, img.naturalHeight) <= 40)
      setStatus('loaded')
    }
  }, [url, status])

  const metrics = SIZE_METRICS[size]
  const palette = ITEM_CATEGORY_PALETTE[resolvedCategory] ?? ITEM_CATEGORY_PALETTE.other
  const shouldShowImg = Boolean(url) && status !== 'error'
  const isLoaded = shouldShowImg && status === 'loaded'
  const useEager = eager ?? size === 'lg'
  const resolvedAlt = alt ?? ''
  const usePixelated = isSmallPixelSource && metrics.allowPixelatedUpscale

  const containerClass = framed
    ? `relative inline-flex shrink-0 items-center justify-center overflow-hidden border shadow-xs ${palette.frameClass} ${metrics.framedClass} ${className}`
    : `relative inline-flex shrink-0 items-center justify-center ${metrics.plainClass} ${className}`

  const containerStyle = framed
    ? {
        backgroundImage: `radial-gradient(circle at 30% 24%, ${palette.glowColor}, transparent 74%)`,
        borderColor: palette.borderColor,
      }
    : undefined

  return (
    <span
      className={containerClass}
      style={containerStyle}
      aria-hidden={resolvedAlt ? undefined : true}
    >
      {/* 降级矢量图标与加载中占位：加载完成后平滑淡出，绝不闪现裂图 */}
      {!isLoaded && (
        <CategoryFallbackGlyph
          category={resolvedCategory}
          px={framed ? metrics.fallbackFramedPx : metrics.fallbackPlainPx}
          className={`shrink-0 ${palette.iconColorClass} ${
            shouldShowImg && status === 'loading' ? 'opacity-65' : 'opacity-90'
          }`}
        />
      )}

      {shouldShowImg && (
        <img
          ref={imgRef}
          src={url}
          alt={resolvedAlt}
          loading={useEager ? 'eager' : 'lazy'}
          decoding="async"
          draggable={false}
          onLoad={(e) => {
            const img = e.currentTarget
            if (img.naturalWidth > 0 && img.naturalHeight > 0) {
              setIsSmallPixelSource(Math.max(img.naturalWidth, img.naturalHeight) <= 40)
              setStatus('loaded')
            } else {
              setStatus('error')
            }
          }}
          onError={() => setStatus('error')}
          style={usePixelated ? { imageRendering: 'pixelated' } : undefined}
          className={`pointer-events-none select-none object-contain transition-opacity duration-150 ${
            framed ? `${metrics.imgFramedClass} drop-shadow-[0_1px_2px_rgba(0,0,0,0.16)]` : 'size-full'
          } ${isLoaded ? 'relative z-10 opacity-100' : 'absolute inset-0 m-auto opacity-0'}`}
        />
      )}
    </span>
  )
}

export default ItemIcon
