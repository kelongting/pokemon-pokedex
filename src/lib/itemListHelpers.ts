import type { ItemCategory, ItemEntry } from './itemsLoader.ts'

export type ItemsViewMode = 'grid' | 'list'
export type ItemSortKey =
  | 'default'
  | 'price-asc'
  | 'wild-desc'
  | 'boss-desc'
  | 'fling-desc'
  | 'gen-asc'
  | 'gen-desc'

export type ItemListSortColumn = 'gen' | 'fling' | 'wild' | 'boss'

export const ITEMS_VIEW_MODE_STORAGE_KEY = 'pokedex:items-view-mode-v1'
export const ITEMS_GRID_PAGE_SIZE = 36
export const ITEMS_LIST_PAGE_SIZE = 60

export interface ItemCategorySection {
  category: ItemCategory
  items: ItemEntry[]
  startIndex: number
}

/**
 * 列表预览表头直点排序切换：
 * - 世代列在「新→早」↔「早→新」↔「默认」间自然切换；
 * - 数值列（投掷 / 野生 / Boss）再次点击恢复分类默认排序。
 */
export function toggleListColumnSort(
  current: ItemSortKey,
  column: ItemListSortColumn,
): ItemSortKey {
  switch (column) {
    case 'gen':
      if (current === 'gen-desc') return 'gen-asc'
      if (current === 'gen-asc') return 'default'
      return 'gen-desc'
    case 'fling':
      return current === 'fling-desc' ? 'default' : 'fling-desc'
    case 'wild':
      return current === 'wild-desc' ? 'default' : 'wild-desc'
    case 'boss':
      return current === 'boss-desc' ? 'default' : 'boss-desc'
  }
}

/**
 * 仅在默认分类排序、无搜索词且当前页/列表跨 2 个及以上分类时显示分类分组分隔条，
 * 避免单分类或按数值混排时产生碎片分组。
 */
export function shouldShowCategoryDividers(
  items: readonly ItemEntry[],
  sortBy: ItemSortKey,
  hasQuery: boolean,
): boolean {
  if (hasQuery || sortBy !== 'default' || items.length === 0) return false
  const firstCat = items[0]?.category
  for (let i = 1; i < items.length; i += 1) {
    if (items[i]?.category !== firstCat) return true
  }
  return false
}

/**
 * 按连续出现的分类切片，保持原始排序与序号连续性。
 */
export function groupItemsByCategory(items: readonly ItemEntry[]): ItemCategorySection[] {
  const sections: ItemCategorySection[] = []
  let current: ItemCategorySection | null = null

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]
    if (!current || current.category !== item.category) {
      current = {
        category: item.category,
        items: [item],
        startIndex: i,
      }
      sections.push(current)
    } else {
      current.items.push(item)
    }
  }

  return sections
}

function truncateRangeName(name: string, maxChars = 6): string {
  const chars = Array.from(name.trim())
  if (chars.length <= maxChars) return chars.join('')
  return `${chars.slice(0, maxChars - 1).join('')}…`
}

/**
 * 为 QuickPageScrubber 生成目标页的首尾道具预览标签（如「究极球 ~ 计时球」）。
 */
export function formatItemPageRangeLabel(
  items: readonly ItemEntry[],
  targetPage: number,
  pageSize: number,
): string {
  if (items.length === 0 || pageSize <= 0) return ''
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize))
  const safePage = Math.min(totalPages, Math.max(1, Math.round(targetPage)))
  const start = (safePage - 1) * pageSize
  const end = Math.min(items.length - 1, start + pageSize - 1)
  const first = items[start]
  const last = items[end]
  if (!first) return ''
  if (!last || first.id === last.id) return truncateRangeName(first.nameZh, 8)
  return `${truncateRangeName(first.nameZh, 5)} ~ ${truncateRangeName(last.nameZh, 5)}`
}

/**
 * 确保当前预览选中的道具 ID 永远有效（当前列表变动时平滑回落到第 1 项）。
 */
export function resolveEffectivePreviewId(
  items: readonly ItemEntry[],
  selectedId: string | null,
): string | null {
  if (items.length === 0) return null
  if (selectedId && items.some((item) => item.id === selectedId)) {
    return selectedId
  }
  return items[0].id
}

/**
 * 键盘 ↑ / ↓ 或上一项 / 下一项按钮切换目标道具 ID（到达边界时安全停在端点）。
 */
export function resolveAdjacentPreviewId(
  items: readonly ItemEntry[],
  currentId: string | null,
  delta: -1 | 1,
): string | null {
  if (items.length === 0) return null
  const idx = currentId ? items.findIndex((item) => item.id === currentId) : -1
  if (idx === -1) return items[0].id
  const nextIdx = Math.min(items.length - 1, Math.max(0, idx + delta))
  return items[nextIdx].id
}

export function readStoredItemsViewMode(): ItemsViewMode {
  if (typeof window === 'undefined') return 'grid'
  try {
    const raw = window.localStorage.getItem(ITEMS_VIEW_MODE_STORAGE_KEY)
    return raw === 'list' ? 'list' : 'grid'
  } catch {
    return 'grid'
  }
}

export function writeStoredItemsViewMode(mode: ItemsViewMode): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(ITEMS_VIEW_MODE_STORAGE_KEY, mode)
  } catch {
    // 忽略受限存储
  }
}
