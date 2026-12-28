import { useEffect, useMemo, useRef, useState } from 'react'
import { useBackHandler } from '@/lib/backHandler'
import { Check, PackagePlus, Search, X } from 'lucide-react'
import { TypeBadge } from '@/components/TypeBadge'
import { normalizeZhKey } from '@/lib/dataLoader'
import {
  QUICK_MOVE_PACKS,
  resolveQuickMovePackNames,
  type QuickMovePack,
} from '@/lib/moveWorkshopState'
import { getCategoryStyle } from '@/lib/typeColors'
import type { MoveEntryDict } from '@/types/pokemon'

interface MovePickerPopoverProps {
  open: boolean
  movesList: MoveEntryDict[]
  movesMap: Map<string, MoveEntryDict>
  selectedNames: string[]
  slotLabel: string
  onToggleMove: (canonicalName: string) => void
  onAddPack: (canonicalNames: string[], packLabel: string) => void
  onClose: () => void
}

interface SearchHit {
  move: MoveEntryDict
  score: number
  matchedAlias?: string
}

const MAX_RENDER_RESULTS = 40

/** 空搜索时优先推荐的高频抓宠 / 对战实用招式 */
const FEATURED_MOVE_NAMES: string[] = [
  '点到为止',
  '蘑菇孢子',
  '催眠术',
  '电磁波',
  '哈欠',
  '浸水',
  '识破',
  '气味侦测',
  '反射壁',
  '光墙',
  '挑衅',
  '顺风',
  '戏法空间',
  '击掌奇袭',
  '冰冻之风',
  '守住',
  '替身',
  '急速折返',
  '伏特替换',
  '抛下狠话',
  '大晴天',
  '求雨',
  '雪景',
  '沙暴',
  '接棒',
  '黑雾',
  '剑舞',
  '诡计',
  '自我再生',
  '羽栖',
]

function formatPower(power: string): string {
  const t = (power || '').trim()
  if (!t || t === '—' || t === '-' || t === '变化') return '—'
  return t
}

export function MovePickerPopover({
  open,
  movesList,
  movesMap,
  selectedNames,
  slotLabel,
  onToggleMove,
  onAddPack,
  onClose,
}: MovePickerPopoverProps) {
  const [query, setQuery] = useState('')
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const selectedSet = useMemo(() => new Set(selectedNames), [selectedNames])

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => {
      containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      inputRef.current?.focus({ preventScroll: true })
    }, 30)
    return () => window.clearTimeout(timer)
  }, [open, slotLabel])

  useBackHandler(
    open,
    () => {
      onClose()
      return true
    },
    { priority: 12, id: 'move-picker-popover' },
  )

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      if (!target) return
      // 点击招式格上的触发按钮时交给对应按钮自行切换/切换目标格
      if (target.closest('[data-move-picker-trigger="true"]')) return
      if (containerRef.current && !containerRef.current.contains(target)) {
        onClose()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('mousedown', handlePointerDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('mousedown', handlePointerDown)
    }
  }, [open, onClose])

  const { hits, totalMatched } = useMemo(() => {
    if (!open) return { hits: [] as SearchHit[], totalMatched: 0 }
    const rawQ = query.trim()
    const lowerQ = rawQ.toLowerCase()
    const normQ = normalizeZhKey(rawQ)
    const digitQ = rawQ.replace(/^#/, '')
    const isDigitQuery = /^\d+$/.test(digitQ)

    if (!rawQ) {
      // 默认优先展示高频抓宠与对战实用招式，再去重补足常规招式
      const seenIds = new Set<number>()
      const featured: SearchHit[] = []
      for (const name of FEATURED_MOVE_NAMES) {
        const move = movesMap.get(name) ?? movesMap.get(normalizeZhKey(name))
        if (move && !seenIds.has(move.id) && !move.isZMove && !move.isMaxMove && !move.isGmaxMove) {
          seenIds.add(move.id)
          featured.push({ move, score: 5 })
        }
      }
      for (const move of movesList) {
        if (featured.length >= MAX_RENDER_RESULTS) break
        if (seenIds.has(move.id) || move.isZMove || move.isMaxMove || move.isGmaxMove) continue
        seenIds.add(move.id)
        featured.push({ move, score: 10 })
      }
      return { hits: featured, totalMatched: movesList.length }
    }

    const matched: SearchHit[] = []
    for (const move of movesList) {
      const normName = normalizeZhKey(move.nameZh)
      const lowerEn = move.nameEn.toLowerCase()
      const lowerJa = move.nameJa.toLowerCase()
      const idStr = String(move.id)

      let score = 999
      let matchedAlias: string | undefined

      if (move.nameZh === rawQ || normName === normQ) {
        score = 0
      } else if (isDigitQuery && idStr === digitQ) {
        score = 1
      } else if (move.nameZh.startsWith(rawQ) || (normQ && normName.startsWith(normQ))) {
        score = 2
      } else if (move.nameZh.includes(rawQ) || (normQ && normName.includes(normQ))) {
        score = 4
      } else {
        // 检索旧译别名
        for (const alias of move.aliases ?? []) {
          if (!alias) continue
          const normAl = normalizeZhKey(alias)
          if (alias === rawQ || (normQ && normAl === normQ)) {
            score = 3
            matchedAlias = alias
            break
          }
          if (alias.includes(rawQ) || (normQ && normAl.includes(normQ))) {
            if (score > 5) {
              score = 5
              matchedAlias = alias
            }
          }
        }
        if (score === 999) {
          if (lowerEn.startsWith(lowerQ)) score = 6
          else if (lowerEn.includes(lowerQ)) score = 7
          else if (lowerJa.includes(rawQ) || lowerJa.toLowerCase().includes(lowerQ)) score = 8
          else if (isDigitQuery && idStr.includes(digitQ)) score = 9
        }
      }

      if (score < 999) {
        matched.push({ move, score, matchedAlias })
      }
    }

    matched.sort((a, b) => {
      if (a.score !== b.score) return a.score - b.score
      if (a.move.isZMove !== b.move.isZMove) return a.move.isZMove ? 1 : -1
      if (a.move.isGmaxMove !== b.move.isGmaxMove) return a.move.isGmaxMove ? 1 : -1
      return a.move.id - b.move.id
    })

    return {
      hits: matched.slice(0, MAX_RENDER_RESULTS),
      totalMatched: matched.length,
    }
  }, [open, query, movesList, movesMap])

  if (!open) return null

  const handlePackClick = (pack: QuickMovePack) => {
    const names = resolveQuickMovePackNames(pack, movesList, movesMap)
    if (names.length === 0) return
    onAddPack(names, pack.label)
  }

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label={`正在为「${slotLabel}」选择招式`}
      className="flex w-full flex-col overflow-hidden rounded-2xl border border-sky-400/55 bg-[var(--dex-panel-bg)]/98 shadow-[0_14px_34px_rgba(15,23,42,0.12)] backdrop-blur-xl dark:border-sky-500/45"
    >
      {/* 头部标题与完成按钮 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--dex-border)]/70 bg-sky-50/75 px-4 py-2.5 dark:bg-sky-500/12">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-xs font-bold text-[var(--dex-text)]">
            正在为「{slotLabel}」添加招式
          </span>
          <span className="text-[11px] text-[var(--dex-text-muted)]">
            多选即任选其一，点上方卡片随时切换编辑
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-sky-400/60 bg-white/90 px-3 text-xs font-semibold text-sky-800 transition-colors hover:bg-sky-100 dark:border-sky-400/45 dark:bg-sky-500/20 dark:text-sky-100 dark:hover:bg-sky-500/30"
        >
          <Check className="size-3.5" />
          <span>完成</span>
        </button>
      </div>

      {/* 搜索输入 */}
      <div className="px-3.5 pt-3 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜中文 / 旧译别名（如鬼火、冻风）/ 英文 / 日文 / 编号"
            aria-label="搜索招式"
            className="h-10 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-8 pl-9 text-sm text-[var(--dex-text)] outline-none placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#3291FF] dark:placeholder:text-slate-400"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="清空搜索词"
              className="absolute top-1/2 right-2.5 inline-flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] hover:bg-black/10 hover:text-[var(--dex-text)] dark:hover:bg-white/10"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* 快捷职能招式包 */}
      <div className="border-b border-[var(--dex-border)]/70 px-3.5 pb-2.5">
        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
          <PackagePlus className="size-3.5" />
          一键填入机制招式包（自动去重）
        </div>
        <div className="dex-scroll flex flex-nowrap gap-1.5 overflow-x-auto pb-1 sm:flex-wrap">
          {QUICK_MOVE_PACKS.map((pack) => (
            <button
              key={pack.id}
              type="button"
              title={pack.description}
              onClick={() => handlePackClick(pack)}
              className="shrink-0 cursor-pointer rounded-full border border-sky-300/70 bg-sky-50/90 px-2.5 py-1 text-[11px] font-medium text-sky-800 transition-colors hover:bg-sky-100 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25"
            >
              + {pack.label}
            </button>
          ))}
        </div>
      </div>

      {/* 匹配结果统计 */}
      <div className="flex items-center justify-between px-4 py-1.5 text-[11px] text-[var(--dex-text-muted)]">
        <span className="lg-num">
          {query.trim()
            ? totalMatched > MAX_RENDER_RESULTS
              ? `共匹配 ${totalMatched} 条，显示前 ${MAX_RENDER_RESULTS} 条`
              : `共匹配 ${totalMatched} 条招式`
            : `高频实用推荐 · 输入关键词可检索全部 ${movesList.length} 条招式（当前展示 ${hits.length} 条）`}
        </span>
        <span className="lg-num">当前格已选 {selectedNames.length} 个</span>
      </div>

      {/* 列表滚动区（宽屏双列排布，视野更舒展） */}
      <div className="dex-scroll max-h-72 overflow-y-auto px-2.5 pb-3">
        {hits.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-[var(--dex-text-muted)]">
            未找到匹配「{query.trim()}」的招式，试试换个旧译或英文名。
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-1 md:grid-cols-2">
            {hits.map(({ move, matchedAlias }) => {
              const isSelected = selectedSet.has(move.nameZh)
              const catClass = getCategoryStyle(move.category)
              return (
                <li key={move.id}>
                  <button
                    type="button"
                    onClick={() => onToggleMove(move.nameZh)}
                    className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                      isSelected
                        ? 'border-sky-400/70 bg-sky-50/80 dark:border-sky-500/50 dark:bg-sky-500/15'
                        : 'border-transparent hover:border-[var(--dex-border)] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="lg-num font-mono text-[11px] text-[var(--dex-text-muted)]">
                          #{String(move.id).padStart(3, '0')}
                        </span>
                        <span className="truncate text-sm font-semibold text-[var(--dex-text)]">
                          {move.nameZh}
                        </span>
                        {matchedAlias && matchedAlias !== move.nameZh && (
                          <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">
                            别名：{matchedAlias}
                          </span>
                        )}
                        <TypeBadge type={move.type} size="sm" />
                        <span className={`inline-flex shrink-0 items-center rounded-full border px-1.5 py-0 text-[10px] font-medium leading-4 ${catClass}`}>
                          {move.category}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--dex-text-muted)]">
                        <span className="truncate">{move.nameEn}</span>
                        {move.shortDesc && (
                          <span className="hidden truncate opacity-80 sm:inline">· {move.shortDesc}</span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <div className="text-right">
                        <div className="text-[10px] text-[var(--dex-text-muted)]">威力</div>
                        <div className="lg-num text-xs font-semibold text-[var(--dex-text)]">
                          {formatPower(move.power)}
                        </div>
                      </div>
                      <span
                        aria-hidden
                        className={`inline-flex size-5 items-center justify-center rounded-full border transition-colors ${
                          isSelected
                            ? 'border-sky-500 bg-sky-500 text-white'
                            : 'border-[var(--dex-border)] text-transparent'
                        }`}
                      >
                        <Check className="size-3" />
                      </span>
                    </div>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
