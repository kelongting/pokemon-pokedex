import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ChevronRight,
  Disc3,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react'
import { AndroidFilterSheet } from '@/components/AndroidFilterSheet'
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
import { isAndroidApp } from '@/lib/platform'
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
  const [filterSheetOpen, setFilterSheetOpen] = useState(false)
  const isAndroid = isAndroidApp()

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

  const handleResetSheetFilters = () => {
    setTypeFilter('all')
    setCategoryFilter('all')
    setGenFilter('all')
    setTagFilter(null)
    setTmOnly(false)
    setSortBy('id')
    setSortDir('asc')
    setVisibleCount(BATCH_SIZE)
  }

  const currentSortLabel =
    SORT_OPTIONS.find((opt) => opt.value === sortBy)?.label ?? '按编号'

  const androidActiveChips = useMemo(() => {
    if (!isAndroid) return [] as Array<{ key: string; label: string; onClear: () => void }>
    const chips: Array<{ key: string; label: string; onClear: () => void }> = []
    if (typeFilter !== 'all') {
      chips.push({
        key: 'type',
        label: `属性：${typeFilter}`,
        onClear: () => {
          setTypeFilter('all')
          setVisibleCount(BATCH_SIZE)
        },
      })
    }
    if (categoryFilter !== 'all') {
      chips.push({
        key: 'category',
        label: `分类：${categoryFilter}`,
        onClear: () => {
          setCategoryFilter('all')
          setVisibleCount(BATCH_SIZE)
        },
      })
    }
    if (genFilter !== 'all') {
      chips.push({
        key: 'gen',
        label: `第 ${genFilter} 代`,
        onClear: () => {
          setGenFilter('all')
          setVisibleCount(BATCH_SIZE)
        },
      })
    }
    if (tagFilter) {
      chips.push({
        key: 'tag',
        label: `机制：${tagFilter}`,
        onClear: () => {
          setTagFilter(null)
          setVisibleCount(BATCH_SIZE)
        },
      })
    }
    if (tmOnly) {
      chips.push({
        key: 'tm',
        label: '仅招式机',
        onClear: () => {
          setTmOnly(false)
          setVisibleCount(BATCH_SIZE)
        },
      })
    }
    if (sortBy !== 'id' || sortDir !== 'asc') {
      chips.push({
        key: 'sort',
        label: `${currentSortLabel} ${sortDir === 'asc' ? '↑' : '↓'}`,
        onClear: () => {
          setSortBy('id')
          setSortDir('asc')
          setVisibleCount(BATCH_SIZE)
        },
      })
    }
    return chips
  }, [isAndroid, typeFilter, categoryFilter, genFilter, tagFilter, tmOnly, sortBy, sortDir, currentSortLabel])

  if (isAndroid) {
    const activeFilterCount = androidActiveChips.length
    return (
      <div className="flex flex-col gap-2.5">
        {/* 安卓吸顶单行：搜索招式 + 筛选角标按钮 + 已选横滑胶囊 */}
        <section
          aria-label="招式百科筛选条件"
          className="dex-android-sticky-bar -mx-2.5 border-b border-[var(--dex-border)]/70 bg-[var(--dex-screen-bg)]/95 px-2.5 py-2"
        >
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setVisibleCount(BATCH_SIZE)
                }}
                placeholder="搜招式 / 旧译 / 英文 / 编号"
                aria-label="搜索招式百科"
                className="h-10 w-full rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] pr-8 pl-9 text-sm text-[var(--dex-text)] outline-none placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#3291FF] dark:placeholder:text-slate-400"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('')
                    setVisibleCount(BATCH_SIZE)
                  }}
                  aria-label="清空搜索"
                  className="absolute top-1/2 right-2 inline-flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] active:bg-black/10 dark:active:bg-white/10"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setFilterSheetOpen(true)}
              aria-label={activeFilterCount > 0 ? `打开招式筛选（已选 ${activeFilterCount} 项）` : '打开招式筛选'}
              className={`inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-2xl border px-3 text-xs font-semibold whitespace-nowrap transition active:scale-[0.98] ${
                activeFilterCount > 0
                  ? 'border-[var(--dex-accent)] bg-[var(--dex-accent-soft)] text-[var(--dex-accent-text)]'
                  : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
              }`}
            >
              <SlidersHorizontal className="size-3.5 shrink-0" />
              <span>筛选</span>
              {activeFilterCount > 0 && (
                <span className="lg-num inline-flex min-w-4.5 items-center justify-center rounded-full bg-[var(--dex-accent)] px-1 text-[10px] font-bold text-[var(--dex-accent-contrast)]">
                  {activeFilterCount}
                </span>
              )}
            </button>
          </div>

          {activeFilterCount > 0 && (
            <div className="android-no-scrollbar mt-2 flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
              {androidActiveChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={chip.onClear}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--dex-accent-text)] whitespace-nowrap active:scale-95"
                >
                  <span>{chip.label}</span>
                  <X className="size-3 shrink-0 opacity-75" />
                </button>
              ))}
              {activeFilterCount > 1 && (
                <button
                  type="button"
                  onClick={handleResetSheetFilters}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--dex-text-muted)] whitespace-nowrap active:scale-95"
                >
                  <RotateCcw className="size-3" />
                  <span>清空</span>
                </button>
              )}
            </div>
          )}
        </section>

        {/* 极简结果计数微行 */}
        <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] text-[var(--dex-text-muted)]">
          <span className="lg-num truncate">
            共 <strong className="text-[var(--dex-text)]">{filtered.length}</strong> /{' '}
            {movesList.length} 招
            {shownRows.length < filtered.length ? ` · 已显 ${shownRows.length}` : ''}
          </span>
          <button
            type="button"
            onClick={() => setFilterSheetOpen(true)}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--dex-text-muted)] whitespace-nowrap active:bg-black/5 dark:active:bg-white/10"
          >
            {sortDir === 'asc' ? (
              <ArrowUpNarrowWide className="size-3" />
            ) : (
              <ArrowDownWideNarrow className="size-3" />
            )}
            <span>{currentSortLabel}</span>
          </button>
        </div>

        {/* 手机紧凑招式卡片列表（零横向拖表） */}
        <section aria-label="全量招式列表" className="flex flex-col gap-2">
          {filtered.length === 0 ? (
            <div className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-4 py-10 text-center text-sm text-[var(--dex-text-muted)]">
              {tmOnly && tmLoading ? (
                <>
                  <Disc3 className="size-6 animate-spin text-sky-500/80" />
                  <p className="font-semibold text-[var(--dex-text)]">正在加载历代招式机索引…</p>
                </>
              ) : (
                <>
                  <p className="font-semibold text-[var(--dex-text)]">未找到符合条件的招式</p>
                  <p className="text-xs">尝试放宽属性、机制标签或搜索关键词。</p>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="mt-1 inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-4 py-1.5 text-xs font-semibold text-[var(--dex-text)] whitespace-nowrap"
                  >
                    <RotateCcw className="size-3.5" />
                    清空全部筛选
                  </button>
                </>
              )}
            </div>
          ) : (
            <>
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
                  <article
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
                    className="flex cursor-pointer flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-3 text-left transition active:scale-[0.99]"
                  >
                    {/* 第 1 行：招式名 + 编号/微标 + 右侧反查按钮 */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[15px] font-bold leading-snug text-[var(--dex-text)]">
                            {move.nameZh}
                          </span>
                          <span className="lg-num font-mono text-[11px] text-[var(--dex-text-muted)]">
                            #{String(move.id).padStart(3, '0')}
                          </span>
                          {specialBadge && (
                            <span className="rounded-md bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold text-violet-800 whitespace-nowrap dark:bg-violet-500/20 dark:text-violet-200">
                              {specialBadge}
                            </span>
                          )}
                          {hasTm && (
                            <span className="rounded-md border border-slate-300/80 bg-slate-100/90 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 whitespace-nowrap dark:border-slate-500/35 dark:bg-slate-500/15 dark:text-slate-300">
                              招式机
                            </span>
                          )}
                          {matchedAlias && (
                            <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 whitespace-nowrap dark:bg-amber-500/20 dark:text-amber-200">
                              别名：{matchedAlias}
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onAddMoveToCombo(move.nameZh)
                        }}
                        className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-0.5 rounded-full border border-sky-300/80 bg-sky-50 px-2.5 text-[11px] font-semibold text-sky-800 whitespace-nowrap active:scale-95 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200"
                      >
                        <Plus className="size-3" />
                        <span>反查</span>
                      </button>
                    </div>

                    {/* 第 2 行：属性 + 分类 + 威力/命中/PP/优先度 */}
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <TypeBadge type={move.type} size="sm" />
                        <span
                          className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10.5px] font-medium leading-4 whitespace-nowrap ${catClass}`}
                        >
                          {move.category}
                        </span>
                        <span className="lg-num text-[10.5px] text-[var(--dex-text-muted)] whitespace-nowrap">
                          G{move.generation}
                        </span>
                      </div>

                      <div className="lg-num flex items-center gap-2.5 text-[11px] text-[var(--dex-text-muted)] whitespace-nowrap">
                        <span>
                          威 <strong className="text-[var(--dex-text)]">{formatMetric(move.power)}</strong>
                        </span>
                        <span>
                          命 <strong className="text-[var(--dex-text)]">{formatMetric(move.accuracy)}</strong>
                        </span>
                        <span>
                          PP <strong className="text-[var(--dex-text)]">{formatMetric(move.pp)}</strong>
                        </span>
                        {move.priority !== 0 && (
                          <span
                            className={`font-bold ${
                              move.priority > 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {move.priority > 0 ? `+${move.priority}` : move.priority}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* 第 3 行：简介 + 精简机制标签 */}
                    {(move.shortDesc || (move.tags && move.tags.length > 0)) && (
                      <div className="flex flex-col gap-1">
                        {move.shortDesc && (
                          <p className="line-clamp-2 text-xs leading-relaxed text-[var(--dex-text-muted)]">
                            {move.shortDesc}
                          </p>
                        )}
                        {move.tags && move.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {move.tags.slice(0, 4).map((tag) => (
                              <span
                                key={tag}
                                className="rounded-md bg-black/[0.045] px-1.5 py-0.5 text-[10px] text-[var(--dex-text-muted)] whitespace-nowrap dark:bg-white/[0.07]"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                )
              })}

              {remaining > 0 && (
                <div className="mt-1 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => prev + BATCH_SIZE)}
                    className="min-h-11 w-full cursor-pointer rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-5 py-2 text-xs font-semibold text-[var(--dex-text)] whitespace-nowrap active:scale-[0.99]"
                  >
                    <span className="lg-num">加载更多（剩余 {remaining} 条）</span>
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        {/* 安卓底部筛选抽屉 */}
        <AndroidFilterSheet
          open={filterSheetOpen}
          onClose={() => setFilterSheetOpen(false)}
          title="筛选招式"
          subtitle="按属性、分类、初登场世代、机制与排序精细查找"
          activeCount={activeFilterCount}
          resultCount={filtered.length}
          resultUnit="个招式"
          onReset={handleResetSheetFilters}
        >
          <div className="flex flex-col gap-4">
            {/* 1. 排序方式与升降序 */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[var(--dex-text)]">排序方式</span>
                <button
                  type="button"
                  onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 text-xs font-semibold text-[var(--dex-text)] whitespace-nowrap"
                >
                  {sortDir === 'asc' ? (
                    <ArrowUpNarrowWide className="size-3.5" />
                  ) : (
                    <ArrowDownWideNarrow className="size-3.5" />
                  )}
                  <span>{sortDir === 'asc' ? '升序' : '降序'}</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SORT_OPTIONS.map((opt) => {
                  const active = sortBy === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleSortChange(opt.value as CatalogSortKey)}
                      className={`h-9 cursor-pointer rounded-full border px-3 text-xs font-semibold whitespace-nowrap transition ${
                        active
                          ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 2. 仅看有招式机 */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">快捷限定</span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={tmOnly}
                  onClick={() => {
                    setTmOnly((prev) => !prev)
                    setVisibleCount(BATCH_SIZE)
                  }}
                  className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold whitespace-nowrap transition ${
                    tmOnly
                      ? 'border-sky-500 bg-sky-500 text-white'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                  }`}
                >
                  <Disc3 className="size-3.5" />
                  <span>仅看有招式机</span>
                  {tmMoveIdSet.size > 0 && (
                    <span className="lg-num opacity-80">({tmMoveIdSet.size})</span>
                  )}
                </button>
              </div>
            </div>

            {/* 3. 分类 */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">招式分类</span>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORY_OPTIONS.map((opt) => {
                  const active = categoryFilter === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setCategoryFilter(active && opt.value !== 'all' ? 'all' : opt.value)
                        setVisibleCount(BATCH_SIZE)
                      }}
                      className={`h-9 cursor-pointer rounded-full border px-3 text-xs font-semibold whitespace-nowrap transition ${
                        active
                          ? 'border-sky-500 bg-sky-500 text-white'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 4. 属性 */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">招式属性</span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setTypeFilter('all')
                    setVisibleCount(BATCH_SIZE)
                  }}
                  className={`h-8 cursor-pointer rounded-full border px-3 text-xs font-semibold whitespace-nowrap transition ${
                    typeFilter === 'all'
                      ? 'border-sky-500 bg-sky-500 text-white'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                  }`}
                >
                  全部属性
                </button>
                {ALL_TYPES.map((t) => {
                  const active = typeFilter === t
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setTypeFilter(active ? 'all' : t)
                        setVisibleCount(BATCH_SIZE)
                      }}
                      className={`h-8 cursor-pointer rounded-full border px-2.5 text-xs font-semibold whitespace-nowrap transition ${
                        active
                          ? 'border-sky-500 bg-sky-500 text-white'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                      }`}
                    >
                      {t}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 5. 初登场世代 */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">初登场世代</span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setGenFilter('all')
                    setVisibleCount(BATCH_SIZE)
                  }}
                  className={`h-8 cursor-pointer rounded-full border px-3 text-xs font-semibold whitespace-nowrap transition ${
                    genFilter === 'all'
                      ? 'border-sky-500 bg-sky-500 text-white'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                  }`}
                >
                  全部世代
                </button>
                {GENERATIONS.map((g) => {
                  const val = String(g.gen)
                  const active = genFilter === val
                  return (
                    <button
                      key={g.gen}
                      type="button"
                      onClick={() => {
                        setGenFilter(active ? 'all' : val)
                        setVisibleCount(BATCH_SIZE)
                      }}
                      className={`h-8 cursor-pointer rounded-full border px-3 text-xs font-semibold whitespace-nowrap transition ${
                        active
                          ? 'border-sky-500 bg-sky-500 text-white'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                      }`}
                    >
                      第 {g.gen} 代
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 6. 机制标签 */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">机制标签</span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setTagFilter(null)
                    setVisibleCount(BATCH_SIZE)
                  }}
                  className={`h-8 cursor-pointer rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition ${
                    tagFilter === null
                      ? 'border-sky-500 bg-sky-500 text-white'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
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
                      className={`h-8 cursor-pointer rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition ${
                        active
                          ? 'border-sky-500 bg-sky-500 text-white'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                      }`}
                    >
                      {tag}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 7. 快捷入口（招式机总库与组合反查） */}
            <div className="flex flex-col gap-2 border-t border-[var(--dex-border)]/70 pt-3">
              <span className="text-xs font-bold text-[var(--dex-text)]">相关入口</span>
              <div className="grid grid-cols-2 gap-2">
                <Link
                  to="/items?tab=tm"
                  onClick={() => setFilterSheetOpen(false)}
                  className="inline-flex min-h-10 items-center justify-between gap-1.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 text-xs font-semibold text-[var(--dex-text)] whitespace-nowrap"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Disc3 className="size-3.5 text-sky-600 dark:text-sky-400" />
                    招式机总库
                  </span>
                  <ChevronRight className="size-3.5 opacity-60" />
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setFilterSheetOpen(false)
                    onSwitchToCombo()
                  }}
                  className="inline-flex min-h-10 cursor-pointer items-center justify-between gap-1.5 rounded-2xl border border-sky-300/80 bg-sky-50 px-3 text-xs font-semibold text-sky-800 whitespace-nowrap dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Sparkles className="size-3.5" />
                    多招式反查
                  </span>
                  <ChevronRight className="size-3.5 opacity-60" />
                </button>
              </div>
            </div>
          </div>
        </AndroidFilterSheet>
      </div>
    )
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
