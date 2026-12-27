import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  ArrowDown,
  ArrowRight,
  Check,
  GitBranch,
  Layers,
  ShieldCheck,
  Zap,
} from 'lucide-react'
import { useAbilityDialog } from '@/components/AbilityDetailDialog'
import { useItemDialog } from '@/components/ItemDetailDialog'
import { ItemIcon } from '@/components/ItemIcon'
import { useMoveDialog } from '@/components/MoveDetailDialog'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { usePokedexIndex } from '@/hooks/usePokedexData'
import { loadEvolutionIndex, type EvolutionEdge } from '@/lib/breedingEngine'
import { padPokemonId } from '@/lib/dataLoader'
import {
  buildFormDetailUrl,
  findSpeciesFormByName,
  normalizePokemonSearchText,
} from '@/lib/pokemonSearch'
import type {
  PokemonDetail,
  PokemonEvolutionNode,
  PokemonFormKind,
  PokemonFormProfile,
  PokemonIndexItem,
} from '@/types/pokemon'

interface EvolutionTabProps {
  detail: PokemonDetail
  forms: PokemonFormProfile[]
  activeForm: PokemonFormProfile
  onSelectForm: (formKey: string) => void
}

const EVOLUTION_NODE_ALIAS_IDS: Record<string, number> = {
  迭失棺: 563,
  迭失板: 867,
  仆斩将军: 983,
  厄鬼椪: 1017,
}

function resolveNodeTargetId(
  node: PokemonEvolutionNode,
  indexByNormName: Map<string, PokemonIndexItem>,
): number | undefined {
  if (typeof node.targetId === 'number' && Number.isInteger(node.targetId) && node.targetId > 0) {
    return node.targetId
  }
  const norm = normalizePokemonSearchText(node.name)
  if (!norm) return undefined
  return indexByNormName.get(norm)?.id ?? EVOLUTION_NODE_ALIAS_IDS[norm]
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

function matchLocalProfileForm(
  forms: PokemonFormProfile[],
  rawFormName: string,
): PokemonFormProfile | null {
  const normTarget = normalizePokemonSearchText(rawFormName)
  if (!normTarget) return null
  const stripped = normTarget.replace(/(?:的样子|形态)$/g, '')

  for (const f of forms) {
    const nf = normalizePokemonSearchText(f.name)
    if (nf && nf === normTarget) return f
  }

  const regionalPrefixes: Array<{ key: string; zh: string }> = [
    { key: 'alola', zh: '阿罗拉' },
    { key: 'galar', zh: '伽勒尔' },
    { key: 'hisui', zh: '洗翠' },
    { key: 'paldea', zh: '帕底亚' },
  ]
  for (const { key, zh } of regionalPrefixes) {
    if (normTarget.includes(zh)) {
      const hit = forms.find(
        (f) =>
          f.key === key ||
          f.key.startsWith(`${key}-`) ||
          normalizePokemonSearchText(f.name).includes(zh),
      )
      if (hit) return hit
    }
  }

  for (const f of forms) {
    const nf = normalizePokemonSearchText(f.name)
    if (!nf) continue
    if (
      nf.includes(normTarget) ||
      normTarget.includes(nf) ||
      (stripped && nf.includes(stripped))
    ) {
      return f
    }
  }
  return null
}

function resolveEvolutionNodeForm(
  node: PokemonEvolutionNode,
  resolvedTargetId: number | undefined,
  detail: PokemonDetail,
  forms: PokemonFormProfile[],
  targetIndex: PokemonIndexItem | undefined,
): {
  mediaId: number | undefined
  formKey: string | undefined
  isDefaultForm: boolean
} {
  const rawForm = node.form?.trim()
  const defaultFormKey = forms[0]?.key ?? 'default'

  if (!rawForm) {
    return {
      mediaId: resolvedTargetId,
      formKey: undefined,
      isDefaultForm: true,
    }
  }

  // 当前物种节点优先对照详情页完整 forms 列表
  if (resolvedTargetId === detail.id && forms.length > 0) {
    const localHit = matchLocalProfileForm(forms, rawForm)
    if (localHit) {
      const isDefault = localHit.key === defaultFormKey || localHit.key === 'default'
      return {
        mediaId: localHit.mediaId || detail.id,
        formKey: isDefault ? undefined : localHit.key,
        isDefaultForm: isDefault,
      }
    }
  }

  // 其他物种（或本地兜底）：通过总索引 forms 匹配形态 mediaId 与 formKey
  if (targetIndex) {
    if (
      targetIndex.defaultFormName &&
      normalizePokemonSearchText(targetIndex.defaultFormName) === normalizePokemonSearchText(rawForm)
    ) {
      return {
        mediaId: targetIndex.id,
        formKey: undefined,
        isDefaultForm: true,
      }
    }
    const matched = findSpeciesFormByName(targetIndex, rawForm)
    if (matched) {
      return {
        mediaId: matched.mediaId,
        formKey: matched.isDefault ? undefined : matched.formKey,
        isDefaultForm: matched.isDefault,
      }
    }
  }

  return {
    mediaId: resolvedTargetId,
    formKey: undefined,
    isDefaultForm: true,
  }
}

const EVOLUTION_STONE_NAMES: ReadonlySet<string> = new Set([
  '火之石',
  '水之石',
  '雷之石',
  '叶之石',
  '月之石',
  '日之石',
  '光之石',
  '暗之石',
  '觉醒之石',
  '冰之石',
])

interface NodeEvolutionHints {
  items: string[]
  moves: string[]
  singlePlayerAlt?: string
}

const EMPTY_NODE_HINTS: NodeEvolutionHints = { items: [], moves: [] }

function resolveNodeEvolutionHints(
  node: PokemonEvolutionNode,
  resolvedTargetId: number | undefined,
  prevStageIds: ReadonlySet<number>,
  edgesByToId: Map<number, EvolutionEdge[]>,
  knownItemsDesc: readonly string[],
  knownMovesDesc: readonly string[],
): NodeEvolutionHints {
  const cond = node.conditionFromPrev?.trim()
  if (!cond) return EMPTY_NODE_HINTS

  const normCond = normalizePokemonSearchText(cond)
  if (!normCond) return EMPTY_NODE_HINTS

  if (resolvedTargetId) {
    const rawCandidates = edgesByToId.get(resolvedTargetId) ?? []
    if (rawCandidates.length > 0) {
      const prevFiltered =
        prevStageIds.size > 0
          ? rawCandidates.filter((e) => prevStageIds.has(e.fromId))
          : []
      const candidates = prevFiltered.length > 0 ? prevFiltered : rawCandidates
      const normNodeForm = normalizePokemonSearchText(node.form ?? '')

      let bestEdge: EvolutionEdge | null = null
      let bestScore = -999

      for (const edge of candidates) {
        const normEdgeCond = normalizePokemonSearchText(edge.condition)
        const normEdgeForm = normalizePokemonSearchText(edge.toForm ?? '')
        let score = 0

        if (normEdgeCond && normCond === normEdgeCond) {
          score += 100
        } else if (
          normEdgeCond.length >= 4 &&
          (normCond.includes(normEdgeCond) || normEdgeCond.includes(normCond))
        ) {
          score += 70
        } else if (
          edge.mentionedItems.some((it) => normCond.includes(normalizePokemonSearchText(it))) ||
          edge.mentionedMoves.some((mv) => normCond.includes(normalizePokemonSearchText(mv)))
        ) {
          score += 40
        } else if (
          (edge.mentionedItems.length > 0 || edge.mentionedMoves.length > 0) &&
          !normCond.includes('糖饰')
        ) {
          score -= 50
        }

        if (normNodeForm === normEdgeForm) {
          score += 20
        }

        if (score > bestScore) {
          bestScore = score
          bestEdge = edge
        }
      }

      if (bestEdge && bestScore > 0) {
        return {
          items: bestEdge.mentionedItems,
          moves: bestEdge.mentionedMoves,
          singlePlayerAlt: bestEdge.singlePlayerAlt,
        }
      }
    }
  }

  // 兜底：当目标编号缺失或源条件文本有细微差异时，基于离线索引词汇表精准扫描道具与招式
  const fallbackItems = knownItemsDesc.filter((name) =>
    normCond.includes(normalizePokemonSearchText(name)),
  )
  const fallbackMoves = knownMovesDesc.filter((name) =>
    normCond.includes(normalizePokemonSearchText(name)),
  )

  if (fallbackItems.length === 0 && fallbackMoves.length === 0) {
    return EMPTY_NODE_HINTS
  }
  return { items: fallbackItems, moves: fallbackMoves }
}

export function EvolutionTab({
  detail,
  forms,
  activeForm,
  onSelectForm,
}: EvolutionTabProps) {
  const location = useLocation()
  const { openAbility } = useAbilityDialog()
  const { openItem } = useItemDialog()
  const { openMove } = useMoveDialog()
  const { items: indexItems } = usePokedexIndex()
  const nodes = detail.evolution?.nodes ?? []
  const note = detail.evolution?.note?.trim() ?? ''
  const defaultFormKey = forms[0]?.key ?? 'default'

  const hasConditionNodes = useMemo(
    () => nodes.some((node) => Boolean(node.conditionFromPrev?.trim())),
    [nodes],
  )
  const [evolutionEdges, setEvolutionEdges] = useState<EvolutionEdge[]>([])

  useEffect(() => {
    if (!hasConditionNodes) return
    let cancelled = false
    loadEvolutionIndex()
      .then((data) => {
        if (!cancelled) setEvolutionEdges(data.edges)
      })
      .catch(() => {
        // 离线进化索引不可用时静默降级，不干扰原有进化链展示
      })
    return () => {
      cancelled = true
    }
  }, [hasConditionNodes])

  const { edgesByToId, knownItemsDesc, knownMovesDesc } = useMemo(() => {
    const byTo = new Map<number, EvolutionEdge[]>()
    const itemSet = new Set<string>()
    const moveSet = new Set<string>()
    for (const edge of evolutionEdges) {
      const bucket = byTo.get(edge.toId) ?? []
      bucket.push(edge)
      byTo.set(edge.toId, bucket)
      for (const it of edge.mentionedItems) itemSet.add(it)
      for (const mv of edge.mentionedMoves) moveSet.add(mv)
    }
    return {
      edgesByToId: byTo,
      knownItemsDesc: Array.from(itemSet).sort((a, b) => b.length - a.length),
      knownMovesDesc: Array.from(moveSet).sort((a, b) => b.length - a.length),
    }
  }, [evolutionEdges])

  const { indexById, indexByNormName } = useMemo(() => {
    const byId = new Map<number, PokemonIndexItem>()
    const byName = new Map<string, PokemonIndexItem>()
    for (const item of indexItems) {
      byId.set(item.id, item)
      const norm = normalizePokemonSearchText(item.nameZh)
      if (norm && !byName.has(norm)) byName.set(norm, item)
    }
    return { indexById: byId, indexByNormName: byName }
  }, [indexItems])

  const currentSpeciesNodeCount = useMemo(() => {
    let count = 0
    for (const node of nodes) {
      const tid = resolveNodeTargetId(node, indexByNormName)
      if (tid === detail.id) count += 1
    }
    return count
  }, [nodes, detail.id, indexByNormName])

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
              {stages.map(([stageNum, stageNodes], stageIdx) => {
                const prevStageIds = new Set<number>()
                if (stageIdx > 0) {
                  const prevNodes = stages[stageIdx - 1][1]
                  for (const pn of prevNodes) {
                    const pid = resolveNodeTargetId(pn, indexByNormName)
                    if (pid) prevStageIds.add(pid)
                  }
                }

                return (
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
                        const resolvedTargetId = resolveNodeTargetId(node, indexByNormName)
                        const targetIndex = resolvedTargetId
                          ? indexById.get(resolvedTargetId)
                          : undefined
                        const nodeForm = resolveEvolutionNodeForm(
                          node,
                          resolvedTargetId,
                          detail,
                          forms,
                          targetIndex,
                        )
                        const padded = safePad(resolvedTargetId)
                        const isCurrentSpecies = resolvedTargetId === detail.id
                        const isCurrent =
                          isCurrentSpecies &&
                          (currentSpeciesNodeCount <= 1 ||
                            (nodeForm.isDefaultForm
                              ? activeForm.key === defaultFormKey
                              : activeForm.key === nodeForm.formKey))
                        const canSwitchLocalForm =
                          isCurrentSpecies && !isCurrent && forms.length > 1
                        const hints =
                          evolutionEdges.length > 0 && node.conditionFromPrev
                            ? resolveNodeEvolutionHints(
                                node,
                                resolvedTargetId,
                                prevStageIds,
                                edgesByToId,
                                knownItemsDesc,
                                knownMovesDesc,
                              )
                            : EMPTY_NODE_HINTS
                        const hasInteractiveHints =
                          hints.items.length > 0 ||
                          hints.moves.length > 0 ||
                          Boolean(hints.singlePlayerAlt)

                        const cardClass = `group flex flex-col items-center gap-2 rounded-2xl border p-3 text-center transition-colors ${
                          isCurrent
                            ? 'border-[var(--dex-accent)] bg-[var(--dex-accent-soft)]'
                            : padded || canSwitchLocalForm
                              ? 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] hover:border-sky-500'
                              : 'border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80'
                        }`

                        const conditionBlock = node.conditionFromPrev ? (
                          <div className="flex max-w-full flex-col items-center gap-1.5">
                            <span className="max-w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-0.5 text-[11px] leading-snug text-[var(--dex-text-muted)]">
                              {node.conditionFromPrev}
                            </span>

                            {hasInteractiveHints && (
                              <div className="flex max-w-full flex-wrap items-center justify-center gap-1">
                                {hints.items.map((itemName) => {
                                  const isStone = EVOLUTION_STONE_NAMES.has(itemName)
                                  return (
                                    <button
                                      key={itemName}
                                      type="button"
                                      title={`查看进化道具详情：${itemName}`}
                                      onClick={() => openItem(itemName)}
                                      className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                                        isStone
                                          ? 'border-amber-300/90 bg-amber-50 text-amber-950 hover:border-amber-500 hover:bg-amber-100 dark:border-amber-500/45 dark:bg-amber-950/55 dark:text-amber-200 dark:hover:bg-amber-900/60'
                                          : 'border-teal-300/90 bg-teal-50 text-teal-950 hover:border-teal-500 hover:bg-teal-100 dark:border-teal-500/45 dark:bg-teal-950/55 dark:text-teal-200 dark:hover:bg-teal-900/60'
                                      }`}
                                    >
                                      <ItemIcon itemName={itemName} category="evolution" size="xs" />
                                      <span>{itemName}</span>
                                    </button>
                                  )
                                })}

                                {hints.moves.map((moveName) => (
                                  <button
                                    key={moveName}
                                    type="button"
                                    title={`查看招式详情：${moveName}`}
                                    onClick={() => openMove(moveName)}
                                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-violet-300/90 bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-950 transition-colors hover:border-violet-500 hover:bg-violet-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:border-violet-500/45 dark:bg-violet-950/55 dark:text-violet-200 dark:hover:bg-violet-900/60"
                                  >
                                    <Zap className="size-2.5 shrink-0" />
                                    <span>{moveName}</span>
                                  </button>
                                ))}

                                {hints.singlePlayerAlt && (
                                  <span
                                    title={hints.singlePlayerAlt}
                                    className="inline-flex items-center gap-1 rounded-full border border-emerald-400/80 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-900 dark:border-emerald-500/45 dark:bg-emerald-950/55 dark:text-emerald-200"
                                  >
                                    <ShieldCheck className="size-2.5 shrink-0" />
                                    <span>单机免通讯</span>
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        ) : null

                        const pokemonBody = (
                          <>
                            <div className="relative size-20 shrink-0">
                              {nodeForm.mediaId ? (
                                <MediaImage
                                  id={nodeForm.mediaId}
                                  fallbackId={resolvedTargetId}
                                  variant="artwork"
                                  fallbackVariant="home"
                                  alt={node.form ? `${node.name}（${node.form}）` : node.name}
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
                                  <span className="rounded-full bg-[var(--dex-accent)] px-1.5 py-0 text-[10px] font-semibold text-[var(--dex-accent-contrast)]">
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

                        return (
                          <div
                            key={`${node.name}-${node.form ?? ''}-${nodeIdx}`}
                            className={cardClass}
                          >
                            {conditionBlock}

                            {canSwitchLocalForm ? (
                              <button
                                type="button"
                                onClick={() => onSelectForm(nodeForm.formKey ?? defaultFormKey)}
                                className="flex w-full cursor-pointer flex-col items-center gap-2 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
                              >
                                {pokemonBody}
                              </button>
                            ) : padded && !isCurrentSpecies ? (
                              <Link
                                to={(() => {
                                  const baseUrl = buildFormDetailUrl(padded, nodeForm.formKey)
                                  return `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}tab=evolution`
                                })()}
                                state={location.state}
                                className="flex w-full cursor-pointer flex-col items-center gap-2 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
                              >
                                {pokemonBody}
                              </Link>
                            ) : (
                              <div className="flex w-full flex-col items-center gap-2">
                                {pokemonBody}
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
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
