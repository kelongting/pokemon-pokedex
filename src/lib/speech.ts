import { buildMediaUrl, resolveMediaFallbackBlobUrl } from '@/lib/mediaCache'

const LEGACY_CRY_MAX_ID = 649

export type CryTrigger = 'manual' | 'auto'

// 原始宝可梦叫声音频接近 0 dBFS 满格响度；默认大幅柔和，被动自动发音更轻，经典怀旧电子音再柔和一档
const MANUAL_CRY_VOLUME = 0.32
const AUTO_CRY_VOLUME = 0.22
const LEGACY_CRY_GAIN_FACTOR = 0.82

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

export interface PlayPokemonCryOptions {
  strictLegacy?: boolean
  onStart?: () => void
  /** 区分主动点击触发（manual）与游戏内被动自动播放（auto），默认 manual */
  trigger?: CryTrigger
  /** 可选覆盖基础音量（0~1），仍会针对怀旧音做柔和微调 */
  volume?: number
}

type Listener = () => void
const listeners = new Set<Listener>()
let state: AudioActivityState = {
  playingCryId: null,
  playingCryVariant: null,
  loadingCryId: null,
  speaking: false,
  scanning: false,
}

let activeAudio: HTMLAudioElement | null = null
let cancelActivePlayback: (() => void) | null = null
let cryToken = 0

function updateState(patch: Partial<AudioActivityState>) {
  state = { ...state, ...patch }
  for (const listener of listeners) listener()
}

export function getAudioActivitySnapshot(): AudioActivityState {
  return state
}

export function subscribeAudioActivity(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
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

  stopPokemonCry()
  const token = cryToken
  const mediaVariant = variant === 'legacy' ? 'cry-legacy' : 'cry-latest'

  updateState({
    loadingCryId: id,
    playingCryId: null,
    playingCryVariant: null,
  })

  const canTryLegacy = variant !== 'legacy' || id <= LEGACY_CRY_MAX_ID
  const trigger: CryTrigger = options?.trigger ?? 'manual'
  const primaryVolume = resolveCryVolume(variant, trigger, options?.volume)
  if (canTryLegacy) {
    const proxyUrl = buildMediaUrl('audio', id, mediaVariant, slug)
    try {
      await tryPlaySrc(proxyUrl, id, variant, token, primaryVolume, options?.onStart)
      return
    } catch (err) {
      if (token !== cryToken) return
      if (isAutoplayBlockedError(err)) {
        updateState({ loadingCryId: null, playingCryId: null, playingCryVariant: null })
        throw err
      }
      // 尝试浏览器缓存与 CORS 兜底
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
    const latestProxyUrl = buildMediaUrl('audio', id, 'cry-latest', slug)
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
}

export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window
}

export function stopSpeaking(): void {
  if (isSpeechSupported()) {
    window.speechSynthesis.cancel()
  }
  if (state.speaking) {
    updateState({ speaking: false })
  }
}

export function speakDexText(text: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const clean = text.trim()
    if (!clean) {
      resolve()
      return
    }
    if (!isSpeechSupported()) {
      reject(new Error('当前环境不支持中文语音朗读'))
      return
    }

    stopSpeaking()
    const utterance = new SpeechSynthesisUtterance(clean)
    utterance.lang = 'zh-CN'
    utterance.rate = 1.02
    utterance.pitch = 1.0

    const voices = window.speechSynthesis.getVoices()
    const zhVoice =
      voices.find((v) => v.lang.toLowerCase() === 'zh-cn') ??
      voices.find((v) => v.lang.toLowerCase().startsWith('zh'))
    if (zhVoice) utterance.voice = zhVoice

    utterance.onstart = () => updateState({ speaking: true })
    utterance.onend = () => {
      updateState({ speaking: false })
      resolve()
    }
    utterance.onerror = () => {
      updateState({ speaking: false })
      resolve()
    }

    updateState({ speaking: true })
    window.speechSynthesis.speak(utterance)
  })
}
