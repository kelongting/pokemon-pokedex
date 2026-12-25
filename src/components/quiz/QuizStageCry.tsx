import { AudioLines, Loader2, Play, Radio, RefreshCw, Volume2, WifiOff } from 'lucide-react'
import { GlassButton } from '@/components/liquid-glass'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { LEGACY_CRY_MAX_ID } from '@/lib/quizEngine'
import { getGenLabel, getTypeStyle } from '@/lib/typeColors'
import type { QuizCryDifficulty, QuizQuestion } from '@/types/quiz'

export type CryAudioStatus = 'idle' | 'loading' | 'playing' | 'autoplay-blocked' | 'error'

export interface QuizStageCryProps {
  question: QuizQuestion
  revealed: boolean
  isCorrect: boolean | null
  cryDifficulty: QuizCryDifficulty
  onChangeDifficulty: (next: QuizCryDifficulty) => void
  onReplay: () => void
  onPlayCompare: (variant: 'latest' | 'legacy') => void
  onFreeSkip: () => void
  audioStatus: CryAudioStatus
  audioErrorMessage?: string | null
  playingCryId: number | null
  playingCryVariant: 'latest' | 'legacy' | null
  loadingCryId: number | null
  loadingCryVariant: 'latest' | 'legacy' | null
  isDark: boolean
}

const SPECTRUM_HEIGHTS = [34, 58, 86, 62, 100, 74, 92, 54, 78, 46, 30]

export function QuizStageCry({
  question,
  revealed,
  cryDifficulty,
  onChangeDifficulty,
  onReplay,
  onPlayCompare,
  onFreeSkip,
  audioStatus,
  audioErrorMessage,
  playingCryId,
  playingCryVariant,
  loadingCryId,
  loadingCryVariant,
  isDark,
}: QuizStageCryProps) {
  const { answer } = question
  const primaryStyle = getTypeStyle(answer.types[0] ?? '一般')
  const secondaryStyle = answer.types[1] ? getTypeStyle(answer.types[1]) : null
  const supportsLegacy = answer.id <= LEGACY_CRY_MAX_ID && question.bankEntry.hasLegacyCry !== false

  const isLoadingNow = audioStatus === 'loading' || loadingCryId === answer.id
  const isPlayingNow = audioStatus === 'playing' || playingCryId === answer.id
  const isBlocked = audioStatus === 'autoplay-blocked' && !isPlayingNow && !isLoadingNow
  const isError = audioStatus === 'error' && !isPlayingNow && !isLoadingNow

  const stageGlowStyle = revealed
    ? {
        backgroundImage: secondaryStyle
          ? `radial-gradient(circle at 42% 44%, ${primaryStyle.softGlow}, transparent 62%), radial-gradient(circle at 62% 52%, ${secondaryStyle.softGlow}, transparent 64%)`
          : `radial-gradient(circle at 50% 45%, ${primaryStyle.softGlow}, transparent 66%)`,
      }
    : {
        backgroundImage:
          cryDifficulty === 'legacy'
            ? isDark
              ? 'radial-gradient(circle at 50% 48%, rgba(245, 158, 11, 0.16), transparent 64%)'
              : 'radial-gradient(circle at 50% 48%, rgba(217, 119, 6, 0.11), transparent 64%)'
            : isDark
              ? 'radial-gradient(circle at 50% 48%, rgba(56, 189, 248, 0.18), transparent 64%)'
              : 'radial-gradient(circle at 50% 48%, rgba(14, 165, 233, 0.12), transparent 64%)',
      }

  const accentRingColor =
    cryDifficulty === 'legacy'
      ? 'border-amber-500/45 dark:border-amber-400/45'
      : 'border-sky-500/45 dark:border-sky-400/45'

  return (
    <section
      aria-label="听声辨宠声呐舞台"
      className="dex-grid-surface relative flex flex-col overflow-hidden rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4 sm:p-5"
      style={stageGlowStyle}
    >
      {/* 舞台顶部条 + 右上角音轨模式切换 */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 px-3 py-1 text-xs font-semibold text-[var(--dex-text)] backdrop-blur-md">
            <Radio className="size-3.5 text-sky-600 dark:text-sky-400" />
            声纹辨识声呐舱
          </span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              cryDifficulty === 'legacy'
                ? 'border border-amber-400/50 bg-amber-50 text-amber-900 dark:border-amber-400/40 dark:bg-amber-500/15 dark:text-amber-200'
                : 'border border-sky-300/70 bg-sky-50 text-sky-900 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200'
            }`}
          >
            {cryDifficulty === 'legacy' ? '经典怀旧音轨' : '现代高清音轨'}
          </span>
        </div>

        {/* 右上角切换：现代音效 / 经典怀旧 (1–5代) */}
        <div
          role="group"
          aria-label="叫声音效版本切换"
          className="inline-flex items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/90 p-1 backdrop-blur-md"
        >
          <button
            type="button"
            onClick={() => onChangeDifficulty('latest')}
            className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
              cryDifficulty === 'latest'
                ? 'bg-[var(--dex-panel-bg)] text-[var(--dex-text)] shadow-xs'
                : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
            }`}
          >
            现代音效
          </button>
          <button
            type="button"
            onClick={() => onChangeDifficulty('legacy')}
            className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
              cryDifficulty === 'legacy'
                ? 'bg-amber-500 text-white shadow-xs dark:bg-amber-500/90'
                : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
            }`}
          >
            经典怀旧 (1–5代)
          </button>
        </div>
      </div>

      {/* 中央主体：未揭晓为多层玻璃声呐核心；揭晓后切换真身立绘与对比试听 */}
      <div className="relative z-10 flex min-h-[256px] flex-1 flex-col items-center justify-center gap-4 py-4 sm:min-h-[296px]">
        {!revealed ? (
          isError ? (
            <div className="flex max-w-md flex-col items-center gap-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-5 text-center shadow-sm backdrop-blur-md">
              <div className="flex size-12 items-center justify-center rounded-full bg-amber-500/12 text-amber-600 dark:text-amber-300">
                <WifiOff className="size-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[var(--dex-text)]">
                  该叫声暂未缓存且无法联网获取
                </p>
                <p className="text-xs leading-relaxed text-[var(--dex-text-muted)]">
                  {audioErrorMessage || '当前离线或音频源暂时不可达，你可以重试或直接免费跳过本题。'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <GlassButton
                  size="md"
                  icon={<RefreshCw />}
                  iconPosition="start"
                  onClick={onReplay}
                >
                  重试播放
                </GlassButton>
                <GlassButton
                  size="md"
                  material="tinted"
                  className="bg-sky-600 text-white"
                  onClick={onFreeSkip}
                >
                  跳过本题（保留连胜）
                </GlassButton>
              </div>
            </div>
          ) : (
            <>
              {/* 多层同心玻璃声呐核心 */}
              <div className="relative flex size-48 items-center justify-center sm:size-56">
                {/* 静态同心玻璃轨道 */}
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-0 rounded-full border border-black/[0.08] dark:border-white/[0.1]"
                />
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-5 rounded-full border border-dashed border-black/[0.1] dark:border-white/[0.12]"
                />
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-10 rounded-full border border-black/[0.08] bg-white/35 backdrop-blur-sm dark:border-white/[0.1] dark:bg-white/[0.04]"
                />

                {/* 播放中动态扩散声波脉冲环 */}
                {isPlayingNow && (
                  <>
                    <span
                      aria-hidden
                      data-playing="true"
                      className={`quiz-sonar-ring pointer-events-none absolute inset-6 rounded-full border-2 ${accentRingColor}`}
                    />
                    <span
                      aria-hidden
                      data-playing="true"
                      className={`quiz-sonar-ring pointer-events-none absolute inset-6 rounded-full border-2 ${accentRingColor}`}
                      style={{ animationDelay: '0.65s' }}
                    />
                    <span
                      aria-hidden
                      data-playing="true"
                      className={`quiz-sonar-ring pointer-events-none absolute inset-6 rounded-full border-2 ${accentRingColor}`}
                      style={{ animationDelay: '1.3s' }}
                    />
                  </>
                )}

                {/* 自动播放被拦截时的柔和唤醒呼吸环 */}
                {isBlocked && (
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-8 animate-ping rounded-full border-2 border-amber-400/60"
                  />
                )}

                {/* 中央大重播核心按钮 */}
                <button
                  type="button"
                  onClick={onReplay}
                  disabled={isLoadingNow}
                  aria-label={isPlayingNow ? '重播当前宝可梦叫声' : '播放当前宝可梦叫声'}
                  className={`relative z-10 flex size-24 cursor-pointer flex-col items-center justify-center rounded-full border shadow-lg transition-transform duration-200 hover:scale-[1.04] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#3291FF] disabled:cursor-wait sm:size-28 ${
                    cryDifficulty === 'legacy'
                      ? 'border-amber-300/70 bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-amber-500/25'
                      : 'border-sky-300/70 bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-sky-500/25'
                  }`}
                >
                  {isLoadingNow ? (
                    <Loader2 className="size-8 animate-spin" />
                  ) : isPlayingNow ? (
                    <Volume2 className="size-9" />
                  ) : isBlocked ? (
                    <Play className="ml-0.5 size-9 fill-current" />
                  ) : (
                    <AudioLines className="size-9" />
                  )}
                  <span className="mt-1 text-[11px] font-semibold tracking-wide opacity-95">
                    {isLoadingNow
                      ? '加载中'
                      : isPlayingNow
                        ? '播放中'
                        : isBlocked
                          ? '点击收听'
                          : '重播叫声'}
                  </span>
                </button>
              </div>

              {/* 对称动态声波频谱条 */}
              <div
                aria-hidden
                className="flex h-8 items-end justify-center gap-1.5"
              >
                {SPECTRUM_HEIGHTS.map((pct, idx) => (
                  <span
                    key={idx}
                    data-playing={isPlayingNow ? 'true' : 'false'}
                    className={`w-1.5 rounded-full transition-all duration-300 ${
                      isPlayingNow
                        ? `quiz-sonar-bar ${
                            cryDifficulty === 'legacy'
                              ? 'bg-amber-500 dark:bg-amber-400'
                              : 'bg-sky-500 dark:bg-sky-400'
                          }`
                        : 'bg-black/15 dark:bg-white/20'
                    }`}
                    style={{
                      height: isPlayingNow ? `${Math.max(28, pct)}%` : `${Math.round(pct * 0.24)}px`,
                      animationDelay: isPlayingNow ? `${(idx % 5) * 90}ms` : undefined,
                    }}
                  />
                ))}
              </div>

              {/* 状态引导文案 */}
              <div className="text-center">
                {isBlocked ? (
                  <p className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/60 bg-amber-50/90 px-3.5 py-1 text-xs font-semibold text-amber-900 dark:border-amber-400/40 dark:bg-amber-500/15 dark:text-amber-200">
                    浏览器暂停了自动播放，请点击上方声呐或按空格收听叫声
                  </p>
                ) : isLoadingNow ? (
                  <p className="text-xs font-medium text-[var(--dex-text-muted)]">
                    正在解析声纹音频，请稍候…
                  </p>
                ) : (
                  <p className="text-xs text-[var(--dex-text-muted)]">
                    按 <kbd className="rounded border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--dex-text)]">Space</kbd> 或 <kbd className="rounded border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--dex-text)]">R</kbd> 可随时无限重听叫声
                  </p>
                )}
              </div>
            </>
          )
        ) : (
          /* 揭晓态：平滑切回真身全彩立绘 + 现代/怀旧对比试听 */
          <div className="flex flex-col items-center gap-3">
            <div className="relative flex items-center justify-center">
              <div
                aria-hidden
                className="pointer-events-none absolute size-52 rounded-full blur-2xl sm:size-60"
                style={{
                  background: `radial-gradient(circle, ${primaryStyle.softGlow} 0%, transparent 74%)`,
                }}
              />
              <MediaImage
                key={question.uid}
                id={answer.id}
                variant="artwork"
                alt={`${answer.nameZh} 官方立绘`}
                eager
                className="relative z-10 size-44 sm:size-52"
                imgClassName="quiz-reveal-pop drop-shadow-[0_14px_24px_rgba(0,0,0,0.2)]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="lg-num text-xs font-semibold text-[var(--dex-text-muted)]">
                {answer.dexNumber} · {getGenLabel(answer.generation)}
              </span>
              {answer.types.map((t) => (
                <TypeBadge key={t} type={t} size="sm" />
              ))}
            </div>

            {/* 1–5 世代并排对比现代 vs 经典怀旧叫声 */}
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <GlassButton
                size="sm"
                material="tinted"
                className={
                  playingCryId === answer.id && playingCryVariant === 'latest'
                    ? 'bg-sky-600 text-white ring-2 ring-sky-400/60'
                    : 'bg-sky-600/90 text-white'
                }
                icon={
                  loadingCryId === answer.id && loadingCryVariant === 'latest' ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <Volume2 />
                  )
                }
                iconPosition="start"
                onClick={() => onPlayCompare('latest')}
              >
                {loadingCryId === answer.id && loadingCryVariant === 'latest'
                  ? '加载现代音…'
                  : playingCryId === answer.id && playingCryVariant === 'latest'
                    ? '正在播放现代音…'
                    : '试听现代叫声'}
              </GlassButton>

              {supportsLegacy && (
                <GlassButton
                  size="sm"
                  material={playingCryId === answer.id && playingCryVariant === 'legacy' ? 'tinted' : 'clear'}
                  className={
                    playingCryId === answer.id && playingCryVariant === 'legacy'
                      ? 'bg-amber-500 text-white ring-2 ring-amber-400/60'
                      : ''
                  }
                  icon={
                    loadingCryId === answer.id && loadingCryVariant === 'legacy' ? (
                      <Loader2 className="animate-spin" />
                    ) : (
                      <AudioLines />
                    )
                  }
                  iconPosition="start"
                  onClick={() => onPlayCompare('legacy')}
                >
                  {loadingCryId === answer.id && loadingCryVariant === 'legacy'
                    ? '加载怀旧音…'
                    : playingCryId === answer.id && playingCryVariant === 'legacy'
                      ? '正在播放怀旧音…'
                      : '试听经典怀旧'}
                </GlassButton>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 舞台底部注脚 */}
      <div className="relative z-10 mt-1 flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-bg)]/85 px-3.5 py-2 text-center text-xs text-[var(--dex-text-muted)] backdrop-blur-md">
        {cryDifficulty === 'legacy' ? (
          <span>经典怀旧难度严格限定第 1–5 世代（全国编号 1–649），绝不混入现代音轨</span>
        ) : revealed && !supportsLegacy ? (
          <span>第 6–9 世代采用高清现代叫声，不包含早期掌机怀旧音轨</span>
        ) : (
          <span>竖起耳朵听声纹特征 · 揭晓后第 1–5 世代支持现代与怀旧叫声现场对比</span>
        )}
      </div>
    </section>
  )
}
