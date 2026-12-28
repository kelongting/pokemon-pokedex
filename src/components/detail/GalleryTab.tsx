import { useEffect, useState } from 'react'
import { AudioLines, Images, Square, Volume2 } from 'lucide-react'
import { GlassButton } from '@/components/liquid-glass'
import {
  GlassCarousel,
  GlassCarouselControls,
  GlassCarouselIndicators,
  GlassCarouselItem,
  GlassCarouselNext,
  GlassCarouselPrevious,
  GlassCarouselSlides,
} from '@/components/liquid-glass/glass-carousel'
import { toast } from '@/components/liquid-glass/glass-toast'
import { useAudioActivity } from '@/components/AudioControls'
import { MediaImage } from '@/components/MediaImage'
import { isLightweightGlassActive } from '@/lib/androidPrefs'
import { isAndroidApp } from '@/lib/platform'
import { playPokemonCry, stopPokemonCry } from '@/lib/speech'
import { getTypeStyle } from '@/lib/typeColors'
import type { ImageVariant, PokemonDetail, PokemonFormProfile } from '@/types/pokemon'

interface GalleryTabProps {
  detail: PokemonDetail
  activeForm: PokemonFormProfile
}

interface GallerySlide {
  variant: ImageVariant
  label: string
  subtitle: string
  pixelated?: boolean
  isModern?: boolean
}

// 共 15 张（<= 16），确保 GlassCarouselSlides bend 边缘物理弯曲折射生效
const GALLERY_SLIDES: GallerySlide[] = [
  { variant: 'artwork', label: '官方立绘', subtitle: 'Sugimori 高清官图', isModern: true },
  { variant: 'artwork-shiny', label: '异色官图', subtitle: '异色版本官方立绘', isModern: true },
  { variant: 'home', label: 'HOME 3D', subtitle: 'Pokémon HOME 渲染', isModern: true },
  { variant: 'home-shiny', label: 'HOME 异色', subtitle: '异色 3D 模型渲染', isModern: true },
  { variant: 'home-female', label: 'HOME 雌性', subtitle: '如有雌雄差异则展示', isModern: true },
  { variant: 'showdown', label: 'Showdown 动图', subtitle: '常规动态精灵', isModern: true },
  { variant: 'showdown-shiny', label: '异色动图', subtitle: '异色动态精灵', isModern: true },
  { variant: 'sprite-gen1', label: '第 1 世代像素', subtitle: '红/绿/蓝/皮卡丘', pixelated: true },
  { variant: 'sprite-gen2', label: '第 2 世代像素', subtitle: '金/银/水晶版', pixelated: true },
  { variant: 'sprite-gen3', label: '第 3 世代像素', subtitle: '红蓝绿宝石', pixelated: true },
  { variant: 'sprite-gen4', label: '第 4 世代像素', subtitle: '钻石/珍珠/白金', pixelated: true },
  { variant: 'sprite-gen5', label: '第 5 世代像素', subtitle: '黑白动态像素', pixelated: true },
  { variant: 'sprite-gen6', label: '第 6 世代像素', subtitle: 'X/Y · 欧米加/阿尔法', pixelated: true },
  { variant: 'sprite-gen7', label: '第 7 世代像素', subtitle: '究极日月', pixelated: true },
  { variant: 'sprite-gen8', label: '第 8 世代图标', subtitle: '剑盾像素图标', pixelated: true },
]

export function GalleryTab({ detail, activeForm }: GalleryTabProps) {
  const isAndroid = isAndroidApp()
  const activity = useAudioActivity()
  const [activePage, setActivePage] = useState(1)

  useEffect(() => {
    setActivePage(1)
  }, [detail.id, activeForm.key])

  const activeTypes = activeForm.types?.length ? activeForm.types : detail.types ?? ['一般']
  const primaryStyle = getTypeStyle(activeTypes[0] ?? '一般')
  const secondaryStyle = getTypeStyle(activeTypes[1] ?? activeTypes[0] ?? '一般')
  const isPlayingThis = activity.playingCryId === detail.id

  const isNonDefaultForm = activeForm.key !== 'default'
  const useFormMedia =
    isNonDefaultForm && activeForm.hasDistinctMedia && Boolean(activeForm.mediaId)
  const activeSlideIndex = Math.max(0, Math.min(GALLERY_SLIDES.length - 1, activePage - 1))
  const enableBend = !isLightweightGlassActive()

  const handlePlayCry = async (mode: 'latest' | 'legacy') => {
    if (isPlayingThis) {
      stopPokemonCry()
      return
    }
    try {
      await playPokemonCry(detail.id, detail.slug, mode)
    } catch (err) {
      toast.error('叫声播放失败', {
        description: err instanceof Error ? err.message : '暂未获取到该音频资源',
      })
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
              <Images className="size-4 text-[var(--dex-text-muted)]" />
              历代形象与立绘折射画廊
            </h2>
            {isNonDefaultForm && (
              <span className="rounded-full border border-sky-300/80 bg-sky-50 px-2.5 py-0.5 text-[11px] font-medium text-sky-900 dark:border-sky-600/60 dark:bg-sky-950/60 dark:text-sky-200">
                {useFormMedia ? `当前形态：${activeForm.name}` : `${activeForm.name}（沿用基础立绘）`}
              </span>
            )}
          </div>
          <span className="text-xs text-[var(--dex-text-muted)]">
            左右拖动、键盘方向键或点击圆点浏览 · 共 {GALLERY_SLIDES.length} 张
          </span>
        </div>

        {/* 带有真实属性渐变底纹的容器，供轮播边缘弯曲折射采样 */}
        <div
          className="rounded-3xl border border-[var(--dex-border)] px-2 py-5 sm:px-4"
          style={{
            backgroundColor: 'var(--dex-stage-bg)',
            backgroundImage: [
              `radial-gradient(circle at 18% 24%, ${primaryStyle.softGlow} 0%, transparent 55%)`,
              `radial-gradient(circle at 82% 76%, ${secondaryStyle.softGlow} 0%, transparent 58%)`,
              'var(--dex-pattern-image)',
            ].join(', '),
            backgroundSize: '100% 100%, 100% 100%, var(--dex-pattern-size)',
          }}
        >
          <GlassCarousel
            key={`${detail.id}-${activeForm.key}`}
            aria-label={`${detail.nameZh}${isNonDefaultForm ? `（${activeForm.name}）` : ''} 形象与像素画廊`}
            defaultPage={1}
            onPageChange={(page) => setActivePage(page)}
            onPageChangeComplete={(page) => setActivePage(page)}
            slideSize="min(74cqw, 296px)"
          >
            <GlassCarouselSlides bend={enableBend} fade contentClassName="gap-4 py-2">
              {GALLERY_SLIDES.map((slide, idx) => {
                const mediaId = slide.isModern && useFormMedia ? activeForm.mediaId : detail.id
                const displayTitle =
                  slide.isModern && useFormMedia ? `${slide.label} · ${activeForm.name}` : slide.label
                const displaySub =
                  !slide.isModern && useFormMedia ? `${slide.subtitle}（基础形态）` : slide.subtitle
                const shouldMountMedia = Math.abs(idx - activeSlideIndex) <= 1

                return (
                  <GlassCarouselItem key={`${slide.variant}-${mediaId}`}>
                    <article className="flex flex-col items-center gap-2.5 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/92 p-4 text-center">
                      <div className="relative flex aspect-square w-full max-w-[216px] items-center justify-center rounded-2xl border border-black/8 bg-black/[0.03] p-3 dark:border-white/10 dark:bg-white/[0.04]">
                        {shouldMountMedia ? (
                          <MediaImage
                            id={mediaId}
                            fallbackId={detail.id}
                            variant={slide.variant}
                            fallbackVariant={slide.isModern && useFormMedia ? 'artwork' : slide.variant}
                            pixelated={slide.pixelated}
                            eager={idx === activeSlideIndex}
                            alt={`${detail.nameZh}${slide.isModern && useFormMedia ? `（${activeForm.name}）` : ''} ${slide.label}`}
                            className="size-full"
                          />
                        ) : (
                          <div
                            aria-hidden
                            className="flex size-full flex-col items-center justify-center gap-1 rounded-xl bg-black/[0.025] text-[11px] text-[var(--dex-text-muted)]/75 dark:bg-white/[0.03]"
                          >
                            <Images className="size-6 opacity-40" />
                            <span>滑动至此加载</span>
                          </div>
                        )}
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <h3 className="text-sm font-bold text-[var(--dex-text)]">{displayTitle}</h3>
                        <p className="text-xs text-[var(--dex-text-muted)]">{displaySub}</p>
                      </div>
                    </article>
                  </GlassCarouselItem>
                )
              })}
            </GlassCarouselSlides>

            {isAndroid ? (
              <div className="android-no-scrollbar max-w-full overflow-x-auto">
                <GlassCarouselControls className="min-w-max justify-center px-1">
                  <GlassCarouselPrevious />
                  <GlassCarouselIndicators
                    count={GALLERY_SLIDES.length}
                    label={(n) => `第 ${n} 张：${GALLERY_SLIDES[n - 1]?.label ?? ''}`}
                  />
                  <GlassCarouselNext />
                </GlassCarouselControls>
              </div>
            ) : (
              <GlassCarouselControls className="justify-center">
                <GlassCarouselPrevious />
                <GlassCarouselIndicators
                  count={GALLERY_SLIDES.length}
                  label={(n) => `第 ${n} 张：${GALLERY_SLIDES[n - 1]?.label ?? ''}`}
                />
                <GlassCarouselNext />
              </GlassCarouselControls>
            )}
          </GlassCarousel>
        </div>

        <p className="text-xs text-[var(--dex-text-muted)]">
          {useFormMedia
            ? `注：前 7 张现代立绘 / 3D / 动图已切换为「${activeForm.name}」专属资源（缺失变体自动回退同形态官图）；后 8 张历代像素图展示基础形态。`
            : '注：部分较新世代宝可梦在早期世代未收录像素图，部分宝可梦无雌雄外观差异，加载失败时会显示空态提示。'}
        </p>
      </section>

      {/* 叫声音频试听区 */}
      <section className="flex flex-col gap-3 border-t border-[var(--dex-border)] pt-5">
        <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
          <Volume2 className="size-4 text-[var(--dex-text-muted)]" />
          叫声音频档案
        </h2>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className={`flex items-center justify-between gap-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 ${isAndroid ? 'p-3' : 'flex-wrap p-4'}`}>
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-sm font-bold text-[var(--dex-text)]">最新叫声</span>
              <span className="text-xs text-[var(--dex-text-muted)]">
                第 6 世代起高清重制音频（本地同源缓存）
              </span>
            </div>
            {isAndroid ? (
              <button
                type="button"
                onClick={() => void handlePlayCry('latest')}
                className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-sky-600 bg-sky-600 px-3 text-xs font-semibold whitespace-nowrap text-white active:scale-95"
              >
                {isPlayingThis ? <Square className="size-3.5 shrink-0" /> : <AudioLines className="size-3.5 shrink-0" />}
                <span>{isPlayingThis ? '停止' : '试听'}</span>
              </button>
            ) : (
              <GlassButton
                size="md"
                material="tinted"
                className="bg-sky-600 text-white"
                icon={isPlayingThis ? <Square /> : <AudioLines />}
                iconPosition="start"
                onClick={() => void handlePlayCry('latest')}
              >
                {isPlayingThis ? '停止' : '试听'}
              </GlassButton>
            )}
          </div>

          <div className={`flex items-center justify-between gap-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 ${isAndroid ? 'p-3' : 'flex-wrap p-4'}`}>
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-sm font-bold text-[var(--dex-text)]">经典怀旧叫声</span>
              <span className="text-xs text-[var(--dex-text-muted)]">
                早期掌机风格合成音（无独立音源时自动回退）
              </span>
            </div>
            {isAndroid ? (
              <button
                type="button"
                onClick={() => void handlePlayCry('legacy')}
                className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 text-xs font-semibold whitespace-nowrap text-[var(--dex-text)] active:scale-95"
              >
                {isPlayingThis ? <Square className="size-3.5 shrink-0" /> : <AudioLines className="size-3.5 shrink-0" />}
                <span>{isPlayingThis ? '停止' : '试听'}</span>
              </button>
            ) : (
              <GlassButton
                size="md"
                icon={isPlayingThis ? <Square /> : <AudioLines />}
                iconPosition="start"
                onClick={() => void handlePlayCry('legacy')}
              >
                {isPlayingThis ? '停止' : '试听'}
              </GlassButton>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
