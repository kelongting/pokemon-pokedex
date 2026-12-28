import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check, Moon, Palette, Sparkles, Sun } from 'lucide-react'
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog'
import { SkinPokeballBadge } from '@/components/SkinPokeballBadge'
import { useTheme } from '@/hooks/useTheme'
import { useBackHandler } from '@/lib/backHandler'
import {
  getSkinsByPolarity,
  type DetailAmbientMode,
  type SkinDefinition,
  type SkinId,
} from '@/lib/skins'

export interface SkinGalleryDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirmApplied?: (appliedSkin: SkinDefinition, previousSkinId: SkinId) => void
}

const LIGHT_SKINS = getSkinsByPolarity('light')
const DARK_SKINS = getSkinsByPolarity('dark')

interface SkinSwatchCardProps {
  item: SkinDefinition
  selected: boolean
  onSelect: (id: SkinId) => void
}

function SkinSwatchCard({ item, selected, onSelect }: SkinSwatchCardProps) {
  const isLightHeader = item.headerInk === 'dark'

  return (
    <button
      type="button"
      onClick={() => onSelect(item.id)}
      aria-pressed={selected}
      className={`group flex cursor-pointer flex-col overflow-hidden rounded-2xl border text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--dex-accent)] ${
        selected
          ? 'border-[var(--dex-accent)] bg-[var(--dex-dialog-card-bg)] ring-1 ring-[var(--dex-accent)]/50'
          : 'border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-subtle-bg)] hover:border-[var(--dex-accent-border)]'
      }`}
    >
      {/* 微型图鉴硬件缩略预览（零位图、零 backdrop-blur、零 scale-*） */}
      <div className="relative flex flex-col overflow-hidden border-b border-[var(--dex-dialog-border)]">
        {/* 顶栏微缩色带 */}
        <div
          className="flex h-8 items-center justify-between gap-2 px-2.5"
          style={{ backgroundImage: item.preview.headerBg }}
        >
          <div className="flex items-center gap-1.5">
            <SkinPokeballBadge
              variant={item.badgeVariant}
              headerInk={item.headerInk}
              size="sm"
            />
            <span
              className="h-1.5 w-10 rounded-full"
              style={{
                backgroundColor: isLightHeader
                  ? 'rgba(20, 25, 35, 0.28)'
                  : 'rgba(255, 255, 255, 0.55)',
              }}
            />
          </div>
          {/* 模拟右侧透明玻璃胶囊 */}
          <span
            aria-hidden
            className="h-4 w-11 rounded-full border"
            style={{
              borderColor: isLightHeader
                ? 'rgba(20, 25, 35, 0.16)'
                : 'rgba(255, 255, 255, 0.28)',
              backgroundColor: isLightHeader
                ? 'rgba(255, 255, 255, 0.72)'
                : 'rgba(255, 255, 255, 0.16)',
            }}
          />
        </div>

        {/* 2px 工艺装饰腰线 */}
        <div className="h-[2px] w-full" style={{ backgroundColor: item.preview.trimColor }} />

        {/* 微肌理模拟主屏 + 2 枚真实属性色点（严格同步各皮肤实际底纹与边角光场） */}
        <div
          className="relative flex h-14 items-center justify-between gap-2 px-2.5"
          style={{
            backgroundColor: item.preview.screenBg,
            backgroundImage: item.preview.ambientImage
              ? `${item.preview.ambientImage}, ${item.preview.patternImage}`
              : item.preview.patternImage,
            backgroundSize: item.preview.ambientImage
              ? `${item.preview.ambientImage
                  .split('radial-gradient(')
                  .slice(1)
                  .map(() => '100% 100%')
                  .join(', ')}, ${item.preview.patternSize}`
              : item.preview.patternSize,
          }}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              aria-hidden
              className="h-2.5 w-8 shrink-0 rounded-full"
              style={{
                backgroundColor: item.polarity === 'dark' ? 'rgba(241,245,255,0.22)' : 'rgba(28,25,23,0.16)',
              }}
            />
            <span
              aria-hidden
              className="size-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: item.preview.sampleTypes[0] }}
            />
            <span
              aria-hidden
              className="size-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: item.preview.sampleTypes[1] }}
            />
          </div>

          <span
            aria-hidden
            className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full px-2 text-[10px] leading-none font-bold"
            style={{
              backgroundColor: item.preview.accent,
              color: item.id === 'luxury-obsidian' ? '#171410' : item.polarity === 'dark' ? '#06212c' : '#ffffff',
            }}
          >
            {item.categoryLabel}
          </span>
        </div>
      </div>

      {/* 文字信息区 */}
      <div className="flex flex-1 flex-col gap-0.5 px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[13px] font-bold text-[var(--dex-dialog-text)]">
              {item.name}
            </span>
            {selected && (
              <span
                aria-hidden
                className="grid size-4 shrink-0 place-items-center rounded-full shadow-xs"
                style={{
                  backgroundColor: item.preview.accent,
                  color: item.id === 'luxury-obsidian' ? '#171410' : item.polarity === 'dark' ? '#06212c' : '#ffffff',
                }}
              >
                <Check className="size-2.5 stroke-[3]" />
              </span>
            )}
          </div>
          <span className="shrink-0 whitespace-nowrap text-[10px] font-semibold tracking-wide text-[var(--dex-dialog-text-muted)] uppercase">
            {item.headerInk === 'dark' ? '浅顶栏' : item.polarity === 'dark' ? '深色' : '浅色'}
          </span>
        </div>
        <p className="line-clamp-1 text-[11px] leading-snug text-[var(--dex-dialog-text-muted)]">
          {item.tagline}
        </p>
        <p className="line-clamp-1 text-[10px] text-[var(--dex-dialog-text-muted)]/85">
          {item.materialNote}
        </p>
      </div>
    </button>
  )
}

export function SkinGalleryDialog({
  open,
  onOpenChange,
  onConfirmApplied,
}: SkinGalleryDialogProps) {
  const {
    isDark,
    skin,
    skinId,
    setSkin,
    dialogOptics,
    detailAmbientMode,
    setDetailAmbientMode,
  } = useTheme()

  const initialSkinRef = useRef<SkinId>(skinId)
  const initialAmbientRef = useRef<DetailAmbientMode>(detailAmbientMode)
  const confirmedRef = useRef(false)
  const wasOpenRef = useRef(false)
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false)

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      initialSkinRef.current = skinId
      initialAmbientRef.current = detailAmbientMode
      confirmedRef.current = false
      setDiscardConfirmOpen(false)
    } else if (!open && wasOpenRef.current) {
      setDiscardConfirmOpen(false)
      if (!confirmedRef.current) {
        if (skinId !== initialSkinRef.current) {
          setSkin(initialSkinRef.current)
        }
        if (detailAmbientMode !== initialAmbientRef.current) {
          setDetailAmbientMode(initialAmbientRef.current)
        }
      }
    }
    wasOpenRef.current = open
  }, [open, skinId, detailAmbientMode, setSkin, setDetailAmbientMode])

  const hasUnsavedPreview =
    open && (skinId !== initialSkinRef.current || detailAmbientMode !== initialAmbientRef.current)

  useBackHandler(
    hasUnsavedPreview && !discardConfirmOpen,
    () => {
      setDiscardConfirmOpen(true)
      return true
    },
    { priority: 20, id: 'skin-gallery-unsaved-preview' },
  )

  useBackHandler(
    discardConfirmOpen,
    () => {
      setDiscardConfirmOpen(false)
      return true
    },
    { priority: 25, id: 'skin-gallery-discard-confirm' },
  )

  const handleCancel = () => {
    setDiscardConfirmOpen(false)
    confirmedRef.current = false
    if (skinId !== initialSkinRef.current) {
      setSkin(initialSkinRef.current)
    }
    if (detailAmbientMode !== initialAmbientRef.current) {
      setDetailAmbientMode(initialAmbientRef.current)
    }
    onOpenChange(false)
  }

  const handleConfirm = () => {
    setDiscardConfirmOpen(false)
    const prevId = initialSkinRef.current
    const applied = skin
    confirmedRef.current = true
    if (prevId !== applied.id && onConfirmApplied) {
      onConfirmApplied(applied, prevId)
    } else {
      onOpenChange(false)
    }
  }

  const isAmbientOn = detailAmbientMode === 'soft'

  return (
    <>
    <GlassDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          handleCancel()
        } else {
          onOpenChange(true)
        }
      }}
    >
      <GlassDialogContent
        tint={isDark ? 0.86 : 0.94}
        optics={dialogOptics}
        className="w-[min(48rem,calc(100%-2rem))] text-[var(--dex-dialog-text)]"
      >
        <GlassDialogTitle className="flex items-center gap-2 text-[var(--dex-dialog-text)]">
          <Palette className="size-5 shrink-0 text-[var(--dex-accent-text)]" />
          外观与皮肤工坊
        </GlassDialogTitle>
        <GlassDialogDescription className="text-[var(--dex-dialog-text-muted)]">
          点击任意皮肤卡片即时试穿预览；确认应用后以专属四色光浪完成过渡。取消会自动恢复原外观。
        </GlassDialogDescription>

        <div className="dex-scroll flex min-h-0 flex-col gap-4 overflow-y-auto py-1 pr-0.5">
          {/* 浅色阵营 */}
          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <h3 className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wide text-[var(--dex-dialog-text)]">
                <Sun className="size-3.5 text-amber-500" />
                浅色阵营（3 款）
              </h3>
              <span className="text-[11px] text-[var(--dex-dialog-text-muted)]">
                高明度极净画布，保护 18 种属性徽章本色
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {LIGHT_SKINS.map((item) => (
                <SkinSwatchCard
                  key={item.id}
                  item={item}
                  selected={skinId === item.id}
                  onSelect={(id) => setSkin(id)}
                />
              ))}
            </div>
          </section>

          {/* 深色阵营 */}
          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <h3 className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wide text-[var(--dex-dialog-text)]">
                <Moon className="size-3.5 text-sky-400" />
                深色阵营（3 款）
              </h3>
              <span className="text-[11px] text-[var(--dex-dialog-text-muted)]">
                深邃护眼底板，放大液态玻璃边角折射光晕
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {DARK_SKINS.map((item) => (
                <SkinSwatchCard
                  key={item.id}
                  item={item}
                  selected={skinId === item.id}
                  onSelect={(id) => setSkin(id)}
                />
              ))}
            </div>
          </section>

          {/* 跨皮肤通用加分项：详情页属性氛围联动 */}
          <section className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] px-3.5 py-3">
            <div className="min-w-0 flex-1">
              <div className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[var(--dex-dialog-text)]">
                <Sparkles className="size-4 text-[var(--dex-accent-text)]" />
                详情页属性氛围联动
              </div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--dex-dialog-text-muted)]">
                仅在浏览宝可梦详情页时，主屏顶部边角会在 0.6 秒内柔焦融入当前形态的主副属性色，列表与数据矩阵不受影响。
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isAmbientOn}
              aria-label="切换详情页属性氛围联动"
              onClick={() => setDetailAmbientMode(isAmbientOn ? 'off' : 'soft')}
              className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--dex-accent)] ${
                isAmbientOn
                  ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                  : 'border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-subtle-bg)] text-[var(--dex-dialog-text-muted)]'
              }`}
            >
              {isAmbientOn ? '柔和开启' : '已关闭'}
            </button>
          </section>
        </div>

        <GlassDialogFooter>
          <GlassDialogClose onClick={handleCancel}>取消</GlassDialogClose>
          <button
            type="button"
            onClick={handleConfirm}
            className="inline-flex h-10 cursor-pointer items-center justify-center rounded-full bg-[var(--dex-accent)] px-5 text-sm font-semibold text-[var(--dex-accent-contrast)] shadow-xs transition-opacity hover:opacity-92 outline-none focus-visible:ring-2 focus-visible:ring-[var(--dex-accent)] focus-visible:ring-offset-2"
          >
            应用「{skin.name}」
          </button>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>

    <GlassDialog alert open={discardConfirmOpen} onOpenChange={setDiscardConfirmOpen}>
      <GlassDialogContent
        tint={isDark ? 0.88 : 0.96}
        optics={dialogOptics}
        className="text-[var(--dex-dialog-text)]"
      >
        <GlassDialogTitle className="flex items-center gap-2 text-[var(--dex-dialog-text)]">
          <AlertTriangle className="size-5 shrink-0 text-amber-500" />
          <span>放弃未应用的皮肤预览？</span>
        </GlassDialogTitle>
        <GlassDialogDescription className="text-[var(--dex-dialog-text-muted)]">
          你正在试穿预览「{skin.name}」，尚未点击应用。直接返回将放弃预览并恢复为打开前的外观设置。
        </GlassDialogDescription>
        <GlassDialogFooter>
          <GlassDialogClose>继续预览</GlassDialogClose>
          <GlassDialogClose variant="destructive" onClick={handleCancel}>
            放弃并恢复
          </GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
    </>
  )
}
