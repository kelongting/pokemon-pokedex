import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowDown, ArrowUp, Disc3, Info, ListFilter, Search, SlidersHorizontal, X, Zap } from 'lucide-react'
import { AndroidFilterSheet } from '@/components/AndroidFilterSheet'
import { GlassButtonGroup, GlassButtonGroupItem, GlassTabs } from '@/components/liquid-glass'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { useMoveDialog } from '@/components/MoveDetailDialog'
import { TypeBadge } from '@/components/TypeBadge'
import { WikiTermHint } from '@/components/wiki/WikiTermHint'
import { useGameContext } from '@/lib/gameContext'
import { isAndroidApp } from '@/lib/platform'
import {
  buildMoveRowsForScope,
  formatDisplayLevel,
  getAvailableGamesInGen,
  getFormFilterKeyword,
  getGenDisplayCount,
  getMoveGameMeta,
  isCooldownSortContext,
  mapGlobalVersionToMoveTarget,
  matchesActiveFormMove,
  MOVE_SOURCE_LABELS,
  resolveDefaultGameForGen,
  resolveInitialGenAndGame,
  type MoveDisplayRow,
  type MoveMethodKey,
  type MoveSortKey,
} from '@/lib/moveTableModel'
import { ALL_TYPES, GENERATIONS, getCategoryStyle } from '@/lib/typeColors'
import type { PokemonDetail, PokemonFormProfile } from '@/types/pokemon'

interface MovesTabProps {
  detail: PokemonDetail
  activeForm: PokemonFormProfile
}

const METHOD_FALLBACK_PRIORITY: readonly MoveMethodKey[] = [
  'levelUp',
  'tm',
  'egg',
  'tutor',
  'all',
]

function resolveMethodForCounts(
  preferred: MoveMethodKey,
  counts: Record<MoveMethodKey, number>,
): MoveMethodKey {
  if (preferred === 'all') return 'all'
  if (counts[preferred] > 0) return preferred
  return METHOD_FALLBACK_PRIORITY.find((key) => counts[key] > 0) ?? preferred
}

function renderFormattedLevel(
  rawLevel: string | undefined,
  gameKey: string | undefined,
) {
  const formatted = formatDisplayLevel(rawLevel, gameKey)
  if (formatted.kind === 'evo') {
    return (
      <span className="inline-flex shrink-0 rounded-full border border-violet-300/85 bg-violet-50/90 px-1.5 py-0 text-[10px] font-semibold text-violet-900 dark:border-violet-500/45 dark:bg-violet-950/60 dark:text-violet-200">
        {formatted.display}
      </span>
    )
  }
  if (formatted.kind === 'initial') {
    return (
      <span className="inline-flex shrink-0 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/80 px-1.5 py-0 text-[10px] font-medium text-[var(--dex-text-muted)]">
        {formatted.display}
      </span>
    )
  }
  return <span className="lg-num font-medium text-[var(--dex-text)]">{formatted.display}</span>
}

export function MovesTab({ detail, activeForm }: MovesTabProps) {
  const isAndroid = isAndroidApp()
  const navigate = useNavigate()
  const { openMove } = useMoveDialog()
  const { versionInfo } = useGameContext()
  const [filterSheetOpen, setFilterSheetOpen] = useState(false)

  const movesByGen = useMemo(() => detail.movesByGen ?? {}, [detail.movesByGen])
  const fallbackGen = detail.generation || 9

  // 初始世代与游戏版本由全局游玩版本和当前宝可梦招式数据共同解析
  const [selection, setSelection] = useState(() => {
    const initial = resolveInitialGenAndGame(movesByGen, fallbackGen, versionInfo)
    const initialCounts = buildMoveRowsForScope(
      movesByGen[String(initial.gen)],
      initial.gen,
      initial.game,
      'all',
    ).countsByMethod
    return {
      gen: initial.gen,
      game: initial.game,
      fallbackNotice: initial.fallbackNotice,
      noticeDismissed: false,
      initialMethod: resolveMethodForCounts('levelUp', initialCounts),
    }
  })

  const selectedGen = selection.gen
  const selectedGame = selection.game
  const fallbackNotice = selection.fallbackNotice
  const noticeDismissed = selection.noticeDismissed

  const [method, setMethod] = useState<MoveMethodKey>(selection.initialMethod)
  const [typeFilter, setTypeFilter] = useState<string>('all')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [keyword, setKeyword] = useState<string>('')
  const [formOnly, setFormOnly] = useState<boolean>(false)
  const [sortKey, setSortKey] = useState<MoveSortKey>('level')
  const [sortAsc, setSortAsc] = useState<boolean>(true)

  const prevVersionIdRef = useRef<string | null>(versionInfo?.id ?? null)
  const prevDetailIdRef = useRef<PokemonDetail['id']>(detail.id)
  const prevFormKeyRef = useRef<string>(activeForm.key)

  // 监听全局游玩版本 id 与宝可梦 id 变化（跳过初次挂载，避免覆盖初始状态）
  useEffect(() => {
    const nextVersionId = versionInfo?.id ?? null
    const nextDetailId = detail.id
    const detailChanged = prevDetailIdRef.current !== nextDetailId
    const versionChanged = prevVersionIdRef.current !== nextVersionId
    if (!detailChanged && !versionChanged) return

    prevVersionIdRef.current = nextVersionId
    prevDetailIdRef.current = nextDetailId

    const next = resolveInitialGenAndGame(movesByGen, fallbackGen, versionInfo)
    const nextCounts = buildMoveRowsForScope(
      movesByGen[String(next.gen)],
      next.gen,
      next.game,
      'all',
    ).countsByMethod

    setSelection((prev) => ({
      ...prev,
      gen: next.gen,
      game: next.game,
      fallbackNotice: next.fallbackNotice,
      noticeDismissed: false,
    }))
    setMethod((prev) => resolveMethodForCounts(detailChanged ? 'levelUp' : prev, nextCounts))
    if (detailChanged) {
      setFormOnly(false)
      setKeyword('')
      setTypeFilter('all')
      setCategoryFilter('all')
    }
  }, [versionInfo, detail.id, fallbackGen, movesByGen])

  // 切换宝可梦形态时重置结构化形态过滤，避免残留上一形态过滤条件
  useEffect(() => {
    if (prevFormKeyRef.current === activeForm.key) return
    prevFormKeyRef.current = activeForm.key
    setFormOnly(false)
  }, [activeForm.key])

  const genCounts = useMemo(() => {
    const map = new Map<number, number>()
    for (const g of GENERATIONS) {
      map.set(g.gen, getGenDisplayCount(movesByGen[String(g.gen)], g.gen))
    }
    return map
  }, [movesByGen])

  const currentBucket = movesByGen[String(selectedGen)]

  const availableGames = useMemo(
    () => getAvailableGamesInGen(currentBucket, selectedGen),
    [currentBucket, selectedGen],
  )

  const hasMultiGames = availableGames.length >= 2
  const effectiveGameKey =
    availableGames.length === 1
      ? availableGames[0].key
      : hasMultiGames
        ? selectedGame
        : 'all'

  const globalTarget = useMemo(
    () => mapGlobalVersionToMoveTarget(versionInfo),
    [versionInfo],
  )

  const formKeyword = useMemo(() => getFormFilterKeyword(activeForm), [activeForm])

  // 当前世代与游戏范围的未过滤去重行（用于形态精准统计与计数一致校验）
  const scopeAllResult = useMemo(
    () => buildMoveRowsForScope(currentBucket, selectedGen, effectiveGameKey, 'all'),
    [currentBucket, selectedGen, effectiveGameKey],
  )

  const formMatchInfo = useMemo(() => {
    if (activeForm.key === 'default') {
      return {
        count: 0,
        canUseStructuredFormKey: false,
        countByMethod: new Map<MoveMethodKey, number>(),
      }
    }
    const matched = scopeAllResult.rows.filter((row) =>
      matchesActiveFormMove(row.move, selectedGen, activeForm, formKeyword),
    )
    const countByMethod = new Map<MoveMethodKey, number>()
    for (const row of matched) {
      const mKey: MoveMethodKey = row.source === 'preEvo' ? 'levelUp' : row.source
      countByMethod.set(mKey, (countByMethod.get(mKey) ?? 0) + 1)
    }
    countByMethod.set('all', matched.length)
    return {
      count: matched.length,
      canUseStructuredFormKey:
        matched.length > 0 && matched.every((row) => row.move.formKey === activeForm.key),
      countByMethod,
    }
  }, [scopeAllResult.rows, selectedGen, activeForm, formKeyword])

  const isFormFilteredByKeyword =
    !formMatchInfo.canUseStructuredFormKey &&
    Boolean(formKeyword) &&
    keyword.trim().toLowerCase() === formKeyword.toLowerCase()

  const isFilteredByCurrentForm = formMatchInfo.canUseStructuredFormKey
    ? formOnly
    : isFormFilteredByKeyword

  const tableResult = useMemo(
    () =>
      buildMoveRowsForScope(currentBucket, selectedGen, effectiveGameKey, method, {
        typeFilter,
        categoryFilter,
        keyword,
        activeFormKey: activeForm.key,
        formOnly: formMatchInfo.canUseStructuredFormKey && formOnly,
        sortKey,
        sortAsc,
      }),
    [
      currentBucket,
      selectedGen,
      effectiveGameKey,
      method,
      typeFilter,
      categoryFilter,
      keyword,
      activeForm.key,
      formMatchInfo.canUseStructuredFormKey,
      formOnly,
      sortKey,
      sortAsc,
    ],
  )

  const { rows, mergedDuplicateCount, countsByMethod, totalInScope } = tableResult

  const isArceusView = effectiveGameKey === '传说阿尔宙斯'
  const isZAView = effectiveGameKey === '传说Z-A'
  const isCooldownCol = isCooldownSortContext(effectiveGameKey, rows)
  const isAllGamesView = hasMultiGames && selectedGame === 'all'
  const currentGenTotal = genCounts.get(selectedGen) ?? 0

  const summaryText = useMemo(() => {
    if (availableGames.length === 1) {
      return `当前第 ${selectedGen} 世代 · ${availableGames[0].meta.label} · 共 ${totalInScope} 条习得记录`
    }
    if (isAllGamesView) {
      return `当前第 ${selectedGen} 世代 · 全部版本（去重） · 共 ${totalInScope} 条习得记录`
    }
    if (hasMultiGames) {
      return `当前第 ${selectedGen} 世代 · ${getMoveGameMeta(selectedGame).label} · 共 ${totalInScope} 条习得记录`
    }
    return `当前第 ${selectedGen} 世代 · 共 ${totalInScope} 条习得记录`
  }, [availableGames, selectedGen, totalInScope, isAllGamesView, hasMultiGames, selectedGame])

  const handleSelectGen = (nextGen: number) => {
    const resolved = resolveDefaultGameForGen(movesByGen[String(nextGen)], nextGen, versionInfo)
    const nextCounts = buildMoveRowsForScope(
      movesByGen[String(nextGen)],
      nextGen,
      resolved.game,
      'all',
    ).countsByMethod
    setSelection((prev) => ({
      ...prev,
      gen: nextGen,
      game: resolved.game,
      fallbackNotice: resolved.fallbackNotice,
      noticeDismissed: false,
    }))
    setMethod((prev) => resolveMethodForCounts(prev, nextCounts))
  }

  const handleSelectGame = (nextGame: string) => {
    const nextCounts = buildMoveRowsForScope(
      currentBucket,
      selectedGen,
      nextGame,
      'all',
    ).countsByMethod
    setSelection((prev) => ({
      ...prev,
      game: nextGame,
      fallbackNotice: null,
      noticeDismissed: false,
    }))
    setMethod((prev) => resolveMethodForCounts(prev, nextCounts))
  }

  const handleSortClick = (nextKey: MoveSortKey) => {
    if (sortKey === nextKey) {
      setSortAsc((prev) => !prev)
    } else {
      setSortKey(nextKey)
      setSortAsc(nextKey === 'level' || nextKey === 'type' || nextKey === 'category')
    }
  }

  const handleToggleFormFilter = () => {
    if (isFilteredByCurrentForm) {
      if (formMatchInfo.canUseStructuredFormKey) {
        setFormOnly(false)
      } else {
        setKeyword('')
      }
      return
    }

    if (formMatchInfo.canUseStructuredFormKey) {
      setFormOnly(true)
    } else if (formKeyword) {
      setFormOnly(false)
      setKeyword(formKeyword)
    }
    if ((formMatchInfo.countByMethod.get(method) ?? 0) === 0 && formMatchInfo.count > 0) {
      setMethod('all')
    }
  }

  const renderFirstColumn = (row: MoveDisplayRow) => {
    const primaryGame =
      row.games[0] ?? (effectiveGameKey !== 'all' ? effectiveGameKey : undefined)
    const tmButtons =
      row.source === 'tm' && row.tmRefs.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1">
          {row.tmRefs.map((tmRef) => {
            const gameLabel = getMoveGameMeta(tmRef.game).label || tmRef.game
            const groupParam = tmRef.tmGameGroup
              ? `&group=${encodeURIComponent(tmRef.tmGameGroup)}`
              : ''
            return (
              <button
                key={`${tmRef.game}-${tmRef.code}`}
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  navigate(
                    `/items?tab=tm&gen=${selectedGen}${groupParam}&q=${encodeURIComponent(tmRef.code)}`,
                  )
                }}
                title={`查看 ${gameLabel ? `${gameLabel} ` : ''}${tmRef.code} 获取方式与制作材料`}
                className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-full border border-sky-400/70 bg-sky-50/85 px-1.5 py-0 text-[10px] font-semibold text-sky-800 transition-colors hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:border-sky-500/45 dark:bg-sky-950/55 dark:text-sky-200 dark:hover:bg-sky-900/70"
              >
                <Disc3 className="size-2.5" />
                <span className="lg-num">{tmRef.code}</span>
              </button>
            )
          })}
        </div>
      ) : null

    if (method === 'levelUp') {
      return renderFormattedLevel(row.move.level, primaryGame)
    }

    if (method === 'tm') {
      if (tmButtons) return tmButtons
      return <span>{row.cleanExtra || '—'}</span>
    }

    if (method === 'all') {
      const sourceLabel = MOVE_SOURCE_LABELS[row.source]
      if (row.source === 'levelUp' || row.source === 'preEvo') {
        return (
          <div className="inline-flex flex-wrap items-center gap-1.5">
            <span>{sourceLabel}</span>
            <span className="opacity-45">·</span>
            {renderFormattedLevel(row.move.level, primaryGame)}
          </div>
        )
      }
      if (row.source === 'tm') {
        return (
          <div className="inline-flex flex-wrap items-center gap-1.5">
            <span>{sourceLabel}</span>
            {tmButtons ?? (row.cleanExtra ? <span>· {row.cleanExtra}</span> : null)}
          </div>
        )
      }
      return (
        <span>{row.cleanExtra ? `${sourceLabel} · ${row.cleanExtra}` : sourceLabel}</span>
      )
    }

    return <span>{row.cleanExtra || '—'}</span>
  }

  const firstColHeader =
    method === 'levelUp'
      ? isArceusView
        ? '习得 / 精通'
        : isZAView
          ? '习得 / 加强'
          : '等级'
      : method === 'all'
        ? '来源 / 等级'
        : '编号 / 来源'

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
            <Zap className="size-4 text-[var(--dex-text-muted)]" />
            历代招式全表
          </h2>
          <WikiTermHint
            slug="stab"
            label="本系加成 (STAB)"
            hint="查看属性一致加成 1.5×、适应力与太晶一致倍率规则"
            variant="pill"
          />
        </div>
        <span className="text-xs text-[var(--dex-text-muted)]">{summaryText}</span>
      </div>

      {/* 若当前选中非默认形态且当前世代与游戏范围内存在该形态标注行，提供一键精准筛选 */}
      {activeForm.key !== 'default' && formMatchInfo.count > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-sky-300/70 bg-sky-50/75 px-3.5 py-2 text-xs text-sky-950 dark:border-sky-700/70 dark:bg-sky-950/40 dark:text-sky-100">
          <span>
            当前范围检测到{' '}
            <strong className="lg-num font-semibold">{formMatchInfo.count}</strong> 条标注「
            <strong className="font-semibold">{activeForm.name}</strong>」相关的招式
          </span>
          <button
            type="button"
            onClick={handleToggleFormFilter}
            className="shrink-0 cursor-pointer rounded-full border border-sky-400/80 bg-white/90 px-2.5 py-0.5 font-semibold text-sky-800 hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:border-sky-600 dark:bg-slate-900/80 dark:text-sky-200 dark:hover:bg-sky-900/60"
          >
            {isFilteredByCurrentForm ? '查看全部招式' : '仅看该形态'}
          </button>
        </div>
      )}

      {/* 全局游玩版本未收录当前宝可梦或当前世代对应作品时的温和回退提示 */}
      {fallbackNotice && !noticeDismissed && (
        <div
          role="status"
          className="flex items-center justify-between gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75 px-3.5 py-2 text-xs text-[var(--dex-text)]"
        >
          <div className="flex min-w-0 items-center gap-2">
            <Info className="size-3.5 shrink-0 text-[var(--dex-accent)]" />
            <span className="leading-relaxed">{fallbackNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setSelection((prev) => ({ ...prev, noticeDismissed: true }))}
            aria-label="关闭版本提示"
            title="关闭提示"
            className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] transition-colors hover:bg-[var(--dex-panel-bg)] hover:text-[var(--dex-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--dex-accent)]"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {/* 第 1～9 世代选择器 */}
      <div
        className={
          isAndroid
            ? 'android-no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5'
            : 'flex flex-wrap items-center gap-1.5'
        }
        role="group"
        aria-label="选择招式世代"
      >
        {GENERATIONS.map((g) => {
          const count = genCounts.get(g.gen) ?? 0
          const active = selectedGen === g.gen
          return (
            <button
              key={g.gen}
              type="button"
              onClick={() => handleSelectGen(g.gen)}
              className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--dex-accent)] ${
                isAndroid ? 'h-8 shrink-0' : ''
              } ${
                active
                  ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                  : count > 0
                    ? 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-[var(--dex-accent)]/60'
                    : 'border-dashed border-[var(--dex-border)] bg-transparent text-[var(--dex-text-muted)] opacity-60 hover:opacity-100'
              }`}
            >
              {g.shortLabel}
              {count > 0 && <span className="lg-num ml-1 opacity-75">({count})</span>}
            </button>
          )
        })}
      </div>

      {/* 仅当当前世代包含 2 个及以上游戏版本时，展示二级「游戏版本」胶囊切换条 */}
      {hasMultiGames && (
        <div
          className={
            isAndroid
              ? 'android-no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/40 px-2.5 py-1.5'
              : 'flex flex-wrap items-center gap-1.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/40 px-2.5 py-2'
          }
          role="group"
          aria-label="选择游戏版本"
        >
          <span className="mr-0.5 shrink-0 text-[11px] font-medium whitespace-nowrap text-[var(--dex-text-muted)]">
            版本
          </span>
          {availableGames.map((g) => {
            const active = selectedGame === g.key
            const isCurrentGlobal =
              Boolean(globalTarget) &&
              globalTarget?.gen === selectedGen &&
              globalTarget?.game === g.key
            return (
              <button
                key={g.key}
                type="button"
                onClick={() => handleSelectGame(g.key)}
                title={`${g.meta.label} · ${g.count} 条招式${isCurrentGlobal ? '（当前游玩版本）' : ''}`}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--dex-accent)] ${
                  isAndroid ? 'h-8 shrink-0' : ''
                } ${
                  active
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-[var(--dex-accent)]/60'
                }`}
              >
                <span>{g.meta.label}</span>
                <span className="lg-num opacity-75">({g.count})</span>
                {isCurrentGlobal && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0 text-[10px] font-semibold ${
                      active
                        ? 'bg-white/20 text-current'
                        : 'border border-emerald-400/60 bg-emerald-500/12 text-emerald-700 dark:border-emerald-400/45 dark:bg-emerald-500/20 dark:text-emerald-200'
                    }`}
                  >
                    <span
                      className={`size-1.5 rounded-full ${
                        active ? 'bg-current' : 'bg-emerald-500 dark:bg-emerald-400'
                      }`}
                    />
                    <span>{isAndroid ? '当前' : '当前游玩'}</span>
                  </span>
                )}
              </button>
            )
          })}
          <button
            type="button"
            onClick={() => handleSelectGame('all')}
            title={`合并对照第 ${selectedGen} 世代全部版本并自动去重（共 ${currentGenTotal} 条）`}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--dex-accent)] ${
              isAndroid ? 'h-8 shrink-0' : ''
            } ${
              selectedGame === 'all'
                ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-[var(--dex-accent)]/60'
            }`}
          >
            <span>全部版本</span>
            <span className="lg-num opacity-75">({currentGenTotal})</span>
            <span
              className={`hidden text-[10px] sm:inline ${
                selectedGame === 'all' ? 'opacity-80' : 'text-[var(--dex-text-muted)]'
              }`}
            >
              去重对照
            </span>
          </button>
        </div>
      )}

      {/* 4 类习得方式 + 全部招式 */}
      {isAndroid ? (
        <div
          className="android-no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5"
          role="tablist"
          aria-label="招式习得方式"
        >
          {(
            [
              { value: 'levelUp' as const, label: `升级 (${countsByMethod.levelUp})` },
              { value: 'tm' as const, label: `学习器 (${countsByMethod.tm})` },
              { value: 'egg' as const, label: `蛋招式 (${countsByMethod.egg})` },
              { value: 'tutor' as const, label: `传授 (${countsByMethod.tutor})` },
              { value: 'all' as const, label: `全部 (${countsByMethod.all})` },
            ] as const
          ).map((tab) => {
            const active = method === tab.value
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMethod(tab.value)}
                className={`inline-flex h-8 shrink-0 cursor-pointer items-center rounded-full border px-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]'
                }`}
              >
                {tab.label}
              </button>
            )
          })}
        </div>
      ) : (
        <div className="overflow-x-auto overflow-y-hidden pb-1 sm:overflow-visible">
          <GlassTabs<MoveMethodKey>
            aria-label="招式习得方式"
            size="md"
            value={method}
            onValueChange={setMethod}
            options={[
              { value: 'levelUp', label: `升级 (${countsByMethod.levelUp})` },
              { value: 'tm', label: `学习器 (${countsByMethod.tm})` },
              { value: 'egg', label: `蛋招式 (${countsByMethod.egg})` },
              { value: 'tutor', label: `传授 (${countsByMethod.tutor})` },
              { value: 'all', label: `全部招式 (${countsByMethod.all})` },
            ]}
          />
        </div>
      )}

      {/* 过滤与排序栏 */}
      {isAndroid ? (
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <div className="relative min-w-0 flex-1">
              <Search
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--dex-text-muted)]"
              />
              <input
                id="move-keyword-input"
                type="search"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜招式名或备注…"
                aria-label="搜索招式名称"
                className="h-9 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] pr-8 pl-8 text-xs text-[var(--dex-text)] placeholder:text-[var(--dex-text-muted)] focus:border-[var(--dex-accent)] focus:outline-none"
              />
              {keyword && (
                <button
                  type="button"
                  aria-label="清除招式搜索词"
                  onClick={() => setKeyword('')}
                  className="absolute top-1/2 right-1.5 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-[var(--dex-text-muted)]"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            {(() => {
              const activeFilterCount =
                (typeFilter !== 'all' ? 1 : 0) + (categoryFilter !== 'all' ? 1 : 0)
              return (
                <button
                  type="button"
                  onClick={() => setFilterSheetOpen(true)}
                  className={`inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-semibold whitespace-nowrap ${
                    activeFilterCount > 0
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)]/12 text-[var(--dex-accent)]'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                  }`}
                >
                  <SlidersHorizontal className="size-3.5 shrink-0" />
                  <span>筛选</span>
                  {activeFilterCount > 0 && (
                    <span className="lg-num inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--dex-accent)] px-1 text-[10px] font-bold text-[var(--dex-accent-contrast)]">
                      {activeFilterCount}
                    </span>
                  )}
                </button>
              )
            })()}
          </div>

          {(typeFilter !== 'all' || categoryFilter !== 'all') && (
            <div className="android-no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto">
              {typeFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setTypeFilter('all')}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-[var(--dex-accent)]/40 bg-[var(--dex-accent)]/10 px-2.5 text-[11px] font-semibold whitespace-nowrap text-[var(--dex-accent)]"
                >
                  <span>属性：{typeFilter}</span>
                  <X className="size-3" />
                </button>
              )}
              {categoryFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setCategoryFilter('all')}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-[var(--dex-accent)]/40 bg-[var(--dex-accent)]/10 px-2.5 text-[11px] font-semibold whitespace-nowrap text-[var(--dex-accent)]"
                >
                  <span>分类：{categoryFilter}</span>
                  <X className="size-3" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setTypeFilter('all')
                  setCategoryFilter('all')
                }}
                className="inline-flex h-7 shrink-0 items-center rounded-full px-2 text-[11px] font-medium whitespace-nowrap text-[var(--dex-text-muted)]"
              >
                重置
              </button>
            </div>
          )}

          <div
            className="android-no-scrollbar flex w-full min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5"
            role="group"
            aria-label="招式排序方式"
          >
            <span className="shrink-0 text-[11px] font-semibold whitespace-nowrap text-[var(--dex-text-muted)]">
              排序
            </span>
            {(
              [
                { key: 'level' as const, label: method === 'levelUp' ? '等级' : '编号' },
                { key: 'type' as const, label: '属性' },
                { key: 'category' as const, label: '分类' },
                { key: 'power' as const, label: '威力' },
                { key: 'accuracy' as const, label: isCooldownCol ? '冷却' : '命中' },
              ] as const
            ).map((item) => {
              const active = sortKey === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleSortClick(item.key)}
                  aria-pressed={active}
                  className={`inline-flex h-7 shrink-0 cursor-pointer items-center gap-0.5 rounded-full border px-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? 'border-sky-500/60 bg-sky-500/15 text-sky-800 dark:border-sky-400/50 dark:bg-sky-400/20 dark:text-sky-200'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]'
                  }`}
                >
                  <span>{item.label}</span>
                  {active &&
                    (sortAsc ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
                </button>
              )
            })}
            <span className="ml-auto shrink-0 pl-1 text-[11px] whitespace-nowrap text-[var(--dex-text-muted)]">
              匹配 <strong className="lg-num">{rows.length}</strong>
            </span>
          </div>

          <AndroidFilterSheet
            open={filterSheetOpen}
            onClose={() => setFilterSheetOpen(false)}
            title="筛选招式"
            subtitle={`第 ${selectedGen} 世代 · ${rows.length} 条匹配`}
            activeCount={(typeFilter !== 'all' ? 1 : 0) + (categoryFilter !== 'all' ? 1 : 0)}
            resultCount={rows.length}
            resultUnit="条招式"
            onReset={() => {
              setTypeFilter('all')
              setCategoryFilter('all')
            }}
          >
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <span className="text-xs font-bold text-[var(--dex-text)]">按属性筛选</span>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTypeFilter('all')}
                    className={`h-9 rounded-full border text-xs font-semibold ${
                      typeFilter === 'all'
                        ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                    }`}
                  >
                    全部属性
                  </button>
                  {ALL_TYPES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTypeFilter(typeFilter === t ? 'all' : t)}
                      className={`h-9 rounded-full border text-xs font-semibold ${
                        typeFilter === t
                          ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-xs font-bold text-[var(--dex-text)]">按分类筛选</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { value: 'all', label: '全部' },
                      { value: '物理', label: '物理' },
                      { value: '特殊', label: '特殊' },
                      { value: '变化', label: '变化' },
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat.value}
                      type="button"
                      onClick={() => setCategoryFilter(cat.value)}
                      className={`h-9 rounded-full border text-xs font-semibold ${
                        categoryFilter === cat.value
                          ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </AndroidFilterSheet>
        </div>
      ) : (
        /* 过滤与排序栏：同行含 GlassSelect / GlassInput，全部玻璃控件统一 size="lg" (48px) */
        <div className="flex flex-col gap-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 p-3.5">
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[var(--dex-text-muted)]">
            <ListFilter className="size-3.5 shrink-0" />
            <span>筛选与排序（当前匹配 {rows.length} 项）</span>
            {isAllGamesView && mergedDuplicateCount > 0 && (
              <span className="font-normal text-[var(--dex-text-muted)]">
                · 已自动合并 <strong className="lg-num font-semibold">{mergedDuplicateCount}</strong> 条跨版本重复
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <GlassSelect
              label="按属性筛选"
              value={typeFilter}
              onValueChange={(v) => setTypeFilter(v ?? 'all')}
              options={[
                { value: 'all', label: '全部属性' },
                ...ALL_TYPES.map((t) => ({ value: t, label: t })),
              ]}
              className="w-full sm:w-44"
            />

            <GlassSelect
              label="按分类筛选"
              value={categoryFilter}
              onValueChange={(v) => setCategoryFilter(v ?? 'all')}
              options={[
                { value: 'all', label: '全部分类' },
                { value: '物理', label: '物理' },
                { value: '特殊', label: '特殊' },
                { value: '变化', label: '变化' },
              ]}
              className="w-full sm:w-40"
            />

            <div className="flex w-full min-w-0 flex-1 flex-col gap-2 sm:min-w-[180px]">
              <label
                htmlFor="move-keyword-input"
                className="text-sm font-medium text-neutral-900 dark:text-white"
              >
                搜索招式名称
              </label>
              <GlassInput
                id="move-keyword-input"
                size="lg"
                value={keyword}
                onValueChange={(next) => setKeyword(next)}
                placeholder="输入招式名或备注…"
                clearLabel="清除招式搜索词"
                start={<Search className="size-4" />}
                className="w-full"
              />
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-neutral-900 dark:text-white">排序</span>
              <GlassButtonGroup size="lg" material="clear" aria-label="招式排序方式">
                {(
                  [
                    { key: 'level' as const, label: method === 'levelUp' ? '等级' : '编号' },
                    { key: 'type' as const, label: '属性' },
                    { key: 'category' as const, label: '分类' },
                    { key: 'power' as const, label: '威力' },
                    { key: 'accuracy' as const, label: isCooldownCol ? '冷却' : '命中' },
                  ] as const
                ).map((item) => {
                  const active = sortKey === item.key
                  return (
                    <GlassButtonGroupItem
                      key={item.key}
                      onClick={() => handleSortClick(item.key)}
                      aria-pressed={active}
                      className={
                        active
                          ? 'bg-sky-600/15 font-bold text-sky-800 dark:bg-sky-400/20 dark:text-sky-200'
                          : ''
                      }
                    >
                      <span>{item.label}</span>
                      {active && (sortAsc ? <ArrowUp /> : <ArrowDown />)}
                    </GlassButtonGroupItem>
                  )
                })}
              </GlassButtonGroup>
            </div>
          </div>
        </div>
      )}

      {/* 招式表 */}
      {rows.length > 0 ? (
        <div className="dex-table-scroll dex-scroll rounded-2xl border border-[var(--dex-border)]">
          <table className="w-full min-w-[600px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/80 text-xs font-semibold text-[var(--dex-text-muted)]">
                <th className="px-3 py-2.5 whitespace-nowrap">{firstColHeader}</th>
                <th className="px-3 py-2.5">招式名称</th>
                <th className="px-3 py-2.5 whitespace-nowrap">属性</th>
                <th className="px-3 py-2.5 whitespace-nowrap">分类</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap">威力</th>
                {isCooldownCol ? (
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">发动时间</th>
                ) : (
                  <>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">命中</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">PP</th>
                  </>
                )}
                {(method === 'egg' || method === 'all') && (
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">操作</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--dex-border)]">
              {rows.map((row) => {
                const { move, source } = row
                const handleOpenMove = () => {
                  openMove(move.moveId ?? move.name, { gen: selectedGen })
                }
                const showCleanExtraInName =
                  Boolean(row.cleanExtra) &&
                  (source === 'levelUp' ||
                    source === 'preEvo' ||
                    (source === 'tm' && row.tmRefs.length > 0))
                const showMixedCooldownNote = !isCooldownCol && Boolean(row.cooldown)

                return (
                  <tr
                    key={row.key}
                    onClick={handleOpenMove}
                    className="cursor-pointer bg-[var(--dex-panel-bg)] hover:bg-[var(--dex-panel-subtle)]/55"
                  >
                    <td className="lg-num px-3 py-2.5 text-xs whitespace-nowrap text-[var(--dex-text-muted)]">
                      {renderFirstColumn(row)}
                    </td>
                    <td className="px-3 py-2.5 text-sm font-semibold text-[var(--dex-text)]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleOpenMove()
                          }}
                          className="cursor-pointer text-left underline decoration-[var(--dex-text-muted)]/45 decoration-dotted underline-offset-4 hover:text-sky-700 hover:decoration-sky-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:hover:text-sky-300"
                          title={`查看「${move.name}」招式百科`}
                        >
                          {move.name}
                        </button>
                        {isAllGamesView &&
                          row.games.map((gameKey) => {
                            const meta = getMoveGameMeta(gameKey)
                            return (
                              <span
                                key={gameKey}
                                title={meta.label}
                                className={`inline-flex shrink-0 rounded-full border px-1.5 py-0 text-[10px] font-semibold ${meta.badgeClass}`}
                              >
                                {meta.shortLabel}
                              </span>
                            )
                          })}
                        {source === 'preEvo' && (
                          <span className="inline-flex shrink-0 rounded-full border border-amber-400/90 bg-amber-100 px-1.5 py-0 text-[10px] font-semibold text-amber-900 dark:border-amber-500/50 dark:bg-amber-950/70 dark:text-amber-200">
                            进化前
                          </span>
                        )}
                        {showMixedCooldownNote && (
                          <span className="lg-num inline-flex shrink-0 rounded-full border border-emerald-300/80 bg-emerald-50/85 px-1.5 py-0 text-[10px] font-medium text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-200">
                            发动 {row.cooldown}
                          </span>
                        )}
                        {showCleanExtraInName && (
                          <span className="text-[11px] font-normal text-[var(--dex-text-muted)]">
                            {row.cleanExtra}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <TypeBadge type={String(move.type || '一般')} size="sm" />
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${getCategoryStyle(
                          move.category || '',
                        )}`}
                      >
                        {move.category || '—'}
                      </span>
                    </td>
                    <td className="lg-num px-3 py-2.5 text-right text-xs font-medium text-[var(--dex-text)]">
                      {move.power || '—'}
                    </td>
                    {isCooldownCol ? (
                      <td className="lg-num px-3 py-2.5 text-right text-xs font-medium text-[var(--dex-text)]">
                        {row.cooldown || '—'}
                      </td>
                    ) : (
                      <>
                        <td className="lg-num px-3 py-2.5 text-right text-xs font-medium text-[var(--dex-text)]">
                          {move.accuracy || '—'}
                        </td>
                        <td className="lg-num px-3 py-2.5 text-right text-xs text-[var(--dex-text-muted)]">
                          {move.pp || '—'}
                        </td>
                      </>
                    )}
                    {(method === 'egg' || method === 'all') && (
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {source === 'egg' && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              navigate(
                                `/moves?mode=egg&target=${detail.paddedId}&gen=${selectedGen}&move=${encodeURIComponent(move.name)}`,
                              )
                            }}
                            className="inline-flex shrink-0 cursor-pointer items-center rounded-full border border-emerald-400/70 bg-emerald-50/80 px-2 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-200 dark:hover:bg-emerald-900/60"
                          >
                            找亲本
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-[var(--dex-border)] p-6 text-center text-sm text-[var(--dex-text-muted)]">
          {currentGenTotal === 0
            ? `第 ${selectedGen} 世代暂无此宝可梦的招式表数据。`
            : '当前筛选条件下没有匹配的招式，试试清空关键词或切换习得方式。'}
        </div>
      )}
    </div>
  )
}
