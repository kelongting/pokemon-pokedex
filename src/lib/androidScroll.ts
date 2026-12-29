import { isAndroidApp } from './platform.ts'

export interface HorizontalScrollContainerLike {
  scrollLeft: number
  clientWidth: number
  scrollWidth: number
  getBoundingClientRect: () => { left: number; width: number }
  scrollTo?: (options: ScrollToOptions) => void
}

export interface HorizontalScrollItemLike {
  getBoundingClientRect: () => { left: number; width: number }
}

/**
 * 计算将目标标签项在横向滚动容器内水平居中所需的目标 scrollLeft。
 * 仅使用容器与子项的几何位置及当前 scrollLeft，不依赖 offsetParent，也不触发纵向滚动。
 */
export function computeCenteredScrollLeft(
  container: HorizontalScrollContainerLike,
  item: HorizontalScrollItemLike,
): number {
  const maxScrollLeft = Math.max(0, container.scrollWidth - container.clientWidth)
  if (maxScrollLeft <= 0 || container.clientWidth <= 0) {
    return 0
  }
  const containerRect = container.getBoundingClientRect()
  const itemRect = item.getBoundingClientRect()
  const delta =
    itemRect.left - containerRect.left - (container.clientWidth - itemRect.width) / 2
  const rawTarget = container.scrollLeft + delta
  if (!Number.isFinite(rawTarget)) return 0
  return Math.min(maxScrollLeft, Math.max(0, Math.round(rawTarget)))
}

/**
 * 安卓专属：仅操作横向标签条容器自身的水平居中滚动，
 * 避免 Element.scrollIntoView 连带拉动整页垂直滚动。
 */
export function centerHorizontalTabInContainer(
  container: HorizontalScrollContainerLike | null | undefined,
  item: HorizontalScrollItemLike | null | undefined,
  behavior: ScrollBehavior = 'smooth',
): boolean {
  if (!isAndroidApp() || !container || !item) return false
  const targetLeft = computeCenteredScrollLeft(container, item)
  if (Math.abs(targetLeft - container.scrollLeft) < 1) {
    return false
  }
  if (typeof container.scrollTo === 'function') {
    container.scrollTo({ left: targetLeft, behavior })
  } else {
    container.scrollLeft = targetLeft
  }
  return true
}

/**
 * 安卓专属：将页面垂直滚动位置归零，确保进入详情页或切换宝可梦时从最顶部开始阅读。
 * Web 与桌面端直接返回 false，零副作用。
 */
export function resetAndroidPageScrollTop(): boolean {
  if (!isAndroidApp() || typeof window === 'undefined') return false
  if (typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  }
  if (typeof document !== 'undefined') {
    if (document.documentElement) {
      document.documentElement.scrollTop = 0
    }
    if (document.body) {
      document.body.scrollTop = 0
    }
  }
  return true
}
