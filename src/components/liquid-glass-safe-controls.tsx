'use client'

/**
 * 纯 Canvas 控件（RangeSlider / Switch / Checkbox）的 WebGL2 安全封装。
 *
 * 原因：GlassButton / GlassCard 等基于 GlassLayer 的组件带有原生 HTML 底色，
 * 在无 WebGL2 环境下会自动回退到 CSS 外观；但 controls/ 下的三个纯 Canvas 控件
 * 在无 WebGL2 时会渲染空白。本封装在不修改原版 liquid-glass/ 源码的前提下，
 * 为这三个控件提供 SSR 安全、无障碍完整的原生兜底。
 *
 * 放置位置建议：与 liquid-glass/ 目录同级（例如 src/components/liquid-glass-safe-controls.tsx）。
 */

import { useId, useState, useSyncExternalStore } from 'react'
import { isLightweightGlassActive, subscribeAndroidPrefs } from '@/lib/androidPrefs'
import { Checkbox as OriginalCheckbox, type CheckboxProps } from './liquid-glass/controls/Checkbox'
import { RangeSlider as OriginalSlider, type RangeSliderProps } from './liquid-glass/controls/RangeSlider'
import { Switch as OriginalSwitch, type SwitchProps } from './liquid-glass/controls/Switch'

let cachedWebGL2: boolean | null = null

export function detectWebGL2(): boolean {
  if (typeof document === 'undefined') return false
  if (isLightweightGlassActive()) return false
  if (cachedWebGL2 !== null) return cachedWebGL2
  try {
    const gl = document.createElement('canvas').getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
    })
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    cachedWebGL2 = Boolean(gl)
  } catch {
    cachedWebGL2 = false
  }
  return cachedWebGL2
}

/** SSR 安全的 WebGL2 可用性 Hook：服务端返回 false，客户端水合后返回真实探测结果；安卓轻量模式下自动回退原生安全控件并随偏好实时切换。 */
export function useWebGL2Support(): boolean {
  return useSyncExternalStore(subscribeAndroidPrefs, detectWebGL2, () => false)
}

function FallbackSlider({
  value,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  label = '数值',
  name,
  color = '#3291FF',
  showValue = true,
}: RangeSliderProps) {
  const id = useId()
  const [internal, setInternal] = useState(value ?? min)
  const current = value ?? internal

  return (
    <div className="flex w-full max-w-md min-w-0 flex-col gap-1.5" data-glass-fallback="slider">
      <div className="flex items-baseline justify-between gap-3 text-[13px] font-medium text-neutral-900 dark:text-white">
        <label htmlFor={id}>{label}</label>
        {showValue && (
          <output htmlFor={id} className="tabular-nums opacity-75">
            {current}
          </output>
        )}
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        name={name}
        value={current}
        style={{ accentColor: color }}
        className="block h-8 w-full cursor-ew-resize focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
        onChange={(e) => {
          const next = e.currentTarget.valueAsNumber
          setInternal(next)
          onChange?.(next)
        }}
      />
    </div>
  )
}

function FallbackToggle({
  kind,
  checked,
  onChange,
  label,
  description,
  color = '#3291FF',
  disabled,
  name,
  labelSide = 'right',
}: (SwitchProps | CheckboxProps) & { kind: 'switch' | 'checkbox'; labelSide?: 'left' | 'right' }) {
  const id = useId()
  const [internal, setInternal] = useState(checked ?? false)
  const isChecked = checked ?? internal

  return (
    <label
      data-glass-fallback={kind}
      className={`inline-flex min-h-9 cursor-pointer items-center gap-2.5 text-[13px] font-medium text-neutral-900 select-none dark:text-white ${
        labelSide === 'left' ? 'flex-row-reverse' : ''
      } ${disabled ? 'cursor-not-allowed opacity-45' : ''}`}
    >
      <input
        id={id}
        role={kind}
        type="checkbox"
        checked={isChecked}
        name={name}
        disabled={disabled}
        aria-label={label || (kind === 'switch' ? '开关' : '复选框')}
        aria-describedby={description ? `${id}-desc` : undefined}
        style={kind === 'checkbox' ? { accentColor: color } : undefined}
        className={
          kind === 'switch'
            ? 'relative h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full border border-black/15 bg-neutral-300 transition-colors checked:border-transparent checked:bg-[#34C759] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:border-white/20 dark:bg-neutral-700 after:absolute after:top-0.5 after:left-0.5 after:size-[18px] after:rounded-full after:bg-white after:shadow-xs after:transition-transform checked:after:translate-x-5'
            : 'size-[18px] shrink-0 cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]'
        }
        onChange={(e) => {
          setInternal(e.currentTarget.checked)
          onChange?.(e.currentTarget.checked)
        }}
      />
      {label && (
        <span className="leading-snug">
          {label}
          {description && (
            <small id={`${id}-desc`} className="block text-xs font-normal opacity-70">
              {description}
            </small>
          )}
        </span>
      )}
    </label>
  )
}

export function RangeSlider(props: RangeSliderProps) {
  return useWebGL2Support() ? <OriginalSlider {...props} /> : <FallbackSlider {...props} />
}

export function Switch(props: SwitchProps) {
  return useWebGL2Support() ? <OriginalSwitch {...props} /> : <FallbackToggle {...props} kind="switch" />
}

export function Checkbox(props: CheckboxProps) {
  return useWebGL2Support() ? <OriginalCheckbox {...props} /> : <FallbackToggle {...props} kind="checkbox" />
}

export type { CheckboxProps, RangeSliderProps, SwitchProps }
