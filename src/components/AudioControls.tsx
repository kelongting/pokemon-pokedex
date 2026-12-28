import { useSyncExternalStore } from 'react'
import { Square, Volume2, AudioLines } from 'lucide-react'
import { GlassButton } from '@/components/liquid-glass'
import { toast } from '@/components/liquid-glass/glass-toast'
import { isAndroidApp } from '@/lib/platform'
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
  const isAndroid = isAndroidApp()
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

  if (isAndroid) {
    return (
      <div className="flex flex-col gap-1">
        <div className="android-no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => void handlePlay('latest')}
            aria-label={isPlayingThis ? `停止播放${nameZh}叫声` : `播放${nameZh}最新叫声`}
            className="inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-full border border-sky-600 bg-sky-600 px-3 text-xs font-semibold whitespace-nowrap text-white transition active:scale-95"
          >
            {isPlayingThis ? <Square className="size-3.5 shrink-0" /> : <AudioLines className="size-3.5 shrink-0" />}
            <span>{isPlayingThis ? '停止' : '叫声'}</span>
          </button>

          {showLegacy && (
            <button
              type="button"
              onClick={() => void handlePlay('legacy')}
              aria-label={`播放${nameZh}经典怀旧叫声`}
              className="inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 text-xs font-semibold whitespace-nowrap text-[var(--dex-text)] transition active:scale-95"
            >
              <AudioLines className="size-3.5 shrink-0" />
              <span>怀旧</span>
            </button>
          )}

          {readText && (
            <button
              type="button"
              disabled={!speechAvailable}
              title={!speechAvailable ? speechDisabledReason : undefined}
              onClick={() => void handleSpeak()}
              aria-label={
                !speechAvailable
                  ? `朗读不可用：${speechDisabledReason}`
                  : activity.speaking
                    ? '停止图鉴语音朗读'
                    : `朗读${nameZh}图鉴介绍`
              }
              className="inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 text-xs font-semibold whitespace-nowrap text-[var(--dex-text)] transition active:scale-95 disabled:opacity-45"
            >
              {activity.speaking ? <Square className="size-3.5 shrink-0" /> : <Volume2 className="size-3.5 shrink-0" />}
              <span>{activity.speaking ? '停止朗读' : '朗读'}</span>
            </button>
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
