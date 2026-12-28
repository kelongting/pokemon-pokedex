import { GAME_VERSION_MAP } from '../data/gameVersions.ts'
import { saveAndroidTextDocument } from './androidNative.ts'
import { isAndroidApp } from './platform.ts'
import {
  GAME_CONTEXT_STORAGE_KEY,
  getGameContextSnapshot,
  setSelectedGameVersion,
  syncGameContextFromStorage,
} from './gameContext.ts'
import {
  getProgressSnapshot,
  restoreProgress,
  type CompareFormsTuple,
  type TrainerProgressState,
} from './storage.ts'
import {
  getCustomTeamsSnapshot,
  subscribeCustomTeams,
} from './teamStorage.ts'
import {
  getDefaultSkinForPolarity,
  getSkinDefinition,
  isValidSkinId,
  type DetailAmbientMode,
  type SkinId,
} from './skins.ts'
import {
  applySkin,
  DETAIL_AMBIENT_STORAGE_KEY,
  getDetailAmbientSnapshot,
  getPreferredSkinForPolarity,
  getSkinSnapshot,
  getThemeSnapshot,
  LAST_DARK_SKIN_KEY,
  LAST_LIGHT_SKIN_KEY,
  setDetailAmbientMode,
  SKIN_STORAGE_KEY,
  THEME_STORAGE_KEY,
  type ThemeMode,
} from './theme.ts'
import type {
  QuizCryDifficulty,
  QuizInputMode,
  QuizLoreSource,
  QuizMode,
  QuizPreferences,
  QuizScopeStats,
  QuizStatsStore,
} from '../types/quiz.ts'
import type {
  CustomTeamsStoreState,
  SavedTeam,
  TeamMemberSlot,
} from '../types/team.ts'

export const BACKUP_FORMAT = 'pokedex-full-backup' as const
export const BACKUP_VERSION = 1 as const
export const OPEN_BACKUP_DIALOG_EVENT = 'pokedex:open-backup-dialog'

const MAX_TEAMS = 24
const ALL_GENERATIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const
const VALID_QUIZ_MODES: readonly QuizMode[] = ['silhouette', 'cry', 'lore']
const VALID_SCOPE_KEY_RE = /^(all|custom|gen-[1-9])$/

export const BACKUP_STORAGE_KEYS = {
  progress: 'pokedex-trainer-progress-v1',
  teams: 'pokedex-custom-teams-v1',
  quizStats: 'pokedex-quiz-stats-v1',
  quizPrefs: 'pokedex-quiz-prefs-v1',
  theme: THEME_STORAGE_KEY,
  skin: SKIN_STORAGE_KEY,
  detailAmbient: DETAIL_AMBIENT_STORAGE_KEY,
  bossDefeated: 'pokedex-boss-defeated-v1',
  gameContext: GAME_CONTEXT_STORAGE_KEY,
} as const

export interface BackupSummary {
  caughtCount: number
  seenCount: number
  favoritesCount: number
  shinyCaughtCount: number
  formCaughtCount: number
  compareCount: number
  teamCount: number
  nonEmptyTeamCount: number
  teamMemberCount: number
  quizScopeCount: number
  quizTotalPlayed: number
  quizTotalCorrect: number
  quizBestStreak: number
  bossDefeatedCount: number
  selectedVersionId: string | null
  theme: ThemeMode
  skin?: SkinId
  detailAmbient?: DetailAmbientMode
}

export interface FullBackupData {
  progress: TrainerProgressState
  teams: CustomTeamsStoreState
  quizStats: QuizStatsStore
  quizPrefs: QuizPreferences
  theme: ThemeMode
  skin?: SkinId
  detailAmbient?: DetailAmbientMode
  bossDefeatedIds?: string[]
  selectedVersionId?: string | null
}

export interface FullBackupSnapshot {
  format: typeof BACKUP_FORMAT
  version: typeof BACKUP_VERSION
  exportedAt: string
  summary: BackupSummary
  data: FullBackupData
}

export interface ParsedBackupPreview {
  exportedAt: string | null
  version: number
  summary: BackupSummary
  warnings: string[]
  filteredCount: number
}

export type ParseBackupResult =
  | {
      ok: true
      backup: FullBackupSnapshot
      preview: ParsedBackupPreview
    }
  | {
      ok: false
      error: string
    }

export type BackupApplyMode = 'merge' | 'replace'

export type ApplyBackupResult =
  | {
      ok: true
      mode: BackupApplyMode
      summary: BackupSummary
      appliedAt: string
    }
  | {
      ok: false
      error: string
      rolledBack: boolean
    }

export interface DownloadBackupResult {
  filename: string
  byteLength: number
  snapshot: FullBackupSnapshot
}

export interface ExportBackupResult extends DownloadBackupResult {
  canceled?: boolean
  savedUri?: string
}

// ---------------------------------------------------------------------------
// 内部数据清洗与默认工厂
// ---------------------------------------------------------------------------

function createEmptyMembers(): Array<TeamMemberSlot | null> {
  return [null, null, null, null, null, null]
}

function createDefaultTeamsState(): CustomTeamsStoreState {
  return {
    version: 1,
    activeTeamId: 'team_default',
    teams: [
      {
        id: 'team_default',
        name: '我的冠军阵容 1',
        members: createEmptyMembers(),
        sourceTemplateId: null,
        updatedAt: 0,
      },
    ],
  }
}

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

function createEmptyQuizStatsStore(): QuizStatsStore {
  return {
    version: 1,
    byMode: {
      silhouette: {},
      cry: {},
      lore: {},
    },
  }
}

function createDefaultQuizPrefs(): QuizPreferences {
  return {
    generations: [...ALL_GENERATIONS],
    inputMode: 'choice',
    cryDifficulty: 'latest',
    loreSource: 'mixed',
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function toNonNegativeInt(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : NaN
  if (!Number.isFinite(n) || n < 0) return null
  return Math.floor(n)
}

function normalizeFormKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed === 'default') return null
  return trimmed
}

const VALID_COLLECTION_FORM_KEY_RE = /^[a-zA-Z0-9_-]+$/

function normalizeCollectionKey(raw: unknown): string | null {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw >= 1 && raw <= 10000 ? String(raw) : null
  }
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null

  const colonIdx = trimmed.indexOf(':')
  if (colonIdx < 0) {
    if (!/^\d+$/.test(trimmed)) return null
    const id = Number.parseInt(trimmed, 10)
    if (!Number.isInteger(id) || id < 1 || id > 10000) return null
    return String(id)
  }

  const idPart = trimmed.slice(0, colonIdx).trim()
  const formPart = trimmed.slice(colonIdx + 1).trim()
  if (!/^\d+$/.test(idPart)) return null
  const id = Number.parseInt(idPart, 10)
  if (!Number.isInteger(id) || id < 1 || id > 10000) return null
  if (!formPart || formPart === 'default') return String(id)
  if (!VALID_COLLECTION_FORM_KEY_RE.test(formPart)) return null
  return `${id}:${formPart}`
}

function compareCollectionKeys(a: string, b: string): number {
  const colonA = a.indexOf(':')
  const colonB = b.indexOf(':')
  const idA = Number.parseInt(colonA < 0 ? a : a.slice(0, colonA), 10)
  const idB = Number.parseInt(colonB < 0 ? b : b.slice(0, colonB), 10)
  if (idA !== idB) return idA - idB
  const formA = colonA < 0 ? '' : a.slice(colonA + 1)
  const formB = colonB < 0 ? '' : b.slice(colonB + 1)
  if (formA === formB) return 0
  if (!formA) return -1
  if (!formB) return 1
  return formA.localeCompare(formB)
}

function sanitizeCollectionKeyList(
  raw: unknown,
  counters?: { filtered: number },
): string[] {
  if (!Array.isArray(raw)) {
    if (counters) counters.filtered += 1
    return []
  }
  const unique = new Set<string>()
  for (const item of raw) {
    const normalized = normalizeCollectionKey(item)
    if (normalized) {
      unique.add(normalized)
    } else if (counters) {
      counters.filtered += 1
    }
  }
  return Array.from(unique).sort(compareCollectionKeys)
}

function sanitizeIdList(
  raw: unknown,
  counters?: { filtered: number },
): number[] {
  if (!Array.isArray(raw)) return []
  const unique = new Set<number>()
  for (const item of raw) {
    const n = typeof item === 'number' ? item : typeof item === 'string' && item.trim() ? Number(item) : NaN
    if (Number.isInteger(n) && n >= 1 && n <= 10000) {
      unique.add(n)
    } else if (counters) {
      counters.filtered += 1
    }
  }
  return Array.from(unique)
}

function sanitizeProgressState(
  raw: unknown,
  counters?: { filtered: number },
): TrainerProgressState {
  if (!isPlainObject(raw)) {
    return {
      favorites: [],
      seen: [],
      caught: [],
      compareIds: [],
      compareForms: [null, null],
    }
  }

  const favorites = sanitizeIdList(raw.favorites, counters)
  const caught = sanitizeIdList(raw.caught, counters)
  const seenRaw = sanitizeIdList(raw.seen, counters)
  // 维持业务不变式：已收服必已遇见
  const seenSet = new Set<number>(seenRaw)
  for (const id of caught) seenSet.add(id)
  const seen = Array.from(seenSet)

  const rawCompareIds = Array.isArray(raw.compareIds) ? raw.compareIds : []
  const rawCompareForms = Array.isArray(raw.compareForms) ? raw.compareForms : []
  const compareIds: number[] = []
  const forms: Array<string | null> = []

  for (let i = 0; i < rawCompareIds.length && compareIds.length < 2; i += 1) {
    const item = rawCompareIds[i]
    const n = typeof item === 'number' ? item : typeof item === 'string' && item.trim() ? Number(item) : NaN
    if (!Number.isInteger(n) || n < 1 || n > 10000) {
      if (counters) counters.filtered += 1
      continue
    }
    compareIds.push(n)
    forms.push(normalizeFormKey(rawCompareForms[i]))
  }

  const compareForms: CompareFormsTuple = [forms[0] ?? null, forms[1] ?? null]
  const shinyCaught =
    raw.shinyCaught !== undefined
      ? sanitizeCollectionKeyList(raw.shinyCaught, counters)
      : undefined
  const formCaught =
    raw.formCaught !== undefined
      ? sanitizeCollectionKeyList(raw.formCaught, counters)
      : undefined

  return {
    favorites,
    seen,
    caught,
    compareIds,
    compareForms,
    ...(shinyCaught !== undefined ? { shinyCaught } : {}),
    ...(formCaught !== undefined ? { formCaught } : {}),
  }
}

function sanitizeTeamSlot(
  raw: unknown,
  counters?: { filtered: number },
): TeamMemberSlot | null {
  if (raw === null || raw === undefined) return null
  if (!isPlainObject(raw)) {
    if (counters) counters.filtered += 1
    return null
  }
  if (typeof raw.entryKey !== 'string' || !/^\d+:.+$/.test(raw.entryKey.trim())) {
    if (counters) counters.filtered += 1
    return null
  }
  const moves: string[] = []
  const seenMoves = new Set<string>()
  if (Array.isArray(raw.moves)) {
    for (const mv of raw.moves) {
      if (typeof mv !== 'string' || !mv.trim()) {
        if (counters) counters.filtered += 1
        continue
      }
      const clean = mv.trim()
      if (!seenMoves.has(clean)) {
        seenMoves.add(clean)
        moves.push(clean)
      }
      if (moves.length >= 4) break
    }
  }
  return {
    entryKey: raw.entryKey.trim(),
    ability: typeof raw.ability === 'string' && raw.ability.trim() ? raw.ability.trim() : null,
    moves,
    item: typeof raw.item === 'string' && raw.item.trim() ? raw.item.trim() : null,
    roleLabel:
      typeof raw.roleLabel === 'string' && raw.roleLabel.trim()
        ? raw.roleLabel.trim().slice(0, 16)
        : undefined,
    reason:
      typeof raw.reason === 'string' && raw.reason.trim()
        ? raw.reason.trim().slice(0, 120)
        : undefined,
    locked: Boolean(raw.locked),
  }
}

function sanitizeTargetGen(raw: unknown): number | null | undefined {
  if (raw === null) return null
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= 9) return raw
  return undefined
}

function sanitizeTeam(
  raw: unknown,
  fallbackIdx: number,
  counters?: { filtered: number },
): SavedTeam | null {
  if (!isPlainObject(raw)) {
    if (counters) counters.filtered += 1
    return null
  }
  const id =
    typeof raw.id === 'string' && raw.id.trim()
      ? raw.id.trim()
      : `team_restored_${fallbackIdx}`
  const name =
    typeof raw.name === 'string' && raw.name.trim()
      ? raw.name.trim().slice(0, 28)
      : `我的队伍 ${fallbackIdx + 1}`
  const rawMembers = Array.isArray(raw.members) ? raw.members : []
  const members = createEmptyMembers()
  for (let i = 0; i < 6; i += 1) {
    members[i] = sanitizeTeamSlot(rawMembers[i], counters)
  }
  const targetGen = sanitizeTargetGen(raw.targetGen)
  return {
    id,
    name,
    members,
    sourceTemplateId:
      typeof raw.sourceTemplateId === 'string' && raw.sourceTemplateId.trim()
        ? raw.sourceTemplateId.trim()
        : null,
    targetGen,
    nativeGenOnly: typeof raw.nativeGenOnly === 'boolean' ? raw.nativeGenOnly : undefined,
    updatedAt:
      typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) && raw.updatedAt >= 0
        ? raw.updatedAt
        : Date.now(),
    notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 200) : undefined,
  }
}

function sanitizeTeamsStore(
  raw: unknown,
  counters?: { filtered: number },
  warnings?: string[],
): CustomTeamsStoreState {
  if (!isPlainObject(raw) || !Array.isArray(raw.teams)) {
    return createDefaultTeamsState()
  }

  const deduped = new Map<string, SavedTeam>()
  let truncatedCount = 0

  for (let i = 0; i < raw.teams.length; i += 1) {
    const clean = sanitizeTeam(raw.teams[i], i, counters)
    if (!clean) continue
    if (deduped.has(clean.id)) {
      if (counters) counters.filtered += 1
      const existing = deduped.get(clean.id)!
      if (clean.updatedAt >= existing.updatedAt) {
        deduped.set(clean.id, clean)
      }
      continue
    }
    if (deduped.size >= MAX_TEAMS) {
      truncatedCount += 1
      if (counters) counters.filtered += 1
      continue
    }
    deduped.set(clean.id, clean)
  }

  if (truncatedCount > 0 && warnings) {
    warnings.push(`备份队伍超过上限（${MAX_TEAMS} 支），已截取前 ${MAX_TEAMS} 支。`)
  }

  const teams = Array.from(deduped.values())
  if (teams.length === 0) {
    return createDefaultTeamsState()
  }

  const activeTeamId =
    typeof raw.activeTeamId === 'string' && teams.some((t) => t.id === raw.activeTeamId)
      ? raw.activeTeamId
      : teams[0].id

  return {
    version: 1,
    activeTeamId,
    teams,
  }
}

function sanitizeScopeStats(raw: unknown, counters?: { filtered: number }): QuizScopeStats | null {
  if (!isPlainObject(raw)) {
    if (counters) counters.filtered += 1
    return null
  }
  const currentStreak = toNonNegativeInt(raw.currentStreak) ?? 0
  const rawBest = toNonNegativeInt(raw.bestStreak) ?? 0
  const bestStreak = Math.max(rawBest, currentStreak)
  const totalPlayed = toNonNegativeInt(raw.totalPlayed) ?? 0
  const totalCorrect = Math.min(toNonNegativeInt(raw.totalCorrect) ?? 0, totalPlayed)
  const perfectCorrect = Math.min(toNonNegativeInt(raw.perfectCorrect) ?? 0, totalCorrect)
  const shinyEncountered = toNonNegativeInt(raw.shinyEncountered) ?? 0
  const updatedAt =
    typeof raw.updatedAt === 'string' && raw.updatedAt.trim() ? raw.updatedAt.trim() : null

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

function sanitizeQuizStatsStore(
  raw: unknown,
  counters?: { filtered: number },
): QuizStatsStore {
  const next = createEmptyQuizStatsStore()
  if (!isPlainObject(raw) || !isPlainObject(raw.byMode)) return next

  for (const [rawMode, modeMapRaw] of Object.entries(raw.byMode)) {
    if (!VALID_QUIZ_MODES.includes(rawMode as QuizMode)) {
      if (counters) counters.filtered += 1
      continue
    }
    if (!isPlainObject(modeMapRaw)) {
      if (counters) counters.filtered += 1
      continue
    }
    const mode = rawMode as QuizMode
    const cleanModeMap: Record<string, QuizScopeStats> = {}
    for (const [scopeKey, value] of Object.entries(modeMapRaw)) {
      if (!VALID_SCOPE_KEY_RE.test(scopeKey)) {
        if (counters) counters.filtered += 1
        continue
      }
      const cleanStats = sanitizeScopeStats(value, counters)
      if (cleanStats) {
        cleanModeMap[scopeKey] = cleanStats
      }
    }
    next.byMode[mode] = cleanModeMap
  }

  return next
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

function sanitizeQuizPreferences(raw: unknown): QuizPreferences {
  const defaults = createDefaultQuizPrefs()
  if (!isPlainObject(raw)) return defaults
  const gens = new Set<number>()
  if (Array.isArray(raw.generations)) {
    for (const item of raw.generations) {
      const n = typeof item === 'number' ? item : Number(item)
      if (Number.isInteger(n) && n >= 1 && n <= 9) gens.add(n)
    }
  }
  const normalizedGens = Array.from(gens).sort((a, b) => a - b)
  return {
    generations: normalizedGens.length > 0 ? normalizedGens : defaults.generations,
    inputMode: isValidInputMode(raw.inputMode) ? raw.inputMode : defaults.inputMode,
    cryDifficulty: isValidCryDifficulty(raw.cryDifficulty)
      ? raw.cryDifficulty
      : defaults.cryDifficulty,
    loreSource: isValidLoreSource(raw.loreSource) ? raw.loreSource : defaults.loreSource,
  }
}

function sanitizeBossDefeatedIds(raw: unknown, counters?: { filtered: number }): string[] {
  if (!Array.isArray(raw)) return []
  const unique = new Set<string>()
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      unique.add(item.trim())
    } else if (counters) {
      counters.filtered += 1
    }
  }
  return Array.from(unique)
}

function cloneProgress(state: TrainerProgressState): TrainerProgressState {
  return {
    favorites: [...state.favorites],
    seen: [...state.seen],
    caught: [...state.caught],
    compareIds: [...state.compareIds],
    compareForms: [state.compareForms[0] ?? null, state.compareForms[1] ?? null],
    ...(state.shinyCaught !== undefined ? { shinyCaught: [...state.shinyCaught] } : {}),
    ...(state.formCaught !== undefined ? { formCaught: [...state.formCaught] } : {}),
  }
}

function cloneTeamsState(state: CustomTeamsStoreState): CustomTeamsStoreState {
  return {
    version: 1,
    activeTeamId: state.activeTeamId,
    teams: state.teams.map((t) => ({
      ...t,
      members: t.members.map((m) => (m ? { ...m, moves: [...m.moves] } : null)),
    })),
  }
}

function cloneQuizStats(store: QuizStatsStore): QuizStatsStore {
  const next = createEmptyQuizStatsStore()
  for (const mode of VALID_QUIZ_MODES) {
    for (const [scopeKey, stats] of Object.entries(store.byMode[mode] ?? {})) {
      next.byMode[mode][scopeKey] = { ...stats }
    }
  }
  return next
}

function readQuizStatsFromStorage(): QuizStatsStore {
  if (typeof window === 'undefined') return createEmptyQuizStatsStore()
  try {
    const raw = window.localStorage.getItem(BACKUP_STORAGE_KEYS.quizStats)
    if (!raw) return createEmptyQuizStatsStore()
    return sanitizeQuizStatsStore(JSON.parse(raw))
  } catch {
    return createEmptyQuizStatsStore()
  }
}

function readQuizPrefsFromStorage(): QuizPreferences {
  if (typeof window === 'undefined') return createDefaultQuizPrefs()
  try {
    const raw = window.localStorage.getItem(BACKUP_STORAGE_KEYS.quizPrefs)
    if (!raw) return createDefaultQuizPrefs()
    return sanitizeQuizPreferences(JSON.parse(raw))
  } catch {
    return createDefaultQuizPrefs()
  }
}

function readBossDefeatedFromStorage(): string[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(BACKUP_STORAGE_KEYS.bossDefeated)
    if (!raw) return []
    return sanitizeBossDefeatedIds(JSON.parse(raw))
  } catch {
    return []
  }
}

function hasStoredTheme(): boolean {
  if (typeof window === 'undefined') return false
  try {
    const saved = window.localStorage.getItem(BACKUP_STORAGE_KEYS.theme)
    return saved === 'light' || saved === 'dark'
  } catch {
    return false
  }
}

function hasStoredSkin(): boolean {
  if (typeof window === 'undefined') return false
  try {
    const saved = window.localStorage.getItem(BACKUP_STORAGE_KEYS.skin)
    return isValidSkinId(saved)
  } catch {
    return false
  }
}

function hasStoredDetailAmbient(): boolean {
  if (typeof window === 'undefined') return false
  try {
    const saved = window.localStorage.getItem(BACKUP_STORAGE_KEYS.detailAmbient)
    return saved === 'soft' || saved === 'off'
  } catch {
    return false
  }
}

function hasStoredQuizPrefs(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(BACKUP_STORAGE_KEYS.quizPrefs) !== null
  } catch {
    return false
  }
}

function countTeamMembers(team: SavedTeam): number {
  let count = 0
  for (const m of team.members) {
    if (m) count += 1
  }
  return count
}

function isInitialBlankTeam(team: SavedTeam): boolean {
  return team.id === 'team_default' && team.updatedAt === 0 && countTeamMembers(team) === 0
}

// ---------------------------------------------------------------------------
// 统计摘要
// ---------------------------------------------------------------------------

export function summarizeBackupData(data: FullBackupData): BackupSummary {
  let nonEmptyTeamCount = 0
  let teamMemberCount = 0
  for (const team of data.teams.teams) {
    const filled = countTeamMembers(team)
    if (filled > 0) nonEmptyTeamCount += 1
    teamMemberCount += filled
  }

  let quizScopeCount = 0
  let quizTotalPlayed = 0
  let quizTotalCorrect = 0
  let quizBestStreak = 0

  for (const mode of VALID_QUIZ_MODES) {
    const map = data.quizStats.byMode[mode] ?? {}
    for (const stats of Object.values(map)) {
      if (stats.totalPlayed > 0 || stats.bestStreak > 0) {
        quizScopeCount += 1
      }
      quizTotalPlayed += stats.totalPlayed
      quizTotalCorrect += stats.totalCorrect
      if (stats.bestStreak > quizBestStreak) {
        quizBestStreak = stats.bestStreak
      }
    }
  }

  return {
    caughtCount: data.progress.caught.length,
    seenCount: data.progress.seen.length,
    favoritesCount: data.progress.favorites.length,
    shinyCaughtCount: data.progress.shinyCaught?.length ?? 0,
    formCaughtCount: data.progress.formCaught?.length ?? 0,
    compareCount: data.progress.compareIds.length,
    teamCount: data.teams.teams.length,
    nonEmptyTeamCount,
    teamMemberCount,
    quizScopeCount,
    quizTotalPlayed,
    quizTotalCorrect,
    quizBestStreak,
    bossDefeatedCount: data.bossDefeatedIds?.length ?? 0,
    selectedVersionId: data.selectedVersionId ?? null,
    theme: data.theme,
    ...(data.skin !== undefined ? { skin: data.skin } : {}),
    ...(data.detailAmbient !== undefined ? { detailAmbient: data.detailAmbient } : {}),
  }
}

// ---------------------------------------------------------------------------
// 导出：快照生成 / 序列化 / 下载
// ---------------------------------------------------------------------------

export function createFullBackupSnapshot(): FullBackupSnapshot {
  const progress = cloneProgress(getProgressSnapshot())
  const teams = cloneTeamsState(getCustomTeamsSnapshot())
  const quizStats = readQuizStatsFromStorage()
  const quizPrefs = readQuizPrefsFromStorage()
  const theme = getThemeSnapshot()
  const skin = getSkinSnapshot()
  const detailAmbient = getDetailAmbientSnapshot()
  const bossDefeatedIds = readBossDefeatedFromStorage()
  const selectedVersionId = getGameContextSnapshot().selectedVersionId

  const data: FullBackupData = {
    progress,
    teams,
    quizStats,
    quizPrefs,
    theme,
    skin,
    detailAmbient,
    selectedVersionId,
    ...(bossDefeatedIds.length > 0 ? { bossDefeatedIds } : {}),
  }

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    summary: summarizeBackupData(data),
    data,
  }
}

export function formatBackupFilename(date = new Date()): string {
  const pad2 = (n: number) => String(n).padStart(2, '0')
  const yyyy = date.getFullYear()
  const mm = pad2(date.getMonth() + 1)
  const dd = pad2(date.getDate())
  const hh = pad2(date.getHours())
  const min = pad2(date.getMinutes())
  return `pokemon-pokedex-backup-${yyyy}${mm}${dd}-${hh}${min}.json`
}

export function serializeFullBackup(snapshot?: FullBackupSnapshot): string {
  const target = snapshot ?? createFullBackupSnapshot()
  return JSON.stringify(target, null, 2)
}

export function downloadFullBackupFile(snapshot?: FullBackupSnapshot): DownloadBackupResult {
  const target = snapshot ?? createFullBackupSnapshot()
  const json = serializeFullBackup(target)
  const filename = formatBackupFilename(new Date())
  const byteLength = new TextEncoder().encode(json).byteLength

  if (typeof document !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.style.display = 'none'
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
    window.setTimeout(() => {
      URL.revokeObjectURL(url)
    }, 1000)
  }

  return {
    filename,
    byteLength,
    snapshot: target,
  }
}

export async function exportFullBackupFile(
  snapshot?: FullBackupSnapshot,
): Promise<ExportBackupResult> {
  if (!isAndroidApp()) {
    return downloadFullBackupFile(snapshot)
  }

  const target = snapshot ?? createFullBackupSnapshot()
  const json = serializeFullBackup(target)
  const filename = formatBackupFilename(new Date())
  const byteLength = new TextEncoder().encode(json).byteLength

  const result = await saveAndroidTextDocument({
    filename,
    mimeType: 'application/json',
    content: json,
  })

  if (result.canceled) {
    return {
      filename: result.displayName || filename,
      byteLength,
      snapshot: target,
      canceled: true,
    }
  }

  if (!result.saved) {
    throw new Error(result.error || '未能通过系统文件选择器保存备份文件')
  }

  return {
    filename: result.displayName || filename,
    byteLength: typeof result.byteLength === 'number' ? result.byteLength : byteLength,
    snapshot: target,
    canceled: false,
    savedUri: result.uri,
  }
}

// ---------------------------------------------------------------------------
// 校验与解析
// ---------------------------------------------------------------------------

export function parseAndValidateBackup(rawText: string): ParseBackupResult {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, error: '备份内容为空，请选择备份文件或粘贴 JSON 文本。' }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawText.trim())
  } catch {
    return { ok: false, error: 'JSON 格式损坏，无法解析备份文件，请确认文件完整未被截断。' }
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: '备份文件根节点必须是 JSON 对象。' }
  }

  if (parsed.format !== BACKUP_FORMAT) {
    return {
      ok: false,
      error: '不是有效的宝可梦图鉴全站备份文件（缺少或格式标识不匹配）。',
    }
  }

  const version = parsed.version
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { ok: false, error: '备份文件版本号无效，无法导入。' }
  }
  if (version > BACKUP_VERSION) {
    return {
      ok: false,
      error: `该备份文件来自更高版本（v${version}），当前版本仅支持 v${BACKUP_VERSION}，请升级应用后再导入。`,
    }
  }

  if (!isPlainObject(parsed.data)) {
    return { ok: false, error: '备份文件缺少核心 data 数据区块。' }
  }

  const rawData = parsed.data
  const hasAnySection =
    isPlainObject(rawData.progress) ||
    isPlainObject(rawData.teams) ||
    isPlainObject(rawData.quizStats) ||
    rawData.theme === 'light' ||
    rawData.theme === 'dark' ||
    isValidSkinId(rawData.skin) ||
    typeof rawData.selectedVersionId === 'string'

  if (!hasAnySection) {
    return { ok: false, error: '备份文件 data 中未包含可恢复的有效存档区块。' }
  }

  const counters = { filtered: 0 }
  const warnings: string[] = []

  const progress = sanitizeProgressState(rawData.progress, counters)
  const teams = sanitizeTeamsStore(rawData.teams, counters, warnings)
  const quizStats = sanitizeQuizStatsStore(rawData.quizStats, counters)
  const quizPrefs = sanitizeQuizPreferences(rawData.quizPrefs)

  let theme: ThemeMode = 'light'
  if (rawData.theme === 'light' || rawData.theme === 'dark') {
    theme = rawData.theme
  } else if (rawData.theme !== undefined) {
    counters.filtered += 1
    warnings.push('备份中的主题字段无效，已忽略并回退默认浅色主题。')
  }

  let skin: SkinId | undefined
  if (rawData.skin !== undefined) {
    if (isValidSkinId(rawData.skin)) {
      skin = rawData.skin
      if (rawData.theme === undefined) {
        theme = getSkinDefinition(skin).polarity
      }
    } else {
      counters.filtered += 1
      warnings.push('备份中的皮肤字段无效，已忽略并回退对应明暗默认皮肤。')
    }
  }

  let detailAmbient: DetailAmbientMode | undefined
  if (rawData.detailAmbient !== undefined) {
    if (rawData.detailAmbient === 'soft' || rawData.detailAmbient === 'off') {
      detailAmbient = rawData.detailAmbient
    } else {
      counters.filtered += 1
      warnings.push('备份中的详情页属性氛围设置无效，已自动忽略。')
    }
  }

  let selectedVersionId: string | null | undefined
  if (rawData.selectedVersionId !== undefined) {
    if (rawData.selectedVersionId === null || rawData.selectedVersionId === '') {
      selectedVersionId = null
    } else if (typeof rawData.selectedVersionId === 'string') {
      const trimmed = rawData.selectedVersionId.trim()
      if (!trimmed) {
        selectedVersionId = null
      } else if (GAME_VERSION_MAP.has(trimmed)) {
        selectedVersionId = trimmed
      } else {
        counters.filtered += 1
        warnings.push(`备份中的游玩版本标识「${trimmed}」未识别，已自动忽略。`)
      }
    } else {
      counters.filtered += 1
      warnings.push('备份中的游玩版本字段格式无效，已自动忽略。')
    }
  }

  const bossDefeatedIds =
    rawData.bossDefeatedIds !== undefined
      ? sanitizeBossDefeatedIds(rawData.bossDefeatedIds, counters)
      : undefined

  if (counters.filtered > 0) {
    warnings.push(`已自动过滤 ${counters.filtered} 项格式异常或超限条目，其余有效存档不受影响。`)
  }

  const data: FullBackupData = {
    progress,
    teams,
    quizStats,
    quizPrefs,
    theme,
    ...(skin !== undefined ? { skin } : {}),
    ...(detailAmbient !== undefined ? { detailAmbient } : {}),
    ...(selectedVersionId !== undefined ? { selectedVersionId } : {}),
    ...(bossDefeatedIds !== undefined ? { bossDefeatedIds } : {}),
  }

  const summary = summarizeBackupData(data)
  const exportedAt =
    typeof parsed.exportedAt === 'string' && parsed.exportedAt.trim()
      ? parsed.exportedAt.trim()
      : null

  const backup: FullBackupSnapshot = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: exportedAt ?? new Date().toISOString(),
    summary,
    data,
  }

  return {
    ok: true,
    backup,
    preview: {
      exportedAt,
      version,
      summary,
      warnings,
      filteredCount: counters.filtered,
    },
  }
}

// ---------------------------------------------------------------------------
// 合并逻辑
// ---------------------------------------------------------------------------

function unionNumbers(a: readonly number[], b: readonly number[]): number[] {
  const set = new Set<number>(a)
  for (const n of b) set.add(n)
  return Array.from(set)
}

function unionCollectionKeys(a: readonly string[], b: readonly string[]): string[] {
  const set = new Set<string>(a)
  for (const key of b) set.add(key)
  return Array.from(set).sort(compareCollectionKeys)
}

function mergeProgress(
  current: TrainerProgressState,
  incoming: TrainerProgressState,
): TrainerProgressState {
  const favorites = unionNumbers(current.favorites, incoming.favorites)
  const caught = unionNumbers(current.caught, incoming.caught)
  const seenSet = new Set<number>([...current.seen, ...incoming.seen, ...caught])
  const seen = Array.from(seenSet)
  const shinyCaught = unionCollectionKeys(current.shinyCaught ?? [], incoming.shinyCaught ?? [])
  const formCaught = unionCollectionKeys(current.formCaught ?? [], incoming.formCaught ?? [])

  const useCurrentCompare = current.compareIds.length > 0
  return {
    favorites,
    seen,
    caught,
    compareIds: useCurrentCompare ? [...current.compareIds] : [...incoming.compareIds],
    compareForms: useCurrentCompare
      ? [current.compareForms[0] ?? null, current.compareForms[1] ?? null]
      : [incoming.compareForms[0] ?? null, incoming.compareForms[1] ?? null],
    shinyCaught,
    formCaught,
  }
}

function pickBetterTeamVersion(current: SavedTeam, incoming: SavedTeam): SavedTeam {
  const curMembers = countTeamMembers(current)
  const incMembers = countTeamMembers(incoming)
  if (curMembers === 0 && incMembers > 0) return incoming
  if (incMembers === 0 && curMembers > 0) return current
  if (incoming.updatedAt > current.updatedAt) return incoming
  if (current.updatedAt > incoming.updatedAt) return current
  return incMembers > curMembers ? incoming : current
}

function mergeTeams(
  current: CustomTeamsStoreState,
  incoming: CustomTeamsStoreState,
): CustomTeamsStoreState {
  const currentHasRealTeam = current.teams.some((t) => !isInitialBlankTeam(t))
  const incomingHasRealTeam = incoming.teams.some((t) => !isInitialBlankTeam(t))

  const map = new Map<string, SavedTeam>()
  for (const team of current.teams) {
    if (isInitialBlankTeam(team) && incomingHasRealTeam && !currentHasRealTeam) {
      continue
    }
    map.set(team.id, team)
  }

  for (const team of incoming.teams) {
    if (isInitialBlankTeam(team) && (currentHasRealTeam || map.size > 0)) {
      continue
    }
    const existing = map.get(team.id)
    if (existing) {
      map.set(team.id, pickBetterTeamVersion(existing, team))
    } else {
      map.set(team.id, team)
    }
  }

  let mergedTeams = Array.from(map.values())
  if (mergedTeams.length === 0) {
    return createDefaultTeamsState()
  }

  // 决定保留后的 activeTeamId
  let preferredActiveId = current.activeTeamId
  const currentActive = map.get(current.activeTeamId)
  if (!currentActive || (countTeamMembers(currentActive) === 0 && incomingHasRealTeam)) {
    if (map.has(incoming.activeTeamId)) {
      preferredActiveId = incoming.activeTeamId
    }
  }

  if (mergedTeams.length > MAX_TEAMS) {
    // 始终保留激活队伍，其余按最近更新时间优先
    const active = mergedTeams.find((t) => t.id === preferredActiveId) ?? mergedTeams[0]
    const others = mergedTeams
      .filter((t) => t.id !== active.id)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_TEAMS - 1)
    mergedTeams = [active, ...others]
  }

  const finalActiveId = mergedTeams.some((t) => t.id === preferredActiveId)
    ? preferredActiveId
    : mergedTeams[0].id

  return {
    version: 1,
    activeTeamId: finalActiveId,
    teams: mergedTeams,
  }
}

function pickNewerTimestamp(a: string | null, b: string | null): string | null {
  if (!a) return b
  if (!b) return a
  return a >= b ? a : b
}

function mergeScopeStats(cur: QuizScopeStats, inc: QuizScopeStats): QuizScopeStats {
  const totalPlayed = Math.max(cur.totalPlayed, inc.totalPlayed)
  const totalCorrect = Math.min(Math.max(cur.totalCorrect, inc.totalCorrect), totalPlayed)
  const perfectCorrect = Math.min(Math.max(cur.perfectCorrect, inc.perfectCorrect), totalCorrect)
  const shinyEncountered = Math.max(cur.shinyEncountered, inc.shinyEncountered)

  let currentStreak: number
  if (cur.updatedAt && inc.updatedAt) {
    currentStreak = inc.updatedAt >= cur.updatedAt ? inc.currentStreak : cur.currentStreak
  } else if (inc.updatedAt && !cur.updatedAt) {
    currentStreak = inc.currentStreak
  } else if (cur.updatedAt && !inc.updatedAt) {
    currentStreak = cur.currentStreak
  } else {
    currentStreak = Math.max(cur.currentStreak, inc.currentStreak)
  }

  const bestStreak = Math.max(cur.bestStreak, inc.bestStreak, currentStreak)
  return {
    bestStreak,
    currentStreak,
    totalPlayed,
    totalCorrect,
    perfectCorrect,
    shinyEncountered,
    updatedAt: pickNewerTimestamp(cur.updatedAt, inc.updatedAt),
  }
}

function mergeQuizStats(current: QuizStatsStore, incoming: QuizStatsStore): QuizStatsStore {
  const next = createEmptyQuizStatsStore()
  for (const mode of VALID_QUIZ_MODES) {
    const curMap = current.byMode[mode] ?? {}
    const incMap = incoming.byMode[mode] ?? {}
    const allScopes = new Set<string>([...Object.keys(curMap), ...Object.keys(incMap)])
    for (const scopeKey of allScopes) {
      const cur = curMap[scopeKey] ?? createEmptyScopeStats()
      const inc = incMap[scopeKey] ?? createEmptyScopeStats()
      next.byMode[mode][scopeKey] = mergeScopeStats(cur, inc)
    }
  }
  return next
}

// ---------------------------------------------------------------------------
// 跨模块订阅广播与安全事务恢复
// ---------------------------------------------------------------------------

function dispatchStorageSyncEvent(
  key: string,
  newValue: string | null,
  oldValue: string | null,
): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
  try {
    if (typeof StorageEvent === 'function') {
      const evt = new StorageEvent('storage', { key, newValue, oldValue })
      window.dispatchEvent(evt)
      return
    }
  } catch {
    // 某些运行环境下 StorageEvent 构造受限，回退基础 Event
  }
  try {
    if (typeof Event === 'function') {
      const evt = new Event('storage') as StorageEvent
      Object.defineProperty(evt, 'key', { value: key, configurable: true })
      Object.defineProperty(evt, 'newValue', { value: newValue, configurable: true })
      Object.defineProperty(evt, 'oldValue', { value: oldValue, configurable: true })
      window.dispatchEvent(evt)
    }
  } catch {
    // 忽略非标准环境事件派发失败
  }
}

function syncTeamStoreFromStorage(newValue: string | null, oldValue: string | null): void {
  // 临时挂载订阅确保即使当前页面未打开配队模块，teamStorage 内部 cachedState 也能同步刷新
  const unsub = subscribeCustomTeams(() => {})
  try {
    dispatchStorageSyncEvent(BACKUP_STORAGE_KEYS.teams, newValue, oldValue)
  } finally {
    unsub()
  }
}

function readRawStorageSnapshot(): Record<string, string | null> {
  const snapshot: Record<string, string | null> = {}
  if (typeof window === 'undefined') return snapshot
  const keys = [
    ...Object.values(BACKUP_STORAGE_KEYS),
    LAST_LIGHT_SKIN_KEY,
    LAST_DARK_SKIN_KEY,
  ]
  for (const key of keys) {
    try {
      snapshot[key] = window.localStorage.getItem(key)
    } catch {
      snapshot[key] = null
    }
  }
  return snapshot
}

function restoreRawStorageSnapshot(rawSnapshot: Record<string, string | null>): void {
  if (typeof window === 'undefined') return
  for (const [key, value] of Object.entries(rawSnapshot)) {
    try {
      if (value === null) {
        window.localStorage.removeItem(key)
      } else {
        window.localStorage.setItem(key, value)
      }
    } catch {
      // 回滚过程尽力恢复全部键
    }
  }
}

function extractSnapshot(
  input: FullBackupSnapshot | Extract<ParseBackupResult, { ok: true }>,
): FullBackupSnapshot {
  if ('backup' in input && input.backup) {
    return input.backup
  }
  return input as FullBackupSnapshot
}

export function applyFullBackup(
  input: FullBackupSnapshot | Extract<ParseBackupResult, { ok: true }>,
  mode: BackupApplyMode = 'merge',
): ApplyBackupResult {
  const incomingSnapshot = extractSnapshot(input)
  if (!incomingSnapshot || incomingSnapshot.format !== BACKUP_FORMAT || !incomingSnapshot.data) {
    return {
      ok: false,
      error: '传入的备份对象无效，请先通过校验流程解析。',
      rolledBack: false,
    }
  }

  // 执行前完整内存兜底快照
  const prevRawStorage = readRawStorageSnapshot()
  const prevProgress = cloneProgress(getProgressSnapshot())
  const prevTeams = cloneTeamsState(getCustomTeamsSnapshot())
  const prevQuizStats = cloneQuizStats(readQuizStatsFromStorage())
  const prevQuizPrefs = readQuizPrefsFromStorage()
  const prevTheme = getThemeSnapshot()
  const prevSkin = getSkinSnapshot()
  const prevDetailAmbient = getDetailAmbientSnapshot()
  const prevBossDefeated = readBossDefeatedFromStorage()
  const prevGameContext = getGameContextSnapshot()

  const incoming = incomingSnapshot.data

  let nextData: FullBackupData
  if (mode === 'replace') {
    const nextProgress = cloneProgress(incoming.progress)
    // 向后兼容 v1.2 旧备份：缺少新字段时不误清空本地异色与形态收集数据
    if (nextProgress.shinyCaught === undefined) {
      nextProgress.shinyCaught = [...(prevProgress.shinyCaught ?? [])]
    }
    if (nextProgress.formCaught === undefined) {
      nextProgress.formCaught = [...(prevProgress.formCaught ?? [])]
    }
    const nextSelectedVersionId =
      incoming.selectedVersionId !== undefined
        ? incoming.selectedVersionId
        : prevGameContext.selectedVersionId
    const nextSkin: SkinId = incoming.skin ?? getDefaultSkinForPolarity(incoming.theme)
    const nextTheme: ThemeMode = getSkinDefinition(nextSkin).polarity
    const nextAmbient: DetailAmbientMode = incoming.detailAmbient ?? 'soft'

    nextData = {
      progress: nextProgress,
      teams: cloneTeamsState(incoming.teams),
      quizStats: cloneQuizStats(incoming.quizStats),
      quizPrefs: sanitizeQuizPreferences(incoming.quizPrefs),
      theme: nextTheme,
      skin: nextSkin,
      detailAmbient: nextAmbient,
      selectedVersionId: nextSelectedVersionId,
      bossDefeatedIds: incoming.bossDefeatedIds ? [...incoming.bossDefeatedIds] : [],
    }
  } else {
    const mergedBoss =
      incoming.bossDefeatedIds !== undefined
        ? Array.from(new Set([...prevBossDefeated, ...incoming.bossDefeatedIds]))
        : prevBossDefeated
    const mergedVersionId =
      prevGameContext.selectedVersionId ?? incoming.selectedVersionId ?? null
    const mergedSkin: SkinId = hasStoredSkin()
      ? prevSkin
      : incoming.skin ??
        (hasStoredTheme()
          ? getPreferredSkinForPolarity(prevTheme)
          : getDefaultSkinForPolarity(incoming.theme))
    const mergedTheme: ThemeMode = hasStoredSkin()
      ? getSkinDefinition(mergedSkin).polarity
      : hasStoredTheme()
        ? prevTheme
        : getSkinDefinition(mergedSkin).polarity
    const mergedAmbient: DetailAmbientMode = hasStoredDetailAmbient()
      ? prevDetailAmbient
      : incoming.detailAmbient ?? 'soft'

    nextData = {
      progress: mergeProgress(prevProgress, incoming.progress),
      teams: mergeTeams(prevTeams, incoming.teams),
      quizStats: mergeQuizStats(prevQuizStats, incoming.quizStats),
      quizPrefs: hasStoredQuizPrefs()
        ? prevQuizPrefs
        : sanitizeQuizPreferences(incoming.quizPrefs),
      theme: mergedTheme,
      skin: mergedSkin,
      detailAmbient: mergedAmbient,
      selectedVersionId: mergedVersionId,
      bossDefeatedIds: mergedBoss,
    }
  }

  try {
    const progressJson = JSON.stringify(nextData.progress)
    const teamsJson = JSON.stringify(nextData.teams)
    const quizStatsJson = JSON.stringify(nextData.quizStats)
    const quizPrefsJson = JSON.stringify(nextData.quizPrefs)
    const bossJson = JSON.stringify(nextData.bossDefeatedIds ?? [])
    const gameContextJson = JSON.stringify({
      selectedVersionId: nextData.selectedVersionId ?? null,
    })
    const appliedSkin = nextData.skin ?? getDefaultSkinForPolarity(nextData.theme)
    const appliedAmbient = nextData.detailAmbient ?? 'soft'

    // 显式写入本地存储：任一写入抛出配额或权限异常时立即进入回滚
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(BACKUP_STORAGE_KEYS.progress, progressJson)
      window.localStorage.setItem(BACKUP_STORAGE_KEYS.teams, teamsJson)
      window.localStorage.setItem(BACKUP_STORAGE_KEYS.quizStats, quizStatsJson)
      window.localStorage.setItem(BACKUP_STORAGE_KEYS.quizPrefs, quizPrefsJson)
      window.localStorage.setItem(BACKUP_STORAGE_KEYS.theme, nextData.theme)
      window.localStorage.setItem(BACKUP_STORAGE_KEYS.skin, appliedSkin)
      window.localStorage.setItem(BACKUP_STORAGE_KEYS.detailAmbient, appliedAmbient)
      window.localStorage.setItem(BACKUP_STORAGE_KEYS.gameContext, gameContextJson)
      if (mode === 'replace' && (!nextData.bossDefeatedIds || nextData.bossDefeatedIds.length === 0)) {
        window.localStorage.removeItem(BACKUP_STORAGE_KEYS.bossDefeated)
      } else if (nextData.bossDefeatedIds && nextData.bossDefeatedIds.length > 0) {
        window.localStorage.setItem(BACKUP_STORAGE_KEYS.bossDefeated, bossJson)
      }
    }

    // 触发所有存储模块的订阅通知与内存缓存刷新
    restoreProgress(nextData.progress)
    setSelectedGameVersion(nextData.selectedVersionId ?? null)
    syncGameContextFromStorage()
    syncTeamStoreFromStorage(teamsJson, prevRawStorage[BACKUP_STORAGE_KEYS.teams] ?? null)
    dispatchStorageSyncEvent(
      BACKUP_STORAGE_KEYS.quizStats,
      quizStatsJson,
      prevRawStorage[BACKUP_STORAGE_KEYS.quizStats] ?? null,
    )
    dispatchStorageSyncEvent(
      BACKUP_STORAGE_KEYS.quizPrefs,
      quizPrefsJson,
      prevRawStorage[BACKUP_STORAGE_KEYS.quizPrefs] ?? null,
    )
    dispatchStorageSyncEvent(
      BACKUP_STORAGE_KEYS.bossDefeated,
      nextData.bossDefeatedIds && nextData.bossDefeatedIds.length > 0 ? bossJson : null,
      prevRawStorage[BACKUP_STORAGE_KEYS.bossDefeated] ?? null,
    )
    dispatchStorageSyncEvent(
      BACKUP_STORAGE_KEYS.gameContext,
      gameContextJson,
      prevRawStorage[BACKUP_STORAGE_KEYS.gameContext] ?? null,
    )
    applySkin(appliedSkin)
    setDetailAmbientMode(appliedAmbient)

    return {
      ok: true,
      mode,
      summary: summarizeBackupData(nextData),
      appliedAt: new Date().toISOString(),
    }
  } catch (err) {
    // 任意异常立即回滚至事务前完整状态
    restoreRawStorageSnapshot(prevRawStorage)
    try {
      restoreProgress(prevProgress)
    } catch {
      // 忽略二次错误
    }
    try {
      syncGameContextFromStorage()
    } catch {
      // 忽略二次错误
    }
    try {
      syncTeamStoreFromStorage(prevRawStorage[BACKUP_STORAGE_KEYS.teams] ?? null, null)
    } catch {
      // 忽略二次错误
    }
    try {
      dispatchStorageSyncEvent(
        BACKUP_STORAGE_KEYS.quizStats,
        prevRawStorage[BACKUP_STORAGE_KEYS.quizStats] ?? null,
        null,
      )
      dispatchStorageSyncEvent(
        BACKUP_STORAGE_KEYS.quizPrefs,
        prevRawStorage[BACKUP_STORAGE_KEYS.quizPrefs] ?? null,
        null,
      )
      dispatchStorageSyncEvent(
        BACKUP_STORAGE_KEYS.bossDefeated,
        prevRawStorage[BACKUP_STORAGE_KEYS.bossDefeated] ?? null,
        null,
      )
      dispatchStorageSyncEvent(
        BACKUP_STORAGE_KEYS.gameContext,
        prevRawStorage[BACKUP_STORAGE_KEYS.gameContext] ?? null,
        null,
      )
    } catch {
      // 忽略二次错误
    }
    try {
      applySkin(prevSkin)
      setDetailAmbientMode(prevDetailAmbient)
    } catch {
      // 忽略二次错误
    }

    const message =
      err instanceof Error && err.message
        ? `恢复存档时发生异常（${err.message}），已自动回滚至导入前状态。`
        : '恢复存档时发生未知存储异常，已自动回滚至导入前状态。'

    return {
      ok: false,
      error: message,
      rolledBack: true,
    }
  }
}
