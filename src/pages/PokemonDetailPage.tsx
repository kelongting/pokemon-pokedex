import { useEffect, useMemo, useRef } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Eye,
  GitBranch,
  GitCompareArrows,
  Heart,
  Images,
  Info,
  MapPin,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Swords,
  Zap,
} from 'lucide-react'
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupText,
  GlassTabs,
} from '@/components/liquid-glass'
import { toast } from '@/components/liquid-glass/glass-toast'
import { HeroViewport } from '@/components/detail/HeroViewport'
import { ProfileTab } from '@/components/detail/ProfileTab'
import { DistributionTab } from '@/components/detail/DistributionTab'
import { EvolutionTab } from '@/components/detail/EvolutionTab'
import { BattleTab } from '@/components/detail/BattleTab'
import { MovesTab } from '@/components/detail/MovesTab'
import { GalleryTab } from '@/components/detail/GalleryTab'
import { LoreTab } from '@/components/detail/LoreTab'
import { usePokedexIndex, usePokemonDetail } from '@/hooks/usePokedexData'
import { useTrainerProgress } from '@/hooks/useTrainerProgress'
import { padPokemonId } from '@/lib/dataLoader'
import {
  openAbilityFromBridge,
  openMoveFromBridge,
  parseResumeDialogState,
  type ResumeDialogState,
} from '@/lib/encyclopediaBridge'
import { getProgressSnapshot } from '@/lib/storage'
import { centerHorizontalTabInContainer, resetAndroidPageScrollTop } from '@/lib/androidScroll'
import { isAndroidApp } from '@/lib/platform'
import { stopAllAudio } from '@/lib/speech'
import { setDetailAmbientColors } from '@/lib/theme'
import { getTypeStyle } from '@/lib/typeColors'
import type { PokemonDetail, PokemonFormProfile } from '@/types/pokemon'

const MIN_DEX_ID = 1
const MAX_DEX_ID = 1025

type DetailTabKey =
  | 'profile'
  | 'distribution'
  | 'evolution'
  | 'battle'
  | 'moves'
  | 'gallery'
  | 'lore'

const VALID_TABS: readonly DetailTabKey[] = [
  'profile',
  'distribution',
  'evolution',
  'battle',
  'moves',
  'gallery',
  'lore',
]

const ANDROID_DETAIL_TABS: ReadonlyArray<{
  key: DetailTabKey
  label: string
  fullLabel: string
  icon: typeof Info
}> = [
  { key: 'profile', label: '档案', fullLabel: '基础档案', icon: Info },
  { key: 'distribution', label: '分布', fullLabel: '地区分布', icon: MapPin },
  { key: 'evolution', label: '进化', fullLabel: '进化形态', icon: GitBranch },
  { key: 'battle', label: '对战', fullLabel: '对战能力', icon: Swords },
  { key: 'moves', label: '招式', fullLabel: '招式全表', icon: Zap },
  { key: 'gallery', label: '画廊', fullLabel: '形象画廊', icon: Images },
  { key: 'lore', label: '趣闻', fullLabel: '衍生趣闻', icon: Sparkles },
]

function parseValidDexId(raw: string | undefined): number | null {
  if (!raw) return null
  const digits = raw.replace(/\D+/g, '')
  if (!digits) return null
  const num = Number.parseInt(digits, 10)
  if (!Number.isInteger(num) || num < MIN_DEX_ID || num > MAX_DEX_ID) return null
  return num
}

function resolveTabParam(raw: string | null): DetailTabKey {
  if (raw && (VALID_TABS as readonly string[]).includes(raw)) {
    return raw as DetailTabKey
  }
  return 'profile'
}

interface DetailBackState {
  backTo?: string
  backLabel?: string
  resumeDialog?: ResumeDialogState
}

function resolveBackNavigation(state: unknown): {
  backTo: string
  backLabel: string
  resumeDialog: ResumeDialogState | null
  preservedState?: DetailBackState
} {
  const resumeDialog = parseResumeDialogState(state)
  if (state && typeof state === 'object') {
    const raw = state as DetailBackState
    if (
      typeof raw.backTo === 'string' &&
      raw.backTo.startsWith('/') &&
      !raw.backTo.startsWith('//')
    ) {
      const backLabel =
        typeof raw.backLabel === 'string' && raw.backLabel.trim()
          ? raw.backLabel.trim()
          : '返回上一页'
      return {
        backTo: raw.backTo,
        backLabel,
        resumeDialog,
        preservedState: resumeDialog
          ? { backTo: raw.backTo, backLabel, resumeDialog }
          : { backTo: raw.backTo, backLabel },
      }
    }
  }
  return {
    backTo: '/',
    backLabel: '返回大厅',
    resumeDialog,
    preservedState: resumeDialog ? { resumeDialog } : undefined,
  }
}

function buildFallbackForm(detail: PokemonDetail): PokemonFormProfile {
  return {
    key: 'default',
    name: '默认形态',
    kind: 'default',
    mediaId: detail.id,
    hasDistinctMedia: true,
    types: detail.types ?? ['一般'],
    category: detail.category || '',
    abilitiesDetail: detail.profile?.abilitiesDetail ?? [],
    height: detail.profile?.height || '',
    weight: detail.profile?.weight || '',
    bodyShape: detail.profile?.bodyShape || '',
    color: detail.profile?.color || '',
    catchRate: detail.profile?.catchRate || '',
    genderRatio: detail.profile?.genderRatio || '',
    eggGroups: detail.profile?.eggGroups ?? [],
    hatchCycles: detail.profile?.hatchCycles || '',
    expAt100: detail.profile?.expAt100 || '',
    evYield: detail.profile?.evYield || '',
    baseStatsIndex: 0,
    typeEffIndex: 0,
  }
}

function resolveForms(detail: PokemonDetail | null): PokemonFormProfile[] {
  if (!detail) return []
  const raw = detail.forms ?? []
  if (raw.length === 0) return [buildFallbackForm(detail)]
  return raw.map((form, idx) => ({
    ...form,
    key: form.key || (idx === 0 ? 'default' : `form-${idx}`),
    name: form.name || (idx === 0 ? '默认形态' : `形态 ${idx + 1}`),
    kind: form.kind || (idx === 0 ? 'default' : 'form'),
    mediaId:
      typeof form.mediaId === 'number' && Number.isFinite(form.mediaId) && form.mediaId > 0
        ? form.mediaId
        : detail.id,
    hasDistinctMedia: typeof form.hasDistinctMedia === 'boolean' ? form.hasDistinctMedia : true,
    types: form.types?.length ? form.types : detail.types ?? ['一般'],
    category: form.category || detail.category || '',
    abilitiesDetail: Array.isArray(form.abilitiesDetail)
      ? form.abilitiesDetail
      : detail.profile?.abilitiesDetail ?? [],
  }))
}

export default function PokemonDetailPage() {
  const { id } = useParams<{ id: string }>()
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { backTo, backLabel, resumeDialog, preservedState } = useMemo(
    () => resolveBackNavigation(location.state),
    [location.state],
  )

  const dexId = parseValidDexId(id)
  const { items: indexItems } = usePokedexIndex()
  const { detail, loading, error, reload } = usePokemonDetail(dexId ?? undefined)

  const {
    favoriteSet,
    seenSet,
    caughtSet,
    compareEntrySet,
    toggleFavorite,
    toggleSeen,
    toggleCaught,
    toggleCompare,
    restoreProgress,
  } = useTrainerProgress()

  const activeTab = resolveTabParam(searchParams.get('tab'))
  const formParam = searchParams.get('form')
  const androidTabListRef = useRef<HTMLDivElement | null>(null)
  const androidTabRefs = useRef<Partial<Record<DetailTabKey, HTMLButtonElement | null>>>({})

  // 安卓端进入详情页或切换宝可梦时，默认将页面垂直滚动位置归零，确保每次都从最顶部开始看
  useEffect(() => {
    if (!isAndroidApp()) return
    resetAndroidPageScrollTop()
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      return
    }
    const rafId = window.requestAnimationFrame(() => {
      resetAndroidPageScrollTop()
    })
    return () => {
      window.cancelAnimationFrame(rafId)
    }
  }, [dexId])

  const forms = useMemo(() => resolveForms(detail), [detail])
  const activeForm = useMemo<PokemonFormProfile | null>(() => {
    if (forms.length === 0) return null
    if (formParam) {
      const matched = forms.find((f) => f.key === formParam)
      if (matched) return matched
    }
    return forms[0]
  }, [forms, formParam])

  const hasDetailTabs = !loading && !error && Boolean(detail && activeForm)

  // 安卓端载入或切换 7 个横向详情标签时，仅操作标签条自身的水平居中滚动，不拉动整页纵向位置
  useEffect(() => {
    if (!isAndroidApp() || !hasDetailTabs) return
    centerHorizontalTabInContainer(
      androidTabListRef.current,
      androidTabRefs.current[activeTab],
    )
  }, [activeTab, hasDetailTabs, detail?.id])

  // 详情页主副属性氛围联动：进入/切换形态时注入柔和边角光场，离开页面自动清理
  useEffect(() => {
    const activeTypes = activeForm?.types ?? detail?.types ?? []
    if (activeTypes.length === 0) {
      setDetailAmbientColors(null)
      return
    }
    const primary = getTypeStyle(activeTypes[0])
    const secondary = getTypeStyle(activeTypes[1] ?? activeTypes[0])
    setDetailAmbientColors({
      primaryHex: primary.hex,
      secondaryHex: secondary.hex,
      primaryGlow: primary.softGlow,
      secondaryGlow: secondary.softGlow,
    })
  }, [activeForm, detail])

  useEffect(() => {
    return () => {
      setDetailAmbientColors(null)
    }
  }, [])

  // 切换宝可梦或离开详情页时立即停止所有叫声与语音朗读，杜绝快速切宠串音
  useEffect(() => {
    stopAllAudio()
    return () => {
      stopAllAudio()
    }
  }, [dexId])

  const setActiveTab = (next: DetailTabKey) => {
    const params = new URLSearchParams(searchParams)
    if (next === 'profile') params.delete('tab')
    else params.set('tab', next)
    setSearchParams(params, { replace: true, state: preservedState })
  }

  const handleSelectForm = (nextFormKey: string) => {
    const params = new URLSearchParams(searchParams)
    const defaultKey = forms[0]?.key ?? 'default'
    if (!nextFormKey || nextFormKey === defaultKey || nextFormKey === 'default') {
      params.delete('form')
    } else {
      params.set('form', nextFormKey)
    }
    setSearchParams(params, { replace: true, state: preservedState })
  }

  const prevId = dexId !== null && dexId > MIN_DEX_ID ? dexId - 1 : null
  const nextId = dexId !== null && dexId < MAX_DEX_ID ? dexId + 1 : null
  const neighborTabQuery = activeTab === 'profile' ? '' : `?tab=${activeTab}`

  const neighborMap = useMemo(() => {
    const map = new Map<number, string>()
    for (const item of indexItems) {
      map.set(item.id, item.nameZh)
    }
    return map
  }, [indexItems])

  // 支持左右方向键快捷翻页（避开弹窗、输入框、文本框、下拉与按钮）
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target?.closest('[role="dialog"]') || document.querySelector('[role="dialog"]')) {
        return
      }
      if (target) {
        const tag = target.tagName.toLowerCase()
        if (
          tag === 'input' ||
          tag === 'textarea' ||
          tag === 'select' ||
          target.isContentEditable ||
          target.closest('[role="tablist"]') ||
          target.closest('[role="radiogroup"]') ||
          target.closest('[role="toolbar"]') ||
          target.closest('[data-glass-carousel]')
        ) {
          return
        }
      }
      if (event.key === 'ArrowLeft' && prevId !== null) {
        navigate(`/pokemon/${padPokemonId(prevId)}${neighborTabQuery}`, { state: preservedState })
      } else if (event.key === 'ArrowRight' && nextId !== null) {
        navigate(`/pokemon/${padPokemonId(nextId)}${neighborTabQuery}`, { state: preservedState })
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [navigate, prevId, nextId, neighborTabQuery, preservedState])

  // 边界非法编号处理
  if (dexId === null) {
    return (
      <div className="flex min-h-[52vh] flex-col items-center justify-center gap-4 rounded-[26px] border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-8 text-center">
        <div className="text-5xl font-black tracking-tight text-[var(--dex-accent-text)]">
          404
        </div>
        <h1 className="text-xl font-bold text-[var(--dex-text)]">
          未找到对应的宝可梦编号
        </h1>
        <p className="max-w-md text-sm text-[var(--dex-text-muted)]">
          当前全国图鉴收录范围为 #0001（妙蛙种子）至 #1025（桃歹郎）。输入的编号「{id ?? ''}」超出范围或格式无效。
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <GlassButton asChild size="md" material="tinted" className="bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]">
            <Link to={backTo}>{backTo === '/' ? '返回图鉴大厅' : backLabel}</Link>
          </GlassButton>
          <GlassButton asChild size="md">
            <Link to="/pokemon/0025">查看 #0025 皮卡丘</Link>
          </GlassButton>
        </div>
      </div>
    )
  }

  const defaultFormKey = forms[0]?.key ?? 'default'
  const activeFormKeyForCompare = activeForm
    ? activeForm.key !== defaultFormKey && activeForm.key !== 'default'
      ? activeForm.key
      : null
    : formParam && formParam !== 'default'
      ? formParam
      : null

  const isFav = favoriteSet.has(dexId)
  const isSeen = seenSet.has(dexId)
  const isCaught = caughtSet.has(dexId)
  const isCompared = compareEntrySet.has(`${dexId}:${activeFormKeyForCompare ?? 'default'}`)
  const displayName = detail?.nameZh ?? neighborMap.get(dexId) ?? `#${padPokemonId(dexId)}`
  const activeCompareLabel =
    activeFormKeyForCompare && activeForm?.name
      ? activeForm.name.includes(displayName)
        ? activeForm.name
        : `${displayName}（${activeForm.name}）`
      : displayName

  const runWithUndo = (title: string, description: string, action: () => void) => {
    const prevSnapshot = getProgressSnapshot()
    action()
    toast.success(title, {
      description,
      action: {
        label: '撤销',
        onAction: () => {
          restoreProgress(prevSnapshot)
        },
      },
    })
  }

  const handleToggleSeen = () => {
    runWithUndo(
      isSeen ? `已取消「${displayName}」遇见标记` : `已标记遇见「${displayName}」`,
      isSeen ? '关联的已收服状态已同步取消。' : '可在大厅筛选查看遇见进度。',
      () => {
        toggleSeen(dexId)
      },
    )
  }

  const handleToggleCaught = () => {
    runWithUndo(
      isCaught ? `已取消「${displayName}」收服标记` : `成功收服「${displayName}」`,
      isCaught ? '仍保留已遇见记录。' : '已自动同步勾选为已遇见。',
      () => {
        toggleCaught(dexId)
      },
    )
  }

  const handleToggleFavorite = () => {
    runWithUndo(
      isFav ? `已将「${displayName}」移出收藏` : `已收藏「${displayName}」`,
      isFav ? '可随时重新加入收藏清单。' : '可在图鉴大厅一键筛选收藏。',
      () => {
        toggleFavorite(dexId)
      },
    )
  }

  const handleToggleCompare = () => {
    const prevSnapshot = getProgressSnapshot()
    const result = toggleCompare(dexId, activeFormKeyForCompare)
    if (!result.added) {
      toast.info(`已将「${activeCompareLabel}」移出对比槽`, {
        action: { label: '撤销', onAction: () => restoreProgress(prevSnapshot) },
      })
      return
    }
    const replacedName = result.replacedId
      ? neighborMap.get(result.replacedId) ?? `#${padPokemonId(result.replacedId)}`
      : null
    toast.success(`已将「${activeCompareLabel}」加入对比`, {
      description: replacedName
        ? `对比槽已满，已替换「${replacedName}」。当前共 ${result.compareIds.length}/2 只。`
        : `当前已选 ${result.compareIds.length}/2 只，前往顶部“对比”查看双精灵分析。`,
      action: { label: '撤销', onAction: () => restoreProgress(prevSnapshot) },
    })
  }

  const isAndroid = isAndroidApp()
  const topControlSize = isAndroid ? 'lg' : 'md'
  const androidGroupItemTouchClass = isAndroid ? 'min-h-12 min-w-12' : ''

  return (
    <div className={`flex flex-col ${isAndroid ? 'gap-2.5' : 'gap-4'}`}>
      {isAndroid ? (
        /* 安卓专属顶部动作栏：彻底隐藏重复「← 返回大厅」，将 < #XXXX > 与 遇见/收服/收藏/对比 压缩为同一单行 */
        <nav aria-label="详情页快捷操作" className="flex flex-col gap-1.5">
          {resumeDialog && (
            <button
              type="button"
              onClick={() => {
                if (resumeDialog.kind === 'move') {
                  openMoveFromBridge(resumeDialog.name, {
                    gen: resumeDialog.gen,
                    method: resumeDialog.method,
                    sort: resumeDialog.sort,
                    filter: resumeDialog.filter,
                    clearHistory: true,
                  })
                } else {
                  openAbilityFromBridge(resumeDialog.name, { clearHistory: true })
                }
              }}
              className="inline-flex h-9 w-fit max-w-full cursor-pointer items-center gap-1.5 rounded-full border border-sky-400/70 bg-sky-50/90 px-3 text-xs font-semibold text-sky-900 dark:border-sky-500/45 dark:bg-sky-950/60 dark:text-sky-100"
            >
              <RotateCcw className="size-3.5 shrink-0" />
              <span className="truncate">
                回到{resumeDialog.kind === 'move' ? '招式' : '特性'}：{resumeDialog.name}
              </span>
            </button>
          )}

          <div className="flex flex-nowrap items-center justify-between gap-2">
            {/* 左侧：< #XXXX > 上下一只切换 */}
            <div
              role="group"
              aria-label="连续翻页"
              className="inline-flex shrink-0 items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-0.5"
            >
              <button
                type="button"
                disabled={prevId === null}
                aria-label={
                  prevId !== null
                    ? `上一只：#${padPokemonId(prevId)} ${neighborMap.get(prevId) ?? ''}`
                    : '已是第一只宝可梦'
                }
                onClick={() => {
                  if (prevId !== null) {
                    navigate(`/pokemon/${padPokemonId(prevId)}${neighborTabQuery}`, {
                      state: preservedState,
                    })
                  }
                }}
                className="inline-flex h-9 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text)] transition active:scale-95 active:bg-black/5 disabled:opacity-35 dark:active:bg-white/10"
              >
                <ChevronLeft className="size-4" />
              </button>
              <span className="lg-num px-1.5 text-xs font-extrabold tracking-wide whitespace-nowrap text-[var(--dex-text)]">
                #{padPokemonId(dexId)}
              </span>
              <button
                type="button"
                disabled={nextId === null}
                aria-label={
                  nextId !== null
                    ? `下一只：#${padPokemonId(nextId)} ${neighborMap.get(nextId) ?? ''}`
                    : '已是最后一只宝可梦'
                }
                onClick={() => {
                  if (nextId !== null) {
                    navigate(`/pokemon/${padPokemonId(nextId)}${neighborTabQuery}`, {
                      state: preservedState,
                    })
                  }
                }}
                className="inline-flex h-9 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text)] transition active:scale-95 active:bg-black/5 disabled:opacity-35 dark:active:bg-white/10"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>

            {/* 右侧：遇见 / 收服 / 收藏 / 对比 4 枚精致紧凑圆钮（不折行） */}
            <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
              <button
                type="button"
                aria-pressed={isSeen}
                aria-label={isSeen ? '取消已遇见' : '标记为已遇见'}
                title={isSeen ? '已遇见' : '遇见'}
                onClick={handleToggleSeen}
                className={`inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border transition active:scale-95 ${
                  isSeen
                    ? 'border-sky-500/70 bg-sky-500/16 text-sky-700 dark:border-sky-400/60 dark:bg-sky-400/20 dark:text-sky-200'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]'
                }`}
              >
                <Eye className="size-4" />
              </button>

              <button
                type="button"
                aria-pressed={isCaught}
                aria-label={isCaught ? '取消已收服' : '标记为已收服'}
                title={isCaught ? '已收服' : '收服'}
                onClick={handleToggleCaught}
                className={`inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border transition active:scale-95 ${
                  isCaught
                    ? 'border-emerald-500/70 bg-emerald-500/16 text-emerald-700 dark:border-emerald-400/60 dark:bg-emerald-400/20 dark:text-emerald-200'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]'
                }`}
              >
                <CircleCheck className="size-4" />
              </button>

              <button
                type="button"
                aria-pressed={isFav}
                aria-label={isFav ? '取消收藏' : '加入收藏'}
                title={isFav ? '已收藏' : '收藏'}
                onClick={handleToggleFavorite}
                className={`inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border transition active:scale-95 ${
                  isFav
                    ? 'border-rose-500/70 bg-rose-500/16 text-rose-700 dark:border-rose-400/60 dark:bg-rose-400/20 dark:text-rose-200'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]'
                }`}
              >
                <Heart className={`size-4 ${isFav ? 'fill-current' : ''}`} />
              </button>

              <button
                type="button"
                aria-pressed={isCompared}
                aria-label={isCompared ? '从对比槽移出' : '加入双精灵对比'}
                title={isCompared ? '已选对比' : '对比'}
                onClick={handleToggleCompare}
                className={`inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border transition active:scale-95 ${
                  isCompared
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]'
                }`}
              >
                <GitCompareArrows className="size-4" />
              </button>
            </div>
          </div>
        </nav>
      ) : (
        /* 顶部动作栏：独立按钮间距 gap-2（>= 8px），同行统一 size="md" (40px)；Web/桌面端原样保留 */
        <nav
          aria-label="详情页快捷操作"
          className="flex flex-wrap items-center justify-between gap-2.5"
        >
        <div className="flex flex-wrap items-center gap-2">
          <GlassButton
            asChild
            size={topControlSize}
            className={isAndroid ? 'min-h-12 min-w-12' : ''}
            icon={<ArrowLeft />}
            iconPosition="start"
          >
            <Link to={backTo}>{backLabel}</Link>
          </GlassButton>

          {resumeDialog && (
            <button
              type="button"
              onClick={() => {
                if (resumeDialog.kind === 'move') {
                  openMoveFromBridge(resumeDialog.name, {
                    gen: resumeDialog.gen,
                    method: resumeDialog.method,
                    sort: resumeDialog.sort,
                    filter: resumeDialog.filter,
                    clearHistory: true,
                  })
                } else {
                  openAbilityFromBridge(resumeDialog.name, { clearHistory: true })
                }
              }}
              className={`inline-flex ${isAndroid ? 'min-h-12' : 'h-10'} cursor-pointer items-center gap-1.5 rounded-full border border-sky-400/70 bg-sky-50/90 px-3.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:border-sky-500/45 dark:bg-sky-950/60 dark:text-sky-100 dark:hover:bg-sky-900/70`}
            >
              <RotateCcw className="size-3.5 shrink-0" />
              <span className="max-w-[12rem] truncate">
                回到{resumeDialog.kind === 'move' ? '招式' : '特性'}：{resumeDialog.name}
              </span>
            </button>
          )}

          <GlassButtonGroup size={topControlSize} material="clear" aria-label="连续翻页">
            <GlassButtonGroupItem
              disabled={prevId === null}
              className={androidGroupItemTouchClass}
              aria-label={
                prevId !== null
                  ? `上一只：#${padPokemonId(prevId)} ${neighborMap.get(prevId) ?? ''}`
                  : '已是第一只宝可梦'
              }
              onClick={() => {
                if (prevId !== null) {
                  navigate(`/pokemon/${padPokemonId(prevId)}${neighborTabQuery}`, { state: preservedState })
                }
              }}
            >
              <ChevronLeft />
              <span className="hidden sm:inline">
                {prevId !== null ? neighborMap.get(prevId) || `#${padPokemonId(prevId)}` : '无'}
              </span>
            </GlassButtonGroupItem>

            <GlassButtonGroupText className="lg-num px-2 text-xs font-bold">
              #{padPokemonId(dexId)}
            </GlassButtonGroupText>

            <GlassButtonGroupItem
              disabled={nextId === null}
              className={androidGroupItemTouchClass}
              aria-label={
                nextId !== null
                  ? `下一只：#${padPokemonId(nextId)} ${neighborMap.get(nextId) ?? ''}`
                  : '已是最后一只宝可梦'
              }
              onClick={() => {
                if (nextId !== null) {
                  navigate(`/pokemon/${padPokemonId(nextId)}${neighborTabQuery}`, { state: preservedState })
                }
              }}
            >
              <span className="hidden sm:inline">
                {nextId !== null ? neighborMap.get(nextId) || `#${padPokemonId(nextId)}` : '无'}
              </span>
              <ChevronRight />
            </GlassButtonGroupItem>
          </GlassButtonGroup>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <GlassButtonGroup size={topControlSize} material="clear" aria-label="训练家进度标记">
            <GlassButtonGroupItem
              aria-pressed={isSeen}
              aria-label={isSeen ? '取消已遇见' : '标记为已遇见'}
              onClick={handleToggleSeen}
              className={`${androidGroupItemTouchClass} ${
                isSeen
                  ? 'bg-sky-500/15 text-sky-700 dark:bg-sky-400/20 dark:text-sky-200'
                  : ''
              }`.trim()}
            >
              <Eye />
              <span className="hidden sm:inline">{isSeen ? '已遇' : '遇见'}</span>
            </GlassButtonGroupItem>

            <GlassButtonGroupItem
              aria-pressed={isCaught}
              aria-label={isCaught ? '取消已收服' : '标记为已收服'}
              onClick={handleToggleCaught}
              className={`${androidGroupItemTouchClass} ${
                isCaught
                  ? 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-200'
                  : ''
              }`.trim()}
            >
              <CircleCheck />
              <span className="hidden sm:inline">{isCaught ? '已收' : '收服'}</span>
            </GlassButtonGroupItem>

            <GlassButtonGroupItem
              aria-pressed={isFav}
              aria-label={isFav ? '取消收藏' : '加入收藏'}
              onClick={handleToggleFavorite}
              className={`${androidGroupItemTouchClass} ${
                isFav
                  ? 'bg-rose-500/15 text-rose-700 dark:bg-rose-400/20 dark:text-rose-200'
                  : ''
              }`.trim()}
            >
              <Heart className={isFav ? 'fill-current' : ''} />
              <span className="hidden sm:inline">{isFav ? '已藏' : '收藏'}</span>
            </GlassButtonGroupItem>
          </GlassButtonGroup>

          <GlassButton
            size={topControlSize}
            material={isCompared ? 'tinted' : 'clear'}
            className={`${isAndroid ? 'min-h-12 min-w-12' : ''} ${
              isCompared ? 'bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]' : ''
            }`.trim()}
            icon={<GitCompareArrows />}
            iconPosition="start"
            onClick={handleToggleCompare}
            aria-label={isCompared ? '从对比槽移出' : '加入双精灵对比'}
          >
            {isCompared ? '已选对比' : '对比'}
          </GlassButton>
        </div>
      </nav>
      )}

      {/* 加载中 / 出错 / 主体双栏内容 */}
      {loading && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
          <div className="h-[520px] animate-pulse rounded-[26px] border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]" />
          <div className="flex flex-col gap-3">
            <div className="h-12 w-full animate-pulse rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]" />
            <div className="h-[440px] w-full animate-pulse rounded-[26px] border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]" />
          </div>
        </div>
      )}

      {!loading && error && (
        <div className="flex min-h-[42vh] flex-col items-center justify-center gap-3 rounded-[26px] border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-8 text-center">
          <h2 className="text-lg font-bold text-[var(--dex-text)]">
            加载 #{padPokemonId(dexId)} 详情档案失败
          </h2>
          <p className="max-w-md text-sm text-[var(--dex-text-muted)]">{error}</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <GlassButton
              size="md"
              material="tinted"
              className="bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]"
              icon={<RefreshCw />}
              iconPosition="start"
              onClick={() => void reload(true)}
            >
              重新加载
            </GlassButton>
            <GlassButton asChild size="md">
              <Link to={backTo}>{backLabel}</Link>
            </GlassButton>
          </div>
        </div>
      )}

      {!loading && !error && detail && activeForm && (
        <div
          className={`grid grid-cols-1 items-start ${
            isAndroid
              ? 'gap-2.5 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]'
              : 'gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] xl:grid-cols-[minmax(0,410px)_minmax(0,1fr)] xl:gap-5'
          }`}
        >
          {/* 左侧：主观测视窗（桌面端吸附随屏） */}
          <div className="lg:sticky lg:top-4">
            <HeroViewport
              key={detail.id}
              detail={detail}
              forms={forms}
              activeForm={activeForm}
              onSelectForm={handleSelectForm}
            />
          </div>

          {/* 右侧：7 标签深度资料区 */}
          <div className={`flex min-w-0 flex-col ${isAndroid ? 'gap-2' : 'gap-3'}`}>
            {isAndroid ? (
              /* 安卓专属：7 个详情标签改为单行横向平滑滚动胶囊条，绝不折两行 */
              <div
                ref={androidTabListRef}
                role="tablist"
                aria-label="详情资料标签"
                className="android-no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto py-0.5"
              >
                {ANDROID_DETAIL_TABS.map((t) => {
                  const Icon = t.icon
                  const isActive = activeTab === t.key
                  return (
                    <button
                      key={t.key}
                      ref={(el) => {
                        androidTabRefs.current[t.key] = el
                      }}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-label={t.fullLabel}
                      onClick={() => setActiveTab(t.key)}
                      className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-bold whitespace-nowrap transition ${
                        isActive
                          ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]'
                      }`}
                    >
                      <Icon className="size-3.5 shrink-0" />
                      <span>{t.label}</span>
                    </button>
                  )
                })}
              </div>
            ) : (
              /* 双排 GlassTabs（4 + 3，遵守 2-5 项规范，全部 7 项 1 次点击直达，Web/桌面原样保留） */
              <div className="flex flex-wrap items-center gap-2">
              <GlassTabs<DetailTabKey>
                aria-label="核心资料标签"
                size="sm"
                value={
                  (['profile', 'distribution', 'evolution', 'battle'] as const).includes(
                    activeTab as 'profile' | 'distribution' | 'evolution' | 'battle',
                  )
                    ? activeTab
                    : null
                }
                onValueChange={setActiveTab}
                options={[
                  {
                    value: 'profile',
                    'aria-label': '基础档案',
                    icon: <Info className="hidden sm:block" />,
                    label: (
                      <>
                        <span className="sm:hidden">档案</span>
                        <span className="hidden sm:inline">基础档案</span>
                      </>
                    ),
                  },
                  {
                    value: 'distribution',
                    'aria-label': '地区分布',
                    icon: <MapPin className="hidden sm:block" />,
                    label: (
                      <>
                        <span className="sm:hidden">分布</span>
                        <span className="hidden sm:inline">地区分布</span>
                      </>
                    ),
                  },
                  {
                    value: 'evolution',
                    'aria-label': '进化形态',
                    icon: <GitBranch className="hidden sm:block" />,
                    label: (
                      <>
                        <span className="sm:hidden">进化</span>
                        <span className="hidden sm:inline">进化形态</span>
                      </>
                    ),
                  },
                  {
                    value: 'battle',
                    'aria-label': '对战能力',
                    icon: <Swords className="hidden sm:block" />,
                    label: (
                      <>
                        <span className="sm:hidden">对战</span>
                        <span className="hidden sm:inline">对战能力</span>
                      </>
                    ),
                  },
                ]}
              />

              <GlassTabs<DetailTabKey>
                aria-label="进阶与衍生标签"
                size="sm"
                value={
                  (['moves', 'gallery', 'lore'] as const).includes(
                    activeTab as 'moves' | 'gallery' | 'lore',
                  )
                    ? activeTab
                    : null
                }
                onValueChange={setActiveTab}
                options={[
                  {
                    value: 'moves',
                    'aria-label': '招式全表',
                    icon: <Zap className="hidden sm:block" />,
                    label: (
                      <>
                        <span className="sm:hidden">招式</span>
                        <span className="hidden sm:inline">招式全表</span>
                      </>
                    ),
                  },
                  {
                    value: 'gallery',
                    'aria-label': '形象画廊',
                    icon: <Images className="hidden sm:block" />,
                    label: (
                      <>
                        <span className="sm:hidden">画廊</span>
                        <span className="hidden sm:inline">形象画廊</span>
                      </>
                    ),
                  },
                  {
                    value: 'lore',
                    'aria-label': '衍生趣闻',
                    icon: <Sparkles className="hidden sm:block" />,
                    label: (
                      <>
                        <span className="sm:hidden">趣闻</span>
                        <span className="hidden sm:inline">衍生趣闻</span>
                      </>
                    ),
                  },
                ]}
              />
            </div>
            )}

            {/* 资料面板（普通高可读底板与细边框，绝不拿 GlassCard 做整页/长内容外框） */}
            <section
              key={`${detail.id}-${activeTab}`}
              aria-live="polite"
              className={
                isAndroid
                  ? 'min-w-0 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3'
                  : 'min-w-0 rounded-[26px] border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4 sm:p-5'
              }
            >
              {activeTab === 'profile' && (
                <ProfileTab
                  detail={detail}
                  forms={forms}
                  activeForm={activeForm}
                  onSelectForm={handleSelectForm}
                />
              )}
              {activeTab === 'distribution' && (
                <DistributionTab detail={detail} activeForm={activeForm} />
              )}
              {activeTab === 'evolution' && (
                <EvolutionTab
                  detail={detail}
                  forms={forms}
                  activeForm={activeForm}
                  onSelectForm={handleSelectForm}
                />
              )}
              {activeTab === 'battle' && (
                <BattleTab detail={detail} activeForm={activeForm} />
              )}
              {activeTab === 'moves' && (
                <MovesTab key={detail.id} detail={detail} activeForm={activeForm} />
              )}
              {activeTab === 'gallery' && (
                <GalleryTab detail={detail} activeForm={activeForm} />
              )}
              {activeTab === 'lore' && <LoreTab detail={detail} />}
            </section>
          </div>
        </div>
      )}
    </div>
  )
}
