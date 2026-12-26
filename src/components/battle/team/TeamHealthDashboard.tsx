import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Crown,
  Gauge,
  RefreshCw,
  Shield,
  Sparkles,
  Swords,
  Wrench,
  X,
  Zap,
} from 'lucide-react'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { GlassButton, GlassCard, GlassCounter } from '@/components/liquid-glass'
import { getEffectivenessStyle, getTypeStyle } from '@/lib/typeColors'
import type { BattleRosterEntry } from '@/types/battle'
import type { PokemonTypeZh } from '@/types/pokemon'
import type {
  DefenseLampLevel,
  TeamFixProposal,
  TeamGrade,
  TeamHealthReport,
} from '@/types/team'

export interface TeamHealthDashboardProps {
  health: TeamHealthReport
  rosterMap: ReadonlyMap<string, BattleRosterEntry>
  fixProposals: TeamFixProposal[]
  onRequestFix: () => void
  onApplyFix: (proposal: TeamFixProposal) => void
  onDismissFix: () => void
  onFindResistForType: (type: PokemonTypeZh) => void
  onTestBoss: () => void
}

const GRADE_STYLE: Record<TeamGrade, { badge: string; text: string }> = {
  S: {
    badge: 'bg-amber-500/20 text-amber-800 ring-amber-500/45 dark:bg-amber-400/20 dark:text-amber-200',
    text: 'text-amber-600 dark:text-amber-300',
  },
  A: {
    badge: 'bg-emerald-500/18 text-emerald-800 ring-emerald-500/40 dark:bg-emerald-400/18 dark:text-emerald-200',
    text: 'text-emerald-600 dark:text-emerald-300',
  },
  B: {
    badge: 'bg-sky-500/18 text-sky-800 ring-sky-500/40 dark:bg-sky-400/18 dark:text-sky-200',
    text: 'text-sky-600 dark:text-sky-300',
  },
  C: {
    badge: 'bg-rose-500/18 text-rose-800 ring-rose-500/40 dark:bg-rose-400/18 dark:text-rose-200',
    text: 'text-rose-600 dark:text-rose-300',
  },
}

const LAMP_CLASS: Record<DefenseLampLevel, string> = {
  danger:
    'border-rose-400/65 bg-rose-500/14 text-rose-900 dark:border-rose-500/50 dark:bg-rose-500/20 dark:text-rose-100',
  warn:
    'border-amber-400/60 bg-amber-500/14 text-amber-900 dark:border-amber-500/45 dark:bg-amber-500/18 dark:text-amber-100',
  ironwall:
    'border-emerald-400/60 bg-emerald-500/14 text-emerald-900 dark:border-emerald-500/45 dark:bg-emerald-500/18 dark:text-emerald-100',
  safe:
    'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 text-[var(--dex-text)]',
}

export function TeamHealthDashboard({
  health,
  rosterMap,
  fixProposals,
  onRequestFix,
  onApplyFix,
  onDismissFix,
  onFindResistForType,
  onTestBoss,
}: TeamHealthDashboardProps) {
  const [selectedDefType, setSelectedDefType] = useState<PokemonTypeZh | null>(null)
  const [showBlindSpots, setShowBlindSpots] = useState(false)
  const [proposalIdx, setProposalIdx] = useState(0)

  const activeProposal = fixProposals[proposalIdx % Math.max(1, fixProposals.length)] ?? null
  const gradeMeta = GRADE_STYLE[health.grade]

  const selectedDefSummary = useMemo(
    () =>
      selectedDefType
        ? health.defense.summaries.find((s) => s.type === selectedDefType) ?? null
        : null,
    [selectedDefType, health.defense.summaries],
  )

  if (health.memberCount === 0) return null

  const sePct = Math.round(health.offense.superEffectiveRate * 100)
  const neuPct = Math.max(0, Math.round((health.offense.neutralOrBetterRate - health.offense.superEffectiveRate) * 100))
  const resPct = Math.max(0, 100 - sePct - neuPct)
  const maxSpe = Math.max(120, ...health.balance.speedEntries.map((e) => e.spe))
  const totalRoleCount = Math.max(
    1,
    health.balance.physicalCount + health.balance.specialCount + health.balance.supportOrTankCount,
  )

  return (
    <section aria-label="队伍体检仪" className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* 左侧：唯一 GlassCard 核心综合诊断 */}
      <GlassCard className="flex flex-col gap-3.5 p-5 lg:col-span-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold tracking-wide text-[var(--dex-text-muted)]">
              综合阵容评分
            </p>
            <div className="mt-1 flex items-baseline gap-2">
              <GlassCounter
                value={health.score}
                follow
                className={`text-4xl font-black tracking-tight ${gradeMeta.text}`}
              />
              <span className="text-xs font-medium text-[var(--dex-text-muted)]">/ 100</span>
              <span
                className={`ml-1 inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-black ring-1 ${gradeMeta.badge}`}
              >
                {health.grade} 级
              </span>
            </div>
          </div>

          {health.archetypeLabel && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-violet-500/15 px-2.5 py-1 text-[10.5px] font-bold text-violet-800 dark:text-violet-200">
              <Sparkles className="size-3" />
              {health.archetypeLabel}
            </span>
          )}
        </div>

        <p className="text-xs leading-relaxed font-medium text-[var(--dex-text)]">
          {health.summaryLine}
        </p>

        {/* 四维分数微型条 */}
        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10.5px] text-[var(--dex-text-muted)]">
          {[
            { label: '防线联防', val: health.breakdown.defense, max: 35 },
            { label: '打击覆盖', val: health.breakdown.offense, max: 25 },
            { label: '攻速均衡', val: health.breakdown.balance, max: 20 },
            { label: '体系功能', val: health.breakdown.synergy, max: 20 },
          ].map((dim) => (
            <div key={dim.label} className="flex flex-col gap-0.5">
              <div className="flex justify-between">
                <span>{dim.label}</span>
                <span className="lg-num font-semibold text-[var(--dex-text)]">
                  {dim.val}/{dim.max}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/[0.12]">
                <div
                  className="h-full rounded-full bg-sky-500 transition-all duration-300 dark:bg-sky-400"
                  style={{ width: `${Math.min(100, (dim.val / dim.max) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>

        {/* 最多 3 条大白话红/黄/绿诊断 */}
        {health.diagnostics.length > 0 && (
          <ul className="space-y-2 border-t border-black/[0.08] pt-3 dark:border-white/[0.12]">
            {health.diagnostics.map((d) => (
              <li key={d.id} className="flex items-start gap-2 text-xs">
                {d.severity === 'danger' ? (
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-rose-500" />
                ) : d.severity === 'warn' ? (
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
                ) : (
                  <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-500" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-[var(--dex-text)]">{d.title}</span>
                    {d.focusType && (
                      <button
                        type="button"
                        onClick={() => onFindResistForType(d.focusType!)}
                        className="cursor-pointer rounded-full bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 hover:bg-sky-500/25 dark:text-sky-200"
                      >
                        去补位 →
                      </button>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-[var(--dex-text-muted)]">
                    {d.detail}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}

        {/* 安全预览修复条 */}
        {activeProposal && (
          <div className="rounded-2xl border border-sky-400/50 bg-sky-500/10 p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-sky-900 dark:text-sky-100">
                预览优化（锁核不动）
              </span>
              <button
                type="button"
                onClick={onDismissFix}
                aria-label="关闭修复预览"
                className="cursor-pointer text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
              >
                <X className="size-3.5" />
              </button>
            </div>
            <p className="mt-1 font-medium text-[var(--dex-text)]">{activeProposal.summary}</p>
            <p className="mt-0.5 text-[11px] text-[var(--dex-text-muted)]">
              综合分 {activeProposal.beforeScore} →{' '}
              <strong className="text-emerald-700 dark:text-emerald-300">
                {activeProposal.afterScore}
              </strong>{' '}
              · {activeProposal.improvements[0]}
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onApplyFix(activeProposal)
                  setProposalIdx(0)
                }}
                className="cursor-pointer rounded-full bg-sky-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-neutral-950"
              >
                采纳替换
              </button>
              {fixProposals.length > 1 && (
                <button
                  type="button"
                  onClick={() => setProposalIdx((p) => (p + 1) % fixProposals.length)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 px-2.5 py-1 text-[11px] font-semibold text-[var(--dex-text)]"
                >
                  <RefreshCw className="size-3" />
                  换个方案 ({(proposalIdx % fixProposals.length) + 1}/{fixProposals.length})
                </button>
              )}
            </div>
          </div>
        )}

        {/* 主行动按钮 */}
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
          {health.memberCount >= 3 && (
            <GlassButton size="sm" icon={<Wrench />} onClick={() => { setProposalIdx(0); onRequestFix() }}>
              一键修复短板
            </GlassButton>
          )}
          <GlassButton size="sm" icon={<Crown />} onClick={onTestBoss}>
            带队测 Boss
          </GlassButton>
        </div>
      </GlassCard>

      {/* 右侧：防线红绿灯 + 进攻打击面与攻速均衡 */}
      <div className="flex flex-col gap-4 lg:col-span-8">
        {/* ① 18 属性防线红绿灯 */}
        <div className="rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4 backdrop-blur-md">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Shield className="size-4 text-sky-500" />
              <h3 className="text-sm font-bold text-[var(--dex-text)]">
                {health.defense.summaries.length} 属性防线红绿灯
              </h3>
              {health.defense.era !== 'gen6+' && (
                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-200">
                  {health.defense.era === 'gen1' ? '第 1 代相克' : '第 2–5 代相克 · 无妖精'}
                </span>
              )}
              <span className="text-[11px] text-[var(--dex-text-muted)]">
                点任意属性看谁扛得住
              </span>
            </div>
            <div className="flex items-center gap-2.5 text-[10px] font-medium text-[var(--dex-text-muted)]">
              <span className="inline-flex items-center gap-1">
                <span className="size-2 rounded-full bg-rose-500" />
                共弱红灯
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="size-2 rounded-full bg-amber-500" />
                留意
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="size-2 rounded-full bg-emerald-500" />
                铁壁
              </span>
            </div>
          </div>

          <div
            className={`grid gap-1.5 ${
              health.defense.summaries.length === 15
                ? 'grid-cols-5 sm:grid-cols-5 md:grid-cols-8'
                : 'grid-cols-6 sm:grid-cols-9'
            }`}
          >
            {health.defense.summaries.map((sum) => {
              const isActive = selectedDefType === sum.type
              const typeColor = getTypeStyle(sum.type).hex
              const answerCount = sum.resistCount + sum.immuneCount
              return (
                <button
                  key={sum.type}
                  type="button"
                  onClick={() =>
                    setSelectedDefType((cur) => (cur === sum.type ? null : sum.type))
                  }
                  className={`flex cursor-pointer flex-col items-center gap-0.5 rounded-xl border px-1 py-1.5 transition-all hover:scale-[1.03] ${LAMP_CLASS[sum.level]} ${
                    isActive ? 'ring-2 ring-sky-500' : ''
                  }`}
                >
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-bold">
                    <span
                      className="size-2 rounded-full"
                      style={{ backgroundColor: typeColor }}
                    />
                    {sum.type.slice(0, 2)}
                  </span>
                  <span className="lg-num text-[9.5px] leading-tight opacity-85">
                    弱{sum.weakCount}·抗{answerCount}
                  </span>
                </button>
              )
            })}
          </div>

          {/* 展开某属性的全队 6 只承伤明细 */}
          {selectedDefSummary && (
            <div className="mt-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <TypeBadge type={selectedDefSummary.type} size="sm" />
                  <span className="font-bold text-[var(--dex-text)]">
                    承受「{selectedDefSummary.type}」系攻击：
                    {selectedDefSummary.weakCount} 弱 / {selectedDefSummary.resistCount} 抗 /{' '}
                    {selectedDefSummary.immuneCount} 免
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onFindResistForType(selectedDefSummary.type)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-sky-500/16 px-2.5 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-500/25 dark:text-sky-200"
                >
                  找抗{selectedDefSummary.type}补位
                  <ChevronRight className="size-3" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-6">
                {selectedDefSummary.cells.map((cell) => {
                  const effStyle = getEffectivenessStyle(cell.multiplier)
                  return (
                    <div
                      key={`${cell.entryKey}-${cell.slotIndex}`}
                      className="flex items-center gap-1.5 rounded-xl border border-[var(--dex-border)]/70 bg-[var(--dex-panel-bg)]/85 px-2 py-1"
                    >
                      <MediaImage
                        id={cell.mediaId}
                        fallbackId={cell.dexId}
                        alt={cell.nameZh}
                        className="size-7 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[10px] font-semibold text-[var(--dex-text)]">
                          {cell.nameZh}
                        </p>
                        <span
                          className={`lg-num inline-block rounded px-1 text-[9.5px] font-bold ${effStyle.className}`}
                        >
                          {cell.multiplier}×{cell.itemNote ? ' 气球' : cell.abilityBlocked ? ' 特性' : ''}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        {/* ② 进攻打击面 & 物特 / 速线均衡 */}
        <div className="rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4 backdrop-blur-md">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* 打击面 */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-sm font-bold text-[var(--dex-text)]">
                  <Swords className="size-4 text-rose-500" />
                  全队打击面
                </span>
                <span className="text-[10.5px] text-[var(--dex-text-muted)]">
                  {health.offense.usedMovesData ? '按真实已配招式' : '按全队本系属性'} ·{' '}
                  {health.offense.attackTypes.length} 属性
                </span>
              </div>

              <div className="flex h-3 overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/[0.1]">
                <div
                  className="bg-emerald-500 transition-all duration-300"
                  style={{ width: `${sePct}%` }}
                  title={`效果绝佳 ${sePct}%`}
                />
                <div
                  className="bg-sky-400/75 transition-all duration-300"
                  style={{ width: `${neuPct}%` }}
                  title={`等倍 ${neuPct}%`}
                />
                <div
                  className="bg-rose-400/80 transition-all duration-300"
                  style={{ width: `${resPct}%` }}
                  title={`被抗/免疫 ${resPct}%`}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-3">
                  <span className="lg-num font-semibold text-emerald-700 dark:text-emerald-300">
                    绝佳 {sePct}%
                  </span>
                  <span className="lg-num text-[var(--dex-text-muted)]">等倍 {neuPct}%</span>
                  <span className="lg-num text-rose-600 dark:text-rose-300">
                    盲点 {health.offense.resistedCount + health.offense.immuneCount}
                  </span>
                </div>
                {health.offense.blindSpots.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowBlindSpots((v) => !v)}
                    className="cursor-pointer font-semibold text-sky-600 hover:underline dark:text-sky-300"
                  >
                    {showBlindSpots ? '收起盲点' : '查看盲点名单 →'}
                  </button>
                )}
              </div>

              {health.offense.missingSuperEffectiveTypes.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 pt-0.5 text-[10.5px] text-[var(--dex-text-muted)]">
                  <span>未克制属性：</span>
                  {health.offense.missingSuperEffectiveTypes.slice(0, 6).map((t) => (
                    <TypeBadge key={t} type={t} size="sm" />
                  ))}
                </div>
              )}
              {health.offense.specialMoveNotes.length > 0 && (
                <p className="text-[10.5px] text-amber-700 dark:text-amber-300">
                  已计入特殊招式：{health.offense.specialMoveNotes.join(' · ')}
                </p>
              )}
            </div>

            {/* 物特 / 角色 & 速线 */}
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-sm font-bold text-[var(--dex-text)]">
                  <Gauge className="size-4 text-indigo-500" />
                  攻盾比例与速度线
                </span>
                <span className="lg-num text-[10.5px] text-[var(--dex-text-muted)]">
                  均族 {health.balance.avgTotalStats}
                </span>
              </div>

              {/* 物 / 特 / 盾条 */}
              <div className="flex flex-col gap-1">
                <div className="flex h-2.5 overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.1]">
                  <div
                    className="bg-orange-500 transition-all"
                    style={{ width: `${(health.balance.physicalCount / totalRoleCount) * 100}%` }}
                  />
                  <div
                    className="bg-indigo-500 transition-all"
                    style={{ width: `${(health.balance.specialCount / totalRoleCount) * 100}%` }}
                  />
                  <div
                    className="bg-teal-500 transition-all"
                    style={{ width: `${(health.balance.supportOrTankCount / totalRoleCount) * 100}%` }}
                  />
                </div>
                <div className="flex items-center gap-3 text-[10.5px] font-medium text-[var(--dex-text-muted)]">
                  <span className="text-orange-700 dark:text-orange-300">
                    物攻 {health.balance.physicalCount}
                  </span>
                  <span className="text-indigo-700 dark:text-indigo-300">
                    特攻 {health.balance.specialCount}
                  </span>
                  <span className="text-teal-700 dark:text-teal-300">
                    盾/辅 {health.balance.supportOrTankCount}
                  </span>
                </div>
              </div>

              {/* 速线小头像标尺 */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {health.balance.speedEntries.map((sp) => (
                  <div
                    key={`${sp.entryKey}-${sp.slotIndex}`}
                    title={`${sp.nameZh} 速度种族 ${sp.spe}`}
                    className="flex shrink-0 flex-col items-center gap-0.5 rounded-xl bg-[var(--dex-panel-subtle)]/75 px-1.5 py-1"
                  >
                    <span className="lg-num text-[9.5px] font-bold text-[var(--dex-text)]">
                      {sp.spe}
                    </span>
                    <div className="relative h-1 w-7 overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/[0.12]">
                      <div
                        className={`h-full rounded-full ${
                          sp.tier === 'ultra' || sp.tier === 'fast'
                            ? 'bg-emerald-500'
                            : sp.tier === 'mid'
                              ? 'bg-amber-500'
                              : 'bg-violet-500'
                        }`}
                        style={{ width: `${Math.min(100, (sp.spe / maxSpe) * 100)}%` }}
                      />
                    </div>
                    <span className="max-w-[44px] truncate text-[9px] text-[var(--dex-text-muted)]">
                      {sp.nameZh}
                    </span>
                  </div>
                ))}
              </div>

              {/* 战术协同与功能招徽章 */}
              <div className="flex flex-wrap gap-1">
                {health.synergies.slice(0, 3).map((syn) => (
                  <span
                    key={syn.id}
                    title={syn.detail}
                    className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      syn.isWarning
                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-200'
                        : 'bg-violet-500/12 text-violet-800 dark:text-violet-200'
                    }`}
                  >
                    <Zap className="size-2.5" />
                    {syn.label}
                  </span>
                ))}
                {health.balance.hasPriorityMove && (
                  <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-200">
                    含先制招
                  </span>
                )}
                {health.balance.hasPivotMove && (
                  <span className="rounded-full bg-sky-500/12 px-2 py-0.5 text-[10px] font-semibold text-sky-800 dark:text-sky-200">
                    含中转招
                  </span>
                )}
                {health.balance.hasHazardRemoval && (
                  <span className="rounded-full bg-amber-500/12 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-200">
                    含清钉
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 就地展开盲点宝可梦名单（无 4 属性截断失真） */}
          {showBlindSpots && health.offense.blindSpots.length > 0 && (
            <div className="mt-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 p-3">
              <p className="mb-2 text-[11px] font-bold text-[var(--dex-text)]">
                全队高种族盲点宝可梦（当前攻击属性均难以绝佳打击）
              </p>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 md:grid-cols-6">
                {health.offense.blindSpots.slice(0, 12).map((spot) => {
                  const e = rosterMap.get(spot.key)
                  return (
                    <div
                      key={spot.key}
                      className="flex items-center gap-1.5 rounded-xl border border-[var(--dex-border)]/70 bg-[var(--dex-panel-bg)]/90 px-2 py-1"
                    >
                      <MediaImage
                        id={spot.mediaId}
                        fallbackId={spot.id}
                        alt={spot.nameZh}
                        className="size-7 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[10px] font-semibold text-[var(--dex-text)]">
                          {spot.nameZh}
                        </p>
                        <p className="lg-num text-[9px] text-[var(--dex-text-muted)]">
                          最高 {spot.bestMultiplier}×{e ? ` · ${e.baseStats.total}` : ''}
                        </p>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
