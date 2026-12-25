import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  BookOpen,
  Database,
  FolderArchive,
  Gamepad2,
  GitCompareArrows,
  Moon,
  Search,
  Shield,
  Sparkles,
  Sun,
  Swords,
  Trash2,
  Upload,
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
  GlassDialogTrigger,
} from '@/components/liquid-glass/glass-dialog'
import { GlassSearch, type GlassSearchLayer } from '@/components/liquid-glass/glass-search'
import { GlassToaster, toast } from '@/components/liquid-glass/glass-toast'
import { Switch } from '@/components/liquid-glass-safe-controls'
import { useAbilityDialog } from '@/components/AbilityDetailDialog'
import { useAudioActivity } from '@/components/AudioControls'
import { useTheme } from '@/hooks/useTheme'
import { useTrainerProgress } from '@/hooks/useTrainerProgress'
import { loadMovesList, normalizeZhKey } from '@/lib/dataLoader'
import {
  getSharedDraftMoveCount,
  MOVES_DRAFT_UPDATED_EVENT,
  openMoveFromBridge,
} from '@/lib/encyclopediaBridge'
import {
  clearLocalCache,
  clearMediaPack,
  formatBytes,
  getCacheStats,
  getMediaPackStats,
  importMediaPackFromBrowserFile,
  importMediaPackViaElectron,
} from '@/lib/mediaCache'
import { ALL_TYPES, getTypeStyle } from '@/lib/typeColors'
import type {
  CacheStats,
  MediaPackImportProgress,
  MediaPackStats,
  MoveEntryDict,
  PokemonIndexItem,
} from '@/types/pokemon'

export const OPEN_MEDIA_DIALOG_EVENT = 'pokedex:open-media-dialog'

interface PokedexFrameProps {
  indexItems: PokemonIndexItem[]
  isLoadingData?: boolean
  children: ReactNode
}

function Gen1PokeballBadge({ active }: { active: boolean }) {
  const uid = useId().replace(/:/g, '')
  const clipId = `dex-pb-clip-${uid}`
  const redGradId = `dex-pb-red-${uid}`
  const whiteGradId = `dex-pb-white-${uid}`
  const ringGradId = `dex-pb-ring-${uid}`

  return (
    <span
      aria-hidden
      className={`relative grid size-10 shrink-0 place-items-center rounded-full transition-transform duration-200 group-hover:scale-105 sm:size-11 ${
        active ? 'dex-pokeball-active' : 'dex-pokeball-idle'
      }`}
    >
      <svg viewBox="0 0 64 64" className="size-full overflow-visible" aria-hidden="true">
        <defs>
          <clipPath id={clipId}>
            <circle cx="32" cy="32" r="29" />
          </clipPath>
          <radialGradient id={redGradId} cx="35%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#ff6b6b" />
            <stop offset="48%" stopColor="#ee2722" />
            <stop offset="100%" stopColor="#b91c1c" />
          </radialGradient>
          <radialGradient id={whiteGradId} cx="42%" cy="56%" r="65%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="68%" stopColor="#f4f6f9" />
            <stop offset="100%" stopColor="#e2e8f0" />
          </radialGradient>
          <radialGradient id={ringGradId} cx="40%" cy="35%" r="70%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="100%" stopColor="#e2e8f0" />
          </radialGradient>
        </defs>

        <g clipPath={`url(#${clipId})`}>
          <rect x="0" y="0" width="64" height="32" fill={`url(#${redGradId})`} />
          <rect x="0" y="32" width="64" height="32" fill={`url(#${whiteGradId})`} />
          <ellipse
            cx="22.5"
            cy="17.5"
            rx="7.6"
            ry="3.8"
            transform="rotate(-28 22.5 17.5)"
            fill="#ffffff"
            fillOpacity="0.54"
          />
          <ellipse
            cx="21.6"
            cy="16.9"
            rx="4.2"
            ry="1.8"
            transform="rotate(-28 21.6 16.9)"
            fill="#ffffff"
            fillOpacity="0.58"
          />
          <circle cx="14.2" cy="24.2" r="1.9" fill="#ffffff" fillOpacity="0.46" />
          <rect x="0" y="28.5" width="64" height="7" fill="#1c1f26" />
        </g>

        <circle cx="32" cy="32" r="29" fill="none" stroke="#1c1f26" strokeWidth="3.2" />
        <circle cx="32" cy="32" r="10.2" fill="#1c1f26" />
        <circle cx="32" cy="32" r="6.8" fill={`url(#${ringGradId})`} />
        <circle
          cx="32"
          cy="32"
          r="4.1"
          fill={active ? '#ef4444' : '#f8fafc'}
          stroke={active ? '#fecaca' : '#94a3b8'}
          strokeWidth="1"
          className={active ? 'dex-pokeball-core-active' : undefined}
        />
      </svg>
    </span>
  )
}

function getPhaseLabel(phase: MediaPackImportProgress['phase']): string {
  switch (phase) {
    case 'uploading':
      return '正在接收图包文件…'
    case 'scanning':
      return '正在解析图包目录…'
    case 'importing':
      return '正在导入图片资源…'
    case 'finalizing':
      return '正在写入索引信息…'
    case 'done':
      return '导入完成'
    case 'error':
      return '导入失败'
    default:
      return '等待操作'
  }
}

function formatImportedAt(iso: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('zh-CN', { hour12: false })
}

export function PokedexFrame({ indexItems, isLoadingData = false, children }: PokedexFrameProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const { isDark, toggleTheme, setTheme } = useTheme()
  const { compareIds } = useTrainerProgress()
  const { openAbility } = useAbilityDialog()
  const audioActivity = useAudioActivity()
  const isQuizActive = location.pathname.startsWith('/quiz')
  const isBattleActive = location.pathname.startsWith('/battle')
  const isMovesActive = location.pathname.startsWith('/moves')

  const quizActiveStyle = useMemo<CSSProperties | undefined>(
    () =>
      isQuizActive
        ? ({ '--glass-tint': isDark ? '#0284c7' : '#fff7ed' } as CSSProperties)
        : undefined,
    [isDark, isQuizActive],
  )

  const battleActiveStyle = useMemo<CSSProperties | undefined>(
    () =>
      isBattleActive
        ? ({ '--glass-tint': isDark ? '#0284c7' : '#fff7ed' } as CSSProperties)
        : undefined,
    [isDark, isBattleActive],
  )

  const movesActiveStyle = useMemo<CSSProperties | undefined>(
    () =>
      isMovesActive
        ? ({ '--glass-tint': isDark ? '#0284c7' : '#fff7ed' } as CSSProperties)
        : undefined,
    [isDark, isMovesActive],
  )

  const fileInputRef = useRef<HTMLInputElement>(null)
  const movesCacheRef = useRef<MoveEntryDict[] | null>(null)
  const [movesPool, setMovesPool] = useState<MoveEntryDict[]>([])
  const [draftMoveCount, setDraftMoveCount] = useState<number>(() => getSharedDraftMoveCount())
  const [cacheOpen, setCacheOpen] = useState(false)
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null)
  const [packStats, setPackStats] = useState<MediaPackStats | null>(null)
  const [cacheLoading, setCacheLoading] = useState(false)
  const [importingPack, setImportingPack] = useState(false)
  const [clearingCache, setClearingCache] = useState(false)
  const [removingPack, setRemovingPack] = useState(false)
  const [importProgress, setImportProgress] = useState<MediaPackImportProgress | null>(null)

  const isMacElectron =
    typeof window !== 'undefined' && window.electronAPI?.platform === 'darwin'
  const canUseElectronImport =
    typeof window !== 'undefined' && typeof window.electronAPI?.pickAndImportMediaPack === 'function'

  const isLensActive =
    isLoadingData ||
    importingPack ||
    audioActivity.scanning ||
    audioActivity.speaking ||
    audioActivity.playingCryId !== null

  const searchOptics = useMemo(
    () => ({
      tintColor: isDark ? '#2b364d' : '#ffffff',
    }),
    [isDark],
  )

  const dialogOptics = useMemo(
    () => ({
      tintColor: isDark ? '#1a202c' : '#ffffff',
    }),
    [isDark],
  )

  const refreshStorageStats = useCallback(async () => {
    setCacheLoading(true)
    try {
      const [cStats, pStats] = await Promise.all([getCacheStats(), getMediaPackStats()])
      setCacheStats(cStats)
      setPackStats(pStats)
    } finally {
      setCacheLoading(false)
    }
  }, [])

  useEffect(() => {
    const onOpen = () => setCacheOpen(true)
    window.addEventListener(OPEN_MEDIA_DIALOG_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_MEDIA_DIALOG_EVENT, onOpen)
  }, [])

  // 监听反查草稿更新以同步顶栏数字角标
  useEffect(() => {
    const syncDraftCount = () => setDraftMoveCount(getSharedDraftMoveCount())
    syncDraftCount()
    window.addEventListener(MOVES_DRAFT_UPDATED_EVENT, syncDraftCount)
    return () => window.removeEventListener(MOVES_DRAFT_UPDATED_EVENT, syncDraftCount)
  }, [location.pathname])

  const ensureMovesLoaded = useCallback(async (): Promise<MoveEntryDict[]> => {
    if (movesCacheRef.current) return movesCacheRef.current
    try {
      const list = await loadMovesList()
      movesCacheRef.current = list
      setMovesPool(list)
      return list
    } catch {
      return []
    }
  }, [])

  // 首屏零额外负担：空闲时预热招式搜索词库
  useEffect(() => {
    let cancelled = false
    const startLoad = () => {
      if (cancelled || movesCacheRef.current) return
      void ensureMovesLoaded()
    }
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
      cancelIdleCallback?: (handle: number) => void
    }
    if (typeof win.requestIdleCallback === 'function') {
      const handle = win.requestIdleCallback(startLoad, { timeout: 2500 })
      return () => {
        cancelled = true
        win.cancelIdleCallback?.(handle)
      }
    }
    const timer = window.setTimeout(startLoad, 1500)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [ensureMovesLoaded])

  useEffect(() => {
    if (!cacheOpen) return
    void refreshStorageStats()
  }, [cacheOpen, refreshStorageStats])

  const abilityPool = useMemo(() => {
    const map = new Map<string, number>()
    for (const item of indexItems) {
      for (const ab of item.abilities ?? []) {
        if (!ab) continue
        map.set(ab, (map.get(ab) ?? 0) + 1)
      }
    }
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }))
  }, [indexItems])

  const searchLayers = useMemo<GlassSearchLayer[]>(
    () => [
      {
        value: 'pokemon',
        label: '宝可梦',
        icon: <Search className="size-4" />,
        search: async (query, signal) => {
          const q = query.trim().toLowerCase()
          const qDigits = q.replace(/^#/, '')
          if (!q || signal.aborted) return []

          const exact: PokemonIndexItem[] = []
          const starts: PokemonIndexItem[] = []
          const others: PokemonIndexItem[] = []

          for (const p of indexItems) {
            const nameZh = p.nameZh.toLowerCase()
            const nameEn = p.nameEn.toLowerCase()
            const nameJa = p.nameJa.toLowerCase()
            const idStr = String(p.id)
            const padded = p.paddedId.toLowerCase()
            const regionalValues = Object.values(p.regionalDex ?? {}).map((v) => v.toLowerCase())
            const matchesRegional = regionalValues.some((v) => v.includes(qDigits))
            const matchesType = p.types.some((t) => t.toLowerCase().includes(q))
            const matchesAbility = (p.abilities ?? []).some((a) => a.toLowerCase().includes(q))

            if (
              nameZh === q ||
              nameEn === q ||
              nameJa === q ||
              idStr === qDigits ||
              padded === qDigits ||
              p.dexNumber.toLowerCase() === q
            ) {
              exact.push(p)
            } else if (
              nameZh.startsWith(q) ||
              nameEn.startsWith(q) ||
              nameJa.startsWith(q) ||
              padded.startsWith(qDigits)
            ) {
              starts.push(p)
            } else if (
              nameZh.includes(q) ||
              nameEn.includes(q) ||
              nameJa.includes(q) ||
              idStr.includes(qDigits) ||
              matchesRegional ||
              matchesType ||
              matchesAbility
            ) {
              others.push(p)
            }
          }

          return [...exact, ...starts, ...others].slice(0, 18).map((p) => ({
            value: p.paddedId,
            label: `${p.dexNumber} ${p.nameZh}`,
            description: `${p.nameEn} · ${p.types.join('/')} · ${p.originRegion}`,
            keywords: [p.nameJa, p.nameEn, p.paddedId, String(p.id), ...p.types, ...(p.abilities ?? [])],
          }))
        },
      },
      {
        value: 'type',
        label: '属性',
        icon: <Sparkles className="size-4" />,
        items: ALL_TYPES.map((t) => ({
          value: t,
          label: `${t}属性`,
          description: '筛选对应属性宝可梦',
          keywords: [t],
          icon: (
            <span
              aria-hidden
              className="size-3 rounded-full"
              style={{ backgroundColor: getTypeStyle(t).hex }}
            />
          ),
        })),
      },
      {
        value: 'ability',
        label: '特性',
        icon: <Zap className="size-4" />,
        search: async (query, signal) => {
          const q = query.trim().toLowerCase()
          if (!q || signal.aborted) return []
          return abilityPool
            .filter((entry) => entry.name.toLowerCase().includes(q))
            .slice(0, 15)
            .map((entry) => ({
              value: entry.name,
              label: entry.name,
              description: `约 ${entry.count} 只宝可梦拥有`,
            }))
        },
      },
      {
        value: 'move',
        label: '招式',
        icon: <BookOpen className="size-4" />,
        search: async (query, signal) => {
          const qRaw = query.trim()
          const qLower = qRaw.toLowerCase()
          const qNorm = normalizeZhKey(qRaw)
          if (!qRaw || signal.aborted) return []

          const list = movesPool.length > 0 ? movesPool : await ensureMovesLoaded()
          if (signal.aborted || list.length === 0) return []

          const exact: Array<{ move: MoveEntryDict; matchedAlias?: string }> = []
          const starts: Array<{ move: MoveEntryDict; matchedAlias?: string }> = []
          const others: Array<{ move: MoveEntryDict; matchedAlias?: string }> = []

          for (const m of list) {
            const nameZh = m.nameZh
            const normZh = normalizeZhKey(nameZh)
            const normEn = normalizeZhKey(m.nameEn)
            const normJa = normalizeZhKey(m.nameJa)
            const aliases = m.aliases ?? []

            let matchedAlias: string | undefined
            let aliasExact = false
            let aliasSub = false
            for (const al of aliases) {
              if (!al) continue
              const normAl = normalizeZhKey(al)
              if (normAl === qNorm || al.toLowerCase() === qLower) {
                aliasExact = true
                if (normAl !== normZh) matchedAlias = al
                break
              }
              if (!aliasSub && (normAl.includes(qNorm) || al.toLowerCase().includes(qLower))) {
                aliasSub = true
                if (normAl !== normZh) matchedAlias = al
              }
            }

            if (
              normZh === qNorm ||
              normEn === qNorm ||
              normJa === qNorm ||
              aliasExact
            ) {
              exact.push({ move: m, matchedAlias })
            } else if (
              normZh.startsWith(qNorm) ||
              m.nameEn.toLowerCase().startsWith(qLower) ||
              m.nameJa.toLowerCase().startsWith(qLower)
            ) {
              starts.push({ move: m })
            } else if (
              normZh.includes(qNorm) ||
              normEn.includes(qNorm) ||
              normJa.includes(qNorm) ||
              aliasSub
            ) {
              others.push({ move: m, matchedAlias })
            }
          }

          return [...exact, ...starts, ...others].slice(0, 15).map(({ move: m, matchedAlias }) => {
            const style = getTypeStyle(String(m.type || '一般'))
            const powerText = m.power && m.power !== '—' ? `威力 ${m.power}` : '变化技'
            const aliasNote = matchedAlias ? ` · 匹配：${matchedAlias}` : ''
            return {
              value: String(m.id),
              label: m.nameZh,
              description: `${m.type} · ${m.category || '—'} · ${powerText}${aliasNote}`,
              keywords: [m.nameEn, m.nameJa, ...(m.aliases ?? [])].filter(Boolean),
              icon: (
                <span
                  aria-hidden
                  className="size-3 rounded-full"
                  style={{ backgroundColor: style.hex }}
                />
              ),
            }
          })
        },
      },
    ],
    [indexItems, abilityPool, movesPool, ensureMovesLoaded],
  )

  const handleImportClick = async () => {
    if (importingPack) return
    if (canUseElectronImport) {
      setImportingPack(true)
      setImportProgress({
        importing: true,
        phase: 'scanning',
        processed: 0,
        total: 0,
        imported: 0,
        skipped: 0,
        bytesWritten: 0,
        currentFile: '',
      })
      try {
        const result = await importMediaPackViaElectron({
          onProgress: (progress) => setImportProgress(progress),
        })
        if (result.canceled) {
          setImportProgress(null)
          return
        }
        if (!result.ok) {
          throw new Error(result.error || '导入离线图片包失败')
        }
        if (result.stats) {
          setPackStats(result.stats)
        } else {
          await refreshStorageStats()
        }
        toast.success('离线图片包导入成功', {
          description: `已导入 ${result.importedFiles ?? 0} 个媒体文件（跳过 ${result.skippedFiles ?? 0} 个）。`,
        })
      } catch (err) {
        const msg = err instanceof Error ? err.message : '导入离线图片包失败'
        setImportProgress({
          importing: false,
          phase: 'error',
          processed: 0,
          total: 0,
          imported: 0,
          skipped: 0,
          bytesWritten: 0,
          currentFile: '',
          error: msg,
        })
        toast.error('离线图片包导入失败', { description: msg })
      } finally {
        setImportingPack(false)
      }
      return
    }

    fileInputRef.current?.click()
  }

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || importingPack) return

    setImportingPack(true)
    setImportProgress({
      importing: true,
      phase: 'uploading',
      processed: 0,
      total: 0,
      imported: 0,
      skipped: 0,
      bytesWritten: 0,
      currentFile: file.name,
    })

    try {
      const result = await importMediaPackFromBrowserFile(file, {
        onProgress: (progress) => setImportProgress(progress),
      })
      if (result.stats) {
        setPackStats(result.stats)
      } else {
        await refreshStorageStats()
      }
      toast.success('离线图片包导入成功', {
        description: `已导入 ${result.importedFiles ?? 0} 个媒体文件（跳过 ${result.skippedFiles ?? 0} 个）。`,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : '导入离线图片包失败'
      setImportProgress({
        importing: false,
        phase: 'error',
        processed: 0,
        total: 0,
        imported: 0,
        skipped: 0,
        bytesWritten: 0,
        currentFile: file.name,
        error: msg,
      })
      toast.error('离线图片包导入失败', { description: msg })
    } finally {
      setImportingPack(false)
    }
  }

  const handleRemovePack = async () => {
    if (importingPack || removingPack) return
    setRemovingPack(true)
    try {
      const next = await clearMediaPack()
      setPackStats(next)
      setImportProgress(null)
      toast.success('已移除离线图片包', {
        description: '在线按需缓存未受影响，后续访问将自动回退在线加载。',
      })
    } catch (err) {
      toast.error('移除离线图片包失败', {
        description: err instanceof Error ? err.message : '请稍后重试',
      })
    } finally {
      setRemovingPack(false)
    }
  }

  const handleClearCache = async () => {
    if (clearingCache || importingPack) return
    setClearingCache(true)
    try {
      const next = await clearLocalCache()
      setCacheStats(next)
      toast.success('在线按需缓存已清空', {
        description: '已导入的离线图片包完好保留，不受影响。',
      })
    } catch (err) {
      toast.error('清空在线缓存失败', {
        description: err instanceof Error ? err.message : '请稍后重试',
      })
    } finally {
      setClearingCache(false)
    }
  }

  const progressPercent =
    importProgress && importProgress.total > 0
      ? Math.min(100, Math.round((importProgress.processed / importProgress.total) * 100))
      : importProgress?.phase === 'done'
        ? 100
        : 0

  const variantCountSummary = useMemo(() => {
    const entries = Object.entries(packStats?.variants ?? {})
    if (entries.length === 0) return ''
    return `${entries.length} 种外观变体`
  }, [packStats])

  return (
    <div className="lg-page-shell min-h-dvh w-full bg-[var(--dex-chassis-deep)] p-2 sm:p-3 lg:p-4">
      {/* 图鉴外机身 */}
      <div
        className="mx-auto flex min-h-[calc(100dvh-1rem)] max-w-[1440px] flex-col rounded-[28px] border-2 border-[var(--dex-chassis-edge)] bg-[var(--dex-chassis-bg)] shadow-[0_18px_48px_rgba(0,0,0,0.28)] sm:min-h-[calc(100dvh-1.5rem)] lg:min-h-[calc(100dvh-2rem)]"
      >
        {/* 顶栏（48px 行高统一；空余区域支持 Electron 无边框拖拽，交互控件全部 no-drag） */}
        <header
          className={`app-region-drag relative z-30 flex flex-wrap items-center justify-between gap-3 border-b-2 border-[var(--dex-chassis-edge)] px-3 py-3 sm:px-5 md:flex-nowrap md:gap-4 ${
            isMacElectron ? 'pl-[76px] md:pl-[84px]' : ''
          }`}
          style={{
            backgroundImage: isDark
              ? 'linear-gradient(135deg, #242d40 0%, #1b2230 52%, #131824 100%)'
              : 'linear-gradient(135deg, #e11d36 0%, #c81e2d 55%, #a11422 100%)',
          }}
        >
          {/* 顶栏左侧初代精灵球徽章与标题 */}
          <Link
            to="/"
            className="app-region-no-drag order-1 group flex min-w-0 shrink-0 items-center gap-2.5 rounded-full py-0.5 pr-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:gap-3 sm:pr-2"
            aria-label="返回宝可梦图鉴首页"
          >
            {/* 初代红白精灵球徽章 */}
            <Gen1PokeballBadge active={isLensActive} />

            <div className="flex min-w-0 flex-col">
              <div className="flex items-center gap-1.5">
                <span
                  aria-hidden
                  className="hidden items-center gap-1 sm:inline-flex"
                  title={isLensActive ? '精灵球扫描/播报中' : '图鉴待机'}
                >
                  <span className="size-2 rounded-full border border-black/30 bg-rose-400" />
                  <span className="size-2 rounded-full border border-black/30 bg-amber-300" />
                  <span className="size-2 rounded-full border border-black/30 bg-emerald-400" />
                </span>
                <span className="truncate text-sm font-bold tracking-tight text-white sm:text-base lg:text-lg">
                  <span className="sm:hidden">图鉴</span>
                  <span className="hidden sm:inline">宝可梦全国图鉴</span>
                </span>
              </div>
              <span className="hidden truncate text-[11px] font-medium text-white/80 sm:block">
                第 1～9 世代 · {indexItems.length > 0 ? indexItems.length : 1025} 只离线档案
              </span>
            </div>
          </Link>

          {/* 顶栏中间：GlassSearch 多字段聚合搜索（固定 48px 行高，4 液滴：宝可梦/属性/特性/招式） */}
          <div
            className="app-region-no-drag relative z-40 order-3 flex w-full min-w-0 items-center md:order-2 md:max-w-lg md:flex-1 md:justify-center"
            onFocusCapture={() => void ensureMovesLoaded()}
            onPointerEnter={() => void ensureMovesLoaded()}
          >
            <GlassSearch
              label="搜索宝可梦、属性、特性或招式"
              placeholder="搜宝可梦 / #0025 / 属性 / 特性 / 招式"
              layers={searchLayers}
              empty="没有找到匹配的宝可梦或词条"
              limit={18}
              material="clear"
              tint={isDark ? 0.85 : 0.9}
              optics={searchOptics}
              className="w-full"
              onAction={(item, layer) => {
                if (layer.value === 'pokemon') {
                  navigate(`/pokemon/${item.value}`)
                } else if (layer.value === 'type') {
                  navigate(`/?type=${encodeURIComponent(item.value)}`)
                } else if (layer.value === 'ability') {
                  openAbility(item.value)
                } else if (layer.value === 'move') {
                  const id = Number.parseInt(item.value, 10)
                  openMoveFromBridge(Number.isFinite(id) && id > 0 ? id : item.label)
                }
              }}
            />
          </div>

          {/* 顶栏右侧：全端统一 48px size="lg" 操作区；4 个导航项统一 xl(1280px) 展开文字 */}
          <div className="app-region-no-drag order-2 flex shrink-0 items-center gap-2 md:order-3">
            <div
              className={`hidden rounded-full transition-shadow duration-200 xl:flex ${
                isQuizActive
                  ? isDark
                    ? 'ring-2 ring-sky-300/85 shadow-[0_0_18px_rgba(56,189,248,0.42)]'
                    : 'ring-2 ring-amber-200/95 shadow-[0_0_16px_rgba(254,240,138,0.48)]'
                  : ''
              }`}
            >
              <GlassButton
                asChild
                size="lg"
                tint={isQuizActive ? 0.38 : 0.24}
                icon={<Gamepad2 />}
                iconPosition="start"
                style={quizActiveStyle}
                className={
                  isQuizActive
                    ? 'bg-amber-50/90 text-neutral-950 dark:bg-sky-500/40 dark:text-white data-[glass-tone=light]:text-neutral-950 data-[glass-tone=dark]:text-white'
                    : 'text-white'
                }
              >
                <Link
                  to="/quiz"
                  title="「我是谁？」小游戏"
                  aria-current={isQuizActive ? 'page' : undefined}
                >
                  我是谁？
                </Link>
              </GlassButton>
            </div>
            <div
              className={`flex rounded-full transition-shadow duration-200 xl:hidden ${
                isQuizActive
                  ? isDark
                    ? 'ring-2 ring-sky-300/85 shadow-[0_0_18px_rgba(56,189,248,0.42)]'
                    : 'ring-2 ring-amber-200/95 shadow-[0_0_16px_rgba(254,240,138,0.48)]'
                  : ''
              }`}
            >
              <GlassButton
                asChild
                size="lg"
                tint={isQuizActive ? 0.38 : 0.24}
                aria-label="进入「我是谁？」小游戏中心"
                style={quizActiveStyle}
                className={`w-12 !px-0 ${
                  isQuizActive
                    ? 'bg-amber-50/90 text-neutral-950 dark:bg-sky-500/40 dark:text-white data-[glass-tone=light]:text-neutral-950 data-[glass-tone=dark]:text-white'
                    : 'text-white'
                }`}
              >
                <Link
                  to="/quiz"
                  title="「我是谁？」小游戏"
                  aria-current={isQuizActive ? 'page' : undefined}
                >
                  <Gamepad2 />
                </Link>
              </GlassButton>
            </div>

            <div
              className={`hidden rounded-full transition-shadow duration-200 xl:flex ${
                isBattleActive
                  ? isDark
                    ? 'ring-2 ring-sky-300/85 shadow-[0_0_18px_rgba(56,189,248,0.42)]'
                    : 'ring-2 ring-amber-200/95 shadow-[0_0_16px_rgba(254,240,138,0.48)]'
                  : ''
              }`}
            >
              <GlassButton
                asChild
                size="lg"
                tint={isBattleActive ? 0.38 : 0.24}
                icon={<Shield />}
                iconPosition="start"
                style={battleActiveStyle}
                className={
                  isBattleActive
                    ? 'bg-amber-50/90 text-neutral-950 dark:bg-sky-500/40 dark:text-white data-[glass-tone=light]:text-neutral-950 data-[glass-tone=dark]:text-white'
                    : 'text-white'
                }
              >
                <Link
                  to="/battle"
                  title="对战工坊"
                  aria-current={isBattleActive ? 'page' : undefined}
                >
                  对战
                </Link>
              </GlassButton>
            </div>
            <div
              className={`flex rounded-full transition-shadow duration-200 xl:hidden ${
                isBattleActive
                  ? isDark
                    ? 'ring-2 ring-sky-300/85 shadow-[0_0_18px_rgba(56,189,248,0.42)]'
                    : 'ring-2 ring-amber-200/95 shadow-[0_0_16px_rgba(254,240,138,0.48)]'
                  : ''
              }`}
            >
              <GlassButton
                asChild
                size="lg"
                tint={isBattleActive ? 0.38 : 0.24}
                aria-label="进入对战工坊"
                style={battleActiveStyle}
                className={`w-12 !px-0 ${
                  isBattleActive
                    ? 'bg-amber-50/90 text-neutral-950 dark:bg-sky-500/40 dark:text-white data-[glass-tone=light]:text-neutral-950 data-[glass-tone=dark]:text-white'
                    : 'text-white'
                }`}
              >
                <Link
                  to="/battle"
                  title="对战工坊"
                  aria-current={isBattleActive ? 'page' : undefined}
                >
                  <Shield />
                </Link>
              </GlassButton>
            </div>

            <div
              className={`relative hidden rounded-full transition-shadow duration-200 xl:flex ${
                isMovesActive
                  ? isDark
                    ? 'ring-2 ring-sky-300/85 shadow-[0_0_18px_rgba(56,189,248,0.42)]'
                    : 'ring-2 ring-amber-200/95 shadow-[0_0_16px_rgba(254,240,138,0.48)]'
                  : ''
              }`}
            >
              <GlassButton
                asChild
                size="lg"
                tint={isMovesActive ? 0.38 : 0.24}
                icon={<Swords />}
                iconPosition="start"
                style={movesActiveStyle}
                className={
                  isMovesActive
                    ? 'bg-amber-50/90 text-neutral-950 dark:bg-sky-500/40 dark:text-white data-[glass-tone=light]:text-neutral-950 data-[glass-tone=dark]:text-white'
                    : 'text-white'
                }
              >
                <Link
                  to="/moves"
                  title="招式工坊"
                  aria-current={isMovesActive ? 'page' : undefined}
                >
                  招式
                </Link>
              </GlassButton>
              {draftMoveCount > 0 && (
                <span
                  aria-label={`反查草稿已选 ${draftMoveCount} 个招式`}
                  className="lg-num pointer-events-none absolute -top-1 -right-1 flex min-w-[18px] items-center justify-center rounded-full bg-amber-400 px-1 py-0 text-[10px] leading-[18px] font-bold text-neutral-950 shadow-sm"
                >
                  {draftMoveCount}
                </span>
              )}
            </div>
            <div
              className={`relative flex rounded-full transition-shadow duration-200 xl:hidden ${
                isMovesActive
                  ? isDark
                    ? 'ring-2 ring-sky-300/85 shadow-[0_0_18px_rgba(56,189,248,0.42)]'
                    : 'ring-2 ring-amber-200/95 shadow-[0_0_16px_rgba(254,240,138,0.48)]'
                  : ''
              }`}
            >
              <GlassButton
                asChild
                size="lg"
                tint={isMovesActive ? 0.38 : 0.24}
                aria-label={
                  draftMoveCount > 0
                    ? `进入招式工坊（草稿已选 ${draftMoveCount} 个招式）`
                    : '进入招式工坊'
                }
                style={movesActiveStyle}
                className={`w-12 !px-0 ${
                  isMovesActive
                    ? 'bg-amber-50/90 text-neutral-950 dark:bg-sky-500/40 dark:text-white data-[glass-tone=light]:text-neutral-950 data-[glass-tone=dark]:text-white'
                    : 'text-white'
                }`}
              >
                <Link
                  to="/moves"
                  title="招式工坊"
                  aria-current={isMovesActive ? 'page' : undefined}
                >
                  <Swords />
                </Link>
              </GlassButton>
              {draftMoveCount > 0 && (
                <span
                  aria-hidden
                  className="lg-num pointer-events-none absolute -top-1 -right-1 flex min-w-[18px] items-center justify-center rounded-full bg-amber-400 px-1 py-0 text-[10px] leading-[18px] font-bold text-neutral-950 shadow-sm"
                >
                  {draftMoveCount}
                </span>
              )}
            </div>

            <div className="hidden xl:flex">
              <GlassButton
                asChild
                size="lg"
                tint={0.24}
                icon={<GitCompareArrows />}
                iconPosition="start"
                className="text-white"
              >
                <Link to="/compare" title="双精灵对比">
                  对比{compareIds.length > 0 ? ` (${compareIds.length}/2)` : ''}
                </Link>
              </GlassButton>
            </div>
            <div className="relative flex xl:hidden">
              <GlassButton
                asChild
                size="lg"
                tint={0.24}
                aria-label={`进入双精灵对比（已选 ${compareIds.length} 只）`}
                className="w-12 !px-0 text-white"
              >
                <Link to="/compare" title="双精灵对比">
                  <GitCompareArrows />
                </Link>
              </GlassButton>
              {compareIds.length > 0 && (
                <span
                  aria-hidden
                  className="lg-num pointer-events-none absolute -top-1 -right-1 flex min-w-[18px] items-center justify-center rounded-full bg-sky-300 px-1 py-0 text-[10px] leading-[18px] font-bold text-neutral-950 shadow-sm"
                >
                  {compareIds.length}
                </span>
              )}
            </div>

            <GlassDialog open={cacheOpen} onOpenChange={setCacheOpen} dismissible={!importingPack}>
              <GlassDialogTrigger
                size="lg"
                tint={0.24}
                aria-label="离线图片包与本地缓存"
                className="w-12 !px-0 text-white"
              >
                <Database />
              </GlassDialogTrigger>
              <GlassDialogContent
                tint={isDark ? 0.84 : 0.92}
                optics={dialogOptics}
                className={isDark ? 'text-white' : 'text-neutral-900'}
              >
                <GlassDialogTitle className="text-neutral-900 dark:text-white">
                  离线图片包与本地缓存
                </GlassDialogTitle>
                <GlassDialogDescription className="text-neutral-600 dark:text-slate-300">
                  命中本地图包零延迟离线加载，缺失项自动走在线加载，互不影响。
                </GlassDialogDescription>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".zip,application/zip"
                  className="sr-only"
                  aria-hidden="true"
                  tabIndex={-1}
                  onChange={(e) => void handleFileChange(e)}
                />

                <div className="flex min-h-0 flex-col gap-3 overflow-y-auto py-1">
                  {/* 区块 1：离线图片导入包 */}
                  <section className="flex flex-col gap-2.5 rounded-2xl border border-neutral-200/90 bg-white/85 p-3.5 text-sm text-neutral-900 dark:border-white/12 dark:bg-white/[0.06] dark:text-white">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <FolderArchive className="size-4 text-sky-600 dark:text-sky-400" />
                        离线图片导入包
                      </span>
                      <div className="flex items-center gap-1.5">
                        {packStats?.hasPack && packStats.lastManifest?.includesForms && (
                          <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-medium text-sky-900 dark:bg-sky-500/20 dark:text-sky-200">
                            已含全形态立绘
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            packStats?.hasPack
                              ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200'
                              : 'bg-neutral-200 text-neutral-800 dark:bg-white/12 dark:text-slate-200'
                          }`}
                        >
                          {cacheLoading ? '检测中…' : packStats?.hasPack ? '已就绪' : '未导入'}
                        </span>
                      </div>
                    </div>

                    {packStats?.hasPack ? (
                      <div className="flex flex-col gap-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-neutral-600 dark:text-slate-300">图包名称</span>
                          <span className="truncate font-medium">
                            {packStats.packName || '离线图片包'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-neutral-600 dark:text-slate-300">已导入数量</span>
                          <span className="lg-num font-semibold">
                            {packStats.fileCount} 张
                            {variantCountSummary ? ` · ${variantCountSummary}` : ''}
                          </span>
                        </div>
                        {packStats.lastManifest?.includesForms && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-neutral-600 dark:text-slate-300">多形态立绘</span>
                            <span className="lg-num font-medium text-sky-800 dark:text-sky-300">
                              {packStats.lastManifest.formMediaIdsCount ?? 0} 种形态 ·{' '}
                              {packStats.lastManifest.formFileCount ?? 0} 张图
                            </span>
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-neutral-600 dark:text-slate-300">占用空间</span>
                          <span className="lg-num font-semibold">
                            {formatBytes(packStats.totalBytes)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-neutral-600 dark:text-slate-300">导入时间</span>
                          <span className="lg-num text-neutral-700 dark:text-slate-200">
                            {formatImportedAt(packStats.importedAt)}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs leading-relaxed text-neutral-600 dark:text-slate-300">
                        导入全世代 .zip 图片包后，浏览图鉴与 7 标签详情页将直接读取本地资源，无需反复联网。
                      </p>
                    )}

                    {/* 实时导入进度条 */}
                    {importProgress && importProgress.phase !== 'idle' && (
                      <div className="flex flex-col gap-1.5 rounded-xl border border-neutral-200 bg-neutral-100/90 p-2.5 text-xs text-neutral-800 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-100">
                        <div className="flex items-center justify-between gap-2 font-medium">
                          <span>{getPhaseLabel(importProgress.phase)}</span>
                          <span className="lg-num">{progressPercent}%</span>
                        </div>
                        <div
                          className="h-2 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-white/12"
                          role="progressbar"
                          aria-label="离线图片包导入进度"
                          aria-valuenow={progressPercent}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <div
                            className={`h-full rounded-full ${
                              importProgress.phase === 'error'
                                ? 'bg-rose-500'
                                : importProgress.phase === 'done'
                                  ? 'bg-emerald-500'
                                  : 'bg-sky-500'
                            }`}
                            style={{ width: `${Math.max(importProgress.phase === 'uploading' || importProgress.phase === 'scanning' ? 12 : 0, progressPercent)}%` }}
                          />
                        </div>
                        <div className="lg-num flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px] text-neutral-600 dark:text-slate-300">
                          <span>
                            已导入 {importProgress.imported}
                            {importProgress.total > 0 ? ` / ${importProgress.total}` : ''} · 跳过{' '}
                            {importProgress.skipped}
                          </span>
                          <span>{formatBytes(importProgress.bytesWritten)}</span>
                        </div>
                        {importProgress.error && (
                          <p className="text-[11px] text-rose-600 dark:text-rose-400">
                            {importProgress.error}
                          </p>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <GlassButton
                        size="md"
                        material="tinted"
                        disabled={importingPack || removingPack}
                        className="bg-sky-600 text-white"
                        icon={<Upload />}
                        iconPosition="start"
                        onClick={() => void handleImportClick()}
                      >
                        {importingPack ? '导入中…' : '一键导入图片包'}
                      </GlassButton>
                      {packStats?.hasPack && (
                        <GlassButton
                          size="md"
                          material="tinted"
                          disabled={importingPack || removingPack}
                          className="border border-neutral-300 bg-white text-neutral-900 dark:border-white/15 dark:bg-slate-700 dark:text-white"
                          icon={<Trash2 />}
                          iconPosition="start"
                          onClick={() => void handleRemovePack()}
                        >
                          {removingPack ? '移除中…' : '移除离线包'}
                        </GlassButton>
                      )}
                    </div>
                  </section>

                  {/* 区块 2：在线按需缓存 */}
                  <section className="flex flex-col gap-2 rounded-2xl border border-neutral-200/90 bg-white/85 p-3.5 text-sm text-neutral-900 dark:border-white/12 dark:bg-white/[0.06] dark:text-white">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">在线按需缓存</span>
                      <span className="text-[11px] text-neutral-600 dark:text-slate-300">
                        {cacheStats?.source === 'proxy'
                          ? '本地磁盘代理'
                          : cacheStats?.source === 'browser'
                            ? '浏览器 Cache Storage'
                            : '按需缓存'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-neutral-600 dark:text-slate-300">已缓存文件</span>
                      <span className="lg-num font-semibold">
                        {cacheLoading ? '读取中…' : `${cacheStats?.fileCount ?? 0} 个`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-neutral-600 dark:text-slate-300">占用空间</span>
                      <span className="lg-num font-semibold">
                        {cacheLoading ? '计算中…' : formatBytes(cacheStats?.totalBytes ?? 0)}
                      </span>
                    </div>
                    {cacheStats?.cacheDir && (
                      <p className="break-all text-[11px] text-neutral-500 dark:text-slate-400">
                        目录：{cacheStats.cacheDir}
                      </p>
                    )}
                    <div className="flex items-center justify-between gap-3 pt-1">
                      <span className="text-[11px] text-neutral-600 dark:text-slate-300">
                        仅清理在线缓存，不影响离线图片包
                      </span>
                      <GlassButton
                        size="md"
                        material="tinted"
                        disabled={importingPack || clearingCache}
                        className="border border-neutral-300 bg-white text-neutral-900 dark:border-white/15 dark:bg-slate-700 dark:text-white"
                        onClick={() => void handleClearCache()}
                      >
                        {clearingCache ? '清空中…' : '清空在线缓存'}
                      </GlassButton>
                    </div>
                  </section>

                  {/* 区块 3：夜间观测模式开关 */}
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-neutral-200/90 bg-white/85 px-3.5 py-2.5 text-neutral-900 dark:border-white/12 dark:bg-white/[0.06] dark:text-white">
                    <Switch
                      label="夜间观测模式"
                      description="黑曜石机身与深空灰数据屏"
                      checked={isDark}
                      onChange={(checked) => setTheme(checked ? 'dark' : 'light')}
                    />
                  </div>
                </div>

                <GlassDialogFooter>
                  <GlassDialogClose disabled={importingPack}>关闭</GlassDialogClose>
                </GlassDialogFooter>
              </GlassDialogContent>
            </GlassDialog>

            <GlassButton
              size="lg"
              tint={0.24}
              aria-label={isDark ? '切换到浅色经典红白机身' : '切换到夜间黑曜石机身'}
              className="w-12 !px-0 text-white"
              onClick={() => toggleTheme()}
            >
              {isDark ? <Sun /> : <Moon />}
            </GlassButton>
          </div>
        </header>

        {/* 数据主屏幕：真实 DOM 细线网格底纹，供透明玻璃折射 */}
        <main className="dex-grid-surface relative flex flex-1 flex-col rounded-b-[26px] text-[var(--dex-text)]">
          {/* 顶部装饰细凹槽线条（纯 DOM 色条，无伪元素/阴影依赖） */}
          <div aria-hidden className="flex items-center justify-between px-4 pt-2 sm:px-6">
            <span className="h-1 w-16 rounded-full bg-black/10 dark:bg-white/10" />
            <span className="text-[10px] font-semibold tracking-[0.2em] text-[var(--dex-text-muted)] uppercase">
              NATIONAL POKÉDEX · GEN 1–9
            </span>
            <span className="h-1 w-16 rounded-full bg-black/10 dark:bg-white/10" />
          </div>

          <div className="mx-auto w-full max-w-[1380px] flex-1 px-3 py-4 sm:px-5 sm:py-5 lg:px-6">
            {children}
          </div>

          <footer className="mt-auto border-t border-[var(--dex-border)] px-4 py-3 text-center text-xs text-[var(--dex-text-muted)] sm:px-6">
            数据源自本地神奇宝贝百科离线归档（2026-09-27）· 支持离线图片包导入与在线按需缓存
          </footer>
        </main>
      </div>

      {/* 全应用唯一通知挂载点 */}
      <GlassToaster
        title="图鉴通知"
        aria-label="图鉴通知"
        labels={{ less: '收起', clear: '清空' }}
      />
    </div>
  )
}
