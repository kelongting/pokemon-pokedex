import { useEffect, useMemo, useState } from 'react'
import { Backpack, Disc3, Gift, ShoppingBag } from 'lucide-react'
import { openItemFromBridge, openMoveFromBridge } from '@/lib/encyclopediaBridge'
import type { LocationItemEntry } from '@/types/location'

type ItemBucketFilter = 'all' | 'pickup' | 'shop' | 'tm' | 'npc'

export interface LocationItemsSectionProps {
  items: LocationItemEntry[]
  defaultVersionId?: string | null
  currentLocationId?: string
  currentLocationNameZh?: string
  compact?: boolean
  className?: string
}

const BUCKET_META: Record<
  Exclude<ItemBucketFilter, 'all'>,
  { label: string; icon: typeof Backpack; badgeClass: string }
> = {
  pickup: {
    label: '地上/隐藏拾取',
    icon: Backpack,
    badgeClass: 'bg-sky-500/12 text-sky-700 dark:text-sky-300',
  },
  shop: {
    label: '商店/兑换',
    icon: ShoppingBag,
    badgeClass: 'bg-amber-500/14 text-amber-700 dark:text-amber-300',
  },
  tm: {
    label: 'TM/TR/HM',
    icon: Disc3,
    badgeClass: 'bg-violet-500/14 text-violet-700 dark:text-violet-300',
  },
  npc: {
    label: 'NPC 赠送/其他',
    icon: Gift,
    badgeClass: 'bg-emerald-500/14 text-emerald-700 dark:text-emerald-300',
  },
}

function normalizeBucketGroup(bucket: LocationItemEntry['bucket']): Exclude<ItemBucketFilter, 'all'> {
  if (bucket === 'pickup' || bucket === 'shop' || bucket === 'tm') return bucket
  return 'npc'
}

export function LocationItemsSection({
  items,
  defaultVersionId = null,
  currentLocationId,
  currentLocationNameZh,
  compact = false,
  className = '',
}: LocationItemsSectionProps) {
  const [bucketFilter, setBucketFilter] = useState<ItemBucketFilter>('all')
  const [selectedGen, setSelectedGen] = useState<number | 'all'>('all')

  useEffect(() => {
    setBucketFilter('all')
    setSelectedGen('all')
  }, [items])

  const counts = useMemo(() => {
    const out: Record<ItemBucketFilter, number> = {
      all: items.length,
      pickup: 0,
      shop: 0,
      tm: 0,
      npc: 0,
    }
    for (const entry of items) {
      out[normalizeBucketGroup(entry.bucket)] += 1
    }
    return out
  }, [items])

  const availableGens = useMemo(() => {
    const set = new Set<number>()
    for (const entry of items) {
      if (Number.isInteger(entry.gen) && entry.gen >= 1) set.add(entry.gen)
    }
    return Array.from(set).sort((a, b) => b - a)
  }, [items])

  const filteredItems = useMemo(() => {
    return items.filter((entry) => {
      if (bucketFilter !== 'all' && normalizeBucketGroup(entry.bucket) !== bucketFilter) {
        return false
      }
      if (selectedGen !== 'all' && entry.gen !== selectedGen) return false
      return true
    })
  }, [items, bucketFilter, selectedGen])

  const grouped = useMemo(() => {
    const order: Array<Exclude<ItemBucketFilter, 'all'>> = ['pickup', 'shop', 'tm', 'npc']
    const map = new Map<Exclude<ItemBucketFilter, 'all'>, LocationItemEntry[]>()
    for (const entry of filteredItems) {
      const group = normalizeBucketGroup(entry.bucket)
      const list = map.get(group)
      if (list) list.push(entry)
      else map.set(group, [entry])
    }
    return order
      .filter((key) => (map.get(key)?.length ?? 0) > 0)
      .map((key) => ({ key, rows: map.get(key)! }))
  }, [filteredItems])

  const pushFrom = useMemo(
    () =>
      currentLocationId
        ? {
            kind: 'location' as const,
            name: currentLocationNameZh?.trim() || '地点详情',
            locationId: currentLocationId,
            versionId: defaultVersionId ?? undefined,
          }
        : undefined,
    [currentLocationId, currentLocationNameZh, defaultVersionId],
  )

  const handleOpenItem = (entry: LocationItemEntry) => {
    const target = entry.itemId ?? entry.nameZh
    if (!target?.trim()) return
    openItemFromBridge(target, pushFrom ? { pushFrom } : undefined)
  }

  const handleOpenMove = (entry: LocationItemEntry) => {
    const target = entry.moveNameZh ?? entry.tmCode ?? entry.nameZh
    if (!target?.trim()) return
    openMoveFromBridge(target, pushFrom ? { pushFrom } : undefined)
  }

  if (items.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/40 px-4 py-10 text-center text-sm text-[var(--dex-text-muted)]">
        百科暂未录入该地点的道具、商店或招式机清单。
      </div>
    )
  }

  return (
    <div className={`flex flex-col gap-3 ${className}`}>
      {/* 分组筛选栏 */}
      <div className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setBucketFilter('all')}
            className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
              bucketFilter === 'all'
                ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
            }`}
          >
            全部 ({counts.all})
          </button>
          {(['pickup', 'shop', 'tm', 'npc'] as const).map((key) => {
            const meta = BUCKET_META[key]
            const Icon = meta.icon
            const active = bucketFilter === key
            return (
              <button
                key={key}
                type="button"
                onClick={() => setBucketFilter(key)}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  active
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                <Icon className="size-3" aria-hidden="true" />
                {meta.label} ({counts[key]})
              </button>
            )
          })}
        </div>

        {availableGens.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--dex-border)]/60 pt-2">
            <span className="mr-0.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
              世代：
            </span>
            <button
              type="button"
              onClick={() => setSelectedGen('all')}
              className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                selectedGen === 'all'
                  ? 'border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] text-[var(--dex-accent-text)]'
                  : 'border-[var(--dex-border)]/70 bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
              }`}
            >
              全部
            </button>
            {availableGens.map((gen) => (
              <button
                key={gen}
                type="button"
                onClick={() => setSelectedGen(gen)}
                className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                  selectedGen === gen
                    ? 'border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] text-[var(--dex-accent-text)]'
                    : 'border-[var(--dex-border)]/70 bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                Gen {gen}
              </button>
            ))}
          </div>
        )}
      </div>

      {grouped.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/40 px-4 py-8 text-center text-xs text-[var(--dex-text-muted)]">
          当前分组与世代筛选下暂无道具记录。
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {grouped.map(({ key, rows }) => {
            const meta = BUCKET_META[key]
            const Icon = meta.icon
            return (
              <section
                key={key}
                className="overflow-hidden rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]"
              >
                <header className="flex items-center justify-between gap-2 border-b border-[var(--dex-border)]/75 bg-[var(--dex-panel-subtle)]/65 px-3.5 py-2">
                  <h3 className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--dex-text)]">
                    <Icon className="size-3.5 text-[var(--dex-accent-text)]" aria-hidden="true" />
                    {meta.label}
                  </h3>
                  <span className="rounded-full bg-[var(--dex-panel-bg)] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--dex-text-muted)]">
                    {rows.length} 项
                  </span>
                </header>

                <div className="dex-table-scroll">
                  <table className={`w-full border-collapse text-left ${compact ? 'min-w-[460px]' : 'min-w-[540px]'}`}>
                    <thead>
                      <tr className="border-b border-[var(--dex-border)]/60 text-[11px] font-semibold text-[var(--dex-text-muted)]">
                        <th className="px-3 py-2">道具 / 招式机</th>
                        <th className="px-2.5 py-2">版本</th>
                        <th className="px-2.5 py-2">价格</th>
                        <th className="px-3 py-2">获取条件 / 位置备注</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--dex-border)]/50">
                      {rows.map((entry, idx) => {
                        const isTm = key === 'tm' || Boolean(entry.tmCode) || Boolean(entry.moveNameZh)
                        return (
                          <tr
                            key={`${key}-${entry.tmCode ?? entry.itemId ?? entry.nameZh}-${entry.gen}-${idx}`}
                            className="transition-colors hover:bg-[var(--dex-panel-subtle)]/45"
                          >
                            <td className="px-3 py-2 align-middle">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {entry.tmCode && (
                                  <span
                                    className={`inline-flex rounded px-1.5 py-px font-mono text-[10px] font-bold ${meta.badgeClass}`}
                                  >
                                    {entry.tmCode}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    isTm ? handleOpenMove(entry) : handleOpenItem(entry)
                                  }
                                  className="cursor-pointer text-left text-xs font-semibold text-[var(--dex-accent-text)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
                                  title={
                                    isTm
                                      ? `查看招式「${entry.moveNameZh ?? entry.nameZh}」详情`
                                      : `查看道具「${entry.nameZh}」详情`
                                  }
                                >
                                  {isTm && entry.moveNameZh ? entry.moveNameZh : entry.nameZh}
                                </button>
                                {isTm && entry.itemId && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenItem(entry)}
                                    className="cursor-pointer rounded border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-1.5 py-px text-[10px] font-medium text-[var(--dex-text-muted)] transition-colors hover:border-[var(--dex-accent-border)] hover:text-[var(--dex-accent-text)]"
                                  >
                                    看道具
                                  </button>
                                )}
                                {entry.sourceSubPage && (
                                  <span className="rounded border border-[var(--dex-accent-border)]/65 bg-[var(--dex-accent-soft)]/70 px-1.5 py-px text-[10px] font-medium text-[var(--dex-accent-text)]">
                                    {entry.sourceSubPage}
                                  </span>
                                )}
                              </div>
                              {isTm && entry.moveNameZh && entry.nameZh !== entry.moveNameZh && (
                                <p className="mt-0.5 text-[10px] text-[var(--dex-text-muted)]">
                                  {entry.nameZh}
                                </p>
                              )}
                            </td>
                            <td className="px-2.5 py-2 align-middle">
                              <div className="flex flex-col gap-0.5">
                                <span className="text-[10px] font-semibold text-[var(--dex-text-muted)]">
                                  Gen {entry.gen}
                                </span>
                                <span className="text-xs text-[var(--dex-text)]">
                                  {entry.versions || '—'}
                                </span>
                              </div>
                            </td>
                            <td className="px-2.5 py-2 align-middle text-xs tabular-nums text-[var(--dex-text)]">
                              {entry.price ? (
                                <span className="inline-flex rounded bg-[var(--dex-panel-subtle)] px-1.5 py-0.5 text-[11px] font-semibold">
                                  {entry.price}
                                </span>
                              ) : (
                                <span className="text-[var(--dex-text-muted)]">—</span>
                              )}
                            </td>
                            <td className="px-3 py-2 align-middle text-xs text-[var(--dex-text-muted)]">
                              {entry.condition || '—'}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
