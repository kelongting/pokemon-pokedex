import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useBackHandler } from '@/lib/backHandler'
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Backpack,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudRain,
  Gem,
  GitBranch,
  Heart,
  MapPin,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  UserCheck,
  Users,
  X,
  Zap,
} from 'lucide-react'
import { AndroidFilterSheet } from '@/components/AndroidFilterSheet'
import { useItemDialog } from '@/components/ItemDetailDialog'
import { ItemIcon } from '@/components/ItemIcon'
import { useMoveDialog } from '@/components/MoveDetailDialog'
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
} from '@/components/liquid-glass'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { findAliasMatches, type AliasMatchResult } from '@/data/pokemonAliases'
import {
  EVOLUTION_CATEGORY_LABELS,
  EVOLUTION_CATEGORY_ORDER,
  loadEvolutionIndex,
  type EvolutionCategory,
  type EvolutionEdge,
  type EvolutionIndexDataset,
} from '@/lib/breedingEngine'
import { loadPokedexIndex, padPokemonId } from '@/lib/dataLoader'
import { matchPinyinScore } from '@/lib/pinyinMatch'
import { isAndroidApp } from '@/lib/platform'
import {
  buildFormDetailUrl,
  expandSearchQueryVariants,
  findSpeciesFormByName,
  normalizePokemonSearchText,
} from '@/lib/pokemonSearch'
import { GENERATIONS } from '@/lib/typeColors'
import type { PokemonIndexItem } from '@/types/pokemon'

export interface EvolutionsPageProps {
  items?: PokemonIndexItem[]
}

type EvolutionScope = 'special' | 'all'
type CategoryFilter = EvolutionCategory | 'all'
type AndroidEvoSortKey = 'default' | 'from-id-asc' | 'to-id-asc' | 'to-id-desc'

const ANDROID_EVO_SORT_OPTIONS: ReadonlyArray<{ value: AndroidEvoSortKey; label: string }> = [
  { value: 'default', label: '默认顺序' },
  { value: 'from-id-asc', label: '进化前编号' },
  { value: 'to-id-asc', label: '进化后编号 ↑' },
  { value: 'to-id-desc', label: '进化后编号 ↓' },
]

function resolveEdgeGeneration(
  item: IndexedEvolutionEdge,
  indexById: Map<number, PokemonIndexItem>,
): number {
  const formText = `${item.edge.toForm ?? ''} ${item.edge.fromForm ?? ''}`
  if (formText.includes('帕底亚')) return 9
  if (formText.includes('洗翠') || formText.includes('伽勒尔')) return 8
  if (formText.includes('阿罗拉')) return 7
  return (
    indexById.get(item.edge.toId)?.generation ??
    indexById.get(item.edge.fromId)?.generation ??
    0
  )
}

interface EvolutionsUrlState {
  scope: EvolutionScope
  cat: CategoryFilter
  singlePlayer: boolean
  q: string
  page: number
}

interface ResolvedEndpoint {
  id: number
  paddedId: string
  nameZh: string
  formLabel?: string
  formKey?: string
  mediaId: number
  detailUrl: string
  types: EvolutionEdge['fromTypes']
  normNameZh: string
  normForm: string
  normNameEn: string
  normNameJa: string
}

interface IndexedEvolutionEdge {
  edge: EvolutionEdge
  from: ResolvedEndpoint
  to: ResolvedEndpoint
  normCondition: string
  normSinglePlayerAlt: string
  normItems: string[]
  normMoves: string[]
  normCategoryLabels: string
}

const PAGE_SIZE = 36

const VALID_CATEGORIES: ReadonlySet<string> = new Set<string>(EVOLUTION_CATEGORY_ORDER)

/** 面向玩家反查习惯的 13 类进化条件展示顺序（高检索频率特殊进化前置，常规等级置尾） */
const DISPLAY_CATEGORY_ORDER: readonly EvolutionCategory[] = [
  'stone',
  'item-use',
  'item-hold',
  'trade',
  'friendship',
  'move',
  'time',
  'special',
  'location',
  'gender',
  'party',
  'weather',
  'level',
] as const

const EVOLUTION_STONE_NAMES: ReadonlySet<string> = new Set([
  '火之石',
  '水之石',
  '雷之石',
  '叶之石',
  '月之石',
  '日之石',
  '光之石',
  '暗之石',
  '觉醒之石',
  '冰之石',
])

interface CategoryVisualMeta {
  label: string
  shortHint: string
  icon: ReactNode
  pillActiveClass: string
  pillIdleClass: string
  badgeClass: string
}

const CATEGORY_VISUALS: Record<EvolutionCategory, CategoryVisualMeta> = {
  stone: {
    label: EVOLUTION_CATEGORY_LABELS.stone,
    shortHint: '使用火/水/雷/叶/月/日/光/暗/觉醒/冰之石触发进化',
    icon: <Gem className="size-3.5" />,
    pillActiveClass: 'border-amber-500 bg-amber-500 text-white shadow-xs dark:border-amber-400',
    pillIdleClass:
      'border-amber-300/75 bg-amber-50/75 text-amber-900 hover:border-amber-500 dark:border-amber-500/35 dark:bg-amber-950/35 dark:text-amber-200 dark:hover:border-amber-400',
    badgeClass:
      'border-amber-300/85 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200',
  },
  'item-use': {
    label: EVOLUTION_CATEGORY_LABELS['item-use'],
    shortHint: '直接对宝可梦使用专属进化道具（茶壶、糖果苹果、铠甲、联系绳等）',
    icon: <Package className="size-3.5" />,
    pillActiveClass: 'border-teal-600 bg-teal-600 text-white shadow-xs dark:border-teal-400',
    pillIdleClass:
      'border-teal-300/75 bg-teal-50/75 text-teal-900 hover:border-teal-500 dark:border-teal-500/35 dark:bg-teal-950/35 dark:text-teal-200 dark:hover:border-teal-400',
    badgeClass:
      'border-teal-300/85 bg-teal-50 text-teal-900 dark:border-teal-500/40 dark:bg-teal-500/15 dark:text-teal-200',
  },
  'item-hold': {
    label: EVOLUTION_CATEGORY_LABELS['item-hold'],
    shortHint: '携带特定道具后升级或连接交换触发进化',
    icon: <Backpack className="size-3.5" />,
    pillActiveClass: 'border-indigo-600 bg-indigo-600 text-white shadow-xs dark:border-indigo-400',
    pillIdleClass:
      'border-indigo-300/75 bg-indigo-50/75 text-indigo-900 hover:border-indigo-500 dark:border-indigo-500/35 dark:bg-indigo-950/35 dark:text-indigo-200 dark:hover:border-indigo-400',
    badgeClass:
      'border-indigo-300/85 bg-indigo-50 text-indigo-900 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-200',
  },
  trade: {
    label: EVOLUTION_CATEGORY_LABELS.trade,
    shortHint: '通过连接交换触发进化（部分在《传说 阿尔宙斯》支持单机替代方案）',
    icon: <ArrowLeftRight className="size-3.5" />,
    pillActiveClass: 'border-rose-600 bg-rose-600 text-white shadow-xs dark:border-rose-400',
    pillIdleClass:
      'border-rose-300/75 bg-rose-50/75 text-rose-900 hover:border-rose-500 dark:border-rose-500/35 dark:bg-rose-950/35 dark:text-rose-200 dark:hover:border-rose-400',
    badgeClass:
      'border-rose-300/85 bg-rose-50 text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200',
  },
  friendship: {
    label: EVOLUTION_CATEGORY_LABELS.friendship,
    shortHint: '提升亲密度或友好度后升级触发进化',
    icon: <Heart className="size-3.5" />,
    pillActiveClass: 'border-pink-600 bg-pink-600 text-white shadow-xs dark:border-pink-400',
    pillIdleClass:
      'border-pink-300/75 bg-pink-50/75 text-pink-900 hover:border-pink-500 dark:border-pink-500/35 dark:bg-pink-950/35 dark:text-pink-200 dark:hover:border-pink-400',
    badgeClass:
      'border-pink-300/85 bg-pink-50 text-pink-900 dark:border-pink-500/40 dark:bg-pink-500/15 dark:text-pink-200',
  },
  move: {
    label: EVOLUTION_CATEGORY_LABELS.move,
    shortHint: '学会特定招式（或累计施放特定次数）后触发进化',
    icon: <Zap className="size-3.5" />,
    pillActiveClass: 'border-violet-600 bg-violet-600 text-white shadow-xs dark:border-violet-400',
    pillIdleClass:
      'border-violet-300/75 bg-violet-50/75 text-violet-900 hover:border-violet-500 dark:border-violet-500/35 dark:bg-violet-950/35 dark:text-violet-200 dark:hover:border-violet-400',
    badgeClass:
      'border-violet-300/85 bg-violet-50 text-violet-900 dark:border-violet-500/40 dark:bg-violet-500/15 dark:text-violet-200',
  },
  time: {
    label: EVOLUTION_CATEGORY_LABELS.time,
    shortHint: '限定白天、夜晚、黄昏或满月时段触发进化',
    icon: <Clock className="size-3.5" />,
    pillActiveClass: 'border-sky-600 bg-sky-600 text-white shadow-xs dark:border-sky-400',
    pillIdleClass:
      'border-sky-300/75 bg-sky-50/75 text-sky-900 hover:border-sky-500 dark:border-sky-500/35 dark:bg-sky-950/35 dark:text-sky-200 dark:hover:border-sky-400',
    badgeClass:
      'border-sky-300/85 bg-sky-50 text-sky-900 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200',
  },
  special: {
    label: EVOLUTION_CATEGORY_LABELS.special,
    shortHint: '倒置主机、原地旋转、受击扣血、Let’s Go 步行、击中要害等奇葩/特殊机制',
    icon: <Sparkles className="size-3.5" />,
    pillActiveClass: 'border-fuchsia-600 bg-fuchsia-600 text-white shadow-xs dark:border-fuchsia-400',
    pillIdleClass:
      'border-fuchsia-300/75 bg-fuchsia-50/75 text-fuchsia-900 hover:border-fuchsia-500 dark:border-fuchsia-500/35 dark:bg-fuchsia-950/35 dark:text-fuchsia-200 dark:hover:border-fuchsia-400',
    badgeClass:
      'border-fuchsia-300/85 bg-fuchsia-50 text-fuchsia-900 dark:border-fuchsia-500/40 dark:bg-fuchsia-500/15 dark:text-fuchsia-200',
  },
  location: {
    label: EVOLUTION_CATEGORY_LABELS.location,
    shortHint: '需要在特定地区、磁场、岩石、恶/水之挂轴或地图地标处触发进化',
    icon: <MapPin className="size-3.5" />,
    pillActiveClass: 'border-emerald-600 bg-emerald-600 text-white shadow-xs dark:border-emerald-400',
    pillIdleClass:
      'border-emerald-300/75 bg-emerald-50/75 text-emerald-900 hover:border-emerald-500 dark:border-emerald-500/35 dark:bg-emerald-950/35 dark:text-emerald-200 dark:hover:border-emerald-400',
    badgeClass:
      'border-emerald-300/85 bg-emerald-50 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200',
  },
  gender: {
    label: EVOLUTION_CATEGORY_LABELS.gender,
    shortHint: '仅限雄性或雌性宝可梦才能触发的分支进化',
    icon: <UserCheck className="size-3.5" />,
    pillActiveClass: 'border-orange-600 bg-orange-600 text-white shadow-xs dark:border-orange-400',
    pillIdleClass:
      'border-orange-300/75 bg-orange-50/75 text-orange-900 hover:border-orange-500 dark:border-orange-500/35 dark:bg-orange-950/35 dark:text-orange-200 dark:hover:border-orange-400',
    badgeClass:
      'border-orange-300/85 bg-orange-50 text-orange-900 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-200',
  },
  party: {
    label: EVOLUTION_CATEGORY_LABELS.party,
    shortHint: '需要同行队伍中存在特定宝可梦、特定属性或空位',
    icon: <Users className="size-3.5" />,
    pillActiveClass: 'border-cyan-600 bg-cyan-600 text-white shadow-xs dark:border-cyan-400',
    pillIdleClass:
      'border-cyan-300/75 bg-cyan-50/75 text-cyan-900 hover:border-cyan-500 dark:border-cyan-500/35 dark:bg-cyan-950/35 dark:text-cyan-200 dark:hover:border-cyan-400',
    badgeClass:
      'border-cyan-300/85 bg-cyan-50 text-cyan-900 dark:border-cyan-500/40 dark:bg-cyan-500/15 dark:text-cyan-200',
  },
  weather: {
    label: EVOLUTION_CATEGORY_LABELS.weather,
    shortHint: '需要在雨天或起雾等大地图天气下升级触发进化',
    icon: <CloudRain className="size-3.5" />,
    pillActiveClass: 'border-blue-600 bg-blue-600 text-white shadow-xs dark:border-blue-400',
    pillIdleClass:
      'border-blue-300/75 bg-blue-50/75 text-blue-900 hover:border-blue-500 dark:border-blue-500/35 dark:bg-blue-950/35 dark:text-blue-200 dark:hover:border-blue-400',
    badgeClass:
      'border-blue-300/85 bg-blue-50 text-blue-900 dark:border-blue-500/40 dark:bg-blue-500/15 dark:text-blue-200',
  },
  level: {
    label: EVOLUTION_CATEGORY_LABELS.level,
    shortHint: '达到指定等级（或满足附加条件后升级）触发进化',
    icon: <TrendingUp className="size-3.5" />,
    pillActiveClass:
      'border-slate-700 bg-slate-700 text-white shadow-xs dark:border-slate-400 dark:bg-slate-200 dark:text-slate-950',
    pillIdleClass:
      'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:border-slate-400 hover:text-[var(--dex-text)]',
    badgeClass:
      'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]',
  },
}

function parseUrlState(params: URLSearchParams): EvolutionsUrlState {
  const rawScope = (params.get('scope') ?? '').trim().toLowerCase()
  const scope: EvolutionScope = rawScope === 'all' ? 'all' : 'special'

  const rawCat = (params.get('cat') ?? '').trim()
  const cat: CategoryFilter = VALID_CATEGORIES.has(rawCat) ? (rawCat as EvolutionCategory) : 'all'

  const rawSp = (params.get('singlePlayer') ?? '').trim().toLowerCase()
  const singlePlayer = rawSp === '1' || rawSp === 'true'

  const q = params.get('q') ?? ''

  const rawPage = Number.parseInt(params.get('page') ?? '', 10)
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1

  return { scope, cat, singlePlayer, q, page }
}

function buildUrlParams(state: EvolutionsUrlState): URLSearchParams {
  const params = new URLSearchParams()
  if (state.scope === 'all') params.set('scope', 'all')
  if (state.cat !== 'all') params.set('cat', state.cat)
  if (state.singlePlayer) params.set('singlePlayer', '1')
  const trimmedQ = state.q.trim()
  if (trimmedQ) params.set('q', trimmedQ)
  if (state.page > 1) params.set('page', String(state.page))
  return params
}

function safePadId(id: number): string {
  try {
    return padPokemonId(id)
  } catch {
    return String(id).padStart(4, '0')
  }
}

function resolveEndpoint(
  speciesId: number,
  nameZh: string,
  rawForm: string | undefined,
  types: EvolutionEdge['fromTypes'],
  indexById: Map<number, PokemonIndexItem>,
): ResolvedEndpoint {
  const paddedId = safePadId(speciesId)
  const species = indexById.get(speciesId)
  const formLabel = rawForm?.trim() || undefined

  let mediaId = speciesId
  let formKey: string | undefined

  if (formLabel && species) {
    const isExplicitDefault =
      Boolean(species.defaultFormName) &&
      normalizePokemonSearchText(species.defaultFormName!) === normalizePokemonSearchText(formLabel)

    if (!isExplicitDefault) {
      const matchedForm = findSpeciesFormByName(species, formLabel)
      if (matchedForm) {
        mediaId = matchedForm.mediaId
        formKey = matchedForm.isDefault ? undefined : matchedForm.formKey
      }
    }
  }

  return {
    id: speciesId,
    paddedId,
    nameZh,
    formLabel,
    formKey,
    mediaId,
    detailUrl: buildFormDetailUrl(paddedId, formKey),
    types,
    normNameZh: normalizePokemonSearchText(nameZh),
    normForm: normalizePokemonSearchText(formLabel ?? ''),
    normNameEn: normalizePokemonSearchText(species?.nameEn ?? ''),
    normNameJa: normalizePokemonSearchText(species?.nameJa ?? ''),
  }
}

function buildIndexedEdges(
  edges: EvolutionEdge[],
  indexById: Map<number, PokemonIndexItem>,
): IndexedEvolutionEdge[] {
  return edges.map((edge) => {
    const from = resolveEndpoint(
      edge.fromId,
      edge.fromNameZh,
      edge.fromForm,
      edge.fromTypes,
      indexById,
    )
    const to = resolveEndpoint(edge.toId, edge.toNameZh, edge.toForm, edge.toTypes, indexById)
    const catLabels = edge.categories.map((c) => EVOLUTION_CATEGORY_LABELS[c] ?? c).join(' ')
    return {
      edge,
      from,
      to,
      normCondition: normalizePokemonSearchText(edge.condition),
      normSinglePlayerAlt: normalizePokemonSearchText(edge.singlePlayerAlt ?? ''),
      normItems: edge.mentionedItems.map((it) => normalizePokemonSearchText(it)),
      normMoves: edge.mentionedMoves.map((mv) => normalizePokemonSearchText(mv)),
      normCategoryLabels: normalizePokemonSearchText(catLabels),
    }
  })
}

interface PreparedQueryToken {
  raw: string
  variants: string[]
  digit: string
  isDigits: boolean
  canPinyin: boolean
  aliasMatches: AliasMatchResult[]
}

function prepareQueryTokens(rawQuery: string): PreparedQueryToken[] {
  return rawQuery
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((raw) => {
      const lower = raw.toLowerCase()
      const digit = lower.replace(/^#/, '')
      const cleanedAscii = lower.replace(/[\s\-_'’·・.]+/g, '')
      const canPinyin =
        cleanedAscii.length >= 2 && /^[a-z0-9]+$/.test(cleanedAscii) && /[a-z]/.test(cleanedAscii)
      return {
        raw,
        variants: expandSearchQueryVariants(raw),
        digit,
        isDigits: /^\d+$/.test(digit),
        canPinyin,
        aliasMatches: findAliasMatches(raw),
      }
    })
}

function endpointMatchesAlias(ep: ResolvedEndpoint, aliases: AliasMatchResult[]): boolean {
  if (aliases.length === 0) return false
  for (const hit of aliases) {
    if (hit.dexId !== ep.id) continue
    if (!hit.formKey) return true
    if (hit.formKey === 'default') {
      if (!ep.formKey) return true
      continue
    }
    if (ep.formKey === hit.formKey) return true
  }
  return false
}

function endpointMatchesToken(ep: ResolvedEndpoint, token: PreparedQueryToken): boolean {
  if (token.isDigits) {
    if (String(ep.id) === token.digit || ep.paddedId.includes(token.digit)) return true
  }
  if (endpointMatchesAlias(ep, token.aliasMatches)) return true
  for (const v of token.variants) {
    if (
      ep.normNameZh.includes(v) ||
      (ep.normForm && ep.normForm.includes(v)) ||
      (ep.normForm && `${ep.normForm}${ep.normNameZh}`.includes(v)) ||
      (ep.normForm && `${ep.normNameZh}${ep.normForm}`.includes(v)) ||
      (ep.normNameEn && ep.normNameEn.includes(v)) ||
      (ep.normNameJa && ep.normNameJa.includes(v))
    ) {
      return true
    }
  }
  if (token.canPinyin) {
    if (matchPinyinScore(token.raw, ep.nameZh) >= 65) return true
    if (ep.formLabel && matchPinyinScore(token.raw, `${ep.formLabel}${ep.nameZh}`) >= 65) {
      return true
    }
  }
  return false
}

function edgeMatchesToken(item: IndexedEvolutionEdge, token: PreparedQueryToken): boolean {
  if (endpointMatchesToken(item.from, token) || endpointMatchesToken(item.to, token)) {
    return true
  }

  for (const v of token.variants) {
    if (
      item.normCondition.includes(v) ||
      (item.normSinglePlayerAlt && item.normSinglePlayerAlt.includes(v)) ||
      item.normCategoryLabels.includes(v) ||
      item.normItems.some((it) => it.includes(v)) ||
      item.normMoves.some((mv) => mv.includes(v))
    ) {
      return true
    }
  }

  if (token.canPinyin) {
    for (const itemName of item.edge.mentionedItems) {
      if (matchPinyinScore(token.raw, itemName) >= 65) return true
    }
    for (const moveName of item.edge.mentionedMoves) {
      if (matchPinyinScore(token.raw, moveName) >= 65) return true
    }
  }

  return false
}

function edgeMatchesAllTokens(
  item: IndexedEvolutionEdge,
  tokens: PreparedQueryToken[],
): boolean {
  if (tokens.length === 0) return true
  return tokens.every((t) => edgeMatchesToken(item, t))
}

function EndpointLinkCard({
  endpoint,
  roleLabel,
}: {
  endpoint: ResolvedEndpoint
  roleLabel: '进化前' | '进化后'
}) {
  const fullName = endpoint.formLabel
    ? `${endpoint.nameZh}（${endpoint.formLabel}）`
    : endpoint.nameZh

  return (
    <Link
      to={endpoint.detailUrl}
      aria-label={`${roleLabel}：${fullName}，点击查看图鉴详情`}
      className="group/ep flex flex-col items-center gap-1.5 rounded-2xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/55 p-2.5 text-center transition-colors hover:border-sky-500/80 hover:bg-sky-50/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:hover:border-sky-400/70 dark:hover:bg-sky-950/30"
    >
      <div className="relative flex size-16 shrink-0 items-center justify-center rounded-xl border border-black/6 bg-[var(--dex-panel-bg)] p-1 dark:border-white/10">
        <MediaImage
          id={endpoint.mediaId}
          fallbackId={endpoint.id}
          variant="artwork"
          fallbackVariant="home"
          alt={fullName}
          className="size-full transition-transform duration-200 group-hover/ep:scale-105"
        />
      </div>

      <div className="flex w-full min-w-0 flex-col items-center gap-0.5">
        <span className="lg-num text-[10px] font-medium text-[var(--dex-text-muted)]">
          #{endpoint.paddedId}
        </span>
        <span className="max-w-full truncate text-xs font-bold text-[var(--dex-text)] transition-colors group-hover/ep:text-sky-700 sm:text-[13px] dark:group-hover/ep:text-sky-300">
          {endpoint.nameZh}
        </span>
        {endpoint.formLabel && (
          <span
            title={endpoint.formLabel}
            className="max-w-full truncate rounded-full border border-[var(--dex-border)]/80 bg-[var(--dex-panel-bg)] px-1.5 py-0 text-[10px] text-[var(--dex-text-muted)]"
          >
            {endpoint.formLabel}
          </span>
        )}
      </div>

      {endpoint.types.length > 0 && (
        <div className="flex flex-wrap justify-center gap-1">
          {endpoint.types.map((t) => (
            <TypeBadge key={t} type={t} size="sm" />
          ))}
        </div>
      )}
    </Link>
  )
}

export function EvolutionsPage({ items: propItems }: EvolutionsPageProps = {}) {
  const [searchParams, setSearchParams] = useSearchParams()
  const { openItem } = useItemDialog()
  const { openMove } = useMoveDialog()

  const initialState = useMemo(() => parseUrlState(searchParams), [])
  const [scope, setScope] = useState<EvolutionScope>(initialState.scope)
  const [catFilter, setCatFilter] = useState<CategoryFilter>(initialState.cat)
  const [singlePlayerOnly, setSinglePlayerOnly] = useState<boolean>(initialState.singlePlayer)
  const [query, setQuery] = useState<string>(initialState.q)
  const [page, setPage] = useState<number>(initialState.page)
  const [pagePickerOpen, setPagePickerOpen] = useState(false)
  const [filterSheetOpen, setFilterSheetOpen] = useState(false)
  const [androidGenFilter, setAndroidGenFilter] = useState<string>('all')
  const [androidSortBy, setAndroidSortBy] = useState<AndroidEvoSortKey>('default')
  const isAndroid = isAndroidApp()

  const [dataset, setDataset] = useState<EvolutionIndexDataset | null>(null)
  const [fallbackIndexItems, setFallbackIndexItems] = useState<PokemonIndexItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const lastSearchRef = useRef<string>(searchParams.toString())
  const pagePickerRef = useRef<HTMLElement>(null)

  const hasPropItems = Boolean(propItems && propItems.length > 0)
  const effectiveIndexItems = hasPropItems ? propItems! : fallbackIndexItems

  const loadData = useCallback(
    async (force = false) => {
      setLoading(true)
      setError(null)
      try {
        const [evoData, idxData] = await Promise.all([
          loadEvolutionIndex(force),
          hasPropItems ? Promise.resolve<PokemonIndexItem[] | null>(null) : loadPokedexIndex(force),
        ])
        setDataset(evoData)
        if (idxData) setFallbackIndexItems(idxData)
      } catch (err) {
        setError(err instanceof Error ? err.message : '特殊进化索引数据加载失败，请重试。')
      } finally {
        setLoading(false)
      }
    },
    [hasPropItems],
  )

  useEffect(() => {
    void loadData(false)
  }, [loadData])

  // 响应外部 URL 变更（如浏览器前进/后退或带参跳转）
  useEffect(() => {
    const currentStr = searchParams.toString()
    if (currentStr === lastSearchRef.current) return
    lastSearchRef.current = currentStr
    const parsed = parseUrlState(searchParams)
    setScope(parsed.scope)
    setCatFilter(parsed.cat)
    setSinglePlayerOnly(parsed.singlePlayer)
    setQuery(parsed.q)
    setPage(parsed.page)
  }, [searchParams])

  // 本地筛选状态双向同步回 URL query 参数
  useEffect(() => {
    const nextParams = buildUrlParams({
      scope,
      cat: catFilter,
      singlePlayer: singlePlayerOnly,
      q: query,
      page,
    })
    const nextStr = nextParams.toString()
    if (nextStr !== searchParams.toString()) {
      lastSearchRef.current = nextStr
      setSearchParams(nextParams, { replace: true })
    }
  }, [scope, catFilter, singlePlayerOnly, query, page, searchParams, setSearchParams])

  useBackHandler(
    pagePickerOpen,
    () => {
      setPagePickerOpen(false)
      return true
    },
    { priority: 10, id: 'evolutions-page-picker' },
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

  const indexById = useMemo(() => {
    const map = new Map<number, PokemonIndexItem>()
    for (const item of effectiveIndexItems) {
      map.set(item.id, item)
    }
    return map
  }, [effectiveIndexItems])

  const indexedEdges = useMemo(
    () => (dataset ? buildIndexedEdges(dataset.edges, indexById) : []),
    [dataset, indexById],
  )

  const queryTokens = useMemo(() => prepareQueryTokens(query), [query])

  // 全量（含常规等级）中命中当前搜索词的集合，用于提示在「全部进化」中有结果
  const allScopeQueryMatched = useMemo(
    () => indexedEdges.filter((item) => edgeMatchesAllTokens(item, queryTokens)),
    [indexedEdges, queryTokens],
  )

  // 当前范围（仅特殊 / 全部）+ 搜索词命中集合（尚未施加单机开关与分类筛选）
  const scopeQueryMatched = useMemo(
    () =>
      scope === 'special'
        ? allScopeQueryMatched.filter((item) => item.edge.isSpecial)
        : allScopeQueryMatched,
    [allScopeQueryMatched, scope],
  )

  // 单机免通讯计数（基于当前范围 + 搜索词 + 当前分类前）
  const singlePlayerAvailableCount = useMemo(
    () => scopeQueryMatched.filter((item) => Boolean(item.edge.singlePlayerAlt)).length,
    [scopeQueryMatched],
  )

  // 在施加单机开关后、施加分类前的集合，用于计算 13 类分类胶囊实时计数
  const baseForCategories = useMemo(
    () =>
      singlePlayerOnly
        ? scopeQueryMatched.filter((item) => Boolean(item.edge.singlePlayerAlt))
        : scopeQueryMatched,
    [scopeQueryMatched, singlePlayerOnly],
  )

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryFilter, number> = {
      all: baseForCategories.length,
      level: 0,
      stone: 0,
      'item-use': 0,
      'item-hold': 0,
      trade: 0,
      friendship: 0,
      move: 0,
      time: 0,
      weather: 0,
      location: 0,
      gender: 0,
      party: 0,
      special: 0,
    }
    for (const item of baseForCategories) {
      for (const c of item.edge.categories) {
        if (c in counts) counts[c] += 1
      }
    }
    return counts
  }, [baseForCategories])

  const filteredEdges = useMemo(() => {
    let list =
      catFilter === 'all'
        ? baseForCategories
        : baseForCategories.filter((item) => item.edge.categories.includes(catFilter))

    if (isAndroid) {
      if (androidGenFilter !== 'all') {
        const targetGen = Number.parseInt(androidGenFilter, 10)
        if (Number.isFinite(targetGen)) {
          list = list.filter((item) => resolveEdgeGeneration(item, indexById) === targetGen)
        }
      }
      if (androidSortBy !== 'default') {
        list = [...list].sort((a, b) => {
          if (androidSortBy === 'from-id-asc') {
            return a.edge.fromId - b.edge.fromId || a.edge.toId - b.edge.toId
          }
          if (androidSortBy === 'to-id-asc') {
            return a.edge.toId - b.edge.toId || a.edge.fromId - b.edge.fromId
          }
          return b.edge.toId - a.edge.toId || b.edge.fromId - a.edge.fromId
        })
      }
    }

    return list
  }, [baseForCategories, catFilter, isAndroid, androidGenFilter, androidSortBy, indexById])

  // 当在「仅看特殊进化」下无结果时，看看切到「全部进化」是否能查到
  const hiddenInAllScopeCount = useMemo(() => {
    if (scope !== 'special' || filteredEdges.length > 0) return 0
    return allScopeQueryMatched.filter((item) => {
      if (singlePlayerOnly && !item.edge.singlePlayerAlt) return false
      if (catFilter !== 'all' && !item.edge.categories.includes(catFilter)) return false
      return true
    }).length
  }, [scope, filteredEdges.length, allScopeQueryMatched, singlePlayerOnly, catFilter])

  const totalPages = Math.max(1, Math.ceil(filteredEdges.length / PAGE_SIZE))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const pagedEdges = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE
    return filteredEdges.slice(start, start + PAGE_SIZE)
  }, [filteredEdges, safePage])

  const totalEdgesCount = dataset?.totalEdges ?? indexedEdges.length
  const specialEdgesCount =
    dataset?.specialEdgesCount ?? indexedEdges.filter((i) => i.edge.isSpecial).length

  const hasActiveFilters = Boolean(
    query.trim() || catFilter !== 'all' || singlePlayerOnly || scope !== 'special',
  )

  const handleReset = useCallback(() => {
    setScope('special')
    setCatFilter('all')
    setSinglePlayerOnly(false)
    setQuery('')
    setAndroidGenFilter('all')
    setAndroidSortBy('default')
    setPage(1)
    setPagePickerOpen(false)
  }, [])

  const handleResetAndroidSheet = useCallback(() => {
    setScope('special')
    setCatFilter('all')
    setSinglePlayerOnly(false)
    setAndroidGenFilter('all')
    setAndroidSortBy('default')
    setPage(1)
    setPagePickerOpen(false)
  }, [])

  const androidSortLabel =
    ANDROID_EVO_SORT_OPTIONS.find((opt) => opt.value === androidSortBy)?.label ?? '默认顺序'

  const androidActiveChips = useMemo(() => {
    if (!isAndroid) return [] as Array<{ key: string; label: string; onClear: () => void }>
    const chips: Array<{ key: string; label: string; onClear: () => void }> = []
    if (scope === 'all') {
      chips.push({
        key: 'scope',
        label: '含常规等级',
        onClear: () => {
          setScope('special')
          setPage(1)
        },
      })
    }
    if (singlePlayerOnly) {
      chips.push({
        key: 'sp',
        label: '单机免通讯',
        onClear: () => {
          setSinglePlayerOnly(false)
          setPage(1)
        },
      })
    }
    if (catFilter !== 'all') {
      chips.push({
        key: 'cat',
        label: CATEGORY_VISUALS[catFilter]?.label ?? catFilter,
        onClear: () => {
          setCatFilter('all')
          setPage(1)
        },
      })
    }
    if (androidGenFilter !== 'all') {
      chips.push({
        key: 'gen',
        label: `第 ${androidGenFilter} 代`,
        onClear: () => {
          setAndroidGenFilter('all')
          setPage(1)
        },
      })
    }
    if (androidSortBy !== 'default') {
      chips.push({
        key: 'sort',
        label: androidSortLabel,
        onClear: () => {
          setAndroidSortBy('default')
          setPage(1)
        },
      })
    }
    return chips
  }, [isAndroid, scope, singlePlayerOnly, catFilter, androidGenFilter, androidSortBy, androidSortLabel])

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
            aria-label="正在加载特殊进化索引"
            className="flex min-h-60 flex-col items-center justify-center gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-6 text-center"
          >
            <GitBranch className="size-7 animate-pulse text-emerald-500/80" />
            <p className="text-sm font-semibold text-[var(--dex-text)]">
              正在加载全世代进化条件索引…
            </p>
          </section>
        ) : error ? (
          <section
            aria-label="特殊进化索引加载失败"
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
            {/* 安卓吸顶单行栏：搜索宝可梦/条件 + 筛选角标按钮 + 已选横滑胶囊 */}
            <section
              aria-label="特殊进化筛选条件"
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
                    placeholder="搜宝可梦 / 道具 / 招式 / 进化条件…"
                    aria-label="反查进化条件、宝可梦、道具或招式"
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
                      className="absolute top-1/2 right-2 inline-flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)]"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setFilterSheetOpen(true)}
                  aria-label={
                    activeFilterCount > 0 ? `打开进化筛选（已选 ${activeFilterCount} 项）` : '打开进化筛选'
                  }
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
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--dex-text-muted)] whitespace-nowrap"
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
                共 <strong className="text-[var(--dex-text)]">{filteredEdges.length}</strong> 条
                {scope === 'special' ? '特殊进化' : '进化路径'}
                {filteredEdges.length > PAGE_SIZE ? ` · 第 ${safePage}/${totalPages} 页` : ''}
              </span>
              {hiddenInAllScopeCount > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setScope('all')
                    setPage(1)
                  }}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-sky-300/80 bg-sky-50 px-2 py-0.5 text-[10.5px] font-semibold text-sky-800 whitespace-nowrap dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200"
                >
                  <span>查常规等级 ({hiddenInAllScopeCount})</span>
                  <ArrowRight className="size-3" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setFilterSheetOpen(true)}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--dex-text-muted)] whitespace-nowrap"
                >
                  <span>{androidSortLabel}</span>
                </button>
              )}
            </div>

            {/* 进化路线卡片列表（首屏直达） */}
            {filteredEdges.length === 0 ? (
              <section
                aria-label="无匹配进化记录"
                className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-4 py-10 text-center"
              >
                <GitBranch className="size-7 text-[var(--dex-text-muted)]/60" />
                <p className="text-sm font-semibold text-[var(--dex-text)]">
                  未找到符合条件的进化路径
                </p>
                <p className="text-xs text-[var(--dex-text-muted)]">
                  {hiddenInAllScopeCount > 0
                    ? `在「全部进化」中有 ${hiddenInAllScopeCount} 条常规等级匹配。`
                    : '尝试更换关键词或放宽触发类型与世代条件。'}
                </p>
                <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                  {hiddenInAllScopeCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setScope('all')
                        setPage(1)
                      }}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-emerald-400/80 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-900 whitespace-nowrap dark:border-emerald-500/45 dark:bg-emerald-500/15 dark:text-emerald-200"
                    >
                      切换全部进化 ({hiddenInAllScopeCount})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleReset}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-sky-300/80 bg-sky-50 px-3.5 text-xs font-semibold text-sky-800 whitespace-nowrap dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200"
                  >
                    <RotateCcw className="size-3.5" />
                    恢复默认
                  </button>
                </div>
              </section>
            ) : (
              <section aria-label="进化条件列表">
                <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
                  {pagedEdges.map((item) => {
                    const { edge, from, to } = item
                    return (
                      <article
                        key={edge.id}
                        className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-3"
                      >
                        {/* 顶部类型标签与单机角标 */}
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1">
                            {edge.categories.map((cat) => {
                              const meta = CATEGORY_VISUALS[cat]
                              if (!meta) return null
                              return (
                                <button
                                  key={cat}
                                  type="button"
                                  onClick={() => {
                                    setCatFilter(catFilter === cat ? 'all' : cat)
                                    setPage(1)
                                  }}
                                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap ${meta.badgeClass}`}
                                >
                                  {meta.icon}
                                  <span>{meta.label}</span>
                                </button>
                              )
                            })}
                          </div>

                          <div className="flex items-center gap-1">
                            {edge.singlePlayerAlt && (
                              <span className="inline-flex items-center gap-0.5 rounded-full border border-emerald-400/80 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-900 whitespace-nowrap dark:border-emerald-500/45 dark:bg-emerald-500/15 dark:text-emerald-200">
                                <ShieldCheck className="size-3" />
                                单机免通讯
                              </span>
                            )}
                            {!edge.isSpecial && (
                              <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--dex-text-muted)] whitespace-nowrap">
                                常规等级
                              </span>
                            )}
                          </div>
                        </div>

                        {/* 进化前 → 进化后 + 条件块 */}
                        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
                          <EndpointLinkCard endpoint={from} roleLabel="进化前" />
                          <div aria-hidden className="flex items-center justify-center text-[var(--dex-text-muted)]">
                            <ArrowRight className="size-4.5" />
                          </div>
                          <EndpointLinkCard endpoint={to} roleLabel="进化后" />
                        </div>

                        <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--dex-border)]/70 bg-[var(--dex-panel-subtle)]/45 p-2.5">
                          <p className="text-xs leading-relaxed font-medium text-[var(--dex-text)]">
                            {edge.condition}
                          </p>

                          {(edge.mentionedItems.length > 0 || edge.mentionedMoves.length > 0) && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {edge.mentionedItems.map((itemName) => {
                                const isStone = EVOLUTION_STONE_NAMES.has(itemName)
                                return (
                                  <button
                                    key={itemName}
                                    type="button"
                                    onClick={() => openItem(itemName)}
                                    className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${
                                      isStone
                                        ? 'border-amber-300/90 bg-amber-50 text-amber-950 dark:border-amber-500/45 dark:bg-amber-950/55 dark:text-amber-200'
                                        : 'border-teal-300/90 bg-teal-50 text-teal-950 dark:border-teal-500/45 dark:bg-teal-950/55 dark:text-teal-200'
                                    }`}
                                  >
                                    <ItemIcon itemName={itemName} category="evolution" size="xs" />
                                    <span>{itemName}</span>
                                  </button>
                                )
                              })}

                              {edge.mentionedMoves.map((moveName) => (
                                <button
                                  key={moveName}
                                  type="button"
                                  onClick={() => openMove(moveName)}
                                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-violet-300/90 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-950 whitespace-nowrap dark:border-violet-500/45 dark:bg-violet-950/55 dark:text-violet-200"
                                >
                                  <Zap className="size-3 shrink-0" />
                                  <span>{moveName}</span>
                                </button>
                              ))}
                            </div>
                          )}

                          {edge.singlePlayerAlt && (
                            <div className="flex items-start gap-1.5 rounded-lg border border-emerald-300/80 bg-emerald-50/85 px-2 py-1 text-[11px] leading-relaxed text-emerald-950 dark:border-emerald-500/35 dark:bg-emerald-950/45 dark:text-emerald-200">
                              <ShieldCheck className="mt-0.5 size-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                              <span>{edge.singlePlayerAlt}</span>
                            </div>
                          )}
                        </div>
                      </article>
                    )
                  })}
                </div>

                {/* 紧凑单行分页器 */}
                {filteredEdges.length > PAGE_SIZE && (
                  <nav
                    ref={pagePickerRef}
                    aria-label="特殊进化列表分页"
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

            {/* 安卓底部筛选抽屉 */}
            <AndroidFilterSheet
              open={filterSheetOpen}
              onClose={() => setFilterSheetOpen(false)}
              title="筛选进化条件"
              subtitle="按进化范围、触发类型、单机免通讯、世代与排序筛选"
              activeCount={activeFilterCount}
              resultCount={filteredEdges.length}
              resultUnit="条进化"
              onReset={handleResetAndroidSheet}
            >
              <div className="flex flex-col gap-4">
                {/* 1. 进化范围与单机开关 */}
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-bold text-[var(--dex-text)]">范围与免通讯</span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setScope('special')
                        setPage(1)
                      }}
                      className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold whitespace-nowrap ${
                        scope === 'special'
                          ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                      }`}
                    >
                      <Sparkles className="size-3.5" />
                      <span>仅看特殊进化 ({specialEdgesCount})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScope('all')
                        setPage(1)
                      }}
                      className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold whitespace-nowrap ${
                        scope === 'all'
                          ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                      }`}
                    >
                      <span>全部进化 ({totalEdgesCount})</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={singlePlayerOnly}
                      onClick={() => {
                        setSinglePlayerOnly((v) => !v)
                        setPage(1)
                      }}
                      className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold whitespace-nowrap ${
                        singlePlayerOnly
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-emerald-300/85 bg-emerald-50/85 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-200'
                      }`}
                    >
                      <ShieldCheck className="size-3.5" />
                      <span>仅单机免通讯 ({singlePlayerAvailableCount})</span>
                    </button>
                  </div>
                </div>

                {/* 2. 13 类进化触发类型 */}
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-bold text-[var(--dex-text)]">进化触发类型</span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setCatFilter('all')
                        setPage(1)
                      }}
                      className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-semibold whitespace-nowrap ${
                        catFilter === 'all'
                          ? 'border-sky-600 bg-sky-600 text-white dark:bg-sky-500'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                      }`}
                    >
                      <span>全部分类</span>
                      <span className="lg-num text-[10px] opacity-80">{categoryCounts.all}</span>
                    </button>
                    {DISPLAY_CATEGORY_ORDER.map((cat) => {
                      const meta = CATEGORY_VISUALS[cat]
                      const active = catFilter === cat
                      const count = categoryCounts[cat]
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            setCatFilter(active ? 'all' : cat)
                            setPage(1)
                          }}
                          className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap ${
                            active ? meta.pillActiveClass : meta.pillIdleClass
                          } ${count === 0 && !active ? 'opacity-55' : ''}`}
                        >
                          {meta.icon}
                          <span>{meta.label}</span>
                          <span className="lg-num text-[10px] opacity-80">{count}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* 3. 世代筛选 */}
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-bold text-[var(--dex-text)]">进化形态世代</span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setAndroidGenFilter('all')
                        setPage(1)
                      }}
                      className={`h-8 cursor-pointer rounded-full border px-3 text-xs font-medium whitespace-nowrap ${
                        androidGenFilter === 'all'
                          ? 'border-sky-500 bg-sky-500 text-white'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                      }`}
                    >
                      全部世代
                    </button>
                    {GENERATIONS.map((g) => {
                      const val = String(g.gen)
                      const active = androidGenFilter === val
                      return (
                        <button
                          key={g.gen}
                          type="button"
                          onClick={() => {
                            setAndroidGenFilter(active ? 'all' : val)
                            setPage(1)
                          }}
                          className={`h-8 cursor-pointer rounded-full border px-2.5 text-xs font-medium whitespace-nowrap ${
                            active
                              ? 'border-sky-500 bg-sky-500 text-white'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                          }`}
                        >
                          第 {g.gen} 代
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* 4. 排序方式 */}
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-bold text-[var(--dex-text)]">排序方式</span>
                  <div className="flex flex-wrap gap-1.5">
                    {ANDROID_EVO_SORT_OPTIONS.map((opt) => {
                      const active = androidSortBy === opt.value
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            setAndroidSortBy(opt.value)
                            setPage(1)
                          }}
                          className={`h-8 cursor-pointer rounded-full border px-3 text-xs font-medium whitespace-nowrap ${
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

                {/* 5. 相关入口 */}
                <div className="flex flex-col gap-2 border-t border-[var(--dex-border)]/70 pt-3">
                  <span className="text-xs font-bold text-[var(--dex-text)]">相关入口</span>
                  <Link
                    to="/items?cat=evolution"
                    onClick={() => setFilterSheetOpen(false)}
                    className="inline-flex min-h-10 items-center justify-between gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3.5 text-xs font-semibold text-[var(--dex-text)] whitespace-nowrap"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Package className="size-4 text-sky-600 dark:text-sky-400" />
                      查看全部进化道具与获取方式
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
                <GitBranch className="size-5 text-emerald-600 dark:text-emerald-400" />
                <span>特殊进化总览与条件反查</span>
              </h1>
              {totalEdgesCount > 0 && (
                <span className="lg-num rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
                  总进化 {totalEdgesCount} 条 · 特殊 {specialEdgesCount} 条
                </span>
              )}
              {!loading && !error && (
                <span className="lg-num rounded-full border border-sky-300/80 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-800 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200">
                  当前命中 {filteredEdges.length} 条
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-[var(--dex-text-muted)]">
              按进化石、道具、通讯、亲密度、特定招式与特殊机制即时反查，点击道具与招式胶囊直开百科弹窗
            </p>
          </div>
        </div>

        <GlassButton asChild size="lg" icon={<Package />} iconPosition="start">
          <Link to="/items?cat=evolution">道具与招式机百科</Link>
        </GlassButton>
      </header>

      {/* 主体状态：加载中 / 错误 / 内容区 */}
      {loading ? (
        <section
          aria-label="正在加载特殊进化索引"
          className="flex min-h-72 flex-col items-center justify-center gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 p-8 text-center"
        >
          <GitBranch className="size-8 animate-pulse text-emerald-500/80" />
          <p className="text-sm font-semibold text-[var(--dex-text)]">
            正在加载全世代进化条件索引…
          </p>
          <p className="text-xs text-[var(--dex-text-muted)]">
            首次加载后自动缓存于内存，支持道具与招式即时联动反查。
          </p>
        </section>
      ) : error ? (
        <section
          aria-label="特殊进化索引加载失败"
          className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-3xl border border-rose-300/70 bg-rose-50/75 p-8 text-center dark:border-rose-500/40 dark:bg-rose-950/35"
        >
          <p className="text-sm font-bold text-rose-900 dark:text-rose-100">{error}</p>
          <GlassButton icon={<RefreshCw />} onClick={() => void loadData(true)}>
            重新加载
          </GlassButton>
        </section>
      ) : (
        <>
          {/* 智能筛选栏 */}
          <section
            aria-label="特殊进化筛选条件"
            className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4 backdrop-blur-md"
          >
            {/* 第一行：范围切换 + 单机免通讯开关 + 实时搜索框 */}
            <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
              <div className="flex flex-wrap items-center gap-2">
                {/* 范围切换胶囊组 */}
                <div
                  role="group"
                  aria-label="进化范围切换"
                  className="inline-flex items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] p-1"
                >
                  <button
                    type="button"
                    aria-pressed={scope === 'special'}
                    onClick={() => {
                      setScope('special')
                      setPage(1)
                    }}
                    className={`lg-num inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                      scope === 'special'
                        ? 'bg-sky-600 text-white shadow-xs dark:bg-sky-500 dark:text-slate-950'
                        : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                    }`}
                  >
                    <Sparkles className="size-3.5" />
                    <span>仅看特殊进化（{specialEdgesCount}）</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={scope === 'all'}
                    onClick={() => {
                      setScope('all')
                      setPage(1)
                    }}
                    className={`lg-num inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                      scope === 'all'
                        ? 'bg-sky-600 text-white shadow-xs dark:bg-sky-500 dark:text-slate-950'
                        : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                    }`}
                  >
                    <span>全部进化（{totalEdgesCount}）</span>
                  </button>
                </div>

                {/* 单机免通讯实用开关 */}
                <button
                  type="button"
                  aria-pressed={singlePlayerOnly}
                  title="仅筛选支持《传说 阿尔宙斯》联系绳/直用道具或美丽度等单机免联机通讯方案的进化"
                  onClick={() => {
                    setSinglePlayerOnly((prev) => !prev)
                    setPage(1)
                  }}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                    singlePlayerOnly
                      ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs dark:border-emerald-400 dark:bg-emerald-500 dark:text-slate-950'
                      : 'border-emerald-300/85 bg-emerald-50/85 text-emerald-900 hover:border-emerald-500 dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-200 dark:hover:border-emerald-400'
                  }`}
                >
                  <ShieldCheck className="size-3.5" />
                  <span>仅看有单机免通讯方案</span>
                  <span
                    className={`lg-num rounded-full px-1.5 py-0 text-[10px] font-bold ${
                      singlePlayerOnly
                        ? 'bg-white/20 text-white dark:bg-black/20 dark:text-slate-950'
                        : 'bg-emerald-600/12 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-200'
                    }`}
                  >
                    {singlePlayerAvailableCount}
                  </span>
                </button>
              </div>

              {/* 实时搜索框 */}
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value)
                    setPage(1)
                  }}
                  placeholder="搜宝可梦名 / 俗称 / 拼音 / 道具（火之石、王者之证、联系绳）/ 招式（原始之力）/ 条件…"
                  aria-label="反查进化条件、宝可梦、道具或招式"
                  className="h-11 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-9 pl-10 text-sm text-[var(--dex-text)] outline-none placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:placeholder:text-slate-400"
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
            </div>

            {/* 第二行：13 类进化条件彩色筛选胶囊 */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-[var(--dex-text-muted)]">
                条件分类：
              </span>

              <button
                type="button"
                aria-pressed={catFilter === 'all'}
                onClick={() => {
                  setCatFilter('all')
                  setPage(1)
                }}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                  catFilter === 'all'
                    ? 'border-sky-600 bg-sky-600 text-white shadow-xs dark:border-sky-400 dark:bg-sky-500 dark:text-slate-950'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:border-sky-400/60 hover:text-[var(--dex-text)]'
                }`}
              >
                <span>全部分类</span>
                <span
                  className={`lg-num rounded-full px-1.5 py-0 text-[10px] font-semibold ${
                    catFilter === 'all'
                      ? 'bg-white/20 text-white dark:bg-black/20 dark:text-slate-950'
                      : 'bg-black/[0.06] text-[var(--dex-text-muted)] dark:bg-white/10'
                  }`}
                >
                  {categoryCounts.all}
                </span>
              </button>

              {DISPLAY_CATEGORY_ORDER.map((cat) => {
                const meta = CATEGORY_VISUALS[cat]
                const active = catFilter === cat
                const count = categoryCounts[cat]
                return (
                  <button
                    key={cat}
                    type="button"
                    title={meta.shortHint}
                    aria-pressed={active}
                    onClick={() => {
                      setCatFilter(active ? 'all' : cat)
                      setPage(1)
                    }}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                      active ? meta.pillActiveClass : meta.pillIdleClass
                    } ${count === 0 && !active ? 'opacity-55' : ''}`}
                  >
                    {meta.icon}
                    <span>{meta.label}</span>
                    <span
                      className={`lg-num rounded-full px-1.5 py-0 text-[10px] font-semibold ${
                        active
                          ? 'bg-white/20 text-current'
                          : 'bg-black/[0.06] text-current opacity-85 dark:bg-white/10'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                )
              })}
            </div>

            {/* 第三行：筛选结果统计与重置栏 */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--dex-border)]/60 pt-2.5 text-xs text-[var(--dex-text-muted)]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="lg-num">
                  共筛选出{' '}
                  <strong className="text-[var(--dex-text)]">{filteredEdges.length}</strong> /{' '}
                  {scope === 'special' ? specialEdgesCount : totalEdgesCount} 条
                  {scope === 'special' ? '特殊进化' : '进化路径'}
                  {filteredEdges.length > PAGE_SIZE
                    ? ` · 当前第 ${safePage} / ${totalPages} 页`
                    : ''}
                </span>
                {hiddenInAllScopeCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setScope('all')
                      setPage(1)
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-sky-300/80 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-800 transition-colors hover:bg-sky-100 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25"
                  >
                    <span>在「全部进化」中有 {hiddenInAllScopeCount} 条常规等级匹配，点此查看</span>
                    <ArrowRight className="size-3" />
                  </button>
                )}
              </div>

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

          {/* 进化边卡片网格 */}
          {filteredEdges.length === 0 ? (
            <section
              aria-label="无匹配进化记录"
              className="flex min-h-60 flex-col items-center justify-center gap-2.5 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-6 py-12 text-center backdrop-blur-md"
            >
              <GitBranch className="size-8 text-[var(--dex-text-muted)]/60" />
              <p className="text-sm font-semibold text-[var(--dex-text)]">
                未找到符合条件的进化路径
              </p>
              <p className="max-w-md text-xs text-[var(--dex-text-muted)]">
                {hiddenInAllScopeCount > 0
                  ? `当前限定为「仅看特殊进化」，但「全部进化」中存在 ${hiddenInAllScopeCount} 条常规等级进化匹配。`
                  : '尝试更换宝可梦名称、俗称、道具名、招式名，或放宽条件分类与单机免通讯开关。'}
              </p>
              <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                {hiddenInAllScopeCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setScope('all')
                      setPage(1)
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-emerald-400/80 bg-emerald-50 px-4 py-1.5 text-xs font-semibold text-emerald-900 transition-colors hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:border-emerald-500/45 dark:bg-emerald-500/15 dark:text-emerald-200 dark:hover:bg-emerald-500/25"
                  >
                    切换至全部进化（{hiddenInAllScopeCount} 条）
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-sky-300/80 bg-sky-50 px-4 py-1.5 text-xs font-semibold text-sky-800 transition-colors hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25"
                >
                  <RotateCcw className="size-3.5" />
                  恢复默认视图
                </button>
              </div>
            </section>
          ) : (
            <section aria-label="进化条件列表">
              <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
                {pagedEdges.map((item) => {
                  const { edge, from, to } = item
                  return (
                    <article
                      key={edge.id}
                      className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4 backdrop-blur-md transition-colors hover:border-sky-400/65 dark:hover:border-sky-400/45"
                    >
                      {/* 顶部元信息条：条件分类标签 + 单机免通讯角标 */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {edge.categories.map((cat) => {
                            const meta = CATEGORY_VISUALS[cat]
                            if (!meta) return null
                            return (
                              <button
                                key={cat}
                                type="button"
                                title={`仅筛选「${meta.label}」类进化`}
                                onClick={() => {
                                  setCatFilter(catFilter === cat ? 'all' : cat)
                                  setPage(1)
                                }}
                                className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${meta.badgeClass}`}
                              >
                                {meta.icon}
                                <span>{meta.label}</span>
                              </button>
                            )
                          })}
                        </div>

                        <div className="flex items-center gap-1.5">
                          {edge.singlePlayerAlt && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/80 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-900 dark:border-emerald-500/45 dark:bg-emerald-500/15 dark:text-emerald-200">
                              <ShieldCheck className="size-3" />
                              单机免通讯
                            </span>
                          )}
                          {!edge.isSpecial && (
                            <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--dex-text-muted)]">
                              常规等级
                            </span>
                          )}
                        </div>
                      </div>

                      {/* 三栏进化主体：进化前 → 进化条件与可点击胶囊 → 进化后 */}
                      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2.5 sm:grid-cols-[120px_minmax(0,1fr)_120px] sm:gap-3">
                        {/* 进化前 */}
                        <div className="col-start-1 row-start-1">
                          <EndpointLinkCard endpoint={from} roleLabel="进化前" />
                        </div>

                        {/* 移动端水平箭头 */}
                        <div
                          aria-hidden
                          className="col-start-2 row-start-1 flex items-center justify-center text-[var(--dex-text-muted)] sm:hidden"
                        >
                          <ArrowRight className="size-5" />
                        </div>

                        {/* 进化后 */}
                        <div className="col-start-3 row-start-1">
                          <EndpointLinkCard endpoint={to} roleLabel="进化后" />
                        </div>

                        {/* 条件中栏 */}
                        <div className="col-span-3 row-start-2 flex min-w-0 flex-col gap-2 rounded-2xl border border-[var(--dex-border)]/75 bg-[var(--dex-panel-subtle)]/40 p-3 sm:col-span-1 sm:col-start-2 sm:row-start-1">
                          {/* 桌面端方向引导条 */}
                          <div
                            aria-hidden
                            className="hidden items-center gap-1.5 text-[11px] font-semibold text-[var(--dex-text-muted)] sm:flex"
                          >
                            <span className="h-px flex-1 bg-[var(--dex-border)]" />
                            <span>进化条件</span>
                            <ArrowRight className="size-3.5 text-sky-600 dark:text-sky-400" />
                            <span className="h-px flex-1 bg-[var(--dex-border)]" />
                          </div>

                          <p className="text-[13px] leading-relaxed font-medium text-[var(--dex-text)]">
                            {edge.condition}
                          </p>

                          {/* 可点击道具胶囊与招式胶囊 */}
                          {(edge.mentionedItems.length > 0 || edge.mentionedMoves.length > 0) && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              {edge.mentionedItems.map((itemName) => {
                                const isStone = EVOLUTION_STONE_NAMES.has(itemName)
                                return (
                                  <button
                                    key={itemName}
                                    type="button"
                                    title={`查看道具百科：${itemName}`}
                                    onClick={() => openItem(itemName)}
                                    className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                                      isStone
                                        ? 'border-amber-300/90 bg-amber-50 text-amber-950 hover:border-amber-500 hover:bg-amber-100 dark:border-amber-500/45 dark:bg-amber-950/55 dark:text-amber-200 dark:hover:bg-amber-900/55'
                                        : 'border-teal-300/90 bg-teal-50 text-teal-950 hover:border-teal-500 hover:bg-teal-100 dark:border-teal-500/45 dark:bg-teal-950/55 dark:text-teal-200 dark:hover:bg-teal-900/55'
                                    }`}
                                  >
                                    <ItemIcon itemName={itemName} category="evolution" size="xs" />
                                    <span>{itemName}</span>
                                  </button>
                                )
                              })}

                              {edge.mentionedMoves.map((moveName) => (
                                <button
                                  key={moveName}
                                  type="button"
                                  title={`查看招式百科：${moveName}`}
                                  onClick={() => openMove(moveName)}
                                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-violet-300/90 bg-violet-50 px-2.5 py-0.5 text-[11px] font-semibold text-violet-950 transition-colors hover:border-violet-500 hover:bg-violet-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:border-violet-500/45 dark:bg-violet-950/55 dark:text-violet-200 dark:hover:bg-violet-900/55"
                                >
                                  <Zap className="size-3 shrink-0" />
                                  <span>{moveName}</span>
                                </button>
                              ))}
                            </div>
                          )}

                          {/* 单机免通讯绿色贴士 */}
                          {edge.singlePlayerAlt && (
                            <div className="flex items-start gap-1.5 rounded-xl border border-emerald-300/80 bg-emerald-50/85 px-2.5 py-1.5 text-[11px] leading-relaxed text-emerald-950 dark:border-emerald-500/35 dark:bg-emerald-950/45 dark:text-emerald-200">
                              <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                              <span>{edge.singlePlayerAlt}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>

              {/* 紧凑分页器（复用一体液态玻璃分页控件） */}
              {filteredEdges.length > PAGE_SIZE && (
                <nav
                  ref={pagePickerRef}
                  aria-label="特殊进化列表分页"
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

export default EvolutionsPage
