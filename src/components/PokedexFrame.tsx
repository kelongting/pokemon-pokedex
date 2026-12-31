import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import { flushSync } from 'react-dom'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  ArchiveRestore,
  ArrowLeft,
  Backpack,
  BookMarked,
  BookOpen,
  Box,
  Calculator,
  Compass,
  Crosshair,
  Crown,
  Database,
  Disc3,
  Egg,
  FolderArchive,
  Gamepad2,
  GitBranch,
  GitCompareArrows,
  Grid3x3,
  Layers,
  LayoutGrid,
  Map as MapIcon,
  MapPin,
  Moon,
  Palette,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Swords,
  Target,
  Trash2,
  Trophy,
  Upload,
  Zap,
} from 'lucide-react'
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
} from '@/components/liquid-glass'
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog'
import {
  GlassMenu,
  GlassMenuContent,
  GlassMenuGroup,
  GlassMenuItem,
  GlassMenuLabel,
  GlassMenuSeparator,
  GlassMenuTrigger,
} from '@/components/liquid-glass/glass-menu'
import {
  GlassPopover,
  GlassPopoverContent,
  GlassPopoverTrigger,
} from '@/components/liquid-glass/glass-popover'
import { GlassSearch, type GlassSearchLayer } from '@/components/liquid-glass/glass-search'
import { sweepFrom, sweepPage } from '@/components/liquid-glass/glass-sweep'
import { GlassToast, GlassToaster, toast } from '@/components/liquid-glass/glass-toast'
import { isPokeballToastMeta, PokeballCatchBadge } from '@/components/PokeballCatchBadge'
import { useAbilityDialog } from '@/components/AbilityDetailDialog'
import { AndroidBottomNav } from '@/components/AndroidBottomNav'
import { AndroidGlobalSearchOverlay } from '@/components/AndroidGlobalSearchOverlay'
import { useAudioActivity } from '@/components/AudioControls'
import { BackupRestoreDialog } from '@/components/BackupRestoreDialog'
import { useItemDialog } from '@/components/ItemDetailDialog'
import { ItemIcon } from '@/components/ItemIcon'
import { SkinGalleryDialog } from '@/components/SkinGalleryDialog'
import { SkinPokeballBadge } from '@/components/SkinPokeballBadge'
import { TypeIcon } from '@/components/TypeIcon'
import { useNatureDialog } from '@/components/NatureMatrixDialog'
import { isLightweightGlassActive } from '@/lib/androidPrefs'
import { OPEN_BACKUP_DIALOG_EVENT } from '@/lib/backupManager'
import { isAndroidApp } from '@/lib/platform'
import { getSkinDefinition, type SkinDefinition } from '@/lib/skins'
import {
  NAV_COMMAND_ITEMS,
  NAV_ENTRIES,
  NAV_GROUPS,
  isNavEntryActive,
  isSubLinkActive,
  resolveRouteLocation,
  searchNavCommands,
  type NavActionId,
  type NavIconKey,
} from '@/config/navigation'
import { useTheme } from '@/hooks/useTheme'
import { useTrainerProgress } from '@/hooks/useTrainerProgress'
import { loadMovesList, normalizeZhKey } from '@/lib/dataLoader'
import {
  getSharedDraftMoveCount,
  MOVES_DRAFT_UPDATED_EVENT,
  openMoveFromBridge,
} from '@/lib/encyclopediaBridge'
import {
  ITEM_CATEGORY_LABELS,
  getCachedItemsDataset,
  getCachedTmCatalogDataset,
  loadItemsDataset,
  loadTmCatalogDataset,
  scoreItemSearch,
  scoreTmSearch,
  type ItemEntry,
  type TmCatalogEntry,
} from '@/lib/itemsLoader'
import {
  clearLocalCache,
  clearMediaPack,
  formatBytes,
  getCacheStats,
  getMediaPackStats,
  importMediaPackFromBrowserFile,
  importMediaPackViaElectron,
} from '@/lib/mediaCache'
import {
  getCachedLocationsIndex,
  loadLocationsIndex,
  searchLocations,
} from '@/lib/locationsLoader'
import {
  getCachedWikiIndex,
  getWikiCategoryMeta,
  loadWikiIndex,
  searchWikiIndex,
} from '@/lib/wikiLoader'
import { matchPinyinScore } from '@/lib/pinyinMatch'
import {
  buildFormDetailUrl,
  collectAbilityFormCounts,
  matchTextNormalized,
  searchPokemonForms,
} from '@/lib/pokemonSearch'
import { ALL_TYPES } from '@/lib/typeColors'
import type { CoordinateType, LocationsIndexDataset } from '@/types/location'
import type { WikiIndexDataset } from '@/types/wiki'
import type {
  CacheStats,
  MediaPackImportProgress,
  MediaPackStats,
  MoveEntryDict,
  PokemonIndexItem,
} from '@/types/pokemon'

export const OPEN_MEDIA_DIALOG_EVENT = 'pokedex:open-media-dialog'
export const OPEN_SKIN_GALLERY_EVENT = 'pokedex:open-skin-gallery'
export { OPEN_BACKUP_DIALOG_EVENT }

const ANDROID_TOP_LEVEL_PATHS = new Set(['/', '/tools', '/collection', '/settings'])

interface PokedexFrameProps {
  indexItems: PokemonIndexItem[]
  isLoadingData?: boolean
  children: ReactNode
}

const TYPE_EN_MAP: Record<string, string> = {
  一般: 'normal',
  火: 'fire',
  水: 'water',
  电: 'electric',
  草: 'grass',
  冰: 'ice',
  格斗: 'fighting',
  毒: 'poison',
  地面: 'ground',
  飞行: 'flying',
  超能力: 'psychic',
  虫: 'bug',
  岩石: 'rock',
  幽灵: 'ghost',
  龙: 'dragon',
  恶: 'dark',
  钢: 'steel',
  妖精: 'fairy',
}

const TM_QUERY_HINT_RE =
  /^(?:tm|tr|hm)\s*0*\d+$|^(?:招式学习器|招式记录|招式纪录|秘传学习器)\s*0*\d*$/i

const LOCATION_COORD_LABELS: Readonly<Record<CoordinateType, string>> = {
  exact_polygon: '精确热区',
  exact_point: '精确坐标',
  parent_inherited: '父地点定位',
  region_only: '地区总图',
}

const MEDIA_PACK_VARIANT_LABELS: Readonly<
  Record<string, { label: string; unit: '张' | '条' }>
> = {
  artwork: { label: '官方立绘', unit: '张' },
  'artwork-shiny': { label: '闪光立绘', unit: '张' },
  home: { label: 'HOME 立绘', unit: '张' },
  'home-shiny': { label: 'HOME 闪光', unit: '张' },
  'home-female': { label: 'HOME 雌性', unit: '张' },
  showdown: { label: 'Showdown 动图', unit: '张' },
  'showdown-shiny': { label: 'Showdown 闪光', unit: '张' },
  'sprite-gen1': { label: 'Gen 1 点阵', unit: '张' },
  'sprite-gen2': { label: 'Gen 2 点阵', unit: '张' },
  'sprite-gen3': { label: 'Gen 3 点阵', unit: '张' },
  'sprite-gen4': { label: 'Gen 4 点阵', unit: '张' },
  'sprite-gen5': { label: 'Gen 5 动图', unit: '张' },
  'sprite-gen6': { label: 'Gen 6 图标', unit: '张' },
  'sprite-gen7': { label: 'Gen 7 图标', unit: '张' },
  'sprite-gen8': { label: 'Gen 8 图标', unit: '张' },
  'cry-latest': { label: '现代叫声', unit: '条' },
  'cry-legacy': { label: '经典叫声', unit: '条' },
  trainer: { label: '训练家立绘', unit: '张' },
  badge: { label: '道馆徽章', unit: '张' },
  item: { label: '道具图标', unit: '张' },
  'location-map': { label: '地点原版定位图', unit: '张' },
  'location-scene': { label: '地点游戏实景图', unit: '张' },
}

const MEDIA_PACK_VARIANT_ORDER: readonly string[] = [
  'artwork',
  'artwork-shiny',
  'home',
  'home-shiny',
  'home-female',
  'showdown',
  'showdown-shiny',
  'item',
  'trainer',
  'badge',
  'location-map',
  'location-scene',
  'cry-latest',
  'cry-legacy',
  'sprite-gen8',
  'sprite-gen7',
  'sprite-gen6',
  'sprite-gen5',
  'sprite-gen4',
  'sprite-gen3',
  'sprite-gen2',
  'sprite-gen1',
]

function renderNavIcon(icon: NavIconKey, className = 'size-4'): ReactNode {
  switch (icon) {
    case 'book-open':
      return <BookOpen className={className} />
    case 'swords':
      return <Swords className={className} />
    case 'sparkles':
      return <Sparkles className={className} />
    case 'backpack':
      return <Backpack className={className} />
    case 'git-branch':
      return <GitBranch className={className} />
    case 'grid-3x3':
      return <Grid3x3 className={className} />
    case 'shield':
      return <Shield className={className} />
    case 'layers':
      return <Layers className={className} />
    case 'egg':
      return <Egg className={className} />
    case 'git-compare':
      return <GitCompareArrows className={className} />
    case 'target':
      return <Target className={className} />
    case 'map':
      return <MapIcon className={className} />
    case 'gamepad':
      return <Gamepad2 className={className} />
    case 'archive-restore':
      return <ArchiveRestore className={className} />
    case 'database':
      return <Database className={className} />
    case 'trophy':
      return <Trophy className={className} />
    case 'crosshair':
      return <Crosshair className={className} />
    case 'crown':
      return <Crown className={className} />
    case 'disc':
      return <Disc3 className={className} />
    case 'box':
      return <Box className={className} />
    case 'calculator':
      return <Calculator className={className} />
    case 'palette':
      return <Palette className={className} />
    case 'compass':
      return <Compass className={className} />
    case 'book-marked':
      return <BookMarked className={className} />
  }
}

function getNavIconTint(icon: NavIconKey, isDark: boolean): string {
  switch (icon) {
    case 'book-open':
      return isDark ? 'bg-rose-400/22 text-rose-200' : 'bg-rose-500/15 text-rose-700'
    case 'swords':
      return isDark ? 'bg-orange-400/22 text-orange-200' : 'bg-orange-500/15 text-orange-700'
    case 'sparkles':
      return isDark ? 'bg-sky-400/22 text-sky-200' : 'bg-sky-500/15 text-sky-700'
    case 'book-marked':
      return isDark ? 'bg-indigo-400/22 text-indigo-200' : 'bg-indigo-500/15 text-indigo-700'
    case 'backpack':
      return isDark ? 'bg-amber-400/22 text-amber-200' : 'bg-amber-500/15 text-amber-800'
    case 'git-branch':
      return isDark ? 'bg-fuchsia-400/22 text-fuchsia-200' : 'bg-fuchsia-500/15 text-fuchsia-700'
    case 'grid-3x3':
      return isDark ? 'bg-emerald-400/22 text-emerald-200' : 'bg-emerald-500/15 text-emerald-700'
    case 'shield':
      return isDark ? 'bg-indigo-400/24 text-indigo-200' : 'bg-indigo-500/15 text-indigo-700'
    case 'layers':
      return isDark ? 'bg-amber-400/22 text-amber-200' : 'bg-amber-500/15 text-amber-800'
    case 'egg':
      return isDark ? 'bg-lime-400/22 text-lime-200' : 'bg-lime-500/15 text-lime-800'
    case 'git-compare':
      return isDark ? 'bg-cyan-400/22 text-cyan-200' : 'bg-cyan-500/15 text-cyan-700'
    case 'target':
      return isDark ? 'bg-red-400/22 text-red-200' : 'bg-red-500/15 text-red-700'
    case 'map':
      return isDark ? 'bg-blue-400/22 text-blue-200' : 'bg-blue-500/15 text-blue-700'
    case 'compass':
      return isDark ? 'bg-teal-400/22 text-teal-200' : 'bg-teal-500/15 text-teal-700'
    case 'gamepad':
      return isDark ? 'bg-violet-400/22 text-violet-200' : 'bg-violet-500/15 text-violet-700'
    case 'archive-restore':
      return isDark ? 'bg-teal-400/22 text-teal-200' : 'bg-teal-500/15 text-teal-700'
    default:
      return isDark ? 'bg-white/15 text-white' : 'bg-neutral-500/15 text-neutral-700'
  }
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

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (target.isContentEditable) return true
  return Boolean(target.closest('[contenteditable="true"]'))
}

export function PokedexFrame({ indexItems, isLoadingData = false, children }: PokedexFrameProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const {
    isDark,
    skin,
    setSkin,
    getPreferredSkinForPolarity,
    dialogOptics,
    searchOptics,
  } = useTheme()
  const { compareIds } = useTrainerProgress()
  const { openAbility } = useAbilityDialog()
  const { openItem } = useItemDialog()
  const { openNatureMatrix } = useNatureDialog()
  const audioActivity = useAudioActivity()

  const routeLoc = useMemo(
    () => resolveRouteLocation(location.pathname, location.search),
    [location.pathname, location.search],
  )
  const isBattleActive = location.pathname === '/battle' || location.pathname.startsWith('/battle/')
  const isMovesActive = location.pathname === '/moves' || location.pathname.startsWith('/moves/')
  const isLauncherActive = routeLoc.isLauncherPage

  const searchContainerRef = useRef<HTMLDivElement>(null)
  const headerRightControlsRef = useRef<HTMLDivElement>(null)
  const launcherScrollRef = useRef<HTMLDivElement>(null)
  const launcherScrollTimerRef = useRef<number | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const movesCacheRef = useRef<MoveEntryDict[] | null>(null)

  const [movesPool, setMovesPool] = useState<MoveEntryDict[]>([])
  const [activeSearchLayer, setActiveSearchLayer] = useState<string | null>(null)
  const [searchSummonTick, setSearchSummonTick] = useState(0)
  const [searchHighlight, setSearchHighlight] = useState(false)
  const searchHighlightTimerRef = useRef<number | null>(null)
  const [draftMoveCount, setDraftMoveCount] = useState<number>(() => getSharedDraftMoveCount())
  const [launcherOpen, setLauncherOpen] = useState(false)
  const [skinGalleryOpen, setSkinGalleryOpen] = useState(false)
  const [backupOpen, setBackupOpen] = useState(false)
  const [cacheOpen, setCacheOpen] = useState(false)
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null)
  const [packStats, setPackStats] = useState<MediaPackStats | null>(null)
  const [cacheLoading, setCacheLoading] = useState(false)
  const [importingPack, setImportingPack] = useState(false)
  const [clearingCache, setClearingCache] = useState(false)
  const [removingPack, setRemovingPack] = useState(false)
  const [removePackConfirmOpen, setRemovePackConfirmOpen] = useState(false)
  const [androidSearchOpen, setAndroidSearchOpen] = useState(false)
  const [importProgress, setImportProgress] = useState<MediaPackImportProgress | null>(null)

  const isAndroid = isAndroidApp()
  const isMacPlatform =
    typeof navigator !== 'undefined' && /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent)
  const isMacElectron =
    typeof window !== 'undefined' && window.electronAPI?.platform === 'darwin'
  const canUseElectronImport =
    typeof window !== 'undefined' && typeof window.electronAPI?.pickAndImportMediaPack === 'function'

  const cleanPathname = location.pathname.replace(/\/+$/, '') || '/'
  const isAndroidTopLevel = ANDROID_TOP_LEVEL_PATHS.has(cleanPathname)

  useEffect(() => {
    setAndroidSearchOpen(false)
    setActiveSearchLayer(null)
  }, [location.pathname, location.search])

  const isLensActive =
    isLoadingData ||
    importingPack ||
    audioActivity.scanning ||
    audioActivity.speaking ||
    audioActivity.playingCryId !== null

  const isLightHeader = skin.headerInk === 'dark'
  const nextPolarityTarget = getSkinDefinition(
    getPreferredSkinForPolarity(isDark ? 'light' : 'dark'),
  )

  const runSkinSweep = useCallback(
    (targetSkin: SkinDefinition, triggerEl: Element | null, change: () => void) => {
      if (isAndroid || isLightweightGlassActive() || !triggerEl) {
        change()
        return
      }
      const started = sweepPage({
        ...sweepFrom(triggerEl, 'center'),
        under: null,
        from: 'center',
        colors: targetSkin.sweepColors,
        work: Promise.resolve(),
        change: () => {
          flushSync(change)
        },
      })
      if (!started) {
        change()
      }
    },
    [isAndroid],
  )

  const handleQuickPolarityToggle = useCallback(
    (triggerEl?: Element | null) => {
      const targetSkin = getSkinDefinition(
        getPreferredSkinForPolarity(isDark ? 'light' : 'dark'),
      )
      runSkinSweep(
        targetSkin,
        triggerEl ?? headerRightControlsRef.current,
        () => {
          setSkin(targetSkin.id)
        },
      )
    },
    [getPreferredSkinForPolarity, isDark, runSkinSweep, setSkin],
  )

  const handleConfirmSkinFromGallery = useCallback(
    (appliedSkin: SkinDefinition) => {
      runSkinSweep(appliedSkin, headerRightControlsRef.current, () => {
        setSkinGalleryOpen(false)
      })
    },
    [runSkinSweep],
  )

  const triggerNavAction = useCallback(
    (actionId: NavActionId) => {
      setLauncherOpen(false)
      switch (actionId) {
        case 'open-nature-matrix':
          openNatureMatrix()
          break
        case 'open-backup-restore':
          setBackupOpen(true)
          break
        case 'open-media-cache':
          if (isAndroidApp()) {
            navigate('/settings')
          } else {
            setCacheOpen(true)
          }
          break
        case 'open-skin-gallery':
          setSkinGalleryOpen(true)
          break
      }
    },
    [openNatureMatrix],
  )

  const handleLauncherNavigate = useCallback(
    (to: string) => {
      setLauncherOpen(false)
      navigate(to)
    },
    [navigate],
  )

  // 探索弹窗滚动时浮现微滚动条，停止滚动 850ms 后柔和隐藏
  const handleLauncherScroll = useCallback(() => {
    const el = launcherScrollRef.current
    if (!el) return
    if (el.dataset.scrolling !== 'true') {
      el.dataset.scrolling = 'true'
    }
    if (launcherScrollTimerRef.current !== null) {
      window.clearTimeout(launcherScrollTimerRef.current)
    }
    launcherScrollTimerRef.current = window.setTimeout(() => {
      if (launcherScrollRef.current) {
        delete launcherScrollRef.current.dataset.scrolling
      }
      launcherScrollTimerRef.current = null
    }, 850)
  }, [])

  useEffect(() => {
    if (launcherOpen) return
    if (launcherScrollTimerRef.current !== null) {
      window.clearTimeout(launcherScrollTimerRef.current)
      launcherScrollTimerRef.current = null
    }
  }, [launcherOpen])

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
    const onOpenMedia = () => {
      if (isAndroidApp()) {
        navigate('/settings')
        return
      }
      setCacheOpen(true)
    }
    const onOpenBackup = () => setBackupOpen(true)
    const onOpenSkin = () => setSkinGalleryOpen(true)
    window.addEventListener(OPEN_MEDIA_DIALOG_EVENT, onOpenMedia)
    window.addEventListener(OPEN_BACKUP_DIALOG_EVENT, onOpenBackup)
    window.addEventListener(OPEN_SKIN_GALLERY_EVENT, onOpenSkin)
    return () => {
      window.removeEventListener(OPEN_MEDIA_DIALOG_EVENT, onOpenMedia)
      window.removeEventListener(OPEN_BACKUP_DIALOG_EVENT, onOpenBackup)
      window.removeEventListener(OPEN_SKIN_GALLERY_EVENT, onOpenSkin)
    }
  }, [navigate])

  // 全局 ⌘K / Ctrl+K（任意焦点可用）与单键 /（非输入态可用）唤起顶栏全局搜索
  useEffect(() => {
    const onGlobalKeyDown = (event: KeyboardEvent) => {
      const container = searchContainerRef.current
      const input = container?.querySelector<HTMLInputElement>('input')
      if (!container || !input) return
      // 模态弹窗打开使背景 inert 时不抢占键盘事件
      if (input.closest('[inert]')) return

      const isModK =
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        (event.key.toLowerCase() === 'k' || event.code === 'KeyK')

      const isSlash =
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey &&
        !event.isComposing &&
        event.key === '/' &&
        !isEditableElement(event.target) &&
        !document.querySelector('[role="dialog"][data-state="open"], [aria-modal="true"]')

      if (!isModK && !isSlash) return

      event.preventDefault()
      event.stopPropagation()
      setLauncherOpen(false)

      const rect = container.getBoundingClientRect()
      if (rect.top < 0 || rect.bottom > window.innerHeight) {
        container.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      }

      setSearchSummonTick((tick) => tick + 1)
      setSearchHighlight(true)
      if (searchHighlightTimerRef.current !== null) {
        window.clearTimeout(searchHighlightTimerRef.current)
      }
      searchHighlightTimerRef.current = window.setTimeout(() => {
        setSearchHighlight(false)
        searchHighlightTimerRef.current = null
      }, 680)
    }

    window.addEventListener('keydown', onGlobalKeyDown, { capture: true })
    return () => {
      window.removeEventListener('keydown', onGlobalKeyDown, { capture: true })
      if (searchHighlightTimerRef.current !== null) {
        window.clearTimeout(searchHighlightTimerRef.current)
        searchHighlightTimerRef.current = null
      }
    }
  }, [])

  const handleSearchContainerKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape') return
    // GlassSearch 会在有查询词或单层选中时 preventDefault 清空输入；空框时再次按 Esc 失焦收起
    if (!event.defaultPrevented && event.target instanceof HTMLElement) {
      event.target.blur()
    }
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

  // 严格按需懒加载：仅首次搜索「道具 / TM」时加载，零阻塞首页首屏
  const ensureItemsAndTmLoaded = useCallback(async (): Promise<{
    items: ItemEntry[]
    tms: TmCatalogEntry[]
  }> => {
    const cachedItems = getCachedItemsDataset()
    const cachedTms = getCachedTmCatalogDataset()
    if (cachedItems && cachedTms) {
      return { items: cachedItems.items, tms: cachedTms.entries }
    }
    const [itemsRes, tmRes] = await Promise.allSettled([
      cachedItems ? Promise.resolve(cachedItems) : loadItemsDataset(),
      cachedTms ? Promise.resolve(cachedTms) : loadTmCatalogDataset(),
    ])
    return {
      items: itemsRes.status === 'fulfilled' ? itemsRes.value.items : [],
      tms: tmRes.status === 'fulfilled' ? tmRes.value.entries : [],
    }
  }, [])

  // 严格按需懒加载：仅搜索框首次聚焦或输入非空关键词时加载地点索引，首屏零请求且不预载地区分片
  const ensureLocationsLoaded = useCallback(async (): Promise<LocationsIndexDataset | null> => {
    const cached = getCachedLocationsIndex()
    if (cached) return cached
    try {
      return await loadLocationsIndex()
    } catch {
      return null
    }
  }, [])

  // 严格按需懒加载：仅搜索框首次聚焦或输入非空关键词时加载知识百科索引，首屏零请求
  const ensureWikiLoaded = useCallback(async (): Promise<WikiIndexDataset | null> => {
    const cached = getCachedWikiIndex()
    if (cached) return cached
    try {
      return await loadWikiIndex()
    } catch {
      return null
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

  const abilityPool = useMemo(() => collectAbilityFormCounts(indexItems), [indexItems])
  const commandById = useMemo(
    () => new Map(NAV_COMMAND_ITEMS.map((item) => [item.id, item])),
    [],
  )

  const formKindTag = (kind: string): string => {
    switch (kind) {
      case 'mega':
        return '超级进化'
      case 'gmax':
        return '超极巨化'
      case 'primal':
        return '原始回归'
      case 'regional':
        return '地区形态'
      case 'form':
        return '形态变化'
      default:
        return ''
    }
  }

  // 8 层结构：前 4 层对应 4 颗搜索液滴（不挤压宽度），第 5–8 层「功能直达」「道具 / TM」「地区地图 · 地点」「知识百科」静默参与输入匹配与 chip 筛选
  const searchLayers = useMemo<GlassSearchLayer[]>(() => {
    const isSinglePokemon = activeSearchLayer === 'pokemon'
    const isSingleAbility = activeSearchLayer === 'ability'
    const isSingleMove = activeSearchLayer === 'move'
    const isSingleCommand = activeSearchLayer === 'command'
    const isSingleItem = activeSearchLayer === 'item'
    const isSingleLocation = activeSearchLayer === 'location'
    const isSingleWiki = activeSearchLayer === 'wiki'

    return [
      {
        value: 'pokemon',
        label: '宝可梦',
        icon: <Search className="size-4" />,
        search: async (query, signal) => {
          const q = query.trim()
          if (!q || signal.aborted) return []

          const hits = searchPokemonForms(indexItems, q, { limit: isSinglePokemon ? 18 : 8 })
          return hits.map(({ entry }) => {
            const kindLabel = entry.isDefault
              ? entry.originRegion
              : formKindTag(entry.formKind) || entry.originRegion
            const bstText = entry.baseStats?.total ? `种族 ${entry.baseStats.total}` : ''
            const descParts = [
              entry.isDefault ? entry.nameEn : entry.slug || entry.nameEn,
              entry.types.join('/'),
              bstText,
              kindLabel,
            ].filter(Boolean)
            return {
              value: `${entry.paddedId}:${entry.formKey}`,
              label: `${entry.dexNumber} ${entry.displayName}`,
              description: descParts.join(' · '),
              keywords: [
                entry.nameZh,
                entry.displayName,
                entry.formName,
                entry.nameJa,
                entry.nameEn,
                entry.slug,
                entry.paddedId,
                String(entry.id),
                ...entry.types,
                ...entry.allAbilities,
                q,
              ].filter(Boolean),
            }
          })
        },
      },
      {
        value: 'type',
        label: '属性',
        icon: <Sparkles className="size-4" />,
        search: async (query, signal) => {
          if (signal.aborted) return []
          const q = query.trim()
          const qLower = q.toLowerCase()
          const qNorm = normalizeZhKey(q)

          const scored = ALL_TYPES.map((t, idx) => {
            if (!q) return { type: t, score: 100 - idx }
            const tNorm = normalizeZhKey(t)
            const tEn = TYPE_EN_MAP[t] ?? ''
            let score = 0
            if (tNorm === qNorm || `${tNorm}属性` === qNorm || tEn === qLower) {
              score = 120
            } else if (
              (qNorm && `${tNorm}属性`.startsWith(qNorm)) ||
              (tEn && tEn.startsWith(qLower))
            ) {
              score = 100
            } else if (
              (qNorm && `${tNorm}属性`.includes(qNorm)) ||
              (tEn && tEn.includes(qLower))
            ) {
              score = 80
            } else {
              const py = Math.max(matchPinyinScore(q, t), matchPinyinScore(q, `${t}属性`))
              // 单字母时仅放行完整声母首字精确匹配，避免无关子串干扰
              if (py >= (q.length === 1 ? 20 : 40)) {
                score = py
              }
            }
            return { type: t, score }
          })
            .filter((row) => row.score > 0)
            .sort((a, b) => b.score - a.score)

          return scored.map(({ type: t }) => ({
            value: t,
            label: `${t}属性`,
            description: '筛选对应属性宝可梦',
            keywords: [t, TYPE_EN_MAP[t] ?? '', q].filter(Boolean),
            icon: <TypeIcon type={t} className="size-3.5" />,
          }))
        },
      },
      {
        value: 'ability',
        label: '特性',
        icon: <Zap className="size-4" />,
        search: async (query, signal) => {
          if (signal.aborted) return []
          const q = query.trim()
          if (!q) {
            if (!isSingleAbility) return []
            return abilityPool.slice(0, 15).map((entry) => ({
              value: entry.name,
              label: entry.name,
              description:
                entry.hiddenCount > 0
                  ? `${entry.count} 个形态拥有（普通 ${entry.normalCount} / 隐藏 ${entry.hiddenCount}）`
                  : `${entry.count} 个形态拥有`,
              keywords: [entry.name],
            }))
          }

          const qNorm = normalizeZhKey(q)
          const scored: Array<{ entry: (typeof abilityPool)[number]; score: number }> = []

          for (const entry of abilityPool) {
            const nameNorm = normalizeZhKey(entry.name)
            let score = 0
            if (nameNorm === qNorm || entry.name === q) {
              score = 120
            } else if (qNorm && nameNorm.startsWith(qNorm)) {
              score = 105
            } else if (matchTextNormalized(entry.name, q)) {
              score = 85
            }
            const pyScore = matchPinyinScore(q, entry.name)
            if (pyScore > score) {
              score = pyScore
            }
            if (score > 0) {
              scored.push({ entry, score })
            }
          }

          scored.sort((a, b) => b.score - a.score || b.entry.count - a.entry.count)
          const limit = isSingleAbility ? 18 : 6
          return scored.slice(0, limit).map(({ entry }) => ({
            value: entry.name,
            label: entry.name,
            description:
              entry.hiddenCount > 0
                ? `${entry.count} 个形态拥有（普通 ${entry.normalCount} / 隐藏 ${entry.hiddenCount}）`
                : `${entry.count} 个形态拥有`,
            keywords: [entry.name, q],
          }))
        },
      },
      {
        value: 'move',
        label: '招式',
        icon: <BookOpen className="size-4" />,
        search: async (query, signal) => {
          if (signal.aborted) return []
          const qRaw = query.trim()
          const list = movesPool.length > 0 ? movesPool : await ensureMovesLoaded()
          if (signal.aborted || list.length === 0) return []

          if (!qRaw) {
            if (!isSingleMove) return []
            return list.slice(0, 15).map((m) => {
              const powerText = m.power && m.power !== '—' ? `威力 ${m.power}` : '变化技'
              return {
                value: String(m.id),
                label: m.nameZh,
                description: `${m.type} · ${m.category || '—'} · ${powerText}`,
                keywords: [m.nameEn, m.nameJa, ...(m.aliases ?? [])].filter(Boolean),
                icon: <TypeIcon type={String(m.type || '一般')} className="size-3.5" />,
              }
            })
          }

          const qLower = qRaw.toLowerCase()
          const qNorm = normalizeZhKey(qRaw)
          const scored: Array<{ move: MoveEntryDict; score: number; matchedAlias?: string }> = []

          for (const m of list) {
            const nameZh = m.nameZh
            const normZh = normalizeZhKey(nameZh)
            const normEn = normalizeZhKey(m.nameEn)
            const normJa = normalizeZhKey(m.nameJa)
            const aliases = m.aliases ?? []

            let score = 0
            let matchedAlias: string | undefined

            if (normZh === qNorm || normEn === qNorm || normJa === qNorm) {
              score = 120
            } else if (
              (qNorm && normZh.startsWith(qNorm)) ||
              m.nameEn.toLowerCase().startsWith(qLower) ||
              m.nameJa.toLowerCase().startsWith(qLower)
            ) {
              score = 104
            } else if (
              (qNorm && normZh.includes(qNorm)) ||
              (qNorm && normEn.includes(qNorm)) ||
              (qNorm && normJa.includes(qNorm))
            ) {
              score = 84
            }

            const namePy = matchPinyinScore(qRaw, nameZh)
            if (namePy > score) {
              score = namePy
            }

            for (const al of aliases) {
              if (!al) continue
              const normAl = normalizeZhKey(al)
              let alScore = 0
              if (normAl === qNorm || al.toLowerCase() === qLower) {
                alScore = 115
              } else if (
                (qNorm && normAl.startsWith(qNorm)) ||
                al.toLowerCase().startsWith(qLower)
              ) {
                alScore = 96
              } else if (
                (qNorm && normAl.includes(qNorm)) ||
                al.toLowerCase().includes(qLower)
              ) {
                alScore = 78
              } else {
                const alPy = matchPinyinScore(qRaw, al)
                if (alPy >= 72) alScore = Math.min(alPy, 90)
              }
              if (alScore > score) {
                score = alScore
                if (normAl !== normZh) matchedAlias = al
              }
            }

            if (score > 0) {
              scored.push({ move: m, score, matchedAlias })
            }
          }

          scored.sort((a, b) => b.score - a.score || a.move.id - b.move.id)
          const limit = isSingleMove ? 18 : 6
          return scored.slice(0, limit).map(({ move: m, matchedAlias }) => {
            const powerText = m.power && m.power !== '—' ? `威力 ${m.power}` : '变化技'
            const aliasNote = matchedAlias ? ` · 匹配：${matchedAlias}` : ''
            return {
              value: String(m.id),
              label: m.nameZh,
              description: `${m.type} · ${m.category || '—'} · ${powerText}${aliasNote}`,
              keywords: [m.nameEn, m.nameJa, ...(m.aliases ?? []), qRaw].filter(Boolean),
              icon: <TypeIcon type={String(m.type || '一般')} className="size-3.5" />,
            }
          })
        },
      },
      {
        value: 'command',
        label: '功能直达',
        icon: <Compass className="size-4" />,
        search: async (query, signal) => {
          if (signal.aborted) return []
          const q = query.trim()
          if (!q && !isSingleCommand) return []
          const hits = searchNavCommands(q, isSingleCommand ? 16 : 6)
          return hits.map(({ entry }) => ({
            value: entry.id,
            label: entry.label,
            description: `${entry.groupLabel} · ${entry.description}`,
            keywords: [...entry.keywords, ...entry.pinyinHints, q].filter(Boolean),
            icon: renderNavIcon(entry.icon, 'size-4'),
          }))
        },
      },
      {
        value: 'item',
        label: '道具 / TM',
        icon: <Backpack className="size-4" />,
        search: async (query, signal) => {
          if (signal.aborted) return []
          const q = query.trim()
          if (!q && !isSingleItem) return []

          const { items, tms } = await ensureItemsAndTmLoaded()
          if (signal.aborted || (items.length === 0 && tms.length === 0)) return []

          if (!q) {
            return items.slice(0, 12).map((entry) => {
              const desc = entry.desc.length > 42 ? `${entry.desc.slice(0, 42)}…` : entry.desc
              return {
                value: `item:${entry.nameZh}`,
                label: entry.nameZh,
                description: `${ITEM_CATEGORY_LABELS[entry.category]} · ${desc}`,
                keywords: [entry.nameZh, entry.nameEn, ...(entry.aliases ?? [])].filter(Boolean),
                icon: <ItemIcon itemId={entry.id} category={entry.category} size="sm" />,
              }
            })
          }

          const isTmHint = TM_QUERY_HINT_RE.test(q)
          const itemMatches: Array<{ item: ItemEntry; score: number }> = []
          for (const entry of items) {
            const score = scoreItemSearch(entry, q)
            if (score > 0) {
              itemMatches.push({ item: entry, score })
            }
          }
          itemMatches.sort(
            (a, b) =>
              b.score - a.score ||
              (b.item.usedByBossCount ?? 0) - (a.item.usedByBossCount ?? 0) ||
              a.item.nameZh.length - b.item.nameZh.length,
          )

          const tmMatches: Array<{ tm: TmCatalogEntry; score: number }> = []
          // 单字母非数字输入避免大量招式机噪音，其余支持编号（TM149 / 149 / TR00 / HM01）与招式名/拼音
          const shouldSearchTm = isSingleItem || isTmHint || q.length >= 2 || /[\u4e00-\u9fff\d]/.test(q)
          if (shouldSearchTm) {
            for (const entry of tms) {
              const rawScore = scoreTmSearch(entry, q)
              // 全局搜索下过滤掉只靠获取途径低分碰瓷的招式机，聚焦编号与招式名精准命中
              if (rawScore >= (isSingleItem ? 48 : 72)) {
                tmMatches.push({
                  tm: entry,
                  score: isTmHint ? rawScore + 20 : rawScore,
                })
              }
            }
            tmMatches.sort(
              (a, b) =>
                b.score - a.score ||
                b.tm.gen - a.tm.gen ||
                a.tm.number - b.tm.number,
            )
          }

          const itemQuota = isSingleItem ? (isTmHint ? 6 : 12) : isTmHint ? 2 : 5
          const tmQuota = isSingleItem ? (isTmHint ? 12 : 8) : isTmHint ? 6 : 3
          const totalLimit = isSingleItem ? 18 : 7

          const combined: Array<{
            score: number
            result: {
              value: string
              label: string
              description: string
              keywords: string[]
              icon: ReactNode
            }
          }> = []

          for (const { item: entry, score } of itemMatches.slice(0, itemQuota)) {
            const desc = entry.desc.length > 40 ? `${entry.desc.slice(0, 40)}…` : entry.desc
            combined.push({
              score,
              result: {
                value: `item:${entry.nameZh}`,
                label: entry.nameZh,
                description: `${ITEM_CATEGORY_LABELS[entry.category]} · ${desc}`,
                keywords: [
                  entry.nameZh,
                  entry.nameEn,
                  entry.nameJa,
                  ...(entry.aliases ?? []),
                  q,
                ].filter(Boolean),
                icon: <ItemIcon itemId={entry.id} category={entry.category} size="sm" />,
              },
            })
          }

          for (const { tm, score } of tmMatches.slice(0, tmQuota)) {
            const obtainBrief = tm.obtain.length > 30 ? `${tm.obtain.slice(0, 30)}…` : tm.obtain
            combined.push({
              score,
              result: {
                value: `tm:${tm.gen}:${tm.code}`,
                label: `${tm.code} ${tm.moveNameZh}`,
                description: `第 ${tm.gen} 世代 · ${tm.gameGroup} · ${obtainBrief}`,
                keywords: [tm.code, tm.moveNameZh, tm.gameGroup, String(tm.number), q].filter(
                  Boolean,
                ),
                icon: <Disc3 className="size-4 text-sky-600 dark:text-sky-400" />,
              },
            })
          }

          combined.sort((a, b) => b.score - a.score)
          return combined.slice(0, totalLimit).map((row) => row.result)
        },
      },
      {
        value: 'location',
        label: '地区地图 · 地点',
        icon: <MapPin className="size-4" />,
        search: async (query, signal) => {
          if (signal.aborted) return []
          const q = query.trim()
          if (!q && !isSingleLocation) return []

          const dataset = await ensureLocationsLoaded()
          if (signal.aborted || !dataset) return []

          const regionNameById = new Map(dataset.regions.map((r) => [r.id, r.nameZh]))
          const limit = isSingleLocation ? 18 : 5
          const hits = searchLocations(dataset, q, limit)

          return hits.map((loc) => {
            const regionLabel = regionNameById.get(loc.regionId) ?? loc.regionId
            const coordLabel = LOCATION_COORD_LABELS[loc.coordinateType] ?? '地区总图'
            return {
              value: loc.id,
              label: loc.fullNameZh,
              description: `${regionLabel} · ${coordLabel}`,
              keywords: [
                loc.fullNameZh,
                loc.nameZh,
                loc.wikiTitle,
                loc.pinyinInitials,
                regionLabel,
                ...(loc.aliases ?? []),
                q,
              ].filter(Boolean),
              icon: <MapPin className="size-4 text-teal-600 dark:text-teal-400" />,
            }
          })
        },
      },
      {
        value: 'wiki',
        label: '知识百科',
        icon: <BookMarked className="size-4" />,
        search: async (query, signal) => {
          if (signal.aborted) return []
          const q = query.trim()
          if (!q && !isSingleWiki) return []

          const dataset = await ensureWikiLoaded()
          if (signal.aborted || !dataset) return []

          const limit = isSingleWiki ? 18 : 6
          const hits = searchWikiIndex(dataset.items, q, { limit })

          return hits.map((entry) => {
            const catMeta = getWikiCategoryMeta(entry.category)
            const rawBrief = entry.tldr?.trim() || entry.ruleBaseline?.trim() || ''
            const brief = rawBrief.length > 44 ? `${rawBrief.slice(0, 44)}…` : rawBrief
            return {
              value: entry.id,
              label: entry.title,
              description: brief ? `${catMeta.shortLabel} · ${brief}` : catMeta.shortLabel,
              keywords: [
                entry.title,
                entry.nameEn,
                ...entry.aliases,
                ...(entry.pinyinHints ?? []),
                ...entry.searchKeywords,
                q,
              ].filter(Boolean),
              icon: <BookMarked className="size-4 text-indigo-600 dark:text-indigo-400" />,
            }
          })
        },
      },
    ]
  }, [
    indexItems,
    abilityPool,
    movesPool,
    ensureMovesLoaded,
    ensureItemsAndTmLoaded,
    ensureLocationsLoaded,
    ensureWikiLoaded,
    activeSearchLayer,
  ])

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
      setRemovePackConfirmOpen(false)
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

  const packVariantBreakdown = useMemo(() => {
    const raw = packStats?.variants ?? {}
    const entries = Object.entries(raw).filter(([, count]) => typeof count === 'number' && count > 0)
    if (entries.length === 0) return []
    const orderRank = new Map<string, number>(MEDIA_PACK_VARIANT_ORDER.map((k, idx) => [k, idx]))
    entries.sort((a, b) => {
      const ra = orderRank.get(a[0]) ?? 999
      const rb = orderRank.get(b[0]) ?? 999
      if (ra !== rb) return ra - rb
      return a[0].localeCompare(b[0])
    })
    return entries.map(([key, count]) => {
      const meta = MEDIA_PACK_VARIANT_LABELS[key]
      return {
        key,
        label: meta?.label ?? key,
        unit: meta?.unit ?? '张',
        count,
        isItem: key === 'item',
        isSpecialAsset:
          key === 'item' ||
          key === 'trainer' ||
          key === 'badge' ||
          key === 'location-map' ||
          key === 'location-scene',
      }
    })
  }, [packStats])

  const packItemAssetCount = useMemo(() => {
    const fromVariants = packStats?.variants?.item
    if (typeof fromVariants === 'number' && fromVariants > 0) return fromVariants
    const fromManifest = packStats?.lastManifest?.itemAssetCount
    if (typeof fromManifest === 'number' && fromManifest > 0) return fromManifest
    return 0
  }, [packStats])

  const hasPackItemAssets = Boolean(
    packStats?.hasPack &&
      (packStats.lastManifest?.includesItemAssets || packItemAssetCount > 0),
  )

  const packLocationAssetCounts = useMemo(() => {
    const fromVarMap = packStats?.variants?.['location-map']
    const fromVarScene = packStats?.variants?.['location-scene']
    const mapCount =
      typeof fromVarMap === 'number' && fromVarMap > 0
        ? fromVarMap
        : typeof packStats?.lastManifest?.locationMapAssetCount === 'number' &&
            packStats.lastManifest.locationMapAssetCount > 0
          ? packStats.lastManifest.locationMapAssetCount
          : 0
    const sceneCount =
      typeof fromVarScene === 'number' && fromVarScene > 0
        ? fromVarScene
        : typeof packStats?.lastManifest?.locationSceneAssetCount === 'number' &&
            packStats.lastManifest.locationSceneAssetCount > 0
          ? packStats.lastManifest.locationSceneAssetCount
          : 0
    return { mapCount, sceneCount, total: mapCount + sceneCount }
  }, [packStats])

  const hasPackLocationAssets = Boolean(
    packStats?.hasPack &&
      (packStats.lastManifest?.includesLocationAssets || packLocationAssetCounts.total > 0),
  )

  const variantCountSummary = useMemo(() => {
    if (packVariantBreakdown.length === 0) return ''
    return `${packVariantBreakdown.length} 类资源`
  }, [packVariantBreakdown])

  // 停留在收纳子页时，桌面端「探索」按钮动态提示当前短名
  const launcherDesktopLabel = useMemo(() => {
    if (!isLauncherActive) return '探索'
    if (routeLoc.id === 'compare' && compareIds.length > 0) {
      return `对比 ${compareIds.length}/2`
    }
    return routeLoc.shortLabel
  }, [isLauncherActive, routeLoc.id, routeLoc.shortLabel, compareIds.length])

  const shortcutHint = isMacPlatform ? '⌘K' : 'Ctrl+K'

  const handleGlobalSearchAction = useCallback(
    (item: { value: string; label: string }, layer: { value: string }) => {
      setAndroidSearchOpen(false)
      if (layer.value === 'pokemon') {
        const [paddedId, formKey] = item.value.split(':')
        navigate(buildFormDetailUrl(paddedId, formKey))
      } else if (layer.value === 'type') {
        navigate(`/?type=${encodeURIComponent(item.value)}`)
      } else if (layer.value === 'ability') {
        openAbility(item.value)
      } else if (layer.value === 'move') {
        const id = Number.parseInt(item.value, 10)
        openMoveFromBridge(Number.isFinite(id) && id > 0 ? id : item.label)
      } else if (layer.value === 'item') {
        if (item.value.startsWith('item:')) {
          openItem(item.value.slice(5))
        } else if (item.value.startsWith('tm:')) {
          const parts = item.value.split(':')
          const gen = parts[1] ?? ''
          const code = parts.slice(2).join(':')
          const params = new URLSearchParams({ tab: 'tm' })
          if (gen) params.set('gen', gen)
          if (code) params.set('q', code)
          navigate(`/items?${params.toString()}`)
        }
      } else if (layer.value === 'command') {
        const cmd = commandById.get(item.value)
        if (!cmd) return
        if (cmd.actionId) {
          triggerNavAction(cmd.actionId)
        } else if (cmd.to) {
          navigate(cmd.to)
        }
      } else if (layer.value === 'location') {
        navigate(`/maps/${encodeURIComponent(item.value)}`)
      } else if (layer.value === 'wiki') {
        navigate(`/wiki/${encodeURIComponent(item.value)}`)
      }
    },
    [commandById, navigate, openAbility, openItem, triggerNavAction],
  )

  const renderGlobalOverlays = () => (
    <>
      {/* 离线图片包与本地缓存受控弹窗（保留 OPEN_MEDIA_DIALOG_EVENT 兼容；已移除冗余夜间开关） */}
      <GlassDialog open={cacheOpen} onOpenChange={setCacheOpen} dismissible={!importingPack}>
        <GlassDialogContent
          tint={isDark ? 0.84 : 0.92}
          optics={dialogOptics}
          className={isDark ? 'text-white' : 'text-neutral-900'}
        >
          <GlassDialogTitle className="text-neutral-900 dark:text-white">
            离线图片包与本地缓存
          </GlassDialogTitle>
          <GlassDialogDescription className="text-neutral-600 dark:text-slate-300">
            命中本地图包零延迟离线加载宝可梦立绘、训练家、徽章、道具图标与地点图集，缺失项自动走在线加载，互不影响。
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
            <section className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] p-3.5 text-sm text-[var(--dex-dialog-text)]">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold">
                  <FolderArchive className="size-4 text-sky-600 dark:text-sky-400" />
                  离线图片导入包
                </span>
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  {packStats?.hasPack && packStats.lastManifest?.includesForms && (
                    <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-medium text-sky-900 dark:bg-sky-500/20 dark:text-sky-200">
                      已含全形态立绘
                    </span>
                  )}
                  {hasPackItemAssets && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">
                      已含道具图标
                    </span>
                  )}
                  {hasPackLocationAssets && (
                    <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[11px] font-medium text-teal-900 dark:bg-teal-500/20 dark:text-teal-200">
                      已含地点图集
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
                      {packStats.fileCount} 项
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
                  {hasPackItemAssets && packItemAssetCount > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-neutral-600 dark:text-slate-300">道具图标</span>
                      <span className="lg-num font-medium text-amber-800 dark:text-amber-300">
                        {packItemAssetCount} 张
                      </span>
                    </div>
                  )}
                  {hasPackLocationAssets && packLocationAssetCounts.total > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-neutral-600 dark:text-slate-300">地点图集</span>
                      <span className="lg-num font-medium text-teal-800 dark:text-teal-300">
                        原版定位图 {packLocationAssetCounts.mapCount} 张 · 实景图{' '}
                        {packLocationAssetCounts.sceneCount} 张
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
                  {packVariantBreakdown.length > 0 && (
                    <div className="mt-1.5 flex flex-col gap-1.5 border-t border-neutral-200/80 pt-2 dark:border-white/10">
                      <span className="text-[11px] font-medium text-neutral-600 dark:text-slate-300">
                        已包含资产 / 变体统计
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {packVariantBreakdown.map((item) => (
                          <span
                            key={item.key}
                            className={`lg-num inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                              item.isItem
                                ? 'border-amber-300/80 bg-amber-50 text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-200'
                                : item.isSpecialAsset
                                  ? 'border-sky-300/80 bg-sky-50 text-sky-900 dark:border-sky-500/35 dark:bg-sky-500/15 dark:text-sky-200'
                                  : 'border-neutral-200/90 bg-neutral-100/85 text-neutral-700 dark:border-white/12 dark:bg-white/[0.08] dark:text-slate-200'
                            }`}
                          >
                            {item.label}：{item.count} {item.unit}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs leading-relaxed text-neutral-600 dark:text-slate-300">
                  导入全世代 .zip 离线包后，图鉴立绘、多形态、对战训练家与徽章、全量道具图标以及地点原版图集都将直接读取本地资源，无需反复联网。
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
                      style={{
                        width: `${Math.max(
                          importProgress.phase === 'uploading' ||
                            importProgress.phase === 'scanning'
                            ? 12
                            : 0,
                          progressPercent,
                        )}%`,
                      }}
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
                    onClick={() => setRemovePackConfirmOpen(true)}
                  >
                    {removingPack ? '移除中…' : '移除离线包'}
                  </GlassButton>
                )}
              </div>
            </section>

            {/* 区块 2：在线按需缓存 */}
            <section className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] p-3.5 text-sm text-[var(--dex-dialog-text)]">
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
          </div>

          <GlassDialogFooter>
            <GlassDialogClose disabled={importingPack}>关闭</GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>

      {/* 移除离线图片包二次确认弹窗（US-06 必选安全确认） */}
      <GlassDialog
        alert
        open={removePackConfirmOpen}
        onOpenChange={setRemovePackConfirmOpen}
        dismissible={!removingPack}
      >
        <GlassDialogContent
          tint={isDark ? 0.88 : 0.96}
          optics={dialogOptics}
          className="text-[var(--dex-dialog-text)]"
        >
          <GlassDialogTitle className="flex items-center gap-2 text-[var(--dex-dialog-text)]">
            <AlertTriangle className="size-5 shrink-0 text-rose-500" />
            <span>确认移除离线图片包？</span>
          </GlassDialogTitle>
          <GlassDialogDescription className="text-[var(--dex-dialog-text-muted)]">
            移除后将释放 {formatBytes(packStats?.totalBytes ?? 0)} 存储空间，但在断网状态下将无法离线加载图包内的宝可梦立绘、道具图标、地点图集与叫声（已保存的在线按需缓存不受影响）。
          </GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose disabled={removingPack}>取消</GlassDialogClose>
            <GlassDialogClose
              variant="destructive"
              disabled={removingPack}
              onClick={() => void handleRemovePack()}
            >
              {removingPack ? '正在移除…' : '确认移除'}
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>

      {/* 全站存档一键备份与恢复受控弹窗 */}
      <BackupRestoreDialog open={backupOpen} onOpenChange={setBackupOpen} />

      {/* 外观与皮肤工坊受控弹窗 */}
      <SkinGalleryDialog
        open={skinGalleryOpen}
        onOpenChange={setSkinGalleryOpen}
        onConfirmApplied={handleConfirmSkinFromGallery}
      />

      {/* 全应用唯一通知挂载点（支持精灵球收服动效自定义左侧图标） */}
      <GlassToaster
        title="图鉴通知"
        aria-label="图鉴通知"
        optics={dialogOptics}
        labels={{ less: '收起', clear: '清空' }}
      >
        {(item) => {
          const pokeballMeta = isPokeballToastMeta(item.data) ? item.data : null
          return (
            <GlassToast
              icon={
                pokeballMeta ? (
                  <PokeballCatchBadge phase={pokeballMeta.phase} size={26} />
                ) : undefined
              }
            />
          )
        }}
      </GlassToaster>
    </>
  )

  // P03 双端隔离铁律：仅在安卓 App 环境下启用紧凑手机顶栏 + 底部 4 Tab 外壳
  if (isAndroid) {
    return (
      <div className="lg-page-shell flex min-h-dvh w-full flex-col bg-[var(--dex-screen-bg)] text-[var(--dex-text)]">
        <header
          className="dex-header-surface dex-android-safe-top sticky top-0 z-30 flex flex-col border-b border-[var(--dex-chassis-edge)]/60 shadow-xs"
          style={{
            backgroundColor: 'var(--dex-header-surface)',
            backgroundImage: 'var(--dex-header-bg)',
          }}
        >
          <div className="flex h-12 items-center justify-between gap-1.5">
            {isAndroidTopLevel ? (
              <Link
                to="/"
                className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-2xl pr-2"
                aria-label="宝可梦全国图鉴"
              >
                <SkinPokeballBadge
                  variant={skin.badgeVariant}
                  active={isLensActive}
                  headerInk={skin.headerInk}
                />
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-[15px] leading-tight font-extrabold tracking-tight text-[var(--dex-header-text)]">
                    {routeLoc.isHome ? '宝可梦全国图鉴' : routeLoc.title}
                  </span>
                  {routeLoc.isHome && (
                    <span className="truncate text-[10.5px] leading-tight font-medium text-[var(--dex-header-text-muted)]">
                      第 1～9 世代 · {indexItems.length > 0 ? indexItems.length : 1025} 只离线档案
                    </span>
                  )}
                </div>
              </Link>
            ) : (
              <div className="flex min-w-0 flex-1 items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    if (window.history.length > 1) navigate(-1)
                    else navigate('/', { replace: true })
                  }}
                  aria-label="返回上一页"
                  className={`inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-2xl transition-colors active:scale-95 ${
                    isLightHeader
                      ? 'text-slate-900 active:bg-slate-900/10'
                      : 'text-white active:bg-white/15'
                  }`}
                >
                  <ArrowLeft className="size-5" />
                </button>
                <span className="truncate text-[15px] font-bold tracking-tight text-[var(--dex-header-text)]">
                  {routeLoc.title}
                </span>
              </div>
            )}

            <div ref={headerRightControlsRef} className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                aria-label="打开全局搜索"
                aria-expanded={androidSearchOpen}
                onClick={() => {
                  void ensureMovesLoaded()
                  void ensureItemsAndTmLoaded()
                  void ensureLocationsLoaded()
                  setAndroidSearchOpen(true)
                }}
                className={`inline-flex size-11 cursor-pointer items-center justify-center rounded-2xl transition-colors active:scale-95 ${
                  isLightHeader
                    ? 'text-slate-900 active:bg-slate-900/10'
                    : 'text-white active:bg-white/15'
                }`}
              >
                <Search className="size-5" />
              </button>

              <button
                type="button"
                aria-label={`切换到「${nextPolarityTarget.name}」（可在设置中打开外观与皮肤工坊）`}
                title={`切换到「${nextPolarityTarget.name}」`}
                onClick={() => setSkin(nextPolarityTarget.id)}
                className={`inline-flex size-11 cursor-pointer items-center justify-center rounded-2xl transition-colors active:scale-95 ${
                  isLightHeader
                    ? 'text-slate-900 active:bg-slate-900/10'
                    : 'text-white active:bg-white/15'
                }`}
              >
                {isDark ? <Sun className="size-5" /> : <Moon className="size-5" />}
              </button>
            </div>
          </div>

          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px]"
            style={{ backgroundColor: 'var(--dex-header-trim)' }}
          />
        </header>

        <main className="dex-grid-surface dex-android-main-pad relative flex flex-1 flex-col text-[var(--dex-text)]">
          <div aria-hidden className="dex-detail-ambient-layer" />
          <div className="relative z-10 mx-auto w-full max-w-[960px] flex-1 px-2.5 pt-2 pb-2">
            {children}
          </div>
        </main>

        <AndroidBottomNav />
        <AndroidGlobalSearchOverlay
          open={androidSearchOpen}
          onClose={() => {
            setAndroidSearchOpen(false)
            setActiveSearchLayer(null)
          }}
          layers={searchLayers}
          activeLayer={activeSearchLayer}
          onLayerChange={setActiveSearchLayer}
          onAction={handleGlobalSearchAction}
          onWarmup={() => {
            void ensureMovesLoaded()
            void ensureItemsAndTmLoaded()
            void ensureLocationsLoaded()
            void ensureWikiLoaded()
          }}
        />
        {renderGlobalOverlays()}
      </div>
    )
  }

  return (
    <div className="lg-page-shell min-h-dvh w-full bg-[var(--dex-chassis-deep)] p-2 sm:p-3 lg:p-4">
      {/* 图鉴外机身 */}
      <div className="mx-auto flex min-h-[calc(100dvh-1rem)] max-w-[1440px] flex-col rounded-[28px] border-2 border-[var(--dex-chassis-edge)] bg-[var(--dex-chassis-bg)] shadow-[0_18px_48px_rgba(0,0,0,0.28)] sm:min-h-[calc(100dvh-1.5rem)] lg:min-h-[calc(100dvh-2rem)]">
        {/* 顶栏（方案 A：左侧品牌锚点 + 中间全能搜索 + 右侧永久 3 块 48px 液态玻璃；空白区充裕承担 Electron 无边框拖拽） */}
        <header
          className={`dex-header-surface app-region-drag relative z-30 flex flex-wrap items-center justify-between gap-2 border-b-2 border-[var(--dex-chassis-edge)] px-2.5 py-3 sm:px-5 md:flex-nowrap md:gap-3 lg:gap-4 ${
            isMacElectron ? 'pl-[76px] md:pl-[84px]' : ''
          }`}
          style={{
            backgroundColor: 'var(--dex-header-surface)',
            backgroundImage: 'var(--dex-header-bg)',
          }}
        >
          {/* 顶栏 2px 精工工艺装饰腰线 */}
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px]"
            style={{ backgroundColor: 'var(--dex-header-trim)' }}
          />

          {/* 顶栏左侧：专属矢量球标徽章、标题与动态位置副标题 */}
          <Link
            to="/"
            className={`app-region-no-drag order-1 group flex min-w-0 shrink-0 items-center gap-1.5 rounded-full py-0.5 pr-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 sm:gap-3 sm:pr-2 ${
              isLightHeader ? 'focus-visible:outline-slate-900' : 'focus-visible:outline-white'
            }`}
            aria-label="返回宝可梦图鉴首页"
          >
            <SkinPokeballBadge
              variant={skin.badgeVariant}
              active={isLensActive}
              headerInk={skin.headerInk}
            />

            <div className="flex min-w-0 flex-col">
              <div className="flex items-center gap-1.5">
                <span
                  aria-hidden
                  className="hidden items-center gap-1 xl:inline-flex"
                  title={isLensActive ? '精灵球扫描/播报中' : '图鉴待机'}
                >
                  <span
                    className={`size-2 rounded-full border bg-rose-400 ${
                      isLightHeader ? 'border-slate-900/20' : 'border-black/30'
                    }`}
                  />
                  <span
                    className={`size-2 rounded-full border bg-amber-300 ${
                      isLightHeader ? 'border-slate-900/20' : 'border-black/30'
                    }`}
                  />
                  <span
                    className={`size-2 rounded-full border bg-emerald-400 ${
                      isLightHeader ? 'border-slate-900/20' : 'border-black/30'
                    }`}
                  />
                </span>
                <span className="truncate text-sm font-bold tracking-tight text-[var(--dex-header-text)] sm:text-base lg:text-lg">
                  <span className="sm:hidden">图鉴</span>
                  <span className="hidden sm:inline">宝可梦全国图鉴</span>
                </span>
              </div>
              {routeLoc.isHome ? (
                <span className="hidden truncate text-[11px] font-medium text-[var(--dex-header-text-muted)] lg:block">
                  第 1～9 世代 · {indexItems.length > 0 ? indexItems.length : 1025} 只离线档案
                </span>
              ) : (
                routeLoc.subtitleText && (
                  <span className="hidden max-w-[190px] truncate text-[11px] font-semibold text-[var(--dex-header-subtitle)] sm:block">
                    {routeLoc.subtitleText}
                  </span>
                )
              )}
            </div>
          </Link>

          {/* 顶栏中间：GlassSearch 全能聚合搜索（4 液滴 + 第 5–8 层功能直达 / 道具TM / 地区地图地点 / 知识百科静默接入 + ⌘K/Ctrl+K 与 / 唤起） */}
          <div
            ref={searchContainerRef}
            className={`app-region-no-drag relative z-40 order-3 flex w-full min-w-0 items-center rounded-full transition-shadow duration-300 md:order-2 md:max-w-[416px] md:flex-1 md:justify-center xl:max-w-[424px] ${
              searchHighlight
                ? isLightHeader
                  ? 'ring-2 ring-[var(--dex-accent)]/80 shadow-[0_0_22px_rgba(15,23,42,0.16)]'
                  : 'ring-2 ring-white/85 shadow-[0_0_24px_rgba(255,255,255,0.45)]'
                : isLightHeader
                  ? 'ring-1 ring-slate-900/12'
                  : ''
            }`}
            onFocusCapture={() => {
              void ensureMovesLoaded()
              void ensureLocationsLoaded()
              void ensureWikiLoaded()
            }}
            onPointerEnter={() => void ensureMovesLoaded()}
            onKeyDown={handleSearchContainerKeyDown}
          >
            <GlassSearch
              label={`搜索宝可梦、招式、特性、属性、道具、招式机、地点、知识百科、编号、俗称、拼音或功能直达（快捷键 ${shortcutHint} 或 /）`}
              placeholder={`搜精灵 / 招式 / 特性 / 道具 / TM / 地点 / 百科 / 拼音 (${shortcutHint})`}
              layers={searchLayers}
              summonTrigger={searchSummonTick}
              onLayerChange={setActiveSearchLayer}
              empty="没有找到匹配的宝可梦、道具、百科词条或功能入口"
              limit={28}
              material="clear"
              tint={isDark ? 0.85 : 0.9}
              optics={searchOptics}
              className="w-full"
              onAction={handleGlobalSearchAction}
            />
          </div>

          {/* 顶栏右侧：永久锁定 3 块 48px 液态玻璃（零嵌套 WebGL2 宿主，保持 >=8px 防粘连间距且 390px 首行不折行） */}
          <div
            ref={headerRightControlsRef}
            className="app-region-no-drag order-2 flex shrink-0 items-center gap-2 md:order-3"
          >
            {/* 玻璃块 1：核心高频工坊共享双键胶囊 [ 对战 | 招式 ]（严禁 reveal 与 asChild 混用） */}
            <GlassButtonGroup
              size="lg"
              material="clear"
              tint={isLightHeader ? 0.42 : 0.24}
              aria-label="核心工坊快捷导航"
              className={
                isLightHeader
                  ? 'border-slate-900/14 bg-white/75 text-slate-900 data-[glass-tone=light]:text-slate-900'
                  : 'border-white/20 bg-white/15 text-white data-[glass-tone=dark]:text-white'
              }
            >
              <GlassButtonGroupItem
                reveal="对战"
                title="对战工坊"
                aria-label="进入对战工坊"
                aria-current={isBattleActive ? 'page' : undefined}
                onClick={() => navigate('/battle')}
                className={`!min-w-8 sm:!min-w-10 xl:[--glass-open:1] ${
                  isBattleActive
                    ? isLightHeader
                      ? 'bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                      : isDark
                        ? 'bg-[var(--dex-accent-soft)] text-white ring-1 ring-[var(--dex-accent-border)] shadow-xs'
                        : 'bg-amber-50/92 text-neutral-950 shadow-xs'
                    : isLightHeader
                      ? 'text-slate-900 hover:bg-slate-900/6'
                      : 'text-white hover:bg-white/12'
                }`}
              >
                <Shield />
              </GlassButtonGroupItem>

              <GlassButtonGroupSeparator />

              <GlassButtonGroupItem
                reveal="招式"
                title={
                  draftMoveCount > 0
                    ? `多招式反查（反查草稿已选 ${draftMoveCount} 个招式）`
                    : '招式工坊'
                }
                aria-label={
                  draftMoveCount > 0
                    ? `进入多招式反查（反查草稿已选 ${draftMoveCount} 个招式）`
                    : '进入招式工坊'
                }
                aria-current={isMovesActive ? 'page' : undefined}
                onClick={() => navigate(draftMoveCount > 0 ? '/moves?tab=combo' : '/moves')}
                className={`!min-w-8 sm:!min-w-10 xl:[--glass-open:1] ${
                  isMovesActive
                    ? isLightHeader
                      ? 'bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                      : isDark
                        ? 'bg-[var(--dex-accent-soft)] text-white ring-1 ring-[var(--dex-accent-border)] shadow-xs'
                        : 'bg-amber-50/92 text-neutral-950 shadow-xs'
                    : isLightHeader
                      ? 'text-slate-900 hover:bg-slate-900/6'
                      : 'text-white hover:bg-white/12'
                }`}
              >
                <span className="relative inline-flex items-center justify-center">
                  <Swords />
                  {draftMoveCount > 0 && (
                    <span
                      aria-hidden
                      className="lg-num pointer-events-none absolute -top-2 -right-2.5 flex min-w-[16px] items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] leading-[16px] font-bold text-neutral-950 shadow-sm ring-1 ring-black/15"
                    >
                      {draftMoveCount}
                    </span>
                  )}
                </span>
              </GlassButtonGroupItem>
            </GlassButtonGroup>

            {/* 玻璃块 2：「探索」液态玻璃原生生长宫格启动器（系统菜单同款 grow 动效 + 显式浅/深表面色防黑球 + 去多余阴影 + 自动隐藏滚动条） */}
            <div
              className={`rounded-full transition-shadow duration-200 ${
                isLauncherActive
                  ? isLightHeader
                    ? 'ring-2 ring-[var(--dex-accent)]/75 shadow-sm'
                    : isDark
                      ? 'ring-2 ring-[var(--dex-accent-border)] shadow-[0_0_18px_rgba(56,189,248,0.28)]'
                      : 'ring-2 ring-amber-200/95 shadow-[0_0_16px_rgba(254,240,138,0.48)]'
                  : ''
              }`}
            >
              <GlassPopover
                open={launcherOpen}
                onOpenChange={setLauncherOpen}
                opening="grow"
                surfaceTone={isDark ? 'dark' : 'light'}
                contentBlur={false}
                tempo="quick"
              >
                <GlassPopoverTrigger
                  aria-label={
                    isLauncherActive
                      ? `探索全站工具（当前：${routeLoc.title}）`
                      : '打开「探索」全站功能宫格'
                  }
                  title="探索全部百科与工具"
                  className={`!gap-1 !px-2.5 sm:!gap-2 sm:!px-4 ${
                    isLightHeader
                      ? `border-slate-900/14 bg-white/75 text-slate-900 data-[glass-tone=light]:text-slate-900 ${
                          isLauncherActive ? 'text-[var(--dex-accent-text)]' : ''
                        }`
                      : `border-white/20 bg-white/15 text-white data-[glass-tone=dark]:text-white ${
                          isLauncherActive
                            ? isDark
                              ? 'text-[var(--dex-accent-text)]'
                              : 'text-amber-50 data-[glass-tone=dark]:text-amber-50'
                            : ''
                        }`
                  }`}
                >
                  <LayoutGrid className="size-4 sm:size-[17px]" />
                  <span className="inline-flex items-center gap-1 text-[13px] font-semibold sm:gap-1.5 sm:text-[15px]">
                    <span className="sm:hidden">探索</span>
                    <span className="hidden sm:inline">{launcherDesktopLabel}</span>
                    {isLauncherActive && (
                      <span
                        aria-hidden
                        className={`size-1.5 rounded-full sm:hidden ${
                          isLightHeader
                            ? 'bg-[var(--dex-accent)]'
                            : isDark
                              ? 'bg-[var(--dex-accent)]'
                              : 'bg-amber-200'
                        }`}
                      />
                    )}
                  </span>
                </GlassPopoverTrigger>

                <GlassPopoverContent
                  side="bottom"
                  align="end"
                  sideOffset={8}
                  className="w-[min(560px,calc(100vw-1rem))] p-0 text-[var(--dex-dialog-text)]"
                >
                  <div
                    ref={launcherScrollRef}
                    onScroll={handleLauncherScroll}
                    className="dex-scroll-autohide flex max-h-[min(80vh,680px)] flex-col gap-3 overflow-y-auto overscroll-contain rounded-[26px] p-3.5 sm:p-4"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--dex-dialog-surface) 72%, transparent)',
                      color: 'var(--dex-dialog-text)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 px-0.5">
                      <div>
                        <h2
                          className={`text-[15px] font-bold tracking-tight ${
                            isDark ? 'text-white' : 'text-neutral-900'
                          }`}
                        >
                          探索全站功能
                        </h2>
                        <p
                          className={`text-[11px] ${
                            isDark ? 'text-slate-300' : 'text-neutral-600'
                          }`}
                        >
                          {NAV_ENTRIES.length} 项百科词典、对战培育与收集工具一站直达
                        </p>
                      </div>
                      <span
                        className={`hidden shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium sm:inline-flex ${
                          isDark
                            ? 'border-white/15 bg-white/10 text-slate-200'
                            : 'border-black/10 bg-black/[0.05] text-neutral-700'
                        }`}
                      >
                        {shortcutHint} 速搜直达
                      </span>
                    </div>

                    {NAV_GROUPS.map((group) => {
                      const groupEntries = NAV_ENTRIES.filter((item) => item.group === group.id)
                      return (
                        <section key={group.id} className="flex flex-col gap-1.5">
                          <div className="flex items-baseline justify-between gap-2 px-0.5">
                            <h3
                              className={`text-xs font-bold tracking-wide ${
                                isDark ? 'text-slate-100' : 'text-neutral-800'
                              }`}
                            >
                              {group.title}
                            </h3>
                            <span
                              className={`truncate text-[11px] ${
                                isDark ? 'text-slate-400' : 'text-neutral-500'
                              }`}
                            >
                              {group.subtitle}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                            {groupEntries.map((entry, entryIdx) => {
                              const active = isNavEntryActive(
                                entry,
                                location.pathname,
                                location.search,
                              )
                              const spanTwoCols =
                                Boolean(entry.subLinks && entry.subLinks.length > 0) ||
                                (groupEntries.length % 2 === 1 && entryIdx === 0)

                              let dynamicBadgeText: string | undefined = entry.badge
                              if (entry.dynamicBadge === 'compareCount') {
                                dynamicBadgeText = `${compareIds.length}/2`
                              } else if (
                                entry.dynamicBadge === 'draftMoveCount' &&
                                draftMoveCount > 0
                              ) {
                                dynamicBadgeText = `已选 ${draftMoveCount}`
                              }

                              const cardSurfaceClass = active
                                ? 'border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] text-[var(--dex-dialog-text)] ring-1 ring-[var(--dex-accent-border)]'
                                : 'border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] text-[var(--dex-dialog-text)] hover:border-[var(--dex-accent-border)]'

                              const badgeClass = active
                                ? 'bg-[var(--dex-accent-soft)] text-[var(--dex-accent-text)]'
                                : 'bg-[var(--dex-dialog-subtle-bg)] text-[var(--dex-dialog-text-muted)]'

                              const descClass = isDark
                                ? 'text-[11px] leading-snug text-slate-300'
                                : 'text-[11px] leading-snug text-neutral-600'

                              if (entry.subLinks && entry.subLinks.length > 0) {
                                return (
                                  <div
                                    key={entry.id}
                                    className={`flex flex-col gap-1.5 rounded-2xl border p-2.5 transition-colors ${
                                      spanTwoCols ? 'sm:col-span-2' : ''
                                    } ${cardSurfaceClass}`}
                                  >
                                    <button
                                      type="button"
                                      data-glass-pick=""
                                      onClick={() => entry.to && handleLauncherNavigate(entry.to)}
                                      className="flex w-full cursor-pointer items-start gap-2.5 rounded-xl text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
                                    >
                                      <span
                                        aria-hidden
                                        className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl ${getNavIconTint(entry.icon, isDark)}`}
                                      >
                                        {renderNavIcon(entry.icon, 'size-4')}
                                      </span>
                                      <span className="min-w-0 flex-1">
                                        <span className="flex items-center justify-between gap-1.5">
                                          <span className="truncate text-[13px] font-semibold">
                                            {entry.title}
                                          </span>
                                          {active && (
                                            <span
                                              className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${badgeClass}`}
                                            >
                                              当前
                                            </span>
                                          )}
                                        </span>
                                        <span className={`mt-0.5 block line-clamp-1 ${descClass}`}>
                                          {entry.description}
                                        </span>
                                      </span>
                                    </button>

                                    <div
                                      className={`flex flex-wrap gap-1 border-t pt-1.5 ${
                                        isDark ? 'border-white/12' : 'border-black/[0.08]'
                                      }`}
                                      aria-label="对战工坊快捷直达"
                                    >
                                      {entry.subLinks.map((sub) => {
                                        const subActive = isSubLinkActive(
                                          sub,
                                          location.pathname,
                                          location.search,
                                        )
                                        return (
                                          <button
                                            key={sub.id}
                                            type="button"
                                            data-glass-pick=""
                                            onClick={() => handleLauncherNavigate(sub.to)}
                                            className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#3291FF] ${
                                              subActive
                                                ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                                                : isDark
                                                  ? 'border-white/14 bg-white/10 text-slate-100 hover:bg-white/18'
                                                  : 'border-black/10 bg-white text-neutral-800 hover:bg-neutral-200/80'
                                            }`}
                                          >
                                            {sub.shortLabel}
                                          </button>
                                        )
                                      })}
                                    </div>
                                  </div>
                                )
                              }

                              return (
                                <button
                                  key={entry.id}
                                  type="button"
                                  data-glass-pick=""
                                  onClick={() => {
                                    if (entry.actionId) {
                                      triggerNavAction(entry.actionId)
                                    } else if (entry.to) {
                                      handleLauncherNavigate(entry.to)
                                    }
                                  }}
                                  className={`flex cursor-pointer items-start gap-2.5 rounded-2xl border p-2 text-left transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] sm:p-2.5 ${
                                    spanTwoCols ? 'sm:col-span-2' : ''
                                  } ${cardSurfaceClass}`}
                                >
                                  <span
                                    aria-hidden
                                    className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl ${getNavIconTint(entry.icon, isDark)}`}
                                  >
                                    {renderNavIcon(entry.icon, 'size-4')}
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span className="flex items-center justify-between gap-1.5">
                                      <span className="truncate text-[13px] font-semibold">
                                        {entry.title}
                                      </span>
                                      {dynamicBadgeText && (
                                        <span
                                          className={`lg-num shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${badgeClass}`}
                                        >
                                          {dynamicBadgeText}
                                        </span>
                                      )}
                                    </span>
                                    <span className={`mt-0.5 block line-clamp-2 ${descClass}`}>
                                      {entry.description}
                                    </span>
                                  </span>
                                </button>
                              )
                            })}
                          </div>
                        </section>
                      )
                    })}
                  </div>
                </GlassPopoverContent>
              </GlassPopover>
            </div>

            {/* 玻璃块 3：系统双图标共享胶囊 [ 系统菜单 | 主题切换 ] */}
            <GlassMenu tempo="quick">
              <GlassButtonGroup
                size="lg"
                material="clear"
                tint={isLightHeader ? 0.42 : 0.24}
                aria-label="系统菜单与主题外观"
                className={
                  isLightHeader
                    ? 'border-slate-900/14 bg-white/75 text-slate-900 data-[glass-tone=light]:text-slate-900'
                    : 'border-white/20 bg-white/15 text-white data-[glass-tone=dark]:text-white'
                }
              >
                <GlassMenuTrigger asChild>
                  <GlassButtonGroupItem
                    aria-label="打开系统菜单（外观与皮肤工坊、离线图包与存档备份）"
                    title="系统菜单：外观与皮肤 / 离线图包 / 存档备份"
                    className={`!w-8 !min-w-8 !px-0 sm:!w-10 sm:!min-w-10 ${
                      isLightHeader
                        ? 'text-slate-900 hover:bg-slate-900/6'
                        : 'text-white hover:bg-white/12'
                    }`}
                  >
                    <SlidersHorizontal />
                  </GlassButtonGroupItem>
                </GlassMenuTrigger>

                <GlassButtonGroupSeparator />

                <GlassButtonGroupItem
                  aria-label={`切换到「${nextPolarityTarget.name}」（可在系统菜单中打开外观与皮肤工坊）`}
                  title={`切换到「${nextPolarityTarget.name}」（可在系统菜单中打开外观与皮肤工坊）`}
                  className={`!w-8 !min-w-8 !px-0 sm:!w-10 sm:!min-w-10 ${
                    isLightHeader
                      ? 'text-slate-900 hover:bg-slate-900/6'
                      : 'text-white hover:bg-white/12'
                  }`}
                  onClick={(event) => handleQuickPolarityToggle(event.currentTarget)}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    setSkinGalleryOpen(true)
                  }}
                >
                  {isDark ? <Sun /> : <Moon />}
                </GlassButtonGroupItem>
              </GlassButtonGroup>

              <GlassMenuContent align="end" side="bottom" className="min-w-60">
                <GlassMenuGroup>
                  <GlassMenuLabel>外观与体验</GlassMenuLabel>
                  <GlassMenuItem onSelect={() => setSkinGalleryOpen(true)}>
                    <Palette />
                    <span className="flex flex-1 items-center justify-between gap-2">
                      <span>外观与皮肤工坊</span>
                      <span className="rounded-full border border-current/20 bg-current/10 px-1.5 py-0.5 text-[10px] font-semibold">
                        {skin.name}
                      </span>
                    </span>
                  </GlassMenuItem>
                </GlassMenuGroup>
                <GlassMenuSeparator />
                <GlassMenuGroup>
                  <GlassMenuLabel>系统与本地存储</GlassMenuLabel>
                  <GlassMenuItem onSelect={() => setCacheOpen(true)}>
                    <Database />
                    <span>离线图包与缓存管理</span>
                  </GlassMenuItem>
                  <GlassMenuItem onSelect={() => setBackupOpen(true)}>
                    <ArchiveRestore />
                    <span>全站存档备份与恢复</span>
                  </GlassMenuItem>
                </GlassMenuGroup>
              </GlassMenuContent>
            </GlassMenu>
          </div>
        </header>

        {/* 数据主屏幕：真实 DOM 细线网格底纹 + 详情页属性氛围柔焦层，供透明玻璃折射 */}
        <main className="dex-grid-surface relative flex flex-1 flex-col rounded-b-[26px] text-[var(--dex-text)]">
          <div aria-hidden className="dex-detail-ambient-layer" />

          {/* 顶部装饰细凹槽线条（纯 DOM 色条，无伪元素/阴影依赖） */}
          <div aria-hidden className="relative z-10 flex items-center justify-between px-4 pt-2 sm:px-6">
            <span className="h-1 w-16 rounded-full bg-black/10 dark:bg-white/10" />
            <span className="text-[10px] font-semibold tracking-[0.2em] text-[var(--dex-text-muted)] uppercase">
              NATIONAL POKÉDEX · GEN 1–9
            </span>
            <span className="h-1 w-16 rounded-full bg-black/10 dark:bg-white/10" />
          </div>

          <div className="relative z-10 mx-auto w-full max-w-[1380px] flex-1 px-3 py-4 sm:px-5 sm:py-5 lg:px-6">
            {children}
          </div>

          <footer className="relative z-10 mt-auto border-t border-[var(--dex-border)] px-4 py-3 text-center text-xs text-[var(--dex-text-muted)] sm:px-6">
            数据源自本地神奇宝贝百科离线归档（2026-09-27）· 支持离线图片包导入与在线按需缓存
          </footer>
        </main>
      </div>

      {renderGlobalOverlays()}
    </div>
  )
}
