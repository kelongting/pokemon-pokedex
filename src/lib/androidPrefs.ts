import { useSyncExternalStore } from 'react'
import { isAndroidApp } from './platform.ts'

export interface AndroidPrefsState {
  /** 默认 false（轻量 CSS 光学材质）；开启后在安卓端启用高清液态玻璃 */
  hdLiquidGlass: boolean
}

export const ANDROID_PREFS_STORAGE_KEY = 'pokedex-android-prefs-v1'

const DEFAULT_PREFS: AndroidPrefsState = Object.freeze({ hdLiquidGlass: false })

let cachedRaw: string | null | undefined = undefined
let cachedState: AndroidPrefsState = DEFAULT_PREFS
const listeners = new Set<() => void>()

function emitChange(): void {
  for (const listener of listeners) {
    listener()
  }
}

function parseRawPrefs(raw: string | null): AndroidPrefsState {
  if (!raw) return DEFAULT_PREFS
  try {
    const parsed = JSON.parse(raw) as Partial<AndroidPrefsState> | null
    if (parsed && typeof parsed === 'object' && parsed.hdLiquidGlass === true) {
      return { hdLiquidGlass: true }
    }
  } catch {
    // 损坏数据安全回退默认轻量材质
  }
  return DEFAULT_PREFS
}

function readStorageRaw(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null
  try {
    return window.localStorage.getItem(ANDROID_PREFS_STORAGE_KEY)
  } catch {
    return null
  }
}

export function getAndroidPrefsSnapshot(): AndroidPrefsState {
  const raw = readStorageRaw()
  if (cachedRaw === raw) {
    return cachedState
  }
  cachedRaw = raw
  const next = parseRawPrefs(raw)
  if (next.hdLiquidGlass === cachedState.hdLiquidGlass) {
    return cachedState
  }
  cachedState = next
  return cachedState
}

export function setAndroidHdLiquidGlass(enabled: boolean): AndroidPrefsState {
  const normalized = Boolean(enabled)
  const next: AndroidPrefsState = { hdLiquidGlass: normalized }
  const serialized = JSON.stringify(next)

  cachedState = next
  cachedRaw = serialized

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(ANDROID_PREFS_STORAGE_KEY, serialized)
    } catch {
      // 忽略受限存储
    }
  }

  syncAndroidGlassDomAttributes()
  emitChange()
  return cachedState
}

export function subscribeAndroidPrefs(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useAndroidPrefs(): AndroidPrefsState {
  return useSyncExternalStore(
    subscribeAndroidPrefs,
    getAndroidPrefsSnapshot,
    () => DEFAULT_PREFS,
  )
}

/** 安卓端且未开启高清开关时返回 true；Web/macOS 永远返回 false */
export function isLightweightGlassActive(): boolean {
  return isAndroidApp() && !getAndroidPrefsSnapshot().hdLiquidGlass
}

/** 同步写 document.documentElement.dataset.androidApp 与 dataset.glassMode ('lightweight'|'hd') */
export function syncAndroidGlassDomAttributes(): void {
  if (typeof document === 'undefined' || !document.documentElement) return
  const root = document.documentElement
  if (!isAndroidApp()) {
    delete root.dataset.androidApp
    delete root.dataset.glassMode
    return
  }
  root.dataset.androidApp = 'true'
  root.dataset.glassMode = getAndroidPrefsSnapshot().hdLiquidGlass ? 'hd' : 'lightweight'
}
