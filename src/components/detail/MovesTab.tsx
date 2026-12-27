import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowDown, ArrowUp, Disc3, ListFilter, Search, Zap } from 'lucide-react'
import { GlassButtonGroup, GlassButtonGroupItem, GlassTabs } from '@/components/liquid-glass'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { useMoveDialog } from '@/components/MoveDetailDialog'
import { TypeBadge } from '@/components/TypeBadge'
import { parseTmCodeFromExtra } from '@/lib/itemsLoader'
import { ALL_TYPES, GENERATIONS, getCategoryStyle } from '@/lib/typeColors'
import type { MoveEntry, PokemonDetail, PokemonFormProfile } from '@/types/pokemon'

interface MovesTabProps {
  detail: PokemonDetail
  activeForm: PokemonFormProfile
}

type MoveSourceKey = 'levelUp' | 'tm' | 'egg' | 'tutor'
type MoveMethodKey = MoveSourceKey | 'all'
type MoveRowSource = MoveSourceKey | 'preEvo'
type MoveSortKey = 'level' | 'type' | 'category' | 'power' | 'accuracy'

const MOVE_SOURCE_LABELS: Record<MoveRowSource, string> = {
  levelUp: '升级',
  tm: '学习器',
  egg: '蛋招式',
  tutor: '传授',
  preEvo: '进化前',
}

const TYPE_SORT_ORDER = new Map<string, number>(ALL_TYPES.map((t, idx) => [t, idx]))

function getTypeSortRank(type: string | undefined): number {
  if (!type) return -1
  const idx = TYPE_SORT_ORDER.get(type.trim())
  return idx !== undefined ? idx : ALL_TYPES.length
}

function getCategorySortRank(category: string | undefined): number {
  if (!category) return -1
  if (category.includes('物理')) return 0
  if (category.includes('特殊')) return 1
  if (category.includes('变化')) return 2
  return -1
}

function parseSortNumber(raw: string | undefined): number {
  if (!raw) return -1
  const match = raw.match(/(\d+(?:\.\d+)?)/)
  return match ? Number.parseFloat(match[1]) : -1
}

function getFormFilterKeyword(form: PokemonFormProfile): string {
  if (form.key === 'default' || !form.name) return ''
  const cleaned = form.name
    .replace(/的样子|形态|面具|模样|状态$/g, '')
    .trim()
  return cleaned || form.name.trim()
}

export function MovesTab({ detail, activeForm }: MovesTabProps) {
  const navigate = useNavigate()
  const { openMove } = useMoveDialog()
  const movesByGen = detail.movesByGen ?? {}

  const genCounts = useMemo(() => {
    const map = new Map<number, number>()
    for (const g of GENERATIONS) {
      const bucket = movesByGen[String(g.gen)]
      if (!bucket) {
        map.set(g.gen, 0)
        continue
      }
      const total =
        (bucket.levelUp?.length ?? 0) +
        (bucket.preEvo?.length ?? 0) +
        (bucket.tm?.length ?? 0) +
        (bucket.egg?.length ?? 0) +
        (bucket.tutor?.length ?? 0)
      map.set(g.gen, total)
    }
    return map
  }, [movesByGen])

  const defaultGen = useMemo(() => {
    const available = GENERATIONS.filter((g) => (genCounts.get(g.gen) ?? 0) > 0)
    if (available.length > 0) return available[available.length - 1].gen
    return detail.generation || 9
  }, [genCounts, detail.generation])

  const [selectedGen, setSelectedGen] = useState<number>(defaultGen)
  const [method, setMethod] = useState<MoveMethodKey>('levelUp')
  const [typeFilter, setTypeFilter] = useState<string>('all')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [keyword, setKeyword] = useState<string>('')
  const [sortKey, setSortKey] = useState<MoveSortKey>('level')
  const [sortAsc, setSortAsc] = useState<boolean>(true)

  const currentBucket = movesByGen[String(selectedGen)]
  const formKeyword = getFormFilterKeyword(activeForm)

  const formMatchCountInGen = useMemo(() => {
    if (!formKeyword || !currentBucket) return 0
    const kw = formKeyword.toLowerCase()
    const allEntries = [
      ...(currentBucket.levelUp ?? []),
      ...(currentBucket.preEvo ?? []),
      ...(currentBucket.tm ?? []),
      ...(currentBucket.egg ?? []),
      ...(currentBucket.tutor ?? []),
    ]
    return allEntries.filter((m) =>
      `${m.name ?? ''} ${m.extra ?? ''}`.toLowerCase().includes(kw),
    ).length
  }, [currentBucket, formKeyword])

  const isFilteredByCurrentForm =
    Boolean(formKeyword) && keyword.trim().toLowerCase() === formKeyword.toLowerCase()

  const countsByMethod = useMemo(() => {
    const levelUp = (currentBucket?.levelUp?.length ?? 0) + (currentBucket?.preEvo?.length ?? 0)
    const tm = currentBucket?.tm?.length ?? 0
    const egg = currentBucket?.egg?.length ?? 0
    const tutor = currentBucket?.tutor?.length ?? 0
    return {
      levelUp,
      tm,
      egg,
      tutor,
      all: levelUp + tm + egg + tutor,
    }
  }, [currentBucket])

  const rows = useMemo(() => {
    const rawList: Array<{ move: MoveEntry; source: MoveRowSource }> =
      method === 'all'
        ? [
            ...(currentBucket?.levelUp ?? []).map((move) => ({ move, source: 'levelUp' as const })),
            ...(currentBucket?.preEvo ?? []).map((move) => ({ move, source: 'preEvo' as const })),
            ...(currentBucket?.tm ?? []).map((move) => ({ move, source: 'tm' as const })),
            ...(currentBucket?.egg ?? []).map((move) => ({ move, source: 'egg' as const })),
            ...(currentBucket?.tutor ?? []).map((move) => ({ move, source: 'tutor' as const })),
          ]
        : method === 'levelUp'
          ? [
              ...(currentBucket?.levelUp ?? []).map((move) => ({ move, source: 'levelUp' as const })),
              ...(currentBucket?.preEvo ?? []).map((move) => ({ move, source: 'preEvo' as const })),
            ]
          : (currentBucket?.[method] ?? []).map((move) => ({ move, source: method }))
    const q = keyword.trim().toLowerCase()

    const filtered = rawList.filter(({ move: m, source }) => {
      if (typeFilter !== 'all' && m.type !== typeFilter) return false
      if (categoryFilter !== 'all' && !(m.category ?? '').includes(categoryFilter)) return false
      if (q) {
        const hay = `${m.name ?? ''} ${m.extra ?? ''} ${m.type ?? ''} ${MOVE_SOURCE_LABELS[source]}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    return [...filtered].sort((rowA, rowB) => {
      const a = rowA.move
      const b = rowB.move
      let va = -1
      let vb = -1
      if (sortKey === 'level') {
        va = parseSortNumber(a.level ?? a.extra)
        vb = parseSortNumber(b.level ?? b.extra)
      } else if (sortKey === 'type') {
        va = getTypeSortRank(a.type)
        vb = getTypeSortRank(b.type)
      } else if (sortKey === 'category') {
        va = getCategorySortRank(a.category)
        vb = getCategorySortRank(b.category)
      } else if (sortKey === 'power') {
        va = parseSortNumber(a.power)
        vb = parseSortNumber(b.power)
      } else {
        va = parseSortNumber(a.accuracy)
        vb = parseSortNumber(b.accuracy)
      }
      if (va === vb) return 0
      if (va < 0) return 1
      if (vb < 0) return -1
      return sortAsc ? va - vb : vb - va
    })
  }, [currentBucket, method, typeFilter, categoryFilter, keyword, sortKey, sortAsc])

  const handleSortClick = (nextKey: MoveSortKey) => {
    if (sortKey === nextKey) {
      setSortAsc((prev) => !prev)
    } else {
      setSortKey(nextKey)
      setSortAsc(nextKey === 'level' || nextKey === 'type' || nextKey === 'category')
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
          <Zap className="size-4 text-[var(--dex-text-muted)]" />
          历代招式全表
        </h2>
        <span className="text-xs text-[var(--dex-text-muted)]">
          当前第 {selectedGen} 世代 · 共 {genCounts.get(selectedGen) ?? 0} 条习得记录
        </span>
      </div>

      {/* 若当前选中非默认形态且当前世代招式表中存在该形态标注行，提供温和一键筛选提示 */}
      {formKeyword && formMatchCountInGen > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-sky-300/70 bg-sky-50/75 px-3.5 py-2 text-xs text-sky-950 dark:border-sky-700/70 dark:bg-sky-950/40 dark:text-sky-100">
          <span>
            第 {selectedGen} 世代检测到{' '}
            <strong className="lg-num font-semibold">{formMatchCountInGen}</strong> 条标注「
            <strong className="font-semibold">{activeForm.name}</strong>」相关的招式
          </span>
          <button
            type="button"
            onClick={() => setKeyword(isFilteredByCurrentForm ? '' : formKeyword)}
            className="shrink-0 cursor-pointer rounded-full border border-sky-400/80 bg-white/90 px-2.5 py-0.5 font-semibold text-sky-800 hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:border-sky-600 dark:bg-slate-900/80 dark:text-sky-200 dark:hover:bg-sky-900/60"
          >
            {isFilteredByCurrentForm ? '查看全部招式' : '仅看该形态'}
          </button>
        </div>
      )}

      {/* 第 1～9 世代选择器 */}
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="选择招式世代">
        {GENERATIONS.map((g) => {
          const count = genCounts.get(g.gen) ?? 0
          const active = selectedGen === g.gen
          return (
            <button
              key={g.gen}
              type="button"
              onClick={() => setSelectedGen(g.gen)}
              className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                active
                  ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                  : count > 0
                    ? 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-red-400'
                    : 'border-dashed border-[var(--dex-border)] bg-transparent text-[var(--dex-text-muted)] opacity-60 hover:opacity-100'
              }`}
            >
              {g.shortLabel}
              {count > 0 && <span className="ml-1 opacity-75">({count})</span>}
            </button>
          )
        })}
      </div>

      {/* 4 类习得方式 + 全部招式 */}
      <div className="overflow-x-auto pb-1">
        <GlassTabs<MoveMethodKey>
          aria-label="招式习得方式"
          size="md"
          value={method}
          onValueChange={setMethod}
          options={[
            { value: 'levelUp', label: `升级 (${countsByMethod.levelUp})` },
            { value: 'tm', label: `学习器 (${countsByMethod.tm})` },
            { value: 'egg', label: `蛋招式 (${countsByMethod.egg})` },
            { value: 'tutor', label: `传授 (${countsByMethod.tutor})` },
            { value: 'all', label: `全部招式 (${countsByMethod.all})` },
          ]}
        />
      </div>

      {/* 过滤与排序栏：同行含 GlassSelect / GlassInput，全部玻璃控件统一 size="lg" (48px) */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 p-3.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--dex-text-muted)]">
          <ListFilter className="size-3.5" />
          <span>筛选与排序（当前匹配 {rows.length} 项）</span>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <GlassSelect
            label="按属性筛选"
            value={typeFilter}
            onValueChange={(v) => setTypeFilter(v ?? 'all')}
            options={[
              { value: 'all', label: '全部属性' },
              ...ALL_TYPES.map((t) => ({ value: t, label: t })),
            ]}
            className="w-full sm:w-44"
          />

          <GlassSelect
            label="按分类筛选"
            value={categoryFilter}
            onValueChange={(v) => setCategoryFilter(v ?? 'all')}
            options={[
              { value: 'all', label: '全部分类' },
              { value: '物理', label: '物理' },
              { value: '特殊', label: '特殊' },
              { value: '变化', label: '变化' },
            ]}
            className="w-full sm:w-40"
          />

          <div className="flex w-full min-w-0 flex-1 flex-col gap-2 sm:min-w-[180px]">
            <label
              htmlFor="move-keyword-input"
              className="text-sm font-medium text-neutral-900 dark:text-white"
            >
              搜索招式名称
            </label>
            <GlassInput
              id="move-keyword-input"
              size="lg"
              value={keyword}
              onValueChange={(next) => setKeyword(next)}
              placeholder="输入招式名或备注…"
              clearLabel="清除招式搜索词"
              start={<Search className="size-4" />}
              className="w-full"
            />
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-neutral-900 dark:text-white">排序</span>
            <GlassButtonGroup size="lg" material="clear" aria-label="招式排序方式">
              {(
                [
                  { key: 'level' as const, label: method === 'levelUp' ? '等级' : '编号' },
                  { key: 'type' as const, label: '属性' },
                  { key: 'category' as const, label: '分类' },
                  { key: 'power' as const, label: '威力' },
                  { key: 'accuracy' as const, label: '命中' },
                ] as const
              ).map((item) => {
                const active = sortKey === item.key
                return (
                  <GlassButtonGroupItem
                    key={item.key}
                    onClick={() => handleSortClick(item.key)}
                    aria-pressed={active}
                    className={
                      active
                        ? 'bg-sky-600/15 font-bold text-sky-800 dark:bg-sky-400/20 dark:text-sky-200'
                        : ''
                    }
                  >
                    <span>{item.label}</span>
                    {active && (sortAsc ? <ArrowUp /> : <ArrowDown />)}
                  </GlassButtonGroupItem>
                )
              })}
            </GlassButtonGroup>
          </div>
        </div>
      </div>

      {/* 招式表 */}
      {rows.length > 0 ? (
        <div className="dex-table-scroll dex-scroll rounded-2xl border border-[var(--dex-border)]">
          <table className="w-full min-w-[600px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/80 text-xs font-semibold text-[var(--dex-text-muted)]">
                <th className="px-3 py-2.5 whitespace-nowrap">
                  {method === 'levelUp' ? '等级' : method === 'all' ? '来源 / 等级' : '编号 / 来源'}
                </th>
                <th className="px-3 py-2.5">招式名称</th>
                <th className="px-3 py-2.5 whitespace-nowrap">属性</th>
                <th className="px-3 py-2.5 whitespace-nowrap">分类</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap">威力</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap">命中</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap">PP</th>
                {(method === 'egg' || method === 'all') && (
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">操作</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--dex-border)]">
              {rows.map(({ move, source }, idx) => {
                const detailLabel =
                  source === 'levelUp' ? move.level || '' : move.extra || move.level || ''
                const firstCell =
                  method === 'all'
                    ? detailLabel
                      ? `${MOVE_SOURCE_LABELS[source]} · ${detailLabel}`
                      : MOVE_SOURCE_LABELS[source]
                    : source === 'preEvo'
                      ? detailLabel || '进化前'
                      : detailLabel || '—'
                const handleOpenMove = () => {
                  openMove(move.moveId ?? move.name, { gen: selectedGen })
                }
                const parsedTm =
                  source === 'tm' ? parseTmCodeFromExtra(move.extra ?? move.level, selectedGen) : null
                return (
                <tr
                  key={`${source}-${move.name}-${move.level ?? ''}-${move.extra ?? ''}-${idx}`}
                  onClick={handleOpenMove}
                  className="cursor-pointer bg-[var(--dex-panel-bg)] hover:bg-[var(--dex-panel-subtle)]/55"
                >
                  <td className="lg-num px-3 py-2.5 text-xs whitespace-nowrap text-[var(--dex-text-muted)]">
                    <div className="inline-flex items-center gap-1.5">
                      <span>{firstCell}</span>
                      {parsedTm && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            navigate(
                              `/items?tab=tm&gen=${selectedGen}&q=${encodeURIComponent(parsedTm.code)}`,
                            )
                          }}
                          title={`查看 ${parsedTm.code} 获取方式与制作材料`}
                          className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-full border border-sky-400/70 bg-sky-50/85 px-1.5 py-0 text-[10px] font-semibold text-sky-800 transition-colors hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:border-sky-500/45 dark:bg-sky-950/55 dark:text-sky-200 dark:hover:bg-sky-900/70"
                        >
                          <Disc3 className="size-2.5" />
                          <span>{parsedTm.code} 获取</span>
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-sm font-semibold text-[var(--dex-text)]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          handleOpenMove()
                        }}
                        className="cursor-pointer text-left underline decoration-[var(--dex-text-muted)]/45 decoration-dotted underline-offset-4 hover:text-sky-700 hover:decoration-sky-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:hover:text-sky-300"
                        title={`查看「${move.name}」招式百科`}
                      >
                        {move.name}
                      </button>
                      {source === 'preEvo' && (
                        <span className="inline-flex shrink-0 rounded-full border border-amber-400/90 bg-amber-100 px-1.5 py-0 text-[10px] font-semibold text-amber-900 dark:border-amber-500/50 dark:bg-amber-950/70 dark:text-amber-200">
                          进化前
                        </span>
                      )}
                      {source === 'levelUp' && move.extra && (
                        <span className="text-[11px] font-normal text-[var(--dex-text-muted)]">
                          {move.extra}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <TypeBadge type={String(move.type || '一般')} size="sm" />
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <span
                      className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${getCategoryStyle(
                        move.category || '',
                      )}`}
                    >
                      {move.category || '—'}
                    </span>
                  </td>
                  <td className="lg-num px-3 py-2.5 text-right text-xs font-medium text-[var(--dex-text)]">
                    {move.power || '—'}
                  </td>
                  <td className="lg-num px-3 py-2.5 text-right text-xs font-medium text-[var(--dex-text)]">
                    {move.accuracy || '—'}
                  </td>
                  <td className="lg-num px-3 py-2.5 text-right text-xs text-[var(--dex-text-muted)]">
                    {move.pp || '—'}
                  </td>
                  {(method === 'egg' || method === 'all') && (
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      {source === 'egg' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            navigate(
                              `/moves?mode=egg&target=${detail.paddedId}&gen=${selectedGen}&move=${encodeURIComponent(move.name)}`,
                            )
                          }}
                          className="inline-flex shrink-0 cursor-pointer items-center rounded-full border border-emerald-400/70 bg-emerald-50/80 px-2 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-200 dark:hover:bg-emerald-900/60"
                        >
                          找亲本
                        </button>
                      )}
                    </td>
                  )}
                </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-[var(--dex-border)] p-6 text-center text-sm text-[var(--dex-text-muted)]">
          {(genCounts.get(selectedGen) ?? 0) === 0
            ? `第 ${selectedGen} 世代暂无此宝可梦的招式表数据。`
            : '当前筛选条件下没有匹配的招式，试试清空关键词或切换习得方式。'}
        </div>
      )}
    </div>
  )
}
