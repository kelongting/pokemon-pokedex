import type { GameVersionInfo } from '../data/gameVersions.ts'
import type { MoveEntry, PokemonFormProfile, PokemonGenMoves } from '../types/pokemon.ts'

export type MoveRowSource = 'levelUp' | 'preEvo' | 'tm' | 'egg' | 'tutor'
export type MoveMethodKey = 'levelUp' | 'tm' | 'egg' | 'tutor' | 'all'
export type MoveSortKey = 'level' | 'type' | 'category' | 'power' | 'accuracy'
export type MoveTmKind = 'TM' | 'TR' | 'HM'

export interface MoveGameMeta {
  key: string
  label: string
  shortLabel: string
  tmGameGroup?: string
  isLegendsArceus?: boolean
  isLegendsZA?: boolean
  badgeClass: string
}

export interface MoveTmRef {
  game: string
  label: string
  code: string
  tmGameGroup: string | null
}

export interface MoveDisplayRow {
  key: string
  source: MoveRowSource
  move: MoveEntry
  games: string[]
  cleanExtra: string
  cooldown: string | null
  tmRefs: MoveTmRef[]
  mergedCount: number
}

export interface MoveFilterOptions {
  typeFilter?: string
  categoryFilter?: string
  keyword?: string
  activeFormKey?: string
  formOnly?: boolean
  sortKey?: MoveSortKey
  sortAsc?: boolean
}

export interface MoveTableResult {
  rows: MoveDisplayRow[]
  mergedDuplicateCount: number
  countsByMethod: Record<MoveMethodKey, number>
  totalInScope: number
}

export interface AvailableMoveGame {
  key: string
  meta: MoveGameMeta
  count: number
}

export interface MoveVersionTarget {
  gen: number
  game: string | null
}

export interface ResolvedMoveGame {
  game: string
  fallbackNotice: string | null
}

export interface ResolvedInitialMoveTarget {
  gen: number
  game: string
  fallbackNotice: string | null
}

export const MOVE_SOURCE_LABELS: Readonly<Record<MoveRowSource, string>> = {
  levelUp: '升级',
  preEvo: '进化前',
  tm: '学习器',
  egg: '蛋招式',
  tutor: '传授',
}

/** 同世代多个游玩版本的规范展示顺位（主线本传在前，重制/传说在后） */
export const MOVE_GAME_ORDER_BY_GEN: Record<number, readonly string[]> = {
  9: ['朱/紫', '传说Z-A'],
  8: ['剑/盾', '晶灿钻石/明亮珍珠', '传说阿尔宙斯'],
  7: ['日月/究极日月', "Let's Go"],
}

const MOVE_GAME_META_MAP: Readonly<Record<string, MoveGameMeta>> = {
  '朱/紫': {
    key: '朱/紫',
    label: '朱/紫',
    shortLabel: '朱/紫',
    tmGameGroup: '朱/紫',
    badgeClass:
      'border-violet-300/85 bg-violet-50/90 text-violet-900 dark:border-violet-500/40 dark:bg-violet-950/55 dark:text-violet-200',
  },
  '传说Z-A': {
    key: '传说Z-A',
    label: '传说 Z-A',
    shortLabel: '传说 Z-A',
    tmGameGroup: '传说 Z-A',
    isLegendsZA: true,
    badgeClass:
      'border-emerald-300/85 bg-emerald-50/90 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-950/55 dark:text-emerald-200',
  },
  '剑/盾': {
    key: '剑/盾',
    label: '剑/盾',
    shortLabel: '剑/盾',
    tmGameGroup: '剑/盾',
    badgeClass:
      'border-sky-300/85 bg-sky-50/90 text-sky-900 dark:border-sky-500/40 dark:bg-sky-950/55 dark:text-sky-200',
  },
  '晶灿钻石/明亮珍珠': {
    key: '晶灿钻石/明亮珍珠',
    label: '晶灿钻石/明亮珍珠',
    shortLabel: '珍钻复刻',
    tmGameGroup: '晶灿钻石/明亮珍珠',
    badgeClass:
      'border-indigo-300/85 bg-indigo-50/90 text-indigo-900 dark:border-indigo-500/40 dark:bg-indigo-950/55 dark:text-indigo-200',
  },
  '传说阿尔宙斯': {
    key: '传说阿尔宙斯',
    label: '传说 阿尔宙斯',
    shortLabel: '阿尔宙斯',
    isLegendsArceus: true,
    badgeClass:
      'border-teal-300/85 bg-teal-50/90 text-teal-900 dark:border-teal-500/40 dark:bg-teal-950/55 dark:text-teal-200',
  },
  '日月/究极日月': {
    key: '日月/究极日月',
    label: '日月/究极日月',
    shortLabel: '日月/究极',
    tmGameGroup: '太阳/月亮/究极日月',
    badgeClass:
      'border-orange-300/85 bg-orange-50/90 text-orange-900 dark:border-orange-500/40 dark:bg-orange-950/55 dark:text-orange-200',
  },
  "Let's Go": {
    key: "Let's Go",
    label: "Let's Go",
    shortLabel: "Let's Go",
    tmGameGroup: "Let's Go! 皮卡丘/伊布",
    badgeClass:
      'border-amber-300/85 bg-amber-50/90 text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/55 dark:text-amber-200',
  },
}

const FALLBACK_BADGE_CLASS =
  'border-stone-300/85 bg-stone-100 text-stone-700 dark:border-slate-600 dark:bg-slate-800/80 dark:text-slate-200'

/** 与 src/lib/typeColors.ts 的 ALL_TYPES 顺序保持一致（零 @/ 别名依赖以支持 Node 直跑测试） */
const TYPE_SORT_ORDER = new Map<string, number>([
  ['一般', 0],
  ['火', 1],
  ['水', 2],
  ['电', 3],
  ['草', 4],
  ['冰', 5],
  ['格斗', 6],
  ['毒', 7],
  ['地面', 8],
  ['飞行', 9],
  ['超能力', 10],
  ['虫', 11],
  ['岩石', 12],
  ['幽灵', 13],
  ['龙', 14],
  ['恶', 15],
  ['钢', 16],
  ['妖精', 17],
])

const GLOBAL_VERSION_ID_TO_MOVE_GAME: Readonly<Record<string, string>> = {
  scarlet: '朱/紫',
  violet: '朱/紫',
  'legends-za': '传说Z-A',
  sword: '剑/盾',
  shield: '剑/盾',
  'brilliant-diamond': '晶灿钻石/明亮珍珠',
  'shining-pearl': '晶灿钻石/明亮珍珠',
  'legends-arceus': '传说阿尔宙斯',
  sun: '日月/究极日月',
  moon: '日月/究极日月',
  'ultra-sun': '日月/究极日月',
  'ultra-moon': '日月/究极日月',
  'lets-go-pikachu': "Let's Go",
  'lets-go-eevee': "Let's Go",
}

const TM_KIND_RANK: Readonly<Record<MoveTmKind, number>> = {
  TM: 0,
  TR: 1,
  HM: 2,
}

const ALL_METHOD_SECTION_ORDER: Readonly<Record<MoveRowSource, number>> = {
  levelUp: 0,
  preEvo: 1,
  tm: 2,
  egg: 3,
  tutor: 4,
}

const TM_PATTERNS: ReadonlyArray<{ regex: RegExp; kind: MoveTmKind }> = [
  { regex: /招式学习器\s*0*(\d+)/, kind: 'TM' },
  { regex: /招式(?:记录|纪录)\s*0*(\d+)/, kind: 'TR' },
  { regex: /秘传学习器\s*0*(\d+)/, kind: 'HM' },
  { regex: /\bTM\s*0*(\d+)/i, kind: 'TM' },
  { regex: /\bTR\s*0*(\d+)/i, kind: 'TR' },
  { regex: /\bHM\s*0*(\d+)/i, kind: 'HM' },
]

const TM_STRIP_REGEX = /(?:招式学习器|招式(?:记录|纪录)|秘传学习器)\s*\d+|\b(?:TM|TR|HM)\s*\d+/gi
const COOLDOWN_EXTRACT_REGEX = /发动\s*(\d+(?:\.\d+)?)\s*s/i
const COOLDOWN_ONLY_REGEX = /^(\d+(?:\.\d+)?)\s*s$/i
const DASH_ONLY_REGEX = /^[—\-–]$/

/** 获取游戏分组的显示标签、缩写、招式机目录分组与徽标样式（未知 key 安全兜底） */
export function getMoveGameMeta(gameKey: string): MoveGameMeta {
  const trimmed = (gameKey ?? '').trim()
  if (!trimmed) {
    return {
      key: '',
      label: '',
      shortLabel: '',
      badgeClass: FALLBACK_BADGE_CLASS,
    }
  }
  return (
    MOVE_GAME_META_MAP[trimmed] ?? {
      key: trimmed,
      label: trimmed,
      shortLabel: trimmed,
      badgeClass: FALLBACK_BADGE_CLASS,
    }
  )
}

/** 获取指定世代与游戏分组在 tm-catalog.json 中对应的精准 gameGroup（Gen 1–6 或阿尔宙斯返回 null） */
export function getTmCatalogGroupForMove(gen: number, gameKey?: string | null): string | null {
  if (gen < 7 || gen > 9 || !gameKey) return null
  const meta = MOVE_GAME_META_MAP[gameKey.trim()]
  return meta?.tmGameGroup ?? null
}

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function stripLeadingGamePrefix(
  rawExtra: string,
  candidates: readonly string[],
): { matchedGame: string | null; rest: string } {
  const trimmed = rawExtra.trim()
  if (!trimmed || candidates.length === 0) {
    return { matchedGame: null, rest: trimmed }
  }

  const ordered = [...candidates].sort((a, b) => b.length - a.length)
  for (const label of ordered) {
    const regex = new RegExp(`^${escapeRegExp(label)}(?:\\s*[·•・|｜/／\\-–—:：]\\s*|\\s+|$)`)
    const match = trimmed.match(regex)
    if (match) {
      return {
        matchedGame: label,
        rest: trimmed.slice(match[0].length).trim(),
      }
    }
  }

  return { matchedGame: null, rest: trimmed }
}

/** 清理剥离片段后残留的首尾及重复分隔符 */
function cleanupExtraSeparators(raw: string): string {
  return raw
    .replace(/\s*[·•・|｜;；,，]\s*(?=[·•・|｜;；,，]|$)/g, '')
    .replace(/^(?:\s*[·•・|｜/／;；,，]\s*)+/, '')
    .replace(/(?:\s*[·•・|｜/／;；,，]\s*)+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/**
 * 提取招式所属游戏分组 key。
 * 优先读取结构化 move.game；缺失时仅对 Gen 7–9 向后兼容剥离 move.extra 开头已知游戏标签。
 */
export function extractMoveGame(move: MoveEntry, gen: number): string {
  const explicitGame = move.game?.trim()
  if (explicitGame) return explicitGame

  const knownGames = MOVE_GAME_ORDER_BY_GEN[gen]
  if (!knownGames || !move.extra) return ''

  return stripLeadingGamePrefix(move.extra, knownGames).matchedGame ?? ''
}

/** 提取去掉开头重复游戏名后的纯增量备注 */
export function extractCleanExtra(move: MoveEntry, gen: number): string {
  const rawExtra = move.extra?.trim() ?? ''
  if (!rawExtra) return ''

  const knownGames = MOVE_GAME_ORDER_BY_GEN[gen]
  if (!knownGames) return rawExtra

  const candidates = move.game?.trim()
    ? [move.game.trim(), ...knownGames]
    : knownGames
  const { rest } = stripLeadingGamePrefix(rawExtra, candidates)
  return cleanupExtraSeparators(rest)
}

/** 解析冷却时间数值（如 '发动6s' 或 '6s' → 6）；无则返回 null */
export function parseCooldownNumber(raw: string | undefined): number | null {
  if (!raw) return null
  const text = raw.normalize('NFKC').trim()
  if (!text) return null

  const labeled = text.match(COOLDOWN_EXTRACT_REGEX)
  if (labeled) {
    const num = Number.parseFloat(labeled[1])
    return Number.isFinite(num) ? num : null
  }
  const bare = text.match(COOLDOWN_ONLY_REGEX)
  if (bare) {
    const num = Number.parseFloat(bare[1])
    return Number.isFinite(num) ? num : null
  }
  return null
}

/** 从备注中提取《传说 Z-A》招式冷却秒数（如 '发动6s' → '6s'），并返回剥离该片段后的剩余备注 */
export function extractCooldownSeconds(
  extra: string | undefined,
): { cooldown: string | null; remainingExtra: string } {
  const raw = extra?.trim() ?? ''
  if (!raw) return { cooldown: null, remainingExtra: '' }

  const match = raw.match(COOLDOWN_EXTRACT_REGEX)
  if (!match) return { cooldown: null, remainingExtra: raw }

  const remainingRaw = `${raw.slice(0, match.index ?? 0)} ${raw.slice((match.index ?? 0) + match[0].length)}`
  return {
    cooldown: `${match[1]}s`,
    remainingExtra: cleanupExtraSeparators(remainingRaw),
  }
}

/**
 * 格式化升级等级展示文本与语义类型。
 * 兼容清洗非阿尔宙斯/非 Z-A 游戏下旧版残留的 'X / —' 与 '— / X' 占位尾缀，
 * 并保留阿尔宙斯/Z-A 的双值语义（如 '1 / 9'、'— / 10' → '初始 / 10'）。
 */
export function formatDisplayLevel(
  rawLevel: string | undefined,
  gameKey: string | undefined,
): { display: string; kind: 'evo' | 'initial' | 'level' | 'dual' | 'other' } {
  let raw = (rawLevel ?? '').replace(/\s+/g, ' ').trim()
  const isDualGame = gameKey === '传说阿尔宙斯' || gameKey === '传说Z-A'

  if (!isDualGame && raw.includes('/')) {
    const parts = raw.split('/').map((part) => part.trim())
    if (parts.length === 2) {
      const [left, right] = parts
      const leftDash = !left || DASH_ONLY_REGEX.test(left)
      const rightDash = !right || DASH_ONLY_REGEX.test(right)
      if (leftDash && rightDash) {
        raw = '—'
      } else if (rightDash) {
        raw = left
      } else if (leftDash) {
        raw = right
      }
    }
  }

  if (!raw || DASH_ONLY_REGEX.test(raw) || raw === '初始') {
    return { display: '初始', kind: 'initial' }
  }
  if (raw === '进化') {
    return { display: '进化', kind: 'evo' }
  }
  if (/^\d+$/.test(raw)) {
    return { display: `Lv.${raw}`, kind: 'level' }
  }

  if (isDualGame && raw.includes('/')) {
    const parts = raw.split('/').map((part) => part.trim())
    if (parts.length === 2 && (parts[0] || parts[1])) {
      const left = !parts[0] || DASH_ONLY_REGEX.test(parts[0]) ? '初始' : parts[0]
      const right = !parts[1] || DASH_ONLY_REGEX.test(parts[1]) ? '—' : parts[1]
      return { display: `${left} / ${right}`, kind: 'dual' }
    }
  }

  return { display: raw, kind: 'other' }
}

/** 将全局游玩版本（39 款正作）映射到招式表目标世代与游戏分组 */
export function mapGlobalVersionToMoveTarget(
  version: GameVersionInfo | null | undefined,
): MoveVersionTarget | null {
  if (!version) return null
  const mappedGame = GLOBAL_VERSION_ID_TO_MOVE_GAME[version.id]
  if (mappedGame) {
    return { gen: version.gen, game: mappedGame }
  }
  if (version.gen >= 1 && version.gen <= 6) {
    return { gen: version.gen, game: null }
  }
  return { gen: version.gen, game: null }
}

function getAllEntriesFromBucket(bucket: PokemonGenMoves | undefined): MoveEntry[] {
  if (!bucket) return []
  return [
    ...(bucket.levelUp ?? []),
    ...(bucket.preEvo ?? []),
    ...(bucket.tm ?? []),
    ...(bucket.egg ?? []),
    ...(bucket.tutor ?? []),
  ]
}

function hasAnyMovesInBucket(bucket: PokemonGenMoves | undefined): boolean {
  if (!bucket) return false
  return (
    (bucket.levelUp?.length ?? 0) +
      (bucket.preEvo?.length ?? 0) +
      (bucket.tm?.length ?? 0) +
      (bucket.egg?.length ?? 0) +
      (bucket.tutor?.length ?? 0) >
    0
  )
}

/** 按世代规范顺位返回该世代实际存在且条数 > 0 的游戏分组（Gen 1–6 或无游戏标签时返回 []） */
export function getAvailableGamesInGen(
  bucket: PokemonGenMoves | undefined,
  gen: number,
): AvailableMoveGame[] {
  const orderedKeys = MOVE_GAME_ORDER_BY_GEN[gen]
  if (!bucket || !orderedKeys) return []

  const counts = new Map<string, number>()
  for (const move of getAllEntriesFromBucket(bucket)) {
    const gameKey = extractMoveGame(move, gen)
    if (!gameKey) continue
    counts.set(gameKey, (counts.get(gameKey) ?? 0) + 1)
  }

  const result: AvailableMoveGame[] = []
  for (const key of orderedKeys) {
    const count = counts.get(key) ?? 0
    if (count > 0) {
      result.push({
        key,
        meta: getMoveGameMeta(key),
        count,
      })
    }
  }
  return result
}

/** 根据当前世代可用游戏与全局游玩版本解析默认选中的游戏分组与温和回退提示 */
export function resolveDefaultGameForGen(
  bucket: PokemonGenMoves | undefined,
  gen: number,
  globalVersion: GameVersionInfo | null | undefined,
): ResolvedMoveGame {
  const available = getAvailableGamesInGen(bucket, gen)
  if (available.length === 0) {
    return { game: 'all', fallbackNotice: null }
  }
  if (available.length === 1) {
    return { game: available[0].key, fallbackNotice: null }
  }

  const target = mapGlobalVersionToMoveTarget(globalVersion)
  if (globalVersion && target && target.gen === gen && target.game) {
    if (available.some((item) => item.key === target.game)) {
      return { game: target.game, fallbackNotice: null }
    }
    const fallbackGame = available[0]
    return {
      game: fallbackGame.key,
      fallbackNotice: `当前游玩版本《${globalVersion.name}》未收录此宝可梦第 ${gen} 世代招式，已自动显示「${fallbackGame.meta.label}」`,
    }
  }

  return { game: available[0].key, fallbackNotice: null }
}

/** 解析进入招式页签时默认定位的世代、游戏分组以及必要的回退提示 */
export function resolveInitialGenAndGame(
  movesByGen: Record<string, PokemonGenMoves> | undefined,
  fallbackGen: number,
  globalVersion: GameVersionInfo | null | undefined,
): ResolvedInitialMoveTarget {
  const availableGens: number[] = []
  for (let gen = 1; gen <= 9; gen += 1) {
    if (hasAnyMovesInBucket(movesByGen?.[String(gen)])) {
      availableGens.push(gen)
    }
  }

  const latestGen = availableGens.length > 0 ? availableGens[availableGens.length - 1] : fallbackGen || 9

  if (!globalVersion) {
    const resolved = resolveDefaultGameForGen(movesByGen?.[String(latestGen)], latestGen, null)
    return {
      gen: latestGen,
      game: resolved.game,
      fallbackNotice: null,
    }
  }

  const target = mapGlobalVersionToMoveTarget(globalVersion)
  if (target && hasAnyMovesInBucket(movesByGen?.[String(target.gen)])) {
    const resolved = resolveDefaultGameForGen(
      movesByGen?.[String(target.gen)],
      target.gen,
      globalVersion,
    )
    return {
      gen: target.gen,
      game: resolved.game,
      fallbackNotice: resolved.fallbackNotice,
    }
  }

  const resolvedFallback = resolveDefaultGameForGen(movesByGen?.[String(latestGen)], latestGen, null)
  const gameLabel =
    resolvedFallback.game !== 'all' ? getMoveGameMeta(resolvedFallback.game).label : ''
  return {
    gen: latestGen,
    game: resolvedFallback.game,
    fallbackNotice: `当前游玩版本《${globalVersion.name}》未收录此宝可梦，已自动定位至最近登场的第 ${latestGen} 世代${gameLabel ? `（${gameLabel}）` : ''}`,
  }
}

/**
 * 解析招式备注中的 TM / TR / HM 编号（零依赖版本，与 itemsLoader.ts 的 parseTmCodeFromExtra 规则对齐）。
 */
function parseTmInfo(
  extra: string | undefined,
  gen: number,
): { kind: MoveTmKind; code: string; number: number; label: string } | null {
  if (!extra) return null
  const text = extra.normalize('NFKC')
  for (const { regex, kind } of TM_PATTERNS) {
    const match = text.match(regex)
    if (!match) continue
    const num = Number.parseInt(match[1], 10)
    if (!Number.isFinite(num) || num < 0) continue
    const digitPart = match[0].replace(/\D+/g, '')
    const padWidth = kind === 'TM' && (gen === 9 || digitPart.length >= 3) ? 3 : 2
    const code = `${kind}${String(num).padStart(padWidth, '0')}`
    return {
      kind,
      code,
      number: num,
      label: match[0].trim(),
    }
  }
  return null
}

function extractNonTmExtra(cleanExtra: string): string {
  if (!cleanExtra) return ''
  return cleanupExtraSeparators(cleanExtra.normalize('NFKC').replace(TM_STRIP_REGEX, ' '))
}

function buildGameOrderMap(gen: number): Map<string, number> {
  const order = MOVE_GAME_ORDER_BY_GEN[gen] ?? []
  const map = new Map<string, number>()
  order.forEach((key, idx) => map.set(key, idx))
  return map
}

function sortGamesByGenOrder(games: string[], orderMap: Map<string, number>): string[] {
  return [...games].sort((a, b) => {
    const rankA = orderMap.get(a) ?? 99
    const rankB = orderMap.get(b) ?? 99
    if (rankA !== rankB) return rankA - rankB
    return a.localeCompare(b, 'zh-Hans-CN')
  })
}

function sortTmRefsByGenOrder(refs: MoveTmRef[], orderMap: Map<string, number>): MoveTmRef[] {
  return [...refs].sort((a, b) => {
    const rankA = orderMap.get(a.game) ?? 99
    const rankB = orderMap.get(b.game) ?? 99
    if (rankA !== rankB) return rankA - rankB
    const parsedA = parseTmInfo(a.code, 9)
    const parsedB = parseTmInfo(b.code, 9)
    if (parsedA && parsedB) {
      const kindDiff = TM_KIND_RANK[parsedA.kind] - TM_KIND_RANK[parsedB.kind]
      if (kindDiff !== 0) return kindDiff
      if (parsedA.number !== parsedB.number) return parsedA.number - parsedB.number
    }
    return a.code.localeCompare(b.code)
  })
}

interface PreparedSourceEntry {
  source: MoveRowSource
  move: MoveEntry
  game: string
  remainingExtra: string
  nonTmExtra: string
  cooldown: string | null
  tmRef: MoveTmRef | null
  normalizedLevel: string
  dedupKey: string
}

function prepareSourceEntries(
  moves: readonly MoveEntry[] | undefined,
  source: MoveRowSource,
  gen: number,
  selectedGame: string,
  hasMultiGames: boolean,
): PreparedSourceEntry[] {
  if (!moves || moves.length === 0) return []
  const filterByGame = hasMultiGames && selectedGame !== 'all'
  const prepared: PreparedSourceEntry[] = []

  for (const move of moves) {
    const game = extractMoveGame(move, gen)
    if (filterByGame && game !== selectedGame) continue

    const rawCleanExtra = extractCleanExtra(move, gen)
    const { cooldown, remainingExtra } = extractCooldownSeconds(rawCleanExtra)
    const tmInfo =
      source === 'tm'
        ? parseTmInfo(remainingExtra, gen) ?? parseTmInfo(move.level, gen)
        : null
    const tmRef: MoveTmRef | null = tmInfo
      ? {
          game,
          label: tmInfo.label,
          code: tmInfo.code,
          tmGameGroup: getTmCatalogGroupForMove(gen, game),
        }
      : null
    const nonTmExtra = source === 'tm' ? extractNonTmExtra(remainingExtra) : remainingExtra
    const normalizedLevel =
      source === 'levelUp' || source === 'preEvo'
        ? formatDisplayLevel(move.level, game).display
        : ''
    const identity = move.moveId !== undefined && Number.isFinite(move.moveId)
      ? `id:${move.moveId}`
      : `name:${move.name}`

    const keyParts =
      source === 'tm'
        ? [
            source,
            identity,
            move.formKey ?? '',
            move.type ?? '',
            move.category ?? '',
            move.power ?? '',
            move.accuracy ?? '',
            move.pp ?? '',
            nonTmExtra,
            cooldown ?? '',
          ]
        : [
            source,
            identity,
            move.formKey ?? '',
            normalizedLevel,
            move.type ?? '',
            move.category ?? '',
            move.power ?? '',
            move.accuracy ?? '',
            move.pp ?? '',
            remainingExtra,
            cooldown ?? '',
          ]

    prepared.push({
      source,
      move,
      game,
      remainingExtra,
      nonTmExtra,
      cooldown,
      tmRef,
      normalizedLevel,
      dedupKey: keyParts.join('\u0001'),
    })
  }

  return prepared
}

function buildDisplayRowsForBucket(
  prepared: readonly PreparedSourceEntry[],
  shouldMerge: boolean,
  orderMap: Map<string, number>,
): { rows: MoveDisplayRow[]; mergedDuplicateCount: number } {
  if (prepared.length === 0) {
    return { rows: [], mergedDuplicateCount: 0 }
  }

  if (!shouldMerge) {
    const rows = prepared.map((item, idx): MoveDisplayRow => ({
      key: `${item.source}:${item.dedupKey}:${idx}`,
      source: item.source,
      move: item.move,
      games: item.game ? [item.game] : [],
      cleanExtra: item.source === 'tm' && item.tmRef ? item.nonTmExtra : item.remainingExtra,
      cooldown: item.cooldown,
      tmRefs: item.tmRef ? [item.tmRef] : [],
      mergedCount: 1,
    }))
    return { rows, mergedDuplicateCount: 0 }
  }

  const grouped = new Map<
    string,
    {
      first: PreparedSourceEntry
      gamesSet: Set<string>
      tmRefsByKey: Map<string, MoveTmRef>
      mergedCount: number
    }
  >()

  for (const item of prepared) {
    const existing = grouped.get(item.dedupKey)
    if (!existing) {
      const gamesSet = new Set<string>()
      if (item.game) gamesSet.add(item.game)
      const tmRefsByKey = new Map<string, MoveTmRef>()
      if (item.tmRef) {
        tmRefsByKey.set(`${item.tmRef.game}\u0001${item.tmRef.code}`, item.tmRef)
      }
      grouped.set(item.dedupKey, {
        first: item,
        gamesSet,
        tmRefsByKey,
        mergedCount: 1,
      })
      continue
    }

    if (item.game) existing.gamesSet.add(item.game)
    if (item.tmRef) {
      const refKey = `${item.tmRef.game}\u0001${item.tmRef.code}`
      if (!existing.tmRefsByKey.has(refKey)) {
        existing.tmRefsByKey.set(refKey, item.tmRef)
      }
    }
    existing.mergedCount += 1
  }

  const rows: MoveDisplayRow[] = []
  for (const [dedupKey, entry] of grouped) {
    const { first, gamesSet, tmRefsByKey, mergedCount } = entry
    const sortedGames = sortGamesByGenOrder([...gamesSet], orderMap)
    const sortedTmRefs = sortTmRefsByGenOrder([...tmRefsByKey.values()], orderMap)
    rows.push({
      key: `${first.source}:${dedupKey}`,
      source: first.source,
      move: first.move,
      games: sortedGames,
      cleanExtra: first.source === 'tm' && sortedTmRefs.length > 0 ? first.nonTmExtra : first.remainingExtra,
      cooldown: first.cooldown,
      tmRefs: sortedTmRefs,
      mergedCount,
    })
  }

  return {
    rows,
    mergedDuplicateCount: prepared.length - rows.length,
  }
}

function getTypeSortRank(type: string | undefined): number {
  if (!type) return -1
  const rank = TYPE_SORT_ORDER.get(type.trim())
  return rank !== undefined ? rank : TYPE_SORT_ORDER.size
}

function getCategorySortRank(category: string | undefined): number {
  if (!category) return -1
  if (category.includes('物理')) return 0
  if (category.includes('特殊')) return 1
  if (category.includes('变化')) return 2
  return -1
}

function parseFirstNumber(raw: string | undefined): number {
  if (!raw) return -1
  const match = raw.match(/(\d+(?:\.\d+)?)/)
  return match ? Number.parseFloat(match[1]) : -1
}

function getLevelSortTuple(row: MoveDisplayRow): {
  isPreEvo: boolean
  tier: number
  primary: number
  secondary: number
} {
  const isPreEvo = row.source === 'preEvo'
  const primaryGame = row.games[0]
  const raw = (row.move.level ?? '').replace(/\s+/g, ' ').trim()
  const formatted = formatDisplayLevel(raw, primaryGame)

  if (formatted.kind === 'evo') {
    return { isPreEvo, tier: 0, primary: 0, secondary: 0 }
  }
  if (formatted.kind === 'initial') {
    return { isPreEvo, tier: 1, primary: 0, secondary: 0 }
  }
  if (formatted.kind === 'level') {
    return { isPreEvo, tier: 2, primary: parseFirstNumber(formatted.display), secondary: 0 }
  }
  if (formatted.kind === 'dual') {
    const parts = raw.split('/').map((part) => part.trim())
    const leftDash = !parts[0] || DASH_ONLY_REGEX.test(parts[0])
    const rightNum = parseFirstNumber(parts[1])
    if (leftDash) {
      return { isPreEvo, tier: 1, primary: rightNum >= 0 ? rightNum : 0, secondary: 0 }
    }
    return {
      isPreEvo,
      tier: 2,
      primary: parseFirstNumber(parts[0]),
      secondary: rightNum >= 0 ? rightNum : 0,
    }
  }

  const num = parseFirstNumber(formatted.display)
  if (num >= 0) {
    return { isPreEvo, tier: 2, primary: num, secondary: 0 }
  }
  return { isPreEvo, tier: 2.5, primary: 0, secondary: 0 }
}

function compareLevelRows(a: MoveDisplayRow, b: MoveDisplayRow, sortAsc: boolean): number {
  const ta = getLevelSortTuple(a)
  const tb = getLevelSortTuple(b)

  // 进化前招式始终放在正常升级招式之后，避免打乱升级阅读顺序
  if (ta.isPreEvo !== tb.isPreEvo) {
    return ta.isPreEvo ? 1 : -1
  }

  if (ta.tier !== tb.tier) {
    // 升序：进化(0) -> 初始(1) -> 等级(2) -> 其他(2.5)
    // 降序：等级(2) -> 其他(2.5) -> 初始(1) -> 进化(0)
    if (sortAsc) return ta.tier - tb.tier
    const descTierOrder = (tier: number) => {
      if (tier === 2) return 0
      if (tier === 2.5) return 1
      if (tier === 1) return 2
      return 3
    }
    return descTierOrder(ta.tier) - descTierOrder(tb.tier)
  }

  if (ta.primary !== tb.primary) {
    return sortAsc ? ta.primary - tb.primary : tb.primary - ta.primary
  }
  if (ta.secondary !== tb.secondary) {
    return sortAsc ? ta.secondary - tb.secondary : tb.secondary - ta.secondary
  }
  return 0
}

function getTmSortTuple(row: MoveDisplayRow, gen: number): { kindRank: number; number: number } {
  const firstRef = row.tmRefs[0]
  const parsed = firstRef
    ? parseTmInfo(firstRef.code, gen)
    : parseTmInfo(row.cleanExtra || row.move.level, gen)
  if (!parsed) {
    return { kindRank: 3, number: -1 }
  }
  return { kindRank: TM_KIND_RANK[parsed.kind], number: parsed.number }
}

function compareTmRows(a: MoveDisplayRow, b: MoveDisplayRow, gen: number, sortAsc: boolean): number {
  const ta = getTmSortTuple(a, gen)
  const tb = getTmSortTuple(b, gen)
  if (ta.kindRank === 3 && tb.kindRank === 3) return 0
  if (ta.kindRank === 3) return 1
  if (tb.kindRank === 3) return -1

  if (ta.kindRank !== tb.kindRank) {
    return sortAsc ? ta.kindRank - tb.kindRank : tb.kindRank - ta.kindRank
  }
  if (ta.number !== tb.number) {
    return sortAsc ? ta.number - tb.number : tb.number - ta.number
  }
  return 0
}

/**
 * 判断当前排序上下文的「命中 / 冷却」列是否应按《传说 Z-A》冷却秒数排序。
 * - 当 selectedGame === '传说Z-A' 时恒为 true；
 * - 当未指定或为 'all' 时，若行内存在冷却秒数且没有任何有效命中率数值，也为 true。
 */
export function isCooldownSortContext(
  selectedGame: string | null | undefined,
  rows: readonly MoveDisplayRow[],
): boolean {
  if (selectedGame === '传说Z-A') return true
  if (rows.length === 0) return false
  const hasAnyCooldown = rows.some((row) => parseCooldownNumber(row.cooldown ?? undefined) !== null)
  const hasAnyAccuracy = rows.some((row) => parseFirstNumber(row.move.accuracy) >= 0)
  return hasAnyCooldown && !hasAnyAccuracy
}

function compareNumericMissingLast(va: number, vb: number, sortAsc: boolean): number {
  if (va === vb) return 0
  if (va < 0) return 1
  if (vb < 0) return -1
  return sortAsc ? va - vb : vb - va
}

/** 构造形态过滤关键词（去掉末尾“的样子 / 形态 / 面具 / 模样 / 状态”） */
export function getFormFilterKeyword(form: PokemonFormProfile): string {
  if (form.key === 'default' || !form.name) return ''
  const cleaned = form.name.replace(/的样子|形态|面具|模样|状态$/g, '').trim()
  return cleaned || form.name.trim()
}

/** 判断某条招式是否与当前非默认形态相关（优先精确匹配 formKey，无 formKey 时按关键词兜底） */
export function matchesActiveFormMove(
  move: MoveEntry,
  gen: number,
  activeForm: PokemonFormProfile,
  formKeyword: string,
): boolean {
  if (!activeForm || activeForm.key === 'default') return false
  if (move.formKey) {
    return move.formKey === activeForm.key
  }
  const kw = formKeyword.trim().toLowerCase()
  if (!kw) return false
  const cleanExtra = extractCleanExtra(move, gen)
  return `${move.name ?? ''} ${cleanExtra}`.toLowerCase().includes(kw)
}

function rowMatchesKeyword(row: MoveDisplayRow, queryLower: string): boolean {
  const parts: string[] = [
    row.move.name ?? '',
    row.cleanExtra,
    row.cooldown ?? '',
    row.move.type ?? '',
    MOVE_SOURCE_LABELS[row.source],
  ]

  for (const gameKey of row.games) {
    const meta = getMoveGameMeta(gameKey)
    parts.push(gameKey, meta.label, meta.shortLabel)
  }

  for (const tmRef of row.tmRefs) {
    parts.push(tmRef.label, tmRef.code)
  }

  return parts.join(' ').toLowerCase().includes(queryLower)
}

/**
 * 构建指定世代、游戏范围与习得方式下的展示招式表结果。
 *
 * 约定说明：
 * - 当 selectedGame === 'all' 且该世代存在 >= 2 个游戏时，自动执行跨版本去重合并，
 *   并在 mergedDuplicateCount 返回当前 method 合并掉的重复原始条数；
 * - source === 'tm' 且已提取出 tmRefs 的行，其 cleanExtra 为剥离 TM/TR/HM 编号后的补充备注；
 * - sortKey === 'accuracy' 在《传说 Z-A》冷却排序上下文（见 isCooldownSortContext）下自动按冷却秒数排序；
 * - filters.formOnly 按 row.move.formKey === filters.activeFormKey 精确筛选形态专属招式。
 */
export function buildMoveRowsForScope(
  bucket: PokemonGenMoves | undefined,
  gen: number,
  selectedGame: string,
  method: MoveMethodKey,
  filters: MoveFilterOptions = {},
): MoveTableResult {
  const availableGames = getAvailableGamesInGen(bucket, gen)
  const hasMultiGames = availableGames.length >= 2
  const normalizedGame = hasMultiGames ? selectedGame : 'all'
  const shouldMerge = hasMultiGames && normalizedGame === 'all'
  const orderMap = buildGameOrderMap(gen)

  const levelUpPrep = prepareSourceEntries(bucket?.levelUp, 'levelUp', gen, normalizedGame, hasMultiGames)
  const preEvoPrep = prepareSourceEntries(bucket?.preEvo, 'preEvo', gen, normalizedGame, hasMultiGames)
  const tmPrep = prepareSourceEntries(bucket?.tm, 'tm', gen, normalizedGame, hasMultiGames)
  const eggPrep = prepareSourceEntries(bucket?.egg, 'egg', gen, normalizedGame, hasMultiGames)
  const tutorPrep = prepareSourceEntries(bucket?.tutor, 'tutor', gen, normalizedGame, hasMultiGames)

  const levelUpBuilt = buildDisplayRowsForBucket(levelUpPrep, shouldMerge, orderMap)
  const preEvoBuilt = buildDisplayRowsForBucket(preEvoPrep, shouldMerge, orderMap)
  const tmBuilt = buildDisplayRowsForBucket(tmPrep, shouldMerge, orderMap)
  const eggBuilt = buildDisplayRowsForBucket(eggPrep, shouldMerge, orderMap)
  const tutorBuilt = buildDisplayRowsForBucket(tutorPrep, shouldMerge, orderMap)

  const countsByMethod: Record<MoveMethodKey, number> = {
    levelUp: levelUpBuilt.rows.length + preEvoBuilt.rows.length,
    tm: tmBuilt.rows.length,
    egg: eggBuilt.rows.length,
    tutor: tutorBuilt.rows.length,
    all:
      levelUpBuilt.rows.length +
      preEvoBuilt.rows.length +
      tmBuilt.rows.length +
      eggBuilt.rows.length +
      tutorBuilt.rows.length,
  }

  let baseRows: MoveDisplayRow[]
  let mergedDuplicateCount: number
  if (method === 'levelUp') {
    baseRows = [...levelUpBuilt.rows, ...preEvoBuilt.rows]
    mergedDuplicateCount = levelUpBuilt.mergedDuplicateCount + preEvoBuilt.mergedDuplicateCount
  } else if (method === 'tm') {
    baseRows = tmBuilt.rows
    mergedDuplicateCount = tmBuilt.mergedDuplicateCount
  } else if (method === 'egg') {
    baseRows = eggBuilt.rows
    mergedDuplicateCount = eggBuilt.mergedDuplicateCount
  } else if (method === 'tutor') {
    baseRows = tutorBuilt.rows
    mergedDuplicateCount = tutorBuilt.mergedDuplicateCount
  } else {
    baseRows = [
      ...levelUpBuilt.rows,
      ...preEvoBuilt.rows,
      ...tmBuilt.rows,
      ...eggBuilt.rows,
      ...tutorBuilt.rows,
    ]
    mergedDuplicateCount =
      levelUpBuilt.mergedDuplicateCount +
      preEvoBuilt.mergedDuplicateCount +
      tmBuilt.mergedDuplicateCount +
      eggBuilt.mergedDuplicateCount +
      tutorBuilt.mergedDuplicateCount
  }

  const typeFilter = filters.typeFilter ?? 'all'
  const categoryFilter = filters.categoryFilter ?? 'all'
  const queryLower = filters.keyword?.trim().toLowerCase() ?? ''
  const formOnly = Boolean(
    filters.formOnly && filters.activeFormKey && filters.activeFormKey !== 'default',
  )
  const sortKey: MoveSortKey = filters.sortKey ?? 'level'
  const sortAsc = filters.sortAsc ?? true

  const filtered = baseRows.filter((row) => {
    if (formOnly && row.move.formKey !== filters.activeFormKey) return false
    if (typeFilter !== 'all' && row.move.type !== typeFilter) return false
    if (categoryFilter !== 'all' && !(row.move.category ?? '').includes(categoryFilter)) return false
    if (queryLower && !rowMatchesKeyword(row, queryLower)) return false
    return true
  })

  const useCooldownSort = sortKey === 'accuracy' && isCooldownSortContext(normalizedGame, filtered)

  const sorted = [...filtered].sort((a, b) => {
    if (sortKey === 'level') {
      if (method === 'all') {
        const secDiff = ALL_METHOD_SECTION_ORDER[a.source] - ALL_METHOD_SECTION_ORDER[b.source]
        if (secDiff !== 0) return secDiff
        if (a.source === 'levelUp' || a.source === 'preEvo') {
          return compareLevelRows(a, b, sortAsc)
        }
        if (a.source === 'tm') {
          return compareTmRows(a, b, gen, sortAsc)
        }
        return 0
      }
      if (method === 'levelUp') {
        return compareLevelRows(a, b, sortAsc)
      }
      if (method === 'tm') {
        return compareTmRows(a, b, gen, sortAsc)
      }
      return 0
    }

    if (sortKey === 'type') {
      return compareNumericMissingLast(
        getTypeSortRank(a.move.type),
        getTypeSortRank(b.move.type),
        sortAsc,
      )
    }

    if (sortKey === 'category') {
      return compareNumericMissingLast(
        getCategorySortRank(a.move.category),
        getCategorySortRank(b.move.category),
        sortAsc,
      )
    }

    if (sortKey === 'power') {
      return compareNumericMissingLast(
        parseFirstNumber(a.move.power),
        parseFirstNumber(b.move.power),
        sortAsc,
      )
    }

    if (useCooldownSort) {
      const ca = parseCooldownNumber(a.cooldown ?? undefined)
      const cb = parseCooldownNumber(b.cooldown ?? undefined)
      return compareNumericMissingLast(ca ?? -1, cb ?? -1, sortAsc)
    }

    const aa = parseFirstNumber(a.move.accuracy)
    const ab = parseFirstNumber(b.move.accuracy)
    if (aa < 0 && ab < 0) {
      const ca = parseCooldownNumber(a.cooldown ?? undefined)
      const cb = parseCooldownNumber(b.cooldown ?? undefined)
      if (ca !== null || cb !== null) {
        return compareNumericMissingLast(ca ?? -1, cb ?? -1, sortAsc)
      }
    }
    return compareNumericMissingLast(aa, ab, sortAsc)
  })

  return {
    rows: sorted,
    mergedDuplicateCount,
    countsByMethod,
    totalInScope: countsByMethod.all,
  }
}

/** 获取指定世代去重后的合理招式总数（与 'all' 游戏视图的 totalInScope 严格一致） */
export function getGenDisplayCount(bucket: PokemonGenMoves | undefined, gen: number): number {
  return buildMoveRowsForScope(bucket, gen, 'all', 'all').totalInScope
}
