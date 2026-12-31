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
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Disc3,
  ExternalLink,
  History,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Swords,
  Zap,
} from 'lucide-react'
import { GlassButton } from '@/components/liquid-glass'
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog'
import { toast } from '@/components/liquid-glass/glass-toast'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { WikiTermHint } from '@/components/wiki/WikiTermHint'
import { useTheme } from '@/hooks/useTheme'
import { openExternalUrlSafely } from '@/lib/androidNative'
import { useBackHandler } from '@/lib/backHandler'
import { isAndroidApp } from '@/lib/platform'
import {
  getMoveDetail,
  loadMoveLearnsets,
  loadPokedexIndex,
  normalizeZhKey,
} from '@/lib/dataLoader'
import {
  appendMoveToDraft,
  clearEncyclopediaHistory,
  ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT,
  getEncyclopediaHistorySnapshot,
  goBackEncyclopedia,
  MAX_WORKSHOP_SLOTS,
  notifyEncyclopediaOpen,
  OPEN_MOVE_DIALOG_EVENT,
  openAbilityFromBridge,
  openMoveFromBridge,
  readSharedMovesDraft,
  subscribeEncyclopediaHistory,
  type EncyclopediaHistoryItem,
  type MoveDialogSortKey,
  type OpenMoveEventDetail,
  type ResumeDialogState,
} from '@/lib/encyclopediaBridge'
import { useGameContext } from '@/lib/gameContext'
import {
  findTmsForMove,
  getCachedTmCatalogDataset,
  getTmGameGroupForVersion,
  loadTmCatalogDataset,
  matchesTmGameVersion,
  type TmCatalogDataset,
  type TmCatalogEntry,
  type TmKind,
} from '@/lib/itemsLoader'
import {
  getMoveLearners,
  METHOD_BIT,
  METHOD_LABELS,
  METHOD_ORDER,
  type MoveLearnerItem,
} from '@/lib/moveLookup'
import { buildFormDetailUrl, matchTextNormalized } from '@/lib/pokemonSearch'
import {
  getAttackTypeMatchups,
  getCategoryStyle,
  getGenLabel,
  getTypeStyle,
} from '@/lib/typeColors'
import type {
  MoveEntryDict,
  MoveFlags,
  MoveLearnsetData,
  MoveMethodBucket,
  PokemonIndexItem,
} from '@/types/pokemon'

export interface OpenMoveOptions {
  gen?: number | 'all'
  method?: MoveMethodBucket | 'all'
  sort?: MoveDialogSortKey
  filter?: string
  fromHistory?: boolean
}

interface MoveDialogContextValue {
  openMove: (nameOrId: string | number, opts?: OpenMoveOptions) => void
  closeMove: () => void
}

const MoveDialogContext = createContext<MoveDialogContextValue>({
  openMove: (nameOrId, opts) => {
    openMoveFromBridge(nameOrId, {
      gen: opts?.gen,
      method: opts?.method,
      sort: opts?.sort,
      filter: opts?.filter,
      fromHistory: opts?.fromHistory,
    })
  },
  closeMove: () => {},
})

export function useMoveDialog(): MoveDialogContextValue {
  return useContext(MoveDialogContext)
}

const INITIAL_LEARNERS_LIMIT = 48
const TM_COLLAPSE_THRESHOLD = 4
const TM_COLLAPSED_COUNT = 3
const EMPTY_HISTORY: EncyclopediaHistoryItem[] = []

const TM_KIND_BADGE_CLASS: Readonly<Record<TmKind, string>> = {
  TM: 'border-sky-300/85 bg-sky-50 text-sky-800 dark:border-sky-500/40 dark:bg-sky-500/18 dark:text-sky-200',
  TR: 'border-violet-300/85 bg-violet-50 text-violet-800 dark:border-violet-500/40 dark:bg-violet-500/18 dark:text-violet-200',
  HM: 'border-amber-300/85 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/18 dark:text-amber-200',
}

function buildTmEntryDetailUrl(tm: TmCatalogEntry): string {
  return `/items?tab=tm&gen=${tm.gen}&group=${encodeURIComponent(tm.gameGroup)}&q=${encodeURIComponent(tm.code)}&tmId=${encodeURIComponent(tm.id)}`
}

function buildMoveAllTmsUrl(moveNameZh: string): string {
  return `/items?tab=tm&q=${encodeURIComponent(moveNameZh)}`
}

const FLAG_META: Array<{ key: keyof MoveFlags; label: string }> = [
  { key: 'contact', label: '接触' },
  { key: 'protect', label: '受守住影响' },
  { key: 'magicCoat', label: '受魔法反射' },
  { key: 'snatch', label: '可抢夺' },
  { key: 'mirrorMove', label: '受鹦鹉学舌' },
  { key: 'kingsRock', label: '王者之证' },
]

function isDamagingCategory(category: string): boolean {
  return category.includes('物理') || category.includes('特殊')
}

function getStatSortMeta(category: string): {
  label: string
  shortLabel: string
  read: (stats: PokemonIndexItem['baseStats']) => number
} {
  if (category.includes('物理') && category.includes('特殊')) {
    return {
      label: '按双攻',
      shortLabel: '双攻',
      read: (s) => Math.max(s.atk, s.spa),
    }
  }
  if (category.includes('物理')) {
    return {
      label: '按物攻',
      shortLabel: '物攻',
      read: (s) => s.atk,
    }
  }
  if (category.includes('特殊')) {
    return {
      label: '按特攻',
      shortLabel: '特攻',
      read: (s) => s.spa,
    }
  }
  return {
    label: '按速度',
    shortLabel: '速度',
    read: (s) => s.spe,
  }
}

function formatPriorityBadge(priority: number): { label: string; className: string } | null {
  if (!Number.isFinite(priority) || priority === 0) return null
  if (priority > 0) {
    return {
      label: `+${priority} 先制`,
      className:
        'border-amber-400/90 bg-amber-100 text-amber-950 dark:border-amber-500/60 dark:bg-amber-500/20 dark:text-amber-200',
    }
  }
  return {
    label: `${priority} 后手`,
    className:
      'border-indigo-400/80 bg-indigo-100 text-indigo-950 dark:border-indigo-500/50 dark:bg-indigo-500/20 dark:text-indigo-200',
  }
}

function extractDisplayAliases(entry: MoveEntryDict): string[] {
  const skip = new Set<string>([
    normalizeZhKey(entry.nameZh),
    normalizeZhKey(entry.nameEn),
    normalizeZhKey(entry.nameJa),
  ])
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of entry.aliases ?? []) {
    const clean = raw.trim()
    if (!clean) continue
    const key = normalizeZhKey(clean)
    if (!key || skip.has(key) || seen.has(key)) continue
    seen.add(key)
    out.push(clean)
    if (out.length >= 4) break
  }
  return out
}

function resolveDefaultGen(
  availableGens: number[],
  requestedGen?: number | 'all',
): number | 'all' {
  if (availableGens.length === 0) return 'all'
  if (requestedGen === 'all') return 'all'
  if (typeof requestedGen === 'number' && availableGens.includes(requestedGen)) {
    return requestedGen
  }
  return availableGens[availableGens.length - 1]
}

export function MoveDialogProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const { isDark, dialogOptics } = useTheme()
  const { versionInfo } = useGameContext()
  const history = useSyncExternalStore(
    subscribeEncyclopediaHistory,
    getEncyclopediaHistorySnapshot,
    () => EMPTY_HISTORY,
  )
  const prevHistory = history.length > 0 ? history[history.length - 1] : null

  const [open, setOpen] = useState(false)
  const [queryTarget, setQueryTarget] = useState<string | number>('')
  const [entry, setEntry] = useState<MoveEntryDict | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 习得名单懒加载状态
  const [learnsetsData, setLearnsetsData] = useState<MoveLearnsetData | null>(null)
  const [indexMap, setIndexMap] = useState<Map<number, PokemonIndexItem> | null>(null)
  const [learnersLoading, setLearnersLoading] = useState(false)
  const [learnersError, setLearnersError] = useState<string | null>(null)

  // 历代招式机静默懒加载与展开状态
  const [tmCatalogData, setTmCatalogData] = useState<TmCatalogDataset | null>(() =>
    getCachedTmCatalogDataset(),
  )
  const [showAllTms, setShowAllTms] = useState(false)

  // 习得名单交互筛选态
  const [selectedGen, setSelectedGen] = useState<number | 'all'>('all')
  const [selectedMethod, setSelectedMethod] = useState<MoveMethodBucket | 'all'>('all')
  const [selectedSort, setSelectedSort] = useState<MoveDialogSortKey>('ease')
  const [learnerFilter, setLearnerFilter] = useState('')
  const [showAllLearners, setShowAllLearners] = useState(false)

  // 加入组合反查轻量操作条状态
  const [showDraftPicker, setShowDraftPicker] = useState(false)
  const [draftSnapshot, setDraftSnapshot] = useState<{
    moveCount: number
    nonEmptySlots: number
    fullSixSlots: boolean
  }>({ moveCount: 0, nonEmptySlots: 0, fullSixSlots: false })

  const pendingOptsRef = useRef<OpenMoveOptions | undefined>(undefined)
  const loadSeqRef = useRef(0)

  const ensureLearnsetsLoaded = useCallback(async () => {
    if (learnsetsData && indexMap) return { learnsets: learnsetsData, map: indexMap }
    setLearnersLoading(true)
    setLearnersError(null)
    try {
      const [ls, idxList] = await Promise.all([loadMoveLearnsets(), loadPokedexIndex()])
      const map = new Map<number, PokemonIndexItem>()
      for (const item of idxList) map.set(item.id, item)
      setLearnsetsData(ls)
      setIndexMap(map)
      return { learnsets: ls, map }
    } catch (err) {
      setLearnersError(err instanceof Error ? err.message : '读取招式习得倒排数据失败')
      return null
    } finally {
      setLearnersLoading(false)
    }
  }, [learnsetsData, indexMap])

  const ensureTmCatalogLoaded = useCallback(async () => {
    if (tmCatalogData) return tmCatalogData
    const cached = getCachedTmCatalogDataset()
    if (cached) {
      setTmCatalogData(cached)
      return cached
    }
    try {
      const data = await loadTmCatalogDataset()
      setTmCatalogData(data)
      return data
    } catch {
      // 静默容错：不阻塞主内容，也不显示错误骨架避免非招式机招式抖动
      return null
    }
  }, [tmCatalogData])

  const loadMove = useCallback(
    async (nameOrId: string | number, opts?: OpenMoveOptions) => {
      const seq = ++loadSeqRef.current
      pendingOptsRef.current = opts
      setLoading(true)
      setError(null)
      setEntry(null)
      setShowAllTms(false)
      setShowAllLearners(false)
      setShowDraftPicker(false)
      setSelectedMethod(opts?.method ?? 'all')
      setSelectedSort(opts?.sort ?? 'ease')
      setLearnerFilter(opts?.filter ?? '')

      const lsPromise = ensureLearnsetsLoaded()
      void ensureTmCatalogLoaded()

      try {
        const data = await getMoveDetail(nameOrId)
        if (seq !== loadSeqRef.current) return
        if (!data) {
          setError(`未在本地招式百科中匹配到“${String(nameOrId)}”。`)
          setLoading(false)
          return
        }
        setEntry(data)
        setLoading(false)

        const loaded = await lsPromise
        if (seq !== loadSeqRef.current) return
        if (loaded) {
          const tuples = loaded.learnsets.byMove[String(data.id)] ?? []
          const gens = Array.from(new Set(tuples.map((t) => t[2]))).sort((a, b) => a - b)
          setSelectedGen(resolveDefaultGen(gens, opts?.gen))
        } else {
          setSelectedGen(opts?.gen ?? 'all')
        }
      } catch (err) {
        if (seq !== loadSeqRef.current) return
        setError(err instanceof Error ? err.message : '读取招式百科数据失败')
        setLoading(false)
      }
    },
    [ensureLearnsetsLoaded, ensureTmCatalogLoaded],
  )

  const openMoveInternal = useCallback(
    (
      nameOrId: string | number,
      opts?: OpenMoveOptions & { preserveHistory?: boolean },
    ) => {
      const target = typeof nameOrId === 'number' ? nameOrId : nameOrId.trim()
      if (target === '' || target === 0) return
      if (!opts?.fromHistory && !opts?.preserveHistory) {
        clearEncyclopediaHistory()
      }
      notifyEncyclopediaOpen('move')
      setQueryTarget(target)
      setOpen(true)
      void loadMove(target, opts)
    },
    [loadMove],
  )

  const openMove = useCallback(
    (nameOrId: string | number, opts?: OpenMoveOptions) => {
      openMoveInternal(nameOrId, opts)
    },
    [openMoveInternal],
  )

  const closeMove = useCallback(() => {
    setOpen(false)
    setShowDraftPicker(false)
  }, [])

  useBackHandler(
    open && showDraftPicker,
    () => {
      setShowDraftPicker(false)
      return true
    },
    { priority: 15, id: 'move-dialog-draft-picker' },
  )

  useEffect(() => {
    const onOpenEvent = (e: Event) => {
      const custom = e as CustomEvent<OpenMoveEventDetail>
      const d = custom.detail
      if (!d) return
      const target =
        typeof d.id === 'number' && Number.isFinite(d.id) && d.id > 0
          ? d.id
          : typeof d.name === 'string'
            ? d.name.trim()
            : ''
      if (!target) return
      openMoveInternal(target, {
        gen: d.gen,
        method: d.method,
        sort: d.sort,
        filter: d.filter,
        fromHistory: d.fromHistory,
        preserveHistory: d.preserveHistory || d.pushHistory,
      })
    }

    const onActiveChanged = (e: Event) => {
      const custom = e as CustomEvent<{ kind?: string }>
      if (custom.detail?.kind && custom.detail.kind !== 'move') {
        setOpen(false)
        setShowDraftPicker(false)
      }
    }

    window.addEventListener(OPEN_MOVE_DIALOG_EVENT, onOpenEvent)
    window.addEventListener(ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT, onActiveChanged)
    return () => {
      window.removeEventListener(OPEN_MOVE_DIALOG_EVENT, onOpenEvent)
      window.removeEventListener(ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT, onActiveChanged)
    }
  }, [openMoveInternal])

  const availableGens = useMemo<number[]>(() => {
    if (!entry || !learnsetsData) return []
    const tuples = learnsetsData.byMove[String(entry.id)]
    if (!tuples || tuples.length === 0) return []
    return Array.from(new Set(tuples.map((t) => t[2]))).sort((a, b) => a - b)
  }, [entry, learnsetsData])

  const genLearners = useMemo<MoveLearnerItem[]>(() => {
    if (!entry || !learnsetsData || !indexMap) return []
    return getMoveLearners(entry.id, learnsetsData, indexMap, {
      gen: selectedGen,
      method: 'all',
      attackType: isDamagingCategory(entry.category) ? String(entry.type) : undefined,
    })
  }, [entry, learnsetsData, indexMap, selectedGen])

  const methodCounts = useMemo(() => {
    const counts: Record<MoveMethodBucket | 'all', number> = {
      all: genLearners.length,
      levelUp: 0,
      tm: 0,
      egg: 0,
      tutor: 0,
      preEvo: 0,
    }
    for (const learner of genLearners) {
      for (const bucket of METHOD_ORDER) {
        if ((learner.methodMask & METHOD_BIT[bucket]) !== 0) {
          counts[bucket]++
        }
      }
    }
    return counts
  }, [genLearners])

  const statSortMeta = useMemo(
    () => getStatSortMeta(entry?.category ?? ''),
    [entry?.category],
  )

  const filteredLearners = useMemo<MoveLearnerItem[]>(() => {
    const methodBit = selectedMethod === 'all' ? 0 : METHOD_BIT[selectedMethod]
    const q = learnerFilter.trim()
    const qDigits = q.toLowerCase().replace(/^#/, '')

    const list = genLearners.filter((item) => {
      if (methodBit !== 0 && (item.methodMask & methodBit) === 0) return false
      if (!q) return true
      return (
        matchTextNormalized(item.nameZh, q) ||
        matchTextNormalized(item.nameEn, q) ||
        matchTextNormalized(item.formName, q) ||
        matchTextNormalized(`${item.nameZh}${item.formName ?? ''}`, q) ||
        matchTextNormalized(`${item.formName ?? ''}${item.nameZh}`, q) ||
        (qDigits.length > 0 && item.paddedId.includes(qDigits))
      )
    })

    if (selectedSort === 'ease') {
      return list
    }

    const sorted = [...list]
    if (selectedSort === 'stat') {
      sorted.sort((a, b) => {
        const diff = statSortMeta.read(b.baseStats) - statSortMeta.read(a.baseStats)
        if (diff !== 0) return diff
        if (a.easeScore !== b.easeScore) return a.easeScore - b.easeScore
        return a.id - b.id
      })
    } else {
      sorted.sort((a, b) => {
        if (a.id !== b.id) return a.id - b.id
        return a.formKey.localeCompare(b.formKey)
      })
    }
    return sorted
  }, [genLearners, selectedMethod, learnerFilter, selectedSort, statSortMeta])

  const visibleLearners = showAllLearners
    ? filteredLearners
    : filteredLearners.slice(0, INITIAL_LEARNERS_LIMIT)

  const typeStyle = useMemo(
    () => getTypeStyle(String(entry?.type || '一般')),
    [entry?.type],
  )

  const displayAliases = useMemo(
    () => (entry ? extractDisplayAliases(entry) : []),
    [entry],
  )

  const priorityBadge = useMemo(
    () => (entry ? formatPriorityBadge(entry.priority) : null),
    [entry],
  )

  const activeFlags = useMemo(() => {
    if (!entry?.flags) return []
    return FLAG_META.filter((f) => Boolean(entry.flags[f.key]))
  }, [entry?.flags])

  const attackMatchups = useMemo(() => {
    if (!entry || !isDamagingCategory(entry.category)) return null
    const m = getAttackTypeMatchups(String(entry.type))
    if (
      m.superEffective.length === 0 &&
      m.notVeryEffective.length === 0 &&
      m.noEffect.length === 0
    ) {
      return null
    }
    return m
  }, [entry])

  const tmSectionModel = useMemo(() => {
    if (!entry || !tmCatalogData) {
      return {
        items: [] as Array<{ entry: TmCatalogEntry; isCurrentVersion: boolean }>,
        hasCurrentVersionMatch: false,
        currentVersionHasTmSystem: true,
      }
    }
    const rawList = findTmsForMove(tmCatalogData, entry.id, entry.nameZh)
    if (rawList.length === 0) {
      return {
        items: [] as Array<{ entry: TmCatalogEntry; isCurrentVersion: boolean }>,
        hasCurrentVersionMatch: false,
        currentVersionHasTmSystem: true,
      }
    }

    if (!versionInfo) {
      return {
        items: rawList.map((item) => ({ entry: item, isCurrentVersion: false })),
        hasCurrentVersionMatch: false,
        currentVersionHasTmSystem: true,
      }
    }

    const currentVersionHasTmSystem = getTmGameGroupForVersion(versionInfo) !== null
    const matched: Array<{ entry: TmCatalogEntry; isCurrentVersion: boolean }> = []
    const others: Array<{ entry: TmCatalogEntry; isCurrentVersion: boolean }> = []

    for (const item of rawList) {
      if (matchesTmGameVersion(item, versionInfo)) {
        matched.push({ entry: item, isCurrentVersion: true })
      } else {
        others.push({ entry: item, isCurrentVersion: false })
      }
    }

    return {
      items: matched.length > 0 ? [...matched, ...others] : others,
      hasCurrentVersionMatch: matched.length > 0,
      currentVersionHasTmSystem,
    }
  }, [entry, tmCatalogData, versionInfo])

  const shouldCollapseTms = tmSectionModel.items.length > TM_COLLAPSE_THRESHOLD
  const visibleTms =
    shouldCollapseTms && !showAllTms
      ? tmSectionModel.items.slice(0, TM_COLLAPSED_COUNT)
      : tmSectionModel.items
  const hiddenTmCount = tmSectionModel.items.length - visibleTms.length

  const displayName = entry?.nameZh ?? String(queryTarget || '')

  const handleNavigateTmEntry = useCallback(
    (tm: TmCatalogEntry) => {
      closeMove()
      navigate(buildTmEntryDetailUrl(tm))
    },
    [closeMove, navigate],
  )

  const handleNavigateAllTms = useCallback(() => {
    if (!entry) return
    closeMove()
    navigate(buildMoveAllTmsUrl(entry.nameZh))
  }, [closeMove, entry, navigate])

  const handleOpenAbility = (abilityName: string) => {
    const currentSnapshot: ResumeDialogState | undefined = entry
      ? {
          kind: 'move',
          name: entry.nameZh,
          gen: selectedGen,
          method: selectedMethod,
          sort: selectedSort,
          filter: learnerFilter,
        }
      : undefined
    openAbilityFromBridge(abilityName, { pushFrom: currentSnapshot })
  }

  const handleNavigateLearner = (learner: MoveLearnerItem) => {
    const resumeDialog: ResumeDialogState | undefined = entry
      ? {
          kind: 'move',
          name: entry.nameZh,
          gen: selectedGen,
          method: selectedMethod,
          sort: selectedSort,
          filter: learnerFilter,
        }
      : undefined
    setOpen(false)
    setShowDraftPicker(false)
    navigate(buildFormDetailUrl(learner.paddedId, learner.formKey), {
      state: resumeDialog ? { resumeDialog } : undefined,
    })
  }

  const handleAddToWorkshopClick = () => {
    if (!entry) return
    const existing = readSharedMovesDraft()
    const nonEmptySlots = existing?.slots.filter((s) => s.moveNames.length > 0).length ?? 0
    const moveCount =
      existing?.slots.reduce((sum, s) => sum + s.moveNames.length, 0) ?? 0

    if (moveCount === 0) {
      appendMoveToDraft(entry.nameZh, 'newSlot', selectedGen)
      setOpen(false)
      setShowDraftPicker(false)
      navigate('/moves?tab=combo')
      return
    }

    setDraftSnapshot({
      moveCount,
      nonEmptySlots,
      fullSixSlots: nonEmptySlots >= MAX_WORKSHOP_SLOTS,
    })
    setShowDraftPicker((prev) => !prev)
  }

  const handleDraftAction = (mode: 'newSlot' | 'mergeLast' | 'replaceAll') => {
    if (!entry) return
    appendMoveToDraft(entry.nameZh, mode, selectedGen)
    setShowDraftPicker(false)
    const modeLabel =
      mode === 'newSlot'
        ? '已作为新必选槽（且）加入'
        : mode === 'mergeLast'
          ? '已并入最后一个槽位（或）'
          : '已清空草稿并新建槽位'
    toast.success(`「${entry.nameZh}」${modeLabel}`, {
      description: '可继续挑选其他招式，或前往招式工坊查看匹配宝可梦。',
      action: {
        label: '前往招式工坊',
        onAction: () => {
          setOpen(false)
          navigate('/moves?tab=combo')
        },
      },
    })
  }

  const contextValue = useMemo<MoveDialogContextValue>(
    () => ({ openMove, closeMove }),
    [openMove, closeMove],
  )

  return (
    <MoveDialogContext.Provider value={contextValue}>
      {children}

      <GlassDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (!next) setShowDraftPicker(false)
        }}
      >
        <GlassDialogContent
          tint={isDark ? 0.84 : 0.92}
          optics={dialogOptics}
          className={`w-[min(46rem,calc(100%-2rem))] ${isDark ? 'text-white' : 'text-neutral-900'}`}
        >
          {/* 顶部属性微光头部 */}
          <div
            className="-mx-2 -mt-2 flex flex-col gap-1.5 rounded-[28px] px-3 pt-2.5 pb-2"
            style={
              entry
                ? {
                    backgroundImage: `linear-gradient(135deg, ${typeStyle.softGlow} 0%, transparent 72%)`,
                  }
                : undefined
            }
          >
            {prevHistory && (
              <div className="flex items-center">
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
              <Zap
                className="size-5 shrink-0"
                style={{ color: entry ? typeStyle.hex : undefined }}
              />
              <span>{displayName || '招式详情'}</span>
              {entry && (
                <span className="lg-num rounded-full border border-neutral-300 bg-neutral-100/90 px-2 py-0.5 text-xs font-medium text-neutral-700 dark:border-white/15 dark:bg-white/10 dark:text-slate-200">
                  #{String(entry.id).padStart(3, '0')}
                </span>
              )}
              {entry && entry.generation > 0 && (
                <span className="rounded-full border border-sky-300/80 bg-sky-50/90 px-2 py-0.5 text-xs font-medium text-sky-800 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200">
                  {getGenLabel(entry.generation)}
                </span>
              )}
              {entry?.isZMove && (
                <span className="rounded-full border border-amber-400/80 bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:border-amber-500/50 dark:bg-amber-500/20 dark:text-amber-200">
                  Z 招式
                </span>
              )}
              {entry?.isGmaxMove && (
                <span className="rounded-full border border-rose-400/80 bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-900 dark:border-rose-500/50 dark:bg-rose-500/20 dark:text-rose-200">
                  超极巨
                </span>
              )}
              {entry?.isMaxMove && !entry.isGmaxMove && (
                <span className="rounded-full border border-fuchsia-400/80 bg-fuchsia-100 px-2 py-0.5 text-[11px] font-semibold text-fuchsia-900 dark:border-fuchsia-500/50 dark:bg-fuchsia-500/20 dark:text-fuchsia-200">
                  极巨
                </span>
              )}
            </GlassDialogTitle>

            <GlassDialogDescription className="mt-0! flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-neutral-600 dark:text-slate-300">
              <span>
                {entry
                  ? [entry.nameJa, entry.nameEn].filter(Boolean).join(' · ') || '神奇宝贝百科离线招式档案'
                  : '神奇宝贝百科离线招式档案'}
              </span>
              {displayAliases.length > 0 && (
                <span className="rounded-full bg-black/[0.06] px-2 py-0 text-[11px] text-neutral-700 dark:bg-white/10 dark:text-slate-200">
                  旧译：{displayAliases.join(' / ')}
                </span>
              )}
            </GlassDialogDescription>
          </div>

          {/* 独立内部滚动区 */}
          <div className="dex-scroll flex min-h-0 max-h-[70vh] flex-col gap-3 overflow-y-auto pr-1">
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
                  onClick={() => void loadMove(queryTarget, pendingOptsRef.current)}
                >
                  重试读取
                </GlassButton>
              </div>
            ) : entry ? (
              <>
                {/* 战斗硬参数仪表盘 */}
                <section className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <TypeBadge type={String(entry.type || '一般')} size="md" />
                    <span
                      className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${getCategoryStyle(
                        entry.category || '',
                      )}`}
                    >
                      {entry.category || '—'}
                    </span>
                    {priorityBadge && (
                      <span
                        className={`lg-num inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${priorityBadge.className}`}
                      >
                        {priorityBadge.label}
                      </span>
                    )}
                    {entry.target && (
                      <span className="rounded-full border border-neutral-300/80 bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-700 dark:border-white/15 dark:bg-white/10 dark:text-slate-200">
                        范围：{entry.target}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="rounded-xl border border-neutral-200/80 bg-neutral-50/90 px-3 py-2 dark:border-white/10 dark:bg-white/[0.04]">
                      <div className="text-[11px] text-neutral-500 dark:text-slate-400">威力</div>
                      <div className="lg-num mt-0.5 text-base font-bold text-neutral-900 dark:text-white">
                        {entry.power || '—'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200/80 bg-neutral-50/90 px-3 py-2 dark:border-white/10 dark:bg-white/[0.04]">
                      <div className="text-[11px] text-neutral-500 dark:text-slate-400">命中</div>
                      <div className="lg-num mt-0.5 text-base font-bold text-neutral-900 dark:text-white">
                        {entry.accuracy || '—'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200/80 bg-neutral-50/90 px-3 py-2 dark:border-white/10 dark:bg-white/[0.04]">
                      <div className="text-[11px] text-neutral-500 dark:text-slate-400">PP</div>
                      <div className="lg-num mt-0.5 text-base font-bold text-neutral-900 dark:text-white">
                        {entry.pp || '—'}
                        {entry.maxPp && entry.maxPp !== entry.pp && (
                          <span className="ml-1 text-[11px] font-normal text-neutral-500 dark:text-slate-400">
                            (满 {entry.maxPp})
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200/80 bg-neutral-50/90 px-3 py-2 dark:border-white/10 dark:bg-white/[0.04]">
                      <div className="flex items-center gap-1 text-[11px] text-neutral-500 dark:text-slate-400">
                        <span>优先度</span>
                        <WikiTermHint
                          slug="priority"
                          label="优先度"
                          hint="查看优先度阶梯（+5 至 -7）与先制拦截规则"
                          pushFrom={{ kind: 'move', name: entry.nameZh }}
                        />
                      </div>
                      <div className="lg-num mt-0.5 text-base font-bold text-neutral-900 dark:text-white">
                        {entry.priority > 0 ? `+${entry.priority}` : String(entry.priority)}
                      </div>
                    </div>
                  </div>

                  {/* 机制布尔标签 + tags */}
                  {(activeFlags.length > 0 || (entry.tags?.length ?? 0) > 0) && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {activeFlags.map((flag) => (
                        <span
                          key={flag.key}
                          className="inline-flex items-center gap-1 rounded-full border border-neutral-300/80 bg-neutral-100/90 px-2 py-0.5 text-[11px] font-medium text-neutral-700 dark:border-white/15 dark:bg-white/10 dark:text-slate-200"
                        >
                          <Shield className="size-3 opacity-70" />
                          {flag.label}
                        </span>
                      ))}
                      {activeFlags.length > 0 && (
                        <WikiTermHint
                          slug="contact-and-move-flags"
                          label="招式标记"
                          hint="查看接触类、守住等招式判定标记说明"
                          variant="pill"
                          pushFrom={{ kind: 'move', name: entry.nameZh }}
                        />
                      )}
                      {(entry.tags ?? []).map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex rounded-full border border-sky-300/70 bg-sky-50/90 px-2 py-0.5 text-[11px] font-medium text-sky-900 dark:border-sky-500/35 dark:bg-sky-500/15 dark:text-sky-200"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </section>

                {/* 打击面速览条（仅物理 / 特殊） */}
                {attackMatchups && (
                  <section className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] px-3.5 py-2.5">
                    {attackMatchups.superEffective.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="lg-num w-14 shrink-0 text-[11px] font-bold text-orange-700 dark:text-orange-300">
                          2× 绝佳
                        </span>
                        {attackMatchups.superEffective.map((t) => (
                          <TypeBadge key={t} type={t} size="sm" />
                        ))}
                      </div>
                    )}
                    {attackMatchups.notVeryEffective.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="lg-num w-14 shrink-0 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                          0.5× 减半
                        </span>
                        {attackMatchups.notVeryEffective.map((t) => (
                          <TypeBadge key={t} type={t} size="sm" />
                        ))}
                      </div>
                    )}
                    {attackMatchups.noEffect.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="lg-num w-14 shrink-0 text-[11px] font-bold text-neutral-600 dark:text-slate-300">
                          0× 无效
                        </span>
                        {attackMatchups.noEffect.map((t) => (
                          <TypeBadge key={t} type={t} size="sm" />
                        ))}
                      </div>
                    )}
                  </section>
                )}

                {/* 官方简述 */}
                {entry.shortDesc && (
                  <section
                    className="rounded-2xl border p-3.5 text-sm leading-relaxed"
                    style={{
                      backgroundColor: isDark ? typeStyle.bgDark : typeStyle.bgLight,
                      color: isDark ? typeStyle.textDark : typeStyle.textLight,
                      borderColor: isDark ? typeStyle.borderDark : typeStyle.borderLight,
                    }}
                  >
                    <p className="font-medium">{entry.shortDesc}</p>
                  </section>
                )}

                {/* 招式附加效果 */}
                {entry.effects?.length > 0 && (
                  <section className="flex flex-col gap-2 rounded-2xl border border-neutral-200/90 bg-white/85 p-3.5 text-sm text-neutral-800 dark:border-white/12 dark:bg-white/[0.06] dark:text-slate-100">
                    <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-neutral-600 dark:text-slate-300">
                      <Swords className="size-3.5 text-red-600 dark:text-red-400" />
                      招式附加效果
                    </h3>
                    <div className="flex flex-col gap-1.5 text-[13px] leading-relaxed">
                      {entry.effects.map((para, idx) => (
                        <p key={idx}>{para}</p>
                      ))}
                    </div>
                  </section>
                )}

                {/* 联动特性胶囊 */}
                {entry.relatedAbilities?.length > 0 && (
                  <section className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] p-3.5">
                    <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-neutral-600 dark:text-slate-300">
                      <Sparkles className="size-3.5 text-sky-600 dark:text-sky-400" />
                      联动特性（{entry.relatedAbilities.length}）
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {entry.relatedAbilities.map((ab) => (
                        <button
                          key={ab}
                          type="button"
                          onClick={() => handleOpenAbility(ab)}
                          className="cursor-pointer rounded-full border border-sky-300/80 bg-sky-50/90 px-2.5 py-0.5 text-xs font-medium text-sky-900 underline decoration-sky-400/50 decoration-dotted underline-offset-2 hover:border-sky-500 hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-100 dark:hover:border-sky-400 dark:hover:bg-sky-500/25"
                        >
                          {ab}
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* 历代招式机 */}
                {tmSectionModel.items.length > 0 && (
                  <section className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-neutral-600 dark:text-slate-300">
                          <Disc3 className="size-3.5 text-sky-600 dark:text-sky-400" />
                          <span>
                            历代招式机（<span className="lg-num">{tmSectionModel.items.length}</span>）
                          </span>
                        </h3>
                        {versionInfo && !tmSectionModel.hasCurrentVersionMatch && (
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                              tmSectionModel.currentVersionHasTmSystem
                                ? 'border-amber-300/80 bg-amber-50/90 text-amber-800 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-200'
                                : 'border-neutral-300/80 bg-neutral-100/90 text-neutral-600 dark:border-white/15 dark:bg-white/10 dark:text-slate-300'
                            }`}
                          >
                            {tmSectionModel.currentVersionHasTmSystem
                              ? `《${versionInfo.shortName}》未收录为招式机`
                              : `《${versionInfo.shortName}》无招式机机制`}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={handleNavigateAllTms}
                        className="shrink-0 cursor-pointer whitespace-nowrap text-xs font-medium text-sky-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:text-sky-300"
                      >
                        在总库查看全部 →
                      </button>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      {visibleTms.map(({ entry: tm, isCurrentVersion }) => {
                        const obtainText = tm.obtain?.trim() || '暂无具体获取方式说明'
                        return (
                          <button
                            key={tm.id}
                            type="button"
                            onClick={() => handleNavigateTmEntry(tm)}
                            className={`group flex w-full cursor-pointer flex-col rounded-xl border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                              isCurrentVersion
                                ? 'border-sky-400/85 bg-sky-50/85 hover:border-sky-500 hover:bg-sky-100/75 dark:border-sky-400/55 dark:bg-sky-500/14 dark:hover:border-sky-400/80 dark:hover:bg-sky-500/20'
                                : 'border-neutral-200/90 bg-neutral-50/90 hover:border-sky-400 hover:bg-sky-50/60 dark:border-white/10 dark:bg-white/[0.04] dark:hover:border-sky-500/60 dark:hover:bg-white/[0.08]'
                            }`}
                          >
                            <div className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1">
                              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                <span
                                  className={`lg-num inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-bold ${TM_KIND_BADGE_CLASS[tm.kind]}`}
                                >
                                  {tm.code}
                                </span>
                                <span className="text-xs font-semibold text-neutral-900 dark:text-white">
                                  {getGenLabel(tm.gen)} · {tm.gameGroup}
                                </span>
                                {isCurrentVersion && versionInfo && (
                                  <span className="inline-flex shrink-0 items-center rounded-full border border-sky-400/80 bg-sky-600 px-2 py-0.5 text-[10px] font-semibold text-white dark:border-sky-400/50 dark:bg-sky-500">
                                    当前游玩 · {versionInfo.shortName}
                                  </span>
                                )}
                              </div>
                              <span className="shrink-0 text-[11px] font-medium text-sky-700/85 transition-colors group-hover:text-sky-800 dark:text-sky-300/85 dark:group-hover:text-sky-200">
                                总库定位 ›
                              </span>
                            </div>
                            <p
                              className="mt-1 line-clamp-2 text-xs leading-relaxed text-neutral-600 dark:text-slate-300"
                              title={obtainText}
                            >
                              {obtainText}
                            </p>
                          </button>
                        )
                      })}
                    </div>

                    {shouldCollapseTms && (
                      <button
                        type="button"
                        aria-expanded={showAllTms}
                        onClick={() => setShowAllTms((prev) => !prev)}
                        className="inline-flex cursor-pointer items-center gap-1 self-center rounded-full border border-neutral-300 bg-neutral-100 px-3 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:border-white/15 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15"
                      >
                        {showAllTms ? (
                          <>
                            <span>收起历代招式机</span>
                            <ChevronUp className="size-3.5" />
                          </>
                        ) : (
                          <>
                            <span>
                              展开其余 <span className="lg-num">{hiddenTmCount}</span> 条历代招式机
                            </span>
                            <ChevronDown className="size-3.5" />
                          </>
                        )}
                      </button>
                    )}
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

                {/* 深度决策版：全量习得名单 */}
                <section className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold tracking-wider text-neutral-600 dark:text-slate-300">
                      全量习得名单（
                      <span className="lg-num">{filteredLearners.length}</span>
                      {selectedMethod !== 'all' && ` / ${genLearners.length}`}）
                    </h3>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { key: 'ease' as const, label: '习得门槛' },
                          { key: 'stat' as const, label: statSortMeta.label },
                          { key: 'id' as const, label: '编号' },
                        ] as const
                      ).map((opt) => {
                        const active = selectedSort === opt.key
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setSelectedSort(opt.key)}
                            className={`cursor-pointer rounded-full border px-2 py-0.5 text-[11px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                              active
                                ? 'border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500'
                                : 'border-neutral-300 bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:border-white/15 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15'
                            }`}
                          >
                            {opt.label}
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {learnersLoading ? (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {Array.from({ length: 6 }).map((_, i) => (
                        <div
                          key={i}
                          className="h-16 animate-pulse rounded-xl border border-neutral-200/70 bg-black/5 dark:border-white/10 dark:bg-white/5"
                        />
                      ))}
                    </div>
                  ) : learnersError ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-rose-700 dark:text-rose-300">
                      <span>{learnersError}</span>
                      <button
                        type="button"
                        onClick={() => void ensureLearnsetsLoaded()}
                        className="cursor-pointer rounded-full border border-neutral-300 bg-white px-2.5 py-0.5 text-neutral-800 dark:border-white/15 dark:bg-white/10 dark:text-white"
                      >
                        重试加载名单
                      </button>
                    </div>
                  ) : availableGens.length === 0 ? (
                    <p className="text-xs text-neutral-500 dark:text-slate-400">
                      当前招式为特殊/Z/极巨招式或暂无常规习得倒排记录。
                    </p>
                  ) : (
                    <>
                      {/* 世代切换胶囊 */}
                      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="选择招式习得世代">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedGen('all')
                            setShowAllLearners(false)
                          }}
                          className={`cursor-pointer rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                            selectedGen === 'all'
                              ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                              : 'border-neutral-300/90 bg-neutral-50 text-neutral-700 hover:border-red-400 dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-200'
                          }`}
                        >
                          全世代
                        </button>
                        {availableGens.map((g) => (
                          <button
                            key={g}
                            type="button"
                            onClick={() => {
                              setSelectedGen(g)
                              setShowAllLearners(false)
                            }}
                            className={`lg-num cursor-pointer rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                              selectedGen === g
                                ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                                : 'border-neutral-300/90 bg-neutral-50 text-neutral-700 hover:border-red-400 dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-200'
                            }`}
                          >
                            第{g}代
                          </button>
                        ))}
                      </div>

                      {/* 习得方式分桶胶囊 */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="筛选习得方式">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedMethod('all')
                              setShowAllLearners(false)
                            }}
                            className={`cursor-pointer rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                              selectedMethod === 'all'
                                ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'
                                : 'border-neutral-300/80 bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:border-white/15 dark:bg-white/10 dark:text-slate-200'
                            }`}
                          >
                            全部 <span className="lg-num opacity-80">({methodCounts.all})</span>
                          </button>
                          {METHOD_ORDER.map((bucket) => {
                            const count = methodCounts[bucket]
                            const active = selectedMethod === bucket
                            const isPreEvo = bucket === 'preEvo'
                            return (
                              <button
                                key={bucket}
                                type="button"
                                onClick={() => {
                                  setSelectedMethod(bucket)
                                  setShowAllLearners(false)
                                }}
                                className={`cursor-pointer rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                                  active
                                    ? isPreEvo
                                      ? 'border-amber-600 bg-amber-600 text-white dark:border-amber-500 dark:bg-amber-500'
                                      : 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'
                                    : count > 0
                                      ? isPreEvo
                                        ? 'border-amber-300/90 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200'
                                        : 'border-neutral-300/80 bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:border-white/15 dark:bg-white/10 dark:text-slate-200'
                                      : 'border-dashed border-neutral-300/60 bg-transparent text-neutral-400 dark:border-white/10 dark:text-slate-500'
                                }`}
                              >
                                {METHOD_LABELS[bucket]}{' '}
                                <span className="lg-num opacity-80">({count})</span>
                              </button>
                            )
                          })}
                        </div>

                        {genLearners.length > 12 && (
                          <input
                            type="search"
                            value={learnerFilter}
                            onChange={(e) => {
                              setLearnerFilter(e.target.value)
                              setShowAllLearners(false)
                            }}
                            placeholder="快筛名称 / 形态 / 编号"
                            aria-label="筛选习得该招式的宝可梦"
                            className="h-7 w-44 rounded-full border border-neutral-300 bg-neutral-100 px-3 text-xs text-neutral-900 outline-none placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:border-white/15 dark:bg-white/10 dark:text-white dark:placeholder:text-slate-400"
                          />
                        )}
                      </div>

                      {visibleLearners.length === 0 ? (
                        <p className="py-2 text-xs text-neutral-500 dark:text-slate-400">
                          当前世代或筛选条件下没有匹配的宝可梦。
                        </p>
                      ) : (
                        <>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {visibleLearners.map((learner) => {
                              const statValue = statSortMeta.read(learner.baseStats)
                              const hasHint = learner.hints.length > 0
                              return (
                                <button
                                  key={`${learner.paddedId}-${learner.formKey || 'default'}`}
                                  type="button"
                                  onClick={() => handleNavigateLearner(learner)}
                                  className="flex cursor-pointer items-center gap-2 rounded-xl border border-neutral-200/90 bg-neutral-50/90 p-2 text-left hover:border-sky-400 hover:bg-sky-50/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:border-white/10 dark:bg-white/[0.04] dark:hover:border-sky-500/60 dark:hover:bg-white/[0.08]"
                                >
                                  <MediaImage
                                    id={learner.mediaId}
                                    fallbackId={learner.id}
                                    variant="artwork"
                                    alt={`${learner.nameZh}${learner.formName ? `（${learner.formName}）` : ''}`}
                                    className="size-10 shrink-0"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="lg-num font-mono text-[10px] text-neutral-500 dark:text-slate-400">
                                        #{learner.paddedId}
                                      </span>
                                      <span className="lg-num text-[10px] font-medium text-neutral-600 dark:text-slate-300">
                                        {statSortMeta.shortLabel} {statValue}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1">
                                      <p className="truncate text-xs font-semibold text-neutral-900 dark:text-white">
                                        {learner.nameZh}
                                      </p>
                                      {learner.isStab && (
                                        <span className="lg-num shrink-0 rounded bg-neutral-200/90 px-1 py-0 text-[9px] font-semibold text-neutral-700 dark:bg-white/12 dark:text-slate-200">
                                          本系 1.5×
                                        </span>
                                      )}
                                    </div>
                                    {learner.formName && learner.formKey && learner.formKey !== 'default' && (
                                      <p className="truncate text-[10px] text-neutral-500 dark:text-slate-400">
                                        {learner.formName}
                                      </p>
                                    )}
                                    <div className="mt-1 flex flex-wrap items-center gap-1">
                                      {learner.hints.slice(0, 2).map((h) => (
                                        <span
                                          key={h}
                                          className="lg-num rounded-full border border-neutral-300/80 bg-white px-1.5 py-0 text-[9px] font-medium text-neutral-700 dark:border-white/15 dark:bg-white/10 dark:text-slate-200"
                                        >
                                          {h}
                                        </span>
                                      ))}
                                      {learner.methods
                                        .filter((m) => {
                                          if (m === 'preEvo') return true
                                          if (hasHint && (m === 'levelUp' || m === 'tm')) return false
                                          return true
                                        })
                                        .slice(0, 2)
                                        .map((m) => (
                                          <span
                                            key={m}
                                            className={`rounded-full px-1.5 py-0 text-[9px] font-medium ${
                                              m === 'preEvo'
                                                ? 'border border-amber-400/90 bg-amber-100 text-amber-900 dark:border-amber-500/50 dark:bg-amber-500/20 dark:text-amber-200'
                                                : m === 'egg'
                                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200'
                                                  : 'bg-neutral-200/85 text-neutral-700 dark:bg-white/10 dark:text-slate-200'
                                            }`}
                                          >
                                            {METHOD_LABELS[m]}
                                          </span>
                                        ))}
                                    </div>
                                  </div>
                                </button>
                              )
                            })}
                          </div>

                          {filteredLearners.length > visibleLearners.length && (
                            <button
                              type="button"
                              onClick={() => setShowAllLearners(true)}
                              className="cursor-pointer self-center rounded-full border border-neutral-300 bg-neutral-100 px-3 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-200 dark:border-white/15 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15"
                            >
                              展开全部（剩余 {filteredLearners.length - visibleLearners.length} 只）
                            </button>
                          )}
                        </>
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

          {/* 已有草稿时展开轻量加入方式选择条 */}
          {showDraftPicker && entry && (
            <div className="flex flex-col gap-2 rounded-2xl border border-sky-300/80 bg-sky-50/90 px-3 py-2.5 text-xs text-sky-950 dark:border-sky-500/40 dark:bg-sky-950/60 dark:text-sky-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  反查草稿已有 <strong className="lg-num font-semibold">{draftSnapshot.moveCount}</strong> 个招式（
                  <span className="lg-num">{draftSnapshot.nonEmptySlots}</span>/{MAX_WORKSHOP_SLOTS} 槽），请选择加入方式：
                </span>
                <button
                  type="button"
                  onClick={() => setShowDraftPicker(false)}
                  className="cursor-pointer text-[11px] opacity-75 hover:opacity-100"
                >
                  取消
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={draftSnapshot.fullSixSlots}
                  onClick={() => handleDraftAction('newSlot')}
                  className="cursor-pointer rounded-full border border-sky-500 bg-sky-600 px-3 py-1 font-medium text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {draftSnapshot.fullSixSlots ? '已满 6 个槽位' : '作为新必选槽（且）'}
                </button>
                <button
                  type="button"
                  onClick={() => handleDraftAction('mergeLast')}
                  className="cursor-pointer rounded-full border border-sky-400 bg-white px-3 py-1 font-medium text-sky-900 hover:bg-sky-100 dark:border-sky-500/50 dark:bg-slate-800 dark:text-sky-100 dark:hover:bg-slate-700"
                >
                  并入最后槽位（或）
                </button>
                <button
                  type="button"
                  onClick={() => handleDraftAction('replaceAll')}
                  className="cursor-pointer rounded-full border border-neutral-300 bg-white/80 px-3 py-1 font-medium text-neutral-700 hover:bg-neutral-100 dark:border-white/15 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15"
                >
                  清空新建
                </button>
              </div>
            </div>
          )}

          <GlassDialogFooter>
            <GlassDialogClose>关闭</GlassDialogClose>
            <button
              type="button"
              disabled={!entry}
              data-glass-pick=""
              onClick={handleAddToWorkshopClick}
              className="inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#0088ff] px-5 text-[15px] font-semibold whitespace-nowrap text-white outline-none transition-[background-color,scale] duration-150 select-none hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:active:scale-100 dark:bg-[#0091ff] dark:hover:brightness-110"
            >
              <Plus className="size-4 shrink-0" />
              <span>加入组合反查</span>
            </button>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </MoveDialogContext.Provider>
  )
}
