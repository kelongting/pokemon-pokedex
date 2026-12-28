import { useEffect, useMemo, useState } from 'react'
import { Sparkles, Volume2 } from 'lucide-react'
import { GlassBadge, GlassCard, GlassTabs } from '@/components/liquid-glass'
import { Switch } from '@/components/liquid-glass-safe-controls'
import { AudioControls } from '@/components/AudioControls'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { useTheme } from '@/hooks/useTheme'
import { isAndroidApp } from '@/lib/platform'
import { getTypeStyle } from '@/lib/typeColors'
import type { ImageVariant, PokemonDetail, PokemonFormProfile } from '@/types/pokemon'

interface HeroViewportProps {
  detail: PokemonDetail
  forms: PokemonFormProfile[]
  activeForm: PokemonFormProfile
  onSelectForm: (formKey: string) => void
}

type DisplayMode = 'artwork' | 'home' | 'showdown'

function getShortHeroTag(detail: PokemonDetail, activeForm: PokemonFormProfile): string | null {
  if (activeForm.kind === 'mega') return 'Mega'
  if (activeForm.kind === 'gmax') return '超极巨'
  if (activeForm.kind === 'primal') return '原始'
  if (activeForm.kind === 'regional') return '地区'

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

export function HeroViewport({
  detail,
  forms,
  activeForm,
  onSelectForm,
}: HeroViewportProps) {
  const { isDark } = useTheme()
  const isAndroid = isAndroidApp()
  const [displayMode, setDisplayMode] = useState<DisplayMode>('artwork')
  const [isShiny, setIsShiny] = useState(false)
  const [showFemale, setShowFemale] = useState(false)

  const isDefaultForm = activeForm.key === 'default' || activeForm.key === forms[0]?.key

  // 切换至非默认形态时自动关闭雌性开关（绝大多数特殊形态无独立雌性渲染）
  useEffect(() => {
    if (!isDefaultForm && showFemale) {
      setShowFemale(false)
    }
  }, [isDefaultForm, showFemale])

  const activeTypes = activeForm.types?.length ? activeForm.types : detail.types ?? ['一般']
  const activeCategory = activeForm.category || detail.category || '未知分类'
  const primaryStyle = getTypeStyle(activeTypes[0] ?? '一般')
  const secondaryStyle = getTypeStyle(activeTypes[1] ?? activeTypes[0] ?? '一般')

  const activeMediaId = activeForm.mediaId || detail.id

  const activeVariant: ImageVariant = useMemo(() => {
    if (showFemale && isDefaultForm) return 'home-female'
    if (displayMode === 'home') return isShiny ? 'home-shiny' : 'home'
    if (displayMode === 'showdown') return isShiny ? 'showdown-shiny' : 'showdown'
    return isShiny ? 'artwork-shiny' : 'artwork'
  }, [displayMode, isShiny, showFemale, isDefaultForm])

  const latestFlavor = useMemo(() => {
    const gens = [...(detail.distributions?.flavorTextsByGen ?? [])].sort((a, b) => b.gen - a.gen)
    for (const g of gens) {
      const entry = g.entries?.find((e) => e.text?.trim())
      if (entry) return entry.text.trim()
    }
    return detail.profile?.summaryParagraphs?.[0] ?? ''
  }, [detail.distributions?.flavorTextsByGen, detail.profile?.summaryParagraphs])

  const formSuffix = !isDefaultForm ? `，${activeForm.name}` : ''
  const readText = latestFlavor
    ? `${detail.nameZh}${formSuffix}，${activeCategory}。${latestFlavor}`
    : `${detail.nameZh}${formSuffix}，${activeCategory}。`

  const shortTag = getShortHeroTag(detail, activeForm)
  const fallbackVariant: ImageVariant =
    showFemale && isDefaultForm ? 'home' : isShiny ? 'artwork-shiny' : 'artwork'

  return (
    <section
      aria-label="宝可梦主观测视窗"
      className={`relative isolate flex flex-col border border-[var(--dex-border)] ${
        isAndroid ? 'gap-2.5 rounded-3xl p-3' : 'gap-4 rounded-[26px] p-4 sm:p-5'
      }`}
      style={{
        backgroundColor: 'var(--dex-stage-bg)',
        backgroundImage: [
          `radial-gradient(circle at 22% 18%, ${primaryStyle.softGlow} 0%, transparent 56%)`,
          `radial-gradient(circle at 82% 72%, ${secondaryStyle.softGlow} 0%, transparent 58%)`,
          'var(--dex-pattern-image)',
        ].join(', '),
        backgroundSize: '100% 100%, 100% 100%, var(--dex-pattern-size)',
      }}
    >
      {/* 顶部光学标记与显示模式切换 */}
      <div
        className={`flex flex-wrap items-center justify-between ${isAndroid ? 'gap-1.5' : 'gap-2'}`}
      >
        <div className={`flex flex-wrap items-center ${isAndroid ? 'gap-1.5' : 'gap-2'}`}>
          <span
            className={`lg-num inline-flex items-center rounded-full border border-black/10 bg-white/75 py-0.5 text-xs font-bold tracking-wide text-stone-800 dark:border-white/15 dark:bg-slate-900/75 dark:text-slate-100 ${
              isAndroid ? 'px-2' : 'px-2.5'
            }`}
          >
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

        {isAndroid ? (
          <div
            role="radiogroup"
            aria-label="立绘显示模式"
            className="inline-flex shrink-0 items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-0.5"
          >
            {(
              [
                { value: 'artwork', label: '官图' },
                { value: 'home', label: '3D' },
                { value: 'showdown', label: '动图' },
              ] as const
            ).map((opt) => {
              const active = displayMode === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    setDisplayMode(opt.value)
                    if (showFemale && opt.value !== 'home') setShowFemale(false)
                  }}
                  className={`h-7 cursor-pointer rounded-full px-2.5 text-[11px] font-bold whitespace-nowrap transition ${
                    active
                      ? 'bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                      : 'text-[var(--dex-text-muted)]'
                  }`}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        ) : (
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
        )}
      </div>

      {/* 中央观测台：真实内联 SVG 轨道底纹 + 当前形态高清同源立绘 */}
      <div
        className={`relative flex w-full items-center justify-center ${
          isAndroid ? 'h-[212px]' : 'aspect-square max-h-[360px] sm:max-h-[400px]'
        }`}
      >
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
          id={activeMediaId}
          fallbackId={detail.id}
          variant={activeVariant}
          fallbackVariant={fallbackVariant}
          alt={`${detail.nameZh}${!isDefaultForm ? `（${activeForm.name}）` : ''}${isShiny ? '（异色）' : ''}${showFemale && isDefaultForm ? '（雌性外观）' : ''}`}
          eager
          className={`relative z-10 size-full ${
            isAndroid ? 'max-w-[208px] p-1' : 'max-w-[340px] p-3'
          }`}
          imgClassName="drop-shadow-[0_12px_20px_rgba(0,0,0,0.22)]"
        />

        {/* 右下角轻量提示：当前呈现模式 */}
        <span
          className={`absolute z-20 inline-flex items-center gap-1 rounded-full border border-black/10 bg-white/85 px-2.5 py-0.5 text-[11px] font-medium text-stone-700 dark:border-white/15 dark:bg-slate-900/85 dark:text-slate-200 ${
            isAndroid ? 'right-1 bottom-1' : 'right-2 bottom-2'
          }`}
        >
          <Sparkles className="size-3" />
          {!activeForm.hasDistinctMedia
            ? '该形态沿用基础立绘'
            : showFemale && isDefaultForm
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
        className={`relative z-20 ${isAndroid ? 'rounded-2xl p-3' : 'rounded-3xl p-4'}`}
      >
        <div className={`flex flex-col ${isAndroid ? 'gap-2' : 'gap-3'}`}>
          {/* 名称与属性 */}
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h1
                className={`font-extrabold tracking-tight text-stone-900 dark:text-white ${
                  isAndroid ? 'text-xl leading-tight' : 'text-2xl'
                }`}
              >
                {detail.nameZh}
              </h1>
              {!isDefaultForm && (
                <p className="mt-0.5 text-xs font-semibold text-sky-700 dark:text-sky-300">
                  当前形态：{activeForm.name}
                </p>
              )}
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

          <div
            className={`flex flex-wrap items-center text-xs text-stone-700 dark:text-slate-200 ${
              isAndroid ? 'gap-x-2.5 gap-y-0.5' : 'gap-x-3 gap-y-1'
            }`}
          >
            <span>分类：{activeCategory}</span>
            <span>·</span>
            <span>登场：{detail.originRegion || `第 ${detail.generation} 世代`}</span>
          </div>

          {/* 异色与雌性开关（纯 Canvas 安全控件） */}
          <div
            className={`flex flex-wrap items-center justify-between rounded-2xl border border-black/8 bg-black/[0.04] dark:border-white/10 dark:bg-white/[0.06] ${
              isAndroid ? 'gap-2 px-2.5 py-1.5' : 'gap-3 px-3 py-2'
            }`}
          >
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
              disabled={!isDefaultForm}
              checked={showFemale && isDefaultForm}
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

          {/* 多形态完整切换（安卓单行横滑不撑高首屏，Web/桌面流畅换行） */}
          {forms.length > 1 && (
            <div className={`flex flex-col ${isAndroid ? 'gap-1' : 'gap-1.5'}`}>
              <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-medium text-stone-600 dark:text-slate-300">
                <span>切换形态（共 {forms.length} 种）</span>
                {!activeForm.hasDistinctMedia && (
                  <span className="text-amber-700 dark:text-amber-300">该形态沿用基础立绘</span>
                )}
              </div>
              <div
                className={
                  isAndroid
                    ? 'android-no-scrollbar flex flex-nowrap gap-1.5 overflow-x-auto py-0.5'
                    : 'flex flex-wrap gap-1.5'
                }
                role="group"
                aria-label="宝可梦形态切换"
              >
                {forms.map((form) => {
                  const active = form.key === activeForm.key
                  return (
                    <button
                      key={form.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onSelectForm(form.key)}
                      className={`cursor-pointer rounded-full border font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                        isAndroid
                          ? 'inline-flex min-h-10 shrink-0 items-center justify-center px-3 text-xs whitespace-nowrap'
                          : 'px-2.5 py-0.5 text-xs'
                      } ${
                        active
                          ? 'border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                          : 'border-black/10 bg-white/75 text-stone-800 hover:bg-white dark:border-white/15 dark:bg-white/10 dark:text-slate-100 dark:hover:bg-white/20'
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
          <div className={`border-t border-black/10 dark:border-white/10 ${isAndroid ? 'pt-2' : 'pt-3'}`}>
            {!isAndroid && (
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-stone-600 dark:text-slate-300">
                <Volume2 className="size-3.5" />
                <span>叫声与图鉴语音</span>
              </div>
            )}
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
