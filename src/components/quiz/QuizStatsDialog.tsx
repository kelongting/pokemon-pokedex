import { useEffect, useMemo, useState } from 'react'
import { AudioLines, Award, BookOpenText, Eye, Sparkles, Trash2, Trophy } from 'lucide-react'
import { GlassButton, GlassTabs } from '@/components/liquid-glass'
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog'
import { useTheme } from '@/hooks/useTheme'
import { isAndroidApp } from '@/lib/platform'
import { ALL_GENERATIONS, getScopeStats } from '@/lib/quizStorage'
import { GENERATIONS } from '@/lib/typeColors'
import type { QuizMode, QuizStatsStore } from '@/types/quiz'

export interface QuizStatsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  stats: QuizStatsStore
  initialMode: QuizMode
  onClearStats: () => void
}

const MODE_TABS: Array<{ value: QuizMode; label: string; icon: React.ReactNode }> = [
  { value: 'silhouette', label: '剪影猜宠', icon: <Eye /> },
  { value: 'cry', label: '听声辨宠', icon: <AudioLines /> },
  { value: 'lore', label: '冷知识文案', icon: <BookOpenText /> },
]

export function QuizStatsDialog({
  open,
  onOpenChange,
  stats,
  initialMode,
  onClearStats,
}: QuizStatsDialogProps) {
  const { isDark, dialogOptics } = useTheme()
  const [activeMode, setActiveMode] = useState<QuizMode>(initialMode)
  const [confirmClear, setConfirmClear] = useState(false)

  useEffect(() => {
    if (open) {
      setActiveMode(initialMode)
      setConfirmClear(false)
    }
  }, [open, initialMode])

  // 全模式聚合统计汇总
  const overview = useMemo(() => {
    let totalPlayed = 0
    let totalCorrect = 0
    let perfectCorrect = 0
    let shinyEncountered = 0

    const modes: QuizMode[] = ['silhouette', 'cry', 'lore']
    for (const mode of modes) {
      const scopes = stats.byMode[mode] ?? {}
      for (const scope of Object.values(scopes)) {
        totalPlayed += scope.totalPlayed
        totalCorrect += scope.totalCorrect
        perfectCorrect += scope.perfectCorrect
        shinyEncountered += scope.shinyEncountered
      }
    }

    const accuracy = totalPlayed > 0 ? `${Math.round((totalCorrect / totalPlayed) * 100)}%` : '—'
    const perfectRate =
      totalCorrect > 0 ? `${Math.round((perfectCorrect / totalCorrect) * 100)}%` : '—'

    return {
      totalPlayed,
      totalCorrect,
      perfectCorrect,
      shinyEncountered,
      accuracy,
      perfectRate,
    }
  }, [stats])

  const allScope = getScopeStats(stats, activeMode, 'all')
  const customScope = getScopeStats(stats, activeMode, 'custom')

  const handleConfirmClear = () => {
    onClearStats()
    setConfirmClear(false)
  }

  return (
    <GlassDialog open={open} onOpenChange={onOpenChange}>
      <GlassDialogContent
        tint={isDark ? 0.86 : 0.94}
        optics={dialogOptics}
        className={`w-[min(44rem,calc(100%-2rem))] ${isDark ? 'text-white' : 'text-neutral-900'}`}
      >
        <GlassDialogTitle className="flex items-center gap-2 text-neutral-900 dark:text-white">
          <Trophy className="size-5 shrink-0 text-amber-500 dark:text-amber-400" />
          <span>训练家战绩墙</span>
        </GlassDialogTitle>

        <GlassDialogDescription className="text-neutral-600 dark:text-slate-300">
          本地持久化记录三大玩法各世代口径最高连胜、一发入魂完美率与异色邂逅次数
        </GlassDialogDescription>

        <div className="dex-scroll flex min-h-0 max-h-[66vh] flex-col gap-4 overflow-y-auto pr-1">
          {/* 顶部总览汇总 4 卡 */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] p-3">
              <span className="text-[11px] font-medium text-neutral-500 dark:text-slate-400">
                累计答题
              </span>
              <div className="lg-num mt-1 text-xl font-bold text-neutral-900 dark:text-white">
                {overview.totalPlayed}
              </div>
              <span className="lg-num text-[11px] text-neutral-500 dark:text-slate-400">
                答对 {overview.totalCorrect} 题
              </span>
            </div>

            <div className="rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] p-3">
              <span className="text-[11px] font-medium text-neutral-500 dark:text-slate-400">
                总正确率
              </span>
              <div className="lg-num mt-1 text-xl font-bold text-emerald-600 dark:text-emerald-400">
                {overview.accuracy}
              </div>
              <span className="text-[11px] text-neutral-500 dark:text-slate-400">
                全模式综合
              </span>
            </div>

            <div className="rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] p-3">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-neutral-500 dark:text-slate-400">
                <Award className="size-3 text-sky-500" />
                一发入魂率
              </span>
              <div className="lg-num mt-1 text-xl font-bold text-sky-600 dark:text-sky-400">
                {overview.perfectRate}
              </div>
              <span className="lg-num text-[11px] text-neutral-500 dark:text-slate-400">
                无提示 {overview.perfectCorrect} 次
              </span>
            </div>

            <div className="rounded-2xl border border-amber-300/70 bg-amber-50/85 p-3 dark:border-amber-400/30 dark:bg-amber-500/10">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800 dark:text-amber-200">
                <Sparkles className="size-3" />
                异色邂逅
              </span>
              <div className="lg-num mt-1 text-xl font-bold text-amber-700 dark:text-amber-300">
                {overview.shinyEncountered}
              </div>
              <span className="text-[11px] text-amber-700/80 dark:text-amber-200/75">
                剪影 1/64 彩蛋
              </span>
            </div>
          </div>

          {/* 分模式页签 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {isAndroidApp() ? (
              <div className="android-no-scrollbar max-w-full overflow-x-auto">
                <GlassTabs
                  aria-label="选择查看战绩的玩法模式"
                  size="sm"
                  value={activeMode}
                  onValueChange={setActiveMode}
                  options={MODE_TABS}
                />
              </div>
            ) : (
              <GlassTabs
                aria-label="选择查看战绩的玩法模式"
                size="sm"
                value={activeMode}
                onValueChange={setActiveMode}
                options={MODE_TABS}
              />
            )}
            <span className="text-[11px] text-neutral-500 dark:text-slate-400">
              按当前玩法展示分层最高连胜
            </span>
          </div>

          {/* 全世代 + 自定义组合双核心卡 */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {[
              { key: 'all', title: '全世代最高连胜', desc: '1–9 世代全图鉴口径', data: allScope },
              {
                key: 'custom',
                title: '自定义组合最高连胜',
                desc: '多世代自由筛选口径',
                data: customScope,
              },
            ].map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] px-4 py-3"
              >
                <div>
                  <div className="text-sm font-bold text-neutral-900 dark:text-white">
                    {item.title}
                  </div>
                  <div className="text-[11px] text-neutral-500 dark:text-slate-400">
                    {item.desc} · 答题 {item.data.totalPlayed} / 无提示 {item.data.perfectCorrect}
                  </div>
                </div>
                <div className="flex flex-col items-end">
                  <span className="lg-num text-2xl font-extrabold text-amber-600 dark:text-amber-400">
                    {item.data.bestStreak}
                  </span>
                  <span className="text-[10px] font-medium text-neutral-500 dark:text-slate-400">
                    最高连胜
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* 第 1~9 世代徽章式最高连胜矩阵 */}
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold tracking-wider text-neutral-600 dark:text-slate-300">
              第 1～9 世代单代徽章战绩
            </h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {ALL_GENERATIONS.map((gen) => {
                const info = GENERATIONS.find((g) => g.gen === gen)
                const scope = getScopeStats(stats, activeMode, `gen-${gen}`)
                const hasRecord = scope.bestStreak > 0
                return (
                  <div
                    key={gen}
                    className={`flex items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 ${
                      hasRecord
                        ? 'border-sky-300/80 bg-sky-50/75 dark:border-sky-500/40 dark:bg-sky-500/12'
                        : 'border-neutral-200/85 bg-white/75 dark:border-white/10 dark:bg-white/[0.04]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-neutral-900 dark:text-white">
                        第 {gen} 世代
                      </div>
                      <div className="truncate text-[11px] text-neutral-500 dark:text-slate-400">
                        {info?.region ?? ''} · {scope.totalCorrect}/{scope.totalPlayed}
                      </div>
                    </div>
                    <span
                      className={`lg-num inline-flex min-w-9 items-center justify-center rounded-full px-2 py-0.5 text-sm font-extrabold ${
                        hasRecord
                          ? 'bg-sky-600 text-white dark:bg-sky-500'
                          : 'bg-neutral-200/80 text-neutral-500 dark:bg-white/10 dark:text-slate-400'
                      }`}
                    >
                      {scope.bestStreak}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>

          {/* 二次确认清空战绩区 */}
          {confirmClear && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-rose-400/60 bg-rose-50/90 px-4 py-3 text-xs dark:border-rose-500/40 dark:bg-rose-950/40">
              <span className="font-semibold text-rose-900 dark:text-rose-100">
                确认清空全部玩法的本地连胜与统计纪录吗？此操作无法撤销。
              </span>
              <div className="flex items-center gap-2">
                <GlassButton size="sm" onClick={() => setConfirmClear(false)}>
                  取消
                </GlassButton>
                <GlassButton
                  size="sm"
                  material="tinted"
                  className="bg-rose-600 text-white"
                  onClick={handleConfirmClear}
                >
                  确认清空
                </GlassButton>
              </div>
            </div>
          )}
        </div>

        <GlassDialogFooter>
          {!confirmClear && (
            <button
              type="button"
              disabled={overview.totalPlayed === 0}
              onClick={() => setConfirmClear(true)}
              className="inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-full bg-neutral-900/10 px-5 text-[15px] font-semibold text-[#ff383c] transition-colors hover:bg-neutral-900/15 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-white/10 dark:text-[#ff4245] dark:hover:bg-white/15"
            >
              <Trash2 className="size-4" />
              清空本地战绩
            </button>
          )}
          <GlassDialogClose variant="solid">关闭</GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}
