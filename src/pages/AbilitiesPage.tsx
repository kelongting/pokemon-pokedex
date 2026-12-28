import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  Crown,
  Flame,
  History,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Swords,
  X,
} from 'lucide-react'
import { AndroidFilterSheet } from '@/components/AndroidFilterSheet'
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
} from '@/components/liquid-glass'
import { GlassSelect, type GlassSelectOption } from '@/components/liquid-glass/glass-select'
import { useAbilityDialog } from '@/components/AbilityDetailDialog'
import { useBackHandler } from '@/lib/backHandler'
import { MediaImage } from '@/components/MediaImage'
import { loadAbilitiesList, normalizeZhKey } from '@/lib/dataLoader'
import { matchPinyinScore } from '@/lib/pinyinMatch'
import { isAndroidApp } from '@/lib/platform'
import { getGenLabel, getGenRegion } from '@/lib/typeColors'
import type { AbilityEntry, AbilityHolderRef } from '@/types/pokemon'

type AbilityFeatureTag = 'all' | 'overworld' | 'moves' | 'changes' | 'rare'
type AbilitySortKey = 'id' | 'holders-desc' | 'holders-asc' | 'gen-desc'

interface AbilityPageUrlState {
  q: string
  gen: string
  tag: AbilityFeatureTag
  sort: AbilitySortKey
  page: number
}

interface IndexedAbility {
  entry: AbilityEntry
  holderFormCount: number
  holderSpeciesCount: number
  previewHolders: AbilityHolderRef[]
  hasOverworld: boolean
  affectedMoveCount: number
  hasAffectedMoves: boolean
  changesCount: number
  hasChanges: boolean
  isRareExclusive: boolean
  idStr: string
  paddedId: string
  normNameZh: string
  lowerNameEn: string
  normNameEn: string
  lowerNameJa: string
  normShortDesc: string
  normBattleText: string
  normOverworldText: string
  battleParagraphsNorm: string[]
  overworldParagraphsNorm: string[]
}

interface FilteredAbilityRow {
  item: IndexedAbility
  matchHint?: {
    source: '对战效果' | '对战外效果'
    excerpt: string
  }
}

const PAGE_SIZE = 36
const MAX_PREVIEW_HOLDERS = 4

const VALID_TAGS: ReadonlySet<string> = new Set<AbilityFeatureTag>([
  'all',
  'overworld',
  'moves',
  'changes',
  'rare',
])

const VALID_SORTS: ReadonlySet<string> = new Set<AbilitySortKey>([
  'id',
  'holders-desc',
  'holders-asc',
  'gen-desc',
])

const SORT_OPTIONS: GlassSelectOption[] = [
  { value: 'id', label: '编号升序' },
  { value: 'holders-desc', label: '持有宝可梦数最多' },
  { value: 'holders-asc', label: '持有宝可梦数最少' },
  { value: 'gen-desc', label: '世代最新' },
]

interface FeatureTagMeta {
  value: AbilityFeatureTag
  label: string
  title?: string
  icon?: ReactNode
}

const FEATURE_TAG_OPTIONS: FeatureTagMeta[] = [
  { value: 'all', label: '全部' },
  {
    value: 'overworld',
    label: '有对战外效果',
    title: '在地图探索、孵蛋、遇敌或道具获取等对战外场景生效的特性',
    icon: <Compass className="size-3.5" />,
  },
  {
    value: 'moves',
    label: '有联动招式',
    title: '与特定招式存在加成、免疫或机制联动的特性',
    icon: <Swords className="size-3.5" />,
  },
  {
    value: 'changes',
    label: '有历代变更',
    title: '在不同世代经历过机制或效果调整的特性',
    icon: <History className="size-3.5" />,
  },
  {
    value: 'rare',
    label: '稀有专属',
    title: '仅由 1–2 个宝可梦物种持有的专属或稀有特性',
    icon: <Crown className="size-3.5" />,
  },
]

function parseUrlState(params: URLSearchParams): AbilityPageUrlState {
  const q = params.get('q') ?? ''
  const rawGen = (params.get('gen') ?? '').trim()
  const genNum = Number.parseInt(rawGen, 10)
  const gen = Number.isFinite(genNum) && genNum > 0 && String(genNum) === rawGen ? rawGen : 'all'

  const rawTag = (params.get('tag') ?? '').trim()
  const tag: AbilityFeatureTag = VALID_TAGS.has(rawTag) ? (rawTag as AbilityFeatureTag) : 'all'

  const rawSort = (params.get('sort') ?? '').trim()
  const sort: AbilitySortKey = VALID_SORTS.has(rawSort) ? (rawSort as AbilitySortKey) : 'id'

  const rawPage = Number.parseInt(params.get('page') ?? '', 10)
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1

  return { q, gen, tag, sort, page }
}

function buildUrlParams(state: AbilityPageUrlState): URLSearchParams {
  const params = new URLSearchParams()
  const trimmedQ = state.q.trim()
  if (trimmedQ) params.set('q', trimmedQ)
  if (state.gen !== 'all') params.set('gen', state.gen)
  if (state.tag !== 'all') params.set('tag', state.tag)
  if (state.sort !== 'id') params.set('sort', state.sort)
  if (state.page > 1) params.set('page', String(state.page))
  return params
}

function selectRepresentativeHolders(holders: AbilityHolderRef[]): AbilityHolderRef[] {
  if (holders.length <= MAX_PREVIEW_HOLDERS) {
    // 仍按 mediaId 去重，避免同一形态以普通/隐藏重复出现在缩略图里
    const seenMedia = new Set<number>()
    const deduped: AbilityHolderRef[] = []
    for (const h of holders) {
      if (seenMedia.has(h.mediaId)) continue
      seenMedia.add(h.mediaId)
      deduped.push(h)
    }
    return deduped
  }

  const picked: AbilityHolderRef[] = []
  const seenSpecies = new Set<number>()
  const seenMedia = new Set<number>()

  // 第一轮：优先选取不同物种，且优先默认形态、普通特性，视觉代表性最强
  const sortedCandidates = [...holders].sort((a, b) => {
    const aDefault = !a.formKey || a.formKey === 'default' ? 0 : 1
    const bDefault = !b.formKey || b.formKey === 'default' ? 0 : 1
    if (aDefault !== bDefault) return aDefault - bDefault
    if (a.isHidden !== b.isHidden) return a.isHidden ? 1 : -1
    return a.id - b.id
  })

  for (const h of sortedCandidates) {
    if (picked.length >= MAX_PREVIEW_HOLDERS) break
    if (seenSpecies.has(h.id) || seenMedia.has(h.mediaId)) continue
    seenSpecies.add(h.id)
    seenMedia.add(h.mediaId)
    picked.push(h)
  }

  // 第二轮：若该特性属于单物种/双物种多形态专属，再补齐不同 mediaId 的代表形态
  if (picked.length < MAX_PREVIEW_HOLDERS) {
    for (const h of sortedCandidates) {
      if (picked.length >= MAX_PREVIEW_HOLDERS) break
      if (seenMedia.has(h.mediaId)) continue
      seenMedia.add(h.mediaId)
      picked.push(h)
    }
  }

  return picked
}

function buildIndexedAbilities(list: AbilityEntry[]): IndexedAbility[] {
  return list.map((entry) => {
    const holders = entry.holders ?? []
    const speciesSet = new Set<number>()
    for (const h of holders) {
      speciesSet.add(h.id)
    }
    const holderFormCount = holders.length
    const holderSpeciesCount = speciesSet.size
    const battleEffects = entry.battleEffects ?? []
    const overworldEffects = entry.overworldEffects ?? []
    const affectedMoves = entry.affectedMoves ?? []
    const changes = entry.changes ?? []

    return {
      entry,
      holderFormCount,
      holderSpeciesCount,
      previewHolders: selectRepresentativeHolders(holders),
      hasOverworld: overworldEffects.length > 0,
      affectedMoveCount: affectedMoves.length,
      hasAffectedMoves: affectedMoves.length > 0,
      changesCount: changes.length,
      hasChanges: changes.length > 0,
      isRareExclusive: holderSpeciesCount >= 1 && holderSpeciesCount <= 2,
      idStr: String(entry.id),
      paddedId: String(entry.id).padStart(3, '0'),
      normNameZh: normalizeZhKey(entry.nameZh || ''),
      lowerNameEn: (entry.nameEn || '').toLowerCase(),
      normNameEn: normalizeZhKey(entry.nameEn || ''),
      lowerNameJa: (entry.nameJa || '').toLowerCase(),
      normShortDesc: normalizeZhKey(entry.shortDesc || ''),
      normBattleText: normalizeZhKey(battleEffects.join(' ')),
      normOverworldText: normalizeZhKey(overworldEffects.join(' ')),
      battleParagraphsNorm: battleEffects.map((p) => normalizeZhKey(p)),
      overworldParagraphsNorm: overworldEffects.map((p) => normalizeZhKey(p)),
    }
  })
}

function matchesTag(item: IndexedAbility, tag: AbilityFeatureTag): boolean {
  switch (tag) {
    case 'overworld':
      return item.hasOverworld
    case 'moves':
      return item.hasAffectedMoves
    case 'changes':
      return item.hasChanges
    case 'rare':
      return item.isRareExclusive
    default:
      return true
  }
}

interface PreparedQueryToken {
  raw: string
  lower: string
  norm: string
  digit: string
  isDigits: boolean
}

function prepareQueryTokens(rawQuery: string): PreparedQueryToken[] {
  return rawQuery
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((raw) => {
      const lower = raw.toLowerCase()
      const norm = normalizeZhKey(raw)
      const digit = lower.replace(/^#/, '')
      return {
        raw,
        lower,
        norm,
        digit,
        isDigits: /^\d+$/.test(digit),
      }
    })
}

function matchSingleToken(item: IndexedAbility, token: PreparedQueryToken): {
  matched: boolean
  inHeaderOrShort: boolean
  inOverworld: boolean
  inBattle: boolean
} {
  const { entry } = item
  const hitZh =
    entry.nameZh.includes(token.raw) ||
    (token.norm.length > 0 && item.normNameZh.includes(token.norm))
  const hitPinyin = matchPinyinScore(token.raw, entry.nameZh) > 0
  const hitEn =
    item.lowerNameEn.includes(token.lower) ||
    (token.norm.length > 0 && item.normNameEn.includes(token.norm))
  const hitJa =
    (entry.nameJa || '').includes(token.raw) || item.lowerNameJa.includes(token.lower)
  const hitId =
    token.isDigits && (item.idStr.includes(token.digit) || item.paddedId.includes(token.digit))
  const hitShort =
    (entry.shortDesc || '').toLowerCase().includes(token.lower) ||
    (token.norm.length > 0 && item.normShortDesc.includes(token.norm))

  const inHeaderOrShort = hitZh || hitPinyin || hitEn || hitJa || hitId || hitShort

  const inOverworld =
    item.hasOverworld &&
    ((entry.overworldEffects ?? []).some((p) => p.toLowerCase().includes(token.lower)) ||
      (token.norm.length > 0 && item.normOverworldText.includes(token.norm)))

  const inBattle =
    (entry.battleEffects ?? []).some((p) => p.toLowerCase().includes(token.lower)) ||
    (token.norm.length > 0 && item.normBattleText.includes(token.norm))

  return {
    matched: inHeaderOrShort || inOverworld || inBattle,
    inHeaderOrShort,
    inOverworld,
    inBattle,
  }
}

function findMatchingParagraph(
  paragraphs: string[],
  paragraphsNorm: string[],
  tokens: PreparedQueryToken[],
): string | undefined {
  for (let i = 0; i < paragraphs.length; i += 1) {
    const rawLower = paragraphs[i].toLowerCase()
    const normP = paragraphsNorm[i] ?? ''
    if (
      tokens.some(
        (t) => rawLower.includes(t.lower) || (t.norm.length > 0 && normP.includes(t.norm)),
      )
    ) {
      return paragraphs[i]
    }
  }
  return paragraphs[0]
}

function matchQueryWithHint(
  item: IndexedAbility,
  tokens: PreparedQueryToken[],
): FilteredAbilityRow | null {
  if (tokens.length === 0) return { item }

  let anyOnlyInOverworld = false
  let anyOnlyInBattle = false

  for (const token of tokens) {
    const res = matchSingleToken(item, token)
    if (!res.matched) return null
    if (!res.inHeaderOrShort) {
      if (res.inOverworld) anyOnlyInOverworld = true
      else if (res.inBattle) anyOnlyInBattle = true
    }
  }

  if (anyOnlyInOverworld && item.hasOverworld) {
    const excerpt = findMatchingParagraph(
      item.entry.overworldEffects ?? [],
      item.overworldParagraphsNorm,
      tokens,
    )
    if (excerpt) {
      return { item, matchHint: { source: '对战外效果', excerpt } }
    }
  }

  if (anyOnlyInBattle && (item.entry.battleEffects?.length ?? 0) > 0) {
    const excerpt = findMatchingParagraph(
      item.entry.battleEffects ?? [],
      item.battleParagraphsNorm,
      tokens,
    )
    if (excerpt) {
      return { item, matchHint: { source: '对战效果', excerpt } }
    }
  }

  return { item }
}

function formatHolderCountBadge(speciesCount: number, formCount: number): string {
  if (formCount === 0) return '暂无持有者'
  if (speciesCount === formCount) return `${speciesCount} 只持有`
  return `${speciesCount} 物种 · ${formCount} 形态`
}

function formatHolderTooltip(holder: AbilityHolderRef): string {
  const formPart =
    holder.formName && holder.formKey && holder.formKey !== 'default'
      ? `（${holder.formName}）`
      : ''
  const hiddenPart = holder.isHidden ? ' · 隐藏特性' : ''
  return `#${holder.paddedId} ${holder.nameZh}${formPart}${hiddenPart}`
}

export function AbilitiesPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { openAbility } = useAbilityDialog()

  const initialState = useMemo(() => parseUrlState(searchParams), [])
  const [query, setQuery] = useState(initialState.q)
  const [genFilter, setGenFilter] = useState(initialState.gen)
  const [tagFilter, setTagFilter] = useState<AbilityFeatureTag>(initialState.tag)
  const [sortBy, setSortBy] = useState<AbilitySortKey>(initialState.sort)
  const [page, setPage] = useState(initialState.page)
  const [pagePickerOpen, setPagePickerOpen] = useState(false)
  const [filterSheetOpen, setFilterSheetOpen] = useState(false)
  const [androidPopularOnly, setAndroidPopularOnly] = useState(false)
  const isAndroid = isAndroidApp()

  const [abilities, setAbilities] = useState<AbilityEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const lastSearchRef = useRef<string>(searchParams.toString())
  const pagePickerRef = useRef<HTMLElement>(null)

  const loadData = useCallback(async (force = false) => {
    setLoading(true)
    setError(null)
    try {
      const list = await loadAbilitiesList(force)
      setAbilities(list)
    } catch (err) {
      setError(err instanceof Error ? err.message : '特性百科数据加载失败，请重试。')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData(false)
  }, [loadData])

  // 响应外部 URL 变更（如浏览器前进/后退或带参跳转）
  useEffect(() => {
    const currentStr = searchParams.toString()
    if (currentStr === lastSearchRef.current) return
    lastSearchRef.current = currentStr
    const parsed = parseUrlState(searchParams)
    setQuery(parsed.q)
    setGenFilter(parsed.gen)
    setTagFilter(parsed.tag)
    setSortBy(parsed.sort)
    setPage(parsed.page)
  }, [searchParams])

  // 本地筛选状态同步回 URL query 参数
  useEffect(() => {
    const nextParams = buildUrlParams({
      q: query,
      gen: genFilter,
      tag: tagFilter,
      sort: sortBy,
      page,
    })
    const nextStr = nextParams.toString()
    if (nextStr !== searchParams.toString()) {
      lastSearchRef.current = nextStr
      setSearchParams(nextParams, { replace: true })
    }
  }, [query, genFilter, tagFilter, sortBy, page, searchParams, setSearchParams])

  useBackHandler(
    pagePickerOpen,
    () => {
      setPagePickerOpen(false)
      return true
    },
    { priority: 10, id: 'abilities-page-picker' },
  )

  // 页码跳转弹层点击外部或按 Esc 自动关闭
  useEffect(() => {
    if (!pagePickerOpen) return
    const handlePointerDown = (e: MouseEvent) => {
      if (pagePickerRef.current && !pagePickerRef.current.contains(e.target as Node)) {
        setPagePickerOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPagePickerOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [pagePickerOpen])

  const indexedAbilities = useMemo(() => buildIndexedAbilities(abilities), [abilities])

  const availableGenerations = useMemo(() => {
    const gens = new Set<number>()
    for (const item of indexedAbilities) {
      if (item.entry.generation > 0) gens.add(item.entry.generation)
    }
    return Array.from(gens).sort((a, b) => a - b)
  }, [indexedAbilities])

  const genOptions = useMemo<GlassSelectOption[]>(() => {
    const list: GlassSelectOption[] = [{ value: 'all', label: '全部世代' }]
    const genStrSet = new Set<string>()
    for (const g of availableGenerations) {
      const value = String(g)
      genStrSet.add(value)
      const region = getGenRegion(g)
      list.push({
        value,
        label: region ? `${getGenLabel(g)} · ${region}` : getGenLabel(g),
      })
    }
    if (genFilter !== 'all' && !genStrSet.has(genFilter)) {
      const parsed = Number.parseInt(genFilter, 10)
      if (Number.isFinite(parsed) && parsed > 0) {
        const region = getGenRegion(parsed)
        list.push({
          value: genFilter,
          label: region ? `${getGenLabel(parsed)} · ${region}` : getGenLabel(parsed),
        })
      }
    }
    return list
  }, [availableGenerations, genFilter])

  const queryTokens = useMemo(() => prepareQueryTokens(query), [query])

  // 先按搜索词与世代过滤，供特征胶囊实时计数与最终筛选复用
  const baseMatched = useMemo<FilteredAbilityRow[]>(() => {
    const out: FilteredAbilityRow[] = []
    for (const item of indexedAbilities) {
      if (genFilter !== 'all' && String(item.entry.generation) !== genFilter) continue
      const row = matchQueryWithHint(item, queryTokens)
      if (row) out.push(row)
    }
    return out
  }, [indexedAbilities, genFilter, queryTokens])

  const tagCounts = useMemo<Record<AbilityFeatureTag, number>>(() => {
    let overworld = 0
    let moves = 0
    let changes = 0
    let rare = 0
    for (const { item } of baseMatched) {
      if (item.hasOverworld) overworld += 1
      if (item.hasAffectedMoves) moves += 1
      if (item.hasChanges) changes += 1
      if (item.isRareExclusive) rare += 1
    }
    return {
      all: baseMatched.length,
      overworld,
      moves,
      changes,
      rare,
    }
  }, [baseMatched])

  const filteredRows = useMemo<FilteredAbilityRow[]>(() => {
    let list =
      tagFilter === 'all'
        ? [...baseMatched]
        : baseMatched.filter(({ item }) => matchesTag(item, tagFilter))

    if (isAndroid && androidPopularOnly) {
      list = list.filter(({ item }) => item.holderSpeciesCount >= 10)
    }

    list.sort((a, b) => {
      const ia = a.item
      const ib = b.item
      switch (sortBy) {
        case 'holders-desc':
          if (ib.holderSpeciesCount !== ia.holderSpeciesCount) {
            return ib.holderSpeciesCount - ia.holderSpeciesCount
          }
          if (ib.holderFormCount !== ia.holderFormCount) {
            return ib.holderFormCount - ia.holderFormCount
          }
          return ia.entry.id - ib.entry.id
        case 'holders-asc':
          if (ia.holderSpeciesCount !== ib.holderSpeciesCount) {
            return ia.holderSpeciesCount - ib.holderSpeciesCount
          }
          if (ia.holderFormCount !== ib.holderFormCount) {
            return ia.holderFormCount - ib.holderFormCount
          }
          return ia.entry.id - ib.entry.id
        case 'gen-desc':
          if (ib.entry.generation !== ia.entry.generation) {
            return ib.entry.generation - ia.entry.generation
          }
          return ia.entry.id - ib.entry.id
        case 'id':
        default:
          return ia.entry.id - ib.entry.id
      }
    })

    return list
  }, [baseMatched, tagFilter, sortBy, isAndroid, androidPopularOnly])

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const pagedRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE
    return filteredRows.slice(start, start + PAGE_SIZE)
  }, [filteredRows, safePage])

  const hasActiveFilters = Boolean(
    query.trim() || genFilter !== 'all' || tagFilter !== 'all' || sortBy !== 'id',
  )

  const handleReset = useCallback(() => {
    setQuery('')
    setGenFilter('all')
    setTagFilter('all')
    setSortBy('id')
    setAndroidPopularOnly(false)
    setPage(1)
    setPagePickerOpen(false)
  }, [])

  const handleResetAndroidSheet = useCallback(() => {
    setGenFilter('all')
    setTagFilter('all')
    setSortBy('id')
    setAndroidPopularOnly(false)
    setPage(1)
    setPagePickerOpen(false)
  }, [])

  const currentSortLabel =
    SORT_OPTIONS.find((opt) => opt.value === sortBy)?.label ?? '编号升序'

  const androidPopularCount = useMemo(() => {
    if (!isAndroid) return 0
    let c = 0
    for (const { item } of baseMatched) {
      if (item.holderSpeciesCount >= 10) c += 1
    }
    return c
  }, [isAndroid, baseMatched])

  const androidActiveChips = useMemo(() => {
    if (!isAndroid) return [] as Array<{ key: string; label: ReactNode; onClear: () => void }>
    const chips: Array<{ key: string; label: ReactNode; onClear: () => void }> = []
    if (genFilter !== 'all') {
      const g = Number.parseInt(genFilter, 10)
      chips.push({
        key: 'gen',
        label: Number.isFinite(g) ? getGenLabel(g) : `第 ${genFilter} 代`,
        onClear: () => {
          setGenFilter('all')
          setPage(1)
        },
      })
    }
    if (tagFilter !== 'all') {
      const meta = FEATURE_TAG_OPTIONS.find((opt) => opt.value === tagFilter)
      chips.push({
        key: 'tag',
        label: meta?.label ?? tagFilter,
        onClear: () => {
          setTagFilter('all')
          setPage(1)
        },
      })
    }
    if (androidPopularOnly) {
      chips.push({
        key: 'popular',
        label: '热门通用 (≥10种)',
        onClear: () => {
          setAndroidPopularOnly(false)
          setPage(1)
        },
      })
    }
    if (sortBy !== 'id') {
      chips.push({
        key: 'sort',
        label: currentSortLabel,
        onClear: () => {
          setSortBy('id')
          setPage(1)
        },
      })
    }
    return chips
  }, [isAndroid, genFilter, tagFilter, androidPopularOnly, sortBy, currentSortLabel])

  const handlePageChange = useCallback((nextPage: number) => {
    setPage(nextPage)
    setPagePickerOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  if (isAndroid) {
    const activeFilterCount = androidActiveChips.length
    return (
      <div className="flex flex-col gap-2.5">
        {loading ? (
          <section
            aria-label="正在加载特性百科数据"
            className="flex min-h-60 flex-col items-center justify-center gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-6 text-center"
          >
            <Sparkles className="size-7 animate-pulse text-sky-500/80" />
            <p className="text-sm font-semibold text-[var(--dex-text)]">正在加载全世代特性百科…</p>
          </section>
        ) : error ? (
          <section
            aria-label="特性百科数据加载失败"
            className="flex min-h-52 flex-col items-center justify-center gap-3 rounded-2xl border border-rose-300/70 bg-rose-50/75 p-6 text-center dark:border-rose-500/40 dark:bg-rose-950/35"
          >
            <p className="text-sm font-bold text-rose-900 dark:text-rose-100">{error}</p>
            <button
              type="button"
              onClick={() => void loadData(true)}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--dex-accent)] px-4 text-xs font-semibold text-[var(--dex-accent-contrast)] whitespace-nowrap"
            >
              <RefreshCw className="size-3.5" />
              重新加载
            </button>
          </section>
        ) : (
          <>
            {/* 安卓吸顶单行栏：搜索特性 + 筛选角标按钮 + 已选横滑胶囊 */}
            <section
              aria-label="特性百科筛选条件"
              className="dex-android-sticky-bar -mx-2.5 -mt-2 border-b border-[var(--dex-border)]/70 bg-[var(--dex-screen-bg)]/95 px-2.5 py-2"
            >
              <div className="flex items-center gap-2">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value)
                      setPage(1)
                    }}
                    placeholder="搜特性名 / 拼音 / 效果 / 编号"
                    aria-label="搜索特性百科"
                    className="h-10 w-full rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] pr-8 pl-9 text-sm text-[var(--dex-text)] outline-none placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#3291FF] dark:placeholder:text-slate-400"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery('')
                        setPage(1)
                      }}
                      aria-label="清空搜索"
                      className="absolute top-1/2 right-2 inline-flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] active:bg-black/10 dark:active:bg-white/10"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setFilterSheetOpen(true)}
                  aria-label={activeFilterCount > 0 ? `打开特性筛选（已选 ${activeFilterCount} 项）` : '打开特性筛选'}
                  className={`inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-2xl border px-3 text-xs font-semibold whitespace-nowrap transition active:scale-[0.98] ${
                    activeFilterCount > 0
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent-soft)] text-[var(--dex-accent-text)]'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                  }`}
                >
                  <SlidersHorizontal className="size-3.5 shrink-0" />
                  <span>筛选</span>
                  {activeFilterCount > 0 && (
                    <span className="lg-num inline-flex min-w-4.5 items-center justify-center rounded-full bg-[var(--dex-accent)] px-1 text-[10px] font-bold text-[var(--dex-accent-contrast)]">
                      {activeFilterCount}
                    </span>
                  )}
                </button>
              </div>

              {activeFilterCount > 0 && (
                <div className="android-no-scrollbar mt-2 flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
                  {androidActiveChips.map((chip) => (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={chip.onClear}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--dex-accent-text)] whitespace-nowrap active:scale-95"
                    >
                      <span>{chip.label}</span>
                      <X className="size-3 shrink-0 opacity-75" />
                    </button>
                  ))}
                  {activeFilterCount > 1 && (
                    <button
                      type="button"
                      onClick={handleResetAndroidSheet}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--dex-text-muted)] whitespace-nowrap active:scale-95"
                    >
                      <RotateCcw className="size-3" />
                      <span>清空</span>
                    </button>
                  )}
                </div>
              )}
            </section>

            {/* 极简统计微行 */}
            <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] text-[var(--dex-text-muted)]">
              <span className="lg-num truncate">
                共 <strong className="text-[var(--dex-text)]">{filteredRows.length}</strong> /{' '}
                {abilities.length} 项
                {filteredRows.length > PAGE_SIZE ? ` · 第 ${safePage}/${totalPages} 页` : ''}
              </span>
              <button
                type="button"
                onClick={() => setFilterSheetOpen(true)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--dex-text-muted)] whitespace-nowrap"
              >
                <span>{currentSortLabel}</span>
              </button>
            </div>

            {/* 特性卡片列表（首屏直达，紧凑不折行） */}
            {filteredRows.length === 0 ? (
              <section
                aria-label="无匹配特性"
                className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-4 py-10 text-center"
              >
                <Sparkles className="size-7 text-[var(--dex-text-muted)]/60" />
                <p className="text-sm font-semibold text-[var(--dex-text)]">未找到符合条件的特性</p>
                <p className="text-xs text-[var(--dex-text-muted)]">
                  尝试更换关键词或放宽筛选条件。
                </p>
                <button
                  type="button"
                  onClick={handleReset}
                  className="mt-1 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-sky-300/80 bg-sky-50 px-4 text-xs font-semibold text-sky-800 whitespace-nowrap dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200"
                >
                  <RotateCcw className="size-3.5" />
                  清空全部筛选
                </button>
              </section>
            ) : (
              <section aria-label="全量特性列表">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {pagedRows.map(({ item, matchHint }) => {
                    const { entry } = item
                    const extraHoldersCount = Math.max(
                      0,
                      item.holderFormCount - item.previewHolders.length,
                    )
                    const description =
                      entry.shortDesc ||
                      entry.battleEffects?.[0] ||
                      '点击查看完整特性机制与持有者档案。'

                    return (
                      <article
                        key={entry.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`查看特性 ${entry.nameZh} 详情`}
                        onClick={() => openAbility(entry.nameZh)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            openAbility(entry.nameZh)
                          }
                        }}
                        className="flex cursor-pointer flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-3 text-left transition active:scale-[0.99]"
                      >
                        {/* 顶行：特性名 + 编号世代 + 持有数 */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <h2 className="truncate text-[15px] font-bold tracking-tight text-[var(--dex-text)]">
                                {entry.nameZh}
                              </h2>
                              <span className="lg-num shrink-0 font-mono text-[10.5px] text-[var(--dex-text-muted)]">
                                #{item.paddedId}
                              </span>
                              {entry.generation > 0 && (
                                <span className="lg-num shrink-0 rounded-full border border-sky-300/75 bg-sky-50 px-1.5 py-0 text-[10px] font-medium text-sky-800 whitespace-nowrap dark:border-sky-500/35 dark:bg-sky-500/15 dark:text-sky-200">
                                  G{entry.generation}
                                </span>
                              )}
                            </div>
                            {entry.nameEn && (
                              <p className="mt-0.5 truncate text-[11px] text-[var(--dex-text-muted)]">
                                {entry.nameEn}
                              </p>
                            )}
                          </div>

                          <span
                            className={`lg-num shrink-0 rounded-full border px-2 py-0.5 text-[10.5px] font-medium whitespace-nowrap ${
                              item.holderFormCount === 0
                                ? 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                                : item.isRareExclusive
                                  ? 'border-fuchsia-300/80 bg-fuchsia-50 text-fuchsia-800 dark:border-fuchsia-500/40 dark:bg-fuchsia-500/15 dark:text-fuchsia-200'
                                  : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                            }`}
                          >
                            {formatHolderCountBadge(item.holderSpeciesCount, item.holderFormCount)}
                          </span>
                        </div>

                        {/* 特色角标行 */}
                        {(item.hasOverworld ||
                          item.hasAffectedMoves ||
                          item.hasChanges ||
                          item.isRareExclusive) && (
                          <div className="flex flex-wrap items-center gap-1">
                            {item.hasOverworld && (
                              <span className="inline-flex items-center gap-0.5 rounded-full border border-emerald-300/80 bg-emerald-50 px-2 py-0 text-[10px] font-medium text-emerald-800 whitespace-nowrap dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-200">
                                <Compass className="size-2.5" />
                                对战外
                              </span>
                            )}
                            {item.hasAffectedMoves && (
                              <span className="lg-num inline-flex items-center gap-0.5 rounded-full border border-indigo-300/80 bg-indigo-50 px-2 py-0 text-[10px] font-medium text-indigo-800 whitespace-nowrap dark:border-indigo-500/35 dark:bg-indigo-500/15 dark:text-indigo-200">
                                <Swords className="size-2.5" />
                                联动 {item.affectedMoveCount}
                              </span>
                            )}
                            {item.hasChanges && (
                              <span className="inline-flex items-center gap-0.5 rounded-full border border-amber-300/80 bg-amber-50 px-2 py-0 text-[10px] font-medium text-amber-900 whitespace-nowrap dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-200">
                                <History className="size-2.5" />
                                历代变更
                              </span>
                            )}
                            {item.isRareExclusive && (
                              <span className="inline-flex items-center gap-0.5 rounded-full border border-fuchsia-300/75 bg-fuchsia-50/90 px-2 py-0 text-[10px] font-medium text-fuchsia-800 whitespace-nowrap dark:border-fuchsia-500/35 dark:bg-fuchsia-500/15 dark:text-fuchsia-200">
                                <Crown className="size-2.5" />
                                稀有专属
                              </span>
                            )}
                          </div>
                        )}

                        {/* 简明效果 */}
                        <p className="line-clamp-2 text-xs leading-relaxed text-[var(--dex-text-muted)]">
                          {description}
                        </p>
                        {matchHint && (
                          <div className="rounded-xl border border-sky-200/80 bg-sky-50/75 px-2.5 py-1 text-[11px] leading-snug text-sky-900 dark:border-sky-500/30 dark:bg-sky-950/35 dark:text-sky-200">
                            <span className="mr-1 font-semibold">命中{matchHint.source}：</span>
                            <span className="line-clamp-2">{matchHint.excerpt}</span>
                          </div>
                        )}

                        {/* 底部代表性持有者 */}
                        <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--dex-border)]/55 pt-2">
                          {item.previewHolders.length > 0 ? (
                            <div className="flex min-w-0 items-center gap-1">
                              {item.previewHolders.map((holder, idx) => (
                                <div
                                  key={`${holder.paddedId}-${holder.formKey ?? 'default'}-${holder.mediaId}-${idx}`}
                                  className="relative flex size-8 shrink-0 items-center justify-center rounded-lg border border-[var(--dex-border)]/70 bg-[var(--dex-panel-subtle)]/85 p-0.5"
                                >
                                  <MediaImage
                                    id={holder.mediaId}
                                    fallbackId={holder.id}
                                    variant="artwork"
                                    alt={holder.nameZh}
                                    className="size-full"
                                  />
                                </div>
                              ))}
                              {extraHoldersCount > 0 && (
                                <span className="lg-num inline-flex h-6 items-center rounded-full border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)] px-1.5 text-[10px] font-semibold text-[var(--dex-text-muted)] whitespace-nowrap">
                                  +{extraHoldersCount}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-[var(--dex-text-muted)]">
                              暂无持有者
                            </span>
                          )}

                          <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-sky-700 whitespace-nowrap dark:text-sky-300">
                            <span>详情</span>
                            <ChevronRight className="size-3.5" />
                          </span>
                        </div>
                      </article>
                    )
                  })}
                </div>

                {/* 紧凑单行无折行分页条 */}
                {filteredRows.length > PAGE_SIZE && (
                  <nav
                    ref={pagePickerRef}
                    aria-label="特性百科分页"
                    className="relative flex items-center justify-center pt-3"
                  >
                    {pagePickerOpen && (
                      <div
                        role="dialog"
                        aria-label="选择跳转页数"
                        className="absolute bottom-full left-1/2 z-30 mb-2 w-60 -translate-x-1/2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/98 p-3 shadow-xl"
                      >
                        <div className="mb-2 flex items-center justify-between px-0.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
                          <span>跳转页数</span>
                          <span className="lg-num">共 {totalPages} 页</span>
                        </div>
                        <div className="dex-scroll grid max-h-52 grid-cols-5 gap-1.5 overflow-y-auto">
                          {Array.from({ length: totalPages }, (_, idx) => {
                            const target = idx + 1
                            const active = target === safePage
                            return (
                              <button
                                key={target}
                                type="button"
                                aria-current={active ? 'page' : undefined}
                                onClick={() => handlePageChange(target)}
                                className={`lg-num h-8 cursor-pointer rounded-xl text-xs font-semibold ${
                                  active
                                    ? 'bg-sky-500 text-white'
                                    : 'text-[var(--dex-text)] active:bg-black/10 dark:active:bg-white/10'
                                }`}
                              >
                                {target}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}

                    <div className="inline-flex items-center overflow-hidden rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]">
                      <button
                        type="button"
                        disabled={safePage <= 1}
                        onClick={() => handlePageChange(Math.max(1, safePage - 1))}
                        className="inline-flex h-10 cursor-pointer items-center gap-1 px-3 text-xs font-semibold text-[var(--dex-text)] whitespace-nowrap disabled:opacity-40"
                      >
                        <ChevronLeft className="size-4" />
                        <span>上一页</span>
                      </button>
                      <button
                        type="button"
                        aria-haspopup="dialog"
                        aria-expanded={pagePickerOpen}
                        onClick={() => setPagePickerOpen((open) => !open)}
                        className="lg-num inline-flex h-10 cursor-pointer items-center gap-1 border-x border-[var(--dex-border)] px-3.5 text-xs font-bold text-[var(--dex-text)] whitespace-nowrap"
                      >
                        <span>
                          {safePage} / {totalPages}
                        </span>
                        <ChevronDown
                          className={`size-3.5 opacity-65 transition-transform ${
                            pagePickerOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        disabled={safePage >= totalPages}
                        onClick={() => handlePageChange(Math.min(totalPages, safePage + 1))}
                        className="inline-flex h-10 cursor-pointer items-center gap-1 px-3 text-xs font-semibold text-[var(--dex-text)] whitespace-nowrap disabled:opacity-40"
                      >
                        <span>下一页</span>
                        <ChevronRight className="size-4" />
                      </button>
                    </div>
                  </nav>
                )}
              </section>
            )}

            {/* 安卓特性筛选抽屉 */}
            <AndroidFilterSheet
              open={filterSheetOpen}
              onClose={() => setFilterSheetOpen(false)}
              title="筛选特性"
              subtitle="按初登场世代、实用特征、热门常用与排序精准过滤"
              activeCount={activeFilterCount}
              resultCount={filteredRows.length}
              resultUnit="项特性"
              onReset={handleResetAndroidSheet}
            >
              <div className="flex flex-col gap-4">
                {/* 1. 排序方式 */}
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-bold text-[var(--dex-text)]">排序方式</span>
                  <div className="flex flex-wrap gap-1.5">
                    {SORT_OPTIONS.map((opt) => {
                      const active = sortBy === opt.value
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            setSortBy(opt.value as AbilitySortKey)
                            setPage(1)
                          }}
                          className={`h-9 cursor-pointer rounded-full border px-3 text-xs font-semibold whitespace-nowrap transition ${
                            active
                              ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* 2. 热门与实用特征 */}
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-bold text-[var(--dex-text)]">实用特征与热门</span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      aria-pressed={androidPopularOnly}
                      onClick={() => {
                        setAndroidPopularOnly((v) => !v)
                        setPage(1)
                      }}
                      className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold whitespace-nowrap transition ${
                        androidPopularOnly
                          ? 'border-orange-500 bg-orange-500 text-white'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                      }`}
                    >
                      <Flame className="size-3.5" />
                      <span>热门通用（≥10 种持有）</span>
                      <span
                        className={`lg-num rounded-full px-1.5 text-[10px] font-semibold ${
                          androidPopularOnly
                            ? 'bg-white/20 text-white'
                            : 'bg-black/[0.06] text-[var(--dex-text-muted)] dark:bg-white/10'
                        }`}
                      >
                        {androidPopularCount}
                      </span>
                    </button>

                    {FEATURE_TAG_OPTIONS.map((opt) => {
                      const active = tagFilter === opt.value
                      const count = tagCounts[opt.value]
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setTagFilter(active && opt.value !== 'all' ? 'all' : opt.value)
                            setPage(1)
                          }}
                          className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold whitespace-nowrap transition ${
                            active
                              ? 'border-sky-500 bg-sky-500 text-white'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                          }`}
                        >
                          {opt.icon}
                          <span>{opt.label}</span>
                          <span
                            className={`lg-num rounded-full px-1.5 text-[10px] font-semibold ${
                              active
                                ? 'bg-white/20 text-white'
                                : 'bg-black/[0.06] text-[var(--dex-text-muted)] dark:bg-white/10'
                            }`}
                          >
                            {count}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* 3. 初登场世代 */}
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-bold text-[var(--dex-text)]">初登场世代</span>
                  <div className="flex flex-wrap gap-1.5">
                    {genOptions.map((opt) => {
                      const active = genFilter === opt.value
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            setGenFilter(active && opt.value !== 'all' ? 'all' : opt.value)
                            setPage(1)
                          }}
                          className={`h-8 cursor-pointer rounded-full border px-3 text-xs font-medium whitespace-nowrap transition ${
                            active
                              ? 'border-sky-500 bg-sky-500 text-white'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* 4. 相关入口 */}
                <div className="flex flex-col gap-2 border-t border-[var(--dex-border)]/70 pt-3">
                  <span className="text-xs font-bold text-[var(--dex-text)]">相关入口</span>
                  <Link
                    to="/moves"
                    onClick={() => setFilterSheetOpen(false)}
                    className="inline-flex min-h-10 items-center justify-between gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3.5 text-xs font-semibold text-[var(--dex-text)] whitespace-nowrap"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Swords className="size-4 text-sky-600 dark:text-sky-400" />
                      前往招式百科与组合反查
                    </span>
                    <ChevronRight className="size-4 opacity-60" />
                  </Link>
                </div>
              </div>
            </AndroidFilterSheet>
          </>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {/* 顶部紧凑概览头 */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <GlassButton asChild size="lg" icon={<ArrowLeft />} iconPosition="start">
            <Link to="/">返回图鉴</Link>
          </GlassButton>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="inline-flex items-center gap-1.5 text-lg font-bold tracking-tight sm:text-xl">
                <Sparkles className="size-5 text-sky-600 dark:text-sky-400" />
                <span>特性百科</span>
              </h1>
              {abilities.length > 0 && (
                <span className="lg-num rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
                  收录 {abilities.length} 项
                </span>
              )}
              {!loading && !error && (
                <span className="lg-num rounded-full border border-sky-300/80 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-800 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200">
                  当前命中 {filteredRows.length} 项
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-[var(--dex-text-muted)]">
              按名称、效果关键词、初登场世代与实用机制检索全世代特性，点击卡片查看持有宝可梦与联动招式
            </p>
          </div>
        </div>

        <GlassButton asChild size="lg" icon={<Swords />} iconPosition="start">
          <Link to="/moves">招式百科</Link>
        </GlassButton>
      </header>

      {/* 主体状态：加载中 / 错误 / 内容区 */}
      {loading ? (
        <section
          aria-label="正在加载特性百科数据"
          className="flex min-h-72 flex-col items-center justify-center gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 p-8 text-center"
        >
          <Sparkles className="size-8 animate-pulse text-sky-500/80" />
          <p className="text-sm font-semibold text-[var(--dex-text)]">正在加载全世代特性百科…</p>
          <p className="text-xs text-[var(--dex-text-muted)]">
            首次加载后自动缓存于内存，后续检索与切换秒开。
          </p>
        </section>
      ) : error ? (
        <section
          aria-label="特性百科数据加载失败"
          className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-3xl border border-rose-300/70 bg-rose-50/75 p-8 text-center dark:border-rose-500/40 dark:bg-rose-950/35"
        >
          <p className="text-sm font-bold text-rose-900 dark:text-rose-100">{error}</p>
          <GlassButton icon={<RefreshCw />} onClick={() => void loadData(true)}>
            重新加载
          </GlassButton>
        </section>
      ) : (
        <>
          {/* 搜索与多维筛选面板 */}
          <section
            aria-label="特性百科筛选条件"
            className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4 backdrop-blur-md"
          >
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-[minmax(260px,1.8fr)_minmax(170px,1fr)_minmax(180px,1fr)] lg:items-center">
              {/* 实时搜索框 */}
              <div className="relative md:col-span-2 lg:col-span-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value)
                    setPage(1)
                  }}
                  placeholder="搜中文 / 拼音 / 英文 / 日文 / 简述 / 对战与对战外效果 / 编号"
                  aria-label="搜索特性百科"
                  className="h-12 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-9 pl-10 text-sm text-[var(--dex-text)] outline-none placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:placeholder:text-slate-400"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('')
                      setPage(1)
                    }}
                    aria-label="清空搜索"
                    className="absolute top-1/2 right-3 inline-flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] hover:bg-black/10 hover:text-[var(--dex-text)] dark:hover:bg-white/10"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>

              {/* 初登场世代筛选 */}
              <GlassSelect
                label="初登场世代"
                options={genOptions}
                value={genFilter}
                onValueChange={(val) => {
                  setGenFilter(val ?? 'all')
                  setPage(1)
                }}
                className="w-full [&>*:first-child]:sr-only"
              />

              {/* 排序方式 */}
              <GlassSelect
                label="排序方式"
                options={SORT_OPTIONS}
                value={sortBy}
                onValueChange={(val) => {
                  const next = (val as AbilitySortKey) || 'id'
                  setSortBy(VALID_SORTS.has(next) ? next : 'id')
                  setPage(1)
                }}
                className="w-full [&>*:first-child]:sr-only"
              />
            </div>

            {/* 实用特征快捷筛选胶囊 */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-[var(--dex-text-muted)]">
                实用特征：
              </span>
              {FEATURE_TAG_OPTIONS.map((opt) => {
                const active = tagFilter === opt.value
                const count = tagCounts[opt.value]
                return (
                  <button
                    key={opt.value}
                    type="button"
                    title={opt.title}
                    aria-pressed={active}
                    onClick={() => {
                      setTagFilter(active && opt.value !== 'all' ? 'all' : opt.value)
                      setPage(1)
                    }}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                      active
                        ? 'border-sky-500 bg-sky-500 text-white shadow-xs'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:border-sky-400/60 hover:text-[var(--dex-text)]'
                    }`}
                  >
                    {opt.icon}
                    <span>{opt.label}</span>
                    <span
                      className={`lg-num rounded-full px-1.5 py-0 text-[10px] font-semibold ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-black/[0.06] text-[var(--dex-text-muted)] dark:bg-white/10'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                )
              })}
            </div>

            {/* 筛选结果统计与重置栏 */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--dex-border)]/60 pt-2.5 text-xs text-[var(--dex-text-muted)]">
              <span className="lg-num">
                共筛选出{' '}
                <strong className="text-[var(--dex-text)]">{filteredRows.length}</strong> /{' '}
                {abilities.length} 项特性
                {filteredRows.length > PAGE_SIZE
                  ? ` · 当前第 ${safePage} / ${totalPages} 页`
                  : ''}
              </span>

              <div className="flex items-center gap-2">
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleReset}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 py-1 text-xs font-medium text-[var(--dex-text)] transition-colors hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:hover:bg-white/10"
                  >
                    <RotateCcw className="size-3.5" />
                    重置筛选
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* 特性卡片网格 */}
          {filteredRows.length === 0 ? (
            <section
              aria-label="无匹配特性"
              className="flex min-h-60 flex-col items-center justify-center gap-2.5 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-6 py-12 text-center backdrop-blur-md"
            >
              <Sparkles className="size-8 text-[var(--dex-text-muted)]/60" />
              <p className="text-sm font-semibold text-[var(--dex-text)]">
                未找到符合条件的特性
              </p>
              <p className="max-w-md text-xs text-[var(--dex-text-muted)]">
                尝试更换关键词、放宽初登场世代或实用特征条件，也可一键恢复全部 {abilities.length}{' '}
                项特性。
              </p>
              <button
                type="button"
                onClick={handleReset}
                className="mt-1 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-sky-300/80 bg-sky-50 px-4 py-1.5 text-xs font-semibold text-sky-800 transition-colors hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25"
              >
                <RotateCcw className="size-3.5" />
                清空全部筛选
              </button>
            </section>
          ) : (
            <section aria-label="全量特性列表">
              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
                {pagedRows.map(({ item, matchHint }) => {
                  const { entry } = item
                  const extraHoldersCount = Math.max(
                    0,
                    item.holderFormCount - item.previewHolders.length,
                  )
                  const subName = [entry.nameEn, entry.nameJa].filter(Boolean).join(' · ')
                  const description =
                    entry.shortDesc || entry.battleEffects?.[0] || '点击查看完整特性机制与持有者档案。'

                  return (
                    <article
                      key={entry.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`查看特性 ${entry.nameZh} 详情`}
                      onClick={() => openAbility(entry.nameZh)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          openAbility(entry.nameZh)
                        }
                      }}
                      className="group relative flex h-full cursor-pointer flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4 text-left backdrop-blur-md transition-all duration-200 hover:-translate-y-0.5 hover:border-sky-400/75 hover:shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:hover:border-sky-400/55"
                    >
                      {/* 顶部元信息行：编号 + 世代 + 持有数 */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="lg-num rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--dex-text-muted)]">
                            #{item.paddedId}
                          </span>
                          {entry.generation > 0 && (
                            <span className="rounded-full border border-sky-300/80 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800 dark:border-sky-500/35 dark:bg-sky-500/15 dark:text-sky-200">
                              {getGenLabel(entry.generation)}
                            </span>
                          )}
                        </div>

                        <span
                          title={
                            item.holderFormCount === 0
                              ? '目前没有任何宝可梦持有此特性'
                              : `共 ${item.holderSpeciesCount} 个物种、${item.holderFormCount} 个形态记录`
                          }
                          className={`lg-num rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                            item.holderFormCount === 0
                              ? 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                              : item.isRareExclusive
                                ? 'border-fuchsia-300/80 bg-fuchsia-50 text-fuchsia-800 dark:border-fuchsia-500/40 dark:bg-fuchsia-500/15 dark:text-fuchsia-200'
                                : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                          }`}
                        >
                          {formatHolderCountBadge(item.holderSpeciesCount, item.holderFormCount)}
                        </span>
                      </div>

                      {/* 标题与英/日副名 */}
                      <div className="min-w-0">
                        <h2 className="truncate text-base font-bold tracking-tight text-[var(--dex-text)] transition-colors group-hover:text-sky-700 dark:group-hover:text-sky-300">
                          {entry.nameZh}
                        </h2>
                        {subName && (
                          <p className="mt-0.5 truncate text-xs text-[var(--dex-text-muted)]">
                            {subName}
                          </p>
                        )}
                      </div>

                      {/* 特色角标行 */}
                      {(item.hasOverworld ||
                        item.hasAffectedMoves ||
                        item.hasChanges ||
                        item.isRareExclusive) && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.hasOverworld && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/80 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-200">
                              <Compass className="size-3" />
                              对战外效果
                            </span>
                          )}
                          {item.hasAffectedMoves && (
                            <span className="lg-num inline-flex items-center gap-1 rounded-full border border-indigo-300/80 bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-800 dark:border-indigo-500/35 dark:bg-indigo-500/15 dark:text-indigo-200">
                              <Swords className="size-3" />
                              联动招式 {item.affectedMoveCount}
                            </span>
                          )}
                          {item.hasChanges && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/80 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-200">
                              <History className="size-3" />
                              历代变更
                            </span>
                          )}
                          {item.isRareExclusive && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-fuchsia-300/75 bg-fuchsia-50/90 px-2 py-0.5 text-[11px] font-medium text-fuchsia-800 dark:border-fuchsia-500/35 dark:bg-fuchsia-500/15 dark:text-fuchsia-200">
                              <Crown className="size-3" />
                              稀有专属
                            </span>
                          )}
                        </div>
                      )}

                      {/* 简明效果描述 + 命中深层效果时的摘录 */}
                      <div className="flex flex-col gap-1.5">
                        <p className="line-clamp-3 text-[13px] leading-relaxed text-[var(--dex-text-muted)]">
                          {description}
                        </p>
                        {matchHint && (
                          <div className="rounded-2xl border border-sky-200/80 bg-sky-50/75 px-2.5 py-1.5 text-[11px] leading-relaxed text-sky-900 dark:border-sky-500/30 dark:bg-sky-950/35 dark:text-sky-200">
                            <span className="mr-1 font-semibold">命中{matchHint.source}：</span>
                            <span className="line-clamp-2">{matchHint.excerpt}</span>
                          </div>
                        )}
                      </div>

                      {/* 底部代表性持有者预览条 */}
                      <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--dex-border)]/60 pt-3">
                        {item.previewHolders.length > 0 ? (
                          <div className="flex min-w-0 items-center gap-1.5">
                            {item.previewHolders.map((holder, idx) => (
                              <div
                                key={`${holder.paddedId}-${holder.formKey ?? 'default'}-${holder.mediaId}-${idx}`}
                                title={formatHolderTooltip(holder)}
                                className="relative flex size-9 shrink-0 items-center justify-center rounded-xl border border-[var(--dex-border)]/75 bg-[var(--dex-panel-subtle)]/85 p-0.5"
                              >
                                <MediaImage
                                  id={holder.mediaId}
                                  fallbackId={holder.id}
                                  variant="artwork"
                                  alt={holder.nameZh}
                                  className="size-full"
                                />
                              </div>
                            ))}
                            {extraHoldersCount > 0 && (
                              <span className="lg-num inline-flex h-7 items-center rounded-full border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)] px-2 text-[11px] font-semibold text-[var(--dex-text-muted)]">
                                +{extraHoldersCount}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-[var(--dex-text-muted)]">
                            暂无已分配宝可梦
                          </span>
                        )}

                        <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-sky-700 dark:text-sky-300">
                          <span>详情</span>
                          <ChevronRight className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
                        </span>
                      </div>
                    </article>
                  )
                })}
              </div>

              {/* 紧凑分页条（与大厅同款一体液态玻璃分页控件） */}
              {filteredRows.length > PAGE_SIZE && (
                <nav
                  ref={pagePickerRef}
                  aria-label="特性百科分页"
                  className="relative flex flex-wrap items-center justify-center gap-3 pt-5"
                >
                  {pagePickerOpen && (
                    <div
                      role="dialog"
                      aria-label="选择跳转页数"
                      className="absolute bottom-full left-1/2 z-30 mb-2.5 w-60 -translate-x-1/2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-3 shadow-xl backdrop-blur-xl"
                    >
                      <div className="mb-2 flex items-center justify-between px-0.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
                        <span>跳转页数</span>
                        <span className="lg-num">共 {totalPages} 页</span>
                      </div>
                      <div className="dex-scroll grid max-h-52 grid-cols-5 gap-1.5 overflow-y-auto">
                        {Array.from({ length: totalPages }, (_, idx) => {
                          const target = idx + 1
                          const active = target === safePage
                          return (
                            <button
                              key={target}
                              type="button"
                              aria-current={active ? 'page' : undefined}
                              onClick={() => handlePageChange(target)}
                              className={`lg-num h-8 cursor-pointer rounded-xl text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                                active
                                  ? 'bg-sky-500 text-white shadow-sm'
                                  : 'text-[var(--dex-text)] hover:bg-black/6 dark:hover:bg-white/10'
                              }`}
                            >
                              {target}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  <GlassButtonGroup size="md" aria-label="翻页控制">
                    <GlassButtonGroupItem
                      disabled={safePage <= 1}
                      onClick={() => handlePageChange(Math.max(1, safePage - 1))}
                    >
                      <ChevronLeft />
                      上一页
                    </GlassButtonGroupItem>
                    <GlassButtonGroupSeparator />
                    <GlassButtonGroupItem
                      aria-haspopup="dialog"
                      aria-expanded={pagePickerOpen}
                      aria-label={`当前第 ${safePage} 页，共 ${totalPages} 页，点击选择页数`}
                      onClick={() => setPagePickerOpen((open) => !open)}
                      className="lg-num gap-1 px-3 text-sm font-medium"
                    >
                      <span>
                        {safePage} / {totalPages}
                      </span>
                      <ChevronDown
                        className={`size-3.5 opacity-65 transition-transform duration-150 ${
                          pagePickerOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </GlassButtonGroupItem>
                    <GlassButtonGroupSeparator />
                    <GlassButtonGroupItem
                      disabled={safePage >= totalPages}
                      onClick={() => handlePageChange(Math.min(totalPages, safePage + 1))}
                    >
                      下一页
                      <ChevronRight />
                    </GlassButtonGroupItem>
                  </GlassButtonGroup>
                </nav>
              )}
            </section>
          )}
        </>
      )}
    </div>
  )
}

export default AbilitiesPage
