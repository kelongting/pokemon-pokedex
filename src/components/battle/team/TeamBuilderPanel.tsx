import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ChevronDown,
  Crown,
  MoreHorizontal,
  Plus,
  Share2,
  Sparkles,
  Trash2,
  Trophy,
  Users,
  Search,
  Edit3,
  BookOpen,
} from 'lucide-react'
import { MediaImage } from '@/components/MediaImage'
import { GlassActionButton, GlassTabs } from '@/components/liquid-glass'
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog'
import { toast } from '@/components/liquid-glass/glass-toast'
import { useTheme } from '@/hooks/useTheme'
import { useBackHandler } from '@/lib/backHandler'
import { isAndroidApp } from '@/lib/platform'
import {
  POPULAR_CORE_KEYS,
  POPULAR_CORE_KEYS_BY_GEN,
  TEAM_GENERATION_META,
  TEAM_TEMPLATES,
} from '@/data/teamTemplates'
import { useTrainerProgress } from '@/hooks/useTrainerProgress'
import { indexBattleRoster, searchBattleRoster } from '@/lib/battleRosterSearch'
import {
  analyzeTeamHealth,
  buildRecommendedMovesForEntry,
  buildRosterKeyMap,
  generateTeamForBoss,
  generateTeamFromCore,
  getEntryFirstGen,
  getMemberDisplayName,
  proposeTeamFixes,
} from '@/lib/teamBuilderEngine'
import { updateActiveTeamGenConfig, useCustomTeams } from '@/lib/teamStorage'
import { TeamHealthDashboard } from './TeamHealthDashboard'
import { TeamMemberDrawer } from './TeamMemberDrawer'
import { TeamPickerDrawer } from './TeamPickerDrawer'
import { TeamRosterStage } from './TeamRosterStage'
import { TeamShareDialog } from './TeamShareDialog'
import { TeamTemplateGallery } from './TeamTemplateGallery'
import type { BattleRosterEntry, BossBattlesDataset } from '@/types/battle'
import type { MoveEntryDict, MoveLearnsetData, PokemonTypeZh } from '@/types/pokemon'
import type { TeamFixProposal, TeamMemberSlot, TeamTemplate } from '@/types/team'

export interface TeamBuilderPanelProps {
  roster: BattleRosterEntry[]
  movesMap: Map<string, MoveEntryDict> | null
  learnsetIndex: MoveLearnsetData | null
  loadingMoves: boolean
  bossDataset: BossBattlesDataset | null
  initialCore: { id: number; formKey: string } | null
  initialForBoss: { trainerId: string; battleId: string } | null
  onEnsureMoveData: () => void
  onEnsureBossData: () => void
  onConsumeTriggers: () => void
  onNavigateToBossTest: () => void
}

type SubView = 'workbench' | 'templates'
type GenMode = 'auto' | 'all' | number

const GEN_META_MAP = new Map(TEAM_GENERATION_META.map((item) => [item.gen, item]))

function getGenBadgeText(mode: GenMode): string {
  if (mode === 'auto') return '跟随本命世代'
  if (mode === 'all') return '全世代混搭'
  const meta = GEN_META_MAP.get(mode)
  return meta ? `${meta.shortLabel} · ${meta.gamesLabel}` : `第 ${mode} 代`
}

export function TeamBuilderPanel({
  roster,
  movesMap,
  learnsetIndex,
  loadingMoves,
  bossDataset,
  initialCore,
  initialForBoss,
  onEnsureMoveData,
  onEnsureBossData,
  onConsumeTriggers,
  onNavigateToBossTest,
}: TeamBuilderPanelProps) {
  const isAndroid = isAndroidApp()
  const { caughtSet } = useTrainerProgress()
  const { isDark, dialogOptics } = useTheme()
  const {
    teams,
    activeTeam,
    filledCount,
    setActiveTeam,
    createTeam,
    renameActiveTeam,
    deleteTeam,
    replaceActiveTeamMembers,
    applyTemplateToActiveTeam,
    setTeamSlot,
    clearActiveTeam,
    swapTeamSlots,
    toggleSlotLocked,
  } = useCustomTeams()

  const [subView, setSubView] = useState<SubView>('workbench')
  const [excludeLegendary, setExcludeLegendary] = useState(true)
  const [caughtOnly, setCaughtOnly] = useState(false)
  const [genMode, setGenMode] = useState<GenMode>(() =>
    activeTeam.targetGen === undefined
      ? 'auto'
      : activeTeam.targetGen === null
        ? 'all'
        : activeTeam.targetGen,
  )
  const [nativeGenOnly, setNativeGenOnly] = useState<boolean>(() =>
    Boolean(activeTeam.nativeGenOnly),
  )

  const [editingSlotIdx, setEditingSlotIdx] = useState<number | null>(null)
  const [pickerState, setPickerState] = useState<{
    open: boolean
    slotIndex: number
    resistType: PokemonTypeZh | null
  }>({ open: false, slotIndex: 0, resistType: null })
  const [shareOpen, setShareOpen] = useState(false)
  const [teamMenuOpen, setTeamMenuOpen] = useState(false)
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)
  const [coreSearchOpen, setCoreSearchOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [renameDraft, setRenameDraft] = useState('')
  const [renameDiscardOpen, setRenameDiscardOpen] = useState(false)
  const suppressRenameBlurRef = useRef(false)
  const [fixProposals, setFixProposals] = useState<TeamFixProposal[]>([])
  const [coreQuery, setCoreQuery] = useState('')
  const [actionResetKey, setActionResetKey] = useState(0)

  const teamMenuRef = useRef<HTMLDivElement>(null)
  const moreMenuRef = useRef<HTMLDivElement>(null)
  const coreSearchWrapRef = useRef<HTMLDivElement>(null)
  const consumedCoreRef = useRef<string | null>(null)
  const consumedBossRef = useRef<string | null>(null)
  const lastTeamIdRef = useRef<string>(activeTeam.id)

  // 切换已保存队伍时，同步恢复该队记住的所属世代与新宠偏好
  useEffect(() => {
    if (lastTeamIdRef.current === activeTeam.id) return
    lastTeamIdRef.current = activeTeam.id
    setGenMode(
      activeTeam.targetGen === undefined
        ? 'auto'
        : activeTeam.targetGen === null
          ? 'all'
          : activeTeam.targetGen,
    )
    setNativeGenOnly(Boolean(activeTeam.nativeGenOnly))
  }, [activeTeam.id, activeTeam.targetGen, activeTeam.nativeGenOnly])

  useBackHandler(
    teamMenuOpen || moreMenuOpen || coreSearchOpen,
    () => {
      setTeamMenuOpen(false)
      setMoreMenuOpen(false)
      setCoreSearchOpen(false)
      return true
    },
    { priority: 12, id: 'team-builder-inline-menus' },
  )

  useBackHandler(
    renaming && !renameDiscardOpen,
    () => {
      if (renameDraft.trim() !== activeTeam.name.trim()) {
        suppressRenameBlurRef.current = true
        setRenameDiscardOpen(true)
        return true
      }
      setRenaming(false)
      return true
    },
    { priority: 20, id: 'team-builder-rename-draft' },
  )

  useBackHandler(
    renameDiscardOpen,
    () => {
      suppressRenameBlurRef.current = false
      setRenameDiscardOpen(false)
      return true
    },
    { priority: 25, id: 'team-builder-rename-discard-confirm' },
  )

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!teamMenuRef.current?.contains(e.target as Node)) setTeamMenuOpen(false)
      if (!moreMenuRef.current?.contains(e.target as Node)) setMoreMenuOpen(false)
      if (!coreSearchWrapRef.current?.contains(e.target as Node)) setCoreSearchOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCoreSearchOpen(false)
        setTeamMenuOpen(false)
        setMoreMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  const rosterMap = useMemo(() => buildRosterKeyMap(roster), [roster])
  const indexedRoster = useMemo(() => indexBattleRoster(roster), [roster])

  // 明确计算当前生效的数值世代（auto 时跟随 1 号核心或队内最高初登场世代）
  const genFilter = useMemo<number | null>(() => {
    if (typeof genMode === 'number') return genMode
    if (genMode === 'all') return null
    if (activeTeam.targetGen !== undefined) return activeTeam.targetGen
    const entries = activeTeam.members
      .map((s) => (s ? rosterMap.get(s.entryKey) : null))
      .filter((e): e is BattleRosterEntry => Boolean(e))
    if (entries.length === 0) return null
    return Math.max(...entries.map((e) => getEntryFirstGen(e)))
  }, [genMode, activeTeam.targetGen, activeTeam.members, rosterMap])

  const popularCores = useMemo(() => {
    const keys =
      typeof genMode === 'number'
        ? POPULAR_CORE_KEYS_BY_GEN[genMode] ?? POPULAR_CORE_KEYS
        : POPULAR_CORE_KEYS
    return keys
      .map((k) => rosterMap.get(k))
      .filter((e): e is BattleRosterEntry => Boolean(e))
  }, [genMode, rosterMap])

  const coreSearchResults = useMemo(() => {
    if (!coreQuery.trim()) return []
    return searchBattleRoster(indexedRoster, coreQuery, 12)
  }, [indexedRoster, coreQuery])

  const health = useMemo(
    () => analyzeTeamHealth(activeTeam.members, roster, rosterMap, movesMap, genFilter),
    [activeTeam.members, roster, rosterMap, movesMap, genFilter],
  )

  const handleGenModeChange = (nextMode: GenMode) => {
    setGenMode(nextMode)
    const persistedGen = nextMode === 'auto' ? undefined : nextMode === 'all' ? null : nextMode
    if (nextMode !== 'auto') {
      updateActiveTeamGenConfig(persistedGen, typeof nextMode === 'number' ? nativeGenOnly : false)
    } else {
      updateActiveTeamGenConfig(undefined, false)
      setNativeGenOnly(false)
    }
    if (typeof nextMode !== 'number') {
      setNativeGenOnly(false)
    }
  }

  const handleToggleNativeGenOnly = (
    next: boolean,
    options?: { offerRebuild?: boolean },
  ) => {
    setNativeGenOnly(next)
    if (genFilter !== null) {
      updateActiveTeamGenConfig(genFilter, next)
    }
    if (options?.offerRebuild && filledCount > 0 && genFilter !== null) {
      if (next) {
        toast.info(`已开启「仅限第 ${genFilter} 代本土新宠」`, {
          description: '当前已有阵容不会自动改写，可点右侧按钮立即保留核心重配。',
          action: {
            label: '立即重配',
            onAction: () => {
              setMoreMenuOpen(false)
              handleRebuildForGen(genFilter, true)
            },
          },
        })
      } else {
        toast.info(`已关闭「仅限第 ${genFilter} 代本土新宠」`, {
          description: `后续补位与重配将恢复包含 1–${genFilter} 代过签宝可梦。`,
          action: {
            label: '立即重配',
            onAction: () => {
              setMoreMenuOpen(false)
              handleRebuildForGen(genFilter, false)
            },
          },
        })
      }
    }
  }

  // 当核心自动生成发生时若招式数据尚未加载完成，待就绪后补全一次（仅补空招槽位）
  const pendingMoveFillTeamIdRef = useRef<string | null>(null)
  useEffect(() => {
    if (!movesMap || !learnsetIndex) return
    if (pendingMoveFillTeamIdRef.current !== activeTeam.id) return
    pendingMoveFillTeamIdRef.current = null
    let changed = false
    const next = activeTeam.members.map((slot) => {
      if (!slot || slot.moves.length > 0) return slot
      const entry = rosterMap.get(slot.entryKey)
      if (!entry) return slot
      const recs = buildRecommendedMovesForEntry(entry, movesMap, learnsetIndex, genFilter)
      if (recs.length === 0) return slot
      changed = true
      return { ...slot, moves: recs }
    })
    if (changed) {
      replaceActiveTeamMembers(next)
    }
  }, [movesMap, learnsetIndex, activeTeam.id, activeTeam.members, rosterMap, genFilter, replaceActiveTeamMembers])

  // 处理来自详情页的 ?core=<id>&form=<formKey> 一键成队
  useEffect(() => {
    if (!initialCore || roster.length === 0) return
    const sig = `${initialCore.id}:${initialCore.formKey}`
    if (consumedCoreRef.current === sig) return
    consumedCoreRef.current = sig
    const entry =
      rosterMap.get(`${initialCore.id}:${initialCore.formKey}`) ??
      rosterMap.get(`${initialCore.id}:default`) ??
      roster.find((r) => r.id === initialCore.id) ??
      null
    if (!entry) {
      onConsumeTriggers()
      return
    }
    const res = generateTeamFromCore([], roster, {
      coreEntry: entry,
      excludeLegendary,
      caughtOnly,
      caughtSet,
      genFilter: typeof genMode === 'number' ? genMode : null,
      nativeGenOnly: typeof genMode === 'number' ? nativeGenOnly : false,
      autoMatchCoreGen: genMode === 'auto',
      movesMap,
      learnsetData: learnsetIndex,
    })
    createTeam(res.teamName, res.members, null, {
      targetGen: res.resolvedGen,
      nativeGenOnly: typeof genMode === 'number' ? nativeGenOnly : false,
    })
    if (res.resolvedGen !== null) setGenMode(res.resolvedGen)
    if (!movesMap || !learnsetIndex) {
      pendingMoveFillTeamIdRef.current = null // 由下个 effect 补
      onEnsureMoveData()
    }
    setSubView('workbench')
    setFixProposals([])
    toast.success(`已围绕「${getMemberDisplayName(entry)}」一键生成 6 人阵容`, {
      description:
        res.genNotice ?? res.fallbackNote ?? '点击任意成员可微调招式与道具，或锁核后继续优化。',
    })
    onConsumeTriggers()
  }, [
    initialCore,
    roster,
    rosterMap,
    excludeLegendary,
    caughtOnly,
    caughtSet,
    genMode,
    nativeGenOnly,
    movesMap,
    learnsetIndex,
    createTeam,
    onEnsureMoveData,
    onConsumeTriggers,
  ])

  // 针对刚新建、成员全空招的队在后台招式就绪后自动补全一次
  useEffect(() => {
    if (!movesMap || !learnsetIndex) return
    if (activeTeam.sourceTemplateId) return
    const needsFill = activeTeam.members.some((s) => s && s.moves.length === 0)
    if (!needsFill) return
    const hasAutoGenLabel = activeTeam.name.endsWith('核心队') || activeTeam.name.startsWith('攻坚·')
    if (!hasAutoGenLabel) return
    let changed = false
    const next = activeTeam.members.map((slot) => {
      if (!slot || slot.moves.length > 0) return slot
      const entry = rosterMap.get(slot.entryKey)
      if (!entry) return slot
      const recs = buildRecommendedMovesForEntry(entry, movesMap, learnsetIndex, genFilter)
      if (recs.length === 0) return slot
      changed = true
      return { ...slot, moves: recs }
    })
    if (changed) replaceActiveTeamMembers(next)
  }, [movesMap, learnsetIndex, activeTeam, rosterMap, genFilter, replaceActiveTeamMembers])

  // 处理来自 Boss 详情抽屉的 ?forBoss=<trainerId>:<battleId>
  useEffect(() => {
    if (!initialForBoss || roster.length === 0) return
    const sig = `${initialForBoss.trainerId}:${initialForBoss.battleId}`
    if (consumedBossRef.current === sig) return
    if (!bossDataset) {
      onEnsureBossData()
      return
    }
    consumedBossRef.current = sig
    const trainer = bossDataset.trainers.find((t) => t.id === initialForBoss.trainerId)
    const battle = trainer?.battles.find((b) => b.id === initialForBoss.battleId)
    if (!trainer || !battle) {
      onConsumeTriggers()
      return
    }
    const res = generateTeamForBoss(battle, trainer.nameZh, roster, {
      excludeLegendary,
      caughtOnly,
      caughtSet,
      genFilter,
      nativeGenOnly: genFilter !== null ? nativeGenOnly : false,
      movesMap,
      learnsetData: learnsetIndex,
    })
    createTeam(res.teamName, res.members, null, {
      targetGen: res.resolvedGen,
      nativeGenOnly: genFilter !== null && res.resolvedGen === genFilter ? nativeGenOnly : false,
    })
    if (!movesMap || !learnsetIndex) onEnsureMoveData()
    setSubView('workbench')
    setFixProposals([])
    toast.success(`已为「${trainer.nameZh} · ${battle.title}」生成攻坚队`, {
      description: res.fallbackNote ?? '前 3 只为核心克制打手，其余 3 只补齐联防与攻速均衡。',
    })
    onConsumeTriggers()
  }, [
    initialForBoss,
    roster,
    bossDataset,
    excludeLegendary,
    caughtOnly,
    caughtSet,
    genFilter,
    nativeGenOnly,
    movesMap,
    learnsetIndex,
    createTeam,
    onEnsureBossData,
    onEnsureMoveData,
    onConsumeTriggers,
  ])

  const handleBuildFromCore = (entry: BattleRosterEntry) => {
    const snapshot = activeTeam.members.map((s) => (s ? { ...s } : null))
    const prevName = activeTeam.name
    const prevTpl = activeTeam.sourceTemplateId
    const prevGen = activeTeam.targetGen
    const prevNative = activeTeam.nativeGenOnly
    const useAuto = genMode === 'auto'
    const requestedGen = typeof genMode === 'number' ? genMode : null
    const res = generateTeamFromCore([], roster, {
      coreEntry: entry,
      excludeLegendary,
      caughtOnly,
      caughtSet,
      genFilter: requestedGen,
      nativeGenOnly: requestedGen !== null ? nativeGenOnly : false,
      autoMatchCoreGen: useAuto,
      movesMap,
      learnsetData: learnsetIndex,
    })
    replaceActiveTeamMembers(res.members, {
      name: res.teamName,
      sourceTemplateId: null,
      targetGen: res.resolvedGen,
      nativeGenOnly: requestedGen !== null && res.resolvedGen === requestedGen ? nativeGenOnly : false,
    })
    if (res.resolvedGen !== null) setGenMode(res.resolvedGen)
    else setGenMode('all')
    if (!movesMap || !learnsetIndex) onEnsureMoveData()
    setCoreQuery('')
    setCoreSearchOpen(false)
    setFixProposals([])
    setActionResetKey((k) => k + 1)
    toast.success(`已围绕「${getMemberDisplayName(entry)}」成队`, {
      description:
        [res.genNotice, res.fallbackNote].filter(Boolean).join(' · ') ||
        '核心已锁定，点「一键修复短板」或点击卡片微调。',
      action: {
        label: '撤销',
        onAction: () => {
          replaceActiveTeamMembers(snapshot, {
            name: prevName,
            sourceTemplateId: prevTpl,
            targetGen: prevGen,
            nativeGenOnly: prevNative,
          })
          setGenMode(prevGen === undefined ? 'auto' : prevGen === null ? 'all' : prevGen)
          setNativeGenOnly(Boolean(prevNative))
        },
      },
    })
  }

  const handleRebuildForGen = (targetGen: number | null, overrideNativeGenOnly?: boolean) => {
    const coreSlot = activeTeam.members.find((s) => s?.locked) ?? activeTeam.members.find(Boolean)
    const coreEntry = coreSlot ? rosterMap.get(coreSlot.entryKey) ?? null : null
    if (!coreEntry) return
    const snapshot = activeTeam.members.map((s) => (s ? { ...s } : null))
    const prevName = activeTeam.name
    const prevGen = activeTeam.targetGen
    const prevNative = activeTeam.nativeGenOnly
    const requestedNative = targetGen !== null ? (overrideNativeGenOnly ?? nativeGenOnly) : false
    const res = generateTeamFromCore([], roster, {
      coreEntry,
      excludeLegendary,
      caughtOnly,
      caughtSet,
      genFilter: targetGen,
      nativeGenOnly: requestedNative,
      autoMatchCoreGen: false,
      movesMap,
      learnsetData: learnsetIndex,
    })
    const resolvedNative =
      targetGen !== null && res.resolvedGen === targetGen ? requestedNative : false
    setGenMode(res.resolvedGen === null ? 'all' : res.resolvedGen)
    setNativeGenOnly(resolvedNative)
    replaceActiveTeamMembers(res.members, {
      name: res.teamName,
      sourceTemplateId: null,
      targetGen: res.resolvedGen,
      nativeGenOnly: resolvedNative,
    })
    if (!movesMap || !learnsetIndex) onEnsureMoveData()
    setFixProposals([])
    const targetLabel = targetGen === null ? '全世代混搭' : getGenBadgeText(res.resolvedGen ?? targetGen)
    toast.success(`已按「${targetLabel}」保留核心重配`, {
      description:
        [res.genNotice, res.fallbackNote].filter(Boolean).join(' · ') ||
        `其余 5 位已按${targetLabel}${resolvedNative ? '本土新宠池' : '过签池'}重新匹配。`,
      action: {
        label: '撤销',
        onAction: () => {
          replaceActiveTeamMembers(snapshot, {
            name: prevName,
            targetGen: prevGen,
            nativeGenOnly: prevNative,
          })
          setGenMode(prevGen === undefined ? 'auto' : prevGen === null ? 'all' : prevGen)
          setNativeGenOnly(Boolean(prevNative))
        },
      },
    })
  }

  const handleFillRemaining = () => {
    const res = generateTeamFromCore(activeTeam.members, roster, {
      excludeLegendary,
      caughtOnly,
      caughtSet,
      genFilter: typeof genMode === 'number' ? genMode : genMode === 'all' ? null : genFilter,
      nativeGenOnly: genFilter !== null ? nativeGenOnly : false,
      autoMatchCoreGen: genMode === 'auto',
      movesMap,
      learnsetData: learnsetIndex,
    })
    const snapshot = activeTeam.members.map((s) => (s ? { ...s } : null))
    replaceActiveTeamMembers(res.members, {
      targetGen: res.resolvedGen,
      nativeGenOnly: genFilter !== null ? nativeGenOnly : false,
    })
    if (!movesMap || !learnsetIndex) onEnsureMoveData()
    setFixProposals([])
    setActionResetKey((k) => k + 1)
    toast.success('已智能补齐完整 6 人阵容', {
      description:
        [res.genNotice, res.fallbackNote].filter(Boolean).join(' · ') ||
        '已优先补齐防线共弱、打击面与物特均衡。',
      action: {
        label: '撤销',
        onAction: () => replaceActiveTeamMembers(snapshot),
      },
    })
  }

  const handleApplyTemplate = (template: TeamTemplate) => {
    const snapshot = activeTeam.members.map((s) => (s ? { ...s } : null))
    const prevName = activeTeam.name
    const prevTpl = activeTeam.sourceTemplateId
    applyTemplateToActiveTeam(template)
    setSubView('workbench')
    setFixProposals([])
    toast.success(`已套用「${template.name}」`, {
      description: '可继续替换任意位置或直接带去测 Boss 攻坚。',
      action: {
        label: '撤销',
        onAction: () =>
          replaceActiveTeamMembers(snapshot, { name: prevName, sourceTemplateId: prevTpl }),
      },
    })
  }

  const handleRequestFix = () => {
    const props = proposeTeamFixes(activeTeam.members, roster, {
      excludeLegendary,
      caughtOnly,
      caughtSet,
      genFilter,
      nativeGenOnly: genFilter !== null ? nativeGenOnly : false,
      movesMap,
      learnsetData: learnsetIndex,
    })
    if (props.length === 0) {
      toast.info('当前阵容已非常均衡（或全部槽位已锁定）', {
        description: '如需微调，可点击卡片解锁对应槽位后再试。',
      })
      return
    }
    setFixProposals(props)
  }

  const handleApplyFix = (proposal: TeamFixProposal) => {
    const snapshot = activeTeam.members.map((s) => (s ? { ...s } : null))
    setTeamSlot(proposal.slotIndex, proposal.newSlot)
    setFixProposals([])
    toast.success(`已采纳优化：${proposal.summary}`, {
      description: `综合分 ${proposal.beforeScore} → ${proposal.afterScore}`,
      action: {
        label: '撤销',
        onAction: () => replaceActiveTeamMembers(snapshot),
      },
    })
  }

  const handleSlotClick = (slotIndex: number) => {
    if (activeTeam.members[slotIndex]) {
      setEditingSlotIdx(slotIndex)
    } else {
      setPickerState({ open: true, slotIndex, resistType: null })
    }
  }

  const handlePickMember = (slotIndex: number, nextSlot: TeamMemberSlot, autoAdvance = false) => {
    setTeamSlot(slotIndex, nextSlot)
    setFixProposals([])
    if (autoAdvance) {
      const nextEmpty = activeTeam.members.findIndex((s, i) => i !== slotIndex && s === null)
      if (nextEmpty >= 0) {
        setPickerState({ open: true, slotIndex: nextEmpty, resistType: null })
        return
      }
    }
    setPickerState((p) => ({ ...p, open: false, resistType: null }))
  }

  const handleFindResistForType = (type: PokemonTypeZh) => {
    const emptyIdx = activeTeam.members.findIndex((s) => s === null)
    const fallbackUnlocked = activeTeam.members.findIndex((s) => s && !s.locked)
    const targetIdx = emptyIdx >= 0 ? emptyIdx : fallbackUnlocked >= 0 ? fallbackUnlocked : 5
    setPickerState({ open: true, slotIndex: targetIdx, resistType: type })
  }

  const editingSlot = editingSlotIdx !== null ? activeTeam.members[editingSlotIdx] ?? null : null

  return (
    <div className={isAndroid ? 'flex flex-col gap-2.5' : 'flex flex-col gap-4'}>
      {/* 精简顶部控制条（P03 门控：安卓端改为紧凑两行式不折行控制条，桌面端零改动） */}
      {isAndroid ? (
        <div className="relative z-30 flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-2.5">
          {/* 第 1 行：视图切换 + 主行动 + 分享 + 更多 */}
          <div className="flex items-center justify-between gap-1.5">
            <div
              role="tablist"
              aria-label="冠军配队视图切换"
              className="inline-flex shrink-0 items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={subView === 'workbench'}
                onClick={() => setSubView('workbench')}
                className={`inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-full px-2.5 text-xs font-bold whitespace-nowrap transition-colors ${
                  subView === 'workbench'
                    ? 'bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                    : 'text-[var(--dex-text-muted)]'
                }`}
              >
                <Users className="size-3.5 shrink-0" />
                <span>配队 ({filledCount}/6)</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={subView === 'templates'}
                onClick={() => setSubView('templates')}
                className={`inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-full px-2.5 text-xs font-bold whitespace-nowrap transition-colors ${
                  subView === 'templates'
                    ? 'bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                    : 'text-[var(--dex-text-muted)]'
                }`}
              >
                <BookOpen className="size-3.5 shrink-0" />
                <span>模板 ({TEAM_TEMPLATES.length})</span>
              </button>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {filledCount > 0 && filledCount < 6 ? (
                <button
                  type="button"
                  onClick={handleFillRemaining}
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full bg-[var(--dex-accent)] px-2.5 text-[11px] font-bold whitespace-nowrap text-[var(--dex-accent-contrast)] active:scale-[0.98]"
                >
                  <Sparkles className="size-3 shrink-0" />
                  补齐 {6 - filledCount} 位
                </button>
              ) : filledCount === 6 ? (
                <button
                  type="button"
                  onClick={onNavigateToBossTest}
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full bg-[var(--dex-accent)] px-2.5 text-[11px] font-bold whitespace-nowrap text-[var(--dex-accent-contrast)] active:scale-[0.98]"
                >
                  <Crown className="size-3 shrink-0" />
                  测 Boss
                </button>
              ) : null}

              <button
                type="button"
                aria-label="分享或备份队伍"
                onClick={() => setShareOpen(true)}
                className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]"
              >
                <Share2 className="size-3.5" />
              </button>

              <div ref={moreMenuRef} className="relative">
                <button
                  type="button"
                  aria-label="更多配队设置"
                  onClick={() => setMoreMenuOpen((v) => !v)}
                  className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]"
                >
                  <MoreHorizontal className="size-4" />
                </button>
                {moreMenuOpen && (
                  <div className="absolute top-10 right-0 z-30 w-56 space-y-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-screen-bg)]/98 p-3 text-xs shadow-xl">
                    <p className="text-[10.5px] font-bold text-[var(--dex-text-muted)]">智能推荐偏好</p>
                    <label className="flex cursor-pointer items-center justify-between gap-2">
                      <span>排除传说/幻之宝可梦</span>
                      <input
                        type="checkbox"
                        checked={excludeLegendary}
                        onChange={(e) => setExcludeLegendary(e.target.checked)}
                        className="accent-sky-500"
                      />
                    </label>
                    <label className="flex cursor-pointer items-center justify-between gap-2">
                      <span>优先仅用已收服</span>
                      <input
                        type="checkbox"
                        checked={caughtOnly}
                        onChange={(e) => setCaughtOnly(e.target.checked)}
                        className="accent-emerald-500"
                      />
                    </label>
                    {genFilter !== null && (
                      <label className="flex cursor-pointer items-center justify-between gap-2">
                        <span>仅限第 {genFilter} 代本土新宠</span>
                        <input
                          type="checkbox"
                          checked={nativeGenOnly}
                          onChange={(e) =>
                            handleToggleNativeGenOnly(e.target.checked, { offerRebuild: true })
                          }
                          className="accent-violet-500"
                        />
                      </label>
                    )}
                    {filledCount > 0 && genFilter !== null && (
                      <button
                        type="button"
                        onClick={() => {
                          setMoreMenuOpen(false)
                          handleRebuildForGen(genFilter)
                        }}
                        className="flex w-full cursor-pointer items-center justify-center gap-1 rounded-xl border border-sky-400/45 bg-sky-500/10 py-1.5 text-[11px] font-semibold text-sky-800 dark:text-sky-200"
                      >
                        {nativeGenOnly
                          ? `按第 ${genFilter} 代本土新宠重配`
                          : `按第 ${genFilter} 代保留核心重配`}
                      </button>
                    )}
                    {filledCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const snapshot = activeTeam.members.map((s) => (s ? { ...s } : null))
                          clearActiveTeam()
                          setFixProposals([])
                          setMoreMenuOpen(false)
                          toast.info('已清空当前队伍', {
                            action: {
                              label: '撤销',
                              onAction: () => replaceActiveTeamMembers(snapshot),
                            },
                          })
                        }}
                        className="flex w-full cursor-pointer items-center justify-center gap-1 rounded-xl border border-rose-300/60 bg-rose-500/10 py-1.5 text-[11px] font-semibold text-rose-700 dark:border-rose-500/40 dark:text-rose-200"
                      >
                        <Trash2 className="size-3" />
                        清空当前队伍
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 第 2 行：队伍名选择 + 游玩世代选择（单行左右平分不换行） */}
          <div className="flex items-center gap-1.5">
            <div ref={teamMenuRef} className="relative min-w-0 flex-1">
              {renaming ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    renameActiveTeam(renameDraft)
                    setRenaming(false)
                  }}
                  className="flex items-center"
                >
                  <input
                    autoFocus
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.preventDefault()
                        if (renameDraft.trim() !== activeTeam.name.trim()) {
                          suppressRenameBlurRef.current = true
                          setRenameDiscardOpen(true)
                        } else {
                          setRenaming(false)
                        }
                      }
                    }}
                    onBlur={() => {
                      if (suppressRenameBlurRef.current || renameDiscardOpen) return
                      renameActiveTeam(renameDraft)
                      setRenaming(false)
                    }}
                    maxLength={28}
                    className="h-8 w-full rounded-full border border-sky-400/70 bg-[var(--dex-panel-bg)] px-3 text-xs font-semibold text-[var(--dex-text)] outline-none"
                  />
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setTeamMenuOpen((v) => !v)}
                  className="inline-flex h-8 w-full cursor-pointer items-center justify-between gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 text-xs font-semibold text-[var(--dex-text)]"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Trophy className="size-3.5 shrink-0 text-amber-500" />
                    <span className="truncate">{activeTeam.name}</span>
                  </span>
                  <ChevronDown className="size-3.5 shrink-0 opacity-65" />
                </button>
              )}

              {teamMenuOpen && (
                <div className="absolute top-10 left-0 z-30 w-64 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-screen-bg)]/98 p-1.5 shadow-xl">
                  <div className="max-h-56 space-y-0.5 overflow-y-auto">
                    {teams.map((t) => {
                      const active = t.id === activeTeam.id
                      const count = t.members.filter(Boolean).length
                      return (
                        <div
                          key={t.id}
                          className={`flex items-center justify-between gap-1 rounded-xl px-2 py-1.5 text-xs ${
                            active
                              ? 'bg-sky-500/16 font-bold text-sky-900 dark:text-sky-100'
                              : 'text-[var(--dex-text)]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTeam(t.id)
                              setTeamMenuOpen(false)
                              setFixProposals([])
                            }}
                            className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 text-left"
                          >
                            <span className="truncate">{t.name}</span>
                            <span className="lg-num shrink-0 text-[10px] opacity-70">{count}/6</span>
                          </button>
                          {teams.length > 1 && (
                            <button
                              type="button"
                              title="删除此队"
                              onClick={() => deleteTeam(t.id)}
                              className="cursor-pointer rounded p-0.5 text-[var(--dex-text-muted)]"
                            >
                              <Trash2 className="size-3" />
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                  <div className="mt-1 flex items-center gap-1 border-t border-[var(--dex-border)]/70 pt-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        createTeam()
                        setTeamMenuOpen(false)
                        setSubView('workbench')
                        setFixProposals([])
                      }}
                      className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-xl bg-black/[0.05] px-2 py-1.5 text-[11px] font-semibold text-[var(--dex-text)] dark:bg-white/[0.08]"
                    >
                      <Plus className="size-3" />
                      新建队伍
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRenameDraft(activeTeam.name)
                        setRenaming(true)
                        setTeamMenuOpen(false)
                      }}
                      className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-xl bg-black/[0.05] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--dex-text)] dark:bg-white/[0.08]"
                    >
                      <Edit3 className="size-3" />
                      改名
                    </button>
                  </div>
                </div>
              )}
            </div>

            <select
              aria-label="当前游玩世代"
              value={genMode === 'auto' ? 'auto' : genMode === 'all' ? 'all' : String(genMode)}
              onChange={(e) => {
                const v = e.target.value
                if (v === 'auto') handleGenModeChange('auto')
                else if (v === 'all') handleGenModeChange('all')
                else handleGenModeChange(Number(v))
              }}
              className="h-8 max-w-[46%] shrink-0 cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 text-[11px] font-semibold text-[var(--dex-text)] outline-none"
            >
              <option value="auto">跟随本命世代</option>
              {TEAM_GENERATION_META.map((item) => (
                <option key={item.gen} value={item.gen}>
                  {item.shortLabel}·{item.gamesLabel}
                </option>
              ))}
              <option value="all">全世代混搭</option>
            </select>
          </div>

          {filledCount > 0 && genFilter !== null && genFilter !== 9 && subView === 'workbench' && (
            <button
              type="button"
              onClick={() => handleRebuildForGen(9)}
              className="inline-flex h-7 w-fit cursor-pointer items-center gap-1 rounded-full border border-sky-400/50 bg-sky-500/12 px-2.5 text-[11px] font-semibold whitespace-nowrap text-sky-800 dark:text-sky-200"
            >
              <Sparkles className="size-3 shrink-0" />
              保留核心按第 9 代朱/紫重配
            </button>
          )}
        </div>
      ) : (
        <div className="relative z-30 flex flex-wrap items-center justify-between gap-2.5 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-3 backdrop-blur-md">
          <div className="flex flex-wrap items-center gap-2">
            <GlassTabs<SubView>
              aria-label="冠军配队视图切换"
              value={subView}
              onValueChange={setSubView}
              size="sm"
              options={[
                {
                  value: 'workbench',
                  label: `配队台 (${filledCount}/6)`,
                  icon: <Users />,
                },
                {
                  value: 'templates',
                  label: `大神模板库 (${TEAM_TEMPLATES.length})`,
                  icon: <BookOpen />,
                },
              ]}
            />

            {/* 队伍切换胶囊 */}
            <div ref={teamMenuRef} className="relative">
              {renaming ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    renameActiveTeam(renameDraft)
                    setRenaming(false)
                  }}
                  className="flex items-center gap-1"
                >
                  <input
                    autoFocus
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.preventDefault()
                        if (renameDraft.trim() !== activeTeam.name.trim()) {
                          suppressRenameBlurRef.current = true
                          setRenameDiscardOpen(true)
                        } else {
                          setRenaming(false)
                        }
                      }
                    }}
                    onBlur={() => {
                      if (suppressRenameBlurRef.current || renameDiscardOpen) return
                      renameActiveTeam(renameDraft)
                      setRenaming(false)
                    }}
                    maxLength={28}
                    className="h-8 w-40 rounded-full border border-sky-400/70 bg-[var(--dex-panel-bg)] px-3 text-xs font-semibold text-[var(--dex-text)] outline-none"
                  />
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setTeamMenuOpen((v) => !v)}
                  className="inline-flex h-8 max-w-[200px] cursor-pointer items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75 px-3 text-xs font-semibold text-[var(--dex-text)] transition-colors hover:border-sky-400/60"
                >
                  <Trophy className="size-3.5 shrink-0 text-amber-500" />
                  <span className="truncate">{activeTeam.name}</span>
                  <ChevronDown className="size-3.5 shrink-0 opacity-65" />
                </button>
              )}

              {teamMenuOpen && (
                <div className="absolute top-10 left-0 z-30 w-64 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-screen-bg)]/98 p-1.5 shadow-xl backdrop-blur-xl">
                  <div className="max-h-56 space-y-0.5 overflow-y-auto">
                    {teams.map((t) => {
                      const active = t.id === activeTeam.id
                      const count = t.members.filter(Boolean).length
                      return (
                        <div
                          key={t.id}
                          className={`flex items-center justify-between gap-1 rounded-xl px-2 py-1.5 text-xs ${
                            active
                              ? 'bg-sky-500/16 font-bold text-sky-900 dark:text-sky-100'
                              : 'text-[var(--dex-text)] hover:bg-black/[0.045] dark:hover:bg-white/[0.07]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTeam(t.id)
                              setTeamMenuOpen(false)
                              setFixProposals([])
                            }}
                            className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 text-left"
                          >
                            <span className="truncate">{t.name}</span>
                            <span className="lg-num shrink-0 text-[10px] opacity-70">{count}/6</span>
                          </button>
                          {teams.length > 1 && (
                            <button
                              type="button"
                              title="删除此队"
                              onClick={() => deleteTeam(t.id)}
                              className="cursor-pointer rounded p-0.5 text-[var(--dex-text-muted)] hover:text-rose-500"
                            >
                              <Trash2 className="size-3" />
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                  <div className="mt-1 flex items-center gap-1 border-t border-[var(--dex-border)]/70 pt-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        createTeam()
                        setTeamMenuOpen(false)
                        setSubView('workbench')
                        setFixProposals([])
                      }}
                      className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-xl bg-black/[0.05] px-2 py-1.5 text-[11px] font-semibold text-[var(--dex-text)] hover:bg-black/[0.09] dark:bg-white/[0.08]"
                    >
                      <Plus className="size-3" />
                      新建队伍
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRenameDraft(activeTeam.name)
                        setRenaming(true)
                        setTeamMenuOpen(false)
                      }}
                      className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-xl bg-black/[0.05] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--dex-text)] hover:bg-black/[0.09] dark:bg-white/[0.08]"
                    >
                      <Edit3 className="size-3" />
                      改名
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* 显式游玩世代选择器（工作台常驻可见） */}
            <select
              aria-label="当前游玩世代"
              value={genMode === 'auto' ? 'auto' : genMode === 'all' ? 'all' : String(genMode)}
              onChange={(e) => {
                const v = e.target.value
                if (v === 'auto') handleGenModeChange('auto')
                else if (v === 'all') handleGenModeChange('all')
                else handleGenModeChange(Number(v))
              }}
              className="h-8 cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75 px-3 text-xs font-semibold text-[var(--dex-text)] outline-none transition-colors hover:border-sky-400/60"
            >
              <option value="auto">智能跟随本命世代</option>
              {TEAM_GENERATION_META.map((item) => (
                <option key={item.gen} value={item.gen}>
                  {item.shortLabel} · {item.gamesLabel}
                </option>
              ))}
              <option value="all">全世代自由混搭</option>
            </select>

            {/* 已有完整队伍且处于老世代时，支持保留核心一键切第 9 代朱紫重配 */}
            {filledCount > 0 && genFilter !== null && genFilter !== 9 && subView === 'workbench' && (
              <button
                type="button"
                onClick={() => handleRebuildForGen(9)}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-sky-400/50 bg-sky-500/12 px-2.5 text-[11px] font-semibold text-sky-800 transition-colors hover:bg-sky-500/20 dark:text-sky-200"
              >
                <Sparkles className="size-3" />
                按第 9 代朱/紫重配
              </button>
            )}
          </div>

          {/* 右侧单一主焦点 + 分享 + ··· */}
          <div className="flex items-center gap-2">
            {filledCount > 0 && filledCount < 6 ? (
              <GlassActionButton
                size="sm"
                resetKey={actionResetKey}
                resetAfter={900}
                icon={<Sparkles className="size-3.5" />}
                pendingLabel="配队中…"
                successLabel="已补齐"
                onAction={handleFillRemaining}
              >
                一键补齐 {6 - filledCount} 位
              </GlassActionButton>
            ) : filledCount === 6 ? (
              <GlassActionButton
                size="sm"
                resetKey={actionResetKey}
                icon={<Crown className="size-3.5" />}
                onAction={onNavigateToBossTest}
              >
                去测 Boss 攻坚
              </GlassActionButton>
            ) : null}

            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75 px-3 text-xs font-semibold text-[var(--dex-text)] transition-colors hover:border-sky-400/60"
            >
              <Share2 className="size-3.5" />
              <span className="hidden sm:inline">分享/备份</span>
            </button>

            <div ref={moreMenuRef} className="relative">
              <button
                type="button"
                aria-label="更多配队设置"
                onClick={() => setMoreMenuOpen((v) => !v)}
                className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75 text-[var(--dex-text)] transition-colors hover:border-sky-400/60"
              >
                <MoreHorizontal className="size-4" />
              </button>
              {moreMenuOpen && (
                <div className="absolute top-10 right-0 z-30 w-56 space-y-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-screen-bg)]/98 p-3 text-xs shadow-xl backdrop-blur-xl">
                  <p className="text-[10.5px] font-bold text-[var(--dex-text-muted)]">智能推荐偏好</p>
                  <label className="flex cursor-pointer items-center justify-between gap-2">
                    <span>排除传说/幻之宝可梦</span>
                    <input
                      type="checkbox"
                      checked={excludeLegendary}
                      onChange={(e) => setExcludeLegendary(e.target.checked)}
                      className="accent-sky-500"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between gap-2">
                    <span>优先仅用已收服</span>
                    <input
                      type="checkbox"
                      checked={caughtOnly}
                      onChange={(e) => setCaughtOnly(e.target.checked)}
                      className="accent-emerald-500"
                    />
                  </label>
                  {genFilter !== null && (
                    <label className="flex cursor-pointer items-center justify-between gap-2">
                      <span>仅限第 {genFilter} 代本土新宠</span>
                      <input
                        type="checkbox"
                        checked={nativeGenOnly}
                        onChange={(e) =>
                          handleToggleNativeGenOnly(e.target.checked, { offerRebuild: true })
                        }
                        className="accent-violet-500"
                      />
                    </label>
                  )}
                  {filledCount > 0 && genFilter !== null && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenuOpen(false)
                        handleRebuildForGen(genFilter)
                      }}
                      className="flex w-full cursor-pointer items-center justify-center gap-1 rounded-xl border border-sky-400/45 bg-sky-500/10 py-1.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-500/18 dark:text-sky-200"
                    >
                      {nativeGenOnly
                        ? `按第 ${genFilter} 代本土新宠重配`
                        : `按第 ${genFilter} 代保留核心重配`}
                    </button>
                  )}
                  {filledCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const snapshot = activeTeam.members.map((s) => (s ? { ...s } : null))
                        clearActiveTeam()
                        setFixProposals([])
                        setMoreMenuOpen(false)
                        toast.info('已清空当前队伍', {
                          action: {
                            label: '撤销',
                            onAction: () => replaceActiveTeamMembers(snapshot),
                          },
                        })
                      }}
                      className="flex w-full cursor-pointer items-center justify-center gap-1 rounded-xl border border-rose-300/60 bg-rose-500/10 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-500/18 dark:border-rose-500/40 dark:text-rose-200"
                    >
                      <Trash2 className="size-3" />
                      清空当前队伍
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 子视图内容 */}
      {subView === 'templates' ? (
        <TeamTemplateGallery
          rosterMap={rosterMap}
          caughtSet={caughtSet}
          onApplyTemplate={handleApplyTemplate}
        />
      ) : (
        <div className={isAndroid ? 'flex flex-col gap-2.5' : 'flex flex-col gap-4'}>
          {/* 空队「3 秒开启冠军阵容」引导卡（P03 门控：安卓端压缩说明与芯片为横向滚条，6 槽配队舞台紧跟首屏） */}
          {filledCount === 0 && (
            isAndroid ? (
              <section
                aria-label="新手快速开启冠军阵容"
                className="relative z-20 flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-1.5 text-sm font-bold text-[var(--dex-text)]">
                    <Sparkles className="size-4 shrink-0 text-amber-500" />
                    选 1 只本命一键成队
                  </h2>
                  {typeof genMode === 'number' && (
                    <button
                      type="button"
                      onClick={() => handleToggleNativeGenOnly(!nativeGenOnly)}
                      className={`shrink-0 cursor-pointer rounded-full border px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap transition-colors ${
                        nativeGenOnly
                          ? 'border-violet-500/60 bg-violet-500/18 text-violet-900 dark:text-violet-100'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                      }`}
                    >
                      {nativeGenOnly ? `✓ 仅Gen${genMode}新宠` : `仅Gen${genMode}新宠`}
                    </button>
                  )}
                </div>

                {/* 快捷游玩世代横向条 */}
                <div className="android-no-scrollbar flex items-center gap-1.5 overflow-x-auto text-[11px]">
                  {[
                    { mode: 'auto' as GenMode, label: '跟随本命' },
                    { mode: 9 as GenMode, label: 'Gen9·朱紫' },
                    { mode: 5 as GenMode, label: 'Gen5·黑白' },
                    { mode: 4 as GenMode, label: 'Gen4·白金' },
                    { mode: 3 as GenMode, label: 'Gen3·绿宝石' },
                    { mode: 'all' as GenMode, label: '全世代' },
                  ].map((chip) => {
                    const active = genMode === chip.mode
                    return (
                      <button
                        key={String(chip.mode)}
                        type="button"
                        onClick={() => handleGenModeChange(chip.mode)}
                        className={`shrink-0 cursor-pointer rounded-full border px-2.5 py-0.5 font-semibold whitespace-nowrap transition-colors ${
                          active
                            ? 'border-sky-500/70 bg-sky-500/18 text-sky-900 dark:text-sky-100'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                        }`}
                      >
                        {chip.label}
                      </button>
                    )
                  })}
                </div>

                {/* 搜索框 */}
                <div ref={coreSearchWrapRef} className="relative z-30">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
                  <input
                    type="search"
                    value={coreQuery}
                    onFocus={() => setCoreSearchOpen(true)}
                    onChange={(e) => {
                      setCoreQuery(e.target.value)
                      setCoreSearchOpen(true)
                    }}
                    placeholder={
                      typeof genMode === 'number'
                        ? `搜宝可梦按第 ${genMode} 代一键成队…`
                        : '搜本命宝可梦（如 喷火龙 / 烈咬陆鲨）…'
                    }
                    className="h-9.5 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-3 pl-9 text-xs text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)] focus:border-sky-400/75"
                  />
                  {coreSearchOpen && coreSearchResults.length > 0 && (
                    <div className="absolute top-11 right-0 left-0 z-40 max-h-60 overflow-y-auto rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-screen-bg)]/98 p-1.5 shadow-2xl">
                      {coreSearchResults.map((entry) => {
                        const firstGen = getEntryFirstGen(entry)
                        const outOfLockedGen =
                          typeof genMode === 'number' && !entry.gens.includes(genMode)
                        return (
                          <button
                            key={entry.key}
                            type="button"
                            onClick={() => handleBuildFromCore(entry)}
                            className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs active:bg-sky-500/12"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <MediaImage
                                id={entry.mediaId}
                                fallbackId={entry.id}
                                alt={getMemberDisplayName(entry)}
                                className="size-7 shrink-0"
                              />
                              <span className="truncate font-bold text-[var(--dex-text)]">
                                {getMemberDisplayName(entry)}
                              </span>
                              <span className="shrink-0 text-[10px] text-[var(--dex-text-muted)]">
                                {entry.types.join('/')}
                              </span>
                            </div>
                            <span className="shrink-0 rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold whitespace-nowrap text-sky-700 dark:text-sky-200">
                              {outOfLockedGen ? `按Gen${firstGen}配` : '一键成队'}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>

                {/* 人气本命横向滚动芯片 */}
                <div className="android-no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {popularCores.map((entry) => (
                    <button
                      key={entry.key}
                      type="button"
                      onClick={() => handleBuildFromCore(entry)}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] py-0.5 pr-2.5 pl-1 text-[11px] font-semibold whitespace-nowrap text-[var(--dex-text)]"
                    >
                      <MediaImage
                        id={entry.mediaId}
                        fallbackId={entry.id}
                        alt={entry.speciesName}
                        className="size-5.5 shrink-0"
                      />
                      {entry.isDefault ? entry.speciesName : getMemberDisplayName(entry)}
                    </button>
                  ))}
                </div>

                {/* 抄作业快捷条 */}
                <div className="flex items-center justify-between gap-2 border-t border-[var(--dex-border)]/70 pt-2">
                  <div className="android-no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
                    {TEAM_TEMPLATES.slice(0, 2).map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleApplyTemplate(tpl)}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-amber-400/50 bg-amber-50/75 px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap text-amber-950 dark:border-amber-500/35 dark:bg-amber-950/35 dark:text-amber-100"
                      >
                        <Trophy className="size-3 shrink-0 text-amber-500" />
                        <span>{tpl.name}</span>
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSubView('templates')}
                    className="shrink-0 cursor-pointer rounded-full bg-[var(--dex-text)] px-2.5 py-1 text-[11px] font-bold whitespace-nowrap text-[var(--dex-screen-bg)]"
                  >
                    全部 {TEAM_TEMPLATES.length} 套 →
                  </button>
                </div>
              </section>
            ) : (
              <section
                aria-label="新手快速开启冠军阵容"
                className="relative z-20 grid grid-cols-1 gap-3.5 lg:grid-cols-12"
              >
                {/* 左：选 1 只本命一键成队 */}
                <div
                  className="relative z-20 flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-5 backdrop-blur-md lg:col-span-7"
                  style={{
                    backgroundImage:
                      'radial-gradient(120% 90% at 10% -10%, rgba(14, 165, 233, 0.16) 0%, transparent 65%)',
                  }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="flex items-center gap-1.5 text-base font-bold text-[var(--dex-text)]">
                        <Sparkles className="size-4 text-amber-500" />
                        选 1 只本命，一键配出冠军阵容
                      </h2>
                      <p className="mt-0.5 text-xs text-[var(--dex-text-muted)]">
                        {typeof genMode === 'number'
                          ? `当前已锁定${getGenBadgeText(genMode)}${nativeGenOnly ? '（仅限本土新宠）' : '（含 1–' + genMode + ' 代可用宝可梦）'}，绝不塞入未来世代。`
                          : genMode === 'all'
                            ? '当前为全世代自由混搭模式，自动补齐联防、打击面与物特均衡。'
                            : '默认智能跟随本命初登场世代配队（如选第 5 代火神蛾，只用 1–5 代可用宠）。'}
                      </p>
                    </div>
                    {typeof genMode === 'number' && (
                      <button
                        type="button"
                        onClick={() => handleToggleNativeGenOnly(!nativeGenOnly)}
                        className={`shrink-0 cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          nativeGenOnly
                            ? 'border-violet-500/60 bg-violet-500/18 text-violet-900 dark:text-violet-100'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                        }`}
                      >
                        {nativeGenOnly ? `✓ 仅第 ${genMode} 代新宠` : `仅第 ${genMode} 代新宠`}
                      </button>
                    )}
                  </div>

                  {/* 快捷游玩世代胶囊（一眼切换） */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {[
                      { mode: 'auto' as GenMode, label: '跟随本命' },
                      { mode: 9 as GenMode, label: '第 9 代·朱紫' },
                      { mode: 5 as GenMode, label: '第 5 代·黑白' },
                      { mode: 4 as GenMode, label: '第 4 代·白金' },
                      { mode: 3 as GenMode, label: '第 3 代·绿宝石' },
                      { mode: 'all' as GenMode, label: '全世代' },
                    ].map((chip) => {
                      const active = genMode === chip.mode
                      return (
                        <button
                          key={String(chip.mode)}
                          type="button"
                          onClick={() => handleGenModeChange(chip.mode)}
                          className={`cursor-pointer rounded-full border px-2.5 py-0.5 font-semibold transition-colors ${
                            active
                              ? 'border-sky-500/70 bg-sky-500/18 text-sky-900 dark:text-sky-100'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                          }`}
                        >
                          {chip.label}
                        </button>
                      )
                    })}
                  </div>

                  <div ref={coreSearchWrapRef} className="relative z-30">
                    <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
                    <input
                      type="search"
                      value={coreQuery}
                      onFocus={() => setCoreSearchOpen(true)}
                      onChange={(e) => {
                        setCoreQuery(e.target.value)
                        setCoreSearchOpen(true)
                      }}
                      placeholder={
                        typeof genMode === 'number'
                          ? `搜索宝可梦一键按第 ${genMode} 世代配队…`
                          : '输入你最喜欢的宝可梦（如 喷火龙 / 火神蛾 / 烈咬陆鲨 / 阿罗拉九尾）…'
                      }
                      className="h-10 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/80 pr-4 pl-9 text-xs text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)] focus:border-sky-400/75"
                    />
                    {coreSearchOpen && coreSearchResults.length > 0 && (
                      <div className="absolute top-12 right-0 left-0 z-40 max-h-64 overflow-y-auto rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-screen-bg)]/98 p-1.5 shadow-2xl backdrop-blur-xl">
                        {coreSearchResults.map((entry) => {
                          const firstGen = getEntryFirstGen(entry)
                          const maxGen = entry.gens.length > 0 ? Math.max(...entry.gens) : 9
                          const outOfLockedGen =
                            typeof genMode === 'number' && !entry.gens.includes(genMode)
                          return (
                            <button
                              key={entry.key}
                              type="button"
                              onClick={() => handleBuildFromCore(entry)}
                              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs hover:bg-sky-500/12"
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                <MediaImage
                                  id={entry.mediaId}
                                  fallbackId={entry.id}
                                  alt={getMemberDisplayName(entry)}
                                  className="size-8 shrink-0"
                                />
                                <span className="truncate font-bold text-[var(--dex-text)]">
                                  {getMemberDisplayName(entry)}
                                </span>
                                <span className="shrink-0 text-[10.5px] text-[var(--dex-text-muted)]">
                                  {entry.types.join(' / ')}
                                </span>
                                {outOfLockedGen ? (
                                  <span className="shrink-0 rounded-full bg-amber-500/16 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-800 dark:text-amber-200">
                                    仅第 {firstGen === maxGen ? firstGen : `${firstGen}–${maxGen}`} 代
                                  </span>
                                ) : (
                                  <span className="shrink-0 rounded-full bg-black/[0.05] px-1.5 py-0.5 text-[9.5px] text-[var(--dex-text-muted)] dark:bg-white/[0.08]">
                                    第 {firstGen} 代起
                                  </span>
                                )}
                              </div>
                              <span className="shrink-0 rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-200">
                                {outOfLockedGen ? `按第${firstGen}代配队` : '一键成队'}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>

                  {/* 10 只人气本命头像芯片（随锁定世代动态切换） */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {popularCores.map((entry) => (
                      <button
                        key={entry.key}
                        type="button"
                        onClick={() => handleBuildFromCore(entry)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75 py-0.5 pr-2.5 pl-1 text-[11px] font-semibold text-[var(--dex-text)] transition-all hover:scale-[1.03] hover:border-sky-400/70"
                      >
                        <MediaImage
                          id={entry.mediaId}
                          fallbackId={entry.id}
                          alt={entry.speciesName}
                          className="size-6 shrink-0"
                        />
                        {entry.isDefault ? entry.speciesName : getMemberDisplayName(entry)}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 右：逛 15 套大神模板库 */}
                <div
                  className="relative z-10 flex flex-col justify-between gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-5 backdrop-blur-md lg:col-span-5"
                  style={{
                    backgroundImage:
                      'radial-gradient(120% 90% at 90% -10%, rgba(245, 158, 11, 0.18) 0%, transparent 65%)',
                  }}
                >
                  <div className="space-y-1.5">
                    <h2 className="flex items-center gap-1.5 text-base font-bold text-[var(--dex-text)]">
                      <Trophy className="size-4 text-amber-500" />
                      直接抄作业 · 15 套真冠军神队
                    </h2>
                    <p className="text-xs leading-relaxed text-[var(--dex-text-muted)]">
                      涵盖新手通关铁三角、对战塔三幻神、雨晴沙雪天气、戏法空间与 2024 世锦赛冠军原班构筑，全部附 2 步开局打法口诀。
                    </p>
                  </div>

                  {/* 热门模板预览缩略 */}
                  <div className="grid grid-cols-2 gap-2">
                    {TEAM_TEMPLATES.slice(0, 2).map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleApplyTemplate(tpl)}
                        className="flex cursor-pointer flex-col gap-1.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 p-2.5 text-left transition-colors hover:border-amber-400/65"
                      >
                        <span className="truncate text-[11px] font-bold text-[var(--dex-text)]">
                          {tpl.name}
                        </span>
                        <div className="flex -space-x-1.5">
                          {tpl.members.slice(0, 5).map((m) => {
                            const e = rosterMap.get(m.entryKey)
                            const fid = Number.parseInt(m.entryKey.split(':')[0] ?? '1', 10)
                            return (
                              <span
                                key={m.entryKey}
                                className="flex size-7 items-center justify-center rounded-full border border-[var(--dex-panel-bg)] bg-[var(--dex-panel-bg)]/95 p-0.5"
                              >
                                <MediaImage
                                  id={e?.mediaId ?? fid}
                                  fallbackId={fid}
                                  alt={e?.speciesName ?? m.entryKey}
                                  className="size-full"
                                />
                              </span>
                            )
                          })}
                        </div>
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setSubView('templates')}
                    className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[var(--dex-text)] text-xs font-bold text-[var(--dex-screen-bg)] transition-opacity hover:opacity-90"
                  >
                    <BookOpen className="size-3.5" />
                    浏览全部 {TEAM_TEMPLATES.length} 套冠军模板
                  </button>
                </div>
              </section>
            )
          )}

          {/* 6 格液态玻璃阵容舞台与队伍体检仪（安卓端包裹紧凑内边距与按钮不折行） */}
          <div className={isAndroid ? 'flex flex-col gap-2.5 [&_section]:!rounded-2xl [&_section]:!p-3' : 'contents'}>
            <TeamRosterStage
              members={activeTeam.members}
              rosterMap={rosterMap}
              caughtSet={caughtSet}
              genFilter={genFilter}
              loadingMoves={loadingMoves}
              onSlotClick={handleSlotClick}
              onQuickReplace={(idx) => setPickerState({ open: true, slotIndex: idx, resistType: null })}
              onToggleLock={(idx) => toggleSlotLocked(idx)}
              onRemoveSlot={(idx) => {
                const removed = activeTeam.members[idx]
                const name = removed ? getMemberDisplayName(rosterMap.get(removed.entryKey) ?? ({ speciesName: removed.entryKey, isDefault: true, formName: '' } as BattleRosterEntry)) : ''
                setTeamSlot(idx, null)
                setFixProposals([])
                if (removed) {
                  toast.info(`已将「${name}」移出阵容`, {
                    action: { label: '撤销', onAction: () => setTeamSlot(idx, removed) },
                  })
                }
              }}
            />

            {/* 队伍体检仪 */}
            <TeamHealthDashboard
              health={health}
              rosterMap={rosterMap}
              fixProposals={fixProposals}
              onRequestFix={handleRequestFix}
              onApplyFix={handleApplyFix}
              onDismissFix={() => setFixProposals([])}
              onFindResistForType={handleFindResistForType}
              onTestBoss={onNavigateToBossTest}
            />
          </div>
        </div>
      )}

      {/* 单只精调抽屉 */}
      <TeamMemberDrawer
        open={editingSlotIdx !== null && Boolean(editingSlot)}
        slotIndex={editingSlotIdx}
        slot={editingSlot}
        roster={roster}
        rosterMap={rosterMap}
        movesMap={movesMap}
        learnsetIndex={learnsetIndex}
        loadingMoves={loadingMoves}
        onClose={() => setEditingSlotIdx(null)}
        onUpdateSlot={(idx, next) => {
          setTeamSlot(idx, next)
          setFixProposals([])
        }}
        onSetLead={(idx) => {
          swapTeamSlots(idx, 0)
          setEditingSlotIdx(0)
          toast.success('已设为首发（1 号位）')
        }}
        onOpenReplacePicker={(idx) =>
          setPickerState({ open: true, slotIndex: idx, resistType: null })
        }
        onEnsureMoveData={onEnsureMoveData}
      />

      {/* 选宠与智能补位抽屉 */}
      <TeamPickerDrawer
        open={pickerState.open}
        targetSlotIndex={pickerState.slotIndex}
        currentMembers={activeTeam.members}
        roster={roster}
        caughtSet={caughtSet}
        movesMap={movesMap}
        learnsetIndex={learnsetIndex}
        excludeLegendary={excludeLegendary}
        caughtOnly={caughtOnly}
        genFilter={genFilter}
        nativeGenOnly={nativeGenOnly}
        initialResistType={pickerState.resistType}
        onToggleExcludeLegendary={setExcludeLegendary}
        onToggleCaughtOnly={setCaughtOnly}
        onChangeGenFilter={(g) => handleGenModeChange(g === null ? 'all' : g)}
        onToggleNativeGenOnly={handleToggleNativeGenOnly}
        onClose={() => setPickerState((p) => ({ ...p, open: false, resistType: null }))}
        onPickMember={handlePickMember}
      />

      {/* 分享与备份弹窗 */}
      <TeamShareDialog
        open={shareOpen}
        team={activeTeam}
        rosterMap={rosterMap}
        movesMap={movesMap}
        onClose={() => setShareOpen(false)}
        onImportTeam={(name, members) => {
          createTeam(name, members, null)
          setSubView('workbench')
          setFixProposals([])
          toast.success(`已导入队伍「${name}」`)
        }}
      />

      {/* 重命名未保存草稿返回确认弹窗 */}
      <GlassDialog
        alert
        open={renameDiscardOpen}
        onOpenChange={(next) => {
          setRenameDiscardOpen(next)
          if (!next) suppressRenameBlurRef.current = false
        }}
      >
        <GlassDialogContent
          tint={isDark ? 0.88 : 0.96}
          optics={dialogOptics}
          className="text-[var(--dex-dialog-text)]"
        >
          <GlassDialogTitle className="flex items-center gap-2 text-[var(--dex-dialog-text)]">
            <AlertTriangle className="size-5 shrink-0 text-amber-500" />
            <span>放弃未保存的队伍名称？</span>
          </GlassDialogTitle>
          <GlassDialogDescription className="text-[var(--dex-dialog-text-muted)]">
            队伍名称已编辑为「{renameDraft.trim() || '未命名'}」，尚未保存。请选择保存修改、继续编辑或放弃本次修改。
          </GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose
              onClick={() => {
                suppressRenameBlurRef.current = false
                setRenameDiscardOpen(false)
              }}
            >
              继续编辑
            </GlassDialogClose>
            <GlassDialogClose
              variant="destructive"
              onClick={() => {
                suppressRenameBlurRef.current = false
                setRenameDiscardOpen(false)
                setRenameDraft(activeTeam.name)
                setRenaming(false)
              }}
            >
              放弃修改
            </GlassDialogClose>
            <GlassDialogClose
              variant="solid"
              onClick={() => {
                suppressRenameBlurRef.current = false
                renameActiveTeam(renameDraft)
                setRenameDiscardOpen(false)
                setRenaming(false)
              }}
            >
              保存新队名
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </div>
  )
}
