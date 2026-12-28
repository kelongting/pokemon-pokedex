import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useBackHandler } from '@/lib/backHandler'
import { BookOpen, Check, Copy, Search, Sparkles, X } from 'lucide-react'
import { useItemDialog } from '@/components/ItemDetailDialog'
import { ItemIcon } from '@/components/ItemIcon'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { TEAM_TEMPLATES } from '@/data/teamTemplates'
import { getItemDesc } from '@/data/competitiveItems'
import { getMemberDisplayName } from '@/lib/teamBuilderEngine'
import type { BattleRosterEntry } from '@/types/battle'
import type {
  TeamTemplate,
  TeamTemplateDifficulty,
  TeamTemplateModeTag,
  TeamTemplateTheme,
} from '@/types/team'

export interface TeamTemplateGalleryProps {
  rosterMap: ReadonlyMap<string, BattleRosterEntry>
  caughtSet: ReadonlySet<number>
  onApplyTemplate: (template: TeamTemplate) => void
}

type SceneFilter = 'all' | TeamTemplateModeTag | 'weather-tr'

const SCENE_OPTIONS: ReadonlyArray<{ value: SceneFilter; label: string }> = [
  { value: 'all', label: '全部场景' },
  { value: 'story', label: '新手通关' },
  { value: 'single', label: '单打上分' },
  { value: 'double', label: '双打 VGC' },
  { value: 'weather-tr', label: '天气与空间' },
  { value: 'restricted', label: '神兽规则' },
]

const DIFF_OPTIONS: ReadonlyArray<{ value: 'all' | TeamTemplateDifficulty; label: string }> = [
  { value: 'all', label: '全部难度' },
  { value: '入门', label: '入门推荐' },
  { value: '进阶', label: '进阶' },
  { value: '硬核', label: '硬核' },
]

const THEME_GLOW: Record<TeamTemplateTheme, string> = {
  emerald: 'rgba(16, 185, 129, 0.22)',
  sky: 'rgba(14, 165, 233, 0.24)',
  amber: 'rgba(245, 158, 11, 0.24)',
  violet: 'rgba(139, 92, 246, 0.24)',
  rose: 'rgba(244, 63, 94, 0.22)',
  slate: 'rgba(100, 116, 139, 0.22)',
}

const DIFF_BADGE_CLASS: Record<TeamTemplateDifficulty, string> = {
  入门: 'border-emerald-500/40 bg-emerald-500/12 text-emerald-800 dark:text-emerald-200',
  进阶: 'border-sky-500/40 bg-sky-500/12 text-sky-800 dark:text-sky-200',
  硬核: 'border-violet-500/40 bg-violet-500/12 text-violet-800 dark:text-violet-200',
}

export function TeamTemplateGallery({
  rosterMap,
  caughtSet,
  onApplyTemplate,
}: TeamTemplateGalleryProps) {
  const { openItem } = useItemDialog()
  const [query, setQuery] = useState('')
  const [scene, setScene] = useState<SceneFilter>('all')
  const [diff, setDiff] = useState<'all' | TeamTemplateDifficulty>('all')
  const [preview, setPreview] = useState<TeamTemplate | null>(null)

  useBackHandler(
    Boolean(preview),
    () => {
      setPreview(null)
      return true
    },
    { priority: 10, id: 'team-template-preview-drawer' },
  )

  useEffect(() => {
    if (!preview) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreview(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [preview])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return TEAM_TEMPLATES.filter((tpl) => {
      if (scene === 'weather-tr') {
        const hit =
          tpl.archetype.includes('雨') ||
          tpl.archetype.includes('晴') ||
          tpl.archetype.includes('沙') ||
          tpl.archetype.includes('雪') ||
          tpl.archetype.includes('空间') ||
          tpl.archetype.includes('顺风') ||
          tpl.archetype.includes('电场')
        if (!hit) return false
      } else if (scene !== 'all' && !tpl.modeTags.includes(scene)) {
        return false
      }
      if (diff !== 'all' && tpl.difficulty !== diff) return false
      if (q) {
        const memberNames = tpl.members
          .map((m) => rosterMap.get(m.entryKey)?.speciesName ?? '')
          .join(' ')
        const hay = `${tpl.name} ${tpl.archetype} ${tpl.pitch} ${tpl.tags.join(' ')} ${tpl.modeLabel} ${memberNames}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    }).sort((a, b) => {
      // 默认入门置顶，其次按 A -> B -> C 顺序
      const dOrder = { 入门: 0, 进阶: 1, 硬核: 2 }
      if (diff === 'all' && scene === 'all' && !query.trim()) {
        return dOrder[a.difficulty] - dOrder[b.difficulty]
      }
      return 0
    })
  }, [query, scene, diff, rosterMap])

  return (
    <div className="flex flex-col gap-4">
      {/* 极简两行筛选 */}
      <div className="flex flex-col gap-2.5 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 p-3.5 backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜模板名、战术（雨天/空间）或宝可梦（喷火龙/快龙）…"
              className="h-9 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 pr-3 pl-9 text-xs text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)] focus:border-sky-400/70"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {DIFF_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setDiff(opt.value)}
                className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  diff === opt.value
                    ? 'border-sky-500/70 bg-sky-500/16 text-sky-800 dark:text-sky-200'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/50 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {SCENE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setScene(opt.value)}
              className={`cursor-pointer rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                scene === opt.value
                  ? 'border-[var(--dex-text)]/35 bg-[var(--dex-text)] text-[var(--dex-screen-bg)]'
                  : 'border-[var(--dex-border)] bg-transparent text-[var(--dex-text-muted)] hover:bg-[var(--dex-panel-subtle)]/70 hover:text-[var(--dex-text)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
          <span className="ml-auto text-[11px] text-[var(--dex-text-muted)]">
            共 {filtered.length} 套真实机检模板
          </span>
        </div>
      </div>

      {/* 模板卡片网格 */}
      {filtered.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/60 p-10 text-center text-sm text-[var(--dex-text-muted)]">
          没找到匹配的模板，试试清空搜索词或切回「全部场景」。
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((tpl) => {
            const ownedCount = tpl.members.filter((m) => {
              const id = Number.parseInt(m.entryKey.split(':')[0] ?? '', 10)
              return caughtSet.has(id)
            }).length
            return (
              <article
                key={tpl.id}
                className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4 backdrop-blur-md transition-all hover:border-sky-400/65 hover:shadow-md"
                style={{
                  backgroundImage: `radial-gradient(120% 80% at 15% -15%, ${THEME_GLOW[tpl.theme]} 0%, transparent 65%)`,
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-bold text-[var(--dex-text)] sm:text-[15px]">
                      {tpl.name}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${DIFF_BADGE_CLASS[tpl.difficulty]}`}
                      >
                        {tpl.difficulty}
                      </span>
                      <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[10px] font-medium text-[var(--dex-text-muted)] dark:bg-white/[0.08]">
                        {tpl.modeLabel}
                      </span>
                    </div>
                  </div>
                  {caughtSet.size > 0 && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/14 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-200">
                      <Check className="size-3" />
                      已有 {ownedCount}/6
                    </span>
                  )}
                </div>

                {/* 6 只立绘队列 */}
                <div className="grid grid-cols-6 gap-1.5">
                  {tpl.members.map((m) => {
                    const entry = rosterMap.get(m.entryKey)
                    const fallbackId = Number.parseInt(m.entryKey.split(':')[0] ?? '1', 10)
                    return (
                      <div
                        key={m.entryKey}
                        title={entry ? getMemberDisplayName(entry) : m.entryKey}
                        className="flex aspect-square items-center justify-center rounded-2xl border border-[var(--dex-border)]/70 bg-[var(--dex-panel-subtle)]/75 p-1"
                      >
                        <MediaImage
                          id={entry?.mediaId ?? fallbackId}
                          fallbackId={fallbackId}
                          alt={entry ? getMemberDisplayName(entry) : m.entryKey}
                          className="size-full"
                        />
                      </div>
                    )
                  })}
                </div>

                <p className="line-clamp-2 text-xs leading-relaxed text-[var(--dex-text-muted)]">
                  {tpl.pitch}
                </p>

                <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap gap-1">
                    {tpl.tags.slice(0, 2).map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full bg-black/[0.045] px-2 py-0.5 text-[10px] font-medium text-[var(--dex-text-muted)] dark:bg-white/[0.07]"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPreview(tpl)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 px-3 py-1.5 text-[11px] font-semibold text-[var(--dex-text)] transition-colors hover:border-sky-400/60"
                    >
                      <BookOpen className="size-3" />
                      看打法
                    </button>
                    <button
                      type="button"
                      onClick={() => onApplyTemplate(tpl)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--dex-text)] px-3 py-1.5 text-[11px] font-semibold text-[var(--dex-screen-bg)] transition-opacity hover:opacity-90"
                    >
                      <Copy className="size-3" />
                      一键抄作业
                    </button>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {/* 右侧模板详情抽屉 */}
      {preview &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex justify-end"
            role="dialog"
            aria-modal="true"
            aria-label={`${preview.name} 打法详情`}
          >
            <div
              className="fixed inset-0 bg-slate-950/48 backdrop-blur-[2px]"
              onClick={() => setPreview(null)}
            />
            <aside className="relative z-10 flex h-full w-full max-w-2xl flex-col overflow-hidden border-l border-[var(--dex-border)]/80 bg-[var(--dex-screen-bg)]/96 shadow-2xl backdrop-blur-xl">
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--dex-border)]/70 bg-[var(--dex-panel-bg)]/85 px-4 py-3 sm:px-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate text-base font-bold text-[var(--dex-text)]">
                      {preview.name}
                    </h2>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${DIFF_BADGE_CLASS[preview.difficulty]}`}
                    >
                      {preview.difficulty}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--dex-text-muted)]">
                    {preview.modeLabel} · {preview.genLabel} · {preview.archetype}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  aria-label="关闭模板详情"
                  className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
                >
                  <X className="size-4" />
                </button>
              </div>

              <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-5">
                {/* 2 步开局打法口诀 */}
                <section className="rounded-2xl border border-amber-400/40 bg-amber-500/8 p-4">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-200">
                    <Sparkles className="size-3.5" />
                    2 步开局打法口诀（看完就会用）
                  </h3>
                  <ol className="mt-2 space-y-1.5 text-xs leading-relaxed text-[var(--dex-text)]">
                    <li>
                      <span className="mr-1.5 inline-flex size-4 items-center justify-center rounded-full bg-amber-500/20 text-[10px] font-bold text-amber-800 dark:text-amber-200">
                        1
                      </span>
                      {preview.playstyleSteps[0]}
                    </li>
                    <li>
                      <span className="mr-1.5 inline-flex size-4 items-center justify-center rounded-full bg-amber-500/20 text-[10px] font-bold text-amber-800 dark:text-amber-200">
                        2
                      </span>
                      {preview.playstyleSteps[1]}
                    </li>
                  </ol>
                </section>

                {/* 怕什么 & 来源 */}
                <section className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 p-3.5 text-xs leading-relaxed">
                  <p className="font-semibold text-[var(--dex-text)]">常见怕什么与应对</p>
                  <p className="mt-1 text-[var(--dex-text-muted)]">{preview.weaknessNote}</p>
                  <p className="mt-2 border-t border-[var(--dex-border)]/60 pt-2 text-[11px] text-[var(--dex-text-muted)]">
                    依据来源：{preview.sourceNote}
                  </p>
                </section>

                {/* 完整 6 只明细 */}
                <section className="space-y-2.5">
                  <h3 className="text-xs font-bold text-[var(--dex-text)]">
                    完整 6 只配置（均经本地真实数据核验）
                  </h3>
                  {preview.members.map((m, idx) => {
                    const entry = rosterMap.get(m.entryKey)
                    const fallbackId = Number.parseInt(m.entryKey.split(':')[0] ?? '1', 10)
                    const name = entry ? getMemberDisplayName(entry) : m.entryKey
                    const itemDesc = getItemDesc(m.item)
                    return (
                      <div
                        key={m.entryKey}
                        className="flex items-start gap-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-3"
                      >
                        <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-[var(--dex-panel-subtle)]/80 p-1">
                          <MediaImage
                            id={entry?.mediaId ?? fallbackId}
                            fallbackId={fallbackId}
                            alt={name}
                            className="size-full"
                          />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="lg-num text-[11px] font-semibold text-[var(--dex-text-muted)]">
                              #{idx + 1}
                            </span>
                            <span className="text-sm font-bold text-[var(--dex-text)]">{name}</span>
                            <span className="rounded-full bg-black/[0.06] px-2 py-0.5 text-[10px] font-semibold text-[var(--dex-text)] dark:bg-white/[0.1]">
                              {m.roleLabel}
                            </span>
                            {entry?.types.map((t) => (
                              <TypeBadge key={t} type={t} size="sm" />
                            ))}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--dex-text-muted)]">
                            <span>特性：{m.ability}</span>
                            <button
                              type="button"
                              onClick={() => openItem(m.item)}
                              title={itemDesc ? `${itemDesc}（点击查看道具详情）` : `查看「${m.item}」道具详情`}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 transition-colors hover:border-emerald-500/70 hover:bg-emerald-500/18 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#3291FF] dark:border-emerald-400/35 dark:bg-emerald-500/15 dark:text-emerald-200 dark:hover:bg-emerald-500/25"
                            >
                              <ItemIcon itemName={m.item} category="battle" size="xs" />
                              <span>道具：{m.item}</span>
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {m.moves.map((mv) => (
                              <span
                                key={mv}
                                className="rounded-lg bg-black/[0.045] px-2 py-0.5 text-[11px] font-medium text-[var(--dex-text)] dark:bg-white/[0.08]"
                              >
                                {mv}
                              </span>
                            ))}
                          </div>
                          <p className="text-[11px] leading-relaxed text-[var(--dex-text-muted)]">
                            {m.reason}
                          </p>
                        </div>
                      </div>
                    )
                  })}
                </section>
              </div>

              <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--dex-border)]/70 bg-[var(--dex-panel-bg)]/90 px-4 py-3 sm:px-5">
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="cursor-pointer rounded-full border border-[var(--dex-border)] px-4 py-2 text-xs font-semibold text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
                >
                  再看看
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onApplyTemplate(preview)
                    setPreview(null)
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--dex-text)] px-5 py-2 text-xs font-bold text-[var(--dex-screen-bg)] hover:opacity-90"
                >
                  <Copy className="size-3.5" />
                  一键套用到我的队伍
                </button>
              </div>
            </aside>
          </div>,
          document.body,
        )}
    </div>
  )
}
