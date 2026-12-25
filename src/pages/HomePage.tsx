import type { ReactNode } from 'react'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Database,
  Eye,
  FolderArchive,
  GitCompareArrows,
  Heart,
  LayoutGrid,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  Swords,
  Table2,
  X,
} from 'lucide-react'
import {
  GlassActionButton,
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassTabs,
} from '@/components/liquid-glass'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { toast } from '@/components/liquid-glass/glass-toast'
import { MediaImage } from '@/components/MediaImage'
import { OPEN_MEDIA_DIALOG_EVENT } from '@/components/PokedexFrame'
import { TypeBadge } from '@/components/TypeBadge'
import { useTrainerProgress } from '@/hooks/useTrainerProgress'
import { loadPokemonDetail } from '@/lib/dataLoader'
import {
  formatBytes,
  getCacheStats,
  getMediaPackStats,
  getMediaPackVersion,
  subscribeMediaPackVersion,
} from '@/lib/mediaCache'
import { setScanningState } from '@/lib/speech'
import {
  ALL_TYPES,
  GENERATIONS,
  getTypeStyle,
  matchesSpecialTag,
  SPECIAL_TAG_OPTIONS,
} from '@/lib/typeColors'
import type { CacheStats, MediaPackStats, PokedexMeta, PokemonIndexItem } from '@/types/pokemon'

interface HomePageProps {
  items: PokemonIndexItem[]
  meta: PokedexMeta | null
  loading: boolean
  error: string | null
  onReload: (force?: boolean) => Promise<void>
}

type ProgressFilter = 'all' | 'favorite' | 'caught' | 'uncaught'
type ViewMode = 'grid' | 'table'
type SortKey = 'id' | 'total' | 'hp' | 'atk' | 'def' | 'spa' | 'spd' | 'spe'

const PAGE_SIZE = 48

function TableActionTipButton({
  label,
  ariaLabel,
  activeClassName,
  align = 'center',
  onClick,
  children,
}: {
  label: string
  ariaLabel: string
  activeClassName: string
  align?: 'center' | 'right'
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
      className={`group/tip relative cursor-pointer rounded-full p-1.5 hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:hover:bg-white/5 ${activeClassName}`}
    >
      {children}
      <span
        role="tooltip"
        className={`pointer-events-none absolute bottom-full z-30 mb-1.5 translate-y-1 whitespace-nowrap rounded-lg bg-stone-900/95 px-2 py-1 text-[11px] font-medium leading-none text-white opacity-0 shadow-md transition-all duration-100 delay-0 group-hover/tip:translate-y-0 group-hover/tip:opacity-100 group-hover/tip:delay-[80ms] group-focus-visible/tip:translate-y-0 group-focus-visible/tip:opacity-100 group-focus-visible/tip:delay-0 dark:bg-slate-100/95 dark:text-slate-900 ${
          align === 'right' ? 'right-0' : 'left-1/2 -translate-x-1/2'
        }`}
      >
        {label}
      </span>
    </button>
  )
}

export function HomePage({ items, meta, loading, error, onReload }: HomePageProps) {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const {
    favorites,
    seen,
    caught,
    compareIds,
    favoriteSet,
    seenSet,
    caughtSet,
    compareSet,
    toggleFavorite,
    toggleSeen,
    toggleCaught,
    toggleCompare,
    markSeen,
  } = useTrainerProgress()

  const [selectedGen, setSelectedGen] = useState<number>(0)
  const [selectedType, setSelectedType] = useState<string>(searchParams.get('type') ?? 'all')
  const [selectedTag, setSelectedTag] = useState<string>('all')
  const [abilityFilter, setAbilityFilter] = useState<string>(searchParams.get('ability') ?? '')
  const [keyword, setKeyword] = useState<string>('')
  const [progressFilter, setProgressFilter] = useState<ProgressFilter>('all')
  const [viewMode, setViewMode] = useState<ViewMode>('grid')
  const [sortKey, setSortKey] = useState<SortKey>('id')
  const [sortAsc, setSortAsc] = useState<boolean>(true)
  const [page, setPage] = useState<number>(1)
  const [pagePickerOpen, setPagePickerOpen] = useState(false)
  const pagePickerRef = useRef<HTMLElement>(null)
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null)
  const [packStats, setPackStats] = useState<MediaPackStats | null>(null)
  const [scanResetKey, setScanResetKey] = useState(0)
  const mediaPackVersion = useSyncExternalStore(
    subscribeMediaPackVersion,
    getMediaPackVersion,
    () => 0,
  )

  // 响应顶栏搜索点击属性/特性跳转
  useEffect(() => {
    const paramType = searchParams.get('type')
    const paramAbility = searchParams.get('ability')
    if (paramType && ALL_TYPES.includes(paramType as (typeof ALL_TYPES)[number])) {
      setSelectedType(paramType)
      setPage(1)
    }
    if (paramAbility !== null) {
      setAbilityFilter(paramAbility)
      setPage(1)
    }
  }, [searchParams])

  useEffect(() => {
    let cancelled = false
    void Promise.all([getCacheStats(), getMediaPackStats()]).then(([cStats, pStats]) => {
      if (cancelled) return
      setCacheStats(cStats)
      setPackStats(pStats)
    })
    return () => {
      cancelled = true
    }
  }, [mediaPackVersion])

  useEffect(() => {
    if (!pagePickerOpen) return
    const handlePointerDown = (e: PointerEvent) => {
      if (pagePickerRef.current && !pagePickerRef.current.contains(e.target as Node)) {
        setPagePickerOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPagePickerOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [pagePickerOpen])

  const filteredItems = useMemo(() => {
    const q = keyword.trim().toLowerCase()
    const qDigits = q.replace(/^#/, '')
    const abQuery = abilityFilter.trim().toLowerCase()

    const list = items.filter((p) => {
      if (selectedGen > 0 && p.generation !== selectedGen) return false
      if (selectedType !== 'all' && !p.types.includes(selectedType as (typeof ALL_TYPES)[number])) {
        return false
      }
      if (!matchesSpecialTag(p.tags ?? [], p.regionalForms?.length ?? 0, selectedTag)) {
        return false
      }
      if (progressFilter === 'favorite' && !favoriteSet.has(p.id)) return false
      if (progressFilter === 'caught' && !caughtSet.has(p.id)) return false
      if (progressFilter === 'uncaught' && caughtSet.has(p.id)) return false
      if (abQuery && !(p.abilities ?? []).some((a) => a.toLowerCase().includes(abQuery))) {
        return false
      }
      if (q) {
        const hit =
          p.nameZh.toLowerCase().includes(q) ||
          p.nameJa.toLowerCase().includes(q) ||
          p.nameEn.toLowerCase().includes(q) ||
          p.paddedId.includes(qDigits) ||
          String(p.id) === qDigits ||
          p.originRegion.toLowerCase().includes(q) ||
          (p.abilities ?? []).some((a) => a.toLowerCase().includes(q)) ||
          Object.values(p.regionalDex ?? {}).some((v) => v.toLowerCase().includes(qDigits))
        if (!hit) return false
      }
      return true
    })

    const sorted = [...list].sort((a, b) => {
      const av = sortKey === 'id' ? a.id : a.baseStats?.[sortKey] ?? 0
      const bv = sortKey === 'id' ? b.id : b.baseStats?.[sortKey] ?? 0
      return sortAsc ? av - bv : bv - av
    })

    return sorted
  }, [
    items,
    selectedGen,
    selectedType,
    selectedTag,
    abilityFilter,
    keyword,
    progressFilter,
    favoriteSet,
    caughtSet,
    sortKey,
    sortAsc,
  ])

  const totalCount = items.length || meta?.total || 1025
  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pageItems = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE
    return filteredItems.slice(start, start + PAGE_SIZE)
  }, [filteredItems, safePage])

  const caughtPct = totalCount > 0 ? Math.min(100, Math.round((caught.length / totalCount) * 1000) / 10) : 0
  const hasActiveFilter =
    selectedGen > 0 ||
    selectedType !== 'all' ||
    selectedTag !== 'all' ||
    abilityFilter !== '' ||
    keyword !== '' ||
    progressFilter !== 'all'

  const resetAllFilters = () => {
    setSelectedGen(0)
    setSelectedType('all')
    setSelectedTag('all')
    setAbilityFilter('')
    setKeyword('')
    setProgressFilter('all')
    setPage(1)
    if (searchParams.size > 0) setSearchParams({})
  }

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev)
    } else {
      setSortKey(key)
      setSortAsc(key === 'id')
    }
    setPage(1)
  }

  const handleRandomScan = async () => {
    const pool = filteredItems.length > 0 ? filteredItems : items
    if (pool.length === 0) {
      throw new Error('图鉴索引尚未加载完成')
    }
    setScanningState(true)
    try {
      const target = pool[Math.floor(Math.random() * pool.length)]
      // 真实异步加载详情 JSON 后再跳转
      await loadPokemonDetail(target.paddedId)
      markSeen(target.id)
      toast.success(`扫描锁定：${target.dexNumber} ${target.nameZh}`, {
        description: `${target.originRegion} · ${target.types.join(' / ')}`,
      })
      setTimeout(() => {
        navigate(`/pokemon/${target.paddedId}`)
      }, 260)
    } finally {
      setTimeout(() => {
        setScanningState(false)
        setScanResetKey((n) => n + 1)
      }, 650)
    }
  }

  const handleCompareToggle = (p: PokemonIndexItem) => {
    const res = toggleCompare(p.id)
    if (res.added) {
      toast.info(
        res.replacedId ? `已替换对比槽：${p.nameZh}` : `已加入对比：${p.nameZh}`,
        {
          description: `当前对比槽 ${res.compareIds.length}/2 只。`,
          action:
            res.compareIds.length === 2
              ? { label: '去对比', onAction: () => navigate('/compare') }
              : undefined,
        },
      )
    } else {
      toast(`已从对比移出：${p.nameZh}`)
    }
  }

  const typeOptions = useMemo(
    () => [
      { value: 'all', label: '全部属性' },
      ...ALL_TYPES.map((t) => ({ value: t, label: `${t}属性` })),
    ],
    [],
  )

  const tagOptions = useMemo(
    () => SPECIAL_TAG_OPTIONS.map((t) => ({ value: t.value, label: t.label })),
    [],
  )

  return (
    <div className="flex flex-col gap-4">
      {/* 收集进度总览条 + 全屏唯一 GlassActionButton */}
      <section
        aria-label="收集进度总览"
        className="relative flex flex-col gap-4 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <div className="flex items-baseline gap-1.5">
              <span className="text-xs font-medium text-[var(--dex-text-muted)]">全国图鉴</span>
              <span className="lg-num text-xl font-bold text-[var(--dex-text)]">{totalCount}</span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <Eye className="size-3.5 self-center text-sky-600 dark:text-sky-400" />
              <span className="text-xs font-medium text-[var(--dex-text-muted)]">已遇见</span>
              <span className="lg-num text-lg font-bold text-sky-700 dark:text-sky-300">
                {seen.length}
              </span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <CircleCheck className="size-3.5 self-center text-emerald-600 dark:text-emerald-400" />
              <span className="text-xs font-medium text-[var(--dex-text-muted)]">已收服</span>
              <span className="lg-num text-lg font-bold text-emerald-700 dark:text-emerald-300">
                {caught.length}
              </span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <Heart className="size-3.5 self-center text-rose-600 dark:text-rose-400" />
              <span className="text-xs font-medium text-[var(--dex-text-muted)]">收藏</span>
              <span className="lg-num text-lg font-bold text-rose-700 dark:text-rose-300">
                {favorites.length}
              </span>
            </div>
            <div className="flex items-baseline gap-1.5 text-xs text-[var(--dex-text-muted)]">
              <Database className="size-3.5 self-center opacity-70" />
              <span>已缓存</span>
              <span className="lg-num font-semibold text-[var(--dex-text)]">
                {cacheStats ? `${cacheStats.fileCount} · ${formatBytes(cacheStats.totalBytes)}` : '按需加载'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div
              className="h-2.5 flex-1 overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.08]"
              role="progressbar"
              aria-label="收服进度"
              aria-valuenow={caught.length}
              aria-valuemin={0}
              aria-valuemax={totalCount}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-red-500 via-amber-400 to-emerald-500"
                style={{ width: `${caughtPct}%` }}
              />
            </div>
            <span className="lg-num shrink-0 text-xs font-semibold text-[var(--dex-text-muted)]">
              {caughtPct}% 收服
            </span>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <GlassButton
            size="lg"
            icon={<FolderArchive />}
            iconPosition="start"
            onClick={() => window.dispatchEvent(new CustomEvent(OPEN_MEDIA_DIALOG_EVENT))}
          >
            {packStats?.hasPack ? `离线图包 ${packStats.fileCount} 张` : '离线图包 · 一键导入'}
          </GlassButton>
          <GlassActionButton
            resetKey={scanResetKey}
            size="lg"
            material="tinted"
            className="bg-[#dc2626] text-white"
            icon={<ScanSearch />}
            pendingLabel="扫描中…"
            successLabel="已锁定"
            errorLabel="重试扫描"
            resetAfter={1600}
            onAction={handleRandomScan}
            onActionError={(err) =>
              toast.error('随机扫描失败', {
                description: err instanceof Error ? err.message : '离线数据尚未就绪',
              })
            }
          >
            随机扫描一只
          </GlassActionButton>
        </div>
      </section>

      {/* 多维筛选面板（普通布局面板，不裁切下拉菜单） */}
      <section
        aria-label="图鉴筛选"
        className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4"
      >
        {/* 世代切换条 */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setSelectedGen(0)
              setPage(1)
            }}
            className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-medium ${
              selectedGen === 0
                ? 'border-red-600 bg-red-600 text-white dark:border-red-500 dark:bg-red-500'
                : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-red-400'
            }`}
          >
            全部世代
          </button>
          {GENERATIONS.map((g) => {
            const active = selectedGen === g.gen
            return (
              <button
                key={g.gen}
                type="button"
                onClick={() => {
                  setSelectedGen(g.gen)
                  setPage(1)
                }}
                className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-medium ${
                  active
                    ? 'border-red-600 bg-red-600 text-white dark:border-red-500 dark:bg-red-500'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-red-400'
                }`}
              >
                {g.shortLabel} · {g.region}
              </button>
            )
          })}
        </div>

        {/* 主玻璃筛选行：含 GlassSelect，整行统一 48px (size="lg") */}
        <div className="flex flex-wrap items-center gap-2">
          <GlassSelect
            label="属性筛选"
            placeholder="全部属性"
            options={typeOptions}
            value={selectedType}
            onValueChange={(val) => {
              setSelectedType(val ?? 'all')
              setPage(1)
            }}
            className="w-40 max-w-full [&>*:first-child]:sr-only"
          />

          <GlassSelect
            label="特殊分类筛选"
            placeholder="全部分类"
            options={tagOptions}
            value={selectedTag}
            onValueChange={(val) => {
              setSelectedTag(val ?? 'all')
              setPage(1)
            }}
            className="w-44 max-w-full [&>*:first-child]:sr-only"
          />

          <input
            type="search"
            aria-label="在当前列表快速过滤"
            value={keyword}
            onChange={(e) => {
              setKeyword(e.target.value)
              setPage(1)
            }}
            placeholder="本地快筛名称 / 编号 / 特性"
            className="h-12 min-w-[190px] flex-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-4 text-sm text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
          />

          <GlassTabs
            aria-label="收集状态筛选"
            size="lg"
            value={progressFilter}
            onValueChange={(val) => {
              setProgressFilter(val as ProgressFilter)
              setPage(1)
            }}
            options={[
              { value: 'all', label: '全部' },
              { value: 'favorite', label: '收藏' },
              { value: 'caught', label: '已收服' },
              { value: 'uncaught', label: '未收服' },
            ]}
          />

          <GlassTabs
            aria-label="视图模式"
            size="lg"
            value={viewMode}
            onValueChange={(val) => setViewMode(val as ViewMode)}
            options={[
              { value: 'grid', label: '画廊', icon: <LayoutGrid /> },
              { value: 'table', label: '表格', icon: <Table2 /> },
            ]}
          />

          {hasActiveFilter && (
            <GlassButton
              size="lg"
              icon={<RotateCcw />}
              iconPosition="start"
              onClick={resetAllFilters}
            >
              重置
            </GlassButton>
          )}
        </div>

        {/* 特性筛选提示条 + 命中统计 */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--dex-text-muted)]">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              当前匹配 <strong className="lg-num text-[var(--dex-text)]">{filteredItems.length}</strong>{' '}
              只宝可梦 · 第 <strong className="lg-num text-[var(--dex-text)]">{safePage}</strong> /{' '}
              {totalPages} 页
            </span>
            {abilityFilter && (
              <span className="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-sky-50 px-2.5 py-0.5 text-sky-900 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-200">
                特性：{abilityFilter}
                <button
                  type="button"
                  onClick={() => {
                    setAbilityFilter('')
                    setSearchParams((prev) => {
                      const next = new URLSearchParams(prev)
                      next.delete('ability')
                      return next
                    })
                  }}
                  aria-label="移除特性筛选"
                  className="cursor-pointer rounded-full p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <X className="size-3" />
                </button>
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {compareIds.length > 0 && (
              <Link
                to="/compare"
                className="inline-flex items-center gap-1.5 font-medium text-red-700 hover:underline dark:text-red-400"
              >
                <GitCompareArrows className="size-3.5" />
                对比槽已选 {compareIds.length}/2 只，点此并排对比
              </Link>
            )}
            <Link
              to="/moves"
              className="inline-flex items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-0.5 font-medium text-[var(--dex-text)] transition-colors hover:border-sky-400 hover:text-sky-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:hover:border-sky-500/60 dark:hover:text-sky-300"
            >
              <Swords className="size-3 shrink-0 opacity-75" />
              <span>多招式反查 →</span>
            </Link>
          </div>
        </div>
      </section>

      {/* 数据加载/错误状态 */}
      {loading && items.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 12 }, (_, idx) => (
            <div
              key={idx}
              className="h-64 animate-pulse rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4"
            >
              <div className="mx-auto size-28 rounded-2xl bg-black/[0.06] dark:bg-white/[0.06]" />
              <div className="mt-4 h-4 w-24 rounded bg-black/[0.06] dark:bg-white/[0.06]" />
              <div className="mt-2 h-3 w-40 rounded bg-black/[0.04] dark:bg-white/[0.04]" />
            </div>
          ))}
        </div>
      ) : error && items.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-4 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-6 py-14 text-center">
          <p className="text-base font-semibold text-[var(--dex-text)]">离线图鉴数据正在准备中</p>
          <p className="max-w-lg text-sm text-[var(--dex-text-muted)]">{error}</p>
          <GlassButton
            size="lg"
            material="tinted"
            className="bg-red-600 text-white"
            icon={<RefreshCw />}
            iconPosition="start"
            onClick={() => void onReload(true)}
          >
            重新加载数据
          </GlassButton>
        </div>
      ) : pageItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-6 py-14 text-center">
          <p className="text-base font-semibold">没有符合当前条件的宝可梦</p>
          <p className="text-sm text-[var(--dex-text-muted)]">尝试清空部分筛选条件，或换个关键词再找找。</p>
          <GlassButton size="md" icon={<RotateCcw />} iconPosition="start" onClick={resetAllFilters}>
            清空全部筛选
          </GlassButton>
        </div>
      ) : viewMode === 'grid' ? (
        /* 画廊卡片视图 */
        <section
          aria-label="宝可梦画廊列表"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4"
        >
          {pageItems.map((p) => {
            const primaryStyle = getTypeStyle(p.types[0] ?? '一般')
            const isFav = favoriteSet.has(p.id)
            const isSeen = seenSet.has(p.id)
            const isCaught = caughtSet.has(p.id)
            const inCompare = compareSet.has(p.id)
            const hasRegional = (p.regionalForms?.length ?? 0) > 0
            const isLegend = (p.tags ?? []).some((t) => t.includes('传说') || t.includes('幻之'))

            return (
              <article
                key={p.id}
                className="group relative flex flex-col overflow-hidden rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] transition-colors hover:border-red-400/70"
                style={{
                  backgroundImage: `radial-gradient(circle at 82% 18%, ${primaryStyle.softGlow}, transparent 58%)`,
                }}
              >
                <Link
                  to={`/pokemon/${p.paddedId}`}
                  className="flex flex-1 flex-col p-4 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#3291FF]"
                >
                  {/* 编号 + 极短角标 */}
                  <div className="relative z-20 flex items-center justify-between gap-2">
                    <span className="lg-num text-xs font-bold tracking-wider text-[var(--dex-text-muted)]">
                      {p.dexNumber}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {isLegend && (
                        <span className="rounded-full border border-amber-400/70 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900 dark:border-amber-500/60 dark:bg-amber-950/70 dark:text-amber-200">
                          传说
                        </span>
                      )}
                      {!isLegend && hasRegional && (
                        <span className="rounded-full border border-indigo-300/70 bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-800 dark:border-indigo-700/70 dark:bg-indigo-950/60 dark:text-indigo-200">
                          地区形态
                        </span>
                      )}
                      <span
                        className="group/bst relative inline-flex cursor-help items-center"
                        aria-label={
                          p.baseStats?.total != null
                            ? `种族值总和 ${p.baseStats.total}`
                            : '暂无种族值数据'
                        }
                      >
                        <span className="lg-num text-xs font-semibold text-[var(--dex-text-muted)]">
                          {p.baseStats?.total ?? '—'}
                        </span>
                        <span
                          role="tooltip"
                          className="pointer-events-none invisible absolute right-0 top-full z-30 mt-1.5 w-max max-w-[200px] rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 py-1.5 text-left text-[11px] leading-snug text-[var(--dex-text)] opacity-0 shadow-xl transition-opacity duration-150 group-hover/bst:visible group-hover/bst:opacity-100"
                        >
                          {p.baseStats?.total != null ? (
                            <>
                              <span className="block font-semibold">
                                种族值总和 {p.baseStats.total}
                              </span>
                              <span className="lg-num mt-0.5 block text-[10px] text-[var(--dex-text-muted)]">
                                HP {p.baseStats.hp} · 攻 {p.baseStats.atk} · 防 {p.baseStats.def}
                              </span>
                              <span className="lg-num block text-[10px] text-[var(--dex-text-muted)]">
                                特攻 {p.baseStats.spa} · 特防 {p.baseStats.spd} · 速 {p.baseStats.spe}
                              </span>
                            </>
                          ) : (
                            <span className="block text-[var(--dex-text-muted)]">
                              暂无种族值数据
                            </span>
                          )}
                        </span>
                      </span>
                    </div>
                  </div>

                  {/* 官方立绘（使用柔和地面阴影替代 filter drop-shadow，避免 Chromium 悬停重绘降采样模糊） */}
                  <div className="relative mx-auto my-2 size-36 sm:size-40">
                    <span
                      aria-hidden
                      className="pointer-events-none absolute bottom-1.5 left-1/2 h-4 w-28 -translate-x-1/2 rounded-full"
                      style={{
                        background:
                          'radial-gradient(ellipse at center, rgba(0,0,0,0.16) 0%, transparent 72%)',
                      }}
                    />
                    <MediaImage
                      id={p.id}
                      variant="artwork"
                      alt={`${p.nameZh} 官方立绘`}
                      className="relative z-10 size-full"
                    />
                  </div>

                  {/* 三语名 */}
                  <div className="mt-1 flex flex-col gap-0.5">
                    <h2 className="truncate text-lg font-bold tracking-tight text-[var(--dex-text)]">
                      {p.nameZh}
                    </h2>
                    <p className="truncate text-xs text-[var(--dex-text-muted)]">
                      {p.nameJa} · {p.nameEn}
                    </p>
                  </div>

                  {/* 属性徽章与来源地区 */}
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {p.types.map((t) => (
                        <TypeBadge key={t} type={t} size="sm" />
                      ))}
                    </div>
                    <span className="shrink-0 text-[11px] text-[var(--dex-text-muted)]">
                      {p.originRegion}
                    </span>
                  </div>
                </Link>

                {/* 底部快捷状态与对比按钮条（普通轻量按钮，避免 48*4=192 个 WebGL 画布） */}
                <div className="grid grid-cols-4 border-t border-[var(--dex-border)] bg-black/[0.02] text-[11px] dark:bg-white/[0.02]">
                  <button
                    type="button"
                    aria-label={isSeen ? `取消已遇见 ${p.nameZh}` : `标记已遇见 ${p.nameZh}`}
                    onClick={() => toggleSeen(p.id)}
                    className={`flex cursor-pointer items-center justify-center gap-1 py-2 font-medium hover:bg-black/5 dark:hover:bg-white/5 ${
                      isSeen ? 'text-sky-600 dark:text-sky-400' : 'text-[var(--dex-text-muted)]'
                    }`}
                  >
                    <Eye className="size-3.5" />
                    遇见
                  </button>
                  <button
                    type="button"
                    aria-label={isCaught ? `取消已收服 ${p.nameZh}` : `标记已收服 ${p.nameZh}`}
                    onClick={() => toggleCaught(p.id)}
                    className={`flex cursor-pointer items-center justify-center gap-1 border-l border-[var(--dex-border)] py-2 font-medium hover:bg-black/5 dark:hover:bg-white/5 ${
                      isCaught
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-[var(--dex-text-muted)]'
                    }`}
                  >
                    <CircleCheck className="size-3.5" />
                    收服
                  </button>
                  <button
                    type="button"
                    aria-label={isFav ? `取消收藏 ${p.nameZh}` : `收藏 ${p.nameZh}`}
                    onClick={() => {
                      const added = toggleFavorite(p.id)
                      toast(added ? `已收藏 ${p.nameZh}` : `已取消收藏 ${p.nameZh}`)
                    }}
                    className={`flex cursor-pointer items-center justify-center gap-1 border-l border-[var(--dex-border)] py-2 font-medium hover:bg-black/5 dark:hover:bg-white/5 ${
                      isFav ? 'text-rose-600 dark:text-rose-400' : 'text-[var(--dex-text-muted)]'
                    }`}
                  >
                    <Heart className={`size-3.5 ${isFav ? 'fill-current' : ''}`} />
                    收藏
                  </button>
                  <button
                    type="button"
                    aria-label={inCompare ? `从对比移除 ${p.nameZh}` : `加入对比 ${p.nameZh}`}
                    onClick={() => handleCompareToggle(p)}
                    className={`flex cursor-pointer items-center justify-center gap-1 border-l border-[var(--dex-border)] py-2 font-medium hover:bg-black/5 dark:hover:bg-white/5 ${
                      inCompare
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-[var(--dex-text-muted)]'
                    }`}
                  >
                    <GitCompareArrows className="size-3.5" />
                    对比
                  </button>
                </div>
              </article>
            )
          })}
        </section>
      ) : (
        /* 资料表格视图（可按编号 / 总种族值 / 六维排序） */
        <section
          aria-label="宝可梦资料表格"
          className="rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]"
        >
          <div className="dex-table-scroll">
            <table className="w-full min-w-[820px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-xs font-semibold text-[var(--dex-text-muted)]">
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => handleSort('id')}
                      className="inline-flex cursor-pointer items-center gap-1 hover:text-[var(--dex-text)]"
                    >
                      编号 <ArrowUpDown className="size-3" />
                    </button>
                  </th>
                  <th className="px-3 py-3">宝可梦</th>
                  <th className="px-3 py-3">属性</th>
                  <th className="px-3 py-3">世代</th>
                  {(
                    [
                      ['total', '总和'],
                      ['hp', 'HP'],
                      ['atk', '攻击'],
                      ['def', '防御'],
                      ['spa', '特攻'],
                      ['spd', '特防'],
                      ['spe', '速度'],
                    ] as [SortKey, string][]
                  ).map(([key, label]) => (
                    <th key={key} className="px-2.5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort(key)}
                        className={`inline-flex cursor-pointer items-center gap-0.5 hover:text-[var(--dex-text)] ${
                          sortKey === key ? 'text-red-600 dark:text-red-400' : ''
                        }`}
                      >
                        {label}
                        <ArrowUpDown className="size-3" />
                      </button>
                    </th>
                  ))}
                  <th className="px-4 py-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {pageItems.map((p) => {
                  const isFav = favoriteSet.has(p.id)
                  const isCaught = caughtSet.has(p.id)
                  const inCompare = compareSet.has(p.id)
                  return (
                    <tr
                      key={p.id}
                      onClick={() => navigate(`/pokemon/${p.paddedId}`)}
                      className="cursor-pointer border-b border-[var(--dex-border)]/70 last:border-b-0 hover:bg-black/[0.03] dark:hover:bg-white/[0.03]"
                    >
                      <td className="lg-num px-4 py-2.5 font-mono text-xs font-semibold text-[var(--dex-text-muted)]">
                        {p.dexNumber}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-3">
                          <MediaImage
                            id={p.id}
                            variant="home"
                            fallbackVariant="artwork"
                            alt={p.nameZh}
                            className="size-10 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-[var(--dex-text)]">{p.nameZh}</p>
                            <p className="truncate text-[11px] text-[var(--dex-text-muted)]">
                              {p.nameJa} · {p.nameEn}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {p.types.map((t) => (
                            <TypeBadge key={t} type={t} size="sm" />
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-[var(--dex-text-muted)]">
                        {p.originRegion}
                      </td>
                      <td className="lg-num px-2.5 py-2.5 text-right font-bold">
                        {p.baseStats?.total ?? '—'}
                      </td>
                      <td className="lg-num px-2.5 py-2.5 text-right">{p.baseStats?.hp ?? '—'}</td>
                      <td className="lg-num px-2.5 py-2.5 text-right">{p.baseStats?.atk ?? '—'}</td>
                      <td className="lg-num px-2.5 py-2.5 text-right">{p.baseStats?.def ?? '—'}</td>
                      <td className="lg-num px-2.5 py-2.5 text-right">{p.baseStats?.spa ?? '—'}</td>
                      <td className="lg-num px-2.5 py-2.5 text-right">{p.baseStats?.spd ?? '—'}</td>
                      <td className="lg-num px-2.5 py-2.5 text-right">{p.baseStats?.spe ?? '—'}</td>
                      <td
                        className="px-4 py-2.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <TableActionTipButton
                            label={isCaught ? '取消收服' : '标记收服'}
                            ariaLabel={isCaught ? `取消收服 ${p.nameZh}` : `标记收服 ${p.nameZh}`}
                            onClick={() => toggleCaught(p.id)}
                            activeClassName={
                              isCaught ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--dex-text-muted)]'
                            }
                          >
                            <CircleCheck className="size-4" />
                          </TableActionTipButton>
                          <TableActionTipButton
                            label={isFav ? '取消收藏' : '加入收藏'}
                            ariaLabel={isFav ? `取消收藏 ${p.nameZh}` : `收藏 ${p.nameZh}`}
                            onClick={() => toggleFavorite(p.id)}
                            activeClassName={
                              isFav ? 'text-rose-600 dark:text-rose-400' : 'text-[var(--dex-text-muted)]'
                            }
                          >
                            <Heart className={`size-4 ${isFav ? 'fill-current' : ''}`} />
                          </TableActionTipButton>
                          <TableActionTipButton
                            label={inCompare ? '移出对比' : '加入对比'}
                            ariaLabel={inCompare ? `移除对比 ${p.nameZh}` : `加入对比 ${p.nameZh}`}
                            align="right"
                            onClick={() => handleCompareToggle(p)}
                            activeClassName={
                              inCompare ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--dex-text-muted)]'
                            }
                          >
                            <GitCompareArrows className="size-4" />
                          </TableActionTipButton>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 分页控件（GlassButtonGroup 共享一体玻璃，内部仅用 Item / Separator） */}
      {filteredItems.length > PAGE_SIZE && (
        <nav
          ref={pagePickerRef}
          aria-label="图鉴分页"
          className="relative flex flex-wrap items-center justify-center gap-3 pt-2"
        >
          {pagePickerOpen && (
            <div
              role="dialog"
              aria-label="选择跳转页数"
              className="absolute bottom-full left-1/2 z-30 mb-2.5 w-64 -translate-x-1/2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-3 shadow-xl backdrop-blur-xl"
            >
              <div className="mb-2 flex items-center justify-between px-0.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
                <span>跳转页数</span>
                <span className="lg-num">共 {totalPages} 页</span>
              </div>
              <div className="dex-scroll grid max-h-52 grid-cols-5 gap-1.5 overflow-y-auto">
                {Array.from({ length: totalPages }, (_, idx) => {
                  const target = idx + 1
                  const active = target === safePage
                  return (
                    <button
                      key={target}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => {
                        setPage(target)
                        setPagePickerOpen(false)
                        window.scrollTo({ top: 0, behavior: 'smooth' })
                      }}
                      className={`lg-num h-8 cursor-pointer rounded-xl text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                        active
                          ? 'bg-red-600 text-white shadow-sm dark:bg-red-500'
                          : 'text-[var(--dex-text)] hover:bg-black/6 dark:hover:bg-white/10'
                      }`}
                    >
                      {target}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <GlassButtonGroup size="md" aria-label="翻页控制">
            <GlassButtonGroupItem
              disabled={safePage <= 1}
              onClick={() => {
                setPagePickerOpen(false)
                setPage((p) => Math.max(1, p - 1))
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }}
            >
              <ChevronLeft />
              上一页
            </GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <GlassButtonGroupItem
              aria-haspopup="dialog"
              aria-expanded={pagePickerOpen}
              aria-label={`当前第 ${safePage} 页，共 ${totalPages} 页，点击选择页数`}
              onClick={() => setPagePickerOpen((open) => !open)}
              className="lg-num gap-1 px-3 text-sm font-medium"
            >
              <span>
                {safePage} / {totalPages}
              </span>
              <ChevronDown
                className={`size-3.5 opacity-65 transition-transform duration-150 ${
                  pagePickerOpen ? 'rotate-180' : ''
                }`}
              />
            </GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <GlassButtonGroupItem
              disabled={safePage >= totalPages}
              onClick={() => {
                setPagePickerOpen(false)
                setPage((p) => Math.min(totalPages, p + 1))
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }}
            >
              下一页
              <ChevronRight />
            </GlassButtonGroupItem>
          </GlassButtonGroup>
        </nav>
      )}
    </div>
  )
}
