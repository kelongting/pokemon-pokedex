import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, Search, X } from 'lucide-react'
import type { GlassSearchItem, GlassSearchLayer } from '@/components/liquid-glass/glass-search'
import { useBackHandler } from '@/lib/backHandler'
import { loadLocationsIndex } from '@/lib/locationsLoader'
import { loadWikiIndex } from '@/lib/wikiLoader'

export interface AndroidGlobalSearchOverlayProps {
  open: boolean
  onClose: () => void
  layers: GlassSearchLayer[]
  activeLayer: string | null
  onLayerChange: (layer: string | null) => void
  onAction: (item: GlassSearchItem, layer: GlassSearchLayer) => unknown
  onWarmup?: () => void
}

const LAYER_ORDER: readonly string[] = [
  'pokemon',
  'move',
  'ability',
  'item',
  'location',
  'wiki',
  'type',
  'command',
]

const LAYER_LABELS: Readonly<Record<string, string>> = {
  pokemon: '宝可梦',
  move: '招式',
  ability: '特性',
  item: '道具·TM',
  location: '地区地图 · 地点',
  wiki: '知识百科',
  type: '属性',
  command: '功能直达',
}

const LAYER_HINTS: Readonly<Record<string, string>> = {
  pokemon: '名称 / 拼音 / 编号 / 形态',
  move: '中文名 / 别名 / 英文',
  ability: '中文名 / 拼音 / 效果',
  item: '道具名 / TM149 / TR00',
  location: '城镇 / 道路 / 拼音首字母',
  wiki: '梦特 / 优先度 / STAB / 努力值',
  type: '18 种属性快速筛选',
  command: '工坊 / 百科 / 工具直达',
}

const EXAMPLE_QUERIES: readonly { query: string; label: string }[] = [
  { query: '皮卡丘', label: '皮卡丘' },
  { query: '十万伏特', label: '十万伏特' },
  { query: '威吓', label: '威吓' },
  { query: '剩饭', label: '剩饭' },
  { query: 'TM149', label: 'TM149' },
  { query: '优先度', label: '优先度' },
  { query: '对战', label: '对战' },
]

export function AndroidGlobalSearchOverlay({
  open,
  onClose,
  layers,
  activeLayer,
  onLayerChange,
  onAction,
  onWarmup,
}: AndroidGlobalSearchOverlayProps) {
  const [query, setQuery] = useState('')
  const [resultsByLayer, setResultsByLayer] = useState<Record<string, GlassSearchItem[]>>({})
  const [searching, setSearching] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const reqIdRef = useRef(0)
  const layersRef = useRef(layers)
  layersRef.current = layers

  const onWarmupRef = useRef(onWarmup)
  onWarmupRef.current = onWarmup

  useBackHandler(
    open,
    () => {
      onClose()
      return true
    },
    { priority: 14, id: 'android-global-search' },
  )

  const orderedLayers = useMemo(() => {
    const rank = new Map<string, number>(LAYER_ORDER.map((id, idx) => [id, idx]))
    return [...layers].sort((a, b) => (rank.get(a.value) ?? 99) - (rank.get(b.value) ?? 99))
  }, [layers])

  // 打开时锁背景滚动、预热词库并立即聚焦输入框拉起软键盘；关闭时清理输入态
  useEffect(() => {
    if (!open || typeof document === 'undefined') return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    onWarmupRef.current?.()
    // 严格按需懒加载地点与知识百科索引（单例缓存，失败静默降级不阻塞搜索）
    void loadLocationsIndex().catch(() => {})
    void loadWikiIndex().catch(() => {})
    const raf = window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true })
    })
    return () => {
      window.cancelAnimationFrame(raf)
      document.body.style.overflow = prevOverflow
    }
  }, [open])

  useEffect(() => {
    if (open) return
    setQuery('')
    setResultsByLayer({})
    setSearching(false)
  }, [open])

  // 并行 8 层离线词库检索（带 AbortController 与递增请求序号防异步竞态）
  useEffect(() => {
    if (!open) return
    const trimmed = query.trim()

    if (!trimmed && activeLayer === null) {
      reqIdRef.current += 1
      setResultsByLayer({})
      setSearching(false)
      return
    }

    if (trimmed || activeLayer === 'location') {
      void loadLocationsIndex().catch(() => {})
    }
    if (trimmed || activeLayer === 'wiki') {
      void loadWikiIndex().catch(() => {})
    }

    const reqId = ++reqIdRef.current
    const abort = new AbortController()
    const targets = activeLayer
      ? layersRef.current.filter((l) => l.value === activeLayer)
      : layersRef.current

    if (targets.length === 0) {
      setResultsByLayer({})
      setSearching(false)
      return
    }

    setSearching(true)
    const nextMap: Record<string, GlassSearchItem[]> = {}

    Promise.all(
      targets.map(async (layer) => {
        try {
          if (layer.search) {
            const items = await layer.search(trimmed, abort.signal)
            if (!abort.signal.aborted && reqId === reqIdRef.current) {
              nextMap[layer.value] = items
            }
          } else {
            nextMap[layer.value] = layer.items ?? []
          }
        } catch {
          if (!abort.signal.aborted && reqId === reqIdRef.current) {
            nextMap[layer.value] = []
          }
        }
      }),
    ).finally(() => {
      if (abort.signal.aborted || reqId !== reqIdRef.current) return
      setResultsByLayer(nextMap)
      setSearching(false)
    })

    return () => {
      abort.abort()
    }
  }, [open, query, activeLayer, layers])

  if (!open || typeof document === 'undefined') return null

  const trimmed = query.trim()
  const activeLayerObj = activeLayer ? orderedLayers.find((l) => l.value === activeLayer) ?? null : null
  const activeItems = activeLayer ? resultsByLayer[activeLayer] ?? [] : []
  const totalMatches = orderedLayers.reduce(
    (sum, layer) => sum + (resultsByLayer[layer.value]?.length ?? 0),
    0,
  )
  const targetsCountLabel = `${orderedLayers.length} 大`

  const handleSelectItem = (item: GlassSearchItem, layer: GlassSearchLayer) => {
    void onAction(item, layer)
    onClose()
  }

  const handlePickCategory = (layerValue: string | null) => {
    onLayerChange(layerValue)
    window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true })
    })
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="全局搜索"
      className="fixed inset-0 z-[70] flex flex-col bg-[var(--dex-screen-bg)] text-[var(--dex-text)]"
      style={{
        paddingTop: 'var(--safe-area-top, 0px)',
        paddingBottom: 'calc(var(--safe-area-bottom, 0px) + var(--keyboard-inset, 0px))',
      }}
    >
      {/* 顶部搜索输入栏 */}
      <div className="shrink-0 border-b border-[var(--dex-border)] bg-[var(--dex-panel-bg)]">
        <div className="flex h-13 items-center gap-1.5 px-2">
          <button
            type="button"
            onClick={onClose}
            aria-label="返回"
            className="inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text)] active:bg-black/8 dark:active:bg-white/10"
          >
            <ArrowLeft className="size-5" />
          </button>

          <div className="relative flex min-w-0 flex-1 items-center">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-3 size-4 text-[var(--dex-text-muted)]"
            />
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜精灵 / 招式 / 特性 / 道具 / TM / 地点 / 百科 / 功能"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="search"
              aria-label="全局搜索宝可梦、招式、特性、属性、道具、招式机、地点、知识百科或功能入口"
              className="h-10 w-full min-w-0 rounded-full border border-[var(--dex-border)] bg-[var(--dex-screen-bg)] pr-9 pl-9 text-sm text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)] focus:border-[var(--dex-accent)]"
            />
            {query && (
              <button
                type="button"
                aria-label="清空搜索词"
                onClick={() => {
                  setQuery('')
                  inputRef.current?.focus({ preventScroll: true })
                }}
                className="absolute right-1 inline-flex size-8 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] active:bg-black/8 dark:active:bg-white/10"
              >
                <X className="size-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center rounded-full px-2.5 text-sm font-semibold whitespace-nowrap text-[var(--dex-text-muted)] active:text-[var(--dex-text)]"
          >
            取消
          </button>
        </div>

        {/* 常驻 9 枚中文分类横滑胶囊条 */}
        <div
          role="tablist"
          aria-label="搜索分类"
          className="android-no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto px-3 pb-2.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeLayer === null}
            onClick={() => handlePickCategory(null)}
            className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-semibold whitespace-nowrap transition-colors ${
              activeLayer === null
                ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                : 'border-[var(--dex-border)] bg-[var(--dex-screen-bg)] text-[var(--dex-text-muted)]'
            }`}
          >
            <span>全部</span>
            {trimmed && activeLayer === null && totalMatches > 0 && (
              <span className="lg-num text-[11px] opacity-85">{totalMatches}</span>
            )}
          </button>

          {orderedLayers.map((layer) => {
            const isSelected = activeLayer === layer.value
            const count = trimmed ? resultsByLayer[layer.value]?.length ?? 0 : 0
            return (
              <button
                key={layer.value}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => handlePickCategory(isSelected ? null : layer.value)}
                className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-semibold whitespace-nowrap transition-colors ${
                  isSelected
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                    : 'border-[var(--dex-border)] bg-[var(--dex-screen-bg)] text-[var(--dex-text-muted)]'
                }`}
              >
                <span>{LAYER_LABELS[layer.value] ?? layer.label}</span>
                {trimmed && count > 0 && (
                  <span className="lg-num text-[11px] opacity-85">{count}</span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* 结果 / 空态滚动主体 */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3">
        {/* 场景 A：空关键词 + 全部视图 → 示例热词与词库直达卡 */}
        {!trimmed && activeLayer === null && (
          <div className="flex flex-col gap-4">
            <section className="flex flex-col gap-2">
              <h2 className="px-0.5 text-xs font-bold text-[var(--dex-text-muted)]">试试这样搜</h2>
              <div className="flex flex-wrap gap-2">
                {EXAMPLE_QUERIES.map((ex) => (
                  <button
                    key={ex.query}
                    type="button"
                    onClick={() => {
                      setQuery(ex.query)
                      inputRef.current?.focus({ preventScroll: true })
                    }}
                    className="inline-flex h-8 cursor-pointer items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 text-xs font-semibold text-[var(--dex-text)] active:scale-95"
                  >
                    {ex.label}
                  </button>
                ))}
              </div>
            </section>

            <section className="flex flex-col gap-2">
              <h2 className="px-0.5 text-xs font-bold text-[var(--dex-text-muted)]">按分类浏览</h2>
              <div className="grid grid-cols-2 gap-2">
                {orderedLayers.map((layer) => (
                  <button
                    key={layer.value}
                    type="button"
                    onClick={() => handlePickCategory(layer.value)}
                    className="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3 text-left transition active:scale-[0.98]"
                  >
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--dex-accent)]/12 text-[var(--dex-accent)]">
                      {layer.icon}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold text-[var(--dex-text)]">
                        {LAYER_LABELS[layer.value] ?? layer.label}
                      </div>
                      <div className="truncate text-[11px] text-[var(--dex-text-muted)]">
                        {LAYER_HINTS[layer.value] ?? layer.label}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* 场景 B：单分类视图 */}
        {activeLayerObj && (trimmed || activeLayer !== null) && (
          <div className="flex flex-col gap-2">
            {searching && activeItems.length === 0 ? (
              <p className="py-10 text-center text-xs text-[var(--dex-text-muted)]">正在检索…</p>
            ) : activeItems.length > 0 ? (
              <div className="flex flex-col overflow-hidden rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]">
                {activeItems.map((item, idx) => (
                  <button
                    key={`${activeLayerObj.value}:${item.value}:${idx}`}
                    type="button"
                    onClick={() => handleSelectItem(item, activeLayerObj)}
                    className="flex min-h-13 w-full cursor-pointer items-center gap-3 border-b border-[var(--dex-border)]/70 px-3 py-2 text-left last:border-b-0 active:bg-black/5 dark:active:bg-white/8"
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-[var(--dex-screen-bg)] text-[var(--dex-text-muted)] [&_svg]:size-4">
                      {item.icon ?? activeLayerObj.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-[var(--dex-text)]">
                        {item.label}
                      </span>
                      {item.description && (
                        <span className="block truncate text-xs text-[var(--dex-text-muted)]">
                          {item.description}
                        </span>
                      )}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2 py-12 text-center">
                <p className="text-sm text-[var(--dex-text-muted)]">
                  {!trimmed && activeLayerObj.value === 'pokemon'
                    ? '请输入宝可梦名称、拼音、编号或形态'
                    : `没有找到匹配的${LAYER_LABELS[activeLayerObj.value] ?? activeLayerObj.label}`}
                </p>
                {trimmed && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('')
                      inputRef.current?.focus({ preventScroll: true })
                    }}
                    className="inline-flex h-8 cursor-pointer items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 text-xs font-semibold text-[var(--dex-text)]"
                  >
                    清空关键词
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* 场景 C：有关键词 + 全部视图 → 各离线词库分组直出 */}
        {trimmed && activeLayer === null && (
          <div className="flex flex-col gap-3">
            {searching && totalMatches === 0 && (
              <p className="py-10 text-center text-xs text-[var(--dex-text-muted)]">
                正在检索全部 {targetsCountLabel} 离线词库…
              </p>
            )}

            {orderedLayers.map((layer) => {
              const items = resultsByLayer[layer.value] ?? []
              if (items.length === 0) return null
              return (
                <section
                  key={layer.value}
                  className="overflow-hidden rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-[var(--dex-border)]/75 bg-[var(--dex-panel-subtle)]/55 px-3 py-1.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--dex-text)]">
                      <span className="text-[var(--dex-accent)] [&_svg]:size-3.5">{layer.icon}</span>
                      <span>{LAYER_LABELS[layer.value] ?? layer.label}</span>
                      <span className="lg-num text-[11px] font-medium text-[var(--dex-text-muted)]">
                        {items.length}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => handlePickCategory(layer.value)}
                      className="cursor-pointer text-[11px] font-semibold text-[var(--dex-accent)]"
                    >
                      仅看此类 →
                    </button>
                  </div>

                  <div className="flex flex-col">
                    {items.map((item, idx) => (
                      <button
                        key={`${layer.value}:${item.value}:${idx}`}
                        type="button"
                        onClick={() => handleSelectItem(item, layer)}
                        className="flex min-h-12 w-full cursor-pointer items-center gap-3 border-b border-[var(--dex-border)]/60 px-3 py-2 text-left last:border-b-0 active:bg-black/5 dark:active:bg-white/8"
                      >
                        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-[var(--dex-screen-bg)] text-[var(--dex-text-muted)] [&_svg]:size-4">
                          {item.icon ?? layer.icon}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-[var(--dex-text)]">
                            {item.label}
                          </span>
                          {item.description && (
                            <span className="block truncate text-xs text-[var(--dex-text-muted)]">
                              {item.description}
                            </span>
                          )}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )
            })}

            {!searching && totalMatches === 0 && (
              <div className="flex flex-col items-center gap-2 py-12 text-center">
                <p className="text-sm text-[var(--dex-text-muted)]">
                  没有找到匹配的宝可梦、招式、特性、道具、地点、百科或功能入口
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setQuery('')
                    inputRef.current?.focus({ preventScroll: true })
                  }}
                  className="inline-flex h-8 cursor-pointer items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 text-xs font-semibold text-[var(--dex-text)]"
                >
                  清空关键词
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

export default AndroidGlobalSearchOverlay
