import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useBackHandler } from '@/lib/backHandler'
import { Check, Search, Sparkles, X } from 'lucide-react'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { indexBattleRoster, searchBattleRoster } from '@/lib/battleRosterSearch'
import {
  buildRecommendedMovesForEntry,
  getEntryFirstGen,
  getMemberDisplayName,
  pickBestAbility,
  pickDefaultItemForEntry,
  recommendTeamAdditions,
} from '@/lib/teamBuilderEngine'
import type { BattleRosterEntry } from '@/types/battle'
import type { MoveEntryDict, MoveLearnsetData, PokemonTypeZh } from '@/types/pokemon'
import type { TeamMemberSlot, TeamRecommendFocus } from '@/types/team'

export interface TeamPickerDrawerProps {
  open: boolean
  targetSlotIndex: number
  currentMembers: ReadonlyArray<TeamMemberSlot | null>
  roster: readonly BattleRosterEntry[]
  caughtSet: ReadonlySet<number>
  movesMap: Map<string, MoveEntryDict> | null
  learnsetIndex: MoveLearnsetData | null
  excludeLegendary: boolean
  caughtOnly: boolean
  genFilter: number | null
  nativeGenOnly: boolean
  initialResistType?: PokemonTypeZh | null
  onToggleExcludeLegendary: (v: boolean) => void
  onToggleCaughtOnly: (v: boolean) => void
  onChangeGenFilter: (gen: number | null) => void
  onToggleNativeGenOnly: (v: boolean) => void
  onClose: () => void
  onPickMember: (slotIndex: number, nextSlot: TeamMemberSlot, autoAdvance?: boolean) => void
}

const FOCUS_OPTIONS: ReadonlyArray<{ value: TeamRecommendFocus; label: string }> = [
  { value: 'balanced', label: '综合最补短板' },
  { value: 'defense', label: '补防线联防' },
  { value: 'offense', label: '补进攻盲点' },
  { value: 'speed-role', label: '补物特与速线' },
]

export function TeamPickerDrawer({
  open,
  targetSlotIndex,
  currentMembers,
  roster,
  caughtSet,
  movesMap,
  learnsetIndex,
  excludeLegendary,
  caughtOnly,
  genFilter,
  nativeGenOnly,
  initialResistType = null,
  onToggleExcludeLegendary,
  onToggleCaughtOnly,
  onChangeGenFilter,
  onToggleNativeGenOnly,
  onClose,
  onPickMember,
}: TeamPickerDrawerProps) {
  const [query, setQuery] = useState('')
  const [focus, setFocus] = useState<TeamRecommendFocus>('balanced')
  const [resistType, setResistType] = useState<PokemonTypeZh | null>(null)

  useEffect(() => {
    if (open) {
      setResistType(initialResistType)
      setFocus(initialResistType ? 'defense' : 'balanced')
      setQuery('')
    }
  }, [open, initialResistType])

  useBackHandler(
    open,
    () => {
      onClose()
      return true
    },
    { priority: 10, id: 'team-picker-drawer' },
  )

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const indexed = useMemo(() => indexBattleRoster(roster), [roster])

  // 计算排除目标槽位后的基准队伍（替换时不让目标本身干扰）
  const baseMembers = useMemo(
    () => currentMembers.map((m, i) => (i === targetSlotIndex ? null : m)),
    [currentMembers, targetSlotIndex],
  )

  const usedItems = useMemo(() => {
    const s = new Set<string>()
    baseMembers.forEach((m) => {
      if (m?.item) s.add(m.item)
    })
    return s
  }, [baseMembers])

  const searchResults = useMemo(() => {
    if (!query.trim()) return []
    return searchBattleRoster(indexed, query, 18)
  }, [indexed, query])

  const recommendations = useMemo(() => {
    if (!open || query.trim()) return []
    return recommendTeamAdditions(baseMembers, roster, {
      focus,
      targetResistType: resistType,
      excludeLegendary,
      caughtOnly,
      caughtSet,
      genFilter,
      nativeGenOnly,
      finalEvoOnly: true,
      includeSpecialBattleForms: false,
      limit: 12,
      movesMap,
      learnsetData: learnsetIndex,
    })
  }, [
    open,
    query,
    baseMembers,
    roster,
    focus,
    resistType,
    excludeLegendary,
    caughtOnly,
    caughtSet,
    genFilter,
    nativeGenOnly,
    movesMap,
    learnsetIndex,
  ])

  if (!open) return null

  const existingSpeciesIds = new Set<number>()
  baseMembers.forEach((s) => {
    if (s) {
      const id = Number.parseInt(s.entryKey.split(':')[0] ?? '', 10)
      if (Number.isFinite(id)) existingSpeciesIds.add(id)
    }
  })

  const handleChooseEntry = (
    entry: BattleRosterEntry,
    preset?: { ability: string | null; moves: string[]; item: string | null; roleLabel: string; reason: string },
  ) => {
    const ability = preset?.ability !== undefined ? preset.ability : pickBestAbility(entry)
    const moves =
      preset?.moves && preset.moves.length > 0
        ? preset.moves
        : movesMap && learnsetIndex
          ? buildRecommendedMovesForEntry(entry, movesMap, learnsetIndex, genFilter)
          : []
    const item =
      preset?.item !== undefined
        ? preset.item
        : pickDefaultItemForEntry(entry, moves, ability, usedItems)

    onPickMember(
      targetSlotIndex,
      {
        entryKey: entry.key,
        ability,
        moves,
        item,
        roleLabel: preset?.roleLabel ?? '自由选入',
        reason: preset?.reason ?? `种族值 ${entry.baseStats.total} · 手动选入阵容`,
        locked: false,
      },
      true,
    )
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={`选择宝可梦填入槽位 ${targetSlotIndex + 1}`}
    >
      <div className="fixed inset-0 bg-slate-950/45 backdrop-blur-[2px]" onClick={onClose} />
      <aside className="relative z-10 flex h-full w-full max-w-xl flex-col overflow-hidden border-l border-[var(--dex-border)]/80 bg-[var(--dex-screen-bg)]/96 shadow-2xl backdrop-blur-xl">
        {/* 顶部搜索 */}
        <div className="shrink-0 space-y-2.5 border-b border-[var(--dex-border)]/70 bg-[var(--dex-panel-bg)]/85 p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[var(--dex-text)]">
                {currentMembers[targetSlotIndex]
                  ? `替换槽位 ${targetSlotIndex + 1}`
                  : `填入槽位 ${targetSlotIndex + 1}`}
              </h2>
              <p className="text-[11px] text-[var(--dex-text-muted)]">
                直接搜喜欢的宝可梦，或从下方智能补位推荐中一键挑最搭的
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭选宠抽屉"
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜中文名、编号或形态（如 烈咬陆鲨 / 阿罗拉九尾 / 钢铠鸦）…"
              className="h-9 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75 pr-3 pl-9 text-xs text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)] focus:border-sky-400/70"
            />
          </div>

          {/* 3 枚轻开关 + 4 定位筛选 */}
          {!query.trim() && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {FOCUS_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setFocus(opt.value)
                      if (opt.value !== 'defense') setResistType(null)
                    }}
                    className={`cursor-pointer rounded-full border px-2.5 py-1 text-[10.5px] font-semibold transition-colors ${
                      focus === opt.value
                        ? 'border-sky-500/70 bg-sky-500/18 text-sky-900 dark:text-sky-100'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
                {resistType && (
                  <button
                    type="button"
                    onClick={() => setResistType(null)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-1 text-[10.5px] font-bold text-rose-700 dark:text-rose-200"
                  >
                    优先抗{resistType}
                    <X className="size-3" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                <button
                  type="button"
                  onClick={() => onToggleExcludeLegendary(!excludeLegendary)}
                  className={`cursor-pointer rounded-full border px-2.5 py-0.5 font-medium ${
                    excludeLegendary
                      ? 'border-emerald-500/50 bg-emerald-500/14 text-emerald-800 dark:text-emerald-200'
                      : 'border-[var(--dex-border)] text-[var(--dex-text-muted)]'
                  }`}
                >
                  排除神兽
                </button>
                <button
                  type="button"
                  onClick={() => onToggleCaughtOnly(!caughtOnly)}
                  className={`cursor-pointer rounded-full border px-2.5 py-0.5 font-medium ${
                    caughtOnly
                      ? 'border-emerald-500/50 bg-emerald-500/14 text-emerald-800 dark:text-emerald-200'
                      : 'border-[var(--dex-border)] text-[var(--dex-text-muted)]'
                  }`}
                >
                  仅已收服
                </button>
                <select
                  aria-label="限定世代过签"
                  value={genFilter === null ? 'all' : String(genFilter)}
                  onChange={(e) =>
                    onChangeGenFilter(e.target.value === 'all' ? null : Number(e.target.value))
                  }
                  className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--dex-text)] outline-none"
                >
                  <option value="all">全世代图鉴</option>
                  {[9, 8, 7, 6, 5, 4, 3, 2, 1].map((g) => (
                    <option key={g} value={g}>
                      第 {g} 世代过签
                    </option>
                  ))}
                </select>
                {genFilter !== null && (
                  <button
                    type="button"
                    onClick={() => onToggleNativeGenOnly(!nativeGenOnly)}
                    className={`cursor-pointer rounded-full border px-2.5 py-0.5 font-medium ${
                      nativeGenOnly
                        ? 'border-violet-500/55 bg-violet-500/16 text-violet-800 dark:text-violet-200'
                        : 'border-[var(--dex-border)] text-[var(--dex-text-muted)]'
                    }`}
                  >
                    仅本代新宠
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* 候选列表 */}
        <div className="flex-1 overflow-y-auto p-4">
          {query.trim() ? (
            searchResults.length === 0 ? (
              <p className="py-10 text-center text-xs text-[var(--dex-text-muted)]">
                未找到匹配的宝可梦或形态。
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {searchResults.map((entry) => {
                  const name = getMemberDisplayName(entry)
                  const dup = existingSpeciesIds.has(entry.id)
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      disabled={dup}
                      onClick={() => handleChooseEntry(entry)}
                      className={`flex items-center gap-2.5 rounded-2xl border p-2.5 text-left transition-colors ${
                        dup
                          ? 'cursor-not-allowed border-[var(--dex-border)]/50 bg-[var(--dex-panel-subtle)]/40 opacity-55'
                          : 'cursor-pointer border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 hover:border-sky-400/70'
                      }`}
                    >
                      <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-[var(--dex-panel-subtle)]/75 p-0.5">
                        <MediaImage
                          id={entry.mediaId}
                          fallbackId={entry.id}
                          alt={name}
                          className="size-full"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                          <p className="truncate text-xs font-bold text-[var(--dex-text)]">{name}</p>
                          {dup && <span className="shrink-0 text-[9.5px] text-amber-600">已在队</span>}
                          {!dup && genFilter !== null && !entry.gens.includes(genFilter) && (
                            <span className="shrink-0 rounded bg-amber-500/15 px-1 text-[9px] font-semibold text-amber-700 dark:text-amber-200">
                              第{getEntryFirstGen(entry)}–{Math.max(...entry.gens)}代
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1">
                          {entry.types.map((t) => (
                            <TypeBadge key={t} type={t} size="sm" />
                          ))}
                          <span className="lg-num text-[10px] text-[var(--dex-text-muted)]">
                            {entry.baseStats.total}
                          </span>
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            )
          ) : recommendations.length === 0 ? (
            <p className="py-10 text-center text-xs text-[var(--dex-text-muted)]">
              当前筛选条件下暂无补位候选，试试放宽「仅已收服」或「排除神兽」。
            </p>
          ) : (
            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--dex-text-muted)]">
                <Sparkles className="size-3.5 text-amber-500" />
                {resistType
                  ? `优先推荐抵抗或免疫「${resistType}」系的强力补位`
                  : '基于当前队伍短板实时算出的最优补位 Top 12'}
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {recommendations.map((rec) => {
                  const name = getMemberDisplayName(rec.entry)
                  return (
                    <button
                      key={rec.entry.key}
                      type="button"
                      onClick={() =>
                        handleChooseEntry(rec.entry, {
                          ability: rec.recommendedAbility,
                          moves: rec.recommendedMoves,
                          item: rec.recommendedItem,
                          roleLabel: rec.roleLabel,
                          reason: rec.reason,
                        })
                      }
                      className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-2.5 text-left transition-all hover:border-sky-400/70 hover:shadow-xs"
                    >
                      <div className="relative flex size-12 shrink-0 items-center justify-center rounded-xl bg-[var(--dex-panel-subtle)]/75 p-0.5">
                        <MediaImage
                          id={rec.entry.mediaId}
                          fallbackId={rec.entry.id}
                          alt={name}
                          className="size-full"
                        />
                        {rec.isCaught && (
                          <span className="absolute right-0 bottom-0 flex size-3.5 items-center justify-center rounded-full bg-emerald-500 text-white">
                            <Check className="size-2 stroke-[3]" />
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate text-xs font-bold text-[var(--dex-text)]">
                            {name}
                          </span>
                          <span className="shrink-0 rounded-full bg-sky-500/14 px-1.5 py-0.5 text-[9.5px] font-semibold text-sky-800 dark:text-sky-200">
                            {rec.roleLabel}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          {rec.entry.types.map((t) => (
                            <TypeBadge key={t} type={t} size="sm" />
                          ))}
                          <span className="lg-num text-[10px] text-[var(--dex-text-muted)]">
                            族{rec.entry.baseStats.total} · 速{rec.entry.baseStats.spe}
                          </span>
                        </div>
                        <p className="line-clamp-1 text-[10.5px] text-emerald-700 dark:text-emerald-300">
                          {rec.reason}
                        </p>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  )
}
