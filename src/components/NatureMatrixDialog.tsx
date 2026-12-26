import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Grid3x3,
  Info,
  Leaf,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react'
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog'
import { useTheme } from '@/hooks/useTheme'
import { ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT } from '@/lib/encyclopediaBridge'
import {
  COMMON_NATURE_NAME_SET,
  DEFAULT_NATURE_NAME,
  NATURE_STAT_LABELS,
  NATURE_STAT_ORDER,
  findNatureByStats,
  formatNatureEffectLabel,
  getCachedNaturesDataset,
  getConfusedBerryHint,
  getFallbackNaturesDataset,
  getFlavorInfoByStat,
  getMintForNature,
  getNatureByName,
  loadNaturesDataset,
  matchesMintQuery,
  matchesNatureQuery,
  type MintEntry,
  type NatureEntry,
  type NaturesDataset,
} from '@/lib/natures'

export interface OpenNatureMatrixOptions {
  selectedNature?: string
  onSelectNature?: (natureNameZh: string) => void
}

export interface NatureDialogContextValue {
  openNatureMatrix: (options?: OpenNatureMatrixOptions) => void
  closeNatureMatrix: () => void
}

interface InternalNatureDialogContextValue extends NatureDialogContextValue {
  isProvided: boolean
}

const NatureDialogContext = createContext<InternalNatureDialogContextValue>({
  openNatureMatrix: () => {},
  closeNatureMatrix: () => {},
  isProvided: false,
})

export function useNatureDialog(): NatureDialogContextValue {
  const { openNatureMatrix, closeNatureMatrix } = useContext(NatureDialogContext)
  return useMemo(
    () => ({ openNatureMatrix, closeNatureMatrix }),
    [openNatureMatrix, closeNatureMatrix],
  )
}

/** 供局部兜底判断外层是否已挂载全局 NatureDialogProvider */
export function useHasNatureDialogProvider(): boolean {
  return useContext(NatureDialogContext).isProvided
}

export interface NatureMatrixDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  selectedNature?: string
  onSelectNature?: (natureNameZh: string) => void
}

type MatrixViewMode = 'matrix' | 'mints'

export function NatureMatrixDialog({
  open,
  onOpenChange,
  selectedNature,
  onSelectNature,
}: NatureMatrixDialogProps) {
  const { isDark } = useTheme()
  const [dataset, setDataset] = useState<NaturesDataset>(
    () => getCachedNaturesDataset() ?? getFallbackNaturesDataset(),
  )
  const [searchQuery, setSearchQuery] = useState('')
  const [viewMode, setViewMode] = useState<MatrixViewMode>('matrix')
  const [lockedNatureName, setLockedNatureName] = useState<string>(
    selectedNature || DEFAULT_NATURE_NAME,
  )
  const [hoveredNatureName, setHoveredNatureName] = useState<string | null>(null)

  const dialogOptics = useMemo(
    () => ({
      tintColor: isDark ? '#1a202c' : '#ffffff',
    }),
    [isDark],
  )

  // 打开弹窗时同步初始性格并后台加载权威 /data/natures.json
  useEffect(() => {
    if (!open) return
    const resolved = getNatureByName(
      selectedNature,
      getCachedNaturesDataset() ?? getFallbackNaturesDataset(),
    )
    setLockedNatureName(resolved?.nameZh ?? DEFAULT_NATURE_NAME)
    setHoveredNatureName(null)
    setSearchQuery('')
    setViewMode('matrix')

    let cancelled = false
    void loadNaturesDataset()
      .then((loaded) => {
        if (!cancelled) setDataset(loaded)
      })
      .catch(() => {
        // 加载失败时静默沿用与 natures.json 一致的内置兜底数据
      })
    return () => {
      cancelled = true
    }
  }, [open, selectedNature])

  const trimmedQuery = searchQuery.trim()

  const matchedNatureNames = useMemo(() => {
    const matched = new Set<string>()
    for (const n of dataset.natures) {
      if (matchesNatureQuery(n, trimmedQuery, dataset)) {
        matched.add(n.nameZh)
      }
    }
    return matched
  }, [dataset, trimmedQuery])

  const filteredMints = useMemo<MintEntry[]>(() => {
    if (!trimmedQuery) return dataset.mints
    return dataset.mints.filter((m) => matchesMintQuery(m, trimmedQuery))
  }, [dataset, trimmedQuery])

  const activeNature: NatureEntry = useMemo(() => {
    const targetName = hoveredNatureName ?? lockedNatureName
    return (
      getNatureByName(targetName, dataset) ??
      getNatureByName(DEFAULT_NATURE_NAME, dataset) ??
      dataset.natures[0]
    )
  }, [hoveredNatureName, lockedNatureName, dataset])

  const lockedNature: NatureEntry = useMemo(() => {
    return (
      getNatureByName(lockedNatureName, dataset) ??
      getNatureByName(DEFAULT_NATURE_NAME, dataset) ??
      dataset.natures[0]
    )
  }, [lockedNatureName, dataset])

  const activeMint = useMemo(
    () => getMintForNature(activeNature, dataset),
    [activeNature, dataset],
  )

  const berryHint = useMemo(
    () => getConfusedBerryHint(activeNature, dataset),
    [activeNature, dataset],
  )

  const isSelectMode = Boolean(onSelectNature)

  const handleApplyAndClose = useCallback(
    (natureNameZh: string) => {
      onSelectNature?.(natureNameZh)
      onOpenChange(false)
    },
    [onSelectNature, onOpenChange],
  )

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && trimmedQuery) {
      const firstMatch = dataset.natures.find((n) => matchedNatureNames.has(n.nameZh))
      if (firstMatch) {
        setLockedNatureName(firstMatch.nameZh)
        setHoveredNatureName(null)
      }
    }
  }

  return (
    <GlassDialog open={open} onOpenChange={onOpenChange}>
      <GlassDialogContent
        tint={isDark ? 0.86 : 0.94}
        optics={dialogOptics}
        className={`w-[min(58rem,calc(100%-1.5rem))] ${isDark ? 'text-white' : 'text-neutral-900'}`}
      >
        <GlassDialogTitle className="flex flex-wrap items-center gap-2 text-neutral-900 dark:text-white">
          <Grid3x3 className="size-5 shrink-0 text-sky-600 dark:text-sky-400" />
          <span>性格与薄荷 5×5 反查矩阵</span>
          <span className="rounded-full border border-neutral-300 bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700 dark:border-white/15 dark:bg-white/10 dark:text-slate-200">
            25 性格 · 21 薄荷
          </span>
          {isSelectMode && (
            <span className="rounded-full border border-sky-300/90 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-800 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200">
              点击采用可回填能力计算
            </span>
          )}
        </GlassDialogTitle>

        <GlassDialogDescription className="text-neutral-600 dark:text-slate-300">
          纵轴（行）提升能力 +10%，横轴（列）降低能力 -10%，对角线为 5 种中性性格（统一对应认真薄荷）。
        </GlassDialogDescription>

        {/* 搜索筛选与视图切换条 */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative flex min-w-[14rem] flex-1 items-center">
            <Search className="pointer-events-none absolute left-3 size-4 text-neutral-400 dark:text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="搜性格 / 英文 / 薄荷 / 口味（辣酸涩苦甜）/ 混乱果（勿花果…）"
              aria-label="筛选性格、薄荷、口味或混乱树果"
              className="h-9 w-full rounded-full border border-neutral-300 bg-white/85 pr-16 pl-9 text-xs text-neutral-900 outline-none placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] dark:border-white/15 dark:bg-white/10 dark:text-white dark:placeholder:text-slate-400"
            />
            {trimmedQuery && (
              <div className="absolute right-2 flex items-center gap-1">
                <span className="lg-num rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-500/20 dark:text-sky-200">
                  {viewMode === 'matrix'
                    ? `${matchedNatureNames.size}/25`
                    : `${filteredMints.length}/21`}
                </span>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="清空搜索"
                  className="flex size-5 cursor-pointer items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-200/80 hover:text-neutral-800 dark:text-slate-300 dark:hover:bg-white/15 dark:hover:text-white"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            )}
          </div>

          <div
            role="tablist"
            aria-label="性格矩阵与薄荷视图切换"
            className="inline-flex rounded-full border border-neutral-300/90 bg-neutral-100/90 p-0.5 dark:border-white/15 dark:bg-white/10"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'matrix'}
              onClick={() => setViewMode('matrix')}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                viewMode === 'matrix'
                  ? 'bg-white text-neutral-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-neutral-600 hover:text-neutral-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <Grid3x3 className="size-3.5" />
              <span>5×5 性格矩阵</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'mints'}
              onClick={() => setViewMode('mints')}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                viewMode === 'mints'
                  ? 'bg-white text-neutral-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-neutral-600 hover:text-neutral-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <Leaf className="size-3.5" />
              <span>21 种薄荷速查</span>
            </button>
          </div>
        </div>

        {/* 主体可滚动内容区 */}
        <div className="dex-scroll flex min-h-0 max-h-[64vh] flex-col gap-3.5 overflow-y-auto pr-1">
          {viewMode === 'matrix' ? (
            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
              {/* 左侧：5×5 反查矩阵 */}
              <div className="dex-scroll overflow-x-auto rounded-2xl border border-neutral-200/90 bg-white/85 p-3 dark:border-white/12 dark:bg-white/[0.05]">
                <div
                  className="grid min-w-[430px] grid-cols-[4.5rem_repeat(5,minmax(0,1fr))] gap-1.5"
                  onMouseLeave={() => setHoveredNatureName(null)}
                >
                  {/* 左上角轴向图例 */}
                  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-neutral-300/90 bg-neutral-50/90 px-1 py-1.5 text-[10px] font-semibold leading-tight text-neutral-600 dark:border-white/15 dark:bg-white/[0.04] dark:text-slate-300">
                    <span className="inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400">
                      <ArrowUp className="size-2.5" />
                      行 +10%
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-sky-600 dark:text-sky-400">
                      <ArrowDown className="size-2.5" />
                      列 -10%
                    </span>
                  </div>

                  {/* 列头：降低能力 -10% 与讨厌口味/混乱果 */}
                  {NATURE_STAT_ORDER.map((downStat) => {
                    const fInfo = getFlavorInfoByStat(downStat, dataset)
                    const isColActive = activeNature.decreasedStat === downStat
                    return (
                      <div
                        key={`col-${downStat}`}
                        className={`flex flex-col items-center justify-center rounded-xl border px-1 py-1.5 text-center transition-colors ${
                          isColActive
                            ? 'border-sky-400 bg-sky-50/95 text-sky-900 dark:border-sky-400/70 dark:bg-sky-500/20 dark:text-sky-100'
                            : 'border-neutral-200/80 bg-neutral-50/80 text-neutral-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200'
                        }`}
                      >
                        <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-sky-700 dark:text-sky-300">
                          <ArrowDown className="size-3" />
                          {NATURE_STAT_LABELS[downStat]}
                        </span>
                        {fInfo && (
                          <span className="mt-0.5 text-[10px] text-neutral-500 dark:text-slate-400">
                            厌{fInfo.flavor}·{fInfo.confusedBerry}
                          </span>
                        )}
                      </div>
                    )
                  })}

                  {/* 5×5 数据行 */}
                  {NATURE_STAT_ORDER.map((upStat) => {
                    const rowFlavor = getFlavorInfoByStat(upStat, dataset)
                    const isRowActive = activeNature.increasedStat === upStat
                    return (
                      <div key={`row-${upStat}`} className="contents">
                        {/* 行头：提升能力 +10% 与喜好口味 */}
                        <div
                          className={`flex flex-col items-center justify-center rounded-xl border px-1 py-1.5 text-center transition-colors ${
                            isRowActive
                              ? 'border-rose-400 bg-rose-50/95 text-rose-900 dark:border-rose-400/70 dark:bg-rose-500/20 dark:text-rose-100'
                              : 'border-neutral-200/80 bg-neutral-50/80 text-neutral-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200'
                          }`}
                        >
                          <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-rose-600 dark:text-rose-300">
                            <ArrowUp className="size-3" />
                            {NATURE_STAT_LABELS[upStat]}
                          </span>
                          {rowFlavor && (
                            <span className="mt-0.5 text-[10px] text-neutral-500 dark:text-slate-400">
                              喜{rowFlavor.flavor}味
                            </span>
                          )}
                        </div>

                        {/* 5 个性格单元格 */}
                        {NATURE_STAT_ORDER.map((downStat) => {
                          const cellNature = findNatureByStats(upStat, downStat, dataset)
                          if (!cellNature) return <div key={`${upStat}-${downStat}`} />

                          const isDiagonal = upStat === downStat
                          const isLocked = lockedNature.nameZh === cellNature.nameZh
                          const isHovered = hoveredNatureName === cellNature.nameZh
                          const isMatch = matchedNatureNames.has(cellNature.nameZh)
                          const isDimmed = trimmedQuery.length > 0 && !isMatch
                          const isPopular = COMMON_NATURE_NAME_SET.has(cellNature.nameZh)

                          return (
                            <button
                              key={cellNature.id}
                              type="button"
                              onMouseEnter={() => setHoveredNatureName(cellNature.nameZh)}
                              onFocus={() => setHoveredNatureName(cellNature.nameZh)}
                              onClick={() => {
                                setLockedNatureName(cellNature.nameZh)
                                setHoveredNatureName(null)
                              }}
                              onDoubleClick={() => {
                                if (isSelectMode) {
                                  handleApplyAndClose(cellNature.nameZh)
                                }
                              }}
                              aria-pressed={isLocked}
                              title={`${cellNature.nameZh}（${cellNature.nameEn}） · ${formatNatureEffectLabel(cellNature)}`}
                              className={`group relative flex min-h-[3.35rem] cursor-pointer flex-col items-center justify-center rounded-xl border px-1 py-1.5 text-center transition-all outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#3291FF] ${
                                isLocked
                                  ? 'border-sky-500 bg-sky-500/15 ring-1 ring-sky-500/50 dark:border-sky-400 dark:bg-sky-400/20 dark:ring-sky-400/50'
                                  : isHovered
                                    ? 'border-neutral-400 bg-neutral-100 dark:border-white/40 dark:bg-white/15'
                                    : trimmedQuery && isMatch
                                      ? 'border-amber-400 bg-amber-50/90 dark:border-amber-400/70 dark:bg-amber-500/15'
                                      : isDiagonal
                                        ? 'border-dashed border-neutral-300/90 bg-neutral-100/75 hover:border-neutral-400 dark:border-white/20 dark:bg-white/[0.04] dark:hover:border-white/35'
                                        : 'border-neutral-200/90 bg-white/90 hover:border-neutral-300 dark:border-white/10 dark:bg-white/[0.06] dark:hover:border-white/25'
                              } ${isDimmed ? 'opacity-30' : 'opacity-100'}`}
                            >
                              {/* 选中勾选或常用实战小圆点 */}
                              {isLocked ? (
                                <span
                                  aria-hidden="true"
                                  className="absolute top-1 right-1 flex size-3.5 items-center justify-center rounded-full bg-sky-600 text-white dark:bg-sky-400 dark:text-slate-950"
                                >
                                  <Check className="size-2.5 stroke-[3]" />
                                </span>
                              ) : isPopular ? (
                                <span
                                  aria-hidden="true"
                                  title="常用实战性格"
                                  className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-amber-500/85 dark:bg-amber-400/90"
                                />
                              ) : null}

                              <span
                                className={`text-xs font-bold leading-tight ${
                                  isLocked
                                    ? 'text-sky-900 dark:text-sky-100'
                                    : 'text-neutral-900 dark:text-white'
                                }`}
                              >
                                {cellNature.nameZh}
                              </span>
                              <span className="mt-0.5 max-w-full truncate text-[10px] leading-none text-neutral-500 dark:text-slate-400">
                                {isDiagonal ? '中性' : cellNature.nameEn}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    )
                  })}
                </div>

                {/* 矩阵图例脚标 */}
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200/80 pt-2 text-[11px] text-neutral-500 dark:border-white/10 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center gap-1">
                      <span className="inline-block size-2 rounded-full bg-amber-500/85" />
                      常用实战性格
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="inline-block size-2.5 rounded border border-dashed border-neutral-400" />
                      对角线中性性格
                    </span>
                  </div>
                  <span>{isSelectMode ? '悬停预览 · 单击锁定 · 双击直接采用' : '悬停预览 · 单击锁定详情'}</span>
                </div>
              </div>

              {/* 右侧：当前性格实时联动详情卡 */}
              <div className="flex flex-col gap-3 rounded-2xl border border-neutral-200/90 bg-white/85 p-3.5 dark:border-white/12 dark:bg-white/[0.06]">
                {/* 性格名称与三语 */}
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-neutral-200/80 pb-2.5 dark:border-white/10">
                  <div className="flex flex-col gap-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-lg font-extrabold text-neutral-900 dark:text-white">
                        {activeNature.nameZh}
                      </span>
                      {hoveredNatureName && hoveredNatureName !== lockedNature.nameZh && (
                        <span className="rounded-full bg-neutral-200/90 px-2 py-0.5 text-[10px] font-medium text-neutral-600 dark:bg-white/12 dark:text-slate-300">
                          预览中
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-neutral-500 dark:text-slate-400">
                      {activeNature.nameJa} · {activeNature.nameEn}
                    </p>
                  </div>

                  {/* 能力修正徽章 */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeNature.isNeutral ? (
                      <span className="rounded-full border border-neutral-300 bg-neutral-100 px-2.5 py-0.5 text-xs font-semibold text-neutral-700 dark:border-white/15 dark:bg-white/10 dark:text-slate-200">
                        中性 · 全项 1.0×
                      </span>
                    ) : (
                      <>
                        {activeNature.increasedStat && (
                          <span className="inline-flex items-center gap-0.5 rounded-full border border-rose-300/90 bg-rose-50 px-2 py-0.5 text-xs font-bold text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/20 dark:text-rose-200">
                            <ArrowUp className="size-3" />
                            {NATURE_STAT_LABELS[activeNature.increasedStat]} +10%
                          </span>
                        )}
                        {activeNature.decreasedStat && (
                          <span className="inline-flex items-center gap-0.5 rounded-full border border-sky-300/90 bg-sky-50 px-2 py-0.5 text-xs font-bold text-sky-700 dark:border-sky-500/40 dark:bg-sky-500/20 dark:text-sky-200">
                            <ArrowDown className="size-3" />
                            {NATURE_STAT_LABELS[activeNature.decreasedStat]} -10%
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* 对应薄荷信息 */}
                <section className="flex flex-col gap-1.5 rounded-xl border border-emerald-200/90 bg-emerald-50/75 p-3 dark:border-emerald-500/30 dark:bg-emerald-950/35">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-900 dark:text-emerald-200">
                      <Leaf className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                      对应薄荷：{activeNature.mintNameZh}
                    </span>
                    {activeMint && (
                      <span className="text-[11px] font-medium text-emerald-700/90 dark:text-emerald-300/90">
                        {activeMint.nameEn}
                      </span>
                    )}
                  </div>
                  {activeMint && (
                    <>
                      <p className="text-[11px] text-emerald-800/80 dark:text-emerald-200/80">
                        日文名：{activeMint.nameJa}
                      </p>
                      <p className="text-xs leading-relaxed text-emerald-950 dark:text-emerald-100">
                        {activeMint.description}
                      </p>
                      {activeMint.correspondingNatures.length > 1 && (
                        <p className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                          统一覆盖 5 种中性性格：{activeMint.correspondingNatures.join(' / ')}
                        </p>
                      )}
                    </>
                  )}
                </section>

                {/* 口味与半血混乱树果实战避坑 */}
                <section
                  className={`flex flex-col gap-2 rounded-xl border p-3 ${
                    berryHint.isNeutral
                      ? 'border-sky-200/90 bg-sky-50/75 dark:border-sky-500/30 dark:bg-sky-950/35'
                      : 'border-amber-300/90 bg-amber-50/85 dark:border-amber-500/35 dark:bg-amber-950/35'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    {berryHint.isNeutral ? (
                      <>
                        <ShieldCheck className="size-4 shrink-0 text-sky-600 dark:text-sky-400" />
                        <span className="text-sky-950 dark:text-sky-100">
                          树果口味安全 · 吃任意半血果不混乱
                        </span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                        <span className="text-amber-950 dark:text-amber-100">
                          混乱树果预警：勿携带【{berryHint.confusedBerry}】
                        </span>
                      </>
                    )}
                  </div>

                  {!berryHint.isNeutral && (
                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      <span className="rounded-full border border-emerald-300/80 bg-white/80 px-2 py-0.5 font-medium text-emerald-800 dark:border-emerald-500/40 dark:bg-white/10 dark:text-emerald-200">
                        喜好口味：{berryHint.favoriteFlavor}味
                      </span>
                      <span className="rounded-full border border-rose-300/80 bg-white/80 px-2 py-0.5 font-medium text-rose-800 dark:border-rose-500/40 dark:bg-white/10 dark:text-rose-200">
                        讨厌口味：{berryHint.dislikedFlavor}味
                      </span>
                      {berryHint.berryEn && (
                        <span className="rounded-full border border-amber-300/80 bg-white/80 px-2 py-0.5 font-medium text-amber-900 dark:border-amber-500/40 dark:bg-white/10 dark:text-amber-200">
                          {berryHint.confusedBerry}（{berryHint.berryEn}）
                        </span>
                      )}
                    </div>
                  )}

                  <p className="text-xs leading-relaxed text-neutral-800 dark:text-slate-200">
                    {berryHint.summary}
                  </p>
                </section>

                {/* 薄荷机制防坑贴士 */}
                <div className="mt-auto flex items-start gap-2 rounded-xl border border-neutral-200/85 bg-neutral-50/90 px-3 py-2 text-[11px] leading-relaxed text-neutral-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300">
                  <Info className="mt-0.5 size-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                  <span>{dataset.mintNote}</span>
                </div>
              </div>
            </div>
          ) : (
            /* 21 种薄荷速查表视图 */
            <div className="flex flex-col gap-2.5">
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200/90 bg-emerald-50/75 px-3 py-2 text-xs text-emerald-950 dark:border-emerald-500/30 dark:bg-emerald-950/35 dark:text-emerald-100">
                <Sparkles className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>
                  共 21 种薄荷（20 种能力修正薄荷 + 1 种「认真薄荷」统一覆盖 5 种中性性格）。点击任意薄荷可回到 5×5 矩阵定位对应性格。
                </span>
              </div>

              {filteredMints.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-neutral-300 p-6 text-center text-xs text-neutral-500 dark:border-white/15 dark:text-slate-400">
                  未找到与“{trimmedQuery}”匹配的薄荷。
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredMints.map((mint) => {
                    const isSelectedMint = lockedNature.mintNameZh === mint.nameZh
                    return (
                      <button
                        key={mint.nameZh}
                        type="button"
                        onClick={() => {
                          const targetNature = mint.correspondingNatures.includes(lockedNature.nameZh)
                            ? lockedNature.nameZh
                            : mint.correspondingNatures[0] ?? DEFAULT_NATURE_NAME
                          setLockedNatureName(targetNature)
                          setHoveredNatureName(null)
                          setViewMode('matrix')
                        }}
                        className={`flex cursor-pointer flex-col gap-1.5 rounded-2xl border p-3 text-left transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#3291FF] ${
                          isSelectedMint
                            ? 'border-emerald-500 bg-emerald-50/90 dark:border-emerald-400/70 dark:bg-emerald-500/15'
                            : 'border-neutral-200/90 bg-white/85 hover:border-emerald-400 hover:bg-emerald-50/45 dark:border-white/12 dark:bg-white/[0.05] dark:hover:border-emerald-400/50 dark:hover:bg-white/[0.09]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-neutral-900 dark:text-white">
                            <Leaf className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            {mint.nameZh}
                          </span>
                          {mint.increasedStat && mint.decreasedStat ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold">
                              <span className="text-rose-600 dark:text-rose-300">
                                ↑{NATURE_STAT_LABELS[mint.increasedStat]}
                              </span>
                              <span className="text-sky-600 dark:text-sky-300">
                                ↓{NATURE_STAT_LABELS[mint.decreasedStat]}
                              </span>
                            </span>
                          ) : (
                            <span className="rounded-full bg-neutral-200/90 px-2 py-0.5 text-[10px] font-semibold text-neutral-700 dark:bg-white/12 dark:text-slate-200">
                              中性 1.0×
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-neutral-500 dark:text-slate-400">
                          {mint.nameJa} · {mint.nameEn}
                        </p>
                        <p className="text-xs leading-relaxed text-neutral-700 dark:text-slate-200">
                          {mint.description}
                        </p>
                        <div className="mt-auto flex flex-wrap gap-1 pt-1">
                          {mint.correspondingNatures.map((natName) => (
                            <span
                              key={natName}
                              className="rounded-full border border-neutral-300/80 bg-neutral-100/90 px-2 py-0.5 text-[10px] font-medium text-neutral-700 dark:border-white/15 dark:bg-white/10 dark:text-slate-200"
                            >
                              {natName}
                            </span>
                          ))}
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {/* 数据溯源角标 */}
          <div className="px-1 text-[11px] text-neutral-500 dark:text-slate-400">
            数据源自本地神奇宝贝百科离线归档（{dataset.archiveDate}），覆盖全世代 25 性格、21 薄荷与 5 种半血混乱果规则。
          </div>
        </div>

        <GlassDialogFooter>
          <GlassDialogClose>关闭</GlassDialogClose>
          {isSelectMode && (
            <GlassDialogClose
              variant="solid"
              onClick={() => onSelectNature?.(lockedNature.nameZh)}
            >
              采用「{lockedNature.nameZh}」
            </GlassDialogClose>
          )}
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}

export function NatureDialogProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [selectedNature, setSelectedNature] = useState<string | undefined>(undefined)
  const onSelectRef = useRef<((natureNameZh: string) => void) | undefined>(undefined)
  const [hasSelectCallback, setHasSelectCallback] = useState(false)

  const openNatureMatrix = useCallback((options?: OpenNatureMatrixOptions) => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent<{ kind: 'nature' }>(ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT, {
          detail: { kind: 'nature' },
        }),
      )
    }
    setSelectedNature(options?.selectedNature)
    onSelectRef.current = options?.onSelectNature
    setHasSelectCallback(Boolean(options?.onSelectNature))
    setOpen(true)
  }, [])

  const closeNatureMatrix = useCallback(() => {
    setOpen(false)
  }, [])

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    setOpen(nextOpen)
  }, [])

  const handleSelectNature = useCallback((natureNameZh: string) => {
    onSelectRef.current?.(natureNameZh)
  }, [])

  // 与特性/招式百科弹窗保持双向对称互斥，防止多层弹窗叠加
  useEffect(() => {
    const onActiveChanged = (e: Event) => {
      const custom = e as CustomEvent<{ kind?: string }>
      if (custom.detail?.kind && custom.detail.kind !== 'nature') {
        setOpen(false)
      }
    }
    window.addEventListener(ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT, onActiveChanged)
    return () => {
      window.removeEventListener(ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT, onActiveChanged)
    }
  }, [])

  const contextValue = useMemo<InternalNatureDialogContextValue>(
    () => ({
      openNatureMatrix,
      closeNatureMatrix,
      isProvided: true,
    }),
    [openNatureMatrix, closeNatureMatrix],
  )

  return (
    <NatureDialogContext.Provider value={contextValue}>
      {children}
      <NatureMatrixDialog
        open={open}
        onOpenChange={handleOpenChange}
        selectedNature={selectedNature}
        onSelectNature={hasSelectCallback ? handleSelectNature : undefined}
      />
    </NatureDialogContext.Provider>
  )
}
