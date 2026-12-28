import { useSyncExternalStore } from 'react'
import { Square, Volume2, AudioLines } from 'lucide-react'
import { GlassButton } from '@/components/liquid-glass'
import { toast } from '@/components/liquid-glass/glass-toast'
import {
  getAudioActivitySnapshot,
  getSpeechStatusSnapshot,
  playPokemonCry,
  speakDexText,
  stopPokemonCry,
  stopSpeaking,
  subscribeAudioActivity,
  subscribeSpeechStatus,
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

export function useSpeechStatus() {
  return useSyncExternalStore(
    subscribeSpeechStatus,
    getSpeechStatusSnapshot,
    getSpeechStatusSnapshot,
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
  const speechStatus = useSpeechStatus()
  const isPlayingThis = activity.playingCryId === id
  const speechAvailable = speechStatus.supported
  const speechDisabledReason = speechStatus.reason || '当前环境不支持中文语音朗读'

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
    if (!speechAvailable) {
      toast.warning('语音朗读不可用', {
        description: speechDisabledReason,
      })
      return
    }
    try {
      await speakDexText(readText)
    } catch (err) {
      toast.warning('语音朗读不可用', {
        description: err instanceof Error ? err.message : speechDisabledReason,
      })
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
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
            title={!speechAvailable ? speechDisabledReason : undefined}
            icon={activity.speaking ? <Square /> : <Volume2 />}
            iconPosition="start"
            onClick={() => void handleSpeak()}
            aria-label={
              !speechAvailable
                ? `朗读不可用：${speechDisabledReason}`
                : activity.speaking
                  ? '停止图鉴语音朗读'
                  : `朗读${nameZh}图鉴介绍`
            }
          >
            {activity.speaking ? '停止朗读' : '朗读图鉴'}
          </GlassButton>
        )}
      </div>

      {readText && !speechAvailable && (
        <p
          role="status"
          className="text-[11px] leading-snug text-amber-700 dark:text-amber-300"
        >
          语音朗读不可用：{speechDisabledReason}
        </p>
      )}
    </div>
  )
}
