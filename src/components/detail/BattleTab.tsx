import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Backpack, Crosshair, Shield, SlidersHorizontal, Swords, Trophy } from 'lucide-react'
import { GlassButton, GlassCounter, GlassTabs } from '@/components/liquid-glass'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { RangeSlider } from '@/components/liquid-glass-safe-controls'
import { TypeBadge } from '@/components/TypeBadge'
import { ALL_TYPES, getEffectivenessStyle } from '@/lib/typeColors'
import type { PokemonDetail, PokemonFormProfile } from '@/types/pokemon'

interface BattleTabProps {
  detail: PokemonDetail
  activeForm: PokemonFormProfile
}

type NatureMode = '0.9' | '1.0' | '1.1'

const STAT_META = [
  { key: 'hp', label: 'HP', color: '#22c55e' },
  { key: 'atk', label: '攻击', color: '#f97316' },
  { key: 'def', label: '防御', color: '#eab308' },
  { key: 'spa', label: '特攻', color: '#3b82f6' },
  { key: 'spd', label: '特防', color: '#8b5cf6' },
  { key: 'spe', label: '速度', color: '#ec4899' },
] as const

function calcHp(base: number, iv: number, ev: number, level: number): number {
  if (base <= 1) return 1
  return Math.floor(((2 * base + iv + Math.floor(ev / 4)) * level) / 100) + level + 10
}

function calcOtherStat(
  base: number,
  iv: number,
  ev: number,
  level: number,
  nature: number,
): number {
  const raw = Math.floor(((2 * base + iv + Math.floor(ev / 4)) * level) / 100) + 5
  return Math.floor(raw * nature)
}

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

  const [level, setLevel] = useState(50)
  const [iv, setIv] = useState(31)
  const [ev, setEv] = useState(0)
  const [nature, setNature] = useState<NatureMode>('1.0')

  const activeStats = statsSets[Number(statSetIdx)] ?? statsSets[0]
  const activeEff = effSets[Number(effSetIdx)] ?? effSets[0]
  const natureMultiplier = Number(nature)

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
    <div className="flex flex-col gap-6">
      {/* 种族值与多形态切换 */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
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
            </p>
          </div>

          {statsSets.length > 1 && (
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
          )}
        </div>

        <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 p-4">
          {STAT_META.map((meta) => {
            const baseVal = activeStats[meta.key] ?? 0
            const barPercent = Math.min(100, Math.round((baseVal / 255) * 100))
            const computed =
              meta.key === 'hp'
                ? calcHp(baseVal, iv, ev, level)
                : calcOtherStat(baseVal, iv, ev, level, natureMultiplier)

            return (
              <div
                key={meta.key}
                className="grid grid-cols-[3.25rem_2.75rem_minmax(0,1fr)_4.5rem] items-center gap-2.5 sm:grid-cols-[4rem_3rem_minmax(0,1fr)_6.5rem]"
              >
                <span className="text-xs font-semibold text-[var(--dex-text)]">{meta.label}</span>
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
                  <strong className="text-[var(--dex-text)]">{computed}</strong>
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

      {/* 动态能力值估算器（safe-controls RangeSlider） */}
      <section className="flex flex-col gap-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="size-4 text-[var(--dex-text-muted)]" />
            <h3 className="text-sm font-bold text-[var(--dex-text)]">
              实数能力值实时估算
            </h3>
          </div>

          <GlassTabs<NatureMode>
            aria-label="性格修正倍率"
            size="sm"
            value={nature}
            onValueChange={setNature}
            options={[
              { value: '0.9', label: '不利 0.9×' },
              { value: '1.0', label: '正常 1.0×' },
              { value: '1.1', label: '有利 1.1×' },
            ]}
          />
        </div>

        <p className="text-xs text-[var(--dex-text-muted)]">
          使用标准官方公式估算（HP 不受性格修正影响，脱壳忍者等 HP 种族值 1 固定为 1）。
        </p>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/40 p-3">
            <div aria-hidden="true" className="relative z-10 flex items-center justify-between gap-2 px-1">
              <span className="text-xs font-semibold text-[var(--dex-text)]">等级 (Lv.)</span>
              <span className="lg-num inline-flex items-center gap-0.5 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-bold text-red-700 dark:border-red-800 dark:bg-red-950/70 dark:text-red-200">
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
                color="#dc2626"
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
            <div aria-hidden="true" className="relative z-10 flex items-center justify-between gap-2 px-1">
              <span className="text-xs font-semibold text-[var(--dex-text)]">个体值 (IV)</span>
              <span className="lg-num inline-flex items-center gap-0.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-bold text-sky-700 dark:border-sky-800 dark:bg-sky-950/70 dark:text-sky-200">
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
            <div aria-hidden="true" className="relative z-10 flex items-center justify-between gap-2 px-1">
              <span className="text-xs font-semibold text-[var(--dex-text)]">努力值 (EV)</span>
              <span className="lg-num inline-flex items-center gap-0.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200">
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
            <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
              <Shield className="size-4 text-[var(--dex-text-muted)]" />
              18 属性防御相性倍率
            </h2>
            <p className="text-xs text-[var(--dex-text-muted)]">
              展示受到各属性攻击时的伤害倍率（已高亮 4×、2×、½×、¼× 与 0× 免疫）
              {activeEff?.label ? ` · 当前：${activeEff.label}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
                        {entry.item || '—'}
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
    </div>
  )
}
