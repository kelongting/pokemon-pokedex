import { ArrowLeftRight, Check, Lock, Plus, Trash2, Unlock } from 'lucide-react'
import { useItemDialog } from '@/components/ItemDetailDialog'
import { ItemIcon } from '@/components/ItemIcon'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { getMemberDisplayName } from '@/lib/teamBuilderEngine'
import { getTypeStyle } from '@/lib/typeColors'
import type { BattleRosterEntry } from '@/types/battle'
import type { TeamMemberSlot } from '@/types/team'

export interface TeamRosterStageProps {
  members: ReadonlyArray<TeamMemberSlot | null>
  rosterMap: ReadonlyMap<string, BattleRosterEntry>
  caughtSet: ReadonlySet<number>
  genFilter: number | null
  loadingMoves: boolean
  onSlotClick: (slotIndex: number) => void
  onQuickReplace: (slotIndex: number) => void
  onToggleLock: (slotIndex: number) => void
  onRemoveSlot: (slotIndex: number) => void
}

export function TeamRosterStage({
  members,
  rosterMap,
  caughtSet,
  genFilter,
  loadingMoves,
  onSlotClick,
  onQuickReplace,
  onToggleLock,
  onRemoveSlot,
}: TeamRosterStageProps) {
  const { openItem } = useItemDialog()

  return (
    <section
      aria-label="六人冠军阵容槽"
      className="relative z-0 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6"
    >
      {Array.from({ length: 6 }, (_, idx) => {
        const slot = members[idx] ?? null
        const entry = slot ? rosterMap.get(slot.entryKey) ?? null : null

        if (!slot || !entry) {
          return (
            <button
              key={`empty-${idx}`}
              type="button"
              onClick={() => onSlotClick(idx)}
              className="group flex min-h-[228px] cursor-pointer flex-col items-center justify-center gap-2.5 rounded-3xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/55 p-4 text-center backdrop-blur-md transition-all hover:border-sky-400/70 hover:bg-[var(--dex-panel-bg)]/85 active:scale-[0.985]"
            >
              <span className="flex size-12 items-center justify-center rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text-muted)] transition-colors group-hover:border-sky-400/60 group-hover:text-sky-600 dark:group-hover:text-sky-300">
                <Plus className="size-6" />
              </span>
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-[var(--dex-text)]">槽位 {idx + 1}</p>
                <p className="text-[11px] text-[var(--dex-text-muted)]">选宠或智能补位</p>
              </div>
            </button>
          )
        }

        const primaryType = entry.types[0] ?? '一般'
        const glow = getTypeStyle(primaryType).softGlow
        const displayName = getMemberDisplayName(entry)
        const isCaught = caughtSet.has(entry.id)
        const isOutOfGen = genFilter !== null && !entry.gens.includes(genFilter)
        const isLocked = Boolean(slot.locked)
        const roleLabel = slot.roleLabel ?? (isLocked ? '本命核心' : `位 ${idx + 1}`)

        return (
          <article
            key={`${slot.entryKey}-${idx}`}
            onClick={() => onSlotClick(idx)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onSlotClick(idx)
              }
            }}
            className="group relative flex min-h-[228px] cursor-pointer flex-col overflow-hidden rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-3 backdrop-blur-md transition-all hover:-translate-y-0.5 hover:border-sky-400/70 hover:shadow-md"
            style={{
              backgroundImage: `radial-gradient(120% 70% at 50% -10%, ${glow} 0%, transparent 72%)`,
            }}
          >
            {/* 顶部：角色徽章 + 微操作 */}
            <div className="flex items-center justify-between gap-1">
              <span
                className={`inline-flex max-w-[110px] items-center gap-1 truncate rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  isLocked
                    ? 'bg-amber-500/18 text-amber-800 ring-1 ring-amber-500/35 dark:bg-amber-400/18 dark:text-amber-200'
                    : 'bg-black/[0.06] text-[var(--dex-text)] dark:bg-white/[0.1]'
                }`}
              >
                {isLocked && <Lock className="size-2.5 shrink-0" />}
                <span className="truncate">{roleLabel}</span>
              </span>

              <div
                className="flex shrink-0 items-center gap-0.5 opacity-80 transition-opacity group-hover:opacity-100"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  title={isLocked ? '取消锁定' : '锁定为核心'}
                  aria-label={isLocked ? `取消锁定${displayName}` : `锁定${displayName}为核心`}
                  onClick={() => onToggleLock(idx)}
                  className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] transition-colors hover:bg-black/[0.06] hover:text-amber-600 dark:hover:bg-white/[0.1] dark:hover:text-amber-300"
                >
                  {isLocked ? <Lock className="size-3 text-amber-500" /> : <Unlock className="size-3" />}
                </button>
                <button
                  type="button"
                  title="替换此位"
                  aria-label={`替换${displayName}`}
                  onClick={() => onQuickReplace(idx)}
                  className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] transition-colors hover:bg-black/[0.06] hover:text-sky-600 dark:hover:bg-white/[0.1] dark:hover:text-sky-300"
                >
                  <ArrowLeftRight className="size-3" />
                </button>
                <button
                  type="button"
                  title="移出阵容"
                  aria-label={`移出${displayName}`}
                  onClick={() => onRemoveSlot(idx)}
                  className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] transition-colors hover:bg-rose-500/12 hover:text-rose-600 dark:hover:text-rose-300"
                >
                  <Trash2 className="size-3" />
                </button>
              </div>
            </div>

            {/* 立绘 */}
            <div className="relative mx-auto my-1.5 flex size-[76px] items-center justify-center transition-transform duration-200 group-hover:scale-[1.06] sm:size-[84px]">
              <MediaImage
                id={entry.mediaId}
                fallbackId={entry.id}
                alt={displayName}
                className="size-full drop-shadow-sm"
              />
              {isCaught && (
                <span
                  title="已在图鉴收服"
                  className="absolute right-0 bottom-0 flex size-4 items-center justify-center rounded-full bg-emerald-500 text-white shadow-xs ring-2 ring-[var(--dex-panel-bg)]"
                >
                  <Check className="size-2.5 stroke-[3]" />
                </span>
              )}
            </div>

            {/* 名称 + 属性 */}
            <div className="flex flex-col items-center gap-1 text-center">
              <div className="flex max-w-full items-center gap-1">
                <h3 className="truncate text-[13px] font-bold text-[var(--dex-text)]">
                  {displayName}
                </h3>
                {isOutOfGen && (
                  <span className="shrink-0 rounded bg-amber-100 px-1 py-0.5 text-[9px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                    未过签
                  </span>
                )}
              </div>
              <div className="flex items-center justify-center gap-1">
                {entry.types.map((t) => (
                  <TypeBadge key={t} type={t} size="sm" />
                ))}
              </div>
            </div>

            {/* 1 行特性 + 携带道具胶囊 */}
            <p className="mt-1.5 truncate text-center text-[11px] font-medium text-[var(--dex-text-muted)]">
              {slot.ability ? `特性：${slot.ability}` : '无特性'}
            </p>
            {slot.item && (
              <div className="mt-1 flex justify-center">
                <button
                  type="button"
                  title={`查看「${slot.item}」道具详情`}
                  onClick={(e) => {
                    e.stopPropagation()
                    openItem(slot.item!)
                  }}
                  className="inline-flex max-w-full cursor-pointer items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 transition-colors hover:border-emerald-500/70 hover:bg-emerald-500/18 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#3291FF] dark:border-emerald-400/35 dark:bg-emerald-500/15 dark:text-emerald-200 dark:hover:bg-emerald-500/25"
                >
                  <ItemIcon itemName={slot.item} category="battle" size="xs" />
                  <span className="truncate">{slot.item}</span>
                </button>
              </div>
            )}

            {/* 2×2 极简四招标签 */}
            <div className="mt-auto grid grid-cols-2 gap-1 pt-2">
              {slot.moves.length > 0 ? (
                Array.from({ length: 4 }, (_, mIdx) => {
                  const mv = slot.moves[mIdx]
                  return (
                    <span
                      key={mIdx}
                      className={`truncate rounded-lg px-1.5 py-0.5 text-center text-[10px] font-medium ${
                        mv
                          ? 'bg-black/[0.045] text-[var(--dex-text)] dark:bg-white/[0.075]'
                          : 'border border-dashed border-[var(--dex-border)]/70 text-[var(--dex-text-muted)]/60'
                      }`}
                    >
                      {mv ?? '—'}
                    </span>
                  )
                })
              ) : loadingMoves ? (
                <>
                  <span className="h-[18px] animate-pulse rounded-lg bg-black/[0.05] dark:bg-white/[0.07]" />
                  <span className="h-[18px] animate-pulse rounded-lg bg-black/[0.05] dark:bg-white/[0.07]" />
                  <span className="h-[18px] animate-pulse rounded-lg bg-black/[0.05] dark:bg-white/[0.07]" />
                  <span className="h-[18px] animate-pulse rounded-lg bg-black/[0.05] dark:bg-white/[0.07]" />
                </>
              ) : (
                <span className="col-span-2 rounded-lg border border-dashed border-[var(--dex-border)] px-2 py-1 text-center text-[10px] text-[var(--dex-text-muted)]">
                  点击精调配招
                </span>
              )}
            </div>
          </article>
        )
      })}
    </section>
  )
}
