export type ThemeMode = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'pokedex-theme'
export const LIGHT_GLASS_SURFACE = '#f7f4f1'
export const DARK_GLASS_SURFACE = '#14171f'

type Listener = () => void
const listeners = new Set<Listener>()
let currentTheme: ThemeMode = 'light'
let initialized = false

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light'
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (saved === 'dark' || saved === 'light') return saved
  } catch {
    // 忽略受限存储
  }
  if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark'
  }
  return 'light'
}

export function getThemeSnapshot(): ThemeMode {
  if (!initialized && typeof window !== 'undefined') {
    initialized = true
    currentTheme = readInitialTheme()
  }
  return currentTheme
}

export function applyGlassTheme(theme: ThemeMode): void {
  currentTheme = theme
  initialized = true
  if (typeof document !== 'undefined') {
    const root = document.documentElement
    root.dataset.theme = theme
    root.classList.toggle('dark', theme === 'dark')
    root.style.setProperty('--glass-surface', theme === 'dark' ? DARK_GLASS_SURFACE : LIGHT_GLASS_SURFACE)
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme)
    } catch {
      // 忽略受限存储
    }
  }
  for (const listener of listeners) listener()
}

export function toggleGlassTheme(): ThemeMode {
  const next: ThemeMode = getThemeSnapshot() === 'dark' ? 'light' : 'dark'
  applyGlassTheme(next)
  return next
}

export function subscribeTheme(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
