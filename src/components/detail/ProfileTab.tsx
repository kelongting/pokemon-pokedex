import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ChevronRight,
  ExternalLink,
  Info,
  Layers,
  Ruler,
  Scale,
  ShieldCheck,
  Sparkles,
  Sprout,
  Tag,
  Target,
} from 'lucide-react'
import { useAbilityDialog } from '@/components/AbilityDetailDialog'
import { WikiTermHint } from '@/components/wiki/WikiTermHint'
import { openExternalUrlSafely } from '@/lib/androidNative'
import { isAndroidApp } from '@/lib/platform'
import { loadAbilitiesMap } from '@/lib/dataLoader'
import type { BattleStatKey } from '@/lib/natures'
import { getTypeStyle } from '@/lib/typeColors'
import type { AbilityEntry, PokemonDetail, PokemonFormProfile } from '@/types/pokemon'

interface ProfileTabProps {
  detail: PokemonDetail
  forms: PokemonFormProfile[]
  activeForm: PokemonFormProfile
  onSelectForm: (formKey: string) => void
}

function parseFirstPositiveNumber(raw: string | undefined): number | null {
  if (!raw) return null
  const match = raw.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/)
  if (!match) return null
  const value = Number.parseFloat(match[1])
  return Number.isFinite(value) && value > 0 ? value : null
}

function parseGenderPercents(raw: string | undefined): {
  male: number
  female: number
  genderless: boolean
} {
  if (!raw) return { male: 0, female: 0, genderless: true }
  if (raw.includes('无性别') || raw.includes('不明')) {
    return { male: 0, female: 0, genderless: true }
  }
  const maleMatch = raw.match(/雄性?\s*(\d+(?:\.\d+)?)\s*%/)
  const femaleMatch = raw.match(/雌性?\s*(\d+(?:\.\d+)?)\s*%/)
  const male = maleMatch ? Number.parseFloat(maleMatch[1]) : 0
  const female = femaleMatch ? Number.parseFloat(femaleMatch[1]) : 0
  if (male === 0 && female === 0) return { male: 0, female: 0, genderless: true }
  return { male, female, genderless: false }
}

/** 对数映射到 6%–100%，让 0.2m 小精灵和 14.5m 巨型宝可梦都清晰对比 */
function getHeightBarPercent(meters: number): number {
  const min = Math.log10(0.1)
  const max = Math.log10(20)
  const clamped = Math.min(20, Math.max(0.1, meters))
  return Math.round(6 + ((Math.log10(clamped) - min) / (max - min)) * 94)
}

function getWeightBarPercent(kg: number): number {
  const min = Math.log10(0.1)
  const max = Math.log10(1000)
  const clamped = Math.min(1000, Math.max(0.1, kg))
  return Math.round(6 + ((Math.log10(clamped) - min) / (max - min)) * 94)
}

function lookupAbility(
  map: Map<string, AbilityEntry> | null,
  rawName: string,
): AbilityEntry | undefined {
  if (!map || !rawName) return undefined
  const trimmed = rawName.trim()
  return (
    map.get(trimmed) ??
    map.get(trimmed.replace(/[\s·\-_/]+/g, '').toLowerCase())
  )
}

function abilitiesSignature(form: PokemonFormProfile): string {
  return (form.abilitiesDetail ?? [])
    .map((a) => `${a.name}:${a.isHidden ? 'H' : 'N'}`)
    .sort()
    .join('|')
}

const EV_STAT_TOKEN_TO_KEY: Record<string, BattleStatKey> = {
  hp: 'hp',
  攻击: 'atk',
  攻擊: 'atk',
  防御: 'def',
  防禦: 'def',
  特攻: 'spa',
  特防: 'spd',
  速度: 'spe',
}

const EV_STAT_TIE_ORDER: readonly BattleStatKey[] = ['hp', 'atk', 'def', 'spa', 'spd', 'spe']

function parsePrimaryEvStat(raw: string | undefined): BattleStatKey | null {
  if (!raw) return null
  const totals: Record<BattleStatKey, number> = {
    hp: 0,
    atk: 0,
    def: 0,
    spa: 0,
    spd: 0,
    spe: 0,
  }
  const regex = /(HP|攻击|攻擊|防御|防禦|特攻|特防|速度)\s*\+\s*(\d+)/gi
  let match: RegExpExecArray | null = regex.exec(raw)
  while (match !== null) {
    const token = match[1].toLowerCase()
    const key = EV_STAT_TOKEN_TO_KEY[token] ?? EV_STAT_TOKEN_TO_KEY[match[1]]
    const amount = Number.parseInt(match[2], 10)
    if (key && Number.isFinite(amount) && amount > 0) {
      totals[key] += amount
    }
    match = regex.exec(raw)
  }
  let best: BattleStatKey | null = null
  let bestVal = 0
  for (const stat of EV_STAT_TIE_ORDER) {
    if (totals[stat] > bestVal) {
      bestVal = totals[stat]
      best = stat
    }
  }
  return best
}

export function ProfileTab({
  detail,
  forms,
  activeForm,
  onSelectForm,
}: ProfileTabProps) {
  const profile = detail.profile
  const { openAbility } = useAbilityDialog()
  const [abilityMap, setAbilityMap] = useState<Map<string, AbilityEntry> | null>(null)

  useEffect(() => {
    let cancelled = false
    void loadAbilitiesMap()
      .then((map) => {
        if (!cancelled) setAbilityMap(map)
      })
      .catch(() => {
        // 离线特性百科暂未就绪时静默降级，仍支持点击弹窗提示与重试
      })
    return () => {
      cancelled = true
    }
  }, [])

  const isDefaultForm = activeForm.key === 'default' || activeForm.key === forms[0]?.key
  const activeTypes = activeForm.types?.length ? activeForm.types : detail.types ?? ['一般']
  const accentHex = getTypeStyle(activeTypes[0] ?? '一般').hex

  // 全部档案字段优先取当前选中形态，缺失时平滑回退到 detail.profile
  const effectiveCategory = activeForm.category || detail.category || '—'
  const effectiveHeight = activeForm.height || profile?.height || ''
  const effectiveWeight = activeForm.weight || profile?.weight || ''
  const effectiveBodyShape = activeForm.bodyShape || profile?.bodyShape || '—'
  const effectiveColor = activeForm.color || profile?.color || '—'
  const effectiveCatchRate = activeForm.catchRate || profile?.catchRate || '—'
  const effectiveGenderRatio = activeForm.genderRatio || profile?.genderRatio || ''
  const effectiveEggGroups =
    activeForm.eggGroups?.length > 0
      ? activeForm.eggGroups.filter(Boolean)
      : (profile?.eggGroups ?? []).filter(Boolean)
  const effectiveHatchCycles = activeForm.hatchCycles || profile?.hatchCycles || '—'
  const effectiveExpAt100 = activeForm.expAt100 || profile?.expAt100 || '—'
  const effectiveEvYield = activeForm.evYield || profile?.evYield || '—'
  const effectiveAbilities =
    activeForm.abilitiesDetail?.length > 0
      ? activeForm.abilitiesDetail
      : (profile?.abilitiesDetail ?? [])

  const hasAbilityDiffAcrossForms = useMemo(() => {
    if (forms.length <= 1) return false
    const signatures = new Set(forms.map(abilitiesSignature))
    return signatures.size > 1
  }, [forms])

  const heightMeters = parseFirstPositiveNumber(effectiveHeight)
  const weightKg = parseFirstPositiveNumber(effectiveWeight)
  const gender = parseGenderPercents(effectiveGenderRatio)
  const summaryList = profile?.summaryParagraphs?.filter((s) => s?.trim()) ?? []
  const tags = detail.tags?.filter(Boolean) ?? []

  const refHumanHeightPercent = getHeightBarPercent(1.7)
  const refHumanWeightPercent = getWeightBarPercent(60)
  const archiveDate = detail.archiveDate || '2026-09-27'
  const catchSimUrl = isDefaultForm
    ? `/catch?pokemon=${detail.id}`
    : `/catch?pokemon=${detail.id}&form=${encodeURIComponent(activeForm.key)}`
  const primaryEvStat = useMemo(() => parsePrimaryEvStat(effectiveEvYield), [effectiveEvYield])

  return (
    <div className="flex flex-col gap-5">
      {/* 生物概述 */}
      <section className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
            <Info className="size-4 text-[var(--dex-text-muted)]" />
            生物概述
          </h2>
          {forms.length > 1 && (
            <span className="rounded-full border border-sky-300/80 bg-sky-50 px-2.5 py-0.5 text-[11px] font-medium text-sky-900 dark:border-sky-600/60 dark:bg-sky-950/60 dark:text-sky-200">
              当前形态：{activeForm.name}
            </span>
          )}
        </div>

        {!isDefaultForm && activeForm.description && (
          <div className="rounded-2xl border border-sky-300/70 bg-sky-50/75 px-4 py-2.5 text-xs leading-relaxed text-sky-950 dark:border-sky-700/70 dark:bg-sky-950/40 dark:text-sky-100">
            <strong className="mr-1 font-semibold">{activeForm.name}：</strong>
            {activeForm.description}
          </div>
        )}

        {summaryList.length > 0 ? (
          <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 p-4 text-sm leading-relaxed text-[var(--dex-text)]">
            {summaryList.map((paragraph, idx) => (
              <p key={idx}>{paragraph}</p>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-[var(--dex-border)] p-4 text-sm text-[var(--dex-text-muted)]">
            该词条暂无生物概述记录。
          </div>
        )}
      </section>

      {/* 特性与隐藏特性（可点击弹出特性详情弹窗） */}
      <section className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
              <Sparkles className="size-4 text-[var(--dex-text-muted)]" />
              特性与隐藏特性
            </h2>
            <WikiTermHint
              slug="hidden-ability"
              label="隐藏特性"
              hint="查看隐藏特性（梦特）获取途径与切换规则"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {forms.length > 1 && (
              <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--dex-text)]">
                当前形态：{activeForm.name}
              </span>
            )}
            <span className="text-xs text-[var(--dex-text-muted)]">点击卡片查看特性详述</span>
          </div>
        </div>

        {effectiveAbilities.length > 0 ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {effectiveAbilities.map((ab, idx) => {
              const info = lookupAbility(abilityMap, ab.name)
              return (
                <button
                  key={`${ab.name}-${ab.form ?? ''}-${ab.isHidden ? 'h' : 'n'}-${idx}`}
                  type="button"
                  onClick={() => openAbility(ab.name)}
                  aria-label={`查看特性「${ab.name}」详情`}
                  className="group flex cursor-pointer flex-col gap-1.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-4 py-3 text-left transition-colors hover:border-sky-500 hover:bg-sky-50/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:hover:border-sky-400 dark:hover:bg-sky-950/25"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-[var(--dex-text)] group-hover:text-sky-700 dark:group-hover:text-sky-300">
                        {ab.name}
                      </span>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                          ab.isHidden
                            ? 'border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-700 dark:bg-amber-950/70 dark:text-amber-200'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                        }`}
                      >
                        {ab.isHidden ? '隐藏特性' : '普通特性'}
                      </span>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-[var(--dex-text-muted)] group-hover:text-sky-700 dark:group-hover:text-sky-300">
                      详情
                      <ChevronRight className="size-3.5" />
                    </span>
                  </div>

                  {ab.form && (
                    <span className="text-[11px] text-[var(--dex-text-muted)]">
                      适用形态：{ab.form}
                    </span>
                  )}

                  {info?.shortDesc && (
                    <p className="line-clamp-1 text-xs text-[var(--dex-text-muted)]">
                      {info.shortDesc}
                    </p>
                  )}
                </button>
              )
            })}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-[var(--dex-border)] p-4 text-sm text-[var(--dex-text-muted)]">
            该词条暂无特性明细记录。
          </div>
        )}

        {/* 多形态特性差异对照表 */}
        {hasAbilityDiffAcrossForms && (
          <div className="mt-1 flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 p-3.5">
            <h3 className="flex items-center gap-1.5 text-xs font-bold text-[var(--dex-text)]">
              <Layers className="size-3.5 text-[var(--dex-text-muted)]" />
              各形态特性对照（点形态名切换，点特性看详情）
            </h3>
            <div className="flex flex-col divide-y divide-[var(--dex-border)]">
              {forms.map((form) => {
                const isSelected = form.key === activeForm.key
                const formAbilities =
                  form.abilitiesDetail?.length > 0
                    ? form.abilitiesDetail
                    : (profile?.abilitiesDetail ?? [])
                return (
                  <div
                    key={form.key}
                    className="flex flex-col gap-2 py-2.5 first:pt-1 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectForm(form.key)}
                      aria-pressed={isSelected}
                      className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 self-start rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                        isSelected
                          ? 'border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-sky-400'
                      }`}
                    >
                      {form.name}
                    </button>
                    <div className="flex flex-wrap gap-1.5">
                      {formAbilities.length > 0 ? (
                        formAbilities.map((ab, idx) => (
                          <button
                            key={`${form.key}-${ab.name}-${ab.isHidden ? 'h' : 'n'}-${idx}`}
                            type="button"
                            onClick={() => openAbility(ab.name)}
                            className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                              ab.isHidden
                                ? 'border-amber-300 bg-amber-50 text-amber-900 hover:border-amber-500 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200'
                                : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-sky-500'
                            }`}
                          >
                            <span>{ab.name}</span>
                            {ab.isHidden && (
                              <span className="text-[10px] opacity-80">隐藏</span>
                            )}
                          </button>
                        ))
                      ) : (
                        <span className="text-xs text-[var(--dex-text-muted)]">—</span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </section>

      {/* 身高与体重直观比例条 */}
      <section className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--dex-text)]">
              <Ruler className="size-4 text-[var(--dex-text-muted)]" />
              身高比例
            </span>
            <span className="lg-num text-sm font-bold text-[var(--dex-text)]">
              {effectiveHeight || '—'}
            </span>
          </div>
          {heightMeters !== null && (
            <div className="flex flex-col gap-1.5">
              <div className="relative h-3 w-full rounded-full bg-black/8 dark:bg-white/10">
                <div
                  className="h-full rounded-full transition-[width] duration-300"
                  style={{
                    width: `${getHeightBarPercent(heightMeters)}%`,
                    backgroundColor: accentHex,
                  }}
                />
                <span
                  aria-hidden
                  title="成人参考身高 1.7m"
                  className="absolute -top-1 -bottom-1 w-0.5 rounded-full bg-stone-800 dark:bg-white/80"
                  style={{ left: `${refHumanHeightPercent}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-[var(--dex-text-muted)]">
                <span>0.1m</span>
                <span>竖线为成人参考 1.7m</span>
                <span>20m+</span>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--dex-text)]">
              <Scale className="size-4 text-[var(--dex-text-muted)]" />
              体重比例
            </span>
            <span className="lg-num text-sm font-bold text-[var(--dex-text)]">
              {effectiveWeight || '—'}
            </span>
          </div>
          {weightKg !== null && (
            <div className="flex flex-col gap-1.5">
              <div className="relative h-3 w-full rounded-full bg-black/8 dark:bg-white/10">
                <div
                  className="h-full rounded-full transition-[width] duration-300"
                  style={{
                    width: `${getWeightBarPercent(weightKg)}%`,
                    backgroundColor: accentHex,
                  }}
                />
                <span
                  aria-hidden
                  title="成人参考体重 60kg"
                  className="absolute -top-1 -bottom-1 w-0.5 rounded-full bg-stone-800 dark:bg-white/80"
                  style={{ left: `${refHumanWeightPercent}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-[var(--dex-text-muted)]">
                <span>0.1kg</span>
                <span>竖线为成人参考 60kg</span>
                <span>1000kg</span>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 性别比例可视化条 */}
      <section className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold text-[var(--dex-text)]">性别比例</span>
          <span className="text-xs font-medium text-[var(--dex-text-muted)]">
            {effectiveGenderRatio || '—'}
          </span>
        </div>
        {gender.genderless ? (
          <div className="h-2.5 w-full rounded-full bg-stone-300 dark:bg-slate-600" />
        ) : (
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
            <div
              className="h-full bg-sky-500 transition-[width] duration-300"
              style={{ width: `${Math.min(100, Math.max(0, gender.male))}%` }}
              title={`雄性 ${gender.male}%`}
            />
            <div
              className="h-full bg-rose-400 transition-[width] duration-300"
              style={{ width: `${Math.min(100, Math.max(0, gender.female))}%` }}
              title={`雌性 ${gender.female}%`}
            />
          </div>
        )}
      </section>

      {/* 生态与培育基础参数表（随当前形态实时联动） */}
      <section className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: '分类', value: effectiveCategory },
          { label: '体形', value: effectiveBodyShape },
          { label: '图鉴颜色', value: effectiveColor },
          { label: '捕获率', value: effectiveCatchRate },
          {
            label: '蛋群',
            value: effectiveEggGroups.length > 0 ? effectiveEggGroups.join(' / ') : '—',
          },
          { label: '孵化步数', value: effectiveHatchCycles },
          { label: '100 级经验值', value: effectiveExpAt100 },
          { label: '取得基础点数', value: effectiveEvYield },
        ].map((item) => (
          <div
            key={item.label}
            className="flex flex-col gap-1 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 p-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex min-w-0 items-center gap-1">
                <span className="truncate text-xs text-[var(--dex-text-muted)]">{item.label}</span>
                {item.label === '捕获率' && (
                  <WikiTermHint
                    slug="catch-rate-and-pokeballs"
                    label="捕获率"
                    hint="查看捕获率公式与精灵球倍率规则"
                  />
                )}
                {item.label === '蛋群' && (
                  <WikiTermHint
                    slug="egg-groups-and-hatching"
                    label="蛋群"
                    hint="查看蛋群配对、生蛋规则与百变怪机制"
                  />
                )}
                {item.label === '取得基础点数' && (
                  <WikiTermHint
                    slug="effort-values"
                    label="基础点数"
                    hint="查看努力值（基础点数）获取、510 上限与刷点规则"
                  />
                )}
              </span>
              {item.label === '捕获率' && (
                <Link
                  to={catchSimUrl}
                  aria-label={`前往捕获率模拟器测算 ${detail.nameZh}`}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-sky-300/80 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-sky-800 transition-colors hover:border-sky-500 hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:border-sky-500/45 dark:bg-sky-950/60 dark:text-sky-200 dark:hover:border-sky-400 dark:hover:bg-sky-900/60"
                >
                  <Target className="size-3" />
                  测捕获率
                </Link>
              )}
              {item.label === '取得基础点数' && primaryEvStat && (
                <Link
                  to={`/breeding?tab=ev&stat=${primaryEvStat}`}
                  aria-label={`前往培育工作台查看 ${detail.nameZh} 同项努力值刷点`}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-300/80 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-emerald-800 transition-colors hover:border-emerald-500 hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 dark:border-emerald-500/45 dark:bg-emerald-950/60 dark:text-emerald-200 dark:hover:border-emerald-400 dark:hover:bg-emerald-900/60"
                >
                  <Sprout className="size-3" />
                  同项刷点
                </Link>
              )}
            </div>
            <span className="text-sm font-semibold text-[var(--dex-text)]">{item.value}</span>
          </div>
        ))}
      </section>

      {/* 分类标签 */}
      {tags.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--dex-text)]">
            <Tag className="size-4 text-[var(--dex-text-muted)]" />
            图鉴特征标签
          </h2>
          <div className="flex flex-wrap gap-2">
            {tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 py-1 text-xs font-medium text-[var(--dex-text)]"
              >
                {tag}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* 来源与离线归档溯源 */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/50 px-4 py-3 text-xs text-[var(--dex-text-muted)]">
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>
            来源：神奇宝贝百科（52poke）本地离线归档 · 归档日期：
            <strong className="ml-1 font-semibold text-[var(--dex-text)]">{archiveDate}</strong>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {detail.wikiUrl && (
            <a
              href={detail.wikiUrl}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => {
                if (isAndroidApp() && detail.wikiUrl) {
                  event.preventDefault()
                  void openExternalUrlSafely(detail.wikiUrl)
                }
              }}
              className="inline-flex min-h-9 items-center gap-1 font-medium text-sky-700 hover:underline dark:text-sky-300"
            >
              百科词条
              <ExternalLink className="size-3" />
            </a>
          )}
          {detail.permalink && (
            <a
              href={detail.permalink}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => {
                if (isAndroidApp() && detail.permalink) {
                  event.preventDefault()
                  void openExternalUrlSafely(detail.permalink)
                }
              }}
              className="inline-flex min-h-9 items-center gap-1 font-medium text-sky-700 hover:underline dark:text-sky-300"
            >
              永久版本链接
              <ExternalLink className="size-3" />
            </a>
          )}
        </div>
      </section>
    </div>
  )
}
