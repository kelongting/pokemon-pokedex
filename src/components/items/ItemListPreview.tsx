import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Backpack,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Filter,
  Flame,
  GitBranch,
  Info,
  Leaf,
  Maximize2,
  Sparkles,
  Sprout,
  Swords,
  Tag,
  Trophy,
} from 'lucide-react'
import { toast } from '@/components/liquid-glass/glass-toast'
import { ItemIcon } from '@/components/ItemIcon'
import {
  ItemAcquisitionPanel,
  type AcquisitionLoadStatus,
} from '@/components/items/ItemAcquisitionPanel'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import type { GameVersionInfo } from '@/data/gameVersions'
import { loadPokedexIndex } from '@/lib/dataLoader'
import { copyTextSafely } from '@/lib/androidNative'
import { isAndroidApp } from '@/lib/platform'
import {
  formatPrice,
  getAcquisitionDerivedIndex,
  resolveItemVersionStatus,
  type ItemAcquisitionsDataset,
} from '@/lib/itemAcquisitions'
import {
  groupItemsByCategory,
  resolveAdjacentPreviewId,
  resolveEffectivePreviewId,
  shouldShowCategoryDividers,
  toggleListColumnSort,
  type ItemListSortColumn,
  type ItemSortKey,
} from '@/lib/itemListHelpers'
import {
  getItemEffectHeading,
  ITEM_CATEGORY_LABELS,
  ITEM_CATEGORY_VISUALS,
  type ItemCategory,
  type ItemEntry,
  type ItemWildHolder,
} from '@/lib/itemsLoader'
import { buildFormDetailUrl } from '@/lib/pokemonSearch'
import { getGenLabel } from '@/lib/typeColors'
import type { PokemonIndexItem } from '@/types/pokemon'

export interface ItemListPreviewProps {
  /** 当前列表要展示的道具集合（可为当前页 60 条，或展开全部时的全量道具） */
  items: readonly ItemEntry[]
  /** 筛选后的总数量（用于分类分隔条计数与序号展示） */
  totalMatchedCount: number
  /** 当前页在总筛选列表中的起始偏移（0-based，展开全部时为 0） */
  offsetIndex: number
  /** 全部筛选结果按分类的统计数（用于分组头展示） */
  categoryTotalCounts?: Partial<Record<ItemCategory, number>>
  /** 当前排序键 */
  sortBy: ItemSortKey
  /** 是否存在有效搜索词 */
  hasQuery: boolean
  /** 点击表头切换排序 */
  onSortChange: (nextSort: ItemSortKey) => void
  /** 打开完整全局 ItemDetailDialog 弹窗 */
  onOpenDetailDialog: (itemId: string) => void
  /** 点击“只看同类”或分类分隔条快捷筛选 */
  onSelectCategory?: (category: ItemCategory) => void
  /** 获取途径数据集（可选，用于列表微签与右侧/行内速览） */
  acquisitions?: ItemAcquisitionsDataset | null
  acqStatus?: AcquisitionLoadStatus
  currentGameVersion?: GameVersionInfo | null
  onRetryAcquisitions?: () => void
  onShopClick?: (shopKey: string) => void
  /** 搜索词（用于高亮命中的商店/获取地点） */
  searchQuery?: string
  matchedHintFn?: (itemId: string) => string | null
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

const PREVIEW_CATEGORY_GLOW: Readonly<Record<ItemCategory, string>> = {
  pokeball: 'rgba(244, 63, 94, 0.18)',
  berry: 'rgba(16, 185, 129, 0.18)',
  battle: 'rgba(14, 165, 233, 0.18)',
  evolution: 'rgba(139, 92, 246, 0.18)',
  breeding: 'rgba(20, 184, 166, 0.18)',
  vitamin: 'rgba(249, 115, 22, 0.18)',
  medicine: 'rgba(6, 182, 212, 0.18)',
  treasure: 'rgba(245, 158, 11, 0.20)',
  other: 'rgba(100, 116, 139, 0.14)',
}

const PREVIEW_WILD_LIMIT = 6
const INLINE_WILD_LIMIT = 4

function resolveWildHoldersList(
  item: ItemEntry | null,
  speciesById: Map<number, PokemonIndexItem>,
): ResolvedWildHolder[] {
  const list = item?.wildHolders ?? []
  if (list.length === 0) return []
  return list.map((raw) => {
    const sp = speciesById.get(raw.pokemonId)
    const paddedId = sp?.paddedId ?? String(raw.pokemonId).padStart(4, '0')
    const matchedForm =
      raw.formKey && raw.formKey !== 'default'
        ? sp?.forms?.find((f) => f.key === raw.formKey)
        : undefined
    const mediaId = matchedForm?.mediaId || raw.pokemonId
    return {
      raw,
      pokemonId: raw.pokemonId,
      paddedId,
      mediaId,
      nameZh: sp?.nameZh ?? `#${paddedId}`,
      formKey: raw.formKey && raw.formKey !== 'default' ? raw.formKey : undefined,
      formName: matchedForm?.name,
      versions: raw.versions,
      chance: raw.chance,
    }
  })
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (target.isContentEditable) return true
  return Boolean(target.closest('[contenteditable="true"]'))
}

function hasOpenModalDialog(): boolean {
  if (typeof document === 'undefined') return false
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"], [data-glass-dialog-open="true"]'))
}

function SortColumnHeader({
  label,
  column,
  sortBy,
  onSortChange,
  align = 'right',
  className = '',
}: {
  label: string
  column: ItemListSortColumn
  sortBy: ItemSortKey
  onSortChange: (next: ItemSortKey) => void
  align?: 'left' | 'right' | 'center'
  className?: string
}) {
  const isActive =
    (column === 'gen' && (sortBy === 'gen-desc' || sortBy === 'gen-asc')) ||
    (column === 'fling' && sortBy === 'fling-desc') ||
    (column === 'wild' && sortBy === 'wild-desc') ||
    (column === 'boss' && sortBy === 'boss-desc')

  const Icon =
    column === 'gen' && sortBy === 'gen-asc'
      ? ArrowUp
      : isActive
        ? ArrowDown
        : ArrowUpDown

  const alignClass =
    align === 'center' ? 'justify-center' : align === 'left' ? 'justify-start' : 'justify-end'

  return (
    <button
      type="button"
      onClick={() => onSortChange(toggleListColumnSort(sortBy, column))}
      aria-label={`按${label}排序`}
      className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-1 py-0.5 text-[11px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${alignClass} ${
        isActive
          ? 'text-sky-700 dark:text-sky-300'
          : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
      } ${className}`}
    >
      <span>{label}</span>
      <Icon className={`size-3 shrink-0 ${isActive ? 'opacity-100' : 'opacity-55'}`} />
    </button>
  )
}

function getQuickAcqChip(
  item: ItemEntry,
  acquisitions: ItemAcquisitionsDataset | null | undefined,
  currentGameVersion: GameVersionInfo | null | undefined,
  matchedHint: string | null,
  prioritizePrice: boolean,
): { text: string; toneClass: string } | null {
  if (matchedHint) {
    return {
      text: `命中：${matchedHint}`,
      toneClass: 'text-sky-700 dark:text-sky-300',
    }
  }
  if (!acquisitions) return null
  const derived = getAcquisitionDerivedIndex(acquisitions)
  const rec = acquisitions.items[item.id]

  if (currentGameVersion) {
    const res = resolveItemVersionStatus(item, rec, currentGameVersion, derived)
    if (res.status === 'buyable') {
      const priceStr = res.summary?.bestBuyPrice
        ? formatPrice(res.summary.bestBuyPrice.price, res.summary.bestBuyPrice.currency)
        : ''
      if (prioritizePrice && priceStr) {
        return { text: `《${currentGameVersion.shortName}》${priceStr}`, toneClass: 'text-emerald-700 dark:text-emerald-300' }
      }
      const extra =
        res.summary && res.summary.entryCount > 1 ? ` · +${res.summary.entryCount - 1}处` : ''
      const loc = res.summary?.bestBuyPrice?.location
        ? `${res.summary.bestBuyPrice.location} ${priceStr}`
        : `《${currentGameVersion.shortName}》可重复获取`
      return {
        text: `${loc}${extra}`.trim(),
        toneClass: 'text-emerald-700 dark:text-emerald-300',
      }
    }
    if (res.status === 'limited') {
      return {
        text: `《${currentGameVersion.shortName}》限量获取`,
        toneClass: 'text-amber-700 dark:text-amber-300',
      }
    }
    if (res.status === 'dlc_only') {
      return {
        text: `《${currentGameVersion.shortName}》需 DLC`,
        toneClass: 'text-violet-700 dark:text-violet-300',
      }
    }
    if (res.status === 'counterpart_only') {
      return {
        text: res.headline.split(' · ')[0],
        toneClass: 'text-orange-700 dark:text-orange-300',
      }
    }
    return {
      text: item.gen && currentGameVersion.gen < item.gen
        ? `G${item.gen} 新增 · 未登场`
        : `《${currentGameVersion.shortName}》暂未收录`,
      toneClass: 'text-[var(--dex-text-muted)]',
    }
  }

  const latestPrice = derived.latestPriceByItem.get(item.id)
  if (prioritizePrice && latestPrice) {
    return {
      text: `${formatPrice(latestPrice.price, latestPrice.currency)} · ${latestPrice.location}`,
      toneClass: 'text-emerald-700 dark:text-emerald-300',
    }
  }
  const latestGen = derived.latestAvailableGenByItem.get(item.id)
  const wildLen = rec?.wildHolders?.length ?? item.wildHolders?.length ?? 0
  const parts: string[] = []
  if (latestPrice) parts.push(`G${latestGen ?? ''} ${formatPrice(latestPrice.price, latestPrice.currency)}`.trim())
  else if (latestGen) parts.push(`最新 G${latestGen} 有记录`)
  if (wildLen > 0) parts.push(`野生 ${wildLen}`)
  if (parts.length === 0) return null
  return {
    text: parts.join(' · '),
    toneClass: 'text-[var(--dex-text-muted)]',
  }
}

interface ItemListRowProps {
  item: ItemEntry
  isSelected: boolean
  isInlineExpanded: boolean
  speciesById: Map<number, PokemonIndexItem>
  onSelect: (itemId: string) => void
  onToggleInline: (itemId: string) => void
  onOpenDetailDialog: (itemId: string) => void
  onSelectCategory?: (category: ItemCategory) => void
  acquisitions?: ItemAcquisitionsDataset | null
  acqStatus?: AcquisitionLoadStatus
  currentGameVersion?: GameVersionInfo | null
  onRetryAcquisitions?: () => void
  onShopClick?: (shopKey: string) => void
  matchedHint: string | null
  prioritizePrice: boolean
  isAndroid: boolean
}

const ItemListRow = memo(function ItemListRow({
  item,
  isSelected,
  isInlineExpanded,
  speciesById,
  onSelect,
  onToggleInline,
  onOpenDetailDialog,
  onSelectCategory,
  acquisitions,
  acqStatus = 'idle',
  currentGameVersion,
  onRetryAcquisitions,
  onShopClick,
  matchedHint,
  prioritizePrice,
  isAndroid,
}: ItemListRowProps) {
  const visual = ITEM_CATEGORY_VISUALS[item.category]
  const wildCount = item.wildHolders?.length ?? 0
  const bossCount = item.usedByBossCount ?? 0
  const summaryText = item.desc || item.battleEffect || '点击查看道具完整说明与关联信息。'
  const showDistinctBattle = Boolean(
    item.battleEffect && item.battleEffect.trim() && item.battleEffect.trim() !== item.desc?.trim(),
  )
  const quickChip = useMemo(
    () =>
      getQuickAcqChip(item, acquisitions, currentGameVersion, matchedHint, prioritizePrice),
    [item, acquisitions, currentGameVersion, matchedHint, prioritizePrice],
  )

  const inlineWildHolders = useMemo(() => {
    if (!isInlineExpanded) return []
    return resolveWildHoldersList(item, speciesById)
  }, [isInlineExpanded, item, speciesById])

  const handleRowClick = () => {
    onSelect(item.id)
    // 窄屏（< xl）原地切换行内展开；宽屏由右侧吸顶预览卡即时展示
    if (typeof window !== 'undefined' && window.innerWidth < 1280) {
      onToggleInline(item.id)
    }
  }

  return (
    <div
      data-item-row-id={item.id}
      style={
        isSelected || isInlineExpanded
          ? undefined
          : { contentVisibility: 'auto', containIntrinsicSize: 'auto 62px' }
      }
      className={`group relative border-b border-[var(--dex-border)]/70 last:border-b-0 transition-colors ${
        isSelected
          ? 'bg-sky-500/[0.08] dark:bg-sky-400/[0.11]'
          : 'hover:bg-[var(--dex-panel-subtle)]/70'
      }`}
    >
      {/* 宽屏左侧选中色条 */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full transition-opacity ${
          isSelected ? 'bg-sky-500 opacity-100 dark:bg-sky-400' : 'opacity-0'
        }`}
      />

      {/* 主行布局：左侧点击预览区 + 右侧操作小钮（平级避免嵌套 button） */}
      <div className="flex items-center gap-1 pr-2 sm:pr-3">
        <button
          type="button"
          onClick={handleRowClick}
          onDoubleClick={() => onOpenDetailDialog(item.id)}
          aria-current={isSelected ? 'true' : undefined}
          aria-expanded={isInlineExpanded}
          aria-label={`预览道具 ${item.nameZh}`}
          className="grid min-w-0 flex-1 cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 py-2.5 pr-1 pl-3 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#3291FF] sm:gap-3 sm:pl-4 md:grid-cols-[minmax(195px,1.25fr)_minmax(0,1.55fr)_auto]"
        >
          {/* 列 1：高清图标 + 名称 + 别名 + 分类/英文副名 */}
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <ItemIcon
              itemId={item.id}
              category={item.category}
              size="md"
              framed
              className="!size-9 !rounded-xl shrink-0 transition-transform duration-150 group-hover:scale-105 [&>img]:!size-7"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`truncate text-sm font-bold tracking-tight ${
                    isSelected
                      ? 'text-sky-700 dark:text-sky-300'
                      : 'text-[var(--dex-text)] group-hover:text-sky-700 dark:group-hover:text-sky-300'
                  }`}
                >
                  {item.nameZh}
                </span>
                {item.aliases && item.aliases.length > 0 && (
                  <span className="hidden max-w-[90px] truncate rounded-md bg-black/[0.045] px-1.5 py-0.5 text-[10px] font-medium text-[var(--dex-text-muted)] sm:inline-block dark:bg-white/[0.08]">
                    {item.aliases[0]}
                  </span>
                )}
                {item.berryInfo?.confusedNatures?.length ? (
                  <span
                    title={`易混乱性格：${item.berryInfo.confusedNatures.join(' / ')}`}
                    className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300"
                  >
                    <AlertTriangle className="size-2.5" />
                  </span>
                ) : null}
              </div>

              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--dex-text-muted)]">
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0 text-[10px] font-semibold leading-4 ${visual.badgeClass}`}
                >
                  <span className={`size-1.5 rounded-full ${visual.dotClass}`} />
                  {ITEM_CATEGORY_LABELS[item.category]}
                </span>
                {item.nameEn && (
                  <span className="hidden truncate opacity-80 sm:inline">{item.nameEn}</span>
                )}
                {item.gen && item.gen > 0 && (
                  <span className="lg-num inline shrink-0 font-mono text-[10px] opacity-80 sm:hidden">
                    G{item.gen}
                  </span>
                )}
              </div>

              {/* 窄屏（< md）副行摘要，保证手机端一扫即懂 */}
              <p className="mt-1 line-clamp-1 text-[11.5px] text-[var(--dex-text-muted)] md:hidden">
                {summaryText}
              </p>
              {/* 固定高度 h-5 获取途径微签（加载完成原地填充，零高度跳动） */}
              <div className="mt-0.5 flex h-5 items-center">
                {quickChip ? (
                  <span className={`lg-num truncate text-[10.5px] font-semibold ${quickChip.toneClass}`}>
                    {quickChip.text}
                  </span>
                ) : acqStatus === 'loading' ? (
                  <span className="h-3 w-24 animate-pulse rounded bg-black/[0.06] dark:bg-white/[0.08]" />
                ) : null}
              </div>
            </div>
          </div>

          {/* 列 2：简明效果预览（md+ 可见） */}
          <div className="hidden min-w-0 flex-col gap-0.5 md:flex">
            <p
              title={summaryText}
              className="line-clamp-2 text-xs leading-relaxed text-[var(--dex-text-muted)]"
            >
              {summaryText}
            </p>
            {item.berryInfo?.naturalGiftType && (
              <div className="mt-0.5 flex items-center gap-1.5">
                <TypeBadge type={item.berryInfo.naturalGiftType} size="sm" />
                {typeof item.berryInfo.naturalGiftPower === 'number' && (
                  <span className="lg-num text-[10px] font-medium text-[var(--dex-text-muted)]">
                    自然之恩 {item.berryInfo.naturalGiftPower}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* 列 3：核心数值微指标（响应式收敛） */}
          <div className="flex shrink-0 items-center justify-end gap-1.5 sm:gap-2">
            {/* 桌面/平板齐整 4 指标列 */}
            <div className="hidden items-center gap-1 sm:grid sm:grid-cols-[44px_46px_48px_52px] sm:text-right">
              <span className="lg-num font-mono text-[11px] font-medium text-[var(--dex-text-muted)]">
                {item.gen && item.gen > 0 ? `G${item.gen}` : '—'}
              </span>
              <span
                className={`lg-num font-mono text-xs font-semibold ${
                  typeof item.flingPower === 'number'
                    ? 'text-orange-700 dark:text-orange-300'
                    : 'text-[var(--dex-text-muted)]/40'
                }`}
              >
                {typeof item.flingPower === 'number' ? item.flingPower : '—'}
              </span>
              <span className="flex justify-end">
                {wildCount > 0 ? (
                  <span className="lg-num inline-flex items-center gap-0.5 rounded-full bg-emerald-500/12 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200">
                    {wildCount}
                  </span>
                ) : (
                  <span className="text-xs text-[var(--dex-text-muted)]/40">—</span>
                )}
              </span>
              <span className="flex justify-end">
                {bossCount > 0 ? (
                  <span className="lg-num inline-flex items-center rounded-full bg-amber-500/14 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">
                    ×{bossCount}
                  </span>
                ) : (
                  <span className="text-xs text-[var(--dex-text-muted)]/40">—</span>
                )}
              </span>
            </div>

            {/* 手机端（< sm）最关键紧凑小徽标 + 展开箭头 */}
            <div className="flex items-center gap-1 sm:hidden">
              {bossCount > 0 && (
                <span className="lg-num rounded-full bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-900 dark:text-amber-200">
                  B×{bossCount}
                </span>
              )}
              {wildCount > 0 && (
                <span className="lg-num rounded-full bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-800 dark:text-emerald-200">
                  野{wildCount}
                </span>
              )}
              <ChevronDown
                className={`size-4 text-[var(--dex-text-muted)] transition-transform duration-150 ${
                  isInlineExpanded ? 'rotate-180 text-sky-600 dark:text-sky-400' : ''
                }`}
              />
            </div>
          </div>
        </button>

        {/* 行末独立按钮：桌面端一键弹窗，平板端指示展开；安卓端亦常驻快捷弹窗图标 */}
        <button
          type="button"
          onClick={() => onOpenDetailDialog(item.id)}
          title={`弹窗查看「${item.nameZh}」完整详情`}
          aria-label={`打开 ${item.nameZh} 详情弹窗`}
          className={
            isAndroid
              ? 'inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] transition-colors active:bg-black/10 active:text-sky-700 dark:active:bg-white/10 dark:active:text-sky-300'
              : 'hidden size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] transition-colors hover:bg-black/[0.06] hover:text-sky-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] sm:inline-flex dark:hover:bg-white/10 dark:hover:text-sky-300'
          }
        >
          <Maximize2 className="size-3.5" />
        </button>
      </div>

      {/* 窄屏（< xl）行内原地展开预览抽屉 */}
      {isInlineExpanded && (
        <div className="border-t border-[var(--dex-border)]/60 bg-[var(--dex-panel-subtle)]/75 px-3.5 py-3 text-xs xl:hidden">
          <div className="flex flex-col gap-2.5">
            {/* 中英日副名 + 指标徽章 */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--dex-text-muted)]">
                {[item.nameJa, item.nameEn].filter(Boolean).join(' · ')}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {item.gen && item.gen > 0 && (
                  <span className="rounded-full border border-sky-300/70 bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-800 dark:border-sky-500/35 dark:bg-sky-500/15 dark:text-sky-200">
                    {getGenLabel(item.gen)}
                  </span>
                )}
                {typeof item.flingPower === 'number' && (
                  <span className="lg-num inline-flex items-center gap-1 rounded-full border border-orange-300/70 bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-orange-800 dark:border-orange-500/35 dark:bg-orange-500/15 dark:text-orange-200">
                    <Flame className="size-3" />
                    投掷 {item.flingPower}
                  </span>
                )}
              </div>
            </div>

            {/* 完整基础说明 */}
            <p className="leading-relaxed text-[var(--dex-text)]">{summaryText}</p>

            {/* 具体作用与机制详述（按品类动态命名标题） */}
            {showDistinctBattle && (
              <div className="rounded-2xl border border-sky-300/60 bg-sky-50/75 p-2.5 dark:border-sky-500/30 dark:bg-sky-950/35">
                <div className="mb-1 flex items-center gap-1 text-[11px] font-bold text-sky-900 dark:text-sky-200">
                  {item.category === 'battle' || item.category === 'berry' ? (
                    <Swords className="size-3" />
                  ) : item.category === 'evolution' ? (
                    <Sparkles className="size-3" />
                  ) : (
                    <Info className="size-3" />
                  )}
                  <span>{getItemEffectHeading(item.category)}</span>
                </div>
                <p className="leading-relaxed text-sky-950/90 dark:text-sky-100/90">
                  {item.battleEffect}
                </p>
              </div>
            )}

            {/* 树果参数简板 */}
            {item.berryInfo && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-emerald-300/60 bg-emerald-50/70 p-2.5 dark:border-emerald-500/30 dark:bg-emerald-950/30">
                {item.berryInfo.flavors?.map((flavor) => (
                  <span
                    key={flavor}
                    className="rounded-full border border-emerald-300/80 bg-white/80 px-2 py-0.5 text-[10px] font-semibold text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-900/50 dark:text-emerald-100"
                  >
                    {flavor}
                  </span>
                ))}
                {typeof item.berryInfo.growthHours === 'number' && (
                  <span className="lg-num text-[11px] text-emerald-900/85 dark:text-emerald-200">
                    成熟 {item.berryInfo.growthHours}h
                  </span>
                )}
                {item.berryInfo.confusedNatures?.length ? (
                  <span className="w-full text-[11px] font-medium text-amber-800 dark:text-amber-300">
                    易混乱性格：{item.berryInfo.confusedNatures.join(' / ')}
                  </span>
                ) : null}
              </div>
            )}

            {/* 获取途径紧凑速览 */}
            <ItemAcquisitionPanel
              mode="compact"
              item={item}
              acquisitions={acquisitions ?? null}
              acqStatus={acqStatus}
              onRetryLoad={onRetryAcquisitions}
              pokedexById={speciesById}
              onShopClick={onShopClick}
              onOpenFullDialog={() => onOpenDetailDialog(item.id)}
            />

            {/* 野生携带宝可梦速览 */}
            {inlineWildHolders.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-semibold text-[var(--dex-text-muted)]">
                  野生携带宝可梦（共 {inlineWildHolders.length} 条）
                </span>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {inlineWildHolders.slice(0, INLINE_WILD_LIMIT).map((holder, idx) => (
                    <Link
                      key={`${holder.pokemonId}-${holder.formKey ?? 'def'}-${idx}`}
                      to={buildFormDetailUrl(holder.paddedId, holder.formKey)}
                      className="flex items-center gap-2 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-2 py-1.5 transition-colors hover:border-sky-400/70"
                    >
                      <MediaImage
                        id={holder.mediaId}
                        fallbackId={holder.pokemonId}
                        variant="artwork"
                        alt={holder.nameZh}
                        className="size-7 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold text-[var(--dex-text)]">
                          {holder.nameZh}
                          {holder.formName ? ` · ${holder.formName}` : ''}
                        </div>
                        <div className="truncate text-[10px] text-[var(--dex-text-muted)]">
                          {holder.versions} · {holder.chance}
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {/* 底部快捷按钮 */}
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => onOpenDetailDialog(item.id)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-sky-400/75 bg-sky-500 px-3 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-sky-600"
              >
                <Maximize2 className="size-3" />
                查看完整弹窗
              </button>
              {item.category === 'evolution' && (
                <Link
                  to={`/evolutions?scope=all&q=${encodeURIComponent(item.nameZh)}`}
                  className="inline-flex items-center gap-1 rounded-full border border-violet-300/80 bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-800 hover:bg-violet-100 dark:border-violet-500/40 dark:bg-violet-500/15 dark:text-violet-200"
                >
                  <GitBranch className="size-3" />
                  查进化路线
                </Link>
              )}
              {onSelectCategory && (
                <button
                  type="button"
                  onClick={() => onSelectCategory(item.category)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
                >
                  <Filter className="size-3" />
                  只看{ITEM_CATEGORY_LABELS[item.category]}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
})

export function ItemListPreview({
  items,
  totalMatchedCount,
  offsetIndex,
  categoryTotalCounts,
  sortBy,
  hasQuery,
  onSortChange,
  onOpenDetailDialog,
  onSelectCategory,
  acquisitions = null,
  acqStatus = 'idle',
  currentGameVersion = null,
  onRetryAcquisitions,
  onShopClick,
  matchedHintFn,
}: ItemListPreviewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(() => items[0]?.id ?? null)
  const [inlineExpandedId, setInlineExpandedId] = useState<string | null>(null)
  const [pokedexIndex, setPokedexIndex] = useState<PokemonIndexItem[] | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const listContainerRef = useRef<HTMLDivElement>(null)
  const copyTimerRef = useRef<number | null>(null)
  const isAndroid = isAndroidApp()

  const effectiveSelectedId = useMemo(
    () => resolveEffectivePreviewId(items, selectedId),
    [items, selectedId],
  )

  const activeItemIndex = useMemo(() => {
    if (!effectiveSelectedId) return -1
    return items.findIndex((item) => item.id === effectiveSelectedId)
  }, [items, effectiveSelectedId])

  const activeItem = activeItemIndex >= 0 ? items[activeItemIndex] : null

  // 懒加载图鉴索引（用于野生携带宝可梦头像与中文名展示）
  useEffect(() => {
    let cancelled = false
    void loadPokedexIndex(false)
      .then((list) => {
        if (!cancelled) setPokedexIndex(list)
      })
      .catch(() => {
        // 索引读取失败时安全降级显示编号
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  // 键盘 ↑ / ↓ 快速巡览道具，Enter 打开完整弹窗（输入框与模态窗开启时静默放行）
  useEffect(() => {
    if (items.length === 0) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (isEditableElement(e.target) || hasOpenModalDialog()) return
      // 仅宽屏分栏模式下接管方向键巡览，避免移动端/单栏误抢滚动
      if (window.innerWidth < 1280) return

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const delta: -1 | 1 = e.key === 'ArrowDown' ? 1 : -1
        const nextId = resolveAdjacentPreviewId(items, effectiveSelectedId, delta)
        if (!nextId || nextId === effectiveSelectedId) return
        e.preventDefault()
        setSelectedId(nextId)
        const targetRow = listContainerRef.current?.querySelector<HTMLElement>(
          `[data-item-row-id="${CSS.escape(nextId)}"]`,
        )
        targetRow?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      } else if (e.key === 'Enter' && effectiveSelectedId) {
        // 如果焦点本身已经在某个 button/a 上，由其原生点击事件接管
        if (
          e.target instanceof HTMLElement &&
          e.target.closest('button, a, [role="button"], [role="radio"]')
        ) {
          return
        }
        e.preventDefault()
        onOpenDetailDialog(effectiveSelectedId)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [items, effectiveSelectedId, onOpenDetailDialog])

  const speciesById = useMemo(() => {
    const map = new Map<number, PokemonIndexItem>()
    if (!pokedexIndex) return map
    for (const sp of pokedexIndex) {
      map.set(sp.id, sp)
    }
    return map
  }, [pokedexIndex])

  const activeWildHolders = useMemo(
    () => resolveWildHoldersList(activeItem, speciesById),
    [activeItem, speciesById],
  )

  const showCategoryDividers = useMemo(
    () => shouldShowCategoryDividers(items, sortBy, hasQuery),
    [items, sortBy, hasQuery],
  )

  const sections = useMemo(() => {
    if (!showCategoryDividers) {
      return [{ category: items[0]?.category ?? ('other' as ItemCategory), items: [...items], startIndex: 0 }]
    }
    return groupItemsByCategory(items)
  }, [items, showCategoryDividers])

  const handleToggleInline = useCallback((itemId: string) => {
    setInlineExpandedId((prev) => (prev === itemId ? null : itemId))
  }, [])

  const handleStepPreview = useCallback(
    (delta: -1 | 1) => {
      const nextId = resolveAdjacentPreviewId(items, effectiveSelectedId, delta)
      if (!nextId || nextId === effectiveSelectedId) return
      setSelectedId(nextId)
      const targetRow = listContainerRef.current?.querySelector<HTMLElement>(
        `[data-item-row-id="${CSS.escape(nextId)}"]`,
      )
      targetRow?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    },
    [items, effectiveSelectedId],
  )

  const handleCopyItemName = useCallback(async (item: ItemEntry) => {
    const text = item.nameEn ? `${item.nameZh} (${item.nameEn})` : item.nameZh
    const copied = await copyTextSafely(text, item.nameZh)
    if (copied) {
      setCopiedId(item.id)
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1600)
      toast.success(`已复制：${text}`)
    } else {
      toast.error('复制失败，请手动选中复制')
    }
  }, [])

  const activeVisual = activeItem ? ITEM_CATEGORY_VISUALS[activeItem.category] : null
  const activeGlow = activeItem ? PREVIEW_CATEGORY_GLOW[activeItem.category] : 'rgba(14,165,233,0.16)'
  const activeShowDistinctBattle = Boolean(
    activeItem?.battleEffect &&
      activeItem.battleEffect.trim() &&
      activeItem.battleEffect.trim() !== activeItem.desc?.trim(),
  )

  return (
    <section
      aria-label="道具列表预览工作台"
      className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_395px] 2xl:grid-cols-[minmax(0,1fr)_425px]"
    >
      {/* 左侧：高密度可排序道具列表 */}
      <div
        ref={listContainerRef}
        className={
          isAndroid
            ? 'overflow-hidden rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95'
            : 'overflow-hidden rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/92 backdrop-blur-md'
        }
      >
        {/* 列表列头（桌面端直接点按排序） */}
        {isAndroid ? (
          <div className="flex items-center justify-between gap-2 border-b border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/90 px-3 py-2 text-[11px] font-semibold text-[var(--dex-text-muted)]">
            <span>道具列表（点行展开速览）</span>
            <span className="whitespace-nowrap">右侧图标看详情</span>
          </div>
        ) : (
          <div className="flex items-center gap-1 border-b border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/90 py-2.5 pr-2 sm:pr-3">
            <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 pr-1 pl-3 sm:gap-3 sm:pl-4 md:grid-cols-[minmax(195px,1.25fr)_minmax(0,1.55fr)_auto]">
              <div className="flex items-center gap-2 text-[11px] font-semibold text-[var(--dex-text-muted)]">
                <span>道具与分类</span>
                <span className="hidden rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 px-2 py-0.5 text-[10px] font-medium xl:inline-flex">
                  ↑ ↓ 切预览 · 双击大窗
                </span>
              </div>

              <div className="hidden text-[11px] font-semibold text-[var(--dex-text-muted)] md:block">
                核心效果摘要
              </div>

              <div className="hidden items-center gap-1 sm:grid sm:grid-cols-[44px_46px_48px_52px]">
                <SortColumnHeader label="世代" column="gen" sortBy={sortBy} onSortChange={onSortChange} />
                <SortColumnHeader label="投掷" column="fling" sortBy={sortBy} onSortChange={onSortChange} />
                <SortColumnHeader label="野生" column="wild" sortBy={sortBy} onSortChange={onSortChange} />
                <SortColumnHeader label="Boss" column="boss" sortBy={sortBy} onSortChange={onSortChange} />
              </div>

              <span className="text-[11px] font-semibold text-[var(--dex-text-muted)] sm:hidden">
                点击展开预览
              </span>
            </div>

            {/* 对齐右侧弹窗图标列 */}
            <span aria-hidden="true" className="hidden w-7 shrink-0 sm:inline-block" />
          </div>
        )}

        {/* 列表行体（支持分类分组头） */}
        <div role="list" aria-label="道具列表">
          {sections.map((section) => {
            const secVisual = ITEM_CATEGORY_VISUALS[section.category]
            const totalInCat = categoryTotalCounts?.[section.category]
            return (
              <div key={`${section.category}-${section.startIndex}`}>
                {showCategoryDividers && (
                  <div className="flex items-center justify-between gap-2 border-b border-[var(--dex-border)]/70 bg-black/[0.025] px-4 py-1.5 dark:bg-white/[0.035]">
                    <div className="flex items-center gap-2">
                      <span className={`size-2 rounded-full ${secVisual.dotClass}`} />
                      <span className="text-xs font-bold text-[var(--dex-text)]">
                        {ITEM_CATEGORY_LABELS[section.category]}
                      </span>
                      <span className="lg-num text-[11px] text-[var(--dex-text-muted)]">
                        {typeof totalInCat === 'number' && totalInCat !== section.items.length
                          ? `本页 ${section.items.length} / 共 ${totalInCat} 项`
                          : `共 ${section.items.length} 项`}
                      </span>
                    </div>
                    {onSelectCategory && (
                      <button
                        type="button"
                        onClick={() => onSelectCategory(section.category)}
                        className="inline-flex cursor-pointer items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-medium text-sky-700 transition-colors hover:bg-sky-500/10 dark:text-sky-300"
                      >
                        <span>仅看此分类</span>
                        <ChevronRight className="size-3" />
                      </button>
                    )}
                  </div>
                )}

                {section.items.map((item) => (
                  <ItemListRow
                    key={item.id}
                    item={item}
                    isSelected={effectiveSelectedId === item.id}
                    isInlineExpanded={inlineExpandedId === item.id}
                    speciesById={speciesById}
                    onSelect={setSelectedId}
                    onToggleInline={handleToggleInline}
                    onOpenDetailDialog={onOpenDetailDialog}
                    onSelectCategory={onSelectCategory}
                    acquisitions={acquisitions}
                    acqStatus={acqStatus}
                    currentGameVersion={currentGameVersion}
                    onRetryAcquisitions={onRetryAcquisitions}
                    onShopClick={onShopClick}
                    matchedHint={matchedHintFn ? matchedHintFn(item.id) : null}
                    prioritizePrice={sortBy === 'price-asc'}
                    isAndroid={isAndroid}
                  />
                ))}
              </div>
            )
          })}
        </div>
      </div>

      {/* 右侧：宽屏（xl+）吸顶实时道具预览卡（纯轻 DOM，0 玻璃嵌套） */}
      {activeItem && activeVisual && (
        <aside
          aria-label={`当前预览道具：${activeItem.nameZh}`}
          className="hidden xl:sticky xl:top-24 xl:flex xl:max-h-[calc(100vh-7.5rem)] xl:flex-col xl:overflow-hidden xl:rounded-3xl xl:border xl:border-[var(--dex-border)] xl:bg-[var(--dex-panel-bg)]/95 xl:shadow-lg xl:backdrop-blur-md"
        >
          {/* 顶部视觉舞台：柔和分类光晕 + 导航与操作 */}
          <div
            className="relative shrink-0 border-b border-[var(--dex-border)]/80 p-4"
            style={{
              backgroundImage: `radial-gradient(circle at 14% 18%, ${activeGlow}, transparent 68%)`,
            }}
          >
            {/* 顶部控制条：分类与世代 + 上下项切换 + 复制 + 放大弹窗 */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${activeVisual.badgeClass}`}
                >
                  <span className={`size-1.5 rounded-full ${activeVisual.dotClass}`} />
                  {ITEM_CATEGORY_LABELS[activeItem.category]}
                </span>
                {activeItem.gen && activeItem.gen > 0 && (
                  <span className="rounded-full border border-sky-300/80 bg-sky-50 px-2 py-0.5 text-[10.5px] font-semibold text-sky-800 dark:border-sky-500/35 dark:bg-sky-500/15 dark:text-sky-200">
                    {getGenLabel(activeItem.gen)}
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <span className="lg-num mr-0.5 font-mono text-[11px] text-[var(--dex-text-muted)]">
                  {offsetIndex + activeItemIndex + 1}/{totalMatchedCount}
                </span>
                <button
                  type="button"
                  disabled={activeItemIndex <= 0}
                  onClick={() => handleStepPreview(-1)}
                  title="预览上一项（↑）"
                  aria-label="预览上一项道具"
                  className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 text-[var(--dex-text)] transition-colors hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-35 dark:hover:bg-white/10"
                >
                  <ChevronLeft className="size-3.5" />
                </button>
                <button
                  type="button"
                  disabled={activeItemIndex >= items.length - 1}
                  onClick={() => handleStepPreview(1)}
                  title="预览下一项（↓）"
                  aria-label="预览下一项道具"
                  className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 text-[var(--dex-text)] transition-colors hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-35 dark:hover:bg-white/10"
                >
                  <ChevronRight className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyItemName(activeItem)}
                  title="复制道具中英文名"
                  aria-label={`复制道具 ${activeItem.nameZh} 名称`}
                  className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 text-[var(--dex-text-muted)] transition-colors hover:text-[var(--dex-text)]"
                >
                  {copiedId === activeItem.id ? (
                    <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* 图标大舞台 + 中英日名 */}
            <div className="mt-3.5 flex items-center gap-3.5">
              <ItemIcon
                itemId={activeItem.id}
                category={activeItem.category}
                size="lg"
                framed
                eager
                className="shrink-0 shadow-sm"
              />
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-extrabold tracking-tight text-[var(--dex-text)]">
                  {activeItem.nameZh}
                </h2>
                {(activeItem.nameJa || activeItem.nameEn) && (
                  <p className="mt-0.5 truncate text-xs text-[var(--dex-text-muted)]">
                    {[activeItem.nameJa, activeItem.nameEn].filter(Boolean).join(' · ')}
                  </p>
                )}
                {activeItem.subCategory &&
                  activeItem.subCategory !== ITEM_CATEGORY_LABELS[activeItem.category] && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--dex-text-muted)]">
                        {activeItem.subCategory}
                      </span>
                    </div>
                  )}
              </div>
            </div>

            {/* 别名行 */}
            {activeItem.aliases && activeItem.aliases.length > 0 && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--dex-text-muted)]">
                <Tag className="size-3 shrink-0 opacity-70" />
                <span>常用俗称 / 旧译：</span>
                {activeItem.aliases.map((alias) => (
                  <span
                    key={alias}
                    className="rounded-md border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 px-1.5 py-0.5 font-medium text-[var(--dex-text)]"
                  >
                    {alias}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* 中部可滚动预览详情体 */}
          <div className="dex-scroll flex flex-1 flex-col gap-3.5 overflow-y-auto p-4 text-xs">
            {/* 关键数据微指标网格（仅渲染有值项） */}
            {(typeof activeItem.flingPower === 'number' ||
              activeWildHolders.length > 0 ||
              (activeItem.usedByBossCount ?? 0) > 0) && (
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75 px-2.5 py-2 text-center">
                  <div className="flex items-center justify-center gap-1 text-[10.5px] text-[var(--dex-text-muted)]">
                    <Flame className="size-3 text-orange-500" />
                    <span>投掷威力</span>
                  </div>
                  <div className="lg-num mt-0.5 font-mono text-sm font-bold text-[var(--dex-text)]">
                    {typeof activeItem.flingPower === 'number' ? activeItem.flingPower : '—'}
                  </div>
                </div>
                <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75 px-2.5 py-2 text-center">
                  <div className="flex items-center justify-center gap-1 text-[10.5px] text-[var(--dex-text-muted)]">
                    <Backpack className="size-3 text-emerald-500" />
                    <span>野生可刷</span>
                  </div>
                  <div className="lg-num mt-0.5 font-mono text-sm font-bold text-[var(--dex-text)]">
                    {activeWildHolders.length > 0 ? `${activeWildHolders.length} 条` : '—'}
                  </div>
                </div>
                <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75 px-2.5 py-2 text-center">
                  <div className="flex items-center justify-center gap-1 text-[10.5px] text-[var(--dex-text-muted)]">
                    <Trophy className="size-3 text-amber-500" />
                    <span>Boss 携带</span>
                  </div>
                  <div className="lg-num mt-0.5 font-mono text-sm font-bold text-[var(--dex-text)]">
                    {(activeItem.usedByBossCount ?? 0) > 0 ? `${activeItem.usedByBossCount} 场` : '—'}
                  </div>
                </div>
              </div>
            )}

            {/* 基础效果说明 */}
            <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/65 p-3">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-[var(--dex-text-muted)]">
                <Sparkles className="size-3.5 text-sky-500" />
                <span>道具说明</span>
              </div>
              <p className="text-[13px] leading-relaxed text-[var(--dex-text)]">
                {activeItem.desc || activeItem.battleEffect || '暂无更多文字说明。'}
              </p>
            </div>

            {/* 具体作用与机制（按品类动态命名标题，与基础说明不同时独立高亮呈现） */}
            {activeShowDistinctBattle && (
              <div className="rounded-2xl border border-sky-300/70 bg-sky-50/75 p-3 dark:border-sky-500/35 dark:bg-sky-950/35">
                <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-sky-900 dark:text-sky-200">
                  {activeItem.category === 'battle' || activeItem.category === 'berry' ? (
                    <Swords className="size-3.5" />
                  ) : activeItem.category === 'evolution' ? (
                    <Sparkles className="size-3.5" />
                  ) : (
                    <Info className="size-3.5" />
                  )}
                  <span>{getItemEffectHeading(activeItem.category)}</span>
                </div>
                <p className="text-[12.5px] leading-relaxed text-sky-950/90 dark:text-sky-100/90">
                  {activeItem.battleEffect}
                </p>
              </div>
            )}

            {/* 树果专属参数与混乱预警 */}
            {activeItem.berryInfo && (
              <div className="flex flex-col gap-2 rounded-2xl border border-emerald-300/70 bg-emerald-50/65 p-3 dark:border-emerald-500/35 dark:bg-emerald-950/30">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-900 dark:text-emerald-200">
                    <Leaf className="size-3.5" />
                    树果属性与种植参数
                  </span>
                  {activeItem.berryInfo.naturalGiftType && (
                    <span className="inline-flex items-center gap-1">
                      <TypeBadge type={activeItem.berryInfo.naturalGiftType} size="sm" />
                      {typeof activeItem.berryInfo.naturalGiftPower === 'number' && (
                        <span className="lg-num text-[10.5px] font-bold text-emerald-900 dark:text-emerald-200">
                          {activeItem.berryInfo.naturalGiftPower}
                        </span>
                      )}
                    </span>
                  )}
                </div>

                {activeItem.berryInfo.flavors && activeItem.berryInfo.flavors.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    {activeItem.berryInfo.flavors.map((flavor) => (
                      <span
                        key={flavor}
                        className="rounded-full border border-emerald-300/80 bg-white/85 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-900/50 dark:text-emerald-100"
                      >
                        {flavor}
                      </span>
                    ))}
                  </div>
                )}

                {(typeof activeItem.berryInfo.growthHours === 'number' ||
                  typeof activeItem.berryInfo.maxYield === 'number') && (
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-emerald-900/90 dark:text-emerald-200">
                    {typeof activeItem.berryInfo.growthHours === 'number' && (
                      <span className="lg-num inline-flex items-center gap-1">
                        <Clock className="size-3" />
                        成熟 {activeItem.berryInfo.growthHours} 小时
                      </span>
                    )}
                    {typeof activeItem.berryInfo.maxYield === 'number' && (
                      <span className="lg-num inline-flex items-center gap-1">
                        <Sprout className="size-3" />
                        最多结 {activeItem.berryInfo.maxYield} 颗
                      </span>
                    )}
                  </div>
                )}

                {activeItem.berryInfo.confusedNatures &&
                  activeItem.berryInfo.confusedNatures.length > 0 && (
                    <div className="flex items-start gap-1.5 rounded-xl border border-amber-300/80 bg-amber-50/90 p-2 text-[11px] text-amber-950 dark:border-amber-500/40 dark:bg-amber-950/45 dark:text-amber-200">
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                      <div>
                        <span className="font-bold">半血混乱预警：</span>
                        <span>{activeItem.berryInfo.confusedNatures.join('、')} 性格服用后易混乱</span>
                      </div>
                    </div>
                  )}
              </div>
            )}

            {/* 获取途径聚焦版本速览 */}
            <ItemAcquisitionPanel
              mode="compact"
              item={activeItem}
              acquisitions={acquisitions}
              acqStatus={acqStatus}
              onRetryLoad={onRetryAcquisitions}
              pokedexById={speciesById}
              onShopClick={onShopClick}
              onOpenFullDialog={() => onOpenDetailDialog(activeItem.id)}
            />

            {/* 野生携带宝可梦速览 */}
            {activeWildHolders.length > 0 && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--dex-text)]">
                    <Backpack className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                    野生携带反查（{activeWildHolders.length} 条）
                  </span>
                  {activeWildHolders.length > PREVIEW_WILD_LIMIT && (
                    <button
                      type="button"
                      onClick={() => onOpenDetailDialog(activeItem.id)}
                      className="cursor-pointer text-[11px] font-semibold text-sky-700 hover:underline dark:text-sky-300"
                    >
                      查看全部 →
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {activeWildHolders.slice(0, PREVIEW_WILD_LIMIT).map((holder, idx) => (
                    <Link
                      key={`${holder.pokemonId}-${holder.formKey ?? 'def'}-${idx}`}
                      to={buildFormDetailUrl(holder.paddedId, holder.formKey)}
                      className="group/holder flex items-center gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75 p-2 transition-colors hover:border-sky-400/75 hover:bg-sky-500/[0.06]"
                    >
                      <MediaImage
                        id={holder.mediaId}
                        fallbackId={holder.pokemonId}
                        variant="artwork"
                        alt={holder.nameZh}
                        className="size-8 shrink-0 transition-transform duration-150 group-hover/holder:scale-105"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold text-[var(--dex-text)] group-hover/holder:text-sky-700 dark:group-hover/holder:text-sky-300">
                          {holder.nameZh}
                        </div>
                        <div className="truncate text-[10px] text-[var(--dex-text-muted)]">
                          {holder.chance} · {holder.versions}
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {/* 进化道具专属快捷跳转 */}
            {activeItem.category === 'evolution' && (
              <Link
                to={`/evolutions?scope=all&q=${encodeURIComponent(activeItem.nameZh)}`}
                className="flex items-center justify-between gap-2 rounded-2xl border border-violet-300/75 bg-violet-50/75 px-3 py-2.5 text-xs font-semibold text-violet-900 transition-colors hover:bg-violet-100/80 dark:border-violet-500/35 dark:bg-violet-950/35 dark:text-violet-200 dark:hover:bg-violet-950/55"
              >
                <span className="inline-flex items-center gap-1.5">
                  <GitBranch className="size-3.5" />
                  <span>查看「{activeItem.nameZh}」关联进化路线</span>
                </span>
                <ExternalLink className="size-3.5 shrink-0 opacity-75" />
              </Link>
            )}
          </div>

          {/* 底部固定操作栏 */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/75 px-4 py-3">
            {onSelectCategory ? (
              <button
                type="button"
                onClick={() => onSelectCategory(activeItem.category)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 py-1.5 text-xs font-medium text-[var(--dex-text-muted)] transition-colors hover:border-sky-400/60 hover:text-[var(--dex-text)]"
              >
                <Filter className="size-3.5" />
                <span>只看{ITEM_CATEGORY_LABELS[activeItem.category]}</span>
              </button>
            ) : (
              <span className="font-mono text-[11px] text-[var(--dex-text-muted)]">
                {activeItem.id}
              </span>
            )}

            <button
              type="button"
              onClick={() => onOpenDetailDialog(activeItem.id)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-sky-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
            >
              <Maximize2 className="size-3.5" />
              <span>展开完整弹窗</span>
            </button>
          </div>
        </aside>
      )}
    </section>
  )
}
