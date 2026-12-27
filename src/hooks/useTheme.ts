import { useCallback, useMemo, useSyncExternalStore } from 'react'
import {
  DEFAULT_LIGHT_SKIN,
  getSkinDefinition,
  type DetailAmbientMode,
  type SkinId,
} from '@/lib/skins'
import {
  applyGlassTheme,
  applySkin,
  getDetailAmbientSnapshot,
  getPreferredSkinForPolarity,
  getSkinSnapshot,
  getThemeSnapshot,
  setDetailAmbientMode as applyDetailAmbientMode,
  subscribeTheme,
  toggleGlassTheme,
  toggleSkinPolarity,
  type ThemeMode,
} from '@/lib/theme'

export function useTheme() {
  const skinId = useSyncExternalStore<SkinId>(
    subscribeTheme,
    getSkinSnapshot,
    () => DEFAULT_LIGHT_SKIN,
  )
  const theme = useSyncExternalStore<ThemeMode>(
    subscribeTheme,
    getThemeSnapshot,
    () => 'light',
  )
  const detailAmbientMode = useSyncExternalStore<DetailAmbientMode>(
    subscribeTheme,
    getDetailAmbientSnapshot,
    () => 'soft',
  )

  const skin = useMemo(() => getSkinDefinition(skinId), [skinId])
  const dialogOptics = useMemo(
    () => ({ tintColor: skin.dialogTintHex }),
    [skin.dialogTintHex],
  )
  const searchOptics = useMemo(
    () => ({ tintColor: skin.searchTintHex }),
    [skin.searchTintHex],
  )

  const setTheme = useCallback((next: ThemeMode) => applyGlassTheme(next), [])
  const toggleTheme = useCallback(() => toggleGlassTheme(), [])
  const setSkin = useCallback((next: SkinId) => applySkin(next), [])
  const togglePolarity = useCallback(() => toggleSkinPolarity(), [])
  const setDetailAmbientMode = useCallback(
    (mode: DetailAmbientMode) => applyDetailAmbientMode(mode),
    [],
  )

  return {
    theme,
    isDark: theme === 'dark',
    setTheme,
    toggleTheme,
    skinId,
    skin,
    setSkin,
    togglePolarity,
    getPreferredSkinForPolarity,
    dialogOptics,
    searchOptics,
    detailAmbientMode,
    setDetailAmbientMode,
  }
}
