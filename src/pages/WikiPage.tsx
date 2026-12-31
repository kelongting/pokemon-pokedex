import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  BookOpenText,
  ChevronLeft,
  ChevronRight,
  Compass,
  Egg,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Swords,
  X,
} from 'lucide-react'
import { AndroidFilterSheet } from '@/components/AndroidFilterSheet'
import { GlassButton } from '@/components/liquid-glass'
import { useNatureDialog } from '@/components/NatureMatrixDialog'
import {
  DIFFICULTY_BADGE_CLASS,
  VISUAL_BLOCK_KIND_LABELS,
  WikiArticleContent,
  WikiCategoryBadge,
} from '@/components/wiki/WikiArticleContent'
import {
  centerHorizontalTabInContainer,
  resetAndroidPageScrollTop,
} from '@/lib/androidScroll'
import { isAndroidApp } from '@/lib/platform'
import {
  getCachedWikiArticles,
  getCachedWikiIndex,
  getWikiCategoryMeta,
  loadWikiArticles,
  loadWikiIndex,
  searchWikiIndex,
  WIKI_CATEGORIES,
} from '@/lib/wikiLoader'
import type {
  WikiArticlesDataset,
  WikiCategoryId,
  WikiDifficulty,
  WikiIndexDataset,
  WikiIndexEntry,
  WikiVisualBlock,
} from '@/types/wiki'

type CategoryFilter = WikiCategoryId | 'all'
type DifficultyFilter = WikiDifficulty | 'all'
type BlockKindFilter = WikiVisualBlock['kind'] | 'all'

const DIFFICULTY_OPTIONS: ReadonlyArray<{ value: DifficultyFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: '入门', label: '入门' },
  { value: '进阶', label: '进阶' },
  { value: '对战实战', label: '对战实战' },
]

const BLOCK_KIND_OPTIONS: ReadonlyArray<{ value: BlockKindFilter; label: string }> = [
  { value: 'all', label: '不限模块' },
  { value: 'table', label: VISUAL_BLOCK_KIND_LABELS.table },
  { value: 'ladder', label: VISUAL_BLOCK_KIND_LABELS.ladder },
  { value: 'compare', label: VISUAL_BLOCK_KIND_LABELS.compare },
  { value: 'formula', label: VISUAL_BLOCK_KIND_LABELS.formula },
  { value: 'flow', label: VISUAL_BLOCK_KIND_LABELS.flow },
]

const VALID_CATEGORY_IDS = new Set<string>(WIKI_CATEGORIES.map((c) => c.id))
const VALID_DIFFICULTIES = new Set<string>(['入门', '进阶', '对战实战'])

function parseCategoryParam(raw: string | null): CategoryFilter {
  if (raw && VALID_CATEGORY_IDS.has(raw)) return raw as WikiCategoryId
  return 'all'
}

function parseDifficultyParam(raw: string | null): DifficultyFilter {
  if (raw && VALID_DIFFICULTIES.has(raw)) return raw as WikiDifficulty
  return 'all'
}

export function WikiPage() {
  const isAndroid = isAndroidApp()
  const navigate = useNavigate()
  const { slug: rawSlug } = useParams<{ slug?: string }>()
  const activeSlug = rawSlug ? decodeURIComponent(rawSlug).trim() : ''
  const [searchParams, setSearchParams] = useSearchParams()
  const { openNatureMatrix } = useNatureDialog()

  const categoryFilter = parseCategoryParam(searchParams.get('cat'))
  const difficultyFilter = parseDifficultyParam(searchParams.get('diff'))
  const queryParam = searchParams.get('q') ?? ''

  const [queryInput, setQueryInput] = useState(queryParam)
  const [featuredOnly, setFeaturedOnly] = useState(false)
  const [blockKindFilter, setBlockKindFilter] = useState<BlockKindFilter>('all')
  const [filterSheetOpen, setFilterSheetOpen] = useState(false)

  const [indexData, setIndexData] = useState<WikiIndexDataset | null>(() => getCachedWikiIndex())
  const [articlesData, setArticlesData] = useState<WikiArticlesDataset | null>(() =>
    getCachedWikiArticles(),
  )
  const [loading, setLoading] = useState<boolean>(
    () => !getCachedWikiIndex() || !getCachedWikiArticles(),
  )
  const [error, setError] = useState<string | null>(null)

  const desktopReadingRef = useRef<HTMLDivElement | null>(null)
  const listOptionRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const androidTabsRef = useRef<HTMLDivElement | null>(null)
  const androidTabButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({})

  useEffect(() => {
    setQueryInput(queryParam)
  }, [queryParam])

  const loadAll = useCallback(async (force = false) => {
    setLoading(true)
    setError(null)
    try {
      const [idx, art] = await Promise.all([loadWikiIndex(force), loadWikiArticles(force)])
      setIndexData(idx)
      setArticlesData(art)
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载知识百科数据失败。')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!indexData || !articlesData) {
      void loadAll(false)
    }
  }, [indexData, articlesData, loadAll])

  // 切换词条时安卓端置顶阅读，桌面端滚回阅读区顶部
  useEffect(() => {
    if (!activeSlug) return
    if (isAndroid) {
      resetAndroidPageScrollTop()
    } else if (typeof window !== 'undefined') {
      const top = desktopReadingRef.current?.getBoundingClientRect().top ?? 0
      if (top < 0) {
        window.scrollTo({ top: 0, behavior: 'auto' })
      }
    }
  }, [activeSlug, isAndroid])

  // 安卓横向分类胶囊选中时自动水平居中
  useEffect(() => {
    if (!isAndroid || activeSlug) return
    const targetBtn = androidTabButtonRefs.current[categoryFilter]
    centerHorizontalTabInContainer(androidTabsRef.current, targetBtn)
  }, [isAndroid, activeSlug, categoryFilter])

  const updateFilterParams = useCallback(
    (patch: { cat?: CategoryFilter; diff?: DifficultyFilter; q?: string }) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          if (patch.cat !== undefined) {
            if (patch.cat === 'all') next.delete('cat')
            else next.set('cat', patch.cat)
          }
          if (patch.diff !== undefined) {
            if (patch.diff === 'all') next.delete('diff')
            else next.set('diff', patch.diff)
          }
          if (patch.q !== undefined) {
            const clean = patch.q.trim()
            if (!clean) next.delete('q')
            else next.set('q', clean)
          }
          return next
        },
        { replace: true },
      )
    },
    [setSearchParams],
  )

  const currentSearchSuffix = useMemo(() => {
    const str = searchParams.toString()
    return str ? `?${str}` : ''
  }, [searchParams])

  const handleSelectSlug = useCallback(
    (slug: string) => {
      navigate(`/wiki/${encodeURIComponent(slug)}${currentSearchSuffix}`)
    },
    [navigate, currentSearchSuffix],
  )

  const handleBackToOverview = useCallback(() => {
    navigate(`/wiki${currentSearchSuffix}`)
  }, [navigate, currentSearchSuffix])

  const allEntries = indexData?.items ?? []

  const filteredEntries = useMemo(
    () =>
      searchWikiIndex(allEntries, queryInput, {
        category: categoryFilter,
        difficulty: difficultyFilter,
        featuredOnly,
        blockKind: blockKindFilter,
      }),
    [allEntries, queryInput, categoryFilter, difficultyFilter, featuredOnly, blockKindFilter],
  )

  const featuredEntries = useMemo(
    () => allEntries.filter((item) => item.featured),
    [allEntries],
  )

  const activeArticle = useMemo(() => {
    if (!activeSlug || !articlesData) return null
    return articlesData.articles[activeSlug] ?? null
  }, [activeSlug, articlesData])

  // 同类上下篇切换
  const siblingNav = useMemo<{
    prev: WikiIndexEntry | null
    next: WikiIndexEntry | null
    position: number
    total: number
  }>(() => {
    if (!activeArticle || !allEntries.length) {
      return { prev: null, next: null, position: 0, total: 0 }
    }
    const sameCategory = allEntries.filter((item) => item.category === activeArticle.category)
    const idx = sameCategory.findIndex((item) => item.id === activeArticle.id)
    if (idx < 0) return { prev: null, next: null, position: 0, total: sameCategory.length }
    return {
      prev: idx > 0 ? sameCategory[idx - 1] : null,
      next: idx < sameCategory.length - 1 ? sameCategory[idx + 1] : null,
      position: idx + 1,
      total: sameCategory.length,
    }
  }, [activeArticle, allEntries])

  const activeFilterCount = useMemo(() => {
    let count = 0
    if (categoryFilter !== 'all') count += 1
    if (difficultyFilter !== 'all') count += 1
    if (featuredOnly) count += 1
    if (blockKindFilter !== 'all') count += 1
    return count
  }, [categoryFilter, difficultyFilter, featuredOnly, blockKindFilter])

  const handleResetAllFilters = useCallback(() => {
    setQueryInput('')
    setFeaturedOnly(false)
    setBlockKindFilter('all')
    updateFilterParams({ cat: 'all', diff: 'all', q: '' })
  }, [updateFilterParams])

  // 桌面目录键盘上下键切换
  const handleListboxKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!filteredEntries.length) return
    const currentIdx = filteredEntries.findIndex((entry) => entry.id === activeSlug)
    let nextIdx = -1

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      nextIdx = currentIdx < 0 ? 0 : Math.min(filteredEntries.length - 1, currentIdx + 1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      nextIdx = currentIdx < 0 ? filteredEntries.length - 1 : Math.max(0, currentIdx - 1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      nextIdx = 0
    } else if (event.key === 'End') {
      event.preventDefault()
      nextIdx = filteredEntries.length - 1
    }

    if (nextIdx >= 0) {
      const target = filteredEntries[nextIdx]
      handleSelectSlug(target.id)
      const btn = listOptionRefs.current[target.id]
      btn?.focus()
      btn?.scrollIntoView({ block: 'nearest' })
    }
  }

  // 加载与错误态共享面板
  const renderLoadingOrError = () => {
    if (loading) {
      return (
        <div className="flex flex-col gap-3 py-4" aria-label="正在加载知识百科">
          <div className="h-24 animate-pulse rounded-2xl bg-[var(--dex-panel-subtle)]" />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="h-28 animate-pulse rounded-2xl bg-[var(--dex-panel-subtle)]" />
            <div className="h-28 animate-pulse rounded-2xl bg-[var(--dex-panel-subtle)]" />
            <div className="h-28 animate-pulse rounded-2xl bg-[var(--dex-panel-subtle)]" />
          </div>
        </div>
      )
    }
    if (error) {
      return (
        <section className="flex flex-col items-start gap-3 rounded-2xl border border-rose-300/80 bg-rose-50/80 p-5 text-sm text-rose-900 dark:border-rose-500/35 dark:bg-rose-950/35 dark:text-rose-100">
          <p className="font-semibold">知识百科数据加载失败</p>
          <p className="text-xs leading-relaxed opacity-90">{error}</p>
          <button
            type="button"
            onClick={() => void loadAll(true)}
            className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--dex-accent)] px-4 text-xs font-semibold text-[var(--dex-accent-contrast)]"
          >
            <RefreshCw className="size-3.5" />
            重新加载
          </button>
        </section>
      )
    }
    return null
  }

  const renderMissingSlugState = () => (
    <section className="flex flex-col items-start gap-3 rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-6">
      <p className="text-base font-bold text-[var(--dex-text)]">未找到对应词条</p>
      <p className="text-xs leading-relaxed text-[var(--dex-text-muted)]">
        词条标识「{activeSlug}」不在当前本地知识百科收录范围内，可能已更名或归档。
      </p>
      <button
        type="button"
        onClick={handleBackToOverview}
        className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--dex-accent)] px-4 text-xs font-semibold text-[var(--dex-accent-contrast)]"
      >
        <ArrowLeft className="size-3.5" />
        返回百科总览
      </button>
    </section>
  )

  const renderSiblingNav = (compactTouch: boolean) => {
    if (!activeArticle || (!siblingNav.prev && !siblingNav.next)) return null
    const categoryMeta = getWikiCategoryMeta(activeArticle.category)
    return (
      <nav
        aria-label="同类上下篇切换"
        className="mt-6 border-t border-[var(--dex-border)]/75 pt-4"
      >
        <div className="mb-2.5 flex items-center justify-between text-xs text-[var(--dex-text-muted)]">
          <span>同属分类：{categoryMeta.shortLabel}</span>
          <span className="lg-num font-mono">
            {siblingNav.position} / {siblingNav.total}
          </span>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {siblingNav.prev ? (
            <button
              type="button"
              onClick={() => handleSelectSlug(siblingNav.prev!.id)}
              className={`group flex cursor-pointer items-center gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3.5 text-left transition-colors hover:border-[var(--dex-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                compactTouch ? 'min-h-11 py-3' : 'py-2.5'
              }`}
            >
              <ChevronLeft className="size-4 shrink-0 text-[var(--dex-text-muted)] group-hover:text-[var(--dex-accent-text)]" />
              <div className="min-w-0 flex-1">
                <span className="block text-[10.5px] text-[var(--dex-text-muted)]">上一篇</span>
                <span className="block truncate text-xs font-bold text-[var(--dex-text)] group-hover:text-[var(--dex-accent-text)] sm:text-[13px]">
                  {siblingNav.prev.title}
                </span>
              </div>
            </button>
          ) : (
            <div className="hidden sm:block" />
          )}

          {siblingNav.next && (
            <button
              type="button"
              onClick={() => handleSelectSlug(siblingNav.next!.id)}
              className={`group flex cursor-pointer items-center justify-end gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3.5 text-right transition-colors hover:border-[var(--dex-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                compactTouch ? 'min-h-11 py-3' : 'py-2.5'
              }`}
            >
              <div className="min-w-0 flex-1">
                <span className="block text-[10.5px] text-[var(--dex-text-muted)]">下一篇</span>
                <span className="block truncate text-xs font-bold text-[var(--dex-text)] group-hover:text-[var(--dex-accent-text)] sm:text-[13px]">
                  {siblingNav.next.title}
                </span>
              </div>
              <ChevronRight className="size-4 shrink-0 text-[var(--dex-text-muted)] group-hover:text-[var(--dex-accent-text)]" />
            </button>
          )}
        </div>
      </nav>
    )
  }

  // ==================== 安卓移动端分支（严格由 isAndroidApp() 门控） ====================
  if (isAndroid) {
    if (loading || error) {
      return <div className="flex flex-col gap-3 pb-4">{renderLoadingOrError()}</div>
    }

    // 安卓阅读态
    if (activeSlug) {
      return (
        <div className="flex flex-col gap-3 pb-6">
          <div className="dex-android-sticky-bar -mx-2.5 -mt-2 flex items-center justify-between gap-2 border-b border-[var(--dex-border)]/70 bg-[var(--dex-screen-bg)]/96 px-2.5 py-2">
            <button
              type="button"
              onClick={handleBackToOverview}
              className="inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 text-xs font-semibold text-[var(--dex-text)] active:scale-95"
            >
              <ArrowLeft className="size-4" />
              <span>返回目录</span>
            </button>
            {activeArticle && <WikiCategoryBadge category={activeArticle.category} />}
          </div>

          {activeArticle ? (
            <div className="pt-1">
              <WikiArticleContent
                article={activeArticle}
                mode="page"
                onSelectWikiSlug={handleSelectSlug}
              />
              {renderSiblingNav(true)}
            </div>
          ) : (
            renderMissingSlugState()
          )}
        </div>
      )
    }

    // 安卓列表态
    return (
      <div className="flex flex-col gap-3 pb-6">
        <section
          aria-label="知识百科筛选与搜索"
          className="dex-android-sticky-bar -mx-2.5 -mt-2 border-b border-[var(--dex-border)]/70 bg-[var(--dex-screen-bg)]/96 px-2.5 py-2"
        >
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
              <input
                type="search"
                value={queryInput}
                onChange={(e) => {
                  const val = e.target.value
                  setQueryInput(val)
                  updateFilterParams({ q: val })
                }}
                placeholder="搜机制名 / 拼音 / 别名"
                aria-label="搜索知识百科词条"
                className="h-10 w-full rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] pr-8 pl-9 text-sm text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)]/70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#3291FF]"
              />
              {queryInput && (
                <button
                  type="button"
                  onClick={() => {
                    setQueryInput('')
                    updateFilterParams({ q: '' })
                  }}
                  aria-label="清空搜索"
                  className="absolute top-1/2 right-2 inline-flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)]"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setFilterSheetOpen(true)}
              aria-label={
                activeFilterCount > 0
                  ? `打开百科筛选（已选 ${activeFilterCount} 项）`
                  : '打开百科筛选'
              }
              className={`inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-2xl border px-3 text-xs font-semibold whitespace-nowrap active:scale-95 ${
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

          {/* 全部 + 5 大短名分类横滑胶囊 */}
          <div
            ref={androidTabsRef}
            className="android-no-scrollbar mt-2 flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5"
          >
            <button
              ref={(el) => {
                androidTabButtonRefs.current.all = el
              }}
              type="button"
              onClick={() => updateFilterParams({ cat: 'all' })}
              className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold whitespace-nowrap ${
                categoryFilter === 'all'
                  ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                  : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]'
              }`}
            >
              <span>全部</span>
              <span className="lg-num text-[10.5px] opacity-80">{indexData?.totalCount ?? 0}</span>
            </button>
            {WIKI_CATEGORIES.map((cat) => {
              const active = categoryFilter === cat.id
              const count = indexData?.categoryCounts[cat.id] ?? 0
              return (
                <button
                  key={cat.id}
                  ref={(el) => {
                    androidTabButtonRefs.current[cat.id] = el
                  }}
                  type="button"
                  onClick={() => updateFilterParams({ cat: cat.id })}
                  className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold whitespace-nowrap ${
                    active
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]'
                  }`}
                >
                  <span>{cat.shortLabel}</span>
                  <span className="lg-num text-[10.5px] opacity-80">{count}</span>
                </button>
              )
            })}
          </div>
        </section>

        {/* 结果计数行 */}
        <div className="flex items-center justify-between px-0.5 text-xs text-[var(--dex-text-muted)]">
          <span className="lg-num">共找到 {filteredEntries.length} 条机制词条</span>
          {(activeFilterCount > 0 || queryInput) && (
            <button
              type="button"
              onClick={handleResetAllFilters}
              className="cursor-pointer font-medium text-[var(--dex-accent-text)]"
            >
              清空筛选
            </button>
          )}
        </div>

        {/* 单列轻 DOM 精华卡 */}
        {filteredEntries.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-6 text-center text-xs text-[var(--dex-text-muted)]">
            未找到符合条件的词条，试试缩短关键词或重置筛选。
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {filteredEntries.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => handleSelectSlug(entry.id)}
                style={{ contentVisibility: 'auto', containIntrinsicSize: '0 108px' }}
                className="flex cursor-pointer flex-col gap-1.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3.5 text-left active:scale-[0.99]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <WikiCategoryBadge category={entry.category} />
                      <span
                        className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${DIFFICULTY_BADGE_CLASS[entry.difficulty]}`}
                      >
                        {entry.difficulty}
                      </span>
                      {entry.featured && (
                        <Sparkles className="size-3.5 text-[var(--dex-accent-text)]" />
                      )}
                    </div>
                    <h2 className="mt-1.5 text-[15px] font-bold text-[var(--dex-text)]">
                      {entry.title}
                    </h2>
                  </div>
                  <ChevronRight className="mt-1 size-4 shrink-0 text-[var(--dex-text-muted)]" />
                </div>
                <p className="lg-num line-clamp-2 text-xs leading-relaxed text-[var(--dex-text-muted)]">
                  {entry.tldr}
                </p>
                {entry.keyMetrics.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {entry.keyMetrics.slice(0, 2).map((metric, mIdx) => (
                      <span
                        key={`${entry.id}-m-${mIdx}`}
                        className="lg-num rounded-lg border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--dex-text)]"
                      >
                        {metric.label} {metric.value}
                      </span>
                    ))}
                  </div>
                )}
              </button>
            ))}
          </div>
        )}

        {/* 安卓底部筛选抽屉 */}
        <AndroidFilterSheet
          open={filterSheetOpen}
          onClose={() => setFilterSheetOpen(false)}
          title="筛选知识百科"
          subtitle="按分类、难度、必看精选与可视化图表类型筛选"
          activeCount={activeFilterCount}
          resultCount={filteredEntries.length}
          resultUnit="条词条"
          onReset={handleResetAllFilters}
        >
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">知识分类</span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => updateFilterParams({ cat: 'all' })}
                  className={`min-h-9 cursor-pointer rounded-full border px-3 text-xs font-semibold ${
                    categoryFilter === 'all'
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                  }`}
                >
                  全部
                </button>
                {WIKI_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => updateFilterParams({ cat: cat.id })}
                    className={`min-h-9 cursor-pointer rounded-full border px-3 text-xs font-semibold ${
                      categoryFilter === cat.id
                        ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                    }`}
                  >
                    {cat.shortLabel}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">阅读难度</span>
              <div className="flex flex-wrap gap-1.5">
                {DIFFICULTY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => updateFilterParams({ diff: opt.value })}
                    className={`min-h-9 cursor-pointer rounded-full border px-3 text-xs font-semibold ${
                      difficultyFilter === opt.value
                        ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">精选筛选</span>
              <button
                type="button"
                aria-pressed={featuredOnly}
                onClick={() => setFeaturedOnly((prev) => !prev)}
                className={`inline-flex min-h-10 cursor-pointer items-center justify-between rounded-2xl border px-3.5 text-xs font-semibold ${
                  featuredOnly
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent-soft)] text-[var(--dex-accent-text)]'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="size-3.5" />
                  仅看必看精选词条
                </span>
                <span>{featuredOnly ? '已开启' : '未开启'}</span>
              </button>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">包含可视化模块</span>
              <div className="flex flex-wrap gap-1.5">
                {BLOCK_KIND_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setBlockKindFilter(opt.value)}
                    className={`min-h-9 cursor-pointer rounded-full border px-3 text-xs font-semibold ${
                      blockKindFilter === opt.value
                        ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </AndroidFilterSheet>
      </div>
    )
  }

  // ==================== 桌面 / Web 响应式分支（!isAndroidApp()） ====================
  return (
    <div className="flex flex-col gap-5 pb-8">
      {/* 轻顶栏：仅返回按钮用 GlassButton，右侧工具用轻量胶囊 */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3.5 sm:px-5 sm:py-4">
        <div className="flex min-w-0 items-center gap-3">
          <GlassButton asChild size="md" icon={<ArrowLeft />} iconPosition="start">
            <Link to="/">返回图鉴</Link>
          </GlassButton>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleBackToOverview}
                className="inline-flex cursor-pointer items-center gap-1.5 text-lg font-bold tracking-tight text-[var(--dex-text)] hover:text-[var(--dex-accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] sm:text-xl"
              >
                <BookOpenText className="size-5 shrink-0 text-[var(--dex-accent-text)]" />
                <span>知识百科</span>
              </button>
              <span className="lg-num rounded-full border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--dex-accent-text)]">
                {indexData?.totalCount ?? 44} 条精选机制
              </span>
            </div>
            <p className="mt-0.5 hidden text-xs text-[var(--dex-text-muted)] sm:block">
              九世代现行规则速查 · 一句话结论、可视化阶梯与图鉴实体联动
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Link
            to="/battle"
            className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 text-xs font-medium text-[var(--dex-text)] transition-colors hover:border-[var(--dex-accent)] hover:text-[var(--dex-accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
          >
            <Swords className="size-3.5" />
            <span>对战工坊</span>
          </Link>
          <Link
            to="/breeding"
            className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 text-xs font-medium text-[var(--dex-text)] transition-colors hover:border-[var(--dex-accent)] hover:text-[var(--dex-accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
          >
            <Egg className="size-3.5" />
            <span>培育工坊</span>
          </Link>
          <button
            type="button"
            onClick={() => openNatureMatrix()}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 text-xs font-medium text-[var(--dex-text)] transition-colors hover:border-[var(--dex-accent)] hover:text-[var(--dex-accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
          >
            <Compass className="size-3.5" />
            <span>性格矩阵</span>
          </button>
        </div>
      </header>

      {loading || error ? (
        renderLoadingOrError()
      ) : (
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
          {/* 左侧 288px 吸顶目录栏（窄屏 Web 选中词条时自动收起，留出宽敞阅读区） */}
          <aside
            aria-label="知识百科目录与筛选"
            className={`w-full flex-col gap-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3 lg:sticky lg:top-20 lg:flex lg:max-h-[calc(100vh-6rem)] lg:w-[288px] lg:shrink-0 xl:w-[304px] ${
              activeSlug ? 'hidden' : 'flex'
            }`}
          >
            {/* 即时搜索框 */}
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-[var(--dex-text-muted)]" />
              <input
                type="search"
                value={queryInput}
                onChange={(e) => {
                  const val = e.target.value
                  setQueryInput(val)
                  updateFilterParams({ q: val })
                }}
                placeholder="搜机制名 / 英文 / 拼音 / 别名"
                aria-label="搜索知识百科词条"
                className="h-9 w-full rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 pr-8 pl-8.5 text-xs text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)]/75 focus-visible:border-[var(--dex-accent)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#3291FF]"
              />
              {queryInput && (
                <button
                  type="button"
                  onClick={() => {
                    setQueryInput('')
                    updateFilterParams({ q: '' })
                  }}
                  aria-label="清空搜索"
                  className="absolute top-1/2 right-2 inline-flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] hover:bg-[var(--dex-border)]/50 hover:text-[var(--dex-text)]"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>

            {/* 6 颗分类过滤微胶囊 */}
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                aria-pressed={categoryFilter === 'all'}
                onClick={() => updateFilterParams({ cat: 'all' })}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  categoryFilter === 'all'
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                <span>全部</span>
                <span className="lg-num opacity-80">{indexData?.totalCount ?? 0}</span>
              </button>
              {WIKI_CATEGORIES.map((cat) => {
                const active = categoryFilter === cat.id
                return (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateFilterParams({ cat: cat.id })}
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                    }`}
                  >
                    <span>{cat.shortLabel}</span>
                    <span className="lg-num opacity-80">
                      {indexData?.categoryCounts[cat.id] ?? 0}
                    </span>
                  </button>
                )
              })}
            </div>

            {/* 难度小切换 */}
            <div className="flex items-center gap-1 rounded-xl border border-[var(--dex-border)]/70 bg-[var(--dex-panel-subtle)]/55 p-0.5">
              {DIFFICULTY_OPTIONS.map((opt) => {
                const active = difficultyFilter === opt.value
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateFilterParams({ diff: opt.value })}
                    className={`flex-1 cursor-pointer rounded-lg py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[var(--dex-panel-bg)] font-semibold text-[var(--dex-accent-text)] shadow-xs'
                        : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>

            {/* 词条计数与重置 */}
            <div className="flex items-center justify-between px-1 text-[11px] text-[var(--dex-text-muted)]">
              <span className="lg-num">匹配 {filteredEntries.length} 条</span>
              {(activeFilterCount > 0 || queryInput) && (
                <button
                  type="button"
                  onClick={handleResetAllFilters}
                  className="cursor-pointer font-medium text-[var(--dex-accent-text)] hover:underline"
                >
                  重置
                </button>
              )}
            </div>

            {/* 可滚动词条列表 */}
            {filteredEntries.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--dex-border)] p-4 text-center text-xs text-[var(--dex-text-muted)]">
                没有匹配词条
              </div>
            ) : (
              <div
                role="listbox"
                aria-label="知识百科词条目录"
                onKeyDown={handleListboxKeyDown}
                className="dex-scroll flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-0.5"
              >
                {filteredEntries.map((entry) => {
                  const selected = entry.id === activeSlug
                  return (
                    <button
                      key={entry.id}
                      ref={(el) => {
                        listOptionRefs.current[entry.id] = el
                      }}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => handleSelectSlug(entry.id)}
                      style={{ contentVisibility: 'auto', containIntrinsicSize: '0 58px' }}
                      className={`group flex cursor-pointer flex-col gap-0.5 rounded-xl border px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-[#3291FF] ${
                        selected
                          ? 'border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)]'
                          : 'border-transparent hover:border-[var(--dex-border)] hover:bg-[var(--dex-panel-subtle)]/65'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={`truncate text-xs font-semibold sm:text-[13px] ${
                            selected
                              ? 'text-[var(--dex-accent-text)]'
                              : 'text-[var(--dex-text)]'
                          }`}
                        >
                          {entry.title}
                        </span>
                        {entry.featured && (
                          <Sparkles className="size-3 shrink-0 text-[var(--dex-accent-text)] opacity-80" />
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-[10.5px] text-[var(--dex-text-muted)]">
                        <span>{getWikiCategoryMeta(entry.category).shortLabel}</span>
                        <span aria-hidden>·</span>
                        <span>{entry.difficulty}</span>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </aside>

          {/* 右侧阅读舞台 */}
          <section
            ref={desktopReadingRef}
            aria-label="知识百科阅读区"
            className={`min-w-0 flex-1 ${activeSlug ? 'block' : 'hidden lg:block'}`}
          >
            <div className="w-full">
              {!activeSlug ? (
                /* 总览导览态 */
                <div className="flex flex-col gap-6">
                  <section className="rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-5 sm:p-6">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[var(--dex-accent-text)]">
                      <BookOpen className="size-4" />
                      <span>快速上手指南</span>
                    </div>
                    <h2 className="mt-1.5 text-xl font-bold tracking-tight text-[var(--dex-text)] sm:text-2xl">
                      先看核心结论，再查公式、阶梯与实战
                    </h2>
                    <p className="mt-1.5 max-w-[78ch] text-xs leading-relaxed text-[var(--dex-text-muted)] sm:text-sm">
                      每篇机制词条都基于第九世代（朱／紫）现行规则整理，配有 10 秒速通摘要、关键数值标牌、结构化图表与常见误区纠偏，点击下方任意卡片或左侧目录即可开始阅读。
                    </p>
                  </section>

                  {/* 必看精选速通卡网格 */}
                  {featuredEntries.length > 0 && (
                    <section aria-label="必看精选速通" className="flex flex-col gap-3">
                      <div className="flex items-center justify-between">
                        <h3 className="flex items-center gap-1.5 text-sm font-bold text-[var(--dex-text)] sm:text-base">
                          <Sparkles className="size-4 text-[var(--dex-accent-text)]" />
                          必看精选速通
                        </h3>
                        <span className="lg-num text-xs text-[var(--dex-text-muted)]">
                          {featuredEntries.length} 篇
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {featuredEntries.map((entry) => (
                          <button
                            key={entry.id}
                            type="button"
                            onClick={() => handleSelectSlug(entry.id)}
                            className="group flex cursor-pointer flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4 text-left transition-colors hover:border-[var(--dex-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <WikiCategoryBadge category={entry.category} />
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${DIFFICULTY_BADGE_CLASS[entry.difficulty]}`}
                                >
                                  {entry.difficulty}
                                </span>
                              </div>
                              <ArrowRight className="size-3.5 text-[var(--dex-text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--dex-accent-text)] motion-reduce:transition-none" />
                            </div>
                            <h4 className="text-[15px] font-bold text-[var(--dex-text)] group-hover:text-[var(--dex-accent-text)]">
                              {entry.title}
                            </h4>
                            <p className="lg-num line-clamp-2 text-xs leading-relaxed text-[var(--dex-text-muted)]">
                              {entry.tldr}
                            </p>
                            {entry.keyMetrics[0] && (
                              <div className="mt-auto pt-1">
                                <span className="lg-num inline-flex items-center gap-1.5 rounded-lg border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--dex-text)]">
                                  <span className="font-sans font-normal text-[var(--dex-text-muted)]">
                                    {entry.keyMetrics[0].label}
                                  </span>
                                  <span>{entry.keyMetrics[0].value}</span>
                                </span>
                              </div>
                            )}
                          </button>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* 5 大分类快捷卡 */}
                  <section aria-label="五大知识分类" className="flex flex-col gap-3">
                    <h3 className="text-sm font-bold text-[var(--dex-text)] sm:text-base">
                      按机制领域浏览
                    </h3>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                      {WIKI_CATEGORIES.map((cat) => {
                        const count = indexData?.categoryCounts[cat.id] ?? cat.expectedCount
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => {
                              const nextParams = new URLSearchParams(searchParams)
                              nextParams.set('cat', cat.id)
                              const first = allEntries.find((item) => item.category === cat.id)
                              if (first) {
                                navigate(
                                  `/wiki/${encodeURIComponent(first.id)}?${nextParams.toString()}`,
                                )
                              } else {
                                setSearchParams(nextParams, { replace: true })
                              }
                            }}
                            className="group flex cursor-pointer flex-col gap-1.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4 text-left transition-colors hover:border-[var(--dex-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <WikiCategoryBadge category={cat.id} />
                              <span className="lg-num font-mono text-xs font-semibold text-[var(--dex-text-muted)]">
                                {count} 篇
                              </span>
                            </div>
                            <h4 className="mt-1 text-sm font-bold text-[var(--dex-text)] group-hover:text-[var(--dex-accent-text)]">
                              {cat.title}
                            </h4>
                            <p className="text-xs leading-relaxed text-[var(--dex-text-muted)]">
                              {cat.subtitle}
                            </p>
                          </button>
                        )
                      })}
                    </div>
                  </section>
                </div>
              ) : (
                /* 词条完整阅读态 */
                <div className="flex flex-col gap-4">
                  {/* 窄屏 Web（< lg）返回词条目录按钮 */}
                  <div className="flex items-center justify-between gap-2 lg:hidden">
                    <button
                      type="button"
                      onClick={handleBackToOverview}
                      className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3.5 text-xs font-semibold text-[var(--dex-text)] hover:border-[var(--dex-accent)] hover:text-[var(--dex-accent-text)]"
                    >
                      <ArrowLeft className="size-3.5" />
                      <span>返回词条目录</span>
                    </button>
                  </div>

                  {activeArticle ? (
                    <div className="rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4 sm:p-6">
                      <WikiArticleContent
                        article={activeArticle}
                        mode="page"
                        onSelectWikiSlug={handleSelectSlug}
                      />
                      {renderSiblingNav(false)}
                    </div>
                  ) : (
                    renderMissingSlugState()
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  )
}

export default WikiPage
