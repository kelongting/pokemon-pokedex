import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ExternalLink, RefreshCw, Sparkles, Swords, Compass, History } from 'lucide-react'
import { GlassButton } from '@/components/liquid-glass'
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog'
import { MediaImage } from '@/components/MediaImage'
import { WikiTermHint } from '@/components/wiki/WikiTermHint'
import { useTheme } from '@/hooks/useTheme'
import { openExternalUrlSafely } from '@/lib/androidNative'
import { isAndroidApp } from '@/lib/platform'
import { getAbilityDetail } from '@/lib/dataLoader'
import {
  clearEncyclopediaHistory,
  ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT,
  getEncyclopediaHistorySnapshot,
  goBackEncyclopedia,
  notifyEncyclopediaOpen,
  OPEN_ABILITY_DIALOG_EVENT,
  openMoveFromBridge,
  subscribeEncyclopediaHistory,
  type EncyclopediaHistoryItem,
  type OpenAbilityEventDetail,
  type ResumeDialogState,
} from '@/lib/encyclopediaBridge'
import { buildFormDetailUrl, matchTextNormalized } from '@/lib/pokemonSearch'
import { getGenLabel } from '@/lib/typeColors'
import type { AbilityEntry, AbilityHolderRef } from '@/types/pokemon'

interface AbilityDialogContextValue {
  openAbility: (nameZh: string) => void
  closeAbility: () => void
}

const AbilityDialogContext = createContext<AbilityDialogContextValue>({
  openAbility: () => {},
  closeAbility: () => {},
})

export function useAbilityDialog(): AbilityDialogContextValue {
  return useContext(AbilityDialogContext)
}

const INITIAL_HOLDERS_LIMIT = 48
const EMPTY_HISTORY: EncyclopediaHistoryItem[] = []

export function AbilityDialogProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const { isDark, dialogOptics } = useTheme()
  const history = useSyncExternalStore(
    subscribeEncyclopediaHistory,
    getEncyclopediaHistorySnapshot,
    () => EMPTY_HISTORY,
  )
  const prevHistory = history.length > 0 ? history[history.length - 1] : null

  const [open, setOpen] = useState(false)
  const [queryName, setQueryName] = useState('')
  const [entry, setEntry] = useState<AbilityEntry | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showAllHolders, setShowAllHolders] = useState(false)
  const [holderFilter, setHolderFilter] = useState('')

  const loadAbility = useCallback(async (nameZh: string) => {
    setLoading(true)
    setError(null)
    setEntry(null)
    setShowAllHolders(false)
    setHolderFilter('')
    try {
      const data = await getAbilityDetail(nameZh)
      if (!data) {
        setError(`未在本地特性百科中匹配到“${nameZh}”。`)
      } else {
        setEntry(data)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取特性百科数据失败')
    } finally {
      setLoading(false)
    }
  }, [])

  const openAbilityInternal = useCallback(
    (nameZh: string, opts?: { fromHistory?: boolean; preserveHistory?: boolean }) => {
      const clean = nameZh.trim()
      if (!clean) return
      if (!opts?.fromHistory && !opts?.preserveHistory) {
        clearEncyclopediaHistory()
      }
      notifyEncyclopediaOpen('ability')
      setQueryName(clean)
      setOpen(true)
      void loadAbility(clean)
    },
    [loadAbility],
  )

  const openAbility = useCallback(
    (nameZh: string) => {
      openAbilityInternal(nameZh)
    },
    [openAbilityInternal],
  )

  const closeAbility = useCallback(() => {
    setOpen(false)
  }, [])

  useEffect(() => {
    const onOpenEvent = (e: Event) => {
      const custom = e as CustomEvent<OpenAbilityEventDetail>
      const name = custom.detail?.name
      if (typeof name === 'string' && name.trim()) {
        openAbilityInternal(name, {
          fromHistory: custom.detail?.fromHistory,
          preserveHistory: custom.detail?.preserveHistory,
        })
      }
    }
    const onActiveChanged = (e: Event) => {
      const custom = e as CustomEvent<{ kind?: string }>
      if (custom.detail?.kind && custom.detail.kind !== 'ability') {
        setOpen(false)
      }
    }
    window.addEventListener(OPEN_ABILITY_DIALOG_EVENT, onOpenEvent)
    window.addEventListener(ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT, onActiveChanged)
    return () => {
      window.removeEventListener(OPEN_ABILITY_DIALOG_EVENT, onOpenEvent)
      window.removeEventListener(ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT, onActiveChanged)
    }
  }, [openAbilityInternal])

  const filteredHolders = useMemo<AbilityHolderRef[]>(() => {
    const list = entry?.holders ?? []
    const q = holderFilter.trim()
    if (!q) return list
    const qDigits = q.toLowerCase().replace(/^#/, '')
    return list.filter(
      (h) =>
        matchTextNormalized(h.nameZh, q) ||
        matchTextNormalized(h.formName, q) ||
        matchTextNormalized(`${h.nameZh}${h.formName ?? ''}`, q) ||
        matchTextNormalized(`${h.formName ?? ''}${h.nameZh}`, q) ||
        (qDigits.length > 0 && h.paddedId.includes(qDigits)),
    )
  }, [entry, holderFilter])

  const visibleHolders = showAllHolders
    ? filteredHolders
    : filteredHolders.slice(0, INITIAL_HOLDERS_LIMIT)

  const contextValue = useMemo<AbilityDialogContextValue>(
    () => ({ openAbility, closeAbility }),
    [openAbility, closeAbility],
  )

  const displayName = entry?.nameZh ?? queryName

  const handleNavigateHolder = (holder: AbilityHolderRef) => {
    const resumeDialog: ResumeDialogState | undefined = displayName
      ? { kind: 'ability', name: displayName }
      : undefined
    setOpen(false)
    navigate(buildFormDetailUrl(holder.paddedId, holder.formKey), {
      state: resumeDialog ? { resumeDialog } : undefined,
    })
  }

  const handleOpenMove = (moveName: string) => {
    const currentSnapshot: EncyclopediaHistoryItem | undefined = displayName
      ? { kind: 'ability', name: displayName }
      : undefined
    openMoveFromBridge(moveName, { pushFrom: currentSnapshot })
  }

  const handleFilterInHall = () => {
    if (!displayName) return
    navigate(`/?ability=${encodeURIComponent(displayName)}`)
  }

  return (
    <AbilityDialogContext.Provider value={contextValue}>
      {children}

      <GlassDialog open={open} onOpenChange={setOpen}>
        <GlassDialogContent
          tint={isDark ? 0.84 : 0.92}
          optics={dialogOptics}
          className={`w-[min(42rem,calc(100%-2rem))] ${isDark ? 'text-white' : 'text-neutral-900'}`}
        >
          {prevHistory && (
            <div className="-mb-2 flex items-center">
              <button
                type="button"
                onClick={() => goBackEncyclopedia()}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-neutral-300/90 bg-white/80 px-2.5 py-0.5 text-xs font-medium text-neutral-700 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:border-white/15 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15"
              >
                <ArrowLeft className="size-3.5" />
                <span>返回：{prevHistory.name}</span>
              </button>
            </div>
          )}

          <GlassDialogTitle className="flex flex-wrap items-center gap-2 text-neutral-900 dark:text-white">
            <Sparkles className="size-5 shrink-0 text-sky-600 dark:text-sky-400" />
            <span>{displayName || '特性详情'}</span>
            {entry && (
              <span className="lg-num rounded-full border border-neutral-300 bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700 dark:border-white/15 dark:bg-white/10 dark:text-slate-200">
                #{String(entry.id).padStart(3, '0')}
              </span>
            )}
            {entry && entry.generation > 0 && (
              <span className="rounded-full border border-sky-300/80 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-800 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200">
                {getGenLabel(entry.generation)}
              </span>
            )}
          </GlassDialogTitle>

          <GlassDialogDescription className="text-neutral-600 dark:text-slate-300">
            {entry
              ? [entry.nameJa, entry.nameEn].filter(Boolean).join(' · ') || '神奇宝贝百科离线特性档案'
              : '神奇宝贝百科离线特性档案'}
          </GlassDialogDescription>

          <div className="dex-scroll flex min-h-0 max-h-[68vh] flex-col gap-3 overflow-y-auto pr-1">
            {loading ? (
              <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] p-4">
                <div className="h-4 w-2/3 animate-pulse rounded bg-black/10 dark:bg-white/10" />
                <div className="h-3.5 w-full animate-pulse rounded bg-black/5 dark:bg-white/5" />
                <div className="h-3.5 w-5/6 animate-pulse rounded bg-black/5 dark:bg-white/5" />
              </div>
            ) : error ? (
              <div className="flex flex-col items-start gap-3 rounded-2xl border border-neutral-200/90 bg-white/85 p-4 text-sm text-neutral-700 dark:border-white/12 dark:bg-white/[0.06] dark:text-slate-200">
                <p>{error}</p>
                <GlassButton
                  size="md"
                  material="tinted"
                  className="border border-neutral-300 bg-white text-neutral-900 dark:border-white/15 dark:bg-slate-700 dark:text-white"
                  icon={<RefreshCw />}
                  iconPosition="start"
                  onClick={() => void loadAbility(queryName)}
                >
                  重试读取
                </GlassButton>
              </div>
            ) : entry ? (
              <>
                {/* 官方简述 */}
                {entry.shortDesc && (
                  <section className="rounded-2xl border border-sky-200/90 bg-sky-50/90 p-3.5 text-sm leading-relaxed text-sky-950 dark:border-sky-500/30 dark:bg-sky-950/40 dark:text-sky-100">
                    <p className="font-medium">{entry.shortDesc}</p>
                  </section>
                )}

                {/* 对战中详细效果 */}
                {entry.battleEffects?.length > 0 && (
                  <section className="flex flex-col gap-2 rounded-2xl border border-neutral-200/90 bg-white/85 p-3.5 text-sm text-neutral-800 dark:border-white/12 dark:bg-white/[0.06] dark:text-slate-100">
                    <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-neutral-600 dark:text-slate-300">
                      <Swords className="size-3.5 text-red-600 dark:text-red-400" />
                      对战中效果
                    </h3>
                    <div className="flex flex-col gap-1.5 text-[13px] leading-relaxed">
                      {entry.battleEffects.map((para, idx) => (
                        <p key={idx}>{para}</p>
                      ))}
                    </div>
                  </section>
                )}

                {/* 对战外效果 */}
                {entry.overworldEffects?.length > 0 && (
                  <section className="flex flex-col gap-2 rounded-2xl border border-neutral-200/90 bg-white/85 p-3.5 text-sm text-neutral-800 dark:border-white/12 dark:bg-white/[0.06] dark:text-slate-100">
                    <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-neutral-600 dark:text-slate-300">
                      <Compass className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                      对战外效果
                    </h3>
                    <div className="flex flex-col gap-1.5 text-[13px] leading-relaxed">
                      {entry.overworldEffects.map((para, idx) => (
                        <p key={idx}>{para}</p>
                      ))}
                    </div>
                  </section>
                )}

                {/* 可作用招式 */}
                {entry.affectedMoves?.length > 0 && (
                  <section className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] p-3.5">
                    <h3 className="text-xs font-semibold tracking-wider text-neutral-600 dark:text-slate-300">
                      可作用招式（{entry.affectedMoves.length}）
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {entry.affectedMoves.map((move) => (
                        <button
                          key={move}
                          type="button"
                          onClick={() => handleOpenMove(move)}
                          className="cursor-pointer rounded-full border border-neutral-300/90 bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-800 underline decoration-neutral-400/50 decoration-dotted underline-offset-2 hover:border-sky-400 hover:bg-sky-50 hover:text-sky-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:border-white/15 dark:bg-white/10 dark:text-slate-100 dark:hover:border-sky-400/60 dark:hover:bg-sky-500/20 dark:hover:text-sky-100"
                        >
                          {move}
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* 历代变更 */}
                {entry.changes?.length > 0 && (
                  <section className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] p-3.5">
                    <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-neutral-600 dark:text-slate-300">
                      <History className="size-3.5 text-amber-600 dark:text-amber-400" />
                      历代变更
                    </h3>
                    <ul className="flex flex-col gap-1.5 text-[13px] leading-relaxed text-neutral-700 dark:text-slate-200">
                      {entry.changes.map((chg, idx) => (
                        <li key={idx} className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                          <span className="shrink-0 font-semibold text-neutral-900 dark:text-white">
                            {chg.version}
                          </span>
                          <span>{chg.text}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {/* 拥有该特性的宝可梦清单 */}
                <section className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-xs font-semibold tracking-wider text-neutral-600 dark:text-slate-300">
                        拥有该特性的宝可梦（{entry.holders?.length ?? 0}）
                      </h3>
                      {entry.holders?.some((h) => h.isHidden) && (
                        <WikiTermHint
                          slug="hidden-ability"
                          label="隐藏特性说明"
                          hint="查看持有者「隐藏」角标对应的梦特判定与获取方式"
                          variant="pill"
                          pushFrom={{ kind: 'ability', name: entry.nameZh }}
                        />
                      )}
                    </div>
                    {(entry.holders?.length ?? 0) > 12 && (
                      <input
                        type="search"
                        value={holderFilter}
                        onChange={(e) => {
                          setHolderFilter(e.target.value)
                          setShowAllHolders(false)
                        }}
                        placeholder="快筛名称 / 编号"
                        aria-label="筛选拥有该特性的宝可梦"
                        className="h-8 w-40 rounded-full border border-neutral-300 bg-neutral-100 px-3 text-xs text-neutral-900 outline-none placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:border-white/15 dark:bg-white/10 dark:text-white dark:placeholder:text-slate-400"
                      />
                    )}
                  </div>

                  {visibleHolders.length === 0 ? (
                    <p className="text-xs text-neutral-500 dark:text-slate-400">
                      暂无匹配的宝可梦记录。
                    </p>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {visibleHolders.map((holder, idx) => (
                          <button
                            key={`${holder.paddedId}-${holder.formKey ?? 'default'}-${holder.isHidden ? 'h' : 'n'}-${idx}`}
                            type="button"
                            onClick={() => handleNavigateHolder(holder)}
                            className="flex cursor-pointer items-center gap-2 rounded-xl border border-neutral-200/90 bg-neutral-50/90 p-2 text-left hover:border-sky-400 hover:bg-sky-50/60 dark:border-white/10 dark:bg-white/[0.04] dark:hover:border-sky-500/60 dark:hover:bg-white/[0.08]"
                          >
                            <MediaImage
                              id={holder.mediaId}
                              fallbackId={holder.id}
                              variant="artwork"
                              alt={`${holder.nameZh}${holder.formName ? `（${holder.formName}）` : ''}`}
                              className="size-10 shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1">
                                <span className="lg-num font-mono text-[10px] text-neutral-500 dark:text-slate-400">
                                  #{holder.paddedId}
                                </span>
                                <span
                                  className={`rounded-full px-1.5 py-0 text-[9px] font-medium ${
                                    holder.isHidden
                                      ? 'bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-200'
                                      : 'bg-neutral-200 text-neutral-700 dark:bg-white/12 dark:text-slate-200'
                                  }`}
                                >
                                  {holder.isHidden ? '隐藏' : '普通'}
                                </span>
                              </div>
                              <p className="truncate text-xs font-semibold text-neutral-900 dark:text-white">
                                {holder.nameZh}
                              </p>
                              {holder.formName && holder.formKey && holder.formKey !== 'default' && (
                                <p className="truncate text-[10px] text-neutral-500 dark:text-slate-400">
                                  {holder.formName}
                                </p>
                              )}
                            </div>
                          </button>
                        ))}
                      </div>

                      {filteredHolders.length > visibleHolders.length && (
                        <button
                          type="button"
                          onClick={() => setShowAllHolders(true)}
                          className="cursor-pointer self-center rounded-full border border-neutral-300 bg-neutral-100 px-3 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-200 dark:border-white/15 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15"
                        >
                          展开全部（剩余 {filteredHolders.length - visibleHolders.length} 只）
                        </button>
                      )}
                    </>
                  )}
                </section>

                {/* 百科溯源 */}
                {(entry.wikiUrl || entry.permalink) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-neutral-500 dark:text-slate-400">
                    <span>数据源自本地神奇宝贝百科离线归档（2026-09-27）</span>
                    <a
                      href={entry.permalink || entry.wikiUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(event) => {
                        const targetUrl = entry.permalink || entry.wikiUrl
                        if (isAndroidApp() && targetUrl) {
                          event.preventDefault()
                          void openExternalUrlSafely(targetUrl)
                        }
                      }}
                      className="inline-flex min-h-9 items-center gap-1 text-sky-700 hover:underline dark:text-sky-400"
                    >
                      打开百科原条
                      <ExternalLink className="size-3" />
                    </a>
                  </div>
                )}
              </>
            ) : null}
          </div>

          <GlassDialogFooter>
            <GlassDialogClose>关闭</GlassDialogClose>
            <GlassDialogClose variant="solid" onClick={handleFilterInHall}>
              在大厅筛选此特性
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </AbilityDialogContext.Provider>
  )
}
