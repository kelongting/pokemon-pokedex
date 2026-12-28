import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowLeftRight, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react'
import { AndroidFilterSheet } from '@/components/AndroidFilterSheet'
import { GlassButton } from '@/components/liquid-glass'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { useAbilityDialog } from '@/components/AbilityDetailDialog'
import { AudioControls } from '@/components/AudioControls'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { useTrainerProgress } from '@/hooks/useTrainerProgress'
import { useBackHandler } from '@/lib/backHandler'
import { loadPokemonDetail } from '@/lib/dataLoader'
import { isAndroidApp } from '@/lib/platform'
import {
  buildFormDetailUrl,
  getSpeciesForms,
  normalizePokemonSearchText,
  searchPokemonForms,
  type PokemonFormEntry,
} from '@/lib/pokemonSearch'
import { ALL_TYPES, getEffectivenessStyle, getTypeStyle } from '@/lib/typeColors'
import type {
  PokemonAbilityGroup,
  PokemonBaseStats,
  PokemonDetail,
  PokemonFormKind,
  PokemonFormProfile,
  PokemonIndexItem,
  PokemonTypeZh,
} from '@/types/pokemon'

interface ComparePageProps {
  items: PokemonIndexItem[]
}

const STAT_META = [
  { key: 'hp', label: 'HP' },
  { key: 'atk', label: '攻击' },
  { key: 'def', label: '防御' },
  { key: 'spa', label: '特攻' },
  { key: 'spd', label: '特防' },
  { key: 'spe', label: '速度' },
] as const

const FEATURED_IDS = [1, 4, 6, 7, 25, 38, 94, 133, 149, 150, 248, 384, 445, 448, 658, 700, 778, 887, 906, 1007, 1008, 1025]

function getFormKindBadge(kind: PokemonFormKind): string | null {
  switch (kind) {
    case 'mega':
      return '超级进化'
    case 'gmax':
      return '超极巨化'
    case 'primal':
      return '原始回归'
    case 'regional':
      return '地区形态'
    case 'form':
      return '形态变化'
    default:
      return null
  }
}

function getFormPillLabel(
  speciesName: string,
  formName: string,
  isDefault: boolean,
  defaultFormName?: string,
): string {
  if (isDefault) {
    return defaultFormName && defaultFormName !== speciesName ? defaultFormName : '默认形态'
  }
  const clean = formName.trim()
  if (!clean || clean === speciesName) return '特殊形态'
  return clean
}

function normalizeLabel(raw: string): string {
  return normalizePokemonSearchText(raw)
}

function matchBestSetIndex(
  labels: string[],
  explicitIdx: number | undefined,
  formKey: string,
  formName: string,
  formTypes: PokemonTypeZh[],
  matchTypes = false,
): number {
  if (labels.length === 0) return 0
  if (
    typeof explicitIdx === 'number' &&
    Number.isInteger(explicitIdx) &&
    explicitIdx >= 0 &&
    explicitIdx < labels.length
  ) {
    return explicitIdx
  }

  if (formKey !== 'default' && formName) {
    const cleanName = normalizeLabel(formName.replace(/的样子|形态$/g, ''))
    if (cleanName) {
      const hitIdx = labels.findIndex((label) => {
        const cleanLabel = normalizeLabel(label)
        return Boolean(cleanLabel) && (cleanLabel.includes(cleanName) || cleanName.includes(cleanLabel))
      })
      if (hitIdx >= 0) return hitIdx
    }
    if (matchTypes && formTypes.length > 0) {
      const typeIdx = labels.findIndex((label) =>
        formTypes.every((t) => label.includes(t)),
      )
      if (typeIdx >= 0) return typeIdx
    }
  }
  return 0
}

function groupProfileAbilities(
  list: PokemonFormProfile['abilitiesDetail'] | undefined,
): PokemonAbilityGroup | null {
  if (!Array.isArray(list)) return null
  const normal: string[] = []
  const hidden: string[] = []
  for (const ab of list) {
    const name = ab.name?.trim()
    if (!name || name === '未知') continue
    if (ab.isHidden) {
      if (!hidden.includes(name)) hidden.push(name)
    } else if (!normal.includes(name)) {
      normal.push(name)
    }
  }
  return { normal, hidden }
}

interface CompareFormOption {
  key: string
  isDefault: boolean
  name: string
  pillLabel: string
  displayName: string
  kind: PokemonFormKind
  mediaId: number
  types: PokemonTypeZh[]
  indexBaseStats: PokemonBaseStats
  indexAbilities: PokemonAbilityGroup
  profile?: PokemonFormProfile
}

interface ResolvedCompareSide {
  item: PokemonIndexItem
  detail: PokemonDetail | null
  forms: CompareFormOption[]
  activeForm: CompareFormOption
  activeFormKey: string | null
  displayName: string
  mediaId: number
  types: PokemonTypeZh[]
  baseStats: PokemonBaseStats
  abilities: PokemonAbilityGroup
  effectiveness: Record<string, number> | null
  effectivenessLabel: string | null
  category: string
  height: string
  weight: string
  catchRate: string
  genderRatio: string
  eggGroups: string[]
  hatchCycles: string
  evYield: string
  expAt100: string
}

function buildCompareDisplayName(speciesName: string, formName: string, isDefault: boolean): string {
  if (isDefault) return speciesName
  const clean = formName.trim()
  if (!clean || clean === speciesName) return speciesName
  if (clean.includes(speciesName)) return clean
  const regionalMatch = clean.match(/^(阿罗拉|伽勒尔|洗翠|帕底亚)的样子(?:\s*(.+))?$/)
  if (regionalMatch) {
    const [, region, sub] = regionalMatch
    return sub ? `${region}${speciesName}（${sub.trim()}）` : `${region}${speciesName}`
  }
  if (clean === '超极巨化的样子') return `超极巨化${speciesName}`
  return `${speciesName}（${clean}）`
}

function resolveCompareSide(
  item: PokemonIndexItem | null,
  rawDetail: PokemonDetail | null,
  requestedFormKey: string | null,
): ResolvedCompareSide | null {
  if (!item) return null
  const detail = rawDetail && rawDetail.id === item.id ? rawDetail : null
  const indexForms = getSpeciesForms(item)
  const indexFormByKey = new Map<string, PokemonFormEntry>()
  for (const f of indexForms) {
    indexFormByKey.set(f.formKey, f)
  }

  let options: CompareFormOption[]
  if (detail?.forms && detail.forms.length > 0) {
    const defaultProfileKey = detail.forms[0].key || 'default'
    options = detail.forms.map((profile, idx) => {
      const key = profile.key || (idx === 0 ? 'default' : `form-${idx}`)
      const isDefault = idx === 0 || key === 'default' || key === defaultProfileKey
      const idxForm = indexFormByKey.get(isDefault ? 'default' : key) ?? indexForms[0]
      const formName = profile.name || (isDefault ? item.defaultFormName || item.nameZh : `形态 ${idx + 1}`)
      return {
        key,
        isDefault,
        name: formName,
        pillLabel: getFormPillLabel(item.nameZh, formName, isDefault, item.defaultFormName),
        displayName: isDefault
          ? item.nameZh
          : idxForm && !idxForm.isDefault
            ? idxForm.displayName
            : buildCompareDisplayName(item.nameZh, formName, false),
        kind: profile.kind || (isDefault ? 'default' : 'form'),
        mediaId:
          typeof profile.mediaId === 'number' && Number.isFinite(profile.mediaId) && profile.mediaId > 0
            ? profile.mediaId
            : idxForm.mediaId,
        types: profile.types?.length ? profile.types : idxForm.types,
        indexBaseStats: idxForm.baseStats,
        indexAbilities: idxForm.abilities,
        profile,
      }
    })
  } else {
    options = indexForms.map((f) => ({
      key: f.formKey,
      isDefault: f.isDefault,
      name: f.formName,
      pillLabel: getFormPillLabel(item.nameZh, f.formName, f.isDefault, item.defaultFormName),
      displayName: f.displayName,
      kind: f.formKind,
      mediaId: f.mediaId,
      types: f.types,
      indexBaseStats: f.baseStats,
      indexAbilities: f.abilities,
    }))
  }

  const cleanRequested = requestedFormKey?.trim() || null
  const activeForm =
    (cleanRequested && cleanRequested !== 'default'
      ? options.find((f) => f.key === cleanRequested)
      : null) ?? options[0]

  // 种族值：优先取详情页与形态绑定的 baseStatsSets[baseStatsIndex]，回退总索引形态独立种族值
  let baseStats: PokemonBaseStats = activeForm.indexBaseStats
  const statsSets = detail?.battle?.baseStatsSets ?? []
  if (statsSets.length > 0) {
    const statIdx = matchBestSetIndex(
      statsSets.map((s) => s.label || ''),
      activeForm.profile?.baseStatsIndex,
      activeForm.isDefault ? 'default' : activeForm.key,
      activeForm.name,
      activeForm.types,
    )
    const matchedStats = statsSets[statIdx]
    if (matchedStats) {
      const total =
        matchedStats.total ||
        matchedStats.hp +
          matchedStats.atk +
          matchedStats.def +
          matchedStats.spa +
          matchedStats.spd +
          matchedStats.spe
      baseStats = {
        hp: matchedStats.hp,
        atk: matchedStats.atk,
        def: matchedStats.def,
        spa: matchedStats.spa,
        spd: matchedStats.spd,
        spe: matchedStats.spe,
        total,
      }
    }
  }

  // 18 属性防御倍率：按 activeForm.profile.typeEffIndex 精确联动
  let effectiveness: Record<string, number> | null = null
  let effectivenessLabel: string | null = null
  const effSets = detail?.battle?.typeEffectivenessSets ?? []
  if (effSets.length > 0) {
    const effIdx = matchBestSetIndex(
      effSets.map((s) => s.label || ''),
      activeForm.profile?.typeEffIndex,
      activeForm.isDefault ? 'default' : activeForm.key,
      activeForm.name,
      activeForm.types,
      true,
    )
    const matchedEff = effSets[effIdx] ?? effSets[0]
    if (matchedEff) {
      effectiveness = matchedEff.multipliers ?? null
      effectivenessLabel = matchedEff.label || null
    }
  }

  // 形态专属特性（普通 / 隐藏清晰分离）
  const abilities =
    groupProfileAbilities(activeForm.profile?.abilitiesDetail) ?? activeForm.indexAbilities

  const p = activeForm.profile
  const fallbackProfile = detail?.profile

  return {
    item,
    detail,
    forms: options,
    activeForm,
    activeFormKey: activeForm.isDefault ? null : activeForm.key,
    displayName: activeForm.displayName,
    mediaId: activeForm.mediaId,
    types: activeForm.types,
    baseStats,
    abilities,
    effectiveness,
    effectivenessLabel,
    category: p?.category || item.category || '—',
    height: p?.height || fallbackProfile?.height || '—',
    weight: p?.weight || fallbackProfile?.weight || '—',
    catchRate: p?.catchRate || fallbackProfile?.catchRate || '—',
    genderRatio: p?.genderRatio || fallbackProfile?.genderRatio || item.genderRatio || '—',
    eggGroups: p?.eggGroups?.length
      ? p.eggGroups
      : fallbackProfile?.eggGroups?.length
        ? fallbackProfile.eggGroups
        : item.eggGroups ?? [],
    hatchCycles: p?.hatchCycles || fallbackProfile?.hatchCycles || '—',
    evYield: p?.evYield || fallbackProfile?.evYield || '—',
    expAt100: p?.expAt100 || fallbackProfile?.expAt100 || '—',
  }
}

interface SlotPickerProps {
  slotLabel: string
  selectedId: number | null
  selectedDisplayName: string | null
  items: PokemonIndexItem[]
  onSelect: (id: number | null, formKey?: string | null) => void
}

function SlotPicker({
  slotLabel,
  selectedId,
  selectedDisplayName,
  items,
  onSelect,
}: SlotPickerProps) {
  const [query, setQuery] = useState('')

  useBackHandler(
    query.trim().length > 0,
    () => {
      setQuery('')
      return true
    },
    { priority: 8, id: `compare-slot-search-${slotLabel}` },
  )

  const selected = useMemo(
    () => (selectedId ? items.find((p) => p.id === selectedId) ?? null : null),
    [items, selectedId],
  )

  const matched = useMemo(() => {
    if (!query.trim()) return []
    return searchPokemonForms(items, query, { limit: 10 })
  }, [items, query])

  const quickOptions = useMemo(() => {
    const featured = items.filter((p) => FEATURED_IDS.includes(p.id))
    const pool = featured.length > 0 ? featured : items.slice(0, 20)
    if (selected && !pool.some((p) => p.id === selected.id)) {
      return [
        { value: String(selected.id), label: `${selected.dexNumber} ${selected.nameZh}` },
        ...pool.map((p) => ({ value: String(p.id), label: `${p.dexNumber} ${p.nameZh}` })),
      ]
    }
    return pool.map((p) => ({ value: String(p.id), label: `${p.dexNumber} ${p.nameZh}` }))
  }, [items, selected])

  const handlePickEntry = (entry: PokemonFormEntry) => {
    onSelect(entry.id, entry.isDefault ? null : entry.formKey)
    setQuery('')
  }

  return (
    <div className="flex flex-col gap-2.5 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-xs font-semibold tracking-wider text-[var(--dex-text-muted)]">
            {slotLabel}
          </span>
          {selectedDisplayName && (
            <span className="truncate rounded-full bg-black/[0.05] px-2 py-0.5 text-[11px] font-semibold text-[var(--dex-text)] dark:bg-white/[0.08]">
              {selectedDisplayName}
            </span>
          )}
        </div>
        {selected && (
          <button
            type="button"
            onClick={() => onSelect(null)}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-xs text-[var(--dex-text-muted)] hover:bg-black/5 hover:text-[var(--dex-text)] dark:hover:bg-white/5"
          >
            <X className="size-3" />
            清除
          </button>
        )}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setQuery('')
              } else if (e.key === 'Enter' && matched.length > 0) {
                e.preventDefault()
                handlePickEntry(matched[0].entry)
              }
            }}
            placeholder="搜物种 / 具体形态（如 超级喷火龙 X、阿罗拉九尾）"
            aria-label={`${slotLabel}搜索宝可梦或形态`}
            className="h-12 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-4 pl-10 text-sm outline-none placeholder:text-[var(--dex-text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
          />
        </div>

        <GlassSelect
          label={`${slotLabel}快捷选择`}
          placeholder="热门快捷选"
          options={quickOptions}
          value={selectedId ? String(selectedId) : null}
          onValueChange={(val) => onSelect(val ? Number(val) : null, null)}
          className="w-full sm:w-44 [&>*:first-child]:sr-only"
        />
      </div>

      {query.trim().length > 0 && (
        matched.length > 0 ? (
          <ul className="dex-scroll flex max-h-72 flex-col divide-y divide-[var(--dex-border)]/70 overflow-y-auto rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]">
            {matched.map(({ entry }) => {
              const kindBadge = getFormKindBadge(entry.formKind)
              return (
                <li key={`${entry.id}:${entry.formKey}`}>
                  <button
                    type="button"
                    onClick={() => handlePickEntry(entry)}
                    className="flex w-full cursor-pointer items-center justify-between gap-2.5 px-3 py-2 text-left text-sm hover:bg-black/5 dark:hover:bg-white/5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <MediaImage
                        id={entry.mediaId}
                        fallbackId={entry.id}
                        variant="artwork"
                        alt={entry.displayName}
                        className="size-9 shrink-0 rounded-xl bg-[var(--dex-panel-bg)] p-0.5"
                        eager
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="lg-num font-mono text-[11px] text-[var(--dex-text-muted)]">
                            {entry.dexNumber}
                          </span>
                          <span className="truncate font-semibold text-[var(--dex-text)]">
                            {entry.displayName}
                          </span>
                          {kindBadge && (
                            <span className="shrink-0 rounded-full border border-sky-300/70 bg-sky-50 px-1.5 py-0 text-[10px] font-medium text-sky-800 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200">
                              {kindBadge}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--dex-text-muted)]">
                          <span className="truncate">{entry.nameEn}</span>
                          <span className="lg-num shrink-0">种族 {entry.baseStats.total}</span>
                        </div>
                      </div>
                    </div>
                    <span className="flex shrink-0 items-center gap-1">
                      {entry.types.map((t) => (
                        <TypeBadge key={t} type={t} size="sm" />
                      ))}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <div className="rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 px-3 py-3 text-center text-xs text-[var(--dex-text-muted)]">
            未找到匹配宝可梦或形态，试试输入「超级喷火龙 X」「阿罗拉九尾」或全国编号。
          </div>
        )
      )}
    </div>
  )
}

export function ComparePage({ items }: ComparePageProps) {
  const {
    compareIds,
    compareForms,
    setCompareSlot,
    setCompareForm,
    swapCompare,
    clearCompare,
  } = useTrainerProgress()
  const { openAbility } = useAbilityDialog()
  const leftId = compareIds[0] ?? null
  const rightId = compareIds[1] ?? null
  const leftFormKey = leftId ? compareForms[0] ?? null : null
  const rightFormKey = rightId ? compareForms[1] ?? null : null

  const [leftDetail, setLeftDetail] = useState<PokemonDetail | null>(null)
  const [rightDetail, setRightDetail] = useState<PokemonDetail | null>(null)
  const [androidPickerSlot, setAndroidPickerSlot] = useState<0 | 1 | null>(null)
  const [androidPickerQuery, setAndroidPickerQuery] = useState('')
  const isAndroid = isAndroidApp()

  const leftIndex = useMemo(
    () => (leftId ? items.find((p) => p.id === leftId) ?? null : null),
    [items, leftId],
  )
  const rightIndex = useMemo(
    () => (rightId ? items.find((p) => p.id === rightId) ?? null : null),
    [items, rightId],
  )

  useEffect(() => {
    let cancelled = false
    if (!leftId) {
      setLeftDetail(null)
      return
    }
    void loadPokemonDetail(leftId)
      .then((d) => {
        if (!cancelled) setLeftDetail(d)
      })
      .catch(() => {
        if (!cancelled) setLeftDetail(null)
      })
    return () => {
      cancelled = true
    }
  }, [leftId])

  useEffect(() => {
    let cancelled = false
    if (!rightId) {
      setRightDetail(null)
      return
    }
    void loadPokemonDetail(rightId)
      .then((d) => {
        if (!cancelled) setRightDetail(d)
      })
      .catch(() => {
        if (!cancelled) setRightDetail(null)
      })
    return () => {
      cancelled = true
    }
  }, [rightId])

  const leftSide = useMemo(
    () => resolveCompareSide(leftIndex, leftDetail, leftFormKey),
    [leftIndex, leftDetail, leftFormKey],
  )
  const rightSide = useMemo(
    () => resolveCompareSide(rightIndex, rightDetail, rightFormKey),
    [rightIndex, rightDetail, rightFormKey],
  )

  const leftEff = leftSide?.effectiveness ?? null
  const rightEff = rightSide?.effectiveness ?? null

  const androidPickerMatches = useMemo(() => {
    if (!isAndroid || androidPickerSlot === null) return [] as PokemonFormEntry[]
    if (androidPickerQuery.trim()) {
      return searchPokemonForms(items, androidPickerQuery, { limit: 16 }).map((hit) => hit.entry)
    }
    const featured = items.filter((p) => FEATURED_IDS.includes(p.id))
    const pool = featured.length > 0 ? featured : items.slice(0, 20)
    return pool.map((p) => getSpeciesForms(p)[0]).filter((x): x is PokemonFormEntry => Boolean(x))
  }, [isAndroid, androidPickerSlot, androidPickerQuery, items])

  const androidFeaturedPool = useMemo(() => {
    if (!isAndroid) return [] as PokemonIndexItem[]
    const featured = items.filter((p) => FEATURED_IDS.includes(p.id))
    return (featured.length > 0 ? featured : items.slice(0, 12)).slice(0, 12)
  }, [isAndroid, items])

  const renderAbilitiesCell = (
    abilities: PokemonAbilityGroup | undefined,
    align: 'left' | 'right',
  ) => {
    const normalList = (abilities?.normal ?? []).filter((a) => Boolean(a) && a !== '未知')
    const hiddenList = (abilities?.hidden ?? []).filter((a) => Boolean(a) && a !== '未知')
    if (normalList.length === 0 && hiddenList.length === 0) return '—'
    return (
      <div
        className={`flex flex-wrap gap-1.5 ${align === 'right' ? 'justify-end' : 'justify-start'}`}
      >
        {normalList.map((ab) => (
          <button
            key={`n-${ab}`}
            type="button"
            onClick={() => openAbility(ab)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-sky-300/80 bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-800 hover:bg-sky-100 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25"
            aria-label={`查看普通特性 ${ab} 详情`}
          >
            <span>{ab}</span>
            <span className="rounded bg-sky-200/70 px-1 py-0 text-[9px] font-semibold text-sky-900 dark:bg-sky-400/25 dark:text-sky-100">
              普通
            </span>
          </button>
        ))}
        {hiddenList.map((ab) => (
          <button
            key={`h-${ab}`}
            type="button"
            onClick={() => openAbility(ab)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-violet-300/85 bg-violet-50 px-2.5 py-0.5 text-xs font-medium text-violet-900 hover:bg-violet-100 dark:border-violet-500/45 dark:bg-violet-500/18 dark:text-violet-200 dark:hover:bg-violet-500/28"
            aria-label={`查看隐藏特性 ${ab} 详情`}
          >
            <span>{ab}</span>
            <span className="rounded bg-violet-200/80 px-1 py-0 text-[9px] font-semibold text-violet-900 dark:bg-violet-400/30 dark:text-violet-100">
              隐藏
            </span>
          </button>
        ))}
      </div>
    )
  }

  const profileRows: Array<{ label: string; left: ReactNode; right: ReactNode }> = [
    {
      label: '全国编号',
      left: leftSide?.item.dexNumber ?? '—',
      right: rightSide?.item.dexNumber ?? '—',
    },
    {
      label: '当前形态',
      left: leftSide?.activeForm.pillLabel ?? '—',
      right: rightSide?.activeForm.pillLabel ?? '—',
    },
    {
      label: '首次登场',
      left: leftSide?.item.originRegion ?? '—',
      right: rightSide?.item.originRegion ?? '—',
    },
    {
      label: '分类',
      left: leftSide?.category ?? '—',
      right: rightSide?.category ?? '—',
    },
    {
      label: '专属特性',
      left: renderAbilitiesCell(leftSide?.abilities, 'right'),
      right: renderAbilitiesCell(rightSide?.abilities, 'left'),
    },
    { label: '身高', left: leftSide?.height || '—', right: rightSide?.height || '—' },
    { label: '体重', left: leftSide?.weight || '—', right: rightSide?.weight || '—' },
    { label: '捕获率', left: leftSide?.catchRate || '—', right: rightSide?.catchRate || '—' },
    {
      label: '性别比例',
      left: leftSide?.genderRatio || '—',
      right: rightSide?.genderRatio || '—',
    },
    {
      label: '蛋群',
      left: leftSide?.eggGroups.length ? leftSide.eggGroups.join(' / ') : '—',
      right: rightSide?.eggGroups.length ? rightSide.eggGroups.join(' / ') : '—',
    },
    {
      label: '孵化周期',
      left: leftSide?.hatchCycles || '—',
      right: rightSide?.hatchCycles || '—',
    },
    {
      label: '基础点数',
      left: leftSide?.evYield || '—',
      right: rightSide?.evYield || '—',
    },
    {
      label: '100级经验',
      left: leftSide?.expAt100 || '—',
      right: rightSide?.expAt100 || '—',
    },
  ]

  if (isAndroid) {
    const handleOpenAndroidPicker = (slotIdx: 0 | 1) => {
      setAndroidPickerSlot(slotIdx)
      setAndroidPickerQuery('')
    }

    const handleAndroidPickEntry = (entry: PokemonFormEntry) => {
      if (androidPickerSlot === null) return
      setCompareSlot(androidPickerSlot, entry.id, entry.isDefault ? null : entry.formKey)
      setAndroidPickerSlot(null)
      setAndroidPickerQuery('')
    }

    const handleQuickAssignPokemon = (pokemonId: number) => {
      if (!leftId) {
        setCompareSlot(0, pokemonId, null)
      } else if (!rightId) {
        setCompareSlot(1, pokemonId, null)
      } else {
        setCompareSlot(1, pokemonId, null)
      }
    }

    const renderCompactSlot = (
      side: ResolvedCompareSide | null,
      slotIdx: 0 | 1,
      sideLabel: '左侧' | '右侧',
    ) => {
      if (!side) {
        return (
          <button
            type="button"
            onClick={() => handleOpenAndroidPicker(slotIdx)}
            className="flex min-h-[132px] min-w-0 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-3 text-center transition active:scale-[0.98]"
          >
            <span className="inline-flex size-10 items-center justify-center rounded-full border border-sky-300/80 bg-sky-50 text-sky-700 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-300">
              <Plus className="size-5" />
            </span>
            <div className="flex flex-col gap-0.5">
              <span className="text-xs font-bold text-[var(--dex-text)]">选择{sideLabel}宝可梦</span>
              <span className="text-[10.5px] text-[var(--dex-text-muted)]">支持搜形态</span>
            </div>
          </button>
        )
      }

      const { item, forms, activeForm } = side
      const typeGlow = getTypeStyle(side.types[0] ?? '一般').softGlow
      const detailUrl = buildFormDetailUrl(item.paddedId, side.activeFormKey)

      return (
        <section
          className="flex min-w-0 flex-col gap-1.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-2.5"
          style={{
            backgroundImage: `radial-gradient(circle at 50% 18%, ${typeGlow}, transparent 68%)`,
          }}
        >
          {/* 顶行：编号 + 更换/清除小按钮 */}
          <div className="flex items-center justify-between gap-1">
            <span className="lg-num truncate font-mono text-[10.5px] font-semibold text-[var(--dex-text-muted)]">
              {item.dexNumber}
            </span>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => handleOpenAndroidPicker(slotIdx)}
                aria-label={`更换${sideLabel}宝可梦`}
                className="inline-flex h-6.5 cursor-pointer items-center gap-0.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-2 text-[10.5px] font-semibold text-[var(--dex-text)] whitespace-nowrap active:scale-95"
              >
                <RefreshCw className="size-2.5" />
                <span>更换</span>
              </button>
              <button
                type="button"
                onClick={() => setCompareSlot(slotIdx, null)}
                aria-label={`清除${sideLabel}宝可梦`}
                className="inline-flex size-6.5 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 text-[var(--dex-text-muted)] active:scale-95 active:text-rose-600"
              >
                <X className="size-3" />
              </button>
            </div>
          </div>

          {/* 头像 + 名称 + 属性 */}
          <div className="flex flex-col items-center text-center">
            <Link to={detailUrl} className="flex flex-col items-center">
              <MediaImage
                id={side.mediaId}
                fallbackId={item.id}
                variant="artwork"
                alt={`${side.displayName} 立绘`}
                className="size-16"
                eager
              />
              <span className="mt-0.5 max-w-full truncate text-sm font-extrabold text-[var(--dex-text)]">
                {side.displayName}
              </span>
            </Link>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-1">
              {side.types.map((t) => (
                <TypeBadge key={t} type={t} size="sm" />
              ))}
            </div>
            <span className="lg-num mt-1 rounded-full bg-black/[0.05] px-2 py-0 text-[10.5px] font-semibold text-[var(--dex-text-muted)] dark:bg-white/[0.08]">
              总和 <strong className="text-[var(--dex-text)]">{side.baseStats.total}</strong>
            </span>
          </div>

          {/* 多形态单行横滑胶囊条 */}
          {forms.length > 1 && (
            <div
              role="group"
              aria-label={`${sideLabel}形态切换`}
              className="android-no-scrollbar mt-0.5 flex flex-nowrap items-center gap-1 overflow-x-auto border-t border-[var(--dex-border)]/50 pt-1.5"
            >
              {forms.map((form) => {
                const isActive = form.key === activeForm.key
                return (
                  <button
                    key={form.key}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setCompareForm(slotIdx, form.isDefault ? null : form.key)}
                    className={`shrink-0 cursor-pointer rounded-full border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap ${
                      isActive
                        ? 'border-sky-500 bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                    }`}
                  >
                    {form.pillLabel}
                  </button>
                )
              })}
            </div>
          )}
        </section>
      )
    }

    return (
      <div className="flex flex-col gap-2.5">
        {/* 一、顶部横向双槽紧凑对比舞台（单手可点选/更换/交换/清空，直接把对比数据送上首屏） */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch gap-1.5">
          {renderCompactSlot(leftSide, 0, '左侧')}

          {/* 中间交换与清空动作柱 */}
          <div className="flex flex-col items-center justify-center gap-2 py-1">
            <button
              type="button"
              disabled={!leftId || !rightId}
              onClick={swapCompare}
              aria-label="交换左右宝可梦"
              className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] shadow-xs transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ArrowLeftRight className="size-4" />
            </button>
            <button
              type="button"
              disabled={!leftId && !rightId}
              onClick={clearCompare}
              aria-label="清空全部对比"
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] transition active:scale-95 active:text-rose-600 disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Trash2 className="size-3.5" />
            </button>
          </div>

          {renderCompactSlot(rightSide, 1, '右侧')}
        </div>

        {/* 未选满时的快捷推荐选宠区 */}
        {!leftSide && !rightSide && androidFeaturedPool.length > 0 && (
          <section
            aria-label="热门宝可梦快捷对比"
            className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold text-[var(--dex-text)]">快速选宠开始对比</h2>
              <span className="text-[11px] text-[var(--dex-text-muted)]">点选自动填入左右槽</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
              {androidFeaturedPool.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleQuickAssignPokemon(p.id)}
                  className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75 p-2 text-center active:scale-95"
                >
                  <MediaImage
                    id={p.id}
                    variant="artwork"
                    alt={p.nameZh}
                    className="size-11"
                  />
                  <span className="max-w-full truncate text-[11px] font-semibold text-[var(--dex-text)]">
                    {p.nameZh}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* 二、六维种族值差值条（首屏即见） */}
        {(leftSide || rightSide) && (
          <section
            aria-label="六维种族值对比"
            className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-3.5"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-1.5">
              <h2 className="text-sm font-bold text-[var(--dex-text)]">六维种族值对比</h2>
              <span className="lg-num text-xs text-[var(--dex-text-muted)]">
                总和 <strong className="text-sky-600 dark:text-sky-400">{leftSide?.baseStats.total ?? '—'}</strong>
                {' vs '}
                <strong className="text-rose-600 dark:text-rose-400">{rightSide?.baseStats.total ?? '—'}</strong>
                {leftSide && rightSide && (
                  <strong className="ml-1.5 text-[var(--dex-text)]">
                    ({leftSide.baseStats.total - rightSide.baseStats.total >= 0 ? '+' : ''}
                    {leftSide.baseStats.total - rightSide.baseStats.total})
                  </strong>
                )}
              </span>
            </div>

            <div className="flex flex-col gap-2.5">
              {STAT_META.map(({ key, label }) => {
                const lv = leftSide?.baseStats[key] ?? 0
                const rv = rightSide?.baseStats[key] ?? 0
                const diff = lv - rv
                const maxScale = 255
                const lPct = Math.min(100, (lv / maxScale) * 100)
                const rPct = Math.min(100, (rv / maxScale) * 100)

                return (
                  <div
                    key={key}
                    className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-xs"
                  >
                    <div className="flex items-center justify-end gap-1.5">
                      <span
                        className={`lg-num w-7 text-right text-xs font-bold ${
                          leftSide && rightSide && diff > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-[var(--dex-text)]'
                        }`}
                      >
                        {leftSide ? lv : '—'}
                      </span>
                      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
                        <div
                          className="ml-auto h-full rounded-full bg-sky-500 transition-[width] duration-300"
                          style={{ width: `${lPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex w-14 flex-col items-center text-center">
                      <span className="text-[11px] font-semibold text-[var(--dex-text)]">{label}</span>
                      {leftSide && rightSide && (
                        <span
                          className={`lg-num text-[9.5px] font-medium whitespace-nowrap ${
                            diff > 0
                              ? 'text-sky-600 dark:text-sky-400'
                              : diff < 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-[var(--dex-text-muted)]'
                          }`}
                        >
                          {diff === 0 ? '持平' : diff > 0 ? `左+${diff}` : `右+${Math.abs(diff)}`}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-start gap-1.5">
                      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
                        <div
                          className="h-full rounded-full bg-rose-500 transition-[width] duration-300"
                          style={{ width: `${rPct}%` }}
                        />
                      </div>
                      <span
                        className={`lg-num w-7 text-left text-xs font-bold ${
                          leftSide && rightSide && diff < 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-[var(--dex-text)]'
                        }`}
                      >
                        {rightSide ? rv : '—'}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* 三、18 属性防御倍率对比（3 列紧凑网格） */}
        {(leftEff || rightEff) && (
          <section
            aria-label="18 属性防御弱点对比"
            className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-3.5"
          >
            <div className="mb-2.5 flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--dex-text)]">18 属性防御抗性</h2>
              <span className="truncate text-[11px] text-[var(--dex-text-muted)]">
                {leftSide?.displayName ?? '—'} vs {rightSide?.displayName ?? '—'}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
              {ALL_TYPES.map((type) => {
                const lm = leftEff ? leftEff[type] : undefined
                const rm = rightEff ? rightEff[type] : undefined
                const lStyle = typeof lm === 'number' ? getEffectivenessStyle(lm) : null
                const rStyle = typeof rm === 'number' ? getEffectivenessStyle(rm) : null
                return (
                  <div
                    key={type}
                    className="flex flex-col items-center gap-1 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] p-1.5"
                  >
                    <TypeBadge type={type} size="sm" />
                    <div className="flex w-full items-center justify-between gap-0.5 text-[10px]">
                      <span
                        className={`lg-num flex-1 rounded-full px-1 py-0.5 text-center font-semibold ${
                          lStyle ? lStyle.className : 'opacity-40'
                        }`}
                      >
                        {lStyle ? lStyle.label : '—'}
                      </span>
                      <span className="text-[9px] opacity-35">:</span>
                      <span
                        className={`lg-num flex-1 rounded-full px-1 py-0.5 text-center font-semibold ${
                          rStyle ? rStyle.className : 'opacity-40'
                        }`}
                      >
                        {rStyle ? rStyle.label : '—'}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* 四、基础档案与专属特性对照表（容器内顺滑横滑） */}
        {(leftSide || rightSide) && (
          <section
            aria-label="基础档案对比"
            className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-3.5"
          >
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--dex-text)]">基础档案与特性对照</h2>
              <span className="text-[10.5px] text-[var(--dex-text-muted)]">左右滑动可看完整宽表</span>
            </div>
            <div className="dex-table-scroll android-no-scrollbar">
              <table className="w-full min-w-[440px] border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--dex-border)] text-[11px] text-[var(--dex-text-muted)]">
                    <th className="w-[39%] py-2 pr-2.5 text-right font-semibold">
                      {leftSide?.displayName ?? '左侧'}
                    </th>
                    <th className="w-[22%] py-2 text-center font-semibold">项目</th>
                    <th className="w-[39%] py-2 pl-2.5 text-left font-semibold">
                      {rightSide?.displayName ?? '右侧'}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {profileRows.map((row) => (
                    <tr
                      key={row.label}
                      className="border-b border-[var(--dex-border)]/70 last:border-b-0"
                    >
                      <td className="py-2 pr-2.5 text-right">{row.left}</td>
                      <td className="py-2 text-center text-[11px] font-semibold text-[var(--dex-text-muted)] whitespace-nowrap">
                        {row.label}
                      </td>
                      <td className="py-2 pl-2.5 text-left">{row.right}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* 五、安卓单手选宠底部抽屉（复用 AndroidFilterSheet，自带硬件返回键关闭） */}
        <AndroidFilterSheet
          open={androidPickerSlot !== null}
          onClose={() => {
            setAndroidPickerSlot(null)
            setAndroidPickerQuery('')
          }}
          title={androidPickerSlot === 0 ? '选择左侧对比宝可梦' : '选择右侧对比宝可梦'}
          subtitle="输入中文 / 拼音 / 编号或形态名（如超级喷火龙 X、阿罗拉九尾）"
          activeCount={
            androidPickerSlot === 0 ? (leftId ? 1 : 0) : androidPickerSlot === 1 ? (rightId ? 1 : 0) : 0
          }
          onReset={
            androidPickerSlot !== null
              ? () => {
                  setCompareSlot(androidPickerSlot, null)
                  setAndroidPickerSlot(null)
                  setAndroidPickerQuery('')
                }
              : undefined
          }
        >
          <div className="flex flex-col gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
              <input
                type="search"
                value={androidPickerQuery}
                onChange={(e) => setAndroidPickerQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && androidPickerMatches.length > 0) {
                    e.preventDefault()
                    handleAndroidPickEntry(androidPickerMatches[0])
                  }
                }}
                placeholder="搜宝可梦名 / 形态名 / 编号…"
                aria-label="搜索对比宝可梦"
                className="h-11 w-full rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-9 pl-9 text-sm text-[var(--dex-text)] outline-none placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#3291FF] dark:placeholder:text-slate-400"
              />
              {androidPickerQuery && (
                <button
                  type="button"
                  onClick={() => setAndroidPickerQuery('')}
                  aria-label="清空搜索"
                  className="absolute top-1/2 right-2 inline-flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)]"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <div className="text-[11px] font-semibold text-[var(--dex-text-muted)]">
              {androidPickerQuery.trim()
                ? `搜索结果（${androidPickerMatches.length}）`
                : '热门对战宝可梦快捷选'}
            </div>

            {androidPickerMatches.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 px-3 py-6 text-center text-xs text-[var(--dex-text-muted)]">
                未找到匹配的宝可梦或形态，试试输入「喷火龙」「阿罗拉九尾」或编号。
              </div>
            ) : (
              <ul className="flex flex-col divide-y divide-[var(--dex-border)]/70 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75">
                {androidPickerMatches.map((entry) => {
                  const kindBadge = getFormKindBadge(entry.formKind)
                  return (
                    <li key={`${entry.id}:${entry.formKey}`}>
                      <button
                        type="button"
                        onClick={() => handleAndroidPickEntry(entry)}
                        className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left active:bg-black/5 dark:active:bg-white/10"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <MediaImage
                            id={entry.mediaId}
                            fallbackId={entry.id}
                            variant="artwork"
                            alt={entry.displayName}
                            className="size-10 shrink-0 rounded-xl bg-[var(--dex-panel-bg)] p-0.5"
                            eager
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="lg-num font-mono text-[10.5px] text-[var(--dex-text-muted)]">
                                {entry.dexNumber}
                              </span>
                              <span className="truncate text-sm font-bold text-[var(--dex-text)]">
                                {entry.displayName}
                              </span>
                              {kindBadge && (
                                <span className="shrink-0 rounded-full border border-sky-300/70 bg-sky-50 px-1.5 py-0 text-[9.5px] font-medium text-sky-800 whitespace-nowrap dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200">
                                  {kindBadge}
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--dex-text-muted)]">
                              <span className="lg-num">种族 {entry.baseStats.total}</span>
                            </div>
                          </div>
                        </div>
                        <span className="flex shrink-0 items-center gap-1">
                          {entry.types.map((t) => (
                            <TypeBadge key={t} type={t} size="sm" />
                          ))}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </AndroidFilterSheet>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {/* 顶部操作栏（全部 size="lg" 统一 48px，独立间距 gap-2） */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4">
        <div className="flex items-center gap-3">
          <GlassButton asChild size="lg" icon={<ArrowLeft />} iconPosition="start">
            <Link to="/">返回图鉴</Link>
          </GlassButton>
          <div>
            <h1 className="text-lg font-bold tracking-tight sm:text-xl">双精灵与形态对比分析</h1>
            <p className="text-xs text-[var(--dex-text-muted)]">
              支持跨物种与同物种不同形态（如超级喷火龙X vs Y）并排比较种族值、弱点与专属特性
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <GlassButton
            size="lg"
            icon={<ArrowLeftRight />}
            iconPosition="start"
            disabled={!leftId || !rightId}
            onClick={swapCompare}
          >
            交换左右
          </GlassButton>
          <GlassButton
            size="lg"
            icon={<Trash2 />}
            iconPosition="start"
            disabled={!leftId && !rightId}
            onClick={clearCompare}
          >
            清空
          </GlassButton>
        </div>
      </div>

      {/* 左右选择器 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SlotPicker
          slotLabel="左侧宝可梦"
          selectedId={leftId}
          selectedDisplayName={leftSide?.displayName ?? null}
          items={items}
          onSelect={(id, formKey) => setCompareSlot(0, id, formKey)}
        />
        <SlotPicker
          slotLabel="右侧宝可梦"
          selectedId={rightId}
          selectedDisplayName={rightSide?.displayName ?? null}
          items={items}
          onSelect={(id, formKey) => setCompareSlot(1, id, formKey)}
        />
      </div>

      {/* 双立绘主卡（含顶部形态切换胶囊） */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {(
          [
            { side: leftSide, slotIdx: 0 as const, sideLabel: '左侧' },
            { side: rightSide, slotIdx: 1 as const, sideLabel: '右侧' },
          ] as const
        ).map(({ side, slotIdx, sideLabel }) => {
          if (!side) {
            return (
              <div
                key={sideLabel}
                className="flex min-h-60 flex-col items-center justify-center gap-2 rounded-3xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-6 text-center text-sm text-[var(--dex-text-muted)]"
              >
                <p className="font-medium text-[var(--dex-text)]">尚未选择{sideLabel}宝可梦</p>
                <p>在上方搜索框直接输入物种或形态名（如“超级喷火龙 X”），或从大厅卡片加入。</p>
              </div>
            )
          }

          const { item, detail, forms, activeForm } = side
          const typeGlow = getTypeStyle(side.types[0] ?? '一般').softGlow
          const firstFlavor = detail?.distributions?.flavorTextsByGen?.[0]?.entries?.[0]?.text
          const detailUrl = buildFormDetailUrl(item.paddedId, side.activeFormKey)

          return (
            <section
              key={sideLabel}
              className="flex flex-col items-center gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-5 text-center"
              style={{
                backgroundImage: `radial-gradient(circle at 50% 25%, ${typeGlow}, transparent 65%)`,
              }}
            >
              {/* 多形态切换胶囊条（支持同物种左右互比不同形态） */}
              {forms.length > 1 && (
                <div
                  role="group"
                  aria-label={`${sideLabel}形态切换`}
                  className="flex max-w-full flex-wrap items-center justify-center gap-1.5"
                >
                  {forms.map((form) => {
                    const isActive = form.key === activeForm.key
                    return (
                      <button
                        key={form.key}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => setCompareForm(slotIdx, form.isDefault ? null : form.key)}
                        className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          isActive
                            ? 'border-sky-500 bg-sky-600 text-white shadow-xs dark:border-sky-400 dark:bg-sky-500 dark:text-slate-950'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 text-[var(--dex-text-muted)] hover:border-sky-400/70 hover:text-[var(--dex-text)]'
                        }`}
                      >
                        {form.pillLabel}
                      </button>
                    )
                  })}
                </div>
              )}

              <span className="lg-num text-xs font-bold tracking-widest text-[var(--dex-text-muted)]">
                {item.dexNumber} · {item.originRegion}
              </span>
              <MediaImage
                id={side.mediaId}
                fallbackId={item.id}
                variant="artwork"
                alt={`${side.displayName} 官方立绘`}
                className="size-44 sm:size-52"
                eager
                imgClassName="drop-shadow-[0_12px_18px_rgba(0,0,0,0.16)]"
              />
              <div>
                <Link
                  to={detailUrl}
                  className="text-2xl font-bold hover:text-[var(--dex-accent-text)]"
                >
                  {side.displayName}
                </Link>
                <p className="mt-0.5 text-xs text-[var(--dex-text-muted)]">
                  {item.nameJa} · {item.nameEn}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {side.types.map((t) => (
                  <TypeBadge key={t} type={t} />
                ))}
              </div>
              <AudioControls
                id={item.id}
                nameZh={side.displayName}
                slug={item.slug}
                readText={firstFlavor ? `${side.displayName}。${firstFlavor}` : undefined}
                showLegacy={false}
                size="sm"
              />
            </section>
          )
        })}
      </div>

      {/* 六维种族值差值对比 */}
      {(leftSide || rightSide) && (
        <section
          aria-label="六维种族值对比"
          className="rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-5"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold">六维种族值差值条</h2>
            <span className="lg-num text-xs text-[var(--dex-text-muted)]">
              总和：{leftSide?.baseStats.total ?? '—'} vs {rightSide?.baseStats.total ?? '—'}
              {leftSide && rightSide && (
                <strong className="ml-2 text-[var(--dex-text)]">
                  （左方{' '}
                  {leftSide.baseStats.total - rightSide.baseStats.total >= 0 ? '+' : ''}
                  {leftSide.baseStats.total - rightSide.baseStats.total}）
                </strong>
              )}
            </span>
          </div>

          <div className="flex flex-col gap-3">
            {STAT_META.map(({ key, label }) => {
              const lv = leftSide?.baseStats[key] ?? 0
              const rv = rightSide?.baseStats[key] ?? 0
              const diff = lv - rv
              const maxScale = 255
              const lPct = Math.min(100, (lv / maxScale) * 100)
              const rPct = Math.min(100, (rv / maxScale) * 100)

              return (
                <div
                  key={key}
                  className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-sm"
                >
                  {/* 左条（靠右增长） */}
                  <div className="flex items-center justify-end gap-2">
                    <span
                      className={`lg-num text-xs font-bold ${
                        leftSide && rightSide && diff > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-[var(--dex-text)]'
                      }`}
                    >
                      {leftSide ? lv : '—'}
                    </span>
                    <div className="h-3 w-full max-w-[260px] overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
                      <div
                        className="ml-auto h-full rounded-full bg-sky-500 transition-[width] duration-300"
                        style={{ width: `${lPct}%` }}
                      />
                    </div>
                  </div>

                  {/* 居中项目名与差值 */}
                  <div className="flex w-20 flex-col items-center text-center">
                    <span className="text-xs font-semibold text-[var(--dex-text)]">{label}</span>
                    {leftSide && rightSide && (
                      <span
                        className={`lg-num text-[10px] font-medium ${
                          diff > 0
                            ? 'text-sky-600 dark:text-sky-400'
                            : diff < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-[var(--dex-text-muted)]'
                        }`}
                      >
                        {diff === 0 ? '持平' : diff > 0 ? `左 +${diff}` : `右 +${Math.abs(diff)}`}
                      </span>
                    )}
                  </div>

                  {/* 右条 */}
                  <div className="flex items-center justify-start gap-2">
                    <div className="h-3 w-full max-w-[260px] overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
                      <div
                        className="h-full rounded-full bg-rose-500 transition-[width] duration-300"
                        style={{ width: `${rPct}%` }}
                      />
                    </div>
                    <span
                      className={`lg-num text-xs font-bold ${
                        leftSide && rightSide && diff < 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-[var(--dex-text)]'
                      }`}
                    >
                      {rightSide ? rv : '—'}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* 18 属性弱点对比 */}
      {(leftEff || rightEff) && (
        <section
          aria-label="18 属性防御弱点对比"
          className="rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-5"
        >
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-bold">18 属性防御倍率对比</h2>
            <span className="text-xs text-[var(--dex-text-muted)]">
              {leftSide?.displayName ?? '—'} vs {rightSide?.displayName ?? '—'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-6">
            {ALL_TYPES.map((type) => {
              const lm = leftEff ? leftEff[type] : undefined
              const rm = rightEff ? rightEff[type] : undefined
              const lStyle = typeof lm === 'number' ? getEffectivenessStyle(lm) : null
              const rStyle = typeof rm === 'number' ? getEffectivenessStyle(rm) : null
              return (
                <div
                  key={type}
                  className="flex flex-col items-center gap-1.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] p-2.5"
                >
                  <TypeBadge type={type} size="sm" />
                  <div className="flex w-full items-center justify-between gap-1 text-[11px]">
                    <span
                      className={`lg-num flex-1 rounded-full px-1.5 py-0.5 text-center font-semibold ${
                        lStyle ? lStyle.className : 'opacity-40'
                      }`}
                    >
                      {lStyle ? lStyle.label : '—'}
                    </span>
                    <span className="text-[10px] opacity-40">vs</span>
                    <span
                      className={`lg-num flex-1 rounded-full px-1.5 py-0.5 text-center font-semibold ${
                        rStyle ? rStyle.className : 'opacity-40'
                      }`}
                    >
                      {rStyle ? rStyle.label : '—'}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* 基础档案对比表 */}
      {(leftSide || rightSide) && (
        <section
          aria-label="基础档案对比"
          className="rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-5"
        >
          <h2 className="mb-3 text-base font-bold">基础档案对照</h2>
          <div className="dex-table-scroll">
            <table className="w-full min-w-[520px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-[var(--dex-border)] text-xs text-[var(--dex-text-muted)]">
                  <th className="py-2 pr-3 text-right font-semibold">
                    {leftSide?.displayName ?? '左侧'}
                  </th>
                  <th className="w-28 py-2 text-center font-semibold">项目</th>
                  <th className="py-2 pl-3 text-left font-semibold">
                    {rightSide?.displayName ?? '右侧'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {profileRows.map((row) => (
                  <tr
                    key={row.label}
                    className="border-b border-[var(--dex-border)]/70 last:border-b-0"
                  >
                    <td className="py-2.5 pr-3 text-right text-xs sm:text-sm">{row.left}</td>
                    <td className="py-2.5 text-center text-xs font-semibold text-[var(--dex-text-muted)]">
                      {row.label}
                    </td>
                    <td className="py-2.5 pl-3 text-left text-xs sm:text-sm">{row.right}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
