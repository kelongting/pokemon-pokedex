import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronDown, GitCompareArrows, Plus, Sparkles, Zap } from 'lucide-react'
import { toast } from '@/components/liquid-glass/glass-toast'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { useTrainerProgress } from '@/hooks/useTrainerProgress'
import { openAbilityFromBridge, openMoveFromBridge } from '@/lib/encyclopediaBridge'
import { quickAddEntryToActiveTeam, useCustomTeams } from '@/lib/teamStorage'
import { getEffectivenessStyle, getTypeStyle } from '@/lib/typeColors'
import type { BattleRosterEntry, CounterRecommendation } from '@/types/battle'

export interface CounterCardItem {
  recommendation: CounterRecommendation
  subtitle?: string // 如 "可克制 4/6 只 · 抗王牌"
  badgeText?: string // 如 "一穿 4"
}

export interface CounterCardGridProps {
  items: CounterCardItem[]
  initialBatchSize?: number // 默认 24
  visibleCount?: number
  onLoadMore?: () => void
  backTo?: string
  backLabel?: string
  loadingMoves?: boolean
  compareActionLabel?: string // 默认 "对比"
  onCompareClick?: (entry: BattleRosterEntry) => void // 不传则默认走 toggleCompare(entry.id)
  emptyText?: string
}

function getEntryTitle(entry: BattleRosterEntry): string {
  if (entry.isDefault || !entry.formName || entry.formName === entry.speciesName) {
    return entry.speciesName
  }
  return entry.formName.includes(entry.speciesName)
    ? entry.formName
    : `${entry.speciesName}（${entry.formName}）`
}

function buildPlainHighlight(rec: CounterRecommendation): string {
  const parts: string[] = []
  if (rec.bestAttackMultiplier >= 4) {
    parts.push(`${rec.bestAttackType}系 4× 重创`)
  } else if (rec.bestAttackMultiplier >= 2) {
    parts.push(`${rec.isStabBest ? '本系' : '补盲'}${rec.bestAttackType} 2× 克制`)
  } else {
    parts.push(`以${rec.bestAttackType}系稳定输出`)
  }

  if (rec.worstIncomingMultiplier === 0) {
    parts.push(`免疫对手${rec.worstIncomingType}招`)
  } else if (rec.worstIncomingMultiplier <= 0.25) {
    parts.push(`极抗对手${rec.worstIncomingType}招`)
  } else if (rec.worstIncomingMultiplier < 1) {
    parts.push(`稳扛对手${rec.worstIncomingType}招`)
  } else if (rec.worstIncomingMultiplier >= 2) {
    parts.push(`需警惕${rec.worstIncomingType}反打`)
  }

  if (rec.entry.baseStats.spe >= 105 && parts.length < 3) {
    parts.push('速度快抢先手')
  }
  return parts.join(' · ')
}

export function CounterCardGrid({
  items,
  initialBatchSize = 24,
  visibleCount: controlledVisibleCount,
  onLoadMore,
  backTo = '/battle',
  backLabel = '返回对战工坊',
  loadingMoves = false,
  compareActionLabel = '对比',
  onCompareClick,
  emptyText = '当前筛选条件下暂无推荐打手，可尝试放宽「排除神兽 / 仅已收服 / 世代过签」开关。',
}: CounterCardGridProps) {
  const { compareEntrySet, toggleCompare } = useTrainerProgress()
  const { activeTeam } = useCustomTeams()
  const [internalVisibleCount, setInternalVisibleCount] = useState(initialBatchSize)

  const activeTeamSpeciesIds = useMemo(() => {
    const ids = new Set<number>()
    for (const s of activeTeam.members) {
      if (!s) continue
      const sid = Number.parseInt(s.entryKey.split(':')[0] ?? '', 10)
      if (Number.isFinite(sid)) ids.add(sid)
    }
    return ids
  }, [activeTeam.members])

  const listKey = useMemo(
    () => `${items.length}:${items[0]?.recommendation.entry.key ?? ''}:${initialBatchSize}`,
    [items, initialBatchSize],
  )
  const [trackedKey, setTrackedKey] = useState(listKey)
  if (trackedKey !== listKey) {
    setTrackedKey(listKey)
    if (controlledVisibleCount === undefined) {
      setInternalVisibleCount(initialBatchSize)
    }
  }

  if (items.length === 0) {
    return (
      <div className="rounded-3xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/60 p-8 text-center text-sm text-[var(--dex-text-muted)]">
        {emptyText}
      </div>
    )
  }

  const effectiveVisibleCount = controlledVisibleCount ?? internalVisibleCount
  const displayed = items.slice(0, effectiveVisibleCount)
  const remaining = items.length - displayed.length

  const handleDefaultCompare = (entry: BattleRosterEntry) => {
    if (onCompareClick) {
      onCompareClick(entry)
      return
    }
    const formKey =
      !entry.isDefault && entry.formKey && entry.formKey !== 'default' ? entry.formKey : null
    const res = toggleCompare(entry.id, formKey)
    const name = getEntryTitle(entry)
    if (res.added && res.replacedId !== undefined) {
      toast.info(`已替换为「${name}」加入对比`, {
        description: `当前已选 ${res.compareIds.length}/2 只，点顶栏「对比」查看详情`,
      })
    } else if (res.added) {
      toast.success(`已将「${name}」加入对比`, {
        description: `当前已选 ${res.compareIds.length}/2 只，点顶栏「对比」查看详情`,
      })
    } else {
      toast.info(`已将「${name}」移出对比`)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {displayed.map((item) => {
          const rec = item.recommendation
          const { entry } = rec
          const paddedId = String(entry.id).padStart(4, '0')
          const nonDefaultFormKey =
            !entry.isDefault && entry.formKey && entry.formKey !== 'default'
              ? entry.formKey
              : null
          const detailTo = nonDefaultFormKey
            ? `/pokemon/${paddedId}?form=${encodeURIComponent(nonDefaultFormKey)}`
            : `/pokemon/${paddedId}`
          const title = getEntryTitle(entry)
          const atkStyle = getEffectivenessStyle(rec.bestAttackMultiplier)
          const defStyle = getEffectivenessStyle(rec.worstIncomingMultiplier)
          const isCompared = compareEntrySet.has(
            `${entry.id}:${nonDefaultFormKey ?? 'default'}`,
          )
          const plainLine = buildPlainHighlight(rec)

          return (
            <article
              key={`${entry.key}:${item.badgeText ?? ''}`}
              className="group relative flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-3.5 transition-colors hover:border-sky-400/60"
            >
              {/* 顶部：立绘 + 名称/属性 + 角标 */}
              <div className="flex items-start gap-3">
                <Link
                  to={detailTo}
                  state={{ backTo, backLabel }}
                  className="relative flex size-16 shrink-0 items-center justify-center rounded-2xl bg-[var(--dex-panel-subtle)]/75 p-1 transition-transform group-hover:scale-[1.03]"
                >
                  <MediaImage
                    id={entry.mediaId}
                    fallbackId={entry.id}
                    alt={title}
                    className="size-full"
                  />
                </Link>

                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        to={detailTo}
                        state={{ backTo, backLabel }}
                        className="block truncate text-sm font-bold text-[var(--dex-text)] transition-colors hover:text-sky-600 dark:hover:text-sky-400"
                      >
                        {title}
                      </Link>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--dex-text-muted)]">
                        <span className="lg-num">#{paddedId}</span>
                        <span className="lg-num">种族 {entry.baseStats.total}</span>
                        {!entry.isFinalEvo && (
                          <span className="rounded bg-black/[0.06] px-1 py-0.5 text-[10px] font-medium text-[var(--dex-text-muted)] dark:bg-white/[0.09]">
                            未进化
                          </span>
                        )}
                        {!rec.isInGen && (
                          <span className="rounded bg-amber-100 px-1 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                            未过签
                          </span>
                        )}
                      </div>
                    </div>

                    {item.badgeText && (
                      <span className="shrink-0 rounded-full bg-amber-600 px-2 py-0.5 text-[11px] font-bold text-white shadow-xs dark:bg-amber-500 dark:text-neutral-950">
                        {item.badgeText}
                      </span>
                    )}
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    {entry.types.map((t) => (
                      <TypeBadge key={t} type={t} size="sm" />
                    ))}
                  </div>
                </div>
              </div>

              {/* 可选副标题与攻防倍率短标 */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--dex-panel-subtle)]/55 px-2.5 py-1.5">
                <p className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--dex-text)]">
                  {item.subtitle || plainLine}
                </p>
                <div className="flex shrink-0 items-center gap-1">
                  <span
                    title={`最佳打击倍率：${rec.bestAttackType}`}
                    className={`lg-num rounded-full px-1.5 py-0.5 text-[10px] font-bold ${atkStyle.className}`}
                  >
                    攻 {atkStyle.label}
                  </span>
                  <span
                    title={`最坏承伤倍率：对手${rec.worstIncomingType}系`}
                    className={`lg-num rounded-full px-1.5 py-0.5 text-[10px] font-bold ${defStyle.className}`}
                  >
                    防 {defStyle.label}
                  </span>
                </div>
              </div>

              {/* 若传入了 Boss 副标，则仍补一行简洁亮点 */}
              {item.subtitle && (
                <p className="truncate px-0.5 text-[11px] text-[var(--dex-text-muted)]">
                  {plainLine}
                </p>
              )}

              {/* Top 2 可学克制实招 */}
              <div className="flex flex-col gap-1">
                {rec.recommendedMoves.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {rec.recommendedMoves.slice(0, 2).map((mv) => {
                      const mvStyle = getTypeStyle(mv.type)
                      return (
                        <button
                          key={mv.id}
                          type="button"
                          onClick={() => openMoveFromBridge(mv.id, { clearHistory: true })}
                          title={
                            mv.specialRule
                              ? `${mv.nameZh}（${mv.type} · 威力 ${mv.power}）· ${mv.specialRule}`
                              : `查看「${mv.nameZh}」招式详情（${mv.type} · 威力 ${mv.power}）`
                          }
                          className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--dex-text)] transition-colors hover:border-sky-400/70"
                        >
                          <span
                            aria-hidden
                            className="size-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: mvStyle.hex }}
                          />
                          <span className="truncate">{mv.nameZh}</span>
                          <span className="lg-num shrink-0 text-[10px] text-[var(--dex-text-muted)]">
                            {mv.power}
                          </span>
                          {mv.isStab && (
                            <Sparkles
                              aria-label="本系加成"
                              className="size-2.5 shrink-0 text-amber-500"
                            />
                          )}
                        </button>
                      )
                    })}
                  </div>
                ) : loadingMoves ? (
                  <div className="flex gap-1.5">
                    <span className="h-6 w-20 animate-pulse rounded-full bg-black/6 dark:bg-white/8" />
                    <span className="h-6 w-16 animate-pulse rounded-full bg-black/6 dark:bg-white/8" />
                  </div>
                ) : (
                  <span className="text-[11px] text-[var(--dex-text-muted)]">
                    暂无直接克制实招记录，可点进详情查看配招
                  </span>
                )}
              </div>

              {/* 底部：特性标签 + 对比操作 */}
              <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--dex-border)]/70 pt-2">
                {rec.matchedAbility ? (
                  <button
                    type="button"
                    onClick={() =>
                      openAbilityFromBridge(rec.matchedAbility!, { clearHistory: true })
                    }
                    className="inline-flex min-w-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 px-2 py-0.5 text-[11px] font-medium text-[var(--dex-text)] transition-colors hover:border-sky-400/70"
                    title={`查看特性「${rec.matchedAbility}」详情`}
                  >
                    <Zap className="size-3 shrink-0 text-amber-500" />
                    <span className="truncate">{rec.matchedAbility}</span>
                    {rec.matchedAbilityIsHidden && (
                      <span className="shrink-0 rounded bg-purple-100 px-1 text-[9px] font-bold text-purple-800 dark:bg-purple-950/70 dark:text-purple-200">
                        梦
                      </span>
                    )}
                  </button>
                ) : (
                  <span className="text-[11px] text-[var(--dex-text-muted)]">特性无特殊修正</span>
                )}

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const res = quickAddEntryToActiveTeam(entry)
                      if (res.status === 'added') {
                        toast.success(`已将「${title}」加入「${res.teamName}」`, {
                          description: `已放入 ${res.slotIndex + 1} 号位，可在「冠军配队」中继续完善`,
                        })
                      } else if (res.status === 'exists') {
                        toast.info(`「${title}」已在「${res.teamName}」中`)
                      } else {
                        toast.info(`「${res.teamName}」已满 6 只`, {
                          description: '请前往「冠军配队」移除或替换成员后再添加。',
                        })
                      }
                    }}
                    className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-semibold transition-colors ${
                      activeTeamSpeciesIds.has(entry.id)
                        ? 'border-emerald-500/70 bg-emerald-500/14 text-emerald-800 dark:border-emerald-400/55 dark:bg-emerald-500/20 dark:text-emerald-200'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:border-amber-400/65 hover:text-[var(--dex-text)]'
                    }`}
                  >
                    {activeTeamSpeciesIds.has(entry.id) ? (
                      <Check className="size-3" />
                    ) : (
                      <Plus className="size-3" />
                    )}
                    {activeTeamSpeciesIds.has(entry.id) ? '已在队' : '入队'}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDefaultCompare(entry)}
                    className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      !onCompareClick && isCompared
                        ? 'border-sky-500/80 bg-sky-500/15 text-sky-900 dark:border-sky-400/60 dark:bg-sky-500/25 dark:text-sky-100'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:border-sky-400/60 hover:text-[var(--dex-text)]'
                    }`}
                  >
                    {!onCompareClick && isCompared ? (
                      <Check className="size-3" />
                    ) : (
                      <GitCompareArrows className="size-3" />
                    )}
                    {!onCompareClick && isCompared ? '已对比' : compareActionLabel}
                  </button>
                </div>
              </div>
            </article>
          )
        })}
      </div>

      {remaining > 0 && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            onClick={() => {
              if (onLoadMore) {
                onLoadMore()
              } else {
                setInternalVisibleCount((prev) => prev + initialBatchSize)
              }
            }}
            className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-5 text-xs font-semibold text-[var(--dex-text)] transition-colors hover:border-sky-400/60 hover:bg-[var(--dex-panel-subtle)]"
          >
            <ChevronDown className="size-4" />
            加载更多（剩余 {remaining} 只）
          </button>
        </div>
      )}
    </div>
  )
}
