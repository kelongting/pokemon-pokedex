import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useLocation } from 'react-router-dom'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Layers,
  Loader2,
  ShieldAlert,
  Sparkles,
  Star,
  Swords,
  Trophy,
  X,
} from 'lucide-react'
import { BadgeEmblem, TrainerPortrait } from '@/components/battle/AssetImage'
import { CounterCardGrid, type CounterCardItem } from '@/components/battle/CounterCardGrid'
import { useItemDialog } from '@/components/ItemDetailDialog'
import { ItemIcon } from '@/components/ItemIcon'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { TypeIcon } from '@/components/TypeIcon'
import { useTheme } from '@/hooks/useTheme'
import { useTrainerProgress } from '@/hooks/useTrainerProgress'
import { useBackHandler } from '@/lib/backHandler'
import {
  analyzeBossTeam,
  RESIST_BERRY_MAP,
} from '@/lib/battleEngine'
import { openAbilityFromBridge, openMoveFromBridge } from '@/lib/encyclopediaBridge'
import {
  buildRosterKeyMap,
  evaluateTeamAgainstBoss,
  getMemberDisplayName,
} from '@/lib/teamBuilderEngine'
import { useCustomTeams } from '@/lib/teamStorage'
import { getEffectivenessStyle, getTypeStyle, normalizeTypeZh } from '@/lib/typeColors'
import type {
  BattleFormat,
  BattleRosterEntry,
  BossBattle,
  BossMvpRecommendation,
  BossPokemon,
  BossTeamTypeHeat,
  BossTrainer,
  CounterRecommendation,
  StarterBranch,
  TrainerRole,
  TypeChartEra,
} from '@/types/battle'
import type { MoveEntryDict, MoveLearnsetData, PokemonTypeZh } from '@/types/pokemon'

export interface BossDetailDrawerProps {
  open: boolean
  trainer: BossTrainer | null
  activeBattleId: string | null
  onSelectBattle: (battleId: string) => void
  onClose: () => void
  roster: BattleRosterEntry[]
  movesMap: Map<string, MoveEntryDict> | null
  learnsetIndex: MoveLearnsetData | null
  loadingMoves: boolean
  onEnsureMoveData: () => void
  defeatedBattleIds: ReadonlySet<string>
  onToggleDefeated: (battleId: string) => void
  backTo?: string
}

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
  raid7: '7 星太晶',
}

const FORMAT_LABELS: Record<BattleFormat, string> = {
  single: '单打',
  double: '双打',
  multi: '多人',
  raid: '太晶团体战',
  noble: '动作镇抚战',
}

const ERA_BADGE_META: Record<TypeChartEra, { label: string; toneClass: string }> = {
  gen1: {
    label: '适用第 1 世代相克（无恶/钢/妖精）',
    toneClass:
      'border-amber-400/50 bg-amber-500/12 text-amber-800 dark:border-amber-400/40 dark:bg-amber-400/12 dark:text-amber-200',
  },
  'gen2-5': {
    label: '适用第 2–5 世代相克（无妖精·钢抗恶鬼）',
    toneClass:
      'border-sky-400/50 bg-sky-500/12 text-sky-800 dark:border-sky-400/40 dark:bg-sky-400/12 dark:text-sky-200',
  },
  'gen6+': {
    label: '适用第 6–9 世代相克（标准 18 属性）',
    toneClass:
      'border-emerald-400/50 bg-emerald-500/12 text-emerald-800 dark:border-emerald-400/40 dark:bg-emerald-400/12 dark:text-emerald-200',
  },
  inverse: {
    label: '适用反转对战相克',
    toneClass:
      'border-violet-400/50 bg-violet-500/12 text-violet-800 dark:border-violet-400/40 dark:bg-violet-400/12 dark:text-violet-200',
  },
}

const BRANCH_META: Record<StarterBranch, { label: string; activeClass: string }> = {
  grass: {
    label: '草系线',
    activeClass: 'border-emerald-500/70 bg-emerald-500/18 text-emerald-800 dark:text-emerald-200',
  },
  fire: {
    label: '火系线',
    activeClass: 'border-orange-500/70 bg-orange-500/18 text-orange-800 dark:text-orange-200',
  },
  water: {
    label: '水系线',
    activeClass: 'border-blue-500/70 bg-blue-500/18 text-blue-800 dark:text-blue-200',
  },
}

const BRANCH_ORDER: StarterBranch[] = ['grass', 'fire', 'water']

function sortBattlesForTabs(battles: readonly BossBattle[]): BossBattle[] {
  return [...battles].sort((a, b) => {
    if (a.isSignature !== b.isSignature) return a.isSignature ? -1 : 1
    if (a.isRematch !== b.isRematch) return a.isRematch ? 1 : -1
    if (a.difficulty !== b.difficulty) return a.difficulty === 'normal' ? -1 : 1
    return a.gen - b.gen
  })
}

function getAvailableBranches(battle: BossBattle | null): StarterBranch[] {
  if (!battle) return []
  const set = new Set<StarterBranch>()
  for (const m of battle.team) {
    if (m.branch) set.add(m.branch)
  }
  return BRANCH_ORDER.filter((b) => set.has(b))
}

function mapMvpToCounterCard(
  mvp: BossMvpRecommendation,
  teamLength: number,
  onlyInGen: boolean,
): CounterCardItem {
  const details = mvp.bestMatchDetails
  const primaryMatch = details[details.length - 1] ?? details[0]
  let bestAttackType: PokemonTypeZh = primaryMatch?.bestAttackType ?? mvp.entry.types[0] ?? '一般'
  let bestAttackMultiplier = primaryMatch?.bestMultiplier ?? 1
  let worstIncomingMultiplier = primaryMatch?.worstIncomingMultiplier ?? 1
  let worstIncomingType: PokemonTypeZh = primaryMatch?.worstIncomingType ?? '一般'

  for (const d of details) {
    if (d.bestMultiplier > bestAttackMultiplier) {
      bestAttackMultiplier = d.bestMultiplier
      bestAttackType = d.bestAttackType
    }
    if (d.worstIncomingMultiplier > worstIncomingMultiplier) {
      worstIncomingMultiplier = d.worstIncomingMultiplier
      worstIncomingType = d.worstIncomingType
    }
  }

  const isStabBest = mvp.entry.types.includes(bestAttackType)
  const matchedAbilityIsHidden =
    mvp.matchedAbility !== null &&
    !mvp.entry.abilities.normal.includes(mvp.matchedAbility) &&
    mvp.entry.abilities.hidden.includes(mvp.matchedAbility)

  const recommendation: CounterRecommendation = {
    entry: mvp.entry,
    score: mvp.score,
    offenseScore: 0,
    defenseScore: 0,
    utilityScore: 0,
    bestAttackType,
    bestAttackMultiplier,
    isStabBest,
    worstIncomingMultiplier,
    worstIncomingType,
    worstIncomingSource: 'orig-stab',
    matchedAbility: mvp.matchedAbility,
    matchedAbilityIsHidden,
    highlights: mvp.highlights,
    recommendedMoves: mvp.recommendedMoves,
    isInGen: mvp.isInGen,
  }

  const safeText = mvp.safeCount > 0 ? ` · 稳扛 ${mvp.safeCount}` : ''
  const subtitle =
    teamLength > 1
      ? `克制 ${mvp.coveredCount}/${teamLength} 只${safeText}`
      : mvp.quadCount > 0
        ? '对王牌 4× 重创'
        : mvp.coveredCount > 0
          ? '克制王牌太晶'
          : '稳定换血对策'

  let badgeText: string | undefined
  if (teamLength > 1 && mvp.coveredCount === teamLength && mvp.riskyCount === 0) {
    badgeText = '全队压制'
  } else if (teamLength > 1 && mvp.coveredCount >= Math.ceil(teamLength * 0.6)) {
    badgeText = `一穿多 ${mvp.coveredCount}/${teamLength}`
  } else if (!onlyInGen && !mvp.isInGen) {
    badgeText = '跨代参考'
  }

  return { recommendation, subtitle, badgeText }
}

function getHeatTooltip(cell: BossTeamTypeHeat): string {
  const parts: string[] = [`${cell.type}属性打击全队`]
  if (cell.quadEffectiveCount > 0) parts.push(`4× 重创 ${cell.quadEffectiveCount} 只`)
  if (cell.superEffectiveCount > 0) parts.push(`绝佳 ${cell.superEffectiveCount} 只`)
  if (cell.immuneCount > 0) parts.push(`免疫 ${cell.immuneCount} 只`)
  if (cell.resistedCount > 0) parts.push(`被抗 ${cell.resistedCount} 只`)
  if (cell.abilityBlockedNames.length > 0) {
    parts.push(`特性免疫：${cell.abilityBlockedNames.join('、')}`)
  }
  if (cell.berryBlockedNames.length > 0) {
    parts.push(`抗性果首击减半：${cell.berryBlockedNames.join('、')}`)
  }
  return parts.join(' · ')
}

function formatMoveHintTitle(moveName: string, moveDef?: MoveEntryDict): string {
  if (!moveDef) return `查看「${moveName}」百科详情`
  const power = moveDef.power && moveDef.power !== '—' ? `威力 ${moveDef.power}` : moveDef.category
  return `${moveName}（${moveDef.type} · ${power}）— 点击查看百科`
}

function BossMemberCard({
  member,
  isAce,
  movesMap,
  isDark,
}: {
  member: BossPokemon
  isAce: boolean
  movesMap: Map<string, MoveEntryDict> | null
  isDark: boolean
}) {
  const { openItem } = useItemDialog()
  const berryInfo = member.item ? RESIST_BERRY_MAP.get(member.item.trim()) ?? null : null
  const primaryAccent = member.teraType
    ? getTypeStyle(member.teraType)
    : getTypeStyle(member.types[0] ?? '一般')

  return (
    <div
      className="relative flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-bg)]/85 p-3 shadow-xs transition-colors"
      style={{
        backgroundImage: `linear-gradient(145deg, ${primaryAccent.softGlow} 0%, transparent 52%)`,
      }}
    >
      {/* 头部：头像 + 名称 + 等级 + 形态/机制标签 */}
      <div className="flex items-start gap-2.5">
        <div className="relative flex size-16 shrink-0 items-center justify-center rounded-xl border border-[var(--dex-border)]/60 bg-[var(--dex-panel-subtle)]/65 p-1">
          <MediaImage
            id={member.mediaId}
            fallbackId={member.dexId}
            alt={member.nameZh}
            className="size-full"
          />
          {isAce && (
            <span
              className="absolute -left-1.5 -top-1.5 inline-flex items-center gap-0.5 rounded-full border border-amber-400/70 bg-amber-600 px-1.5 py-0.5 text-[9px] font-semibold leading-none text-white shadow-xs dark:bg-amber-500 dark:text-neutral-950"
              title="本场王牌"
            >
              <Star className="size-2.5 fill-current" />
              王牌
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-baseline justify-between gap-1.5">
            <h4 className="truncate text-sm font-semibold text-[var(--dex-text)]">
              {member.nameZh}
            </h4>
            <span className="shrink-0 rounded-md bg-[var(--dex-panel-subtle)] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--dex-text-muted)]">
              Lv.{member.level}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {member.types.map((t) => (
              <TypeBadge key={t} type={t} size="sm" />
            ))}
            {member.teraType && (
              <span
                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap"
                style={{
                  borderColor: getTypeStyle(member.teraType).hex,
                  backgroundColor: isDark
                    ? 'rgba(76, 29, 149, 0.35)'
                    : 'rgba(139, 92, 246, 0.12)',
                  color: isDark ? '#EDE9FE' : '#5B21B6',
                }}
              >
                <Sparkles className="size-2.5" />
                太晶·{member.teraType}
              </span>
            )}
            {member.isMega && (
              <span className="inline-flex items-center rounded-full border border-pink-400/60 bg-pink-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-pink-700 dark:text-pink-300">
                Mega
              </span>
            )}
            {member.isGmax && (
              <span className="inline-flex items-center rounded-full border border-rose-400/60 bg-rose-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                超极巨
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 特性与携带道具 */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        {member.ability ? (
          <button
            type="button"
            onClick={() => openAbilityFromBridge(member.ability!, { clearHistory: true })}
            title={`点击查看特性「${member.ability}」百科`}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/80 px-2 py-0.5 text-[var(--dex-text)] transition-colors hover:border-[var(--dex-accent)]/60 hover:text-[var(--dex-accent)]"
          >
            <span className="text-[var(--dex-text-muted)]">特性</span>
            <span className="font-medium">{member.ability}</span>
          </button>
        ) : (
          <span
            className="inline-flex items-center gap-1 rounded-full border border-dashed border-[var(--dex-border)]/80 px-2 py-0.5 text-[var(--dex-text-muted)]"
            title="本作尚无特性机制或未设定特性"
          >
            无特性
          </span>
        )}

        {member.item ? (
          berryInfo ? (
            <button
              type="button"
              onClick={() => openItem(member.item!)}
              title={`${berryInfo.note}（点击查看道具效果与获取途径）`}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-amber-500/60 bg-amber-500/15 px-2 py-0.5 font-medium text-amber-800 transition-colors hover:border-amber-500 hover:bg-amber-500/25 dark:border-amber-400/50 dark:bg-amber-400/15 dark:text-amber-200"
            >
              <ItemIcon itemName={member.item} size="xs" />
              <span>{member.item}</span>
              <span className="rounded bg-amber-500/20 px-1 text-[10px]">
                {berryInfo.type}首击减半
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openItem(member.item!)}
              title={`点击查看道具「${member.item}」效果与获取途径`}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 px-2 py-0.5 text-[var(--dex-text-muted)] transition-colors hover:border-[var(--dex-accent)]/60 hover:text-[var(--dex-accent)]"
            >
              <ItemIcon itemName={member.item} size="xs" />
              <span className="font-medium text-[var(--dex-text)]">{member.item}</span>
            </button>
          )
        ) : null}
      </div>

      {/* 配招网格 */}
      {member.moves.length > 0 && (
        <div className="grid grid-cols-2 gap-1.5">
          {member.moves.map((moveName) => {
            const moveDef = movesMap?.get(moveName)
            const typeNorm = moveDef ? normalizeTypeZh(String(moveDef.type)) : null
            return (
              <button
                key={moveName}
                type="button"
                onClick={() => openMoveFromBridge(moveName, { clearHistory: true })}
                title={formatMoveHintTitle(moveName, moveDef)}
                className="flex cursor-pointer items-center justify-between gap-1 rounded-lg border border-[var(--dex-border)]/70 bg-[var(--dex-panel-subtle)]/45 px-2 py-1 text-left text-[11.5px] font-medium text-[var(--dex-text)] transition-colors hover:border-[var(--dex-accent)]/55 hover:bg-[var(--dex-panel-bg)]"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <TypeIcon type={typeNorm} className="size-3" />
                  <span className="truncate">{moveName}</span>
                </span>
                {moveDef && moveDef.power && moveDef.power !== '—' && (
                  <span className="shrink-0 text-[10px] tabular-nums text-[var(--dex-text-muted)]">
                    {moveDef.power}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      )}

      {/* 额外招式（7 星太晶行动脚本常用） */}
      {member.extraMoves.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-violet-400/35 bg-violet-500/8 px-2.5 py-1.5">
          <span className="text-[10.5px] font-semibold text-violet-700 dark:text-violet-300">
            额外招式
          </span>
          {member.extraMoves.map((moveName) => {
            const moveDef = movesMap?.get(moveName)
            return (
              <button
                key={moveName}
                type="button"
                onClick={() => openMoveFromBridge(moveName, { clearHistory: true })}
                title={formatMoveHintTitle(moveName, moveDef)}
                className="cursor-pointer rounded-md border border-violet-400/40 bg-[var(--dex-panel-bg)]/80 px-1.5 py-0.5 text-[11px] font-medium text-violet-800 transition-colors hover:border-violet-500 hover:bg-violet-500/12 dark:text-violet-200"
              >
                {moveName}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function BossDetailDrawer({
  open,
  trainer,
  activeBattleId,
  onSelectBattle,
  onClose,
  roster,
  movesMap,
  learnsetIndex,
  loadingMoves,
  onEnsureMoveData,
  defeatedBattleIds,
  onToggleDefeated,
  backTo = '/battle?tab=boss',
}: BossDetailDrawerProps) {
  const { isDark } = useTheme()
  const navigate = useNavigate()
  const location = useLocation()
  const { caughtSet, clearCompare, setCompareSlot } = useTrainerProgress()
  const { activeTeam, filledCount: myTeamCount } = useCustomTeams()

  const isTestTeamFlow = useMemo(
    () => new URLSearchParams(location.search).get('testTeam') === '1',
    [location.search],
  )
  const [teamSimOpen, setTeamSimOpen] = useState(isTestTeamFlow)

  useEffect(() => {
    if (isTestTeamFlow) setTeamSimOpen(true)
  }, [isTestTeamFlow, activeBattleId])

  const [onlyInGen, setOnlyInGen] = useState(true)
  const [excludeLegendary, setExcludeLegendary] = useState(true)
  const [caughtOnly, setCaughtOnly] = useState(false)
  const [selectedBranch, setSelectedBranch] = useState<StarterBranch | null>(null)
  const [selectedHeatType, setSelectedHeatType] = useState<PokemonTypeZh | null>(null)
  const [showAllWarnings, setShowAllWarnings] = useState(false)

  const sortedBattles = useMemo(
    () => (trainer ? sortBattlesForTabs(trainer.battles) : []),
    [trainer],
  )

  const activeBattle = useMemo(() => {
    if (!sortedBattles.length) return null
    if (activeBattleId) {
      const matched = sortedBattles.find((b) => b.id === activeBattleId)
      if (matched) return matched
    }
    return sortedBattles[0]
  }, [sortedBattles, activeBattleId])

  const availableBranches = useMemo(() => getAvailableBranches(activeBattle), [activeBattle])

  // 切换场次时同步御三家分支、收起临时展开状态
  useEffect(() => {
    setSelectedHeatType(null)
    setShowAllWarnings(false)
    if (availableBranches.length > 0) {
      const preferred =
        activeBattle?.branch && availableBranches.includes(activeBattle.branch)
          ? activeBattle.branch
          : availableBranches[0]
      setSelectedBranch(preferred)
    } else {
      setSelectedBranch(null)
    }
  }, [activeBattle?.id, activeBattle?.branch, availableBranches])

  useBackHandler(
    open,
    () => {
      onClose()
      return true
    },
    { priority: 10, id: 'boss-detail-drawer' },
  )

  // Esc 关闭与背景滚动锁定
  useEffect(() => {
    if (!open) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onClose])

  const effectiveBranch =
    availableBranches.length > 0
      ? selectedBranch && availableBranches.includes(selectedBranch)
        ? selectedBranch
        : availableBranches[0]
      : null

  const analysis = useMemo(() => {
    if (!activeBattle || roster.length === 0) return null
    return analyzeBossTeam(activeBattle, roster, {
      branch: effectiveBranch,
      onlyInGen,
      excludeLegendary,
      caughtOnly,
      caughtSet,
      limit: 12,
      movesMap: movesMap ?? undefined,
      learnsetData: learnsetIndex ?? undefined,
    })
  }, [
    activeBattle,
    roster,
    effectiveBranch,
    onlyInGen,
    excludeLegendary,
    caughtOnly,
    caughtSet,
    movesMap,
    learnsetIndex,
  ])

  const displayedTeam = useMemo(() => {
    if (analysis) return analysis.teamMembers
    if (!activeBattle) return []
    if (!effectiveBranch) return activeBattle.team
    return activeBattle.team.filter((m) => !m.branch || m.branch === effectiveBranch)
  }, [analysis, activeBattle, effectiveBranch])

  const aceMember = displayedTeam.length > 0 ? displayedTeam[displayedTeam.length - 1] : null
  const allNoAbility =
    displayedTeam.length > 0 && displayedTeam.every((m) => !m.ability)

  const selectedHeatDetail = useMemo(() => {
    if (!selectedHeatType || !analysis) return null
    return analysis.typeHeat.find((item) => item.type === selectedHeatType) ?? null
  }, [selectedHeatType, analysis])

  // 提炼最关键的 1~3 条避坑提示（优先抗性果 / 特性免疫 / 太晶变属 / 世代差异 / 无特性）
  const prioritizedWarnings = useMemo(() => {
    const raw = analysis?.warnings ?? []
    const items: string[] = []
    const seen = new Set<string>()
    const add = (text: string) => {
      const clean = text.trim()
      if (!clean || seen.has(clean)) return
      seen.add(clean)
      items.push(clean)
    }

    const gimmickSet = new Set(activeBattle?.gimmickNotes ?? [])
    // 避坑列表优先过滤掉已经在上方机制脚本区独立展示的长脚本，避免重复啰嗦
    const filtered = raw.filter((w) => !gimmickSet.has(w))
    const weight = (msg: string) => {
      if (msg.includes('抗性果') || msg.includes('携带「')) return 0
      if (msg.includes('免疫') || msg.includes('特性「')) return 1
      if (msg.includes('太晶化')) return 2
      if (msg.includes('世代相克')) return 3
      if (msg.includes('额外招式')) return 5
      return 4
    }
    const ordered = [...filtered].sort((a, b) => weight(a) - weight(b))
    for (const msg of ordered) add(msg)
    if (allNoAbility) {
      add('本场作品无特性机制，请直接按属性相克与种族值应对。')
    }
    return items
  }, [analysis, activeBattle, allNoAbility])

  const visibleWarnings = showAllWarnings ? prioritizedWarnings : prioritizedWarnings.slice(0, 3)

  const mvpCardItems = useMemo<CounterCardItem[]>(() => {
    if (!analysis) return []
    return analysis.mvpCounters.map((mvp) =>
      mapMvpToCounterCard(mvp, displayedTeam.length, onlyInGen),
    )
  }, [analysis, displayedTeam.length, onlyInGen])

  const rosterKeyMap = useMemo(() => buildRosterKeyMap(roster), [roster])
  const myTeamEntries = useMemo(
    () =>
      activeTeam.members
        .map((slot, slotIndex) => {
          if (!slot) return null
          const entry = rosterKeyMap.get(slot.entryKey)
          if (!entry) return null
          return { slotIndex, slot, entry }
        })
        .filter((item): item is NonNullable<typeof item> => item !== null),
    [activeTeam.members, rosterKeyMap],
  )
  const myTeamReport = useMemo(() => {
    if (!activeBattle || myTeamCount === 0 || roster.length === 0) return null
    return evaluateTeamAgainstBoss(
      activeTeam.members,
      activeBattle,
      rosterKeyMap,
      movesMap,
      effectiveBranch,
    )
  }, [activeBattle, myTeamCount, roster.length, activeTeam.members, rosterKeyMap, movesMap, effectiveBranch])

  const assignedCountMap = useMemo(() => {
    const map = new Map<number, number>()
    if (!myTeamReport) return map
    for (const match of myTeamReport.matches) {
      if (match.bestCounterSlotIndex !== null) {
        map.set(
          match.bestCounterSlotIndex,
          (map.get(match.bestCounterSlotIndex) ?? 0) + 1,
        )
      }
    }
    return map
  }, [myTeamReport])

  if (!open || !trainer || !activeBattle) return null

  const isRaid7 = activeBattle.role === 'raid7'
  const isDefeated = defeatedBattleIds.has(activeBattle.id)
  const eraMeta = ERA_BADGE_META[activeBattle.typeChartEra] ?? ERA_BADGE_META['gen6+']
  // 跨身份徽章归属：只有当场次身份与主身份一致时才沿用专精属性配色，否则严格跟场次身份走（如青木切四天王显示星徽）
  const activeSpecialtyForBadge =
    activeBattle.role === trainer.primaryRole ? trainer.specialtyType : null

  const effectiveBackTo = (() => {
    const params = new URLSearchParams({
      tab: 'boss',
      boss: trainer.id,
      battle: activeBattle.id,
    })
    return backTo.includes('boss=') ? backTo : `/battle?${params.toString()}`
  })()

  const handleCompareAce = (entry: BattleRosterEntry) => {
    const aceDexId = aceMember?.dexId ?? trainer.aceSpeciesId
    clearCompare()
    setCompareSlot(0, entry.id)
    if (aceDexId > 0 && aceDexId !== entry.id) {
      setCompareSlot(1, aceDexId)
    }
    onClose()
    navigate('/compare')
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={`${trainer.nameZh} · ${activeBattle.title}`}
    >
      {/* 遮罩层 */}
      <div
        className="fixed inset-0 bg-slate-950/48 backdrop-blur-[2px] transition-opacity duration-200"
        onClick={onClose}
      />

      {/* 右侧抽屉本体 */}
      <aside className="relative z-10 flex h-full w-full max-w-4xl flex-col overflow-hidden border-l border-[var(--dex-border)]/80 bg-[var(--dex-screen-bg)]/96 shadow-2xl backdrop-blur-xl">
        {/* 顶部工具栏 */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--dex-border)]/70 bg-[var(--dex-panel-bg)]/80 px-4 py-2.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <Swords className="size-4 shrink-0 text-[var(--dex-accent)]" />
            <span className="truncate text-xs font-medium text-[var(--dex-text-muted)]">
              {trainer.region} · {ROLE_SHORT_LABELS[activeBattle.role]}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose()
                navigate(
                  `/battle?tab=team&forBoss=${encodeURIComponent(`${trainer.id}:${activeBattle.id}`)}`,
                )
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-amber-500/45 bg-amber-500/12 px-2.5 py-1 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-500/20 dark:border-amber-400/45 dark:bg-amber-400/15 dark:text-amber-200"
            >
              <Trophy className="size-3.5" />
              <span className="hidden sm:inline">针对此 Boss 一键配队</span>
              <span className="sm:hidden">配队</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleDefeated(activeBattle.id)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                isDefeated
                  ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:border-emerald-400/50 dark:bg-emerald-400/15 dark:text-emerald-200'
                  : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text-muted)] hover:border-emerald-500/40 hover:text-[var(--dex-text)]'
              }`}
            >
              {isDefeated ? (
                <CheckCircle2 className="size-3.5" />
              ) : (
                <Check className="size-3.5 opacity-70" />
              )}
              <span>{isDefeated ? '已攻略' : '标记已攻略'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="关闭攻略抽屉"
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text-muted)] transition-colors hover:bg-[var(--dex-panel-subtle)] hover:text-[var(--dex-text)]"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        {/* 可滚动主体 */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5 sm:py-5">
          <div className="space-y-6">
            {/* 头部：立绘 + 场次徽章 + 世代相克 + 版本切换 */}
            <header className="space-y-3.5">
              <div className="flex items-start gap-3.5 sm:gap-4">
                {isRaid7 && aceMember ? (
                  <div
                    className="relative flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-violet-400/50 p-2 shadow-sm"
                    style={{
                      background: aceMember.teraType
                        ? `linear-gradient(155deg, ${getTypeStyle(aceMember.teraType).softGlow}, rgba(30, 27, 75, 0.35))`
                        : 'linear-gradient(155deg, rgba(124, 58, 237, 0.25), rgba(30, 27, 75, 0.35))',
                    }}
                  >
                    <MediaImage
                      id={aceMember.mediaId}
                      fallbackId={aceMember.dexId}
                      alt={aceMember.nameZh}
                      className="size-full drop-shadow-md"
                      eager
                    />
                  </div>
                ) : (
                  <TrainerPortrait
                    slug={trainer.portraitSlug}
                    nameZh={trainer.nameZh}
                    aceMediaId={aceMember?.mediaId ?? trainer.aceMediaId}
                    aceSpeciesId={aceMember?.dexId ?? trainer.aceSpeciesId}
                    specialtyType={activeSpecialtyForBadge}
                    role={activeBattle.role}
                    className="h-32 w-24 sm:h-36 sm:w-28"
                    imgClassName="object-contain object-bottom"
                    eager
                  />
                )}

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-bold tracking-tight text-[var(--dex-text)] sm:text-2xl">
                      {trainer.nameZh}
                    </h2>
                    {activeBattle.isSignature && (
                      <span className="inline-flex items-center gap-0.5 rounded-full border border-amber-400/60 bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800 dark:text-amber-200">
                        <Star className="size-3 fill-current" />
                        招牌战
                      </span>
                    )}
                    {activeBattle.isSequentialBoss && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-rose-400/60 bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-rose-700 dark:text-rose-200">
                        <Layers className="size-3" />
                        6+1 连续战
                      </span>
                    )}
                  </div>

                  {/* 当前场次专属徽章（严格跟随场次切换） */}
                  <div className="flex flex-wrap items-center gap-2">
                    <BadgeEmblem
                      badge={activeBattle.badge}
                      role={activeBattle.role}
                      specialtyType={activeSpecialtyForBadge}
                      size="md"
                      showLabel
                    />
                    <span className="text-xs text-[var(--dex-text-muted)]">
                      {activeBattle.games.join(' / ')} · {FORMAT_LABELS[activeBattle.battleFormat]}
                    </span>
                  </div>

                  {/* 适用世代相克提示徽章 */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${eraMeta.toneClass}`}
                    >
                      {eraMeta.label}
                    </span>
                    {activeBattle.difficulty === 'challenge' && (
                      <span className="rounded-full border border-rose-400/50 bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:text-rose-300">
                        挑战模式
                      </span>
                    )}
                    {activeBattle.isRematch && (
                      <span className="rounded-full border border-indigo-400/50 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                        再战
                      </span>
                    )}
                  </div>

                  {trainer.summary && (
                    <p className="line-clamp-2 text-xs leading-relaxed text-[var(--dex-text-muted)]">
                      {trainer.summary}
                    </p>
                  )}
                </div>
              </div>

              {/* 版本 / 二周目 / 挑战模式场次切换 */}
              {sortedBattles.length > 1 && (
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {sortedBattles.map((battle) => {
                    const active = battle.id === activeBattle.id
                    const done = defeatedBattleIds.has(battle.id)
                    return (
                      <button
                        key={battle.id}
                        type="button"
                        onClick={() => onSelectBattle(battle.id)}
                        className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                          active
                            ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)]/12 text-[var(--dex-text)] shadow-xs'
                            : 'border-[var(--dex-border)]/80 bg-[var(--dex-panel-bg)]/70 text-[var(--dex-text-muted)] hover:border-[var(--dex-border)] hover:text-[var(--dex-text)]'
                        }`}
                      >
                        {battle.isSignature && (
                          <Star className="size-3 shrink-0 fill-amber-500 text-amber-500" />
                        )}
                        <span>{battle.title}</span>
                        {done && <CheckCircle2 className="size-3 shrink-0 text-emerald-500" />}
                      </button>
                    )
                  })}
                </div>
              )}

              {/* 御三家分支切换 */}
              {availableBranches.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-[var(--dex-text-muted)]">对手御三家分支：</span>
                  {availableBranches.map((branch) => {
                    const active = effectiveBranch === branch
                    const meta = BRANCH_META[branch]
                    return (
                      <button
                        key={branch}
                        type="button"
                        onClick={() => setSelectedBranch(branch)}
                        className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                          active
                            ? meta.activeClass
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/70 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                        }`}
                      >
                        {meta.label}
                      </button>
                    )
                  })}
                </div>
              )}
            </header>

            {/* 我方当前冠军配队迎战模拟 */}
            {myTeamReport && (
              <section className="rounded-2xl border border-sky-400/45 bg-sky-500/8 p-3.5">
                <button
                  type="button"
                  onClick={() => setTeamSimOpen((v) => !v)}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 text-left"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-[var(--dex-text)]">
                      <Trophy className="size-3.5 text-amber-500" />
                      我方「{activeTeam.name}」迎战模拟
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
                        myTeamReport.rating === '优势稳赢'
                          ? 'bg-emerald-500/18 text-emerald-800 dark:text-emerald-200'
                          : myTeamReport.rating === '势均力敌'
                            ? 'bg-amber-500/18 text-amber-800 dark:text-amber-200'
                            : 'bg-rose-500/18 text-rose-800 dark:text-rose-200'
                      }`}
                    >
                      {myTeamReport.rating}
                    </span>
                    <span className="lg-num text-[11px] text-[var(--dex-text-muted)]">
                      克制 {myTeamReport.coveredCount}/{myTeamReport.totalBossCount}
                    </span>
                  </div>
                  {teamSimOpen ? (
                    <ChevronUp className="size-4 shrink-0 text-[var(--dex-text-muted)]" />
                  ) : (
                    <ChevronDown className="size-4 shrink-0 text-[var(--dex-text-muted)]" />
                  )}
                </button>

                {teamSimOpen && (
                  <div className="mt-3 space-y-3 border-t border-sky-400/25 pt-3">
                    <p className="text-xs text-[var(--dex-text)]">{myTeamReport.summaryText}</p>
                    {myTeamReport.aceWarning && (
                      <p className="flex items-start gap-1.5 rounded-xl bg-amber-500/12 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200">
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                        <span>{myTeamReport.aceWarning}</span>
                      </p>
                    )}

                    {/* 第一段：我方出战阵容展示条 */}
                    {myTeamEntries.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--dex-text-muted)]">
                          <span>我方出战阵容</span>
                          <span className="rounded-full bg-sky-500/12 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-sky-800 dark:text-sky-200">
                            {myTeamEntries.length} 只
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                          {myTeamEntries.map(({ slotIndex, entry }) => {
                            const displayName = getMemberDisplayName(entry)
                            const assignedCount = assignedCountMap.get(slotIndex) ?? 0
                            return (
                              <div
                                key={`${entry.key}-${slotIndex}`}
                                title={
                                  assignedCount > 0
                                    ? `${displayName} · 推荐应对 ${assignedCount} 只对手`
                                    : `${displayName} · 待命`
                                }
                                className={`relative flex flex-col items-center gap-1 rounded-xl border p-1.5 text-center ${
                                  assignedCount > 0
                                    ? 'border-emerald-500/40 bg-emerald-500/8'
                                    : 'border-[var(--dex-border)]/70 bg-[var(--dex-panel-bg)]/80'
                                }`}
                              >
                                {assignedCount > 0 && (
                                  <span className="absolute top-1 right-1 rounded-full bg-emerald-500/20 px-1 py-0.2 text-[9px] font-bold leading-tight text-emerald-800 dark:text-emerald-200">
                                    打{assignedCount}只
                                  </span>
                                )}
                                <MediaImage
                                  id={entry.mediaId}
                                  fallbackId={entry.id}
                                  alt={displayName}
                                  className="size-10 shrink-0"
                                />
                                <span className="w-full truncate text-[10px] font-semibold text-[var(--dex-text)]">
                                  {displayName}
                                </span>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )}

                    {/* 第二段：逐只对位建议（我方应对 → 对手） */}
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-[var(--dex-text-muted)]">
                        逐只对位建议（我方应对 → 对手）
                      </p>
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {myTeamReport.matches.map((match) => (
                          <div
                            key={`${match.bossDexId}-${match.bossIndex}`}
                            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--dex-border)]/70 bg-[var(--dex-panel-bg)]/85 px-2.5 py-1.5 text-[11px]"
                          >
                            {/* 左侧：我方推荐出战者 */}
                            <div
                              className={`flex min-w-0 flex-1 items-center gap-1.5 rounded-lg px-1.5 py-1 ${
                                match.verdict === 'dominate' || match.verdict === 'advantage'
                                  ? 'bg-emerald-500/12'
                                  : match.verdict === 'risky'
                                    ? 'bg-rose-500/10'
                                    : 'bg-sky-500/10'
                              }`}
                            >
                              {match.bestCounterEntry ? (
                                <MediaImage
                                  id={match.bestCounterEntry.mediaId}
                                  fallbackId={match.bestCounterEntry.id}
                                  alt={match.bestCounterName ?? ''}
                                  className="size-7 shrink-0"
                                />
                              ) : (
                                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-black/[0.06] text-[10px] text-[var(--dex-text-muted)] dark:bg-white/[0.1]">
                                  —
                                </span>
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="truncate font-bold text-[var(--dex-text)]">
                                  {match.bestCounterName ?? '无'}
                                </p>
                                <span
                                  className={`lg-num inline-block rounded px-1 text-[9.5px] font-bold leading-tight ${
                                    match.verdict === 'dominate' || match.verdict === 'advantage'
                                      ? 'bg-emerald-500/18 text-emerald-800 dark:text-emerald-200'
                                      : match.verdict === 'risky'
                                        ? 'bg-rose-500/18 text-rose-800 dark:text-rose-200'
                                        : 'bg-black/[0.06] text-[var(--dex-text-muted)] dark:bg-white/[0.1]'
                                  }`}
                                >
                                  {match.bestAttackType ? `${match.bestAttackType} ` : ''}
                                  {match.bestAttackMultiplier}×
                                </span>
                              </div>
                            </div>

                            <span className="shrink-0 text-xs font-bold text-[var(--dex-text-muted)]">
                              →
                            </span>

                            {/* 右侧：Boss 对手 */}
                            <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5 rounded-lg bg-black/[0.04] px-1.5 py-1 dark:bg-white/[0.06]">
                              <div className="min-w-0 text-right">
                                <p className="truncate font-semibold text-[var(--dex-text)]">
                                  {match.bossNameZh}
                                </p>
                                <span className="text-[9.5px] text-[var(--dex-text-muted)]">对手</span>
                              </div>
                              <MediaImage
                                id={match.bossMediaId}
                                fallbackId={match.bossDexId}
                                alt={match.bossNameZh}
                                className="size-6 shrink-0"
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          onClose()
                          navigate('/battle?tab=team')
                        }}
                        className="cursor-pointer text-[11px] font-semibold text-sky-700 hover:underline dark:text-sky-300"
                      >
                        回冠军配队调整阵容 →
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* 内容块 1：对方全队阵容 */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-[var(--dex-text)]">
                    对方全队阵容
                  </h3>
                  <span className="rounded-full bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--dex-text-muted)]">
                    {displayedTeam.length} 只
                  </span>
                </div>
                {!movesMap && (
                  <button
                    type="button"
                    disabled={loadingMoves}
                    onClick={onEnsureMoveData}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/80 px-2.5 py-0.5 text-[11px] font-medium text-[var(--dex-text-muted)] transition-colors hover:border-[var(--dex-accent)]/50 hover:text-[var(--dex-text)] disabled:cursor-wait disabled:opacity-60"
                  >
                    {loadingMoves && <Loader2 className="size-3 animate-spin" />}
                    <span>{loadingMoves ? '载入招式信息中...' : '显示招式属性与威力'}</span>
                  </button>
                )}
              </div>

              {activeBattle.isSequentialBoss && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-400/45 bg-rose-500/10 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
                  <Layers className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    本场为 <strong>6+1 连续战</strong>，击败前段阵容后会直接进入后续形态阶段，建议留足血量与 PP。
                  </span>
                </div>
              )}

              {activeBattle.gimmickNotes.length > 0 && (
                <div className="space-y-1.5 rounded-2xl border border-violet-400/40 bg-violet-500/8 px-3.5 py-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-violet-800 dark:text-violet-200">
                    <Sparkles className="size-3.5" />
                    <span>{isRaid7 ? '血线与行动脚本' : '战斗机制提示'}</span>
                  </div>
                  <ul className="space-y-1 text-xs leading-relaxed text-[var(--dex-text)]/90">
                    {activeBattle.gimmickNotes.map((note, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <span className="mt-1.5 size-1 shrink-0 rounded-full bg-violet-500" />
                        <span>{note}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div
                className={`grid gap-2.5 ${
                  displayedTeam.length === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
                }`}
              >
                {displayedTeam.map((member, idx) => (
                  <BossMemberCard
                    key={`${member.dexId}-${member.formKey}-${idx}`}
                    member={member}
                    isAce={idx === displayedTeam.length - 1}
                    movesMap={movesMap}
                    isDark={isDark}
                  />
                ))}
              </div>
            </section>

            {/* 内容块 2：全队弱点热力条 */}
            <section className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--dex-text)]">
                  全队弱点热力条
                </h3>
                <span className="text-[11px] text-[var(--dex-text-muted)]">
                  数字表示可绝佳打击只数 · 点击属性看明细
                </span>
              </div>

              {analysis ? (
                <>
                  <div className="dex-table-scroll pb-1">
                    <div className="grid min-w-[612px] grid-cols-9 gap-1.5">
                      {analysis.typeHeat.map((heat) => {
                        const style = getTypeStyle(heat.type)
                        const isSelected = selectedHeatType === heat.type
                        const hasQuad = heat.quadEffectiveCount > 0
                        const hasSe = heat.superEffectiveCount > 0
                        const hasImmuneOnly = !hasSe && heat.immuneCount > 0
                        return (
                          <button
                            key={heat.type}
                            type="button"
                            onClick={() =>
                              setSelectedHeatType((prev) =>
                                prev === heat.type ? null : heat.type,
                              )
                            }
                            title={getHeatTooltip(heat)}
                            className={`relative flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border px-1 py-1.5 text-center transition-all ${
                              isSelected
                                ? 'ring-2 ring-[var(--dex-accent)]/70'
                                : 'hover:border-[var(--dex-accent)]/45'
                            }`}
                            style={{
                              borderColor: isSelected
                                ? style.hex
                                : hasQuad
                                  ? 'rgba(225, 29, 72, 0.55)'
                                  : hasSe
                                    ? `${style.hex}66`
                                    : 'var(--dex-border)',
                              backgroundColor: hasQuad
                                ? isDark
                                  ? 'rgba(190, 18, 60, 0.24)'
                                  : 'rgba(255, 228, 230, 0.85)'
                                : hasSe
                                  ? isDark
                                    ? style.bgDark
                                    : style.bgLight
                                  : hasImmuneOnly
                                    ? isDark
                                      ? 'rgba(15, 23, 42, 0.6)'
                                      : 'rgba(226, 232, 240, 0.7)'
                                    : 'var(--dex-panel-bg)',
                            }}
                          >
                            <div className="flex items-center gap-1">
                              <TypeIcon
                                type={heat.type}
                                className="size-3"
                                color={isDark ? style.textDark : style.hex}
                              />
                              <span className="text-[11px] font-medium text-[var(--dex-text)]">
                                {heat.type}
                              </span>
                            </div>

                            <div className="flex items-center justify-center gap-1">
                              {hasSe ? (
                                <span
                                  className={`text-xs font-bold tabular-nums ${
                                    hasQuad
                                      ? 'text-rose-700 dark:text-rose-300'
                                      : 'text-[var(--dex-text)]'
                                  }`}
                                >
                                  {heat.superEffectiveCount}
                                </span>
                              ) : hasImmuneOnly ? (
                                <span className="text-[10.5px] font-medium text-[var(--dex-text-muted)]">
                                  免
                                </span>
                              ) : (
                                <span className="text-[11px] tabular-nums text-[var(--dex-text-muted)]/70">
                                  0
                                </span>
                              )}

                              {hasQuad && (
                                <span className="rounded bg-rose-600 px-1 text-[9px] font-bold leading-3.5 text-white">
                                  4×
                                </span>
                              )}
                              {!hasQuad && heat.berryBlockedNames.length > 0 && (
                                <span
                                  aria-label="有抗性果减半"
                                  className="size-1.5 rounded-full bg-amber-500"
                                />
                              )}
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {/* 选中属性时的逐怪明细 */}
                  {selectedHeatDetail && (
                    <div className="rounded-xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-bg)]/85 p-2.5">
                      <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-1.5 font-medium text-[var(--dex-text)]">
                          <TypeBadge type={selectedHeatDetail.type} size="sm" />
                          对本队逐只倍率
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedHeatType(null)}
                          className="cursor-pointer text-[11px] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
                        >
                          收起
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedHeatDetail.perMember.map((cell, i) => {
                          const eff = getEffectivenessStyle(cell.multiplier)
                          return (
                            <div
                              key={`${cell.dexId}-${i}`}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--dex-border)]/70 bg-[var(--dex-panel-subtle)]/50 px-2 py-1 text-[11px]"
                            >
                              <span className="font-medium text-[var(--dex-text)]">
                                {cell.nameZh}
                              </span>
                              <span className={`rounded px-1 text-[10px] font-semibold ${eff.className}`}>
                                {eff.label}
                              </span>
                              {cell.blockedByAbility && (
                                <span className="text-[10px] text-[var(--dex-text-muted)]">
                                  ({cell.blockedByAbility})
                                </span>
                              )}
                              {cell.weakenedByBerry && (
                                <span className="text-[10px] font-medium text-amber-700 dark:text-amber-300">
                                  {cell.weakenedByBerry}减半
                                </span>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {/* 精炼避坑提示 */}
                  {prioritizedWarnings.length > 0 && (
                    <div className="space-y-1.5 rounded-2xl border border-amber-400/35 bg-amber-500/8 px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-200">
                          <ShieldAlert className="size-3.5" />
                          实战避坑提示
                        </span>
                        {prioritizedWarnings.length > 3 && (
                          <button
                            type="button"
                            onClick={() => setShowAllWarnings((v) => !v)}
                            className="inline-flex cursor-pointer items-center gap-0.5 text-[11px] font-medium text-amber-800/85 hover:text-amber-900 dark:text-amber-200/85 dark:hover:text-amber-100"
                          >
                            {showAllWarnings ? (
                              <>
                                收起 <ChevronUp className="size-3" />
                              </>
                            ) : (
                              <>
                                全部 {prioritizedWarnings.length} 条 <ChevronDown className="size-3" />
                              </>
                            )}
                          </button>
                        )}
                      </div>
                      <ul className="space-y-1 text-xs leading-relaxed text-[var(--dex-text)]/90">
                        {visibleWarnings.map((tip, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <span className="mt-1.5 size-1 shrink-0 rounded-full bg-amber-500" />
                            <span>{tip}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              ) : (
                <div className="rounded-xl border border-dashed border-[var(--dex-border)] py-6 text-center text-xs text-[var(--dex-text-muted)]">
                  正在载入对战名录以计算热力条...
                </div>
              )}
            </section>

            {/* 内容块 3：一穿多通关主力推荐 */}
            <section className="space-y-3 pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--dex-text)]">
                  一穿多通关主力推荐
                </h3>

                {/* 仅放 3 枚一键胶囊 */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setOnlyInGen((v) => !v)}
                    title="按当前场次所属世代（含同世代其他作品）筛选"
                    className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                      onlyInGen
                        ? 'border-[var(--dex-accent)]/60 bg-[var(--dex-accent)]/12 text-[var(--dex-text)]'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/70 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                    }`}
                  >
                    仅本世代过签
                  </button>
                  <button
                    type="button"
                    onClick={() => setExcludeLegendary((v) => !v)}
                    className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                      excludeLegendary
                        ? 'border-[var(--dex-accent)]/60 bg-[var(--dex-accent)]/12 text-[var(--dex-text)]'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/70 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                    }`}
                  >
                    排除神兽
                  </button>
                  <button
                    type="button"
                    onClick={() => setCaughtOnly((v) => !v)}
                    className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                      caughtOnly
                        ? 'border-[var(--dex-accent)]/60 bg-[var(--dex-accent)]/12 text-[var(--dex-text)]'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/70 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                    }`}
                  >
                    仅已收服
                  </button>
                </div>
              </div>

              {!movesMap && !loadingMoves && mvpCardItems.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--dex-border)]/75 bg-[var(--dex-panel-bg)]/70 px-3 py-2 text-xs text-[var(--dex-text-muted)]">
                  <span>载入招式字典后，可为每位推荐打手补齐可学克制实招。</span>
                  <button
                    type="button"
                    onClick={onEnsureMoveData}
                    className="cursor-pointer rounded-full border border-[var(--dex-accent)]/50 bg-[var(--dex-accent)]/10 px-2.5 py-0.5 font-medium text-[var(--dex-text)] transition-colors hover:bg-[var(--dex-accent)]/18"
                  >
                    载入推荐实招
                  </button>
                </div>
              )}

              <CounterCardGrid
                items={mvpCardItems}
                initialBatchSize={6}
                backTo={effectiveBackTo}
                backLabel="返回对战工坊"
                loadingMoves={loadingMoves}
                compareActionLabel="对比王牌"
                onCompareClick={handleCompareAce}
                emptyText={
                  caughtOnly
                    ? '已收服宝可梦中暂未找到合适主力，可关闭「仅已收服」查看全部推荐。'
                    : onlyInGen
                      ? '当前世代过签池（含同世代其他作品）下暂无推荐主力，可关闭「仅本世代过签」查看跨世代对策。'
                      : '暂未匹配到合适的推荐打手。'
                }
              />
            </section>
          </div>
        </div>
      </aside>
    </div>,
    document.body,
  )
}
