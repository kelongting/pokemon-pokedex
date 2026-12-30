import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, BookOpen, RefreshCw, Sparkles, Swords } from 'lucide-react'
import { GlassButton, GlassTabs } from '@/components/liquid-glass'
import { toast } from '@/components/liquid-glass/glass-toast'
import { MoveCatalogView } from '@/components/moves/MoveCatalogView'
import { MoveComboFinder } from '@/components/moves/MoveComboFinder'
import {
  loadEggParents,
  loadMoveLearnsets,
  loadMovesList,
  loadMovesMap,
} from '@/lib/dataLoader'
import { isAndroidApp } from '@/lib/platform'
import {
  buildDraftSignature,
  buildWorkshopSearchParams,
  createDefaultDraft,
  createSlotId,
  MAX_COMBO_SLOTS,
  MOVES_DRAFT_UPDATED_EVENT,
  parseWorkshopSearchParams,
  readDraftFromStorage,
  writeDraftToStorage,
  type EggParentModeState,
  type MoveWorkshopDraft,
  type MoveWorkshopTab,
} from '@/lib/moveWorkshopState'
import type {
  EggParentsMap,
  MoveEntryDict,
  MoveLearnsetData,
  PokemonIndexItem,
} from '@/types/pokemon'

interface MovesWorkshopPageProps {
  items: PokemonIndexItem[]
}

export function MovesWorkshopPage({ items }: MovesWorkshopPageProps) {
  const [searchParams, setSearchParams] = useSearchParams()

  const initialParsed = useMemo(() => parseWorkshopSearchParams(searchParams), [])
  const [tab, setTab] = useState<MoveWorkshopTab>(initialParsed.tab)
  const [eggMode, setEggMode] = useState<EggParentModeState | null>(initialParsed.eggMode)
  const [draft, setDraft] = useState<MoveWorkshopDraft>(() => {
    if (initialParsed.hasExplicitFilter && initialParsed.draft) {
      return initialParsed.draft
    }
    return readDraftFromStorage() ?? createDefaultDraft()
  })

  const [movesList, setMovesList] = useState<MoveEntryDict[]>([])
  const [movesMap, setMovesMap] = useState<Map<string, MoveEntryDict>>(() => new Map())
  const [learnsets, setLearnsets] = useState<MoveLearnsetData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [eggParents, setEggParents] = useState<EggParentsMap | null>(null)
  const [eggParentsLoading, setEggParentsLoading] = useState(false)
  const [eggParentsError, setEggParentsError] = useState<string | null>(null)

  const lastWrittenSigRef = useRef<string>(buildDraftSignature(draft))
  const lastSearchRef = useRef<string>(searchParams.toString())
  const draftRef = useRef<MoveWorkshopDraft>(draft)
  useEffect(() => {
    draftRef.current = draft
  }, [draft])

  const moveNameById = useMemo(() => {
    const map = new Map<number, string>()
    for (const m of movesList) map.set(m.id, m.nameZh)
    return map
  }, [movesList])

  const loadCoreData = useCallback(async (force = false) => {
    setLoading(true)
    setError(null)
    try {
      const [list, map, ls] = await Promise.all([
        loadMovesList(force),
        loadMovesMap(force),
        loadMoveLearnsets(force),
      ])
      setMovesList(list)
      setMovesMap(map)
      setLearnsets(ls)
    } catch (err) {
      setError(err instanceof Error ? err.message : '招式工坊数据加载失败，请重试。')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadCoreData(false)
  }, [loadCoreData])

  const ensureEggParentsLoaded = useCallback(async (force = false) => {
    setEggParentsLoading(true)
    setEggParentsError(null)
    try {
      const data = await loadEggParents(force)
      setEggParents(data)
    } catch (err) {
      setEggParentsError(err instanceof Error ? err.message : '蛋招式亲代索引加载失败。')
    } finally {
      setEggParentsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (eggMode && !eggParents && !eggParentsLoading && !eggParentsError) {
      void ensureEggParentsLoaded(false)
    }
  }, [eggMode, eggParents, eggParentsLoading, eggParentsError, ensureEggParentsLoaded])

  // 响应外部导航变更 URL（例如从详情页蛋招式按钮二次跳入 ?mode=egg）
  useEffect(() => {
    const currentStr = searchParams.toString()
    if (currentStr === lastSearchRef.current) return
    lastSearchRef.current = currentStr
    const parsed = parseWorkshopSearchParams(searchParams)
    setTab(parsed.tab)
    setEggMode(parsed.eggMode)
    if (parsed.hasExplicitFilter && parsed.draft) {
      const nextSig = buildDraftSignature(parsed.draft)
      if (nextSig !== lastWrittenSigRef.current) {
        lastWrittenSigRef.current = nextSig
        setDraft(parsed.draft)
        writeDraftToStorage(parsed.draft)
      }
    }
  }, [searchParams])

  // 监听来自弹窗或其他标签的外部草稿更新事件
  useEffect(() => {
    const handleExternalDraft = () => {
      const stored = readDraftFromStorage()
      if (!stored) return
      const nextSig = buildDraftSignature(stored)
      if (nextSig === lastWrittenSigRef.current) return
      lastWrittenSigRef.current = nextSig
      setDraft(stored)
    }
    window.addEventListener(MOVES_DRAFT_UPDATED_EVENT, handleExternalDraft)
    return () => window.removeEventListener(MOVES_DRAFT_UPDATED_EVENT, handleExternalDraft)
  }, [])

  // 草稿、Tab 或亲本模式变化时双向同步到 sessionStorage 与 URL
  useEffect(() => {
    const nextSig = buildDraftSignature(draft)
    if (nextSig !== lastWrittenSigRef.current) {
      lastWrittenSigRef.current = nextSig
      writeDraftToStorage(draft)
    }
    const nextParams = buildWorkshopSearchParams(draft, tab, eggMode)
    const nextStr = nextParams.toString()
    if (nextStr !== searchParams.toString()) {
      lastSearchRef.current = nextStr
      setSearchParams(nextParams, { replace: true })
    }
  }, [draft, tab, eggMode, searchParams, setSearchParams])

  const handleDraftChange = useCallback(
    (updater: (prev: MoveWorkshopDraft) => MoveWorkshopDraft) => {
      setDraft((prev) => {
        const next = updater(prev)
        return next
      })
    },
    [],
  )

  const handleAddMoveToCombo = useCallback((canonicalName: string) => {
    const prev = draftRef.current
    if (prev.slots.some((s) => s.moveNames.includes(canonicalName))) {
      toast.info(`「${canonicalName}」已在反查槽位中`)
      return
    }
    const emptyIdx = prev.slots.findIndex((s) => s.moveNames.length === 0)
    let next: MoveWorkshopDraft
    if (emptyIdx >= 0) {
      next = {
        ...prev,
        slots: prev.slots.map((s, idx) =>
          idx === emptyIdx ? { ...s, moveNames: [canonicalName] } : s,
        ),
      }
    } else if (prev.slots.length < MAX_COMBO_SLOTS) {
      next = {
        ...prev,
        slots: [
          ...prev.slots,
          { id: createSlotId(), moveNames: [canonicalName], methodFilter: 'all' },
        ],
      }
    } else {
      toast.error(`反查槽位已达上限（${MAX_COMBO_SLOTS} 槽），请先清理后再添加`)
      return
    }
    draftRef.current = next
    setDraft(next)
    toast.success(`已将「${canonicalName}」加入多招式反查`)
  }, [])

  const handleSearchUniversalFather = useCallback(
    (moveName: string, gen: number, eggGroup?: string) => {
      setEggMode(null)
      setTab('combo')
      setDraft((prev) => ({
        ...prev,
        gen,
        eggGroup: eggGroup || undefined,
        slots: [{ id: createSlotId(), moveNames: [moveName], methodFilter: 'noEgg' }],
      }))
      toast.success(`已切换为「${moveName}」${eggGroup ? ` · ${eggGroup}蛋群` : ''}万能父本反查`)
    },
    [],
  )

  const isAndroid = isAndroidApp()
  const comboSelectedMoveCount = useMemo(
    () => draft.slots.reduce((acc, s) => acc + s.moveNames.length, 0),
    [draft.slots],
  )

  return (
    <div className={isAndroid ? 'flex flex-col gap-2.5' : 'flex flex-col gap-4'}>
      {/* 顶部标题与双 Tab 切换栏（P03 门控：安卓端隐藏重复大头，直接展示紧凑双段切换） */}
      {isAndroid ? (
        <div
          role="tablist"
          aria-label="招式工坊视图切换"
          className="grid grid-cols-2 gap-1 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'catalog'}
            onClick={() => setTab('catalog')}
            className={`inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold whitespace-nowrap transition-colors ${
              tab === 'catalog'
                ? 'bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                : 'text-[var(--dex-text-muted)] active:bg-black/5 dark:active:bg-white/10'
            }`}
          >
            <BookOpen className="size-3.5 shrink-0" />
            <span>招式百科</span>
            {movesList.length > 0 && (
              <span
                className={`lg-num rounded-full px-1.5 py-0 text-[10px] font-semibold ${
                  tab === 'catalog'
                    ? 'bg-white/20 text-current'
                    : 'bg-black/[0.06] text-[var(--dex-text-muted)] dark:bg-white/10'
                }`}
              >
                {movesList.length}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'combo'}
            onClick={() => setTab('combo')}
            className={`inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold whitespace-nowrap transition-colors ${
              tab === 'combo'
                ? 'bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                : 'text-[var(--dex-text-muted)] active:bg-black/5 dark:active:bg-white/10'
            }`}
          >
            <Sparkles className="size-3.5 shrink-0" />
            <span>组合反查</span>
            {comboSelectedMoveCount > 0 && (
              <span
                className={`lg-num rounded-full px-1.5 py-0 text-[10px] font-semibold ${
                  tab === 'combo'
                    ? 'bg-white/20 text-current'
                    : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                }`}
              >
                {comboSelectedMoveCount}
              </span>
            )}
          </button>
        </div>
      ) : (
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <GlassButton asChild size="lg" icon={<ArrowLeft />} iconPosition="start">
              <Link to="/">返回图鉴</Link>
            </GlassButton>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight sm:text-xl">招式工坊</h1>
                {movesList.length > 0 && (
                  <span className="lg-num rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
                    全世代 {movesList.length} 招（独立招式）
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--dex-text-muted)]">
                按独立招式检索全世代 {movesList.length > 0 ? movesList.length : 935} 招（属性、威力、机制与习得），或按多招式组合反查宝可梦与遗传亲本
              </p>
            </div>
          </div>

          <GlassTabs<MoveWorkshopTab>
            aria-label="招式工坊视图切换"
            value={tab}
            onValueChange={setTab}
            size="lg"
            options={[
              {
                value: 'catalog',
                label: '全量招式百科',
                icon: <BookOpen />,
              },
              {
                value: 'combo',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <span>多招式反查</span>
                    {comboSelectedMoveCount > 0 && (
                      <span className="lg-num inline-flex min-w-[18px] items-center justify-center rounded-full bg-amber-400/90 px-1.5 text-[11px] leading-[18px] font-bold text-neutral-950 shadow-2xs dark:bg-amber-400/25 dark:text-amber-200 dark:ring-1 dark:ring-amber-400/40">
                        {comboSelectedMoveCount}
                      </span>
                    )}
                  </span>
                ),
                'aria-label':
                  comboSelectedMoveCount > 0
                    ? `多招式反查（已选 ${comboSelectedMoveCount} 个招式）`
                    : '多招式反查',
                icon: <Sparkles />,
              },
            ]}
          />
        </header>
      )}

      {/* 主体内容 */}
      {loading ? (
        <section
          aria-label="正在加载招式工坊数据"
          className="flex min-h-72 flex-col items-center justify-center gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 p-8 text-center"
        >
          <Swords className="size-8 animate-pulse text-red-500/75" />
          <p className="text-sm font-semibold text-[var(--dex-text)]">正在加载全量招式与习得索引…</p>
          <p className="text-xs text-[var(--dex-text-muted)]">
            首次加载后会自动缓存，后续切换秒开。
          </p>
        </section>
      ) : error || !learnsets ? (
        <section
          aria-label="招式工坊数据加载失败"
          className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-3xl border border-rose-300/70 bg-rose-50/75 p-8 text-center dark:border-rose-500/40 dark:bg-rose-950/35"
        >
          <p className="text-sm font-bold text-rose-900 dark:text-rose-100">
            {error || '招式习得倒排索引暂不可用'}
          </p>
          <GlassButton icon={<RefreshCw />} onClick={() => void loadCoreData(true)}>
            重新加载
          </GlassButton>
        </section>
      ) : tab === 'combo' ? (
        <MoveComboFinder
          items={items}
          movesList={movesList}
          movesMap={movesMap}
          moveNameById={moveNameById}
          learnsets={learnsets}
          draft={draft}
          onDraftChange={handleDraftChange}
          eggMode={eggMode}
          eggParents={eggParents}
          eggParentsLoading={eggParentsLoading}
          eggParentsError={eggParentsError}
          onRetryEggParents={() => void ensureEggParentsLoaded(true)}
          onExitEggMode={() => setEggMode(null)}
          onSearchUniversalFather={handleSearchUniversalFather}
        />
      ) : (
        <MoveCatalogView
          movesList={movesList}
          onAddMoveToCombo={handleAddMoveToCombo}
          onSwitchToCombo={() => setTab('combo')}
        />
      )}
    </div>
  )
}

export default MovesWorkshopPage
