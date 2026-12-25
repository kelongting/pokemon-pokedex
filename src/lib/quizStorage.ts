import { useSyncExternalStore } from 'react'
import type {
  QuizCryDifficulty,
  QuizInputMode,
  QuizLoreSource,
  QuizMode,
  QuizPreferences,
  QuizScopeStats,
  QuizStatsStore,
} from '@/types/quiz'

export const ALL_GENERATIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const

const STATS_STORAGE_KEY = 'pokedex-quiz-stats-v1'
const PREFS_STORAGE_KEY = 'pokedex-quiz-prefs-v1'
const VALID_MODES: readonly QuizMode[] = ['silhouette', 'cry', 'lore']
const VALID_SCOPE_KEY_RE = /^(all|custom|gen-[1-9])$/

function createEmptyScopeStats(): QuizScopeStats {
  return {
    bestStreak: 0,
    currentStreak: 0,
    totalPlayed: 0,
    totalCorrect: 0,
    perfectCorrect: 0,
    shinyEncountered: 0,
    updatedAt: null,
  }
}

function createEmptyStore(): QuizStatsStore {
  return {
    version: 1,
    byMode: {
      silhouette: {},
      cry: {},
      lore: {},
    },
  }
}

const EMPTY_STATS_STORE: QuizStatsStore = createEmptyStore()

function normalizeGenerations(generations: readonly number[] | unknown): number[] {
  if (!Array.isArray(generations)) return []
  const unique = new Set<number>()
  for (const item of generations) {
    const n = typeof item === 'number' ? item : Number(item)
    if (Number.isInteger(n) && n >= 1 && n <= 9) {
      unique.add(n)
    }
  }
  return Array.from(unique).sort((a, b) => a - b)
}

function toNonNegativeInt(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(n) || n < 0) return 0
  return Math.floor(n)
}

function sanitizeScopeStats(raw: unknown): QuizScopeStats {
  if (!raw || typeof raw !== 'object') return createEmptyScopeStats()
  const obj = raw as Record<string, unknown>
  const currentStreak = toNonNegativeInt(obj.currentStreak)
  const bestStreak = Math.max(toNonNegativeInt(obj.bestStreak), currentStreak)
  const totalPlayed = toNonNegativeInt(obj.totalPlayed)
  const totalCorrect = Math.min(toNonNegativeInt(obj.totalCorrect), totalPlayed)
  const perfectCorrect = Math.min(toNonNegativeInt(obj.perfectCorrect), totalCorrect)
  const shinyEncountered = toNonNegativeInt(obj.shinyEncountered)
  const updatedAt = typeof obj.updatedAt === 'string' && obj.updatedAt.trim() ? obj.updatedAt : null

  return {
    bestStreak,
    currentStreak,
    totalPlayed,
    totalCorrect,
    perfectCorrect,
    shinyEncountered,
    updatedAt,
  }
}

function sanitizeStatsStore(raw: unknown): QuizStatsStore {
  const next = createEmptyStore()
  if (!raw || typeof raw !== 'object') return next
  const root = raw as Record<string, unknown>
  const byModeRaw = root.byMode
  if (!byModeRaw || typeof byModeRaw !== 'object') return next

  for (const mode of VALID_MODES) {
    const modeMapRaw = (byModeRaw as Record<string, unknown>)[mode]
    if (!modeMapRaw || typeof modeMapRaw !== 'object') continue
    const cleanModeMap: Record<string, QuizScopeStats> = {}
    for (const [scopeKey, value] of Object.entries(modeMapRaw as Record<string, unknown>)) {
      if (!VALID_SCOPE_KEY_RE.test(scopeKey)) continue
      cleanModeMap[scopeKey] = sanitizeScopeStats(value)
    }
    next.byMode[mode] = cleanModeMap
  }

  return next
}

function readStatsFromStorage(): QuizStatsStore {
  if (typeof window === 'undefined') return EMPTY_STATS_STORE
  try {
    const text = window.localStorage.getItem(STATS_STORAGE_KEY)
    if (!text) return createEmptyStore()
    return sanitizeStatsStore(JSON.parse(text))
  } catch {
    return createEmptyStore()
  }
}

type Listener = () => void
const listeners = new Set<Listener>()
let cachedStats: QuizStatsStore | null = null
let windowStorageHandler: ((event: StorageEvent) => void) | null = null

function notifyListeners(): void {
  for (const listener of listeners) {
    listener()
  }
}

function commitStats(next: QuizStatsStore): void {
  cachedStats = next
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(next))
    } catch {
      // 忽略本地存储配额或隐私模式异常
    }
  }
  notifyListeners()
}

function getStatsSnapshot(): QuizStatsStore {
  if (cachedStats === null) {
    cachedStats = readStatsFromStorage()
  }
  return cachedStats
}

function subscribeStats(listener: Listener): () => void {
  listeners.add(listener)

  if (typeof window !== 'undefined' && !windowStorageHandler) {
    windowStorageHandler = (event: StorageEvent) => {
      if (event.key === STATS_STORAGE_KEY || event.key === null) {
        cachedStats = readStatsFromStorage()
        notifyListeners()
      }
    }
    window.addEventListener('storage', windowStorageHandler)
  }

  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && typeof window !== 'undefined' && windowStorageHandler) {
      window.removeEventListener('storage', windowStorageHandler)
      windowStorageHandler = null
    }
  }
}

export function getScopeKey(generations: number[]): string {
  const normalized = normalizeGenerations(generations)
  if (normalized.length === 0 || normalized.length === ALL_GENERATIONS.length) {
    return 'all'
  }
  if (normalized.length === 1) {
    return `gen-${normalized[0]}`
  }
  return 'custom'
}

export function getScopeLabel(scopeKey: string, generations?: number[]): string {
  if (scopeKey === 'all') return '全世代'

  const genMatch = /^gen-([1-9])$/.exec(scopeKey)
  if (genMatch) {
    return `第 ${genMatch[1]} 世代`
  }

  if (scopeKey === 'custom') {
    const normalized = normalizeGenerations(generations)
    if (normalized.length > 0 && normalized.length < ALL_GENERATIONS.length) {
      return `自定义世代 (${normalized.join(',')})`
    }
    return '自定义世代'
  }

  return scopeKey || '全世代'
}

export function getScopeStats(store: QuizStatsStore, mode: QuizMode, scopeKey: string): QuizScopeStats {
  const existing = store.byMode[mode]?.[scopeKey]
  if (!existing) {
    return createEmptyScopeStats()
  }
  return { ...existing }
}

export function recordQuizAnswer(params: {
  mode: QuizMode
  generations: number[]
  correct: boolean
  usedHint: boolean
  shinyEncountered?: boolean
}): { isNewRecord: boolean; nextStreak: number; bestStreak: number } {
  const scopeKey = getScopeKey(params.generations)
  const prevStore = getStatsSnapshot()
  const prevScope = getScopeStats(prevStore, params.mode, scopeKey)

  const totalPlayed = prevScope.totalPlayed + 1
  const shinyEncountered = prevScope.shinyEncountered + (params.shinyEncountered ? 1 : 0)
  const updatedAt = new Date().toISOString()

  let nextStreak = 0
  let bestStreak = prevScope.bestStreak
  let isNewRecord = false
  let totalCorrect = prevScope.totalCorrect
  let perfectCorrect = prevScope.perfectCorrect

  if (params.correct) {
    // 提示或翻牌借力不破连胜，仅区分是否计入无提示完美战绩
    nextStreak = prevScope.currentStreak + 1
    totalCorrect += 1
    if (!params.usedHint) {
      perfectCorrect += 1
    }
    if (nextStreak > bestStreak) {
      bestStreak = nextStreak
      isNewRecord = true
    }
  }

  const nextScope: QuizScopeStats = {
    bestStreak,
    currentStreak: nextStreak,
    totalPlayed,
    totalCorrect,
    perfectCorrect,
    shinyEncountered,
    updatedAt,
  }

  commitStats({
    version: 1,
    byMode: {
      ...prevStore.byMode,
      [params.mode]: {
        ...prevStore.byMode[params.mode],
        [scopeKey]: nextScope,
      },
    },
  })

  return {
    isNewRecord,
    nextStreak,
    bestStreak,
  }
}

export function resetCurrentStreak(mode: QuizMode, generations: number[]): void {
  const scopeKey = getScopeKey(generations)
  const prevStore = getStatsSnapshot()
  const existing = prevStore.byMode[mode]?.[scopeKey]
  if (!existing || existing.currentStreak === 0) return

  commitStats({
    version: 1,
    byMode: {
      ...prevStore.byMode,
      [mode]: {
        ...prevStore.byMode[mode],
        [scopeKey]: {
          ...existing,
          currentStreak: 0,
          updatedAt: new Date().toISOString(),
        },
      },
    },
  })
}

export function clearQuizStats(): void {
  commitStats(createEmptyStore())
}

export function useQuizStats(): QuizStatsStore {
  return useSyncExternalStore(subscribeStats, getStatsSnapshot, getStatsSnapshot)
}

function getDefaultPreferences(): QuizPreferences {
  return {
    generations: [...ALL_GENERATIONS],
    inputMode: 'choice',
    cryDifficulty: 'latest',
    loreSource: 'mixed',
  }
}

function isValidInputMode(raw: unknown): raw is QuizInputMode {
  return raw === 'choice' || raw === 'typing'
}

function isValidCryDifficulty(raw: unknown): raw is QuizCryDifficulty {
  return raw === 'latest' || raw === 'legacy'
}

function isValidLoreSource(raw: unknown): raw is QuizLoreSource {
  return raw === 'mixed' || raw === 'trivia' || raw === 'flavor'
}

function sanitizePreferences(raw: unknown): QuizPreferences {
  const defaults = getDefaultPreferences()
  if (!raw || typeof raw !== 'object') return defaults
  const obj = raw as Record<string, unknown>

  const normalizedGens = normalizeGenerations(obj.generations)
  return {
    generations: normalizedGens.length > 0 ? normalizedGens : defaults.generations,
    inputMode: isValidInputMode(obj.inputMode) ? obj.inputMode : defaults.inputMode,
    cryDifficulty: isValidCryDifficulty(obj.cryDifficulty) ? obj.cryDifficulty : defaults.cryDifficulty,
    loreSource: isValidLoreSource(obj.loreSource) ? obj.loreSource : defaults.loreSource,
  }
}

export function loadQuizPreferences(): QuizPreferences {
  if (typeof window === 'undefined') return getDefaultPreferences()
  try {
    const text = window.localStorage.getItem(PREFS_STORAGE_KEY)
    if (!text) return getDefaultPreferences()
    return sanitizePreferences(JSON.parse(text))
  } catch {
    return getDefaultPreferences()
  }
}

export function saveQuizPreferences(prefs: QuizPreferences): void {
  if (typeof window === 'undefined') return
  const clean = sanitizePreferences(prefs)
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(clean))
  } catch {
    // 忽略本地存储配额或隐私模式异常
  }
}
