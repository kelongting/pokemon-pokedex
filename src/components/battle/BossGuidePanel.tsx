import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CheckCircle2,
  ChevronDown,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Swords,
  X,
} from 'lucide-react'
import { AndroidFilterSheet } from '@/components/AndroidFilterSheet'
import { BadgeEmblem, TrainerPortrait } from '@/components/battle/AssetImage'
import { BossDetailDrawer } from '@/components/battle/BossDetailDrawer'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { useTheme } from '@/hooks/useTheme'
import { isAndroidApp } from '@/lib/platform'
import { GENERATIONS, getTypeStyle } from '@/lib/typeColors'
import type {
  BattleRosterEntry,
  BossBattlesDataset,
  BossTrainer,
  TrainerRole,
} from '@/types/battle'
import type { MoveEntryDict, MoveLearnsetData, PokemonTypeZh } from '@/types/pokemon'

export interface BossGuidePanelProps {
  dataset: BossBattlesDataset | null
  loading: boolean
  error: string | null
  onRetry: () => void
  roster: BattleRosterEntry[]
  movesMap: Map<string, MoveEntryDict> | null
  learnsetIndex: MoveLearnsetData | null
  loadingMoves: boolean
  onEnsureMoveData: () => void
  initialTrainerId?: string | null
  initialBattleId?: string | null
  onBattleSelect?: (trainerId: string | null, battleId: string | null) => void
}

type GenFilter = 'all' | number | 'raid7'
type RoleFilter =
  | 'all'
  | 'gym'
  | 'elite4'
  | 'champion'
  | 'villain'
  | 'rival'
  | 'islandStar'
  | 'frontierNoble'
  | 'raid7'

const DEFEATED_STORAGE_KEY = 'pokedex-boss-defeated-v1'
const INITIAL_BATCH_SIZE = 24
const BATCH_STEP = 24

const ROLE_FILTER_CHIPS: Array<{ id: RoleFilter; label: string; roles: TrainerRole[] }> = [
  { id: 'all', label: '全部', roles: [] },
  { id: 'gym', label: '道馆馆主', roles: ['gym'] },
  { id: 'elite4', label: '四天王', roles: ['elite4'] },
  { id: 'champion', label: '冠军', roles: ['champion'] },
  { id: 'villain', label: '反派', roles: ['villain'] },
  { id: 'rival', label: '劲敌', roles: ['rival'] },
  { id: 'islandStar', label: '巡礼与天星队', roles: ['trial', 'star', 'titan'] },
  { id: 'frontierNoble', label: '开拓与洗翠', roles: ['frontier', 'noble'] },
  { id: 'raid7', label: '7 星最强', roles: ['raid7'] },
]

const ROLE_SHORT_LABELS: Record<TrainerRole, string> = {
  gym: '道馆馆主',
  elite4: '四天王',
  champion: '冠军',
  villain: '反派核心',
  rival: '劲敌',
  trial: '诸岛巡礼',
  star: '天星队',
  titan: '宝主',
  frontier: '开拓头脑',
  noble: '狂暴王',
  raid7: '7 星最强',
}

const ROLE_FALLBACK_HEX: Record<TrainerRole, string> = {
  gym: '#0D9488',
  elite4: '#4F46E5',
  champion: '#D97706',
  villain: '#DC2626',
  rival: '#0284C7',
  trial: '#EA580C',
  star: '#E11D48',
  titan: '#059669',
  frontier: '#0F766E',
  noble: '#B45309',
  raid7: '#7C3AED',
}

function readDefeatedIds(): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const raw = window.localStorage.getItem(DEFEATED_STORAGE_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))
  } catch {
    return new Set()
  }
}

function writeDefeatedIds(ids: ReadonlySet<string>): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(DEFEATED_STORAGE_KEY, JSON.stringify(Array.from(ids)))
  } catch {
    // 忽略隐私模式或配额满异常
  }
}

function getPreferredBattleId(trainer: BossTrainer, hintBattleId?: string | null): string | null {
  if (trainer.battles.length === 0) return null
  if (hintBattleId && trainer.battles.some((b) => b.id === hintBattleId)) {
    return hintBattleId
  }
  const sig = trainer.battles.find((b) => b.isSignature)
  return sig ? sig.id : trainer.battles[0].id
}

function getRaidTeraType(trainer: BossTrainer): PokemonTypeZh | null {
  const firstBattle = trainer.battles[0]
  const member = firstBattle?.team?.[0]
  return member?.teraType ?? trainer.specialtyType ?? null
}

function buildSearchBlob(trainer: BossTrainer): string {
  const parts: string[] = [
    trainer.nameZh,
    trainer.region,
    trainer.defaultBadge?.nameZh ?? '',
    trainer.aceName,
    ROLE_SHORT_LABELS[trainer.primaryRole] ?? '',
    trainer.specialtyType ?? '',
  ]
  for (const battle of trainer.battles) {
    parts.push(battle.title)
    if (battle.badge?.nameZh) parts.push(battle.badge.nameZh)
    for (const g of battle.games) parts.push(g)
    for (const m of battle.team) {
      parts.push(m.nameZh)
      if (m.teraType) parts.push(`太晶${m.teraType}`, m.teraType)
    }
  }
  return parts.join(' ').toLowerCase()
}

function BossCardSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {Array.from({ length: 10 }).map((_, idx) => (
        <div
          key={idx}
          className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)]/60 bg-[var(--dex-panel-bg)]/60 p-2.5 animate-pulse"
        >
          <div className="h-32 w-full rounded-xl bg-black/[0.06] dark:bg-white/[0.06]" />
          <div className="h-4 w-2/3 rounded bg-black/[0.07] dark:bg-white/[0.07]" />
          <div className="h-3 w-1/2 rounded bg-black/[0.05] dark:bg-white/[0.05]" />
          <div className="mt-1 flex items-center justify-between">
            <div className="h-6 w-6 rounded-full bg-black/[0.06] dark:bg-white/[0.06]" />
            <div className="h-3 w-12 rounded bg-black/[0.05] dark:bg-white/[0.05]" />
          </div>
        </div>
      ))}
    </div>
  )
}

function BossGalleryCard({
  trainer,
  defeatedCount,
  isDark,
  onOpen,
  compact = false,
}: {
  trainer: BossTrainer
  defeatedCount: number
  isDark: boolean
  onOpen: (trainer: BossTrainer) => void
  compact?: boolean
}) {
  const isRaid7 = trainer.primaryRole === 'raid7'
  const raidTeraType = isRaid7 ? getRaidTeraType(trainer) : null
  const signatureCount = trainer.battles.filter((b) => b.isSignature).length
  const totalBattles = trainer.battles.length
  const allDefeated = totalBattles > 0 && defeatedCount >= totalBattles
  const partialDefeated = defeatedCount > 0 && !allDefeated

  const accentStyle = isRaid7
    ? getTypeStyle(raidTeraType ?? '妖精')
    : trainer.specialtyType
      ? getTypeStyle(trainer.specialtyType)
      : null
  const accentHex = accentStyle?.hex ?? ROLE_FALLBACK_HEX[trainer.primaryRole]
  const softGlow = accentStyle?.softGlow ?? `${accentHex}2a`

  const battleSummaryText =
    isRaid7
      ? raidTeraType
        ? `太晶·${raidTeraType}`
        : '太晶团体战'
      : totalBattles <= 1
        ? '1 场招牌战'
        : signatureCount > 0
          ? `${totalBattles} 场 · ${signatureCount} 招牌`
          : `${totalBattles} 场收录`

  return (
    <button
      type="button"
      onClick={() => onOpen(trainer)}
      className={`group relative flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-[var(--dex-border)]/75 bg-[var(--dex-panel-bg)]/82 text-left backdrop-blur-md transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--dex-accent)]/45 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dex-accent)]/60 ${
        compact ? 'p-2' : 'p-2.5'
      }`}
      style={{
        backgroundImage: isRaid7
          ? isDark
            ? `linear-gradient(155deg, ${softGlow} 0%, rgba(30, 27, 75, 0.55) 55%, rgba(15, 23, 42, 0.4) 100%)`
            : `linear-gradient(155deg, ${softGlow} 0%, rgba(237, 233, 254, 0.72) 56%, rgba(255, 255, 255, 0.78) 100%)`
          : `linear-gradient(155deg, ${softGlow} 0%, transparent 56%)`,
      }}
    >
      {/* 徽章角标（左上） */}
      <div
        className={`pointer-events-none absolute z-20 flex items-center gap-1 ${
          compact ? 'left-2 top-2' : 'left-3 top-3'
        }`}
      >
        <BadgeEmblem
          badge={trainer.defaultBadge}
          role={trainer.primaryRole}
          specialtyType={isRaid7 ? raidTeraType : trainer.specialtyType}
          size="md"
        />
      </div>

      {/* 已击败状态微标（右上） */}
      {(allDefeated || partialDefeated) && (
        <span
          className={`absolute z-20 inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold backdrop-blur-sm ${
            compact ? 'right-2 top-2' : 'right-3 top-3'
          } ${
            allDefeated
              ? 'border-emerald-500/60 bg-emerald-500/90 text-white shadow-xs'
              : 'border-emerald-500/50 bg-[var(--dex-panel-bg)]/90 text-emerald-700 dark:text-emerald-300'
          }`}
          title={allDefeated ? '已全部攻略' : `已攻略 ${defeatedCount}/${totalBattles} 场`}
        >
          <CheckCircle2 className="size-3" />
          {!allDefeated && (
            <span className="tabular-nums">
              {defeatedCount}/{totalBattles}
            </span>
          )}
        </span>
      )}

      {/* 主视觉区 */}
      {isRaid7 ? (
        <div
          className={`relative flex w-full flex-col items-center justify-center rounded-xl border border-violet-400/30 bg-slate-950/[0.06] p-2 dark:bg-black/25 ${
            compact ? 'h-24' : 'h-32'
          }`}
        >
          <MediaImage
            id={trainer.aceMediaId}
            fallbackId={trainer.aceSpeciesId}
            alt={trainer.aceName || trainer.nameZh}
            className={`drop-shadow-md transition-transform duration-200 group-hover:scale-105 ${
              compact ? 'size-18' : 'size-24'
            }`}
          />
          <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1">
            {raidTeraType ? (
              <TypeBadge type={raidTeraType} size="sm" />
            ) : (
              <span />
            )}
            <span
              className={`inline-flex items-center gap-0.5 rounded-full border border-violet-400/50 bg-violet-950/75 px-1.5 py-0.5 text-[9.5px] font-semibold text-violet-100 backdrop-blur-xs ${
                compact ? 'whitespace-nowrap' : ''
              }`}
            >
              <Sparkles className="size-2.5" />
              最强之证
            </span>
          </div>
        </div>
      ) : (
        <TrainerPortrait
          slug={trainer.portraitSlug}
          nameZh={trainer.nameZh}
          aceMediaId={trainer.aceMediaId}
          aceSpeciesId={trainer.aceSpeciesId}
          specialtyType={trainer.specialtyType}
          role={trainer.primaryRole}
          className={`w-full border-transparent bg-transparent backdrop-blur-none ${
            compact ? 'h-24' : 'h-32'
          }`}
          imgClassName="object-contain object-bottom transition-transform duration-200 group-hover:scale-[1.03]"
        />
      )}

      {/* 底部信息区 */}
      <div className={`flex min-w-0 flex-1 flex-col gap-1 ${compact ? 'mt-2' : 'mt-2.5'}`}>
        <div className="flex items-center justify-between gap-1">
          <h3 className="truncate text-sm font-bold text-[var(--dex-text)]">
            {trainer.nameZh}
          </h3>
          {signatureCount > 0 && !isRaid7 && (
            <Star
              aria-label="收录招牌战"
              className="size-3 shrink-0 fill-amber-400 text-amber-500"
            />
          )}
        </div>

        <p className="truncate text-[11px] text-[var(--dex-text-muted)]">
          {trainer.region} · {ROLE_SHORT_LABELS[trainer.primaryRole]}
        </p>

        <div className="mt-auto flex items-center justify-between gap-1.5 border-t border-[var(--dex-border)]/50 pt-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            {!isRaid7 && trainer.aceMediaId > 0 && (
              <div className="flex size-6 shrink-0 items-center justify-center rounded-full border border-[var(--dex-border)]/60 bg-[var(--dex-panel-subtle)]/80 p-0.5">
                <MediaImage
                  id={trainer.aceMediaId}
                  fallbackId={trainer.aceSpeciesId}
                  alt={trainer.aceName}
                  className="size-full"
                />
              </div>
            )}
            <span className="truncate text-[11px] font-medium text-[var(--dex-text)]/85">
              {trainer.aceName || '查看阵容'}
            </span>
          </div>
          <span className="shrink-0 text-[10.5px] font-medium text-[var(--dex-text-muted)] tabular-nums">
            {battleSummaryText}
          </span>
        </div>
      </div>
    </button>
  )
}

export function BossGuidePanel({
  dataset,
  loading,
  error,
  onRetry,
  roster,
  movesMap,
  learnsetIndex,
  loadingMoves,
  onEnsureMoveData,
  initialTrainerId = null,
  initialBattleId = null,
  onBattleSelect,
}: BossGuidePanelProps) {
  const isAndroid = isAndroidApp()
  const { isDark } = useTheme()

  const [genFilter, setGenFilter] = useState<GenFilter>('all')
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all')
  const [undefeatedOnly, setUndefeatedOnly] = useState(false)
  const [filterSheetOpen, setFilterSheetOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [visibleCount, setVisibleCount] = useState(INITIAL_BATCH_SIZE)

  const [selectedTrainerId, setSelectedTrainerId] = useState<string | null>(null)
  const [selectedBattleId, setSelectedBattleId] = useState<string | null>(null)
  const [defeatedIds, setDefeatedIds] = useState<Set<string>>(() => readDefeatedIds())

  // 监听全站备份恢复或跨标签页对 Boss 攻略记录的更新，防止内存旧态反向覆盖新存档
  useEffect(() => {
    if (typeof window === 'undefined') return
    const handleStorageSync = (event: StorageEvent) => {
      if (event.key === DEFEATED_STORAGE_KEY || event.key === null) {
        setDefeatedIds(readDefeatedIds())
      }
    }
    window.addEventListener('storage', handleStorageSync)
    return () => window.removeEventListener('storage', handleStorageSync)
  }, [])

  const lastAppliedInitRef = useRef<string | null>(null)

  // 响应 URL 传入的 initialTrainerId / initialBattleId 直开抽屉
  useEffect(() => {
    if (!dataset) return
    const key = initialTrainerId ? `${initialTrainerId}::${initialBattleId ?? ''}` : ''
    if (!initialTrainerId) {
      lastAppliedInitRef.current = null
      return
    }
    if (lastAppliedInitRef.current === key) return
    const found = dataset.trainers.find((t) => t.id === initialTrainerId)
    if (found) {
      lastAppliedInitRef.current = key
      setSelectedTrainerId(found.id)
      setSelectedBattleId(getPreferredBattleId(found, initialBattleId))
    }
  }, [dataset, initialTrainerId, initialBattleId])

  const searchIndex = useMemo(() => {
    const map = new Map<string, string>()
    if (!dataset) return map
    for (const t of dataset.trainers) {
      map.set(t.id, buildSearchBlob(t))
    }
    return map
  }, [dataset])

  const filteredTrainers = useMemo(() => {
    if (!dataset) return []
    const q = query.trim().toLowerCase()
    const roleChip = ROLE_FILTER_CHIPS.find((c) => c.id === roleFilter)
    const allowedRoles = roleChip?.roles ?? []

    return dataset.trainers.filter((trainer) => {
      if (genFilter === 'raid7') {
        if (trainer.primaryRole !== 'raid7' && !trainer.roles.includes('raid7')) return false
      } else if (typeof genFilter === 'number') {
        const matchesGen =
          (trainer.primaryGen === genFilter && trainer.primaryRole !== 'raid7') ||
          trainer.battles.some((b) => b.gen === genFilter && (genFilter === 9 || b.role !== 'raid7'))
        if (!matchesGen) return false
      }

      if (allowedRoles.length > 0) {
        const hasRole =
          allowedRoles.includes(trainer.primaryRole) ||
          trainer.roles.some((r) => allowedRoles.includes(r))
        if (!hasRole) return false
      }

      if (q) {
        const blob = searchIndex.get(trainer.id) ?? ''
        if (!blob.includes(q)) return false
      }

      if (isAndroid && undefeatedOnly) {
        const hasUndefeated = trainer.battles.some((b) => !defeatedIds.has(b.id))
        if (!hasUndefeated) return false
      }

      return true
    })
  }, [dataset, genFilter, roleFilter, query, searchIndex, isAndroid, undefeatedOnly, defeatedIds])

  // 筛选条件改变时回到首批渲染数量
  useEffect(() => {
    setVisibleCount(INITIAL_BATCH_SIZE)
  }, [genFilter, roleFilter, query, undefeatedOnly])

  const displayedTrainers = useMemo(
    () => filteredTrainers.slice(0, visibleCount),
    [filteredTrainers, visibleCount],
  )
  const remainingCount = Math.max(0, filteredTrainers.length - displayedTrainers.length)

  const selectedTrainer = useMemo(() => {
    if (!dataset || !selectedTrainerId) return null
    return dataset.trainers.find((t) => t.id === selectedTrainerId) ?? null
  }, [dataset, selectedTrainerId])

  const totalDefeatedBattles = useMemo(() => {
    if (!dataset) return 0
    let count = 0
    for (const t of dataset.trainers) {
      for (const b of t.battles) {
        if (defeatedIds.has(b.id)) count += 1
      }
    }
    return count
  }, [dataset, defeatedIds])

  const handleOpenTrainer = useCallback(
    (trainer: BossTrainer) => {
      const preferredBattle = getPreferredBattleId(trainer)
      lastAppliedInitRef.current = `${trainer.id}::${preferredBattle ?? ''}`
      setSelectedTrainerId(trainer.id)
      setSelectedBattleId(preferredBattle)
      onBattleSelect?.(trainer.id, preferredBattle)
    },
    [onBattleSelect],
  )

  const handleSelectBattle = useCallback(
    (battleId: string) => {
      setSelectedBattleId(battleId)
      if (selectedTrainerId) {
        lastAppliedInitRef.current = `${selectedTrainerId}::${battleId}`
        onBattleSelect?.(selectedTrainerId, battleId)
      }
    },
    [selectedTrainerId, onBattleSelect],
  )

  const handleCloseDrawer = useCallback(() => {
    setSelectedTrainerId(null)
    setSelectedBattleId(null)
    onBattleSelect?.(null, null)
  }, [onBattleSelect])

  const handleToggleDefeated = useCallback((battleId: string) => {
    setDefeatedIds((prev) => {
      const next = new Set(prev)
      if (next.has(battleId)) next.delete(battleId)
      else next.add(battleId)
      writeDefeatedIds(next)
      return next
    })
  }, [])

  const handleResetFilters = () => {
    setGenFilter('all')
    setRoleFilter('all')
    setUndefeatedOnly(false)
    setQuery('')
  }

  const androidSheetFilterCount =
    (genFilter !== 'all' ? 1 : 0) + (roleFilter !== 'all' ? 1 : 0) + (undefeatedOnly ? 1 : 0)

  const hasActiveFilters =
    genFilter !== 'all' ||
    roleFilter !== 'all' ||
    query.trim().length > 0 ||
    (isAndroid && undefeatedOnly)

  const activeGenChipLabel =
    genFilter === 'all'
      ? null
      : genFilter === 'raid7'
        ? '7 星太晶'
        : GENERATIONS.find((g) => g.gen === genFilter)?.shortLabel ?? `第 ${genFilter} 代`
  const activeRoleChipLabel =
    roleFilter === 'all' ? null : ROLE_FILTER_CHIPS.find((c) => c.id === roleFilter)?.label ?? null

  return (
    <div className={isAndroid ? 'space-y-2.5' : 'space-y-4'}>
      {/* 顶部快筛区（P03 门控：安卓端收为单行搜索+筛选角标按钮，大段世代/身份/未击败选项收进 AndroidFilterSheet） */}
      {isAndroid ? (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜头目、地区、徽章或宝可梦…"
                className="h-10 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] pl-9 pr-8 text-sm text-[var(--dex-text)] placeholder:text-[var(--dex-text-muted)]/80 focus:border-[var(--dex-accent)]/60 focus:outline-none focus:ring-2 focus:ring-[var(--dex-accent)]/15"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="清空搜索"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-full p-1 text-[var(--dex-text-muted)]"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setFilterSheetOpen(true)}
              aria-label="打开头目筛选抽屉"
              className={`inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold whitespace-nowrap transition-colors active:scale-[0.98] ${
                androidSheetFilterCount > 0
                  ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                  : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
              }`}
            >
              <SlidersHorizontal className="size-3.5 shrink-0" />
              <span>筛选</span>
              {androidSheetFilterCount > 0 && (
                <span className="lg-num inline-flex min-w-4.5 items-center justify-center rounded-full bg-white/25 px-1 text-[10px] font-extrabold leading-4">
                  {androidSheetFilterCount}
                </span>
              )}
            </button>
          </div>

          <div className="android-no-scrollbar flex items-center gap-1.5 overflow-x-auto text-[11px] text-[var(--dex-text-muted)]">
            {dataset && (
              <span className="shrink-0 whitespace-nowrap tabular-nums">
                匹配 <strong className="font-bold text-[var(--dex-text)]">{filteredTrainers.length}</strong> /{' '}
                {dataset.trainerCount} 位
              </span>
            )}
            {totalDefeatedBattles > 0 && (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-emerald-500/40 bg-emerald-500/12 px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap text-emerald-700 tabular-nums dark:text-emerald-300">
                <CheckCircle2 className="size-2.5" />
                已击败 {totalDefeatedBattles}
              </span>
            )}
            {activeGenChipLabel && (
              <button
                type="button"
                onClick={() => setGenFilter('all')}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-accent)]/50 bg-[var(--dex-accent)]/12 px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap text-[var(--dex-text)]"
              >
                {activeGenChipLabel}
                <X className="size-2.5" />
              </button>
            )}
            {activeRoleChipLabel && (
              <button
                type="button"
                onClick={() => setRoleFilter('all')}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-accent)]/50 bg-[var(--dex-accent)]/12 px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap text-[var(--dex-text)]"
              >
                {activeRoleChipLabel}
                <X className="size-2.5" />
              </button>
            )}
            {undefeatedOnly && (
              <button
                type="button"
                onClick={() => setUndefeatedOnly(false)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-amber-500/50 bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap text-amber-800 dark:text-amber-200"
              >
                仅看未击败
                <X className="size-2.5" />
              </button>
            )}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="ml-auto shrink-0 cursor-pointer font-semibold whitespace-nowrap text-[var(--dex-accent)]"
              >
                重置
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-2.5 rounded-2xl border border-[var(--dex-border)]/75 bg-[var(--dex-panel-bg)]/76 p-3 backdrop-blur-md">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-md">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜人物名、地区、徽章名或宝可梦名…"
                className="w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/65 py-1.5 pl-9 pr-8 text-sm text-[var(--dex-text)] placeholder:text-[var(--dex-text-muted)]/80 focus:border-[var(--dex-accent)]/60 focus:bg-[var(--dex-panel-bg)] focus:outline-none focus:ring-2 focus:ring-[var(--dex-accent)]/15"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="清空搜索"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-full p-0.5 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--dex-text-muted)]">
              {dataset && (
                <span className="tabular-nums">
                  匹配 <strong className="font-semibold text-[var(--dex-text)]">{filteredTrainers.length}</strong> / {dataset.trainerCount} 位 · 共 {dataset.battleCount} 场
                </span>
              )}
              {totalDefeatedBattles > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/12 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 tabular-nums">
                  <CheckCircle2 className="size-3" />
                  已攻略 {totalDefeatedBattles}
                </span>
              )}
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="cursor-pointer font-medium text-[var(--dex-accent)] hover:underline"
                >
                  重置
                </button>
              )}
            </div>
          </div>

          {/* 世代芯片行 */}
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setGenFilter('all')}
              className={`shrink-0 cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                genFilter === 'all'
                  ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)]/14 text-[var(--dex-text)]'
                  : 'border-[var(--dex-border)]/75 bg-[var(--dex-panel-subtle)]/55 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
              }`}
            >
              全部世代
            </button>
            {GENERATIONS.map((g) => {
              const active = genFilter === g.gen
              return (
                <button
                  key={g.gen}
                  type="button"
                  onClick={() => setGenFilter(g.gen)}
                  className={`shrink-0 cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)]/14 text-[var(--dex-text)]'
                      : 'border-[var(--dex-border)]/75 bg-[var(--dex-panel-subtle)]/55 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                  }`}
                >
                  {g.shortLabel}
                </button>
              )
            })}
            <button
              type="button"
              onClick={() => setGenFilter('raid7')}
              className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                genFilter === 'raid7'
                  ? 'border-violet-500 bg-violet-500/18 text-violet-800 dark:text-violet-200'
                  : 'border-violet-400/40 bg-violet-500/8 text-violet-700 hover:bg-violet-500/14 dark:text-violet-300'
              }`}
            >
              <Sparkles className="size-3" />
              7 星太晶
            </button>
          </div>

          {/* 身份芯片行 */}
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {ROLE_FILTER_CHIPS.map((chip) => {
              const active = roleFilter === chip.id
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setRoleFilter(chip.id)}
                  className={`shrink-0 cursor-pointer rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'border-[var(--dex-text)]/60 bg-[var(--dex-text)] text-[var(--dex-panel-bg)]'
                      : 'border-[var(--dex-border)]/70 bg-transparent text-[var(--dex-text-muted)] hover:border-[var(--dex-border)] hover:text-[var(--dex-text)]'
                  }`}
                >
                  {chip.label}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* 主体状态：加载 / 报错 / 空结果 / 画廊 */}
      {loading && !dataset ? (
        <BossCardSkeleton />
      ) : error && !dataset ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-rose-400/40 bg-rose-500/8 px-6 py-12 text-center">
          <Swords className="size-8 text-rose-500/80" />
          <p className="max-w-md text-sm font-medium text-[var(--dex-text)]">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-4 py-1.5 text-xs font-medium text-[var(--dex-text)] transition-colors hover:border-[var(--dex-accent)]/60"
          >
            <RefreshCw className="size-3.5" />
            重新加载
          </button>
        </div>
      ) : !dataset || filteredTrainers.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/55 px-6 py-14 text-center">
          <Swords className="size-8 text-[var(--dex-text-muted)]/60" />
          <p className="text-sm font-medium text-[var(--dex-text)]">
            {hasActiveFilters ? '没有找到符合条件的训练家或 Boss' : 'Boss 攻略数据暂未载入'}
          </p>
          <p className="text-xs text-[var(--dex-text-muted)]">
            {hasActiveFilters
              ? '试试切换世代、身份芯片或换个关键词搜索。'
              : '点击下方按钮重试加载全世代战役名录。'}
          </p>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={handleResetFilters}
              className="mt-1 cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-4 py-1.5 text-xs font-medium text-[var(--dex-text)] hover:border-[var(--dex-accent)]/60"
            >
              重置全部筛选
            </button>
          ) : (
            <button
              type="button"
              onClick={onRetry}
              className="mt-1 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-4 py-1.5 text-xs font-medium text-[var(--dex-text)] hover:border-[var(--dex-accent)]/60"
            >
              <RefreshCw className="size-3.5" />
              重新加载
            </button>
          )}
        </div>
      ) : (
        <>
          <div
            className={
              isAndroid
                ? 'grid grid-cols-2 gap-2.5'
                : 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'
            }
          >
            {displayedTrainers.map((trainer) => {
              let defeatedCount = 0
              for (const b of trainer.battles) {
                if (defeatedIds.has(b.id)) defeatedCount += 1
              }
              return (
                <BossGalleryCard
                  key={trainer.id}
                  trainer={trainer}
                  defeatedCount={defeatedCount}
                  isDark={isDark}
                  onOpen={handleOpenTrainer}
                  compact={isAndroid}
                />
              )
            })}
          </div>

          {remainingCount > 0 && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + BATCH_STEP)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 px-5 py-2 text-xs font-semibold text-[var(--dex-text)] shadow-xs backdrop-blur-md transition-colors hover:border-[var(--dex-accent)]/55 hover:bg-[var(--dex-panel-bg)]"
              >
                <ChevronDown className="size-3.5" />
                <span>展开更多（剩余 {remainingCount} 位）</span>
              </button>
            </div>
          )}
        </>
      )}

      {/* 安卓端头目筛选底部抽屉（内置硬件返回键关闭） */}
      {isAndroid && (
        <AndroidFilterSheet
          open={filterSheetOpen}
          onClose={() => setFilterSheetOpen(false)}
          title="筛选头目与战役"
          subtitle={
            dataset
              ? `收录 ${dataset.trainerCount} 位训练家 · 共 ${dataset.battleCount} 场战役`
              : undefined
          }
          activeCount={androidSheetFilterCount}
          resultCount={filteredTrainers.length}
          resultUnit="位头目"
          onReset={() => {
            setGenFilter('all')
            setRoleFilter('all')
            setUndefeatedOnly(false)
          }}
        >
          <div className="space-y-4">
            {/* 1. 攻略进度 */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[var(--dex-dialog-text)]">攻略进度</span>
                {totalDefeatedBattles > 0 && (
                  <span className="lg-num text-[11px] text-emerald-700 dark:text-emerald-300">
                    已击败 {totalDefeatedBattles} 场战役
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={!undefeatedOnly}
                  onClick={() => setUndefeatedOnly(false)}
                  className={`min-h-10 cursor-pointer rounded-xl border px-3 text-xs font-semibold whitespace-nowrap transition-colors ${
                    !undefeatedOnly
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                  }`}
                >
                  全部头目
                </button>
                <button
                  type="button"
                  aria-pressed={undefeatedOnly}
                  onClick={() => setUndefeatedOnly(true)}
                  className={`min-h-10 cursor-pointer rounded-xl border px-3 text-xs font-semibold whitespace-nowrap transition-colors ${
                    undefeatedOnly
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                  }`}
                >
                  仅看未击败
                </button>
              </div>
            </div>

            {/* 2. 游戏世代与地区 / 太晶 */}
            <div className="space-y-2">
              <span className="block text-xs font-bold text-[var(--dex-dialog-text)]">
                世代地区与太晶团体战
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  aria-pressed={genFilter === 'all'}
                  onClick={() => setGenFilter('all')}
                  className={`min-h-9 cursor-pointer rounded-xl border px-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                    genFilter === 'all'
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                  }`}
                >
                  全部世代
                </button>
                {GENERATIONS.map((g) => {
                  const active = genFilter === g.gen
                  return (
                    <button
                      key={g.gen}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setGenFilter(g.gen)}
                      className={`min-h-9 cursor-pointer rounded-xl border px-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                        active
                          ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                      }`}
                    >
                      {g.shortLabel}·{g.region}
                    </button>
                  )
                })}
                <button
                  type="button"
                  aria-pressed={genFilter === 'raid7'}
                  onClick={() => setGenFilter('raid7')}
                  className={`inline-flex min-h-9 cursor-pointer items-center justify-center gap-1 rounded-xl border px-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                    genFilter === 'raid7'
                      ? 'border-violet-600 bg-violet-600 text-white'
                      : 'border-violet-400/50 bg-violet-500/10 text-violet-700 dark:text-violet-300'
                  }`}
                >
                  <Sparkles className="size-3 shrink-0" />
                  7星太晶
                </button>
              </div>
            </div>

            {/* 3. 头目分类 */}
            <div className="space-y-2">
              <span className="block text-xs font-bold text-[var(--dex-dialog-text)]">
                头目身份分类
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {ROLE_FILTER_CHIPS.map((chip) => {
                  const active = roleFilter === chip.id
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setRoleFilter(chip.id)}
                      className={`min-h-9 cursor-pointer rounded-xl border px-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                        active
                          ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                      }`}
                    >
                      {chip.label}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </AndroidFilterSheet>
      )}

      {/* 第二层：战役攻略抽屉 */}
      <BossDetailDrawer
        open={Boolean(selectedTrainer)}
        trainer={selectedTrainer}
        activeBattleId={selectedBattleId}
        onSelectBattle={handleSelectBattle}
        onClose={handleCloseDrawer}
        roster={roster}
        movesMap={movesMap}
        learnsetIndex={learnsetIndex}
        loadingMoves={loadingMoves}
        onEnsureMoveData={onEnsureMoveData}
        defeatedBattleIds={defeatedIds}
        onToggleDefeated={handleToggleDefeated}
        backTo="/battle?tab=boss"
      />
    </div>
  )
}
