import type { LocationSourceContext } from '@/types/location'
import type { MoveMethodBucket } from '@/types/pokemon'

export type EncyclopediaKind = 'ability' | 'move' | 'item' | 'location' | 'wiki'
export type MoveDialogSortKey = 'ease' | 'stat' | 'id'

export interface EncyclopediaHistoryItem {
  kind: EncyclopediaKind
  name: string
  gen?: number | 'all'
  method?: MoveMethodBucket | 'all'
  sort?: MoveDialogSortKey
  filter?: string
  locationId?: string
  versionId?: string
  sourceContext?: LocationSourceContext
  itemQuery?: string
  wikiSlug?: string
}

/** 通过路由 location.state.resumeDialog 传给宝可梦详情页的回溯上下文 */
export type ResumeDialogState = EncyclopediaHistoryItem

export interface SharedMovesWorkshopSlot {
  id: string
  moveNames: string[]
  methodFilter: 'all' | 'noEgg' | 'easyOnly'
}

export interface SharedMovesWorkshopDraft {
  gen: number | 'all'
  slots: SharedMovesWorkshopSlot[]
  ability?: string
  type?: string
  eggGroup?: string
  onlyCaught?: boolean
  showSmeargle?: boolean
  sortBy?: 'ease' | 'id' | 'total' | 'spe' | 'atk' | 'spa'
}

export interface OpenAbilityEventDetail {
  name: string
  fromHistory?: boolean
  preserveHistory?: boolean
}

export interface OpenMoveEventDetail {
  name?: string
  id?: number
  gen?: number | 'all'
  method?: MoveMethodBucket | 'all'
  sort?: MoveDialogSortKey
  filter?: string
  pushHistory?: boolean
  fromHistory?: boolean
  preserveHistory?: boolean
}

export interface OpenItemEventDetail {
  nameOrId: string
  fromHistory?: boolean
  preserveHistory?: boolean
}

export interface OpenLocationEventDetail {
  locationId: string
  versionId?: string
  sourceContext?: LocationSourceContext
  fromHistory?: boolean
  preserveHistory?: boolean
}

export interface OpenWikiEventDetail {
  slug: string
  fromHistory?: boolean
  preserveHistory?: boolean
}

export const OPEN_ABILITY_DIALOG_EVENT = 'pokedex:open-ability-dialog'
export const OPEN_MOVE_DIALOG_EVENT = 'pokedex:open-move-dialog'
export const OPEN_ITEM_DIALOG_EVENT = 'pokedex:open-item-dialog'
export const OPEN_LOCATION_DIALOG_EVENT = 'pokedex:open-location-dialog'
export const OPEN_WIKI_DIALOG_EVENT = 'pokedex:open-wiki-dialog'
export const ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT = 'pokedex:encyclopedia-active-changed'

export const MOVES_DRAFT_STORAGE_KEY = 'pokedex:moves-workshop-draft'
export const MOVES_DRAFT_UPDATED_EVENT = 'pokedex:moves-draft-updated'
export const MAX_WORKSHOP_SLOTS = 6
const MAX_HISTORY_LENGTH = 10

// ---------------- 互斥切换与历史返回栈 ----------------

let historyStack: EncyclopediaHistoryItem[] = []
const historyListeners = new Set<() => void>()

function emitHistoryChange(): void {
  for (const listener of historyListeners) {
    listener()
  }
}

export function subscribeEncyclopediaHistory(listener: () => void): () => void {
  historyListeners.add(listener)
  return () => {
    historyListeners.delete(listener)
  }
}

export function getEncyclopediaHistorySnapshot(): EncyclopediaHistoryItem[] {
  return historyStack
}

export function peekEncyclopediaHistory(): EncyclopediaHistoryItem | null {
  return historyStack.length > 0 ? historyStack[historyStack.length - 1] : null
}

export function pushEncyclopediaHistory(item: EncyclopediaHistoryItem): void {
  const cleanName = item.name.trim()
  if (!cleanName) return
  const normalized: EncyclopediaHistoryItem = { ...item, name: cleanName }
  const top = peekEncyclopediaHistory()
  if (top && top.kind === normalized.kind && top.name === normalized.name) {
    historyStack = [...historyStack.slice(0, -1), normalized]
  } else {
    const next = [...historyStack, normalized]
    historyStack = next.length > MAX_HISTORY_LENGTH ? next.slice(next.length - MAX_HISTORY_LENGTH) : next
  }
  emitHistoryChange()
}

export function popEncyclopediaHistory(): EncyclopediaHistoryItem | null {
  if (historyStack.length === 0) return null
  const popped = historyStack[historyStack.length - 1]
  historyStack = historyStack.slice(0, -1)
  emitHistoryChange()
  return popped
}

export function clearEncyclopediaHistory(): void {
  if (historyStack.length === 0) return
  historyStack = []
  emitHistoryChange()
}

export function notifyEncyclopediaOpen(kind: EncyclopediaKind): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent<{ kind: EncyclopediaKind }>(ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT, {
      detail: { kind },
    }),
  )
}

export interface OpenAbilityBridgeOptions {
  pushFrom?: EncyclopediaHistoryItem
  clearHistory?: boolean
  fromHistory?: boolean
}

export function openAbilityFromBridge(name: string, options: OpenAbilityBridgeOptions = {}): void {
  const clean = name.trim()
  if (!clean || typeof window === 'undefined') return
  if (options.clearHistory) {
    clearEncyclopediaHistory()
  }
  if (options.pushFrom) {
    pushEncyclopediaHistory(options.pushFrom)
  }
  window.dispatchEvent(
    new CustomEvent<OpenAbilityEventDetail>(OPEN_ABILITY_DIALOG_EVENT, {
      detail: {
        name: clean,
        fromHistory: Boolean(options.fromHistory),
        preserveHistory: Boolean(options.pushFrom || options.fromHistory),
      },
    }),
  )
}

export interface OpenMoveBridgeOptions {
  gen?: number | 'all'
  method?: MoveMethodBucket | 'all'
  sort?: MoveDialogSortKey
  filter?: string
  pushFrom?: EncyclopediaHistoryItem
  clearHistory?: boolean
  fromHistory?: boolean
}

export function openMoveFromBridge(
  nameOrId: string | number,
  options: OpenMoveBridgeOptions = {},
): void {
  if (typeof window === 'undefined') return
  const detail: OpenMoveEventDetail = {
    gen: options.gen,
    method: options.method,
    sort: options.sort,
    filter: options.filter,
    fromHistory: Boolean(options.fromHistory),
    preserveHistory: Boolean(options.pushFrom || options.fromHistory),
  }
  if (typeof nameOrId === 'number' && Number.isFinite(nameOrId)) {
    detail.id = nameOrId
  } else {
    const clean = String(nameOrId ?? '').trim()
    if (!clean) return
    const asNum = /^\d+$/.test(clean) ? Number.parseInt(clean, 10) : NaN
    if (Number.isFinite(asNum) && asNum > 0) {
      detail.id = asNum
    } else {
      detail.name = clean
    }
  }
  if (options.clearHistory) {
    clearEncyclopediaHistory()
  }
  if (options.pushFrom) {
    pushEncyclopediaHistory(options.pushFrom)
  }
  window.dispatchEvent(new CustomEvent<OpenMoveEventDetail>(OPEN_MOVE_DIALOG_EVENT, { detail }))
}

export interface OpenItemBridgeOptions {
  pushFrom?: EncyclopediaHistoryItem
  clearHistory?: boolean
  fromHistory?: boolean
}

export function openItemFromBridge(
  nameOrId: string,
  options: OpenItemBridgeOptions = {},
): void {
  const clean = String(nameOrId ?? '').trim()
  if (!clean || typeof window === 'undefined') return
  if (options.clearHistory) {
    clearEncyclopediaHistory()
  }
  if (options.pushFrom) {
    pushEncyclopediaHistory(options.pushFrom)
  }
  window.dispatchEvent(
    new CustomEvent<OpenItemEventDetail>(OPEN_ITEM_DIALOG_EVENT, {
      detail: {
        nameOrId: clean,
        fromHistory: Boolean(options.fromHistory),
        preserveHistory: Boolean(options.pushFrom || options.fromHistory),
      },
    }),
  )
}

export interface OpenLocationBridgeOptions {
  versionId?: string
  sourceContext?: LocationSourceContext
  pushFrom?: EncyclopediaHistoryItem
  clearHistory?: boolean
  fromHistory?: boolean
}

export function openLocationFromBridge(
  locationId: string,
  options: OpenLocationBridgeOptions = {},
): void {
  const clean = String(locationId ?? '').trim()
  if (!clean || typeof window === 'undefined') return
  if (options.clearHistory) {
    clearEncyclopediaHistory()
  }
  if (options.pushFrom) {
    pushEncyclopediaHistory(options.pushFrom)
  }
  window.dispatchEvent(
    new CustomEvent<OpenLocationEventDetail>(OPEN_LOCATION_DIALOG_EVENT, {
      detail: {
        locationId: clean,
        versionId: options.versionId,
        sourceContext: options.sourceContext,
        fromHistory: Boolean(options.fromHistory),
        preserveHistory: Boolean(options.pushFrom || options.fromHistory),
      },
    }),
  )
}

export interface OpenWikiBridgeOptions {
  pushFrom?: EncyclopediaHistoryItem
  clearHistory?: boolean
  fromHistory?: boolean
}

export function openWikiFromBridge(
  slug: string,
  options: OpenWikiBridgeOptions = {},
): void {
  const clean = String(slug ?? '').trim()
  if (!clean || typeof window === 'undefined') return
  if (options.clearHistory) {
    clearEncyclopediaHistory()
  }
  if (options.pushFrom) {
    pushEncyclopediaHistory(options.pushFrom)
  }
  window.dispatchEvent(
    new CustomEvent<OpenWikiEventDetail>(OPEN_WIKI_DIALOG_EVENT, {
      detail: {
        slug: clean,
        fromHistory: Boolean(options.fromHistory),
        preserveHistory: Boolean(options.pushFrom || options.fromHistory),
      },
    }),
  )
}

export function goBackEncyclopedia(): EncyclopediaHistoryItem | null {
  const prev = popEncyclopediaHistory()
  if (!prev) return null
  if (prev.kind === 'ability') {
    openAbilityFromBridge(prev.name, { fromHistory: true })
  } else if (prev.kind === 'item') {
    openItemFromBridge(prev.itemQuery ?? prev.name, { fromHistory: true })
  } else if (prev.kind === 'location') {
    openLocationFromBridge(prev.locationId ?? prev.name, {
      versionId: prev.versionId,
      sourceContext: prev.sourceContext,
      fromHistory: true,
    })
  } else if (prev.kind === 'wiki') {
    openWikiFromBridge(prev.wikiSlug ?? prev.name, { fromHistory: true })
  } else {
    openMoveFromBridge(prev.name, {
      gen: prev.gen,
      method: prev.method,
      sort: prev.sort,
      filter: prev.filter,
      fromHistory: true,
    })
  }
  return prev
}

function sanitizeSourceContext(raw: unknown): LocationSourceContext | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const obj = raw as Record<string, unknown>
  if (obj.kind !== 'pokemon' && obj.kind !== 'item' && obj.kind !== 'tm') return undefined
  const idValid =
    (typeof obj.id === 'string' && obj.id.trim().length > 0) ||
    (typeof obj.id === 'number' && Number.isFinite(obj.id))
  if (!idValid || typeof obj.nameZh !== 'string' || !obj.nameZh.trim()) return undefined
  const ctx: LocationSourceContext = {
    kind: obj.kind,
    id: typeof obj.id === 'string' ? obj.id.trim() : (obj.id as number),
    nameZh: obj.nameZh.trim(),
  }
  if (typeof obj.versionId === 'string' && obj.versionId.trim()) {
    ctx.versionId = obj.versionId.trim()
  }
  if (typeof obj.versions === 'string' && obj.versions.trim()) {
    ctx.versions = obj.versions.trim()
  }
  if (typeof obj.gen === 'number' && obj.gen >= 1 && obj.gen <= 9) {
    ctx.gen = obj.gen
  }
  if (typeof obj.detailText === 'string' && obj.detailText.trim()) {
    ctx.detailText = obj.detailText.trim()
  }
  return ctx
}

export function parseResumeDialogState(state: unknown): ResumeDialogState | null {
  if (!state || typeof state !== 'object') return null
  const raw = (state as { resumeDialog?: unknown }).resumeDialog
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  if (
    item.kind !== 'ability' &&
    item.kind !== 'move' &&
    item.kind !== 'item' &&
    item.kind !== 'location' &&
    item.kind !== 'wiki'
  ) {
    return null
  }
  if (typeof item.name !== 'string' || !item.name.trim()) return null

  const out: ResumeDialogState = {
    kind: item.kind,
    name: item.name.trim(),
  }
  if (item.gen === 'all' || (typeof item.gen === 'number' && item.gen >= 1 && item.gen <= 9)) {
    out.gen = item.gen
  }
  if (
    item.method === 'all' ||
    item.method === 'levelUp' ||
    item.method === 'tm' ||
    item.method === 'egg' ||
    item.method === 'tutor' ||
    item.method === 'preEvo'
  ) {
    out.method = item.method
  }
  if (item.sort === 'ease' || item.sort === 'stat' || item.sort === 'id') {
    out.sort = item.sort
  }
  if (typeof item.filter === 'string') {
    out.filter = item.filter
  }
  if (typeof item.locationId === 'string' && item.locationId.trim()) {
    out.locationId = item.locationId.trim()
  }
  if (typeof item.versionId === 'string' && item.versionId.trim()) {
    out.versionId = item.versionId.trim()
  }
  if (typeof item.itemQuery === 'string' && item.itemQuery.trim()) {
    out.itemQuery = item.itemQuery.trim()
  }
  if (typeof item.wikiSlug === 'string' && item.wikiSlug.trim()) {
    out.wikiSlug = item.wikiSlug.trim()
  }
  const sourceContext = sanitizeSourceContext(item.sourceContext)
  if (sourceContext) {
    out.sourceContext = sourceContext
  }
  return out
}

// ---------------- 招式反查草稿读写桥接 ----------------

function makeSlotId(): string {
  return `slot-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

function sanitizeDraft(raw: unknown): SharedMovesWorkshopDraft | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const gen: number | 'all' =
    obj.gen === 'all'
      ? 'all'
      : typeof obj.gen === 'number' && obj.gen >= 1 && obj.gen <= 9
        ? Math.floor(obj.gen)
        : 9

  const rawSlots = Array.isArray(obj.slots) ? obj.slots : []
  const slots: SharedMovesWorkshopSlot[] = []
  for (const s of rawSlots) {
    if (slots.length >= MAX_WORKSHOP_SLOTS) break
    if (!s || typeof s !== 'object') continue
    const rec = s as Record<string, unknown>
    const names = Array.isArray(rec.moveNames)
      ? Array.from(
          new Set(
            rec.moveNames
              .filter((v): v is string => typeof v === 'string')
              .map((v) => v.trim())
              .filter(Boolean),
          ),
        )
      : []
    const methodFilter: SharedMovesWorkshopSlot['methodFilter'] =
      rec.methodFilter === 'noEgg' || rec.methodFilter === 'easyOnly' ? rec.methodFilter : 'all'
    slots.push({
      id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : makeSlotId(),
      moveNames: names,
      methodFilter,
    })
  }

  const draft: SharedMovesWorkshopDraft = { gen, slots }
  if (typeof obj.ability === 'string' && obj.ability.trim()) draft.ability = obj.ability.trim()
  if (typeof obj.type === 'string' && obj.type.trim()) draft.type = obj.type.trim()
  if (typeof obj.eggGroup === 'string' && obj.eggGroup.trim()) draft.eggGroup = obj.eggGroup.trim()
  if (typeof obj.onlyCaught === 'boolean') draft.onlyCaught = obj.onlyCaught
  if (typeof obj.showSmeargle === 'boolean') draft.showSmeargle = obj.showSmeargle
  if (
    obj.sortBy === 'ease' ||
    obj.sortBy === 'id' ||
    obj.sortBy === 'total' ||
    obj.sortBy === 'spe' ||
    obj.sortBy === 'atk' ||
    obj.sortBy === 'spa'
  ) {
    draft.sortBy = obj.sortBy
  }
  return draft
}

export function readSharedMovesDraft(): SharedMovesWorkshopDraft | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(MOVES_DRAFT_STORAGE_KEY)
    if (!raw) return null
    return sanitizeDraft(JSON.parse(raw))
  } catch {
    return null
  }
}

export function writeSharedMovesDraft(draft: SharedMovesWorkshopDraft): void {
  if (typeof window === 'undefined') return
  const safeSlots = draft.slots.slice(0, MAX_WORKSHOP_SLOTS)
  const payload: SharedMovesWorkshopDraft = { ...draft, slots: safeSlots }
  try {
    window.sessionStorage.setItem(MOVES_DRAFT_STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // 忽略隐身模式/配额满导致的写入异常
  }
  window.dispatchEvent(new CustomEvent(MOVES_DRAFT_UPDATED_EVENT))
}

export function getSharedDraftMoveCount(draft?: SharedMovesWorkshopDraft | null): number {
  const target = draft === undefined ? readSharedMovesDraft() : draft
  if (!target) return 0
  return target.slots.reduce((sum, slot) => sum + slot.moveNames.length, 0)
}

export function appendMoveToDraft(
  moveName: string,
  mode: 'newSlot' | 'mergeLast' | 'replaceAll',
  gen?: number | 'all',
): SharedMovesWorkshopDraft {
  const clean = moveName.trim()
  const existing = readSharedMovesDraft()
  const hasExistingMoves = Boolean(existing?.slots.some((s) => s.moveNames.length > 0))
  const nextGen: number | 'all' =
    mode === 'replaceAll' || !hasExistingMoves
      ? (gen ?? existing?.gen ?? 9)
      : (existing?.gen ?? gen ?? 9)

  if (!clean) {
    const fallback: SharedMovesWorkshopDraft = existing ?? { gen: nextGen, slots: [] }
    return fallback
  }

  let nextDraft: SharedMovesWorkshopDraft
  if (mode === 'replaceAll' || !existing || existing.slots.length === 0) {
    nextDraft = {
      gen: nextGen,
      slots: [{ id: makeSlotId(), moveNames: [clean], methodFilter: 'all' }],
    }
  } else if (mode === 'mergeLast') {
    const slots = existing.slots.map((s) => ({ ...s, moveNames: [...s.moveNames] }))
    const last = slots[slots.length - 1]
    if (!last.moveNames.includes(clean)) {
      last.moveNames.push(clean)
    }
    nextDraft = { ...existing, gen: nextGen, slots }
  } else {
    // newSlot：若存在空槽则优先复用；否则未满 6 槽追加新槽；已满 6 槽则合并进末尾槽避免丢失
    const slots = existing.slots.map((s) => ({ ...s, moveNames: [...s.moveNames] }))
    const emptyIdx = slots.findIndex((s) => s.moveNames.length === 0)
    if (emptyIdx >= 0) {
      slots[emptyIdx].moveNames.push(clean)
    } else if (slots.length < MAX_WORKSHOP_SLOTS) {
      slots.push({ id: makeSlotId(), moveNames: [clean], methodFilter: 'all' })
    } else {
      const last = slots[slots.length - 1]
      if (!last.moveNames.includes(clean)) {
        last.moveNames.push(clean)
      }
    }
    nextDraft = { ...existing, gen: nextGen, slots }
  }

  writeSharedMovesDraft(nextDraft)
  return nextDraft
}
