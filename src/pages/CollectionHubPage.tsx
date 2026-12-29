import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowLeftRight,
  Box,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Compass,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Gamepad2,
  Layers,
  MapPin,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
  Zap,
} from 'lucide-react'
import { AndroidFilterSheet } from '@/components/AndroidFilterSheet'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { GlassButton, GlassTabs } from '@/components/liquid-glass'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { toast } from '@/components/liquid-glass/glass-toast'
import {
  GAME_VERSIONS,
  getGameVersionById,
  getGameVersionPairIds,
  type GameVersionInfo,
  type RegionalDexDataset,
  type RegionalDexEntry,
  type RegionalDexInfo,
  type VersionExclusiveEntry,
  type VersionExclusivePair,
  type VersionExclusivesDataset,
} from '@/data/gameVersions'
import { useTrainerProgress } from '@/hooks/useTrainerProgress'
import { copyTextSafely, saveAndroidTextDocument } from '@/lib/androidNative'
import { useBackHandler } from '@/lib/backHandler'
import { loadPokedexIndex } from '@/lib/dataLoader'
import {
  buildMissingTradeListText,
  getCachedRegionalDexes,
  getCachedVersionExclusives,
  loadRegionalDexes,
  loadVersionExclusives,
  useGameContext,
} from '@/lib/gameContext'
import { isAndroidApp } from '@/lib/platform'
import { searchPokemonForms } from '@/lib/pokemonSearch'
import { buildCollectionKey } from '@/lib/storage'
import type { PokemonIndexItem, PokemonTypeZh } from '@/types/pokemon'

export interface CollectionHubPageProps {
  items?: PokemonIndexItem[]
}

type CollectionTab = 'dex' | 'exclusives' | 'boxes'
type DexFilterMode = 'all' | 'uncaught' | 'caught' | 'shiny' | 'exclusive-own' | 'exclusive-other'
type BoxScopeMode = 'national' | 'regional'
type BoxVisualMode = 'normal' | 'shiny'

interface ResolvedDexEntry {
  key: string
  dexNumber: number
  pokemonId: number
  formKey?: string
  collectionKey: string
  mediaId: number
  nameZh: string
  formName?: string
  types: PokemonTypeZh[]
  detailUrl: string
  exclusiveStatus: 'none' | 'own' | 'counterpart'
  exclusiveNote?: string
  counterpartNames?: string[]
  item?: PokemonIndexItem
}

interface LivingBoxSlot {
  slotKey: string
  displayNumber: string
  pokemonId: number
  formKey?: string
  collectionKey: string
  mediaId: number
  nameZh: string
  formName?: string
  types: PokemonTypeZh[]
  detailUrl: string
}

const BOX_SIZE = 30
const DEX_PAGE_SIZE = 60

const QUICK_POPULAR_VERSION_IDS = [
  'scarlet',
  'violet',
  'legends-za',
  'legends-arceus',
  'sword',
  'shield',
  'brilliant-diamond',
  'shining-pearl',
] as const

const VERSIONS_BY_GEN = (() => {
  const map = new Map<number, GameVersionInfo[]>()
  for (const v of GAME_VERSIONS) {
    const arr = map.get(v.gen)
    if (arr) arr.push(v)
    else map.set(v.gen, [v])
  }
  return Array.from(map.entries()).sort((a, b) => b[0] - a[0])
})()

function parseTabParam(raw: string | null): CollectionTab {
  if (raw === 'exclusives' || raw === 'boxes' || raw === 'dex') return raw
  return 'dex'
}

function normalizeFormKey(formKey?: string | null): string {
  if (!formKey) return ''
  const trimmed = formKey.trim()
  return trimmed === 'default' ? '' : trimmed
}

function formatShortFormLabel(nameZh: string, formName?: string): string | undefined {
  if (!formName) return undefined
  const trimmed = formName.trim()
  if (!trimmed || trimmed === nameZh) return undefined
  return trimmed
    .replace(new RegExp(`^${nameZh}[（(]?`), '')
    .replace(/[）)]$/, '')
    .trim() || trimmed
}

function resolvePokemonPresentation(
  item: PokemonIndexItem | undefined,
  pokemonId: number,
  formKey?: string,
): {
  mediaId: number
  nameZh: string
  formName?: string
  types: PokemonTypeZh[]
  detailUrl: string
  collectionKey: string
} {
  const normForm = normalizeFormKey(formKey)
  const collectionKey = buildCollectionKey(pokemonId, normForm || undefined)
  const nameZh = item?.nameZh ?? `#${String(pokemonId).padStart(4, '0')}`
  const detailUrl = normForm
    ? `/pokemon/${pokemonId}?form=${encodeURIComponent(normForm)}`
    : `/pokemon/${pokemonId}`

  if (!normForm || !item) {
    return {
      mediaId: item?.id ?? pokemonId,
      nameZh,
      formName: normForm || undefined,
      types: item?.types ?? [],
      detailUrl,
      collectionKey,
    }
  }

  const matchedForm = item.forms?.find((f) => f.key === normForm)
  return {
    mediaId: matchedForm?.mediaId ?? item.id,
    nameZh,
    formName: formatShortFormLabel(nameZh, matchedForm?.name ?? normForm),
    types: matchedForm?.types ?? item.types,
    detailUrl,
    collectionKey,
  }
}

function downloadPlainTextFile(filename: string, content: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function CollectionHubPage({ items: propItems }: CollectionHubPageProps = {}) {
  const isAndroid = isAndroidApp()
  const [searchParams, setSearchParams] = useSearchParams()
  const { selectedVersionId, versionInfo, setSelectedGameVersion } = useGameContext()
  const {
    caught,
    caughtSet,
    shinyCaught,
    shinyCaughtSet,
    formCaught,
    formCaughtSet,
    toggleCaught,
    setCaughtBatch,
    toggleShinyCaught,
    toggleFormCaught,
  } = useTrainerProgress()

  // 索引兜底加载（当未通过 props 传入或为空时自动加载）
  const [fallbackItems, setFallbackItems] = useState<PokemonIndexItem[]>([])
  const [indexLoading, setIndexLoading] = useState(!(propItems && propItems.length > 0))
  const [regionalDexes, setRegionalDexes] = useState<RegionalDexDataset | null>(() =>
    getCachedRegionalDexes(),
  )
  const [versionExclusives, setVersionExclusives] = useState<VersionExclusivesDataset | null>(() =>
    getCachedVersionExclusives(),
  )
  const [datasetsLoading, setDatasetsLoading] = useState(
    !getCachedRegionalDexes() || !getCachedVersionExclusives(),
  )
  const [loadError, setLoadError] = useState<string | null>(null)

  const items = useMemo(
    () => (propItems && propItems.length > 0 ? propItems : fallbackItems),
    [propItems, fallbackItems],
  )

  const loadAllData = useCallback(
    async (force = false) => {
      setLoadError(null)
      setDatasetsLoading(true)
      const needIndex = !(propItems && propItems.length > 0)
      if (needIndex) setIndexLoading(true)
      try {
        const [dexData, exclData, idxData] = await Promise.all([
          loadRegionalDexes(force),
          loadVersionExclusives(force),
          needIndex ? loadPokedexIndex(force) : Promise.resolve(null),
        ])
        setRegionalDexes(dexData)
        setVersionExclusives(exclData)
        if (idxData) setFallbackItems(idxData)
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : '收集中心离线数据加载失败，请重试。')
      } finally {
        setDatasetsLoading(false)
        setIndexLoading(false)
      }
    },
    [propItems],
  )

  useEffect(() => {
    if (propItems && propItems.length > 0) {
      setIndexLoading(false)
    }
  }, [propItems])

  useEffect(() => {
    void loadAllData(false)
  }, [loadAllData])

  // 初始 URL 参数解析
  const initialTab = parseTabParam(searchParams.get('tab'))
  const initialDexParam = searchParams.get('dex')
  const initialPairParam = searchParams.get('pair')

  const [tab, setTab] = useState<CollectionTab>(initialTab)
  const [selectedDexId, setSelectedDexId] = useState<string>(
    initialDexParam && initialDexParam !== 'national'
      ? initialDexParam
      : versionInfo?.dexIds[0] ?? 'paldea',
  )
  const [selectedPairId, setSelectedPairId] = useState<string>(
    initialPairParam || versionInfo?.pairId || 'sv',
  )

  // Tab 1 状态：地区图鉴筛选、搜索与批量勾选
  const [dexFilter, setDexFilter] = useState<DexFilterMode>('all')
  const [dexQuery, setDexQuery] = useState('')
  const [dexPage, setDexPage] = useState(1)
  const [showAllDexEntries, setShowAllDexEntries] = useState(false)
  const [batchMode, setBatchMode] = useState(false)
  const [selectedBatchIds, setSelectedBatchIds] = useState<Set<number>>(() => new Set())

  // Tab 2 状态：双版本限定对照与换宠清单
  const [myExclusiveVersionId, setMyExclusiveVersionId] = useState<string>(
    selectedVersionId ?? 'scarlet',
  )
  const [targetCounterpartVersionId, setTargetCounterpartVersionId] = useState<string>('')
  const [onlyMissingCounterparts, setOnlyMissingCounterparts] = useState(false)
  const [showTradeTextPreview, setShowTradeTextPreview] = useState(false)

  // Tab 3 状态：30 格活体盒位
  const [boxScope, setBoxScope] = useState<BoxScopeMode>(
    initialTab === 'boxes' && initialDexParam && initialDexParam !== 'national'
      ? 'regional'
      : 'national',
  )
  const [boxVisualMode, setBoxVisualMode] = useState<BoxVisualMode>('normal')
  const [boxQuickToggleMode, setBoxQuickToggleMode] = useState(false)
  const [activeBoxIndex, setActiveBoxIndex] = useState(0)
  const [focusedSlotKey, setFocusedSlotKey] = useState<string | null>(null)

  // 安卓专属：游玩版本单行折叠 + 地区图鉴/活体盒位底部筛选抽屉
  const [versionPickerExpanded, setVersionPickerExpanded] = useState(false)
  const [dexFilterSheetOpen, setDexFilterSheetOpen] = useState(false)
  const [boxOptionsSheetOpen, setBoxOptionsSheetOpen] = useState(false)

  const lastSearchRef = useRef<string>(searchParams.toString())
  const prevVersionIdRef = useRef<string | null>(selectedVersionId)

  // 外部 URL 变化同步（如从详情页点击“前往收集中心”二次进入）
  useEffect(() => {
    const cur = searchParams.toString()
    if (cur === lastSearchRef.current) return
    lastSearchRef.current = cur

    const nextTab = parseTabParam(searchParams.get('tab'))
    const nextDex = searchParams.get('dex')
    const nextPair = searchParams.get('pair')
    setTab(nextTab)
    if (nextDex) {
      if (nextDex === 'national') {
        setBoxScope('national')
      } else {
        setSelectedDexId(nextDex)
        if (nextTab === 'boxes') setBoxScope('regional')
      }
    }
    if (nextPair) {
      setSelectedPairId(nextPair)
    }
  }, [searchParams])

  // 当全局游玩版本被用户切换时，智能联动推荐地区图鉴与双版本对照组
  useEffect(() => {
    if (prevVersionIdRef.current === selectedVersionId) return
    prevVersionIdRef.current = selectedVersionId
    if (!versionInfo) {
      if (dexFilter === 'exclusive-own' || dexFilter === 'exclusive-other') {
        setDexFilter('all')
      }
      return
    }
    if (versionInfo.dexIds.length > 0) {
      setSelectedDexId(versionInfo.dexIds[0])
      setDexPage(1)
    }
    if (versionInfo.pairId) {
      setSelectedPairId(versionInfo.pairId)
      setMyExclusiveVersionId(versionInfo.id)
      setTargetCounterpartVersionId(versionInfo.counterpartVersionId ?? '')
    }
  }, [selectedVersionId, versionInfo, dexFilter])

  // 数据载入后校验 selectedDexId 与 selectedPairId 有效性
  const dexList = useMemo(() => regionalDexes?.dexes ?? [], [regionalDexes])
  const pairList = useMemo(() => versionExclusives?.pairs ?? [], [versionExclusives])

  const activeDex: RegionalDexInfo | null = useMemo(() => {
    if (dexList.length === 0) return null
    return dexList.find((d) => d.id === selectedDexId) ?? dexList[0]
  }, [dexList, selectedDexId])

  const activePair: VersionExclusivePair | null = useMemo(() => {
    if (pairList.length === 0) return null
    return pairList.find((p) => p.id === selectedPairId) ?? pairList[0]
  }, [pairList, selectedPairId])

  // 同步当前对照组对应的我方/对方版本 ID
  useEffect(() => {
    if (!activePair) return
    const validIds = activePair.versions.map((v) => v.id)
    let nextMy = myExclusiveVersionId
    if (selectedVersionId && validIds.includes(selectedVersionId)) {
      nextMy = selectedVersionId
    } else if (!validIds.includes(nextMy)) {
      nextMy = activePair.versions[0]?.id ?? ''
    }
    if (nextMy !== myExclusiveVersionId) {
      setMyExclusiveVersionId(nextMy)
    }

    const others = activePair.versions.filter((v) => v.id !== nextMy)
    if (others.length === 1) {
      if (targetCounterpartVersionId !== others[0].id) {
        setTargetCounterpartVersionId(others[0].id)
      }
    } else if (
      targetCounterpartVersionId &&
      !others.some((v) => v.id === targetCounterpartVersionId)
    ) {
      const preferred = getGameVersionById(nextMy)?.counterpartVersionId
      setTargetCounterpartVersionId(
        preferred && others.some((v) => v.id === preferred) ? preferred : '',
      )
    }
  }, [activePair, selectedVersionId, myExclusiveVersionId, targetCounterpartVersionId])

  // 反向同步 URL 查询参数 (?tab=...&dex=...&pair=...)
  useEffect(() => {
    const next = new URLSearchParams()
    next.set('tab', tab)
    if (tab === 'dex' && activeDex) {
      next.set('dex', activeDex.id)
    } else if (tab === 'exclusives' && activePair) {
      next.set('pair', activePair.id)
    } else if (tab === 'boxes') {
      next.set('dex', boxScope === 'national' ? 'national' : activeDex?.id ?? selectedDexId)
    }
    const nextStr = next.toString()
    if (nextStr !== searchParams.toString()) {
      lastSearchRef.current = nextStr
      setSearchParams(next, { replace: true })
    }
  }, [tab, activeDex, activePair, boxScope, selectedDexId, searchParams, setSearchParams])

  const indexMap = useMemo(() => {
    const map = new Map<number, PokemonIndexItem>()
    for (const item of items) map.set(item.id, item)
    return map
  }, [items])

  // 当前游玩版本关联的全部版本限定速查索引（用于 Tab 1 标记本版独占/需交换徽章）
  const versionExclusiveLookup = useMemo(() => {
    const ownMap = new Map<string, string>()
    const counterpartMap = new Map<string, { versions: string[]; note?: string }>()
    if (!versionInfo || !versionExclusives?.pairs?.length) {
      return { ownMap, counterpartMap }
    }
    const pairIds = new Set(getGameVersionPairIds(versionInfo))
    for (const pair of versionExclusives.pairs) {
      if (!pairIds.has(pair.id)) continue
      const ownList = pair.exclusivesByVersion[versionInfo.id] ?? []
      const ownKeys = new Set<string>()
      for (const e of ownList) {
        const k = `${e.pokemonId}:${normalizeFormKey(e.formKey)}`
        ownKeys.add(k)
        ownMap.set(k, e.note ?? `${pair.title}本版独占`)
      }
      for (const verOpt of pair.versions) {
        if (verOpt.id === versionInfo.id) continue
        for (const e of pair.exclusivesByVersion[verOpt.id] ?? []) {
          const k = `${e.pokemonId}:${normalizeFormKey(e.formKey)}`
          if (ownKeys.has(k) || ownMap.has(k)) continue
          const prev = counterpartMap.get(k)
          if (prev) {
            if (!prev.versions.includes(verOpt.name)) prev.versions.push(verOpt.name)
            if (!prev.note && e.note) prev.note = e.note
          } else {
            counterpartMap.set(k, { versions: [verOpt.name], note: e.note })
          }
        }
      }
    }
    return { ownMap, counterpartMap }
  }, [versionInfo, versionExclusives])

  // 当前选中地区图鉴的完整解析条目
  const resolvedDexEntries: ResolvedDexEntry[] = useMemo(() => {
    if (!activeDex) return []
    const versionMatchesActiveDex = versionInfo
      ? versionInfo.dexIds.includes(activeDex.id)
      : false

    return activeDex.entries.map((entry: RegionalDexEntry) => {
      const item = indexMap.get(entry.pokemonId)
      const pres = resolvePokemonPresentation(item, entry.pokemonId, entry.formKey)
      const lookupKey = `${entry.pokemonId}:${normalizeFormKey(entry.formKey)}`
      const fallbackSpeciesKey = `${entry.pokemonId}:`

      let exclusiveStatus: 'none' | 'own' | 'counterpart' = 'none'
      let exclusiveNote: string | undefined
      let counterpartNames: string[] | undefined

      if (versionMatchesActiveDex) {
        const ownNote =
          versionExclusiveLookup.ownMap.get(lookupKey) ??
          (!entry.formKey ? versionExclusiveLookup.ownMap.get(fallbackSpeciesKey) : undefined)
        if (ownNote) {
          exclusiveStatus = 'own'
          exclusiveNote = ownNote
        } else {
          const otherHit =
            versionExclusiveLookup.counterpartMap.get(lookupKey) ??
            (!entry.formKey
              ? versionExclusiveLookup.counterpartMap.get(fallbackSpeciesKey)
              : undefined)
          if (otherHit) {
            exclusiveStatus = 'counterpart'
            exclusiveNote = otherHit.note
            counterpartNames = otherHit.versions
          }
        }
      }

      return {
        key: `${activeDex.id}-${entry.dexNumber}-${pres.collectionKey}`,
        dexNumber: entry.dexNumber,
        pokemonId: entry.pokemonId,
        formKey: entry.formKey,
        collectionKey: pres.collectionKey,
        mediaId: pres.mediaId,
        nameZh: pres.nameZh,
        formName: pres.formName,
        types: pres.types,
        detailUrl: pres.detailUrl,
        exclusiveStatus,
        exclusiveNote,
        counterpartNames,
        item,
      }
    })
  }, [activeDex, indexMap, versionInfo, versionExclusiveLookup])

  // 当前地区图鉴的进度统计
  const dexStats = useMemo(() => {
    let caughtCount = 0
    let shinyCount = 0
    let ownExclusiveCount = 0
    let counterpartExclusiveCount = 0
    let counterpartMissingCount = 0

    for (const entry of resolvedDexEntries) {
      const isCaught = caughtSet.has(entry.pokemonId)
      const isShiny = shinyCaughtSet.has(entry.collectionKey)
      if (isCaught) caughtCount += 1
      if (isShiny) shinyCount += 1
      if (entry.exclusiveStatus === 'own') ownExclusiveCount += 1
      if (entry.exclusiveStatus === 'counterpart') {
        counterpartExclusiveCount += 1
        if (!isCaught) counterpartMissingCount += 1
      }
    }

    const total = resolvedDexEntries.length
    return {
      total,
      caughtCount,
      caughtPct: total > 0 ? Math.round((caughtCount / total) * 1000) / 10 : 0,
      shinyCount,
      shinyPct: total > 0 ? Math.round((shinyCount / total) * 1000) / 10 : 0,
      ownExclusiveCount,
      counterpartExclusiveCount,
      counterpartMissingCount,
    }
  }, [resolvedDexEntries, caughtSet, shinyCaughtSet])

  // 地区图鉴筛选与搜索（复用 searchPokemonForms 支持俗称/拼音）
  const filteredDexEntries = useMemo(() => {
    const q = dexQuery.trim()
    let allowedSpeciesIds: Set<number> | null = null
    let allowedEntryKeys: Set<string> | null = null
    const qDigits = q.replace(/^#/, '')
    const isDigitQuery = /^\d+$/.test(qDigits)

    if (q) {
      const dexSpeciesList: PokemonIndexItem[] = []
      const seenIds = new Set<number>()
      for (const e of resolvedDexEntries) {
        if (e.item && !seenIds.has(e.pokemonId)) {
          seenIds.add(e.pokemonId)
          dexSpeciesList.push(e.item)
        }
      }
      const matches = searchPokemonForms(dexSpeciesList, q, { limit: 0 })
      allowedSpeciesIds = new Set<number>()
      allowedEntryKeys = new Set<string>()
      for (const m of matches) {
        allowedSpeciesIds.add(m.entry.id)
        allowedEntryKeys.add(
          buildCollectionKey(m.entry.id, m.entry.isDefault ? undefined : m.entry.formKey),
        )
      }
    }

    return resolvedDexEntries.filter((entry) => {
      if (dexFilter === 'caught' && !caughtSet.has(entry.pokemonId)) return false
      if (dexFilter === 'uncaught' && caughtSet.has(entry.pokemonId)) return false
      if (dexFilter === 'shiny' && !shinyCaughtSet.has(entry.collectionKey)) return false
      if (dexFilter === 'exclusive-own' && entry.exclusiveStatus !== 'own') return false
      if (dexFilter === 'exclusive-other' && entry.exclusiveStatus !== 'counterpart') return false

      if (q) {
        const paddedDexNum = String(entry.dexNumber).padStart(3, '0')
        if (
          isDigitQuery &&
          (String(entry.dexNumber) === qDigits ||
            paddedDexNum.includes(qDigits) ||
            String(entry.pokemonId) === qDigits)
        ) {
          return true
        }
        if (allowedEntryKeys?.has(entry.collectionKey)) return true
        if (allowedSpeciesIds?.has(entry.pokemonId)) return true
        if (entry.exclusiveNote && entry.exclusiveNote.toLowerCase().includes(q.toLowerCase())) {
          return true
        }
        return false
      }
      return true
    })
  }, [resolvedDexEntries, dexFilter, dexQuery, caughtSet, shinyCaughtSet])

  const totalDexPages = Math.max(1, Math.ceil(filteredDexEntries.length / DEX_PAGE_SIZE))
  const safeDexPage = Math.min(dexPage, totalDexPages)
  const visibleDexEntries = useMemo(() => {
    if (showAllDexEntries) return filteredDexEntries
    const start = (safeDexPage - 1) * DEX_PAGE_SIZE
    return filteredDexEntries.slice(start, start + DEX_PAGE_SIZE)
  }, [filteredDexEntries, safeDexPage, showAllDexEntries])

  // 切换图鉴或筛选条件时重置页码
  useEffect(() => {
    setDexPage(1)
    setShowAllDexEntries(false)
    setSelectedBatchIds(new Set())
  }, [selectedDexId, dexFilter, dexQuery])

  // Tab 1 快捷批量操作
  const toggleBatchSelectId = useCallback((pokemonId: number) => {
    setSelectedBatchIds((prev) => {
      const next = new Set(prev)
      if (next.has(pokemonId)) next.delete(pokemonId)
      else next.add(pokemonId)
      return next
    })
  }, [])

  const handleSelectAllVisiblePage = useCallback(() => {
    const next = new Set(selectedBatchIds)
    for (const e of visibleDexEntries) next.add(e.pokemonId)
    setSelectedBatchIds(next)
  }, [selectedBatchIds, visibleDexEntries])

  const handleApplyBatchCaught = useCallback(
    (markCaught: boolean) => {
      const ids = Array.from(selectedBatchIds)
      if (ids.length === 0) {
        toast.info('请先勾选至少一只宝可梦')
        return
      }
      setCaughtBatch(ids, markCaught)
      toast.success(
        markCaught
          ? `已批量标记 ${ids.length} 只宝可梦为已收服`
          : `已批量取消 ${ids.length} 只宝可梦的收服状态`,
      )
      setSelectedBatchIds(new Set())
    },
    [selectedBatchIds, setCaughtBatch],
  )

  // 计算每份地区图鉴的完成计数（用于推荐分卷徽标）
  const dexProgressMap = useMemo(() => {
    const map = new Map<string, { caught: number; total: number }>()
    for (const dex of dexList) {
      let count = 0
      for (const e of dex.entries) {
        if (caughtSet.has(e.pokemonId)) count += 1
      }
      map.set(dex.id, { caught: count, total: dex.totalCount })
    }
    return map
  }, [dexList, caughtSet])

  // 当前游玩版本推荐的地区图鉴与对照组
  const recommendedDexes = useMemo(() => {
    if (!versionInfo) return []
    const idSet = new Set(versionInfo.dexIds)
    return dexList.filter((d) => idSet.has(d.id))
  }, [versionInfo, dexList])

  const recommendedPairs = useMemo(() => {
    if (!versionInfo) return []
    const pairIds = getGameVersionPairIds(versionInfo)
    return pairIds
      .map((id) => pairList.find((p) => p.id === id))
      .filter((p): p is VersionExclusivePair => Boolean(p))
  }, [versionInfo, pairList])

  // 按世代分组地区图鉴与对照组（供下拉菜单渲染）
  const dexesByGen = useMemo(() => {
    const map = new Map<number, RegionalDexInfo[]>()
    for (const d of dexList) {
      const arr = map.get(d.gen)
      if (arr) arr.push(d)
      else map.set(d.gen, [d])
    }
    return Array.from(map.entries()).sort((a, b) => b[0] - a[0])
  }, [dexList])

  const pairsByGen = useMemo(() => {
    const map = new Map<number, VersionExclusivePair[]>()
    for (const p of pairList) {
      const arr = map.get(p.gen)
      if (arr) arr.push(p)
      else map.set(p.gen, [p])
    }
    return Array.from(map.entries()).sort((a, b) => b[0] - a[0])
  }, [pairList])

  // Tab 2 双版本对照解析数据
  const exclusiveComparison = useMemo(() => {
    if (!activePair) return null
    const myVer =
      activePair.versions.find((v) => v.id === myExclusiveVersionId) ?? activePair.versions[0]
    if (!myVer) return null

    const otherVersions = activePair.versions.filter((v) => v.id !== myVer.id)
    const activeOthers =
      targetCounterpartVersionId &&
      otherVersions.some((v) => v.id === targetCounterpartVersionId)
        ? otherVersions.filter((v) => v.id === targetCounterpartVersionId)
        : otherVersions

    const ownRaw = activePair.exclusivesByVersion[myVer.id] ?? []
    const ownKeySet = new Set(
      ownRaw.map((e) => `${e.pokemonId}:${normalizeFormKey(e.formKey)}`),
    )

    const mapEntry = (entry: VersionExclusiveEntry, sourceVersionNames?: string[]) => {
      const item = indexMap.get(entry.pokemonId)
      const pres = resolvePokemonPresentation(item, entry.pokemonId, entry.formKey)
      const isCaught = caughtSet.has(entry.pokemonId)
      const isShiny = shinyCaughtSet.has(pres.collectionKey)
      return {
        entry,
        ...pres,
        isCaught,
        isShiny,
        sourceVersionNames: sourceVersionNames ?? [myVer.name],
      }
    }

    const ownEntries = ownRaw.map((e) => mapEntry(e, [myVer.name]))

    const counterpartDedup = new Map<
      string,
      { entry: VersionExclusiveEntry; sources: string[] }
    >()
    for (const ver of activeOthers) {
      for (const e of activePair.exclusivesByVersion[ver.id] ?? []) {
        const k = `${e.pokemonId}:${normalizeFormKey(e.formKey)}`
        if (ownKeySet.has(k)) continue
        const existing = counterpartDedup.get(k)
        if (existing) {
          if (!existing.sources.includes(ver.name)) existing.sources.push(ver.name)
        } else {
          counterpartDedup.set(k, { entry: e, sources: [ver.name] })
        }
      }
    }
    const counterpartEntries = Array.from(counterpartDedup.values()).map(({ entry, sources }) =>
      mapEntry(entry, sources),
    )

    const missingCounterparts = counterpartEntries.filter((e) => !e.isCaught)
    const ownCaughtOfferCount = ownEntries.filter((e) => e.isCaught).length

    const tradeListText = buildMissingTradeListText(
      activePair,
      myVer.id,
      caughtSet,
      indexMap,
      {
        counterpartVersionId:
          activeOthers.length === 1 ? activeOthers[0].id : undefined,
        formCaughtSet,
      },
    )

    return {
      myVer,
      otherVersions,
      activeOthers,
      ownEntries,
      counterpartEntries,
      missingCounterparts,
      ownCaughtOfferCount,
      tradeListText,
    }
  }, [
    activePair,
    myExclusiveVersionId,
    targetCounterpartVersionId,
    indexMap,
    caughtSet,
    shinyCaughtSet,
    formCaughtSet,
  ])

  const handleCopyTradeList = useCallback(async () => {
    if (!exclusiveComparison) return
    const ok = await copyTextSafely(exclusiveComparison.tradeListText, '宝可梦换宠清单')
    if (ok) {
      toast.success('换宠清单已复制到剪贴板', {
        description: `共列出 ${exclusiveComparison.missingCounterparts.length} 只缺漏对方限定，可直接粘贴至贴吧或微信群`,
      })
    } else {
      setShowTradeTextPreview(true)
      toast.warning('当前环境限制了自动复制', {
        description: '已展开纯文本预览框，可直接全选复制',
      })
    }
  }, [exclusiveComparison])

  const handleDownloadTradeList = useCallback(async () => {
    if (!exclusiveComparison || !activePair) return
    const filename = `pokemon-trade-list-${activePair.id}-${exclusiveComparison.myVer.id}.txt`
    if (isAndroidApp()) {
      try {
        const res = await saveAndroidTextDocument({
          filename,
          mimeType: 'text/plain',
          content: exclusiveComparison.tradeListText,
        })
        if (res.canceled) {
          toast.info('已取消保存换宠清单文本')
          return
        }
        if (!res.saved) {
          toast.error('保存换宠清单失败', {
            description: res.error || '请稍后重试或改用一键复制',
          })
          return
        }
        toast.success('已保存换宠清单文本', {
          description: res.displayName || filename,
        })
      } catch (err) {
        toast.error('保存换宠清单失败', {
          description: err instanceof Error ? err.message : '请稍后重试或改用一键复制',
        })
      }
      return
    }
    downloadPlainTextFile(filename, exclusiveComparison.tradeListText)
    toast.success('已开始下载换宠清单文本', { description: filename })
  }, [exclusiveComparison, activePair])

  // Tab 3 活体图鉴 30 格盒位数据源
  const livingBoxSlots: LivingBoxSlot[] = useMemo(() => {
    if (boxScope === 'regional' && activeDex) {
      return activeDex.entries.map((entry) => {
        const item = indexMap.get(entry.pokemonId)
        const pres = resolvePokemonPresentation(item, entry.pokemonId, entry.formKey)
        return {
          slotKey: `${activeDex.id}-${entry.dexNumber}-${pres.collectionKey}`,
          displayNumber: `#${String(entry.dexNumber).padStart(3, '0')}`,
          pokemonId: entry.pokemonId,
          formKey: entry.formKey,
          collectionKey: pres.collectionKey,
          mediaId: pres.mediaId,
          nameZh: pres.nameZh,
          formName: pres.formName,
          types: pres.types,
          detailUrl: pres.detailUrl,
        }
      })
    }

    // 全国图鉴 1..1025（Box 1–35）
    const sorted = [...items].sort((a, b) => a.id - b.id)
    return sorted.map((item) => ({
      slotKey: `nat-${item.id}`,
      displayNumber: item.dexNumber,
      pokemonId: item.id,
      collectionKey: String(item.id),
      mediaId: item.id,
      nameZh: item.nameZh,
      types: item.types,
      detailUrl: `/pokemon/${item.id}`,
    }))
  }, [boxScope, activeDex, indexMap, items])

  const boxesMeta = useMemo(() => {
    const boxCount = Math.max(1, Math.ceil(livingBoxSlots.length / BOX_SIZE))
    const list: Array<{
      index: number
      label: string
      rangeLabel: string
      filledCount: number
      totalInBox: number
      slots: LivingBoxSlot[]
    }> = []

    for (let i = 0; i < boxCount; i += 1) {
      const slice = livingBoxSlots.slice(i * BOX_SIZE, (i + 1) * BOX_SIZE)
      let filledCount = 0
      for (const s of slice) {
        const done =
          boxVisualMode === 'shiny'
            ? shinyCaughtSet.has(s.collectionKey)
            : caughtSet.has(s.pokemonId)
        if (done) filledCount += 1
      }
      const firstNum = slice[0]?.displayNumber ?? '—'
      const lastNum = slice[slice.length - 1]?.displayNumber ?? '—'
      list.push({
        index: i,
        label: `Box ${i + 1}`,
        rangeLabel: slice.length > 0 ? `${firstNum}–${lastNum}` : '空盒',
        filledCount,
        totalInBox: slice.length,
        slots: slice,
      })
    }
    return list
  }, [livingBoxSlots, boxVisualMode, caughtSet, shinyCaughtSet])

  const safeBoxIndex = Math.min(activeBoxIndex, Math.max(0, boxesMeta.length - 1))
  const currentBox = boxesMeta[safeBoxIndex] ?? null

  useEffect(() => {
    setActiveBoxIndex(0)
    setFocusedSlotKey(null)
  }, [boxScope, selectedDexId])

  const focusedSlot = useMemo(() => {
    if (!focusedSlotKey || !currentBox) return null
    return currentBox.slots.find((s) => s.slotKey === focusedSlotKey) ?? null
  }, [focusedSlotKey, currentBox])

  useBackHandler(
    Boolean(focusedSlot),
    () => {
      setFocusedSlotKey(null)
      return true
    },
    { priority: 0, id: 'collection-focused-slot' },
  )

  const handleBoxSlotClick = useCallback(
    (slot: LivingBoxSlot) => {
      if (boxQuickToggleMode) {
        if (boxVisualMode === 'shiny') {
          toggleShinyCaught(slot.collectionKey)
        } else {
          toggleCaught(slot.pokemonId)
        }
        return
      }
      setFocusedSlotKey((prev) => (prev === slot.slotKey ? null : slot.slotKey))
    },
    [boxQuickToggleMode, boxVisualMode, toggleCaught, toggleShinyCaught],
  )

  const handleMarkWholeBox = useCallback(
    (markDone: boolean) => {
      if (!currentBox || currentBox.slots.length === 0) return
      if (boxVisualMode === 'normal') {
        const ids = currentBox.slots.map((s) => s.pokemonId)
        setCaughtBatch(ids, markDone)
        toast.success(
          markDone
            ? `已标记 ${currentBox.label} 全部 ${ids.length} 格为已收服`
            : `已清空 ${currentBox.label} 的收服标记`,
        )
      } else {
        let changed = 0
        for (const s of currentBox.slots) {
          const has = shinyCaughtSet.has(s.collectionKey)
          if (markDone && !has) {
            toggleShinyCaught(s.collectionKey)
            changed += 1
          } else if (!markDone && has) {
            toggleShinyCaught(s.collectionKey)
            changed += 1
          }
        }
        toast.success(
          markDone
            ? `已将 ${currentBox.label} 新增标记 ${changed} 只异色收服`
            : `已清空 ${currentBox.label} 的 ${changed} 只异色标记`,
        )
      }
    },
    [currentBox, boxVisualMode, setCaughtBatch, shinyCaughtSet, toggleShinyCaught],
  )

  const loading = datasetsLoading || indexLoading

  const dexFilterLabelMap: Record<DexFilterMode, string> = {
    all: '全部',
    uncaught: '未收服',
    caught: '已收服',
    shiny: '异色',
    'exclusive-own': '本版独占',
    'exclusive-other': '需对版交换',
  }

  return (
    <div className={`flex flex-col ${isAndroid ? 'gap-2.5' : 'gap-4'}`}>
      {isAndroid ? (
        <>
          {/* 安卓专属顶部：隐藏重复返回头与说明，单行三段切换条 + 微型总进度徽标 */}
          <div className="flex items-center gap-2">
            <div
              role="tablist"
              aria-label="收集中心板块切换"
              className="grid flex-1 grid-cols-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] p-0.5"
            >
              {(
                [
                  { value: 'dex', label: '地区图鉴' },
                  { value: 'exclusives', label: '版本限定' },
                  { value: 'boxes', label: '活体盒位' },
                ] as const
              ).map((opt) => {
                const active = tab === opt.value
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTab(opt.value)}
                    className={`h-9 cursor-pointer rounded-xl px-1.5 text-xs font-bold whitespace-nowrap transition ${
                      active
                        ? 'bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                        : 'text-[var(--dex-text-muted)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
            <span
              aria-label={`全国已收服 ${caught.length} / ${items.length || 1025}`}
              className="lg-num inline-flex h-10 shrink-0 items-center rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 text-[11px] font-bold whitespace-nowrap text-[var(--dex-text)]"
            >
              {caught.length}/{items.length || 1025}
            </span>
          </div>

          {/* 清晰区分「地区图鉴（收集）」与「地区地图（地理）」 */}
          <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-[var(--dex-text-muted)]">
            <span className="truncate">地区图鉴（收集进度）</span>
            <Link
              to="/maps"
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-teal-300/75 bg-teal-50/85 px-2.5 font-semibold whitespace-nowrap text-teal-800 active:scale-95 dark:border-teal-500/40 dark:bg-teal-950/45 dark:text-teal-200"
            >
              <Compass className="size-3" aria-hidden />
              <span>前往地区地图 →</span>
            </Link>
          </div>

          {/* 安卓专属：当前游玩版本默认折叠为单行紧凑条，点击「切换 ▾」才展开 */}
          <section
            aria-label="当前游玩版本快速切换"
            className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 py-2"
            style={
              versionInfo
                ? { borderLeftWidth: '3px', borderLeftColor: versionInfo.accentColor }
                : undefined
            }
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5 text-xs">
                <Gamepad2
                  aria-hidden
                  className="size-3.5 shrink-0 text-[var(--dex-text-muted)]"
                  style={versionInfo ? { color: versionInfo.accentColor } : undefined}
                />
                <span className="shrink-0 text-[var(--dex-text-muted)]">版本</span>
                {versionInfo ? (
                  <span className="inline-flex min-w-0 items-center gap-1 truncate font-bold text-[var(--dex-text)]">
                    <span
                      aria-hidden
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: versionInfo.accentColor }}
                    />
                    <span className="truncate">{versionInfo.name}</span>
                  </span>
                ) : (
                  <span className="truncate text-[var(--dex-text-muted)]">全部（未选定）</span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {versionInfo && (
                  <button
                    type="button"
                    aria-label="清除当前游玩版本"
                    onClick={() => setSelectedGameVersion(null)}
                    className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] active:text-rose-600"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  aria-expanded={versionPickerExpanded}
                  onClick={() => setVersionPickerExpanded((prev) => !prev)}
                  className="inline-flex h-7 cursor-pointer items-center gap-0.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 text-[11px] font-semibold whitespace-nowrap text-[var(--dex-text)]"
                >
                  <span>{versionPickerExpanded ? '收起' : '切换'}</span>
                  {versionPickerExpanded ? (
                    <ChevronUp className="size-3" />
                  ) : (
                    <ChevronDown className="size-3" />
                  )}
                </button>
              </div>
            </div>

            {versionPickerExpanded && (
              <div className="flex flex-col gap-2 border-t border-[var(--dex-border)]/70 pt-2">
                <div className="relative flex items-center">
                  <label className="sr-only" htmlFor="collection-game-version-select">
                    选择全部游玩版本
                  </label>
                  <select
                    id="collection-game-version-select"
                    value={selectedVersionId ?? ''}
                    onChange={(e) => {
                      setSelectedGameVersion(e.target.value || null)
                      setVersionPickerExpanded(false)
                    }}
                    className="h-10 w-full cursor-pointer appearance-none rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-8 pl-3 text-xs font-semibold text-[var(--dex-text)] outline-none"
                  >
                    <option value="">全部版本（不限定）</option>
                    {VERSIONS_BY_GEN.map(([gen, versions]) => (
                      <optgroup key={gen} label={`第 ${gen} 世代`}>
                        {versions.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  <ChevronDown
                    aria-hidden
                    className="pointer-events-none absolute right-2.5 size-3.5 text-[var(--dex-text-muted)]"
                  />
                </div>
                <div className="android-no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
                  {QUICK_POPULAR_VERSION_IDS.map((vid) => {
                    const v = getGameVersionById(vid)
                    if (!v) return null
                    const active = selectedVersionId === v.id
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          setSelectedGameVersion(active ? null : v.id)
                          setVersionPickerExpanded(false)
                        }}
                        className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                          active
                            ? 'border-transparent text-white shadow-xs'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                        }`}
                        style={active ? { backgroundColor: v.accentColor } : undefined}
                      >
                        <span
                          aria-hidden
                          className="size-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: active ? '#ffffff' : v.accentColor }}
                        />
                        {v.shortName}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </section>
        </>
      ) : (
        <>
          {/* 顶部标题与三大核心板块 Tab 切换 */}
          <header className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <GlassButton asChild size="lg" icon={<ArrowLeft />} iconPosition="start">
            <Link to="/">返回图鉴</Link>
          </GlassButton>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight sm:text-xl">
                收集与地区图鉴中心
              </h1>
              <span className="lg-num rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
                全国 {caught.length} / {items.length || 1025}
              </span>
              <span className="lg-num inline-flex items-center gap-1 rounded-full border border-amber-300/70 bg-amber-50/80 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-300">
                <Sparkles className="size-3" />
                异色 {shinyCaught.length}
              </span>
              {formCaught.length > 0 && (
                <span className="lg-num rounded-full border border-sky-300/70 bg-sky-50/80 px-2 py-0.5 text-[11px] font-medium text-sky-800 dark:border-sky-500/40 dark:bg-sky-950/40 dark:text-sky-300">
                  形态 {formCaught.length}
                </span>
              )}
              <Link
                to="/maps"
                title="区分收集图鉴与地理地图：前往 1–9 世代地区地图定位与反查"
                className="inline-flex items-center gap-1 rounded-full border border-teal-300/75 bg-teal-50/85 px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-teal-800 transition-colors hover:border-teal-400 hover:bg-teal-100/90 dark:border-teal-500/40 dark:bg-teal-950/45 dark:text-teal-200 dark:hover:border-teal-400/70"
              >
                <Compass className="size-3" aria-hidden />
                <span>前往地区地图 →</span>
              </Link>
            </div>
            <p className="mt-0.5 text-xs text-[var(--dex-text-muted)]">
              24 份官方地区图鉴追踪 · 20 组双版本限定换宠清单 · 游戏同款 6×5 活体盒位
            </p>
          </div>
        </div>

        <GlassTabs<CollectionTab>
          aria-label="收集中心板块切换"
          value={tab}
          onValueChange={setTab}
          size="lg"
          className="max-w-full [&_[role=radio]]:!h-9 [&_[role=radio]]:!gap-1 [&_[role=radio]]:!px-2.5 [&_[role=radio]]:!text-xs [&_[role=radio]_svg]:!size-3.5 sm:[&_[role=radio]]:!h-10 sm:[&_[role=radio]]:!gap-2 sm:[&_[role=radio]]:!px-4 sm:[&_[role=radio]]:!text-sm sm:[&_[role=radio]_svg]:!size-4"
          options={[
            {
              value: 'dex',
              label: (
                <>
                  <span className="sm:hidden">地区图鉴</span>
                  <span className="hidden sm:inline">地区图鉴分卷</span>
                </>
              ),
              'aria-label': '地区图鉴分卷',
              icon: <MapPin />,
            },
            {
              value: 'exclusives',
              label: (
                <>
                  <span className="sm:hidden">版本限定</span>
                  <span className="hidden sm:inline">双版本与换宠</span>
                </>
              ),
              'aria-label': '双版本与换宠',
              icon: <ArrowLeftRight />,
            },
            {
              value: 'boxes',
              label: (
                <>
                  <span className="sm:hidden">活体盒位</span>
                  <span className="hidden sm:inline">30 格活体盒位</span>
                </>
              ),
              'aria-label': '30 格活体盒位',
              icon: <Box />,
            },
          ]}
        />
      </header>

      {/* 紧凑「当前游玩版本」全局快速切换栏（与 useGameContext 实时双向同步） */}
      <section
        aria-label="当前游玩版本快速切换"
        className="flex flex-col gap-2.5 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/88 px-4 py-3 backdrop-blur-md"
        style={
          versionInfo
            ? { borderLeftWidth: '4px', borderLeftColor: versionInfo.accentColor }
            : undefined
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--dex-text)]">
              <Gamepad2 className="size-4 text-[var(--dex-text-muted)]" />
              当前游玩版本
            </span>
            {versionInfo ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-0.5 text-xs font-bold text-[var(--dex-text)]">
                <span
                  aria-hidden
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: versionInfo.accentColor }}
                />
                {versionInfo.name}
                <span className="text-[11px] font-medium text-[var(--dex-text-muted)]">
                  · 第 {versionInfo.gen} 世代
                </span>
              </span>
            ) : (
              <span className="text-xs text-[var(--dex-text-muted)]">
                未选定（选择正在游玩的作品，可高亮专属图鉴、版本限定与详情页获取提示）
              </span>
            )}
          </div>

          <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
            <label className="sr-only" htmlFor="collection-game-version-select">
              选择全部游玩版本
            </label>
            <select
              id="collection-game-version-select"
              value={selectedVersionId ?? ''}
              onChange={(e) => setSelectedGameVersion(e.target.value || null)}
              className="h-8 max-w-full min-w-0 cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 text-xs font-medium text-[var(--dex-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
            >
              <option value="">全部版本（不限定）</option>
              {VERSIONS_BY_GEN.map(([gen, versions]) => (
                <optgroup key={gen} label={`第 ${gen} 世代`}>
                  {versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>

            {versionInfo && (
              <button
                type="button"
                onClick={() => setSelectedGameVersion(null)}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 text-xs font-medium text-[var(--dex-text-muted)] transition-colors hover:border-rose-400 hover:text-rose-700 dark:hover:text-rose-300"
              >
                <X className="size-3.5" />
                清除
              </button>
            )}
          </div>
        </div>

        {/* 热门作品一键切换胶囊 */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-[var(--dex-text-muted)]">热门速选：</span>
          {QUICK_POPULAR_VERSION_IDS.map((vid) => {
            const v = getGameVersionById(vid)
            if (!v) return null
            const active = selectedVersionId === v.id
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setSelectedGameVersion(active ? null : v.id)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                  active
                    ? 'border-transparent text-white shadow-xs'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text)] hover:border-sky-400'
                }`}
                style={active ? { backgroundColor: v.accentColor } : undefined}
              >
                <span
                  aria-hidden
                  className="size-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: active ? '#ffffff' : v.accentColor }}
                />
                {v.shortName}
              </button>
            )
          })}
        </div>
      </section>
        </>
      )}

      {/* 加载中 / 异常态 */}
      {loading ? (
        <section
          aria-label="正在加载收集中心数据"
          className="flex min-h-72 flex-col items-center justify-center gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 p-8 text-center"
        >
          <Layers className="size-8 animate-pulse text-red-500/75" />
          <p className="text-sm font-semibold text-[var(--dex-text)]">
            正在载入 24 份官方地区图鉴与 20 组双版本限定资料…
          </p>
          <p className="text-xs text-[var(--dex-text-muted)]">
            离线数据首次读取后自动缓存在内存中，后续切换秒开。
          </p>
        </section>
      ) : loadError ? (
        <section
          aria-label="收集中心加载失败"
          className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-3xl border border-rose-300/70 bg-rose-50/75 p-8 text-center dark:border-rose-500/40 dark:bg-rose-950/35"
        >
          <p className="text-sm font-bold text-rose-900 dark:text-rose-100">{loadError}</p>
          <GlassButton icon={<RefreshCw />} onClick={() => void loadAllData(true)}>
            重新加载
          </GlassButton>
        </section>
      ) : tab === 'dex' && activeDex ? (
        /* ==================== TAB 1：地区图鉴分卷追踪 ==================== */
        <section className={`flex flex-col ${isAndroid ? 'gap-2.5' : 'gap-4'}`}>
          {isAndroid ? (
            <div className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-2.5">
              {/* 行 1：地区图鉴下拉选择 + 快捷推荐分卷横滑 */}
              <div className="relative flex items-center">
                <label htmlFor="regional-dex-selector" className="sr-only">
                  切换地区图鉴（共 {dexList.length} 份）
                </label>
                <select
                  id="regional-dex-selector"
                  value={activeDex.id}
                  onChange={(e) => setSelectedDexId(e.target.value)}
                  className="h-10 w-full cursor-pointer appearance-none rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-8 pl-3 text-xs font-bold text-[var(--dex-text)] outline-none"
                >
                  {dexesByGen.map(([gen, list]) => (
                    <optgroup key={gen} label={`第 ${gen} 世代`}>
                      {list.map((d) => {
                        const prog = dexProgressMap.get(d.id)
                        return (
                          <option key={d.id} value={d.id}>
                            {d.name}（{d.region} · {prog ? `${prog.caught}/` : ''}
                            {d.totalCount}）
                          </option>
                        )
                      })}
                    </optgroup>
                  ))}
                </select>
                <ChevronDown
                  aria-hidden
                  className="pointer-events-none absolute right-2.5 size-4 text-[var(--dex-text-muted)]"
                />
              </div>

              {recommendedDexes.length > 1 && versionInfo && (
                <div className="android-no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto">
                  {recommendedDexes.map((dex) => {
                    const prog = dexProgressMap.get(dex.id)
                    const isActive = activeDex.id === dex.id
                    return (
                      <button
                        key={dex.id}
                        type="button"
                        onClick={() => setSelectedDexId(dex.id)}
                        className={`inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                          isActive
                            ? 'border-transparent text-white shadow-xs'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                        }`}
                        style={isActive ? { backgroundColor: versionInfo.accentColor } : undefined}
                      >
                        <span>{dex.name}</span>
                        {prog && (
                          <span className={`lg-num text-[10px] ${isActive ? 'opacity-90' : 'text-[var(--dex-text-muted)]'}`}>
                            {prog.caught}/{prog.total}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              )}

              {/* 行 2：单行双进度微条（收服 / 异色合并一行展示） */}
              <div className="grid grid-cols-2 gap-2 px-0.5">
                <div className="flex flex-col gap-1">
                  <div className="lg-num flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[var(--dex-text-muted)]">收服</span>
                    <span className="font-bold text-emerald-700 dark:text-emerald-400">
                      {dexStats.caughtCount}/{dexStats.total} ({dexStats.caughtPct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-all duration-300"
                      style={{ width: `${Math.min(100, dexStats.caughtPct)}%` }}
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <div className="lg-num flex items-center justify-between text-[11px]">
                    <span className="inline-flex items-center gap-0.5 font-semibold text-[var(--dex-text-muted)]">
                      <Sparkles className="size-3 text-amber-500" />
                      异色
                    </span>
                    <span className="font-bold text-amber-700 dark:text-amber-300">
                      {dexStats.shinyCount}/{dexStats.total} ({dexStats.shinyPct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-500 transition-all duration-300"
                      style={{ width: `${Math.min(100, dexStats.shinyPct)}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* 行 3：紧凑搜索 + 筛选抽屉入口 */}
              <div className="flex items-center gap-1.5">
                <div className="relative flex min-w-0 flex-1 items-center">
                  <Search className="pointer-events-none absolute left-3 size-4 text-[var(--dex-text-muted)]" />
                  <input
                    type="search"
                    value={dexQuery}
                    onChange={(e) => setDexQuery(e.target.value)}
                    placeholder="搜中文 / 俗称 / 拼音 / 编号"
                    aria-label="搜索地区图鉴宝可梦"
                    className="h-10 w-full min-w-0 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-9 pl-9 text-xs font-medium text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
                  />
                  {dexQuery && (
                    <button
                      type="button"
                      onClick={() => setDexQuery('')}
                      aria-label="清空搜索"
                      className="absolute right-0 flex size-10 cursor-pointer items-center justify-center rounded-xl text-[var(--dex-text-muted)]"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setDexFilterSheetOpen(true)}
                  aria-label="打开地区图鉴筛选与工具抽屉"
                  className={`inline-flex h-10 shrink-0 cursor-pointer items-center gap-1 rounded-xl border px-3 text-xs font-bold whitespace-nowrap transition active:scale-95 ${
                    dexFilter !== 'all' || batchMode
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                  }`}
                >
                  <SlidersHorizontal className="size-3.5" />
                  <span>筛选</span>
                  {(dexFilter !== 'all' || batchMode) && (
                    <span className="lg-num inline-flex min-w-4 items-center justify-center rounded-full bg-white/22 px-1 text-[10px] font-extrabold">
                      {(dexFilter !== 'all' ? 1 : 0) + (batchMode ? 1 : 0)}
                    </span>
                  )}
                </button>
              </div>

              {/* 仅在有筛选条件时展示 1 行激活胶囊 */}
              {dexFilter !== 'all' && (
                <div className="flex items-center justify-between gap-2 px-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setDexFilter('all')}
                    className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] pr-2 pl-2.5 font-semibold whitespace-nowrap text-[var(--dex-accent-text)]"
                  >
                    <span>状态：{dexFilterLabelMap[dexFilter]}</span>
                    <X className="size-3" />
                  </button>
                  <span className="lg-num text-[var(--dex-text-muted)]">
                    匹配 {filteredDexEntries.length} 只
                  </span>
                </div>
              )}

              {/* 批量勾选操作栏 */}
              {batchMode && (
                <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-sky-300/70 bg-sky-50/75 px-2.5 py-2 text-[11px] dark:border-sky-500/40 dark:bg-sky-950/35">
                  <span className="font-semibold text-sky-950 dark:text-sky-100">
                    已选 <strong className="lg-num">{selectedBatchIds.size}</strong> 只
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={handleSelectAllVisiblePage}
                      className="h-7 cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 font-medium whitespace-nowrap text-[var(--dex-text)]"
                    >
                      全选本页
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyBatchCaught(true)}
                      className="h-7 cursor-pointer rounded-full bg-emerald-600 px-2.5 font-semibold whitespace-nowrap text-white"
                    >
                      标已收
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyBatchCaught(false)}
                      className="h-7 cursor-pointer rounded-full border border-rose-400 bg-[var(--dex-panel-bg)] px-2 font-semibold whitespace-nowrap text-rose-700 dark:text-rose-300"
                    >
                      取消收服
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBatchMode(false)
                        setSelectedBatchIds(new Set())
                      }}
                      className="h-7 cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 whitespace-nowrap text-[var(--dex-text-muted)]"
                    >
                      退出
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* 地区图鉴选择器 + 当前版本推荐置顶 */
            <div className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4">
            {recommendedDexes.length > 0 && versionInfo && (
              <div className="flex flex-wrap items-center gap-2 border-b border-[var(--dex-border)] pb-3">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--dex-text)]">
                  <span
                    aria-hidden
                    className="size-2 rounded-full"
                    style={{ backgroundColor: versionInfo.accentColor }}
                  />
                  《{versionInfo.shortName}》推荐地区分卷：
                </span>
                {recommendedDexes.map((dex) => {
                  const prog = dexProgressMap.get(dex.id)
                  const isActive = activeDex.id === dex.id
                  return (
                    <button
                      key={dex.id}
                      type="button"
                      onClick={() => setSelectedDexId(dex.id)}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                        isActive
                          ? 'border-transparent text-white shadow-xs'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-sky-400'
                      }`}
                      style={isActive ? { backgroundColor: versionInfo.accentColor } : undefined}
                    >
                      <span>{dex.name}</span>
                      {prog && (
                        <span
                          className={`lg-num text-[11px] ${
                            isActive ? 'opacity-90' : 'text-[var(--dex-text-muted)]'
                          }`}
                        >
                          {prog.caught}/{prog.total}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex w-full min-w-0 flex-wrap items-center gap-2.5 sm:w-auto">
                <label
                  htmlFor="regional-dex-selector"
                  className="text-xs font-semibold text-[var(--dex-text-muted)]"
                >
                  切换地区图鉴（共 {dexList.length} 份）：
                </label>
                <select
                  id="regional-dex-selector"
                  value={activeDex.id}
                  onChange={(e) => setSelectedDexId(e.target.value)}
                  className="h-9 w-full max-w-full min-w-0 cursor-pointer rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 text-sm font-bold text-[var(--dex-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 sm:w-auto"
                >
                  {dexesByGen.map(([gen, list]) => (
                    <optgroup key={gen} label={`第 ${gen} 世代`}>
                      {list.map((d) => {
                        const prog = dexProgressMap.get(d.id)
                        return (
                          <option key={d.id} value={d.id}>
                            {d.name}（{d.region} · {prog ? `${prog.caught}/` : ''}
                            {d.totalCount}）
                          </option>
                        )
                      })}
                    </optgroup>
                  ))}
                </select>
                <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 px-2.5 py-0.5 text-xs font-medium text-[var(--dex-text-muted)]">
                  第 {activeDex.gen} 世代 · {activeDex.region}
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setBoxScope('regional')
                  setTab('boxes')
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--dex-text)] transition-colors hover:border-sky-400 hover:text-sky-700 dark:hover:text-sky-300"
              >
                <Box className="size-3.5" />
                以 30 格盒位查看此图鉴
              </button>
            </div>

            {/* 双进度条：总收服进度 + 异色进度 */}
            <div className="grid grid-cols-1 gap-3 pt-1 md:grid-cols-2">
              <div className="flex flex-col gap-1.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 p-3">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-bold text-[var(--dex-text)]">
                    {activeDex.name} 收服进度
                  </span>
                  <span className="lg-num font-bold text-emerald-700 dark:text-emerald-400">
                    {dexStats.caughtCount} / {dexStats.total}（{dexStats.caughtPct}%）
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-all duration-300"
                    style={{ width: `${Math.min(100, dexStats.caughtPct)}%` }}
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 p-3">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 font-bold text-[var(--dex-text)]">
                    <Sparkles className="size-3.5 text-amber-500" />
                    异色（闪光）收集进度
                  </span>
                  <span className="lg-num font-bold text-amber-700 dark:text-amber-300">
                    {dexStats.shinyCount} / {dexStats.total}（{dexStats.shinyPct}%）
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-500 transition-all duration-300"
                    style={{ width: `${Math.min(100, dexStats.shinyPct)}%` }}
                  />
                </div>
              </div>
            </div>

            {/* 筛选胶囊 + 搜索框（支持俗称/拼音）+ 批量标记 */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="图鉴筛选">
                {(
                  [
                    { id: 'all', label: `全部 (${dexStats.total})` },
                    { id: 'uncaught', label: `未收服 (${dexStats.total - dexStats.caughtCount})` },
                    { id: 'caught', label: `已收服 (${dexStats.caughtCount})` },
                    { id: 'shiny', label: `异色 (${dexStats.shinyCount})` },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDexFilter(opt.id)}
                    className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                      dexFilter === opt.id
                        ? 'border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-sky-400'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}

                {versionInfo && versionInfo.dexIds.includes(activeDex.id) && (
                  <>
                    <button
                      type="button"
                      onClick={() => setDexFilter('exclusive-own')}
                      className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                        dexFilter === 'exclusive-own'
                          ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950'
                          : 'border-emerald-300/70 bg-emerald-50/70 text-emerald-900 hover:border-emerald-500 dark:border-emerald-500/40 dark:bg-emerald-950/35 dark:text-emerald-200'
                      }`}
                    >
                      本版独占 ({dexStats.ownExclusiveCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDexFilter('exclusive-other')}
                      className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                        dexFilter === 'exclusive-other'
                          ? 'border-amber-600 bg-amber-600 text-white dark:border-amber-500 dark:bg-amber-500 dark:text-slate-950'
                          : 'border-amber-300/75 bg-amber-50/75 text-amber-900 hover:border-amber-500 dark:border-amber-500/40 dark:bg-amber-950/35 dark:text-amber-200'
                      }`}
                    >
                      需对版交换 ({dexStats.counterpartExclusiveCount}
                      {dexStats.counterpartMissingCount > 0
                        ? ` · 缺 ${dexStats.counterpartMissingCount}`
                        : ''}
                      )
                    </button>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <GlassInput
                  size="md"
                  value={dexQuery}
                  onValueChange={setDexQuery}
                  placeholder="搜中文/俗称/拼音/编号（如 老班、pkq、#399）"
                  clearLabel="清空搜索"
                  start={<Search className="size-4" />}
                  className="w-full sm:w-72"
                  aria-label="搜索地区图鉴宝可梦"
                />

                <button
                  type="button"
                  onClick={() => {
                    setBatchMode((prev) => !prev)
                    setSelectedBatchIds(new Set())
                  }}
                  className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${
                    batchMode
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-red-400'
                  }`}
                >
                  <CheckSquare className="size-3.5" />
                  {batchMode ? '退出批量' : '批量标记'}
                </button>
              </div>
            </div>

            {/* 批量勾选操作栏 */}
            {batchMode && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-sky-300/70 bg-sky-50/70 px-3.5 py-2 text-xs dark:border-sky-500/40 dark:bg-sky-950/35">
                <span className="font-semibold text-sky-950 dark:text-sky-100">
                  已勾选 <strong className="lg-num">{selectedBatchIds.size}</strong> 只宝可梦
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleSelectAllVisiblePage}
                    className="cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 py-1 font-medium text-[var(--dex-text)] hover:border-sky-400"
                  >
                    全选本页（{visibleDexEntries.length}）
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyBatchCaught(true)}
                    className="cursor-pointer rounded-full border border-emerald-500 bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
                  >
                    标记为已收服
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyBatchCaught(false)}
                    className="cursor-pointer rounded-full border border-rose-400 bg-[var(--dex-panel-bg)] px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/50"
                  >
                    取消收服
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedBatchIds(new Set())}
                    className="cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 py-1 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
                  >
                    清空勾选
                  </button>
                </div>
              </div>
            )}
          </div>
          )}

          {/* 地区图鉴紧凑卡片网格（严禁在卡片内做玻璃嵌套） */}
          {visibleDexEntries.length > 0 ? (
            <>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {visibleDexEntries.map((entry) => {
                  const isCaught = caughtSet.has(entry.pokemonId)
                  const isShiny = shinyCaughtSet.has(entry.collectionKey)
                  const isBatchSelected = selectedBatchIds.has(entry.pokemonId)
                  const showShinyArt = dexFilter === 'shiny' || isShiny

                  return (
                    <article
                      key={entry.key}
                      className={`group relative flex flex-col justify-between gap-2 rounded-2xl border p-3 transition-all ${
                        isBatchSelected
                          ? 'border-sky-500 bg-sky-50/75 ring-2 ring-sky-400/40 dark:bg-sky-950/35'
                          : isCaught
                            ? 'border-emerald-300/80 bg-[var(--dex-panel-bg)] dark:border-emerald-500/35'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 hover:border-sky-400/70'
                      }`}
                    >
                      {/* 顶部编号 + 独占小徽章 / 批量勾选 */}
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1.5">
                          {batchMode && (
                            <button
                              type="button"
                              onClick={() => toggleBatchSelectId(entry.pokemonId)}
                              aria-label={isBatchSelected ? `取消勾选 ${entry.nameZh}` : `勾选 ${entry.nameZh}`}
                              className="cursor-pointer text-sky-600 dark:text-sky-400"
                            >
                              {isBatchSelected ? (
                                <CheckSquare className="size-4" />
                              ) : (
                                <Square className="size-4 text-[var(--dex-text-muted)]" />
                              )}
                            </button>
                          )}
                          <span className="lg-num text-xs font-bold text-[var(--dex-text-muted)]">
                            #{String(entry.dexNumber).padStart(3, '0')}
                          </span>
                        </div>

                        {entry.exclusiveStatus === 'own' && (
                          <span
                            title={entry.exclusiveNote}
                            className="max-w-[96px] truncate rounded-full bg-emerald-600/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                          >
                            本版独占
                          </span>
                        )}
                        {entry.exclusiveStatus === 'counterpart' && (
                          <span
                            title={
                              entry.exclusiveNote
                                ? `需与 ${entry.counterpartNames?.join('/')} 交换：${entry.exclusiveNote}`
                                : `需与 ${entry.counterpartNames?.join('/')} 交换`
                            }
                            className="max-w-[106px] truncate rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-500/25 dark:text-amber-300"
                          >
                            换{entry.counterpartNames?.join('/')}
                          </span>
                        )}
                      </div>

                      {/* 立绘 + 名称 + 属性（点击直达详情） */}
                      <Link
                        to={entry.detailUrl}
                        className="flex flex-col items-center gap-1.5 text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
                      >
                        <div className="relative flex size-24 items-center justify-center">
                          <MediaImage
                            id={entry.mediaId}
                            fallbackId={entry.pokemonId}
                            variant={showShinyArt ? 'artwork-shiny' : 'artwork'}
                            fallbackVariant="artwork"
                            alt={entry.formName ? `${entry.nameZh}（${entry.formName}）` : entry.nameZh}
                            className={`size-22 transition-all duration-200 group-hover:scale-105 ${
                              !isCaught && !isShiny ? 'opacity-80' : ''
                            }`}
                          />
                          {isShiny && (
                            <span
                              title="已收服异色"
                              className="pointer-events-none absolute top-0 right-0 flex size-5 items-center justify-center rounded-full bg-amber-400 text-slate-950 shadow-xs"
                            >
                              <Sparkles className="size-3" />
                            </span>
                          )}
                        </div>

                        <div className="w-full min-w-0">
                          <div className="truncate text-sm font-bold text-[var(--dex-text)] group-hover:text-sky-600 dark:group-hover:text-sky-400">
                            {entry.nameZh}
                          </div>
                          {entry.formName && (
                            <div className="truncate text-[11px] text-[var(--dex-text-muted)]">
                              {entry.formName}
                            </div>
                          )}
                        </div>

                        {entry.types.length > 0 && (
                          <div className="flex flex-wrap items-center justify-center gap-1">
                            {entry.types.map((t) => (
                              <TypeBadge key={t} type={t} size="sm" />
                            ))}
                          </div>
                        )}
                      </Link>

                      {/* 底部双按钮：一键切换「已收服」「异色收服」 */}
                      <div className="grid grid-cols-2 gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            toggleCaught(entry.pokemonId)
                            if (entry.formKey && !formCaughtSet.has(entry.collectionKey)) {
                              toggleFormCaught(entry.collectionKey)
                            }
                          }}
                          aria-pressed={isCaught}
                          className={`inline-flex ${isAndroid ? 'h-9 whitespace-nowrap' : 'h-7'} cursor-pointer items-center justify-center gap-1 rounded-xl border text-[11px] font-semibold transition-colors ${
                            isCaught
                              ? 'border-emerald-500 bg-emerald-600 text-white hover:bg-emerald-700 dark:border-emerald-400 dark:bg-emerald-500 dark:text-slate-950'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:border-emerald-400 hover:text-[var(--dex-text)]'
                          }`}
                        >
                          <Check className="size-3" />
                          {isCaught ? '已收服' : '收服'}
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleShinyCaught(entry.collectionKey)}
                          aria-pressed={isShiny}
                          className={`inline-flex ${isAndroid ? 'h-9 whitespace-nowrap' : 'h-7'} cursor-pointer items-center justify-center gap-1 rounded-xl border text-[11px] font-semibold transition-colors ${
                            isShiny
                              ? 'border-amber-500 bg-amber-400 text-slate-950 hover:bg-amber-500'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:border-amber-400 hover:text-[var(--dex-text)]'
                          }`}
                        >
                          <Sparkles className="size-3" />
                          {isShiny ? '已闪光' : '异色'}
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>

              {/* 分页 / 展开全部控制条 */}
              {filteredDexEntries.length > DEX_PAGE_SIZE && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 px-4 py-2.5 text-xs">
                  <span className="text-[var(--dex-text-muted)]">
                    共匹配 <strong className="lg-num text-[var(--dex-text)]">{filteredDexEntries.length}</strong> 条，
                    {showAllDexEntries
                      ? '已全部展开'
                      : `当前第 ${safeDexPage} / ${totalDexPages} 页`}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!showAllDexEntries && (
                      <>
                        <button
                          type="button"
                          disabled={safeDexPage <= 1}
                          onClick={() => setDexPage((p) => Math.max(1, p - 1))}
                          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 font-medium text-[var(--dex-text)] disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <ChevronLeft className="size-3.5" />
                          上一页
                        </button>
                        <button
                          type="button"
                          disabled={safeDexPage >= totalDexPages}
                          onClick={() => setDexPage((p) => Math.min(totalDexPages, p + 1))}
                          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 font-medium text-[var(--dex-text)] disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          下一页
                          <ChevronRight className="size-3.5" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowAllDexEntries((prev) => !prev)}
                      className="inline-flex h-8 cursor-pointer items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 font-semibold text-sky-700 hover:border-sky-400 dark:text-sky-300"
                    >
                      {showAllDexEntries ? '恢复分页显示' : `展开全部 ${filteredDexEntries.length} 只`}
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="rounded-3xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/60 p-10 text-center text-sm text-[var(--dex-text-muted)]">
              当前筛选条件或关键词下没有匹配的地区图鉴宝可梦，尝试切换筛选或清空搜索词。
            </div>
          )}
        </section>
      ) : tab === 'exclusives' && activePair && exclusiveComparison ? (
        /* ==================== TAB 2：双版本限定与换宠清单 ==================== */
        <section className="flex flex-col gap-4">
          {/* 对照组选择、阵营切换与换宠清单导出条 */}
          <div className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4">
            {recommendedPairs.length > 0 && versionInfo && (
              <div className="flex flex-wrap items-center gap-2 border-b border-[var(--dex-border)] pb-3">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--dex-text)]">
                  <span
                    aria-hidden
                    className="size-2 rounded-full"
                    style={{ backgroundColor: versionInfo.accentColor }}
                  />
                  《{versionInfo.shortName}》关联本体与 DLC 对照组：
                </span>
                {recommendedPairs.map((pair) => {
                  const isActive = pair.id === activePair.id
                  return (
                    <button
                      key={pair.id}
                      type="button"
                      onClick={() => setSelectedPairId(pair.id)}
                      className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                        isActive
                          ? 'border-transparent text-white shadow-xs'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-sky-400'
                      }`}
                      style={isActive ? { backgroundColor: versionInfo.accentColor } : undefined}
                    >
                      {pair.title.replace(/^《|》$/g, '')}
                    </button>
                  )
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex w-full min-w-0 flex-wrap items-center gap-2.5 sm:w-auto">
                <label
                  htmlFor="exclusive-pair-selector"
                  className="text-xs font-semibold text-[var(--dex-text-muted)]"
                >
                  双版本对照组（共 {pairList.length} 组）：
                </label>
                <select
                  id="exclusive-pair-selector"
                  value={activePair.id}
                  onChange={(e) => setSelectedPairId(e.target.value)}
                  className="h-9 w-full max-w-full min-w-0 cursor-pointer rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 text-sm font-bold text-[var(--dex-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 sm:w-auto"
                >
                  {pairsByGen.map(([gen, list]) => (
                    <optgroup key={gen} label={`第 ${gen} 世代`}>
                      {list.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>

              {/* 我方版本 / 目标对方版本快速切换 */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium text-[var(--dex-text-muted)]">我的版本：</span>
                <div className="flex flex-wrap items-center gap-1">
                  {activePair.versions.map((ver) => {
                    const active = ver.id === exclusiveComparison.myVer.id
                    return (
                      <button
                        key={ver.id}
                        type="button"
                        onClick={() => setMyExclusiveVersionId(ver.id)}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 font-semibold transition-colors ${
                          active
                            ? 'border-transparent text-white shadow-xs'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-sky-400'
                        }`}
                        style={active ? { backgroundColor: ver.color } : undefined}
                      >
                        <span
                          aria-hidden
                          className="size-1.5 rounded-full"
                          style={{ backgroundColor: active ? '#ffffff' : ver.color }}
                        />
                        {ver.name}
                      </button>
                    )
                  })}
                </div>

                {exclusiveComparison.otherVersions.length > 1 && (
                  <>
                    <span className="ml-1 font-medium text-[var(--dex-text-muted)]">对方：</span>
                    <select
                      aria-label="选择目标交换的对方版本"
                      value={targetCounterpartVersionId}
                      onChange={(e) => setTargetCounterpartVersionId(e.target.value)}
                      className="h-7 cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 text-xs font-semibold text-[var(--dex-text)]"
                    >
                      <option value="">全部其他版本</option>
                      {exclusiveComparison.otherVersions.map((v) => (
                        <option key={v.id} value={v.id}>
                          仅看《{v.name}》
                        </option>
                      ))}
                    </select>
                  </>
                )}
              </div>
            </div>

            {/* 换宠统计摘要与一键复制/下载按钮 */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 p-3.5">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="text-[var(--dex-text-muted)]">我缺的对方限定：</span>
                  <span
                    className={`lg-num rounded-full px-2.5 py-0.5 text-sm font-bold ${
                      exclusiveComparison.missingCounterparts.length > 0
                        ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                        : 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-300'
                    }`}
                  >
                    {exclusiveComparison.missingCounterparts.length} /{' '}
                    {exclusiveComparison.counterpartEntries.length}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[var(--dex-text-muted)]">我已抓可换筹码：</span>
                  <span className="lg-num rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-sm font-bold text-emerald-700 dark:text-emerald-300">
                    {exclusiveComparison.ownCaughtOfferCount} /{' '}
                    {exclusiveComparison.ownEntries.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setOnlyMissingCounterparts((prev) => !prev)}
                  className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                    onlyMissingCounterparts
                      ? 'border-amber-500 bg-amber-500 text-slate-950'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-amber-400'
                  }`}
                >
                  {onlyMissingCounterparts ? '仅看缺漏：已开启' : '仅看我缺的对方限定'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <GlassButton
                  size="md"
                  icon={<Copy />}
                  iconPosition="start"
                  onClick={() => void handleCopyTradeList()}
                >
                  复制缺漏换宠清单
                </GlassButton>
                <GlassButton
                  size="md"
                  icon={<Download />}
                  iconPosition="start"
                  onClick={() => void handleDownloadTradeList()}
                >
                  {isAndroidApp() ? '保存清单文本' : '下载清单文本'}
                </GlassButton>
                <button
                  type="button"
                  onClick={() => setShowTradeTextPreview((prev) => !prev)}
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 text-xs font-semibold text-[var(--dex-text-muted)] hover:border-sky-400 hover:text-[var(--dex-text)]"
                >
                  <FileText className="size-3.5" />
                  {showTradeTextPreview ? '收起文本' : '预览清单'}
                </button>
              </div>
            </div>

            {showTradeTextPreview && (
              <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3">
                <div className="mb-1.5 flex items-center justify-between text-xs text-[var(--dex-text-muted)]">
                  <span>纯文本换宠清单（可直接全选粘贴至贴吧 / 微信群 / QQ 群）</span>
                  <button
                    type="button"
                    onClick={() => void handleCopyTradeList()}
                    className="cursor-pointer font-semibold text-sky-600 hover:underline dark:text-sky-400"
                  >
                    再次复制
                  </button>
                </div>
                <pre className="dex-scroll max-h-60 overflow-auto rounded-xl bg-[var(--dex-panel-subtle)]/70 p-3 text-xs leading-relaxed whitespace-pre-wrap text-[var(--dex-text)]">
                  {exclusiveComparison.tradeListText}
                </pre>
              </div>
            )}
          </div>

          {/* 左右双栏对比：我方版本独占 vs 对方版本独占 */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* 左栏：我方版本独占 */}
            <div
              className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4"
              style={{
                borderTopWidth: '4px',
                borderTopColor: exclusiveComparison.myVer.color,
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
                  <span
                    aria-hidden
                    className="size-2.5 rounded-full"
                    style={{ backgroundColor: exclusiveComparison.myVer.color }}
                  />
                  我方版本独占：《{exclusiveComparison.myVer.name}》
                </h2>
                <span className="lg-num text-xs font-semibold text-[var(--dex-text-muted)]">
                  已收服 {exclusiveComparison.ownCaughtOfferCount} /{' '}
                  {exclusiveComparison.ownEntries.length}
                </span>
              </div>

              <div className="flex flex-col gap-2">
                {exclusiveComparison.ownEntries.map((row) => (
                  <div
                    key={`own-${row.collectionKey}`}
                    className={`flex items-center justify-between gap-2.5 rounded-2xl border p-2.5 transition-colors ${
                      row.isCaught
                        ? 'border-emerald-300/80 bg-emerald-50/45 dark:border-emerald-500/35 dark:bg-emerald-950/25'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/40'
                    }`}
                  >
                    <Link
                      to={row.detailUrl}
                      className="flex min-w-0 flex-1 items-center gap-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
                    >
                      <MediaImage
                        id={row.mediaId}
                        fallbackId={row.entry.pokemonId}
                        variant={row.isShiny ? 'artwork-shiny' : 'artwork'}
                        fallbackVariant="artwork"
                        alt={row.nameZh}
                        className="size-12 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="lg-num text-[11px] font-bold text-[var(--dex-text-muted)]">
                            #{String(row.entry.pokemonId).padStart(4, '0')}
                          </span>
                          <span className="truncate text-sm font-bold text-[var(--dex-text)]">
                            {row.nameZh}
                          </span>
                          {row.formName && (
                            <span className="rounded-full bg-black/8 px-1.5 py-0.5 text-[10px] font-medium text-[var(--dex-text-muted)] dark:bg-white/10">
                              {row.formName}
                            </span>
                          )}
                          {row.isCaught && (
                            <span className="rounded-full bg-emerald-600/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                              可提供交换
                            </span>
                          )}
                        </div>
                        {row.entry.note && (
                          <p className="mt-0.5 truncate text-xs text-[var(--dex-text-muted)]">
                            {row.entry.note}
                          </p>
                        )}
                      </div>
                    </Link>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => toggleCaught(row.entry.pokemonId)}
                        className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-xl border px-2 text-[11px] font-semibold transition-colors ${
                          row.isCaught
                            ? 'border-emerald-500 bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:border-emerald-400'
                        }`}
                      >
                        <Check className="size-3" />
                        {row.isCaught ? '已抓' : '标记'}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleShinyCaught(row.collectionKey)}
                        aria-label={`切换 ${row.nameZh} 异色状态`}
                        className={`inline-flex size-7 cursor-pointer items-center justify-center rounded-xl border transition-colors ${
                          row.isShiny
                            ? 'border-amber-500 bg-amber-400 text-slate-950'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:border-amber-400'
                        }`}
                      >
                        <Sparkles className="size-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 右栏：对方版本独占（实时高亮我尚未收服的缺漏项） */}
            <div
              className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4"
              style={{
                borderTopWidth: '4px',
                borderTopColor: exclusiveComparison.activeOthers[0]?.color ?? '#f59e0b',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
                  <span
                    aria-hidden
                    className="size-2.5 rounded-full"
                    style={{
                      backgroundColor: exclusiveComparison.activeOthers[0]?.color ?? '#f59e0b',
                    }}
                  />
                  对方版本独占：
                  {exclusiveComparison.activeOthers.map((v) => `《${v.name}》`).join(' / ')}
                </h2>
                <span className="lg-num text-xs font-bold text-amber-700 dark:text-amber-300">
                  尚缺 {exclusiveComparison.missingCounterparts.length} 只
                </span>
              </div>

              <div className="flex flex-col gap-2">
                {exclusiveComparison.counterpartEntries
                  .filter((row) => !onlyMissingCounterparts || !row.isCaught)
                  .map((row) => (
                    <div
                      key={`other-${row.collectionKey}`}
                      className={`flex items-center justify-between gap-2.5 rounded-2xl border p-2.5 transition-colors ${
                        !row.isCaught
                          ? 'border-amber-400/85 bg-amber-50/75 dark:border-amber-500/45 dark:bg-amber-950/30'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/35 opacity-80'
                      }`}
                    >
                      <Link
                        to={row.detailUrl}
                        className="flex min-w-0 flex-1 items-center gap-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
                      >
                        <MediaImage
                          id={row.mediaId}
                          fallbackId={row.entry.pokemonId}
                          variant={row.isShiny ? 'artwork-shiny' : 'artwork'}
                          fallbackVariant="artwork"
                          alt={row.nameZh}
                          className="size-12 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="lg-num text-[11px] font-bold text-[var(--dex-text-muted)]">
                              #{String(row.entry.pokemonId).padStart(4, '0')}
                            </span>
                            <span className="truncate text-sm font-bold text-[var(--dex-text)]">
                              {row.nameZh}
                            </span>
                            {row.formName && (
                              <span className="rounded-full bg-black/8 px-1.5 py-0.5 text-[10px] font-medium text-[var(--dex-text-muted)] dark:bg-white/10">
                                {row.formName}
                              </span>
                            )}
                            {!row.isCaught ? (
                              <span className="rounded-full bg-amber-600 px-1.5 py-0.5 text-[10px] font-bold text-white dark:bg-amber-500 dark:text-slate-950">
                                缺漏·需交换
                              </span>
                            ) : (
                              <span className="rounded-full bg-emerald-600/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                已集齐
                              </span>
                            )}
                            {exclusiveComparison.activeOthers.length > 1 && (
                              <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--dex-text-muted)]">
                                {row.sourceVersionNames.join('/')}
                              </span>
                            )}
                          </div>
                          {row.entry.note && (
                            <p className="mt-0.5 truncate text-xs text-[var(--dex-text-muted)]">
                              {row.entry.note}
                            </p>
                          )}
                        </div>
                      </Link>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => toggleCaught(row.entry.pokemonId)}
                          className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-xl border px-2 text-[11px] font-semibold transition-colors ${
                            row.isCaught
                              ? 'border-emerald-500 bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                              : 'border-amber-500/80 bg-[var(--dex-panel-bg)] text-amber-800 hover:bg-amber-100 dark:text-amber-200 dark:hover:bg-amber-950/60'
                          }`}
                        >
                          <Check className="size-3" />
                          {row.isCaught ? '已得' : '已换到'}
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleShinyCaught(row.collectionKey)}
                          aria-label={`切换 ${row.nameZh} 异色状态`}
                          className={`inline-flex size-7 cursor-pointer items-center justify-center rounded-xl border transition-colors ${
                            row.isShiny
                              ? 'border-amber-500 bg-amber-400 text-slate-950'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:border-amber-400'
                          }`}
                        >
                          <Sparkles className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}

                {onlyMissingCounterparts &&
                  exclusiveComparison.missingCounterparts.length === 0 && (
                    <div className="rounded-2xl border border-dashed border-emerald-400/70 bg-emerald-50/50 p-6 text-center text-sm font-semibold text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/25 dark:text-emerald-200">
                      🎉 太棒了！对方版本的限定宝可梦已全部收服集齐！
                    </div>
                  )}
              </div>
            </div>
          </div>
        </section>
      ) : (
        /* ==================== TAB 3：30 格活体图鉴盒位（6×5） ==================== */
        <section className={`flex flex-col ${isAndroid ? 'gap-2.5' : 'gap-4'}`}>
          {isAndroid ? (
            <div className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-2.5">
              {/* 顶部极简控制行：当前范围/视图 + 极速打卡 + 盒位设置抽屉 */}
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-xs font-bold text-[var(--dex-text)]">
                    {boxScope === 'national'
                      ? '全国活体盒位'
                      : activeDex?.name ?? '地区图鉴盒位'}
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                      boxVisualMode === 'shiny'
                        ? 'bg-amber-400/25 text-amber-800 dark:text-amber-300'
                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {boxVisualMode === 'shiny' ? '异色视图' : '常规视图'}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setBoxQuickToggleMode((prev) => !prev)}
                    className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl border px-2.5 text-[11px] font-semibold whitespace-nowrap ${
                      boxQuickToggleMode
                        ? 'border-sky-500 bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                    }`}
                  >
                    <Zap className="size-3" />
                    <span>{boxQuickToggleMode ? '极速开' : '极速'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBoxOptionsSheetOpen(true)}
                    className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 text-[11px] font-semibold whitespace-nowrap text-[var(--dex-text)]"
                  >
                    <SlidersHorizontal className="size-3" />
                    <span>盒位设置</span>
                  </button>
                </div>
              </div>

              {/* 单行横滑盒子快速导航条 */}
              <div className="android-no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto">
                {boxesMeta.map((box) => {
                  const isActive = box.index === safeBoxIndex
                  const isComplete = box.totalInBox > 0 && box.filledCount === box.totalInBox
                  return (
                    <button
                      key={box.label}
                      type="button"
                      onClick={() => {
                        setActiveBoxIndex(box.index)
                        setFocusedSlotKey(null)
                      }}
                      className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                        isActive
                          ? boxVisualMode === 'shiny'
                            ? 'border-amber-500 bg-amber-400 text-slate-950 shadow-xs'
                            : 'border-sky-600 bg-sky-600 text-white shadow-xs dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                          : isComplete
                            ? 'border-emerald-400/70 bg-emerald-50/75 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/35 dark:text-emerald-200'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                      }`}
                    >
                      <span>{box.label}</span>
                      <span className={`lg-num text-[10.5px] ${isActive ? 'opacity-90' : 'text-[var(--dex-text-muted)]'}`}>
                        {box.filledCount}/{box.totalInBox}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          ) : (
            /* 盒位模式控制栏 */
            <div className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
                <div className="inline-flex max-w-full flex-wrap rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] p-0.5 text-xs sm:rounded-full">
                  <button
                    type="button"
                    onClick={() => setBoxScope('national')}
                    className={`cursor-pointer rounded-full px-2.5 py-1 font-semibold transition-colors sm:px-3 ${
                      boxScope === 'national'
                        ? 'bg-[var(--dex-panel-bg)] text-[var(--dex-text)] shadow-xs'
                        : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                    }`}
                  >
                    全国图鉴（Box 1–{Math.max(1, Math.ceil((items.length || 1025) / BOX_SIZE))}）
                  </button>
                  <button
                    type="button"
                    onClick={() => setBoxScope('regional')}
                    className={`cursor-pointer rounded-full px-2.5 py-1 font-semibold transition-colors sm:px-3 ${
                      boxScope === 'regional'
                        ? 'bg-[var(--dex-panel-bg)] text-[var(--dex-text)] shadow-xs'
                        : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                    }`}
                  >
                    当前地区图鉴
                  </button>
                </div>

                {boxScope === 'regional' && activeDex && (
                  <select
                    aria-label="选择盒位地区图鉴"
                    value={activeDex.id}
                    onChange={(e) => setSelectedDexId(e.target.value)}
                    className="h-8 w-full max-w-full min-w-0 cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 text-xs font-bold text-[var(--dex-text)] sm:w-auto"
                  >
                    {dexesByGen.map(([gen, list]) => (
                      <optgroup key={gen} label={`第 ${gen} 世代`}>
                        {list.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}（{d.totalCount} 只）
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* 常规图鉴视图 vs 异色闪光视图 */}
                <div className="inline-flex rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setBoxVisualMode('normal')}
                    className={`cursor-pointer rounded-full px-3 py-1 font-semibold transition-colors ${
                      boxVisualMode === 'normal'
                        ? 'bg-emerald-600 text-white shadow-xs dark:bg-emerald-500 dark:text-slate-950'
                        : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                    }`}
                  >
                    常规图鉴视图
                  </button>
                  <button
                    type="button"
                    onClick={() => setBoxVisualMode('shiny')}
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-3 py-1 font-semibold transition-colors ${
                      boxVisualMode === 'shiny'
                        ? 'bg-amber-400 text-slate-950 shadow-xs'
                        : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                    }`}
                  >
                    <Sparkles className="size-3" />
                    异色闪光视图
                  </button>
                </div>

                {/* 单击极速打卡模式开关 */}
                <button
                  type="button"
                  onClick={() => setBoxQuickToggleMode((prev) => !prev)}
                  className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-semibold transition-colors ${
                    boxQuickToggleMode
                      ? 'border-sky-500 bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-sky-400'
                  }`}
                  title="开启后单击任意格子立即切换该格的收服/异色状态"
                >
                  <Zap className="size-3.5" />
                  {boxQuickToggleMode ? '极速打卡：开' : '点格看操作'}
                </button>
              </div>
            </div>

            {/* 盒子快速导航条（显示每盒完成度如 Box 1 · 18/30） */}
            <div className="dex-scroll flex items-center gap-1.5 overflow-x-auto pb-1">
              {boxesMeta.map((box) => {
                const isActive = box.index === safeBoxIndex
                const isComplete = box.totalInBox > 0 && box.filledCount === box.totalInBox
                return (
                  <button
                    key={box.label}
                    type="button"
                    onClick={() => {
                      setActiveBoxIndex(box.index)
                      setFocusedSlotKey(null)
                    }}
                    className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                      isActive
                        ? boxVisualMode === 'shiny'
                          ? 'border-amber-500 bg-amber-400 text-slate-950 shadow-xs'
                          : 'border-sky-600 bg-sky-600 text-white shadow-xs dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                        : isComplete
                          ? 'border-emerald-400/70 bg-emerald-50/75 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/35 dark:text-emerald-200'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-sky-400'
                    }`}
                  >
                    <span>{box.label}</span>
                    <span
                      className={`lg-num text-[11px] ${
                        isActive ? 'opacity-90' : 'text-[var(--dex-text-muted)]'
                      }`}
                    >
                      · {box.filledCount}/{box.totalInBox}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
          )}

          {/* 游戏电脑盒位主视图（桌面 6×5 = 30 格；320px 超窄屏自适应 3 列且零挤压） */}
          {currentBox && (
            <div className="flex min-w-0 flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/92 p-3 sm:p-4">
              {/* 盒顶标题栏 + 翻盒与本盒批操作 */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--dex-border)] pb-3">
                <div className="flex min-w-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={safeBoxIndex <= 0}
                    onClick={() => {
                      setActiveBoxIndex((i) => Math.max(0, i - 1))
                      setFocusedSlotKey(null)
                    }}
                    aria-label="上一盒"
                    className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronLeft className="size-4" />
                  </button>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                      <h2 className="text-base font-bold text-[var(--dex-text)]">
                        {currentBox.label}
                      </h2>
                      <span className="lg-num rounded-full bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--dex-text-muted)]">
                        {currentBox.rangeLabel}
                      </span>
                      <span
                        className={`lg-num rounded-full px-2 py-0.5 text-xs font-bold ${
                          boxVisualMode === 'shiny'
                            ? 'bg-amber-400/25 text-amber-800 dark:text-amber-300'
                            : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        {currentBox.filledCount} / {currentBox.totalInBox}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--dex-text-muted)]">
                      {boxScope === 'national'
                        ? '全国图鉴活体盒位（每盒 30 格）'
                        : `${activeDex?.name ?? '地区图鉴'} 活体盒位（每盒 30 格）`}
                      {boxVisualMode === 'shiny' ? ' · 异色闪光立绘模式' : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={safeBoxIndex >= boxesMeta.length - 1}
                    onClick={() => {
                      setActiveBoxIndex((i) => Math.min(boxesMeta.length - 1, i + 1))
                      setFocusedSlotKey(null)
                    }}
                    aria-label="下一盒"
                    className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronRight className="size-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => handleMarkWholeBox(true)}
                    className="cursor-pointer rounded-full border border-emerald-400/70 bg-emerald-50/70 px-3 py-1 font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-500/40 dark:bg-emerald-950/35 dark:text-emerald-200"
                  >
                    本盒全标{boxVisualMode === 'shiny' ? '已闪' : '已收'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMarkWholeBox(false)}
                    className="cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 py-1 font-medium text-[var(--dex-text-muted)] hover:border-rose-400 hover:text-rose-700 dark:hover:text-rose-300"
                  >
                    清空本盒
                  </button>
                </div>
              </div>

              {/* 电脑盒位网格：320px 宽自适应 3 列且零挤压，sm 5 列，md+ 完整 6×5 */}
              <div
                className={`grid min-w-0 grid-cols-3 gap-1.5 rounded-2xl border p-1.5 sm:grid-cols-5 sm:gap-2 sm:p-2.5 md:grid-cols-6 ${
                  boxVisualMode === 'shiny'
                    ? 'border-amber-300/60 bg-gradient-to-b from-amber-50/40 to-transparent dark:border-amber-500/25 dark:from-amber-950/20'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/35'
                }`}
              >
                {Array.from({ length: BOX_SIZE }).map((_, slotIdx) => {
                  const slot = currentBox.slots[slotIdx]
                  if (!slot) {
                    return (
                      <div
                        key={`empty-${safeBoxIndex}-${slotIdx}`}
                        aria-hidden
                        className="flex min-h-[88px] min-w-0 items-center justify-center rounded-xl border border-dashed border-[var(--dex-border)]/65 bg-black/[0.015] text-[10px] text-[var(--dex-text-muted)]/45 sm:min-h-[104px] dark:bg-white/[0.015]"
                      >
                        空位
                      </div>
                    )
                  }

                  const isCaught = caughtSet.has(slot.pokemonId)
                  const isShiny = shinyCaughtSet.has(slot.collectionKey)
                  const isFilled = boxVisualMode === 'shiny' ? isShiny : isCaught
                  const isFocused = focusedSlotKey === slot.slotKey

                  return (
                    <button
                      key={slot.slotKey}
                      type="button"
                      onClick={() => handleBoxSlotClick(slot)}
                      className={`group relative flex min-h-[88px] min-w-0 cursor-pointer flex-col items-center justify-between overflow-hidden rounded-xl border p-1.5 text-center transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 sm:min-h-[104px] sm:p-2 ${
                        isFocused
                          ? 'border-sky-500 bg-sky-50/85 ring-2 ring-sky-400/45 dark:bg-sky-950/45'
                          : isFilled
                            ? boxVisualMode === 'shiny'
                              ? 'border-amber-400/80 bg-amber-50/75 shadow-xs dark:border-amber-500/45 dark:bg-amber-950/35'
                              : 'border-emerald-400/75 bg-[var(--dex-panel-bg)] shadow-xs dark:border-emerald-500/40'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/55 hover:border-sky-400/70'
                      }`}
                    >
                      <div className="flex w-full min-w-0 items-center justify-between gap-0.5 text-[9.5px] sm:text-[10px]">
                        <span className="lg-num truncate font-bold text-[var(--dex-text-muted)]">
                          {slot.displayNumber}
                        </span>
                        <span className="flex shrink-0 items-center gap-0.5">
                          {isCaught && boxVisualMode === 'normal' && (
                            <span className="flex size-3 items-center justify-center rounded-full bg-emerald-500 text-white sm:size-3.5">
                              <Check className="size-2 sm:size-2.5" />
                            </span>
                          )}
                          {isShiny && (
                            <span className="flex size-3 items-center justify-center rounded-full bg-amber-400 text-slate-950 sm:size-3.5">
                              <Sparkles className="size-2 sm:size-2.5" />
                            </span>
                          )}
                        </span>
                      </div>

                      <MediaImage
                        id={slot.mediaId}
                        fallbackId={slot.pokemonId}
                        variant={boxVisualMode === 'shiny' ? 'artwork-shiny' : 'artwork'}
                        fallbackVariant="artwork"
                        alt={slot.nameZh}
                        className={`size-11 transition-all duration-200 group-hover:scale-110 sm:size-14 ${
                          isFilled ? 'opacity-100' : 'opacity-45 grayscale-[45%]'
                        }`}
                      />

                      <span className="w-full truncate text-[10.5px] font-semibold text-[var(--dex-text)] sm:text-[11px]">
                        {slot.nameZh}
                      </span>
                    </button>
                  )
                })}
              </div>

              {/* 选中格子的轻量内嵌操作卡（严禁玻璃嵌套） */}
              {focusedSlot && (
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-sky-300/75 bg-sky-50/55 p-3.5 dark:border-sky-500/40 dark:bg-sky-950/30">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-1.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-1.5">
                      <MediaImage
                        id={focusedSlot.mediaId}
                        fallbackId={focusedSlot.pokemonId}
                        variant="artwork"
                        alt={`${focusedSlot.nameZh} 常规立绘`}
                        className="size-14"
                      />
                      <MediaImage
                        id={focusedSlot.mediaId}
                        fallbackId={focusedSlot.pokemonId}
                        variant="artwork-shiny"
                        fallbackVariant="artwork"
                        alt={`${focusedSlot.nameZh} 异色立绘`}
                        className="size-14"
                      />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="lg-num text-xs font-bold text-[var(--dex-text-muted)]">
                          {focusedSlot.displayNumber}
                        </span>
                        <span className="text-base font-bold text-[var(--dex-text)]">
                          {focusedSlot.nameZh}
                        </span>
                        {focusedSlot.formName && (
                          <span className="rounded-full bg-black/8 px-2 py-0.5 text-[11px] font-medium text-[var(--dex-text-muted)] dark:bg-white/10">
                            {focusedSlot.formName}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {focusedSlot.types.map((t) => (
                          <TypeBadge key={t} type={t} size="sm" />
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleCaught(focusedSlot.pokemonId)}
                      className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${
                        caughtSet.has(focusedSlot.pokemonId)
                          ? 'border-emerald-500 bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-emerald-400'
                      }`}
                    >
                      <Check className="size-3.5" />
                      {caughtSet.has(focusedSlot.pokemonId) ? '已收服（点击取消）' : '标记已收服'}
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleShinyCaught(focusedSlot.collectionKey)}
                      className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${
                        shinyCaughtSet.has(focusedSlot.collectionKey)
                          ? 'border-amber-500 bg-amber-400 text-slate-950'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-amber-400'
                      }`}
                    >
                      <Sparkles className="size-3.5" />
                      {shinyCaughtSet.has(focusedSlot.collectionKey) ? '已收异色' : '标记异色'}
                    </button>

                    {focusedSlot.formKey && (
                      <button
                        type="button"
                        onClick={() => toggleFormCaught(focusedSlot.collectionKey)}
                        className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-semibold transition-colors ${
                          formCaughtSet.has(focusedSlot.collectionKey)
                            ? 'border-sky-500 bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-sky-400'
                        }`}
                      >
                        {formCaughtSet.has(focusedSlot.collectionKey) ? '已收该形态' : '标记形态'}
                      </button>
                    )}

                    <Link
                      to={focusedSlot.detailUrl}
                      className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 text-xs font-semibold text-sky-700 hover:border-sky-400 dark:text-sky-300"
                    >
                      查看详情
                      <ExternalLink className="size-3.5" />
                    </Link>

                    <button
                      type="button"
                      onClick={() => setFocusedSlotKey(null)}
                      aria-label="关闭当前槽位操作面板"
                      className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* 安卓专属：地区图鉴筛选、批量标记与盒位直达抽屉 */}
      {isAndroid && activeDex && (
        <AndroidFilterSheet
          open={dexFilterSheetOpen}
          onClose={() => setDexFilterSheetOpen(false)}
          title="地区图鉴筛选与工具"
          subtitle={`${activeDex.name} · 第 ${activeDex.gen} 世代 · ${activeDex.region}`}
          activeCount={dexFilter !== 'all' ? 1 : 0}
          resultCount={filteredDexEntries.length}
          resultUnit="只宝可梦"
          onReset={() => setDexFilter('all')}
        >
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">收服与限定状态</span>
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="图鉴筛选">
                {(
                  [
                    { id: 'all', label: `全部 (${dexStats.total})` },
                    { id: 'uncaught', label: `未收服 (${dexStats.total - dexStats.caughtCount})` },
                    { id: 'caught', label: `已收服 (${dexStats.caughtCount})` },
                    { id: 'shiny', label: `异色 (${dexStats.shinyCount})` },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDexFilter(opt.id)}
                    className={`min-h-11 cursor-pointer rounded-2xl border px-3 text-xs font-semibold whitespace-nowrap transition-colors ${
                      dexFilter === opt.id
                        ? 'border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
                {versionInfo && versionInfo.dexIds.includes(activeDex.id) && (
                  <>
                    <button
                      type="button"
                      onClick={() => setDexFilter('exclusive-own')}
                      className={`min-h-11 cursor-pointer rounded-2xl border px-3 text-xs font-semibold whitespace-nowrap transition-colors ${
                        dexFilter === 'exclusive-own'
                          ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950'
                          : 'border-emerald-300/70 bg-emerald-50/70 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-950/35 dark:text-emerald-200'
                      }`}
                    >
                      本版独占 ({dexStats.ownExclusiveCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDexFilter('exclusive-other')}
                      className={`min-h-11 cursor-pointer rounded-2xl border px-3 text-xs font-semibold whitespace-nowrap transition-colors ${
                        dexFilter === 'exclusive-other'
                          ? 'border-amber-600 bg-amber-600 text-white dark:border-amber-500 dark:bg-amber-500 dark:text-slate-950'
                          : 'border-amber-300/75 bg-amber-50/75 text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/35 dark:text-amber-200'
                      }`}
                    >
                      需对版交换 ({dexStats.counterpartExclusiveCount})
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-2 border-t border-[var(--dex-border)]/70 pt-3">
              <span className="text-xs font-bold text-[var(--dex-text)]">快捷操作</span>
              <button
                type="button"
                onClick={() => {
                  setBatchMode((prev) => !prev)
                  setSelectedBatchIds(new Set())
                  setDexFilterSheetOpen(false)
                }}
                className={`flex min-h-11 w-full cursor-pointer items-center justify-between rounded-2xl border px-3.5 text-xs font-semibold ${
                  batchMode
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <CheckSquare className="size-4" />
                  <span>{batchMode ? '退出批量勾选模式' : '开启批量标记收服'}</span>
                </span>
                <span className="opacity-80">{batchMode ? '已开启' : '点此开启'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setBoxScope('regional')
                  setTab('boxes')
                  setDexFilterSheetOpen(false)
                }}
                className="flex min-h-11 w-full cursor-pointer items-center justify-between rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3.5 text-xs font-semibold text-[var(--dex-text)]"
              >
                <span className="inline-flex items-center gap-2">
                  <Box className="size-4 text-sky-600 dark:text-sky-400" />
                  <span>以 30 格活体盒位查看此图鉴</span>
                </span>
                <span className="text-[var(--dex-text-muted)]">跳转 →</span>
              </button>
            </div>
          </div>
        </AndroidFilterSheet>
      )}

      {/* 安卓专属：活体盒位范围与视图设置抽屉 */}
      {isAndroid && (
        <AndroidFilterSheet
          open={boxOptionsSheetOpen}
          onClose={() => setBoxOptionsSheetOpen(false)}
          title="活体盒位设置"
          subtitle={currentBox ? `当前 ${currentBox.label} · ${currentBox.rangeLabel}` : undefined}
        >
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">盒位图鉴范围</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setBoxScope('national')}
                  className={`min-h-11 cursor-pointer rounded-2xl border px-3 text-xs font-semibold whitespace-nowrap ${
                    boxScope === 'national'
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                  }`}
                >
                  全国图鉴（Box 1–{Math.max(1, Math.ceil((items.length || 1025) / BOX_SIZE))}）
                </button>
                <button
                  type="button"
                  onClick={() => setBoxScope('regional')}
                  className={`min-h-11 cursor-pointer rounded-2xl border px-3 text-xs font-semibold whitespace-nowrap ${
                    boxScope === 'regional'
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                  }`}
                >
                  当前地区图鉴
                </button>
              </div>
              {boxScope === 'regional' && activeDex && (
                <div className="relative flex items-center">
                  <select
                    aria-label="选择盒位地区图鉴"
                    value={activeDex.id}
                    onChange={(e) => setSelectedDexId(e.target.value)}
                    className="h-11 w-full cursor-pointer appearance-none rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] pr-9 pl-3.5 text-xs font-bold text-[var(--dex-text)] outline-none"
                  >
                    {dexesByGen.map(([gen, list]) => (
                      <optgroup key={gen} label={`第 ${gen} 世代`}>
                        {list.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}（{d.totalCount} 只）
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  <ChevronDown
                    aria-hidden
                    className="pointer-events-none absolute right-3 size-4 text-[var(--dex-text-muted)]"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">立绘打卡视图</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setBoxVisualMode('normal')}
                  className={`min-h-11 cursor-pointer rounded-2xl border px-3 text-xs font-semibold whitespace-nowrap ${
                    boxVisualMode === 'normal'
                      ? 'border-emerald-600 bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                  }`}
                >
                  常规图鉴视图
                </button>
                <button
                  type="button"
                  onClick={() => setBoxVisualMode('shiny')}
                  className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-2xl border px-3 text-xs font-semibold whitespace-nowrap ${
                    boxVisualMode === 'shiny'
                      ? 'border-amber-500 bg-amber-400 text-slate-950'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                  }`}
                >
                  <Sparkles className="size-3.5" />
                  异色闪光视图
                </button>
              </div>
            </div>

            {currentBox && (
              <div className="flex flex-col gap-2 border-t border-[var(--dex-border)]/70 pt-3">
                <span className="text-xs font-bold text-[var(--dex-text)]">
                  批量操作 {currentBox.label}
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      handleMarkWholeBox(true)
                      setBoxOptionsSheetOpen(false)
                    }}
                    className="min-h-11 cursor-pointer rounded-2xl border border-emerald-400/70 bg-emerald-50/75 px-3 text-xs font-semibold whitespace-nowrap text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/35 dark:text-emerald-200"
                  >
                    本盒全标{boxVisualMode === 'shiny' ? '已闪' : '已收'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleMarkWholeBox(false)
                      setBoxOptionsSheetOpen(false)
                    }}
                    className="min-h-11 cursor-pointer rounded-2xl border border-rose-400/60 bg-rose-50/65 px-3 text-xs font-semibold whitespace-nowrap text-rose-700 dark:border-rose-500/40 dark:bg-rose-950/30 dark:text-rose-300"
                  >
                    清空本盒标记
                  </button>
                </div>
              </div>
            )}
          </div>
        </AndroidFilterSheet>
      )}
    </div>
  )
}

export default CollectionHubPage
