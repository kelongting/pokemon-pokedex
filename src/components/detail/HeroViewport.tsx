import { useMemo, useState } from 'react'
import { Sparkles, Volume2 } from 'lucide-react'
import { GlassBadge, GlassCard, GlassTabs } from '@/components/liquid-glass'
import { Switch } from '@/components/liquid-glass-safe-controls'
import { AudioControls } from '@/components/AudioControls'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { useTheme } from '@/hooks/useTheme'
import { getTypeStyle } from '@/lib/typeColors'
import type { ImageVariant, PokemonDetail } from '@/types/pokemon'

interface HeroViewportProps {
  detail: PokemonDetail
}

type DisplayMode = 'artwork' | 'home' | 'showdown'

function getShortHeroTag(detail: PokemonDetail): string | null {
  const tags = detail.tags ?? []
  if (tags.some((t) => t.includes('幻之'))) return '幻之'
  if (tags.some((t) => t.includes('传说'))) return '传说'
  if (tags.some((t) => t.includes('究极异兽'))) return '异兽'
  if (tags.some((t) => t.includes('悖谬'))) return '悖谬'
  if (tags.some((t) => t.includes('最初的伙伴'))) return '御三家'
  if (tags.some((t) => t.includes('超级进化'))) return 'Mega'
  if (tags.some((t) => t.includes('超极巨化'))) return '超极巨'
  return null
}

export function HeroViewport({ detail }: HeroViewportProps) {
  const { isDark } = useTheme()
  const [displayMode, setDisplayMode] = useState<DisplayMode>('artwork')
  const [isShiny, setIsShiny] = useState(false)
  const [showFemale, setShowFemale] = useState(false)
  const [selectedFormIdx, setSelectedFormIdx] = useState(0)

  const formChoices = useMemo(() => {
    const list: Array<{ name: string; types: string[]; note?: string }> = [
      { name: '默认形态', types: detail.types ?? [] },
    ]
    const seenNames = new Set<string>(['默认形态'])

    for (const rf of detail.regionalForms ?? []) {
      if (!rf?.name || seenNames.has(rf.name)) continue
      seenNames.add(rf.name)
      list.push({ name: rf.name, types: rf.types ?? detail.types, note: '地区形态' })
    }
    for (const ef of detail.evolution?.forms ?? []) {
      if (!ef?.name || seenNames.has(ef.name)) continue
      seenNames.add(ef.name)
      list.push({
        name: ef.name,
        types: ef.types?.length ? ef.types : detail.types,
        note: '形态变化',
      })
    }
    return list
  }, [detail.types, detail.regionalForms, detail.evolution?.forms])

  const activeForm = formChoices[selectedFormIdx] ?? formChoices[0]
  const activeTypes = activeForm?.types?.length ? activeForm.types : detail.types ?? ['一般']
  const primaryStyle = getTypeStyle(activeTypes[0] ?? '一般')
  const secondaryStyle = getTypeStyle(activeTypes[1] ?? activeTypes[0] ?? '一般')

  const activeVariant: ImageVariant = useMemo(() => {
    if (showFemale) return 'home-female'
    if (displayMode === 'home') return isShiny ? 'home-shiny' : 'home'
    if (displayMode === 'showdown') return isShiny ? 'showdown-shiny' : 'showdown'
    return isShiny ? 'artwork-shiny' : 'artwork'
  }, [displayMode, isShiny, showFemale])

  const latestFlavor = useMemo(() => {
    const gens = [...(detail.distributions?.flavorTextsByGen ?? [])].sort((a, b) => b.gen - a.gen)
    for (const g of gens) {
      const entry = g.entries?.find((e) => e.text?.trim())
      if (entry) return entry.text.trim()
    }
    return detail.profile?.summaryParagraphs?.[0] ?? ''
  }, [detail.distributions?.flavorTextsByGen, detail.profile?.summaryParagraphs])

  const readText = latestFlavor
    ? `${detail.nameZh}，${detail.category || '宝可梦'}。${latestFlavor}`
    : `${detail.nameZh}，${detail.category || '宝可梦'}。`

  const shortTag = getShortHeroTag(detail)
  const fallbackVariant: ImageVariant = showFemale ? 'home' : isShiny ? 'artwork-shiny' : 'artwork'

  return (
    <section
      aria-label="宝可梦主观测视窗"
      className="relative isolate flex flex-col gap-4 rounded-[26px] border border-[var(--dex-border)] p-4 sm:p-5"
      style={{
        backgroundColor: isDark ? '#171c26' : '#f4efe9',
        backgroundImage: [
          `radial-gradient(circle at 22% 18%, ${primaryStyle.softGlow} 0%, transparent 56%)`,
          `radial-gradient(circle at 82% 72%, ${secondaryStyle.softGlow} 0%, transparent 58%)`,
          `linear-gradient(to right, ${isDark ? 'rgba(255,255,255,0.065)' : 'rgba(28,25,23,0.065)'} 1px, transparent 1px)`,
          `linear-gradient(to bottom, ${isDark ? 'rgba(255,255,255,0.065)' : 'rgba(28,25,23,0.065)'} 1px, transparent 1px)`,
        ].join(', '),
        backgroundSize: '100% 100%, 100% 100%, 24px 24px, 24px 24px',
      }}
    >
      {/* 顶部光学标记与显示模式切换 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="lg-num inline-flex items-center rounded-full border border-black/10 bg-white/75 px-2.5 py-0.5 text-xs font-bold tracking-wide text-stone-800 dark:border-white/15 dark:bg-slate-900/75 dark:text-slate-100">
            {detail.dexNumber}
          </span>
          <span className="inline-flex shrink-0 items-center rounded-full border border-sky-300/80 bg-sky-100/90 px-2 py-0.5 text-[11px] font-bold tracking-wide text-sky-900 dark:border-sky-700/80 dark:bg-sky-950/80 dark:text-sky-200">
            第 {detail.generation} 世代
          </span>
          {isShiny && (
            <GlassBadge className="bg-amber-500 text-stone-950" tint={0.86}>
              异色
            </GlassBadge>
          )}
          {shortTag && (
            <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-2 py-0.5 text-[11px] font-medium text-[var(--dex-text)]">
              {shortTag}
            </span>
          )}
        </div>

        <GlassTabs<DisplayMode>
          aria-label="立绘显示模式"
          size="sm"
          value={displayMode}
          onValueChange={(next) => {
            setDisplayMode(next)
            if (showFemale && next !== 'home') setShowFemale(false)
          }}
          options={[
            { value: 'artwork', label: '官图' },
            { value: 'home', label: '3D' },
            { value: 'showdown', label: '动图' },
          ]}
        />
      </div>

      {/* 中央观测台：真实内联 SVG 轨道底纹 + 高清同源立绘 */}
      <div className="relative flex aspect-square max-h-[360px] w-full items-center justify-center sm:max-h-[400px]">
        <svg
          viewBox="0 0 360 360"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 size-full opacity-45"
        >
          <circle
            cx="180"
            cy="180"
            r="142"
            fill="none"
            stroke={primaryStyle.hex}
            strokeOpacity="0.32"
            strokeWidth="1.5"
            strokeDasharray="6 8"
          />
          <circle
            cx="180"
            cy="180"
            r="102"
            fill={primaryStyle.hex}
            fillOpacity={isDark ? '0.14' : '0.10'}
          />
          <circle
            cx="180"
            cy="180"
            r="56"
            fill="none"
            stroke={secondaryStyle.hex}
            strokeOpacity="0.28"
            strokeWidth="1.5"
          />
          <line
            x1="28"
            y1="180"
            x2="112"
            y2="180"
            stroke={primaryStyle.hex}
            strokeOpacity="0.25"
            strokeWidth="1.5"
          />
          <line
            x1="248"
            y1="180"
            x2="332"
            y2="180"
            stroke={primaryStyle.hex}
            strokeOpacity="0.25"
            strokeWidth="1.5"
          />
        </svg>

        <MediaImage
          id={detail.id}
          variant={activeVariant}
          fallbackVariant={fallbackVariant}
          alt={`${detail.nameZh}${isShiny ? '（异色）' : ''}${showFemale ? '（雌性外观）' : ''}`}
          eager
          className="relative z-10 size-full max-w-[340px] p-3"
          imgClassName="drop-shadow-[0_12px_20px_rgba(0,0,0,0.22)]"
        />

        {/* 右上角轻量提示：当前呈现模式 */}
        <span className="absolute right-2 bottom-2 z-20 inline-flex items-center gap-1 rounded-full border border-black/10 bg-white/80 px-2.5 py-0.5 text-[11px] font-medium text-stone-700 dark:border-white/15 dark:bg-slate-900/80 dark:text-slate-200">
          <Sparkles className="size-3" />
          {showFemale
            ? 'HOME 雌性外观'
            : displayMode === 'showdown'
              ? isShiny
                ? '异色动态图'
                : '动态图'
              : displayMode === 'home'
                ? isShiny
                  ? 'HOME 异色 3D'
                  : 'HOME 3D'
                : isShiny
                  ? '异色官方立绘'
                  : '官方立绘'}
        </span>
      </div>

      {/* 悬浮玻璃操控与档案摘要卡（悬浮于真实渐变底纹与网格之上） */}
      <GlassCard
        tint={isDark ? 0.68 : 0.78}
        blur={6}
        className="relative z-20 rounded-3xl p-4"
      >
        <div className="flex flex-col gap-3">
          {/* 名称与属性 */}
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h1 className="text-2xl font-extrabold tracking-tight text-stone-900 dark:text-white">
                {detail.nameZh}
              </h1>
              <p className="mt-0.5 text-xs font-medium text-stone-600 dark:text-slate-300">
                {[detail.nameJa, detail.nameEn].filter(Boolean).join(' · ') || '—'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {activeTypes.map((type) => (
                <TypeBadge key={type} type={type} />
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-700 dark:text-slate-200">
            <span>分类：{detail.category || '未知分类'}</span>
            <span>·</span>
            <span>登场：{detail.originRegion || `第 ${detail.generation} 世代`}</span>
          </div>

          {/* 异色与雌性开关（纯 Canvas 安全控件） */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-black/8 bg-black/[0.04] px-3 py-2 dark:border-white/10 dark:bg-white/[0.06]">
            <Switch
              size="sm"
              label="异色外观"
              checked={isShiny}
              color="#f59e0b"
              onChange={(checked) => {
                setIsShiny(checked)
                if (checked && showFemale) setShowFemale(false)
              }}
            />
            <Switch
              size="sm"
              label="雌性差异"
              checked={showFemale}
              color="#ec4899"
              onChange={(checked) => {
                setShowFemale(checked)
                if (checked) {
                  setDisplayMode('home')
                  setIsShiny(false)
                }
              }}
            />
          </div>

          {/* 多形态快捷切换 */}
          {formChoices.length > 1 && (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[11px] font-medium text-stone-600 dark:text-slate-300">
                <span>形态属性预览（共 {formChoices.length} 种）</span>
                {selectedFormIdx > 0 && <span>立绘保留全国默认图</span>}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {formChoices.slice(0, 8).map((form, idx) => {
                  const active = idx === selectedFormIdx
                  return (
                    <button
                      key={`${form.name}-${idx}`}
                      type="button"
                      onClick={() => setSelectedFormIdx(idx)}
                      className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                        active
                          ? 'border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                          : 'border-black/10 bg-white/70 text-stone-800 hover:bg-white dark:border-white/15 dark:bg-white/10 dark:text-slate-100 dark:hover:bg-white/20'
                      }`}
                    >
                      {form.name}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* 叫声与语音朗读（复用 AudioControls） */}
          <div className="border-t border-black/10 pt-3 dark:border-white/10">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-stone-600 dark:text-slate-300">
              <Volume2 className="size-3.5" />
              <span>叫声与图鉴语音</span>
            </div>
            <AudioControls
              id={detail.id}
              nameZh={detail.nameZh}
              slug={detail.slug}
              readText={readText}
              size="sm"
              showLegacy
            />
          </div>
        </div>
      </GlassCard>
    </section>
  )
}
