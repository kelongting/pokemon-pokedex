import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeftRight,
  Backpack,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Coins,
  Copy,
  Gift,
  HelpCircle,
  Info,
  Package,
  RefreshCw,
  Repeat2,
  Search,
  ShoppingBag,
  Sparkles,
  Store,
  X,
} from 'lucide-react'
import { toast } from '@/components/liquid-glass/glass-toast'
import { GameVersionPillSelect } from '@/components/GameVersionPillSelect'
import { LocationRichText } from '@/components/maps/LocationRichText'
import { MediaImage } from '@/components/MediaImage'
import { getGameVersionById, type GameVersionInfo } from '@/data/gameVersions'
import { copyTextSafely } from '@/lib/androidNative'
import type { EncyclopediaHistoryItem } from '@/lib/encyclopediaBridge'
import { useGameContext } from '@/lib/gameContext'
import {
  ACQ_BUCKET_LABELS,
  ACQ_MASK,
  ACQ_METHOD_LABELS,
  buildVersionPairComparison,
  formatAcquisitionCopyLine,
  formatPrice,
  getAcquisitionDerivedIndex,
  METHOD_TO_BUCKET,
  resolveItemVersionStatus,
  type AcquisitionBucket,
  type ItemAcquisitionEntry,
  type ItemAcquisitionsDataset,
  type ItemPickupAbilityEntry,
  type NormalizedWildHolder,
} from '@/lib/itemAcquisitions'
import {
  decodePooledSpans,
  resolveLocationSpans,
} from '@/lib/locationResolver'
import { getCachedLocationsIndex } from '@/lib/locationsLoader'
import type { ItemEntry } from '@/lib/itemsLoader'
import { getGenLabel } from '@/lib/typeColors'
import type { LocationSourceContext } from '@/types/location'
import type { PokemonIndexItem } from '@/types/pokemon'

export type AcquisitionLoadStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface ItemAcquisitionPanelProps {
  mode: 'full' | 'compact'
  item: ItemEntry
  acquisitions: ItemAcquisitionsDataset | null
  acqStatus: AcquisitionLoadStatus
  onRetryLoad?: () => void
  pokedexById?: ReadonlyMap<number, PokemonIndexItem>
  onNavigatePokemon?: (holder: { pokemonId: number; formKey?: string }) => void
  onShopClick?: (shopKey: string) => void
  onOpenFullDialog?: () => void
  pushFrom?: EncyclopediaHistoryItem
}

const BUCKET_ORDER: readonly AcquisitionBucket[] = [
  'shop',
  'pickup',
  'repeatable',
  'wild',
  'other',
]

const BUCKET_COLLAPSE_LIMIT = 4
const SEARCH_SHOW_THRESHOLD = 8

type ViewMode = 'focused' | 'compare' | 'all'

function formatVersionsShort(
  vg: string,
  expandedGroups: Map<string, readonly string[]>,
): string {
  const vers = expandedGroups.get(vg)
  if (!vers || vers.length === 0) return vg
  return vers
    .map((id) => getGameVersionById(id)?.shortName ?? id)
    .join(' / ')
}

function getBucketIcon(bucket: AcquisitionBucket) {
  switch (bucket) {
    case 'shop':
      return <ShoppingBag className="size-3.5 text-emerald-600 dark:text-emerald-400" />
    case 'pickup':
      return <Gift className="size-3.5 text-sky-600 dark:text-sky-400" />
    case 'repeatable':
      return <Repeat2 className="size-3.5 text-teal-600 dark:text-teal-400" />
    case 'wild':
      return <Backpack className="size-3.5 text-emerald-600 dark:text-emerald-400" />
    case 'other':
      return <Info className="size-3.5 text-neutral-500 dark:text-slate-400" />
  }
}

function getStatusBarStyle(
  status: 'buyable' | 'limited' | 'dlc_only' | 'counterpart_only' | 'unavailable',
): string {
  switch (status) {
    case 'buyable':
      return 'border-emerald-300/85 bg-emerald-50/85 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/12 dark:text-emerald-200'
    case 'limited':
      return 'border-amber-300/90 bg-amber-50/85 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/12 dark:text-amber-200'
    case 'dlc_only':
      return 'border-violet-300/90 bg-violet-50/85 text-violet-900 dark:border-violet-500/45 dark:bg-violet-500/12 dark:text-violet-200'
    case 'counterpart_only':
      return 'border-orange-300/90 bg-orange-50/85 text-orange-900 dark:border-orange-500/45 dark:bg-orange-500/12 dark:text-orange-200'
    case 'unavailable':
      return 'border-dashed border-neutral-300/90 bg-neutral-100/75 text-neutral-700 dark:border-white/15 dark:bg-white/[0.04] dark:text-slate-300'
  }
}

function getStatusIcon(
  status: 'buyable' | 'limited' | 'dlc_only' | 'counterpart_only' | 'unavailable',
) {
  switch (status) {
    case 'buyable':
      return <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
    case 'limited':
      return <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
    case 'dlc_only':
      return <Package className="size-4 shrink-0 text-violet-600 dark:text-violet-400" />
    case 'counterpart_only':
      return <ArrowLeftRight className="size-4 shrink-0 text-orange-600 dark:text-orange-400" />
    case 'unavailable':
      return <HelpCircle className="size-4 shrink-0 text-neutral-500 dark:text-slate-400" />
  }
}

/**
 * 道具获取途径共享轻量面板（100% 原生轻 DOM + 语义化皮肤 Token，零 WebGL2 玻璃嵌套）。
 * 支持 full（ItemDetailDialog）与 compact（ItemListPreview 吸顶卡/窄屏抽屉）双模式。
 */
export function ItemAcquisitionPanel({
  mode,
  item,
  acquisitions,
  acqStatus,
  onRetryLoad,
  pokedexById,
  onNavigatePokemon,
  onShopClick,
  onOpenFullDialog,
  pushFrom,
}: ItemAcquisitionPanelProps) {
  const { versionInfo: currentGameVersion } = useGameContext()
  const wildSectionRef = useRef<HTMLDivElement | null>(null)

  const [viewMode, setViewMode] = useState<ViewMode>('focused')
  const [previewGen, setPreviewGen] = useState<number | null>(null)
  const [previewVersionId, setPreviewVersionId] = useState<string | null>(null)
  const [locQuery, setLocQuery] = useState('')
  const [expandedBuckets, setExpandedBuckets] = useState<Record<string, boolean>>({})
  const [showAllGenWild, setShowAllGenWild] = useState(false)
  const [showSharedPair, setShowSharedPair] = useState(false)
  const [expandedAllGens, setExpandedAllGens] = useState<Record<number, boolean>>({})
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  // 切换道具或全局游玩版本时，重置所有临时本地视角与展开状态，避免状态残留
  useEffect(() => {
    setViewMode('focused')
    setPreviewGen(null)
    setPreviewVersionId(null)
    setLocQuery('')
    setExpandedBuckets({})
    setShowAllGenWild(false)
    setShowSharedPair(false)
    setExpandedAllGens({})
    setCopiedKey(null)
  }, [item.id, currentGameVersion?.id])

  const derived = useMemo(
    () => (acquisitions ? getAcquisitionDerivedIndex(acquisitions) : null),
    [acquisitions],
  )
  const record = acquisitions?.items[item.id]
  const availableGens = useMemo(
    () => (derived ? (derived.availableGensByItem.get(item.id) ?? []) : []),
    [derived, item.id],
  )

  // 解析当前聚焦的目标版本或世代（绝不修改全局 useGameContext）
  const activeVersion: GameVersionInfo | null = useMemo(() => {
    if (previewVersionId) {
      return getGameVersionById(previewVersionId) ?? null
    }
    if (previewGen !== null) {
      return null
    }
    return currentGameVersion ?? null
  }, [previewVersionId, previewGen, currentGameVersion])

  const activeGen: number | null = useMemo(() => {
    if (previewGen !== null) return previewGen
    if (activeVersion) return activeVersion.gen
    return availableGens[0] ?? item.gen ?? null
  }, [previewGen, activeVersion, availableGens, item.gen])

  const isTempPreview = useMemo(() => {
    if (!currentGameVersion) return false
    if (viewMode !== 'focused') return false
    if (previewVersionId && previewVersionId !== currentGameVersion.id) return true
    if (previewGen !== null && previewGen !== currentGameVersion.gen) return true
    return false
  }, [currentGameVersion, viewMode, previewVersionId, previewGen])

  const handleCopy = (key: string, text: string) => {
    void copyTextSafely(text, item.nameZh).then((copied) => {
      if (copied) {
        setCopiedKey(key)
        toast.success('已复制获取途径', { description: text })
        window.setTimeout(() => {
          setCopiedKey((prev) => (prev === key ? null : prev))
        }, 1500)
      } else {
        toast.error('复制失败，请手动选中文本')
      }
    })
  }

  const handleBackToCurrent = () => {
    setViewMode('focused')
    setPreviewGen(null)
    setPreviewVersionId(null)
    setShowAllGenWild(false)
  }

  // 加载态（稳高轻量骨架屏，防止跳动）
  if ((acqStatus === 'loading' || acqStatus === 'idle') && !acquisitions) {
    return (
      <section
        aria-label="获取途径加载中"
        className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 p-3"
      >
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--dex-text-muted)]">
          <Package className="size-3.5 animate-pulse opacity-70" />
          <span>正在加载获取途径数据…</span>
        </div>
        <div className="h-8 animate-pulse rounded-xl bg-black/[0.06] dark:bg-white/[0.06]" />
        <div className="h-10 animate-pulse rounded-xl bg-black/[0.05] dark:bg-white/[0.05]" />
      </section>
    )
  }

  // 错误态（局部可重试，不阻断基础信息）
  if (acqStatus === 'error' && !acquisitions) {
    return (
      <section className="flex items-center justify-between gap-2 rounded-2xl border border-rose-300/70 bg-rose-50/70 px-3 py-2.5 text-xs text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/35 dark:text-rose-200">
        <span>获取途径数据加载失败，暂不可查看商店与地点。</span>
        {onRetryLoad && (
          <button
            type="button"
            onClick={onRetryLoad}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-rose-300 bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-white dark:border-rose-500/50 dark:bg-white/10 dark:text-rose-100"
          >
            <RefreshCw className="size-3" />
            重试
          </button>
        )}
      </section>
    )
  }

  if (!acquisitions || !derived) {
    return null
  }

  const resolvedStatus = activeVersion
    ? resolveItemVersionStatus(item, record, activeVersion, derived)
    : null

  const counterpartVersion = activeVersion?.counterpartVersionId
    ? (getGameVersionById(activeVersion.counterpartVersionId) ?? null)
    : null

  // 售出价（珍宝类突出显示）
  const sellInfo =
    resolvedStatus?.summary?.bestSellPrice ?? derived.latestSellByItem.get(item.id) ?? null
  const isTreasure = item.category === 'treasure'

  // ---------- COMPACT 模式（右侧吸顶预览卡 / 窄屏行内抽屉） ----------
  if (mode === 'compact') {
    const versionLabel = activeVersion
      ? `《${activeVersion.shortName}》`
      : activeGen !== null
        ? getGenLabel(activeGen)
        : '全世代'

    let previewLines: string[] = []
    if (resolvedStatus?.summary?.topPreviewLines.length) {
      previewLines = resolvedStatus.summary.topPreviewLines
    } else if (record?.entries?.length) {
      const genEntries = activeGen
        ? record.entries.filter((e) => e.gen === activeGen)
        : record.entries
      const pool = genEntries.length > 0 ? genEntries : record.entries
      previewLines = Array.from(
        new Set(
          pool.slice(0, 6).map((e) => {
            const p =
              typeof e.price === 'number' && e.currency
                ? ` ${formatPrice(e.price, e.currency)}`
                : ''
            const d = e.dlcName ? `[${e.dlcName}] ` : ''
            return `${d}${e.shopKey && e.location.length > 16 ? e.shopKey : e.location}${p}`
          }),
        ),
      ).slice(0, 3)
    } else if (record?.fallbackNote) {
      previewLines = [record.fallbackNote.slice(0, 48)]
    }

    return (
      <section
        className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 p-3"
        style={
          activeVersion
            ? { borderLeftWidth: '3px', borderLeftColor: activeVersion.accentColor }
            : undefined
        }
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-bold text-[var(--dex-text)]">
            <Store className="size-3.5 shrink-0 text-[var(--dex-accent)]" />
            <span className="truncate">{versionLabel} 获取速览</span>
          </div>
          {isTreasure && sellInfo && (
            <span className="lg-num shrink-0 rounded-full border border-amber-300/80 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200">
              常售 {formatPrice(sellInfo.price, sellInfo.currency)}
            </span>
          )}
        </div>

        {resolvedStatus ? (
          <div
            className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold ${getStatusBarStyle(resolvedStatus.status)}`}
          >
            {getStatusIcon(resolvedStatus.status)}
            <span className="min-w-0 truncate">{resolvedStatus.headline}</span>
          </div>
        ) : (
          record?.status === 'unobtainable' && (
            <div
              className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium ${getStatusBarStyle('unavailable')}`}
            >
              {getStatusIcon('unavailable')}
              <span>本地归档暂未收录常规获取途径</span>
            </div>
          )
        )}

        {previewLines.length > 0 && (
          <ul className="flex flex-col gap-1">
            {previewLines.slice(0, 3).map((line, i) => (
              <li
                key={`${line}-${i}`}
                className="flex items-center gap-1.5 text-[11.5px] leading-snug text-[var(--dex-text)]"
              >
                <span className="size-1 shrink-0 rounded-full bg-[var(--dex-text-muted)]/60" />
                <span className="truncate">{line}</span>
              </li>
            ))}
          </ul>
        )}

        {onOpenFullDialog && (
          <button
            type="button"
            onClick={onOpenFullDialog}
            className="mt-0.5 inline-flex cursor-pointer items-center justify-center gap-1 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--dex-accent)] transition-colors hover:border-[var(--dex-accent)]/60"
          >
            <span>
              查看全世代与双版对比
              {availableGens.length > 1 ? `（${availableGens.length} 代）` : ''}
            </span>
            <ChevronRight className="size-3.5" />
          </button>
        )}
      </section>
    )
  }

  // ---------- FULL 模式（ItemDetailDialog 核心主舞台） ----------
  const hasMultipleGens = availableGens.length > 1
  const normalizedQuery = locQuery.trim().toLowerCase()

  const matchesLoc = (text: string): boolean => {
    if (!normalizedQuery) return true
    return text.toLowerCase().includes(normalizedQuery)
  }

  // 当前聚焦视图的 entries / pickupAbility / wildHolders
  const focusedEntries: ItemAcquisitionEntry[] = (() => {
    if (!record?.entries) return []
    const filtered = record.entries.filter((e) => {
      if (activeVersion) {
        return derived.expandedGroups.get(e.vg)?.includes(activeVersion.id) ?? false
      }
      if (activeGen !== null) {
        return e.gen === activeGen
      }
      return true
    })
    return filtered.filter((e) =>
      matchesLoc(`${e.location} ${e.shopKey ?? ''} ${e.condition ?? ''} ${e.dlcName ?? ''} ${e.rawText ?? ''}`),
    )
  })()

  const focusedPickup: ItemPickupAbilityEntry[] = (() => {
    if (!record?.pickupAbility) return []
    if (normalizedQuery && !'拾荒 捡拾 特性'.includes(normalizedQuery)) return []
    return record.pickupAbility.filter((p) => {
      if (activeVersion) {
        return derived.expandedGroups.get(p.vg)?.includes(activeVersion.id) ?? false
      }
      if (activeGen !== null) {
        return p.gen === activeGen
      }
      return true
    })
  })()

  const allNormalizedWild: NormalizedWildHolder[] = record?.wildHolders ?? []
  const versionWild: NormalizedWildHolder[] = allNormalizedWild.filter((w) => {
    if (activeVersion) {
      return derived.expandedGroups.get(w.vg)?.includes(activeVersion.id) ?? false
    }
    if (activeGen !== null) {
      const vers = derived.expandedGroups.get(w.vg) ?? []
      return vers.some((vid) => getGameVersionById(vid)?.gen === activeGen)
    }
    return true
  })

  const wildDisplayList = (showAllGenWild ? allNormalizedWild : versionWild).filter((w) => {
    if (!normalizedQuery) return true
    const sp = pokedexById?.get(w.pokemonId)
    const verTxt = formatVersionsShort(w.vg, derived.expandedGroups)
    return matchesLoc(`${sp?.nameZh ?? ''} #${w.pokemonId} ${verTxt} ${w.chance} ${w.dlcName ?? ''}`)
  })

  // 如果聚焦版本没有任何野生携带记录，仍提示用户可查看其他世代携带记录
  const otherWildCount = Math.max(0, allNormalizedWild.length - versionWild.length)

  // 回退使用 items.json 旧 wildHolders（仅当 item-acquisitions 未提供任何 wildHolders 时）
  const hasAnyWildInAcq = allNormalizedWild.length > 0
  const fallbackLegacyWild = !hasAnyWildInAcq && (item.wildHolders?.length ?? 0) > 0

  const totalCurrentItems =
    focusedEntries.length + focusedPickup.length + wildDisplayList.length
  const showSearchInput =
    viewMode === 'all' ||
    (record?.entries?.length ?? 0) + allNormalizedWild.length >= SEARCH_SHOW_THRESHOLD

  // 分区归桶
  const entriesByBucket: Record<AcquisitionBucket, ItemAcquisitionEntry[]> = {
    shop: [],
    pickup: [],
    repeatable: [],
    wild: [],
    other: [],
  }
  for (const e of focusedEntries) {
    entriesByBucket[METHOD_TO_BUCKET[e.method]].push(e)
  }

  // 顶部速览胶囊（严格限制 <= 4 枚高价值胶囊）
  const summaryPills: Array<{
    key: string
    label: string
    className: string
    onClick?: () => void
  }> = []

  const curSummary = resolvedStatus?.summary
  if (isTreasure && sellInfo) {
    summaryPills.push({
      key: 'sell',
      label: `常售 ${formatPrice(sellInfo.price, sellInfo.currency)}`,
      className:
        'border-amber-300/90 bg-amber-50 text-amber-900 dark:border-amber-500/45 dark:bg-amber-500/18 dark:text-amber-200',
    })
  }
  const bestBuy = curSummary?.bestBuyPrice ?? (!activeVersion ? derived.latestPriceByItem.get(item.id) : undefined)
  if (bestBuy) {
    summaryPills.push({
      key: 'buy',
      label: `可购 ${formatPrice(bestBuy.price, bestBuy.currency)}`,
      className:
        'border-emerald-300/85 bg-emerald-50 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/18 dark:text-emerald-200',
    })
  }
  if (curSummary) {
    if ((curSummary.methodMask & ACQ_MASK.HAS_BASE_BUYABLE) !== 0) {
      summaryPills.push({
        key: 'rep',
        label: '可重复获取',
        className:
          'border-sky-300/85 bg-sky-50 text-sky-900 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200',
      })
    } else if ((curSummary.methodMask & ACQ_MASK.HAS_BASE_LIMITED) !== 0) {
      summaryPills.push({
        key: 'lim',
        label: '仅一次性限量',
        className:
          'border-amber-300/85 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200',
      })
    }
    if (curSummary.wildHolderCount > 0 && summaryPills.length < 4) {
      summaryPills.push({
        key: 'wild',
        label: `野生可刷（最高 ${curSummary.maxWildChancePct}%）`,
        className:
          'cursor-pointer border-teal-300/85 bg-teal-50 text-teal-900 hover:border-teal-500 dark:border-teal-500/40 dark:bg-teal-500/15 dark:text-teal-200',
        onClick: () => wildSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }),
      })
    }
    if ((curSummary.methodMask & ACQ_MASK.DLC) !== 0 && summaryPills.length < 4) {
      summaryPills.push({
        key: 'dlc',
        label: curSummary.dlcNames.length > 0 ? `含 ${curSummary.dlcNames[0]}` : '含 DLC',
        className:
          'border-violet-300/85 bg-violet-50 text-violet-900 dark:border-violet-500/40 dark:bg-violet-500/15 dark:text-violet-200',
      })
    } else if ((curSummary.methodMask & ACQ_MASK.POSTGAME) !== 0 && summaryPills.length < 4) {
      summaryPills.push({
        key: 'post',
        label: '需通关后',
        className:
          'border-indigo-300/85 bg-indigo-50 text-indigo-900 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-200',
      })
    }
  } else if (allNormalizedWild.length > 0 && summaryPills.length < 4) {
    summaryPills.push({
      key: 'wild-all',
      label: `野生携带 ${allNormalizedWild.length} 条`,
      className:
        'cursor-pointer border-teal-300/85 bg-teal-50 text-teal-900 hover:border-teal-500 dark:border-teal-500/40 dark:bg-teal-500/15 dark:text-teal-200',
      onClick: () => wildSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }),
    })
  }
  const cappedPills = summaryPills.slice(0, 4)

  const renderEntryRow = (e: ItemAcquisitionEntry, idx: number, verLabel: string) => {
    const rowKey = `${e.gen}-${e.vg}-${e.method}-${e.location}-${e.price ?? ''}-${idx}`
    const isCopied = copiedKey === rowKey
    const isDlc = Boolean(e.isDlc || e.dlcName)
    const canClickShop = Boolean(e.shopKey && onShopClick)
    const displayText =
      (e.confidence ?? 1) === 3 && e.rawText ? e.rawText : e.location

    const matchCtx = {
      gen: e.gen,
      versions: verLabel,
      versionId: activeVersion?.id,
      dlcName: e.dlcName,
    }
    const sourceCtx: LocationSourceContext = {
      kind: 'item',
      id: item.id,
      nameZh: item.nameZh,
      versionId: activeVersion?.id,
      versions: verLabel,
      gen: e.gen,
      detailText: formatAcquisitionCopyLine(item.nameZh, verLabel, e),
    }

    // 对于带 shopKey 的商店行，保留虚线反查「查看商店商品」按钮，同时把行内核准城市/地点单独提取为地图微芯片
    const shopLocationChips: Array<[string, string]> = []
    if (canClickShop) {
      const preDecoded = decodePooledSpans(e.locSpans, acquisitions.locPool)
      const resolved = resolveLocationSpans(
        displayText,
        preDecoded.length > 0 ? preDecoded : undefined,
        getCachedLocationsIndex(),
        matchCtx,
      )
      const seenLocIds = new Set<string>()
      for (const seg of resolved) {
        if (Array.isArray(seg) && !seenLocIds.has(seg[1])) {
          seenLocIds.add(seg[1])
          shopLocationChips.push(seg)
        }
      }
    }

    return (
      <div
        key={rowKey}
        className="group flex items-start justify-between gap-2.5 rounded-xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-bg)]/80 px-3 py-2 transition-colors hover:border-[var(--dex-accent)]/40"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {canClickShop ? (
              <>
                <button
                  type="button"
                  onClick={() => onShopClick!(e.shopKey!)}
                  title={`点击在道具图鉴反查「${e.shopKey}」全部道具`}
                  className="cursor-pointer text-left text-xs font-semibold text-[var(--dex-text)] underline decoration-[var(--dex-accent)]/55 decoration-dashed underline-offset-3 transition-colors hover:text-[var(--dex-accent)]"
                >
                  {displayText}
                </button>
                {shopLocationChips.map(([chipLabel, chipLocId]) => (
                  <LocationRichText
                    key={chipLocId}
                    text={chipLabel}
                    spans={[[chipLabel, chipLocId]]}
                    context={matchCtx}
                    sourceContext={sourceCtx}
                    pushFrom={pushFrom}
                    className="text-[11px]"
                  />
                ))}
              </>
            ) : (
              <LocationRichText
                text={displayText}
                pooledSpans={e.locSpans}
                locPool={acquisitions.locPool}
                context={matchCtx}
                sourceContext={sourceCtx}
                pushFrom={pushFrom}
                className="text-xs font-semibold text-[var(--dex-text)]"
              />
            )}

            {e.repeatable === false && (
              <span className="rounded-full border border-amber-300/80 bg-amber-50 px-1.5 py-0 text-[10px] font-semibold text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200">
                一次性
              </span>
            )}
            {isDlc && (
              <span className="rounded-full border border-violet-300/80 bg-violet-50 px-1.5 py-0 text-[10px] font-semibold text-violet-800 dark:border-violet-500/40 dark:bg-violet-500/15 dark:text-violet-200">
                DLC{e.dlcName ? `·${e.dlcName}` : ''}
              </span>
            )}
            {e.method !== 'shop' && e.method !== 'pickup' && (e.confidence ?? 1) === 1 && (
              <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-1.5 py-0 text-[10px] text-[var(--dex-text-muted)]">
                {ACQ_METHOD_LABELS[e.method]}
              </span>
            )}
          </div>

          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--dex-text-muted)]">
            {e.condition && (
              <LocationRichText
                text={e.condition}
                pooledSpans={e.condLocSpans}
                locPool={acquisitions.locPool}
                context={matchCtx}
                sourceContext={sourceCtx}
                pushFrom={pushFrom}
              />
            )}
            {!activeVersion && (
              <span className="opacity-80">
                {formatVersionsShort(e.vg, derived.expandedGroups)}
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {typeof e.price === 'number' && e.currency && (
            <span className="lg-num font-mono text-xs font-bold text-emerald-700 dark:text-emerald-300">
              {formatPrice(e.price, e.currency)}
            </span>
          )}
          <button
            type="button"
            onClick={() => handleCopy(rowKey, formatAcquisitionCopyLine(item.nameZh, verLabel, e))}
            title="复制此条获取途径"
            aria-label="复制此条获取途径"
            className="flex size-6 cursor-pointer items-center justify-center rounded-lg text-[var(--dex-text-muted)] opacity-55 transition-all hover:bg-black/5 hover:text-[var(--dex-text)] hover:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 dark:hover:bg-white/10"
          >
            {isCopied ? (
              <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Copy className="size-3.5" />
            )}
          </button>
        </div>
      </div>
    )
  }

  const renderWildCard = (w: NormalizedWildHolder, idx: number) => {
    const sp = pokedexById?.get(w.pokemonId)
    const formMeta = w.formKey
      ? sp?.forms?.find((f) => f.key === w.formKey)
      : undefined
    const paddedId = String(w.pokemonId).padStart(4, '0')
    const mediaId = formMeta?.mediaId ?? w.pokemonId
    const verText = formatVersionsShort(w.vg, derived.expandedGroups)
    return (
      <button
        key={`${w.pokemonId}-${w.formKey ?? 'base'}-${w.vg}-${w.chance}-${idx}`}
        type="button"
        onClick={() => onNavigatePokemon?.({ pokemonId: w.pokemonId, formKey: w.formKey })}
        className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--dex-border)]/85 bg-[var(--dex-panel-bg)]/80 p-2 text-left transition-colors hover:border-sky-400 hover:bg-sky-50/50 dark:hover:border-sky-400/60 dark:hover:bg-white/[0.08]"
      >
        <MediaImage
          id={mediaId}
          fallbackId={w.pokemonId}
          variant="artwork"
          alt={sp ? (formMeta ? `${sp.nameZh}（${formMeta.name}）` : sp.nameZh) : `#${paddedId}`}
          className="size-10 shrink-0"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex min-w-0 items-center gap-1">
              <span className="lg-num shrink-0 font-mono text-[10px] text-[var(--dex-text-muted)]">
                #{paddedId}
              </span>
              <span className="truncate text-xs font-bold text-[var(--dex-text)]">
                {sp?.nameZh ?? `#${paddedId}`}
              </span>
            </div>
            <span className="lg-num shrink-0 rounded-full border border-emerald-300/80 bg-emerald-50 px-1.5 py-0 text-[10px] font-bold text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/20 dark:text-emerald-200">
              {w.chance}
            </span>
          </div>
          {formMeta && (
            <p className="truncate text-[10px] font-medium text-sky-700 dark:text-sky-300">
              {formMeta.name}
            </p>
          )}
          <p className="mt-0.5 truncate text-[10px] text-[var(--dex-text-muted)]">
            {verText}
            {w.dlcName ? ` · ${w.dlcName}` : ''}
          </p>
        </div>
      </button>
    )
  }

  // 完全无常规记录（如 fairy-gem / cherish-ball / strange-ball）
  if (!record || record.status === 'unobtainable' || record.status === 'text_only') {
    return (
      <section className="flex flex-col gap-2 rounded-2xl border border-dashed border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] p-3.5">
        <div className="flex items-center gap-2 text-xs font-bold text-[var(--dex-text)]">
          <Package className="size-4 text-[var(--dex-text-muted)]" />
          <span>获取途径</span>
        </div>
        {record?.status === 'text_only' && record.fallbackNote ? (
          <div className="rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/70 px-3 py-2.5 text-xs leading-relaxed text-[var(--dex-text)]">
            <p className="mb-1 text-[10px] font-semibold text-[var(--dex-text-muted)]">
              获取方式说明（百科原文）
            </p>
            {record.fallbackNote.split(/[。；]/).filter(Boolean).map((line, i) => (
              <p key={i} className="mt-0.5">
                {line}。
              </p>
            ))}
          </div>
        ) : (
          <p className="text-xs text-[var(--dex-text-muted)]">
            本地神奇宝贝百科归档暂未收录此道具的常规获取途径（可能为未实装或特殊系统道具）。
          </p>
        )}
      </section>
    )
  }

  const pairComparison =
    viewMode === 'compare' && activeVersion && counterpartVersion
      ? buildVersionPairComparison(record, activeVersion.id, counterpartVersion.id, acquisitions)
      : null

  const activeVersionLabel = activeVersion
    ? activeVersion.shortName
    : activeGen !== null
      ? getGenLabel(activeGen)
      : '全世代'

  return (
    <section
      className="flex flex-col gap-3 rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] p-3.5"
      style={
        activeVersion
          ? { borderLeftWidth: '3px', borderLeftColor: activeVersion.accentColor }
          : undefined
      }
    >
      {/* 顶栏：标题 + 版本聚焦/对比 + 世代切换 */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--dex-text)]">
              <Store className="size-3.5 text-[var(--dex-accent)]" />
              <span>获取途径</span>
            </h3>

            {activeVersion && viewMode !== 'all' ? (
              <span
                className="inline-flex items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--dex-text)]"
                style={{ borderColor: `${activeVersion.accentColor}66` }}
              >
                <span
                  aria-hidden
                  className="size-1.5 rounded-full"
                  style={{ backgroundColor: activeVersion.accentColor }}
                />
                {activeVersion.name}
              </span>
            ) : !currentGameVersion && viewMode === 'focused' ? (
              <GameVersionPillSelect compact placeholder="设定游玩版本…" />
            ) : null}

            {activeVersion && counterpartVersion && viewMode === 'focused' && (
              <button
                type="button"
                onClick={() => setViewMode('compare')}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--dex-text)] transition-colors hover:border-[var(--dex-accent)]/60 hover:text-[var(--dex-accent)]"
              >
                <ArrowLeftRight className="size-3" />
                对比《{counterpartVersion.shortName}》
              </button>
            )}

            {viewMode === 'compare' && (
              <button
                type="button"
                onClick={() => setViewMode('focused')}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-accent)]/50 bg-[var(--dex-accent)]/10 px-2 py-0.5 text-[11px] font-semibold text-[var(--dex-accent)]"
              >
                退出对比
              </button>
            )}

            {isTempPreview && currentGameVersion && (
              <button
                type="button"
                onClick={handleBackToCurrent}
                className="cursor-pointer rounded-full border border-sky-300 bg-sky-50 px-2 py-0.5 text-[10.5px] font-semibold text-sky-800 hover:bg-sky-100 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200"
              >
                仅当前预览 · 回到《{currentGameVersion.shortName}》
              </button>
            )}
          </div>

          {/* 世代胶囊条（仅在跨 2 个及以上世代有记录时渲染，稀疏道具隐藏防噪音） */}
          {hasMultipleGens && (
            <div className="flex max-w-full items-center gap-1 overflow-x-auto pb-0.5">
              {availableGens.map((g) => {
                const isSelected = viewMode !== 'all' && activeGen === g
                const isGlobalGen = currentGameVersion?.gen === g
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => {
                      setViewMode('focused')
                      setPreviewGen(g)
                      setPreviewVersionId(
                        currentGameVersion?.gen === g ? currentGameVersion.id : null,
                      )
                      setShowAllGenWild(false)
                    }}
                    className={`lg-num shrink-0 cursor-pointer rounded-full border px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                      isSelected
                        ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-white'
                        : isGlobalGen
                          ? 'border-[var(--dex-accent)]/45 bg-[var(--dex-panel-bg)] text-[var(--dex-accent)]'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                    }`}
                  >
                    G{g}
                    {isGlobalGen && !isSelected ? '·' : ''}
                  </button>
                )
              })}
              <button
                type="button"
                onClick={() => setViewMode(viewMode === 'all' ? 'focused' : 'all')}
                className={`shrink-0 cursor-pointer rounded-full border px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                  viewMode === 'all'
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-white'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                全部({availableGens.length})
              </button>
            </div>
          )}
        </div>

        {/* 五类版本状态结论条 + 速览胶囊 */}
        {viewMode === 'focused' && resolvedStatus && (
          <div className="flex flex-col gap-2">
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${getStatusBarStyle(resolvedStatus.status)}`}
            >
              <div className="flex min-w-0 items-center gap-2">
                {getStatusIcon(resolvedStatus.status)}
                <div className="min-w-0">
                  <p>{resolvedStatus.headline}</p>
                  {resolvedStatus.subline && (
                    <p className="mt-0.5 text-[11px] font-normal opacity-85">
                      {resolvedStatus.subline}
                    </p>
                  )}
                </div>
              </div>

              {resolvedStatus.status === 'counterpart_only' && counterpartVersion && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewVersionId(counterpartVersion.id)
                    setPreviewGen(counterpartVersion.gen)
                  }}
                  className="shrink-0 cursor-pointer rounded-full border border-orange-400/80 bg-white/90 px-2.5 py-0.5 text-[11px] font-bold text-orange-900 hover:bg-white dark:border-orange-400/50 dark:bg-white/10 dark:text-orange-100"
                >
                  查看《{counterpartVersion.shortName}》途径
                </button>
              )}

              {resolvedStatus.status === 'unavailable' &&
                resolvedStatus.nearestAvailableGens.length > 0 && (
                  <div className="flex shrink-0 flex-wrap gap-1">
                    {resolvedStatus.nearestAvailableGens.slice(0, 3).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => {
                          setPreviewGen(g)
                          setPreviewVersionId(null)
                        }}
                        className="cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--dex-text)] hover:border-[var(--dex-accent)]"
                      >
                        看 G{g}
                      </button>
                    ))}
                  </div>
                )}
            </div>

            {cappedPills.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {cappedPills.map((pill) =>
                  pill.onClick ? (
                    <button
                      key={pill.key}
                      type="button"
                      onClick={pill.onClick}
                      className={`lg-num inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${pill.className}`}
                    >
                      {pill.label}
                    </button>
                  ) : (
                    <span
                      key={pill.key}
                      className={`lg-num inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${pill.className}`}
                    >
                      {pill.label}
                    </span>
                  ),
                )}
              </div>
            )}
          </div>
        )}

        {/* 地点快筛框（>=8 条或全世代视图时出现） */}
        {showSearchInput && (
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 size-3.5 text-[var(--dex-text-muted)]" />
            <input
              type="search"
              value={locQuery}
              onChange={(e) => setLocQuery(e.target.value)}
              placeholder="快筛商店 / 地点 / 宝可梦 / 条件…"
              aria-label="快筛获取途径"
              className="h-7 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] pr-7 pl-8 text-[11.5px] text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)]/75 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#3291FF]"
            />
            {locQuery && (
              <button
                type="button"
                onClick={() => setLocQuery('')}
                aria-label="清空快筛"
                className="absolute right-2 flex size-4 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
              >
                <X className="size-3" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* ---------- 视角 2：同世代双版差异对比态 ---------- */}
      {viewMode === 'compare' && activeVersion && counterpartVersion && pairComparison && (
        <div className="flex flex-col gap-2.5">
          {pairComparison.isIdentical ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-300/85 bg-emerald-50/85 px-3 py-2 text-xs font-semibold text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/12 dark:text-emerald-200">
              <CheckCircle2 className="size-4 shrink-0" />
              <span>
                《{activeVersion.shortName}》与《{counterpartVersion.shortName}》获取途径完全一致（共有 {pairComparison.sharedEntries.length + pairComparison.sharedPickupAbility.length + pairComparison.sharedWildHolders.length} 项）
              </span>
            </div>
          ) : (
            <>
              {(pairComparison.sharedEntries.length > 0 ||
                pairComparison.sharedPickupAbility.length > 0 ||
                pairComparison.sharedWildHolders.length > 0) && (
                <div className="rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/60 p-2.5">
                  <button
                    type="button"
                    onClick={() => setShowSharedPair((v) => !v)}
                    className="flex w-full cursor-pointer items-center justify-between text-xs font-semibold text-[var(--dex-text)]"
                  >
                    <span>
                      两版共有途径（{pairComparison.sharedEntries.length} 处
                      {pairComparison.sharedWildHolders.length > 0
                        ? ` · 野生 ${pairComparison.sharedWildHolders.length}`
                        : ''}
                      ）
                    </span>
                    <ChevronDown
                      className={`size-4 text-[var(--dex-text-muted)] transition-transform ${showSharedPair ? 'rotate-180' : ''}`}
                    />
                  </button>
                  {showSharedPair && (
                    <div className="mt-2 flex flex-col gap-1.5">
                      {pairComparison.sharedEntries.map((e, i) =>
                        renderEntryRow(e, i, `${activeVersion.shortName}/${counterpartVersion.shortName}`),
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(
                  [
                    { ver: activeVersion, entries: pairComparison.onlyAEntries, wild: pairComparison.onlyAWildHolders },
                    { ver: counterpartVersion, entries: pairComparison.onlyBEntries, wild: pairComparison.onlyBWildHolders },
                  ] as const
                ).map(({ ver, entries, wild }) => (
                  <div
                    key={ver.id}
                    className="flex flex-col gap-1.5 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/70 p-2.5"
                    style={{ borderTopWidth: '3px', borderTopColor: ver.accentColor }}
                  >
                    <p className="text-xs font-bold text-[var(--dex-text)]">
                      《{ver.shortName}》独有（{entries.length + wild.length}）
                    </p>
                    {entries.length === 0 && wild.length === 0 ? (
                      <p className="text-[11px] text-[var(--dex-text-muted)]">无独有途径</p>
                    ) : (
                      <>
                        {entries.map((e, i) => renderEntryRow(e, i, ver.shortName))}
                        {wild.map((w, i) => renderWildCard(w, i))}
                      </>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* ---------- 视角 4：全世代手风琴总览态 ---------- */}
      {viewMode === 'all' && (
        <div className="flex flex-col gap-2">
          {availableGens.map((g) => {
            const genEntries = (record.entries ?? []).filter(
              (e) =>
                e.gen === g &&
                matchesLoc(`${e.location} ${e.shopKey ?? ''} ${e.condition ?? ''} ${e.dlcName ?? ''}`),
            )
            const genPickup = (record.pickupAbility ?? []).filter((p) => p.gen === g)
            const isOpen =
              normalizedQuery.length > 0
                ? genEntries.length > 0
                : (expandedAllGens[g] ?? (g === (currentGameVersion?.gen ?? availableGens[0])))
            const isCurrentG = currentGameVersion?.gen === g
            if (normalizedQuery && genEntries.length === 0) return null

            return (
              <div
                key={g}
                className="overflow-hidden rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/60"
              >
                <button
                  type="button"
                  onClick={() =>
                    setExpandedAllGens((prev) => ({ ...prev, [g]: !isOpen }))
                  }
                  className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-xs font-bold text-[var(--dex-text)] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <ChevronDown
                      className={`size-3.5 shrink-0 text-[var(--dex-text-muted)] transition-transform ${isOpen ? '' : '-rotate-90'}`}
                    />
                    <span>{getGenLabel(g)}</span>
                    {isCurrentG && (
                      <span className="rounded-full bg-[var(--dex-accent)]/15 px-1.5 py-0 text-[10px] font-semibold text-[var(--dex-accent)]">
                        当前
                      </span>
                    )}
                  </div>
                  <span className="lg-num shrink-0 text-[10.5px] font-medium text-[var(--dex-text-muted)]">
                    {genEntries.length} 条
                    {genPickup.length > 0 ? ` · 拾荒 ${genPickup.length}` : ''}
                  </span>
                </button>
                {isOpen && (
                  <div className="flex flex-col gap-1.5 border-t border-[var(--dex-border)]/70 p-2.5">
                    {genEntries.length === 0 && genPickup.length === 0 ? (
                      <p className="text-[11px] text-[var(--dex-text-muted)]">无匹配地点条目</p>
                    ) : (
                      <>
                        {genEntries.map((e, i) => renderEntryRow(e, i, getGenLabel(g)))}
                        {genPickup.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {genPickup.map((pa, i) => (
                              <span
                                key={i}
                                className="lg-num rounded-full border border-teal-300/75 bg-teal-50 px-2 py-0.5 text-[10.5px] text-teal-900 dark:border-teal-500/40 dark:bg-teal-500/15 dark:text-teal-200"
                              >
                                拾荒 Lv.{pa.levelRange} · {pa.chance}
                              </span>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* ---------- 视角 1 / 3：聚焦态 4+1 分区 ---------- */}
      {viewMode === 'focused' && (
        <div className="flex flex-col gap-3">
          {BUCKET_ORDER.map((bucket) => {
            if (bucket === 'wild') {
              if (!hasAnyWildInAcq && !fallbackLegacyWild) return null
              if (wildDisplayList.length === 0 && otherWildCount === 0 && !fallbackLegacyWild) {
                return null
              }
              return (
                <div
                  key="wild"
                  ref={wildSectionRef}
                  className="flex flex-col gap-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="inline-flex items-center gap-1.5 text-[11.5px] font-bold text-[var(--dex-text)]">
                      {getBucketIcon('wild')}
                      <span>
                        {ACQ_BUCKET_LABELS.wild}
                        {hasAnyWildInAcq
                          ? `（${showAllGenWild ? allNormalizedWild.length : wildDisplayList.length}）`
                          : `（${item.wildHolders?.length ?? 0}）`}
                      </span>
                    </h4>
                    {hasAnyWildInAcq && otherWildCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowAllGenWild((v) => !v)}
                        className="cursor-pointer text-[11px] font-semibold text-[var(--dex-accent)] hover:underline"
                      >
                        {showAllGenWild
                          ? `仅看${activeVersion ? `《${activeVersion.shortName}》` : '当前世代'}`
                          : `查看其他世代携带记录 (+${otherWildCount})`}
                      </button>
                    )}
                  </div>

                  {wildDisplayList.length > 0 ? (
                    <>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {(expandedBuckets.wild
                          ? wildDisplayList
                          : wildDisplayList.slice(0, 6)
                        ).map((w, idx) => renderWildCard(w, idx))}
                      </div>
                      {wildDisplayList.length > 6 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedBuckets((prev) => ({ ...prev, wild: !prev.wild }))
                          }
                          className="cursor-pointer self-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 py-1 text-[11px] font-medium text-[var(--dex-text)] hover:border-[var(--dex-accent)]/50"
                        >
                          {expandedBuckets.wild
                            ? '收起野生携带'
                            : `展开其余 ${wildDisplayList.length - 6} 只`}
                        </button>
                      )}
                      {wildDisplayList.some((w) => !w.chance.startsWith('100')) && (
                        <p className="inline-flex items-center gap-1 text-[10.5px] text-[var(--dex-text-muted)]">
                          <Sparkles className="size-3 shrink-0 text-amber-500" />
                          <span>小贴士：队首配置「复眼」特性可提升野生携带率，配合「察觉 + 小偷/渴望」高效刷取。</span>
                        </p>
                      )}
                    </>
                  ) : fallbackLegacyWild ? (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(item.wildHolders ?? []).slice(0, 6).map((wh, i) => {
                        const sp = pokedexById?.get(wh.pokemonId)
                        const paddedId = String(wh.pokemonId).padStart(4, '0')
                        return (
                          <button
                            key={i}
                            type="button"
                            onClick={() =>
                              onNavigatePokemon?.({ pokemonId: wh.pokemonId, formKey: wh.formKey })
                            }
                            className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 px-2.5 py-2 text-left text-xs hover:border-sky-400"
                          >
                            <span className="truncate font-semibold text-[var(--dex-text)]">
                              #{paddedId} {sp?.nameZh ?? ''}
                            </span>
                            <span className="lg-num shrink-0 font-bold text-emerald-700 dark:text-emerald-300">
                              {wh.chance}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  ) : (
                    <p className="text-[11px] text-[var(--dex-text-muted)]">
                      {activeVersion ? `《${activeVersion.shortName}》` : '当前世代'}暂无野生携带记录
                      {otherWildCount > 0 ? '，可点击右上角查看其他世代。' : '。'}
                    </p>
                  )}
                </div>
              )
            }

            const list = entriesByBucket[bucket]
            const showPickupAbility = bucket === 'repeatable' && focusedPickup.length > 0
            if (list.length === 0 && !showPickupAbility) return null

            const isExpanded = Boolean(expandedBuckets[bucket])
            const visibleEntries =
              isExpanded || normalizedQuery ? list : list.slice(0, BUCKET_COLLAPSE_LIMIT)

            return (
              <div key={bucket} className="flex flex-col gap-1.5">
                <h4 className="inline-flex items-center gap-1.5 text-[11.5px] font-bold text-[var(--dex-text)]">
                  {getBucketIcon(bucket)}
                  <span>
                    {ACQ_BUCKET_LABELS[bucket]}（{list.length + (showPickupAbility ? focusedPickup.length : 0)}）
                  </span>
                </h4>

                {visibleEntries.map((e, i) => renderEntryRow(e, i, activeVersionLabel))}

                {!normalizedQuery && list.length > BUCKET_COLLAPSE_LIMIT && (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedBuckets((prev) => ({ ...prev, [bucket]: !prev[bucket] }))
                    }
                    className="cursor-pointer self-start rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--dex-text-muted)] hover:border-[var(--dex-accent)]/50 hover:text-[var(--dex-text)]"
                  >
                    {isExpanded ? '收起' : `展开其余 ${list.length - BUCKET_COLLAPSE_LIMIT} 处 ▾`}
                  </button>
                )}

                {showPickupAbility && (
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 rounded-xl border border-teal-200/80 bg-teal-50/60 px-3 py-2 dark:border-teal-500/30 dark:bg-teal-950/30">
                    <span className="text-[11px] font-semibold text-teal-900 dark:text-teal-200">
                      拾荒特性捡拾：
                    </span>
                    {focusedPickup.map((pa, i) => (
                      <span
                        key={i}
                        className="lg-num rounded-full border border-teal-300/75 bg-white/85 px-2 py-0 text-[10.5px] font-semibold text-teal-900 dark:border-teal-500/40 dark:bg-white/10 dark:text-teal-100"
                      >
                        Lv.{pa.levelRange} · {pa.chance}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )
          })}

          {totalCurrentItems === 0 && !fallbackLegacyWild && normalizedQuery && (
            <p className="text-center text-xs text-[var(--dex-text-muted)]">
              当前视角下未匹配到包含“{locQuery}”的途径，可尝试切换至「全部」跨世代搜索。
            </p>
          )}
        </div>
      )}

      {/* 底部低调附注：非珍宝常规卖价 / 时光胶囊 / 历史活动数 */}
      {((!isTreasure && sellInfo) ||
        (record.timeCapsule && record.timeCapsule.length > 0) ||
        (record.eventSummaryCount && record.eventSummaryCount > 0)) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--dex-border)]/70 pt-2 text-[10.5px] text-[var(--dex-text-muted)]">
          {!isTreasure && sellInfo && (
            <span className="lg-num inline-flex items-center gap-1">
              <Coins className="size-3 opacity-75" />
              参考售价：{formatPrice(sellInfo.price, sellInfo.currency)}
            </span>
          )}
          {record.timeCapsule && record.timeCapsule.length > 0 && (
            <span>
              支持第 1 世代时光胶囊携带传入（{record.timeCapsule.length} 种宝可梦）
            </span>
          )}
          {record.eventSummaryCount && record.eventSummaryCount > 0 && (
            <span>另有 {record.eventSummaryCount} 条历史官方活动赠送记录</span>
          )}
        </div>
      )}
    </section>
  )
}
