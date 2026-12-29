import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeftRight,
  BookOpen,
  CheckCircle2,
  Compass,
  ExternalLink,
  Gamepad2,
  Info,
  MapPin,
  Search,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react'
import { GlassButton } from '@/components/liquid-glass'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { toast } from '@/components/liquid-glass/glass-toast'
import { useAudioActivity, useSpeechStatus } from '@/components/AudioControls'
import { LocationRichText } from '@/components/maps/LocationRichText'
import {
  GAME_VERSIONS,
  matchesAvailabilityVersion,
  type RegionalDexDataset,
  type VersionExclusivesDataset,
} from '@/data/gameVersions'
import {
  evaluateVersionAvailability,
  getCachedRegionalDexes,
  getCachedVersionExclusives,
  loadRegionalDexes,
  loadVersionExclusives,
  useGameContext,
  type VersionAvailabilityStatus,
} from '@/lib/gameContext'
import { speakDexText, stopSpeaking } from '@/lib/speech'
import { GENERATIONS } from '@/lib/typeColors'
import { isAndroidApp } from '@/lib/platform'
import type { PokemonDetail, PokemonFormProfile } from '@/types/pokemon'

interface DistributionTabProps {
  detail: PokemonDetail
  activeForm: PokemonFormProfile
}

const AVAILABILITY_STATUS_STYLE: Record<
  VersionAvailabilityStatus,
  {
    badgeLabel: string
    cardClass: string
    badgeClass: string
  }
> = {
  'version-exclusive-own': {
    badgeLabel: '本版独占',
    cardClass:
      'border-emerald-300/80 bg-emerald-50/70 dark:border-emerald-500/40 dark:bg-emerald-950/30',
    badgeClass:
      'border-emerald-400/70 bg-emerald-600 text-white dark:border-emerald-400/50 dark:bg-emerald-500 dark:text-slate-950',
  },
  'version-exclusive-counterpart': {
    badgeLabel: '对版限定 · 需交换',
    cardClass:
      'border-amber-300/85 bg-amber-50/75 dark:border-amber-500/45 dark:bg-amber-950/30',
    badgeClass:
      'border-amber-500/70 bg-amber-600 text-white dark:border-amber-400/50 dark:bg-amber-500 dark:text-slate-950',
  },
  wild: {
    badgeLabel: '本版可获',
    cardClass:
      'border-sky-300/80 bg-sky-50/70 dark:border-sky-500/40 dark:bg-sky-950/30',
    badgeClass:
      'border-sky-500/70 bg-sky-600 text-white dark:border-sky-400/50 dark:bg-sky-500 dark:text-slate-950',
  },
  'evolve-or-breed': {
    badgeLabel: '进化 / 孵蛋获取',
    cardClass:
      'border-violet-300/80 bg-violet-50/70 dark:border-violet-500/40 dark:bg-violet-950/30',
    badgeClass:
      'border-violet-500/70 bg-violet-600 text-white dark:border-violet-400/50 dark:bg-violet-500 dark:text-white',
  },
  'in-dex': {
    badgeLabel: '收录于地区图鉴',
    cardClass:
      'border-cyan-300/80 bg-cyan-50/65 dark:border-cyan-500/40 dark:bg-cyan-950/30',
    badgeClass:
      'border-cyan-500/70 bg-cyan-700 text-white dark:border-cyan-400/50 dark:bg-cyan-500 dark:text-slate-950',
  },
  'home-or-unavailable': {
    badgeLabel: '需 HOME / 跨版本',
    cardClass:
      'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75',
    badgeClass:
      'border-[var(--dex-border)] bg-neutral-700 text-white dark:bg-neutral-600 dark:text-white',
  },
}

const VERSIONS_BY_GEN_GROUPS = (() => {
  const map = new Map<number, typeof GAME_VERSIONS[number][]>()
  for (const v of GAME_VERSIONS) {
    const list = map.get(v.gen)
    if (list) list.push(v)
    else map.set(v.gen, [v])
  }
  return Array.from(map.entries()).sort((a, b) => b[0] - a[0])
})()

function renderStatusIcon(status: VersionAvailabilityStatus) {
  switch (status) {
    case 'version-exclusive-own':
      return <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
    case 'version-exclusive-counterpart':
      return <ArrowLeftRight className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
    case 'wild':
      return <Compass className="size-4 shrink-0 text-sky-600 dark:text-sky-400" />
    case 'evolve-or-breed':
      return <Sparkles className="size-4 shrink-0 text-violet-600 dark:text-violet-400" />
    case 'in-dex':
      return <BookOpen className="size-4 shrink-0 text-cyan-700 dark:text-cyan-400" />
    default:
      return <Info className="size-4 shrink-0 text-[var(--dex-text-muted)]" />
  }
}

function getFormFilterKeyword(form: PokemonFormProfile): string {
  if (form.key === 'default' || !form.name) return ''
  const cleaned = form.name
    .replace(/的样子|形态|面具|模样|状态$/g, '')
    .trim()
  return cleaned || form.name.trim()
}

export function DistributionTab({ detail, activeForm }: DistributionTabProps) {
  const { selectedVersionId, versionInfo, setSelectedGameVersion } = useGameContext()

  const dexList = detail.distributions?.regionalDexList ?? []
  const availabilityByGen = useMemo(
    () =>
      [...(detail.distributions?.availabilityByGen ?? [])].sort((a, b) => a.gen - b.gen),
    [detail.distributions?.availabilityByGen],
  )
  const flavorTextsByGen = useMemo(
    () =>
      [...(detail.distributions?.flavorTextsByGen ?? [])].sort((a, b) => a.gen - b.gen),
    [detail.distributions?.flavorTextsByGen],
  )

  const availGenMap = useMemo(() => {
    const map = new Map<number, (typeof availabilityByGen)[number]>()
    for (const item of availabilityByGen) {
      map.set(item.gen, item)
    }
    return map
  }, [availabilityByGen])

  const totalAvailRowCount = useMemo(
    () => availabilityByGen.reduce((sum, g) => sum + (g.rows?.length ?? 0), 0),
    [availabilityByGen],
  )

  const defaultAvailGen = useMemo(() => {
    if (versionInfo && (availGenMap.get(versionInfo.gen)?.rows?.length ?? 0) > 0) {
      return versionInfo.gen
    }
    // 修复 td.hide 丢行后全世代总行数显著增多，默认优先聚焦最新有记录世代避免百行长表直接铺开
    if (totalAvailRowCount > 30 && availabilityByGen.length > 1) {
      const withRows = availabilityByGen.filter((g) => (g.rows?.length ?? 0) > 0)
      if (withRows.length > 0) {
        return withRows[withRows.length - 1].gen
      }
    }
    return 0
  }, [availGenMap, versionInfo, totalAvailRowCount, availabilityByGen])

  const defaultFlavorGen = useMemo(() => {
    const withEntries = flavorTextsByGen.filter((g) => (g.entries?.length ?? 0) > 0)
    if (withEntries.length === 0) return 0
    return withEntries[withEntries.length - 1].gen
  }, [flavorTextsByGen])

  const [selectedAvailGen, setSelectedAvailGen] = useState<number>(defaultAvailGen)
  const [availKeyword, setAvailKeyword] = useState<string>('')
  const [availExpandedAll, setAvailExpandedAll] = useState<boolean>(false)
  const [selectedFlavorGen, setSelectedFlavorGen] = useState<number>(defaultFlavorGen)
  const [speakingKey, setSpeakingKey] = useState<string | null>(null)
  const [regionalDexes, setRegionalDexes] = useState<RegionalDexDataset | null>(() =>
    getCachedRegionalDexes(),
  )
  const [versionExclusives, setVersionExclusives] = useState<VersionExclusivesDataset | null>(() =>
    getCachedVersionExclusives(),
  )
  const [versionDataLoading, setVersionDataLoading] = useState(false)
  const prevVersionIdRef = useRef<string | null>(selectedVersionId)

  const isAndroid = isAndroidApp()
  const audioActivity = useAudioActivity()
  const speechStatus = useSpeechStatus()
  const speechAvailable = speechStatus.supported
  const speechDisabledReason = speechStatus.reason || '当前设备未检测到可用的中文语音引擎'

  // 仅当用户启用了全局游玩版本时，懒加载地区图鉴与版本限定对照数据
  useEffect(() => {
    if (!versionInfo) return
    if (regionalDexes && versionExclusives) return
    let cancelled = false
    setVersionDataLoading(true)
    Promise.all([loadRegionalDexes(), loadVersionExclusives()])
      .then(([dexData, exclData]) => {
        if (cancelled) return
        setRegionalDexes(dexData)
        setVersionExclusives(exclData)
      })
      .catch(() => {
        // 离线扩展数据异常时静默降级，仍基于 detail.distributions 做判定
      })
      .finally(() => {
        if (!cancelled) setVersionDataLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [versionInfo, regionalDexes, versionExclusives])

  // 当全局游玩版本切换时，若目标世代存在分布行，自动定位到该世代方便对照
  useEffect(() => {
    if (prevVersionIdRef.current === selectedVersionId) return
    prevVersionIdRef.current = selectedVersionId
    if (versionInfo && (availGenMap.get(versionInfo.gen)?.rows?.length ?? 0) > 0) {
      setSelectedAvailGen(versionInfo.gen)
    }
  }, [selectedVersionId, versionInfo, availGenMap])

  const versionEvaluation = useMemo(() => {
    if (!selectedVersionId || !versionInfo) return null
    return evaluateVersionAvailability(detail.id, activeForm.key, selectedVersionId, {
      regionalDexes,
      versionExclusives,
      detail,
    })
  }, [detail, activeForm.key, selectedVersionId, versionInfo, regionalDexes, versionExclusives])

  const collectionHubTarget = useMemo(() => {
    if (!versionEvaluation) return '/collection'
    if (
      (versionEvaluation.status === 'version-exclusive-counterpart' ||
        versionEvaluation.status === 'version-exclusive-own') &&
      versionEvaluation.exclusivePairId
    ) {
      return `/collection?tab=exclusives&pair=${encodeURIComponent(versionEvaluation.exclusivePairId)}`
    }
    if (versionEvaluation.dexMatches.length > 0) {
      return `/collection?tab=dex&dex=${encodeURIComponent(versionEvaluation.dexMatches[0].dexId)}`
    }
    if (versionInfo?.dexIds[0]) {
      return `/collection?tab=dex&dex=${encodeURIComponent(versionInfo.dexIds[0])}`
    }
    return '/collection'
  }, [versionEvaluation, versionInfo])

  const formKeyword = getFormFilterKeyword(activeForm)

  const matchingFormAvailCount = useMemo(() => {
    if (!formKeyword) return 0
    const kw = formKeyword.toLowerCase()
    let count = 0
    for (const g of availabilityByGen) {
      for (const row of g.rows ?? []) {
        const hay = [row.form, row.versions, row.location, row.method, row.note]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        if (hay.includes(kw)) count++
      }
    }
    return count
  }, [availabilityByGen, formKeyword])

  const flattenedAvailRows = useMemo(() => {
    const targetGens =
      selectedAvailGen === 0
        ? availabilityByGen
        : availabilityByGen.filter((g) => g.gen === selectedAvailGen)

    const q = availKeyword.trim().toLowerCase()
    const rows: Array<{
      gen: number
      genLabel: string
      form?: string
      versions: string
      location: string
      method: string
      note: string
      locSpans?: Array<string | [string, string]>
    }> = []

    for (const g of targetGens) {
      for (const row of g.rows ?? []) {
        const joined = [row.form, row.versions, row.location, row.method, row.note]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        if (q && !joined.includes(q)) continue
        rows.push({
          gen: g.gen,
          genLabel: g.genLabel || `第 ${g.gen} 世代`,
          ...row,
        })
      }
    }
    return rows
  }, [availabilityByGen, selectedAvailGen, availKeyword])

  const flavorGenMap = useMemo(() => {
    const map = new Map<number, (typeof flavorTextsByGen)[number]>()
    for (const item of flavorTextsByGen) map.set(item.gen, item)
    return map
  }, [flavorTextsByGen])

  const visibleFlavorGroups = useMemo(() => {
    if (selectedFlavorGen === 0) return flavorTextsByGen.filter((g) => g.entries?.length > 0)
    const found = flavorGenMap.get(selectedFlavorGen)
    return found ? [found] : []
  }, [flavorTextsByGen, flavorGenMap, selectedFlavorGen])

  const handleSpeakFlavor = async (key: string, versions: string, text: string) => {
    if (audioActivity.speaking && speakingKey === key) {
      stopSpeaking()
      setSpeakingKey(null)
      return
    }
    setSpeakingKey(key)
    try {
      await speakDexText(`${detail.nameZh}，${versions}图鉴记录。${text}`)
    } catch (err) {
      toast.warning('语音朗读不可用', {
        description: err instanceof Error ? err.message : '当前浏览器未提供中文语音引擎',
      })
    } finally {
      setSpeakingKey((curr) => (curr === key ? null : curr))
    }
  }

  const isFilteredByCurrentForm =
    Boolean(formKeyword) &&
    availKeyword.trim().toLowerCase() === formKeyword.toLowerCase()

  const statusStyle = versionEvaluation
    ? AVAILABILITY_STATUS_STYLE[versionEvaluation.status]
    : null

  return (
    <div className="flex flex-col gap-6">
      {/* 仅在选择了全局「当前游玩版本」时渲染：当前版本获取指引与非野生获取提示 */}
      {versionInfo && versionEvaluation && statusStyle && (
        <section
          aria-label={`当前游玩版本 ${versionInfo.name} 获取指引`}
          className={`flex flex-col gap-3 rounded-2xl border p-4 transition-colors ${statusStyle.cardClass}`}
          style={{
            borderLeftWidth: '4px',
            borderLeftColor: versionInfo.accentColor,
          }}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-2.5 py-0.5 text-xs font-semibold text-[var(--dex-text)]">
                  <span
                    aria-hidden
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: versionInfo.accentColor }}
                  />
                  <Gamepad2 className="size-3.5 text-[var(--dex-text-muted)]" />
                  当前游玩：《{versionInfo.name}》
                </span>
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusStyle.badgeClass}`}
                >
                  {statusStyle.badgeLabel}
                </span>
                {versionDataLoading && (
                  <span className="text-[11px] text-[var(--dex-text-muted)]">
                    正在核对版本限定与地区图鉴…
                  </span>
                )}
              </div>

              <div className="flex items-start gap-2">
                <span className="mt-0.5">{renderStatusIcon(versionEvaluation.status)}</span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-bold text-[var(--dex-text)] sm:text-base">
                    {versionEvaluation.headline}
                  </h2>
                  <p className="mt-0.5 text-xs leading-relaxed text-[var(--dex-text-muted)] sm:text-[13px]">
                    {versionEvaluation.description}
                  </p>
                </div>
              </div>
            </div>

            {/* 轻操作区：切换版本 / 前往收集中心 / 关闭版本过滤 */}
            <div className="flex flex-wrap items-center gap-1.5">
              <label className="sr-only" htmlFor="detail-version-switcher">
                切换当前游玩版本
              </label>
              <select
                id="detail-version-switcher"
                value={selectedVersionId ?? ''}
                onChange={(e) => setSelectedGameVersion(e.target.value || null)}
                aria-label="切换当前游玩版本"
                className="h-8 cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 text-xs font-medium text-[var(--dex-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
              >
                {VERSIONS_BY_GEN_GROUPS.map(([gen, list]) => (
                  <optgroup key={gen} label={`第 ${gen} 世代`}>
                    {list.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>

              <Link
                to={collectionHubTarget}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 text-xs font-semibold text-[var(--dex-text)] transition-colors hover:border-sky-400 hover:text-sky-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:hover:text-sky-300"
              >
                收集中心
                <ExternalLink className="size-3" />
              </Link>

              <button
                type="button"
                onClick={() => setSelectedGameVersion(null)}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 px-2.5 text-xs font-medium text-[var(--dex-text-muted)] transition-colors hover:border-rose-400 hover:text-rose-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:hover:text-rose-300"
                title="关闭全局游玩版本过滤"
              >
                <X className="size-3.5" />
                关闭过滤
              </button>
            </div>
          </div>

          {/* 收录地区图鉴编号与野生分布摘要胶囊 */}
          {(versionEvaluation.dexMatches.length > 0 ||
            versionEvaluation.locationSummaries.length > 0 ||
            versionEvaluation.exclusiveNote ||
            (versionEvaluation.counterpartVersions &&
              versionEvaluation.counterpartVersions.length > 0)) && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-black/8 pt-2.5 dark:border-white/10">
              {versionEvaluation.dexMatches.map((m) => (
                <Link
                  key={`${m.dexId}-${m.dexNumber}`}
                  to={`/collection?tab=dex&dex=${encodeURIComponent(m.dexId)}`}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-2.5 py-0.5 text-[11px] font-medium text-[var(--dex-text)] transition-colors hover:border-sky-400"
                >
                  <MapPin className="size-3 text-[var(--dex-text-muted)]" />
                  <span>{m.dexName}</span>
                  <span className="lg-num font-bold">#{String(m.dexNumber).padStart(3, '0')}</span>
                </Link>
              ))}

              {versionEvaluation.exclusiveNote && (
                <span className="inline-flex items-center rounded-full border border-black/10 bg-[var(--dex-panel-bg)]/80 px-2.5 py-0.5 text-[11px] font-medium text-[var(--dex-text)] dark:border-white/15">
                  限定备注：{versionEvaluation.exclusiveNote}
                </span>
              )}

              {versionEvaluation.counterpartVersions?.map((cv) => (
                <button
                  key={cv.id}
                  type="button"
                  onClick={() => setSelectedGameVersion(cv.id)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-amber-400/70 bg-white/85 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-500/50 dark:bg-slate-900/70 dark:text-amber-200 dark:hover:bg-amber-950/60"
                  title={`点击切换当前游玩版本为《${cv.name}》`}
                >
                  <span
                    aria-hidden
                    className="size-1.5 rounded-full"
                    style={{ backgroundColor: cv.color }}
                  />
                  切换查看《{cv.name}》
                </button>
              ))}

              {versionEvaluation.locationSummaries.slice(0, 3).map((loc, idx) => (
                <span
                  key={`${loc}-${idx}`}
                  className="inline-flex max-w-full items-center truncate rounded-full border border-sky-300/60 bg-[var(--dex-panel-bg)]/90 px-2.5 py-0.5 text-[11px] text-[var(--dex-text)] dark:border-sky-500/35"
                >
                  <LocationRichText
                    text={loc}
                    context={{ gen: versionInfo.gen, versionId: versionInfo.id }}
                    sourceContext={{
                      kind: 'pokemon',
                      id: detail.id,
                      nameZh: detail.nameZh,
                      versionId: versionInfo.id,
                      versions: versionInfo.name,
                      gen: versionInfo.gen,
                      detailText: loc,
                    }}
                  />
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 上半部：地区图鉴编号网格 */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
            <MapPin className="size-4 text-[var(--dex-text-muted)]" />
            各地区图鉴编号
          </h2>
          <span className="text-xs text-[var(--dex-text-muted)]">
            共收录 {dexList.length} 项地区编号
          </span>
        </div>

        {dexList.length > 0 ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
            {dexList.map((entry, idx) => {
              const isCurrentVersionDex =
                Boolean(entry.dexId) &&
                Boolean(versionInfo?.dexIds.includes(entry.dexId!))
              const cardClass = `group flex flex-col gap-1 rounded-2xl border px-3.5 py-2.5 transition-colors ${
                isCurrentVersionDex
                  ? 'border-sky-400/70 bg-sky-50/75 dark:border-sky-500/50 dark:bg-sky-950/35'
                  : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/50'
              } ${
                entry.dexId
                  ? 'hover:border-sky-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500'
                  : ''
              }`
              const cardStyle =
                isCurrentVersionDex && versionInfo
                  ? {
                      borderLeftWidth: '3px',
                      borderLeftColor: versionInfo.accentColor,
                    }
                  : undefined
              const cardInner = (
                <>
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="truncate text-xs font-medium text-[var(--dex-text-muted)]">
                      {entry.region}
                    </span>
                    {entry.subRegion && (
                      <span className="shrink-0 rounded-full bg-black/8 px-1.5 py-0.5 text-[10px] font-medium text-[var(--dex-text-muted)] dark:bg-white/10">
                        {entry.subRegion}
                      </span>
                    )}
                  </div>
                  <div className="flex items-baseline justify-between gap-1.5">
                    <span className="lg-num text-lg font-bold text-[var(--dex-text)]">
                      {entry.number}
                    </span>
                    {isCurrentVersionDex && versionInfo ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--dex-text)]">
                        <span
                          aria-hidden
                          className="size-1.5 rounded-full"
                          style={{ backgroundColor: versionInfo.accentColor }}
                        />
                        当前版本
                      </span>
                    ) : entry.dexId ? (
                      <ExternalLink
                        aria-hidden
                        className="size-3 shrink-0 text-[var(--dex-text-muted)] opacity-0 transition-opacity group-hover:opacity-80"
                      />
                    ) : null}
                  </div>
                </>
              )

              if (entry.dexId) {
                const dexLabel = entry.subRegion
                  ? `${entry.region}（${entry.subRegion}）`
                  : entry.region
                return (
                  <Link
                    key={`${entry.dexId}-${entry.number}-${idx}`}
                    to={`/collection?tab=dex&dex=${encodeURIComponent(entry.dexId)}`}
                    className={cardClass}
                    style={cardStyle}
                    title={`在收集中心查看 ${dexLabel}图鉴`}
                  >
                    {cardInner}
                  </Link>
                )
              }

              return (
                <div
                  key={`${entry.region}-${entry.subRegion ?? ''}-${entry.number}-${idx}`}
                  className={cardClass}
                  style={cardStyle}
                >
                  {cardInner}
                </div>
              )
            })}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-[var(--dex-border)] p-4 text-sm text-[var(--dex-text-muted)]">
            该宝可梦暂无地区图鉴收录编号。
          </div>
        )}
      </section>

      {/* 中间：第 1～9 世代野生栖息地与获得方式表 */}
      <section className="flex flex-col gap-3 border-t border-[var(--dex-border)] pt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-[var(--dex-text)]">
            历代野生栖息地与获得方式
          </h2>
          {isAndroid ? (
            <div className="relative w-full">
              <Search
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--dex-text-muted)]"
              />
              <input
                type="search"
                value={availKeyword}
                onChange={(e) => setAvailKeyword(e.target.value)}
                placeholder="过滤版本、地点、获取方式…"
                aria-label="过滤获得方式与地点"
                className="h-9 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] pr-8 pl-8 text-xs text-[var(--dex-text)] placeholder:text-[var(--dex-text-muted)] focus:border-[var(--dex-accent)] focus:outline-none"
              />
              {availKeyword && (
                <button
                  type="button"
                  aria-label="清除过滤词"
                  onClick={() => setAvailKeyword('')}
                  className="absolute top-1/2 right-1.5 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-[var(--dex-text-muted)]"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          ) : (
            <GlassInput
              size="md"
              value={availKeyword}
              onValueChange={(next) => setAvailKeyword(next)}
              placeholder="过滤版本、地点、获取方式…"
              clearLabel="清除过滤词"
              start={<Search className="size-4" />}
              className="w-full sm:w-64"
              aria-label="过滤获得方式与地点"
            />
          )}
        </div>

        {/* 若当前为非默认形态且表格中命中形态备注，提示支持一键筛选 */}
        {formKeyword && matchingFormAvailCount > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-sky-300/70 bg-sky-50/75 px-3.5 py-2 text-xs text-sky-950 dark:border-sky-700/70 dark:bg-sky-950/40 dark:text-sky-100">
            <span>
              检测到与「<strong className="font-semibold">{activeForm.name}</strong>」相关的{' '}
              <strong className="lg-num font-semibold">{matchingFormAvailCount}</strong> 条获得方式记录
            </span>
            <button
              type="button"
              onClick={() => {
                if (isFilteredByCurrentForm) {
                  setAvailKeyword('')
                } else {
                  setSelectedAvailGen(0)
                  setAvailKeyword(formKeyword)
                }
              }}
              className="shrink-0 cursor-pointer rounded-full border border-sky-400/80 bg-white/90 px-2.5 py-0.5 font-semibold text-sky-800 hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:border-sky-600 dark:bg-slate-900/80 dark:text-sky-200 dark:hover:bg-sky-900/60"
            >
              {isFilteredByCurrentForm ? '查看全部记录' : '仅看该形态'}
            </button>
          </div>
        )}

        {/* 世代快捷切换条（1～9 代 + 全部） */}
        <div
          className={
            isAndroid
              ? 'android-no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5'
              : 'flex flex-wrap items-center gap-1.5'
          }
          role="group"
          aria-label="选择获得方式世代"
        >
          <button
            type="button"
            onClick={() => setSelectedAvailGen(0)}
            className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
              isAndroid ? 'h-8 shrink-0' : ''
            } ${
              selectedAvailGen === 0
                ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-red-400'
            }`}
          >
            {isAndroid ? '全部' : '全部有记录'}
          </button>
          {GENERATIONS.map((g) => {
            const count = availGenMap.get(g.gen)?.rows?.length ?? 0
            const active = selectedAvailGen === g.gen
            return (
              <button
                key={g.gen}
                type="button"
                onClick={() => setSelectedAvailGen(g.gen)}
                className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                  isAndroid ? 'h-8 shrink-0' : ''
                } ${
                  active
                    ? 'border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                    : count > 0
                      ? 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-sky-400'
                      : 'border-dashed border-[var(--dex-border)] bg-transparent text-[var(--dex-text-muted)] opacity-70 hover:opacity-100'
                }`}
              >
                {g.shortLabel}
                {count > 0 && <span className="ml-1 opacity-75">({count})</span>}
              </button>
            )
          })}
        </div>

        {/* 高可读获得方式表格（超长结果默认折叠前 60 行，避免百行长表拖慢滚动） */}
        {flattenedAvailRows.length > 0 ? (() => {
          const COLLAPSE_LIMIT = 60
          const shouldCollapse =
            !availKeyword.trim() &&
            !availExpandedAll &&
            flattenedAvailRows.length > COLLAPSE_LIMIT
          const visibleAvailRows = shouldCollapse
            ? flattenedAvailRows.slice(0, COLLAPSE_LIMIT)
            : flattenedAvailRows
          return (
          <div className="flex flex-col gap-2">
          <div className="dex-table-scroll dex-scroll rounded-2xl border border-[var(--dex-border)]">
            <table className="w-full min-w-[600px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/80 text-xs font-semibold text-[var(--dex-text-muted)]">
                  {selectedAvailGen === 0 && <th className="px-3 py-2.5 whitespace-nowrap">世代</th>}
                  <th className="px-3 py-2.5 whitespace-nowrap">形态</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">游戏版本</th>
                  <th className="px-3 py-2.5">具体地点</th>
                  <th className="px-3 py-2.5">获取方式</th>
                  <th className="px-3 py-2.5">条件备注</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dex-border)]">
                {visibleAvailRows.map((row, idx) => {
                  const isCurrentVersionRow =
                    versionInfo !== null &&
                    matchesAvailabilityVersion(row.versions, versionInfo, row.gen)
                  return (
                    <tr
                      key={`${row.gen}-${row.versions}-${idx}`}
                      className={
                        isCurrentVersionRow
                          ? 'bg-sky-50/75 hover:bg-sky-100/70 dark:bg-sky-950/35 dark:hover:bg-sky-950/55'
                          : 'bg-[var(--dex-panel-bg)] hover:bg-[var(--dex-panel-subtle)]/40'
                      }
                      style={
                        isCurrentVersionRow && versionInfo
                          ? {
                              boxShadow: `inset 3px 0 0 0 ${versionInfo.accentColor}`,
                            }
                          : undefined
                      }
                    >
                      {selectedAvailGen === 0 && (
                        <td className="px-3 py-2.5 text-xs font-medium whitespace-nowrap text-[var(--dex-text-muted)]">
                          第 {row.gen} 代
                        </td>
                      )}
                      <td className="px-3 py-2.5 text-xs whitespace-nowrap text-[var(--dex-text-muted)]">
                        {row.form || '常规'}
                      </td>
                      <td className="px-3 py-2.5 text-xs font-semibold text-[var(--dex-text)]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{row.versions || '—'}</span>
                          {isCurrentVersionRow && versionInfo && (
                            <span
                              className="inline-flex items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--dex-text)]"
                            >
                              <span
                                aria-hidden
                                className="size-1.5 rounded-full"
                                style={{ backgroundColor: versionInfo.accentColor }}
                              />
                              当前版本
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-[var(--dex-text)]">
                        {row.location ? (
                          <LocationRichText
                            text={row.location}
                            spans={row.locSpans}
                            context={{
                              gen: row.gen,
                              versions: row.versions,
                              versionId: isCurrentVersionRow ? versionInfo?.id : undefined,
                            }}
                            sourceContext={{
                              kind: 'pokemon',
                              id: detail.id,
                              nameZh: detail.nameZh,
                              versionId: isCurrentVersionRow ? versionInfo?.id : undefined,
                              versions: row.versions,
                              gen: row.gen,
                              detailText: [row.method, row.note].filter(Boolean).join(' · ') || undefined,
                            }}
                          />
                        ) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-[var(--dex-text)]">
                        {row.method || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-[var(--dex-text-muted)]">
                        {row.note || '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {!availKeyword.trim() && flattenedAvailRows.length > COLLAPSE_LIMIT && (
            <button
              type="button"
              onClick={() => setAvailExpandedAll((prev) => !prev)}
              className="cursor-pointer self-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-4 py-1 text-xs font-semibold text-[var(--dex-text)] transition-colors hover:border-[var(--dex-accent)] hover:text-[var(--dex-accent)]"
            >
              {availExpandedAll
                ? '收起超长分布表（仅显示前 60 行）'
                : `展开全部 ${flattenedAvailRows.length} 条记录（还有 ${flattenedAvailRows.length - COLLAPSE_LIMIT} 条）`}
            </button>
          )}
          </div>
          )
        })() : (
          <div className="rounded-2xl border border-dashed border-[var(--dex-border)] p-5 text-center text-sm text-[var(--dex-text-muted)]">
            {availKeyword.trim()
              ? '没有匹配该关键词的栖息地或获得方式记录。'
              : selectedAvailGen === 0
                ? '该宝可梦暂无分布与获得方式记录。'
                : `第 ${selectedAvailGen} 世代暂无此宝可梦的获得方式记录。`}
          </div>
        )}
      </section>

      {/* 下半部：历代官方图鉴词条 */}
      <section className="flex flex-col gap-3 border-t border-[var(--dex-border)] pt-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
            <BookOpen className="size-4 text-[var(--dex-text-muted)]" />
            历代官方图鉴介绍
          </h2>
          <span
            className={`text-xs ${
              speechAvailable
                ? 'text-[var(--dex-text-muted)]'
                : 'font-medium text-amber-700 dark:text-amber-300'
            }`}
          >
            {speechAvailable
              ? '点击条目右侧可中文朗读'
              : `朗读不可用：${speechDisabledReason}`}
          </span>
        </div>

        {!speechAvailable && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-amber-300/75 bg-amber-50/75 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/30 dark:text-amber-200"
          >
            <Info className="size-3.5 shrink-0 text-amber-600 dark:text-amber-300" />
            <span>语音朗读按钮已禁用：{speechDisabledReason}</span>
          </div>
        )}

        <div
          className={
            isAndroid
              ? 'android-no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5'
              : 'flex flex-wrap items-center gap-1.5'
          }
          role="group"
          aria-label="选择图鉴介绍世代"
        >
          <button
            type="button"
            onClick={() => setSelectedFlavorGen(0)}
            className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
              isAndroid ? 'h-8 shrink-0' : ''
            } ${
              selectedFlavorGen === 0
                ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-red-400'
            }`}
          >
            全部展开
          </button>
          {GENERATIONS.map((g) => {
            const count = flavorGenMap.get(g.gen)?.entries?.length ?? 0
            if (count === 0) return null
            const active = selectedFlavorGen === g.gen
            return (
              <button
                key={g.gen}
                type="button"
                onClick={() => setSelectedFlavorGen(g.gen)}
                className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                  isAndroid ? 'h-8 shrink-0' : ''
                } ${
                  active
                    ? 'border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-sky-400'
                }`}
              >
                {g.shortLabel}
              </button>
            )
          })}
        </div>

        {visibleFlavorGroups.length > 0 ? (
          <div className="flex flex-col gap-3">
            {visibleFlavorGroups.map((group) => (
              <div
                key={group.gen}
                className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 p-3.5"
              >
                <div className="text-xs font-bold tracking-wide text-[var(--dex-text-muted)]">
                  {group.genLabel || `第 ${group.gen} 世代`}
                </div>
                <div className="flex flex-col gap-2">
                  {(group.entries ?? []).map((entry, idx) => {
                    const key = `${group.gen}-${idx}`
                    const isThisSpeaking = audioActivity.speaking && speakingKey === key
                    return (
                      <div
                        key={key}
                        className="flex flex-col justify-between gap-2.5 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3 sm:flex-row sm:items-start"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="inline-block rounded-full bg-black/6 px-2 py-0.5 text-[11px] font-semibold text-[var(--dex-text-muted)] dark:bg-white/10">
                            {entry.versions || '图鉴记录'}
                          </span>
                          <p className="mt-1.5 text-sm leading-relaxed text-[var(--dex-text)]">
                            {entry.text}
                          </p>
                        </div>
                        {isAndroid ? (
                          <button
                            type="button"
                            disabled={!speechAvailable}
                            title={!speechAvailable ? speechDisabledReason : undefined}
                            onClick={() =>
                              void handleSpeakFlavor(key, entry.versions || '图鉴', entry.text)
                            }
                            aria-label={
                              !speechAvailable
                                ? `朗读不可用：${speechDisabledReason}`
                                : isThisSpeaking
                                  ? '停止朗读该条图鉴介绍'
                                  : `朗读${entry.versions || '该版本'}图鉴介绍`
                            }
                            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 self-start rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 text-xs font-semibold whitespace-nowrap text-[var(--dex-text)] active:scale-95 disabled:opacity-45"
                          >
                            {isThisSpeaking ? (
                              <Square className="size-3.5 shrink-0" />
                            ) : (
                              <Volume2 className="size-3.5 shrink-0" />
                            )}
                            <span>{isThisSpeaking ? '停止' : '朗读'}</span>
                          </button>
                        ) : (
                          <GlassButton
                            size="sm"
                            disabled={!speechAvailable}
                            title={!speechAvailable ? speechDisabledReason : undefined}
                            icon={isThisSpeaking ? <Square /> : <Volume2 />}
                            iconPosition="start"
                            className="shrink-0 self-start"
                            onClick={() =>
                              void handleSpeakFlavor(key, entry.versions || '图鉴', entry.text)
                            }
                            aria-label={
                              !speechAvailable
                                ? `朗读不可用：${speechDisabledReason}`
                                : isThisSpeaking
                                  ? '停止朗读该条图鉴介绍'
                                  : `朗读${entry.versions || '该版本'}图鉴介绍`
                            }
                          >
                            {isThisSpeaking ? '停止' : '朗读'}
                          </GlassButton>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-[var(--dex-border)] p-4 text-sm text-[var(--dex-text-muted)]">
            该词条暂无官方图鉴介绍记录。
          </div>
        )}
      </section>
    </div>
  )
}
