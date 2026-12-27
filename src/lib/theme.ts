import {
  DEFAULT_DARK_SKIN,
  DEFAULT_LIGHT_SKIN,
  getDefaultSkinForPolarity,
  getSkinDefinition,
  isValidSkinId,
  type DetailAmbientMode,
  type SkinDefinition,
  type SkinId,
  type ThemePolarity,
} from './skins.ts'

export type ThemeMode = ThemePolarity

export const THEME_STORAGE_KEY = 'pokedex-theme'
export const SKIN_STORAGE_KEY = 'pokedex-skin'
export const LAST_LIGHT_SKIN_KEY = 'pokedex-last-light-skin'
export const LAST_DARK_SKIN_KEY = 'pokedex-last-dark-skin'
export const DETAIL_AMBIENT_STORAGE_KEY = 'pokedex-detail-ambient'

export const LIGHT_GLASS_SURFACE = getSkinDefinition(DEFAULT_LIGHT_SKIN).glassSurfaceHex
export const DARK_GLASS_SURFACE = getSkinDefinition(DEFAULT_DARK_SKIN).glassSurfaceHex

export interface DetailAmbientColors {
  primaryHex: string
  secondaryHex: string
  primaryGlow: string
  secondaryGlow: string
}

type Listener = () => void
const listeners = new Set<Listener>()

let currentSkinId: SkinId = DEFAULT_LIGHT_SKIN
let lastLightSkinId: SkinId = DEFAULT_LIGHT_SKIN
let lastDarkSkinId: SkinId = DEFAULT_DARK_SKIN
let currentDetailAmbient: DetailAmbientMode = 'soft'
let initialized = false
let ambientInitialized = false

function readStorageItem(key: string): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorageItem(key: string, value: string): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // 忽略受限存储
  }
}

function readPreferredForPolarityFromStorage(polarity: ThemePolarity): SkinId {
  const key = polarity === 'dark' ? LAST_DARK_SKIN_KEY : LAST_LIGHT_SKIN_KEY
  const raw = readStorageItem(key)
  if (isValidSkinId(raw) && getSkinDefinition(raw).polarity === polarity) {
    return raw
  }
  return getDefaultSkinForPolarity(polarity)
}

function readInitialSkin(): SkinId {
  if (typeof window === 'undefined') return DEFAULT_LIGHT_SKIN

  const savedLight = readStorageItem(LAST_LIGHT_SKIN_KEY)
  if (isValidSkinId(savedLight) && getSkinDefinition(savedLight).polarity === 'light') {
    lastLightSkinId = savedLight
  } else {
    lastLightSkinId = DEFAULT_LIGHT_SKIN
  }

  const savedDark = readStorageItem(LAST_DARK_SKIN_KEY)
  if (isValidSkinId(savedDark) && getSkinDefinition(savedDark).polarity === 'dark') {
    lastDarkSkinId = savedDark
  } else {
    lastDarkSkinId = DEFAULT_DARK_SKIN
  }

  const savedSkin = readStorageItem(SKIN_STORAGE_KEY)
  if (isValidSkinId(savedSkin)) {
    const def = getSkinDefinition(savedSkin)
    if (def.polarity === 'dark') lastDarkSkinId = def.id
    else lastLightSkinId = def.id
    return def.id
  }

  const savedTheme = readStorageItem(THEME_STORAGE_KEY)
  if (savedTheme === 'dark') return lastDarkSkinId
  if (savedTheme === 'light') return lastLightSkinId

  if (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return lastDarkSkinId
  }
  return lastLightSkinId
}

function readInitialDetailAmbient(): DetailAmbientMode {
  const raw = readStorageItem(DETAIL_AMBIENT_STORAGE_KEY)
  if (raw === 'off' || raw === 'soft') return raw
  return 'soft'
}

function syncSkinToDom(skin: SkinDefinition): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.dataset.theme = skin.polarity
  root.dataset.skin = skin.id
  root.classList.toggle('dark', skin.polarity === 'dark')

  // 移除旧的 skin-* 类并写入唯一新 skin-* 类，同步唤醒三处 MutationObserver 与 dom-snapshot SVG 缓存
  // 兼容极简测试 Mock（可能未实现 classList.forEach / classList.add / classList.remove）
  if (typeof root.classList?.forEach === 'function') {
    const toRemove: string[] = []
    root.classList.forEach((cls) => {
      if (cls.startsWith('skin-') && cls !== `skin-${skin.id}`) {
        toRemove.push(cls)
      }
    })
    for (const cls of toRemove) {
      root.classList.remove(cls)
    }
  }
  root.classList?.add?.(`skin-${skin.id}`)

  // 严格写入 6 位 #hex，兼容纯 Canvas 玻璃控件 runtime.ts
  root.style.setProperty('--glass-surface', skin.glassSurfaceHex)
  root.style.setProperty('--dex-page-backdrop', skin.pageBackdropHex)
  root.style.setProperty('--dex-chassis-deep', skin.chassisDeepHex)
}

function syncDetailAmbientToDom(mode: DetailAmbientMode): void {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.detailAmbient = mode
}

function syncElectronAppearance(skin: SkinDefinition): void {
  if (typeof window === 'undefined') return
  window.electronAPI?.syncAppearance?.({
    windowBgHex: skin.windowBgHex,
    polarity: skin.polarity,
  })
}

function notifyListeners(): void {
  for (const listener of listeners) listener()
}

export function getSkinSnapshot(): SkinId {
  if (!initialized && typeof window !== 'undefined') {
    initialized = true
    currentSkinId = readInitialSkin()
  }
  return currentSkinId
}

export function getSkinDefinitionSnapshot(): SkinDefinition {
  return getSkinDefinition(getSkinSnapshot())
}

export function getThemeSnapshot(): ThemeMode {
  return getSkinDefinitionSnapshot().polarity
}

export function getDetailAmbientSnapshot(): DetailAmbientMode {
  if (!ambientInitialized && typeof window !== 'undefined') {
    ambientInitialized = true
    currentDetailAmbient = readInitialDetailAmbient()
  }
  return currentDetailAmbient
}

export function getPreferredSkinForPolarity(polarity: ThemePolarity): SkinId {
  if (initialized) {
    const candidate = polarity === 'dark' ? lastDarkSkinId : lastLightSkinId
    if (isValidSkinId(candidate) && getSkinDefinition(candidate).polarity === polarity) {
      return candidate
    }
  }
  return readPreferredForPolarityFromStorage(polarity)
}

export function applySkin(skinId: SkinId): SkinDefinition {
  const skin = getSkinDefinition(skinId)
  currentSkinId = skin.id
  initialized = true
  if (skin.polarity === 'dark') {
    lastDarkSkinId = skin.id
    writeStorageItem(LAST_DARK_SKIN_KEY, skin.id)
  } else {
    lastLightSkinId = skin.id
    writeStorageItem(LAST_LIGHT_SKIN_KEY, skin.id)
  }

  syncSkinToDom(skin)
  writeStorageItem(THEME_STORAGE_KEY, skin.polarity)
  writeStorageItem(SKIN_STORAGE_KEY, skin.id)
  syncElectronAppearance(skin)
  notifyListeners()
  return skin
}

export function applyGlassTheme(theme: ThemeMode): void {
  // 若当前已经处于同极性的合法皮肤且已显式选择过，则保留当前皮肤
  const current = getSkinDefinition(getSkinSnapshot())
  if (current.polarity === theme && initialized) {
    const storedSkin = readStorageItem(SKIN_STORAGE_KEY)
    if (isValidSkinId(storedSkin) && getSkinDefinition(storedSkin).polarity === theme) {
      applySkin(storedSkin)
      return
    }
    applySkin(current.id)
    return
  }
  const preferred = getPreferredSkinForPolarity(theme)
  applySkin(preferred)
}

export function toggleSkinPolarity(): SkinDefinition {
  const nextPolarity: ThemePolarity = getThemeSnapshot() === 'dark' ? 'light' : 'dark'
  const targetSkinId = getPreferredSkinForPolarity(nextPolarity)
  return applySkin(targetSkinId)
}

export function toggleGlassTheme(): ThemeMode {
  return toggleSkinPolarity().polarity
}

export function setDetailAmbientMode(mode: DetailAmbientMode): DetailAmbientMode {
  const normalized: DetailAmbientMode = mode === 'off' ? 'off' : 'soft'
  currentDetailAmbient = normalized
  ambientInitialized = true
  syncDetailAmbientToDom(normalized)
  writeStorageItem(DETAIL_AMBIENT_STORAGE_KEY, normalized)
  notifyListeners()
  return normalized
}

export function setDetailAmbientColors(colors: DetailAmbientColors | null): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (!colors) {
    delete root.dataset.detailAmbientActive
    root.style.removeProperty('--dex-detail-primary-glow')
    root.style.removeProperty('--dex-detail-secondary-glow')
    root.style.removeProperty('--dex-detail-primary-hex')
    root.style.removeProperty('--dex-detail-secondary-hex')
    return
  }
  root.style.setProperty('--dex-detail-primary-glow', colors.primaryGlow)
  root.style.setProperty('--dex-detail-secondary-glow', colors.secondaryGlow)
  root.style.setProperty('--dex-detail-primary-hex', colors.primaryHex)
  root.style.setProperty('--dex-detail-secondary-hex', colors.secondaryHex)
  root.dataset.detailAmbientActive = 'true'
}

export function syncAppearanceFromStorage(): void {
  initialized = false
  ambientInitialized = false
  const nextSkin = getSkinSnapshot()
  const nextAmbient = getDetailAmbientSnapshot()
  syncSkinToDom(getSkinDefinition(nextSkin))
  syncDetailAmbientToDom(nextAmbient)
  notifyListeners()
}

export function subscribeTheme(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
