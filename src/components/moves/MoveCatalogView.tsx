import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Disc3,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react'
import { GlassButton } from '@/components/liquid-glass'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { TypeBadge } from '@/components/TypeBadge'
import { normalizeZhKey } from '@/lib/dataLoader'
import {
  getCachedTmCatalogDataset,
  getTmMoveIdSet,
  loadTmCatalogDataset,
} from '@/lib/itemsLoader'
import { dispatchOpenMoveDialog } from '@/lib/moveWorkshopState'
import { ALL_TYPES, GENERATIONS, getCategoryStyle } from '@/lib/typeColors'
import type { MoveEntryDict } from '@/types/pokemon'

interface MoveCatalogViewProps {
  movesList: MoveEntryDict[]
  onAddMoveToCombo: (canonicalName: string) => void
  onSwitchToCombo: () => void
}

type CatalogSortKey = 'id' | 'power' | 'accuracy' | 'pp' | 'priority'

const BATCH_SIZE = 80

const CATEGORY_OPTIONS = [
  { value: 'all', label: '全部分类' },
  { value: '物理', label: '物理' },
  { value: '特殊', label: '特殊' },
  { value: '变化', label: '变化' },
  { value: '物理 / 特殊', label: '物理 / 特殊' },
  { value: '极巨', label: '极巨' },
  { value: '超极巨', label: '超极巨' },
]

const SORT_OPTIONS = [
  { value: 'id', label: '按编号' },
  { value: 'power', label: '按威力' },
  { value: 'accuracy', label: '按命中' },
  { value: 'pp', label: '按 PP' },
  { value: 'priority', label: '按优先度' },
]

const FEATURED_TAGS = [
  '声音',
  '拳击',
  '啃咬',
  '粉末孢子',
  '切片',
  '先制',
  '回复',
  '接触',
  '必中',
  '穿替身',
  '连续攻击',
  '畏缩',
  '跳舞',
  '风',
  '球弹',
  '波动',
  '反作用力',
  '吸血',
  '睡眠',
  '麻痹',
  '灼伤',
  '中毒',
  '场地',
  '天气',
  '爆炸',
]

function parseNumericMetric(raw: string): number | null {
  const cleaned = (raw || '').trim()
  if (!cleaned || cleaned === '—' || cleaned === '-' || cleaned === '变化') return null
  const num = Number.parseFloat(cleaned)
  return Number.isFinite(num) ? num : null
}

function formatMetric(raw: string): string {
  const cleaned = (raw || '').trim()
  if (!cleaned || cleaned === '-' || cleaned === '变化') return '—'
  return cleaned
}

function findMatchedAlias(move: MoveEntryDict, rawQ: string, normQ: string): string | undefined {
  if (!rawQ) return undefined
  if (move.nameZh.includes(rawQ) || (normQ && normalizeZhKey(move.nameZh).includes(normQ))) {
    return undefined
  }
  for (const alias of move.aliases ?? []) {
    if (!alias) continue
    if (alias.includes(rawQ) || (normQ && normalizeZhKey(alias).includes(normQ))) {
      return alias
    }
  }
  return undefined
}

export function MoveCatalogView({
  movesList,
  onAddMoveToCombo,
  onSwitchToCombo,
}: MoveCatalogViewProps) {
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<string>('all')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [genFilter, setGenFilter] = useState<string>('all')
  const [tagFilter, setTagFilter] = useState<string | null>(null)
  const [tmOnly, setTmOnly] = useState(false)
  const [sortBy, setSortBy] = useState<CatalogSortKey>('id')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')
  const [visibleCount, setVisibleCount] = useState(BATCH_SIZE)

  const [tmMoveIdSet, setTmMoveIdSet] = useState<ReadonlySet<number>>(() => {
    const cached = getCachedTmCatalogDataset()
    return cached ? getTmMoveIdSet(cached) : new Set<number>()
  })
  const [tmLoading, setTmLoading] = useState<boolean>(() => !getCachedTmCatalogDataset())

  useEffect(() => {
    const cached = getCachedTmCatalogDataset()
    if (cached) {
      setTmMoveIdSet(getTmMoveIdSet(cached))
      setTmLoading(false)
      return
    }
    let active = true
    setTmLoading(true)
    void loadTmCatalogDataset()
      .then((dataset) => {
        if (!active) return
        setTmMoveIdSet(getTmMoveIdSet(dataset))
      })
      .catch(() => {
        // 静默兜底：招式机总库未就绪时不阻塞全量招式百科首屏渲染
      })
      .finally(() => {
        if (active) setTmLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const typeOptions = useMemo(
    () => [
      { value: 'all', label: '全部属性' },
      ...ALL_TYPES.map((t) => ({ value: t, label: t })),
    ],
    [],
  )

  const genOptions = useMemo(
    () => [
      { value: 'all', label: '初登场：全部' },
      ...GENERATIONS.map((g) => ({ value: String(g.gen), label: `初登场 · 第${g.gen}代` })),
    ],
    [],
  )

  const hasActiveFilters = Boolean(
    query.trim() ||
      typeFilter !== 'all' ||
      categoryFilter !== 'all' ||
      genFilter !== 'all' ||
      tagFilter ||
      tmOnly,
  )

  const filtered = useMemo(() => {
    const rawQ = query.trim()
    const lowerQ = rawQ.toLowerCase()
    const normQ = normalizeZhKey(rawQ)
    const digitQ = rawQ.replace(/^#/, '')
    const isDigitQuery = /^\d+$/.test(digitQ)

    const out: Array<{ move: MoveEntryDict; matchedAlias?: string }> = []
    for (const move of movesList) {
      if (typeFilter !== 'all' && move.type !== typeFilter) continue
      if (categoryFilter !== 'all' && move.category !== categoryFilter) continue
      if (genFilter !== 'all' && String(move.generation) !== genFilter) continue
      if (tmOnly && !tmMoveIdSet.has(move.id)) continue
      if (tagFilter) {
        if (tagFilter === '先制') {
          if (!(move.priority > 0 || move.tags?.includes('先制'))) continue
        } else if (!move.tags?.includes(tagFilter)) {
          continue
        }
      }

      let matchedAlias: string | undefined
      if (rawQ) {
        const hitName =
          move.nameZh.includes(rawQ) || (normQ && normalizeZhKey(move.nameZh).includes(normQ))
        const hitEn = move.nameEn.toLowerCase().includes(lowerQ)
        const hitJa = move.nameJa.includes(rawQ) || move.nameJa.toLowerCase().includes(lowerQ)
        const hitId = isDigitQuery && String(move.id).includes(digitQ)
        const hitAlias = findMatchedAlias(move, rawQ, normQ)
        if (!hitName && !hitEn && !hitJa && !hitId && !hitAlias) continue
        matchedAlias = hitAlias
      }

      out.push({ move, matchedAlias })
    }

    const dirSign = sortDir === 'asc' ? 1 : -1
    out.sort((a, b) => {
      const ma = a.move
      const mb = b.move
      if (sortBy === 'id') {
        return (ma.id - mb.id) * dirSign
      }
      if (sortBy === 'priority') {
        if (ma.priority !== mb.priority) return (ma.priority - mb.priority) * dirSign
        return ma.id - mb.id
      }
      const va = parseNumericMetric(ma[sortBy])
      const vb = parseNumericMetric(mb[sortBy])
      if (va === null && vb === null) return ma.id - mb.id
      if (va === null) return 1
      if (vb === null) return -1
      if (va !== vb) return (va - vb) * dirSign
      return ma.id - mb.id
    })

    return out
  }, [
    movesList,
    query,
    typeFilter,
    categoryFilter,
    genFilter,
    tagFilter,
    tmOnly,
    tmMoveIdSet,
    sortBy,
    sortDir,
  ])

  const shownRows = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount])
  const remaining = Math.max(0, filtered.length - shownRows.length)

  const handleSortChange = (next: CatalogSortKey) => {
    setSortBy(next)
    setSortDir(next === 'id' ? 'asc' : 'desc')
    setVisibleCount(BATCH_SIZE)
  }

  const handleReset = () => {
    setQuery('')
    setTypeFilter('all')
    setCategoryFilter('all')
    setGenFilter('all')
    setTagFilter(null)
    setTmOnly(false)
    setSortBy('id')
    setSortDir('asc')
    setVisibleCount(BATCH_SIZE)
  }

  return (
    <div className="flex flex-col gap-4">
      {/* 筛选面板 */}
      <section
        aria-label="招式百科筛选条件"
        className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4 backdrop-blur-md"
      >
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-[minmax(200px,1.45fr)_minmax(115px,0.9fr)_minmax(120px,0.95fr)_minmax(156px,1.2fr)_minmax(115px,0.9fr)_auto] lg:items-center">
          {/* 搜索框 */}
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setVisibleCount(BATCH_SIZE)
              }}
              placeholder="搜中文 / 旧译别名 / 英文 / 日文 / 编号"
              aria-label="搜索招式百科"
              className="h-12 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-9 pl-10 text-sm text-[var(--dex-text)] outline-none placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:placeholder:text-slate-400"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('')
                  setVisibleCount(BATCH_SIZE)
                }}
                aria-label="清空搜索"
                className="absolute top-1/2 right-3 inline-flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] hover:bg-black/10 hover:text-[var(--dex-text)] dark:hover:bg-white/10"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <GlassSelect
            label="属性"
            options={typeOptions}
            value={typeFilter}
            onValueChange={(val) => {
              setTypeFilter(val ?? 'all')
              setVisibleCount(BATCH_SIZE)
            }}
            className="w-full [&>*:first-child]:sr-only"
          />

          <GlassSelect
            label="分类"
            options={CATEGORY_OPTIONS}
            value={categoryFilter}
            onValueChange={(val) => {
              setCategoryFilter(val ?? 'all')
              setVisibleCount(BATCH_SIZE)
            }}
            className="w-full [&>*:first-child]:sr-only"
          />

          <GlassSelect
            label="初登场世代"
            options={genOptions}
            value={genFilter}
            onValueChange={(val) => {
              setGenFilter(val ?? 'all')
              setVisibleCount(BATCH_SIZE)
            }}
            className="w-full [&>*:first-child]:sr-only"
          />

          <GlassSelect
            label="排序字段"
            options={SORT_OPTIONS}
            value={sortBy}
            onValueChange={(val) => handleSortChange((val as CatalogSortKey) || 'id')}
            className="w-full [&>*:first-child]:sr-only"
          />

          <div className="flex items-center gap-2">
            <GlassButton
              size="lg"
              icon={sortDir === 'asc' ? <ArrowUpNarrowWide /> : <ArrowDownWideNarrow />}
              aria-label={sortDir === 'asc' ? '当前升序，点击切换为降序' : '当前降序，点击切换为升序'}
              onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
            >
              {sortDir === 'asc' ? '升序' : '降序'}
            </GlassButton>
          </div>
        </div>

        {/* 机制标签胶囊条 */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-medium text-[var(--dex-text-muted)]">机制标签：</span>
          <button
            type="button"
            onClick={() => {
              setTagFilter(null)
              setVisibleCount(BATCH_SIZE)
            }}
            className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
              tagFilter === null
                ? 'border-sky-500 bg-sky-500 text-white'
                : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
            }`}
          >
            全部
          </button>
          {FEATURED_TAGS.map((tag) => {
            const active = tagFilter === tag
            return (
              <button
                key={tag}
                type="button"
                onClick={() => {
                  setTagFilter(active ? null : tag)
                  setVisibleCount(BATCH_SIZE)
                }}
                className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'border-sky-500 bg-sky-500 text-white'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:border-sky-400/60 hover:text-[var(--dex-text)]'
                }`}
              >
                {tag}
              </button>
            )
          })}
        </div>

        {/* 统计与操作 */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--dex-border)]/60 pt-2.5 text-xs text-[var(--dex-text-muted)]">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="lg-num">
              共筛选出 <strong className="text-[var(--dex-text)]">{filtered.length}</strong> /{' '}
              {movesList.length} 个独立招式
              {shownRows.length < filtered.length ? `（当前显示前 ${shownRows.length} 个）` : ''}
            </span>
            {genFilter !== 'all' && (
              <span className="lg-num inline-flex items-center rounded-full border border-sky-300/75 bg-sky-50/90 px-2 py-0.5 text-[11px] font-medium text-sky-800 dark:border-sky-500/35 dark:bg-sky-500/15 dark:text-sky-200">
                第 {genFilter} 代初登场
              </span>
            )}
            <span className="text-[11px] text-[var(--dex-text-muted)]/85">
              按招式初登场世代归类，含升级、遗传与招式机等全部招式
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={tmOnly}
              title={
                tmMoveIdSet.size > 0
                  ? `仅筛选历代曾收录为 TM / TR / HM 招式机的招式（共 ${tmMoveIdSet.size} 招）`
                  : '仅筛选历代曾收录为 TM / TR / HM 招式机的招式'
              }
              onClick={() => {
                setTmOnly((prev) => !prev)
                setVisibleCount(BATCH_SIZE)
              }}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                tmOnly
                  ? 'border-sky-500 bg-sky-500 text-white'
                  : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:border-sky-400/60 hover:text-[var(--dex-text)]'
              }`}
            >
              <Disc3 className="size-3.5" />
              仅看有招式机
            </button>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 py-1 text-xs font-medium text-[var(--dex-text)] transition-colors hover:bg-black/5 dark:hover:bg-white/10"
              >
                <RotateCcw className="size-3.5" />
                重置筛选
              </button>
            )}
            <Link
              to="/items?tab=tm"
              className="inline-flex items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 py-1 text-xs font-medium text-[var(--dex-text)] transition-colors hover:border-sky-400/60 hover:bg-black/5 dark:hover:bg-white/10"
            >
              <Disc3 className="size-3.5 text-[var(--dex-text-muted)]" />
              招式机总库
            </Link>
            <button
              type="button"
              onClick={onSwitchToCombo}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-sky-300/80 bg-sky-50 px-3 py-1 text-xs font-medium text-sky-800 transition-colors hover:bg-sky-100 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25"
            >
              前往多招式反查
            </button>
          </div>
        </div>
      </section>

      {/* 全量招式表格 */}
      <section
        aria-label="全量招式列表"
        className="rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-3 backdrop-blur-md sm:p-4"
      >
        {filtered.length === 0 ? (
          <div className="flex min-h-48 flex-col items-center justify-center gap-2 px-4 py-12 text-center text-sm text-[var(--dex-text-muted)]">
            {tmOnly && tmLoading ? (
              <>
                <Disc3 className="size-6 animate-spin text-sky-500/80" />
                <p className="font-semibold text-[var(--dex-text)]">正在加载历代招式机索引…</p>
                <p className="text-xs">加载完成后将自动展示全部曾收录为招式机的招式。</p>
              </>
            ) : (
              <>
                <p className="font-semibold text-[var(--dex-text)]">未找到符合条件的招式</p>
                <p className="text-xs">尝试放宽属性、机制标签、招式机筛选或搜索关键词。</p>
                <button
                  type="button"
                  onClick={handleReset}
                  className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-4 py-1.5 text-xs font-medium text-[var(--dex-text)] hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <RotateCcw className="size-3.5" />
                  清空全部筛选
                </button>
              </>
            )}
          </div>
        ) : (
          <>
            <div className="dex-table-scroll dex-scroll">
              <table className="w-full min-w-[780px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[var(--dex-border)] text-left text-xs text-[var(--dex-text-muted)]">
                    <th className="w-16 px-2 py-2.5 font-semibold">编号</th>
                    <th className="px-2 py-2.5 font-semibold">招式</th>
                    <th className="w-20 px-2 py-2.5 font-semibold">属性</th>
                    <th className="w-24 px-2 py-2.5 font-semibold">分类</th>
                    <th className="w-16 px-2 py-2.5 text-right font-semibold">威力</th>
                    <th className="w-16 px-2 py-2.5 text-right font-semibold">命中</th>
                    <th className="w-16 px-2 py-2.5 text-right font-semibold">PP</th>
                    <th className="w-16 px-2 py-2.5 text-right font-semibold">优先</th>
                    <th className="px-2 py-2.5 font-semibold">简介 / 机制</th>
                    <th className="w-24 px-2 py-2.5 text-right font-semibold">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {shownRows.map(({ move, matchedAlias }) => {
                    const catClass = getCategoryStyle(move.category)
                    const specialBadge = move.isGmaxMove
                      ? '超极巨'
                      : move.isMaxMove
                        ? '极巨'
                        : move.isZMove
                          ? 'Z招式'
                          : null
                    const hasTm = tmMoveIdSet.has(move.id)
                    return (
                      <tr
                        key={move.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => dispatchOpenMoveDialog({ name: move.nameZh, id: move.id })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            dispatchOpenMoveDialog({ name: move.nameZh, id: move.id })
                          }
                        }}
                        className="cursor-pointer border-b border-[var(--dex-border)]/60 transition-colors last:border-b-0 hover:bg-black/[0.03] focus-visible:bg-sky-50/70 focus-visible:outline-none dark:hover:bg-white/[0.05] dark:focus-visible:bg-sky-500/10"
                      >
                        <td className="lg-num px-2 py-2.5 font-mono text-xs text-[var(--dex-text-muted)]">
                          #{String(move.id).padStart(3, '0')}
                        </td>
                        <td className="px-2 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-[var(--dex-text)]">
                              {move.nameZh}
                            </span>
                            {specialBadge && (
                              <span className="rounded-md bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold text-violet-800 dark:bg-violet-500/20 dark:text-violet-200">
                                {specialBadge}
                              </span>
                            )}
                            {hasTm && (
                              <span
                                title="历代曾收录为 TM/TR/HM 招式机，点击行查看历代编号与拿法"
                                className="rounded-md border border-slate-300/80 bg-slate-100/90 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:border-slate-500/35 dark:bg-slate-500/15 dark:text-slate-300"
                              >
                                招式机
                              </span>
                            )}
                            {matchedAlias && (
                              <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">
                                别名：{matchedAlias}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--dex-text-muted)]">
                            <span>{move.nameEn}</span>
                            <span className="opacity-50">·</span>
                            <span className="lg-num">第{move.generation}代登场</span>
                          </div>
                        </td>
                        <td className="px-2 py-2.5">
                          <TypeBadge type={move.type} size="sm" />
                        </td>
                        <td className="px-2 py-2.5">
                          <span
                            className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap ${catClass}`}
                          >
                            {move.category}
                          </span>
                        </td>
                        <td className="lg-num px-2 py-2.5 text-right text-xs font-semibold text-[var(--dex-text)]">
                          {formatMetric(move.power)}
                        </td>
                        <td className="lg-num px-2 py-2.5 text-right text-xs text-[var(--dex-text-muted)]">
                          {formatMetric(move.accuracy)}
                        </td>
                        <td className="lg-num px-2 py-2.5 text-right text-xs text-[var(--dex-text-muted)]">
                          {formatMetric(move.pp)}
                        </td>
                        <td className="lg-num px-2 py-2.5 text-right text-xs font-medium">
                          {move.priority > 0 ? (
                            <span className="text-emerald-600 dark:text-emerald-400">
                              +{move.priority}
                            </span>
                          ) : move.priority < 0 ? (
                            <span className="text-amber-600 dark:text-amber-400">
                              {move.priority}
                            </span>
                          ) : (
                            <span className="text-[var(--dex-text-muted)]">0</span>
                          )}
                        </td>
                        <td className="max-w-72 px-2 py-2.5">
                          <p className="line-clamp-1 text-xs text-[var(--dex-text-muted)]">
                            {move.shortDesc || '—'}
                          </p>
                          {move.tags && move.tags.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {move.tags.slice(0, 3).map((tag) => (
                                <span
                                  key={tag}
                                  className="rounded-md bg-black/[0.045] px-1.5 py-0.5 text-[10px] text-[var(--dex-text-muted)] dark:bg-white/[0.07]"
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onAddMoveToCombo(move.nameZh)
                            }}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-sky-300/80 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800 whitespace-nowrap transition-colors hover:bg-sky-100 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25"
                          >
                            <Plus className="size-3" />
                            反查
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {remaining > 0 && (
              <div className="mt-4 flex justify-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + BATCH_SIZE)}
                  className="cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-5 py-2 text-xs font-semibold text-[var(--dex-text)] transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <span className="lg-num">
                    加载更多（剩余 {remaining} 条）
                  </span>
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  )
}
