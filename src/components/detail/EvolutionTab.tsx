import { useMemo } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowDown, ArrowRight, Check, GitBranch, Layers } from 'lucide-react'
import { useAbilityDialog } from '@/components/AbilityDetailDialog'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { padPokemonId } from '@/lib/dataLoader'
import type {
  PokemonDetail,
  PokemonEvolutionNode,
  PokemonFormKind,
  PokemonFormProfile,
} from '@/types/pokemon'

interface EvolutionTabProps {
  detail: PokemonDetail
  forms: PokemonFormProfile[]
  activeForm: PokemonFormProfile
  onSelectForm: (formKey: string) => void
}

function safePad(id: number | undefined): string | null {
  if (!id || !Number.isInteger(id) || id < 1 || id > 1025) return null
  try {
    return padPokemonId(id)
  } catch {
    return null
  }
}

function getFormKindMeta(kind: PokemonFormKind): { label: string; className: string } {
  switch (kind) {
    case 'default':
      return {
        label: '默认形态',
        className:
          'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]',
      }
    case 'regional':
      return {
        label: '地区形态',
        className:
          'border-teal-300 bg-teal-50 text-teal-900 dark:border-teal-700 dark:bg-teal-950/60 dark:text-teal-200',
      }
    case 'mega':
      return {
        label: '超级进化',
        className:
          'border-fuchsia-300 bg-fuchsia-50 text-fuchsia-900 dark:border-fuchsia-700 dark:bg-fuchsia-950/60 dark:text-fuchsia-200',
      }
    case 'gmax':
      return {
        label: '超极巨化',
        className:
          'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-200',
      }
    case 'primal':
      return {
        label: '原始回归',
        className:
          'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200',
      }
    default:
      return {
        label: '形态变化',
        className:
          'border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-200',
      }
  }
}

export function EvolutionTab({
  detail,
  forms,
  activeForm,
  onSelectForm,
}: EvolutionTabProps) {
  const location = useLocation()
  const { openAbility } = useAbilityDialog()
  const nodes = detail.evolution?.nodes ?? []
  const note = detail.evolution?.note?.trim() ?? ''

  const stages = useMemo(() => {
    const map = new Map<number, PokemonEvolutionNode[]>()
    for (const node of nodes) {
      const stageKey = typeof node.stage === 'number' ? node.stage : 0
      const bucket = map.get(stageKey) ?? []
      bucket.push(node)
      map.set(stageKey, bucket)
    }
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0])
  }, [nodes])

  return (
    <div className="flex flex-col gap-6">
      {/* 进化链树 */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
            <GitBranch className="size-4 text-[var(--dex-text-muted)]" />
            进化路径与条件
          </h2>
          {stages.length > 0 && (
            <span className="text-xs text-[var(--dex-text-muted)]">
              共 {stages.length} 个阶段 · {nodes.length} 个节点（点击其他精灵可直达）
            </span>
          )}
        </div>

        {note && (
          <div className="rounded-2xl border border-amber-300/70 bg-amber-50 px-4 py-2.5 text-xs leading-relaxed text-amber-900 dark:border-amber-700/70 dark:bg-amber-950/45 dark:text-amber-200">
            {note}
          </div>
        )}

        {stages.length > 0 ? (
          <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 p-4">
            <div className="flex flex-col items-stretch gap-3 lg:flex-row lg:items-center lg:gap-2">
              {stages.map(([stageNum, stageNodes], stageIdx) => (
                <div
                  key={stageNum}
                  className="flex flex-1 flex-col items-stretch gap-3 lg:flex-row lg:items-center lg:gap-2"
                >
                  {stageIdx > 0 && (
                    <div
                      aria-hidden
                      className="flex shrink-0 items-center justify-center text-[var(--dex-text-muted)]"
                    >
                      <ArrowDown className="size-5 lg:hidden" />
                      <ArrowRight className="hidden size-5 lg:block" />
                    </div>
                  )}

                  <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                    <div className="text-center text-[11px] font-semibold tracking-wider text-[var(--dex-text-muted)] uppercase">
                      阶段 {stageIdx + 1}
                    </div>
                    {stageNodes.map((node, nodeIdx) => {
                      const padded = safePad(node.targetId)
                      const isCurrent = node.targetId === detail.id
                      const cardClass = `group flex flex-col items-center gap-2 rounded-2xl border p-3 text-center transition-colors ${
                        isCurrent
                          ? 'border-red-500 bg-red-50/70 dark:border-red-400 dark:bg-red-950/35'
                          : padded
                            ? 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] hover:border-sky-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500'
                            : 'border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80'
                      }`

                      const inner = (
                        <>
                          {node.conditionFromPrev && (
                            <span className="max-w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-0.5 text-[11px] leading-snug text-[var(--dex-text-muted)]">
                              {node.conditionFromPrev}
                            </span>
                          )}

                          <div className="relative size-20 shrink-0">
                            {node.targetId ? (
                              <MediaImage
                                id={node.targetId}
                                variant="artwork"
                                fallbackVariant="home"
                                alt={node.name}
                                className="size-full"
                              />
                            ) : (
                              <div className="grid size-full place-items-center rounded-2xl bg-black/5 text-xs text-[var(--dex-text-muted)] dark:bg-white/5">
                                暂无图
                              </div>
                            )}
                          </div>

                          <div className="flex flex-col items-center gap-0.5">
                            <div className="flex flex-wrap items-center justify-center gap-1">
                              {padded && (
                                <span className="lg-num text-[11px] font-medium text-[var(--dex-text-muted)]">
                                  #{padded}
                                </span>
                              )}
                              <span className="text-sm font-bold text-[var(--dex-text)]">
                                {node.name}
                              </span>
                              {isCurrent && (
                                <span className="rounded-full bg-red-600 px-1.5 py-0 text-[10px] font-semibold text-white">
                                  当前
                                </span>
                              )}
                            </div>
                            {node.form && (
                              <span className="text-[11px] text-[var(--dex-text-muted)]">
                                {node.form}
                              </span>
                            )}
                          </div>

                          {node.types?.length > 0 && (
                            <div className="flex flex-wrap justify-center gap-1">
                              {node.types.map((t) => (
                                <TypeBadge key={t} type={t} size="sm" />
                              ))}
                            </div>
                          )}
                        </>
                      )

                      if (padded && !isCurrent) {
                        return (
                          <Link
                            key={`${node.name}-${node.form ?? ''}-${nodeIdx}`}
                            to={`/pokemon/${padded}`}
                            state={location.state}
                            className={cardClass}
                          >
                            {inner}
                          </Link>
                        )
                      }
                      return (
                        <div
                          key={`${node.name}-${node.form ?? ''}-${nodeIdx}`}
                          className={cardClass}
                        >
                          {inner}
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-[var(--dex-border)] p-5 text-sm text-[var(--dex-text-muted)]">
            该宝可梦暂无进化链数据（可能为无进化宝可梦或词条暂未收录）。
          </div>
        )}
      </section>

      {/* 全形态画册（直接基于 forms 渲染，含专属立绘、专属特性弹窗入口与整页联动按钮） */}
      <section className="flex flex-col gap-3 border-t border-[var(--dex-border)] pt-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
            <Layers className="size-4 text-[var(--dex-text-muted)]" />
            形态变化与地区形态画册
          </h2>
          <span className="text-xs text-[var(--dex-text-muted)]">
            共 {forms.length} 个形态 · 点击卡片底部可联动整页切换
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {forms.map((form) => {
            const isSelected = form.key === activeForm.key
            const kindMeta = getFormKindMeta(form.kind)
            const formAbilities = form.abilitiesDetail ?? []
            const formTypes = form.types?.length ? form.types : detail.types ?? ['一般']

            return (
              <article
                key={form.key}
                className={`flex flex-col gap-3 rounded-2xl border p-4 transition-colors ${
                  isSelected
                    ? 'border-sky-500 bg-sky-50/45 dark:border-sky-400 dark:bg-sky-950/25'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/40'
                }`}
              >
                <div className="flex items-start gap-3">
                  {/* 专属形态立绘 */}
                  <div className="relative flex size-20 shrink-0 items-center justify-center rounded-2xl border border-black/8 bg-[var(--dex-panel-bg)] p-1.5 dark:border-white/10">
                    <MediaImage
                      id={form.mediaId || detail.id}
                      fallbackId={detail.id}
                      variant="artwork"
                      alt={`${detail.nameZh}（${form.name}）`}
                      className="size-full"
                    />
                  </div>

                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="text-sm font-bold text-[var(--dex-text)]">{form.name}</h3>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${kindMeta.className}`}
                      >
                        {kindMeta.label}
                      </span>
                      {!form.hasDistinctMedia && (
                        <span className="rounded-full border border-amber-300/70 bg-amber-50 px-2 py-0.5 text-[10px] text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/50 dark:text-amber-200">
                          沿用默认图
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {formTypes.map((t) => (
                        <TypeBadge key={t} type={t} size="sm" />
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--dex-text-muted)]">
                      {form.height && <span>身高 {form.height}</span>}
                      {form.weight && <span>体重 {form.weight}</span>}
                    </div>
                  </div>
                </div>

                {/* 该形态专属特性（可点击开特性弹窗） */}
                {formAbilities.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-[var(--dex-text-muted)]">特性：</span>
                    {formAbilities.map((ab, idx) => (
                      <button
                        key={`${form.key}-${ab.name}-${ab.isHidden ? 'h' : 'n'}-${idx}`}
                        type="button"
                        onClick={() => openAbility(ab.name)}
                        className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                          ab.isHidden
                            ? 'border-amber-300 bg-amber-50 text-amber-900 hover:border-amber-500 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-sky-500'
                        }`}
                      >
                        <span>{ab.name}</span>
                        {ab.isHidden && <span className="text-[10px] opacity-80">隐藏</span>}
                      </button>
                    ))}
                  </div>
                )}

                {form.description && (
                  <p className="text-xs leading-relaxed text-[var(--dex-text-muted)]">
                    {form.description}
                  </p>
                )}

                <div className="mt-auto flex items-center justify-end pt-1">
                  <button
                    type="button"
                    disabled={isSelected}
                    onClick={() => onSelectForm(form.key)}
                    className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                      isSelected
                        ? 'cursor-default border-sky-500 bg-sky-600 text-white dark:border-sky-400 dark:bg-sky-500 dark:text-slate-950'
                        : 'cursor-pointer border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-sky-500 hover:text-sky-700 dark:hover:text-sky-300'
                    }`}
                  >
                    {isSelected ? (
                      <>
                        <Check className="size-3.5" />
                        当前已选中
                      </>
                    ) : (
                      '切换至该形态'
                    )}
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      </section>
    </div>
  )
}
