import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  CloudSun,
  Loader2,
  ShieldCheck,
  Sparkles,
  Swords,
  Zap,
} from 'lucide-react'
import { CounterCardGrid, type CounterCardItem } from '@/components/battle/CounterCardGrid'
import { TypePickerBar } from '@/components/battle/TypePickerBar'
import { TypeBadge } from '@/components/TypeBadge'
import { TypeIcon } from '@/components/TypeIcon'
import { useTrainerProgress } from '@/hooks/useTrainerProgress'
import {
  ABILITY_DEFENSE_MODIFIERS,
  calculateDefenseMatchups,
  DEFENSE_EXTREME_PRESETS,
  enrichCounterRecommendations,
  ERA_ACTIVE_TYPES,
  ERA_LABELS,
  recommendCounters,
  sortCounterRecommendations,
  TERRAIN_RULES,
  WEATHER_RULES,
} from '@/lib/battleEngine'
import { isAndroidApp } from '@/lib/platform'
import { getEffectivenessStyle } from '@/lib/typeColors'
import type {
  BattleRosterEntry,
  CounterSortMode,
  TerrainKind,
  TypeChartEra,
  WeatherKind,
} from '@/types/battle'
import type {
  MoveEntryDict,
  MoveLearnsetData,
  PokemonTypeZh,
} from '@/types/pokemon'

interface CounterLabPanelProps {
  roster: BattleRosterEntry[]
  selectedTypes: PokemonTypeZh[]
  selectedEntry: BattleRosterEntry | null
  availableForms: BattleRosterEntry[]
  teraType: PokemonTypeZh | null
  teraEnabled: boolean
  movesMap: Map<string, MoveEntryDict> | null
  learnsetIndex: MoveLearnsetData | null
  loadingMoves: boolean
  backTo: string
  onToggleType: (type: PokemonTypeZh) => void
  onClearTypes: () => void
  onApplyTypes: (types: PokemonTypeZh[], tera?: PokemonTypeZh | null) => void
  onSelectEntry: (entry: BattleRosterEntry) => void
  onClearEntry: () => void
  onToggleTeraEnabled: (enabled: boolean) => void
  onSelectTeraType: (type: PokemonTypeZh | null) => void
  onEnsureMoveData: () => void
}

const COMMON_ABILITY_CHIPS = [
  '飘浮',
  '储水',
  '引火',
  '蓄电',
  '食草',
  '食土',
  '厚脂肪',
  '洁净之盐',
  '神奇守护',
] as const

const ERA_OPTIONS: Array<{ value: TypeChartEra; short: string }> = [
  { value: 'gen6+', short: 'Gen 6+ 标准' },
  { value: 'gen2-5', short: 'Gen 2–5' },
  { value: 'gen1', short: 'Gen 1' },
  { value: 'inverse', short: '反转对战' },
]

const WEATHER_OPTIONS: WeatherKind[] = ['none', 'sun', 'rain', 'sand', 'snow']
const TERRAIN_OPTIONS: TerrainKind[] = ['none', 'electric', 'grassy', 'psychic', 'misty']

const QUICK_EXAMPLES: Array<{ label: string; desc: string; types: PokemonTypeZh[]; tera?: PokemonTypeZh | null }> = [
  { label: '地面 + 龙', desc: '如烈咬陆鲨', types: ['地面', '龙'] },
  { label: '飞行 + 钢', desc: '如钢铠鸦', types: ['飞行', '钢'] },
  { label: '水 + 地面', desc: '仅 1 个草 4× 弱点', types: ['水', '地面'] },
  { label: '电 + 钢', desc: '11 抗 1 免抗性王', types: ['电', '钢'] },
  { label: '虫 + 钢 · 太晶火', desc: '攻防分离示例', types: ['虫', '钢'], tera: '火' },
]

const BUCKET_META = [
  { key: '4x' as const, label: '4× 极弱', cls: 'bg-rose-600 text-white' },
  { key: '2x' as const, label: '2× 弱点', cls: 'bg-orange-500 text-white' },
  { key: '0.5x' as const, label: '½× 抗性', cls: 'bg-emerald-600 text-white' },
  { key: '0.25x' as const, label: '¼× 极抗', cls: 'bg-teal-700 text-white' },
  { key: '0x' as const, label: '0× 免疫', cls: 'bg-slate-800 text-white' },
]

const BATCH_SIZE = 24
const LEGENDARY_TAGS = new Set<string>(['传说的宝可梦', '幻之宝可梦'])

const SORT_OPTIONS: Array<{ value: CounterSortMode; label: string }> = [
  { value: 'balanced', label: '综合推荐' },
  { value: 'defense', label: '最扛打优先' },
  { value: 'offense', label: '暴力输出优先' },
  { value: 'speed', label: '速度抢先手' },
]

export function CounterLabPanel({
  roster,
  selectedTypes,
  selectedEntry,
  availableForms,
  teraType,
  teraEnabled,
  movesMap,
  learnsetIndex,
  loadingMoves,
  backTo,
  onToggleType,
  onClearTypes,
  onApplyTypes,
  onSelectEntry,
  onClearEntry,
  onToggleTeraEnabled,
  onSelectTeraType,
  onEnsureMoveData,
}: CounterLabPanelProps) {
  const isAndroid = isAndroidApp()
  const { caughtSet } = useTrainerProgress()

  const [era, setEra] = useState<TypeChartEra>('gen6+')
  const [weather, setWeather] = useState<WeatherKind>('none')
  const [terrain, setTerrain] = useState<TerrainKind>('none')
  const [ignoreTargetAbility, setIgnoreTargetAbility] = useState(false)
  const [selectedAbility, setSelectedAbility] = useState<string | null>(null)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [showAllHints, setShowAllHints] = useState(false)
  const [showAllTypeMatrix, setShowAllTypeMatrix] = useState(false)

  // 打手顶部 3 枚一键开关胶囊 + 世代下拉 + 方案 A（弱点属性快筛 / 4 档大白话排序）
  const [finalEvoOnly, setFinalEvoOnly] = useState(true)
  const [excludeLegendary, setExcludeLegendary] = useState(true)
  const [caughtOnly, setCaughtOnly] = useState(false)
  const [genFilter, setGenFilter] = useState<number | null>(null)
  const [sortMode, setSortMode] = useState<CounterSortMode>('balanced')
  const [selectedWeakType, setSelectedWeakType] = useState<PokemonTypeZh | null>(null)

  // 切换目标宝可梦时自动把默认防御修正特性对齐至其自带的特性（若命中修正表则高亮）
  const prevEntryKeyRef = useRef<string | null>(selectedEntry?.key ?? null)
  useEffect(() => {
    const nextKey = selectedEntry?.key ?? null
    if (prevEntryKeyRef.current === nextKey) return
    prevEntryKeyRef.current = nextKey
    if (!selectedEntry) {
      setSelectedAbility(null)
      return
    }
    const allAbilities = [...selectedEntry.abilities.normal, ...selectedEntry.abilities.hidden]
    const defensiveHit = allAbilities.find((ab) =>
      ABILITY_DEFENSE_MODIFIERS.some((rule) => rule.nameZh === ab),
    )
    setSelectedAbility(defensiveHit ?? null)
  }, [selectedEntry])

  const activeTera = teraEnabled && teraType ? teraType : null
  const origTypes = useMemo<PokemonTypeZh[]>(
    () => (selectedTypes.length > 0 ? selectedTypes : selectedEntry?.types ?? []),
    [selectedTypes, selectedEntry],
  )
  const hasTarget = origTypes.length > 0 || activeTera !== null
  const defendTypes = useMemo<PokemonTypeZh[]>(
    () => (activeTera ? [activeTera] : origTypes),
    [activeTera, origTypes],
  )

  const abilityChipList = useMemo(() => {
    if (selectedEntry) {
      const seen = new Set<string>()
      const out: Array<{ name: string; isHidden: boolean; isDefensive: boolean }> = []
      for (const ab of selectedEntry.abilities.normal) {
        if (!ab || seen.has(ab)) continue
        seen.add(ab)
        out.push({
          name: ab,
          isHidden: false,
          isDefensive: ABILITY_DEFENSE_MODIFIERS.some((r) => r.nameZh === ab),
        })
      }
      for (const ab of selectedEntry.abilities.hidden) {
        if (!ab || seen.has(ab)) continue
        seen.add(ab)
        out.push({
          name: ab,
          isHidden: true,
          isDefensive: ABILITY_DEFENSE_MODIFIERS.some((r) => r.nameZh === ab),
        })
      }
      if (out.length > 0) return out
    }
    return COMMON_ABILITY_CHIPS.map((name) => ({
      name,
      isHidden: false,
      isDefensive: true,
    }))
  }, [selectedEntry])

  const unsupportedTypes = useMemo(
    () => defendTypes.filter((t) => !ERA_ACTIVE_TYPES[era].includes(t)),
    [defendTypes, era],
  )
  const matchupResult = useMemo(() => {
    if (!hasTarget) return null
    return calculateDefenseMatchups(defendTypes, {
      era,
      weather,
      terrain,
      targetAbility: selectedAbility,
      ignoreTargetAbility,
    })
  }, [hasTarget, defendTypes, era, weather, terrain, selectedAbility, ignoreTargetAbility])

  const baseRecommendations = useMemo(() => {
    if (!hasTarget || roster.length === 0) return []
    return recommendCounters(
      {
        types: origTypes.length > 0 ? origTypes : defendTypes,
        teraType: activeTera,
        ability: selectedAbility,
      },
      roster,
      {
        env: {
          era,
          weather,
          terrain,
          targetAbility: selectedAbility,
          ignoreTargetAbility,
        },
        finalEvoOnly,
        excludeLegendary,
        caughtOnly,
        caughtSet,
        genFilter,
        referenceGen: genFilter,
        effectiveOnly: true,
        limit: Number.POSITIVE_INFINITY,
      },
    )
  }, [
    hasTarget,
    origTypes,
    defendTypes,
    activeTera,
    selectedAbility,
    roster,
    era,
    weather,
    terrain,
    ignoreTargetAbility,
    finalEvoOnly,
    excludeLegendary,
    caughtOnly,
    caughtSet,
    genFilter,
  ])

  const weakTypeOptions = useMemo<Array<{ type: PokemonTypeZh; multiplier: 4 | 2 }>>(() => {
    if (!matchupResult) return []
    const out: Array<{ type: PokemonTypeZh; multiplier: 4 | 2 }> = []
    for (const t of matchupResult.buckets['4x']) out.push({ type: t, multiplier: 4 })
    for (const t of matchupResult.buckets['2x']) out.push({ type: t, multiplier: 2 })
    return out
  }, [matchupResult])

  const activeWeakType = useMemo<PokemonTypeZh | null>(
    () =>
      selectedWeakType && weakTypeOptions.some((w) => w.type === selectedWeakType)
        ? selectedWeakType
        : null,
    [selectedWeakType, weakTypeOptions],
  )

  const filteredByWeakType = useMemo(() => {
    if (!activeWeakType) return baseRecommendations
    return baseRecommendations.filter(
      (r) => r.entry.types.includes(activeWeakType) || r.bestAttackType === activeWeakType,
    )
  }, [baseRecommendations, activeWeakType])

  const sortedRecommendations = useMemo(
    () => sortCounterRecommendations(filteredByWeakType, sortMode),
    [filteredByWeakType, sortMode],
  )

  const [visibleCount, setVisibleCount] = useState(BATCH_SIZE)
  const listKey = useMemo(
    () =>
      `${sortedRecommendations.length}:${sortedRecommendations[0]?.entry.key ?? ''}:${finalEvoOnly ? 1 : 0}:${excludeLegendary ? 1 : 0}:${caughtOnly ? 1 : 0}:${genFilter ?? 0}:${era}:${weather}:${terrain}:${selectedAbility ?? ''}:${ignoreTargetAbility ? 1 : 0}:${activeWeakType ?? ''}:${sortMode}`,
    [
      sortedRecommendations,
      finalEvoOnly,
      excludeLegendary,
      caughtOnly,
      genFilter,
      era,
      weather,
      terrain,
      selectedAbility,
      ignoreTargetAbility,
      activeWeakType,
      sortMode,
    ],
  )
  const [trackedListKey, setTrackedListKey] = useState(listKey)
  if (trackedListKey !== listKey) {
    setTrackedListKey(listKey)
    setVisibleCount(BATCH_SIZE)
  }

  // 仅对当前展开批次按需懒查实招，兼顾全部结果可翻阅与切换零卡顿
  const recommendations = useMemo(() => {
    if (sortedRecommendations.length === 0) return []
    if (!movesMap || !learnsetIndex) return sortedRecommendations
    const headCount = Math.min(sortedRecommendations.length, visibleCount)
    const enrichedHead = enrichCounterRecommendations(
      sortedRecommendations.slice(0, headCount),
      {
        types: origTypes.length > 0 ? origTypes : defendTypes,
        teraType: activeTera,
        ability: selectedAbility,
      },
      {
        env: {
          era,
          weather,
          terrain,
          targetAbility: selectedAbility,
          ignoreTargetAbility,
        },
        genFilter,
        movesMap,
        learnsetData: learnsetIndex,
        maxMoves: 2,
      },
    )
    if (headCount === sortedRecommendations.length) return enrichedHead
    return [...enrichedHead, ...sortedRecommendations.slice(headCount)]
  }, [
    sortedRecommendations,
    visibleCount,
    movesMap,
    learnsetIndex,
    origTypes,
    defendTypes,
    activeTera,
    selectedAbility,
    era,
    weather,
    terrain,
    ignoreTargetAbility,
    genFilter,
  ])

  const { nonFinalCount, legendaryCount, isNeutralFallback } = useMemo(() => {
    let nonFinal = 0
    let legendary = 0
    for (const r of sortedRecommendations) {
      if (!r.entry.isFinalEvo) nonFinal += 1
      if (r.entry.tags.some((t) => LEGENDARY_TAGS.has(t))) legendary += 1
    }
    const neutralFallback =
      baseRecommendations.length > 0 && baseRecommendations[0].bestAttackMultiplier < 2
    return {
      nonFinalCount: nonFinal,
      legendaryCount: legendary,
      isNeutralFallback: neutralFallback,
    }
  }, [sortedRecommendations, baseRecommendations])

  // 首次出推荐结果后静默按需拉取实招数据
  const autoRequestedMovesRef = useRef(false)
  useEffect(() => {
    if (
      baseRecommendations.length > 0 &&
      (!movesMap || !learnsetIndex) &&
      !loadingMoves &&
      !autoRequestedMovesRef.current
    ) {
      autoRequestedMovesRef.current = true
      onEnsureMoveData()
    }
  }, [baseRecommendations.length, movesMap, learnsetIndex, loadingMoves, onEnsureMoveData])

  const gridItems = useMemo<CounterCardItem[]>(
    () => recommendations.map((rec) => ({ recommendation: rec })),
    [recommendations],
  )

  const envActiveCount =
    (era !== 'gen6+' ? 1 : 0) +
    (weather !== 'none' ? 1 : 0) +
    (terrain !== 'none' ? 1 : 0) +
    (ignoreTargetAbility ? 1 : 0)

  const primaryHint = matchupResult?.hints[0] ?? null
  const extraHints = matchupResult?.hints.slice(1) ?? []
  const hasRealMoves = Boolean(movesMap && learnsetIndex)

  return (
    <div className={isAndroid ? 'flex flex-col gap-2.5' : 'flex flex-col gap-4'}>
      {/* 融合双输入条（P03 门控：安卓端包裹紧凑内边距与按钮不折行约束，零改动子组件与桌面端） */}
      {isAndroid ? (
        <div className="[&_section]:!gap-2.5 [&_section]:!rounded-2xl [&_section]:!p-3 [&_section_button]:whitespace-nowrap">
          <TypePickerBar
            era={era}
            selectedTypes={origTypes}
            selectedEntry={selectedEntry}
            availableForms={availableForms}
            teraType={teraType}
            teraEnabled={teraEnabled}
            roster={roster}
            onToggleType={onToggleType}
            onClearTypes={() => {
              onClearTypes()
              setSelectedAbility(null)
            }}
            onSelectEntry={onSelectEntry}
            onClearEntry={onClearEntry}
            onToggleTeraEnabled={onToggleTeraEnabled}
            onSelectTeraType={onSelectTeraType}
          />
        </div>
      ) : (
        <TypePickerBar
          era={era}
          selectedTypes={origTypes}
          selectedEntry={selectedEntry}
          availableForms={availableForms}
          teraType={teraType}
          teraEnabled={teraEnabled}
          roster={roster}
          onToggleType={onToggleType}
          onClearTypes={() => {
            onClearTypes()
            setSelectedAbility(null)
          }}
          onSelectEntry={onSelectEntry}
          onClearEntry={onClearEntry}
          onToggleTeraEnabled={onToggleTeraEnabled}
          onSelectTeraType={onSelectTeraType}
        />
      )}

      {/* 默认折叠的 1 行进阶条（天气 / 场地 / 世代规则 / 极值预设） */}
      <section
        className={
          isAndroid
            ? 'rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 py-2'
            : 'rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 px-4 py-2.5'
        }
      >
        <button
          type="button"
          onClick={() => setAdvancedOpen((prev) => !prev)}
          aria-expanded={advancedOpen}
          className={
            isAndroid
              ? 'flex w-full cursor-pointer items-center justify-between gap-2 text-left'
              : 'flex w-full cursor-pointer items-center justify-between gap-3 text-left'
          }
        >
          {isAndroid ? (
            <div className="flex min-w-0 items-center gap-1.5 text-xs">
              <CloudSun className="size-3.5 shrink-0 text-[var(--dex-text-muted)]" />
              <span className="truncate font-semibold text-[var(--dex-text)]">
                环境·世代·极值预设
              </span>
              {envActiveCount > 0 && (
                <span className="lg-num shrink-0 rounded-full bg-sky-500/15 px-1.5 py-0.5 text-[10.5px] font-bold whitespace-nowrap text-sky-800 dark:bg-sky-500/25 dark:text-sky-200">
                  已启 {envActiveCount}
                </span>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <CloudSun className="size-4 text-[var(--dex-text-muted)]" />
              <span className="font-semibold text-[var(--dex-text)]">
                进阶环境与极值预设
              </span>
              <span className="text-[var(--dex-text-muted)]">
                天气 / 场地 / 世代相克 / 破格 / 百科铁桶脆皮
              </span>
              {envActiveCount > 0 && (
                <span className="lg-num rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] font-bold text-sky-800 dark:bg-sky-500/25 dark:text-sky-200">
                  已启用 {envActiveCount} 项
                </span>
              )}
            </div>
          )}
          {advancedOpen ? (
            <ChevronUp className="size-4 shrink-0 text-[var(--dex-text-muted)]" />
          ) : (
            <ChevronDown className="size-4 shrink-0 text-[var(--dex-text-muted)]" />
          )}
        </button>

        {advancedOpen && (
          <div
            className={
              isAndroid
                ? 'mt-2.5 flex flex-col gap-2.5 border-t border-[var(--dex-border)]/75 pt-2.5 text-xs [&_button]:shrink-0 [&_button]:whitespace-nowrap'
                : 'mt-3 flex flex-col gap-3 border-t border-[var(--dex-border)]/75 pt-3 text-xs'
            }
          >
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {/* 世代规则 */}
              <div className="flex flex-col gap-1.5">
                <span className="font-semibold text-[var(--dex-text-muted)]">相克规则</span>
                <div
                  className={
                    isAndroid
                      ? 'android-no-scrollbar flex items-center gap-1.5 overflow-x-auto'
                      : 'flex flex-wrap gap-1.5'
                  }
                >
                  {ERA_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setEra(opt.value)}
                      className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        era === opt.value
                          ? 'border-sky-500/80 bg-sky-500/15 text-sky-900 dark:border-sky-400/60 dark:bg-sky-500/25 dark:text-sky-100'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                      }`}
                    >
                      {opt.short}
                    </button>
                  ))}
                </div>
              </div>

              {/* 天气 */}
              <div className="flex flex-col gap-1.5">
                <span className="font-semibold text-[var(--dex-text-muted)]">天气修正</span>
                <div
                  className={
                    isAndroid
                      ? 'android-no-scrollbar flex items-center gap-1.5 overflow-x-auto'
                      : 'flex flex-wrap gap-1.5'
                  }
                >
                  {WEATHER_OPTIONS.map((wk) => (
                    <button
                      key={wk}
                      type="button"
                      onClick={() => setWeather(wk)}
                      className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        weather === wk
                          ? 'border-amber-500/80 bg-amber-500/15 text-amber-900 dark:border-amber-400/60 dark:bg-amber-500/25 dark:text-amber-100'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                      }`}
                    >
                      {WEATHER_RULES[wk].label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 场地 */}
              <div className="flex flex-col gap-1.5">
                <span className="font-semibold text-[var(--dex-text-muted)]">场地修正</span>
                <div
                  className={
                    isAndroid
                      ? 'android-no-scrollbar flex items-center gap-1.5 overflow-x-auto'
                      : 'flex flex-wrap gap-1.5'
                  }
                >
                  {TERRAIN_OPTIONS.map((tk) => (
                    <button
                      key={tk}
                      type="button"
                      onClick={() => setTerrain(tk)}
                      className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        terrain === tk
                          ? 'border-emerald-500/80 bg-emerald-500/15 text-emerald-900 dark:border-emerald-400/60 dark:bg-emerald-500/25 dark:text-emerald-100'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                      }`}
                    >
                      {TERRAIN_RULES[tk].label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--dex-border)]/60 pt-2.5">
              <div
                className={
                  isAndroid
                    ? 'android-no-scrollbar flex w-full items-center gap-1.5 overflow-x-auto'
                    : 'flex flex-wrap items-center gap-1.5'
                }
              >
                <span
                  className={
                    isAndroid
                      ? 'mr-1 shrink-0 font-semibold whitespace-nowrap text-[var(--dex-text-muted)]'
                      : 'mr-1 font-semibold text-[var(--dex-text-muted)]'
                  }
                >
                  百科极值预设：
                </span>
                {DEFENSE_EXTREME_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    title={preset.description}
                    onClick={() => {
                      setEra('gen6+')
                      setSelectedAbility(null)
                      onApplyTypes(preset.types, null)
                    }}
                    className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                      preset.group === 'resistance-king'
                        ? 'border-amber-400/70 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-200'
                        : preset.group === 'ironwall'
                          ? 'border-emerald-400/70 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-200'
                          : 'border-rose-400/60 bg-rose-50 text-rose-900 hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-200'
                    }`}
                  >
                    {preset.label}
                    <span className="ml-1 opacity-75">
                      {preset.group === 'ironwall'
                        ? '铁桶'
                        : preset.group === 'resistance-king'
                          ? '11抗1免'
                          : '7弱'}
                    </span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                aria-pressed={ignoreTargetAbility}
                onClick={() => setIgnoreTargetAbility((prev) => !prev)}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  ignoreTargetAbility
                    ? 'border-purple-500/80 bg-purple-500/15 text-purple-900 dark:border-purple-400/60 dark:bg-purple-500/25 dark:text-purple-100'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                <Zap className="size-3" />
                破格无视对手特性
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 空状态：一键热门示例 */}
      {!hasTarget || !matchupResult ? (
        isAndroid ? (
          <section className="flex flex-col gap-2.5 rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3.5">
            <div className="flex items-center gap-2">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-sky-500/12 text-sky-600 dark:text-sky-400">
                <ShieldCheck className="size-4.5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-[var(--dex-text)]">
                  点选对手属性或搜宝可梦查克制
                </h2>
                <p className="text-[11px] text-[var(--dex-text-muted)]">
                  也可以先点下方热门实战组合试试
                </p>
              </div>
            </div>
            <div className="android-no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {QUICK_EXAMPLES.map((ex) => (
                <button
                  key={ex.label}
                  type="button"
                  onClick={() => onApplyTypes(ex.types, ex.tera ?? null)}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-[var(--dex-text)] active:scale-[0.98]"
                >
                  <span>{ex.label}</span>
                  <span className="text-[10.5px] font-normal text-[var(--dex-text-muted)]">
                    · {ex.desc}
                  </span>
                </button>
              ))}
            </div>
          </section>
        ) : (
          <section className="flex flex-col items-center gap-4 rounded-3xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/75 px-5 py-10 text-center">
            <div className="flex size-12 items-center justify-center rounded-2xl bg-sky-500/12 text-sky-600 dark:text-sky-400">
              <ShieldCheck className="size-6" />
            </div>
            <div className="max-w-md space-y-1">
              <h2 className="text-base font-bold text-[var(--dex-text)]">
                点 1～2 个对手属性，或搜一只宝可梦开始
              </h2>
              <p className="text-xs text-[var(--dex-text-muted)]">
                即刻算出 4×/2× 弱点、免疫特性避坑提醒，并列出能稳定压制对手的推荐打手与可学克制实招。
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {QUICK_EXAMPLES.map((ex) => (
                <button
                  key={ex.label}
                  type="button"
                  onClick={() => onApplyTypes(ex.types, ex.tera ?? null)}
                  className="flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--dex-text)] transition-colors hover:border-sky-400/70 hover:bg-sky-500/5"
                >
                  <span>{ex.label}</span>
                  <span className="text-[11px] font-normal text-[var(--dex-text-muted)]">
                    · {ex.desc}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )
      ) : (
        <>
          {/* 中屏：弱点 / 抗性速览 + 特性芯片 + 1 行实战避坑提醒 */}
          <section
            className={
              isAndroid
                ? 'flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3'
                : 'flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/92 p-4 backdrop-blur-md'
            }
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className={isAndroid ? 'flex flex-wrap items-center gap-1.5' : 'flex flex-wrap items-center gap-2'}>
                <h2 className="text-sm font-bold text-[var(--dex-text)]">防御相性速览</h2>
                <div className="flex flex-wrap items-center gap-1">
                  {activeTera ? (
                    <>
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900 dark:bg-amber-500/25 dark:text-amber-200">
                        <Sparkles className="size-3" />
                        太晶
                      </span>
                      <TypeBadge type={activeTera} size="sm" />
                      {origTypes.length > 0 && (
                        <span className="text-[11px] text-[var(--dex-text-muted)]">
                          {isAndroid
                            ? `（原:${origTypes.join('/')}）`
                            : `（原属性：${origTypes.join('/')}，仍纳入来袭威胁）`}
                        </span>
                      )}
                    </>
                  ) : (
                    origTypes.map((t) => <TypeBadge key={t} type={t} size="sm" />)
                  )}
                </div>
                {era !== 'gen6+' && (
                  <span className="rounded-full bg-sky-500/12 px-2 py-0.5 text-[11px] font-semibold text-sky-800 dark:text-sky-200">
                    {ERA_LABELS[era]}
                  </span>
                )}
              </div>

              {/* 特性芯片切换/高亮免疫特性（安卓端单行横向可滚，不挤占弱点结论高度） */}
              <div
                className={
                  isAndroid
                    ? 'android-no-scrollbar flex w-full items-center gap-1.5 overflow-x-auto pb-0.5 [&>button]:shrink-0 [&>button]:whitespace-nowrap'
                    : 'flex flex-wrap items-center gap-1.5'
                }
              >
                <span
                  className={
                    isAndroid
                      ? 'shrink-0 text-[11px] font-medium whitespace-nowrap text-[var(--dex-text-muted)]'
                      : 'text-[11px] font-medium text-[var(--dex-text-muted)]'
                  }
                >
                  {selectedEntry ? '自带特性：' : isAndroid ? '防御特性：' : '模拟防御特性：'}
                </span>
                {abilityChipList.map((chip) => {
                  const active = selectedAbility === chip.name
                  return (
                    <button
                      key={chip.name}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setSelectedAbility(active ? null : chip.name)
                      }
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                        active
                          ? 'border-amber-500/80 bg-amber-100 text-amber-950 dark:border-amber-400/70 dark:bg-amber-500/25 dark:text-amber-100'
                          : chip.isDefensive
                            ? 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text)] hover:border-amber-400/70'
                            : 'border-[var(--dex-border)]/70 bg-transparent text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                      }`}
                    >
                      {chip.isDefensive && (
                        <Zap className="size-2.5 shrink-0 text-amber-500" />
                      )}
                      {chip.name}
                      {chip.isHidden && <span className="text-[9px] opacity-75">梦</span>}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 4× / 2× / ½× / ¼× / 0× 分桶 */}
            <div
              className={
                isAndroid
                  ? 'grid grid-cols-1 gap-1.5'
                  : 'grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3'
              }
            >
              {BUCKET_META.filter((m) => matchupResult.buckets[m.key].length > 0).map((m) => (
                <div
                  key={m.key}
                  className={
                    isAndroid
                      ? 'flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 px-2.5 py-1.5'
                      : 'flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/50 px-3 py-2'
                  }
                >
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${isAndroid ? 'whitespace-nowrap' : ''} ${m.cls}`}>
                    {m.label}
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {matchupResult.buckets[m.key].map((t) => {
                      const isWeakBucket = m.key === '4x' || m.key === '2x'
                      if (!isWeakBucket) {
                        return <TypeBadge key={t} type={t} size="sm" />
                      }
                      const isActive = activeWeakType === t
                      return (
                        <button
                          key={t}
                          type="button"
                          aria-pressed={isActive}
                          title={isActive ? '再次点击恢复显示全部弱点打手' : `点击仅看${t}系克制打手`}
                          onClick={() => setSelectedWeakType(isActive ? null : t)}
                          className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 leading-none transition-shadow ${
                            isActive
                              ? 'ring-2 ring-sky-500 ring-offset-1 ring-offset-[var(--dex-panel-bg)]'
                              : 'hover:opacity-90'
                          }`}
                        >
                          <TypeBadge type={t} size="sm" />
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* 18（或当世代）属性紧凑条：安卓端可折叠以将推荐打手结论大幅上移 */}
            {isAndroid ? (
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowAllTypeMatrix((v) => !v)}
                  className="inline-flex w-fit cursor-pointer items-center gap-1 text-[11px] font-semibold text-[var(--dex-text-muted)]"
                >
                  {showAllTypeMatrix ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                  <span>{showAllTypeMatrix ? '收起全属性倍率表' : `展开全 ${matchupResult.activeTypes.length} 属性倍率明细`}</span>
                </button>
                {showAllTypeMatrix && (
                  <div className="grid grid-cols-6 gap-1">
                    {matchupResult.activeTypes.map((atk) => {
                      const mult = matchupResult.multipliers[atk] ?? 1
                      const eff = getEffectivenessStyle(mult)
                      return (
                        <span
                          key={atk}
                          title={`受「${atk}」属性攻击倍率：${mult}×`}
                          className={`lg-num inline-flex flex-col items-center justify-center rounded-lg px-1 py-1 text-[10px] font-semibold leading-tight whitespace-nowrap ${eff.className}`}
                        >
                          <span>{atk}</span>
                          <span className="opacity-85">{eff.label}</span>
                        </span>
                      )
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {matchupResult.activeTypes.map((atk) => {
                  const mult = matchupResult.multipliers[atk] ?? 1
                  const eff = getEffectivenessStyle(mult)
                  return (
                    <span
                      key={atk}
                      title={`受「${atk}」属性攻击倍率：${mult}×`}
                      className={`lg-num inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${eff.className}`}
                    >
                      <span>{atk}</span>
                      <span className="opacity-85">{eff.label}</span>
                    </span>
                  )
                })}
              </div>
            )}

            {/* 1 行清爽「实战避坑提醒」 */}
            {unsupportedTypes.length > 0 && (
              <div className="flex items-center gap-1.5 rounded-2xl border border-rose-300/75 bg-rose-50/75 px-3 py-2 text-xs text-rose-900 dark:border-rose-500/35 dark:bg-rose-950/30 dark:text-rose-200">
                <AlertTriangle className="size-3.5 shrink-0" />
                <span>
                  当前所选属性「{unsupportedTypes.join('、')}」在{ERA_LABELS[era]}中尚未登场，已按忽略该属性计算；建议切回「Gen 6+ 标准」或更换属性。
                </span>
              </div>
            )}
            {primaryHint && (
              <div
                className={
                  isAndroid
                    ? 'flex flex-col gap-1 rounded-xl border border-amber-300/70 bg-amber-50/75 px-2.5 py-1.5 text-[11.5px] text-amber-950 dark:border-amber-500/30 dark:bg-amber-950/25 dark:text-amber-100'
                    : 'flex flex-col gap-1.5 rounded-2xl border border-amber-300/70 bg-amber-50/75 px-3 py-2 text-xs text-amber-950 dark:border-amber-500/30 dark:bg-amber-950/25 dark:text-amber-100'
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <AlertTriangle className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span className={isAndroid ? 'shrink-0 font-semibold' : 'font-semibold'}>
                      {isAndroid ? '避坑：' : '实战避坑：'}
                    </span>
                    <span className="truncate">{primaryHint}</span>
                  </div>
                  {extraHints.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowAllHints((p) => !p)}
                      className={`shrink-0 cursor-pointer text-[11px] font-semibold text-amber-800 underline-offset-2 hover:underline dark:text-amber-300 ${
                        isAndroid ? 'whitespace-nowrap' : ''
                      }`}
                    >
                      {showAllHints ? '收起' : isAndroid ? `+${extraHints.length}条` : `另有 ${extraHints.length} 条`}
                    </button>
                  )}
                </div>
                {showAllHints && extraHints.length > 0 && (
                  <ul className="space-y-0.5 pl-5 text-[11px] text-amber-900/90 dark:text-amber-200/90">
                    {extraHints.map((h) => (
                      <li key={h} className="list-disc">
                        {h}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>

          {/* 下屏：推荐打手 */}
          <section className={isAndroid ? 'flex flex-col gap-2.5' : 'flex flex-col gap-3'}>
            <div
              className={
                isAndroid
                  ? 'flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3'
                  : 'flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-4 py-3'
              }
            >
              {isAndroid ? (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <h2 className="flex shrink-0 items-center gap-1.5 text-sm font-bold whitespace-nowrap text-[var(--dex-text)]">
                      <Swords className="size-4 text-rose-500" />
                      推荐克制打手
                    </h2>
                    <span className="lg-num truncate rounded-full bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--dex-text-muted)]">
                      {`${sortedRecommendations.length} 只${activeWeakType ? ` · ${activeWeakType}系` : ''}`}
                    </span>
                  </div>

                  <div className="relative inline-flex shrink-0 items-center">
                    <select
                      aria-label="排序方式"
                      value={sortMode}
                      onChange={(e) => setSortMode(e.target.value as CounterSortMode)}
                      className="h-7 cursor-pointer appearance-none rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pl-2.5 pr-6 text-[11px] font-semibold text-[var(--dex-text)] outline-none"
                    >
                      {SORT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      aria-hidden
                      className="pointer-events-none absolute right-2 size-3 text-[var(--dex-text-muted)]"
                    />
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="flex items-center gap-1.5 text-sm font-bold text-[var(--dex-text)]">
                    <Swords className="size-4 text-rose-500" />
                    推荐克制打手
                  </h2>
                  <span className="lg-num rounded-full bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--dex-text-muted)]">
                    {isNeutralFallback
                      ? `共 ${sortedRecommendations.length} 只 · 无直接弱点，按稳健等倍推荐`
                      : `共 ${sortedRecommendations.length} 只${activeWeakType ? ` · 仅看${activeWeakType}系` : ''}${!finalEvoOnly && nonFinalCount > 0 ? ` · 含 ${nonFinalCount} 只未进化` : ''}${!excludeLegendary && legendaryCount > 0 ? ` · 含 ${legendaryCount} 只神兽` : ''}`}
                  </span>
                </div>
              )}

              {/* 顶部 3 枚一键胶囊 + 世代下拉 + 4 档排序 + 实招加载状态 */}
              <div
                className={
                  isAndroid
                    ? 'android-no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 [&>*]:shrink-0 [&>button]:whitespace-nowrap'
                    : 'flex flex-wrap items-center gap-1.5'
                }
              >
                <button
                  type="button"
                  aria-pressed={finalEvoOnly}
                  onClick={() => setFinalEvoOnly((p) => !p)}
                  className={`inline-flex h-7 cursor-pointer items-center rounded-full border px-3 text-xs font-semibold transition-colors ${
                    finalEvoOnly
                      ? 'border-sky-500/80 bg-sky-500/15 text-sky-900 dark:border-sky-400/60 dark:bg-sky-500/25 dark:text-sky-100'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                  }`}
                >
                  仅最终进化
                </button>
                <button
                  type="button"
                  aria-pressed={excludeLegendary}
                  title="排除传说的宝可梦与幻之宝可梦（悖谬宝可梦与究极异兽按官方分类保留）"
                  onClick={() => setExcludeLegendary((p) => !p)}
                  className={`inline-flex h-7 cursor-pointer items-center rounded-full border px-3 text-xs font-semibold transition-colors ${
                    excludeLegendary
                      ? 'border-sky-500/80 bg-sky-500/15 text-sky-900 dark:border-sky-400/60 dark:bg-sky-500/25 dark:text-sky-100'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                  }`}
                >
                  排除神兽
                </button>
                <button
                  type="button"
                  aria-pressed={caughtOnly}
                  onClick={() => setCaughtOnly((p) => !p)}
                  className={`inline-flex h-7 cursor-pointer items-center rounded-full border px-3 text-xs font-semibold transition-colors ${
                    caughtOnly
                      ? 'border-emerald-500/80 bg-emerald-500/15 text-emerald-900 dark:border-emerald-400/60 dark:bg-emerald-500/25 dark:text-emerald-100'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                  }`}
                >
                  仅我已收服
                </button>
                <div className="relative inline-flex items-center">
                  <select
                    aria-label="筛选过签世代"
                    title="按指定世代过签池筛选推荐打手与可学实招"
                    value={genFilter === null ? 'all' : String(genFilter)}
                    onChange={(e) => {
                      const val = e.target.value
                      setGenFilter(val === 'all' ? null : Number(val))
                    }}
                    className={`h-7 cursor-pointer appearance-none rounded-full border pl-3 pr-7 text-xs font-semibold outline-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                      genFilter !== null
                        ? 'border-amber-500/80 bg-amber-500/15 text-amber-900 dark:border-amber-400/60 dark:bg-amber-500/25 dark:text-amber-100'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text)] hover:border-sky-400/60'
                    }`}
                  >
                    <option value="all">全部世代</option>
                    {[9, 8, 7, 6, 5, 4, 3, 2, 1].map((g) => (
                      <option key={g} value={String(g)}>
                        第 {g} 世代
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    aria-hidden
                    className={`pointer-events-none absolute right-2 size-3.5 ${
                      genFilter !== null
                        ? 'text-amber-700 dark:text-amber-200'
                        : 'text-[var(--dex-text-muted)]'
                    }`}
                  />
                </div>

                {!isAndroid && (
                  <div className="relative inline-flex items-center">
                    <select
                      aria-label="排序方式"
                      value={sortMode}
                      onChange={(e) => setSortMode(e.target.value as CounterSortMode)}
                      className="h-7 cursor-pointer appearance-none rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 pl-3 pr-7 text-xs font-semibold text-[var(--dex-text)] outline-none transition-colors hover:border-sky-400/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
                    >
                      {SORT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      aria-hidden
                      className="pointer-events-none absolute right-2 size-3.5 text-[var(--dex-text-muted)]"
                    />
                  </div>
                )}

                {!hasRealMoves && (
                  <button
                    type="button"
                    disabled={loadingMoves}
                    onClick={onEnsureMoveData}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-sky-400/70 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-900 transition-colors hover:bg-sky-100 disabled:opacity-60 dark:border-sky-500/40 dark:bg-sky-950/40 dark:text-sky-200"
                  >
                    {loadingMoves && <Loader2 className="size-3 animate-spin" />}
                    {loadingMoves ? '载入实招中…' : '载入推荐实招'}
                  </button>
                )}
              </div>
            </div>

            {/* 弱点属性快筛条（仅当对手有 2+ 个弱点且非无弱点回退时显示） */}
            {!isNeutralFallback && weakTypeOptions.length >= 2 && (
              <div
                className={
                  isAndroid
                    ? 'android-no-scrollbar flex items-center gap-1.5 overflow-x-auto px-0.5 pb-0.5 [&>*]:shrink-0 [&>*]:whitespace-nowrap'
                    : 'flex flex-wrap items-center gap-1.5 px-1'
                }
              >
                <span className="mr-0.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
                  按弱点筛：
                </span>
                <button
                  type="button"
                  aria-pressed={activeWeakType === null}
                  onClick={() => setSelectedWeakType(null)}
                  className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors ${
                    activeWeakType === null
                      ? 'border-sky-500/80 bg-sky-500/15 text-sky-900 dark:border-sky-400/60 dark:bg-sky-500/25 dark:text-sky-100'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                  }`}
                >
                  全部
                </button>
                {weakTypeOptions.map(({ type, multiplier }) => {
                  const active = activeWeakType === type
                  return (
                    <button
                      key={type}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedWeakType(active ? null : type)}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-sky-500/80 bg-sky-500/15 text-sky-900 dark:border-sky-400/60 dark:bg-sky-500/25 dark:text-sky-100'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                      }`}
                    >
                      <TypeIcon type={type} className="size-3.5" />
                      <span>{type}</span>
                      <span className="lg-num text-[10.5px] opacity-80">{multiplier}×</span>
                    </button>
                  )
                })}
              </div>
            )}

            <CounterCardGrid
              items={gridItems}
              initialBatchSize={BATCH_SIZE}
              visibleCount={visibleCount}
              onLoadMore={() => setVisibleCount((prev) => prev + BATCH_SIZE)}
              backTo={backTo}
              backLabel="返回对战工坊"
              loadingMoves={loadingMoves}
            />
          </section>
        </>
      )}
    </div>
  )
}
