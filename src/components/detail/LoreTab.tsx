import { useMemo } from 'react'
import { Sparkles } from 'lucide-react'
import {
  GlassAccordion,
  GlassAccordionContent,
  GlassAccordionItem,
  GlassAccordionTrigger,
} from '@/components/liquid-glass/glass-accordion'
import { useTheme } from '@/hooks/useTheme'
import { getTypeStyle } from '@/lib/typeColors'
import type { PokemonDetail } from '@/types/pokemon'

interface LoreTabProps {
  detail: PokemonDetail
}

export function LoreTab({ detail }: LoreTabProps) {
  const { isDark } = useTheme()
  const lore = detail.lore ?? { anime: [], spinOff: [], names: [], origin: [], trivia: [] }
  const anime = lore.anime ?? []
  const spinOff = lore.spinOff ?? []
  const names = lore.names ?? []
  const origin = lore.origin ?? []
  const trivia = lore.trivia ?? []

  const primaryStyle = getTypeStyle(detail.types?.[0] ?? '一般')
  const secondaryStyle = getTypeStyle(detail.types?.[1] ?? detail.types?.[0] ?? '一般')

  const defaultOpen = useMemo(() => {
    if (names.length > 0) return ['names']
    if (origin.length > 0) return ['origin']
    if (anime.length > 0) return ['anime']
    return ['trivia']
  }, [names.length, origin.length, anime.length])

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
          <Sparkles className="size-4 text-[var(--dex-text-muted)]" />
          动画、衍生与趣闻档案
        </h2>
        <span className="text-xs text-[var(--dex-text-muted)]">
          点击任意瓦片展开或收起，支持同时打开多项
        </span>
      </div>

      {/* 背后提供柔和真实底纹，让手风琴玻璃瓦片呈现清晰折射效果 */}
      <div
        className="rounded-3xl border border-[var(--dex-border)] p-3 sm:p-4"
        style={{
          backgroundColor: isDark ? '#151a24' : '#f1ebe4',
          backgroundImage: [
            `radial-gradient(circle at 12% 15%, ${primaryStyle.softGlow} 0%, transparent 50%)`,
            `radial-gradient(circle at 88% 85%, ${secondaryStyle.softGlow} 0%, transparent 50%)`,
            `linear-gradient(to right, ${isDark ? 'rgba(255,255,255,0.05)' : 'rgba(28,25,23,0.05)'} 1px, transparent 1px)`,
            `linear-gradient(to bottom, ${isDark ? 'rgba(255,255,255,0.05)' : 'rgba(28,25,23,0.05)'} 1px, transparent 1px)`,
          ].join(', '),
          backgroundSize: '100% 100%, 100% 100%, 28px 28px, 28px 28px',
        }}
      >
        <GlassAccordion variant="tiles" multiple defaultValue={defaultOpen}>
          {/* 电视动画重要登场 */}
          <GlassAccordionItem value="anime">
            <GlassAccordionTrigger>
              <span>电视动画重要登场（{anime.length}）</span>
            </GlassAccordionTrigger>
            <GlassAccordionContent>
              {anime.length > 0 ? (
                <div className="flex flex-col gap-2.5 pt-1">
                  {anime.map((item, idx) => (
                    <div
                      key={`${item.title}-${idx}`}
                      className="rounded-2xl border border-black/8 bg-black/[0.03] p-3 dark:border-white/10 dark:bg-white/[0.04]"
                    >
                      <h4 className="text-sm font-bold text-[var(--dex-text)]">
                        {item.title || `登场记录 ${idx + 1}`}
                      </h4>
                      {item.summary && (
                        <p className="mt-1 text-sm leading-relaxed text-[var(--dex-text)]/85">
                          {item.summary}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-[var(--dex-text-muted)]">该词条暂无此项记录。</p>
              )}
            </GlassAccordionContent>
          </GlassAccordionItem>

          {/* 旁支系列 */}
          <GlassAccordionItem value="spinOff">
            <GlassAccordionTrigger>
              <span>旁支系列游戏（{spinOff.length}）</span>
            </GlassAccordionTrigger>
            <GlassAccordionContent>
              {spinOff.length > 0 ? (
                <div className="flex flex-col gap-2.5 pt-1">
                  {spinOff.map((item, idx) => (
                    <div
                      key={`${item.title}-${idx}`}
                      className="rounded-2xl border border-black/8 bg-black/[0.03] p-3 dark:border-white/10 dark:bg-white/[0.04]"
                    >
                      <h4 className="text-sm font-bold text-[var(--dex-text)]">
                        {item.title || `旁支记录 ${idx + 1}`}
                      </h4>
                      {item.text && (
                        <p className="mt-1 text-sm leading-relaxed text-[var(--dex-text)]/85">
                          {item.text}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-[var(--dex-text-muted)]">该词条暂无此项记录。</p>
              )}
            </GlassAccordionContent>
          </GlassAccordionItem>

          {/* 各语言命名来源 */}
          <GlassAccordionItem value="names">
            <GlassAccordionTrigger>
              <span>各语言命名来源表（{names.length}）</span>
            </GlassAccordionTrigger>
            <GlassAccordionContent>
              {names.length > 0 ? (
                <div className="dex-table-scroll dex-scroll mt-1 rounded-2xl border border-black/10 dark:border-white/10">
                  <table className="w-full min-w-[460px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-black/10 bg-black/[0.04] text-xs font-semibold text-[var(--dex-text-muted)] dark:border-white/10 dark:bg-white/[0.06]">
                        <th className="px-3 py-2 whitespace-nowrap">语言</th>
                        <th className="px-3 py-2 whitespace-nowrap">名称</th>
                        <th className="px-3 py-2">含义 / 来源</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/8 dark:divide-white/8">
                      {names.map((item, idx) => (
                        <tr key={`${item.language}-${item.name}-${idx}`}>
                          <td className="px-3 py-2 text-xs font-semibold whitespace-nowrap text-[var(--dex-text-muted)]">
                            {item.language || '—'}
                          </td>
                          <td className="px-3 py-2 text-sm font-bold text-[var(--dex-text)]">
                            {item.name || '—'}
                          </td>
                          <td className="px-3 py-2 text-xs leading-relaxed text-[var(--dex-text)]/85">
                            {item.meaning || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-[var(--dex-text-muted)]">该词条暂无此项记录。</p>
              )}
            </GlassAccordionContent>
          </GlassAccordionItem>

          {/* 原型剖析 */}
          <GlassAccordionItem value="origin">
            <GlassAccordionTrigger>
              <span>原型剖析与设计理念（{origin.length}）</span>
            </GlassAccordionTrigger>
            <GlassAccordionContent>
              {origin.length > 0 ? (
                <ul className="flex flex-col gap-2 pt-1 text-sm leading-relaxed text-[var(--dex-text)]/90">
                  {origin.map((text, idx) => (
                    <li
                      key={idx}
                      className="rounded-xl border border-black/8 bg-black/[0.03] px-3.5 py-2.5 dark:border-white/10 dark:bg-white/[0.04]"
                    >
                      {text}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-[var(--dex-text-muted)]">该词条暂无此项记录。</p>
              )}
            </GlassAccordionContent>
          </GlassAccordionItem>

          {/* 冷知识细节 */}
          <GlassAccordionItem value="trivia">
            <GlassAccordionTrigger>
              <span>细节与冷知识（{trivia.length}）</span>
            </GlassAccordionTrigger>
            <GlassAccordionContent>
              {trivia.length > 0 ? (
                <ul className="flex flex-col gap-2 pt-1 text-sm leading-relaxed text-[var(--dex-text)]/90">
                  {trivia.map((text, idx) => (
                    <li
                      key={idx}
                      className="rounded-xl border border-black/8 bg-black/[0.03] px-3.5 py-2.5 dark:border-white/10 dark:bg-white/[0.04]"
                    >
                      {text}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-[var(--dex-text-muted)]">该词条暂无此项记录。</p>
              )}
            </GlassAccordionContent>
          </GlassAccordionItem>
        </GlassAccordion>
      </div>
    </div>
  )
}
