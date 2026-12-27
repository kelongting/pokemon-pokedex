import { useSyncExternalStore } from 'react'
import {
  GAME_VERSION_MAP,
  getGameVersionById,
  getGameVersionPairIds,
  matchesAvailabilityVersion,
  type GameVersionInfo,
  type RegionalDexDataset,
  type RegionalDexInfo,
  type VersionExclusiveEntry,
  type VersionExclusivePair,
  type VersionExclusivesDataset,
  type VersionOption,
} from '../data/gameVersions.ts'
import type {
  PokemonAvailabilityRow,
  PokemonDetail,
  PokemonIndexItem,
} from '../types/pokemon.ts'

export const GAME_CONTEXT_STORAGE_KEY = 'pokedex:game-context-v1'

export interface GameContextState {
  selectedVersionId: string | null
}

const EMPTY_CONTEXT: GameContextState = {
  selectedVersionId: null,
}

type Listener = () => void
const listeners = new Set<Listener>()
let cachedContext: GameContextState | null = null

let regionalDexesCache: RegionalDexDataset | null = null
let regionalDexesPromise: Promise<RegionalDexDataset> | null = null
let versionExclusivesCache: VersionExclusivesDataset | null = null
let versionExclusivesPromise: Promise<VersionExclusivesDataset> | null = null

function sanitizeVersionId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  return GAME_VERSION_MAP.has(trimmed) ? trimmed : null
}

function readContextFromStorage(): GameContextState {
  if (typeof window === 'undefined') return EMPTY_CONTEXT
  try {
    const raw = window.localStorage.getItem(GAME_CONTEXT_STORAGE_KEY)
    if (!raw) return EMPTY_CONTEXT
    const parsed = JSON.parse(raw) as Partial<GameContextState> | null
    const selectedVersionId = sanitizeVersionId(parsed?.selectedVersionId)
    return selectedVersionId ? { selectedVersionId } : EMPTY_CONTEXT
  } catch {
    return EMPTY_CONTEXT
  }
}

function commitContext(next: GameContextState): void {
  if (cachedContext && cachedContext.selectedVersionId === next.selectedVersionId) {
    // 仍然保证在外部清空 storage 后能写回，但仅在值确实变化时跳过重复通知
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(GAME_CONTEXT_STORAGE_KEY, JSON.stringify(next))
      } catch {
        // 忽略受限存储异常
      }
    }
    return
  }
  cachedContext = next
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(GAME_CONTEXT_STORAGE_KEY, JSON.stringify(next))
    } catch {
      // 忽略存储配额异常
    }
  }
  for (const listener of listeners) listener()
}

export function getGameContextSnapshot(): GameContextState {
  if (cachedContext === null) {
    cachedContext = readContextFromStorage()
  }
  return cachedContext
}

/** 强制从 localStorage 重新同步游玩版本上下文并通知订阅者 */
export function syncGameContextFromStorage(): GameContextState {
  const next = readContextFromStorage()
  const changed = !cachedContext || cachedContext.selectedVersionId !== next.selectedVersionId
  cachedContext = next
  if (changed) {
    for (const listener of listeners) listener()
  }
  return cachedContext
}

export function setSelectedGameVersion(versionId: string | null): void {
  const sanitized = sanitizeVersionId(versionId)
  const next: GameContextState = sanitized ? { selectedVersionId: sanitized } : EMPTY_CONTEXT
  commitContext(next)
}

export function subscribeGameContext(listener: Listener): () => void {
  listeners.add(listener)
  if (typeof window !== 'undefined') {
    const onStorage = (event: StorageEvent) => {
      if (event.key === GAME_CONTEXT_STORAGE_KEY || event.key === null) {
        const next = readContextFromStorage()
        const changed = !cachedContext || cachedContext.selectedVersionId !== next.selectedVersionId
        cachedContext = next
        if (changed) listener()
      }
    }
    window.addEventListener('storage', onStorage)
    return () => {
      listeners.delete(listener)
      window.removeEventListener('storage', onStorage)
    }
  }
  return () => {
    listeners.delete(listener)
  }
}

function getServerGameContextSnapshot(): GameContextState {
  return EMPTY_CONTEXT
}

export function useGameContext(): {
  selectedVersionId: string | null
  versionInfo: GameVersionInfo | null
  setSelectedGameVersion: (versionId: string | null) => void
} {
  const snapshot = useSyncExternalStore(
    subscribeGameContext,
    getGameContextSnapshot,
    getServerGameContextSnapshot,
  )
  const versionInfo = getGameVersionById(snapshot.selectedVersionId) ?? null
  return {
    selectedVersionId: versionInfo?.id ?? null,
    versionInfo,
    setSelectedGameVersion,
  }
}

// ---------------------------------------------------------------------------
// 离线地区图鉴与版本限定数据懒加载（带内存缓存与并发去重）
// ---------------------------------------------------------------------------

async function fetchJsonDataset<T>(url: string, label: string): Promise<T> {
  const res = await fetch(url, { headers: { Accept: 'application/json' } })
  const contentType = res.headers.get('content-type') ?? ''
  if (!res.ok) {
    throw new Error(`${label}加载失败（HTTP ${res.status}），请检查 public/data 离线数据。`)
  }
  if (!contentType.includes('json')) {
    throw new Error(`${label}返回了非 JSON 内容，请确认离线数据文件已生成。`)
  }
  return (await res.json()) as T
}

export async function loadRegionalDexes(force = false): Promise<RegionalDexDataset> {
  if (!force && regionalDexesCache) return regionalDexesCache
  if (!force && regionalDexesPromise) return regionalDexesPromise

  regionalDexesPromise = fetchJsonDataset<RegionalDexDataset>(
    '/data/regional-dexes.json',
    '官方地区图鉴总表',
  )
    .then((data) => {
      if (!data || !Array.isArray(data.dexes)) {
        throw new Error('官方地区图鉴数据格式不正确。')
      }
      regionalDexesCache = data
      return data
    })
    .catch((err) => {
      regionalDexesPromise = null
      throw err
    })

  return regionalDexesPromise
}

export async function loadVersionExclusives(force = false): Promise<VersionExclusivesDataset> {
  if (!force && versionExclusivesCache) return versionExclusivesCache
  if (!force && versionExclusivesPromise) return versionExclusivesPromise

  versionExclusivesPromise = fetchJsonDataset<VersionExclusivesDataset>(
    '/data/version-exclusives.json',
    '双版本限定宝可梦对照表',
  )
    .then((data) => {
      if (!data || !Array.isArray(data.pairs)) {
        throw new Error('双版本限定数据格式不正确。')
      }
      versionExclusivesCache = data
      return data
    })
    .catch((err) => {
      versionExclusivesPromise = null
      throw err
    })

  return versionExclusivesPromise
}

export function getCachedRegionalDexes(): RegionalDexDataset | null {
  return regionalDexesCache
}

export function getCachedVersionExclusives(): VersionExclusivesDataset | null {
  return versionExclusivesCache
}

export function clearGameContextDataCache(): void {
  regionalDexesCache = null
  regionalDexesPromise = null
  versionExclusivesCache = null
  versionExclusivesPromise = null
}

// ---------------------------------------------------------------------------
// 版本获取状态判定纯函数
// ---------------------------------------------------------------------------

export type VersionAvailabilityStatus =
  | 'version-exclusive-own'
  | 'version-exclusive-counterpart'
  | 'wild'
  | 'evolve-or-breed'
  | 'in-dex'
  | 'home-or-unavailable'

export interface RegionalDexMatchItem {
  dexId: string
  dexName: string
  region: string
  dexNumber: number
  formKey?: string
}

export interface VersionAvailabilitySources {
  regionalDexes?: RegionalDexDataset | null
  versionExclusives?: VersionExclusivesDataset | null
  detail?: Pick<
    PokemonDetail,
    'id' | 'nameZh' | 'distributions' | 'evolution' | 'profile' | 'eggGroups'
  > | null
}

export interface VersionAvailabilityResult {
  status: VersionAvailabilityStatus
  version: GameVersionInfo
  dexMatches: RegionalDexMatchItem[]
  exclusivePairId?: string
  exclusivePairTitle?: string
  exclusiveNote?: string
  counterpartVersions?: VersionOption[]
  locationSummaries: string[]
  matchedAvailabilityRows: PokemonAvailabilityRow[]
  headline: string
  description: string
}

const REGIONAL_FORM_PREFIXES = ['alola', 'galar', 'hisui', 'paldea'] as const

const UNAVAILABLE_OR_TRANSFER_RE =
  /不存在该宝可梦|暂无获得方式|通过其他软件|传入|Pokémon HOME|无法获得|未能获得/i
const EVOLVE_OR_BREED_RE =
  /仅可由.+?进化|进化获得|进化得到|通过进化|生蛋|孵蛋|培育获得|仅可由.+?孵/i
const EVENT_ONLY_RE = /特定时期通过相关活动|活动配布|神秘礼物/i

function normalizeFormKey(formKey?: string | null): string {
  if (!formKey) return ''
  const trimmed = formKey.trim()
  return trimmed === 'default' ? '' : trimmed
}

function getRegionalPrefix(formKey: string): string | null {
  for (const prefix of REGIONAL_FORM_PREFIXES) {
    if (formKey === prefix || formKey.startsWith(`${prefix}-`)) {
      return prefix
    }
  }
  return null
}

function matchesExclusiveEntry(
  entry: VersionExclusiveEntry,
  pokemonId: number,
  normFormKey: string,
): boolean {
  if (entry.pokemonId !== pokemonId) return false
  return normalizeFormKey(entry.formKey) === normFormKey
}

function findRegionalDexMatches(
  pokemonId: number,
  normFormKey: string,
  version: GameVersionInfo,
  regionalDexes?: RegionalDexDataset | null,
): RegionalDexMatchItem[] {
  if (!regionalDexes?.dexes?.length) return []
  const dexMap = new Map<string, RegionalDexInfo>()
  for (const dex of regionalDexes.dexes) {
    dexMap.set(dex.id, dex)
  }

  const queryRegionalPrefix = normFormKey ? getRegionalPrefix(normFormKey) : null
  const matches: RegionalDexMatchItem[] = []

  for (const dexId of version.dexIds) {
    const dex = dexMap.get(dexId)
    if (!dex) continue

    const exact = dex.entries.find(
      (e) => e.pokemonId === pokemonId && normalizeFormKey(e.formKey) === normFormKey,
    )
    if (exact) {
      matches.push({
        dexId: dex.id,
        dexName: dex.name,
        region: dex.region,
        dexNumber: exact.dexNumber,
        formKey: exact.formKey,
      })
      continue
    }

    if (normFormKey) {
      // 同地区子形态共享同一图鉴格（如帕底亚火炽种/水澜种共享帕底亚 #223 斗战种格，伽勒尔达摩模式共享 #368）
      const sameRegionPrefix = queryRegionalPrefix
        ? dex.entries.find((e) => {
            if (e.pokemonId !== pokemonId) return false
            const entryForm = normalizeFormKey(e.formKey)
            return entryForm ? getRegionalPrefix(entryForm) === queryRegionalPrefix : false
          })
        : undefined
      if (sameRegionPrefix) {
        matches.push({
          dexId: dex.id,
          dexName: dex.name,
          region: dex.region,
          dexNumber: sameRegionPrefix.dexNumber,
          formKey: sameRegionPrefix.formKey,
        })
        continue
      }

      // 非地区战斗/外观形态（如 Mega / 超极巨 / 合体等）回退到该地区图鉴中的常规物种编号
      if (!queryRegionalPrefix) {
        const baseEntry = dex.entries.find(
          (e) => e.pokemonId === pokemonId && !normalizeFormKey(e.formKey),
        )
        if (baseEntry) {
          matches.push({
            dexId: dex.id,
            dexName: dex.name,
            region: dex.region,
            dexNumber: baseEntry.dexNumber,
          })
        }
      }
    }
  }

  return matches
}

function cleanDisplayText(raw: string | undefined): string {
  if (!raw) return ''
  return raw
    .replace(/\s*，\s*/g, '、')
    .replace(/\s*,\s*/g, '、')
    .replace(/\s+/g, ' ')
    .trim()
}

function rowLikelyMatchesForm(row: PokemonAvailabilityRow, normFormKey: string): boolean {
  const formText = (row.form ?? '').trim()
  if (!normFormKey) {
    if (!formText) return true
    // 默认形态下，仅把“常规/普通/一般/制限形态/受限模式”视作本形态常规行，过滤掉戴帽皮卡丘等特殊形态干扰
    return /^(常规|普通|一般|通常|默认|制限形态|受限模式|完全形态|完整模式|标准)/.test(formText)
  }

  if (!formText) return false
  const lower = formText.toLowerCase()
  if (lower.includes(normFormKey.toLowerCase())) return true
  if (normFormKey.startsWith('alola') && formText.includes('阿罗拉')) return true
  if (normFormKey.startsWith('galar') && formText.includes('伽勒尔')) return true
  if (normFormKey.startsWith('hisui') && formText.includes('洗翠')) return true
  if (normFormKey.startsWith('paldea') && formText.includes('帕底亚')) return true
  if (normFormKey.includes('blaze') && formText.includes('火炽')) return true
  if (normFormKey.includes('aqua') && formText.includes('水澜')) return true
  if (normFormKey.includes('combat') && formText.includes('斗战')) return true
  if (normFormKey.startsWith('mega') && formText.includes('超级')) return true
  if (normFormKey === 'gmax' && formText.includes('超极巨')) return true
  if (normFormKey === 'bloodmoon' && formText.includes('赫月')) return true
  return false
}

function extractLocationSummary(
  row: PokemonAvailabilityRow,
  version: GameVersionInfo,
  rowGen: number,
): string | null {
  const combined = `${row.location ?? ''} ${row.method ?? ''} ${row.note ?? ''}`.trim()
  if (!combined) return null
  if (UNAVAILABLE_OR_TRANSFER_RE.test(combined)) return null
  if (EVOLVE_OR_BREED_RE.test(combined)) return null
  if (EVENT_ONLY_RE.test(combined)) return null

  const loc = cleanDisplayText(row.location)
  const method = cleanDisplayText(row.method)
  const note = cleanDisplayText(row.note)

  // 兼容 52poke 展开行：location 为空、method 被填成版本名（如 "朱 紫"）、note 实际为地点/结晶
  const methodIsVersionEcho = Boolean(
    method && matchesAvailabilityVersion(method, version, rowGen),
  )

  if (loc) {
    if (method && !methodIsVersionEcho) {
      return `${loc}（${method}）`
    }
    if (note && !note.includes(loc)) {
      return `${loc}（${note}）`
    }
    return loc
  }

  if (methodIsVersionEcho && note) {
    return note
  }

  if (method && !methodIsVersionEcho) {
    return note ? `${method}（${note}）` : method
  }

  return null
}

function buildPreEvolutionHint(
  detail?: VersionAvailabilitySources['detail'],
): string | null {
  const nodes = detail?.evolution?.nodes
  if (!nodes || nodes.length <= 1) return null
  const selfNode = nodes.find((n) => n.targetId === detail.id)
  if (!selfNode) return null

  const earlierNames = nodes
    .filter((n) => n.stage < selfNode.stage && n.name)
    .map((n) => n.name)
  const laterNames = nodes
    .filter((n) => n.stage > selfNode.stage && n.name)
    .map((n) => n.name)

  if (earlierNames.length > 0) {
    const uniq = Array.from(new Set(earlierNames))
    return `捕捉进化链前置成员（${uniq.join(' / ')}）升级或满足条件进化获取`
  }

  const eggGroups = detail.profile?.eggGroups ?? detail.eggGroups ?? []
  const canBreed = eggGroups.length > 0 && !eggGroups.every((g) => g.includes('未发现'))
  if (laterNames.length > 0 && canBreed) {
    const uniq = Array.from(new Set(laterNames))
    return `捕捉进化链高阶成员（${uniq.join(' / ')}）进行孵蛋培育获取`
  }

  return null
}

function formatDexMatchSummary(dexMatches: RegionalDexMatchItem[]): string {
  return dexMatches
    .map((m) => `${m.dexName} #${String(m.dexNumber).padStart(3, '0')}`)
    .join('、')
}

export function evaluateVersionAvailability(
  pokemonId: number,
  formKey: string | null | undefined,
  versionId: string | null | undefined,
  sources: VersionAvailabilitySources = {},
): VersionAvailabilityResult | null {
  const version = getGameVersionById(versionId)
  if (!version) return null

  const normFormKey = normalizeFormKey(formKey)
  const dexMatches = findRegionalDexMatches(
    pokemonId,
    normFormKey,
    version,
    sources.regionalDexes,
  )

  // 收集本世代本版本匹配的分布行（供结果附带地点摘要与高亮表格行使用）
  const genGroup = sources.detail?.distributions?.availabilityByGen?.find(
    (g) => g.gen === version.gen,
  )
  const allMatchedRows: PokemonAvailabilityRow[] = []
  if (genGroup?.rows?.length) {
    for (const row of genGroup.rows) {
      if (matchesAvailabilityVersion(row.versions, version, genGroup.gen)) {
        allMatchedRows.push(row)
      }
    }
  }

  const formFilteredRows = allMatchedRows.filter((row) =>
    rowLikelyMatchesForm(row, normFormKey),
  )
  const effectiveRows =
    formFilteredRows.length > 0
      ? formFilteredRows
      : normFormKey
        ? allMatchedRows.filter((row) => !row.form)
        : allMatchedRows

  const locationSummaries: string[] = []
  const seenSummaries = new Set<string>()
  let hasEvolveOrBreedRow = false
  let evolveOrBreedRowNote = ''

  for (const row of effectiveRows) {
    const combined = `${row.location ?? ''} ${row.method ?? ''} ${row.note ?? ''}`.trim()
    if (EVOLVE_OR_BREED_RE.test(combined)) {
      hasEvolveOrBreedRow = true
      if (!evolveOrBreedRowNote && row.note) {
        evolveOrBreedRowNote = cleanDisplayText(row.note)
      }
    }
    const summary = extractLocationSummary(row, version, version.gen)
    if (summary && !seenSummaries.has(summary)) {
      seenSummaries.add(summary)
      locationSummaries.push(summary)
      if (locationSummaries.length >= 5) break
    }
  }

  // 1. 最高优先级：检查 version-exclusives.json（修复部分纯限定在 availabilityByGen 的漏行/错位）
  const pairIds = getGameVersionPairIds(version)
  if (pairIds.length > 0 && sources.versionExclusives?.pairs?.length) {
    const pairMap = new Map<string, VersionExclusivePair>()
    for (const p of sources.versionExclusives.pairs) {
      pairMap.set(p.id, p)
    }

    let ownHit: {
      pair: VersionExclusivePair
      entry: VersionExclusiveEntry
    } | null = null

    let counterpartHit: {
      pair: VersionExclusivePair
      versions: VersionOption[]
      note?: string
    } | null = null

    for (const pairId of pairIds) {
      const pair = pairMap.get(pairId)
      if (!pair) continue

      const ownEntries = pair.exclusivesByVersion[version.id] ?? []
      const matchedOwn = ownEntries.find((e) =>
        matchesExclusiveEntry(e, pokemonId, normFormKey),
      )
      if (matchedOwn) {
        ownHit = { pair, entry: matchedOwn }
        break
      }

      const otherVersions: VersionOption[] = []
      let note: string | undefined
      for (const verOpt of pair.versions) {
        if (verOpt.id === version.id) continue
        const entries = pair.exclusivesByVersion[verOpt.id] ?? []
        const found = entries.find((e) =>
          matchesExclusiveEntry(e, pokemonId, normFormKey),
        )
        if (found) {
          otherVersions.push(verOpt)
          if (!note && found.note) note = found.note
        }
      }
      if (otherVersions.length > 0 && !counterpartHit) {
        counterpartHit = { pair, versions: otherVersions, note }
      }
    }

    if (ownHit) {
      const noteText = ownHit.entry.note ? `（${ownHit.entry.note}）` : ''
      const dexText = dexMatches.length > 0 ? `已收录于${formatDexMatchSummary(dexMatches)}。` : ''
      const locText =
        locationSummaries.length > 0
          ? `参考分布：${locationSummaries.slice(0, 3).join('；')}。`
          : ''
      return {
        status: 'version-exclusive-own',
        version,
        dexMatches,
        exclusivePairId: ownHit.pair.id,
        exclusivePairTitle: ownHit.pair.title,
        exclusiveNote: ownHit.entry.note,
        locationSummaries,
        matchedAvailabilityRows: allMatchedRows,
        headline: `《${version.name}》本版独占可获取`,
        description: `属于${ownHit.pair.title}中《${version.shortName}》独占宝可梦${noteText}，无需跨版本交换。${dexText}${locText}`,
      }
    }

    if (counterpartHit) {
      const counterpartNames = counterpartHit.versions
        .map((v) => `《${v.name}》`)
        .join(' / ')
      const noteText = counterpartHit.note ? `（对方获取方式：${counterpartHit.note}）` : ''
      const dexText =
        dexMatches.length > 0
          ? `收录于${formatDexMatchSummary(dexMatches)}，补齐图鉴建议通过联机交换获取。`
          : '建议通过联机交换或 Pokémon HOME 跨版本获取。'
      return {
        status: 'version-exclusive-counterpart',
        version,
        dexMatches,
        exclusivePairId: counterpartHit.pair.id,
        exclusivePairTitle: counterpartHit.pair.title,
        exclusiveNote: counterpartHit.note,
        counterpartVersions: counterpartHit.versions,
        locationSummaries: [],
        matchedAvailabilityRows: allMatchedRows,
        headline: `对版限定 · 需与${counterpartNames}玩家交换`,
        description: `在《${version.name}》中无法直接捕获，为${counterpartNames}版本限定${noteText}。${dexText}`,
      }
    }
  }

  // 2. 本版有明确野生 / 定点 / 团体战 / 赠送等直接获取地点
  if (locationSummaries.length > 0) {
    const dexText = dexMatches.length > 0 ? `收录于${formatDexMatchSummary(dexMatches)}。` : ''
    return {
      status: 'wild',
      version,
      dexMatches,
      locationSummaries,
      matchedAvailabilityRows: allMatchedRows,
      headline: `《${version.name}》本版可直接获取`,
      description: `${dexText}主要分布与获取途径：${locationSummaries.slice(0, 3).join('；')}。`,
    }
  }

  // 3. 明确标注仅进化 / 孵蛋获取
  if (hasEvolveOrBreedRow) {
    const evoHint = buildPreEvolutionHint(sources.detail)
    const dexText = dexMatches.length > 0 ? `收录于${formatDexMatchSummary(dexMatches)}。` : ''
    const detailText = evolveOrBreedRowNote
      ? `${evolveOrBreedRowNote}。`
      : evoHint
        ? `请${evoHint}。`
        : '野外不直接出现，请捕捉进化链成员进化或孵蛋获取。'
    return {
      status: 'evolve-or-breed',
      version,
      dexMatches,
      locationSummaries: [],
      matchedAvailabilityRows: allMatchedRows,
      headline: '野外不直接出现 · 请进化或孵蛋获取',
      description: `${dexText}${detailText}`,
    }
  }

  // 4. 收录于当前版本官方地区图鉴（含本体或 DLC）
  if (dexMatches.length > 0) {
    const evoHint = buildPreEvolutionHint(sources.detail)
    const dexText = formatDexMatchSummary(dexMatches)
    return {
      status: 'in-dex',
      version,
      dexMatches,
      locationSummaries: [],
      matchedAvailabilityRows: allMatchedRows,
      headline: `收录于《${version.name}》地区图鉴`,
      description: `已收录于${dexText}。${
        evoHint ? `若野外未直接遇到，可${evoHint}，或` : '请'
      }查看下方历代分布表与进化链确认具体捕获区域。`,
    }
  }

  // 5. 未收录于当前版本地区图鉴，需通过 Pokémon HOME 传送或跨版本获取
  return {
    status: 'home-or-unavailable',
    version,
    dexMatches: [],
    locationSummaries: [],
    matchedAvailabilityRows: allMatchedRows,
    headline: `未收录于《${version.name}》地区图鉴`,
    description: `当前版本（${version.name}）地区图鉴未直接收录该形态，需通过 Pokémon HOME 传送、跨版本交换或限定活动获取。`,
  }
}

// ---------------------------------------------------------------------------
// 换宠清单纯文本生成
// ---------------------------------------------------------------------------

export interface TradeListOptions {
  /** 指定目标交换对方版本（多版本对照组如红/绿/蓝/皮卡丘、钻/珍/白金可用；省略时合并除我方外的其余版本） */
  counterpartVersionId?: string | null
  /** 可选形态收服键集合（形如 "128:paldea-aqua-breed"），与 caughtSet 配合精准判定特定形态 */
  formCaughtSet?: ReadonlySet<string>
}

function lookupPokemonItem(
  indexMap: ReadonlyMap<number, PokemonIndexItem> | Record<number, PokemonIndexItem>,
  pokemonId: number,
): PokemonIndexItem | undefined {
  if (indexMap instanceof Map) {
    return indexMap.get(pokemonId)
  }
  return (indexMap as Record<number, PokemonIndexItem>)[pokemonId]
}

function resolveExclusiveDisplayName(
  entry: VersionExclusiveEntry,
  item?: PokemonIndexItem,
): string {
  const padded = `#${String(entry.pokemonId).padStart(4, '0')}`
  if (!item) {
    return entry.formKey ? `${padded} (${entry.formKey})` : padded
  }
  const normForm = normalizeFormKey(entry.formKey)
  if (!normForm) {
    return `${padded} ${item.nameZh}`
  }
  const matchedForm = item.forms?.find((f) => f.key === normForm)
  if (matchedForm?.name) {
    const formLabel = matchedForm.name.includes(item.nameZh)
      ? matchedForm.name
      : `${item.nameZh}（${matchedForm.name}）`
    return `${padded} ${formLabel}`
  }
  return `${padded} ${item.nameZh}（${normForm}）`
}

function isExclusiveEntryCaught(
  entry: VersionExclusiveEntry,
  caughtSet: ReadonlySet<number>,
  formCaughtSet?: ReadonlySet<string>,
): boolean {
  const normForm = normalizeFormKey(entry.formKey)
  if (normForm && formCaughtSet && formCaughtSet.size > 0) {
    const formKey = `${entry.pokemonId}:${normForm}`
    if (formCaughtSet.has(formKey)) return true
  }
  return caughtSet.has(entry.pokemonId)
}

/**
 * 一键生成适合发贴吧 / 微信群 / QQ 群的清晰中文换宠清单。
 */
export function buildMissingTradeListText(
  pair: VersionExclusivePair,
  myVersionId: string,
  caughtSet: ReadonlySet<number>,
  indexMap: ReadonlyMap<number, PokemonIndexItem> | Record<number, PokemonIndexItem>,
  options: TradeListOptions = {},
): string {
  const myVersion =
    pair.versions.find((v) => v.id === myVersionId) ?? pair.versions[0]
  if (!myVersion) return ''

  const allOtherVersions = pair.versions.filter((v) => v.id !== myVersion.id)
  const targetCounterparts =
    options.counterpartVersionId &&
    allOtherVersions.some((v) => v.id === options.counterpartVersionId)
      ? allOtherVersions.filter((v) => v.id === options.counterpartVersionId)
      : allOtherVersions

  const counterpartTitle = targetCounterparts.map((v) => `《${v.name}》`).join(' / ')

  // 收集对方版本中我方无法直接获得、且尚未收服的限定宝可梦（去重）
  const ownEntries = pair.exclusivesByVersion[myVersion.id] ?? []
  const ownKeySet = new Set(
    ownEntries.map((e) => `${e.pokemonId}:${normalizeFormKey(e.formKey)}`),
  )

  const missingMap = new Map<
    string,
    { entry: VersionExclusiveEntry; sources: string[] }
  >()

  for (const ver of targetCounterparts) {
    const entries = pair.exclusivesByVersion[ver.id] ?? []
    for (const entry of entries) {
      const k = `${entry.pokemonId}:${normalizeFormKey(entry.formKey)}`
      // 多版本组（如红/蓝/绿宝石）中若本版同样可获得，不列为“我缺的对方限定”
      if (ownKeySet.has(k)) continue
      if (isExclusiveEntryCaught(entry, caughtSet, options.formCaughtSet)) continue
      const existing = missingMap.get(k)
      if (existing) {
        if (!existing.sources.includes(ver.name)) existing.sources.push(ver.name)
      } else {
        missingMap.set(k, { entry, sources: [ver.name] })
      }
    }
  }

  const missingList = Array.from(missingMap.values())

  // 收集我方本版独占中，已抓到（立即可换）与未抓到（可代抓）的交换筹码
  const targetKeySet = new Set<string>()
  for (const ver of targetCounterparts) {
    for (const entry of pair.exclusivesByVersion[ver.id] ?? []) {
      targetKeySet.add(`${entry.pokemonId}:${normalizeFormKey(entry.formKey)}`)
    }
  }

  const myReadyToOffer: VersionExclusiveEntry[] = []
  const myCatchableToOffer: VersionExclusiveEntry[] = []
  for (const entry of ownEntries) {
    const k = `${entry.pokemonId}:${normalizeFormKey(entry.formKey)}`
    // 若对方单一目标版本自己也有这只，则不算筹码
    if (targetCounterparts.length === 1 && targetKeySet.has(k)) continue
    if (isExclusiveEntryCaught(entry, caughtSet, options.formCaughtSet)) {
      myReadyToOffer.push(entry)
    } else {
      myCatchableToOffer.push(entry)
    }
  }

  const lines: string[] = [
    `【宝可梦换宠清单】${pair.title}`,
    `我的版本：《${myVersion.name}》 ｜ 目标交换：${counterpartTitle || '对方版本'}`,
    '',
  ]

  if (missingList.length === 0) {
    lines.push(`🎉 我缺的${counterpartTitle}限定：已全部集齐（0 只缺漏），无需交换！`)
  } else {
    lines.push(`🔍 我缺的${counterpartTitle}限定（共 ${missingList.length} 只）：`)
    for (const { entry, sources } of missingList) {
      const item = lookupPokemonItem(indexMap, entry.pokemonId)
      const label = resolveExclusiveDisplayName(entry, item)
      const verSuffix =
        targetCounterparts.length > 1 ? `（${sources.join('/')}）` : ''
      const noteSuffix = entry.note ? ` [${entry.note}]` : ''
      lines.push(`- ${label}${verSuffix}${noteSuffix}`)
    }
  }

  lines.push('')
  if (myReadyToOffer.length > 0) {
    lines.push(
      `🎁 我已收服、立即可提供的《${myVersion.name}》限定筹码（共 ${myReadyToOffer.length} 只）：`,
    )
    for (const entry of myReadyToOffer) {
      const item = lookupPokemonItem(indexMap, entry.pokemonId)
      const label = resolveExclusiveDisplayName(entry, item)
      const noteSuffix = entry.note ? ` [${entry.note}]` : ''
      lines.push(`- ${label}${noteSuffix}`)
    }
  } else {
    lines.push(`🎁 我已收服的《${myVersion.name}》限定筹码：暂无（可按需现抓）`)
  }

  if (myCatchableToOffer.length > 0) {
    lines.push('')
    lines.push(
      `📦 我本版《${myVersion.name}》还可代抓提供的限定（共 ${myCatchableToOffer.length} 只）：`,
    )
    const previewCount = 12
    for (const entry of myCatchableToOffer.slice(0, previewCount)) {
      const item = lookupPokemonItem(indexMap, entry.pokemonId)
      const label = resolveExclusiveDisplayName(entry, item)
      const noteSuffix = entry.note ? ` [${entry.note}]` : ''
      lines.push(`- ${label}${noteSuffix}`)
    }
    if (myCatchableToOffer.length > previewCount) {
      lines.push(`- ……其余 ${myCatchableToOffer.length - previewCount} 只也可按需代抓`)
    }
  }

  if (missingList.length > 0) {
    lines.push('')
    lines.push(`共需换入 ${missingList.length} 只，欢迎联机互换补全图鉴！`)
  }

  return lines.join('\n')
}
