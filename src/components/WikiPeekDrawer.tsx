import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, BookOpenText, RefreshCw, X } from 'lucide-react'
import { WikiArticleContent } from '@/components/wiki/WikiArticleContent'
import { useBackHandler } from '@/lib/backHandler'
import {
  clearEncyclopediaHistory,
  ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT,
  getEncyclopediaHistorySnapshot,
  goBackEncyclopedia,
  notifyEncyclopediaOpen,
  OPEN_WIKI_DIALOG_EVENT,
  pushEncyclopediaHistory,
  subscribeEncyclopediaHistory,
  type EncyclopediaHistoryItem,
  type OpenWikiBridgeOptions,
  type OpenWikiEventDetail,
} from '@/lib/encyclopediaBridge'
import { isAndroidApp } from '@/lib/platform'
import { getWikiArticleBySlug } from '@/lib/wikiLoader'
import type { WikiArticle } from '@/types/wiki'

export interface WikiDialogContextValue {
  openWiki: (slug: string, options?: OpenWikiBridgeOptions) => void
  closeWiki: () => void
}

const WikiDialogContext = createContext<WikiDialogContextValue>({
  openWiki: () => {},
  closeWiki: () => {},
})

export function useWikiDialog(): WikiDialogContextValue {
  return useContext(WikiDialogContext)
}

export interface WikiPeekDrawerProps {
  open: boolean
  slug: string | null
  onOpenChange: (open: boolean) => void
}

const EMPTY_HISTORY: EncyclopediaHistoryItem[] = []

/**
 * 知识百科词条速览抽屉（桌面端右侧滑出 640px，安卓端底部圆角抽屉）。
 * 性能铁律：100% 原生轻 DOM + --dex-* 皮肤语义 Token，零 backdrop-blur 堆砌，零 WebGL 玻璃嵌套。
 */
export function WikiPeekDrawer({ open, slug, onOpenChange }: WikiPeekDrawerProps) {
  const navigate = useNavigate()
  const isAndroid = isAndroidApp()
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const history = useSyncExternalStore(
    subscribeEncyclopediaHistory,
    getEncyclopediaHistorySnapshot,
    () => EMPTY_HISTORY,
  )
  const prevHistory = history.length > 0 ? history[history.length - 1] : null

  const [article, setArticle] = useState<WikiArticle | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [retryNonce, setRetryNonce] = useState(0)

  const closeDrawer = useCallback(() => {
    onOpenChange(false)
  }, [onOpenChange])

  // 注册全局返回栈（priority: 10）
  useBackHandler(
    open,
    () => {
      closeDrawer()
      return true
    },
    { priority: 10, id: 'wiki-peek-drawer' },
  )

  // Esc 关闭、背景锁滚、跨百科弹窗互斥
  useEffect(() => {
    if (!open) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeDrawer()
      }
    }
    const onActiveChanged = (event: Event) => {
      const custom = event as CustomEvent<{ kind?: string }>
      if (custom.detail?.kind && custom.detail.kind !== 'wiki') {
        closeDrawer()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener(ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT, onActiveChanged)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener(ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT, onActiveChanged)
    }
  }, [open, closeDrawer])

  // 按 slug 异步拉取词条详情
  useEffect(() => {
    if (!open || !slug) return
    let cancelled = false
    setLoading(true)
    setError(null)
    scrollContainerRef.current?.scrollTo({ top: 0 })

    getWikiArticleBySlug(slug)
      .then((found) => {
        if (cancelled) return
        if (!found) {
          setArticle(null)
          setError(`未在本地知识百科中找到词条「${slug}」。`)
        } else {
          setArticle(found)
        }
        setLoading(false)
      })
      .catch((err) => {
        if (cancelled) return
        setArticle(null)
        setError(err instanceof Error ? err.message : '加载知识百科词条失败。')
        setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [open, slug, retryNonce])

  const handleOpenFullPage = () => {
    const targetSlug = article?.id ?? slug
    if (!targetSlug) return
    closeDrawer()
    navigate(`/wiki/${encodeURIComponent(targetSlug)}`)
  }

  if (!open || typeof document === 'undefined') {
    return null
  }

  const displayTitle = article?.title ?? '知识百科速览'

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${displayTitle} 词条速览抽屉`}
      className="fixed inset-0 z-[105] flex justify-end bg-black/50"
      onClick={closeDrawer}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={
          isAndroid
            ? 'dex-android-sheet-panel mt-auto flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] shadow-2xl'
            : 'flex h-full w-[min(640px,94vw)] flex-col overflow-hidden border-l border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] shadow-2xl'
        }
      >
        {/* 安卓底部抽屉拖拽指示条 */}
        {isAndroid && (
          <div className="flex shrink-0 justify-center pt-2 pb-1">
            <span className="h-1 w-10 rounded-full bg-[var(--dex-border)]" />
          </div>
        )}

        {/* 顶栏：返回历史胶囊 + 标题 + 关闭按钮 */}
        <header className="flex shrink-0 flex-col gap-2 border-b border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-4 py-3">
          {prevHistory && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => goBackEncyclopedia()}
                className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--dex-text)] transition-colors hover:border-[var(--dex-accent)] hover:text-[var(--dex-accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
              >
                <ArrowLeft className="size-3.5" />
                <span>返回：{prevHistory.name}</span>
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <BookOpenText className="size-4.5 shrink-0 text-[var(--dex-accent-text)]" />
              <span className="truncate text-sm font-bold text-[var(--dex-text)] sm:text-base">
                {loading ? '正在载入词条…' : displayTitle}
              </span>
            </div>
            <button
              type="button"
              onClick={closeDrawer}
              aria-label="关闭知识百科速览"
              className="inline-flex min-h-10 min-w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] transition-colors hover:border-[var(--dex-accent)] hover:text-[var(--dex-accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
            >
              <X className="size-4.5" />
            </button>
          </div>
        </header>

        {/* 主体滚动阅读区 */}
        <div
          ref={scrollContainerRef}
          className="dex-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5"
        >
          {loading ? (
            <div className="flex flex-col gap-3" aria-label="正在加载词条内容">
              <div className="h-6 w-2/3 animate-pulse rounded-lg bg-[var(--dex-panel-subtle)]" />
              <div className="h-28 animate-pulse rounded-2xl bg-[var(--dex-panel-subtle)]" />
              <div className="h-16 animate-pulse rounded-xl bg-[var(--dex-panel-subtle)]" />
              <div className="h-36 animate-pulse rounded-2xl bg-[var(--dex-panel-subtle)]" />
            </div>
          ) : error ? (
            <div className="flex flex-col items-start gap-3 rounded-2xl border border-rose-300/80 bg-rose-50/80 p-4 text-sm text-rose-900 dark:border-rose-500/35 dark:bg-rose-950/35 dark:text-rose-100">
              <p className="leading-relaxed">{error}</p>
              <button
                type="button"
                onClick={() => setRetryNonce((n) => n + 1)}
                className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-rose-300 bg-[var(--dex-panel-bg)] px-3.5 text-xs font-semibold text-rose-800 hover:bg-rose-50 dark:border-rose-500/40 dark:text-rose-200 dark:hover:bg-rose-500/15"
              >
                <RefreshCw className="size-3.5" />
                重试加载
              </button>
            </div>
          ) : article ? (
            <WikiArticleContent
              article={article}
              mode="drawer"
              onNavigateRoute={closeDrawer}
            />
          ) : null}
        </div>

        {/* 吸底主按钮 */}
        <footer
          className={`shrink-0 border-t border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-4 py-3 ${
            isAndroid ? 'pb-[calc(0.75rem+var(--safe-area-bottom,0px))]' : ''
          }`}
        >
          <button
            type="button"
            disabled={!slug}
            onClick={handleOpenFullPage}
            className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--dex-accent)] px-4 text-sm font-bold text-[var(--dex-accent-contrast)] transition-opacity hover:opacity-92 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] disabled:opacity-50"
          >
            <span>在知识百科中完整阅读</span>
            <ArrowRight className="size-4" />
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}

export function WikiDialogProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [slug, setSlug] = useState<string | null>(null)

  const openWikiInternal = useCallback(
    (
      nextSlug: string,
      opts?: { fromHistory?: boolean; preserveHistory?: boolean },
    ) => {
      const clean = (nextSlug ?? '').trim()
      if (!clean) return
      if (!opts?.fromHistory && !opts?.preserveHistory) {
        clearEncyclopediaHistory()
      }
      notifyEncyclopediaOpen('wiki')
      setSlug(clean)
      setOpen(true)
    },
    [],
  )

  const openWiki = useCallback(
    (nextSlug: string, options: OpenWikiBridgeOptions = {}) => {
      if (options.clearHistory) {
        clearEncyclopediaHistory()
      }
      if (options.pushFrom) {
        pushEncyclopediaHistory(options.pushFrom)
      }
      openWikiInternal(nextSlug, {
        fromHistory: options.fromHistory,
        preserveHistory: Boolean(options.pushFrom || options.fromHistory),
      })
    },
    [openWikiInternal],
  )

  const closeWiki = useCallback(() => {
    setOpen(false)
  }, [])

  // 监听跨弹窗桥接事件 OPEN_WIKI_DIALOG_EVENT
  useEffect(() => {
    const onOpenWiki = (event: Event) => {
      const detail = (event as CustomEvent<OpenWikiEventDetail>).detail
      if (!detail?.slug) return
      openWikiInternal(detail.slug, {
        fromHistory: detail.fromHistory,
        preserveHistory: detail.preserveHistory,
      })
    }
    window.addEventListener(OPEN_WIKI_DIALOG_EVENT, onOpenWiki)
    return () => {
      window.removeEventListener(OPEN_WIKI_DIALOG_EVENT, onOpenWiki)
    }
  }, [openWikiInternal])

  const contextValue = useMemo<WikiDialogContextValue>(
    () => ({ openWiki, closeWiki }),
    [openWiki, closeWiki],
  )

  return (
    <WikiDialogContext.Provider value={contextValue}>
      {children}
      <WikiPeekDrawer open={open} slug={slug} onOpenChange={setOpen} />
    </WikiDialogContext.Provider>
  )
}
