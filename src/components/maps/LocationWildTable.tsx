import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Circle, Filter, Sparkles } from 'lucide-react'
import { MediaImage } from '@/components/MediaImage'
import { getGameVersionById, matchesAvailabilityVersion } from '@/data/gameVersions'
import { usePokedexIndex } from '@/hooks/usePokedexData'
import { useTrainerProgress } from '@/hooks/useTrainerProgress'
import type { LocationWildEncounter } from '@/types/location'
import type { PokemonIndexItem } from '@/types/pokemon'

export interface LocationWildTableProps {
  encounters: LocationWildEncounter[]
  defaultVersionId?: string | null
  highlightPokemonId?: number
  onNavigatePokemon: (pokemonId: number, formKey?: string) => void
  /** 可选受控开关：与安卓端底部筛选抽屉同步 */
  onlyUncaught?: boolean
  onOnlyUncaughtChange?: (next: boolean) => void
  compact?: boolean
  className?: string
}

function normalizeFormKey(raw?: string): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed === 'default') return null
  return trimmed
}

/**
 * 精确多形态已收服判定：
 * - 非默认形态仅校验 formCaughtSet 中的 `${pokemonId}:${formKey}`，绝不把普通形态误算为已收服；
 * - 默认形态校验 caughtSet 或 formCaughtSet 中的 `${pokemonId}`。
 */
export function isEncounterCaught(
  pokemonId: number,
  formKey: string | undefined,
  caughtSet: ReadonlySet<number>,
  formCaughtSet: ReadonlySet<string>,
): boolean {
  const normForm = normalizeFormKey(formKey)
  if (normForm) {
    return formCaughtSet.has(`${pokemonId}:${normForm}`)
  }
  return caughtSet.has(pokemonId) || formCaughtSet.has(String(pokemonId))
}

function parseEncounterRatePercent(rate?: string): number | null {
  if (!rate) return null
  const match = rate.match(/(\d+(?:\.\d+)?)\s*%/)
  if (!match) return null
  const value = Number.parseFloat(match[1])
  if (!Number.isFinite(value) || value < 0) return null
  return Math.min(100, value)
}

function resolveEncounterPokemonMeta(
  enc: LocationWildEncounter,
  indexMap: ReadonlyMap<number, PokemonIndexItem>,
): { mediaId: number; formName?: string } {
  const item = indexMap.get(enc.pokemonId)
  const normForm = normalizeFormKey(enc.formKey)
  if (!normForm || !item) {
    return {
      mediaId: item?.id ?? enc.pokemonId,
      formName: normForm ?? undefined,
    }
  }
  const matched = item.forms?.find((f) => f.key === normForm)
  return {
    mediaId: matched?.mediaId ?? item.id,
    formName: matched?.name ?? normForm,
  }
}

export function LocationWildTable({
  encounters,
  defaultVersionId = null,
  highlightPokemonId,
  onNavigatePokemon,
  onlyUncaught: controlledOnlyUncaught,
  onOnlyUncaughtChange,
  compact = false,
  className = '',
}: LocationWildTableProps) {
  const { items: pokemonIndex } = usePokedexIndex()
  const { caughtSet, formCaughtSet } = useTrainerProgress()
  const activeVersionInfo = useMemo(
    () => getGameVersionById(defaultVersionId) ?? null,
    [defaultVersionId],
  )

  const pokemonIndexMap = useMemo(() => {
    const map = new Map<number, PokemonIndexItem>()
    for (const item of pokemonIndex) map.set(item.id, item)
    return map
  }, [pokemonIndex])

  const availableGens = useMemo(() => {
    const set = new Set<number>()
    for (const enc of encounters) {
      if (Number.isInteger(enc.gen) && enc.gen >= 1) set.add(enc.gen)
    }
    return Array.from(set).sort((a, b) => b - a)
  }, [encounters])

  const hasCurrentVersionMatch = useMemo(() => {
    if (!activeVersionInfo) return false
    return encounters.some((enc) =>
      matchesAvailabilityVersion(enc.versions, activeVersionInfo, enc.gen),
    )
  }, [encounters, activeVersionInfo])

  const defaultSelectedGen = useMemo<number | 'all'>(() => {
    if (activeVersionInfo && availableGens.includes(activeVersionInfo.gen)) {
      return activeVersionInfo.gen
    }
    return availableGens[0] ?? 'all'
  }, [activeVersionInfo, availableGens])

  const [selectedGen, setSelectedGen] = useState<number | 'all'>(defaultSelectedGen)
  const [matchCurrentVersionOnly, setMatchCurrentVersionOnly] = useState<boolean>(
    hasCurrentVersionMatch,
  )
  const [selectedMethod, setSelectedMethod] = useState<string>('all')
  const [internalOnlyUncaught, setInternalOnlyUncaught] = useState<boolean>(false)

  const isOnlyUncaughtControlled =
    controlledOnlyUncaught !== undefined && onOnlyUncaughtChange !== undefined
  const onlyUncaught = isOnlyUncaughtControlled ? controlledOnlyUncaught : internalOnlyUncaught
  const setOnlyUncaught = (next: boolean) => {
    if (isOnlyUncaughtControlled) {
      onOnlyUncaughtChange(next)
    } else {
      setInternalOnlyUncaught(next)
    }
  }

  // 当地点切换导致可用世代集合或版本变化时，自动重置为合理默认聚焦
  useEffect(() => {
    setSelectedGen(defaultSelectedGen)
    setMatchCurrentVersionOnly(hasCurrentVersionMatch)
    setSelectedMethod('all')
  }, [defaultSelectedGen, hasCurrentVersionMatch, encounters])

  const genFiltered = useMemo(() => {
    return encounters.filter((enc) => {
      if (selectedGen !== 'all' && enc.gen !== selectedGen) return false
      if (
        matchCurrentVersionOnly &&
        activeVersionInfo &&
        (selectedGen === 'all' || selectedGen === activeVersionInfo.gen)
      ) {
        return matchesAvailabilityVersion(enc.versions, activeVersionInfo, enc.gen)
      }
      return true
    })
  }, [encounters, selectedGen, matchCurrentVersionOnly, activeVersionInfo])

  const availableMethods = useMemo(() => {
    const counts = new Map<string, number>()
    for (const enc of genFiltered) {
      const method = enc.method?.trim() || '其他'
      counts.set(method, (counts.get(method) ?? 0) + 1)
    }
    return Array.from(counts.entries())
  }, [genFiltered])

  const methodFiltered = useMemo(() => {
    if (selectedMethod === 'all') return genFiltered
    return genFiltered.filter((enc) => (enc.method?.trim() || '其他') === selectedMethod)
  }, [genFiltered, selectedMethod])

  // 按物种 + 精确形态去重统计本视图收服进度
  const progressStats = useMemo(() => {
    const seen = new Map<string, boolean>()
    for (const enc of methodFiltered) {
      const normForm = normalizeFormKey(enc.formKey)
      const key = normForm ? `${enc.pokemonId}:${normForm}` : String(enc.pokemonId)
      if (!seen.has(key)) {
        seen.set(
          key,
          isEncounterCaught(enc.pokemonId, enc.formKey, caughtSet, formCaughtSet),
        )
      }
    }
    const total = seen.size
    let caught = 0
    for (const flag of seen.values()) {
      if (flag) caught += 1
    }
    const percent = total > 0 ? Math.round((caught / total) * 100) : 0
    return { total, caught, uncaught: Math.max(0, total - caught), percent }
  }, [methodFiltered, caughtSet, formCaughtSet])

  const finalRows = useMemo(() => {
    if (!onlyUncaught) return methodFiltered
    return methodFiltered.filter(
      (enc) => !isEncounterCaught(enc.pokemonId, enc.formKey, caughtSet, formCaughtSet),
    )
  }, [methodFiltered, onlyUncaught, caughtSet, formCaughtSet])

  // 按遇敌方式分桶展示
  const buckets = useMemo(() => {
    const map = new Map<string, LocationWildEncounter[]>()
    for (const enc of finalRows) {
      const key = enc.method?.trim() || '其他'
      const arr = map.get(key)
      if (arr) arr.push(enc)
      else map.set(key, [enc])
    }
    return Array.from(map.entries())
  }, [finalRows])

  if (encounters.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/40 px-4 py-10 text-center text-sm text-[var(--dex-text-muted)]">
        百科暂未录入该地点的野生宝可梦数据。
      </div>
    )
  }

  return (
    <div className={`flex flex-col gap-3 ${className}`}>
      {/* 控制条：世代/版本 + 收服进度 + 仅看未收服 */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setSelectedGen('all')
                setMatchCurrentVersionOnly(false)
                setSelectedMethod('all')
              }}
              className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                selectedGen === 'all' && !matchCurrentVersionOnly
                  ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                  : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
              }`}
            >
              全部世代
            </button>
            {availableGens.map((gen) => {
              const active = selectedGen === gen
              return (
                <button
                  key={gen}
                  type="button"
                  onClick={() => {
                    setSelectedGen(gen)
                    setSelectedMethod('all')
                    if (activeVersionInfo && activeVersionInfo.gen !== gen) {
                      setMatchCurrentVersionOnly(false)
                    }
                  }}
                  className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    active
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                  }`}
                >
                  Gen {gen}
                </button>
              )
            })}
            {activeVersionInfo && hasCurrentVersionMatch && (
              <button
                type="button"
                onClick={() => {
                  const next = !matchCurrentVersionOnly
                  setMatchCurrentVersionOnly(next)
                  if (next) setSelectedGen(activeVersionInfo.gen)
                  setSelectedMethod('all')
                }}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  matchCurrentVersionOnly
                    ? 'border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] text-[var(--dex-accent-text)]'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="size-1.5 rounded-full"
                  style={{ backgroundColor: activeVersionInfo.accentColor }}
                />
                仅《{activeVersionInfo.shortName}》
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setOnlyUncaught(!onlyUncaught)}
            aria-pressed={onlyUncaught}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
              onlyUncaught
                ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-[var(--dex-accent-border)] hover:text-[var(--dex-accent-text)]'
            }`}
          >
            <Filter className="size-3" aria-hidden="true" />
            仅看我还没收服
            {progressStats.uncaught > 0 && (
              <span
                className={`rounded-full px-1.5 py-px text-[10px] font-bold ${
                  onlyUncaught
                    ? 'bg-white/20 text-[var(--dex-accent-contrast)]'
                    : 'bg-[var(--dex-accent-soft)] text-[var(--dex-accent-text)]'
                }`}
              >
                {progressStats.uncaught}
              </span>
            )}
          </button>
        </div>

        {/* 当前视图补图鉴进度条 */}
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <div className="inline-flex items-center gap-1.5 font-medium text-[var(--dex-text)]">
            <Sparkles className="size-3.5 text-[var(--dex-accent-text)]" aria-hidden="true" />
            <span>
              本页收服进度：<strong className="tabular-nums">{progressStats.caught}</strong> /{' '}
              <span className="tabular-nums text-[var(--dex-text-muted)]">{progressStats.total}</span>
            </span>
          </div>
          <div
            className="h-2 min-w-[110px] flex-1 overflow-hidden rounded-full bg-[var(--dex-border)]/55"
            role="progressbar"
            aria-valuenow={progressStats.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="当前地点野生宝可梦收服进度"
          >
            <div
              className="h-full rounded-full bg-[var(--dex-accent)] transition-[width] duration-300"
              style={{ width: `${progressStats.percent}%` }}
            />
          </div>
          <span className="shrink-0 text-[11px] font-semibold tabular-nums text-[var(--dex-text-muted)]">
            {progressStats.percent}%
          </span>
        </div>

        {activeVersionInfo && !hasCurrentVersionMatch && (
          <p className="text-[11px] text-[var(--dex-text-muted)]">
            当前游玩版本《{activeVersionInfo.name}》在本页暂无直录野生记录，已自动切至可查阅世代。
          </p>
        )}

        {/* 遇敌方式细分筛选 */}
        {availableMethods.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--dex-border)]/60 pt-2">
            <button
              type="button"
              onClick={() => setSelectedMethod('all')}
              className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                selectedMethod === 'all'
                  ? 'border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] text-[var(--dex-accent-text)]'
                  : 'border-[var(--dex-border)]/70 bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
              }`}
            >
              全部方式 ({genFiltered.length})
            </button>
            {availableMethods.map(([method, count]) => (
              <button
                key={method}
                type="button"
                onClick={() => setSelectedMethod(method)}
                className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  selectedMethod === method
                    ? 'border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] text-[var(--dex-accent-text)]'
                    : 'border-[var(--dex-border)]/70 bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                {method} ({count})
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 空结果提示 */}
      {buckets.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/40 px-4 py-8 text-center">
          <p className="text-sm font-medium text-[var(--dex-text)]">
            {onlyUncaught && progressStats.total > 0
              ? '当前筛选范围内你已收服全部物种！'
              : '当前筛选条件下没有匹配的野生记录。'}
          </p>
          {onlyUncaught && progressStats.total > 0 && (
            <button
              type="button"
              onClick={() => setOnlyUncaught(false)}
              className="mt-2.5 cursor-pointer rounded-full border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--dex-accent-text)]"
            >
              显示全部已收服记录
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {buckets.map(([method, rows]) => (
            <section
              key={method}
              className="overflow-hidden rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]"
            >
              <header className="flex items-center justify-between gap-2 border-b border-[var(--dex-border)]/75 bg-[var(--dex-panel-subtle)]/65 px-3.5 py-2">
                <h3 className="text-xs font-bold text-[var(--dex-text)]">{method}</h3>
                <span className="rounded-full bg-[var(--dex-panel-bg)] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--dex-text-muted)]">
                  {rows.length} 条记录
                </span>
              </header>

              <div className="dex-table-scroll">
                <table className={`w-full border-collapse text-left ${compact ? 'min-w-[520px]' : 'min-w-[600px]'}`}>
                  <thead>
                    <tr className="border-b border-[var(--dex-border)]/60 text-[11px] font-semibold text-[var(--dex-text-muted)]">
                      <th className="px-3 py-2">宝可梦</th>
                      <th className="px-2.5 py-2">版本</th>
                      <th className="px-2.5 py-2">等级</th>
                      <th className="w-[140px] px-2.5 py-2">出现率</th>
                      <th className="px-3 py-2">条件 / 备注</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--dex-border)]/50">
                    {rows.map((enc, idx) => {
                      const isCaught = isEncounterCaught(
                        enc.pokemonId,
                        enc.formKey,
                        caughtSet,
                        formCaughtSet,
                      )
                      const meta = resolveEncounterPokemonMeta(enc, pokemonIndexMap)
                      const ratePercent = parseEncounterRatePercent(enc.rate)
                      const isHighlighted = highlightPokemonId === enc.pokemonId
                      const paddedId = `#${String(enc.pokemonId).padStart(4, '0')}`
                      const normForm = normalizeFormKey(enc.formKey)

                      return (
                        <tr
                          key={`${method}-${enc.pokemonId}-${normForm ?? 'default'}-${enc.gen}-${enc.versions}-${idx}`}
                          onClick={() => onNavigatePokemon(enc.pokemonId, normForm ?? undefined)}
                          className={`cursor-pointer transition-colors ${
                            isHighlighted
                              ? 'bg-[var(--dex-accent-soft)]'
                              : 'hover:bg-[var(--dex-panel-subtle)]/55'
                          }`}
                        >
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-2.5">
                              <div className="relative size-10 shrink-0 rounded-lg border border-[var(--dex-border)]/70 bg-[var(--dex-panel-subtle)]/60 p-0.5">
                                <MediaImage
                                  id={meta.mediaId}
                                  variant="artwork"
                                  fallbackId={enc.pokemonId}
                                  alt={enc.nameZh}
                                  className="size-full"
                                  imgClassName="size-full object-contain"
                                />
                              </div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono text-[10px] font-medium text-[var(--dex-text-muted)]">
                                    {paddedId}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      onNavigatePokemon(enc.pokemonId, normForm ?? undefined)
                                    }}
                                    className="cursor-pointer truncate text-xs font-bold text-[var(--dex-text)] hover:text-[var(--dex-accent-text)] hover:underline"
                                  >
                                    {enc.nameZh}
                                  </button>
                                  {meta.formName && (
                                    <span className="rounded bg-[var(--dex-panel-subtle)] px-1.5 py-px text-[10px] font-medium text-[var(--dex-text-muted)]">
                                      {meta.formName}
                                    </span>
                                  )}
                                  {isCaught ? (
                                    <span
                                      className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-px text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
                                      title={normForm ? '该形态已收服' : '已收服'}
                                    >
                                      <CheckCircle2 className="size-3" aria-hidden="true" />
                                      已收服
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--dex-panel-subtle)] px-1.5 py-px text-[10px] font-medium text-[var(--dex-text-muted)]">
                                      <Circle className="size-2.5" aria-hidden="true" />
                                      未收服
                                    </span>
                                  )}
                                </div>
                                {enc.sourceSubPage && (
                                  <div className="mt-0.5">
                                    <span className="inline-flex rounded border border-[var(--dex-accent-border)]/70 bg-[var(--dex-accent-soft)]/70 px-1.5 py-px text-[10px] font-medium text-[var(--dex-accent-text)]">
                                      活动 · {enc.sourceSubPage}
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-2.5 py-2 align-middle">
                            <span className="inline-flex flex-col gap-0.5">
                              <span className="text-[10px] font-semibold text-[var(--dex-text-muted)]">
                                Gen {enc.gen}
                              </span>
                              <span className="text-xs text-[var(--dex-text)]">
                                {enc.versions || '—'}
                              </span>
                            </span>
                          </td>
                          <td className="px-2.5 py-2 align-middle text-xs tabular-nums text-[var(--dex-text)]">
                            {enc.level || '—'}
                          </td>
                          <td className="px-2.5 py-2 align-middle">
                            {ratePercent !== null ? (
                              <div className="flex flex-col gap-1">
                                <div className="flex items-center justify-between gap-1 text-[11px] font-semibold tabular-nums text-[var(--dex-text)]">
                                  <span>{enc.rate}</span>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--dex-border)]/55">
                                  <div
                                    className="h-full rounded-full bg-[var(--dex-accent)] transition-[width] duration-300"
                                    style={{ width: `${Math.max(4, ratePercent)}%` }}
                                  />
                                </div>
                              </div>
                            ) : (
                              <span className="text-xs text-[var(--dex-text-muted)]">
                                {enc.rate || '—'}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 align-middle text-xs text-[var(--dex-text-muted)]">
                            {enc.condition || '—'}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
