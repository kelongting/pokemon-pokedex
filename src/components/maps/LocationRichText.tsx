import type { MouseEvent } from 'react'
import { MapPin } from 'lucide-react'
import {
  openLocationFromBridge,
  type EncyclopediaHistoryItem,
} from '@/lib/encyclopediaBridge'
import {
  decodePooledSpans,
  resolveLocationSpans,
  type LocationMatchContext,
} from '@/lib/locationResolver'
import { getCachedLocationsIndex } from '@/lib/locationsLoader'
import type {
  LocationSourceContext,
  LocationSpan,
  PooledLocationSpan,
} from '@/types/location'

export interface LocationRichTextProps {
  text: string
  /** 构建期或上游已解码的片段数组（优先直接消费） */
  spans?: LocationSpan[]
  /** 池化紧凑编码片段（与 locPool 成对使用，如道具获取途径 / 招式机总库） */
  pooledSpans?: PooledLocationSpan[]
  locPool?: string[]
  /** 用于无 spans 兜底匹配的地区上下文（仅在唯一地区时精确匹配） */
  context?: LocationMatchContext
  /** 点击打开地点速览抽屉时携带的来源高亮信息 */
  sourceContext?: LocationSourceContext
  /** 若当前渲染在百科弹窗内（如道具/招式/特性弹窗），传入用于返回栈回溯 */
  pushFrom?: EncyclopediaHistoryItem
  className?: string
  chipClassName?: string
  showIcon?: boolean
  onBeforeOpen?: () => void
}

/**
 * 核准地点超链接微芯片渲染器。
 * 严格遵循零假链接与首屏零自动请求：
 * - 优先直接消费构建期 spans / pooledSpans；
 * - 未命中核准地点时保持普通纯文本；
 * - 微芯片紧凑贴合行高，不撑高表格。
 */
export function LocationRichText({
  text,
  spans,
  pooledSpans,
  locPool,
  context,
  sourceContext,
  pushFrom,
  className,
  chipClassName,
  showIcon = true,
  onBeforeOpen,
}: LocationRichTextProps) {
  const cachedIndex = getCachedLocationsIndex()
  const preDecoded =
    spans && spans.length > 0
      ? spans
      : pooledSpans && pooledSpans.length > 0
        ? decodePooledSpans(pooledSpans, locPool)
        : undefined

  const resolved = resolveLocationSpans(text, preDecoded, cachedIndex, context)

  if (resolved.length === 0) {
    return null
  }

  const hasAnyLink = resolved.some((seg) => Array.isArray(seg))
  if (!hasAnyLink) {
    return <span className={className}>{text || resolved.join('')}</span>
  }

  const handleChipClick = (
    e: MouseEvent<HTMLButtonElement>,
    locId: string,
  ) => {
    e.stopPropagation()
    onBeforeOpen?.()
    openLocationFromBridge(locId, {
      versionId: sourceContext?.versionId ?? context?.versionId,
      sourceContext,
      pushFrom,
    })
  }

  return (
    <span className={className}>
      {resolved.map((seg, idx) => {
        if (typeof seg === 'string') {
          return <span key={idx}>{seg}</span>
        }
        const [label, locId] = seg
        return (
          <button
            key={`${locId}-${idx}`}
            type="button"
            onClick={(e) => handleChipClick(e, locId)}
            title={`查看地点「${label}」地图与资料`}
            className={`mx-[1px] inline-flex max-w-full cursor-pointer items-center gap-0.5 rounded-md border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] px-1 py-0 align-baseline text-[inherit] leading-[1.35] font-medium text-[var(--dex-accent-text)] transition-colors hover:border-[var(--dex-accent)] hover:bg-[var(--dex-accent)] hover:text-[var(--dex-accent-contrast)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--dex-accent)] ${chipClassName ?? ''}`}
          >
            {showIcon && <MapPin aria-hidden className="size-3 shrink-0 opacity-85" />}
            <span className="truncate">{label}</span>
          </button>
        )
      })}
    </span>
  )
}
