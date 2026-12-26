import { useSyncExternalStore } from 'react'
import { buildRecommendedMovesForEntry, pickBestAbility, pickDefaultItemForEntry } from './teamBuilderEngine.ts'
import type { BattleRosterEntry, MoveDictLike, MoveLearnsetLike } from '../types/battle.ts'
import type { CustomTeamsStoreState, SavedTeam, TeamMemberSlot, TeamTemplate } from '../types/team.ts'

const STORAGE_KEY = 'pokedex-custom-teams-v1'
const MAX_TEAMS = 24
const SHARE_PREFIX = 'PKT1:'

type Listener = () => void
const listeners = new Set<Listener>()
let cachedState: CustomTeamsStoreState | null = null

function createId(): string {
  return `team_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

function emptyMembers(): Array<TeamMemberSlot | null> {
  return [null, null, null, null, null, null]
}

function createEmptyTeam(name = '我的冠军阵容 1'): SavedTeam {
  return {
    id: createId(),
    name,
    members: emptyMembers(),
    sourceTemplateId: null,
    updatedAt: Date.now(),
  }
}

const DEFAULT_STATE_SEED: CustomTeamsStoreState = {
  version: 1,
  activeTeamId: 'team_default',
  teams: [
    {
      id: 'team_default',
      name: '我的冠军阵容 1',
      members: [null, null, null, null, null, null],
      sourceTemplateId: null,
      updatedAt: 0,
    },
  ],
}

function sanitizeSlot(raw: unknown): TeamMemberSlot | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.entryKey !== 'string' || !/^\d+:.+$/.test(r.entryKey.trim())) return null
  const moves = Array.isArray(r.moves)
    ? Array.from(new Set(r.moves.filter((m): m is string => typeof m === 'string' && m.trim().length > 0).map((m) => m.trim()))).slice(0, 4)
    : []
  return {
    entryKey: r.entryKey.trim(),
    ability: typeof r.ability === 'string' && r.ability.trim() ? r.ability.trim() : null,
    moves,
    item: typeof r.item === 'string' && r.item.trim() ? r.item.trim() : null,
    roleLabel: typeof r.roleLabel === 'string' && r.roleLabel.trim() ? r.roleLabel.trim().slice(0, 16) : undefined,
    reason: typeof r.reason === 'string' && r.reason.trim() ? r.reason.trim().slice(0, 120) : undefined,
    locked: Boolean(r.locked),
  }
}

function sanitizeTargetGen(raw: unknown): number | null | undefined {
  if (raw === null) return null
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= 9) return raw
  return undefined
}

function sanitizeTeam(raw: unknown, fallbackIdx: number): SavedTeam | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `team_restored_${fallbackIdx}`
  const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 28) : `我的队伍 ${fallbackIdx + 1}`
  const rawMembers = Array.isArray(r.members) ? r.members : []
  const members: Array<TeamMemberSlot | null> = emptyMembers()
  for (let i = 0; i < 6; i += 1) {
    members[i] = sanitizeSlot(rawMembers[i])
  }
  const targetGen = sanitizeTargetGen(r.targetGen)
  return {
    id,
    name,
    members,
    sourceTemplateId: typeof r.sourceTemplateId === 'string' ? r.sourceTemplateId : null,
    targetGen,
    nativeGenOnly: typeof r.nativeGenOnly === 'boolean' ? r.nativeGenOnly : undefined,
    updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : Date.now(),
    notes: typeof r.notes === 'string' ? r.notes.slice(0, 200) : undefined,
  }
}

function readFromStorage(): CustomTeamsStoreState {
  if (typeof window === 'undefined') return DEFAULT_STATE_SEED
  try {
    const text = window.localStorage.getItem(STORAGE_KEY)
    if (!text) return DEFAULT_STATE_SEED
    const parsed = JSON.parse(text) as Partial<CustomTeamsStoreState>
    const teams: SavedTeam[] = []
    if (Array.isArray(parsed.teams)) {
      parsed.teams.slice(0, MAX_TEAMS).forEach((item, idx) => {
        const clean = sanitizeTeam(item, idx)
        if (clean) teams.push(clean)
      })
    }
    if (teams.length === 0) return DEFAULT_STATE_SEED
    const activeTeamId = teams.some((t) => t.id === parsed.activeTeamId)
      ? parsed.activeTeamId!
      : teams[0].id
    return {
      version: 1,
      activeTeamId,
      teams,
    }
  } catch {
    return DEFAULT_STATE_SEED
  }
}

function commit(next: CustomTeamsStoreState) {
  cachedState = next
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // 忽略配额异常
    }
  }
  for (const listener of listeners) listener()
}

export function getCustomTeamsSnapshot(): CustomTeamsStoreState {
  if (cachedState === null) {
    cachedState = readFromStorage()
  }
  return cachedState
}

export function subscribeCustomTeams(listener: Listener): () => void {
  listeners.add(listener)
  if (typeof window !== 'undefined') {
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) {
        cachedState = readFromStorage()
        listener()
      }
    }
    window.addEventListener('storage', onStorage)
    return () => {
      listeners.delete(listener)
      window.removeEventListener('storage', onStorage)
    }
  }
  return () => listeners.delete(listener)
}

export function getActiveTeam(state: CustomTeamsStoreState = getCustomTeamsSnapshot()): SavedTeam {
  return state.teams.find((t) => t.id === state.activeTeamId) ?? state.teams[0]
}

function updateActiveTeam(updater: (team: SavedTeam) => SavedTeam): SavedTeam {
  const prev = getCustomTeamsSnapshot()
  const active = getActiveTeam(prev)
  const updated = { ...updater(active), updatedAt: Date.now() }
  const nextTeams = prev.teams.map((t) => (t.id === active.id ? updated : t))
  commit({
    ...prev,
    activeTeamId: updated.id,
    teams: nextTeams,
  })
  return updated
}

export function setActiveTeam(teamId: string): void {
  const prev = getCustomTeamsSnapshot()
  if (!prev.teams.some((t) => t.id === teamId)) return
  commit({ ...prev, activeTeamId: teamId })
}

export function createTeam(
  name?: string,
  members?: Array<TeamMemberSlot | null>,
  sourceTemplateId?: string | null,
  genConfig?: { targetGen?: number | null; nativeGenOnly?: boolean },
): SavedTeam {
  const prev = getCustomTeamsSnapshot()
  const cleanMembers: Array<TeamMemberSlot | null> = emptyMembers()
  if (members) {
    for (let i = 0; i < 6; i += 1) cleanMembers[i] = members[i] ? { ...members[i]! } : null
  }
  const nextTeam: SavedTeam = {
    ...createEmptyTeam(name?.trim() || `我的冠军阵容 ${prev.teams.length + 1}`),
    members: cleanMembers,
    sourceTemplateId: sourceTemplateId ?? null,
    targetGen: genConfig?.targetGen,
    nativeGenOnly: genConfig?.nativeGenOnly,
    updatedAt: Date.now(),
  }
  const nextTeams = [...prev.teams, nextTeam].slice(-MAX_TEAMS)
  commit({
    version: 1,
    activeTeamId: nextTeam.id,
    teams: nextTeams,
  })
  return nextTeam
}

export function renameActiveTeam(name: string): void {
  const trimmed = name.trim().slice(0, 28)
  if (!trimmed) return
  updateActiveTeam((t) => ({ ...t, name: trimmed }))
}

export function deleteTeam(teamId: string): void {
  const prev = getCustomTeamsSnapshot()
  const remaining = prev.teams.filter((t) => t.id !== teamId)
  if (remaining.length === 0) {
    const fresh = createEmptyTeam('我的冠军阵容 1')
    commit({ version: 1, activeTeamId: fresh.id, teams: [fresh] })
    return
  }
  const activeTeamId = prev.activeTeamId === teamId ? remaining[0].id : prev.activeTeamId
  commit({ version: 1, activeTeamId, teams: remaining })
}

export function replaceActiveTeamMembers(
  members: ReadonlyArray<TeamMemberSlot | null>,
  options?: {
    name?: string
    sourceTemplateId?: string | null
    targetGen?: number | null
    nativeGenOnly?: boolean
  },
): SavedTeam {
  const nextMembers: Array<TeamMemberSlot | null> = emptyMembers()
  for (let i = 0; i < 6; i += 1) {
    nextMembers[i] = members[i] ? { ...members[i]!, moves: [...members[i]!.moves] } : null
  }
  return updateActiveTeam((t) => ({
    ...t,
    name: options?.name ? options.name.slice(0, 28) : t.name,
    sourceTemplateId: options?.sourceTemplateId !== undefined ? options.sourceTemplateId : t.sourceTemplateId,
    targetGen: options?.targetGen !== undefined ? options.targetGen : t.targetGen,
    nativeGenOnly: options?.nativeGenOnly !== undefined ? options.nativeGenOnly : t.nativeGenOnly,
    members: nextMembers,
  }))
}

export function updateActiveTeamGenConfig(
  targetGen: number | null | undefined,
  nativeGenOnly?: boolean,
): void {
  updateActiveTeam((t) => ({
    ...t,
    targetGen,
    nativeGenOnly: nativeGenOnly !== undefined ? nativeGenOnly : t.nativeGenOnly,
  }))
}

export function applyTemplateToActiveTeam(template: TeamTemplate): SavedTeam {
  const slots: TeamMemberSlot[] = template.members.map((m, idx) => ({
    entryKey: m.entryKey,
    ability: m.ability,
    moves: [...m.moves],
    item: m.item,
    roleLabel: m.roleLabel,
    reason: m.reason,
    locked: idx === 0,
  }))
  return replaceActiveTeamMembers(slots, {
    name: template.name.slice(0, 24),
    sourceTemplateId: template.id,
  })
}

export function setTeamSlot(slotIndex: number, slot: TeamMemberSlot | null): void {
  if (slotIndex < 0 || slotIndex >= 6) return
  updateActiveTeam((t) => {
    const next = [...t.members]
    next[slotIndex] = slot ? { ...slot, moves: [...slot.moves] } : null
    return { ...t, members: next }
  })
}

export function clearActiveTeam(): void {
  updateActiveTeam((t) => ({
    ...t,
    members: emptyMembers(),
    sourceTemplateId: null,
  }))
}

export function swapTeamSlots(idxA: number, idxB: number): void {
  if (idxA < 0 || idxA >= 6 || idxB < 0 || idxB >= 6 || idxA === idxB) return
  updateActiveTeam((t) => {
    const next = [...t.members]
    const tmp = next[idxA]
    next[idxA] = next[idxB]
    next[idxB] = tmp
    return { ...t, members: next }
  })
}

export function toggleSlotLocked(slotIndex: number): void {
  if (slotIndex < 0 || slotIndex >= 6) return
  updateActiveTeam((t) => {
    const cur = t.members[slotIndex]
    if (!cur) return t
    const next = [...t.members]
    next[slotIndex] = { ...cur, locked: !cur.locked }
    return { ...t, members: next }
  })
}

export function quickAddEntryToActiveTeam(
  entry: BattleRosterEntry,
  rosterMap?: ReadonlyMap<string, BattleRosterEntry> | null,
  movesMap?: ReadonlyMap<string, MoveDictLike> | null,
  learnsetData?: MoveLearnsetLike | null,
): { status: 'added' | 'exists' | 'full'; slotIndex: number; teamName: string } {
  const prev = getCustomTeamsSnapshot()
  const active = getActiveTeam(prev)

  const existsIdx = active.members.findIndex((s) => {
    if (!s) return false
    const speciesId = Number.parseInt(s.entryKey.split(':')[0] ?? '', 10)
    return speciesId === entry.id || s.entryKey === entry.key
  })
  if (existsIdx >= 0) {
    return { status: 'exists', slotIndex: existsIdx, teamName: active.name }
  }

  const emptyIdx = active.members.findIndex((s) => s === null)
  if (emptyIdx < 0) {
    return { status: 'full', slotIndex: -1, teamName: active.name }
  }

  const usedItems = new Set<string>()
  active.members.forEach((s) => {
    if (s?.item) usedItems.add(s.item)
  })
  const ability = pickBestAbility(entry)
  const moves =
    movesMap && learnsetData
      ? buildRecommendedMovesForEntry(entry, movesMap, learnsetData)
      : []
  const item = pickDefaultItemForEntry(entry, moves, ability, usedItems)

  // 防止传进来的 rosterMap 未使用报错，也确保键存在
  const keyToUse = rosterMap?.has(entry.key) ? entry.key : entry.key
  setTeamSlot(emptyIdx, {
    entryKey: keyToUse,
    ability,
    moves,
    item,
    roleLabel: '新入队打手',
    reason: '从克制与打手列表快速加入',
    locked: false,
  })
  return { status: 'added', slotIndex: emptyIdx, teamName: active.name }
}

// ---------------------------------------------------------------------------
// 中文分享文本 & 紧凑短码 (PKT1:) / JSON 导入导出
// ---------------------------------------------------------------------------

export function formatTeamAsChineseText(
  team: SavedTeam,
  rosterMap: ReadonlyMap<string, BattleRosterEntry>,
): string {
  const lines: string[] = [`【${team.name}】 · 冠军配队分享`]
  let idx = 1
  for (const slot of team.members) {
    if (!slot) continue
    const entry = rosterMap.get(slot.entryKey)
    const name = entry
      ? entry.isDefault || !entry.formName || entry.formName === entry.speciesName
        ? entry.speciesName
        : entry.formName.includes(entry.speciesName)
          ? entry.formName
          : `${entry.speciesName}（${entry.formName}）`
      : slot.entryKey
    const metaParts: string[] = []
    if (slot.roleLabel) metaParts.push(slot.roleLabel)
    if (slot.ability) metaParts.push(`特性：${slot.ability}`)
    if (slot.item) metaParts.push(`道具：${slot.item}`)
    lines.push(`${idx}. ${name}${metaParts.length > 0 ? `｜${metaParts.join('｜')}` : ''}`)
    if (slot.moves.length > 0) {
      lines.push(`   招式：${slot.moves.join(' / ')}`)
    }
    idx += 1
  }
  lines.push(`分享码：${encodeTeamShareCode(team)}`)
  return lines.join('\n')
}

function bytesToBase64Url(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0
    const triple = (a << 16) | (b << 8) | c
    out += alphabet[(triple >> 18) & 63]
    out += alphabet[(triple >> 12) & 63]
    if (i + 1 < bytes.length) out += alphabet[(triple >> 6) & 63]
    if (i + 2 < bytes.length) out += alphabet[triple & 63]
  }
  return out
}

function base64UrlToBytes(input: string): Uint8Array {
  const clean = input.replace(/[^A-Za-z0-9\-_]/g, '')
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
  const out: number[] = []
  let buffer = 0
  let bits = 0
  for (let i = 0; i < clean.length; i += 1) {
    const val = alphabet.indexOf(clean[i])
    if (val < 0) continue
    buffer = (buffer << 6) | val
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out.push((buffer >> bits) & 0xff)
    }
  }
  return new Uint8Array(out)
}

interface CompactTeamPayload {
  v: 1
  n: string
  m: Array<[string, string | null, string | null, string[], string | null, number] | null>
}

export function encodeTeamShareCode(team: SavedTeam): string {
  const payload: CompactTeamPayload = {
    v: 1,
    n: team.name.slice(0, 28),
    m: team.members.map((s) =>
      s
        ? [s.entryKey, s.ability, s.item, s.moves.slice(0, 4), s.roleLabel ?? null, s.locked ? 1 : 0]
        : null,
    ),
  }
  const json = JSON.stringify(payload)
  const bytes = new TextEncoder().encode(json)
  return `${SHARE_PREFIX}${bytesToBase64Url(bytes)}`
}

export function decodeTeamImport(
  rawInput: string,
  rosterMap: ReadonlyMap<string, BattleRosterEntry>,
): { ok: true; name: string; members: Array<TeamMemberSlot | null> } | { ok: false; error: string } {
  const trimmed = rawInput.trim()
  if (!trimmed) return { ok: false, error: '请先粘贴分享码或 JSON 内容。' }

  // 支持从多行分享文本中自动提取 PKT1:... 短码
  const codeMatch = trimmed.match(/PKT1:[A-Za-z0-9\-_]+/)
  if (codeMatch) {
    try {
      const encoded = codeMatch[0].slice(SHARE_PREFIX.length)
      const jsonText = new TextDecoder().decode(base64UrlToBytes(encoded))
      const payload = JSON.parse(jsonText) as CompactTeamPayload
      if (payload.v !== 1 || !Array.isArray(payload.m)) {
        return { ok: false, error: '分享码格式版本不支持。' }
      }
      const members: Array<TeamMemberSlot | null> = emptyMembers()
      let validCount = 0
      for (let i = 0; i < 6; i += 1) {
        const row = payload.m[i]
        if (!Array.isArray(row) || typeof row[0] !== 'string') continue
        if (!rosterMap.has(row[0])) continue
        members[i] = {
          entryKey: row[0],
          ability: typeof row[1] === 'string' && row[1] ? row[1] : null,
          item: typeof row[2] === 'string' && row[2] ? row[2] : null,
          moves: Array.isArray(row[3]) ? row[3].filter((m): m is string => typeof m === 'string').slice(0, 4) : [],
          roleLabel: typeof row[4] === 'string' && row[4] ? row[4] : undefined,
          locked: Boolean(row[5]),
        }
        validCount += 1
      }
      if (validCount === 0) return { ok: false, error: '分享码中未识别到有效宝可梦。' }
      return {
        ok: true,
        name: typeof payload.n === 'string' && payload.n.trim() ? payload.n.trim().slice(0, 28) : '导入的冠军阵容',
        members,
      }
    } catch {
      return { ok: false, error: '分享码解析失败，请确认粘贴完整。' }
    }
  }

  // 回退支持标准 JSON 格式导入
  try {
    const parsed = JSON.parse(trimmed) as Partial<SavedTeam>
    if (!Array.isArray(parsed.members)) {
      return { ok: false, error: '未检测到 PKT1: 分享码或有效队伍 JSON。' }
    }
    const members: Array<TeamMemberSlot | null> = emptyMembers()
    let validCount = 0
    for (let i = 0; i < 6; i += 1) {
      const slot = sanitizeSlot(parsed.members[i])
      if (slot && rosterMap.has(slot.entryKey)) {
        members[i] = slot
        validCount += 1
      }
    }
    if (validCount === 0) return { ok: false, error: 'JSON 中未包含有效宝可梦成员。' }
    return {
      ok: true,
      name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim().slice(0, 28) : '导入的冠军阵容',
      members,
    }
  } catch {
    return { ok: false, error: '无法识别输入内容，请粘贴完整 PKT1: 分享码或 JSON。' }
  }
}

export function useCustomTeams() {
  const state = useSyncExternalStore(
    subscribeCustomTeams,
    getCustomTeamsSnapshot,
    () => DEFAULT_STATE_SEED,
  )
  const activeTeam = getActiveTeam(state)
  return {
    state,
    teams: state.teams,
    activeTeam,
    activeTeamId: state.activeTeamId,
    filledCount: activeTeam.members.filter(Boolean).length,
    setActiveTeam,
    createTeam,
    renameActiveTeam,
    deleteTeam,
    replaceActiveTeamMembers,
    applyTemplateToActiveTeam,
    setTeamSlot,
    clearActiveTeam,
    swapTeamSlots,
    toggleSlotLocked,
  }
}
