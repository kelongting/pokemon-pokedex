export type AppPlatform = 'android' | 'electron' | 'web'

interface CapacitorRuntimeLike {
  isNativePlatform?: () => boolean
  getPlatform?: () => string
}

function getCapacitorRuntime(): CapacitorRuntimeLike | undefined {
  const fromGlobal = (globalThis as { Capacitor?: CapacitorRuntimeLike }).Capacitor
  if (fromGlobal) return fromGlobal
  if (typeof window !== 'undefined') {
    const fromWindow = (window as unknown as { Capacitor?: CapacitorRuntimeLike }).Capacitor
    if (fromWindow) return fromWindow
  }
  return undefined
}

export function isAndroidApp(): boolean {
  const capacitor = getCapacitorRuntime()
  if (!capacitor) return false
  try {
    const isNative =
      typeof capacitor.isNativePlatform === 'function'
        ? Boolean(capacitor.isNativePlatform())
        : false
    const platform =
      typeof capacitor.getPlatform === 'function' ? String(capacitor.getPlatform()) : ''
    return isNative && platform === 'android'
  } catch {
    return false
  }
}

export function isElectronApp(): boolean {
  if (typeof window === 'undefined') return false
  return Boolean(
    (window as unknown as { electronAPI?: { isElectron?: boolean } }).electronAPI?.isElectron,
  )
}

export function isWebApp(): boolean {
  return !isAndroidApp() && !isElectronApp()
}

export function getPlatformKind(): AppPlatform {
  if (isAndroidApp()) return 'android'
  if (isElectronApp()) return 'electron'
  return 'web'
}
