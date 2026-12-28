import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  ArrowRight,
  ArrowUpDown,
  Check,
  ChevronDown,
  CircleCheck,
  Egg,
  GitBranch,
  GitCompareArrows,
  Layers,
  Palette,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react'
import { AndroidFilterSheet } from '@/components/AndroidFilterSheet'
import { useItemDialog } from '@/components/ItemDetailDialog'
import { GlassButton } from '@/components/liquid-glass'
import { toast } from '@/components/liquid-glass/glass-toast'
import { Switch } from '@/components/liquid-glass-safe-controls'
import { MediaImage } from '@/components/MediaImage'
import { MovePickerPopover } from '@/components/moves/MovePickerPopover'
import { TypeBadge } from '@/components/TypeBadge'
import { TypeIcon } from '@/components/TypeIcon'
import { useTrainerProgress } from '@/hooks/useTrainerProgress'
import { useBackHandler } from '@/lib/backHandler'
import { normalizeZhKey } from '@/lib/dataLoader'
import { isAndroidApp } from '@/lib/platform'
import {
  findMultiStepEggChains,
  METHOD_LABELS,
  parseMethodMask,
  queryEggParents,
  queryMoveCombo,
  type ComboSlotQuery,
  type MultiStepEggChainPath,
} from '@/lib/moveLookup'
import { buildFormDetailUrl, matchTextNormalized } from '@/lib/pokemonSearch'
import {
  collectSortedAbilities,
  collectSortedEggGroups,
  createDefaultDraft,
  createEmptySlot,
  createSlotId,
  dispatchOpenAbilityDialog,
  dispatchOpenMoveDialog,
  MAX_COMBO_SLOTS,
  MOVE_SCENE_PRESETS,
  normalizeMoveNamesList,
  resolveCanonicalMoveName,
  type EggParentModeState,
  type MoveScenePreset,
  type MoveSlotMethodFilter,
  type MoveWorkshopDraft,
  type MoveWorkshopSortBy,
} from '@/lib/moveWorkshopState'
import { ALL_TYPES, GENERATIONS, getTypeStyle } from '@/lib/typeColors'
import type {
  EggParentsMap,
  MoveEntryDict,
  MoveLearnsetData,
  PokemonIndexItem,
} from '@/types/pokemon'

interface MoveComboFinderProps {
  items: PokemonIndexItem[]
  movesList: MoveEntryDict[]
  movesMap: Map<string, MoveEntryDict>
  moveNameById: Map<number, string>
  learnsets: MoveLearnsetData
  draft: MoveWorkshopDraft
  onDraftChange: (updater: (prev: MoveWorkshopDraft) => MoveWorkshopDraft) => void
  eggMode: EggParentModeState | null
  eggParents: EggParentsMap | null
  eggParentsLoading: boolean
  eggParentsError: string | null
  onRetryEggParents: () => void
  onExitEggMode: () => void
  onSearchUniversalFather: (moveName: string, gen: number, eggGroup?: string) => void
}

const RESULTS_BATCH = 48

const METHOD_FILTER_OPTIONS: Array<{
  value: MoveSlotMethodFilter
  shortLabel: string
  label: string
  desc: string
}> = [
  { value: 'all', shortLabel: '不限', label: '不限来源', desc: '包含升级、学习器、传授、进化前与蛋招式' },
  { value: 'noEgg', shortLabel: '排除蛋招式', label: '排除蛋招式', desc: '至少存在一种非遗传习得方式' },
  { value: 'easyOnly', shortLabel: '限升级/学习器', label: '仅升级与学习器', desc: '无需传授、进化前回忆或孵蛋' },
]

const SORT_OPTIONS: Array<{ value: MoveWorkshopSortBy; label: string }> = [
  { value: 'ease', label: '按习得省事度' },
  { value: 'id', label: '按全国编号' },
  { value: 'total', label: '按种族值总和' },
  { value: 'spe', label: '按速度' },
  { value: 'atk', label: '按物攻' },
  { value: 'spa', label: '按特攻' },
]

const EMPTY_SLOT_EXAMPLES = [
  '如：点到为止',
  '如：催眠术 / 蘑菇孢子',
  '如：反射壁 / 挑衅',
  '如：顺风 / 急速折返',
]

function getMethodShortLabel(filter: MoveSlotMethodFilter): string {
  return METHOD_FILTER_OPTIONS.find((opt) => opt.value === filter)?.shortLabel ?? '不限'
}

/** 单张配招卡左下角的轻量习得来源菜单（默认低调降噪，启用限制时柔和着色） */
function SlotSourceFilterButton({
  value,
  slotLabel,
  onChange,
}: {
  value: MoveSlotMethodFilter
  slotLabel: string
  onChange: (next: MoveSlotMethodFilter) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useBackHandler(
    open,
    () => {
      setOpen(false)
      return true
    },
    { priority: 12, id: 'move-combo-method-filter' },
  )

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    const onOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onOutside)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onOutside)
    }
  }, [open])

  const toneClass =
    value === 'noEgg'
      ? 'border-amber-300/80 bg-amber-50/90 text-amber-800 hover:bg-amber-100/80 dark:border-amber-500/45 dark:bg-amber-500/15 dark:text-amber-200 dark:hover:bg-amber-500/25'
      : value === 'easyOnly'
        ? 'border-sky-300/80 bg-sky-50/90 text-sky-800 hover:bg-sky-100/80 dark:border-sky-500/45 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25'
        : 'border-transparent bg-transparent text-[var(--dex-text-muted)] hover:bg-black/[0.05] hover:text-[var(--dex-text)] dark:hover:bg-white/[0.08]'

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${slotLabel} 习得途径限制`}
        className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${toneClass}`}
      >
        <span>习得途径：{getMethodShortLabel(value)}</span>
        <ChevronDown className={`size-3 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="menu"
          aria-label={`${slotLabel} 习得途径`}
          className="absolute bottom-full left-0 z-30 mb-1.5 w-56 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/98 p-1.5 shadow-[0_14px_30px_rgba(15,23,42,0.16)] backdrop-blur-xl"
        >
          {METHOD_FILTER_OPTIONS.map((opt) => {
            const active = value === opt.value
            return (
              <button
                key={opt.value}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => {
                  onChange(opt.value)
                  setOpen(false)
                }}
                className={`flex w-full cursor-pointer items-start justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors ${
                  active
                    ? 'bg-sky-50 text-sky-900 dark:bg-sky-500/18 dark:text-sky-100'
                    : 'text-[var(--dex-text)] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold">{opt.label}</div>
                  <div className="mt-0.5 text-[10px] leading-snug text-[var(--dex-text-muted)]">
                    {opt.desc}
                  </div>
                </div>
                {active && <Check className="mt-0.5 size-3.5 shrink-0 text-sky-600 dark:text-sky-400" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** 统一轻量胶囊下拉选择器（用于属性 / 蛋群 / 结果排序） */
function FilterPillDropdown({
  prefix,
  options,
  value,
  defaultLabel = '全部',
  size = 'md',
  align = 'left',
  leadingIcon,
  onChange,
}: {
  prefix: string
  options: Array<{ value: string; label: string }>
  value: string
  defaultLabel?: string
  size?: 'sm' | 'md'
  align?: 'left' | 'right'
  leadingIcon?: React.ReactNode
  onChange: (next: string) => void
}) {
  const [open, setOpen] = useState(false)
  const wrapperRef = useRef<HTMLDivElement>(null)

  useBackHandler(
    open,
    () => {
      setOpen(false)
      return true
    },
    { priority: 12, id: 'move-combo-pill-dropdown' },
  )

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    const onOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onOutside)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onOutside)
    }
  }, [open])

  const isFiltered = size === 'md' && value !== 'all'
  const selectedLabel =
    value === 'all'
      ? defaultLabel
      : options.find((opt) => opt.value === value)?.label ?? value

  return (
    <div ref={wrapperRef} className="relative">
      <div
        className={`inline-flex items-center rounded-full border transition-colors ${
          size === 'sm' ? 'h-9 px-3 text-xs' : 'h-10 px-3.5 text-xs'
        } ${
          isFiltered
            ? 'border-sky-400/75 bg-sky-50/90 text-sky-900 dark:border-sky-500/50 dark:bg-sky-500/18 dark:text-sky-100'
            : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 text-[var(--dex-text)] hover:border-sky-300/70 dark:bg-white/[0.06]'
        }`}
      >
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={`选择${prefix}`}
          className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap"
        >
          {leadingIcon && <span className="opacity-65">{leadingIcon}</span>}
          <span className={isFiltered ? 'opacity-75' : 'text-[var(--dex-text-muted)]'}>
            {prefix}：
          </span>
          <span className="font-semibold">{selectedLabel}</span>
          <ChevronDown
            className={`size-3.5 shrink-0 opacity-60 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </button>
        {isFiltered && (
          <button
            type="button"
            onClick={() => {
              onChange('all')
              setOpen(false)
            }}
            aria-label={`清除${prefix}筛选`}
            className="ml-1.5 inline-flex size-4.5 cursor-pointer items-center justify-center rounded-full text-sky-700/80 hover:bg-sky-200/70 hover:text-sky-950 dark:text-sky-200/80 dark:hover:bg-sky-500/30"
          >
            <X className="size-3" />
          </button>
        )}
      </div>

      {open && (
        <div
          role="listbox"
          aria-label={`${prefix}选项`}
          className={`absolute top-full z-40 mt-1.5 min-w-[168px] rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/98 p-1.5 shadow-[0_16px_34px_rgba(15,23,42,0.16)] backdrop-blur-xl ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="dex-scroll max-h-60 overflow-y-auto">
            {options.map((opt) => {
              const selected = opt.value === value
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onChange(opt.value)
                    setOpen(false)
                  }}
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs transition-colors ${
                    selected
                      ? 'bg-sky-50 font-semibold text-sky-800 dark:bg-sky-500/18 dark:text-sky-200'
                      : 'text-[var(--dex-text)] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {selected && <Check className="size-3.5 shrink-0" />}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

function AbilityPickerField({
  abilities,
  value,
  onChange,
}: {
  abilities: string[]
  value: string | undefined
  onChange: (next: string | undefined) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const wrapperRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useBackHandler(
    open,
    () => {
      setOpen(false)
      return true
    },
    { priority: 12, id: 'move-combo-ability-picker' },
  )

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    const onOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onOutside)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onOutside)
    }
  }, [open])

  const filtered = useMemo(() => {
    const q = query.trim()
    if (!q) return abilities.slice(0, 48)
    return abilities.filter((ab) => matchTextNormalized(ab, q)).slice(0, 48)
  }, [abilities, query])

  const isFiltered = Boolean(value)

  return (
    <div ref={wrapperRef} className="relative">
      <div
        className={`inline-flex h-10 items-center rounded-full border px-3.5 text-xs transition-colors ${
          isFiltered
            ? 'border-sky-400/75 bg-sky-50/90 text-sky-900 dark:border-sky-500/50 dark:bg-sky-500/18 dark:text-sky-100'
            : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 text-[var(--dex-text)] hover:border-sky-300/70 dark:bg-white/[0.06]'
        }`}
      >
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap"
          aria-expanded={open}
          aria-label="筛选特性"
        >
          <span className={isFiltered ? 'opacity-75' : 'text-[var(--dex-text-muted)]'}>
            特性：
          </span>
          <span className="max-w-[128px] truncate font-semibold">
            {value ?? '全部'}
          </span>
          <ChevronDown
            className={`size-3.5 shrink-0 opacity-60 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </button>
        {value && (
          <div className="ml-1 flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => dispatchOpenAbilityDialog(value)}
              title="查看该特性百科"
              aria-label={`查看特性 ${value} 详情`}
              className="inline-flex size-5 cursor-pointer items-center justify-center rounded-full text-sky-700 hover:bg-sky-200/70 dark:text-sky-300 dark:hover:bg-sky-500/30"
            >
              <Sparkles className="size-3" />
            </button>
            <button
              type="button"
              onClick={() => {
                onChange(undefined)
                setQuery('')
              }}
              aria-label="清除特性筛选"
              className="inline-flex size-4.5 cursor-pointer items-center justify-center rounded-full text-sky-700/80 hover:bg-sky-200/70 hover:text-sky-950 dark:text-sky-200/80 dark:hover:bg-sky-500/30"
            >
              <X className="size-3" />
            </button>
          </div>
        )}
      </div>

      {open && (
        <div
          role="listbox"
          aria-label="特性列表"
          className="absolute top-full left-0 z-40 mt-1.5 w-64 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/98 p-2 shadow-[0_16px_34px_rgba(15,23,42,0.16)] backdrop-blur-xl"
        >
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-[var(--dex-text-muted)]" />
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="输入特性名搜索（如湿气、胆量）"
              aria-label="搜索特性名称"
              className="h-9 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-3 pl-8 text-xs text-[var(--dex-text)] outline-none placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#3291FF] dark:placeholder:text-slate-400"
            />
          </div>
          <div className="dex-scroll max-h-56 overflow-y-auto">
            <button
              type="button"
              onClick={() => {
                onChange(undefined)
                setOpen(false)
                setQuery('')
              }}
              className={`flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-xs ${
                !value
                  ? 'bg-sky-50 font-semibold text-sky-800 dark:bg-sky-500/18 dark:text-sky-200'
                  : 'text-[var(--dex-text)] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
              }`}
            >
              <span>不限特性</span>
              {!value && <Check className="size-3.5" />}
            </button>
            {filtered.length === 0 ? (
              <div className="px-2.5 py-4 text-center text-xs text-[var(--dex-text-muted)]">
                无匹配特性
              </div>
            ) : (
              filtered.map((ab) => {
                const selected = value === ab
                return (
                  <button
                    key={ab}
                    type="button"
                    onClick={() => {
                      onChange(ab)
                      setOpen(false)
                      setQuery('')
                    }}
                    className={`flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-xs ${
                      selected
                        ? 'bg-sky-50 font-semibold text-sky-800 dark:bg-sky-500/18 dark:text-sky-200'
                        : 'text-[var(--dex-text)] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    <span>{ab}</span>
                    {selected && <Check className="size-3.5" />}
                  </button>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function formatMethodSummary(mask: number): string {
  const methods = parseMethodMask(mask)
  if (methods.length === 0) return ''
  return methods.map((m) => METHOD_LABELS[m]).join('/')
}

function getEggChainRoleMeta(role: 'source' | 'bridge' | 'target') {
  if (role === 'source') {
    return {
      label: '起始直学公方',
      badgeClass:
        'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200',
      borderClass:
        'border-emerald-300/75 hover:border-emerald-500 dark:border-emerald-500/35 dark:hover:border-emerald-400',
    }
  }
  if (role === 'bridge') {
    return {
      label: '跨群桥梁亲本',
      badgeClass:
        'bg-violet-100 text-violet-900 dark:bg-violet-500/25 dark:text-violet-200',
      borderClass:
        'border-violet-300/75 hover:border-violet-500 dark:border-violet-500/35 dark:hover:border-violet-400',
    }
  }
  return {
    label: '目标子代',
    badgeClass:
      'bg-amber-100 text-amber-900 dark:bg-amber-500/25 dark:text-amber-200',
    borderClass:
      'border-amber-300/80 hover:border-amber-500 dark:border-amber-500/40 dark:hover:border-amber-400',
  }
}

function EggChainPathCard({
  path,
  index,
  onSelectPokemon,
}: {
  path: MultiStepEggChainPath
  index: number
  onSelectPokemon: (paddedId: string) => void
}) {
  const hasOfficialEdge = path.edges.some((e) => e.isOfficialParent)

  return (
    <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-3 shadow-xs">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`lg-num rounded-full px-2 py-0.5 font-bold ${
              path.steps === 2
                ? 'bg-violet-100 text-violet-900 dark:bg-violet-500/25 dark:text-violet-200'
                : 'bg-indigo-100 text-indigo-900 dark:bg-indigo-500/25 dark:text-indigo-200'
            }`}
          >
            方案 {index + 1} · {path.steps} 步{path.steps === 2 ? '单桥' : '双桥'}
          </span>
          <span className="text-[var(--dex-text-muted)]">
            蛋群路径：
            <strong className="font-semibold text-[var(--dex-text)]">
              {path.eggGroupTrail.join(' → ')}
            </strong>
          </span>
        </div>
        {hasOfficialEdge && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100/90 px-2 py-0.5 font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200">
            <Check className="size-3" />
            含官方亲代背书
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {path.nodes.map((node, nodeIdx) => {
          const roleMeta = getEggChainRoleMeta(node.role)
          const edge = nodeIdx < path.edges.length ? path.edges[nodeIdx] : null
          const methodText =
            node.role === 'target'
              ? '目标蛋招式'
              : formatMethodSummary(node.methodMask) || '蛋招式继承'
          const showHint =
            node.hint &&
            node.hint !== '目标蛋招式' &&
            node.hint !== '蛋招式继承'

          return (
            <div key={`${node.pid}-${nodeIdx}`} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSelectPokemon(node.paddedId)}
                className={`flex min-w-[148px] max-w-[210px] cursor-pointer items-center gap-2 rounded-2xl border bg-[var(--dex-panel-subtle)]/75 p-2 text-left transition-all hover:-translate-y-0.5 hover:shadow-xs ${roleMeta.borderClass}`}
              >
                <MediaImage
                  id={node.pid}
                  variant="artwork"
                  alt={`${node.nameZh} 立绘`}
                  className="size-10 shrink-0 rounded-xl bg-white/75 p-0.5 dark:bg-slate-900/60"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                    <span className={`rounded px-1.5 py-0.25 text-[9px] font-semibold ${roleMeta.badgeClass}`}>
                      {roleMeta.label}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-1">
                    <span className="lg-num font-mono text-[10px] text-[var(--dex-text-muted)]">
                      #{node.paddedId}
                    </span>
                    <span className="truncate text-xs font-bold text-[var(--dex-text)]">
                      {node.nameZh}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-[var(--dex-text-muted)]">
                    {methodText}
                    {showHint ? ` · ${node.hint}` : ''}
                  </div>
                  {node.eggGroups.length > 0 && (
                    <div className="mt-0.5 truncate text-[10px] text-[var(--dex-text-muted)]/85">
                      蛋群：{node.eggGroups.join(' / ')}
                    </div>
                  )}
                </div>
              </button>

              {edge && (
                <div
                  title={
                    edge.sharedEggGroups.length > 1
                      ? `共享蛋群：${edge.sharedEggGroups.join(' / ')}`
                      : `共享蛋群：${edge.primaryEggGroup}`
                  }
                  className="flex shrink-0 flex-col items-center gap-0.5 px-0.5"
                >
                  <span
                    className={`inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap ${
                      edge.isOfficialParent
                        ? 'border-emerald-300/80 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/60 dark:text-emerald-200'
                        : 'border-violet-300/75 bg-violet-50 text-violet-900 dark:border-violet-500/40 dark:bg-violet-950/50 dark:text-violet-200'
                    }`}
                  >
                    {edge.primaryEggGroup}
                    {edge.isOfficialParent && <Check className="size-2.5" />}
                  </span>
                  <ArrowRight className="size-3.5 text-[var(--dex-text-muted)]" />
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function MoveComboFinder({
  items,
  movesList,
  movesMap,
  moveNameById,
  learnsets,
  draft,
  onDraftChange,
  eggMode,
  eggParents,
  eggParentsLoading,
  eggParentsError,
  onRetryEggParents,
  onExitEggMode,
  onSearchUniversalFather,
}: MoveComboFinderProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const { caughtSet, compareEntrySet, toggleCompare } = useTrainerProgress()
  const { openItem } = useItemDialog()

  const [openPickerSlotId, setOpenPickerSlotId] = useState<string | null>(null)
  const [activePresetHint, setActivePresetHint] = useState<string | null>(null)
  const [visibleCount, setVisibleCount] = useState(RESULTS_BATCH)
  const [showAllEggParents, setShowAllEggParents] = useState(false)
  const [chainExpandedOverride, setChainExpandedOverride] = useState<boolean | null>(null)
  const [showAllEggChains, setShowAllEggChains] = useState(false)
  const [filterSheetOpen, setFilterSheetOpen] = useState(false)
  const [sheetAbilityQuery, setSheetAbilityQuery] = useState('')
  const isAndroid = isAndroidApp()

  const backTo = `${location.pathname}${location.search}`

  const indexMap = useMemo(() => {
    const map = new Map<number, PokemonIndexItem>()
    for (const item of items) map.set(item.id, item)
    return map
  }, [items])

  const allEggGroups = useMemo(() => collectSortedEggGroups(items), [items])
  const allAbilities = useMemo(() => collectSortedAbilities(items), [items])

  const typeOptions = useMemo(
    () => [
      { value: 'all', label: '全部属性' },
      ...ALL_TYPES.map((t) => ({ value: t, label: t })),
    ],
    [],
  )

  const eggGroupOptions = useMemo(
    () => [
      { value: 'all', label: '全部蛋群' },
      ...allEggGroups.map((eg) => ({ value: eg, label: eg })),
    ],
    [allEggGroups],
  )

  // 当条件变更时重置分页条数
  useEffect(() => {
    setVisibleCount(RESULTS_BATCH)
  }, [draft])

  useEffect(() => {
    setShowAllEggParents(false)
    setChainExpandedOverride(null)
    setShowAllEggChains(false)
  }, [eggMode?.targetId, eggMode?.gen, eggMode?.move])

  // 计算孵蛋亲本结果
  const eggResult = useMemo(() => {
    if (!eggMode || !eggParents) return null
    const moveEntry =
      movesMap.get(eggMode.move) ??
      movesMap.get(normalizeZhKey(eggMode.move)) ??
      null
    if (!moveEntry) return { moveEntry: null, query: null }
    const query = queryEggParents(
      eggMode.targetId,
      moveEntry.id,
      eggMode.gen,
      learnsets,
      eggParents,
      items,
      { includeEggGroupFallback: true },
    )
    return { moveEntry, query }
  }, [eggMode, eggParents, movesMap, learnsets, items])

  // 计算 2–3 步跨蛋群多步遗传链（跳过 1 步直系，先找最短 2 步单桥，无 2 步时自动深入 3 步双桥）
  const eggChainResult = useMemo(() => {
    if (!eggMode || !eggParents || !eggResult?.moveEntry) return null
    return findMultiStepEggChains(eggMode.targetId, eggResult.moveEntry.nameZh, {
      gen: eggMode.gen,
      learnsets,
      indexItems: items,
      eggParents,
      moves: movesList,
      moveId: eggResult.moveEntry.id,
      maxDepth: 3,
      maxPaths: 12,
      shortestOnly: true,
      multiStepOnly: true,
    })
  }, [eggMode, eggParents, eggResult?.moveEntry, learnsets, items, movesList])

  const defaultEggChainExpanded = useMemo(() => {
    if (!eggMode || !eggChainResult) return false
    // 第 9 世代优先使用野餐模仿香草直传，多步链默认折叠（仍可展开查阅）
    if (eggMode.gen >= 9) return false
    const directCount = eggResult?.query?.parents.length ?? 0
    const needsChain = Boolean(eggResult?.query?.chain)
    return (directCount === 0 || needsChain) && eggChainResult.paths.length > 0
  }, [eggMode, eggChainResult, eggResult?.query?.parents.length, eggResult?.query?.chain])

  const isEggChainExpanded = chainExpandedOverride ?? defaultEggChainExpanded

  // 将草稿槽位解析为 moveIds 查询数组
  const slotQueries: ComboSlotQuery[] = useMemo(
    () =>
      draft.slots.map((slot) => {
        const ids: number[] = []
        const seen = new Set<number>()
        for (const name of slot.moveNames) {
          const entry = movesMap.get(name) ?? movesMap.get(normalizeZhKey(name))
          if (entry && !seen.has(entry.id)) {
            seen.add(entry.id)
            ids.push(entry.id)
          }
        }
        return {
          moveIds: ids,
          methodFilter: slot.methodFilter,
        }
      }),
    [draft.slots, movesMap],
  )

  const comboResult = useMemo(
    () =>
      queryMoveCombo(slotQueries, learnsets, items, {
        gen: draft.gen,
        ability: draft.ability,
        type: draft.type,
        eggGroup: draft.eggGroup,
        onlyCaught: draft.onlyCaught ? caughtSet : undefined,
        sortBy: draft.sortBy ?? 'ease',
        moveNameById,
      }),
    [slotQueries, learnsets, items, draft, caughtSet, moveNameById],
  )

  const smeargleItem = useMemo(() => indexMap.get(235) ?? null, [indexMap])
  const smeargleMatchesAbility = useMemo(() => {
    if (!draft.ability || !smeargleItem) return true
    return smeargleItem.abilities.includes(draft.ability)
  }, [draft.ability, smeargleItem])

  const shownMatches = useMemo(
    () => comboResult.matches.slice(0, visibleCount),
    [comboResult.matches, visibleCount],
  )
  const remainingMatches = Math.max(0, comboResult.matches.length - shownMatches.length)

  const handleApplyPreset = (preset: MoveScenePreset) => {
    const resolvedSlots = preset.slots.map((s) => ({
      id: createSlotId(),
      moveNames: normalizeMoveNamesList(s.moveNames, movesMap),
      methodFilter: s.methodFilter ?? ('all' as MoveSlotMethodFilter),
    }))
    onDraftChange((prev) => ({
      ...prev,
      slots: resolvedSlots.length > 0 ? resolvedSlots : [createEmptySlot()],
      ability: preset.ability,
    }))
    setOpenPickerSlotId(null)
    setActivePresetHint(preset.hint ?? null)
    toast.success(`已载入预设「${preset.label}」`)
  }

  const handleToggleMoveInSlot = (slotId: string, canonicalName: string) => {
    onDraftChange((prev) => ({
      ...prev,
      slots: prev.slots.map((slot) => {
        if (slot.id !== slotId) return slot
        const exists = slot.moveNames.includes(canonicalName)
        return {
          ...slot,
          moveNames: exists
            ? slot.moveNames.filter((n) => n !== canonicalName)
            : [...slot.moveNames, canonicalName],
        }
      }),
    }))
  }

  const handleAddPackToSlot = (slotId: string, canonicalNames: string[], packLabel: string) => {
    const targetSlot = draft.slots.find((s) => s.id === slotId)
    const existing = new Set(targetSlot?.moveNames ?? [])
    const toAdd = Array.from(new Set(canonicalNames)).filter((name) => !existing.has(name))
    setOpenPickerSlotId(null)
    if (toAdd.length === 0) {
      toast.info(`「${packLabel}」里的招式已全部在该槽位中`)
      return
    }
    onDraftChange((prev) => ({
      ...prev,
      slots: prev.slots.map((slot) => {
        if (slot.id !== slotId) return slot
        const set = new Set(slot.moveNames)
        const next = [...slot.moveNames]
        for (const name of toAdd) {
          if (!set.has(name)) {
            set.add(name)
            next.push(name)
          }
        }
        return { ...slot, moveNames: next }
      }),
    }))
    toast.success(`已向槽位加入「${packLabel}」共 ${toAdd.length} 个招式`)
  }

  const handleRemoveSlot = (slotId: string) => {
    onDraftChange((prev) => {
      if (prev.slots.length <= 1) {
        return { ...prev, slots: [createEmptySlot()] }
      }
      return { ...prev, slots: prev.slots.filter((s) => s.id !== slotId) }
    })
    if (openPickerSlotId === slotId) setOpenPickerSlotId(null)
  }

  const handleCompareClick = (
    e: React.MouseEvent,
    item: { id: number; nameZh: string; formKey?: string; formName?: string },
  ) => {
    e.stopPropagation()
    const normFormKey = item.formKey && item.formKey !== 'default' ? item.formKey : null
    const displayLabel =
      item.formName && normFormKey
        ? item.formName.includes(item.nameZh)
          ? item.formName
          : `${item.nameZh}（${item.formName}）`
        : item.nameZh
    const res = toggleCompare(item.id, normFormKey)
    if (!res.added) {
      toast.info(`已将「${displayLabel}」移出对比`)
      return
    }
    if (res.replacedId) {
      const oldName = indexMap.get(res.replacedId)?.nameZh ?? `#${String(res.replacedId).padStart(4, '0')}`
      toast.info(`对比名单已满 2 只，已用「${displayLabel}」替换「${oldName}」`)
    } else {
      toast.success(`已将「${displayLabel}」加入对比（${res.compareIds.length}/2）`)
    }
  }

  const navigateToDetail = (paddedId: string, formKey?: string) => {
    navigate(buildFormDetailUrl(paddedId, formKey), {
      state: { backTo, backLabel: '返回招式工坊' },
    })
  }

  const handleAddSlotAndPick = () => {
    if (draft.slots.length >= MAX_COMBO_SLOTS) return
    const nextSlot = createEmptySlot()
    onDraftChange((prev) => {
      if (prev.slots.length >= MAX_COMBO_SLOTS) return prev
      return { ...prev, slots: [...prev.slots, nextSlot] }
    })
    setOpenPickerSlotId(nextSlot.id)
  }

  const hasAnyFilter = Boolean(
    draft.slots.some((s) => s.moveNames.length > 0) ||
      draft.ability ||
      draft.type ||
      draft.eggGroup ||
      draft.onlyCaught,
  )

  const activePickerIndex = openPickerSlotId
    ? draft.slots.findIndex((s) => s.id === openPickerSlotId)
    : -1
  const activePickerSlot = activePickerIndex >= 0 ? draft.slots[activePickerIndex] : null

  const summaryParts = useMemo(() => {
    const genText = draft.gen === 'all' ? '全世代' : `第 ${draft.gen} 世代`
    const moveClauses = draft.slots
      .map((slot) => {
        if (slot.moveNames.length === 0) return null
        const resolved = slot.moveNames.map((n) => resolveCanonicalMoveName(n, movesMap) ?? n)
        const suffix =
          slot.methodFilter === 'noEgg'
            ? '·不含蛋'
            : slot.methodFilter === 'easyOnly'
              ? '·限升级/学习器'
              : ''
        if (resolved.length === 1) return `【${resolved[0]}${suffix}】`
        return `【${resolved.join(' / ')} 任选其一${suffix}】`
      })
      .filter((x): x is string => Boolean(x))

    const extras: string[] = []
    if (draft.ability) extras.push(`特性「${draft.ability}」`)
    if (draft.type) extras.push(`属性「${draft.type}」`)
    if (draft.eggGroup) extras.push(`蛋群「${draft.eggGroup}」`)
    if (draft.onlyCaught) extras.push('仅限已收服')

    return { genText, moveClauses, extras }
  }, [draft, movesMap])

  const androidFilteredAbilities = useMemo(() => {
    if (!isAndroid) return [] as string[]
    const q = sheetAbilityQuery.trim()
    if (!q) return allAbilities.slice(0, 24)
    return allAbilities.filter((ab) => matchTextNormalized(ab, q)).slice(0, 24)
  }, [isAndroid, allAbilities, sheetAbilityQuery])

  const currentSortLabel =
    SORT_OPTIONS.find((opt) => opt.value === (draft.sortBy ?? 'ease'))?.label ?? '按习得省事度'

  const androidExtraChips = useMemo(() => {
    if (!isAndroid) return [] as Array<{ key: string; label: string; onClear: () => void }>
    const chips: Array<{ key: string; label: string; onClear: () => void }> = []
    if (draft.ability) {
      chips.push({
        key: 'ability',
        label: `特性：${draft.ability}`,
        onClear: () => onDraftChange((prev) => ({ ...prev, ability: undefined })),
      })
    }
    if (draft.type) {
      chips.push({
        key: 'type',
        label: `属性：${draft.type}`,
        onClear: () => onDraftChange((prev) => ({ ...prev, type: undefined })),
      })
    }
    if (draft.eggGroup) {
      chips.push({
        key: 'eggGroup',
        label: `蛋群：${draft.eggGroup}`,
        onClear: () => onDraftChange((prev) => ({ ...prev, eggGroup: undefined })),
      })
    }
    if (draft.onlyCaught) {
      chips.push({
        key: 'onlyCaught',
        label: '仅看已收服',
        onClear: () => onDraftChange((prev) => ({ ...prev, onlyCaught: false })),
      })
    }
    if (draft.showSmeargle) {
      chips.push({
        key: 'smeargle',
        label: '图图犬写生',
        onClear: () => onDraftChange((prev) => ({ ...prev, showSmeargle: false })),
      })
    }
    if (draft.sortBy && draft.sortBy !== 'ease') {
      chips.push({
        key: 'sort',
        label: currentSortLabel,
        onClear: () => onDraftChange((prev) => ({ ...prev, sortBy: 'ease' })),
      })
    }
    return chips
  }, [isAndroid, draft, onDraftChange, currentSortLabel])

  const handleResetAndroidExtras = () => {
    onDraftChange((prev) => ({
      ...prev,
      ability: undefined,
      type: undefined,
      eggGroup: undefined,
      onlyCaught: false,
      showSmeargle: false,
      sortBy: 'ease',
    }))
    setSheetAbilityQuery('')
  }

  if (isAndroid) {
    const extraFilterCount = androidExtraChips.length
    return (
      <div className="flex flex-col gap-2.5">
        {/* 一、孵蛋遗传亲本定位横幅（mode=egg，手机紧凑版） */}
        {eggMode && (
          <section
            aria-label="孵蛋遗传亲本定位"
            className="rounded-2xl border border-amber-300/80 bg-amber-50/80 p-3 dark:border-amber-500/40 dark:bg-amber-950/35"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <MediaImage
                  id={eggMode.targetId}
                  variant="artwork"
                  alt={`#${eggMode.targetPaddedId} 立绘`}
                  className="size-12 shrink-0 rounded-xl border border-amber-300/70 bg-white/75 p-0.5 dark:border-amber-500/30 dark:bg-slate-900/60"
                  eager
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-200/80 px-2 py-0.5 text-[10px] font-semibold text-amber-950 whitespace-nowrap dark:bg-amber-500/25 dark:text-amber-100">
                      <Egg className="size-3" />
                      遗传亲本
                    </span>
                    <span className="lg-num text-[11px] font-medium text-amber-900/80 dark:text-amber-200/80">
                      第 {eggMode.gen} 代
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1 text-sm font-bold text-[var(--dex-text)]">
                    <span className="truncate">
                      {eggResult?.query?.targetNameZh ?? indexMap.get(eggMode.targetId)?.nameZh ?? `#${eggMode.targetPaddedId}`}
                    </span>
                    <span className="text-xs font-normal text-[var(--dex-text-muted)]">遗传</span>
                    <button
                      type="button"
                      onClick={() =>
                        dispatchOpenMoveDialog({
                          name: eggResult?.moveEntry?.nameZh ?? eggMode.move,
                          id: eggResult?.moveEntry?.id,
                          gen: eggMode.gen,
                        })
                      }
                      className="cursor-pointer rounded-full border border-amber-400/70 bg-white/80 px-2 py-0 text-xs font-bold text-amber-900 dark:border-amber-500/50 dark:bg-slate-900/60 dark:text-amber-200"
                    >
                      {eggResult?.moveEntry?.nameZh ?? eggMode.move}
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={onExitEggMode}
                aria-label="退出亲本模式"
                className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-amber-300/80 bg-white/80 text-amber-900 dark:border-amber-500/40 dark:bg-slate-900/60 dark:text-amber-200"
              >
                <X className="size-4" />
              </button>
            </div>

            {eggResult?.moveEntry && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const firstGroup = eggResult.query?.targetEggGroups.find(
                      (g) => !g.includes('未发现') && !g.includes('百变怪'),
                    )
                    onSearchUniversalFather(eggResult.moveEntry!.nameZh, eggMode.gen, firstGroup)
                  }}
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-amber-400/70 bg-white/85 px-2.5 text-[11px] font-semibold text-amber-950 whitespace-nowrap dark:border-amber-500/45 dark:bg-slate-900/60 dark:text-amber-100"
                >
                  <Layers className="size-3" />
                  <span>同蛋群反查父本</span>
                </button>
                {eggResult.query && (
                  <span className="text-[11px] text-[var(--dex-text-muted)]">
                    蛋群：{eggResult.query.targetEggGroups.join(' / ') || '未知'}
                  </span>
                )}
              </div>
            )}

            {eggResult?.query?.picnicMirrorHerbEligible && (
              <div className="mt-2 flex items-start gap-1.5 rounded-xl border border-emerald-300/80 bg-emerald-50/90 px-2.5 py-2 text-[11px] leading-relaxed text-emerald-950 dark:border-emerald-500/40 dark:bg-emerald-950/45 dark:text-emerald-100">
                <Sparkles className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <p>
                  <strong>Gen 9 野餐直传：</strong>携带
                  <button
                    type="button"
                    onClick={() => openItem('模仿香草')}
                    className="mx-1 inline-flex cursor-pointer items-center rounded border border-emerald-400/75 bg-white/80 px-1 py-0 font-bold text-emerald-900 underline dark:border-emerald-500/50 dark:bg-emerald-900/50 dark:text-emerald-100"
                  >
                    模仿香草
                  </button>
                  留空 1 格招式，与任意会「{eggResult.moveEntry?.nameZh ?? eggMode.move}」的宝可梦野餐即可直学。
                </p>
              </div>
            )}

            {eggParentsLoading ? (
              <div className="mt-2 rounded-xl border border-amber-300/50 bg-white/55 px-3 py-4 text-center text-xs text-[var(--dex-text-muted)] dark:bg-slate-900/40">
                正在加载蛋招式亲代索引…
              </div>
            ) : eggParentsError ? (
              <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-rose-300/70 bg-rose-50/80 px-3 py-2 text-xs text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-200">
                <span className="truncate">{eggParentsError}</span>
                <button
                  type="button"
                  onClick={onRetryEggParents}
                  className="shrink-0 rounded-full border border-rose-400 px-2.5 py-0.5 text-[11px] font-semibold"
                >
                  重试
                </button>
              </div>
            ) : !eggResult?.moveEntry ? (
              <div className="mt-2 rounded-xl border border-amber-300/50 bg-white/55 px-3 py-3 text-xs text-[var(--dex-text-muted)] dark:bg-slate-900/40">
                未能在招式百科中解析「{eggMode.move}」。
              </div>
            ) : !eggResult.query || eggResult.query.parents.length === 0 ? (
              <div className="mt-2 rounded-xl border border-amber-300/50 bg-white/55 px-3 py-3 text-xs text-[var(--dex-text-muted)] dark:bg-slate-900/40">
                第 {eggMode.gen} 世代暂未收录直系亲代记录，可点上方「同蛋群反查父本」。
              </div>
            ) : (
              <div className="mt-2.5">
                <div className="mb-1.5 flex items-center justify-between text-[11px] text-amber-950/85 dark:text-amber-100/85">
                  <span className="lg-num font-semibold">
                    1 步直系亲本（{eggResult.query.parents.length} 位）
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {(showAllEggParents
                    ? eggResult.query.parents
                    : eggResult.query.parents.slice(0, 12)
                  ).map((p) => (
                    <button
                      key={p.pid}
                      type="button"
                      onClick={() => navigateToDetail(p.paddedId)}
                      className="flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-2 text-left active:scale-[0.99]"
                    >
                      <MediaImage
                        id={p.pid}
                        variant="artwork"
                        alt={`${p.nameZh} 立绘`}
                        className="size-10 shrink-0 rounded-lg bg-black/[0.03] p-0.5 dark:bg-white/[0.05]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                          <span className="lg-num font-mono text-[10px] text-[var(--dex-text-muted)]">
                            #{p.paddedId}
                          </span>
                          <span className="truncate text-xs font-bold text-[var(--dex-text)]">
                            {p.nameZh}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-[10.5px] text-[var(--dex-text-muted)]">
                          {p.source === 'official' ? '官方亲代' : '同蛋群'} ·{' '}
                          {p.canBeMale ? '可雄' : '无雄'} · {formatMethodSummary(p.methodMask) || '参考遗传'}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
                {eggResult.query.parents.length > 12 && (
                  <div className="mt-2 flex justify-center">
                    <button
                      type="button"
                      onClick={() => setShowAllEggParents((v) => !v)}
                      className="h-8 cursor-pointer rounded-full border border-amber-400/60 bg-white/80 px-3.5 text-[11px] font-semibold text-amber-900 whitespace-nowrap dark:bg-slate-900/50 dark:text-amber-200"
                    >
                      {showAllEggParents
                        ? '收起部分亲本'
                        : `展开全部 ${eggResult.query.parents.length} 位亲本`}
                    </button>
                  </div>
                )}
              </div>
            )}

            {!eggParentsLoading && !eggParentsError && eggChainResult && (
              <div className="mt-2.5 rounded-xl border border-violet-300/70 bg-violet-50/60 p-2.5 dark:border-violet-500/35 dark:bg-violet-950/25">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex min-w-0 items-center gap-1 text-[11px] font-bold text-violet-950 dark:text-violet-100">
                    <GitBranch className="size-3.5 shrink-0 text-violet-600 dark:text-violet-300" />
                    <span className="truncate">
                      跨蛋群遗传链
                      {eggChainResult.paths.length > 0 && eggChainResult.minStepsFound
                        ? `（最短 ${eggChainResult.minStepsFound} 步 · ${eggChainResult.paths.length} 条）`
                        : ''}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setChainExpandedOverride(!isEggChainExpanded)}
                    className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-violet-300/80 bg-white/85 px-2.5 text-[11px] font-semibold text-violet-900 whitespace-nowrap dark:border-violet-500/45 dark:bg-slate-900/60 dark:text-violet-200"
                  >
                    <span>{isEggChainExpanded ? '收起' : '展开'}</span>
                    <ChevronDown
                      className={`size-3 transition-transform ${isEggChainExpanded ? 'rotate-180' : ''}`}
                    />
                  </button>
                </div>
                {isEggChainExpanded && eggChainResult.paths.length > 0 && (
                  <div className="mt-2 flex flex-col gap-2">
                    {(showAllEggChains
                      ? eggChainResult.paths
                      : eggChainResult.paths.slice(0, 4)
                    ).map((path, idx) => (
                      <EggChainPathCard
                        key={`${path.nodes.map((n) => n.pid).join('-')}`}
                        path={path}
                        index={idx}
                        onSelectPokemon={(paddedId) => navigateToDetail(paddedId)}
                      />
                    ))}
                    {eggChainResult.paths.length > 4 && (
                      <button
                        type="button"
                        onClick={() => setShowAllEggChains((v) => !v)}
                        className="h-8 self-center cursor-pointer rounded-full border border-violet-400/60 bg-white/80 px-3.5 text-[11px] font-semibold text-violet-900 whitespace-nowrap dark:border-violet-500/45 dark:bg-slate-900/55 dark:text-violet-200"
                      >
                        {showAllEggChains
                          ? '收起遗传链'
                          : `展开全部 ${eggChainResult.paths.length} 条`}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* 二、世代口径 + 场景预设（双单行横滑条，极省垂直空间） */}
        <section
          aria-label="世代口径与快捷预设"
          className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-2.5"
        >
          <div className="flex items-center gap-1.5">
            <span className="shrink-0 text-[11px] font-bold text-[var(--dex-text-muted)]">
              世代
            </span>
            <div className="android-no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto">
              {[...GENERATIONS].reverse().map((g) => {
                const active = draft.gen === g.gen
                return (
                  <button
                    key={g.gen}
                    type="button"
                    onClick={() => onDraftChange((prev) => ({ ...prev, gen: g.gen }))}
                    className={`h-7.5 shrink-0 cursor-pointer rounded-full border px-2.5 text-[11px] font-semibold whitespace-nowrap transition ${
                      active
                        ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                    }`}
                  >
                    G{g.gen}
                  </button>
                )
              })}
              <button
                type="button"
                onClick={() => onDraftChange((prev) => ({ ...prev, gen: 'all' }))}
                className={`h-7.5 shrink-0 cursor-pointer rounded-full border px-2.5 text-[11px] font-semibold whitespace-nowrap transition ${
                  draft.gen === 'all'
                    ? 'border-sky-500 bg-sky-600 text-white dark:border-sky-400 dark:bg-sky-500'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                }`}
              >
                全世代
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5 border-t border-[var(--dex-border)]/50 pt-2">
            <span className="shrink-0 text-[11px] font-bold text-[var(--dex-text-muted)]">
              预设
            </span>
            <div className="android-no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto">
              {MOVE_SCENE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleApplyPreset(preset)}
                  className="inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 text-[11px] font-medium text-[var(--dex-text)] whitespace-nowrap active:scale-95"
                >
                  <span aria-hidden>{preset.emoji}</span>
                  <span>{preset.label}</span>
                </button>
              ))}
            </div>
          </div>

          {activePresetHint && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-sky-50/90 px-2.5 py-1.5 text-[11px] text-sky-900 dark:bg-sky-500/15 dark:text-sky-100">
              <span className="min-w-0 flex-1 leading-snug">提示：{activePresetHint}</span>
              <div className="flex shrink-0 items-center gap-1.5">
                {activePresetHint.includes('胆量') && draft.ability !== '胆量' && (
                  <button
                    type="button"
                    onClick={() => onDraftChange((prev) => ({ ...prev, ability: '胆量' }))}
                    className="rounded-full border border-sky-400/70 px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap"
                  >
                    +胆量
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActivePresetHint(null)}
                  aria-label="关闭预设提示"
                  className="inline-flex size-5 items-center justify-center rounded-full"
                >
                  <X className="size-3" />
                </button>
              </div>
            </div>
          )}
        </section>

        {/* 三、紧凑配招槽位选择区 */}
        <section
          aria-label="选择必备招式组合"
          className="relative z-20 flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-bold text-[var(--dex-text)]">
              必备招式（同格任选其一）
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFilterSheetOpen(true)}
                className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold whitespace-nowrap transition active:scale-95 ${
                  extraFilterCount > 0
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent-soft)] text-[var(--dex-accent-text)]'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                }`}
              >
                <SlidersHorizontal className="size-3" />
                <span>限定</span>
                {extraFilterCount > 0 && (
                  <span className="lg-num inline-flex min-w-4 items-center justify-center rounded-full bg-[var(--dex-accent)] px-1 text-[10px] font-bold text-[var(--dex-accent-contrast)]">
                    {extraFilterCount}
                  </span>
                )}
              </button>
              {(hasAnyFilter || draft.slots.length > 2) && (
                <button
                  type="button"
                  onClick={() => {
                    onDraftChange(() => ({
                      ...createDefaultDraft(),
                      gen: draft.gen,
                    }))
                    setOpenPickerSlotId(null)
                    setActivePresetHint(null)
                  }}
                  aria-label="重置反查条件"
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 text-[11px] font-medium text-[var(--dex-text-muted)] whitespace-nowrap active:scale-95"
                >
                  <RotateCcw className="size-3" />
                  <span>重置</span>
                </button>
              )}
            </div>
          </div>

          {/* 紧凑单行/双行配招槽 */}
          <div className="flex flex-col gap-2">
            {draft.slots.map((slot, idx) => {
              const isPickerOpen = openPickerSlotId === slot.id
              const isEmpty = slot.moveNames.length === 0
              const slotLabel = `招式 ${idx + 1}`

              if (isEmpty) {
                return (
                  <div
                    key={slot.id}
                    className={`flex items-center gap-2 rounded-xl border border-dashed px-2.5 py-1.5 transition ${
                      isPickerOpen
                        ? 'border-sky-500 bg-sky-50/70 dark:border-sky-400 dark:bg-sky-500/15'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/65'
                    }`}
                  >
                    <span className="lg-num shrink-0 rounded-md bg-black/[0.06] px-1.5 py-0.5 text-[10.5px] font-bold text-[var(--dex-text-muted)] dark:bg-white/[0.08]">
                      {slotLabel}
                    </span>
                    <button
                      type="button"
                      data-move-picker-trigger="true"
                      onClick={() => setOpenPickerSlotId(isPickerOpen ? null : slot.id)}
                      className={`inline-flex h-8 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg px-2 text-xs font-bold whitespace-nowrap transition ${
                        isPickerOpen
                          ? 'bg-sky-500 text-white'
                          : 'text-sky-700 dark:text-sky-300'
                      }`}
                    >
                      <Plus className="size-3.5 shrink-0" />
                      <span className="truncate">
                        {isPickerOpen ? '正在选择招式…' : `点选第 ${idx + 1} 个必备招式`}
                      </span>
                    </button>
                    {draft.slots.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveSlot(slot.id)}
                        aria-label={`移除${slotLabel}`}
                        className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] active:bg-rose-500/15 active:text-rose-600"
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </div>
                )
              }

              return (
                <div
                  key={slot.id}
                  className={`flex flex-col gap-1.5 rounded-xl border p-2.5 transition ${
                    isPickerOpen
                      ? 'border-sky-500 bg-sky-50/50 dark:border-sky-400 dark:bg-sky-500/12'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                      <span className="lg-num shrink-0 rounded-md bg-black/[0.06] px-1.5 py-0.5 text-[10px] font-bold text-[var(--dex-text-muted)] dark:bg-white/[0.09]">
                        {slotLabel}
                      </span>
                      {slot.moveNames.map((name, mIdx) => {
                        const entry =
                          movesMap.get(name) ?? movesMap.get(normalizeZhKey(name)) ?? null
                        const typeStyle = entry ? getTypeStyle(entry.type) : getTypeStyle('一般')
                        return (
                          <div key={`${slot.id}-${name}`} className="inline-flex items-center gap-1">
                            {mIdx > 0 && (
                              <span className="text-[10px] text-[var(--dex-text-muted)]">或</span>
                            )}
                            <span
                              style={{
                                backgroundColor: typeStyle.softGlow,
                                borderColor: `${typeStyle.hex}55`,
                              }}
                              className="inline-flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-1.5 text-xs font-bold text-[var(--dex-text)]"
                            >
                              <TypeIcon type={entry?.type ?? '一般'} className="size-3" />
                              <button
                                type="button"
                                onClick={() =>
                                  dispatchOpenMoveDialog({
                                    name: entry?.nameZh ?? name,
                                    id: entry?.id,
                                    gen: draft.gen,
                                  })
                                }
                                className="cursor-pointer whitespace-nowrap"
                              >
                                {entry?.nameZh ?? name}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleMoveInSlot(slot.id, name)}
                                aria-label={`移除 ${name}`}
                                className="inline-flex size-4 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text)]/60"
                              >
                                <X className="size-3" />
                              </button>
                            </span>
                          </div>
                        )
                      })}
                      <button
                        type="button"
                        data-move-picker-trigger="true"
                        onClick={() => setOpenPickerSlotId(isPickerOpen ? null : slot.id)}
                        className={`inline-flex h-6.5 cursor-pointer items-center gap-0.5 rounded-full border border-dashed px-2 text-[11px] font-semibold whitespace-nowrap ${
                          isPickerOpen
                            ? 'border-sky-500 bg-sky-100 text-sky-900 dark:bg-sky-500/25 dark:text-sky-100'
                            : 'border-sky-400/65 text-sky-700 dark:border-sky-500/45 dark:text-sky-300'
                        }`}
                      >
                        <Plus className="size-3" />
                        <span>{isPickerOpen ? '编辑中' : '加备选'}</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleRemoveSlot(slot.id)}
                      aria-label={draft.slots.length <= 1 ? '清空招式 1' : `移除${slotLabel}`}
                      className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)]"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between border-t border-[var(--dex-border)]/45 pt-1.5">
                    <SlotSourceFilterButton
                      value={slot.methodFilter}
                      slotLabel={slotLabel}
                      onChange={(next) =>
                        onDraftChange((prev) => ({
                          ...prev,
                          slots: prev.slots.map((s) =>
                            s.id === slot.id ? { ...s, methodFilter: next } : s,
                          ),
                        }))
                      }
                    />
                    <span className="lg-num text-[10px] text-[var(--dex-text-muted)]">
                      {slot.moveNames.length > 1 ? `任选其一（${slot.moveNames.length}）` : '必备'}
                    </span>
                  </div>
                </div>
              )
            })}

            {draft.slots.length < MAX_COMBO_SLOTS && (
              <button
                type="button"
                data-move-picker-trigger="true"
                onClick={handleAddSlotAndPick}
                className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--dex-border)] text-xs font-semibold text-[var(--dex-text-muted)] whitespace-nowrap active:bg-sky-50/50 dark:active:bg-sky-500/10"
              >
                <Plus className="size-3.5" />
                <span>再加一个必备招式（最多 {MAX_COMBO_SLOTS} 格）</span>
              </button>
            )}
          </div>

          {/* 招式选择器 */}
          {activePickerSlot && (
            <MovePickerPopover
              open
              movesList={movesList}
              movesMap={movesMap}
              selectedNames={activePickerSlot.moveNames}
              slotLabel={`招式 ${activePickerIndex + 1}`}
              onToggleMove={(canonicalName) =>
                handleToggleMoveInSlot(activePickerSlot.id, canonicalName)
              }
              onAddPack={(canonicalNames, packLabel) =>
                handleAddPackToSlot(activePickerSlot.id, canonicalNames, packLabel)
              }
              onClose={() => setOpenPickerSlotId(null)}
            />
          )}

          {/* 已激活的附加限定单行横滑胶囊 */}
          {extraFilterCount > 0 && (
            <div className="android-no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto border-t border-[var(--dex-border)]/50 pt-2">
              {androidExtraChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={chip.onClear}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-accent-border)] bg-[var(--dex-accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--dex-accent-text)] whitespace-nowrap"
                >
                  <span>{chip.label}</span>
                  <X className="size-3 opacity-75" />
                </button>
              ))}
            </div>
          )}
        </section>

        {/* 四、单世代 0 结果但全世代有结果引导横幅 */}
        {comboResult.activeSlotCount > 0 &&
          comboResult.matches.length === 0 &&
          draft.gen !== 'all' &&
          (comboResult.allGenCountHint ?? 0) > 0 && (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-sky-300/80 bg-sky-50/90 px-3 py-2.5 text-xs text-sky-950 dark:border-sky-500/40 dark:bg-sky-950/45 dark:text-sky-100">
              <div className="flex min-w-0 items-center gap-1.5">
                <AlertCircle className="size-4 shrink-0 text-sky-600 dark:text-sky-400" />
                <span className="lg-num">
                  第 {draft.gen} 代无结果，全世代有 <strong>{comboResult.allGenCountHint} 只</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => onDraftChange((prev) => ({ ...prev, gen: 'all' }))}
                className="h-8 shrink-0 cursor-pointer rounded-full bg-sky-600 px-3 text-[11px] font-semibold text-white whitespace-nowrap"
              >
                切全世代
              </button>
            </div>
          )}

        {/* 五、图图犬写生万能备选卡 */}
        {draft.showSmeargle && comboResult.activeSlotCount > 0 && smeargleItem && (
          <section
            aria-label="图图犬写生万能备选"
            className="flex items-center justify-between gap-2.5 rounded-2xl border border-violet-300/80 bg-gradient-to-r from-violet-50/90 to-fuchsia-50/70 p-3 dark:border-violet-500/40 dark:from-violet-950/40 dark:to-fuchsia-950/30"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <MediaImage
                id={smeargleItem.id}
                variant="artwork"
                alt="图图犬立绘"
                className="size-12 shrink-0 rounded-xl border border-violet-300/60 bg-white/80 p-0.5 dark:border-violet-500/30 dark:bg-slate-900/60"
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-violet-200/80 px-2 py-0.5 text-[10px] font-bold text-violet-950 whitespace-nowrap dark:bg-violet-500/30 dark:text-violet-100">
                    <Palette className="size-3" />
                    写生万能
                  </span>
                  <span className="text-xs font-bold text-[var(--dex-text)]">
                    {smeargleItem.nameZh}
                  </span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--dex-text-muted)]">
                  通过「写生」可复制绝大多数常规招式组合。
                  {!smeargleMatchesAbility && `（不具备特性「${draft.ability}」）`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigateToDetail(smeargleItem.paddedId)}
              className="h-8 shrink-0 cursor-pointer rounded-full border border-violet-300 bg-white/85 px-3 text-[11px] font-semibold text-violet-900 whitespace-nowrap dark:border-violet-500/45 dark:bg-slate-900/60 dark:text-violet-100"
            >
              详情
            </button>
          </section>
        )}

        {/* 六、反查结果列表 */}
        <section aria-label="反查结果" className="flex flex-col gap-2">
          {comboResult.activeSlotCount === 0 ? (
            <div className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/75 px-4 py-6 text-center">
              <p className="text-xs font-bold text-[var(--dex-text)]">
                点上方槽位选择招式，或直接横滑套用场景预设
              </p>
              <p className="text-[11px] text-[var(--dex-text-muted)]">
                例如点「🎯 万能抓宠」即可查出同时会点到为止与催眠控场的宝可梦。
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] text-[var(--dex-text-muted)]">
                <span className="lg-num truncate">
                  命中 <strong className="text-[var(--dex-text)]">{comboResult.matches.length}</strong> 只 ·{' '}
                  {draft.gen === 'all' ? '全世代' : `G${draft.gen}`}
                </span>
                <button
                  type="button"
                  onClick={() => setFilterSheetOpen(true)}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--dex-text-muted)] whitespace-nowrap"
                >
                  <ArrowUpDown className="size-3" />
                  <span>{currentSortLabel}</span>
                </button>
              </div>

              {comboResult.matches.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 px-4 py-6 text-center">
                  <p className="text-xs font-bold text-[var(--dex-text)]">
                    当前条件下暂无完全匹配的宝可梦
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--dex-text-muted)]">
                    可切换至全世代、放宽习得途径，或查看下方差 1 招近邻候选。
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {shownMatches.map((match) => {
                      const normFormKey =
                        match.formKey && match.formKey !== 'default' ? match.formKey : 'default'
                      const inCompare = compareEntrySet.has(`${match.id}:${normFormKey}`)
                      const isCaught = caughtSet.has(match.id)
                      const glow = getTypeStyle(match.types[0] ?? '一般').softGlow
                      return (
                        <article
                          key={`${match.id}:${match.formKey}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => navigateToDetail(match.paddedId, match.formKey)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              navigateToDetail(match.paddedId, match.formKey)
                            }
                          }}
                          className="relative flex cursor-pointer flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-3 text-left transition active:scale-[0.99]"
                          style={{
                            backgroundImage: `radial-gradient(circle at 92% 10%, ${glow}, transparent 58%)`,
                          }}
                        >
                          <button
                            type="button"
                            onClick={(e) => handleCompareClick(e, match)}
                            aria-label={inCompare ? `将 ${match.nameZh} 移出对比` : `将 ${match.nameZh} 加入对比`}
                            className={`absolute top-2.5 right-2.5 z-10 inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10.5px] font-semibold whitespace-nowrap ${
                              inCompare
                                ? 'border-sky-500 bg-sky-500 text-white'
                                : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 text-[var(--dex-text-muted)]'
                            }`}
                          >
                            <GitCompareArrows className="size-3" />
                            <span>{inCompare ? '已对比' : '对比'}</span>
                          </button>

                          <div className="flex items-start gap-2.5 pr-16">
                            <MediaImage
                              id={match.mediaId}
                              fallbackId={match.id}
                              variant="artwork"
                              alt={`${match.nameZh}${match.formName ? ` ${match.formName}` : ''} 立绘`}
                              className="size-15 shrink-0 rounded-xl bg-black/[0.03] p-0.5 dark:bg-white/[0.05]"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="lg-num font-mono text-[11px] text-[var(--dex-text-muted)]">
                                  #{match.paddedId}
                                </span>
                                {isCaught && (
                                  <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-1.5 py-0 text-[10px] font-semibold text-emerald-800 whitespace-nowrap dark:bg-emerald-500/20 dark:text-emerald-200">
                                    <CircleCheck className="size-2.5" />
                                    已收服
                                  </span>
                                )}
                              </div>
                              <h3 className="truncate text-[15px] font-bold text-[var(--dex-text)]">
                                {match.nameZh}
                              </h3>
                              {match.formName && (
                                <p className="truncate text-[11px] text-[var(--dex-text-muted)]">
                                  {match.formName}
                                </p>
                              )}
                              <div className="mt-1 flex flex-wrap items-center gap-1">
                                {match.types.map((t) => (
                                  <TypeBadge key={t} type={t} size="sm" />
                                ))}
                              </div>
                            </div>
                          </div>

                          <div className="lg-num flex items-center justify-between gap-2 rounded-xl border border-[var(--dex-border)]/65 bg-[var(--dex-panel-subtle)]/70 px-2.5 py-1 text-[11px] text-[var(--dex-text-muted)]">
                            <div className="flex items-center gap-2 whitespace-nowrap">
                              <span>
                                总 <strong className="text-[var(--dex-text)]">{match.baseStats.total}</strong>
                              </span>
                              <span>
                                速 <strong className="text-[var(--dex-text)]">{match.baseStats.spe}</strong>
                              </span>
                              <span>
                                攻 <strong className="text-[var(--dex-text)]">{match.baseStats.atk}</strong>
                              </span>
                              <span>
                                特攻 <strong className="text-[var(--dex-text)]">{match.baseStats.spa}</strong>
                              </span>
                            </div>
                            {match.eggGroups.length > 0 && (
                              <span className="truncate text-[10px]">{match.eggGroups.join('/')}</span>
                            )}
                          </div>

                          <div className="flex flex-col gap-1">
                            {match.matchedSlots.map((ms) => {
                              const methodText = formatMethodSummary(ms.methodMask)
                              return (
                                <div
                                  key={`${ms.slotIndex}-${ms.moveId}`}
                                  className="flex flex-wrap items-center gap-1 rounded-lg bg-emerald-50/80 px-2 py-1 text-[11.5px] text-emerald-950 dark:bg-emerald-500/12 dark:text-emerald-100"
                                >
                                  <Check className="size-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      dispatchOpenMoveDialog({
                                        name: ms.moveName,
                                        id: ms.moveId,
                                        gen: draft.gen,
                                      })
                                    }}
                                    className="cursor-pointer font-bold"
                                  >
                                    {ms.moveName}
                                  </button>
                                  <span className="text-[10.5px] opacity-80">
                                    · {methodText}
                                    {ms.hint ? ` · ${ms.hint}` : ''}
                                  </span>
                                </div>
                              )
                            })}
                          </div>
                        </article>
                      )
                    })}
                  </div>

                  {remainingMatches > 0 && (
                    <button
                      type="button"
                      onClick={() => setVisibleCount((prev) => prev + RESULTS_BATCH)}
                      className="min-h-11 w-full cursor-pointer rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-4 py-2 text-xs font-semibold text-[var(--dex-text)] whitespace-nowrap"
                    >
                      <span className="lg-num">加载更多结果（剩余 {remainingMatches} 只）</span>
                    </button>
                  )}
                </>
              )}
            </>
          )}
        </section>

        {/* 七、差一招近邻兜底区 */}
        {comboResult.activeSlotCount >= 2 && comboResult.nearMatches.length > 0 && (
          <section
            aria-label="差一招近邻候选"
            className="rounded-2xl border border-dashed border-amber-400/70 bg-amber-50/45 p-3 dark:border-amber-500/40 dark:bg-amber-950/20"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-[var(--dex-text)]">
                最接近候选（仅缺 1 项）
              </h3>
              <span className="lg-num text-[11px] text-[var(--dex-text-muted)]">
                {comboResult.nearMatches.length} 只
              </span>
            </div>
            <div className="flex flex-col gap-2">
              {comboResult.nearMatches.map((near) => {
                const missingSlot = draft.slots[near.missingSlotIndex]
                const missingLabel = missingSlot
                  ? missingSlot.moveNames
                      .map((n) => resolveCanonicalMoveName(n, movesMap) ?? n)
                      .slice(0, 2)
                      .join(' / ') + (missingSlot.moveNames.length > 2 ? ' 等' : '')
                  : `招式 ${near.missingSlotIndex + 1}`

                return (
                  <div
                    key={`near-${near.id}:${near.formKey}`}
                    className="flex flex-col gap-2 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => navigateToDetail(near.paddedId, near.formKey)}
                        className="flex min-w-0 cursor-pointer items-center gap-2 text-left"
                      >
                        <MediaImage
                          id={near.mediaId}
                          fallbackId={near.id}
                          variant="artwork"
                          alt={`${near.nameZh} 立绘`}
                          className="size-10 shrink-0 rounded-lg bg-black/[0.03] p-0.5 dark:bg-white/[0.05]"
                        />
                        <div className="min-w-0">
                          <div className="lg-num font-mono text-[10px] text-[var(--dex-text-muted)]">
                            #{near.paddedId}
                          </div>
                          <div className="truncate text-xs font-bold text-[var(--dex-text)]">
                            {near.nameZh}
                            {near.formName ? `（${near.formName}）` : ''}
                          </div>
                        </div>
                      </button>
                      {missingSlot && (
                        <button
                          type="button"
                          onClick={() => handleRemoveSlot(missingSlot.id)}
                          className="h-7 shrink-0 cursor-pointer rounded-full border border-amber-400/80 bg-amber-100/80 px-2.5 text-[11px] font-semibold text-amber-950 whitespace-nowrap dark:border-amber-500/50 dark:bg-amber-500/20 dark:text-amber-100"
                        >
                          去掉这项
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {near.matchedSlots.map((ms) => (
                        <span
                          key={`${ms.slotIndex}-${ms.moveId}`}
                          className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200"
                        >
                          <Check className="size-2.5" />
                          {ms.moveName}
                        </span>
                      ))}
                      <span className="inline-flex items-center rounded-full border border-dashed border-neutral-400 bg-neutral-100/80 px-2 py-0.5 text-[10.5px] font-medium text-neutral-600 dark:border-slate-500 dark:bg-slate-800/70 dark:text-slate-300">
                        缺：{missingLabel}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* 附加限定与排序底部抽屉 */}
        <AndroidFilterSheet
          open={filterSheetOpen}
          onClose={() => setFilterSheetOpen(false)}
          title="反查限定与排序"
          subtitle="叠加特性、属性、蛋群、收服筛选与结果排序"
          activeCount={extraFilterCount}
          resultCount={comboResult.activeSlotCount > 0 ? comboResult.matches.length : undefined}
          resultUnit="只匹配"
          onReset={handleResetAndroidExtras}
        >
          <div className="flex flex-col gap-4">
            {/* 1. 结果排序 */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">结果排序</span>
              <div className="flex flex-wrap gap-1.5">
                {SORT_OPTIONS.map((opt) => {
                  const active = (draft.sortBy ?? 'ease') === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        onDraftChange((prev) => ({
                          ...prev,
                          sortBy: opt.value,
                        }))
                      }
                      className={`h-9 cursor-pointer rounded-full border px-3 text-xs font-semibold whitespace-nowrap transition ${
                        active
                          ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 2. 实用开关 */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">实用开关</span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={Boolean(draft.onlyCaught)}
                  onClick={() =>
                    onDraftChange((prev) => ({ ...prev, onlyCaught: !prev.onlyCaught }))
                  }
                  className={`h-9 cursor-pointer rounded-full border px-3.5 text-xs font-semibold whitespace-nowrap transition ${
                    draft.onlyCaught
                      ? 'border-emerald-500 bg-emerald-600 text-white'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                  }`}
                >
                  仅看已收服
                </button>
                <button
                  type="button"
                  aria-pressed={Boolean(draft.showSmeargle)}
                  onClick={() =>
                    onDraftChange((prev) => ({ ...prev, showSmeargle: !prev.showSmeargle }))
                  }
                  className={`h-9 cursor-pointer rounded-full border px-3.5 text-xs font-semibold whitespace-nowrap transition ${
                    draft.showSmeargle
                      ? 'border-violet-500 bg-violet-600 text-white'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                  }`}
                >
                  图图犬写生提示 (#0235)
                </button>
              </div>
            </div>

            {/* 3. 属性限定 */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">宝可梦属性</span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => onDraftChange((prev) => ({ ...prev, type: undefined }))}
                  className={`h-8 cursor-pointer rounded-full border px-3 text-xs font-semibold whitespace-nowrap ${
                    !draft.type
                      ? 'border-sky-500 bg-sky-500 text-white'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                  }`}
                >
                  全部属性
                </button>
                {ALL_TYPES.map((t) => {
                  const active = draft.type === t
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() =>
                        onDraftChange((prev) => ({ ...prev, type: active ? undefined : t }))
                      }
                      className={`h-8 cursor-pointer rounded-full border px-2.5 text-xs font-semibold whitespace-nowrap ${
                        active
                          ? 'border-sky-500 bg-sky-500 text-white'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                      }`}
                    >
                      {t}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 4. 蛋群限定 */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-[var(--dex-text)]">蛋群</span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => onDraftChange((prev) => ({ ...prev, eggGroup: undefined }))}
                  className={`h-8 cursor-pointer rounded-full border px-3 text-xs font-semibold whitespace-nowrap ${
                    !draft.eggGroup
                      ? 'border-sky-500 bg-sky-500 text-white'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                  }`}
                >
                  全部蛋群
                </button>
                {allEggGroups.map((eg) => {
                  const active = draft.eggGroup === eg
                  return (
                    <button
                      key={eg}
                      type="button"
                      onClick={() =>
                        onDraftChange((prev) => ({ ...prev, eggGroup: active ? undefined : eg }))
                      }
                      className={`h-8 cursor-pointer rounded-full border px-2.5 text-xs font-medium whitespace-nowrap ${
                        active
                          ? 'border-sky-500 bg-sky-500 text-white'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                      }`}
                    >
                      {eg}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 5. 特性筛选（内置搜索 + 快捷胶囊） */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[var(--dex-text)]">限定特性</span>
                {draft.ability && (
                  <button
                    type="button"
                    onClick={() => dispatchOpenAbilityDialog(draft.ability!)}
                    className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-sky-600 dark:text-sky-400"
                  >
                    <Sparkles className="size-3" />
                    <span>查看「{draft.ability}」百科</span>
                  </button>
                )}
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-[var(--dex-text-muted)]" />
                <input
                  type="search"
                  value={sheetAbilityQuery}
                  onChange={(e) => setSheetAbilityQuery(e.target.value)}
                  placeholder="搜特性名（如 湿气、胆量、威吓）"
                  aria-label="在抽屉中搜索特性"
                  className="h-9 w-full rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-8 pl-8 text-xs text-[var(--dex-text)] outline-none placeholder:text-neutral-500 dark:placeholder:text-slate-400"
                />
                {sheetAbilityQuery && (
                  <button
                    type="button"
                    onClick={() => setSheetAbilityQuery('')}
                    aria-label="清空特性搜索"
                    className="absolute top-1/2 right-2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-full text-[var(--dex-text-muted)]"
                  >
                    <X className="size-3" />
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => onDraftChange((prev) => ({ ...prev, ability: undefined }))}
                  className={`h-8 cursor-pointer rounded-full border px-2.5 text-xs font-medium whitespace-nowrap ${
                    !draft.ability
                      ? 'border-sky-500 bg-sky-500 text-white'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                  }`}
                >
                  不限特性
                </button>
                {draft.ability && !androidFilteredAbilities.includes(draft.ability) && (
                  <button
                    type="button"
                    onClick={() => onDraftChange((prev) => ({ ...prev, ability: undefined }))}
                    className="h-8 cursor-pointer rounded-full border border-sky-500 bg-sky-500 px-2.5 text-xs font-semibold text-white whitespace-nowrap"
                  >
                    {draft.ability} ×
                  </button>
                )}
                {androidFilteredAbilities.map((ab) => {
                  const active = draft.ability === ab
                  return (
                    <button
                      key={ab}
                      type="button"
                      onClick={() =>
                        onDraftChange((prev) => ({ ...prev, ability: active ? undefined : ab }))
                      }
                      className={`h-8 cursor-pointer rounded-full border px-2.5 text-xs font-medium whitespace-nowrap ${
                        active
                          ? 'border-sky-500 bg-sky-500 text-white'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                      }`}
                    >
                      {ab}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </AndroidFilterSheet>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {/* 一、孵蛋遗传亲本定位横幅（mode=egg） */}
      {eggMode && (
        <section
          aria-label="孵蛋遗传亲本定位"
          className="rounded-3xl border border-amber-300/80 bg-amber-50/75 p-4 backdrop-blur-md dark:border-amber-500/40 dark:bg-amber-950/35 sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <MediaImage
                id={eggMode.targetId}
                variant="artwork"
                alt={`#${eggMode.targetPaddedId} 立绘`}
                className="size-16 shrink-0 rounded-2xl border border-amber-300/70 bg-white/70 p-1 dark:border-amber-500/30 dark:bg-slate-900/60"
                eager
              />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-200/80 px-2.5 py-0.5 text-[11px] font-semibold text-amber-950 dark:bg-amber-500/25 dark:text-amber-100">
                    <Egg className="size-3.5" />
                    孵蛋遗传亲本定位
                  </span>
                  <span className="lg-num text-xs font-medium text-amber-900/80 dark:text-amber-200/80">
                    第 {eggMode.gen} 世代
                  </span>
                </div>
                <h2 className="mt-1 text-base font-bold text-[var(--dex-text)] sm:text-lg">
                  {eggResult?.query?.targetNameZh ?? indexMap.get(eggMode.targetId)?.nameZh ?? `#${eggMode.targetPaddedId}`}
                  <span className="mx-1.5 text-sm font-normal text-[var(--dex-text-muted)]">如何遗传</span>
                  <button
                    type="button"
                    onClick={() =>
                      dispatchOpenMoveDialog({
                        name: eggResult?.moveEntry?.nameZh ?? eggMode.move,
                        id: eggResult?.moveEntry?.id,
                        gen: eggMode.gen,
                      })
                    }
                    className="cursor-pointer rounded-full border border-amber-400/70 bg-white/80 px-2.5 py-0.5 text-sm font-bold text-amber-900 hover:bg-white dark:border-amber-500/50 dark:bg-slate-900/60 dark:text-amber-200"
                  >
                    {eggResult?.moveEntry?.nameZh ?? eggMode.move}
                  </button>
                </h2>
                {eggResult?.query && (
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--dex-text-muted)]">
                    <span>
                      蛋群：{eggResult.query.targetEggGroups.join(' / ') || '未知'}
                    </span>
                    <span className="opacity-50">·</span>
                    <span>
                      性别比：{eggResult.query.targetGenderRatio || '常规'}
                    </span>
                    {eggResult.query.isFemaleOnly && (
                      <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[11px] font-medium text-rose-800 dark:bg-rose-500/20 dark:text-rose-200">
                        仅雌性（可作母方直接继承父方蛋招式）
                      </span>
                    )}
                    {eggResult.query.isMaleOnly && (
                      <span className="rounded-md bg-sky-100 px-1.5 py-0.5 text-[11px] font-medium text-sky-800 dark:bg-sky-500/20 dark:text-sky-200">
                        仅雄性（传统生蛋需配百变怪，Gen9 推荐模仿香草）
                      </span>
                    )}
                    {eggResult.query.isGenderless && (
                      <span className="rounded-md bg-stone-200 px-1.5 py-0.5 text-[11px] font-medium text-stone-800 dark:bg-slate-700 dark:text-slate-200">
                        无性别（无法通过常规蛋群交叉遗传）
                      </span>
                    )}
                    {eggResult.query.isUndiscovered && (
                      <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[11px] font-medium text-rose-800 dark:bg-rose-500/20 dark:text-rose-200">
                        未发现蛋群（不可生蛋）
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {eggResult?.moveEntry && (
                <GlassButton
                  size="sm"
                  icon={<Layers />}
                  onClick={() => {
                    const firstGroup = eggResult.query?.targetEggGroups.find(
                      (g) => !g.includes('未发现') && !g.includes('百变怪'),
                    )
                    onSearchUniversalFather(eggResult.moveEntry!.nameZh, eggMode.gen, firstGroup)
                  }}
                >
                  用此蛋招式 + 同蛋群反查父本
                </GlassButton>
              )}
              <GlassButton size="sm" icon={<X />} onClick={onExitEggMode}>
                退出亲本模式
              </GlassButton>
            </div>
          </div>

          {/* Gen 9 模仿香草提示 */}
          {eggResult?.query?.picnicMirrorHerbEligible && (
            <div className="mt-3 flex items-start gap-2 rounded-2xl border border-emerald-300/80 bg-emerald-50/90 px-3.5 py-2.5 text-xs text-emerald-950 dark:border-emerald-500/40 dark:bg-emerald-950/45 dark:text-emerald-100">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <p className="leading-relaxed">
                <strong>第 9 世代野餐直传小贴士（无需跨蛋群遗传链）：</strong>给目标宝可梦携带
                <button
                  type="button"
                  onClick={() => openItem('模仿香草')}
                  className="mx-1 inline-flex cursor-pointer items-center rounded-md border border-emerald-400/75 bg-white/80 px-1.5 py-0.25 font-bold text-emerald-900 underline decoration-emerald-500/60 underline-offset-2 transition-colors hover:bg-emerald-100 dark:border-emerald-500/50 dark:bg-emerald-900/50 dark:text-emerald-100 dark:hover:bg-emerald-800/60"
                >
                  模仿香草
                </button>
                并留空至少 1 个招式栏，与任意会「{eggResult.moveEntry?.nameZh ?? eggMode.move}」的宝可梦一同野餐，无需同蛋群、不限性别即可立刻学会该蛋招式！
              </p>
            </div>
          )}

          {/* 加载态 / 错误态 / 亲代列表 */}
          {eggParentsLoading ? (
            <div className="mt-3 rounded-2xl border border-amber-300/50 bg-white/55 px-4 py-6 text-center text-xs text-[var(--dex-text-muted)] dark:bg-slate-900/40">
              正在加载蛋招式亲代索引…
            </div>
          ) : eggParentsError ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-300/70 bg-rose-50/80 px-4 py-3 text-xs text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-200">
              <span>{eggParentsError}</span>
              <GlassButton size="sm" onClick={onRetryEggParents}>重试</GlassButton>
            </div>
          ) : !eggResult?.moveEntry ? (
            <div className="mt-3 rounded-2xl border border-amber-300/50 bg-white/55 px-4 py-4 text-xs text-[var(--dex-text-muted)] dark:bg-slate-900/40">
              未能在招式百科中解析「{eggMode.move}」，请检查招式名是否正确。
            </div>
          ) : !eggResult.query || eggResult.query.parents.length === 0 ? (
            <div className="mt-3 rounded-2xl border border-amber-300/50 bg-white/55 px-4 py-4 text-xs text-[var(--dex-text-muted)] dark:bg-slate-900/40">
              当前第 {eggMode.gen} 世代暂未收录直系亲代记录，可点击上方「用此蛋招式 + 同蛋群反查父本」或切换至全世代查看。
            </div>
          ) : (
            <div className="mt-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950/85 dark:text-amber-100/85">
                <span className="lg-num font-semibold">
                  共找到 {eggResult.query.parents.length} 位 1 步直系候选亲本
                </span>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {eggResult.query.chain && (
                    <span className="rounded-md bg-violet-100 px-1.5 py-0.5 text-violet-800 dark:bg-violet-500/25 dark:text-violet-200">
                      需连锁遗传
                    </span>
                  )}
                  {eggResult.query.preGen && (
                    <span className="rounded-md bg-sky-100 px-1.5 py-0.5 text-sky-800 dark:bg-sky-500/25 dark:text-sky-200">
                      含跨世代来源
                    </span>
                  )}
                  {eggResult.query.wild && (
                    <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-emerald-800 dark:bg-emerald-500/25 dark:text-emerald-200">
                      存在野生携带个体
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {(showAllEggParents
                  ? eggResult.query.parents
                  : eggResult.query.parents.slice(0, 24)
                ).map((p) => (
                  <button
                    key={p.pid}
                    type="button"
                    onClick={() => navigateToDetail(p.paddedId)}
                    className="flex cursor-pointer items-center gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-2.5 text-left transition-all hover:-translate-y-0.5 hover:border-amber-400/70 hover:shadow-sm"
                  >
                    <MediaImage
                      id={p.pid}
                      variant="artwork"
                      alt={`${p.nameZh} 立绘`}
                      className="size-12 shrink-0 rounded-xl bg-black/[0.03] p-0.5 dark:bg-white/[0.05]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="lg-num font-mono text-[10px] text-[var(--dex-text-muted)]">
                          #{p.paddedId}
                        </span>
                        <span className="truncate text-xs font-bold text-[var(--dex-text)]">
                          {p.nameZh}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                            p.source === 'official'
                              ? 'bg-amber-100 text-amber-900 dark:bg-amber-500/25 dark:text-amber-200'
                              : 'bg-sky-100 text-sky-900 dark:bg-sky-500/25 dark:text-sky-200'
                          }`}
                        >
                          {p.source === 'official' ? '官方亲代' : '同蛋群候选'}
                        </span>
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                            p.canBeMale
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200'
                              : 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200'
                          }`}
                        >
                          {p.canBeMale ? '可为雄性' : '无法为雄性'}
                        </span>
                      </div>
                      <div className="mt-1 truncate text-[11px] text-[var(--dex-text-muted)]">
                        {formatMethodSummary(p.methodMask) || '参考遗传'}
                        {p.hint ? ` · ${p.hint}` : ''}
                      </div>
                    </div>
                  </button>
                ))}
              </div>

              {eggResult.query.parents.length > 24 && (
                <div className="mt-2.5 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setShowAllEggParents((v) => !v)}
                    className="cursor-pointer rounded-full border border-amber-400/60 bg-white/75 px-4 py-1 text-xs font-medium text-amber-900 hover:bg-white dark:bg-slate-900/50 dark:text-amber-200"
                  >
                    {showAllEggParents
                      ? '收起部分亲本'
                      : `展开全部 ${eggResult.query.parents.length} 位亲本`}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 跨蛋群多步遗传链（2–3 步，适用第 8 世代及以前；第 9 世代亦支持展开查阅历史链路） */}
          {!eggParentsLoading && !eggParentsError && eggChainResult && (
            <div className="mt-3.5 rounded-2xl border border-violet-300/70 bg-violet-50/60 p-3.5 dark:border-violet-500/35 dark:bg-violet-950/25">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-violet-950 dark:text-violet-100">
                    <GitBranch className="size-4 text-violet-600 dark:text-violet-300" />
                    跨蛋群多步遗传链（2–3 步，适用第 8 世代及以前）
                  </span>
                  {eggChainResult.paths.length > 0 && eggChainResult.minStepsFound && (
                    <span className="lg-num rounded-full bg-violet-200/80 px-2 py-0.5 text-[11px] font-bold text-violet-950 dark:bg-violet-500/25 dark:text-violet-100">
                      最短 {eggChainResult.minStepsFound} 步 · 共 {eggChainResult.paths.length} 条精选路径
                    </span>
                  )}
                  {eggMode.gen >= 9 && (
                    <span className="rounded-full border border-emerald-300/80 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/60 dark:text-emerald-200">
                      Gen 9 推荐上方模仿香草直传
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setChainExpandedOverride(!isEggChainExpanded)}
                  aria-expanded={isEggChainExpanded}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-violet-300/80 bg-white/85 px-3 py-1 text-xs font-semibold text-violet-900 transition-colors hover:bg-white dark:border-violet-500/45 dark:bg-slate-900/60 dark:text-violet-200 dark:hover:bg-slate-900"
                >
                  <span>{isEggChainExpanded ? '收起遗传链' : '展开遗传链'}</span>
                  <ChevronDown
                    className={`size-3.5 transition-transform ${isEggChainExpanded ? 'rotate-180' : ''}`}
                  />
                </button>
              </div>

              {!isEggChainExpanded ? (
                <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--dex-text-muted)]">
                  {eggChainResult.paths.length > 0
                    ? eggMode.gen >= 9
                      ? `已推算出 ${eggChainResult.paths.length} 条第 ${eggMode.gen} 世代跨蛋群桥接路线（最短 ${eggChainResult.minStepsFound} 步）；第 9 世代可直接野餐带模仿香草跳过，如需参考传统链可点击右侧展开。`
                      : `已推算出 ${eggChainResult.paths.length} 条经由双蛋群亲本桥接的 ${eggChainResult.minStepsFound} 步跨蛋群遗传路径，点击右侧即可展开查看完整链路。`
                    : eggChainResult.blockedReason ||
                      `第 ${eggMode.gen} 世代暂未检索到额外的 2–3 步跨蛋群遗传链。`}
                </p>
              ) : (
                <div className="mt-3 flex flex-col gap-2.5">
                  {!eggChainResult.canBreedEggMove ? (
                    <div className="rounded-xl border border-violet-200/80 bg-white/75 px-3.5 py-2.5 text-xs text-[var(--dex-text-muted)] dark:border-violet-500/30 dark:bg-slate-900/50">
                      {eggChainResult.blockedReason ?? '该宝可梦当前世代不满足跨蛋群生蛋遗传条件。'}
                    </div>
                  ) : eggChainResult.paths.length === 0 ? (
                    <div className="rounded-xl border border-violet-200/80 bg-white/75 px-3.5 py-2.5 text-xs text-[var(--dex-text-muted)] dark:border-violet-500/30 dark:bg-slate-900/50">
                      第 {eggMode.gen} 世代暂未找到 2–3 步跨蛋群桥接路径
                      {eggChainResult.directParentCount > 0
                        ? `（已有 ${eggChainResult.directParentCount} 位 1 步直系亲本，直接采用上方亲本即可）`
                        : '（可能需经由前世代传回、野生特殊个体或图图犬写生）'}
                      。
                    </div>
                  ) : (
                    <>
                      <p className="text-[11px] leading-relaxed text-violet-950/80 dark:text-violet-100/80">
                        按路径从左到右依次配对：先用<strong>起始直学公方</strong>与<strong>跨群桥梁（雌性）</strong>生出学会该招的<strong>桥梁雄性</strong>，再向下一步目标子代（雌性）传递。点击任意宝可梦可直达详情页。
                      </p>
                      <div className="flex flex-col gap-2">
                        {(showAllEggChains
                          ? eggChainResult.paths
                          : eggChainResult.paths.slice(0, 6)
                        ).map((path, idx) => (
                          <EggChainPathCard
                            key={`${path.nodes.map((n) => n.pid).join('-')}`}
                            path={path}
                            index={idx}
                            onSelectPokemon={(paddedId) => navigateToDetail(paddedId)}
                          />
                        ))}
                      </div>
                      {eggChainResult.paths.length > 6 && (
                        <div className="flex justify-center pt-1">
                          <button
                            type="button"
                            onClick={() => setShowAllEggChains((v) => !v)}
                            className="cursor-pointer rounded-full border border-violet-400/60 bg-white/80 px-4 py-1 text-xs font-medium text-violet-900 hover:bg-white dark:border-violet-500/45 dark:bg-slate-900/55 dark:text-violet-200"
                          >
                            {showAllEggChains
                              ? '收起部分遗传链'
                              : `展开全部 ${eggChainResult.paths.length} 条跨蛋群遗传链`}
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* 二、世代口径条 + 高频场景预设 */}
      <section
        aria-label="世代口径与快捷预设"
        className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4 backdrop-blur-md"
      >
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-xs font-semibold text-[var(--dex-text-muted)]">
              习得口径
            </span>
            <div className="dex-scroll flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
              {[...GENERATIONS].reverse().map((g) => {
                const active = draft.gen === g.gen
                return (
                  <button
                    key={g.gen}
                    type="button"
                    onClick={() => onDraftChange((prev) => ({ ...prev, gen: g.gen }))}
                    className={`shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                      active
                        ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:border-red-300 hover:text-[var(--dex-text)]'
                    }`}
                  >
                    {g.shortLabel}
                  </button>
                )
              })}
              <button
                type="button"
                onClick={() => onDraftChange((prev) => ({ ...prev, gen: 'all' }))}
                className={`shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  draft.gen === 'all'
                    ? 'border-sky-500 bg-sky-600 text-white shadow-xs dark:border-sky-400 dark:bg-sky-500'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:border-sky-300 hover:text-[var(--dex-text)]'
                }`}
              >
                全世代
              </button>
            </div>
          </div>

          <span className="text-[11px] text-[var(--dex-text-muted)]">
            {draft.gen === 'all'
              ? '当前口径：跨世代历史并集（需前代传回）'
              : `当前口径：严格第 ${draft.gen} 世代内可习得`}
          </span>
        </div>

        {/* 高频场景预设胶囊条 */}
        <div className="flex flex-col gap-1.5 border-t border-[var(--dex-border)]/60 pt-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 shrink-0 text-xs font-semibold text-[var(--dex-text-muted)]">
              场景预设
            </span>
            {MOVE_SCENE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                title={preset.description}
                onClick={() => handleApplyPreset(preset)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--dex-text)] whitespace-nowrap transition-all hover:border-sky-400/70 hover:bg-sky-50 hover:text-sky-900 dark:hover:bg-sky-500/15 dark:hover:text-sky-100"
              >
                <span aria-hidden>{preset.emoji}</span>
                <span>{preset.label}</span>
              </button>
            ))}
          </div>
          {activePresetHint && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-sky-800 dark:text-sky-200">
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-100/90 px-2.5 py-0.5 font-medium dark:bg-sky-500/20">
                提示：{activePresetHint}
              </span>
              {activePresetHint.includes('胆量') && draft.ability !== '胆量' && (
                <button
                  type="button"
                  onClick={() => onDraftChange((prev) => ({ ...prev, ability: '胆量' }))}
                  className="cursor-pointer rounded-full border border-sky-400/70 px-2.5 py-0.5 font-semibold hover:bg-sky-100 dark:hover:bg-sky-500/25"
                >
                  一键叠加「胆量」特性
                </button>
              )}
              <button
                type="button"
                onClick={() => setActivePresetHint(null)}
                aria-label="关闭预设提示"
                className="cursor-pointer text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
              >
                <X className="size-3.5" />
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 三、紧凑并排配招格区（像游戏里的技能格一样直觉） */}
      <section
        aria-label="选择必备招式组合"
        className="relative z-20 flex flex-col gap-3.5 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4 backdrop-blur-md sm:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[var(--dex-text)] sm:text-base">
              想找会哪些招式的宝可梦？
            </h2>
            <p className="mt-0.5 text-xs text-[var(--dex-text-muted)]">
              每一格都是<strong>必须会</strong>的招式；同一格加多个代表<strong>满足任一即可</strong>，点招式名可看百科。
            </p>
          </div>
          <GlassButton
            size="sm"
            icon={<RotateCcw />}
            disabled={!hasAnyFilter && draft.slots.length <= 2}
            onClick={() => {
              onDraftChange(() => ({
                ...createDefaultDraft(),
                gen: draft.gen,
              }))
              setOpenPickerSlotId(null)
              setActivePresetHint(null)
            }}
          >
            重置条件
          </GlassButton>
        </div>

        {/* 紧凑响应式配招格网格 + 末尾虚线幽灵卡 */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {draft.slots.map((slot, idx) => {
            const isPickerOpen = openPickerSlotId === slot.id
            const isEmpty = slot.moveNames.length === 0
            const isChoiceGroup = slot.moveNames.length >= 2
            const slotLabel = `招式 ${idx + 1}`
            const exampleHint = EMPTY_SLOT_EXAMPLES[idx] ?? '如：守住 / 替身'

            return (
              <div
                key={slot.id}
                className={`flex min-h-[146px] flex-col rounded-2xl border p-3.5 transition-all ${
                  isPickerOpen
                    ? 'border-sky-400/90 bg-sky-50/45 ring-2 ring-sky-400/25 dark:border-sky-400/70 dark:bg-sky-500/10'
                    : isEmpty
                      ? 'border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 hover:border-sky-300/80'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75'
                }`}
              >
                {/* 卡片头：清晰人话标题 + 状态小标 + 轻巧 × 按钮 */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="lg-num text-xs font-bold text-[var(--dex-text)]">
                      {slotLabel}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        isChoiceGroup
                          ? 'bg-sky-100 text-sky-800 dark:bg-sky-500/22 dark:text-sky-200'
                          : 'bg-black/[0.06] text-[var(--dex-text-muted)] dark:bg-white/[0.09]'
                      }`}
                    >
                      {isChoiceGroup ? '任选其一' : '必备'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveSlot(slot.id)}
                    disabled={draft.slots.length <= 1 && isEmpty && slot.methodFilter === 'all'}
                    title={draft.slots.length <= 1 ? '清空这一格' : `移除${slotLabel}`}
                    aria-label={draft.slots.length <= 1 ? '清空招式 1' : `移除${slotLabel}`}
                    className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-[var(--dex-text-muted)] dark:hover:bg-rose-500/15 dark:hover:text-rose-300"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>

                {/* 卡片主体：空态大按钮 / 已选属性微光招式胶囊 */}
                {isEmpty ? (
                  <div className="flex flex-1 flex-col items-center justify-center py-3">
                    <button
                      type="button"
                      data-move-picker-trigger="true"
                      onClick={() => setOpenPickerSlotId(isPickerOpen ? null : slot.id)}
                      className={`inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold transition-all ${
                        isPickerOpen
                          ? 'border-sky-500 bg-sky-500 text-white shadow-xs'
                          : 'border-sky-300/80 bg-white/85 text-sky-700 hover:border-sky-400 hover:bg-sky-50 dark:border-sky-500/45 dark:bg-white/[0.06] dark:text-sky-200 dark:hover:bg-sky-500/18'
                      }`}
                    >
                      <Plus className="size-4" />
                      <span>{isPickerOpen ? '正在选择招式…' : `选择第 ${idx + 1} 个必备招式`}</span>
                    </button>
                    <span className="mt-1.5 text-[11px] text-[var(--dex-text-muted)]/85">
                      {exampleHint}
                    </span>
                  </div>
                ) : (
                  <div className="mt-2.5 flex flex-1 flex-wrap content-start items-center gap-1.5">
                    {slot.moveNames.map((name, mIdx) => {
                      const entry =
                        movesMap.get(name) ?? movesMap.get(normalizeZhKey(name)) ?? null
                      const typeStyle = entry ? getTypeStyle(entry.type) : getTypeStyle('一般')
                      return (
                        <div key={`${slot.id}-${name}`} className="inline-flex items-center gap-1">
                          {mIdx > 0 && (
                            <span className="text-[11px] font-medium text-[var(--dex-text-muted)]/80">
                              或
                            </span>
                          )}
                          <span
                            style={{
                              backgroundColor: typeStyle.softGlow,
                              borderColor: `${typeStyle.hex}55`,
                            }}
                            className="inline-flex items-center gap-1 rounded-full border py-1 pr-1.5 pl-2 text-xs font-bold text-[var(--dex-text)] transition-transform hover:-translate-y-px"
                          >
                            <TypeIcon type={entry?.type ?? '一般'} className="size-3.5" />
                            <button
                              type="button"
                              onClick={() =>
                                dispatchOpenMoveDialog({
                                  name: entry?.nameZh ?? name,
                                  id: entry?.id,
                                  gen: draft.gen,
                                })
                              }
                              className="cursor-pointer hover:underline"
                              title="查看招式百科"
                            >
                              {entry?.nameZh ?? name}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleMoveInSlot(slot.id, name)}
                              aria-label={`移除 ${name}`}
                              className="ml-0.5 inline-flex size-4 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text)]/55 hover:bg-black/10 hover:text-[var(--dex-text)] dark:hover:bg-white/20"
                            >
                              <X className="size-3" />
                            </button>
                          </span>
                        </div>
                      )
                    })}

                    <button
                      type="button"
                      data-move-picker-trigger="true"
                      onClick={() => setOpenPickerSlotId(isPickerOpen ? null : slot.id)}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-full border border-dashed px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        isPickerOpen
                          ? 'border-sky-500 bg-sky-100 text-sky-900 dark:border-sky-400 dark:bg-sky-500/25 dark:text-sky-100'
                          : 'border-sky-400/65 text-sky-700 hover:bg-sky-50 dark:border-sky-500/45 dark:text-sky-300 dark:hover:bg-sky-500/15'
                      }`}
                    >
                      <Plus className="size-3" />
                      <span>{isPickerOpen ? '编辑中' : '加备选（任选其一）'}</span>
                    </button>
                  </div>
                )}

                {/* 卡片底栏：降噪后的习得途径切换 */}
                <div className="mt-2.5 flex items-center justify-between border-t border-[var(--dex-border)]/50 pt-2">
                  <SlotSourceFilterButton
                    value={slot.methodFilter}
                    slotLabel={slotLabel}
                    onChange={(next) =>
                      onDraftChange((prev) => ({
                        ...prev,
                        slots: prev.slots.map((s) =>
                          s.id === slot.id ? { ...s, methodFilter: next } : s,
                        ),
                      }))
                    }
                  />
                  {!isEmpty && (
                    <span className="lg-num text-[10px] text-[var(--dex-text-muted)]/75">
                      {slot.moveNames.length} 个招式
                    </span>
                  )}
                </div>
              </div>
            )
          })}

          {/* 末尾虚线幽灵卡：一键再加一个必备招式并立即打开选择器 */}
          {draft.slots.length < MAX_COMBO_SLOTS && (
            <button
              type="button"
              data-move-picker-trigger="true"
              onClick={handleAddSlotAndPick}
              className="flex min-h-[146px] cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-[var(--dex-border)] bg-transparent p-4 text-center transition-all hover:border-sky-400/80 hover:bg-sky-50/45 dark:hover:bg-sky-500/10"
            >
              <span className="inline-flex size-8 items-center justify-center rounded-full bg-black/[0.05] text-[var(--dex-text-muted)] dark:bg-white/[0.08]">
                <Plus className="size-4" />
              </span>
              <span className="mt-0.5 text-xs font-bold text-[var(--dex-text)]">
                再加一个必备招式
              </span>
              <span className="text-[11px] text-[var(--dex-text-muted)]">
                需与前面招式同时会（最多 {MAX_COMBO_SLOTS} 格）
              </span>
            </button>
          )}
        </div>

        {/* 全宽招式选择器：固定展开在网格正下方，彻底避免窄卡挤压变形 */}
        {activePickerSlot && (
          <MovePickerPopover
            open
            movesList={movesList}
            movesMap={movesMap}
            selectedNames={activePickerSlot.moveNames}
            slotLabel={`招式 ${activePickerIndex + 1}`}
            onToggleMove={(canonicalName) =>
              handleToggleMoveInSlot(activePickerSlot.id, canonicalName)
            }
            onAddPack={(canonicalNames, packLabel) =>
              handleAddPackToSlot(activePickerSlot.id, canonicalNames, packLabel)
            }
            onClose={() => setOpenPickerSlotId(null)}
          />
        )}

        {/* 实时大白话条件预览条 */}
        {hasAnyFilter && (
          <div
            aria-live="polite"
            className="flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-2xl border border-sky-200/80 bg-sky-50/65 px-3.5 py-2 text-xs text-sky-950 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-100"
          >
            <span className="font-bold text-sky-800 dark:text-sky-300">查找条件：</span>
            <span>{summaryParts.genText}</span>
            {summaryParts.moveClauses.length > 0 && (
              <>
                <span className="opacity-45">·</span>
                <span>
                  {summaryParts.moveClauses.length >= 2 ? '同时会' : '会'}
                  <strong className="ml-0.5 font-semibold">
                    {summaryParts.moveClauses.join(' + ')}
                  </strong>
                </span>
              </>
            )}
            {summaryParts.extras.map((ex) => (
              <span key={ex} className="inline-flex items-center gap-1.5">
                <span className="opacity-45">·</span>
                <span className="font-medium">{ex}</span>
              </span>
            ))}
          </div>
        )}

        {/* 附加限定区：统一轻盈胶囊外观 + 安全开关 */}
        <div className="flex flex-col gap-3 border-t border-[var(--dex-border)]/65 pt-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-0.5 text-xs font-semibold text-[var(--dex-text-muted)]">
              附加限定
            </span>
            <AbilityPickerField
              abilities={allAbilities}
              value={draft.ability}
              onChange={(next) => onDraftChange((prev) => ({ ...prev, ability: next }))}
            />
            <FilterPillDropdown
              prefix="属性"
              options={typeOptions}
              value={draft.type ?? 'all'}
              onChange={(val) =>
                onDraftChange((prev) => ({
                  ...prev,
                  type: val && val !== 'all' ? val : undefined,
                }))
              }
            />
            <FilterPillDropdown
              prefix="蛋群"
              options={eggGroupOptions}
              value={draft.eggGroup ?? 'all'}
              onChange={(val) =>
                onDraftChange((prev) => ({
                  ...prev,
                  eggGroup: val && val !== 'all' ? val : undefined,
                }))
              }
            />
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <Switch
              label="仅看已收服"
              checked={Boolean(draft.onlyCaught)}
              onChange={(checked) => onDraftChange((prev) => ({ ...prev, onlyCaught: checked }))}
            />
            <div className="inline-flex items-center gap-1.5" title="开启后置顶显示可通过「写生」复制绝大多数招式的万能备选 #0235 图图犬">
              <Switch
                label="图图犬写生提示"
                checked={Boolean(draft.showSmeargle)}
                onChange={(checked) => onDraftChange((prev) => ({ ...prev, showSmeargle: checked }))}
              />
              <span className="text-[11px] text-[var(--dex-text-muted)]">(#0235)</span>
            </div>
          </div>
        </div>
      </section>

      {/* 四、单世代 0 结果但全世代有结果引导横幅 */}
      {comboResult.activeSlotCount > 0 &&
        comboResult.matches.length === 0 &&
        draft.gen !== 'all' &&
        (comboResult.allGenCountHint ?? 0) > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-300/80 bg-sky-50/90 px-4 py-3 text-sm text-sky-950 dark:border-sky-500/40 dark:bg-sky-950/45 dark:text-sky-100">
            <div className="flex items-center gap-2">
              <AlertCircle className="size-4 shrink-0 text-sky-600 dark:text-sky-400" />
              <span className="lg-num">
                当前第 {draft.gen} 世代暂无同时满足条件的宝可梦，<strong>全世代历史共有 {comboResult.allGenCountHint} 只</strong>满足该组合。
              </span>
            </div>
            <GlassButton
              size="sm"
              onClick={() => onDraftChange((prev) => ({ ...prev, gen: 'all' }))}
            >
              一键切至全世代
            </GlassButton>
          </div>
        )}

      {/* 五、图图犬写生万能备选卡 */}
      {draft.showSmeargle && comboResult.activeSlotCount > 0 && smeargleItem && (
        <section
          aria-label="图图犬写生万能备选"
          className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-violet-300/80 bg-gradient-to-r from-violet-50/90 to-fuchsia-50/70 p-4 backdrop-blur-md dark:border-violet-500/40 dark:from-violet-950/40 dark:to-fuchsia-950/30"
        >
          <div className="flex items-center gap-3">
            <MediaImage
              id={smeargleItem.id}
              variant="artwork"
              alt="图图犬立绘"
              className="size-16 shrink-0 rounded-2xl border border-violet-300/60 bg-white/80 p-1 dark:border-violet-500/30 dark:bg-slate-900/60"
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-violet-200/80 px-2.5 py-0.5 text-[11px] font-bold text-violet-950 dark:bg-violet-500/30 dark:text-violet-100">
                  <Palette className="size-3.5" />
                  写生万能备选
                </span>
                <span className="lg-num font-mono text-xs text-[var(--dex-text-muted)]">
                  #{smeargleItem.paddedId}
                </span>
                <span className="font-bold text-[var(--dex-text)]">{smeargleItem.nameZh}</span>
                {smeargleItem.types.map((t) => (
                  <TypeBadge key={t} type={t} size="sm" />
                ))}
              </div>
              <p className="mt-1 text-xs text-[var(--dex-text-muted)]">
                通过专属招式「写生」几乎可以永久复制绝大多数常规招式组合，是抓宠与蛋遗传链中极方便的通用父本。
                {!smeargleMatchesAbility && (
                  <span className="ml-1 font-medium text-amber-700 dark:text-amber-300">
                    （注意：当前特性筛选为「{draft.ability}」，图图犬本身不具备该特性）
                  </span>
                )}
              </p>
            </div>
          </div>
          <GlassButton size="sm" onClick={() => navigateToDetail(smeargleItem.paddedId)}>
            查看图图犬详情
          </GlassButton>
        </section>
      )}

      {/* 六、反查结果网格 */}
      <section aria-label="反查结果" className="flex flex-col gap-3">
        {comboResult.activeSlotCount === 0 ? (
          <div className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-3xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/70 p-8 text-center">
            <p className="text-sm font-bold text-[var(--dex-text)]">
              点上方空白格选择至少 1 个招式，或直接套用上面的场景预设
            </p>
            <p className="max-w-md text-xs text-[var(--dex-text-muted)]">
              比如点击「🎯 万能抓宠工具人」，立刻查出第 9 世代中同时会「点到为止」与睡眠 / 麻痹控场的宝可梦。
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="lg-num font-bold text-[var(--dex-text)]">
                  命中 {comboResult.matches.length} 只宝可梦 / 形态
                </span>
                <span className="text-xs text-[var(--dex-text-muted)]">
                  {draft.gen === 'all' ? '全世代历史并集' : `第 ${draft.gen} 世代`}
                  {shownMatches.length < comboResult.matches.length
                    ? ` · 当前显示前 ${shownMatches.length} 项`
                    : ''}
                </span>
                {draft.ability && (
                  <button
                    type="button"
                    onClick={() => dispatchOpenAbilityDialog(draft.ability!)}
                    className="cursor-pointer rounded-full border border-sky-300/80 bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-800 hover:bg-sky-100 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200"
                  >
                    特性：{draft.ability}（看百科）
                  </button>
                )}
              </div>

              <FilterPillDropdown
                prefix="排序"
                size="sm"
                align="right"
                leadingIcon={<ArrowUpDown className="size-3.5" />}
                options={SORT_OPTIONS}
                value={draft.sortBy ?? 'ease'}
                defaultLabel="按习得省事度"
                onChange={(val) =>
                  onDraftChange((prev) => ({
                    ...prev,
                    sortBy: (val as MoveWorkshopSortBy) || 'ease',
                  }))
                }
              />
            </div>

            {comboResult.matches.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/75 p-8 text-center">
                <p className="text-sm font-bold text-[var(--dex-text)]">
                  当前条件下暂无完全匹配的宝可梦
                </p>
                <p className="mt-1 text-xs text-[var(--dex-text-muted)]">
                  可尝试切换至全世代、放宽习得方式（允许蛋招式）、或参考下方差 1 项条件的近邻候选。
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {shownMatches.map((match) => {
                    const normFormKey =
                      match.formKey && match.formKey !== 'default' ? match.formKey : 'default'
                    const inCompare = compareEntrySet.has(`${match.id}:${normFormKey}`)
                    const isCaught = caughtSet.has(match.id)
                    const glow = getTypeStyle(match.types[0] ?? '一般').softGlow
                    return (
                      <article
                        key={`${match.id}:${match.formKey}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => navigateToDetail(match.paddedId, match.formKey)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            navigateToDetail(match.paddedId, match.formKey)
                          }
                        }}
                        className="group relative flex cursor-pointer flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/92 p-4 text-left transition-all hover:-translate-y-0.5 hover:border-sky-400/70 hover:shadow-[0_14px_30px_rgba(15,23,42,0.09)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
                        style={{
                          backgroundImage: `radial-gradient(circle at 90% 10%, ${glow}, transparent 58%)`,
                        }}
                      >
                        {/* 右上角对比按钮 */}
                        <button
                          type="button"
                          onClick={(e) => handleCompareClick(e, match)}
                          aria-label={inCompare ? `将 ${match.nameZh} 移出对比` : `将 ${match.nameZh} 加入对比`}
                          className={`absolute top-3.5 right-3.5 z-10 inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                            inCompare
                              ? 'border-sky-500 bg-sky-500 text-white'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 text-[var(--dex-text-muted)] hover:border-sky-400 hover:text-sky-700 dark:hover:text-sky-300'
                          }`}
                        >
                          <GitCompareArrows className="size-3" />
                          <span>{inCompare ? '已对比' : '对比'}</span>
                        </button>

                        {/* 头部立绘与名称 */}
                        <div className="flex items-start gap-3 pr-16">
                          <MediaImage
                            id={match.mediaId}
                            fallbackId={match.id}
                            variant="artwork"
                            alt={`${match.nameZh}${match.formName ? ` ${match.formName}` : ''} 立绘`}
                            className="size-20 shrink-0 rounded-2xl bg-black/[0.03] p-1 dark:bg-white/[0.05]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="lg-num font-mono text-xs text-[var(--dex-text-muted)]">
                                #{match.paddedId}
                              </span>
                              {isCaught && (
                                <span
                                  title="已收服"
                                  className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200"
                                >
                                  <CircleCheck className="size-3" />
                                  已收服
                                </span>
                              )}
                            </div>
                            <h3 className="mt-0.5 truncate text-base font-bold text-[var(--dex-text)] group-hover:text-sky-600 dark:group-hover:text-sky-400">
                              {match.nameZh}
                            </h3>
                            {match.formName && (
                              <p className="truncate text-[11px] font-medium text-[var(--dex-text-muted)]">
                                {match.formName}
                              </p>
                            )}
                            <div className="mt-1.5 flex flex-wrap items-center gap-1">
                              {match.types.map((t) => (
                                <TypeBadge key={t} type={t} size="sm" />
                              ))}
                            </div>
                          </div>
                        </div>

                        {/* 关键种族值与蛋群 */}
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--dex-border)]/70 bg-[var(--dex-panel-subtle)]/70 px-3 py-1.5 text-[11px]">
                          <div className="lg-num flex items-center gap-2.5 text-[var(--dex-text-muted)]">
                            <span>
                              总 <strong className="text-[var(--dex-text)]">{match.baseStats.total}</strong>
                            </span>
                            <span>
                              速 <strong className="text-[var(--dex-text)]">{match.baseStats.spe}</strong>
                            </span>
                            <span>
                              物攻 <strong className="text-[var(--dex-text)]">{match.baseStats.atk}</strong>
                            </span>
                            <span>
                              特攻 <strong className="text-[var(--dex-text)]">{match.baseStats.spa}</strong>
                            </span>
                          </div>
                          {match.eggGroups.length > 0 && (
                            <span className="truncate text-[10px] text-[var(--dex-text-muted)]">
                              蛋群：{match.eggGroups.join('/')}
                            </span>
                          )}
                        </div>

                        {/* 逐槽命中凭证列表 */}
                        <div className="flex flex-col gap-1.5">
                          {match.matchedSlots.map((ms) => {
                            const methodText = formatMethodSummary(ms.methodMask)
                            return (
                              <div
                                key={`${ms.slotIndex}-${ms.moveId}`}
                                className="flex flex-wrap items-center gap-1.5 rounded-xl bg-emerald-50/75 px-2.5 py-1 text-xs text-emerald-950 dark:bg-emerald-500/12 dark:text-emerald-100"
                              >
                                <Check className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    dispatchOpenMoveDialog({
                                      name: ms.moveName,
                                      id: ms.moveId,
                                      gen: draft.gen,
                                    })
                                  }}
                                  className="cursor-pointer font-bold hover:underline"
                                >
                                  {ms.moveName}
                                </button>
                                <span className="text-[11px] opacity-80">
                                  · {methodText}
                                  {ms.hint ? ` · ${ms.hint}` : ''}
                                </span>
                              </div>
                            )
                          })}
                        </div>
                      </article>
                    )
                  })}
                </div>

                {remainingMatches > 0 && (
                  <div className="mt-2 flex justify-center">
                    <button
                      type="button"
                      onClick={() => setVisibleCount((prev) => prev + RESULTS_BATCH)}
                      className="cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-5 py-2 text-xs font-semibold text-[var(--dex-text)] transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      <span className="lg-num">加载更多结果（剩余 {remainingMatches} 只）</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </section>

      {/* 七、0 结果（或 ≤ 2）差一招近邻兜底区 */}
      {comboResult.activeSlotCount >= 2 && comboResult.nearMatches.length > 0 && (
        <section
          aria-label="差一招近邻候选"
          className="rounded-3xl border border-dashed border-amber-400/70 bg-amber-50/45 p-4 dark:border-amber-500/40 dark:bg-amber-950/20"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[var(--dex-text)]">
                最接近的候选（仅缺 1 项条件）
              </h3>
              <p className="text-xs text-[var(--dex-text-muted)]">
                绿色实标为已满足招式，灰色虚标为唯一缺失条件，可直接点击「去掉这项」放宽限制。
              </p>
            </div>
            <span className="lg-num text-xs font-medium text-[var(--dex-text-muted)]">
              展示 {comboResult.nearMatches.length} 只近邻
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {comboResult.nearMatches.map((near) => {
              const missingSlot = draft.slots[near.missingSlotIndex]
              const missingLabel = missingSlot
                ? missingSlot.moveNames
                    .map((n) => resolveCanonicalMoveName(n, movesMap) ?? n)
                    .slice(0, 2)
                    .join(' / ') + (missingSlot.moveNames.length > 2 ? ' 等' : '')
                : `招式 ${near.missingSlotIndex + 1}`

              return (
                <div
                  key={`near-${near.id}:${near.formKey}`}
                  className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => navigateToDetail(near.paddedId, near.formKey)}
                      className="flex min-w-0 cursor-pointer items-center gap-2.5 text-left"
                    >
                      <MediaImage
                        id={near.mediaId}
                        fallbackId={near.id}
                        variant="artwork"
                        alt={`${near.nameZh} 立绘`}
                        className="size-12 shrink-0 rounded-xl bg-black/[0.03] p-0.5 dark:bg-white/[0.05]"
                      />
                      <div className="min-w-0">
                        <div className="lg-num font-mono text-[10px] text-[var(--dex-text-muted)]">
                          #{near.paddedId}
                        </div>
                        <div className="truncate text-sm font-bold text-[var(--dex-text)] hover:text-sky-600 dark:hover:text-sky-400">
                          {near.nameZh}
                          {near.formName ? `（${near.formName}）` : ''}
                        </div>
                      </div>
                    </button>

                    {missingSlot && (
                      <button
                        type="button"
                        onClick={() => handleRemoveSlot(missingSlot.id)}
                        className="shrink-0 cursor-pointer rounded-full border border-amber-400/80 bg-amber-100/80 px-2.5 py-1 text-[11px] font-semibold text-amber-950 transition-colors hover:bg-amber-200 dark:border-amber-500/50 dark:bg-amber-500/20 dark:text-amber-100 dark:hover:bg-amber-500/30"
                      >
                        去掉这项
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {near.matchedSlots.map((ms) => (
                      <span
                        key={`${ms.slotIndex}-${ms.moveId}`}
                        className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200"
                      >
                        <Check className="size-3" />
                        {ms.moveName}
                      </span>
                    ))}
                    <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-neutral-400 bg-neutral-100/80 px-2.5 py-0.5 text-[11px] font-medium text-neutral-600 dark:border-slate-500 dark:bg-slate-800/70 dark:text-slate-300">
                      缺：{missingLabel}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}
