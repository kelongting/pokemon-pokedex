import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  Backpack,
  Clock,
  Coins,
  ExternalLink,
  Flame,
  GitBranch,
  Info,
  Leaf,
  RefreshCw,
  Sparkles,
  Sprout,
  Swords,
  Tag,
  Trophy,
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
import {
  ItemAcquisitionPanel,
  type AcquisitionLoadStatus,
} from '@/components/items/ItemAcquisitionPanel'
import { TypeBadge } from '@/components/TypeBadge'
import { useTheme } from '@/hooks/useTheme'
import { loadPokedexIndex } from '@/lib/dataLoader'
import {
  clearEncyclopediaHistory,
  ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT,
  getEncyclopediaHistorySnapshot,
  goBackEncyclopedia,
  notifyEncyclopediaOpen,
  OPEN_ITEM_DIALOG_EVENT,
  subscribeEncyclopediaHistory,
  type EncyclopediaHistoryItem,
  type OpenItemEventDetail,
} from '@/lib/encyclopediaBridge'
import {
  formatPrice,
  getAcquisitionDerivedIndex,
  getCachedItemAcquisitions,
  loadItemAcquisitions,
  type ItemAcquisitionsDataset,
} from '@/lib/itemAcquisitions'
import {
  getCachedItemsDataset,
  getItemEffectHeading,
  ITEM_CATEGORY_LABELS,
  ITEM_CATEGORY_VISUALS,
  loadItemsDataset,
  lookupItem,
  type ItemEntry,
  type ItemsDataset,
} from '@/lib/itemsLoader'
import { buildFormDetailUrl } from '@/lib/pokemonSearch'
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

const EMPTY_HISTORY: EncyclopediaHistoryItem[] = []

export function ItemDetailDialog({
  open,
  itemQuery,
  onOpenChange,
}: ItemDetailDialogProps) {
  const { isDark, dialogOptics } = useTheme()
  const navigate = useNavigate()
  const location = useLocation()
  const history = useSyncExternalStore(
    subscribeEncyclopediaHistory,
    getEncyclopediaHistorySnapshot,
    () => EMPTY_HISTORY,
  )
  const prevHistory = history.length > 0 ? history[history.length - 1] : null

  const [dataset, setDataset] = useState<ItemsDataset | null>(() => getCachedItemsDataset())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [acquisitions, setAcquisitions] = useState<ItemAcquisitionsDataset | null>(() =>
    getCachedItemAcquisitions(),
  )
  const [acqStatus, setAcqStatus] = useState<AcquisitionLoadStatus>(() =>
    getCachedItemAcquisitions() ? 'ready' : 'idle',
  )
  const [pokedexIndex, setPokedexIndex] = useState<PokemonIndexItem[] | null>(null)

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

  const fetchAcquisitions = useCallback(async (force = false) => {
    setAcqStatus('loading')
    try {
      const loaded = await loadItemAcquisitions(force)
      setAcquisitions(loaded)
      setAcqStatus('ready')
    } catch {
      setAcqStatus('error')
    }
  }, [])

  // 打开弹窗时并行懒加载道具全集、获取途径与图鉴索引
  useEffect(() => {
    if (!open) return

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

    const cachedAcq = getCachedItemAcquisitions()
    if (cachedAcq) {
      setAcquisitions(cachedAcq)
      setAcqStatus('ready')
    } else {
      setAcqStatus('loading')
      void loadItemAcquisitions(false)
        .then((loaded) => {
          if (!cancelled) {
            setAcquisitions(loaded)
            setAcqStatus('ready')
          }
        })
        .catch(() => {
          if (!cancelled) setAcqStatus('error')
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

  const treasureSellInfo = useMemo(() => {
    if (!entry || entry.category !== 'treasure' || !acquisitions) return null
    const derived = getAcquisitionDerivedIndex(acquisitions)
    return derived.latestSellByItem.get(entry.id) ?? null
  }, [entry, acquisitions])

  const wildCount = useMemo(() => {
    if (!entry) return 0
    const acqWild = acquisitions?.items[entry.id]?.wildHolders?.length
    return typeof acqWild === 'number' ? acqWild : (entry.wildHolders?.length ?? 0)
  }, [entry, acquisitions])

  const handleNavigatePokemon = (holder: { pokemonId: number; formKey?: string }) => {
    const sp = speciesById.get(holder.pokemonId)
    const paddedId = sp?.paddedId ?? String(holder.pokemonId).padStart(4, '0')
    onOpenChange(false)
    navigate(buildFormDetailUrl(paddedId, holder.formKey))
  }

  const handleShopClick = (shopKey: string) => {
    onOpenChange(false)
    navigate(`/items?tab=items&q=${encodeURIComponent(shopKey)}`)
  }

  const handleOpenInItemsPage = () => {
    if (!entry) return
    onOpenChange(false)
    navigate(`/items?tab=items&q=${encodeURIComponent(entry.nameZh)}`)
  }

  const handleOpenInEvolutions = () => {
    if (!entry) return
    onOpenChange(false)
    navigate(`/evolutions?scope=all&q=${encodeURIComponent(entry.nameZh)}`)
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
        className={`w-[min(46rem,calc(100%-1.5rem))] ${isDark ? 'text-white' : 'text-neutral-900'}`}
      >
        {prevHistory && (
          <div className="-mb-2 flex items-center">
            <button
              type="button"
              onClick={() => goBackEncyclopedia()}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-neutral-300/90 bg-white/80 px-2.5 py-0.5 text-xs font-medium text-neutral-700 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:border-white/15 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15"
            >
              <ArrowLeft className="size-3.5" />
              <span>返回：{prevHistory.name}</span>
            </button>
          </div>
        )}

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
        <div className="dex-scroll flex min-h-0 max-h-[68vh] flex-col gap-3 overflow-y-auto pr-1">
          {loading ? (
            <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] p-4">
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
                可前往道具百科使用关键词或拼音检索全量 {(dataset?.itemCount ?? 771).toLocaleString('en-US')} 项道具与 1,329 条招式机。
              </p>
            </div>
          ) : (
            <>
              {/* 官方道具效果描述 */}
              {entry.desc && (
                <section className="rounded-2xl border border-sky-200/90 bg-sky-50/85 p-3.5 text-sm leading-relaxed text-sky-950 dark:border-sky-500/30 dark:bg-sky-950/40 dark:text-sky-100">
                  <p className="font-medium">{entry.desc}</p>
                </section>
              )}

              {/* 别名与关键对战指标条 */}
              {(entry.aliases?.length ||
                typeof entry.flingPower === 'number' ||
                (entry.usedByBossCount && entry.usedByBossCount > 0) ||
                wildCount > 0 ||
                treasureSellInfo) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {treasureSellInfo && (
                    <span className="lg-num inline-flex items-center gap-1 rounded-full border border-amber-300/90 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-900 dark:border-amber-500/45 dark:bg-amber-500/18 dark:text-amber-200">
                      <Coins className="size-3.5 text-amber-600 dark:text-amber-400" />
                      常规售价 {formatPrice(treasureSellInfo.price, treasureSellInfo.currency)}
                    </span>
                  )}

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

                  {wildCount > 0 && (
                    <span className="lg-num inline-flex items-center gap-1 rounded-full border border-emerald-300/85 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200">
                      <Backpack className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                      野生携带 {wildCount} 条记录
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

              {/* 对战 / 进化 / 使用详述（置顶于获取途径之前，按品类动态命名标题） */}
              {entry.battleEffect && (
                <section className="flex flex-col gap-1.5 rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] p-3.5">
                  <h3 className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wide text-neutral-700 dark:text-slate-200">
                    {entry.category === 'battle' || entry.category === 'berry' ? (
                      <Swords className="size-3.5 text-rose-600 dark:text-rose-400" />
                    ) : entry.category === 'evolution' ? (
                      <Sparkles className="size-3.5 text-violet-600 dark:text-violet-400" />
                    ) : (
                      <Info className="size-3.5 text-sky-600 dark:text-sky-400" />
                    )}
                    {getItemEffectHeading(entry.category)}
                  </h3>
                  <p className="text-[13px] leading-relaxed text-neutral-800 dark:text-slate-100">
                    {entry.battleEffect}
                  </p>
                </section>
              )}

              {/* 核心舞台：获取途径面板（已整合野生携带与核准地点芯片） */}
              <ItemAcquisitionPanel
                mode="full"
                item={entry}
                acquisitions={acquisitions}
                acqStatus={acqStatus}
                onRetryLoad={() => void fetchAcquisitions(true)}
                pokedexById={speciesById}
                onNavigatePokemon={handleNavigatePokemon}
                onShopClick={handleShopClick}
                pushFrom={{
                  kind: 'item',
                  name: entry.nameZh,
                  itemQuery: entry.id,
                }}
              />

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

              {/* 进化道具专属快捷跳转 */}
              {entry.category === 'evolution' && (
                <button
                  type="button"
                  onClick={handleOpenInEvolutions}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-2xl border border-violet-300/75 bg-violet-50/75 px-3.5 py-2.5 text-xs font-semibold text-violet-900 transition-colors hover:bg-violet-100/80 dark:border-violet-500/35 dark:bg-violet-950/35 dark:text-violet-200 dark:hover:bg-violet-950/55"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <GitBranch className="size-3.5" />
                    <span>查看「{entry.nameZh}」关联进化路线</span>
                  </span>
                  <ExternalLink className="size-3.5 shrink-0 opacity-75" />
                </button>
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

  const openItemInternal = useCallback(
    (nameOrId: string, opts?: { fromHistory?: boolean; preserveHistory?: boolean }) => {
      const clean = (nameOrId ?? '').trim()
      if (!clean) return
      if (!opts?.fromHistory && !opts?.preserveHistory) {
        clearEncyclopediaHistory()
      }
      notifyEncyclopediaOpen('item')
      setItemQuery(clean)
      setOpen(true)
    },
    [],
  )

  const openItem = useCallback(
    (nameOrId: string) => {
      openItemInternal(nameOrId)
    },
    [openItemInternal],
  )

  const closeItem = useCallback(() => {
    setOpen(false)
  }, [])

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    setOpen(nextOpen)
  }, [])

  // 监听来自特性/招式/性格/地点弹窗的互斥信号及跨弹窗打开信号
  useEffect(() => {
    const onActiveChanged = (e: Event) => {
      const custom = e as CustomEvent<{ kind?: string }>
      if (custom.detail?.kind && custom.detail.kind !== 'item') {
        setOpen(false)
      }
    }
    const onOpenItem = (e: Event) => {
      const detail = (e as CustomEvent<OpenItemEventDetail>).detail
      if (!detail?.nameOrId) return
      openItemInternal(detail.nameOrId, {
        fromHistory: detail.fromHistory,
        preserveHistory: detail.preserveHistory,
      })
    }
    window.addEventListener(ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT, onActiveChanged)
    window.addEventListener(OPEN_ITEM_DIALOG_EVENT, onOpenItem)
    return () => {
      window.removeEventListener(ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT, onActiveChanged)
      window.removeEventListener(OPEN_ITEM_DIALOG_EVENT, onOpenItem)
    }
  }, [openItemInternal])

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
