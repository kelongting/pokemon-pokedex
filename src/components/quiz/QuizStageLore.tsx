import { BookOpenText, Eye, LockOpen, Sparkles } from 'lucide-react'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { segmentMaskedText } from '@/lib/quizEngine'
import { getGenLabel, getTypeStyle } from '@/lib/typeColors'
import type { QuizLoreClue, QuizLoreSource, QuizMaskToken, QuizQuestion } from '@/types/quiz'

export interface QuizStageLoreProps {
  question: QuizQuestion
  revealed: boolean
  isCorrect: boolean | null
  loreSource: QuizLoreSource
  onChangeLoreSource: (next: QuizLoreSource) => void
  unlockedClues: number
  onUnlockNextClue: () => void
  isDark: boolean
}

const SOURCE_OPTIONS: Array<{ value: QuizLoreSource; label: string }> = [
  { value: 'mixed', label: '混合题库' },
  { value: 'trivia', label: '仅冷知识' },
  { value: 'flavor', label: '仅图鉴描述' },
]

function MaskedParagraph({
  text,
  masks,
  revealed,
  primaryType,
  isDark,
}: {
  text: string
  masks?: QuizMaskToken[]
  revealed: boolean
  primaryType: string
  isDark: boolean
}) {
  const segments = segmentMaskedText(text, masks ?? [])
  const typeStyle = getTypeStyle(primaryType)

  return (
    <p className="text-[15px] leading-relaxed text-[var(--dex-text)] sm:text-base sm:leading-7">
      {segments.map((seg, index) => {
        if (!seg.maskKind) {
          return <span key={index}>{seg.text}</span>
        }

        if (!revealed) {
          const isEvolution = seg.maskKind === 'evolution'
          return (
            <span
              key={index}
              data-revealed="false"
              title={isEvolution ? '同进化链成员已打码防剧透' : '答案名称已打码，揭晓后退雾显字'}
              className={`quiz-redacted-pill mx-0.5 align-baseline font-mono text-[13px] select-none ${
                isEvolution ? '!border-violet-400/70 dark:!border-violet-400/55' : ''
              }`}
            >
              {isEvolution ? '关联进化' : '？？？？'}
            </span>
          )
        }

        // 退雾显字：揭晓瞬间同步褪去磨砂显出真名，并以主属性色高亮下划线/胶囊标出
        return (
          <span
            key={index}
            data-revealed="true"
            className="quiz-redacted-pill mx-0.5 align-baseline font-bold underline decoration-2 underline-offset-4"
            style={{
              backgroundColor: isDark ? typeStyle.bgDark : typeStyle.bgLight,
              color: isDark ? typeStyle.textDark : typeStyle.textLight,
              borderColor: isDark ? typeStyle.borderDark : typeStyle.borderLight,
              textDecorationColor: typeStyle.hex,
            }}
          >
            {seg.text}
          </span>
        )
      })}
    </p>
  )
}

function getClueTag(clue: QuizLoreClue): string {
  if (clue.kind === 'trivia') return clue.label || '宝可梦冷知识'
  if (clue.kind === 'flavor') {
    if (clue.label) return clue.label
    return clue.gen ? `${getGenLabel(clue.gen)}图鉴描述` : '图鉴描述'
  }
  if (clue.kind === 'profile') return clue.label || '生态档案线索'
  return clue.label || '终极线索 · 属性与轮廓'
}

function getSealedSlotTitle(slotNumber: number, unlockable: boolean): string {
  // 折叠未翻开态统一显示脱敏封面标题，严禁提前泄露具体图鉴世代或是否触发了生态档案补位
  const sealedLabel =
    slotNumber === 2
      ? '进阶补充线索'
      : slotNumber === 3
        ? '终极线索（属性与轮廓）'
        : '机密线索'
  return unlockable ? `翻开线索 ${slotNumber} · ${sealedLabel}` : `线索 ${slotNumber} · ${sealedLabel}`
}

export function QuizStageLore({
  question,
  revealed,
  loreSource,
  onChangeLoreSource,
  unlockedClues,
  onUnlockNextClue,
  isDark,
}: QuizStageLoreProps) {
  const { answer, loreClues } = question
  const primaryType = answer.types[0] ?? '一般'
  const primaryStyle = getTypeStyle(primaryType)

  const clues: QuizLoreClue[] =
    loreClues.length > 0
      ? loreClues
      : [
          {
            kind: 'profile',
            label: '生态档案线索',
            profile: {
              category: question.bankEntry.category || answer.category,
              height: question.bankEntry.height,
              weight: question.bankEntry.weight,
              abilities: question.bankEntry.abilities.length
                ? question.bankEntry.abilities
                : answer.abilities,
            },
          },
        ]

  const totalClues = clues.length
  const shownCount = revealed ? totalClues : Math.min(unlockedClues, totalClues)

  return (
    <section
      aria-label="图鉴文案与冷知识推理舞台"
      className="dex-grid-surface relative flex flex-col gap-3.5 overflow-hidden rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4 sm:p-5"
      style={
        revealed
          ? {
              backgroundImage: `radial-gradient(circle at 82% 24%, ${primaryStyle.softGlow}, transparent 58%)`,
            }
          : undefined
      }
    >
      {/* 顶部控制条：标题 + 题源胶囊切换 */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 px-3 py-1 text-xs font-semibold text-[var(--dex-text)] backdrop-blur-md">
            <BookOpenText className="size-3.5 text-emerald-600 dark:text-emerald-400" />
            机密档案解析舱
          </span>
          <span className="lg-num rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--dex-text-muted)]">
            线索 {shownCount}/{totalClues}
          </span>
        </div>

        {/* 题源切换：混合题库 / 仅冷知识 / 仅图鉴描述 */}
        <div
          role="group"
          aria-label="文案题源切换"
          className="inline-flex flex-wrap items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/90 p-1 backdrop-blur-md"
        >
          {SOURCE_OPTIONS.map((opt) => {
            const active = loreSource === opt.value
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => onChangeLoreSource(opt.value)}
                className={`cursor-pointer rounded-full px-2.5 py-1 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[var(--dex-panel-bg)] text-[var(--dex-text)] shadow-xs'
                    : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                {opt.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* 3 张递进线索卡槽 */}
      <div className="relative z-10 flex flex-col gap-3">
        {clues.map((clue, index) => {
          const slotNumber = index + 1
          const isOpen = revealed || unlockedClues >= slotNumber
          const isNextUnlockable = !revealed && unlockedClues === slotNumber - 1

          if (!isOpen) {
            return (
              <button
                key={`${question.uid}-clue-${slotNumber}`}
                type="button"
                disabled={!isNextUnlockable}
                onClick={isNextUnlockable ? onUnlockNextClue : undefined}
                className={`group flex w-full items-center justify-between gap-3 rounded-2xl border border-dashed px-4 py-3.5 text-left transition-all ${
                  isNextUnlockable
                    ? 'cursor-pointer border-sky-400/65 bg-white/75 hover:border-sky-500 hover:bg-sky-50/75 dark:border-sky-400/45 dark:bg-white/[0.06] dark:hover:border-sky-400 dark:hover:bg-sky-500/12'
                    : 'cursor-not-allowed border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/65 opacity-60'
                } backdrop-blur-md`}
              >
                <div className="flex items-center gap-3">
                  <span
                    className={`flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                      isNextUnlockable
                        ? 'bg-sky-500/15 text-sky-700 dark:bg-sky-400/20 dark:text-sky-200'
                        : 'bg-black/8 text-[var(--dex-text-muted)] dark:bg-white/10'
                    }`}
                  >
                    {slotNumber}
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-[var(--dex-text)]">
                      {getSealedSlotTitle(slotNumber, isNextUnlockable)}
                    </p>
                    <p className="text-xs text-[var(--dex-text-muted)]">
                      {isNextUnlockable
                        ? '点击或按 H 翻牌解锁（借力不破连胜）'
                        : `请先翻开线索 ${slotNumber - 1}`}
                    </p>
                  </div>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--dex-text-muted)] group-hover:text-[var(--dex-text)]">
                  <LockOpen className="size-3.5" />
                  {isNextUnlockable ? '翻牌 (H)' : '未解锁'}
                </span>
              </button>
            )
          }

          return (
            <div
              key={`${question.uid}-clue-${slotNumber}`}
              className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/92 p-4 shadow-xs backdrop-blur-md transition-all"
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex size-5 items-center justify-center rounded-full bg-emerald-500/15 text-[11px] font-bold text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-200">
                    {slotNumber}
                  </span>
                  <span className="text-xs font-semibold tracking-wide text-[var(--dex-text-muted)]">
                    {getClueTag(clue)}
                  </span>
                </div>
                {clue.kind === 'trivia' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/12 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-400/15 dark:text-amber-200">
                    <Sparkles className="size-3" />
                    百科冷知识
                  </span>
                )}
                {clue.kind === 'flavor' && clue.gen ? (
                  <span className="rounded-full bg-sky-500/12 px-2 py-0.5 text-[11px] font-semibold text-sky-800 dark:bg-sky-400/15 dark:text-sky-200">
                    {getGenLabel(clue.gen)}
                  </span>
                ) : null}
              </div>

              {/* 线索内容：文案类（冷知识 / 图鉴描述） */}
              {(clue.kind === 'trivia' || clue.kind === 'flavor') && clue.text && (
                <MaskedParagraph
                  text={clue.text}
                  masks={clue.masks}
                  revealed={revealed}
                  primaryType={primaryType}
                  isDark={isDark}
                />
              )}

              {/* 线索 2 生态档案补位卡 */}
              {clue.kind === 'profile' && (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-xl border border-[var(--dex-border)]/70 bg-[var(--dex-panel-subtle)]/75 p-2.5">
                    <span className="block text-[11px] text-[var(--dex-text-muted)]">分类</span>
                    <span className="mt-0.5 block text-sm font-semibold text-[var(--dex-text)]">
                      {clue.profile?.category || answer.category || '—'}
                    </span>
                  </div>
                  <div className="rounded-xl border border-[var(--dex-border)]/70 bg-[var(--dex-panel-subtle)]/75 p-2.5">
                    <span className="block text-[11px] text-[var(--dex-text-muted)]">身高</span>
                    <span className="lg-num mt-0.5 block text-sm font-semibold text-[var(--dex-text)]">
                      {clue.profile?.height || '—'}
                    </span>
                  </div>
                  <div className="rounded-xl border border-[var(--dex-border)]/70 bg-[var(--dex-panel-subtle)]/75 p-2.5">
                    <span className="block text-[11px] text-[var(--dex-text-muted)]">体重</span>
                    <span className="lg-num mt-0.5 block text-sm font-semibold text-[var(--dex-text)]">
                      {clue.profile?.weight || '—'}
                    </span>
                  </div>
                  <div className="rounded-xl border border-[var(--dex-border)]/70 bg-[var(--dex-panel-subtle)]/75 p-2.5">
                    <span className="block text-[11px] text-[var(--dex-text-muted)]">特性</span>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {(clue.profile?.abilities?.length ? clue.profile.abilities : answer.abilities)
                        .slice(0, 3)
                        .map((ab) => (
                          <span
                            key={ab}
                            className="rounded-full border border-sky-300/70 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-900 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200"
                          >
                            {ab}
                          </span>
                        ))}
                    </div>
                  </div>
                </div>
              )}

              {/* 线索 3：所属世代 + 属性徽章 + 局部高斯模糊缩略剪影（揭晓后同步显影） */}
              {clue.kind === 'silhouette' && (
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-0.5 text-xs font-semibold text-[var(--dex-text)]">
                        {getGenLabel(answer.generation)} · {answer.originRegion}
                      </span>
                      {answer.types.map((t) => (
                        <TypeBadge key={t} type={t} size="sm" />
                      ))}
                    </div>
                    <p className="inline-flex items-center gap-1.5 text-xs text-[var(--dex-text-muted)]">
                      <Eye className="size-3.5" />
                      {revealed ? '真相已揭晓，全彩立绘显影完成' : '右侧为高模糊剪影轮廓参考'}
                    </p>
                  </div>

                  <div
                    className="relative flex size-24 shrink-0 items-center justify-center rounded-2xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-subtle)]/70 p-2"
                    style={
                      !revealed
                        ? {
                            background: isDark
                              ? 'radial-gradient(circle, rgba(165, 243, 252, 0.22), rgba(15, 23, 42, 0.25) 75%)'
                              : 'radial-gradient(circle, rgba(251, 191, 36, 0.22), rgba(255, 255, 255, 0.4) 75%)',
                          }
                        : {
                            background: `radial-gradient(circle, ${primaryStyle.softGlow}, transparent 75%)`,
                          }
                    }
                  >
                    <MediaImage
                      key={`${question.uid}-clue3`}
                      id={answer.id}
                      variant="artwork"
                      alt={revealed ? `${answer.nameZh} 官方立绘` : '高斯模糊剪影线索'}
                      eager
                      preventDrag={!revealed}
                      className="size-20"
                      imgClassName={
                        revealed
                          ? 'quiz-reveal-pop transition-all duration-500'
                          : 'blur-[6px] brightness-0 contrast-200 select-none pointer-events-none'
                      }
                    />
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
