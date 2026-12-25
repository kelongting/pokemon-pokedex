import { useEffect, useMemo, useState, type KeyboardEvent, type RefObject } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Award,
  CheckCircle2,
  ExternalLink,
  Flag,
  Keyboard,
  LayoutGrid,
  RotateCcw,
  Search,
  Sparkles,
  Trophy,
  Volume2,
  XCircle,
} from 'lucide-react'
import { GlassButton } from '@/components/liquid-glass'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { searchPokemonCandidates } from '@/lib/quizEngine'
import { getGenLabel } from '@/lib/typeColors'
import type { PokemonIndexItem } from '@/types/pokemon'
import type { QuizInputMode, QuizMode, QuizQuestion } from '@/types/quiz'

export interface QuizAnswerPanelProps {
  question: QuizQuestion
  mode: QuizMode
  inputMode: QuizInputMode
  onChangeInputMode: (next: QuizInputMode) => void
  allItems: PokemonIndexItem[]
  revealed: boolean
  isCorrect: boolean | null
  selectedAnswerId: number | null
  submittedName: string | null
  locked: boolean
  usedHint: boolean
  roundPeakStreak: number
  roundBrokeRecord: boolean
  isNewRecord: boolean
  roundRunIds: number[]
  onSubmitAnswer: (pokemonId: number, label?: string) => void
  onGiveUp: () => void
  onNextQuestion: () => void
  onRestartRound: () => void
  onPlayCry: () => void
  onSaveSessionBeforeDetail: () => void
  typingInputRef?: RefObject<HTMLInputElement | null>
}

export function QuizAnswerPanel({
  question,
  mode,
  inputMode,
  onChangeInputMode,
  allItems,
  revealed,
  isCorrect,
  selectedAnswerId,
  submittedName,
  locked,
  usedHint,
  roundPeakStreak,
  roundBrokeRecord,
  isNewRecord,
  roundRunIds,
  onSubmitAnswer,
  onGiveUp,
  onNextQuestion,
  onRestartRound,
  onPlayCry,
  onSaveSessionBeforeDetail,
  typingInputRef,
}: QuizAnswerPanelProps) {
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [dropdownOpen, setDropdownOpen] = useState(false)

  // 切题或切输入模式时重置手打输入框状态
  useEffect(() => {
    setQuery('')
    setActiveIndex(0)
    setDropdownOpen(false)
  }, [question.uid, inputMode])

  const candidates = useMemo(() => {
    const trimmed = query.trim()
    if (!trimmed) return []
    return searchPokemonCandidates(trimmed, allItems, 6)
  }, [query, allItems])

  useEffect(() => {
    setActiveIndex(0)
  }, [candidates.length, query])

  const itemMap = useMemo(() => {
    const map = new Map<number, PokemonIndexItem>()
    for (const item of allItems) map.set(item.id, item)
    return map
  }, [allItems])

  const roundRunItems = useMemo(
    () =>
      roundRunIds
        .map((id) => itemMap.get(id))
        .filter((item): item is PokemonIndexItem => Boolean(item)),
    [roundRunIds, itemMap],
  )

  const { answer, bankEntry, options } = question
  const detailBackState = useMemo(
    () => ({ backTo: `/quiz/${mode}`, backLabel: '返回「我是谁？」' }),
    [mode],
  )

  const summaryBlurb = useMemo(() => {
    const flavor = bankEntry.flavors[0]?.text?.trim()
    if (flavor) return flavor
    const trivia = bankEntry.trivia[0]?.text?.trim()
    if (trivia) return trivia
    const cat = bankEntry.category || answer.category
    return cat ? `${cat}，首次登场于${answer.originRegion}地区。` : `首次登场于${answer.originRegion}地区。`
  }, [bankEntry, answer])

  const handleTypingSubmit = (chosen?: PokemonIndexItem) => {
    if (revealed || locked) return
    if (chosen) {
      setDropdownOpen(false)
      onSubmitAnswer(chosen.id, chosen.nameZh)
      return
    }
    const trimmed = query.trim().toLowerCase()
    if (!trimmed) return
    const exact = candidates.find(
      (c) =>
        c.nameZh.toLowerCase() === trimmed ||
        c.nameEn.toLowerCase() === trimmed ||
        c.nameJa.toLowerCase() === trimmed,
    )
    const target = exact ?? candidates[activeIndex] ?? candidates[0]
    if (target) {
      setDropdownOpen(false)
      onSubmitAnswer(target.id, target.nameZh)
    }
  }

  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (revealed || locked) return
    if (e.key === 'ArrowDown') {
      if (candidates.length > 0) {
        e.preventDefault()
        setDropdownOpen(true)
        setActiveIndex((prev) => (prev + 1) % candidates.length)
      }
      return
    }
    if (e.key === 'ArrowUp') {
      if (candidates.length > 0) {
        e.preventDefault()
        setDropdownOpen(true)
        setActiveIndex((prev) => (prev - 1 + candidates.length) % candidates.length)
      }
      return
    }
    if (e.key === 'Escape') {
      setDropdownOpen(false)
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      handleTypingSubmit()
    }
  }

  const shortcutHint =
    mode === 'cry'
      ? inputMode === 'choice'
        ? '1~4 选答 · Space/R 重播 · Enter 下一题'
        : '↑↓ 选候选 · Enter 提交 · 失焦按 Space/R 重播'
      : inputMode === 'choice'
        ? '1~4 选答 · H 提示 · Enter 下一题'
        : '↑↓ 选候选 · Enter 提交 · H 提示'

  return (
    <section
      aria-label="作答与结果面板"
      className="flex flex-col gap-3.5 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4 sm:p-5"
    >
      {/* 顶部紧凑工具条：四选一 / 大师手打 切换 + 快捷键小提示 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          role="group"
          aria-label="作答方式切换"
          className="inline-flex items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] p-1"
        >
          <button
            type="button"
            onClick={() => onChangeInputMode('choice')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
              inputMode === 'choice'
                ? 'bg-[var(--dex-panel-bg)] text-[var(--dex-text)] shadow-xs'
                : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
            }`}
          >
            <LayoutGrid className="size-3.5" />
            四选一
          </button>
          <button
            type="button"
            onClick={() => onChangeInputMode('typing')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
              inputMode === 'typing'
                ? 'bg-[var(--dex-panel-bg)] text-[var(--dex-text)] shadow-xs'
                : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
            }`}
          >
            <Keyboard className="size-3.5" />
            大师手打联想
          </button>
        </div>

        <span className="text-[11px] font-medium text-[var(--dex-text-muted)]">
          {shortcutHint}
        </span>
      </div>

      {/* 四选一 2x2 液态玻璃选项钮（隐藏编号防剧透，仅中文名 + 淡色英文副标） */}
      {inputMode === 'choice' && (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {options.map((option, idx) => {
            const isAnswer = option.id === answer.id
            const isSelected = selectedAnswerId === option.id

            let stateClass =
              'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 hover:border-sky-400/80 hover:bg-sky-50/60 dark:hover:border-sky-400/60 dark:hover:bg-sky-500/12'
            if (revealed) {
              if (isAnswer) {
                stateClass =
                  'border-emerald-500 bg-emerald-50/90 text-emerald-950 ring-1 ring-emerald-500/35 dark:border-emerald-400 dark:bg-emerald-500/18 dark:text-emerald-100'
              } else if (isSelected && !isAnswer) {
                stateClass =
                  'border-rose-500 bg-rose-50/90 text-rose-950 ring-1 ring-rose-500/35 dark:border-rose-400 dark:bg-rose-500/18 dark:text-rose-100'
              } else {
                stateClass =
                  'border-[var(--dex-border)]/70 bg-[var(--dex-panel-subtle)]/40 opacity-50'
              }
            }

            return (
              <button
                key={option.id}
                type="button"
                disabled={revealed || locked}
                onClick={() => onSubmitAnswer(option.id, option.nameZh)}
                className={`group relative flex min-h-[64px] cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-all duration-150 outline-none focus-visible:ring-2 focus-visible:ring-[#3291FF] active:scale-[0.985] disabled:cursor-default disabled:active:scale-100 ${stateClass}`}
              >
                <span
                  className={`lg-num flex size-7 shrink-0 items-center justify-center rounded-lg border font-mono text-xs font-bold ${
                    revealed && isAnswer
                      ? 'border-emerald-500/60 bg-emerald-500 text-white'
                      : revealed && isSelected && !isAnswer
                        ? 'border-rose-500/60 bg-rose-500 text-white'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] group-hover:border-sky-400 group-hover:text-sky-600 dark:group-hover:text-sky-300'
                  }`}
                >
                  {idx + 1}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-bold text-[var(--dex-text)]">
                    {option.nameZh}
                  </div>
                  <div className="truncate text-xs text-[var(--dex-text-muted)]">
                    {option.nameEn}
                  </div>
                </div>

                {revealed && isAnswer && (
                  <CheckCircle2 className="size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                )}
                {revealed && isSelected && !isAnswer && (
                  <XCircle className="size-5 shrink-0 text-rose-600 dark:text-rose-400" />
                )}
              </button>
            )
          })}
        </div>
      )}

      {/* 大师手打联想模式 */}
      {inputMode === 'typing' && !revealed && (
        <div className="flex flex-col gap-2.5">
          <div className="relative flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
              <input
                ref={typingInputRef}
                type="text"
                value={query}
                autoComplete="off"
                spellCheck={false}
                disabled={locked}
                onFocus={() => {
                  if (query.trim()) setDropdownOpen(true)
                }}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setDropdownOpen(true)
                }}
                onKeyDown={handleInputKeyDown}
                placeholder="输入宝可梦中文 / 英文 / 日文名，回车提交…"
                aria-label="大师手打联想输入框"
                className="h-12 w-full rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-4 pl-10 text-sm font-medium text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)] focus-visible:border-sky-500 focus-visible:ring-2 focus-visible:ring-[#3291FF]/40"
              />

              {/* 联想下拉（防剧透铁律：绝不展示图片、编号、属性，仅中/英/日名） */}
              {dropdownOpen && query.trim() && (
                <div className="absolute right-0 left-0 z-30 mt-1.5 overflow-hidden rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] shadow-xl">
                  {candidates.length > 0 ? (
                    <ul role="listbox" aria-label="宝可梦候选列表" className="divide-y divide-[var(--dex-border)]/60">
                      {candidates.map((cand, idx) => {
                        const isActive = idx === activeIndex
                        return (
                          <li key={cand.id} role="option" aria-selected={isActive}>
                            <button
                              type="button"
                              onMouseEnter={() => setActiveIndex(idx)}
                              onMouseDown={(e) => {
                                e.preventDefault()
                                handleTypingSubmit(cand)
                              }}
                              className={`flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-left text-sm transition-colors ${
                                isActive
                                  ? 'bg-sky-500/12 text-[var(--dex-text)] dark:bg-sky-400/18'
                                  : 'text-[var(--dex-text)] hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
                              }`}
                            >
                              <span className="truncate font-semibold">{cand.nameZh}</span>
                              <span className="truncate text-xs text-[var(--dex-text-muted)]">
                                {cand.nameEn}
                                {cand.nameJa ? ` · ${cand.nameJa}` : ''}
                              </span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  ) : (
                    <div className="px-4 py-3 text-xs text-[var(--dex-text-muted)]">
                      未找到名称匹配的宝可梦，请检查拼写或换一种语言输入。
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <GlassButton
                size="lg"
                material="tinted"
                className="bg-sky-600 text-white"
                disabled={locked || candidates.length === 0}
                onClick={() => handleTypingSubmit()}
              >
                确认作答
              </GlassButton>
              <GlassButton
                size="lg"
                icon={<Flag />}
                iconPosition="start"
                disabled={locked}
                onClick={onGiveUp}
              >
                想不出来？看答案
              </GlassButton>
            </div>
          </div>
          <p className="text-[11px] text-[var(--dex-text-muted)]">
            大师模式防剧透保护：下拉联想仅显示三语名称，不泄露编号、立绘或属性。
          </p>
        </div>
      )}

      {/* 大师手打已揭晓时的作答回显条 */}
      {inputMode === 'typing' && revealed && (
        <div
          className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-xs font-medium ${
            isCorrect
              ? 'border-emerald-400/50 bg-emerald-50/80 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200'
              : 'border-rose-400/50 bg-rose-50/80 text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200'
          }`}
        >
          <span>
            {submittedName
              ? `你的作答：${submittedName}`
              : '已选择查看答案（本局连胜结束）'}
          </span>
          <span>{isCorrect ? '精准命中！' : `正确答案：${answer.nameZh}`}</span>
        </div>
      )}

      {/* 揭晓后迷你图鉴档案卡（原地展示，绝不秒跳走，不含收藏/收服按钮） */}
      {revealed && (
        <div
          className={`flex flex-col gap-3.5 rounded-2xl border p-4 transition-all ${
            isCorrect
              ? 'border-emerald-400/60 bg-emerald-50/55 dark:border-emerald-500/35 dark:bg-emerald-950/25'
              : 'border-rose-400/55 bg-rose-50/45 dark:border-rose-500/35 dark:bg-rose-950/25'
          }`}
        >
          {/* 状态标头 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {isCorrect ? (
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="size-4" />
                  回答正确！
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-rose-700 dark:text-rose-300">
                  <XCircle className="size-4" />
                  {selectedAnswerId === null && !submittedName ? '答案已揭晓' : '差一点！正确答案是'}
                </span>
              )}

              {isCorrect && !usedHint && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/60 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 dark:border-amber-400/40 dark:bg-amber-500/15 dark:text-amber-200">
                  <Award className="size-3" />
                  无提示 · 一发入魂
                </span>
              )}

              {isCorrect && isNewRecord && (
                <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/60 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-900 dark:border-sky-400/40 dark:bg-sky-500/15 dark:text-sky-200">
                  <Sparkles className="size-3" />
                  刷新最高连胜
                </span>
              )}
            </div>

            <span className="lg-num font-mono text-xs font-semibold text-[var(--dex-text-muted)]">
              {answer.dexNumber} · {getGenLabel(answer.generation)} · {answer.originRegion}
            </span>
          </div>

          {/* 宝可梦三语名 + 属性 + 精选简介 */}
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-2">
                <h3 className="text-xl font-bold tracking-tight text-[var(--dex-text)]">
                  {answer.nameZh}
                </h3>
                <span className="text-xs text-[var(--dex-text-muted)]">
                  {answer.nameJa} · {answer.nameEn}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {answer.types.map((t) => (
                  <TypeBadge key={t} type={t} size="sm" />
                ))}
              </div>
            </div>

            <p className="text-xs leading-relaxed text-[var(--dex-text-muted)] sm:text-[13px]">
              {summaryBlurb}
            </p>
          </div>

          {/* 操作栏 */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <GlassButton
                size="md"
                icon={<Volume2 />}
                iconPosition="start"
                onClick={onPlayCry}
              >
                重听叫声
              </GlassButton>
              <GlassButton asChild size="md" icon={<ExternalLink />} iconPosition="end">
                <Link
                  to={`/pokemon/${answer.paddedId}`}
                  state={detailBackState}
                  onClick={onSaveSessionBeforeDetail}
                >
                  查看图鉴详情
                </Link>
              </GlassButton>
            </div>

            {isCorrect && (
              <GlassButton
                size="lg"
                material="tinted"
                className="bg-emerald-600 text-white"
                icon={<ArrowRight />}
                iconPosition="end"
                onClick={onNextQuestion}
              >
                下一题 (Enter)
              </GlassButton>
            )}
          </div>
        </div>
      )}

      {/* 答错结算区：最终连胜 + 破纪录标记 + 本局过关斩将图鉴回顾条 + 再来一局 */}
      {revealed && isCorrect === false && (
        <div className="flex flex-col gap-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex size-10 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-300">
                <Trophy className="size-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-[var(--dex-text)]">
                    本局最终连胜：<span className="lg-num text-base">{roundPeakStreak}</span>
                  </span>
                  {roundBrokeRecord && roundPeakStreak > 0 && (
                    <span className="rounded-full border border-amber-400/60 bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:border-amber-400/40 dark:bg-amber-500/20 dark:text-amber-200">
                      已刷新当前口径最高纪录
                    </span>
                  )}
                </div>
                <p className="text-xs text-[var(--dex-text-muted)]">
                  {roundRunItems.length > 0
                    ? `本局共成功辨认 ${roundRunItems.length} 只宝可梦，点击下方头像可查阅详情`
                    : '热身结束，调整状态再来一局冲击高连胜！'}
                </p>
              </div>
            </div>

            <GlassButton
              size="lg"
              material="tinted"
              className="bg-sky-600 text-white"
              icon={<RotateCcw />}
              iconPosition="start"
              onClick={onRestartRound}
            >
              再来一局 (Enter)
            </GlassButton>
          </div>

          {/* 本局过关斩将图鉴回顾条 */}
          {roundRunItems.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold tracking-wider text-[var(--dex-text-muted)]">
                本局过关斩将图鉴回顾（{roundRunItems.length}）
              </span>
              <div className="dex-scroll flex items-center gap-2 overflow-x-auto pb-1">
                {roundRunItems.map((p, idx) => (
                  <Link
                    key={`${p.id}-${idx}`}
                    to={`/pokemon/${p.paddedId}`}
                    state={detailBackState}
                    onClick={onSaveSessionBeforeDetail}
                    title={`查看 ${p.dexNumber} ${p.nameZh} 图鉴详情`}
                    className="group flex w-16 shrink-0 flex-col items-center gap-1 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-1.5 text-center transition-colors hover:border-sky-400 hover:bg-sky-50/70 dark:hover:border-sky-500/60 dark:hover:bg-sky-500/12"
                  >
                    <MediaImage
                      id={p.id}
                      variant="artwork"
                      alt={p.nameZh}
                      className="size-10"
                    />
                    <span className="w-full truncate text-[10px] font-semibold text-[var(--dex-text)]">
                      {p.nameZh}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
