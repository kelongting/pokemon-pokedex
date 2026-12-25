import { useSyncExternalStore } from 'react'
import { Square, Volume2, AudioLines } from 'lucide-react'
import { GlassButton } from '@/components/liquid-glass'
import { toast } from '@/components/liquid-glass/glass-toast'
import {
  getAudioActivitySnapshot,
  isSpeechSupported,
  playPokemonCry,
  speakDexText,
  stopPokemonCry,
  stopSpeaking,
  subscribeAudioActivity,
} from '@/lib/speech'

interface AudioControlsProps {
  id: number
  nameZh: string
  slug?: string
  readText?: string
  size?: 'sm' | 'md' | 'lg'
  showLegacy?: boolean
}

export function useAudioActivity() {
  return useSyncExternalStore(
    subscribeAudioActivity,
    getAudioActivitySnapshot,
    getAudioActivitySnapshot,
  )
}

export function AudioControls({
  id,
  nameZh,
  slug,
  readText,
  size = 'md',
  showLegacy = true,
}: AudioControlsProps) {
  const activity = useAudioActivity()
  const isPlayingThis = activity.playingCryId === id
  const speechAvailable = isSpeechSupported()

  const handlePlay = async (variant: 'latest' | 'legacy') => {
    if (isPlayingThis) {
      stopPokemonCry()
      return
    }
    try {
      await playPokemonCry(id, slug, variant)
    } catch (err) {
      toast.error('叫声播放失败', {
        description: err instanceof Error ? err.message : '请检查网络或稍后重试',
      })
    }
  }

  const handleSpeak = async () => {
    if (activity.speaking) {
      stopSpeaking()
      return
    }
    if (!readText) return
    try {
      await speakDexText(readText)
    } catch (err) {
      toast.warning('语音朗读不可用', {
        description: err instanceof Error ? err.message : '当前浏览器未提供中文朗读引擎',
      })
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <GlassButton
        size={size}
        material="tinted"
        className="bg-sky-600 text-white"
        icon={isPlayingThis ? <Square /> : <AudioLines />}
        iconPosition="start"
        onClick={() => void handlePlay('latest')}
        aria-label={isPlayingThis ? `停止播放${nameZh}叫声` : `播放${nameZh}最新叫声`}
      >
        {isPlayingThis ? '停止叫声' : '叫声'}
      </GlassButton>

      {showLegacy && (
        <GlassButton
          size={size}
          icon={<AudioLines />}
          iconPosition="start"
          onClick={() => void handlePlay('legacy')}
          aria-label={`播放${nameZh}经典怀旧叫声`}
        >
          怀旧
        </GlassButton>
      )}

      {readText && (
        <GlassButton
          size={size}
          disabled={!speechAvailable}
          icon={activity.speaking ? <Square /> : <Volume2 />}
          iconPosition="start"
          onClick={() => void handleSpeak()}
          aria-label={activity.speaking ? '停止图鉴语音朗读' : `朗读${nameZh}图鉴介绍`}
        >
          {activity.speaking ? '停止朗读' : '朗读图鉴'}
        </GlassButton>
      )}
    </div>
  )
}
