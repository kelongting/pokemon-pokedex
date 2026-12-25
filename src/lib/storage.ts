export type CompareFormsTuple = [string | null, string | null]

export interface TrainerProgressState {
  favorites: number[]
  seen: number[]
  caught: number[]
  compareIds: number[]
  compareForms: CompareFormsTuple
}

const STORAGE_KEY = 'pokedex-trainer-progress-v1'

const EMPTY_STATE: TrainerProgressState = {
  favorites: [],
  seen: [],
  caught: [],
  compareIds: [],
  compareForms: [null, null],
}

type Listener = () => void
const listeners = new Set<Listener>()
let cachedState: TrainerProgressState | null = null

function normalizeFormKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed === 'default') return null
  return trimmed
}

function sanitizeIds(raw: unknown, maxLen?: number): number[] {
  if (!Array.isArray(raw)) return []
  const unique = new Set<number>()
  for (const item of raw) {
    const n = typeof item === 'number' ? item : Number(item)
    if (Number.isInteger(n) && n >= 1 && n <= 10000) {
      unique.add(n)
    }
  }
  const arr = Array.from(unique)
  return maxLen ? arr.slice(0, maxLen) : arr
}

function sanitizeCompareSlots(
  rawIds: unknown,
  rawForms: unknown,
): { compareIds: number[]; compareForms: CompareFormsTuple } {
  if (!Array.isArray(rawIds)) {
    return { compareIds: [], compareForms: [null, null] }
  }
  const formsArr = Array.isArray(rawForms) ? rawForms : []
  const compareIds: number[] = []
  const forms: Array<string | null> = []

  for (let i = 0; i < rawIds.length && compareIds.length < 2; i += 1) {
    const item = rawIds[i]
    const n = typeof item === 'number' ? item : Number(item)
    if (!Number.isInteger(n) || n < 1 || n > 10000) continue
    const formKey = normalizeFormKey(formsArr[i])
    compareIds.push(n)
    forms.push(formKey)
  }

  return {
    compareIds,
    compareForms: [forms[0] ?? null, forms[1] ?? null],
  }
}

function readFromStorage(): TrainerProgressState {
  if (typeof window === 'undefined') return EMPTY_STATE
  try {
    const text = window.localStorage.getItem(STORAGE_KEY)
    if (!text) return EMPTY_STATE
    const parsed = JSON.parse(text) as Partial<TrainerProgressState>
    const compare = sanitizeCompareSlots(parsed.compareIds, parsed.compareForms)
    return {
      favorites: sanitizeIds(parsed.favorites),
      seen: sanitizeIds(parsed.seen),
      caught: sanitizeIds(parsed.caught),
      compareIds: compare.compareIds,
      compareForms: compare.compareForms,
    }
  } catch {
    return EMPTY_STATE
  }
}

function commit(next: TrainerProgressState) {
  cachedState = next
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // 忽略存储配额异常
    }
  }
  for (const listener of listeners) listener()
}

export function getProgressSnapshot(): TrainerProgressState {
  if (cachedState === null) {
    cachedState = readFromStorage()
  }
  return cachedState
}

export function subscribeProgress(listener: Listener): () => void {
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

export function toggleFavorite(id: number): boolean {
  const prev = getProgressSnapshot()
  const exists = prev.favorites.includes(id)
  const favorites = exists ? prev.favorites.filter((x) => x !== id) : [...prev.favorites, id]
  commit({ ...prev, favorites })
  return !exists
}

export function toggleSeen(id: number): boolean {
  const prev = getProgressSnapshot()
  const exists = prev.seen.includes(id)
  if (exists) {
    // 取消已遇见时同时取消已收服，保持状态一致
    commit({
      ...prev,
      seen: prev.seen.filter((x) => x !== id),
      caught: prev.caught.filter((x) => x !== id),
    })
    return false
  }
  commit({ ...prev, seen: [...prev.seen, id] })
  return true
}

export function markSeen(id: number): void {
  const prev = getProgressSnapshot()
  if (prev.seen.includes(id)) return
  commit({ ...prev, seen: [...prev.seen, id] })
}

export function toggleCaught(id: number): boolean {
  const prev = getProgressSnapshot()
  const exists = prev.caught.includes(id)
  if (exists) {
    commit({ ...prev, caught: prev.caught.filter((x) => x !== id) })
    return false
  }
  const seen = prev.seen.includes(id) ? prev.seen : [...prev.seen, id]
  commit({ ...prev, seen, caught: [...prev.caught, id] })
  return true
}

export function toggleCompare(
  id: number,
  formKey?: string | null,
): {
  added: boolean
  replacedId?: number
  compareIds: number[]
  compareForms: CompareFormsTuple
} {
  const prev = getProgressSnapshot()
  const hasExplicitForm = formKey !== undefined
  const normForm = normalizeFormKey(formKey)

  const matchIndex = prev.compareIds.findIndex((x, idx) =>
    hasExplicitForm ? x === id && prev.compareForms[idx] === normForm : x === id,
  )

  if (matchIndex >= 0) {
    const nextIds: number[] = []
    const nextForms: Array<string | null> = []
    for (let i = 0; i < prev.compareIds.length; i += 1) {
      const shouldRemove = hasExplicitForm
        ? prev.compareIds[i] === id && prev.compareForms[i] === normForm
        : prev.compareIds[i] === id
      if (!shouldRemove) {
        nextIds.push(prev.compareIds[i])
        nextForms.push(prev.compareForms[i] ?? null)
      }
    }
    const compareForms: CompareFormsTuple = [nextForms[0] ?? null, nextForms[1] ?? null]
    commit({ ...prev, compareIds: nextIds, compareForms })
    return { added: false, compareIds: nextIds, compareForms }
  }

  if (prev.compareIds.length < 2) {
    const nextIds = [...prev.compareIds, id]
    const compareForms: CompareFormsTuple =
      prev.compareIds.length === 0
        ? [normForm, null]
        : [prev.compareForms[0] ?? null, normForm]
    commit({ ...prev, compareIds: nextIds, compareForms })
    return { added: true, compareIds: nextIds, compareForms }
  }

  const replacedId = prev.compareIds[1]
  const nextIds = [prev.compareIds[0], id]
  const compareForms: CompareFormsTuple = [prev.compareForms[0] ?? null, normForm]
  commit({ ...prev, compareIds: nextIds, compareForms })
  return { added: true, replacedId, compareIds: nextIds, compareForms }
}

export function setCompareSlot(
  slot: 0 | 1,
  id: number | null,
  formKey?: string | null,
): void {
  const prev = getProgressSnapshot()
  const slots: Array<{ id: number; formKey: string | null } | null> = [
    prev.compareIds[0] !== undefined
      ? { id: prev.compareIds[0], formKey: prev.compareForms[0] ?? null }
      : null,
    prev.compareIds[1] !== undefined
      ? { id: prev.compareIds[1], formKey: prev.compareForms[1] ?? null }
      : null,
  ]
  if (typeof id === 'number' && Number.isInteger(id) && id >= 1 && id <= 10000) {
    slots[slot] = { id, formKey: normalizeFormKey(formKey) }
  } else {
    slots[slot] = null
  }
  const valid = slots.filter(
    (x): x is { id: number; formKey: string | null } => x !== null,
  )
  const compareIds = valid.map((x) => x.id)
  const compareForms: CompareFormsTuple = [
    valid[0]?.formKey ?? null,
    valid[1]?.formKey ?? null,
  ]
  commit({ ...prev, compareIds, compareForms })
}

export function setCompareForm(slot: 0 | 1, formKey: string | null): void {
  const prev = getProgressSnapshot()
  if (prev.compareIds[slot] === undefined) return
  const nextForms: CompareFormsTuple = [
    prev.compareForms[0] ?? null,
    prev.compareForms[1] ?? null,
  ]
  nextForms[slot] = normalizeFormKey(formKey)
  commit({ ...prev, compareForms: nextForms })
}

export function swapCompare(): void {
  const prev = getProgressSnapshot()
  if (prev.compareIds.length < 2) return
  commit({
    ...prev,
    compareIds: [prev.compareIds[1], prev.compareIds[0]],
    compareForms: [prev.compareForms[1] ?? null, prev.compareForms[0] ?? null],
  })
}

export function clearCompare(): void {
  const prev = getProgressSnapshot()
  if (prev.compareIds.length === 0) return
  commit({ ...prev, compareIds: [], compareForms: [null, null] })
}

export function restoreProgress(snapshot: Partial<TrainerProgressState>): void {
  const compare = sanitizeCompareSlots(snapshot.compareIds, snapshot.compareForms)
  commit({
    favorites: sanitizeIds(snapshot.favorites),
    seen: sanitizeIds(snapshot.seen),
    caught: sanitizeIds(snapshot.caught),
    compareIds: compare.compareIds,
    compareForms: compare.compareForms,
  })
}
