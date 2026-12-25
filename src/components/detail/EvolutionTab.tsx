import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowRight, GitBranch, Layers } from 'lucide-react'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { padPokemonId } from '@/lib/dataLoader'
import type { PokemonDetail, PokemonEvolutionNode } from '@/types/pokemon'

interface EvolutionTabProps {
  detail: PokemonDetail
}

function safePad(id: number | undefined): string | null {
  if (!id || !Number.isInteger(id) || id < 1 || id > 1025) return null
  try {
    return padPokemonId(id)
  } catch {
    return null
  }
}

export function EvolutionTab({ detail }: EvolutionTabProps) {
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

  const combinedForms = useMemo(() => {
    const seen = new Set<string>()
    const list: Array<{ name: string; types: string[]; description: string; kind: string }> = []

    for (const rf of detail.regionalForms ?? []) {
      if (!rf?.name || seen.has(rf.name)) continue
      seen.add(rf.name)
      list.push({
        name: rf.name,
        types: rf.types ?? detail.types,
        description: `地区形态：${rf.name}`,
        kind: '地区形态',
      })
    }

    for (const ef of detail.evolution?.forms ?? []) {
      if (!ef?.name || seen.has(ef.name)) continue
      seen.add(ef.name)
      list.push({
        name: ef.name,
        types: ef.types?.length ? ef.types : detail.types,
        description: ef.description?.trim() || '形态变化',
        kind: ef.mediaVariant === 'regional' ? '地区形态' : '形态变化',
      })
    }
    return list
  }, [detail.regionalForms, detail.evolution?.forms, detail.types])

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

      {/* 形态变化与地区形态 */}
      <section className="flex flex-col gap-3 border-t border-[var(--dex-border)] pt-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
            <Layers className="size-4 text-[var(--dex-text-muted)]" />
            形态变化与地区形态
          </h2>
          <span className="text-xs text-[var(--dex-text-muted)]">
            共 {combinedForms.length} 项记录
          </span>
        </div>

        {combinedForms.length > 0 ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {combinedForms.map((form, idx) => (
              <article
                key={`${form.name}-${idx}`}
                className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-[var(--dex-text)]">{form.name}</h3>
                    <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 py-0.5 text-[10px] font-medium text-[var(--dex-text-muted)]">
                      {form.kind}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {form.types.map((t) => (
                      <TypeBadge key={t} type={t} size="sm" />
                    ))}
                  </div>
                </div>
                <p className="text-xs leading-relaxed text-[var(--dex-text-muted)]">
                  {form.description}
                </p>
              </article>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-[var(--dex-border)] p-4 text-sm text-[var(--dex-text-muted)]">
            该宝可梦暂无额外的地区形态或形态变化记录。
          </div>
        )}
      </section>
    </div>
  )
}
