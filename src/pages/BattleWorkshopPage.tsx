import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Crown, RefreshCw, Shield, Target, Trophy } from 'lucide-react'
import { BossGuidePanel } from '@/components/battle/BossGuidePanel'
import { CounterLabPanel } from '@/components/battle/CounterLabPanel'
import { CoverageCheckPanel } from '@/components/battle/CoverageCheckPanel'
import { TeamBuilderPanel } from '@/components/battle/team/TeamBuilderPanel'
import { GlassButton, GlassTabs } from '@/components/liquid-glass'
import { toast } from '@/components/liquid-glass/glass-toast'
import {
  loadBattleRoster,
  loadBossBattles,
  loadMoveLearnsets,
  loadMovesMap,
} from '@/lib/dataLoader'
import { centerHorizontalTabInContainer } from '@/lib/androidScroll'
import { isAndroidApp } from '@/lib/platform'
import { normalizeTypeZh } from '@/lib/typeColors'
import type { BattleRosterEntry, BossBattlesDataset } from '@/types/battle'
import type { MoveEntryDict, MoveLearnsetData, PokemonTypeZh } from '@/types/pokemon'

export type BattleWorkshopTab = 'counter' | 'boss' | 'coverage' | 'team'

function parseTab(raw: string | null): BattleWorkshopTab {
  if (raw === 'boss' || raw === 'coverage' || raw === 'counter' || raw === 'team') return raw
  return 'counter'
}

function parseCoreFromParams(params: URLSearchParams): { id: number; formKey: string } | null {
  const raw = Number.parseInt(params.get('core') ?? '', 10)
  if (!Number.isInteger(raw) || raw <= 0) return null
  return { id: raw, formKey: params.get('form') ?? 'default' }
}

function parseForBossFromParams(params: URLSearchParams): { trainerId: string; battleId: string } | null {
  const raw = params.get('forBoss')
  if (!raw || !raw.includes(':')) return null
  const sep = raw.indexOf(':')
  const trainerId = raw.slice(0, sep).trim()
  const battleId = raw.slice(sep + 1).trim()
  if (!trainerId || !battleId) return null
  return { trainerId, battleId }
}

function parseTypesFromParams(params: URLSearchParams): PokemonTypeZh[] {
  const out: PokemonTypeZh[] = []
  for (const key of ['t1', 't2'] as const) {
    const norm = normalizeTypeZh(params.get(key))
    if (norm && !out.includes(norm)) out.push(norm)
  }
  return out
}

export function BattleWorkshopPage() {
  const isAndroid = isAndroidApp()
  const [searchParams, setSearchParams] = useSearchParams()
  const androidTabListRef = useRef<HTMLElement | null>(null)
  const androidTabRefs = useRef<Partial<Record<BattleWorkshopTab, HTMLButtonElement | null>>>({})

  const [tab, setTab] = useState<BattleWorkshopTab>(() => parseTab(searchParams.get('tab')))
  const [targetId, setTargetId] = useState<number | null>(() => {
    const raw = Number.parseInt(searchParams.get('target') ?? '', 10)
    return Number.isInteger(raw) && raw > 0 ? raw : null
  })
  const [formKey, setFormKey] = useState<string>(() => searchParams.get('form') ?? 'default')
  const [manualTypes, setManualTypes] = useState<PokemonTypeZh[]>(() =>
    parseTypesFromParams(searchParams),
  )
  const [teraType, setTeraType] = useState<PokemonTypeZh | null>(() =>
    normalizeTypeZh(searchParams.get('tera')),
  )
  const [teraEnabled, setTeraEnabled] = useState<boolean>(() =>
    Boolean(normalizeTypeZh(searchParams.get('tera'))),
  )
  const [bossTrainerId, setBossTrainerId] = useState<string | null>(
    () => searchParams.get('boss') || null,
  )
  const [bossBattleId, setBossBattleId] = useState<string | null>(
    () => searchParams.get('battle') || null,
  )
  const [teamCoreTrigger, setTeamCoreTrigger] = useState<{ id: number; formKey: string } | null>(
    () => parseCoreFromParams(searchParams),
  )
  const [teamForBossTrigger, setTeamForBossTrigger] = useState<{
    trainerId: string
    battleId: string
  } | null>(() => parseForBossFromParams(searchParams))
  const [testTeamMode, setTestTeamMode] = useState<boolean>(
    () => searchParams.get('testTeam') === '1',
  )

  // 数据状态：按需懒加载
  const [roster, setRoster] = useState<BattleRosterEntry[]>([])
  const [rosterLoading, setRosterLoading] = useState(true)
  const [rosterError, setRosterError] = useState<string | null>(null)

  const [bossDataset, setBossDataset] = useState<BossBattlesDataset | null>(null)
  const [bossLoading, setBossLoading] = useState(false)
  const [bossError, setBossError] = useState<string | null>(null)

  const [movesMap, setMovesMap] = useState<Map<string, MoveEntryDict> | null>(null)
  const [learnsetIndex, setLearnsetIndex] = useState<MoveLearnsetData | null>(null)
  const [loadingMoves, setLoadingMoves] = useState(false)

  const loadRoster = useCallback(async (force = false) => {
    setRosterLoading(true)
    setRosterError(null)
    try {
      const data = await loadBattleRoster(force)
      setRoster(data.entries)
    } catch (err) {
      setRosterError(err instanceof Error ? err.message : '对战实战形态索引加载失败，请重试。')
    } finally {
      setRosterLoading(false)
    }
  }, [])

  const loadBosses = useCallback(async (force = false) => {
    setBossLoading(true)
    setBossError(null)
    try {
      const data = await loadBossBattles(force)
      setBossDataset(data)
    } catch (err) {
      setBossError(err instanceof Error ? err.message : '全世代 Boss 数据加载失败，请重试。')
    } finally {
      setBossLoading(false)
    }
  }, [])

  const movesLoadingRef = useRef(false)
  const ensureMoveData = useCallback(() => {
    if (movesMap && learnsetIndex) return
    if (movesLoadingRef.current) return
    movesLoadingRef.current = true
    setLoadingMoves(true)
    void Promise.all([loadMovesMap(), loadMoveLearnsets()])
      .then(([mMap, ls]) => {
        setMovesMap(mMap)
        setLearnsetIndex(ls)
      })
      .catch((err) => {
        toast.error('推荐实招数据加载失败，请稍后重试', {
          description: err instanceof Error ? err.message : undefined,
        })
      })
      .finally(() => {
        movesLoadingRef.current = false
        setLoadingMoves(false)
      })
  }, [movesMap, learnsetIndex])

  useEffect(() => {
    void loadRoster(false)
  }, [loadRoster])

  // 切到 Boss 或冠军配队板块时按需懒加载数据（不阻塞首屏 roster 渲染）
  useEffect(() => {
    if (tab === 'boss') {
      if (!bossDataset && !bossLoading && !bossError) {
        void loadBosses(false)
      }
      if (!movesMap || !learnsetIndex) {
        ensureMoveData()
      }
    } else if (tab === 'team') {
      if (!movesMap || !learnsetIndex) {
        ensureMoveData()
      }
      if (teamForBossTrigger && !bossDataset && !bossLoading && !bossError) {
        void loadBosses(false)
      }
    }
  }, [
    tab,
    bossDataset,
    bossLoading,
    bossError,
    loadBosses,
    movesMap,
    learnsetIndex,
    ensureMoveData,
    teamForBossTrigger,
  ])

  // 响应外部导航或浏览器后退变更 URL（例如详情页 BattleTab 二次跳入）
  const lastSearchRef = useRef<string>(searchParams.toString())
  useEffect(() => {
    const cur = searchParams.toString()
    if (cur === lastSearchRef.current) return
    lastSearchRef.current = cur
    setTab(parseTab(searchParams.get('tab')))
    const tid = Number.parseInt(searchParams.get('target') ?? '', 10)
    setTargetId(Number.isInteger(tid) && tid > 0 ? tid : null)
    setFormKey(searchParams.get('form') ?? 'default')
    setManualTypes(parseTypesFromParams(searchParams))
    const nextTera = normalizeTypeZh(searchParams.get('tera'))
    setTeraType(nextTera)
    setTeraEnabled(Boolean(nextTera))
    setBossTrainerId(searchParams.get('boss') || null)
    setBossBattleId(searchParams.get('battle') || null)
    setTeamCoreTrigger(parseCoreFromParams(searchParams))
    setTeamForBossTrigger(parseForBossFromParams(searchParams))
    setTestTeamMode(searchParams.get('testTeam') === '1')
  }, [searchParams])

  // 将内部状态单向写回 URL Query（不依赖 searchParams，杜绝外部导航时旧 state 反写竞态）
  useEffect(() => {
    const next = new URLSearchParams()
    next.set('tab', tab)
    if (targetId !== null) {
      next.set('target', String(targetId))
      if (formKey && formKey !== 'default') next.set('form', formKey)
    }
    if (manualTypes[0]) next.set('t1', manualTypes[0])
    if (manualTypes[1]) next.set('t2', manualTypes[1])
    if (teraEnabled && teraType) next.set('tera', teraType)
    if (bossTrainerId) next.set('boss', bossTrainerId)
    if (bossBattleId) next.set('battle', bossBattleId)
    if (tab === 'team' && teamCoreTrigger) {
      next.set('core', String(teamCoreTrigger.id))
      if (teamCoreTrigger.formKey && teamCoreTrigger.formKey !== 'default') {
        next.set('form', teamCoreTrigger.formKey)
      }
    }
    if (tab === 'team' && teamForBossTrigger) {
      next.set('forBoss', `${teamForBossTrigger.trainerId}:${teamForBossTrigger.battleId}`)
    }
    if (tab === 'boss' && testTeamMode) {
      next.set('testTeam', '1')
    }

    const nextStr = next.toString()
    if (nextStr !== lastSearchRef.current) {
      lastSearchRef.current = nextStr
      setSearchParams(next, { replace: true })
    }
  }, [
    tab,
    targetId,
    formKey,
    manualTypes,
    teraEnabled,
    teraType,
    bossTrainerId,
    bossBattleId,
    teamCoreTrigger,
    teamForBossTrigger,
    testTeamMode,
    setSearchParams,
  ])

  const availableForms = useMemo(() => {
    if (targetId === null) return []
    return roster.filter((entry) => entry.id === targetId)
  }, [roster, targetId])

  const selectedEntry = useMemo(() => {
    if (availableForms.length === 0) return null
    return (
      availableForms.find((e) => e.formKey === formKey) ??
      availableForms.find((e) => e.isDefault) ??
      availableForms[0]
    )
  }, [availableForms, formKey])

  const handleToggleType = useCallback(
    (type: PokemonTypeZh) => {
      const base = selectedEntry ? selectedEntry.types : manualTypes
      setTargetId(null)
      setFormKey('default')
      if (base.includes(type)) {
        setManualTypes(base.filter((t) => t !== type))
      } else if (base.length >= 2) {
        setManualTypes([base[1], type])
      } else {
        setManualTypes([...base, type])
      }
    },
    [selectedEntry, manualTypes],
  )

  const handleApplyTypes = useCallback((types: PokemonTypeZh[], tera?: PokemonTypeZh | null) => {
    setTargetId(null)
    setFormKey('default')
    setManualTypes(types.slice(0, 2))
    if (tera) {
      setTeraEnabled(true)
      setTeraType(tera)
    } else if (tera === null) {
      setTeraEnabled(false)
      setTeraType(null)
    }
  }, [])

  const handleClearTypes = useCallback(() => {
    setManualTypes([])
  }, [])

  const handleSelectEntry = useCallback((entry: BattleRosterEntry) => {
    setTargetId(entry.id)
    setFormKey(entry.formKey)
    setManualTypes([...entry.types])
  }, [])

  const handleClearEntry = useCallback(() => {
    setTargetId(null)
    setFormKey('default')
  }, [])

  const handleBattleSelect = useCallback((trainerId: string | null, battleId: string | null) => {
    setBossTrainerId(trainerId)
    setBossBattleId(battleId)
  }, [])

  const handleConsumeTeamTriggers = useCallback(() => {
    setTeamCoreTrigger(null)
    setTeamForBossTrigger(null)
  }, [])

  const handleNavigateToBossTest = useCallback(() => {
    setTestTeamMode(true)
    setTab('boss')
  }, [])

  const currentTypesForDisplay = selectedEntry ? selectedEntry.types : manualTypes
  const backTo = useMemo(() => {
    const qs = searchParams.toString()
    return qs ? `/battle?${qs}` : '/battle'
  }, [searchParams])

  // 安卓端切换子 Tab 时仅操作横向标签条自身水平居中，避免 scrollIntoView 拉动整页纵向位置
  useEffect(() => {
    if (!isAndroid) return
    centerHorizontalTabInContainer(androidTabListRef.current, androidTabRefs.current[tab])
  }, [isAndroid, tab])

  return (
    <div className={isAndroid ? 'flex flex-col gap-2.5' : 'flex flex-col gap-4'}>
      {/* 顶部标题与四板块切换栏（P03 门控：安卓端隐藏重复大头介绍卡，改为单行横向平滑滚动胶囊条） */}
      {isAndroid ? (
        <nav
          ref={androidTabListRef}
          aria-label="对战工坊视图切换"
          className="android-no-scrollbar -mx-1 flex items-center gap-1.5 overflow-x-auto px-1 py-0.5"
        >
          {(
            [
              { value: 'counter', label: '克制打手', icon: Shield },
              { value: 'boss', label: 'Boss 攻坚', icon: Crown },
              { value: 'coverage', label: '打击面体检', icon: Target },
              { value: 'team', label: '冠军配队', icon: Trophy },
            ] as const
          ).map((item) => {
            const IconComp = item.icon
            const active = tab === item.value
            return (
              <button
                key={item.value}
                ref={(el) => {
                  androidTabRefs.current[item.value] = el
                }}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.value)}
                className={`inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold whitespace-nowrap transition-colors active:scale-[0.98] ${
                  active
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]'
                }`}
              >
                <IconComp className="size-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            )
          })}
        </nav>
      ) : (
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <GlassButton asChild size="lg" icon={<ArrowLeft />} iconPosition="start">
              <Link to="/">返回图鉴</Link>
            </GlassButton>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight sm:text-xl">对战工坊</h1>
                {roster.length > 0 && (
                  <span className="lg-num rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
                    覆盖 {roster.length} 形态
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--dex-text-muted)]">
                查克制打手、Boss 攻坚、打击面体检，或一键组建 6 人冠军配队
              </p>
            </div>
          </div>

          <div className="max-w-full overflow-x-auto overflow-y-hidden sm:overflow-visible">
            <GlassTabs<BattleWorkshopTab>
              aria-label="对战工坊视图切换"
              value={tab}
              onValueChange={setTab}
              size="lg"
              className="max-w-full [&_[role=radio]]:!px-2.5 sm:[&_[role=radio]]:!px-4"
              options={[
                {
                  value: 'counter',
                  'aria-label': '克制与打手',
                  label: (
                    <>
                      克制<span className="hidden sm:inline">与打手</span>
                    </>
                  ),
                  icon: <Shield />,
                },
                {
                  value: 'boss',
                  'aria-label': 'Boss 攻坚',
                  label: (
                    <>
                      Boss<span className="hidden sm:inline"> 攻坚</span>
                    </>
                  ),
                  icon: <Crown />,
                },
                {
                  value: 'coverage',
                  'aria-label': '打击面体检',
                  label: (
                    <>
                      打击面<span className="hidden sm:inline">体检</span>
                    </>
                  ),
                  icon: <Target />,
                },
                {
                  value: 'team',
                  'aria-label': '冠军配队',
                  label: (
                    <>
                      <span className="hidden sm:inline">冠军</span>配队
                    </>
                  ),
                  icon: <Trophy />,
                },
              ]}
            />
          </div>
        </header>
      )}

      {/* 主体内容 */}
      {rosterLoading ? (
        <section
          aria-label="正在加载对战工坊数据"
          className="flex min-h-72 flex-col items-center justify-center gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 p-8 text-center"
        >
          <Shield className="size-8 animate-pulse text-red-500/75" />
          <p className="text-sm font-semibold text-[var(--dex-text)]">正在加载全形态对战数据…</p>
          <p className="text-xs text-[var(--dex-text-muted)]">
            首次加载后自动缓存，后续切换秒开。
          </p>
        </section>
      ) : rosterError ? (
        <section
          aria-label="对战工坊数据加载失败"
          className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-3xl border border-rose-300/70 bg-rose-50/75 p-8 text-center dark:border-rose-500/40 dark:bg-rose-950/35"
        >
          <p className="text-sm font-bold text-rose-900 dark:text-rose-100">{rosterError}</p>
          <GlassButton icon={<RefreshCw />} onClick={() => void loadRoster(true)}>
            重新加载
          </GlassButton>
        </section>
      ) : tab === 'counter' ? (
        <CounterLabPanel
          roster={roster}
          selectedTypes={currentTypesForDisplay}
          selectedEntry={selectedEntry}
          availableForms={availableForms}
          teraType={teraType}
          teraEnabled={teraEnabled}
          movesMap={movesMap}
          learnsetIndex={learnsetIndex}
          loadingMoves={loadingMoves}
          backTo={backTo}
          onToggleType={handleToggleType}
          onClearTypes={handleClearTypes}
          onApplyTypes={handleApplyTypes}
          onSelectEntry={handleSelectEntry}
          onClearEntry={handleClearEntry}
          onToggleTeraEnabled={setTeraEnabled}
          onSelectTeraType={setTeraType}
          onEnsureMoveData={ensureMoveData}
        />
      ) : tab === 'boss' ? (
        <BossGuidePanel
          dataset={bossDataset}
          loading={bossLoading}
          error={bossError}
          onRetry={() => void loadBosses(true)}
          roster={roster}
          movesMap={movesMap}
          learnsetIndex={learnsetIndex}
          loadingMoves={loadingMoves}
          onEnsureMoveData={ensureMoveData}
          initialTrainerId={bossTrainerId}
          initialBattleId={bossBattleId}
          onBattleSelect={handleBattleSelect}
        />
      ) : tab === 'team' ? (
        <TeamBuilderPanel
          roster={roster}
          movesMap={movesMap}
          learnsetIndex={learnsetIndex}
          loadingMoves={loadingMoves}
          bossDataset={bossDataset}
          initialCore={teamCoreTrigger}
          initialForBoss={teamForBossTrigger}
          onEnsureMoveData={ensureMoveData}
          onEnsureBossData={() => {
            if (!bossDataset && !bossLoading) void loadBosses(false)
          }}
          onConsumeTriggers={handleConsumeTeamTriggers}
          onNavigateToBossTest={handleNavigateToBossTest}
        />
      ) : (
        <CoverageCheckPanel roster={roster} backTo={backTo} />
      )}
    </div>
  )
}

export default BattleWorkshopPage
