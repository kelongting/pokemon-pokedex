import type {
  CacheStats,
  MediaPackImportProgress,
  MediaPackImportResult,
  MediaPackStats,
} from '../types/pokemon.ts'
import { isAndroidApp } from './platform.ts'

export interface AndroidDeviceInfo {
  appVersion: string
  versionCode: number
  packageName: string
  isDebug: boolean
  androidSdkInt: number
  webViewVersion: string
  webViewMajor: number
  webViewPackage: string
  availableInternalBytes: number
  totalInternalBytes: number
}

export interface AndroidWindowInsets {
  top: number
  bottom: number
  left: number
  right: number
  imeBottom: number
  imeVisible: boolean
}

export interface AndroidPickMediaPackResult {
  canceled: boolean
  uri?: string
  displayName?: string
  fileSize?: number
  seekable?: boolean
  entryCount?: number
  validEntryCount?: number
  estimatedBytes?: number
  requiredBytes?: number
  availableBytes?: number
  hasSpace?: boolean
  detectedSlot?: 'core' | 'locations'
  error?: string
  errorCode?: string
}

export interface AndroidTtsStatus {
  ready: boolean
  supported: boolean
  zhAvailable: boolean
  speaking: boolean
  engineName: string | null
  reason: string | null
}

export interface AndroidSaveDocumentResult {
  canceled: boolean
  saved: boolean
  uri?: string
  displayName?: string
  byteLength?: number
  error?: string
}

export interface AndroidPackUpdatedEvent {
  packVersion: number
  hasPack: boolean
  fileCount: number
  totalBytes: number
}

export interface AndroidTtsStateEvent {
  status: string
  utteranceId?: string
  speaking: boolean
  supported: boolean
  reason?: string | null
}

export interface AndroidHardwareBackEvent {
  imeWasOpen: boolean
}

export interface AndroidAudioFocusLostEvent {
  reason: 'loss' | 'transient' | 'background'
}

interface PluginListenerHandleLike {
  remove?: () => Promise<void> | void
}

interface PokedexNativePluginLike {
  getDeviceInfo?: () => Promise<AndroidDeviceInfo>
  getWindowInsets?: () => Promise<AndroidWindowInsets>
  getMediaPackStats?: () => Promise<
    MediaPackStats & { packVersion: number; availableBytes: number }
  >
  pickMediaPack?: () => Promise<AndroidPickMediaPackResult>
  startMediaPackImport?: (opts: {
    uri: string
    packName?: string
  }) => Promise<{ started: boolean; taskId: string }>
  getMediaPackImportStatus?: () => Promise<
    MediaPackImportProgress & {
      taskId: string | null
      packVersion: number
      result?: MediaPackImportResult
    }
  >
  cancelMediaPackImport?: () => Promise<{ canceled: boolean }>
  clearMediaPack?: (opts?: { slot?: 'all' | 'core' | 'locations' }) => Promise<
    MediaPackStats & { cleared: boolean; deletedFiles: number; deletedBytes: number }
  >
  getCacheStats?: () => Promise<CacheStats & { maxBytes: number }>
  clearCache?: () => Promise<
    CacheStats & { cleared: boolean; deletedFiles: number; deletedBytes: number; maxBytes: number }
  >
  getTtsStatus?: () => Promise<AndroidTtsStatus>
  speakText?: (opts: {
    text: string
    rate?: number
    pitch?: number
  }) => Promise<{ utteranceId: string }>
  stopSpeaking?: () => Promise<{ stopped: boolean }>
  requestAudioFocus?: () => Promise<{ granted: boolean }>
  abandonAudioFocus?: () => Promise<{ abandoned: boolean }>
  saveTextDocument?: (opts: {
    filename: string
    mimeType: string
    content: string
  }) => Promise<AndroidSaveDocumentResult>
  copyToClipboard?: (opts: { text: string; label?: string }) => Promise<{ copied: boolean }>
  openExternalUrl?: (opts: { url: string }) => Promise<{ opened: boolean }>
  setSystemBarsStyle?: (opts: {
    isDark: boolean
    headerBgHex: string
    navBgHex?: string
  }) => Promise<{ applied: boolean }>
  minimizeApp?: () => Promise<{ minimized: boolean }>
  addListener?: (
    eventName: string,
    listenerFunc: (payload: unknown) => void,
  ) => Promise<PluginListenerHandleLike> | PluginListenerHandleLike
}

interface CapacitorWithPluginsLike {
  Plugins?: {
    PokedexNative?: PokedexNativePluginLike
  }
}

const DEFAULT_CACHE_MAX_BYTES = 419_430_400

const EMPTY_WINDOW_INSETS: AndroidWindowInsets = {
  top: 0,
  bottom: 0,
  left: 0,
  right: 0,
  imeBottom: 0,
  imeVisible: false,
}

function getNativePlugin(): PokedexNativePluginLike | null {
  if (!isAndroidApp()) return null
  const fromGlobal = (globalThis as { Capacitor?: CapacitorWithPluginsLike }).Capacitor?.Plugins
    ?.PokedexNative
  if (fromGlobal) return fromGlobal
  if (typeof window !== 'undefined') {
    const fromWindow = (window as unknown as { Capacitor?: CapacitorWithPluginsLike }).Capacitor
      ?.Plugins?.PokedexNative
    if (fromWindow) return fromWindow
  }
  return null
}

function requireNativePlugin(): PokedexNativePluginLike {
  const plugin = getNativePlugin()
  if (!plugin) {
    throw new Error('当前环境未连接安卓原生桥接插件（PokedexNative）')
  }
  return plugin
}

function subscribeNativeEvent<T>(eventName: string, cb: (payload: T) => void): () => void {
  const plugin = getNativePlugin()
  if (!plugin || typeof plugin.addListener !== 'function') {
    return () => {}
  }

  let disposed = false
  let handle: PluginListenerHandleLike | null = null

  const removeHandle = (target: PluginListenerHandleLike | null) => {
    if (!target || typeof target.remove !== 'function') return
    try {
      const maybePromise = target.remove()
      if (maybePromise && typeof (maybePromise as Promise<void>).catch === 'function') {
        void (maybePromise as Promise<void>).catch(() => undefined)
      }
    } catch {
      // 忽略退订异常
    }
  }

  try {
    const result = plugin.addListener(eventName, (payload) => {
      if (disposed) return
      cb(payload as T)
    })

    if (result && typeof (result as Promise<PluginListenerHandleLike>).then === 'function') {
      void (result as Promise<PluginListenerHandleLike>)
        .then((resolved) => {
          if (disposed) {
            removeHandle(resolved)
          } else {
            handle = resolved
          }
        })
        .catch(() => undefined)
    } else if (result && typeof result === 'object') {
      handle = result as PluginListenerHandleLike
    }
  } catch {
    return () => {}
  }

  return () => {
    if (disposed) return
    disposed = true
    const current = handle
    handle = null
    removeHandle(current)
  }
}

export async function getAndroidDeviceInfo(): Promise<AndroidDeviceInfo | null> {
  const plugin = getNativePlugin()
  if (!plugin?.getDeviceInfo) return null
  try {
    return await plugin.getDeviceInfo()
  } catch {
    return null
  }
}

export async function getAndroidWindowInsets(): Promise<AndroidWindowInsets> {
  const plugin = getNativePlugin()
  if (!plugin?.getWindowInsets) return { ...EMPTY_WINDOW_INSETS }
  try {
    const insets = await plugin.getWindowInsets()
    return {
      top: Number.isFinite(insets?.top) ? insets.top : 0,
      bottom: Number.isFinite(insets?.bottom) ? insets.bottom : 0,
      left: Number.isFinite(insets?.left) ? insets.left : 0,
      right: Number.isFinite(insets?.right) ? insets.right : 0,
      imeBottom: Number.isFinite(insets?.imeBottom) ? insets.imeBottom : 0,
      imeVisible: Boolean(insets?.imeVisible),
    }
  } catch {
    return { ...EMPTY_WINDOW_INSETS }
  }
}

export async function getAndroidMediaPackStats(): Promise<
  MediaPackStats & { packVersion: number; availableBytes: number }
> {
  const plugin = getNativePlugin()
  if (!plugin?.getMediaPackStats) {
    return {
      fileCount: 0,
      totalBytes: 0,
      importedDir: 'media-packs',
      hasPack: false,
      packName: null,
      importedAt: null,
      variants: {},
      lastManifest: null,
      packVersion: 0,
      availableBytes: 0,
      source: 'proxy',
    }
  }
  const stats = await plugin.getMediaPackStats()
  return {
    ...stats,
    packVersion: typeof stats.packVersion === 'number' ? stats.packVersion : 0,
    availableBytes: typeof stats.availableBytes === 'number' ? stats.availableBytes : 0,
    source: 'proxy',
  }
}

export async function pickAndroidMediaPack(): Promise<AndroidPickMediaPackResult> {
  const plugin = requireNativePlugin()
  if (!plugin.pickMediaPack) {
    return {
      canceled: true,
      error: '当前安卓版本不支持选择离线图包',
      errorCode: 'READ_FAILED',
    }
  }
  return plugin.pickMediaPack()
}

export async function startAndroidMediaPackImport(
  uri: string,
  packName?: string,
): Promise<{ started: boolean; taskId: string }> {
  const plugin = requireNativePlugin()
  if (!plugin.startMediaPackImport) {
    throw new Error('当前安卓版本不支持启动离线图包导入')
  }
  return plugin.startMediaPackImport({ uri, ...(packName ? { packName } : {}) })
}

export async function getAndroidMediaPackImportStatus(): Promise<
  MediaPackImportProgress & {
    taskId: string | null
    packVersion: number
    result?: MediaPackImportResult
  }
> {
  const plugin = getNativePlugin()
  if (!plugin?.getMediaPackImportStatus) {
    return {
      taskId: null,
      importing: false,
      phase: 'idle',
      processed: 0,
      total: 0,
      imported: 0,
      skipped: 0,
      bytesWritten: 0,
      currentFile: '',
      error: null,
      packVersion: 0,
      updatedAt: null,
    }
  }
  return plugin.getMediaPackImportStatus()
}

export async function cancelAndroidMediaPackImport(): Promise<{ canceled: boolean }> {
  const plugin = getNativePlugin()
  if (!plugin?.cancelMediaPackImport) return { canceled: false }
  return plugin.cancelMediaPackImport()
}

export async function clearAndroidMediaPack(
  slot?: 'all' | 'core' | 'locations',
): Promise<MediaPackStats & { cleared: boolean; deletedFiles: number; deletedBytes: number }> {
  const plugin = requireNativePlugin()
  if (!plugin.clearMediaPack) {
    throw new Error('当前安卓版本不支持清理离线图包')
  }
  const res = await plugin.clearMediaPack(slot ? { slot } : undefined)
  return { ...res, source: 'proxy' }
}

export async function getAndroidCacheStats(): Promise<CacheStats & { maxBytes: number }> {
  const plugin = getNativePlugin()
  if (!plugin?.getCacheStats) {
    return {
      fileCount: 0,
      totalBytes: 0,
      maxBytes: DEFAULT_CACHE_MAX_BYTES,
      cacheDir: 'media-cache',
      source: 'proxy',
    }
  }
  const stats = await plugin.getCacheStats()
  return {
    ...stats,
    maxBytes: typeof stats.maxBytes === 'number' ? stats.maxBytes : DEFAULT_CACHE_MAX_BYTES,
    source: 'proxy',
  }
}

export async function clearAndroidCache(): Promise<
  CacheStats & { cleared: boolean; deletedFiles: number; deletedBytes: number; maxBytes: number }
> {
  const plugin = requireNativePlugin()
  if (!plugin.clearCache) {
    throw new Error('当前安卓版本不支持清理原生媒体缓存')
  }
  const res = await plugin.clearCache()
  return {
    ...res,
    maxBytes: typeof res.maxBytes === 'number' ? res.maxBytes : DEFAULT_CACHE_MAX_BYTES,
    source: 'proxy',
  }
}

export async function getAndroidTtsStatus(): Promise<AndroidTtsStatus> {
  const plugin = getNativePlugin()
  if (!plugin?.getTtsStatus) {
    return {
      ready: false,
      supported: false,
      zhAvailable: false,
      speaking: false,
      engineName: null,
      reason: '当前环境未连接安卓语音引擎',
    }
  }
  try {
    return await plugin.getTtsStatus()
  } catch {
    return {
      ready: false,
      supported: false,
      zhAvailable: false,
      speaking: false,
      engineName: null,
      reason: '无法检测系统中文语音朗读引擎状态',
    }
  }
}

export async function speakAndroidText(
  text: string,
  opts?: { rate?: number; pitch?: number },
): Promise<{ utteranceId: string }> {
  const plugin = requireNativePlugin()
  if (!plugin.speakText) {
    throw new Error('当前设备不支持原生中文语音朗读')
  }
  return plugin.speakText({
    text,
    ...(typeof opts?.rate === 'number' ? { rate: opts.rate } : {}),
    ...(typeof opts?.pitch === 'number' ? { pitch: opts.pitch } : {}),
  })
}

export async function stopAndroidSpeaking(): Promise<void> {
  const plugin = getNativePlugin()
  if (!plugin?.stopSpeaking) return
  try {
    await plugin.stopSpeaking()
  } catch {
    // 忽略停播异常
  }
}

export async function requestAndroidAudioFocus(): Promise<boolean> {
  const plugin = getNativePlugin()
  if (!plugin?.requestAudioFocus) return true
  try {
    const res = await plugin.requestAudioFocus()
    return Boolean(res?.granted)
  } catch {
    return false
  }
}

export async function abandonAndroidAudioFocus(): Promise<void> {
  const plugin = getNativePlugin()
  if (!plugin?.abandonAudioFocus) return
  try {
    await plugin.abandonAudioFocus()
  } catch {
    // 忽略焦点释放异常
  }
}

export async function saveAndroidTextDocument(opts: {
  filename: string
  mimeType: string
  content: string
}): Promise<AndroidSaveDocumentResult> {
  const plugin = requireNativePlugin()
  if (!plugin.saveTextDocument) {
    return {
      canceled: false,
      saved: false,
      error: '当前安卓版本不支持系统文件导出',
    }
  }
  return plugin.saveTextDocument(opts)
}

export async function setAndroidSystemBars(opts: {
  isDark: boolean
  headerBgHex: string
  navBgHex?: string
}): Promise<void> {
  const plugin = getNativePlugin()
  if (!plugin?.setSystemBarsStyle) return
  try {
    await plugin.setSystemBarsStyle(opts)
  } catch {
    // 忽略系统栏样式同步失败
  }
}

export async function minimizeAndroidApp(): Promise<void> {
  const plugin = getNativePlugin()
  if (!plugin?.minimizeApp) return
  try {
    await plugin.minimizeApp()
  } catch {
    // 忽略退到后台失败
  }
}

export async function copyTextSafely(text: string, label?: string): Promise<boolean> {
  const plugin = getNativePlugin()
  if (plugin?.copyToClipboard) {
    try {
      const res = await plugin.copyToClipboard({ text, ...(label ? { label } : {}) })
      if (res?.copied) return true
    } catch {
      // 降级尝试 Web 剪贴板
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // 降级 execCommand
    }
  }

  if (typeof document === 'undefined' || !document.body) {
    return false
  }

  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.top = '-9999px'
    textarea.style.left = '-9999px'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.focus()
    textarea.select()
    const copied =
      typeof document.execCommand === 'function' ? Boolean(document.execCommand('copy')) : false
    document.body.removeChild(textarea)
    return copied
  } catch {
    return false
  }
}

export async function openExternalUrlSafely(url: string): Promise<boolean> {
  const cleanUrl = String(url ?? '').trim()
  if (!cleanUrl) return false

  let parsed: URL
  try {
    parsed = new URL(cleanUrl)
  } catch {
    return false
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false
  }

  const plugin = getNativePlugin()
  if (plugin?.openExternalUrl) {
    try {
      const res = await plugin.openExternalUrl({ url: parsed.toString() })
      return Boolean(res?.opened)
    } catch {
      return false
    }
  }

  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    try {
      window.open(parsed.toString(), '_blank', 'noopener,noreferrer')
      return true
    } catch {
      return false
    }
  }

  return false
}

export function subscribeAndroidMediaPackProgress(
  cb: (
    p: MediaPackImportProgress & {
      taskId?: string
      packVersion?: number
      result?: MediaPackImportResult
    },
  ) => void,
): () => void {
  return subscribeNativeEvent('mediaPackProgress', cb)
}

export function subscribeAndroidPackUpdated(
  cb: (e: AndroidPackUpdatedEvent) => void,
): () => void {
  return subscribeNativeEvent('packUpdated', cb)
}

export function subscribeAndroidTtsState(cb: (e: AndroidTtsStateEvent) => void): () => void {
  return subscribeNativeEvent('ttsState', cb)
}

export function subscribeAndroidWindowInsets(
  cb: (insets: AndroidWindowInsets) => void,
): () => void {
  return subscribeNativeEvent('windowInsetsChanged', cb)
}

export function subscribeAndroidHardwareBack(
  cb: (e: AndroidHardwareBackEvent) => void,
): () => void {
  return subscribeNativeEvent('hardwareBackPressed', cb)
}

export function subscribeAndroidAudioFocusLost(
  cb: (e: AndroidAudioFocusLostEvent) => void,
): () => void {
  return subscribeNativeEvent('audioFocusLost', cb)
}
