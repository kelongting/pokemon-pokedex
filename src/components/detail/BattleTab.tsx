import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Backpack,
  Check,
  Crosshair,
  Grid3x3,
  Leaf,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Trophy,
} from 'lucide-react'
import { GlassButton, GlassCounter } from '@/components/liquid-glass'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { RangeSlider } from '@/components/liquid-glass-safe-controls'
import { useItemDialog } from '@/components/ItemDetailDialog'
import { ItemIcon } from '@/components/ItemIcon'
import {
  NatureMatrixDialog,
  useHasNatureDialogProvider,
  useNatureDialog,
} from '@/components/NatureMatrixDialog'
import { TypeBadge } from '@/components/TypeBadge'
import { WikiTermHint } from '@/components/wiki/WikiTermHint'
import { useTheme } from '@/hooks/useTheme'
import { isAndroidApp } from '@/lib/platform'
import {
  COMMON_NATURE_PRESETS,
  DEFAULT_NATURE_NAME,
  calcHpStat,
  calcOtherStat,
  formatNatureEffectLabel,
  formatNatureShortTag,
  getCachedNaturesDataset,
  getConfusedBerryHint,
  getFallbackNaturesDataset,
  getMintForNature,
  getNatureByName,
  getNatureMultiplier,
  loadNaturesDataset,
  type NaturesDataset,
} from '@/lib/natures'
import { recommendNaturesForDetail } from '@/lib/natureRecommender'
import { ALL_TYPES, getEffectivenessStyle } from '@/lib/typeColors'
import type { PokemonDetail, PokemonFormProfile } from '@/types/pokemon'

interface BattleTabProps {
  detail: PokemonDetail
  activeForm: PokemonFormProfile
}

const STAT_META = [
  { key: 'hp', label: 'HP', color: '#22c55e' },
  { key: 'atk', label: '攻击', color: '#f97316' },
  { key: 'def', label: '防御', color: '#eab308' },
  { key: 'spa', label: '特攻', color: '#3b82f6' },
  { key: 'spd', label: '特防', color: '#8b5cf6' },
  { key: 'spe', label: '速度', color: '#ec4899' },
] as const

function getStatBarColor(value: number): string {
  if (value >= 130) return '#059669'
  if (value >= 100) return '#16a34a'
  if (value >= 80) return '#0284c7'
  if (value >= 60) return '#d97706'
  return '#dc2626'
}

function normalizeLabel(raw: string): string {
  return raw.replace(/[\s()（）/／·\-_、]/g, '').toLowerCase()
}

function matchBestIndex(
  labels: string[],
  explicitIdx: number | undefined,
  form: PokemonFormProfile,
  matchTypes = false,
): string {
  if (labels.length === 0) return '0'
  if (
    typeof explicitIdx === 'number' &&
    Number.isInteger(explicitIdx) &&
    explicitIdx >= 0 &&
    explicitIdx < labels.length
  ) {
    return String(explicitIdx)
  }

  if (form.key !== 'default' && form.name) {
    const cleanName = normalizeLabel(form.name.replace(/的样子|形态$/g, ''))
    if (cleanName) {
      const hitIdx = labels.findIndex((label) => {
        const cleanLabel = normalizeLabel(label)
        return cleanLabel.includes(cleanName) || cleanName.includes(cleanLabel)
      })
      if (hitIdx >= 0) return String(hitIdx)
    }
    if (matchTypes && form.types?.length > 0) {
      const typeIdx = labels.findIndex((label) =>
        form.types.every((t) => label.includes(t)),
      )
      if (typeIdx >= 0) return String(typeIdx)
    }
  }
  return '0'
}

export function BattleTab({ detail, activeForm }: BattleTabProps) {
  const isAndroid = isAndroidApp()
  const statsSets = useMemo(() => {
    const sets = detail.battle?.baseStatsSets ?? []
    if (sets.length > 0) return sets
    return [{ label: '一般', ...detail.baseStats }]
  }, [detail.battle?.baseStatsSets, detail.baseStats])

  const effSets = detail.battle?.typeEffectivenessSets ?? []
  const heldItems = detail.battle?.heldItems ?? []

  const [statSetIdx, setStatSetIdx] = useState(() =>
    matchBestIndex(
      statsSets.map((s) => s.label || ''),
      activeForm.baseStatsIndex,
      activeForm,
    ),
  )
  const [effSetIdx, setEffSetIdx] = useState(() =>
    matchBestIndex(
      effSets.map((s) => s.label || ''),
      activeForm.typeEffIndex,
      activeForm,
      true,
    ),
  )

  // 当切换整页形态时，自动同步最匹配的种族值组与防御相性组；仍允许用户在下拉框中自由手动调整
  useEffect(() => {
    setStatSetIdx(
      matchBestIndex(
        statsSets.map((s) => s.label || ''),
        activeForm.baseStatsIndex,
        activeForm,
      ),
    )
    setEffSetIdx(
      matchBestIndex(
        effSets.map((s) => s.label || ''),
        activeForm.typeEffIndex,
        activeForm,
        true,
      ),
    )
  }, [
    activeForm.key,
    activeForm.name,
    activeForm.baseStatsIndex,
    activeForm.typeEffIndex,
    activeForm.types,
    statsSets,
    effSets,
  ])

  const { skin } = useTheme()
  const { openNatureMatrix } = useNatureDialog()
  const { openItem } = useItemDialog()
  const hasNatureProvider = useHasNatureDialogProvider()
  const [fallbackDialogOpen, setFallbackDialogOpen] = useState(false)

  const [naturesDataset, setNaturesDataset] = useState<NaturesDataset>(
    () => getCachedNaturesDataset() ?? getFallbackNaturesDataset(),
  )
  const [level, setLevel] = useState(50)
  const [iv, setIv] = useState(31)
  const [ev, setEv] = useState(0)
  const [selectedNatureName, setSelectedNatureName] = useState<string>(DEFAULT_NATURE_NAME)

  useEffect(() => {
    let cancelled = false
    void loadNaturesDataset()
      .then((loaded) => {
        if (!cancelled) setNaturesDataset(loaded)
      })
      .catch(() => {
        // 离线兜底数据已与 natures.json 保持一致
      })
    return () => {
      cancelled = true
    }
  }, [])

  const activeStats = statsSets[Number(statSetIdx)] ?? statsSets[0]
  const activeEff = effSets[Number(effSetIdx)] ?? effSets[0]

  const activeNature = useMemo(
    () =>
      getNatureByName(selectedNatureName, naturesDataset) ??
      getNatureByName(DEFAULT_NATURE_NAME, naturesDataset) ??
      naturesDataset.natures[0],
    [selectedNatureName, naturesDataset],
  )

  const activeMint = useMemo(
    () => getMintForNature(activeNature, naturesDataset),
    [activeNature, naturesDataset],
  )

  const berryHint = useMemo(
    () => getConfusedBerryHint(activeNature, naturesDataset),
    [activeNature, naturesDataset],
  )

  const recommendationPlan = useMemo(
    () => recommendNaturesForDetail(detail, activeForm, activeStats),
    [detail, activeForm, activeStats],
  )

  const recommendedOptions = useMemo(
    () =>
      recommendationPlan.recommendations.map((rec) => {
        const entry = getNatureByName(rec.natureName, naturesDataset)
        const shortTag = entry ? formatNatureShortTag(entry) : ''
        return {
          ...rec,
          shortTag,
          value: rec.natureName,
          label: `${rec.isPrimary ? '★ ' : ''}${rec.natureName}（${shortTag}）· ${rec.roleTag}`,
        }
      }),
    [recommendationPlan, naturesDataset],
  )

  const matchedRecommendation = useMemo(
    () => recommendedOptions.find((rec) => rec.natureName === activeNature.nameZh) ?? null,
    [recommendedOptions, activeNature.nameZh],
  )
  const primaryRecommendation = recommendedOptions[0] ?? null
  const activeRecSummary = matchedRecommendation ?? primaryRecommendation

  const handleOpenNatureMatrix = () => {
    if (hasNatureProvider) {
      openNatureMatrix({
        selectedNature: activeNature.nameZh,
        onSelectNature: setSelectedNatureName,
      })
    } else {
      setFallbackDialogOpen(true)
    }
  }

  const statTotal =
    activeStats.total ||
    activeStats.hp +
      activeStats.atk +
      activeStats.def +
      activeStats.spa +
      activeStats.spd +
      activeStats.spe

  const effectivenessBuckets = useMemo(() => {
    const multipliers = activeEff?.multipliers ?? {}
    const groups: Record<'4' | '2' | '0.5' | '0.25' | '0', string[]> = {
      '4': [],
      '2': [],
      '0.5': [],
      '0.25': [],
      '0': [],
    }
    for (const typeName of ALL_TYPES) {
      const m = multipliers[typeName]
      if (typeof m !== 'number') continue
      if (m >= 4) groups['4'].push(typeName)
      else if (m >= 2) groups['2'].push(typeName)
      else if (m === 0) groups['0'].push(typeName)
      else if (m <= 0.25) groups['0.25'].push(typeName)
      else if (m < 1) groups['0.5'].push(typeName)
    }
    return groups
  }, [activeEff])

  return (
    <div className={`flex flex-col ${isAndroid ? 'gap-3.5' : 'gap-6'}`}>
      {/* 种族值与多形态切换 */}
      <section className={`flex flex-col ${isAndroid ? 'gap-2' : 'gap-3'}`}>
        <div className={`flex flex-wrap items-end justify-between ${isAndroid ? 'gap-2' : 'gap-3'}`}>
          <div className="flex flex-col gap-0.5">
            <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
              <Swords className="size-4 text-[var(--dex-text-muted)]" />
              种族值与能力分布
            </h2>
            <p className="text-xs text-[var(--dex-text-muted)]">
              当前组别：{activeStats.label || '一般'}
              {activeForm.key !== 'default' ? `（已联动：${activeForm.name}）` : ''} · 六维总和{' '}
              <GlassCounter
                value={statTotal}
                follow
                className="font-bold text-[var(--dex-text)]"
              />
              {' · '}性格：
              <strong className="text-[var(--dex-text)]">{activeNature.nameZh}</strong>
              <span>（{formatNatureShortTag(activeNature)}）</span>
            </p>
          </div>

          {statsSets.length > 1 &&
            (isAndroid ? (
              <label className="flex w-full flex-col gap-1 text-xs font-medium text-[var(--dex-text-muted)]">
                <span>切换种族值形态 / 世代</span>
                <select
                  value={statSetIdx}
                  onChange={(e) => setStatSetIdx(e.target.value)}
                  className="h-9 w-full rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 text-xs font-medium text-[var(--dex-text)] focus:border-[var(--dex-accent)] focus:outline-none"
                >
                  {statsSets.map((s, idx) => (
                    <option key={idx} value={String(idx)}>
                      {`${s.label || `形态 ${idx + 1}`}（总和 ${s.total}）`}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <GlassSelect
                label="切换种族值形态 / 世代"
                value={statSetIdx}
                onValueChange={(val) => {
                  if (val !== null) setStatSetIdx(val)
                }}
                options={statsSets.map((s, idx) => ({
                  value: String(idx),
                  label: `${s.label || `形态 ${idx + 1}`}（总和 ${s.total}）`,
                }))}
                className="w-full sm:w-72"
              />
            ))}
        </div>

        <div className={`flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 ${isAndroid ? 'p-3' : 'p-4'}`}>
          {STAT_META.map((meta) => {
            const baseVal = activeStats[meta.key] ?? 0
            const barPercent = Math.min(100, Math.round((baseVal / 255) * 100))
            const mult = getNatureMultiplier(activeNature, meta.key, naturesDataset)
            const isBoosted = mult > 1
            const isReduced = mult < 1
            const computed =
              meta.key === 'hp'
                ? calcHpStat(baseVal, iv, ev, level)
                : calcOtherStat(baseVal, iv, ev, level, mult)

            return (
              <div
                key={meta.key}
                className="grid grid-cols-[5rem_2.5rem_minmax(0,1fr)_5.25rem] items-center gap-2 sm:grid-cols-[6.5rem_3rem_minmax(0,1fr)_7rem]"
              >
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--dex-text)]">
                  <span
                    className={
                      isBoosted
                        ? 'text-rose-600 dark:text-rose-400'
                        : isReduced
                          ? 'text-sky-600 dark:text-sky-400'
                          : ''
                    }
                  >
                    {meta.label}
                  </span>
                  {isBoosted && (
                    <span
                      title="性格提升 +10%"
                      className="inline-flex items-center gap-0.5 rounded-full bg-rose-100 px-1.5 py-0 text-[10px] font-bold text-rose-700 dark:bg-rose-500/20 dark:text-rose-200"
                    >
                      <ArrowUp className="size-2.5 stroke-[2.75]" />
                      <span className="hidden sm:inline">+10%</span>
                    </span>
                  )}
                  {isReduced && (
                    <span
                      title="性格降低 -10%"
                      className="inline-flex items-center gap-0.5 rounded-full bg-sky-100 px-1.5 py-0 text-[10px] font-bold text-sky-700 dark:bg-sky-500/20 dark:text-sky-200"
                    >
                      <ArrowDown className="size-2.5 stroke-[2.75]" />
                      <span className="hidden sm:inline">-10%</span>
                    </span>
                  )}
                </span>
                <span className="lg-num text-right text-sm font-bold text-[var(--dex-text)]">
                  {baseVal}
                </span>
                <div className="h-3 w-full overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
                  <div
                    className="h-full rounded-full transition-[width] duration-300"
                    style={{
                      width: `${Math.max(2, barPercent)}%`,
                      backgroundColor: getStatBarColor(baseVal),
                    }}
                  />
                </div>
                <span className="lg-num text-right text-xs font-semibold text-[var(--dex-text-muted)]">
                  Lv.{level} 约{' '}
                  <strong
                    className={
                      isBoosted
                        ? 'text-rose-600 dark:text-rose-300'
                        : isReduced
                          ? 'text-sky-600 dark:text-sky-300'
                          : 'text-[var(--dex-text)]'
                    }
                  >
                    {computed}
                  </strong>
                </span>
              </div>
            )
          })}

          <div className="mt-1 flex items-center justify-between border-t border-[var(--dex-border)] pt-2.5 text-sm font-bold text-[var(--dex-text)]">
            <span>种族值总和</span>
            <GlassCounter value={statTotal} follow className="text-base font-extrabold" />
          </div>
        </div>
      </section>

      {/* 动态能力值估算器（25 真实性格 + safe-controls RangeSlider） */}
      <section className="flex flex-col gap-3.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <SlidersHorizontal className="size-4 text-[var(--dex-text-muted)]" />
            <h3 className="text-sm font-bold text-[var(--dex-text)]">
              实数能力值实时估算
            </h3>
            <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 px-2 py-0.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
              {activeNature.nameZh} · {formatNatureEffectLabel(activeNature)}
            </span>
            <WikiTermHint
              slug="natures-and-mints"
              label="性格与薄荷"
              hint="查看 25 种性格能力修正与薄荷生效机制"
            />
          </div>

          {isAndroid ? (
            <button
              type="button"
              onClick={handleOpenNatureMatrix}
              className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 text-xs font-semibold whitespace-nowrap text-[var(--dex-text)] transition active:scale-95"
            >
              <Grid3x3 className="size-3.5 shrink-0" />
              <span>5×5 性格与薄荷矩阵</span>
            </button>
          ) : (
            <GlassButton
              size="sm"
              icon={<Grid3x3 />}
              iconPosition="start"
              onClick={handleOpenNatureMatrix}
            >
              5×5 性格与薄荷矩阵
            </GlassButton>
          )}
        </div>

        {/* 真实 25 性格选择与常用实战预设 */}
        <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/40 p-3">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-[var(--dex-text)]">
                常用实战性格快捷切换
              </span>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="常用实战性格预设">
                {COMMON_NATURE_PRESETS.map((preset) => {
                  const isActive = activeNature.nameZh === preset.nameZh
                  return (
                    <button
                      key={preset.nameZh}
                      type="button"
                      onClick={() => setSelectedNatureName(preset.nameZh)}
                      aria-pressed={isActive}
                      title={`${preset.nameZh}（${preset.shortLabel} · ${preset.role}）`}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                        isActive
                          ? 'border-sky-500 bg-sky-500 text-white shadow-xs dark:border-sky-400 dark:bg-sky-500/85 dark:text-white'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-sky-400 hover:bg-sky-50/70 dark:hover:border-sky-400/60 dark:hover:bg-white/10'
                      }`}
                    >
                      <span>{preset.nameZh}</span>
                      <span
                        className={`text-[10px] font-medium ${
                          isActive ? 'text-white/90' : 'text-[var(--dex-text-muted)]'
                        }`}
                      >
                        {preset.shortLabel}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            {primaryRecommendation && (
              <div className="flex w-full shrink-0 flex-col gap-1.5 lg:w-72">
                {recommendedOptions.length === 1 ? (
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs font-medium text-neutral-900 dark:text-white">
                      <span className="inline-flex items-center gap-1.5">
                        <Sparkles className="size-3.5 text-amber-500 dark:text-amber-400" />
                        <span>推荐性格</span>
                      </span>
                      <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 px-2 py-0.5 text-[10px] font-medium text-[var(--dex-text-muted)]">
                        {recommendationPlan.archetype}
                      </span>
                    </div>
                    {isAndroid ? (
                      <button
                        type="button"
                        onClick={() => setSelectedNatureName(primaryRecommendation.natureName)}
                        aria-pressed={Boolean(matchedRecommendation)}
                        title={primaryRecommendation.reason}
                        className={`inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition active:scale-95 ${
                          matchedRecommendation
                            ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)]/12 text-[var(--dex-accent)]'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                        }`}
                      >
                        {matchedRecommendation ? <Check className="size-3.5" /> : <Sparkles className="size-3.5" />}
                        <span>{primaryRecommendation.natureName}（{primaryRecommendation.shortTag}）</span>
                      </button>
                    ) : (
                      <GlassButton
                        size="lg"
                        material="clear"
                        icon={matchedRecommendation ? <Check /> : <Sparkles />}
                        iconPosition="start"
                        onClick={() => setSelectedNatureName(primaryRecommendation.natureName)}
                        aria-pressed={Boolean(matchedRecommendation)}
                        title={primaryRecommendation.reason}
                        className="w-full justify-center"
                      >
                        {primaryRecommendation.natureName}（{primaryRecommendation.shortTag}）
                      </GlassButton>
                    )}
                  </div>
                ) : isAndroid ? (
                  <label className="flex w-full flex-col gap-1 text-xs font-medium text-[var(--dex-text-muted)]">
                    <span className="flex items-center justify-between gap-2 text-neutral-900 dark:text-white">
                      <span className="inline-flex items-center gap-1.5">
                        <Sparkles className="size-3.5 text-amber-500 dark:text-amber-400" />
                        <span>推荐性格</span>
                      </span>
                      <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 px-2 py-0.5 text-[10px] font-medium text-[var(--dex-text-muted)]">
                        {recommendationPlan.archetype} · {recommendedOptions.length} 选
                      </span>
                    </span>
                    <select
                      value={matchedRecommendation ? matchedRecommendation.value : ''}
                      onChange={(e) => {
                        if (e.target.value) setSelectedNatureName(e.target.value)
                      }}
                      className="h-9 w-full rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 text-xs font-medium text-[var(--dex-text)] focus:border-[var(--dex-accent)] focus:outline-none"
                    >
                      <option value="">{`推荐：${primaryRecommendation.natureName}（${primaryRecommendation.shortTag}）`}</option>
                      {recommendedOptions.map((rec) => (
                        <option key={rec.value} value={rec.value}>
                          {rec.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <GlassSelect
                    label={
                      <span className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5">
                          <Sparkles className="size-3.5 text-amber-500 dark:text-amber-400" />
                          <span>推荐性格</span>
                        </span>
                        <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 px-2 py-0.5 text-[10px] font-medium text-[var(--dex-text-muted)]">
                          {recommendationPlan.archetype} · {recommendedOptions.length} 选
                        </span>
                      </span>
                    }
                    value={matchedRecommendation ? matchedRecommendation.value : null}
                    placeholder={`推荐：${primaryRecommendation.natureName}（${primaryRecommendation.shortTag}）`}
                    onValueChange={(val) => {
                      if (val !== null) setSelectedNatureName(val)
                    }}
                    options={recommendedOptions.map((rec) => ({
                      value: rec.value,
                      label: rec.label,
                    }))}
                    className="w-full"
                  />
                )}
                {activeRecSummary && (
                  <p
                    className="truncate px-1 text-[11px] text-[var(--dex-text-muted)]"
                    title={activeRecSummary.reason}
                  >
                    {activeRecSummary.reason}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* 一行精炼提示：对应薄荷 + 混乱树果预警 */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--dex-border)]/80 pt-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-300">
                <Leaf className="size-3.5 shrink-0" />
                <span>
                  对应薄荷：
                  <button
                    type="button"
                    onClick={() => openItem(activeNature.mintNameZh)}
                    title={`点击查看「${activeNature.mintNameZh}」效果与获取途径`}
                    className="cursor-pointer font-bold underline decoration-emerald-500/55 decoration-dashed underline-offset-2 hover:text-emerald-600 dark:hover:text-emerald-200"
                  >
                    {activeNature.mintNameZh}
                  </button>
                  {activeMint ? `（${activeMint.nameEn}）` : ''}
                  {activeNature.isNeutral ? ' · 5 种中性通用' : ''}
                </span>
              </span>

              {berryHint.isNeutral ? (
                <span className="inline-flex items-center gap-1 text-[var(--dex-text-muted)]">
                  <ShieldCheck className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                  <span>{berryHint.shortAlert}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  <span>
                    讨厌{berryHint.dislikedFlavor}味 · 吃{' '}
                    {berryHint.confusedBerry ? (
                      <button
                        type="button"
                        onClick={() => openItem(berryHint.confusedBerry!)}
                        title={`点击查看「${berryHint.confusedBerry}」效果与获取途径`}
                        className="cursor-pointer font-bold underline decoration-amber-500/55 decoration-dashed underline-offset-2 hover:text-amber-600 dark:hover:text-amber-200"
                      >
                        {berryHint.confusedBerry}
                      </button>
                    ) : null}{' '}
                    会陷入混乱
                  </span>
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleOpenNatureMatrix}
              className="cursor-pointer text-[11px] font-semibold text-sky-700 underline decoration-sky-400/60 underline-offset-2 hover:text-sky-600 dark:text-sky-300 dark:hover:text-sky-200"
            >
              反查 5×5 矩阵
            </button>
          </div>
        </div>

        <p className="text-xs text-[var(--dex-text-muted)]">
          使用标准官方公式估算（HP 永远保持 1.0× 不受性格修正影响，脱壳忍者等 HP 种族值 1 固定为 1）。
        </p>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/40 p-3">
            <div aria-hidden="true" className="relative z-10 flex items-center justify-between gap-2 px-1">
              <span className="text-xs font-semibold text-[var(--dex-text)]">等级 (Lv.)</span>
              <span className="lg-num inline-flex items-center gap-0.5 rounded-full border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--dex-accent-text)]">
                Lv.<GlassCounter value={level} follow />
              </span>
            </div>
            <div className="[&_label]:sr-only">
              <RangeSlider
                label="等级 (Lv.)"
                size="sm"
                min={1}
                max={100}
                step={1}
                value={level}
                onChange={setLevel}
                color={skin.accentHex}
                showValue={false}
              />
            </div>
            <div className="relative z-10 flex justify-between px-1 text-[11px] text-[var(--dex-text-muted)]">
              <span>1</span>
              <span>常用 50 / 100</span>
              <span>100</span>
            </div>
          </div>

          <div className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/40 p-3">
            <div className="relative z-10 flex items-center justify-between gap-2 px-1">
              <span className="inline-flex items-center gap-1">
                <span aria-hidden="true" className="text-xs font-semibold text-[var(--dex-text)]">
                  个体值 (IV)
                </span>
                <WikiTermHint
                  slug="individual-values"
                  label="个体值 (IV)"
                  hint="查看个体值 0–31 范围、遗传与王冠极限特训规则"
                />
              </span>
              <span
                aria-hidden="true"
                className="lg-num inline-flex items-center gap-0.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-bold text-sky-700 dark:border-sky-800 dark:bg-sky-950/70 dark:text-sky-200"
              >
                <GlassCounter value={iv} follow />
              </span>
            </div>
            <div className="[&_label]:sr-only">
              <RangeSlider
                label="个体值 (IV)"
                size="sm"
                min={0}
                max={31}
                step={1}
                value={iv}
                onChange={setIv}
                color="#0284c7"
                showValue={false}
              />
            </div>
            <div className="relative z-10 flex justify-between px-1 text-[11px] text-[var(--dex-text-muted)]">
              <span>0</span>
              <span>V = 31</span>
              <span>31</span>
            </div>
          </div>

          <div className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/40 p-3">
            <div className="relative z-10 flex items-center justify-between gap-2 px-1">
              <span className="inline-flex items-center gap-1">
                <span aria-hidden="true" className="text-xs font-semibold text-[var(--dex-text)]">
                  努力值 (EV)
                </span>
                <WikiTermHint
                  slug="effort-values"
                  label="努力值 (EV)"
                  hint="查看努力值 510 总上限、单项 252 与能力换算规则"
                />
              </span>
              <span
                aria-hidden="true"
                className="lg-num inline-flex items-center gap-0.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200"
              >
                <GlassCounter value={ev} follow />
              </span>
            </div>
            <div className="[&_label]:sr-only">
              <RangeSlider
                label="努力值 (EV)"
                size="sm"
                min={0}
                max={252}
                step={4}
                value={ev}
                onChange={setEv}
                color="#16a34a"
                showValue={false}
              />
            </div>
            <div className="relative z-10 flex justify-between px-1 text-[11px] text-[var(--dex-text-muted)]">
              <span>0</span>
              <span>步长 4</span>
              <span>252</span>
            </div>
          </div>
        </div>
      </section>

      {/* 18 属性防御相性倍率表 */}
      <section className="flex flex-col gap-3 border-t border-[var(--dex-border)] pt-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center gap-1.5">
              <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
                <Shield className="size-4 text-[var(--dex-text-muted)]" />
                18 属性防御相性倍率
              </h2>
              <WikiTermHint
                slug="type-effectiveness"
                label="属性相性"
                hint="查看 18 属性克制表与双属性倍率乘算规则"
              />
            </div>
            <p className="text-xs text-[var(--dex-text-muted)]">
              展示受到各属性攻击时的伤害倍率（已高亮 4×、2×、½×、¼× 与 0× 免疫）
              {activeEff?.label ? ` · 当前：${activeEff.label}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAndroid ? (
              <>
                <Link
                  to={`/battle?tab=counter&target=${detail.id}&form=${encodeURIComponent(activeForm.key)}`}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 text-xs font-semibold whitespace-nowrap text-[var(--dex-text)] active:scale-95"
                >
                  <Crosshair className="size-3.5 shrink-0" />
                  <span>找克制打手</span>
                </Link>
                <Link
                  to={`/battle?tab=team&core=${detail.id}&form=${encodeURIComponent(activeForm.key)}`}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 text-xs font-semibold whitespace-nowrap text-[var(--dex-text)] active:scale-95"
                >
                  <Trophy className="size-3.5 shrink-0" />
                  <span>以它为核心配队</span>
                </Link>
                {effSets.length > 1 && (
                  <label className="flex w-full flex-col gap-1 text-xs font-medium text-[var(--dex-text-muted)]">
                    <span>切换形态 / 特性相性</span>
                    <select
                      value={effSetIdx}
                      onChange={(e) => setEffSetIdx(e.target.value)}
                      className="h-9 w-full rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 text-xs font-medium text-[var(--dex-text)] focus:border-[var(--dex-accent)] focus:outline-none"
                    >
                      {effSets.map((s, idx) => (
                        <option key={idx} value={String(idx)}>
                          {s.label || `相性组 ${idx + 1}`}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            ) : (
              <>
                <GlassButton asChild size="sm" icon={<Crosshair />} iconPosition="start">
                  <Link
                    to={`/battle?tab=counter&target=${detail.id}&form=${encodeURIComponent(activeForm.key)}`}
                  >
                    找克制打手
                  </Link>
                </GlassButton>
                <GlassButton asChild size="sm" icon={<Trophy />} iconPosition="start">
                  <Link
                    to={`/battle?tab=team&core=${detail.id}&form=${encodeURIComponent(activeForm.key)}`}
                  >
                    以它为核心配队
                  </Link>
                </GlassButton>
                {effSets.length > 1 && (
                  <GlassSelect
                    label="切换形态 / 特性相性"
                    value={effSetIdx}
                    onValueChange={(val) => {
                      if (val !== null) setEffSetIdx(val)
                    }}
                    options={effSets.map((s, idx) => ({
                      value: String(idx),
                      label: s.label || `相性组 ${idx + 1}`,
                    }))}
                    className="w-full sm:w-80"
                  />
                )}
              </>
            )}
          </div>
        </div>

        {activeEff ? (
          <div className="flex flex-col gap-4">
            {/* 重点倍率速览 */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {[
                { key: '4' as const, label: '4× 极度弱点', badge: 'bg-rose-600 text-white' },
                { key: '2' as const, label: '2× 弱点', badge: 'bg-orange-500 text-white' },
                { key: '0.5' as const, label: '½× 抗性', badge: 'bg-emerald-600 text-white' },
                { key: '0.25' as const, label: '¼× 极强抗性', badge: 'bg-teal-700 text-white' },
                { key: '0' as const, label: '0× 免疫', badge: 'bg-slate-800 text-white' },
              ]
                .filter((item) => effectivenessBuckets[item.key].length > 0)
                .map((item) => (
                  <div
                    key={item.key}
                    className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 px-3 py-2.5"
                  >
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${item.badge}`}
                    >
                      {item.label}
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {effectivenessBuckets[item.key].map((typeName) => (
                        <TypeBadge key={typeName} type={typeName} size="sm" />
                      ))}
                    </div>
                  </div>
                ))}
            </div>

            {/* 完整 18 属性网格表 */}
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {ALL_TYPES.map((typeName) => {
                const rawMultiplier = activeEff.multipliers?.[typeName]
                const hasValue = typeof rawMultiplier === 'number'
                const eff = hasValue
                  ? getEffectivenessStyle(rawMultiplier)
                  : {
                      label: '—',
                      className:
                        'bg-transparent text-[var(--dex-text-muted)] border border-dashed border-[var(--dex-border)]',
                    }
                return (
                  <div
                    key={typeName}
                    className="flex flex-col items-center gap-1.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-2.5"
                  >
                    <TypeBadge type={typeName} size="sm" />
                    <span
                      className={`lg-num inline-flex min-w-12 items-center justify-center rounded-full px-2 py-0.5 text-xs font-bold ${eff.className}`}
                    >
                      {eff.label}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-[var(--dex-border)] p-4 text-sm text-[var(--dex-text-muted)]">
            该词条暂无防御相性倍率数据。
          </div>
        )}
      </section>

      {/* 野生携带物品表 */}
      <section className="flex flex-col gap-3 border-t border-[var(--dex-border)] pt-5">
        <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
          <Backpack className="size-4 text-[var(--dex-text-muted)]" />
          野生携带物品
        </h2>

        {heldItems.length > 0 ? (
          <div className="dex-table-scroll dex-scroll rounded-2xl border border-[var(--dex-border)]">
            <table className="w-full min-w-[440px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/80 text-xs font-semibold text-[var(--dex-text-muted)]">
                  <th className="px-3.5 py-2.5">游戏版本 / 来源</th>
                  <th className="px-3.5 py-2.5">携带道具</th>
                  <th className="px-3.5 py-2.5">几率 / 备注</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dex-border)]">
                {heldItems.map((entry, idx) => {
                  const isNoteRow =
                    entry.versions && entry.item && entry.versions.trim() === entry.item.trim()
                  if (isNoteRow) {
                    return (
                      <tr key={idx} className="bg-[var(--dex-panel-subtle)]/35">
                        <td
                          colSpan={3}
                          className="px-3.5 py-2.5 text-xs text-[var(--dex-text-muted)]"
                        >
                          {entry.versions}
                        </td>
                      </tr>
                    )
                  }
                  return (
                    <tr
                      key={`${entry.versions}-${entry.item}-${idx}`}
                      className="bg-[var(--dex-panel-bg)]"
                    >
                      <td className="px-3.5 py-2.5 text-xs font-medium text-[var(--dex-text)]">
                        {entry.versions || '—'}
                      </td>
                      <td className="px-3.5 py-2.5 text-xs font-semibold text-[var(--dex-text)]">
                        {entry.item && entry.item.trim() && entry.item.trim() !== '—' && entry.item.trim() !== '无' ? (
                          <button
                            type="button"
                            onClick={() => openItem(entry.item)}
                            title={`查看「${entry.item}」道具详情`}
                            className="inline-flex cursor-pointer items-center gap-1.5 text-left underline decoration-[var(--dex-text-muted)]/45 decoration-dotted underline-offset-4 transition-colors hover:text-sky-700 hover:decoration-sky-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:hover:text-sky-300"
                          >
                            <ItemIcon itemName={entry.item} size="xs" />
                            <span>{entry.item}</span>
                          </button>
                        ) : (
                          entry.item || '—'
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 text-xs text-[var(--dex-text-muted)]">
                        {entry.chance || '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-[var(--dex-border)] p-4 text-sm text-[var(--dex-text-muted)]">
            该宝可梦暂无野生携带物品记录。
          </div>
        )}
      </section>

      {!hasNatureProvider && (
        <NatureMatrixDialog
          open={fallbackDialogOpen}
          onOpenChange={setFallbackDialogOpen}
          selectedNature={activeNature.nameZh}
          onSelectNature={setSelectedNatureName}
        />
      )}
    </div>
  )
}
