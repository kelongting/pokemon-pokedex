import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  Check,
  CircleCheck,
  Egg,
  GitCompareArrows,
  Layers,
  Palette,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { GlassButton } from '@/components/liquid-glass'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { toast } from '@/components/liquid-glass/glass-toast'
import { Switch } from '@/components/liquid-glass-safe-controls'
import { MediaImage } from '@/components/MediaImage'
import { MovePickerPopover } from '@/components/moves/MovePickerPopover'
import { TypeBadge } from '@/components/TypeBadge'
import { useTrainerProgress } from '@/hooks/useTrainerProgress'
import { normalizeZhKey } from '@/lib/dataLoader'
import {
  METHOD_LABELS,
  parseMethodMask,
  queryEggParents,
  queryMoveCombo,
  type ComboSlotQuery,
} from '@/lib/moveLookup'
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

const METHOD_FILTER_OPTIONS: Array<{ value: MoveSlotMethodFilter; label: string; title: string }> = [
  { value: 'all', label: '全部', title: '不限习得途径（含蛋招式与进化前）' },
  { value: 'noEgg', label: '排除蛋招式', title: '至少存在一种非蛋招式习得方式' },
  { value: 'easyOnly', label: '仅升级与学习器', title: '必须可通过升级或学习器习得' },
]

const SORT_OPTIONS = [
  { value: 'ease', label: '按习得省事度' },
  { value: 'id', label: '按全国编号' },
  { value: 'total', label: '按种族值总和' },
  { value: 'spe', label: '按速度' },
  { value: 'atk', label: '按物攻' },
  { value: 'spa', label: '按特攻' },
]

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
    const normQ = normalizeZhKey(q)
    return abilities
      .filter((ab) => ab.includes(q) || (normQ && normalizeZhKey(ab).includes(normQ)))
      .slice(0, 48)
  }, [abilities, query])

  return (
    <div ref={wrapperRef} className="relative w-full">
      <div className="flex h-12 w-full items-center rounded-full border border-black/10 bg-white/60 px-4 text-sm text-neutral-900 transition-colors dark:border-white/15 dark:bg-white/10 dark:text-white">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
          aria-expanded={open}
          aria-label="筛选特性"
        >
          <Search className="size-4 shrink-0 opacity-55" />
          <span className={`truncate ${value ? 'font-medium' : 'opacity-60'}`}>
            {value ? `特性：${value}` : '全部特性（可搜索）'}
          </span>
        </button>
        {value && (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => dispatchOpenAbilityDialog(value)}
              title="查看该特性百科"
              aria-label={`查看特性 ${value} 详情`}
              className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-sky-700 hover:bg-sky-100 dark:text-sky-300 dark:hover:bg-sky-500/20"
            >
              <Sparkles className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                onChange(undefined)
                setQuery('')
              }}
              aria-label="清除特性筛选"
              className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] hover:bg-black/10 hover:text-[var(--dex-text)] dark:hover:bg-white/15"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}
      </div>

      {open && (
        <div
          role="listbox"
          aria-label="特性列表"
          className="absolute top-full left-0 z-40 mt-2 w-full min-w-[240px] rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/98 p-2 shadow-[0_18px_36px_rgba(15,23,42,0.18)] backdrop-blur-xl"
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
                  ? 'bg-sky-50 font-semibold text-sky-800 dark:bg-sky-500/15 dark:text-sky-200'
                  : 'text-[var(--dex-text)] hover:bg-black/5 dark:hover:bg-white/5'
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
                        ? 'bg-sky-50 font-semibold text-sky-800 dark:bg-sky-500/15 dark:text-sky-200'
                        : 'text-[var(--dex-text)] hover:bg-black/5 dark:hover:bg-white/5'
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
  const { caughtSet, compareSet, toggleCompare } = useTrainerProgress()

  const [openPickerSlotId, setOpenPickerSlotId] = useState<string | null>(null)
  const [activePresetHint, setActivePresetHint] = useState<string | null>(null)
  const [visibleCount, setVisibleCount] = useState(RESULTS_BATCH)
  const [showAllEggParents, setShowAllEggParents] = useState(false)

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

  const handleCompareClick = (e: React.MouseEvent, item: { id: number; nameZh: string }) => {
    e.stopPropagation()
    const res = toggleCompare(item.id)
    if (!res.added) {
      toast.info(`已将「${item.nameZh}」移出对比`)
      return
    }
    if (res.replacedId) {
      const oldName = indexMap.get(res.replacedId)?.nameZh ?? `#${String(res.replacedId).padStart(4, '0')}`
      toast.info(`对比名单已满 2 只，已用「${item.nameZh}」替换「${oldName}」`)
    } else {
      toast.success(`已将「${item.nameZh}」加入对比（${res.compareIds.length}/2）`)
    }
  }

  const navigateToDetail = (paddedId: string, formKey?: string) => {
    const queryStr = formKey ? `?form=${encodeURIComponent(formKey)}` : ''
    navigate(`/pokemon/${paddedId}${queryStr}`, {
      state: { backTo, backLabel: '返回招式工坊' },
    })
  }

  const hasAnyFilter = Boolean(
    draft.slots.some((s) => s.moveNames.length > 0) ||
      draft.ability ||
      draft.type ||
      draft.eggGroup ||
      draft.onlyCaught,
  )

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
                <strong>第 9 世代野餐直传小贴士：</strong>给目标宝可梦携带<strong>模仿香草</strong>并留空至少 1 个招式栏，与任意会「{eggResult.moveEntry?.nameZh ?? eggMode.move}」的宝可梦一同野餐，无需同蛋群、不限性别即可立刻学会该蛋招式！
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
                        ? 'border-red-500 bg-red-600 text-white shadow-xs dark:border-red-400 dark:bg-red-500'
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

      {/* 三、战术槽位卡区（Slot-based AND-of-ORs） */}
      <section
        aria-label="多招式组合槽位"
        className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4 backdrop-blur-md"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[var(--dex-text)]">
              招式组合槽位（槽间为“且”，槽内多个招式为“或”）
            </h2>
            <p className="text-[11px] text-[var(--dex-text-muted)]">
              点击已选招式名称可直接打开百科详情；支持最多 {MAX_COMBO_SLOTS} 个必选槽。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <GlassButton
              size="sm"
              icon={<Plus />}
              disabled={draft.slots.length >= MAX_COMBO_SLOTS}
              onClick={() =>
                onDraftChange((prev) => {
                  if (prev.slots.length >= MAX_COMBO_SLOTS) return prev
                  return { ...prev, slots: [...prev.slots, createEmptySlot()] }
                })
              }
            >
              新增必选槽（且）
            </GlassButton>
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
        </div>

        <div className="flex flex-col gap-2">
          {draft.slots.map((slot, idx) => {
            const isPickerOpen = openPickerSlotId === slot.id
            return (
              <div key={slot.id} className="flex flex-col gap-2">
                {idx > 0 && (
                  <div className="flex items-center gap-2 px-2">
                    <span className="h-px flex-1 bg-[var(--dex-border)]/70" />
                    <span className="rounded-full border border-red-300/80 bg-red-50 px-2.5 py-0.5 text-[11px] font-bold text-red-700 dark:border-red-500/40 dark:bg-red-500/15 dark:text-red-200">
                      且
                    </span>
                    <span className="h-px flex-1 bg-[var(--dex-border)]/70" />
                  </div>
                )}

                <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="lg-num rounded-full bg-black/[0.06] px-2.5 py-0.5 text-xs font-bold text-[var(--dex-text)] dark:bg-white/[0.1]">
                        槽位 {idx + 1}
                      </span>

                      {/* 单槽习得方式过滤 */}
                      <div
                        role="group"
                        aria-label={`槽位 ${idx + 1} 习得方式过滤`}
                        className="inline-flex rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 p-0.5"
                      >
                        {METHOD_FILTER_OPTIONS.map((opt) => {
                          const active = slot.methodFilter === opt.value
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              title={opt.title}
                              onClick={() =>
                                onDraftChange((prev) => ({
                                  ...prev,
                                  slots: prev.slots.map((s) =>
                                    s.id === slot.id ? { ...s, methodFilter: opt.value } : s,
                                  ),
                                }))
                              }
                              className={`cursor-pointer rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                                active
                                  ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                                  : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleRemoveSlot(slot.id)}
                      aria-label={draft.slots.length <= 1 ? '清空槽位 1' : `删除槽位 ${idx + 1}`}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-1 text-xs text-[var(--dex-text-muted)] transition-colors hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-500/15 dark:hover:text-rose-300"
                    >
                      <Trash2 className="size-3.5" />
                      <span>{draft.slots.length <= 1 ? '清空' : '删除槽'}</span>
                    </button>
                  </div>

                  {/* 槽内已选招式胶囊 + 添加按钮 */}
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {slot.moveNames.map((name, mIdx) => {
                      const entry =
                        movesMap.get(name) ?? movesMap.get(normalizeZhKey(name)) ?? null
                      const typeStyle = entry ? getTypeStyle(entry.type) : null
                      return (
                        <div key={`${slot.id}-${name}`} className="inline-flex items-center gap-1.5">
                          {mIdx > 0 && (
                            <span className="text-[11px] font-semibold text-[var(--dex-text-muted)]">
                              或
                            </span>
                          )}
                          <span
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] py-1 pr-1.5 pl-2.5 text-xs font-semibold text-[var(--dex-text)] shadow-2xs"
                          >
                            {typeStyle && (
                              <span
                                aria-hidden
                                className="size-2 shrink-0 rounded-full"
                                style={{ backgroundColor: typeStyle.hex }}
                              />
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                dispatchOpenMoveDialog({
                                  name: entry?.nameZh ?? name,
                                  id: entry?.id,
                                  gen: draft.gen,
                                })
                              }
                              className="cursor-pointer hover:text-sky-600 dark:hover:text-sky-400"
                              title="查看招式百科"
                            >
                              {entry?.nameZh ?? name}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleMoveInSlot(slot.id, name)}
                              aria-label={`移除 ${name}`}
                              className="ml-0.5 inline-flex size-4 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] hover:bg-black/10 hover:text-[var(--dex-text)] dark:hover:bg-white/15"
                            >
                              <X className="size-3" />
                            </button>
                          </span>
                        </div>
                      )
                    })}

                    <button
                      type="button"
                      onMouseDown={(e) => {
                        if (isPickerOpen) e.stopPropagation()
                      }}
                      onClick={() => setOpenPickerSlotId(isPickerOpen ? null : slot.id)}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-full border border-dashed px-3 py-1 text-xs font-semibold transition-colors ${
                        isPickerOpen
                          ? 'border-sky-500 bg-sky-50 text-sky-800 dark:border-sky-400 dark:bg-sky-500/20 dark:text-sky-200'
                          : 'border-sky-400/70 bg-transparent text-sky-700 hover:bg-sky-50/70 dark:border-sky-500/50 dark:text-sky-300 dark:hover:bg-sky-500/15'
                      }`}
                    >
                      <Plus className="size-3.5" />
                      {slot.moveNames.length > 0 ? '或替代招式' : '添加招式'}
                    </button>
                  </div>

                  {/* 内联招式选择浮层 */}
                  <MovePickerPopover
                    open={isPickerOpen}
                    movesList={movesList}
                    movesMap={movesMap}
                    selectedNames={slot.moveNames}
                    slotLabel={`槽位 ${idx + 1}`}
                    onToggleMove={(canonicalName) => handleToggleMoveInSlot(slot.id, canonicalName)}
                    onAddPack={(canonicalNames, packLabel) =>
                      handleAddPackToSlot(slot.id, canonicalNames, packLabel)
                    }
                    onClose={() => setOpenPickerSlotId(null)}
                  />
                </div>
              </div>
            )
          })}
        </div>

        {/* 跨维度叠加筛选行 */}
        <div className="mt-1 grid grid-cols-1 gap-2.5 border-t border-[var(--dex-border)]/70 pt-3 sm:grid-cols-2 lg:grid-cols-4">
          <AbilityPickerField
            abilities={allAbilities}
            value={draft.ability}
            onChange={(next) => onDraftChange((prev) => ({ ...prev, ability: next }))}
          />

          <GlassSelect
            label="属性"
            options={typeOptions}
            value={draft.type ?? 'all'}
            onValueChange={(val) =>
              onDraftChange((prev) => ({
                ...prev,
                type: val && val !== 'all' ? val : undefined,
              }))
            }
            className="w-full [&>*:first-child]:sr-only"
          />

          <GlassSelect
            label="蛋群"
            options={eggGroupOptions}
            value={draft.eggGroup ?? 'all'}
            onValueChange={(val) =>
              onDraftChange((prev) => ({
                ...prev,
                eggGroup: val && val !== 'all' ? val : undefined,
              }))
            }
            className="w-full [&>*:first-child]:sr-only"
          />

          <GlassSelect
            label="排序方式"
            options={SORT_OPTIONS}
            value={draft.sortBy ?? 'ease'}
            onValueChange={(val) =>
              onDraftChange((prev) => ({
                ...prev,
                sortBy: (val as MoveWorkshopSortBy) || 'ease',
              }))
            }
            className="w-full [&>*:first-child]:sr-only"
          />
        </div>

        <div className="flex flex-wrap items-center gap-6 pt-1">
          <Switch
            label="仅看已收服"
            checked={Boolean(draft.onlyCaught)}
            onChange={(checked) => onDraftChange((prev) => ({ ...prev, onlyCaught: checked }))}
          />
          <Switch
            label="图图犬写生提示"
            description="置顶显示万能写生备选 #0235"
            checked={Boolean(draft.showSmeargle)}
            onChange={(checked) => onDraftChange((prev) => ({ ...prev, showSmeargle: checked }))}
          />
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
              先在上方槽位添加至少 1 个招式，或点一个场景预设秒查
            </p>
            <p className="max-w-md text-xs text-[var(--dex-text-muted)]">
              比如点击「🎯 万能抓宠工具人」即可立即反查第 9 世代中同时会「点到为止」与睡眠 / 麻痹控场的宝可梦。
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
              </div>
              {draft.ability && (
                <button
                  type="button"
                  onClick={() => dispatchOpenAbilityDialog(draft.ability!)}
                  className="cursor-pointer rounded-full border border-sky-300/80 bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-800 hover:bg-sky-100 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200"
                >
                  当前特性：{draft.ability}（查看百科）
                </button>
              )}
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
                    const inCompare = compareSet.has(match.id)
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
                绿色实标为已满足槽位，灰色虚标为唯一缺失槽位，可直接点击「放宽该槽」移除对应限制。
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
                : `槽位 ${near.missingSlotIndex + 1}`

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
                        放宽该槽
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
