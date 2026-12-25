import { ExternalLink, Info, Ruler, Scale, ShieldCheck, Sparkles, Tag } from 'lucide-react'
import { getTypeStyle } from '@/lib/typeColors'
import type { PokemonDetail } from '@/types/pokemon'

interface ProfileTabProps {
  detail: PokemonDetail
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

export function ProfileTab({ detail }: ProfileTabProps) {
  const profile = detail.profile
  const accentHex = getTypeStyle(detail.types?.[0] ?? '一般').hex

  const heightMeters = parseFirstPositiveNumber(profile?.height)
  const weightKg = parseFirstPositiveNumber(profile?.weight)
  const gender = parseGenderPercents(profile?.genderRatio)
  const summaryList = profile?.summaryParagraphs?.filter((s) => s?.trim()) ?? []
  const abilities = profile?.abilitiesDetail ?? []
  const eggGroups = profile?.eggGroups?.filter(Boolean) ?? []
  const tags = detail.tags?.filter(Boolean) ?? []

  const refHumanHeightPercent = getHeightBarPercent(1.7)
  const refHumanWeightPercent = getWeightBarPercent(60)

  const archiveDate = detail.archiveDate || '2026-09-27'

  return (
    <div className="flex flex-col gap-5">
      {/* 生物概述 */}
      <section className="flex flex-col gap-2.5">
        <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
          <Info className="size-4 text-[var(--dex-text-muted)]" />
          生物概述
        </h2>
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

      {/* 特性与隐藏特性 */}
      <section className="flex flex-col gap-2.5">
        <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
          <Sparkles className="size-4 text-[var(--dex-text-muted)]" />
          特性与隐藏特性
        </h2>
        {abilities.length > 0 ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {abilities.map((ab, idx) => (
              <div
                key={`${ab.name}-${ab.form ?? ''}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-4 py-3"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm font-semibold text-[var(--dex-text)]">{ab.name}</span>
                  {ab.form && (
                    <span className="text-xs text-[var(--dex-text-muted)]">适用形态：{ab.form}</span>
                  )}
                </div>
                <span
                  className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                    ab.isHidden
                      ? 'border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-700 dark:bg-amber-950/70 dark:text-amber-200'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                  }`}
                >
                  {ab.isHidden ? '隐藏特性' : '普通特性'}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-[var(--dex-border)] p-4 text-sm text-[var(--dex-text-muted)]">
            该词条暂无特性明细记录。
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
              {profile?.height || '—'}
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
              {profile?.weight || '—'}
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
            {profile?.genderRatio || '—'}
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

      {/* 生态与培育基础参数表 */}
      <section className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {[
          { label: '体形', value: profile?.bodyShape || '—' },
          { label: '图鉴颜色', value: profile?.color || '—' },
          { label: '捕获率', value: profile?.catchRate || '—' },
          { label: '蛋群', value: eggGroups.length > 0 ? eggGroups.join(' / ') : '—' },
          { label: '孵化步数', value: profile?.hatchCycles || '—' },
          { label: '100 级经验值', value: profile?.expAt100 || '—' },
          { label: '取得基础点数', value: profile?.evYield || '—' },
        ].map((item) => (
          <div
            key={item.label}
            className="flex flex-col gap-1 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 p-3.5"
          >
            <span className="text-xs text-[var(--dex-text-muted)]">{item.label}</span>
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
              className="inline-flex items-center gap-1 font-medium text-sky-700 hover:underline dark:text-sky-300"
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
              className="inline-flex items-center gap-1 font-medium text-sky-700 hover:underline dark:text-sky-300"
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
