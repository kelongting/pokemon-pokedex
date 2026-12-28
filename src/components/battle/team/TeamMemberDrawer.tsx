import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import {
  ArrowLeftRight,
  ExternalLink,
  HelpCircle,
  Lock,
  RotateCcw,
  Search,
  Star,
  Unlock,
  X,
  Zap,
} from 'lucide-react'
import { useItemDialog } from '@/components/ItemDetailDialog'
import { ItemIcon } from '@/components/ItemIcon'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { COMPETITIVE_ITEM_LIST, getItemDesc } from '@/data/competitiveItems'
import { openAbilityFromBridge, openMoveFromBridge } from '@/lib/encyclopediaBridge'
import { useBackHandler } from '@/lib/backHandler'
import {
  buildRecommendedMovesForEntry,
  getCultivationHint,
  getEntryAllAbilities,
  getLearnableMovesForEntry,
  getMemberDisplayName,
} from '@/lib/teamBuilderEngine'
import { getTypeStyle } from '@/lib/typeColors'
import type { BattleRosterEntry } from '@/types/battle'
import type { MoveEntryDict, MoveLearnsetData } from '@/types/pokemon'
import type { TeamMemberSlot } from '@/types/team'

export interface TeamMemberDrawerProps {
  open: boolean
  slotIndex: number | null
  slot: TeamMemberSlot | null
  roster: readonly BattleRosterEntry[]
  rosterMap: ReadonlyMap<string, BattleRosterEntry>
  movesMap: Map<string, MoveEntryDict> | null
  learnsetIndex: MoveLearnsetData | null
  loadingMoves: boolean
  onClose: () => void
  onUpdateSlot: (slotIndex: number, next: TeamMemberSlot) => void
  onSetLead: (slotIndex: number) => void
  onOpenReplacePicker: (slotIndex: number) => void
  onEnsureMoveData: () => void
}

export function TeamMemberDrawer({
  open,
  slotIndex,
  slot,
  roster,
  rosterMap,
  movesMap,
  learnsetIndex,
  loadingMoves,
  onClose,
  onUpdateSlot,
  onSetLead,
  onOpenReplacePicker,
  onEnsureMoveData,
}: TeamMemberDrawerProps) {
  const { openItem } = useItemDialog()
  const [editingMoveIdx, setEditingMoveIdx] = useState<number | null>(null)
  const [moveQuery, setMoveQuery] = useState('')
  const [itemFilter, setItemFilter] = useState('')

  useBackHandler(
    open,
    () => {
      if (editingMoveIdx !== null) {
        setEditingMoveIdx(null)
        return true
      }
      onClose()
      return true
    },
    { priority: 10, id: 'team-member-drawer' },
  )

  useEffect(() => {
    if (!open) {
      setEditingMoveIdx(null)
      setMoveQuery('')
      setItemFilter('')
      return
    }
    onEnsureMoveData()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingMoveIdx !== null) setEditingMoveIdx(null)
        else onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, editingMoveIdx, onClose, onEnsureMoveData])

  const entry = slot ? rosterMap.get(slot.entryKey) ?? null : null

  const sameSpeciesForms = useMemo(() => {
    if (!entry) return []
    return roster.filter((r) => r.id === entry.id && r.formKind !== 'gmax')
  }, [entry, roster])

  const learnableMoves = useMemo(() => {
    if (!entry || !movesMap || !learnsetIndex) return []
    return getLearnableMovesForEntry(entry, movesMap, learnsetIndex, null)
  }, [entry, movesMap, learnsetIndex])

  const filteredMoves = useMemo(() => {
    const q = moveQuery.trim().toLowerCase()
    const list = q
      ? learnableMoves.filter(
          (opt) =>
            opt.move.nameZh.toLowerCase().includes(q) ||
            opt.effectiveType.includes(q) ||
            opt.tag.includes(q),
        )
      : learnableMoves
    return [...list].sort((a, b) => {
      const aSel = slot?.moves.includes(a.move.nameZh) ? 1 : 0
      const bSel = slot?.moves.includes(b.move.nameZh) ? 1 : 0
      if (aSel !== bSel) return aSel - bSel
      if (a.isStab !== b.isStab) return a.isStab ? -1 : 1
      if ((a.tag !== '招式') !== (b.tag !== '招式')) return a.tag !== '招式' ? -1 : 1
      return b.power - a.power
    })
  }, [learnableMoves, moveQuery, slot?.moves])

  const filteredItems = useMemo(() => {
    const q = itemFilter.trim().toLowerCase()
    if (!q) return COMPETITIVE_ITEM_LIST
    return COMPETITIVE_ITEM_LIST.filter(
      (it) => it.nameZh.toLowerCase().includes(q) || it.shortDesc.toLowerCase().includes(q) || it.category.includes(q),
    )
  }, [itemFilter])

  if (!open || slotIndex === null || !slot || !entry) return null

  const displayName = getMemberDisplayName(entry)
  const paddedId = String(entry.id).padStart(4, '0')
  const detailTo =
    !entry.isDefault && entry.formKey !== 'default'
      ? `/pokemon/${paddedId}?form=${encodeURIComponent(entry.formKey)}`
      : `/pokemon/${paddedId}`
  const abilities = getEntryAllAbilities(entry)
  const itemDesc = getItemDesc(slot.item)
  const glow = getTypeStyle(entry.types[0] ?? '一般').softGlow

  const handleAutoMoves = () => {
    if (!movesMap || !learnsetIndex) {
      onEnsureMoveData()
      return
    }
    const nextMoves = buildRecommendedMovesForEntry(entry, movesMap, learnsetIndex, null)
    onUpdateSlot(slotIndex, { ...slot, moves: nextMoves })
  }

  const handleSwitchForm = (nextEntry: BattleRosterEntry) => {
    const nextAbilities = getEntryAllAbilities(nextEntry)
    const nextAbility =
      slot.ability && nextAbilities.some((a) => a.name === slot.ability)
        ? slot.ability
        : nextAbilities[0]?.name ?? null
    const nextMoves =
      movesMap && learnsetIndex
        ? buildRecommendedMovesForEntry(nextEntry, movesMap, learnsetIndex, null)
        : slot.moves
    onUpdateSlot(slotIndex, {
      ...slot,
      entryKey: nextEntry.key,
      ability: nextAbility,
      moves: nextMoves,
    })
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={`${displayName} 精调配置`}
    >
      <div className="fixed inset-0 bg-slate-950/45 backdrop-blur-[2px]" onClick={onClose} />
      <aside className="relative z-10 flex h-full w-full max-w-lg flex-col overflow-hidden border-l border-[var(--dex-border)]/80 bg-[var(--dex-screen-bg)]/96 shadow-2xl backdrop-blur-xl">
        {/* 头部 */}
        <div
          className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--dex-border)]/70 p-4"
          style={{
            backgroundImage: `radial-gradient(120% 100% at 15% 0%, ${glow} 0%, transparent 72%)`,
          }}
        >
          <div className="flex items-start gap-3">
            <div className="flex size-20 shrink-0 items-center justify-center rounded-2xl border border-[var(--dex-border)]/70 bg-[var(--dex-panel-bg)]/85 p-1.5">
              <MediaImage
                id={entry.mediaId}
                fallbackId={entry.id}
                alt={displayName}
                className="size-full"
                eager
              />
            </div>
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 className="text-lg font-bold text-[var(--dex-text)]">{displayName}</h2>
                <span className="lg-num text-xs text-[var(--dex-text-muted)]">#{paddedId}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {entry.types.map((t) => (
                  <TypeBadge key={t} type={t} size="sm" />
                ))}
                <span className="lg-num rounded-full bg-black/[0.06] px-2 py-0.5 text-[10px] font-semibold text-[var(--dex-text-muted)] dark:bg-white/[0.09]">
                  种族 {entry.baseStats.total} · 速 {entry.baseStats.spe}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => onUpdateSlot(slotIndex, { ...slot, locked: !slot.locked })}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                    slot.locked
                      ? 'border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-200'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 text-[var(--dex-text-muted)]'
                  }`}
                >
                  {slot.locked ? <Lock className="size-3" /> : <Unlock className="size-3" />}
                  {slot.locked ? '已锁核心' : '锁为核心'}
                </button>
                {slotIndex !== 0 && (
                  <button
                    type="button"
                    onClick={() => onSetLead(slotIndex)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 px-2 py-0.5 text-[10.5px] font-semibold text-[var(--dex-text)] hover:border-sky-400/60"
                  >
                    <Star className="size-3 text-amber-500" />
                    设为首发
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onClose()
                    onOpenReplacePicker(slotIndex)
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 px-2 py-0.5 text-[10.5px] font-semibold text-[var(--dex-text)] hover:border-sky-400/60"
                >
                  <ArrowLeftRight className="size-3" />
                  替换此位
                </button>
                <Link
                  to={detailTo}
                  state={{ backTo: '/battle?tab=team', backLabel: '返回冠军配队' }}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 px-2 py-0.5 text-[10.5px] font-semibold text-sky-700 hover:border-sky-400/60 dark:text-sky-300"
                >
                  <ExternalLink className="size-3" />
                  图鉴详情
                </Link>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭单只精调抽屉"
            className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* 主体 */}
        <div className="flex-1 space-y-5 overflow-y-auto p-4">
          {/* 同物种多形态快切 */}
          {sameSpeciesForms.length > 1 && (
            <section className="space-y-1.5">
              <h3 className="text-xs font-bold text-[var(--dex-text)]">切换形态</h3>
              <div className="flex flex-wrap gap-1.5">
                {sameSpeciesForms.map((f) => {
                  const active = f.key === entry.key
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => handleSwitchForm(f)}
                      className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        active
                          ? 'border-sky-500/70 bg-sky-500/18 text-sky-900 dark:text-sky-100'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                      }`}
                    >
                      {f.isDefault ? '常规形态' : f.formName}
                    </button>
                  )
                })}
              </div>
            </section>
          )}

          {/* 定位与 1 句话培养参考 */}
          <section className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 p-3.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-sky-500/14 px-2 py-0.5 text-[10.5px] font-bold text-sky-800 dark:text-sky-200">
                定位：{slot.roleLabel ?? '自由槽位'}
              </span>
              {slot.reason && <span className="text-[var(--dex-text-muted)]">{slot.reason}</span>}
            </div>
            <p className="mt-2 border-t border-[var(--dex-border)]/60 pt-2 text-[11px] text-[var(--dex-text-muted)]">
              培养参考：{getCultivationHint(entry)}
            </p>
          </section>

          {/* 特性切换 */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-bold text-[var(--dex-text)]">
                <Zap className="size-3.5 text-amber-500" />
                特性选择
              </h3>
              {slot.ability && (
                <button
                  type="button"
                  onClick={() => openAbilityFromBridge(slot.ability!, { clearHistory: true })}
                  className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-sky-600 hover:underline dark:text-sky-300"
                >
                  <HelpCircle className="size-3" />
                  查特性效果
                </button>
              )}
            </div>
            {abilities.length === 0 ? (
              <p className="text-xs text-[var(--dex-text-muted)]">当前形态暂无特性数据记录。</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {abilities.map((ab) => {
                  const selected = slot.ability === ab.name
                  return (
                    <button
                      key={ab.name}
                      type="button"
                      onClick={() => onUpdateSlot(slotIndex, { ...slot, ability: ab.name })}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        selected
                          ? 'border-amber-500/70 bg-amber-500/18 text-amber-900 dark:text-amber-100'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                      }`}
                    >
                      <span>{ab.name}</span>
                      {ab.isHidden && (
                        <span className="rounded bg-purple-500/20 px-1 text-[9px] font-bold text-purple-800 dark:text-purple-200">
                          梦
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            )}
          </section>

          {/* 真实 4 招配置 */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-[var(--dex-text)]">
                真实可学配招（点击槽位替换）
              </h3>
              <button
                type="button"
                onClick={handleAutoMoves}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 px-2.5 py-1 text-[11px] font-semibold text-sky-700 hover:border-sky-400/60 dark:text-sky-300"
              >
                <RotateCcw className="size-3" />
                一键推荐 4 招
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {Array.from({ length: 4 }, (_, mIdx) => {
                const mvName = slot.moves[mIdx] ?? null
                const mvMeta = mvName ? movesMap?.get(mvName) : null
                const isEditing = editingMoveIdx === mIdx
                return (
                  <div
                    key={mIdx}
                    className={`flex items-center justify-between gap-1 rounded-2xl border p-2.5 transition-colors ${
                      isEditing
                        ? 'border-sky-500 bg-sky-500/10'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 hover:border-sky-400/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setEditingMoveIdx(isEditing ? null : mIdx)}
                      className="min-w-0 flex-1 cursor-pointer text-left"
                    >
                      <p className="truncate text-xs font-bold text-[var(--dex-text)]">
                        {mvName ?? `+ 选择招式 ${mIdx + 1}`}
                      </p>
                      <p className="mt-0.5 text-[10px] text-[var(--dex-text-muted)]">
                        {mvMeta
                          ? `${mvMeta.type} · ${mvMeta.category}${mvMeta.power && mvMeta.power !== '—' ? ` · 威 ${mvMeta.power}` : ''}`
                          : mvName
                            ? '加载招式参数…'
                            : '从真实可学列表中选'}
                      </p>
                    </button>
                    {mvName && (
                      <button
                        type="button"
                        title="查看招式百科详情"
                        aria-label={`查看${mvName}详情`}
                        onClick={() => openMoveFromBridge(mvName, { clearHistory: true })}
                        className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] hover:bg-black/[0.06] hover:text-sky-600 dark:hover:bg-white/[0.1]"
                      >
                        <HelpCircle className="size-3.5" />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>

            {editingMoveIdx !== null && (
              <div className="space-y-2 rounded-2xl border border-sky-400/50 bg-[var(--dex-panel-bg)]/95 p-3">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--dex-text-muted)]" />
                    <input
                      type="search"
                      value={moveQuery}
                      onChange={(e) => setMoveQuery(e.target.value)}
                      placeholder="搜招式名 / 属性 / 定位（如 强化、回复、先制）…"
                      className="h-8 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75 pr-3 pl-8 text-xs text-[var(--dex-text)] outline-none focus:border-sky-400/70"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingMoveIdx(null)}
                    className="cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-semibold text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
                  >
                    收起
                  </button>
                </div>

                {loadingMoves && learnableMoves.length === 0 ? (
                  <p className="py-4 text-center text-xs text-[var(--dex-text-muted)]">
                    正在加载完整可学招式库…
                  </p>
                ) : (
                  <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
                    {filteredMoves.slice(0, 60).map((opt) => {
                      const alreadySelected = slot.moves.includes(opt.move.nameZh)
                      return (
                        <button
                          key={opt.move.id}
                          type="button"
                          onClick={() => {
                            const nextMoves = [...slot.moves]
                            while (nextMoves.length <= editingMoveIdx) nextMoves.push('')
                            const dupIdx = nextMoves.indexOf(opt.move.nameZh)
                            if (dupIdx >= 0 && dupIdx !== editingMoveIdx) {
                              nextMoves[dupIdx] = nextMoves[editingMoveIdx]
                            }
                            nextMoves[editingMoveIdx] = opt.move.nameZh
                            onUpdateSlot(slotIndex, {
                              ...slot,
                              moves: nextMoves.filter(Boolean).slice(0, 4),
                            })
                            setEditingMoveIdx(null)
                            setMoveQuery('')
                          }}
                          className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs transition-colors ${
                            alreadySelected
                              ? 'bg-sky-500/15 font-semibold text-sky-900 dark:text-sky-100'
                              : 'hover:bg-black/[0.045] dark:hover:bg-white/[0.07]'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            <TypeBadge type={opt.effectiveType} size="sm" />
                            <span className="truncate font-semibold">{opt.move.nameZh}</span>
                            <span className="shrink-0 rounded bg-black/[0.06] px-1 py-0.5 text-[9px] text-[var(--dex-text-muted)] dark:bg-white/[0.09]">
                              {opt.tag}
                            </span>
                          </div>
                          <span className="lg-num shrink-0 text-[10px] text-[var(--dex-text-muted)]">
                            {opt.move.category} · {opt.power > 0 ? `威 ${opt.power}` : '变化'}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 精编携带道具快选 */}
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-[var(--dex-text)]">携带道具建议</h3>
              {slot.item && (
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => openItem(slot.item!)}
                    className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-sky-600 hover:underline dark:text-sky-300"
                  >
                    <HelpCircle className="size-3" />
                    查道具效果
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSlot(slotIndex, { ...slot, item: null })}
                    className="cursor-pointer text-[11px] text-[var(--dex-text-muted)] hover:text-rose-500"
                  >
                    清空道具
                  </button>
                </div>
              )}
            </div>

            {slot.item && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs">
                <button
                  type="button"
                  onClick={() => openItem(slot.item!)}
                  title={`查看「${slot.item}」完整道具详情`}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-emerald-500/45 bg-white/80 px-2.5 py-0.5 font-bold text-emerald-900 transition-colors hover:border-emerald-500 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:border-emerald-400/40 dark:bg-white/10 dark:text-emerald-100 dark:hover:bg-white/15"
                >
                  <ItemIcon itemName={slot.item} category="battle" size="xs" />
                  <span>当前：{slot.item}</span>
                  <HelpCircle className="size-3 opacity-80" />
                </button>
                {itemDesc && (
                  <span className="text-[11px] text-[var(--dex-text-muted)]">{itemDesc}</span>
                )}
              </div>
            )}

            <input
              type="search"
              value={itemFilter}
              onChange={(e) => setItemFilter(e.target.value)}
              placeholder="快速筛选常用道具（如 剩饭 / 宝珠 / 披带 / 岩石）…"
              className="h-8 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 px-3 text-xs text-[var(--dex-text)] outline-none focus:border-sky-400/70"
            />

            <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto pr-1">
              {filteredItems.map((it) => {
                const active = slot.item === it.nameZh
                return (
                  <button
                    key={it.nameZh}
                    type="button"
                    title={it.shortDesc}
                    onClick={() => onUpdateSlot(slotIndex, { ...slot, item: it.nameZh })}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-emerald-500/65 bg-emerald-500/18 text-emerald-900 dark:text-emerald-100'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 text-[var(--dex-text)] hover:border-sky-400/60'
                    }`}
                  >
                    <ItemIcon itemName={it.nameZh} category="battle" size="xs" />
                    <span>{it.nameZh}</span>
                  </button>
                )
              })}
            </div>
          </section>
        </div>
      </aside>
    </div>,
    document.body,
  )
}
