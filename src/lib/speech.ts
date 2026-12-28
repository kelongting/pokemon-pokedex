import {
  abandonAndroidAudioFocus,
  getAndroidTtsStatus,
  requestAndroidAudioFocus,
  speakAndroidText,
  stopAndroidSpeaking,
  subscribeAndroidAudioFocusLost,
  subscribeAndroidTtsState,
} from './androidNative.ts'
import { buildMediaUrl, getMediaPackVersion, resolveMediaFallbackBlobUrl } from './mediaCache.ts'
import { isAndroidApp } from './platform.ts'

const LEGACY_CRY_MAX_ID = 649

export type CryTrigger = 'manual' | 'auto'

// 原始宝可梦叫声音频接近 0 dBFS 满格响度；默认大幅柔和，被动自动发音更轻，经典怀旧电子音再柔和一档
const MANUAL_CRY_VOLUME = 0.32
const AUTO_CRY_VOLUME = 0.22
const LEGACY_CRY_GAIN_FACTOR = 0.82

const DEFAULT_SPEECH_START_TIMEOUT_MS = 4500
const MIN_SPEECH_DURATION_MS = 15_000
const MAX_SPEECH_DURATION_MS = 90_000

function resolveCryVolume(
  variant: 'latest' | 'legacy',
  trigger: CryTrigger = 'manual',
  override?: number,
): number {
  const base =
    typeof override === 'number' && Number.isFinite(override)
      ? override
      : trigger === 'auto'
        ? AUTO_CRY_VOLUME
        : MANUAL_CRY_VOLUME
  const adjusted = variant === 'legacy' ? base * LEGACY_CRY_GAIN_FACTOR : base
  return Math.min(1, Math.max(0, Number(adjusted.toFixed(3))))
}

export interface AudioActivityState {
  playingCryId: number | null
  playingCryVariant: 'latest' | 'legacy' | null
  loadingCryId: number | null
  speaking: boolean
  scanning: boolean
}

export interface SpeechStatusSnapshot {
  supported: boolean
  reason: string | null
}

export interface PlayPokemonCryOptions {
  strictLegacy?: boolean
  onStart?: () => void
  /** 区分主动点击触发（manual）与游戏内被动自动播放（auto），默认 manual */
  trigger?: CryTrigger
  /** 可选覆盖基础音量（0~1），仍会针对怀旧音做柔和微调 */
  volume?: number
}

export interface SpeakDexTextOptions {
  startTimeoutMs?: number
  maxDurationMs?: number
}

type Listener = () => void
const listeners = new Set<Listener>()
const speechStatusListeners = new Set<Listener>()

let state: AudioActivityState = {
  playingCryId: null,
  playingCryVariant: null,
  loadingCryId: null,
  speaking: false,
  scanning: false,
}

const BROWSER_SPEECH_SUPPORTED: SpeechStatusSnapshot = Object.freeze({
  supported: true,
  reason: null,
})
const BROWSER_SPEECH_UNSUPPORTED: SpeechStatusSnapshot = Object.freeze({
  supported: false,
  reason: '当前浏览器环境不支持中文语音朗读',
})

let androidSpeechStatus: SpeechStatusSnapshot = Object.freeze({
  supported: true,
  reason: null,
})

let activeAudio: HTMLAudioElement | null = null
let cancelActivePlayback: (() => void) | null = null
let cryToken = 0
let androidCryFocusHeld = false

let speechToken = 0
let cancelActiveSpeech: (() => void) | null = null
let pendingAndroidSpeech: {
  token: number
  utteranceId: string | null
  resolve: () => void
  reject: (err: Error) => void
  clearTimers: () => void
} | null = null

let boundAndroidPluginRef: unknown = null
let unsubAndroidTts: (() => void) | null = null
let unsubAndroidFocus: (() => void) | null = null

function updateState(patch: Partial<AudioActivityState>): void {
  state = { ...state, ...patch }
  for (const listener of listeners) listener()
}

function setAndroidSpeechStatus(next: SpeechStatusSnapshot): void {
  if (
    androidSpeechStatus.supported === next.supported &&
    androidSpeechStatus.reason === next.reason
  ) {
    return
  }
  androidSpeechStatus = Object.freeze({
    supported: next.supported,
    reason: next.reason,
  })
  for (const listener of speechStatusListeners) listener()
}

function getCurrentAndroidPluginRef(): unknown {
  const fromGlobal = (
    globalThis as { Capacitor?: { Plugins?: { PokedexNative?: unknown } } }
  ).Capacitor?.Plugins?.PokedexNative
  if (fromGlobal) return fromGlobal
  if (typeof window !== 'undefined') {
    return (
      window as unknown as { Capacitor?: { Plugins?: { PokedexNative?: unknown } } }
    ).Capacitor?.Plugins?.PokedexNative
  }
  return undefined
}

function ensureAndroidSpeechBridge(): void {
  if (!isAndroidApp()) return
  const pluginRef = getCurrentAndroidPluginRef()
  if (pluginRef && boundAndroidPluginRef === pluginRef) return

  unsubAndroidTts?.()
  unsubAndroidFocus?.()
  unsubAndroidTts = null
  unsubAndroidFocus = null
  boundAndroidPluginRef = pluginRef ?? null

  androidSpeechStatus = Object.freeze({ supported: true, reason: null })

  unsubAndroidTts = subscribeAndroidTtsState((evt) => {
    const supported = Boolean(evt.supported)
    const reason = supported
      ? null
      : evt.reason?.trim() || '当前设备未检测到可用的中文语音朗读引擎'
    setAndroidSpeechStatus({ supported, reason })
    updateState({ speaking: Boolean(evt.speaking) })

    const pending = pendingAndroidSpeech
    if (!pending) return

    const matchesUtterance =
      !evt.utteranceId || !pending.utteranceId || evt.utteranceId === pending.utteranceId

    if (evt.status === 'done' || evt.status === 'stopped') {
      if (matchesUtterance) {
        pendingAndroidSpeech = null
        pending.clearTimers()
        updateState({ speaking: false })
        pending.resolve()
      }
    } else if (evt.status === 'error') {
      if (matchesUtterance) {
        pendingAndroidSpeech = null
        pending.clearTimers()
        updateState({ speaking: false })
        pending.reject(new Error(evt.reason?.trim() || '语音朗读失败，请检查系统中文 TTS 引擎'))
      }
    }
  })

  unsubAndroidFocus = subscribeAndroidAudioFocusLost(() => {
    stopAllAudio()
  })

  void refreshSpeechStatus()
}

export async function refreshSpeechStatus(): Promise<SpeechStatusSnapshot> {
  if (!isAndroidApp()) {
    return isBrowserSpeechSupported() ? BROWSER_SPEECH_SUPPORTED : BROWSER_SPEECH_UNSUPPORTED
  }
  ensureAndroidSpeechBridge()
  const status = await getAndroidTtsStatus()
  const supported = Boolean(status.supported)
  const reason = supported
    ? null
    : status.reason?.trim() || '当前设备未安装或未启用中文语音朗读引擎'
  setAndroidSpeechStatus({ supported, reason })
  if (!status.speaking && state.speaking && !pendingAndroidSpeech) {
    updateState({ speaking: false })
  }
  return androidSpeechStatus
}

function releaseAndroidCryFocusIfHeld(): void {
  if (!androidCryFocusHeld) return
  androidCryFocusHeld = false
  if (isAndroidApp()) {
    void abandonAndroidAudioFocus()
  }
}

export function getAudioActivitySnapshot(): AudioActivityState {
  return state
}

export function subscribeAudioActivity(listener: Listener): () => void {
  ensureAndroidSpeechBridge()
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getSpeechStatusSnapshot(): SpeechStatusSnapshot {
  if (isAndroidApp()) {
    ensureAndroidSpeechBridge()
    return androidSpeechStatus
  }
  return isBrowserSpeechSupported() ? BROWSER_SPEECH_SUPPORTED : BROWSER_SPEECH_UNSUPPORTED
}

export function subscribeSpeechStatus(listener: Listener): () => void {
  ensureAndroidSpeechBridge()
  speechStatusListeners.add(listener)
  return () => speechStatusListeners.delete(listener)
}

export function setScanningState(scanning: boolean): void {
  if (state.scanning === scanning) return
  updateState({ scanning })
}

export function stopPokemonCry(): void {
  cryToken += 1
  if (cancelActivePlayback) {
    const cancel = cancelActivePlayback
    cancelActivePlayback = null
    cancel()
  }
  if (activeAudio) {
    activeAudio.pause()
    activeAudio.currentTime = 0
    activeAudio = null
  }
  releaseAndroidCryFocusIfHeld()
  if (
    state.playingCryId !== null ||
    state.playingCryVariant !== null ||
    state.loadingCryId !== null
  ) {
    updateState({
      playingCryId: null,
      playingCryVariant: null,
      loadingCryId: null,
    })
  }
}

function isAutoplayBlockedError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && 'name' in err && err.name === 'NotAllowedError')
}

async function tryPlaySrc(
  src: string,
  id: number,
  variant: 'latest' | 'legacy',
  token: number,
  volume: number,
  onStart?: () => void,
): Promise<void> {
  if (token !== cryToken) return

  return new Promise((resolve, reject) => {
    const audio = new Audio()
    audio.src = src
    audio.preload = 'auto'
    audio.volume = volume
    activeAudio = audio

    let settled = false

    const cleanup = (resetState: boolean) => {
      audio.removeEventListener('ended', handleEnded)
      audio.removeEventListener('error', handleError)
      if (activeAudio === audio) activeAudio = null
      if (cancelActivePlayback === abortPlayback) cancelActivePlayback = null
      if (resetState && token === cryToken) {
        updateState({
          playingCryId: null,
          playingCryVariant: null,
          loadingCryId: null,
        })
      }
    }

    const abortPlayback = () => {
      if (settled) return
      settled = true
      audio.pause()
      audio.currentTime = 0
      cleanup(false)
      resolve()
    }

    const handleEnded = () => {
      if (settled) return
      settled = true
      cleanup(true)
      resolve()
    }

    const handleError = () => {
      if (settled) return
      settled = true
      if (token !== cryToken) {
        cleanup(false)
        resolve()
        return
      }
      cleanup(true)
      reject(new Error('叫声音频无法播放'))
    }

    cancelActivePlayback = abortPlayback
    audio.addEventListener('ended', handleEnded)
    audio.addEventListener('error', handleError)

    updateState({
      loadingCryId: id,
      playingCryId: null,
      playingCryVariant: null,
    })

    audio
      .play()
      .then(() => {
        if (settled || token !== cryToken) {
          audio.pause()
          audio.currentTime = 0
          cleanup(false)
          if (!settled) {
            settled = true
            resolve()
          }
          return
        }
        updateState({
          loadingCryId: null,
          playingCryId: id,
          playingCryVariant: variant,
        })
        onStart?.()
      })
      .catch((err) => {
        if (settled) return
        settled = true
        if (token !== cryToken) {
          cleanup(false)
          resolve()
          return
        }
        cleanup(true)
        reject(err instanceof Error ? err : new Error('音频播放被浏览器阻止'))
      })
  })
}

export async function playPokemonCry(
  id: number,
  slug?: string,
  variant: 'latest' | 'legacy' = 'latest',
  options?: PlayPokemonCryOptions,
): Promise<void> {
  const strictLegacy = Boolean(options?.strictLegacy)
  if (variant === 'legacy' && strictLegacy && id > LEGACY_CRY_MAX_ID) {
    stopPokemonCry()
    throw new Error('第 6～9 世代宝可梦没有经典怀旧叫声')
  }

  ensureAndroidSpeechBridge()
  stopPokemonCry()
  if (isAndroidApp() && state.speaking) {
    stopSpeaking()
  }

  const token = cryToken
  const mediaVariant = variant === 'legacy' ? 'cry-legacy' : 'cry-latest'
  const packVersion = getMediaPackVersion()

  updateState({
    loadingCryId: id,
    playingCryId: null,
    playingCryVariant: null,
  })

  if (isAndroidApp()) {
    const granted = await requestAndroidAudioFocus()
    if (token !== cryToken) {
      if (granted) void abandonAndroidAudioFocus()
      return
    }
    androidCryFocusHeld = granted
  }

  try {
    const canTryLegacy = variant !== 'legacy' || id <= LEGACY_CRY_MAX_ID
    const trigger: CryTrigger = options?.trigger ?? 'manual'
    const primaryVolume = resolveCryVolume(variant, trigger, options?.volume)
    if (canTryLegacy) {
      const proxyUrl = buildMediaUrl('audio', id, mediaVariant, slug, packVersion)
      try {
        await tryPlaySrc(proxyUrl, id, variant, token, primaryVolume, options?.onStart)
        return
      } catch (err) {
        if (token !== cryToken) return
        if (isAutoplayBlockedError(err)) {
          updateState({ loadingCryId: null, playingCryId: null, playingCryVariant: null })
          throw err
        }
        // 尝试浏览器缓存与 CORS 兜底（安卓端返回 null，不创建 Blob URL）
        updateState({ loadingCryId: id, playingCryId: null, playingCryVariant: null })
      }

      const blobUrl = await resolveMediaFallbackBlobUrl('audio', id, mediaVariant, slug)
      if (token !== cryToken) return
      if (blobUrl) {
        await tryPlaySrc(blobUrl, id, variant, token, primaryVolume, options?.onStart)
        return
      }
    }

    // 非严格模式下，怀旧叫声缺失才允许回退到最新叫声；严格模式下绝不静默回退
    if (variant === 'legacy' && !strictLegacy) {
      const fallbackVolume = resolveCryVolume('latest', trigger, options?.volume)
      const latestProxyUrl = buildMediaUrl('audio', id, 'cry-latest', slug, packVersion)
      try {
        await tryPlaySrc(latestProxyUrl, id, 'latest', token, fallbackVolume, options?.onStart)
        return
      } catch (err) {
        if (token !== cryToken) return
        if (isAutoplayBlockedError(err)) {
          updateState({ loadingCryId: null, playingCryId: null, playingCryVariant: null })
          throw err
        }
        updateState({ loadingCryId: id, playingCryId: null, playingCryVariant: null })
      }

      const latestBlob = await resolveMediaFallbackBlobUrl('audio', id, 'cry-latest', slug)
      if (token !== cryToken) return
      if (latestBlob) {
        await tryPlaySrc(latestBlob, id, 'latest', token, fallbackVolume, options?.onStart)
        return
      }
    }

    if (token === cryToken) {
      updateState({
        loadingCryId: null,
        playingCryId: null,
        playingCryVariant: null,
      })
    }

    if (variant === 'legacy' && strictLegacy) {
      throw new Error('暂未获取到该宝可梦的经典怀旧叫声')
    }
    throw new Error('暂未获取到该宝可梦的叫声音频')
  } finally {
    if (token === cryToken) {
      releaseAndroidCryFocusIfHeld()
    }
  }
}

function isBrowserSpeechSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    'SpeechSynthesisUtterance' in window
  )
}

export function isSpeechSupported(): boolean {
  if (isAndroidApp()) {
    return getSpeechStatusSnapshot().supported
  }
  return isBrowserSpeechSupported()
}

export function stopSpeaking(): void {
  speechToken += 1

  if (cancelActiveSpeech) {
    const cancel = cancelActiveSpeech
    cancelActiveSpeech = null
    cancel()
  }

  if (pendingAndroidSpeech) {
    const pending = pendingAndroidSpeech
    pendingAndroidSpeech = null
    pending.clearTimers()
    pending.resolve()
  }

  if (isAndroidApp()) {
    void stopAndroidSpeaking()
  } else if (isBrowserSpeechSupported()) {
    try {
      window.speechSynthesis.cancel()
    } catch {
      // 忽略浏览器停播异常
    }
  }

  if (state.speaking) {
    updateState({ speaking: false })
  }
}

export function stopAllAudio(): void {
  stopPokemonCry()
  stopSpeaking()
}

function formatBrowserSpeechError(code: string | undefined): string {
  switch (code) {
    case 'not-allowed':
      return '浏览器阻止了语音朗读，请点击页面后再试'
    case 'audio-busy':
      return '音频输出正被占用，暂时无法朗读'
    case 'language-unavailable':
    case 'voice-unavailable':
      return '当前系统缺少中文语音包，无法朗读图鉴内容'
    case 'network':
      return '语音引擎网络不可用，暂时无法朗读'
    default:
      return '语音朗读失败，请检查系统中文语音设置'
  }
}

function estimateMaxSpeechDurationMs(text: string, override?: number): number {
  if (typeof override === 'number' && Number.isFinite(override) && override > 0) {
    return override
  }
  return Math.max(MIN_SPEECH_DURATION_MS, Math.min(MAX_SPEECH_DURATION_MS, text.length * 450 + 8000))
}

export async function speakDexText(
  text: string,
  options?: SpeakDexTextOptions,
): Promise<void> {
  const clean = text.trim()
  if (!clean) return

  if (isAndroidApp()) {
    ensureAndroidSpeechBridge()
    stopPokemonCry()
    stopSpeaking()

    const status = await refreshSpeechStatus()
    if (!status.supported) {
      throw new Error(status.reason || '当前设备不支持中文语音朗读')
    }

    const token = speechToken
    const maxDurationMs = estimateMaxSpeechDurationMs(clean, options?.maxDurationMs)

    return new Promise<void>((resolve, reject) => {
      let settled = false
      let durationTimer: ReturnType<typeof setTimeout> | null = null

      const clearTimers = () => {
        if (durationTimer !== null) {
          clearTimeout(durationTimer)
          durationTimer = null
        }
      }

      const finishResolve = () => {
        if (settled) return
        settled = true
        clearTimers()
        if (pendingAndroidSpeech?.token === token) {
          pendingAndroidSpeech = null
        }
        if (token === speechToken) {
          updateState({ speaking: false })
        }
        resolve()
      }

      const finishReject = (err: Error) => {
        if (settled) return
        settled = true
        clearTimers()
        if (pendingAndroidSpeech?.token === token) {
          pendingAndroidSpeech = null
        }
        if (token === speechToken) {
          updateState({ speaking: false })
        }
        reject(err)
      }

      const entry = {
        token,
        utteranceId: null as string | null,
        resolve: finishResolve,
        reject: finishReject,
        clearTimers,
      }
      pendingAndroidSpeech = entry
      updateState({ speaking: true })

      durationTimer = setTimeout(() => {
        void stopAndroidSpeaking()
        finishResolve()
      }, maxDurationMs)

      void speakAndroidText(clean, { rate: 1.02, pitch: 1.0 })
        .then((res) => {
          if (settled || token !== speechToken) {
            void stopAndroidSpeaking()
            finishResolve()
            return
          }
          entry.utteranceId = res?.utteranceId ?? null
        })
        .catch((err) => {
          const message =
            err instanceof Error && err.message
              ? err.message
              : '无法启动系统中文语音朗读，请检查 TTS 引擎设置'
          finishReject(new Error(message))
        })
    })
  }

  return new Promise<void>((resolve, reject) => {
    if (!isBrowserSpeechSupported()) {
      reject(new Error('当前环境不支持中文语音朗读'))
      return
    }

    stopSpeaking()
    const token = speechToken
    const utterance = new SpeechSynthesisUtterance(clean)
    utterance.lang = 'zh-CN'
    utterance.rate = 1.02
    utterance.pitch = 1.0

    const voices = window.speechSynthesis.getVoices()
    const zhVoice =
      voices.find((v) => v.lang.toLowerCase() === 'zh-cn') ??
      voices.find((v) => v.lang.toLowerCase().startsWith('zh'))
    if (zhVoice) utterance.voice = zhVoice

    const startTimeoutMs =
      typeof options?.startTimeoutMs === 'number' &&
      Number.isFinite(options.startTimeoutMs) &&
      options.startTimeoutMs > 0
        ? options.startTimeoutMs
        : DEFAULT_SPEECH_START_TIMEOUT_MS
    const maxDurationMs = estimateMaxSpeechDurationMs(clean, options?.maxDurationMs)

    let settled = false
    let started = false
    let startTimer: ReturnType<typeof setTimeout> | null = null
    let durationTimer: ReturnType<typeof setTimeout> | null = null

    const clearTimers = () => {
      if (startTimer !== null) {
        clearTimeout(startTimer)
        startTimer = null
      }
      if (durationTimer !== null) {
        clearTimeout(durationTimer)
        durationTimer = null
      }
    }

    const cleanup = (resetSpeaking: boolean) => {
      clearTimers()
      if (cancelActiveSpeech === abortSpeech) {
        cancelActiveSpeech = null
      }
      if (resetSpeaking && token === speechToken) {
        updateState({ speaking: false })
      }
    }

    const abortSpeech = () => {
      if (settled) return
      settled = true
      cleanup(false)
      resolve()
    }

    cancelActiveSpeech = abortSpeech

    utterance.onstart = () => {
      if (settled || token !== speechToken) return
      started = true
      if (startTimer !== null) {
        clearTimeout(startTimer)
        startTimer = null
      }
      updateState({ speaking: true })
    }

    utterance.onend = () => {
      if (settled) return
      settled = true
      cleanup(true)
      resolve()
    }

    utterance.onerror = (event: SpeechSynthesisErrorEvent) => {
      if (settled) return
      settled = true
      const errCode = event?.error
      if (token !== speechToken || errCode === 'interrupted' || errCode === 'canceled') {
        cleanup(true)
        resolve()
        return
      }
      cleanup(true)
      reject(new Error(formatBrowserSpeechError(errCode)))
    }

    startTimer = setTimeout(() => {
      if (settled || started || token !== speechToken) return
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) return
      settled = true
      cleanup(true)
      try {
        window.speechSynthesis.cancel()
      } catch {
        // 忽略取消异常
      }
      reject(new Error('语音引擎响应超时，请检查系统中文朗读设置'))
    }, startTimeoutMs)

    durationTimer = setTimeout(() => {
      if (settled || token !== speechToken) return
      settled = true
      cleanup(true)
      try {
        window.speechSynthesis.cancel()
      } catch {
        // 忽略取消异常
      }
      resolve()
    }, maxDurationMs)

    updateState({ speaking: true })
    try {
      window.speechSynthesis.speak(utterance)
    } catch (err) {
      if (!settled) {
        settled = true
        cleanup(true)
        reject(err instanceof Error ? err : new Error('语音朗读启动失败'))
      }
    }
  })
}
