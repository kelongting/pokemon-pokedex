import { buildMediaUrl, resolveMediaFallbackBlobUrl } from '@/lib/mediaCache'

export interface AudioActivityState {
  playingCryId: number | null
  speaking: boolean
  scanning: boolean
}

type Listener = () => void
const listeners = new Set<Listener>()
let state: AudioActivityState = {
  playingCryId: null,
  speaking: false,
  scanning: false,
}

let activeAudio: HTMLAudioElement | null = null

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
  if (activeAudio) {
    activeAudio.pause()
    activeAudio.currentTime = 0
    activeAudio = null
  }
  if (state.playingCryId !== null) {
    updateState({ playingCryId: null })
  }
}

async function tryPlaySrc(src: string, id: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const audio = new Audio()
    audio.src = src
    audio.preload = 'auto'
    audio.volume = 0.85
    activeAudio = audio

    const cleanup = () => {
      if (activeAudio === audio) activeAudio = null
      updateState({ playingCryId: null })
    }

    audio.addEventListener(
      'ended',
      () => {
        cleanup()
        resolve()
      },
      { once: true },
    )
    audio.addEventListener(
      'error',
      () => {
        if (activeAudio === audio) activeAudio = null
        updateState({ playingCryId: null })
        reject(new Error('叫声音频无法播放'))
      },
      { once: true },
    )

    updateState({ playingCryId: id })
    audio.play().catch((err) => {
      if (activeAudio === audio) activeAudio = null
      updateState({ playingCryId: null })
      reject(err instanceof Error ? err : new Error('音频播放被浏览器阻止'))
    })
  })
}

export async function playPokemonCry(
  id: number,
  slug?: string,
  variant: 'latest' | 'legacy' = 'latest',
): Promise<void> {
  stopPokemonCry()
  const mediaVariant = variant === 'legacy' ? 'cry-legacy' : 'cry-latest'
  const proxyUrl = buildMediaUrl('audio', id, mediaVariant, slug)

  try {
    await tryPlaySrc(proxyUrl, id)
    return
  } catch {
    // 尝试浏览器缓存与 Showdown/CORS 兜底
  }

  const blobUrl = await resolveMediaFallbackBlobUrl('audio', id, mediaVariant, slug)
  if (!blobUrl) {
    if (variant === 'legacy') {
      const latestBlob = await resolveMediaFallbackBlobUrl('audio', id, 'cry-latest', slug)
      if (latestBlob) {
        await tryPlaySrc(latestBlob, id)
        return
      }
    }
    throw new Error('暂未获取到该宝可梦的叫声音频')
  }

  await tryPlaySrc(blobUrl, id)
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
