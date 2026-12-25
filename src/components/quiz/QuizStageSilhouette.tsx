import { useEffect, useState } from 'react'
import { Eye, HelpCircle, RefreshCw, Sparkles, WifiOff } from 'lucide-react'
import { GlassButton } from '@/components/liquid-glass'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { getGenLabel, getTypeStyle } from '@/lib/typeColors'
import type { QuizQuestion } from '@/types/quiz'

export interface QuizStageSilhouetteProps {
  question: QuizQuestion
  revealed: boolean
  isCorrect: boolean | null
  hintLevel: 0 | 1 | 2
  onRequestHint: () => void
  onFreeSkip: () => void
  isDark: boolean
}

export function QuizStageSilhouette({
  question,
  revealed,
  isCorrect,
  hintLevel,
  onRequestHint,
  onFreeSkip,
  isDark,
}: QuizStageSilhouetteProps) {
  const [imgState, setImgState] = useState<'loading' | 'loaded' | 'error'>('loading')

  useEffect(() => {
    setImgState('loading')
  }, [question.uid])

  const { answer, bankEntry, isShinyEasterEgg } = question
  const primaryStyle = getTypeStyle(answer.types[0] ?? '一般')
  const secondaryStyle = answer.types[1] ? getTypeStyle(answer.types[1]) : null
  const isShinyReveal = revealed && isCorrect === true && isShinyEasterEgg

  const nameChars = Array.from(answer.nameZh)
  const firstChar = nameChars[0] ?? '?'
  const categoryText = bankEntry.category || answer.category || '未知分类'

  // 舞台属性径向柔光覆盖层（独立层叠加在细线网格上，避免覆盖网格纹理）
  const stageOverlayGlowStyle = revealed
    ? {
        backgroundImage: isShinyReveal
          ? `radial-gradient(circle at 50% 42%, rgba(250, 204, 21, 0.34), transparent 56%), radial-gradient(circle at 38% 58%, ${primaryStyle.softGlow}, transparent 66%), radial-gradient(circle at 64% 40%, ${(secondaryStyle ?? primaryStyle).softGlow}, transparent 68%)`
          : secondaryStyle
            ? `radial-gradient(circle at 42% 44%, ${primaryStyle.softGlow}, transparent 62%), radial-gradient(circle at 62% 52%, ${secondaryStyle.softGlow}, transparent 64%)`
            : `radial-gradient(circle at 50% 45%, ${primaryStyle.softGlow}, transparent 66%)`,
      }
    : hintLevel >= 1
      ? {
          backgroundImage: `radial-gradient(circle at 50% 48%, ${primaryStyle.softGlow}, transparent 62%)`,
        }
      : undefined

  // 未揭晓剪影专属背光聚光环（复用 .quiz-silhouette-backlight 呼吸动效，同时兜底双主题对比）
  const silhouetteBacklightStyle =
    hintLevel >= 1
      ? {
          background: isDark
            ? `radial-gradient(circle, rgba(224, 242, 254, 0.48) 0%, ${primaryStyle.softGlow} 46%, transparent 76%)`
            : `radial-gradient(circle, rgba(253, 224, 71, 0.44) 0%, ${primaryStyle.softGlow} 48%, transparent 76%)`,
        }
      : undefined

  return (
    <section
      aria-label="剪影观测舞台"
      className="quiz-silhouette-stage relative flex flex-col overflow-hidden rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4 sm:p-5"
    >
      {/* 独立属性柔光覆盖层 */}
      {stageOverlayGlowStyle && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 transition-opacity duration-500"
          style={stageOverlayGlowStyle}
        />
      )}
      {/* 同心圆观测轨道装饰 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
      >
        <div className="size-56 rounded-full border border-dashed border-black/[0.08] sm:size-68 dark:border-white/[0.09]" />
        <div className="absolute size-76 rounded-full border border-black/[0.05] sm:size-92 dark:border-white/[0.06]" />
        <div className="absolute h-px w-full bg-gradient-to-r from-transparent via-black/[0.06] to-transparent dark:via-white/[0.07]" />
        <div className="absolute h-full w-px bg-gradient-to-b from-transparent via-black/[0.06] to-transparent dark:via-white/[0.07]" />
      </div>

      {/* 舞台顶部信息条 */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 px-3 py-1 text-xs font-semibold text-[var(--dex-text)] backdrop-blur-md">
            <Eye className="size-3.5 text-sky-600 dark:text-sky-400" />
            光学剪影观测舱
          </span>
          {!revealed && hintLevel > 0 && (
            <span className="rounded-full border border-amber-400/50 bg-amber-50/90 px-2.5 py-0.5 text-[11px] font-medium text-amber-800 dark:border-amber-400/35 dark:bg-amber-500/15 dark:text-amber-200">
              已启用 {hintLevel}/2 阶提示
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isShinyReveal && (
            <span className="quiz-shiny-aura inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold">
              <Sparkles className="size-3.5 shrink-0" />
              异色邂逅 1/64
            </span>
          )}

          {!revealed && (
            <GlassButton
              size="sm"
              icon={<HelpCircle />}
              iconPosition="start"
              disabled={hintLevel >= 2 || imgState === 'error'}
              onClick={onRequestHint}
              aria-label="获取渐进提示（快捷键 H）"
            >
              {hintLevel === 0 ? '提示 (H)' : hintLevel === 1 ? '再提示 (H)' : '提示已满'}
            </GlassButton>
          )}
        </div>
      </div>

      {/* 中央剪影 / 显影主体区 */}
      <div className="relative z-10 flex min-h-[248px] flex-1 flex-col items-center justify-center py-4 sm:min-h-[292px]">
        {imgState === 'error' && !revealed ? (
          <div className="flex max-w-sm flex-col items-center gap-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-5 text-center shadow-sm backdrop-blur-md">
            <div className="flex size-12 items-center justify-center rounded-full bg-amber-500/12 text-amber-600 dark:text-amber-300">
              <WifiOff className="size-6" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[var(--dex-text)]">立绘暂未加载成功</p>
              <p className="text-xs leading-relaxed text-[var(--dex-text-muted)]">
                当前离线且本地未缓存该宝可梦立绘，可免费更换下一题，不会中断当前连胜。
              </p>
            </div>
            <GlassButton
              size="md"
              material="tinted"
              className="bg-sky-600 text-white"
              icon={<RefreshCw />}
              iconPosition="start"
              onClick={onFreeSkip}
            >
              免费换题（保留连胜）
            </GlassButton>
          </div>
        ) : (
          <div className="relative flex items-center justify-center">
            {/* 未揭晓剪影背光聚光环 */}
            {!revealed && (
              <div
                aria-hidden
                className="quiz-silhouette-backlight pointer-events-none absolute size-52 rounded-full blur-md transition-opacity duration-500 sm:size-64"
                style={silhouetteBacklightStyle}
              />
            )}

            {/* 揭晓时额外柔和属性光晕环 */}
            {revealed && (
              <div
                aria-hidden
                className="pointer-events-none absolute size-56 rounded-full blur-2xl transition-opacity duration-500 sm:size-68"
                style={{
                  background: isShinyReveal
                    ? 'radial-gradient(circle, rgba(250, 204, 21, 0.42) 0%, rgba(245, 158, 11, 0.14) 55%, transparent 75%)'
                    : `radial-gradient(circle, ${primaryStyle.softGlow} 0%, transparent 74%)`,
                }}
              />
            )}

            <MediaImage
              key={question.uid}
              id={answer.id}
              variant={isShinyReveal ? 'artwork-shiny' : 'artwork'}
              fallbackVariant="artwork"
              alt={revealed ? `${answer.nameZh} 官方立绘` : '神秘宝可梦剪影'}
              eager
              preventDrag={!revealed}
              onLoadStateChange={setImgState}
              className="relative z-10 size-48 sm:size-60"
              imgClassName={
                revealed
                  ? 'quiz-reveal-pop scale-[1.03] drop-shadow-[0_14px_26px_rgba(0,0,0,0.22)] transition-[filter,transform] duration-500 ease-out'
                  : 'brightness-0 contrast-200 select-none pointer-events-none drop-shadow-[0_8px_18px_rgba(0,0,0,0.22)]'
              }
            />
          </div>
        )}
      </div>

      {/* 底部渐进提示托盘 */}
      <div className="relative z-10 mt-1 flex min-h-[54px] flex-wrap items-center justify-center gap-2 rounded-2xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-bg)]/85 px-3.5 py-2.5 text-xs backdrop-blur-md">
        {!revealed && hintLevel === 0 ? (
          <p className="text-center text-[var(--dex-text-muted)]">
            看轮廓猜真身 · 按 <kbd className="rounded border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--dex-text)]">H</kbd> 可逐步解锁世代、属性与首字提示（借力不破连胜）
          </p>
        ) : (
          <div className="flex flex-wrap items-center justify-center gap-2">
            {(hintLevel >= 1 || revealed) && (
              <>
                <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-0.5 font-medium text-[var(--dex-text)]">
                  {getGenLabel(answer.generation)} · {answer.originRegion}
                </span>
                <div className="flex items-center gap-1.5">
                  {answer.types.map((t) => (
                    <TypeBadge key={t} type={t} size="sm" />
                  ))}
                </div>
              </>
            )}

            {hintLevel >= 2 && !revealed && (
              <>
                <span className="hidden text-[var(--dex-border)] sm:inline">|</span>
                <span className="rounded-full border border-sky-300/70 bg-sky-50 px-2.5 py-0.5 font-medium text-sky-900 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200">
                  分类：{categoryText}
                </span>
                <span className="rounded-full border border-violet-300/70 bg-violet-50 px-2.5 py-0.5 font-medium text-violet-900 dark:border-violet-500/40 dark:bg-violet-500/15 dark:text-violet-200">
                  名称首字：「{firstChar}」· 共 {nameChars.length} 字
                </span>
              </>
            )}

            {revealed && (
              <>
                <span className="hidden text-[var(--dex-border)] sm:inline">|</span>
                <span className="font-semibold text-[var(--dex-text)]">
                  {answer.dexNumber} {answer.nameZh}
                </span>
                <span className="text-[var(--dex-text-muted)]">{categoryText}</span>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
