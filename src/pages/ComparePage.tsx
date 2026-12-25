import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowLeftRight, Search, Trash2, X } from 'lucide-react'
import { GlassButton } from '@/components/liquid-glass'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { useAbilityDialog } from '@/components/AbilityDetailDialog'
import { AudioControls } from '@/components/AudioControls'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { useTrainerProgress } from '@/hooks/useTrainerProgress'
import { loadPokemonDetail } from '@/lib/dataLoader'
import { ALL_TYPES, getEffectivenessStyle, getTypeStyle } from '@/lib/typeColors'
import type { PokemonDetail, PokemonIndexItem } from '@/types/pokemon'

interface ComparePageProps {
  items: PokemonIndexItem[]
}

const STAT_META = [
  { key: 'hp', label: 'HP' },
  { key: 'atk', label: '攻击' },
  { key: 'def', label: '防御' },
  { key: 'spa', label: '特攻' },
  { key: 'spd', label: '特防' },
  { key: 'spe', label: '速度' },
] as const

const FEATURED_IDS = [1, 4, 7, 25, 94, 133, 149, 150, 248, 384, 445, 448, 658, 700, 778, 887, 906, 1007, 1008, 1025]

interface SlotPickerProps {
  slotLabel: string
  selectedId: number | null
  items: PokemonIndexItem[]
  onSelect: (id: number | null) => void
}

function SlotPicker({ slotLabel, selectedId, items, onSelect }: SlotPickerProps) {
  const [query, setQuery] = useState('')
  const selected = useMemo(
    () => (selectedId ? items.find((p) => p.id === selectedId) ?? null : null),
    [items, selectedId],
  )

  const matched = useMemo(() => {
    const q = query.trim().toLowerCase()
    const qDigits = q.replace(/^#/, '')
    if (!q) return []
    return items
      .filter(
        (p) =>
          p.nameZh.toLowerCase().includes(q) ||
          p.nameEn.toLowerCase().includes(q) ||
          p.nameJa.toLowerCase().includes(q) ||
          p.paddedId.includes(qDigits) ||
          String(p.id) === qDigits,
      )
      .slice(0, 8)
  }, [items, query])

  const quickOptions = useMemo(() => {
    const featured = items.filter((p) => FEATURED_IDS.includes(p.id))
    const pool = featured.length > 0 ? featured : items.slice(0, 20)
    if (selected && !pool.some((p) => p.id === selected.id)) {
      return [
        { value: String(selected.id), label: `${selected.dexNumber} ${selected.nameZh}` },
        ...pool.map((p) => ({ value: String(p.id), label: `${p.dexNumber} ${p.nameZh}` })),
      ]
    }
    return pool.map((p) => ({ value: String(p.id), label: `${p.dexNumber} ${p.nameZh}` }))
  }, [items, selected])

  return (
    <div className="flex flex-col gap-2.5 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold tracking-wider text-[var(--dex-text-muted)]">
          {slotLabel}
        </span>
        {selected && (
          <button
            type="button"
            onClick={() => onSelect(null)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-xs text-[var(--dex-text-muted)] hover:bg-black/5 hover:text-[var(--dex-text)] dark:hover:bg-white/5"
          >
            <X className="size-3" />
            清除
          </button>
        )}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索中文 / 英文 / 编号选择"
            aria-label={`${slotLabel}搜索宝可梦`}
            className="h-12 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-4 pl-10 text-sm outline-none placeholder:text-[var(--dex-text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
          />
        </div>

        <GlassSelect
          label={`${slotLabel}快捷选择`}
          placeholder="热门快捷选"
          options={quickOptions}
          value={selectedId ? String(selectedId) : null}
          onValueChange={(val) => onSelect(val ? Number(val) : null)}
          className="w-full sm:w-44 [&>*:first-child]:sr-only"
        />
      </div>

      {matched.length > 0 && (
        <ul className="flex flex-col divide-y divide-[var(--dex-border)]/70 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]">
          {matched.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => {
                  onSelect(p.id)
                  setQuery('')
                }}
                className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-black/5 dark:hover:bg-white/5"
              >
                <span className="truncate font-medium">
                  <span className="lg-num mr-1.5 font-mono text-xs text-[var(--dex-text-muted)]">
                    {p.dexNumber}
                  </span>
                  {p.nameZh}
                  <span className="ml-1.5 text-xs text-[var(--dex-text-muted)]">{p.nameEn}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  {p.types.map((t) => (
                    <TypeBadge key={t} type={t} size="sm" />
                  ))}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function ComparePage({ items }: ComparePageProps) {
  const { compareIds, setCompareSlot, swapCompare, clearCompare } = useTrainerProgress()
  const { openAbility } = useAbilityDialog()
  const leftId = compareIds[0] ?? null
  const rightId = compareIds[1] ?? null

  const [leftDetail, setLeftDetail] = useState<PokemonDetail | null>(null)
  const [rightDetail, setRightDetail] = useState<PokemonDetail | null>(null)

  const leftIndex = useMemo(() => (leftId ? items.find((p) => p.id === leftId) ?? null : null), [items, leftId])
  const rightIndex = useMemo(() => (rightId ? items.find((p) => p.id === rightId) ?? null : null), [items, rightId])

  useEffect(() => {
    let cancelled = false
    if (!leftId) {
      setLeftDetail(null)
      return
    }
    void loadPokemonDetail(leftId)
      .then((d) => {
        if (!cancelled) setLeftDetail(d)
      })
      .catch(() => {
        if (!cancelled) setLeftDetail(null)
      })
    return () => {
      cancelled = true
    }
  }, [leftId])

  useEffect(() => {
    let cancelled = false
    if (!rightId) {
      setRightDetail(null)
      return
    }
    void loadPokemonDetail(rightId)
      .then((d) => {
        if (!cancelled) setRightDetail(d)
      })
      .catch(() => {
        if (!cancelled) setRightDetail(null)
      })
    return () => {
      cancelled = true
    }
  }, [rightId])

  const leftEff = leftDetail?.battle?.typeEffectivenessSets?.[0]?.multipliers ?? null
  const rightEff = rightDetail?.battle?.typeEffectivenessSets?.[0]?.multipliers ?? null

  const renderAbilitiesCell = (abilities: string[] | undefined, align: 'left' | 'right') => {
    const list = (abilities ?? []).filter(Boolean)
    if (list.length === 0) return '—'
    return (
      <div
        className={`flex flex-wrap gap-1.5 ${align === 'right' ? 'justify-end' : 'justify-start'}`}
      >
        {list.map((ab) => (
          <button
            key={ab}
            type="button"
            onClick={() => openAbility(ab)}
            className="cursor-pointer rounded-full border border-sky-300/80 bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-800 hover:bg-sky-100 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25"
            aria-label={`查看特性 ${ab} 详情`}
          >
            {ab}
          </button>
        ))}
      </div>
    )
  }

  const profileRows: Array<{ label: string; left: ReactNode; right: ReactNode }> = [
    { label: '全国编号', left: leftIndex?.dexNumber ?? '—', right: rightIndex?.dexNumber ?? '—' },
    { label: '首次登场', left: leftIndex?.originRegion ?? '—', right: rightIndex?.originRegion ?? '—' },
    { label: '分类', left: leftIndex?.category ?? '—', right: rightIndex?.category ?? '—' },
    {
      label: '特性',
      left: renderAbilitiesCell(leftIndex?.abilities, 'right'),
      right: renderAbilitiesCell(rightIndex?.abilities, 'left'),
    },
    { label: '身高', left: leftDetail?.profile?.height || '—', right: rightDetail?.profile?.height || '—' },
    { label: '体重', left: leftDetail?.profile?.weight || '—', right: rightDetail?.profile?.weight || '—' },
    { label: '捕获率', left: leftDetail?.profile?.catchRate || '—', right: rightDetail?.profile?.catchRate || '—' },
    {
      label: '性别比例',
      left: leftDetail?.profile?.genderRatio || '—',
      right: rightDetail?.profile?.genderRatio || '—',
    },
    {
      label: '蛋群',
      left: leftDetail?.profile?.eggGroups?.join(' / ') || '—',
      right: rightDetail?.profile?.eggGroups?.join(' / ') || '—',
    },
    {
      label: '孵化周期',
      left: leftDetail?.profile?.hatchCycles || '—',
      right: rightDetail?.profile?.hatchCycles || '—',
    },
    {
      label: '基础点数',
      left: leftDetail?.profile?.evYield || '—',
      right: rightDetail?.profile?.evYield || '—',
    },
    {
      label: '100级经验',
      left: leftDetail?.profile?.expAt100 || '—',
      right: rightDetail?.profile?.expAt100 || '—',
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      {/* 顶部操作栏（全部 size="lg" 统一 48px，独立间距 gap-2） */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4">
        <div className="flex items-center gap-3">
          <GlassButton asChild size="lg" icon={<ArrowLeft />} iconPosition="start">
            <Link to="/">返回图鉴</Link>
          </GlassButton>
          <div>
            <h1 className="text-lg font-bold tracking-tight sm:text-xl">双精灵对比分析</h1>
            <p className="text-xs text-[var(--dex-text-muted)]">
              并排比较种族值差值、18 属性防御弱点与基础档案
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <GlassButton
            size="lg"
            icon={<ArrowLeftRight />}
            iconPosition="start"
            disabled={!leftId || !rightId}
            onClick={swapCompare}
          >
            交换左右
          </GlassButton>
          <GlassButton
            size="lg"
            icon={<Trash2 />}
            iconPosition="start"
            disabled={!leftId && !rightId}
            onClick={clearCompare}
          >
            清空
          </GlassButton>
        </div>
      </div>

      {/* 左右选择器 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SlotPicker
          slotLabel="左侧宝可梦"
          selectedId={leftId}
          items={items}
          onSelect={(id) => setCompareSlot(0, id)}
        />
        <SlotPicker
          slotLabel="右侧宝可梦"
          selectedId={rightId}
          items={items}
          onSelect={(id) => setCompareSlot(1, id)}
        />
      </div>

      {/* 双立绘主卡 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {[
          { item: leftIndex, detail: leftDetail, sideLabel: '左侧' },
          { item: rightIndex, detail: rightDetail, sideLabel: '右侧' },
        ].map(({ item, detail, sideLabel }) => {
          if (!item) {
            return (
              <div
                key={sideLabel}
                className="flex min-h-60 flex-col items-center justify-center gap-2 rounded-3xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-6 text-center text-sm text-[var(--dex-text-muted)]"
              >
                <p className="font-medium text-[var(--dex-text)]">尚未选择{sideLabel}宝可梦</p>
                <p>在上方搜索框输入名称/编号，或从大厅卡片点击“对比”加入。</p>
              </div>
            )
          }

          const typeGlow = getTypeStyle(item.types[0] ?? '一般').softGlow
          const firstFlavor = detail?.distributions?.flavorTextsByGen?.[0]?.entries?.[0]?.text
          return (
            <section
              key={sideLabel}
              className="flex flex-col items-center gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-5 text-center"
              style={{
                backgroundImage: `radial-gradient(circle at 50% 25%, ${typeGlow}, transparent 65%)`,
              }}
            >
              <span className="lg-num text-xs font-bold tracking-widest text-[var(--dex-text-muted)]">
                {item.dexNumber} · {item.originRegion}
              </span>
              <MediaImage
                id={item.id}
                variant="artwork"
                alt={`${item.nameZh} 官方立绘`}
                className="size-44 sm:size-52"
                eager
                imgClassName="drop-shadow-[0_12px_18px_rgba(0,0,0,0.16)]"
              />
              <div>
                <Link
                  to={`/pokemon/${item.paddedId}`}
                  className="text-2xl font-bold hover:text-red-600 dark:hover:text-red-400"
                >
                  {item.nameZh}
                </Link>
                <p className="mt-0.5 text-xs text-[var(--dex-text-muted)]">
                  {item.nameJa} · {item.nameEn}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {item.types.map((t) => (
                  <TypeBadge key={t} type={t} />
                ))}
              </div>
              <AudioControls
                id={item.id}
                nameZh={item.nameZh}
                slug={item.slug}
                readText={firstFlavor ? `${item.nameZh}。${firstFlavor}` : undefined}
                showLegacy={false}
                size="sm"
              />
            </section>
          )
        })}
      </div>

      {/* 六维种族值差值对比 */}
      {(leftIndex || rightIndex) && (
        <section
          aria-label="六维种族值对比"
          className="rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-5"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold">六维种族值差值条</h2>
            <span className="lg-num text-xs text-[var(--dex-text-muted)]">
              总和：{leftIndex?.baseStats?.total ?? '—'} vs {rightIndex?.baseStats?.total ?? '—'}
              {leftIndex && rightIndex && (
                <strong className="ml-2 text-[var(--dex-text)]">
                  （左方{' '}
                  {leftIndex.baseStats.total - rightIndex.baseStats.total >= 0 ? '+' : ''}
                  {leftIndex.baseStats.total - rightIndex.baseStats.total}）
                </strong>
              )}
            </span>
          </div>

          <div className="flex flex-col gap-3">
            {STAT_META.map(({ key, label }) => {
              const lv = leftIndex?.baseStats?.[key] ?? 0
              const rv = rightIndex?.baseStats?.[key] ?? 0
              const diff = lv - rv
              const maxScale = 255
              const lPct = Math.min(100, (lv / maxScale) * 100)
              const rPct = Math.min(100, (rv / maxScale) * 100)

              return (
                <div
                  key={key}
                  className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-sm"
                >
                  {/* 左条（靠右增长） */}
                  <div className="flex items-center justify-end gap-2">
                    <span
                      className={`lg-num text-xs font-bold ${
                        leftIndex && rightIndex && diff > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-[var(--dex-text)]'
                      }`}
                    >
                      {leftIndex ? lv : '—'}
                    </span>
                    <div className="h-3 w-full max-w-[260px] overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
                      <div
                        className="ml-auto h-full rounded-full bg-sky-500"
                        style={{ width: `${lPct}%` }}
                      />
                    </div>
                  </div>

                  {/* 居中项目名与差值 */}
                  <div className="flex w-20 flex-col items-center text-center">
                    <span className="text-xs font-semibold text-[var(--dex-text)]">{label}</span>
                    {leftIndex && rightIndex && (
                      <span
                        className={`lg-num text-[10px] font-medium ${
                          diff > 0
                            ? 'text-sky-600 dark:text-sky-400'
                            : diff < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-[var(--dex-text-muted)]'
                        }`}
                      >
                        {diff === 0 ? '持平' : diff > 0 ? `左 +${diff}` : `右 +${Math.abs(diff)}`}
                      </span>
                    )}
                  </div>

                  {/* 右条 */}
                  <div className="flex items-center justify-start gap-2">
                    <div className="h-3 w-full max-w-[260px] overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
                      <div
                        className="h-full rounded-full bg-rose-500"
                        style={{ width: `${rPct}%` }}
                      />
                    </div>
                    <span
                      className={`lg-num text-xs font-bold ${
                        leftIndex && rightIndex && diff < 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-[var(--dex-text)]'
                      }`}
                    >
                      {rightIndex ? rv : '—'}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* 18 属性弱点对比 */}
      {(leftEff || rightEff) && (
        <section
          aria-label="18 属性防御弱点对比"
          className="rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-5"
        >
          <h2 className="mb-3 text-base font-bold">18 属性防御倍率对比</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-6">
            {ALL_TYPES.map((type) => {
              const lm = leftEff ? leftEff[type] : undefined
              const rm = rightEff ? rightEff[type] : undefined
              const lStyle = typeof lm === 'number' ? getEffectivenessStyle(lm) : null
              const rStyle = typeof rm === 'number' ? getEffectivenessStyle(rm) : null
              return (
                <div
                  key={type}
                  className="flex flex-col items-center gap-1.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] p-2.5"
                >
                  <TypeBadge type={type} size="sm" />
                  <div className="flex w-full items-center justify-between gap-1 text-[11px]">
                    <span
                      className={`lg-num flex-1 rounded-full px-1.5 py-0.5 text-center font-semibold ${
                        lStyle ? lStyle.className : 'opacity-40'
                      }`}
                    >
                      {lStyle ? lStyle.label : '—'}
                    </span>
                    <span className="text-[10px] opacity-40">vs</span>
                    <span
                      className={`lg-num flex-1 rounded-full px-1.5 py-0.5 text-center font-semibold ${
                        rStyle ? rStyle.className : 'opacity-40'
                      }`}
                    >
                      {rStyle ? rStyle.label : '—'}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* 基础档案对比表 */}
      {(leftIndex || rightIndex) && (
        <section
          aria-label="基础档案对比"
          className="rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-5"
        >
          <h2 className="mb-3 text-base font-bold">基础档案对照</h2>
          <div className="dex-table-scroll">
            <table className="w-full min-w-[520px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-[var(--dex-border)] text-xs text-[var(--dex-text-muted)]">
                  <th className="py-2 pr-3 text-right font-semibold">
                    {leftIndex?.nameZh ?? '左侧'}
                  </th>
                  <th className="w-28 py-2 text-center font-semibold">项目</th>
                  <th className="py-2 pl-3 text-left font-semibold">
                    {rightIndex?.nameZh ?? '右侧'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {profileRows.map((row) => (
                  <tr
                    key={row.label}
                    className="border-b border-[var(--dex-border)]/70 last:border-b-0"
                  >
                    <td className="py-2.5 pr-3 text-right text-xs sm:text-sm">{row.left}</td>
                    <td className="py-2.5 text-center text-xs font-semibold text-[var(--dex-text-muted)]">
                      {row.label}
                    </td>
                    <td className="py-2.5 pl-3 text-left text-xs sm:text-sm">{row.right}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
