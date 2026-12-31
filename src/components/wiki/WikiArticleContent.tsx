import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  Compass,
  Copy,
  ExternalLink,
  FlaskConical,
  GitBranch,
  History,
  Layers,
  Lightbulb,
  MapPin,
  Package,
  Scale,
  Sigma,
  Sparkles,
  Swords,
  Table2,
  UserRound,
  Wrench,
} from 'lucide-react'
import { toast } from '@/components/liquid-glass/glass-toast'
import { useNatureDialog } from '@/components/NatureMatrixDialog'
import { copyTextSafely, openExternalUrlSafely } from '@/lib/androidNative'
import {
  openAbilityFromBridge,
  openItemFromBridge,
  openLocationFromBridge,
  openMoveFromBridge,
  openWikiFromBridge,
  type EncyclopediaHistoryItem,
} from '@/lib/encyclopediaBridge'
import { isAndroidApp } from '@/lib/platform'
import { buildFormDetailUrl } from '@/lib/pokemonSearch'
import { getCachedWikiIndex, getWikiCategoryMeta } from '@/lib/wikiLoader'
import type {
  WikiArticle,
  WikiCategoryId,
  WikiDifficulty,
  WikiEntityLink,
  WikiMetricChip,
  WikiVisualBlock,
} from '@/types/wiki'

export interface WikiArticleContentProps {
  article: WikiArticle
  mode?: 'page' | 'drawer'
  onNavigateRoute?: () => void
  onSelectWikiSlug?: (slug: string) => void
}

export const DIFFICULTY_BADGE_CLASS: Record<WikiDifficulty, string> = {
  入门: 'border-emerald-300/80 bg-emerald-50 text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-200',
  进阶: 'border-sky-300/80 bg-sky-50 text-sky-800 dark:border-sky-500/35 dark:bg-sky-500/15 dark:text-sky-200',
  对战实战:
    'border-rose-300/80 bg-rose-50 text-rose-800 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-200',
}

export const VISUAL_BLOCK_KIND_LABELS: Record<WikiVisualBlock['kind'], string> = {
  table: '速查表',
  ladder: '阶梯图',
  compare: '对比卡',
  formula: '公式框',
  flow: '流程图',
}

const METRIC_ACCENT_BAR_CLASS: Record<NonNullable<WikiMetricChip['tone']>, string> = {
  accent: 'bg-[var(--dex-accent)]',
  positive: 'bg-emerald-500 dark:bg-emerald-400',
  warning: 'bg-amber-500 dark:bg-amber-400',
  neutral: 'bg-[var(--dex-border)]',
}

const METRIC_VALUE_CLASS: Record<NonNullable<WikiMetricChip['tone']>, string> = {
  accent: 'text-[var(--dex-accent-text)]',
  positive: 'text-emerald-700 dark:text-emerald-300',
  warning: 'text-amber-700 dark:text-amber-300',
  neutral: 'text-[var(--dex-text)]',
}

const LADDER_TONE_META: Record<
  'high' | 'mid' | 'zero' | 'low',
  { rowClass: string; badgeClass: string; barClass: string }
> = {
  high: {
    rowClass:
      'border-emerald-300/70 bg-emerald-50/55 dark:border-emerald-500/30 dark:bg-emerald-500/10',
    badgeClass:
      'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-emerald-950',
    barClass: 'bg-emerald-500 dark:bg-emerald-400',
  },
  mid: {
    rowClass: 'border-sky-300/70 bg-sky-50/55 dark:border-sky-500/30 dark:bg-sky-500/10',
    badgeClass: 'bg-sky-600 text-white dark:bg-sky-400 dark:text-sky-950',
    barClass: 'bg-sky-500 dark:bg-sky-400',
  },
  zero: {
    rowClass: 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60',
    badgeClass: 'bg-[var(--dex-text-muted)] text-[var(--dex-panel-bg)]',
    barClass: 'bg-[var(--dex-border)]',
  },
  low: {
    rowClass: 'border-rose-300/70 bg-rose-50/55 dark:border-rose-500/30 dark:bg-rose-500/10',
    badgeClass: 'bg-rose-600 text-white dark:bg-rose-400 dark:text-rose-950',
    barClass: 'bg-rose-500 dark:bg-rose-400',
  },
}

const ENTITY_KIND_META: Record<WikiEntityLink['kind'], { prefix: string; icon: ReactNode }> = {
  ability: { prefix: '特性', icon: <Sparkles className="size-3.5 shrink-0" /> },
  move: { prefix: '招式', icon: <Swords className="size-3.5 shrink-0" /> },
  item: { prefix: '道具', icon: <Package className="size-3.5 shrink-0" /> },
  pokemon: { prefix: '宝可梦', icon: <UserRound className="size-3.5 shrink-0" /> },
  location: { prefix: '地点', icon: <MapPin className="size-3.5 shrink-0" /> },
  'nature-dialog': { prefix: '性格', icon: <Compass className="size-3.5 shrink-0" /> },
  wiki: { prefix: '词条', icon: <BookOpen className="size-3.5 shrink-0" /> },
  route: { prefix: '工具', icon: <Wrench className="size-3.5 shrink-0" /> },
}

export function WikiCategoryBadge({
  category,
  className = '',
}: {
  category: WikiCategoryId
  className?: string
}) {
  const meta = getWikiCategoryMeta(category)
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${meta.accentClass} ${className}`}
    >
      {meta.shortLabel}
    </span>
  )
}

function getBlockHeaderIcon(kind: WikiVisualBlock['kind']): ReactNode {
  switch (kind) {
    case 'table':
      return <Table2 className="size-4 shrink-0 text-[var(--dex-accent-text)]" />
    case 'ladder':
      return <Layers className="size-4 shrink-0 text-[var(--dex-accent-text)]" />
    case 'compare':
      return <Scale className="size-4 shrink-0 text-[var(--dex-accent-text)]" />
    case 'formula':
      return <Sigma className="size-4 shrink-0 text-[var(--dex-accent-text)]" />
    case 'flow':
      return <GitBranch className="size-4 shrink-0 text-[var(--dex-accent-text)]" />
  }
}

function StageDivider({
  id,
  number,
  title,
  badge,
}: {
  id?: string
  number: string
  title: string
  badge: string
}) {
  return (
    <div id={id} className="scroll-mt-20 flex items-center gap-2.5 pt-1">
      <span className="lg-num inline-flex shrink-0 items-center rounded-md border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[var(--dex-accent-text)]">
        {number}
      </span>
      <h2 className="shrink-0 text-[13.5px] font-bold tracking-tight text-[var(--dex-text)] sm:text-[15px]">
        {title}
      </h2>
      <span aria-hidden className="h-px min-w-4 flex-1 bg-[var(--dex-border)]/75" />
      <span className="shrink-0 rounded-full border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/65 px-2 py-0.5 text-[10.5px] font-medium whitespace-nowrap text-[var(--dex-text-muted)]">
        {badge}
      </span>
    </div>
  )
}

function getValidCompactRowIndices(
  indices: number[] | undefined,
  totalRows: number,
): number[] {
  if (!Array.isArray(indices) || indices.length === 0 || totalRows <= 0) return []
  const seen = new Set<number>()
  const valid: number[] = []
  for (const idx of indices) {
    if (typeof idx === 'number' && Number.isInteger(idx) && idx >= 0 && idx < totalRows && !seen.has(idx)) {
      seen.add(idx)
      valid.push(idx)
    }
  }
  return valid
}

function WikiTableBlock({
  articleId,
  block,
}: {
  articleId: string
  block: Extract<WikiVisualBlock, { kind: 'table' }>
}) {
  const [showAllRows, setShowAllRows] = useState(false)

  useEffect(() => {
    setShowAllRows(false)
  }, [articleId, block.title])

  const validCompactIndices = useMemo(
    () => getValidCompactRowIndices(block.compactRowIndices, block.rows.length),
    [block.compactRowIndices, block.rows.length],
  )
  const canToggleCompact =
    validCompactIndices.length > 0 && validCompactIndices.length < block.rows.length

  const displayRows = useMemo(() => {
    if (canToggleCompact && !showAllRows) {
      return validCompactIndices.map((originalIdx) => ({
        row: block.rows[originalIdx],
        originalIdx,
      }))
    }
    return block.rows.map((row, originalIdx) => ({ row, originalIdx }))
  }, [block.rows, canToggleCompact, showAllRows, validCompactIndices])

  return (
    <section className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3.5 sm:p-4">
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {getBlockHeaderIcon(block.kind)}
          <h3 className="text-sm font-bold text-[var(--dex-text)] sm:text-[15px]">{block.title}</h3>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {canToggleCompact && (
            <div
              role="group"
              aria-label="表格显示范围切换"
              className="inline-flex rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/80 p-0.5 text-[11px]"
            >
              <button
                type="button"
                aria-pressed={!showAllRows}
                onClick={() => setShowAllRows(false)}
                className={`lg-num min-h-6 cursor-pointer rounded-full px-2.5 font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#3291FF] ${
                  !showAllRows
                    ? 'bg-[var(--dex-panel-bg)] font-semibold text-[var(--dex-text)] shadow-2xs'
                    : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                常用 {validCompactIndices.length} 项
              </button>
              <button
                type="button"
                aria-pressed={showAllRows}
                onClick={() => setShowAllRows(true)}
                className={`lg-num min-h-6 cursor-pointer rounded-full px-2.5 font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#3291FF] ${
                  showAllRows
                    ? 'bg-[var(--dex-panel-bg)] font-semibold text-[var(--dex-text)] shadow-2xs'
                    : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                完整全部 {block.rows.length} 项
              </button>
            </div>
          )}
          <span className="shrink-0 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--dex-text-muted)]">
            {VISUAL_BLOCK_KIND_LABELS[block.kind]}
          </span>
        </div>
      </div>

      {block.intro && (
        <p className="lg-num mb-3 text-xs leading-relaxed text-[var(--dex-text-muted)] sm:text-[12.5px]">
          {block.intro}
        </p>
      )}

      <div className="dex-table-scroll rounded-xl border border-[var(--dex-border)]/80">
        <table className="w-full min-w-[440px] border-collapse text-left text-xs sm:text-[13px]">
          <thead>
            <tr className="border-b border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]">
              {block.columns.map((col, colIdx) => (
                <th
                  key={`col-${colIdx}`}
                  className="px-3 py-2 font-semibold whitespace-nowrap text-[var(--dex-text)]"
                >
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--dex-border)]/65">
            {displayRows.map(({ row, originalIdx }, displayIdx) => {
              const isHighlighted = block.highlightRowIndex === originalIdx
              return (
                <tr
                  key={`row-${originalIdx}`}
                  data-highlight={isHighlighted ? 'true' : undefined}
                  className={
                    isHighlighted
                      ? 'bg-[var(--dex-accent-soft)]'
                      : displayIdx % 2 === 1
                        ? 'bg-[var(--dex-panel-subtle)]/40'
                        : 'bg-[var(--dex-panel-bg)]'
                  }
                >
                  {row.map((cell, cellIdx) => (
                    <td
                      key={`cell-${originalIdx}-${cellIdx}`}
                      className={`lg-num px-3 py-2 align-top leading-relaxed ${
                        cellIdx === 0
                          ? `font-semibold whitespace-nowrap ${
                              isHighlighted
                                ? 'text-[var(--dex-accent-text)]'
                                : 'text-[var(--dex-text)]'
                            }`
                          : isHighlighted
                            ? 'font-medium text-[var(--dex-text)]'
                            : 'text-[var(--dex-text-muted)]'
                      }`}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {block.footnote && (
        <p className="lg-num mt-2.5 text-[11.5px] leading-relaxed text-[var(--dex-text-muted)]">
          {block.footnote}
        </p>
      )}
    </section>
  )
}

function renderVisualBlock(
  articleId: string,
  block: WikiVisualBlock,
  idx: number,
  isDrawer: boolean,
): ReactNode {
  if (block.kind === 'table') {
    return (
      <WikiTableBlock
        key={`block-${idx}-${block.title}`}
        articleId={articleId}
        block={block}
      />
    )
  }

  const header = (
    <div className="mb-2.5 flex items-center gap-2">
      {getBlockHeaderIcon(block.kind)}
      <h3 className="text-sm font-bold text-[var(--dex-text)] sm:text-[15px]">{block.title}</h3>
      <span className="ml-auto shrink-0 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--dex-text-muted)]">
        {VISUAL_BLOCK_KIND_LABELS[block.kind]}
      </span>
    </div>
  )

  if (block.kind === 'ladder') {
    return (
      <section
        key={`block-${idx}-${block.title}`}
        className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3.5 sm:p-4"
      >
        {header}
        {block.intro && (
          <p className="lg-num mb-3 text-xs leading-relaxed text-[var(--dex-text-muted)] sm:text-[12.5px]">
            {block.intro}
          </p>
        )}
        <div className="flex flex-col gap-2">
          {block.tiers.map((tier, tierIdx) => {
            const tone = LADDER_TONE_META[tier.tone ?? 'zero']
            return (
              <div
                key={`tier-${tierIdx}-${tier.badge}`}
                className={`relative flex flex-col gap-2 overflow-hidden rounded-xl border py-2.5 pr-3 pl-4 sm:flex-row sm:items-start sm:gap-3 ${tone.rowClass}`}
              >
                <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${tone.barClass}`} />
                <span
                  className={`lg-num inline-flex min-w-12 shrink-0 items-center justify-center self-start rounded-lg px-2 py-0.5 font-mono text-xs font-bold ${tone.badgeClass}`}
                >
                  {tier.badge}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[var(--dex-text)] sm:text-[13px]">
                    {tier.label}
                  </p>
                  {tier.examples.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {tier.examples.map((ex, exIdx) => (
                        <span
                          key={`ex-${exIdx}-${ex}`}
                          className="rounded-full border border-[var(--dex-border)]/80 bg-[var(--dex-panel-bg)] px-2 py-0.5 text-[11px] text-[var(--dex-text-muted)]"
                        >
                          {ex}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
        {block.footnote && (
          <p className="lg-num mt-2.5 text-[11.5px] leading-relaxed text-[var(--dex-text-muted)]">
            {block.footnote}
          </p>
        )}
      </section>
    )
  }

  if (block.kind === 'compare') {
    const colGridClass = isDrawer
      ? block.items.length >= 2
        ? 'grid-cols-1 sm:grid-cols-2'
        : 'grid-cols-1'
      : block.items.length >= 3
        ? 'grid-cols-1 md:grid-cols-3'
        : block.items.length === 2
          ? 'grid-cols-1 md:grid-cols-2'
          : 'grid-cols-1'

    return (
      <section
        key={`block-${idx}-${block.title}`}
        className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3.5 sm:p-4"
      >
        {header}
        {block.intro && (
          <p className="lg-num mb-3 text-xs leading-relaxed text-[var(--dex-text-muted)] sm:text-[12.5px]">
            {block.intro}
          </p>
        )}
        <div className={`grid gap-2.5 ${colGridClass}`}>
          {block.items.map((item, itemIdx) => (
            <div
              key={`cmp-${itemIdx}-${item.heading}`}
              className="flex flex-col gap-2 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--dex-border)]/70 pb-2">
                <h4 className="text-xs font-bold text-[var(--dex-text)] sm:text-[13.5px]">
                  {item.heading}
                </h4>
                {item.badge && (
                  <span className="lg-num rounded-full border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--dex-accent-text)]">
                    {item.badge}
                  </span>
                )}
              </div>
              <ul className="flex flex-col gap-1.5 text-xs leading-relaxed text-[var(--dex-text-muted)] sm:text-[12.5px]">
                {item.points.map((pt, ptIdx) => (
                  <li key={`pt-${ptIdx}`} className="flex items-start gap-2">
                    <span
                      aria-hidden
                      className="mt-2 size-1.5 shrink-0 rounded-full bg-[var(--dex-accent)]/75"
                    />
                    <span className="lg-num flex-1">{pt}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        {block.footnote && (
          <p className="lg-num mt-2.5 text-[11.5px] leading-relaxed text-[var(--dex-text-muted)]">
            {block.footnote}
          </p>
        )}
      </section>
    )
  }

  if (block.kind === 'formula') {
    return (
      <section
        key={`block-${idx}-${block.title}`}
        className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3.5 sm:p-4"
      >
        {header}
        {block.plainSummary && (
          <div className="mb-2.5 flex flex-col gap-1.5 rounded-xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/40 px-3.5 py-2.5 sm:flex-row sm:items-start sm:gap-2.5">
            <span className="inline-flex w-fit shrink-0 items-center rounded-md border border-[var(--dex-accent-border)] bg-[var(--dex-panel-bg)] px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap text-[var(--dex-accent-text)]">
              公式人话版
            </span>
            <p className="lg-num min-w-0 flex-1 text-xs leading-[1.68] text-[var(--dex-text)] sm:text-[13px]">
              {block.plainSummary}
            </p>
          </div>
        )}
        <div className="dex-table-scroll rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 px-4 py-3">
          <code className="lg-num block font-mono text-xs font-semibold leading-relaxed text-[var(--dex-text)] sm:text-[13.5px]">
            {block.expression}
          </code>
        </div>
        {block.variables.length > 0 && (
          <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {block.variables.map((v, vIdx) => (
              <div
                key={`var-${vIdx}-${v.symbol}`}
                className="flex items-start gap-2.5 rounded-xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/45 px-3 py-2"
              >
                <dt className="lg-num shrink-0 rounded-md border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[var(--dex-accent-text)]">
                  {v.symbol}
                </dt>
                <dd className="lg-num min-w-0 flex-1 text-xs leading-relaxed text-[var(--dex-text-muted)]">
                  {v.meaning}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {block.note && (
          <p className="lg-num mt-2.5 text-[11.5px] leading-relaxed text-[var(--dex-text-muted)]">
            {block.note}
          </p>
        )}
      </section>
    )
  }

  // flow 流程步骤条
  return (
    <section
      key={`block-${idx}-${block.title}`}
      className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3.5 sm:p-4"
    >
      {header}
      {block.intro && (
        <p className="lg-num mb-3 text-xs leading-relaxed text-[var(--dex-text-muted)] sm:text-[12.5px]">
          {block.intro}
        </p>
      )}
      <ol className="relative flex flex-col gap-2.5">
        {block.steps.map((step, sIdx) => {
          const isLast = sIdx === block.steps.length - 1
          return (
            <li key={`step-${sIdx}-${step.order}`} className="relative flex gap-3">
              <div className="flex shrink-0 flex-col items-center">
                <span className="lg-num inline-flex size-6 items-center justify-center rounded-full border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] font-mono text-[11px] font-bold text-[var(--dex-accent-text)]">
                  {step.order}
                </span>
                {!isLast && (
                  <span aria-hidden className="mt-1 w-px flex-1 bg-[var(--dex-border)]" />
                )}
              </div>
              <div className={`min-w-0 flex-1 ${isLast ? '' : 'pb-1.5'}`}>
                <p className="text-xs font-bold text-[var(--dex-text)] sm:text-[13.5px]">
                  {step.title}
                </p>
                <p className="lg-num mt-0.5 text-xs leading-relaxed text-[var(--dex-text-muted)] sm:text-[12.5px]">
                  {step.detail}
                </p>
              </div>
            </li>
          )
        })}
      </ol>
      {block.footnote && (
        <p className="lg-num mt-2.5 text-[11.5px] leading-relaxed text-[var(--dex-text-muted)]">
          {block.footnote}
        </p>
      )}
    </section>
  )
}

function getSafeExternalUrl(url: string): string | null {
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString()
    }
    return null
  } catch {
    return null
  }
}

/**
 * 知识百科三阶渐进阅读正文渲染组件（页面态与速览抽屉共用）。
 * 性能铁律：原生轻 DOM + --dex-* 皮肤语义 Token，零 backdrop-blur 堆砌，零 WebGL 玻璃嵌套。
 */
export function WikiArticleContent({
  article,
  mode = 'page',
  onNavigateRoute,
  onSelectWikiSlug,
}: WikiArticleContentProps) {
  const navigate = useNavigate()
  const { openNatureMatrix } = useNatureDialog()
  const anchorPrefix = useId().replace(/:/g, '')
  const isDrawer = mode === 'drawer'
  const isAndroid = isAndroidApp()
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setCopied(false)
  }, [article.id])

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1800)
    return () => window.clearTimeout(timer)
  }, [copied])

  const pushFrom = useMemo<EncyclopediaHistoryItem>(
    () => ({
      kind: 'wiki',
      name: article.title,
      wikiSlug: article.id,
    }),
    [article.id, article.title],
  )

  const handleCopySummary = async () => {
    const text = `${article.title}：${article.tldr}`
    const ok = await copyTextSafely(text, article.title)
    if (ok) {
      setCopied(true)
      toast.success('已复制词条摘要', { description: article.title })
    } else {
      toast.error('复制失败，请手动选中摘要文本')
    }
  }

  const handleEntityClick = (entity: WikiEntityLink) => {
    switch (entity.kind) {
      case 'ability':
        openAbilityFromBridge(entity.nameZh, { pushFrom })
        break
      case 'move':
        openMoveFromBridge(entity.nameZh, { pushFrom })
        break
      case 'item':
        openItemFromBridge(entity.nameZh, { pushFrom })
        break
      case 'location':
        openLocationFromBridge(entity.locationId, { pushFrom })
        break
      case 'nature-dialog':
        if (isDrawer) {
          onNavigateRoute?.()
        }
        openNatureMatrix({ selectedNature: entity.selectedNature })
        break
      case 'wiki':
        if (!isDrawer && onSelectWikiSlug) {
          onSelectWikiSlug(entity.slug)
        } else {
          openWikiFromBridge(entity.slug, { pushFrom })
        }
        break
      case 'pokemon': {
        const paddedId = String(entity.pokemonId).padStart(4, '0')
        navigate(buildFormDetailUrl(paddedId, entity.formKey))
        onNavigateRoute?.()
        break
      }
      case 'route':
        navigate(entity.to)
        onNavigateRoute?.()
        break
    }
  }

  const relatedArticles = useMemo(() => {
    if (!article.relatedArticleIds.length) return []
    const cached = getCachedWikiIndex()
    const indexMap = new Map(cached?.items.map((item) => [item.id, item]) ?? [])
    return article.relatedArticleIds.map((id) => {
      const meta = indexMap.get(id)
      return {
        id,
        title: meta?.title ?? id,
        category: meta?.category,
        tldr: meta?.tldr,
      }
    })
  }, [article.relatedArticleIds])

  const metricsGridClass = isDrawer
    ? 'grid-cols-2'
    : article.keyMetrics.length === 3
      ? 'grid-cols-2 sm:grid-cols-3'
      : 'grid-cols-2 sm:grid-cols-4'

  const hasStage2 = article.coreSummary.length > 0 || article.visualBlocks.length > 0
  const hasStage3 =
    article.practicalCases.length > 0 ||
    article.mythsAndExceptions.length > 0 ||
    Boolean(article.deepNotes?.length)
  const hasStage4 =
    article.genChanges.length > 0 ||
    article.relatedEntities.length > 0 ||
    relatedArticles.length > 0 ||
    article.citations.length > 0

  const stageIds = {
    overview: `${anchorPrefix}-stage-1`,
    breakdown: `${anchorPrefix}-stage-2`,
    practice: `${anchorPrefix}-stage-3`,
    historyAndLinks: `${anchorPrefix}-stage-4`,
  }

  const anchorItems = [
    { id: stageIds.overview, label: '① 秒懂', visible: true },
    { id: stageIds.breakdown, label: '② 拆解速查', visible: hasStage2 },
    { id: stageIds.practice, label: '③ 实战避坑', visible: hasStage3 },
    { id: stageIds.historyAndLinks, label: '④ 历代与联动', visible: hasStage4 },
  ].filter((item) => item.visible)

  const scrollToSection = (sectionId: string) => {
    const target = document.getElementById(sectionId)
    if (!target) return
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    target.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'start' })
  }

  const archiveDate = article.citations[0]?.archiveDate ?? '2026-09'
  const TitleTag = isDrawer ? 'h2' : 'h1'

  return (
    <article className={`flex flex-col ${isDrawer ? 'gap-4' : 'gap-5'}`}>
      {/* 1. 头部身份栏 */}
      <header className="flex flex-col gap-2.5 border-b border-[var(--dex-border)]/75 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <WikiCategoryBadge category={article.category} />
            <span
              className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${DIFFICULTY_BADGE_CLASS[article.difficulty]}`}
            >
              {article.difficulty}
            </span>
            {article.featured && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-[var(--dex-accent-text)]">
                <Sparkles className="size-3" />
                精选
              </span>
            )}
            <span className="lg-num rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[11px] text-[var(--dex-text-muted)]">
              {article.ruleBaseline}
            </span>
          </div>

          <button
            type="button"
            onClick={() => void handleCopySummary()}
            aria-label="复制词条一句话摘要"
            className="inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 text-xs font-medium text-[var(--dex-text-muted)] transition-colors hover:border-[var(--dex-accent)] hover:text-[var(--dex-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
          >
            {copied ? (
              <>
                <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="text-emerald-700 dark:text-emerald-300">已复制</span>
              </>
            ) : (
              <>
                <Copy className="size-3.5" />
                <span>复制摘要</span>
              </>
            )}
          </button>
        </div>

        <div>
          <TitleTag
            className={`font-bold tracking-tight text-[var(--dex-text)] ${
              isDrawer ? 'text-xl leading-snug' : 'text-2xl leading-tight sm:text-[28px]'
            }`}
          >
            {article.title}
          </TitleTag>
          {article.subtitle && (
            <p className="mt-1 text-sm leading-relaxed text-[var(--dex-text-muted)]">
              {article.subtitle}
            </p>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--dex-text-muted)]">
            {(article.nameJa || article.nameEn) && (
              <span>
                {[article.nameJa, article.nameEn].filter(Boolean).join(' · ')}
              </span>
            )}
            {article.aliases.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[11px] opacity-75">别名：</span>
                {article.aliases.slice(0, 6).map((alias) => (
                  <span
                    key={alias}
                    className="rounded-md bg-[var(--dex-panel-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--dex-text-muted)]"
                  >
                    {alias}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* 顶部轻量页内锚点条（仅页面态显示，抽屉隐藏） */}
      {!isDrawer && anchorItems.length > 1 && (
        <nav
          aria-label="词条章节导航"
          className="android-no-scrollbar -mx-0.5 flex items-center gap-2 overflow-x-auto px-0.5 py-0.5"
        >
          {anchorItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => scrollToSection(item.id)}
              className="inline-flex min-h-8 shrink-0 cursor-pointer items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/65 px-3 text-xs font-medium whitespace-nowrap text-[var(--dex-text-muted)] transition-colors hover:border-[var(--dex-accent)] hover:bg-[var(--dex-panel-bg)] hover:text-[var(--dex-accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
            >
              {item.label}
            </button>
          ))}
        </nav>
      )}

      {/* ==================== 第一阶：大白话秒懂 ==================== */}
      <section aria-label="大白话秒懂" className="flex flex-col gap-3">
        <StageDivider
          id={stageIds.overview}
          number="01"
          title="大白话秒懂"
          badge="入门必看"
        />

        {/* 人话导语卡 */}
        <div className="relative overflow-hidden rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/50 py-3.5 pr-4 pl-5 sm:py-4 sm:pr-5 sm:pl-6">
          <span aria-hidden className="absolute inset-y-0 left-0 w-1 bg-[var(--dex-accent)]" />
          <p className="lg-num text-[14.5px] leading-[1.74] font-medium text-[var(--dex-text)] sm:text-[15.5px]">
            {article.tldr}
          </p>
        </div>

        {/* 「游戏里你会看到什么」画面对照条 */}
        {article.quickExamples && article.quickExamples.length > 0 && (
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-bold tracking-wide text-[var(--dex-text-muted)]">
              游戏里你会看到什么
            </h3>
            <ul className="flex flex-col gap-2">
              {article.quickExamples.map((ex, idx) => (
                <li
                  key={`qex-${idx}-${ex.scene}`}
                  className={`flex flex-col gap-1.5 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3.5 py-2.5 ${
                    isDrawer ? '' : 'md:flex-row md:items-start md:gap-2.5'
                  }`}
                >
                  <div
                    className={`flex min-w-0 items-start gap-2 ${
                      isDrawer ? '' : 'md:max-w-[46%] md:shrink-0'
                    }`}
                  >
                    {ex.badge && (
                      <span className="mt-0.5 inline-flex shrink-0 items-center rounded-md border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap text-[var(--dex-accent-text)]">
                        {ex.badge}
                      </span>
                    )}
                    <span className="lg-num min-w-0 text-xs leading-relaxed text-[var(--dex-text-muted)] sm:text-[13px]">
                      {ex.scene}
                    </span>
                  </div>
                  {!isDrawer && (
                    <ArrowRight
                      aria-hidden
                      className="mt-1 hidden size-3.5 shrink-0 text-[var(--dex-text-muted)]/70 md:block"
                    />
                  )}
                  <p className="lg-num flex min-w-0 flex-1 items-baseline gap-1.5 text-xs leading-relaxed font-semibold text-[var(--dex-text)] sm:text-[13px]">
                    <span
                      aria-hidden
                      className={`shrink-0 text-[var(--dex-text-muted)] ${isDrawer ? '' : 'md:hidden'}`}
                    >
                      →
                    </span>
                    <span className="min-w-0 flex-1">{ex.effect}</span>
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* 直觉数字卡（独立排布，顶部语义色细线） */}
        {article.keyMetrics.length > 0 && (
          <div className={`grid gap-2.5 ${metricsGridClass}`}>
            {article.keyMetrics.map((metric, idx) => {
              const tone = metric.tone ?? 'neutral'
              return (
                <div
                  key={`metric-${idx}-${metric.label}`}
                  className="relative flex flex-col overflow-hidden rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3.5 py-2.5"
                >
                  <span
                    aria-hidden
                    className={`absolute inset-x-0 top-0 h-0.5 ${METRIC_ACCENT_BAR_CLASS[tone]}`}
                  />
                  <span className="text-[11px] font-medium text-[var(--dex-text-muted)]">
                    {metric.label}
                  </span>
                  <span
                    className={`lg-num mt-0.5 font-mono text-[15px] font-bold tracking-tight sm:text-base ${METRIC_VALUE_CLASS[tone]}`}
                  >
                    {metric.value}
                  </span>
                  {metric.hint && (
                    <span className="mt-0.5 text-[10.5px] leading-snug text-[var(--dex-text-muted)]">
                      {metric.hint}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* ==================== 第二阶：拆解机制与精确速查 ==================== */}
      {hasStage2 && (
        <section aria-label="拆解机制与精确速查" className="flex flex-col gap-3.5">
          <StageDivider
            id={stageIds.breakdown}
            number="02"
            title="拆解机制与精确速查"
            badge="进阶核心"
          />

          {/* 分步拆解卡片（兼容 string | WikiCorePoint） */}
          {article.coreSummary.length > 0 && (
            <ol className="flex flex-col gap-2.5">
              {article.coreSummary.map((point, idx) => (
                <li
                  key={`summary-${idx}`}
                  className="flex items-start gap-3 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3.5 py-3"
                >
                  <span className="lg-num mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-[var(--dex-panel-subtle)] font-mono text-[11px] font-bold text-[var(--dex-accent-text)]">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  {typeof point === 'string' ? (
                    <p className="lg-num min-w-0 flex-1 text-[13.5px] leading-[1.7] text-[var(--dex-text)]">
                      {point}
                    </p>
                  ) : (
                    <div className="min-w-0 flex-1">
                      <h3 className="lg-num text-[13.5px] leading-snug font-bold text-[var(--dex-text)] sm:text-[14.5px]">
                        {point.heading}
                      </h3>
                      <p className="lg-num mt-1 text-[13px] leading-[1.7] text-[var(--dex-text-muted)] sm:text-[13.5px]">
                        {point.detail}
                      </p>
                      {point.ruleOfThumb && (
                        <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/55 px-2.5 py-1.5 text-xs leading-relaxed text-[var(--dex-text)]">
                          <Lightbulb
                            aria-hidden
                            className="mt-0.5 size-3.5 shrink-0 text-[var(--dex-accent-text)]"
                          />
                          <span className="shrink-0 font-semibold whitespace-nowrap text-[var(--dex-accent-text)]">
                            记忆口诀
                          </span>
                          <span className="lg-num min-w-0 flex-1 text-[var(--dex-text)]">
                            {point.ruleOfThumb}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}

          {/* 总心法提示条 */}
          {article.mentalModel && (
            <div className="flex items-start gap-2.5 rounded-xl border border-[var(--dex-accent-border)]/70 bg-[var(--dex-panel-subtle)]/55 px-3.5 py-2.5">
              <Lightbulb
                aria-hidden
                className="mt-0.5 size-4 shrink-0 text-[var(--dex-accent-text)]"
              />
              <p className="lg-num min-w-0 flex-1 text-xs leading-[1.68] text-[var(--dex-text)] sm:text-[13px]">
                <span className="mr-1.5 font-bold text-[var(--dex-accent-text)]">读表心法：</span>
                {article.mentalModel}
              </p>
            </div>
          )}

          {/* 结构化视觉块 */}
          {article.visualBlocks.length > 0 && (
            <div className="flex flex-col gap-3.5">
              {article.visualBlocks.map((block, idx) =>
                renderVisualBlock(article.id, block, idx, isDrawer),
              )}
            </div>
          )}
        </section>
      )}

      {/* ==================== 第三阶：实战、避坑与高阶深挖 ==================== */}
      {hasStage3 && (
        <section aria-label="实战、避坑与高阶深挖" className="flex flex-col gap-3.5">
          <StageDivider
            id={stageIds.practice}
            number="03"
            title="实战、避坑与高阶深挖"
            badge="对战进阶"
          />

          {/* 实战应用卡 */}
          {article.practicalCases.length > 0 && (
            <div className="flex flex-col gap-2.5">
              <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--dex-text)] sm:text-[15px]">
                <Swords className="size-4 text-[var(--dex-accent-text)]" />
                实战应用
              </h3>
              <div
                className={`grid gap-2.5 ${
                  isDrawer
                    ? 'grid-cols-1'
                    : article.practicalCases.length === 3
                      ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
                      : article.practicalCases.length > 1
                        ? 'grid-cols-1 md:grid-cols-2'
                        : 'grid-cols-1'
                }`}
              >
                {article.practicalCases.map((item, idx) => (
                  <div
                    key={`case-${idx}-${item.title}`}
                    className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3.5"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="shrink-0 rounded-full border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--dex-accent-text)]">
                        {item.tag}
                      </span>
                      <h4 className="text-sm font-bold text-[var(--dex-text)]">{item.title}</h4>
                    </div>
                    <p className="lg-num text-xs leading-[1.68] text-[var(--dex-text-muted)] sm:text-[13px]">
                      {item.summary}
                    </p>
                    {item.entities && item.entities.length > 0 && (
                      <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
                        {item.entities.map((entity, eIdx) => {
                          const meta = ENTITY_KIND_META[entity.kind]
                          return (
                            <button
                              key={`case-ent-${idx}-${eIdx}-${entity.label}`}
                              type="button"
                              onClick={() => handleEntityClick(entity)}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--dex-text)] transition-colors hover:border-[var(--dex-accent)] hover:text-[var(--dex-accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
                            >
                              {meta.icon}
                              <span>{entity.label}</span>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 常见误区与反直觉例外（无删除线） */}
          {article.mythsAndExceptions.length > 0 && (
            <div className="flex flex-col gap-2.5">
              <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--dex-text)] sm:text-[15px]">
                <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400" />
                常见误区与反直觉例外
              </h3>
              <div className="flex flex-col gap-2">
                {article.mythsAndExceptions.map((item, idx) => (
                  <div
                    key={`myth-${idx}`}
                    className="flex flex-col gap-2 rounded-2xl border border-amber-300/75 bg-amber-50/45 px-3.5 py-3 dark:border-amber-500/30 dark:bg-amber-500/8"
                  >
                    <div className="flex items-start gap-2 text-xs leading-relaxed text-[var(--dex-text-muted)] sm:text-[13px]">
                      <span className="mt-0.5 shrink-0 rounded-md border border-amber-300/80 bg-amber-100/80 px-1.5 py-0 text-[10.5px] font-semibold whitespace-nowrap text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/20 dark:text-amber-200">
                        以为（误区）
                      </span>
                      <span className="lg-num min-w-0 flex-1">{item.myth}</span>
                    </div>
                    <div className="flex items-start gap-2 text-xs leading-relaxed text-[var(--dex-text)] sm:text-[13px]">
                      <span className="mt-0.5 shrink-0 rounded-md border border-emerald-300/70 bg-emerald-500/12 px-1.5 py-0 text-[10.5px] font-bold whitespace-nowrap text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-500/20 dark:text-emerald-200">
                        其实（真相）
                      </span>
                      <span className="lg-num min-w-0 flex-1 font-semibold">{item.truth}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 高阶细节与精确验算折叠箱（默认折叠） */}
          {article.deepNotes && article.deepNotes.length > 0 && (
            <details className="group rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-[var(--dex-text)] select-none hover:bg-[var(--dex-panel-subtle)]/40 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#3291FF]">
                <span className="inline-flex items-center gap-2">
                  <FlaskConical className="size-4 text-[var(--dex-text-muted)]" />
                  <span className="lg-num">
                    展开查看高阶细节与精确验算（{article.deepNotes.length} 条）
                  </span>
                </span>
                <ChevronDown className="size-4 shrink-0 text-[var(--dex-text-muted)] transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              <div className="border-t border-[var(--dex-border)]/70 px-4 py-3.5">
                <ul className="flex flex-col gap-3">
                  {article.deepNotes.map((note, idx) => (
                    <li
                      key={`deep-${idx}-${note.title}`}
                      className={
                        idx > 0
                          ? 'border-t border-[var(--dex-border)]/55 pt-3'
                          : ''
                      }
                    >
                      <h4 className="lg-num text-xs font-bold text-[var(--dex-text)] sm:text-[13px]">
                        {note.title}
                      </h4>
                      <p className="lg-num mt-1 text-xs leading-[1.7] text-[var(--dex-text-muted)] sm:text-[13px]">
                        {note.detail}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          )}
        </section>
      )}

      {/* ==================== 历代变更、图鉴联动与资料溯源 ==================== */}
      {hasStage4 && (
        <div
          id={stageIds.historyAndLinks}
          className="scroll-mt-20 flex flex-col gap-3.5"
        >
          {/* 世代关键变动（默认折叠） */}
          {article.genChanges.length > 0 && (
            <details className="group rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-[var(--dex-text)] select-none hover:bg-[var(--dex-panel-subtle)]/40 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#3291FF]">
                <span className="inline-flex items-center gap-2">
                  <History className="size-4 text-[var(--dex-text-muted)]" />
                  <span className="lg-num">
                    展开查看历代关键变更（{article.genChanges.length} 条）
                  </span>
                </span>
                <ChevronDown className="size-4 shrink-0 text-[var(--dex-text-muted)] transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              <div className="border-t border-[var(--dex-border)]/70 px-4 py-3.5">
                <ol className="relative flex flex-col gap-3 border-l border-[var(--dex-border)] pl-4">
                  {article.genChanges.map((change, idx) => (
                    <li key={`gen-${idx}-${change.generation}`} className="relative">
                      <span
                        aria-hidden
                        className="absolute top-1.5 -left-[21px] size-2.5 rounded-full border-2 border-[var(--dex-panel-bg)] bg-[var(--dex-accent)]"
                      />
                      <p className="lg-num text-xs font-bold text-[var(--dex-accent-text)]">
                        {change.generation}
                      </p>
                      <p className="lg-num mt-0.5 text-xs leading-relaxed text-[var(--dex-text-muted)] sm:text-[13px]">
                        {change.change}
                      </p>
                    </li>
                  ))}
                </ol>
              </div>
            </details>
          )}

          {/* 图鉴实体联动与关联词条区 */}
          {(article.relatedEntities.length > 0 || relatedArticles.length > 0) && (
            <section
              aria-label="图鉴实体联动与关联词条"
              className="flex flex-col gap-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/50 p-3.5 sm:p-4"
            >
              {article.relatedEntities.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h3 className="text-xs font-bold tracking-wide text-[var(--dex-text-muted)]">
                    图鉴联动直达
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {article.relatedEntities.map((entity, idx) => {
                      const meta = ENTITY_KIND_META[entity.kind]
                      return (
                        <button
                          key={`rel-ent-${idx}-${entity.kind}-${entity.label}`}
                          type="button"
                          onClick={() => handleEntityClick(entity)}
                          className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 py-1 text-xs font-medium text-[var(--dex-text)] transition-colors hover:border-[var(--dex-accent)] hover:text-[var(--dex-accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
                        >
                          <span className="text-[var(--dex-accent-text)]">{meta.icon}</span>
                          <span className="text-[10.5px] text-[var(--dex-text-muted)]">
                            {meta.prefix}
                          </span>
                          <span className="font-semibold">{entity.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {relatedArticles.length > 0 && (
                <div
                  className={`flex flex-col gap-2 ${
                    article.relatedEntities.length > 0
                      ? 'border-t border-[var(--dex-border)]/70 pt-3'
                      : ''
                  }`}
                >
                  <h3 className="text-xs font-bold tracking-wide text-[var(--dex-text-muted)]">
                    关联词条继续读
                  </h3>
                  <div
                    className={`grid gap-2 ${
                      isDrawer ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
                    }`}
                  >
                    {relatedArticles.map((rel) => (
                      <button
                        key={rel.id}
                        type="button"
                        onClick={() => {
                          if (!isDrawer && onSelectWikiSlug) {
                            onSelectWikiSlug(rel.id)
                          } else {
                            openWikiFromBridge(rel.id, { pushFrom })
                          }
                        }}
                        className="group flex cursor-pointer items-center justify-between gap-2.5 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 py-2.5 text-left transition-colors hover:border-[var(--dex-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-xs font-bold text-[var(--dex-text)] group-hover:text-[var(--dex-accent-text)] sm:text-[13px]">
                              {rel.title}
                            </span>
                            {rel.category && (
                              <span className="rounded-full bg-[var(--dex-panel-subtle)] px-1.5 py-0 text-[10px] text-[var(--dex-text-muted)]">
                                {getWikiCategoryMeta(rel.category).shortLabel}
                              </span>
                            )}
                          </div>
                          {rel.tldr && (
                            <p className="mt-0.5 line-clamp-1 text-[11px] text-[var(--dex-text-muted)]">
                              {rel.tldr}
                            </p>
                          )}
                        </div>
                        <ArrowRight className="size-3.5 shrink-0 text-[var(--dex-text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--dex-accent-text)] motion-reduce:transition-none" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* 权威溯源脚标（默认低对比折叠） */}
          {article.citations.length > 0 && (
            <details className="group rounded-xl border border-[var(--dex-border)]/70 bg-[var(--dex-panel-subtle)]/35 text-[var(--dex-text-muted)]">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-[11.5px] select-none hover:text-[var(--dex-text)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#3291FF]">
                <span className="lg-num">
                  资料溯源：本地神奇宝贝百科归档 · {archiveDate}（{article.citations.length} 条引用）
                </span>
                <ChevronDown className="size-3.5 shrink-0 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              <ul className="flex flex-col gap-1.5 border-t border-[var(--dex-border)]/60 px-3 py-2.5 text-[11.5px]">
                {article.citations.map((citation, idx) => {
                  const safeUrl = getSafeExternalUrl(citation.permalink)
                  return (
                    <li
                      key={`cite-${idx}-${citation.title}`}
                      className="flex flex-wrap items-center justify-between gap-2"
                    >
                      <span className="min-w-0 flex-1">
                        {citation.title}
                        {citation.section ? ` · ${citation.section}` : ''}
                        <span className="lg-num ml-1.5 opacity-75">({citation.archiveDate})</span>
                      </span>
                      {safeUrl && (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(event) => {
                            if (isAndroid) {
                              event.preventDefault()
                              void openExternalUrlSafely(safeUrl)
                            }
                          }}
                          className="inline-flex min-h-7 shrink-0 items-center gap-1 font-medium text-[var(--dex-accent-text)] hover:underline"
                        >
                          <span>查看原条</span>
                          <ExternalLink className="size-3" />
                        </a>
                      )}
                    </li>
                  )
                })}
              </ul>
            </details>
          )}
        </div>
      )}
    </article>
  )
}
