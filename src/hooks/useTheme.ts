import { useCallback, useSyncExternalStore } from 'react'
import {
  applyGlassTheme,
  getThemeSnapshot,
  subscribeTheme,
  toggleGlassTheme,
  type ThemeMode,
} from '@/lib/theme'

export function useTheme() {
  const theme = useSyncExternalStore(subscribeTheme, getThemeSnapshot, () => 'light' as ThemeMode)
  const setTheme = useCallback((next: ThemeMode) => applyGlassTheme(next), [])
  const toggleTheme = useCallback(() => toggleGlassTheme(), [])
  return { theme, isDark: theme === 'dark', setTheme, toggleTheme }
}
