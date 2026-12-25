export interface TrainerProgressState {
  favorites: number[]
  seen: number[]
  caught: number[]
  compareIds: number[]
}

const STORAGE_KEY = 'pokedex-trainer-progress-v1'

const EMPTY_STATE: TrainerProgressState = {
  favorites: [],
  seen: [],
  caught: [],
  compareIds: [],
}

type Listener = () => void
const listeners = new Set<Listener>()
let cachedState: TrainerProgressState | null = null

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

function readFromStorage(): TrainerProgressState {
  if (typeof window === 'undefined') return EMPTY_STATE
  try {
    const text = window.localStorage.getItem(STORAGE_KEY)
    if (!text) return EMPTY_STATE
    const parsed = JSON.parse(text) as Partial<TrainerProgressState>
    return {
      favorites: sanitizeIds(parsed.favorites),
      seen: sanitizeIds(parsed.seen),
      caught: sanitizeIds(parsed.caught),
      compareIds: sanitizeIds(parsed.compareIds, 2),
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

export function toggleCompare(id: number): { added: boolean; replacedId?: number; compareIds: number[] } {
  const prev = getProgressSnapshot()
  if (prev.compareIds.includes(id)) {
    const nextIds = prev.compareIds.filter((x) => x !== id)
    commit({ ...prev, compareIds: nextIds })
    return { added: false, compareIds: nextIds }
  }
  if (prev.compareIds.length < 2) {
    const nextIds = [...prev.compareIds, id]
    commit({ ...prev, compareIds: nextIds })
    return { added: true, compareIds: nextIds }
  }
  const replacedId = prev.compareIds[1]
  const nextIds = [prev.compareIds[0], id]
  commit({ ...prev, compareIds: nextIds })
  return { added: true, replacedId, compareIds: nextIds }
}

export function setCompareSlot(slot: 0 | 1, id: number | null): void {
  const prev = getProgressSnapshot()
  const next: (number | null)[] = [prev.compareIds[0] ?? null, prev.compareIds[1] ?? null]
  next[slot] = id
  const compareIds = next.filter((x): x is number => typeof x === 'number' && Number.isInteger(x))
  commit({ ...prev, compareIds: Array.from(new Set(compareIds)).slice(0, 2) })
}

export function swapCompare(): void {
  const prev = getProgressSnapshot()
  if (prev.compareIds.length < 2) return
  commit({ ...prev, compareIds: [prev.compareIds[1], prev.compareIds[0]] })
}

export function clearCompare(): void {
  const prev = getProgressSnapshot()
  if (prev.compareIds.length === 0) return
  commit({ ...prev, compareIds: [] })
}

export function restoreProgress(snapshot: TrainerProgressState): void {
  commit({
    favorites: sanitizeIds(snapshot.favorites),
    seen: sanitizeIds(snapshot.seen),
    caught: sanitizeIds(snapshot.caught),
    compareIds: sanitizeIds(snapshot.compareIds, 2),
  })
}
