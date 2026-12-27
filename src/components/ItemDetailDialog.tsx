import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  Backpack,
  Clock,
  ExternalLink,
  Flame,
  Leaf,
  RefreshCw,
  Search,
  Sparkles,
  Sprout,
  Swords,
  Tag,
  Trophy,
  X,
} from 'lucide-react'
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog'
import { ItemIcon } from '@/components/ItemIcon'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { useTheme } from '@/hooks/useTheme'
import { loadPokedexIndex } from '@/lib/dataLoader'
import { ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT } from '@/lib/encyclopediaBridge'
import {
  getCachedItemsDataset,
  ITEM_CATEGORY_LABELS,
  ITEM_CATEGORY_VISUALS,
  loadItemsDataset,
  lookupItem,
  type ItemEntry,
  type ItemsDataset,
  type ItemWildHolder,
} from '@/lib/itemsLoader'
import { buildFormDetailUrl, matchTextNormalized } from '@/lib/pokemonSearch'
import { getGenLabel } from '@/lib/typeColors'
import type { PokemonIndexItem } from '@/types/pokemon'

export interface ItemDialogContextValue {
  openItem: (nameOrId: string) => void
  closeItem: () => void
}

interface InternalItemDialogContextValue extends ItemDialogContextValue {
  isProvided: boolean
}

const ItemDialogContext = createContext<InternalItemDialogContextValue>({
  openItem: () => {},
  closeItem: () => {},
  isProvided: false,
})

/**
 * 全局道具详情弹窗 Hook。当外层未挂载 ItemDialogProvider 时安全返回 no-op 不抛错。
 */
export function useItemDialog(): ItemDialogContextValue {
  const { openItem, closeItem } = useContext(ItemDialogContext)
  return useMemo(() => ({ openItem, closeItem }), [openItem, closeItem])
}

/** 供局部兜底判断外层是否已挂载全局 ItemDialogProvider */
export function useHasItemDialogProvider(): boolean {
  return useContext(ItemDialogContext).isProvided
}

export interface ItemDetailDialogProps {
  open: boolean
  itemQuery: string | null
  onOpenChange: (open: boolean) => void
}

interface ResolvedWildHolder {
  raw: ItemWildHolder
  pokemonId: number
  paddedId: string
  mediaId: number
  nameZh: string
  formKey?: string
  formName?: string
  versions: string
  chance: string
}

const INITIAL_WILD_HOLDERS_LIMIT = 24

function dispatchItemDialogActive(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent<{ kind: 'item' }>(ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT, {
      detail: { kind: 'item' },
    }),
  )
}

export function ItemDetailDialog({
  open,
  itemQuery,
  onOpenChange,
}: ItemDetailDialogProps) {
  const { isDark } = useTheme()
  const navigate = useNavigate()
  const location = useLocation()

  const [dataset, setDataset] = useState<ItemsDataset | null>(() => getCachedItemsDataset())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pokedexIndex, setPokedexIndex] = useState<PokemonIndexItem[] | null>(null)
  const [holderFilter, setHolderFilter] = useState('')
  const [showAllHolders, setShowAllHolders] = useState(false)

  const dialogOptics = useMemo(
    () => ({
      tintColor: isDark ? '#1a202c' : '#ffffff',
    }),
    [isDark],
  )

  const fetchItems = useCallback(async (force = false) => {
    setLoading(true)
    setError(null)
    try {
      const loaded = await loadItemsDataset(force)
      setDataset(loaded)
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取道具百科数据失败')
    } finally {
      setLoading(false)
    }
  }, [])

  // 打开弹窗时懒加载道具全集与图鉴索引（用于野生携带者头像与名称映射）
  useEffect(() => {
    if (!open) return
    setHolderFilter('')
    setShowAllHolders(false)

    let cancelled = false
    const cached = getCachedItemsDataset()
    if (cached) {
      setDataset(cached)
      setError(null)
      setLoading(false)
    } else {
      setLoading(true)
      setError(null)
      void loadItemsDataset(false)
        .then((loaded) => {
          if (!cancelled) {
            setDataset(loaded)
            setLoading(false)
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : '读取道具百科数据失败')
            setLoading(false)
          }
        })
    }

    if (!pokedexIndex) {
      void loadPokedexIndex(false)
        .then((list) => {
          if (!cancelled) setPokedexIndex(list)
        })
        .catch(() => {
          // 索引读取失败时退化显示编号，不阻断主弹窗
        })
    }

    return () => {
      cancelled = true
    }
  }, [open, itemQuery, pokedexIndex])

  // 与特性/招式/性格弹窗四方对称互斥（受控独立挂载时同样生效）
  useEffect(() => {
    if (!open) return
    const onActiveChanged = (e: Event) => {
      const custom = e as CustomEvent<{ kind?: string }>
      if (custom.detail?.kind && custom.detail.kind !== 'item') {
        onOpenChange(false)
      }
    }
    window.addEventListener(ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT, onActiveChanged)
    return () => {
      window.removeEventListener(ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT, onActiveChanged)
    }
  }, [open, onOpenChange])

  const entry: ItemEntry | null = useMemo(() => {
    if (!dataset || !itemQuery) return null
    return lookupItem(dataset.items, itemQuery)
  }, [dataset, itemQuery])

  const speciesById = useMemo(() => {
    const map = new Map<number, PokemonIndexItem>()
    if (!pokedexIndex) return map
    for (const sp of pokedexIndex) {
      map.set(sp.id, sp)
    }
    return map
  }, [pokedexIndex])

  const resolvedWildHolders = useMemo<ResolvedWildHolder[]>(() => {
    const list = entry?.wildHolders ?? []
    if (list.length === 0) return []
    return list.map((raw) => {
      const sp = speciesById.get(raw.pokemonId)
      const paddedId = sp?.paddedId ?? String(raw.pokemonId).padStart(4, '0')
      const matchedForm =
        raw.formKey && raw.formKey !== 'default'
          ? sp?.forms?.find((f) => f.key === raw.formKey)
          : undefined
      return {
        raw,
        pokemonId: raw.pokemonId,
        paddedId,
        mediaId: matchedForm?.mediaId ?? raw.pokemonId,
        nameZh: sp?.nameZh ?? `#${paddedId}`,
        formKey: matchedForm?.key ?? (raw.formKey && raw.formKey !== 'default' ? raw.formKey : undefined),
        formName: matchedForm?.name,
        versions: raw.versions,
        chance: raw.chance,
      }
    })
  }, [entry, speciesById])

  const filteredWildHolders = useMemo(() => {
    const q = holderFilter.trim()
    if (!q) return resolvedWildHolders
    const qLower = q.toLowerCase()
    const qDigits = qLower.replace(/^#/, '')
    return resolvedWildHolders.filter(
      (h) =>
        matchTextNormalized(h.nameZh, q) ||
        matchTextNormalized(h.formName, q) ||
        h.versions.toLowerCase().includes(qLower) ||
        h.chance.toLowerCase().includes(qLower) ||
        (qDigits.length > 0 && h.paddedId.includes(qDigits)),
    )
  }, [resolvedWildHolders, holderFilter])

  const visibleWildHolders = showAllHolders
    ? filteredWildHolders
    : filteredWildHolders.slice(0, INITIAL_WILD_HOLDERS_LIMIT)

  const handleNavigatePokemon = (holder: ResolvedWildHolder) => {
    onOpenChange(false)
    navigate(buildFormDetailUrl(holder.paddedId, holder.formKey))
  }

  const handleOpenInItemsPage = () => {
    if (!entry) return
    onOpenChange(false)
    navigate(`/items?tab=items&q=${encodeURIComponent(entry.nameZh)}`)
  }

  const categoryVisual = entry ? ITEM_CATEGORY_VISUALS[entry.category] : null
  const displayName = entry?.nameZh ?? (itemQuery?.trim() || '道具详情')
  const subtitleParts = entry
    ? [entry.nameJa, entry.nameEn].filter(Boolean)
    : []
  const isOnItemsPage = location.pathname === '/items'

  return (
    <GlassDialog open={open} onOpenChange={onOpenChange}>
      <GlassDialogContent
        tint={isDark ? 0.86 : 0.94}
        optics={dialogOptics}
        className={`w-[min(44rem,calc(100%-1.5rem))] ${isDark ? 'text-white' : 'text-neutral-900'}`}
      >
        <div className="flex items-center gap-3.5">
          <ItemIcon
            itemId={entry?.id}
            itemName={!entry ? itemQuery : undefined}
            category={entry?.category}
            size="lg"
            framed
            eager
          />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <GlassDialogTitle className="flex flex-wrap items-center gap-2 text-neutral-900 dark:text-white">
              <span>{displayName}</span>
              {entry && categoryVisual && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${categoryVisual.badgeClass}`}
                >
                  <span className={`size-1.5 rounded-full ${categoryVisual.dotClass}`} />
                  {ITEM_CATEGORY_LABELS[entry.category]}
                </span>
              )}
              {entry?.subCategory && entry.subCategory !== ITEM_CATEGORY_LABELS[entry.category] && (
                <span className="rounded-full border border-neutral-300/90 bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-700 dark:border-white/15 dark:bg-white/10 dark:text-slate-200">
                  {entry.subCategory}
                </span>
              )}
              {entry?.gen && entry.gen > 0 && (
                <span className="rounded-full border border-sky-300/80 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200">
                  {getGenLabel(entry.gen)}
                </span>
              )}
            </GlassDialogTitle>

            <GlassDialogDescription className="!mt-0 text-xs text-neutral-600 sm:text-[13px] dark:text-slate-300">
              {subtitleParts.length > 0
                ? subtitleParts.join(' · ')
                : '神奇宝贝百科离线道具、树果与携带反查档案'}
            </GlassDialogDescription>
          </div>
        </div>

        {/* 主体滚动区：内部严格仅使用原生轻 DOM，严禁嵌套任何 GlassButton / GlassCard */}
        <div className="dex-scroll flex min-h-0 max-h-[66vh] flex-col gap-3 overflow-y-auto pr-1">
          {loading ? (
            <div className="flex flex-col gap-2.5 rounded-2xl border border-neutral-200/90 bg-white/85 p-4 dark:border-white/12 dark:bg-white/[0.06]">
              <div className="h-4 w-2/3 animate-pulse rounded bg-black/10 dark:bg-white/10" />
              <div className="h-3.5 w-full animate-pulse rounded bg-black/5 dark:bg-white/5" />
              <div className="h-3.5 w-5/6 animate-pulse rounded bg-black/5 dark:bg-white/5" />
            </div>
          ) : error ? (
            <div className="flex flex-col items-start gap-3 rounded-2xl border border-rose-300/80 bg-rose-50/90 p-4 text-sm text-rose-900 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-100">
              <p>{error}</p>
              <button
                type="button"
                onClick={() => void fetchItems(true)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-rose-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:border-rose-500/40 dark:bg-white/10 dark:text-rose-100 dark:hover:bg-white/15"
              >
                <RefreshCw className="size-3.5" />
                重试读取
              </button>
            </div>
          ) : !entry ? (
            <div className="flex flex-col items-start gap-2 rounded-2xl border border-dashed border-neutral-300 bg-white/80 p-5 text-sm text-neutral-700 dark:border-white/15 dark:bg-white/[0.05] dark:text-slate-200">
              <p className="font-semibold">
                未在本地道具百科中匹配到“{itemQuery || '未知道具'}”。
              </p>
              <p className="text-xs text-neutral-500 dark:text-slate-400">
                可前往道具百科使用关键词或拼音检索全量 723 项道具与 1,329 条招式机。
              </p>
            </div>
          ) : (
            <>
              {/* 别名与关键对战指标条 */}
              {(entry.aliases?.length ||
                typeof entry.flingPower === 'number' ||
                (entry.usedByBossCount && entry.usedByBossCount > 0) ||
                resolvedWildHolders.length > 0) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {typeof entry.flingPower === 'number' && (
                    <span className="lg-num inline-flex items-center gap-1 rounded-full border border-orange-300/85 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-900 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-200">
                      <Flame className="size-3.5 text-orange-600 dark:text-orange-400" />
                      投掷威力 {entry.flingPower}
                    </span>
                  )}

                  {entry.usedByBossCount && entry.usedByBossCount > 0 ? (
                    <span className="lg-num inline-flex items-center gap-1 rounded-full border border-amber-300/85 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200">
                      <Trophy className="size-3.5 text-amber-600 dark:text-amber-400" />
                      Boss 战携带 {entry.usedByBossCount} 次
                    </span>
                  ) : null}

                  {resolvedWildHolders.length > 0 && (
                    <span className="lg-num inline-flex items-center gap-1 rounded-full border border-emerald-300/85 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200">
                      <Backpack className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                      野生携带 {resolvedWildHolders.length} 条记录
                    </span>
                  )}

                  {entry.aliases?.map((alias) => (
                    <span
                      key={alias}
                      className="inline-flex items-center gap-1 rounded-full border border-neutral-300/90 bg-neutral-100/90 px-2.5 py-1 text-[11px] font-medium text-neutral-700 dark:border-white/15 dark:bg-white/10 dark:text-slate-200"
                    >
                      <Tag className="size-3 text-neutral-500 dark:text-slate-400" />
                      别名：{alias}
                    </span>
                  ))}
                </div>
              )}

              {/* 官方道具效果描述 */}
              {entry.desc && (
                <section className="rounded-2xl border border-sky-200/90 bg-sky-50/85 p-3.5 text-sm leading-relaxed text-sky-950 dark:border-sky-500/30 dark:bg-sky-950/40 dark:text-sky-100">
                  <p className="font-medium">{entry.desc}</p>
                </section>
              )}

              {/* 对战 / 使用详述 */}
              {entry.battleEffect && (
                <section className="flex flex-col gap-1.5 rounded-2xl border border-neutral-200/90 bg-white/85 p-3.5 dark:border-white/12 dark:bg-white/[0.06]">
                  <h3 className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wide text-neutral-700 dark:text-slate-200">
                    <Swords className="size-3.5 text-rose-600 dark:text-rose-400" />
                    对战与实战机制
                  </h3>
                  <p className="text-[13px] leading-relaxed text-neutral-800 dark:text-slate-100">
                    {entry.battleEffect}
                  </p>
                </section>
              )}

              {/* 树果专属信息面板 */}
              {entry.berryInfo && (
                <section className="flex flex-col gap-3 rounded-2xl border border-emerald-200/90 bg-emerald-50/75 p-3.5 dark:border-emerald-500/30 dark:bg-emerald-950/35">
                  <h3 className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-900 dark:text-emerald-200">
                    <Leaf className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                    树果培育与对战参数
                  </h3>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="rounded-xl border border-emerald-200/80 bg-white/85 px-3 py-2 dark:border-emerald-500/25 dark:bg-white/[0.06]">
                      <p className="text-[10px] font-medium text-neutral-500 dark:text-slate-400">
                        口味
                      </p>
                      <p className="mt-0.5 text-xs font-bold text-neutral-900 dark:text-white">
                        {entry.berryInfo.flavors?.length
                          ? entry.berryInfo.flavors.map((f) => `${f}味`).join(' · ')
                          : '无特殊口味'}
                      </p>
                    </div>

                    <div className="rounded-xl border border-emerald-200/80 bg-white/85 px-3 py-2 dark:border-emerald-500/25 dark:bg-white/[0.06]">
                      <p className="inline-flex items-center gap-1 text-[10px] font-medium text-neutral-500 dark:text-slate-400">
                        <Clock className="size-3" />
                        成熟时长
                      </p>
                      <p className="lg-num mt-0.5 text-xs font-bold text-neutral-900 dark:text-white">
                        {typeof entry.berryInfo.growthHours === 'number'
                          ? `${entry.berryInfo.growthHours} 小时`
                          : '—'}
                      </p>
                    </div>

                    <div className="rounded-xl border border-emerald-200/80 bg-white/85 px-3 py-2 dark:border-emerald-500/25 dark:bg-white/[0.06]">
                      <p className="inline-flex items-center gap-1 text-[10px] font-medium text-neutral-500 dark:text-slate-400">
                        <Sprout className="size-3" />
                        最大产量
                      </p>
                      <p className="lg-num mt-0.5 text-xs font-bold text-neutral-900 dark:text-white">
                        {typeof entry.berryInfo.maxYield === 'number'
                          ? `${entry.berryInfo.maxYield} 颗`
                          : '—'}
                      </p>
                    </div>

                    <div className="rounded-xl border border-emerald-200/80 bg-white/85 px-3 py-2 dark:border-emerald-500/25 dark:bg-white/[0.06]">
                      <p className="inline-flex items-center gap-1 text-[10px] font-medium text-neutral-500 dark:text-slate-400">
                        <Sparkles className="size-3" />
                        自然之恩
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1">
                        {entry.berryInfo.naturalGiftType ? (
                          <TypeBadge type={entry.berryInfo.naturalGiftType} size="sm" />
                        ) : (
                          <span className="text-xs font-semibold text-neutral-500 dark:text-slate-400">
                            —
                          </span>
                        )}
                        {typeof entry.berryInfo.naturalGiftPower === 'number' && (
                          <span className="lg-num text-xs font-bold text-neutral-900 dark:text-white">
                            威 {entry.berryInfo.naturalGiftPower}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {entry.berryInfo.confusedNatures &&
                    entry.berryInfo.confusedNatures.length > 0 && (
                      <div className="flex flex-col gap-1.5 rounded-xl border border-amber-300/90 bg-amber-50/90 px-3 py-2.5 dark:border-amber-500/40 dark:bg-amber-950/45">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-200">
                          <AlertTriangle className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                          <span>半血混乱预警：以下原生性格食用后会陷入混乱</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {entry.berryInfo.confusedNatures.map((nature) => (
                            <span
                              key={nature}
                              className="rounded-full border border-amber-300 bg-white/90 px-2.5 py-0.5 text-xs font-semibold text-amber-900 dark:border-amber-500/40 dark:bg-white/10 dark:text-amber-100"
                            >
                              {nature}
                            </span>
                          ))}
                        </div>
                        <p className="text-[11px] leading-relaxed text-amber-900/85 dark:text-amber-200/85">
                          注意：使用薄荷仅修改能力修正，不改变树果口味判定，仍以宝可梦原始性格为准。
                        </p>
                      </div>
                    )}
                </section>
              )}

              {/* 野生携带宝可梦反查列表 */}
              {resolvedWildHolders.length > 0 && (
                <section className="flex flex-col gap-2.5 rounded-2xl border border-neutral-200/90 bg-white/85 p-3.5 dark:border-white/12 dark:bg-white/[0.06]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="inline-flex items-center gap-1.5 text-xs font-bold text-neutral-700 dark:text-slate-200">
                      <Backpack className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                      野生携带宝可梦反查（{resolvedWildHolders.length}）
                    </h3>

                    {resolvedWildHolders.length > 8 && (
                      <div className="relative flex items-center">
                        <Search className="pointer-events-none absolute left-2.5 size-3.5 text-neutral-400 dark:text-slate-400" />
                        <input
                          type="search"
                          value={holderFilter}
                          onChange={(e) => {
                            setHolderFilter(e.target.value)
                            setShowAllHolders(false)
                          }}
                          placeholder="快筛宝可梦 / 版本 / 概率"
                          aria-label="筛选野生携带宝可梦"
                          className="h-7 w-44 rounded-full border border-neutral-300 bg-neutral-100 pr-7 pl-7 text-[11px] text-neutral-900 outline-none placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:border-white/15 dark:bg-white/10 dark:text-white dark:placeholder:text-slate-400"
                        />
                        {holderFilter && (
                          <button
                            type="button"
                            onClick={() => setHolderFilter('')}
                            aria-label="清空野生携带筛选"
                            className="absolute right-2 flex size-4 cursor-pointer items-center justify-center rounded-full text-neutral-500 hover:text-neutral-800 dark:text-slate-300 dark:hover:text-white"
                          >
                            <X className="size-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {visibleWildHolders.length === 0 ? (
                    <p className="text-xs text-neutral-500 dark:text-slate-400">
                      未找到匹配的野生携带记录。
                    </p>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {visibleWildHolders.map((holder, idx) => (
                          <button
                            key={`${holder.paddedId}-${holder.formKey ?? 'default'}-${holder.versions}-${holder.chance}-${idx}`}
                            type="button"
                            onClick={() => handleNavigatePokemon(holder)}
                            className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-neutral-200/90 bg-neutral-50/90 p-2 text-left transition-colors hover:border-sky-400 hover:bg-sky-50/60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#3291FF] dark:border-white/10 dark:bg-white/[0.04] dark:hover:border-sky-400/60 dark:hover:bg-white/[0.08]"
                          >
                            <MediaImage
                              id={holder.mediaId}
                              fallbackId={holder.pokemonId}
                              variant="artwork"
                              alt={holder.formName ? `${holder.nameZh}（${holder.formName}）` : holder.nameZh}
                              className="size-10 shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-1.5">
                                <div className="flex min-w-0 items-center gap-1">
                                  <span className="lg-num shrink-0 font-mono text-[10px] text-neutral-500 dark:text-slate-400">
                                    #{holder.paddedId}
                                  </span>
                                  <span className="truncate text-xs font-bold text-neutral-900 dark:text-white">
                                    {holder.nameZh}
                                  </span>
                                </div>
                                <span className="lg-num shrink-0 rounded-full border border-emerald-300/80 bg-emerald-50 px-1.5 py-0 text-[10px] font-bold text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/20 dark:text-emerald-200">
                                  {holder.chance}
                                </span>
                              </div>
                              {holder.formName && (
                                <p className="truncate text-[10px] font-medium text-sky-700 dark:text-sky-300">
                                  {holder.formName}
                                </p>
                              )}
                              <p className="mt-0.5 truncate text-[10px] text-neutral-500 dark:text-slate-400">
                                {holder.versions}
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>

                      {filteredWildHolders.length > visibleWildHolders.length && (
                        <button
                          type="button"
                          onClick={() => setShowAllHolders(true)}
                          className="cursor-pointer self-center rounded-full border border-neutral-300 bg-neutral-100 px-3 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-200 dark:border-white/15 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15"
                        >
                          展开全部（剩余 {filteredWildHolders.length - visibleWildHolders.length} 条）
                        </button>
                      )}
                    </>
                  )}
                </section>
              )}

              {/* 数据溯源 */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-neutral-500 dark:text-slate-400">
                <span>
                  数据源自本地神奇宝贝百科离线归档（{dataset?.archiveDate ?? '2026-09-27'}）
                </span>
                <span className="font-mono text-[10px] opacity-80">{entry.id}</span>
              </div>
            </>
          )}
        </div>

        <GlassDialogFooter>
          <GlassDialogClose>关闭</GlassDialogClose>
          {entry && !isOnItemsPage && (
            <GlassDialogClose variant="solid" onClick={handleOpenInItemsPage}>
              <ExternalLink className="size-4" />
              在道具百科查看
            </GlassDialogClose>
          )}
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}

export function ItemDialogProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [itemQuery, setItemQuery] = useState<string | null>(null)

  const openItem = useCallback((nameOrId: string) => {
    const clean = (nameOrId ?? '').trim()
    if (!clean) return
    dispatchItemDialogActive()
    setItemQuery(clean)
    setOpen(true)
  }, [])

  const closeItem = useCallback(() => {
    setOpen(false)
  }, [])

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    setOpen(nextOpen)
  }, [])

  // 监听来自特性/招式/性格弹窗的互斥信号，自动关闭道具弹窗
  useEffect(() => {
    const onActiveChanged = (e: Event) => {
      const custom = e as CustomEvent<{ kind?: string }>
      if (custom.detail?.kind && custom.detail.kind !== 'item') {
        setOpen(false)
      }
    }
    window.addEventListener(ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT, onActiveChanged)
    return () => {
      window.removeEventListener(ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT, onActiveChanged)
    }
  }, [])

  const contextValue = useMemo<InternalItemDialogContextValue>(
    () => ({
      openItem,
      closeItem,
      isProvided: true,
    }),
    [openItem, closeItem],
  )

  return (
    <ItemDialogContext.Provider value={contextValue}>
      {children}
      <ItemDetailDialog
        open={open}
        itemQuery={itemQuery}
        onOpenChange={handleOpenChange}
      />
    </ItemDialogContext.Provider>
  )
}
