import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Check,
  ChevronDown,
  Lightbulb,
  Plus,
  Snowflake,
  Sparkles,
  Target,
  X,
} from 'lucide-react'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { TypeIcon } from '@/components/TypeIcon'
import { useTheme } from '@/hooks/useTheme'
import { analyzeOffensiveCoverage, ERA_ACTIVE_TYPES } from '@/lib/battleEngine'
import { isAndroidApp } from '@/lib/platform'
import { ALL_TYPES, getEffectivenessStyle, getTypeStyle } from '@/lib/typeColors'
import type { BattleRosterEntry, SpecialMoveCoverageFlags } from '@/types/battle'
import type { PokemonTypeZh } from '@/types/pokemon'

interface CoverageCheckPanelProps {
  roster: BattleRosterEntry[]
  backTo: string
}

const COVERAGE_PRESETS: Array<{ label: string; types: PokemonTypeZh[]; note: string }> = [
  { label: '地 + 岩 + 冰', types: ['地面', '岩石', '冰'], note: '经典三攻广覆盖' },
  { label: '龙 + 火', types: ['龙', '火'], note: '强攻反钢组合' },
  { label: '格斗 + 幽灵', types: ['格斗', '幽灵'], note: '近乎无盲点双本' },
  { label: '水 + 电 + 冰', types: ['水', '电', '冰'], note: '特攻经典三板斧' },
]

const SPECIAL_RULES: Array<{
  key: keyof SpecialMoveCoverageFlags
  label: string
  hint: string
}> = [
  { key: 'freezeDry', label: '冷冻干燥', hint: '冰招对水属性强制 2×' },
  { key: 'thousandArrows', label: '千箭齐发', hint: '地面招可击落飞行系' },
  { key: 'flyingPress', label: '飞身重压', hint: '格斗 + 飞行双属性复合判定' },
]

const BLIND_BATCH = 36

function extractFormKeyFromSpot(spotKey: string): string | null {
  const sepIdx = spotKey.indexOf(':')
  if (sepIdx < 0) return null
  const formKey = spotKey.slice(sepIdx + 1).trim()
  if (!formKey || formKey === 'default') return null
  return formKey
}

export function CoverageCheckPanel({ roster, backTo }: CoverageCheckPanelProps) {
  const isAndroid = isAndroidApp()
  const { isDark } = useTheme()
  const [attackTypes, setAttackTypes] = useState<PokemonTypeZh[]>(['地面', '岩石', '冰'])
  const [specialMoves, setSpecialMoves] = useState<SpecialMoveCoverageFlags>({
    freezeDry: false,
    thousandArrows: false,
    flyingPress: false,
  })
  const [genFilter, setGenFilter] = useState<number | null>(null)
  const [finalEvoOnly, setFinalEvoOnly] = useState(true)
  const [onlyImmune, setOnlyImmune] = useState(false)
  const [visibleCount, setVisibleCount] = useState(BLIND_BATCH)

  const toggleAttackType = (type: PokemonTypeZh) => {
    setAttackTypes((prev) => {
      if (prev.includes(type)) return prev.filter((t) => t !== type)
      if (prev.length >= 4) return [...prev.slice(0, 3), type]
      return [...prev, type]
    })
    setVisibleCount(BLIND_BATCH)
  }

  const toggleSpecial = (key: keyof SpecialMoveCoverageFlags) => {
    setSpecialMoves((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const coverage = useMemo(
    () =>
      analyzeOffensiveCoverage(attackTypes, roster, {
        era: 'gen6+',
        genFilter,
        finalEvoOnly,
        includeNonDefaultForms: false,
        specialMoves,
      }),
    [attackTypes, roster, genFilter, finalEvoOnly, specialMoves],
  )

  const filteredBlindSpots = useMemo(
    () => (onlyImmune ? coverage.immuneSpots : coverage.blindSpots),
    [onlyImmune, coverage.immuneSpots, coverage.blindSpots],
  )

  const displayedBlind = filteredBlindSpots.slice(0, visibleCount)
  const remainingBlind = filteredBlindSpots.length - displayedBlind.length

  const total = coverage.poolCount || 1
  const sePct = (coverage.superEffectiveCount / total) * 100
  const nuPct = (coverage.neutralCount / total) * 100
  const rePct = (coverage.resistedCount / total) * 100
  const imPct = (coverage.immuneCount / total) * 100

  const topSuggestion = coverage.suggestedAdditions[0] ?? null
  const movesLink = useMemo(() => {
    const firstSuggested = topSuggestion?.type
    const query = new URLSearchParams()
    query.set('tab', 'combo')
    if (firstSuggested) query.set('type', firstSuggested)
    return `/moves?${query.toString()}`
  }, [topSuggestion])

  // P03 门控：安卓手机端紧凑布局，重要计算结论与 6×3 属性矩阵/热力表首屏可见，零改动桌面/Web 分支
  if (isAndroid) {
    return (
      <div className="flex flex-col gap-2.5">
        {/* 1. 紧凑 1~4 攻击属性选槽 + 6×3 属性矩阵 + 横向预设与特例 */}
        <section className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3">
          {/* 已选 4 槽位 + 清空 */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto android-no-scrollbar">
              {[0, 1, 2, 3].map((slotIdx) => {
                const t = attackTypes[slotIdx]
                if (!t) {
                  return (
                    <span
                      key={slotIdx}
                      className="inline-flex h-6.5 w-12 shrink-0 items-center justify-center rounded-full border border-dashed border-[var(--dex-border)] text-[10.5px] whitespace-nowrap text-[var(--dex-text-muted)]"
                    >
                      槽{slotIdx + 1}
                    </span>
                  )
                }
                return (
                  <button
                    key={slotIdx}
                    type="button"
                    onClick={() => toggleAttackType(t)}
                    title="点击移除此属性"
                    className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-full pr-0.5"
                  >
                    <TypeBadge type={t} size="sm" />
                    <X className="size-3 text-[var(--dex-text-muted)]" />
                  </button>
                )
              })}
            </div>
            {attackTypes.length > 0 && (
              <button
                type="button"
                onClick={() => setAttackTypes([])}
                className="inline-flex h-6.5 shrink-0 cursor-pointer items-center gap-0.5 rounded-full border border-[var(--dex-border)] px-2 text-[11px] font-medium whitespace-nowrap text-[var(--dex-text-muted)]"
              >
                <X className="size-3" />
                清空
              </button>
            )}
          </div>

          {/* 快捷预设横向条 */}
          <div className="android-no-scrollbar flex items-center gap-1.5 overflow-x-auto">
            {COVERAGE_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setAttackTypes([...preset.types])
                  setVisibleCount(BLIND_BATCH)
                }}
                className="shrink-0 cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap text-[var(--dex-text)]"
              >
                {preset.label}
              </button>
            ))}
          </div>

          {/* 18 属性 6×3 紧凑键盘矩阵 */}
          <div className="grid grid-cols-6 gap-1.5">
            {ALL_TYPES.map((type) => {
              const style = getTypeStyle(type)
              const selected = attackTypes.includes(type)
              return (
                <button
                  key={type}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggleAttackType(type)}
                  className={`relative inline-flex h-7.5 cursor-pointer items-center justify-center gap-0.5 rounded-lg border px-1 text-[11px] whitespace-nowrap transition-colors ${
                    selected
                      ? 'font-bold'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75 font-medium text-[var(--dex-text)]'
                  }`}
                  style={
                    selected
                      ? {
                          backgroundColor: style.hex,
                          color: '#ffffff',
                          borderColor: style.hex,
                          boxShadow: `0 0 0 1.5px var(--dex-panel-bg), 0 0 0 3px ${style.hex}`,
                        }
                      : undefined
                  }
                >
                  <TypeIcon
                    type={type}
                    className="size-3 shrink-0"
                    color={selected ? '#ffffff' : isDark ? style.textDark : style.hex}
                  />
                  <span>{type}</span>
                  {selected && (
                    <span
                      aria-hidden="true"
                      className="absolute -top-1 -right-1 flex size-3.5 items-center justify-center rounded-full bg-[var(--dex-panel-bg)] shadow-xs"
                    >
                      <Check
                        className="size-2.5 stroke-[3]"
                        style={{ color: isDark ? style.textDark : style.hex }}
                      />
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          {/* 破防特例 + 范围筛选单行横向条 */}
          <div className="android-no-scrollbar flex items-center gap-1.5 overflow-x-auto border-t border-[var(--dex-border)]/70 pt-2">
            {SPECIAL_RULES.map((rule) => {
              const active = Boolean(specialMoves[rule.key])
              return (
                <button
                  key={rule.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleSpecial(rule.key)}
                  className={`inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? 'border-cyan-500/80 bg-cyan-500/15 text-cyan-950 dark:border-cyan-400/60 dark:bg-cyan-500/25 dark:text-cyan-100'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                  }`}
                >
                  {rule.label}
                </button>
              )
            })}

            <select
              aria-label="打击面目标图鉴范围"
              value={genFilter === null ? 'all' : String(genFilter)}
              onChange={(e) => {
                setGenFilter(e.target.value === 'all' ? null : Number(e.target.value))
                setVisibleCount(BLIND_BATCH)
              }}
              className="h-7 shrink-0 cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 text-[11px] font-semibold text-[var(--dex-text)] outline-none"
            >
              <option value="all">全图鉴</option>
              {[9, 8, 7, 6, 5, 4, 3, 2, 1].map((g) => (
                <option key={g} value={String(g)}>
                  Gen {g}
                </option>
              ))}
            </select>

            <button
              type="button"
              aria-pressed={finalEvoOnly}
              onClick={() => {
                setFinalEvoOnly((p) => !p)
                setVisibleCount(BLIND_BATCH)
              }}
              className={`h-7 shrink-0 cursor-pointer rounded-full border px-2.5 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                finalEvoOnly
                  ? 'border-sky-500/80 bg-sky-500/15 text-sky-900 dark:border-sky-400/60 dark:bg-sky-500/25 dark:text-sky-100'
                  : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
              }`}
            >
              仅终阶
            </button>
          </div>
        </section>

        {/* 2. 打击面覆盖体检报告（核心结论紧凑卡 + 6×3 单属性热力表） */}
        <section className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-[var(--dex-text)]">
              <Target className="size-4 text-sky-500" />
              覆盖体检报告
            </h3>
            <span className="lg-num shrink-0 text-[11px] font-semibold whitespace-nowrap text-[var(--dex-text-muted)]">
              池 {coverage.poolCount} 只
            </span>
          </div>

          {/* 比例条 */}
          <div
            role="img"
            aria-label={`绝佳 ${sePct.toFixed(1)}%，等倍 ${nuPct.toFixed(1)}%，抵抗 ${rePct.toFixed(1)}%，免疫 ${imPct.toFixed(1)}%`}
            className="flex h-3 w-full overflow-hidden rounded-full bg-black/8 dark:bg-white/10"
          >
            {sePct > 0 && <div className="h-full bg-emerald-500" style={{ width: `${sePct}%` }} />}
            {nuPct > 0 && <div className="h-full bg-sky-400/80" style={{ width: `${nuPct}%` }} />}
            {rePct > 0 && <div className="h-full bg-orange-400" style={{ width: `${rePct}%` }} />}
            {imPct > 0 && (
              <div className="h-full bg-slate-700 dark:bg-slate-400" style={{ width: `${imPct}%` }} />
            )}
          </div>

          {/* 4 列单行核心指标 */}
          <div className="grid grid-cols-4 gap-1.5">
            {[
              { label: '绝佳', dot: 'bg-emerald-500', count: coverage.superEffectiveCount, pct: sePct },
              { label: '等倍', dot: 'bg-sky-400', count: coverage.neutralCount, pct: nuPct },
              { label: '抵抗', dot: 'bg-orange-400', count: coverage.resistedCount, pct: rePct },
              { label: '免疫', dot: 'bg-slate-700 dark:bg-slate-400', count: coverage.immuneCount, pct: imPct },
            ].map((item) => (
              <div
                key={item.label}
                className="flex flex-col items-center rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/65 px-1.5 py-1.5 text-center"
              >
                <div className="flex items-center gap-1 text-[10px] font-medium whitespace-nowrap text-[var(--dex-text-muted)]">
                  <span className={`size-1.5 rounded-full ${item.dot}`} />
                  {item.label}
                </div>
                <div className="lg-num text-sm font-extrabold leading-tight text-[var(--dex-text)]">
                  {item.pct.toFixed(0)}%
                </div>
                <span className="lg-num text-[10px] text-[var(--dex-text-muted)]">{item.count}只</span>
              </div>
            ))}
          </div>

          {/* 最佳补盲建议 + 一键补属性 + 招式反查 */}
          <div className="flex flex-col gap-2 rounded-xl border border-amber-300/75 bg-amber-50/80 p-2.5 dark:border-amber-500/35 dark:bg-amber-950/25">
            <div className="flex items-start gap-1.5">
              <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
              <p className="text-[11.5px] font-bold leading-snug text-amber-950 dark:text-amber-100">
                {topSuggestion
                  ? topSuggestion.reason
                  : attackTypes.length === 0
                    ? '点选至少 1 个招式属性，自动推算最佳补盲属性'
                    : '当前组合覆盖极佳，几乎无明显盲点！'}
              </p>
            </div>
            <div className="android-no-scrollbar flex items-center gap-1.5 overflow-x-auto">
              {coverage.suggestedAdditions.length > 0 &&
                attackTypes.length < 4 &&
                coverage.suggestedAdditions.map((sug) => (
                  <button
                    key={sug.type}
                    type="button"
                    onClick={() => toggleAttackType(sug.type)}
                    className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-amber-400/70 bg-white/85 px-2.5 text-[11px] font-semibold whitespace-nowrap text-amber-950 dark:border-amber-400/40 dark:bg-amber-900/40 dark:text-amber-100"
                  >
                    <Plus className="size-3" />
                    补{sug.type}
                    <span className="lg-num opacity-75">+{sug.gainedSuperEffective}</span>
                  </button>
                ))}
              <Link
                to={movesLink}
                className="ml-auto inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-amber-600 px-2.5 text-[11px] font-bold whitespace-nowrap text-white dark:bg-amber-500 dark:text-neutral-950"
              >
                <Sparkles className="size-3" />
                反查招式
                <ArrowRight className="size-3" />
              </Link>
            </div>
          </div>

          {/* 18 属性打击面热力表（6×3 整齐网格） */}
          <div className="grid grid-cols-6 gap-1">
            {ERA_ACTIVE_TYPES['gen6+'].map((defType) => {
              const mult = coverage.singleTypeMultipliers[defType] ?? 1
              const eff = getEffectivenessStyle(mult)
              return (
                <span
                  key={defType}
                  title={`对纯「${defType}」最佳倍率：${mult}×`}
                  className={`lg-num inline-flex flex-col items-center justify-center rounded-lg px-1 py-1 text-[10px] font-semibold leading-tight whitespace-nowrap ${eff.className}`}
                >
                  <span>{defType}</span>
                  <span>{eff.label}</span>
                </span>
              )
            })}
          </div>
        </section>

        {/* 3. 盲点宝可梦名单 */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 py-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <h3 className="truncate text-xs font-bold text-[var(--dex-text)]">盲点名单</h3>
              <span className="lg-num shrink-0 rounded-full bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--dex-text-muted)]">
                {filteredBlindSpots.length}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setOnlyImmune(false)
                  setVisibleCount(BLIND_BATCH)
                }}
                className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  !onlyImmune
                    ? 'border-sky-500/80 bg-sky-500/15 text-sky-900 dark:border-sky-400/60 dark:bg-sky-500/25 dark:text-sky-100'
                    : 'border-[var(--dex-border)] text-[var(--dex-text-muted)]'
                }`}
              >
                全部 ({coverage.blindSpots.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setOnlyImmune(true)
                  setVisibleCount(BLIND_BATCH)
                }}
                className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  onlyImmune
                    ? 'border-slate-600 bg-slate-800 text-white dark:border-slate-400 dark:bg-slate-200 dark:text-slate-900'
                    : 'border-[var(--dex-border)] text-[var(--dex-text-muted)]'
                }`}
              >
                仅免疫 ({coverage.immuneSpots.length})
              </button>
            </div>
          </div>

          {filteredBlindSpots.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-5 text-center text-xs text-[var(--dex-text-muted)]">
              {onlyImmune
                ? '当前组合没有被任何宝可梦属性完全免疫。'
                : '恭喜！当前招式属性组合在检测池中实现零盲点全覆盖。'}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2">
                {displayedBlind.map((spot) => {
                  const eff = getEffectivenessStyle(spot.bestMultiplier)
                  const padded = String(spot.id).padStart(4, '0')
                  const formKey = extractFormKeyFromSpot(spot.key)
                  const detailTo = formKey
                    ? `/pokemon/${padded}?form=${encodeURIComponent(formKey)}`
                    : `/pokemon/${padded}`
                  return (
                    <Link
                      key={spot.key}
                      to={detailTo}
                      state={{ backTo, backLabel: '返回对战工坊' }}
                      className="flex flex-col items-center gap-1 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-2 text-center"
                    >
                      <div className="flex size-11 items-center justify-center rounded-xl bg-[var(--dex-panel-subtle)]/65 p-1">
                        <MediaImage
                          id={spot.mediaId}
                          fallbackId={spot.id}
                          alt={spot.nameZh}
                          className="size-full"
                        />
                      </div>
                      <span className="w-full truncate text-[11.5px] font-bold text-[var(--dex-text)]">
                        {spot.nameZh}
                      </span>
                      <span className={`lg-num rounded-full px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${eff.className}`}>
                        最高 {eff.label}
                      </span>
                    </Link>
                  )
                })}
              </div>

              {remainingBlind > 0 && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => prev + BLIND_BATCH)}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-4 text-xs font-semibold whitespace-nowrap text-[var(--dex-text)]"
                  >
                    <ChevronDown className="size-3.5" />
                    加载更多（剩余 {remainingBlind} 只）
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {/* 1–4 攻击属性选择器 + 预设 + 官方破防特例 */}
      <section className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/92 p-4 backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-[var(--dex-text)]">
              <Target className="size-4 text-sky-500" />
              选择 1～4 个招式属性
            </h2>
            {/* 4 个直观槽位 */}
            <div className="flex flex-wrap items-center gap-1.5">
              {[0, 1, 2, 3].map((slotIdx) => {
                const t = attackTypes[slotIdx]
                if (!t) {
                  return (
                    <span
                      key={slotIdx}
                      className="inline-flex h-7 w-14 items-center justify-center rounded-full border border-dashed border-[var(--dex-border)] text-[11px] text-[var(--dex-text-muted)]"
                    >
                      槽 {slotIdx + 1}
                    </span>
                  )
                }
                return (
                  <button
                    key={slotIdx}
                    type="button"
                    onClick={() => toggleAttackType(t)}
                    title="点击移除此属性"
                    className="group inline-flex cursor-pointer items-center gap-0.5 rounded-full pr-1 hover:opacity-85"
                  >
                    <TypeBadge type={t} size="sm" />
                    <X className="size-3 text-[var(--dex-text-muted)] group-hover:text-[var(--dex-text)]" />
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {COVERAGE_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                title={preset.note}
                onClick={() => {
                  setAttackTypes([...preset.types])
                  setVisibleCount(BLIND_BATCH)
                }}
                className="cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 px-2.5 py-1 text-[11px] font-semibold text-[var(--dex-text)] transition-colors hover:border-sky-400/70"
              >
                {preset.label}
              </button>
            ))}
            {attackTypes.length > 0 && (
              <button
                type="button"
                onClick={() => setAttackTypes([])}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
              >
                <X className="size-3" />
                清空
              </button>
            )}
          </div>
        </div>

        {/* 18 属性按钮 */}
        <div className="flex flex-wrap gap-2">
          {ALL_TYPES.map((type) => {
            const style = getTypeStyle(type)
            const selected = attackTypes.includes(type)
            return (
              <button
                key={type}
                type="button"
                aria-pressed={selected}
                onClick={() => toggleAttackType(type)}
                className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs transition-all ${
                  selected
                    ? 'font-bold'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/65 font-medium text-[var(--dex-text)] hover:border-[var(--dex-text-muted)]/45 hover:bg-[var(--dex-panel-bg)]'
                }`}
                style={
                  selected
                    ? {
                        backgroundColor: style.hex,
                        color: '#ffffff',
                        borderColor: style.hex,
                        boxShadow: `0 0 0 2px var(--dex-panel-bg), 0 0 0 4px ${style.hex}, 0 4px 12px ${style.softGlow}`,
                      }
                    : undefined
                }
              >
                <TypeIcon
                  type={type}
                  className="size-3.5 shrink-0"
                  color={selected ? '#ffffff' : isDark ? style.textDark : style.hex}
                />
                {type}
                {selected && (
                  <Check className="size-3.5 shrink-0 stroke-[2.75]" aria-hidden="true" />
                )}
              </button>
            )
          })}
        </div>

        {/* 3 枚官方破防特例 + 范围筛选 */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--dex-border)]/75 pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--dex-text-muted)]">
              <Snowflake className="size-3.5" />
              破防特例：
            </span>
            {SPECIAL_RULES.map((rule) => {
              const active = Boolean(specialMoves[rule.key])
              return (
                <button
                  key={rule.key}
                  type="button"
                  title={rule.hint}
                  aria-pressed={active}
                  onClick={() => toggleSpecial(rule.key)}
                  className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                    active
                      ? 'border-cyan-500/80 bg-cyan-500/15 text-cyan-950 dark:border-cyan-400/60 dark:bg-cyan-500/25 dark:text-cyan-100'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                  }`}
                >
                  {rule.label}
                </button>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="打击面目标图鉴范围"
              value={genFilter === null ? 'all' : String(genFilter)}
              onChange={(e) => {
                setGenFilter(e.target.value === 'all' ? null : Number(e.target.value))
                setVisibleCount(BLIND_BATCH)
              }}
              className="h-8 cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 text-xs font-semibold text-[var(--dex-text)] outline-none"
            >
              <option value="all">全图鉴范围</option>
              {[9, 8, 7, 6, 5, 4, 3, 2, 1].map((g) => (
                <option key={g} value={String(g)}>
                  第 {g} 世代过签池
                </option>
              ))}
            </select>

            <button
              type="button"
              aria-pressed={finalEvoOnly}
              onClick={() => {
                setFinalEvoOnly((p) => !p)
                setVisibleCount(BLIND_BATCH)
              }}
              className={`h-8 cursor-pointer rounded-full border px-3 text-xs font-semibold transition-colors ${
                finalEvoOnly
                  ? 'border-sky-500/80 bg-sky-500/15 text-sky-900 dark:border-sky-400/60 dark:bg-sky-500/25 dark:text-sky-100'
                  : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
              }`}
            >
              仅最终进化
            </button>
          </div>
        </div>
      </section>

      {/* 覆盖率可视化条 + 最佳补盲建议 */}
      <section className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/92 p-4 backdrop-blur-md">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[var(--dex-text)]">打击面覆盖体检报告</h3>
            <p className="mt-0.5 text-xs text-[var(--dex-text-muted)]">{coverage.summaryText}</p>
          </div>
          <span className="lg-num text-xs font-semibold text-[var(--dex-text-muted)]">
            检测池 {coverage.poolCount} 只
          </span>
        </div>

        {/* 比例条 */}
        <div
          role="img"
          aria-label={`绝佳 ${sePct.toFixed(1)}%，等倍 ${nuPct.toFixed(1)}%，抵抗 ${rePct.toFixed(1)}%，免疫 ${imPct.toFixed(1)}%`}
          className="flex h-4 w-full overflow-hidden rounded-full bg-black/8 dark:bg-white/10"
        >
          {sePct > 0 && (
            <div
              className="h-full bg-emerald-500 transition-[width] duration-300"
              style={{ width: `${sePct}%` }}
            />
          )}
          {nuPct > 0 && (
            <div
              className="h-full bg-sky-400/80 transition-[width] duration-300"
              style={{ width: `${nuPct}%` }}
            />
          )}
          {rePct > 0 && (
            <div
              className="h-full bg-orange-400 transition-[width] duration-300"
              style={{ width: `${rePct}%` }}
            />
          )}
          {imPct > 0 && (
            <div
              className="h-full bg-slate-700 transition-[width] duration-300 dark:bg-slate-400"
              style={{ width: `${imPct}%` }}
            />
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/50 px-3 py-2">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
              <span className="size-2 rounded-full bg-emerald-500" />
              效果绝佳
            </div>
            <div className="lg-num mt-0.5 text-base font-extrabold text-[var(--dex-text)]">
              {coverage.superEffectiveCount}
              <span className="ml-1 text-xs font-medium text-[var(--dex-text-muted)]">
                ({sePct.toFixed(1)}%)
              </span>
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/50 px-3 py-2">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
              <span className="size-2 rounded-full bg-sky-400" />
              等倍命中
            </div>
            <div className="lg-num mt-0.5 text-base font-extrabold text-[var(--dex-text)]">
              {coverage.neutralCount}
              <span className="ml-1 text-xs font-medium text-[var(--dex-text-muted)]">
                ({nuPct.toFixed(1)}%)
              </span>
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/50 px-3 py-2">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
              <span className="size-2 rounded-full bg-orange-400" />
              被抵抗
            </div>
            <div className="lg-num mt-0.5 text-base font-extrabold text-[var(--dex-text)]">
              {coverage.resistedCount}
              <span className="ml-1 text-xs font-medium text-[var(--dex-text-muted)]">
                ({rePct.toFixed(1)}%)
              </span>
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/50 px-3 py-2">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
              <span className="size-2 rounded-full bg-slate-700 dark:bg-slate-400" />
              完全免疫
            </div>
            <div className="lg-num mt-0.5 text-base font-extrabold text-[var(--dex-text)]">
              {coverage.immuneCount}
              <span className="ml-1 text-xs font-medium text-[var(--dex-text-muted)]">
                ({imPct.toFixed(1)}%)
              </span>
            </div>
          </div>
        </div>

        {/* 最佳补盲属性一句话建议 + 去招式工坊反查 */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/75 bg-amber-50/80 px-3.5 py-2.5 dark:border-amber-500/35 dark:bg-amber-950/25">
          <div className="flex min-w-0 flex-1 items-start gap-2">
            <Lightbulb className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-bold text-amber-950 dark:text-amber-100">
                {topSuggestion
                  ? `最佳补盲建议：${topSuggestion.reason}`
                  : attackTypes.length === 0
                    ? '点选至少 1 个招式属性后，系统会自动计算最缺的补盲属性'
                    : '当前组合对单/双属性目标已非常全面，无需额外补盲！'}
              </p>
              {coverage.suggestedAdditions.length > 0 && attackTypes.length < 4 && (
                <div className="flex flex-wrap gap-1.5">
                  {coverage.suggestedAdditions.map((sug) => (
                    <button
                      key={sug.type}
                      type="button"
                      onClick={() => toggleAttackType(sug.type)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-amber-400/70 bg-white/80 px-2.5 py-0.5 text-[11px] font-semibold text-amber-950 transition-colors hover:bg-amber-100 dark:border-amber-400/40 dark:bg-amber-900/40 dark:text-amber-100"
                    >
                      <Plus className="size-3" />
                      补「{sug.type}」
                      <span className="lg-num opacity-75">+{sug.gainedSuperEffective}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <Link
            to={movesLink}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-amber-600/70 bg-amber-600 px-3.5 text-xs font-bold text-white transition-colors hover:bg-amber-700 dark:border-amber-400/70 dark:bg-amber-500 dark:text-neutral-950 dark:hover:bg-amber-400"
          >
            <Sparkles className="size-3.5" />
            去招式工坊反查
            <ArrowRight className="size-3.5" />
          </Link>
        </div>

        {/* 18 属性单属性打击速览 */}
        <div className="flex flex-wrap gap-1.5">
          {ERA_ACTIVE_TYPES['gen6+'].map((defType) => {
            const mult = coverage.singleTypeMultipliers[defType] ?? 1
            const eff = getEffectivenessStyle(mult)
            return (
              <span
                key={defType}
                title={`对纯「${defType}」最佳倍率：${mult}×`}
                className={`lg-num inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${eff.className}`}
              >
                <span>打{defType}</span>
                <span>{eff.label}</span>
              </span>
            )
          })}
        </div>
      </section>

      {/* 盲点宝可梦轻卡片列表 */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-4 py-3">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-[var(--dex-text)]">盲点宝可梦名单</h3>
            <span className="lg-num rounded-full bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--dex-text-muted)]">
              {filteredBlindSpots.length} 只
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setOnlyImmune(false)
                setVisibleCount(BLIND_BATCH)
              }}
              className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                !onlyImmune
                  ? 'border-sky-500/80 bg-sky-500/15 text-sky-900 dark:border-sky-400/60 dark:bg-sky-500/25 dark:text-sky-100'
                  : 'border-[var(--dex-border)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
              }`}
            >
              全部盲点 ({coverage.blindSpots.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setOnlyImmune(true)
                setVisibleCount(BLIND_BATCH)
              }}
              className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                onlyImmune
                  ? 'border-slate-600 bg-slate-800 text-white dark:border-slate-400 dark:bg-slate-200 dark:text-slate-900'
                  : 'border-[var(--dex-border)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
              }`}
            >
              仅免疫 ({coverage.immuneSpots.length})
            </button>
          </div>
        </div>

        {filteredBlindSpots.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/60 p-8 text-center text-sm text-[var(--dex-text-muted)]">
            {onlyImmune ? '当前组合没有被任何宝可梦属性完全免疫。' : '恭喜！当前招式属性组合在检测池中实现零盲点全覆盖。'}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {displayedBlind.map((spot) => {
                const eff = getEffectivenessStyle(spot.bestMultiplier)
                const padded = String(spot.id).padStart(4, '0')
                const formKey = extractFormKeyFromSpot(spot.key)
                const detailTo = formKey
                  ? `/pokemon/${padded}?form=${encodeURIComponent(formKey)}`
                  : `/pokemon/${padded}`
                return (
                  <Link
                    key={spot.key}
                    to={detailTo}
                    state={{ backTo, backLabel: '返回对战工坊' }}
                    className="group flex flex-col items-center gap-1.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-2.5 text-center transition-colors hover:border-sky-400/70"
                  >
                    <div className="relative flex size-14 items-center justify-center rounded-xl bg-[var(--dex-panel-subtle)]/65 p-1 transition-transform group-hover:scale-105">
                      <MediaImage
                        id={spot.mediaId}
                        fallbackId={spot.id}
                        alt={spot.nameZh}
                        className="size-full"
                      />
                    </div>
                    <span className="w-full truncate text-xs font-bold text-[var(--dex-text)]">
                      {spot.nameZh}
                    </span>
                    <div className="flex flex-wrap justify-center gap-1">
                      {spot.types.map((t) => (
                        <TypeBadge key={t} type={t} size="sm" />
                      ))}
                    </div>
                    <span className={`lg-num rounded-full px-2 py-0.5 text-[10px] font-bold ${eff.className}`}>
                      最高 {eff.label}
                    </span>
                  </Link>
                )
              })}
            </div>

            {remainingBlind > 0 && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + BLIND_BATCH)}
                  className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-5 text-xs font-semibold text-[var(--dex-text)] transition-colors hover:border-sky-400/60 hover:bg-[var(--dex-panel-subtle)]"
                >
                  <ChevronDown className="size-4" />
                  加载更多盲点（剩余 {remainingBlind} 只）
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  )
}
