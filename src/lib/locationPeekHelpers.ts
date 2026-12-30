import type {
  LocationItemEntry,
  LocationSourceContext,
  LocationWildEncounter,
} from '../types/location.ts'

export const PEEK_WILD_PREVIEW_LIMIT = 20
export const PEEK_ITEMS_PREVIEW_LIMIT = 24

export interface PrioritizedPeekEntry<T> {
  entry: T
  originalIndex: number
  isSourceMatch: boolean
  isExactVersionMatch: boolean
}

export interface PrioritizedPeekResult<T> {
  ordered: PrioritizedPeekEntry<T>[]
  matchedCount: number
  visible: PrioritizedPeekEntry<T>[]
  hiddenCount: number
}

const COMPACT_VERSION_SPLITS: Readonly<Record<string, readonly string[]>> = {
  XY: ['X', 'Y'],
  ORAS: ['OR', 'AS'],
  DP: ['D', 'P'],
  HGSS: ['HG', 'SS'],
  FRLG: ['FR', 'LG'],
  RSE: ['R', 'S', 'E'],
  BW: ['B', 'W'],
  BW2: ['B2', 'W2'],
  USUM: ['US', 'UM'],
  SWSH: ['SW', 'SH'],
  BDSP: ['BD', 'SP'],
  SV: ['S', 'V'],
  RGBY: ['R', 'G', 'B', 'Y'],
  GSC: ['G', 'S', 'C'],
}

/**
 * 归一化招式机编号（去掉前导零，如 TM003 / TM03 → TM3，TR00 → TR0）。
 */
export function normalizeTmCode(raw?: string): string {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) return ''
  const match = trimmed.match(/^(TM|TR|HM)\s*0*(\d+)$/i)
  if (!match) return trimmed.toUpperCase()
  return `${match[1].toUpperCase()}${Number(match[2])}`
}

/**
 * 从来源名称中解析招式机编号与招式中文名。
 * 支持「TM03 精神冲击」「招式学习器10（冰冻牙）」「招式学习器（头锤）」与纯招式名。
 */
export function parseTmSourceName(nameZh: string): { code?: string; moveName?: string } {
  const trimmed = (nameZh ?? '').trim()
  if (!trimmed) return {}

  const stdMatch = trimmed.match(/^(TM|TR|HM)\s*0*(\d+)(?:\s+(.+))?$/i)
  if (stdMatch) {
    const code = normalizeTmCode(`${stdMatch[1]}${stdMatch[2]}`)
    const moveName = stdMatch[3]?.trim() || undefined
    return { code, moveName }
  }

  const zhMatch = trimmed.match(
    /^(?:招式学习器|招式记录|秘传学习器)\s*0*(\d+)?(?:[（(]([^）)]+)[）)])?$/,
  )
  if (zhMatch) {
    const rawNum = zhMatch[1]
    let code: string | undefined
    if (rawNum) {
      const prefix = trimmed.startsWith('招式记录')
        ? 'TR'
        : trimmed.startsWith('秘传学习器')
          ? 'HM'
          : 'TM'
      code = normalizeTmCode(`${prefix}${rawNum}`)
    }
    const moveName = zhMatch[2]?.trim() || undefined
    return { code, moveName }
  }

  return { moveName: trimmed }
}

/**
 * 从地点道具条目中提取招式中文名（优先 moveNameZh，兜底解析 nameZh）。
 */
export function extractMoveNameFromLocationItem(entry: LocationItemEntry): string {
  const explicit = entry.moveNameZh?.trim()
  if (explicit) return explicit
  const parsed = parseTmSourceName(entry.nameZh)
  return parsed.moveName ?? ''
}

function isTmLikeLocationItem(entry: LocationItemEntry): boolean {
  return entry.bucket === 'tm' || Boolean(entry.tmCode) || Boolean(entry.tmId)
}

/**
 * 判断地点道具/招式机条目是否命中来源定位上下文。
 */
export function isLocationItemSourceMatch(
  entry: LocationItemEntry,
  sourceContext?: LocationSourceContext,
): boolean {
  if (!sourceContext) return false

  const srcId = String(sourceContext.id ?? '').trim()
  const srcName = (sourceContext.nameZh ?? '').trim()

  if (sourceContext.kind === 'item') {
    if (srcId !== '' && entry.itemId && srcId === entry.itemId) return true
    if (srcName !== '' && entry.nameZh.trim() === srcName) return true
    return false
  }

  if (sourceContext.kind === 'tm') {
    // 强匹配：tmId 精确一致
    if (srcId !== '' && entry.tmId && srcId === entry.tmId) return true

    // 兜底匹配：兼容无 tmId 的条目（如部分《朱/紫》北上乡与《传说 Z-A》）
    if (!isTmLikeLocationItem(entry)) return false

    const { code: srcCode, moveName: srcMove } = parseTmSourceName(srcName)
    const itemCode = normalizeTmCode(entry.tmCode)
    const itemMove = extractMoveNameFromLocationItem(entry)
    const genOk = !sourceContext.gen || entry.gen === sourceContext.gen

    if (genOk && srcMove && itemMove && srcMove === itemMove) {
      if (!srcCode || !itemCode || srcCode === itemCode) return true
    }
    if (genOk && !srcMove && srcCode && itemCode && srcCode === itemCode) {
      return true
    }
    return false
  }

  return false
}

/**
 * 判断地点野生遇敌条目是否命中来源宝可梦上下文。
 */
export function isLocationWildSourceMatch(
  entry: LocationWildEncounter,
  sourceContext?: LocationSourceContext,
): boolean {
  if (!sourceContext || sourceContext.kind !== 'pokemon') return false
  const numericId = Number(sourceContext.id)
  if (!Number.isNaN(numericId) && String(sourceContext.id).trim() !== '') {
    return numericId === entry.pokemonId
  }
  const srcName = (sourceContext.nameZh ?? '').trim()
  return srcName !== '' && srcName === entry.nameZh.trim()
}

function tokenizeVersions(raw: string): Set<string> {
  const tokens = new Set<string>()
  const parts = raw
    .split(/[/、·,，;；\s]+/)
    .map((p) => p.trim().toUpperCase())
    .filter(Boolean)

  for (const part of parts) {
    tokens.add(part)
    const split = COMPACT_VERSION_SPLITS[part]
    if (split) {
      for (const s of split) tokens.add(s)
    }
  }
  return tokens
}

function scoreSourceVersionAffinity(
  entryGen: number,
  entryVersions: string | undefined,
  sourceContext?: LocationSourceContext,
): number {
  if (!sourceContext) return 0
  let score = 0

  if (sourceContext.gen && entryGen === sourceContext.gen) {
    score += 2
  }

  const srcVerRaw = (sourceContext.versions ?? '').trim()
  const entryVerRaw = (entryVersions ?? '').trim()
  if (srcVerRaw && entryVerRaw) {
    const compactSrc = srcVerRaw.replace(/\s+/g, '').toUpperCase()
    const compactEntry = entryVerRaw.replace(/\s+/g, '').toUpperCase()
    if (compactSrc === compactEntry) {
      score += 2
    } else {
      const srcTokens = tokenizeVersions(srcVerRaw)
      const entryTokens = tokenizeVersions(entryVerRaw)
      for (const token of srcTokens) {
        if (entryTokens.has(token)) {
          score += 1
          break
        }
      }
    }
  }

  return score
}

function buildPrioritizedResult<T>(
  list: readonly T[],
  shouldPrioritize: boolean,
  matcher: (entry: T) => boolean,
  affinityScorer: (entry: T) => number,
  expanded: boolean,
  previewLimit: number,
): PrioritizedPeekResult<T> {
  if (!shouldPrioritize) {
    const ordered: PrioritizedPeekEntry<T>[] = list.map((entry, originalIndex) => ({
      entry,
      originalIndex,
      isSourceMatch: false,
      isExactVersionMatch: false,
    }))
    const visible = expanded ? ordered : ordered.slice(0, previewLimit)
    return {
      ordered,
      matchedCount: 0,
      visible,
      hiddenCount: Math.max(0, ordered.length - visible.length),
    }
  }

  const matched: Array<PrioritizedPeekEntry<T> & { affinity: number }> = []
  const rest: PrioritizedPeekEntry<T>[] = []

  list.forEach((entry, originalIndex) => {
    if (matcher(entry)) {
      const affinity = affinityScorer(entry)
      matched.push({
        entry,
        originalIndex,
        isSourceMatch: true,
        isExactVersionMatch: affinity >= 2,
        affinity,
      })
    } else {
      rest.push({
        entry,
        originalIndex,
        isSourceMatch: false,
        isExactVersionMatch: false,
      })
    }
  })

  matched.sort((a, b) => {
    if (b.affinity !== a.affinity) return b.affinity - a.affinity
    return a.originalIndex - b.originalIndex
  })

  const ordered: PrioritizedPeekEntry<T>[] = [
    ...matched.map(({ affinity: _affinity, ...item }) => item),
    ...rest,
  ]
  const matchedCount = matched.length
  const effectiveLimit = expanded ? ordered.length : Math.max(previewLimit, matchedCount)
  const visible = ordered.slice(0, effectiveLimit)

  return {
    ordered,
    matchedCount,
    visible,
    hiddenCount: Math.max(0, ordered.length - visible.length),
  }
}

/**
 * 地点速览抽屉「道具与招式机」列表优先级排序与预览切片。
 * 来源命中项始终置顶、内部按世代与版本亲和度降序，且永不被预览上限截断。
 */
export function prioritizeLocationItems(
  items: readonly LocationItemEntry[],
  sourceContext: LocationSourceContext | undefined,
  expanded: boolean,
  previewLimit = PEEK_ITEMS_PREVIEW_LIMIT,
): PrioritizedPeekResult<LocationItemEntry> {
  const active = sourceContext?.kind === 'item' || sourceContext?.kind === 'tm'
  return buildPrioritizedResult(
    items,
    active,
    (entry) => isLocationItemSourceMatch(entry, sourceContext),
    (entry) => scoreSourceVersionAffinity(entry.gen, entry.versions, sourceContext),
    expanded,
    previewLimit,
  )
}

/**
 * 地点速览抽屉「野生宝可梦」列表优先级排序与预览切片。
 * 来源命中项始终置顶、内部按世代与版本亲和度降序，且永不被预览上限截断。
 */
export function prioritizeLocationWild(
  encounters: readonly LocationWildEncounter[],
  sourceContext: LocationSourceContext | undefined,
  expanded: boolean,
  previewLimit = PEEK_WILD_PREVIEW_LIMIT,
): PrioritizedPeekResult<LocationWildEncounter> {
  const active = sourceContext?.kind === 'pokemon'
  return buildPrioritizedResult(
    encounters,
    active,
    (entry) => isLocationWildSourceMatch(entry, sourceContext),
    (entry) => scoreSourceVersionAffinity(entry.gen, entry.versions, sourceContext),
    expanded,
    previewLimit,
  )
}

/**
 * 构造从地点速览抽屉跳转至全屏地区地图页的 URL，透传版本、当前标签与源宝可梦高亮参数。
 */
export function buildFullMapUrl(
  targetId: string,
  options: {
    versionId?: string
    activeTab: 'wild' | 'items' | 'connections'
    sourceContext?: LocationSourceContext
    isAtSourceLocation: boolean
  },
): string {
  const params = new URLSearchParams()
  if (options.versionId) {
    params.set('ver', options.versionId)
  }
  if (options.activeTab === 'items') {
    params.set('tab', 'items')
  }
  if (options.isAtSourceLocation && options.sourceContext?.kind === 'pokemon') {
    const pid = Number(options.sourceContext.id)
    if (Number.isInteger(pid) && pid > 0) {
      params.set('pokemon', String(pid))
    }
  }
  const qs = params.toString()
  return `/maps/${encodeURIComponent(targetId)}${qs ? `?${qs}` : ''}`
}
