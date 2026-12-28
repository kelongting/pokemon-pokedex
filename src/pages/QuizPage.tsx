import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  AudioLines,
  Award,
  BookOpenText,
  Eye,
  Flame,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trophy,
} from 'lucide-react'
import { AndroidFilterSheet } from '@/components/AndroidFilterSheet'
import { useAudioActivity } from '@/components/AudioControls'
import { GlassButton, GlassCounter, GlassTabs } from '@/components/liquid-glass'
import { toast } from '@/components/liquid-glass/glass-toast'
import { QuizAnswerPanel } from '@/components/quiz/QuizAnswerPanel'
import { QuizStageCry, type CryAudioStatus } from '@/components/quiz/QuizStageCry'
import { QuizStageLore } from '@/components/quiz/QuizStageLore'
import { QuizStageSilhouette } from '@/components/quiz/QuizStageSilhouette'
import { QuizStatsDialog } from '@/components/quiz/QuizStatsDialog'
import { useTheme } from '@/hooks/useTheme'
import { useBackHandler } from '@/lib/backHandler'
import { preloadAudioMedia } from '@/lib/mediaCache'
import { isAndroidApp } from '@/lib/platform'
import { useQuizBank } from '@/lib/quizBankLoader'
import { buildQuestion, getEligiblePool, LEGACY_CRY_MAX_ID } from '@/lib/quizEngine'
import {
  ALL_GENERATIONS,
  clearQuizStats,
  getScopeKey,
  getScopeLabel,
  getScopeStats,
  loadQuizPreferences,
  recordQuizAnswer,
  resetCurrentStreak,
  saveQuizPreferences,
  useQuizStats,
} from '@/lib/quizStorage'
import { playPokemonCry, setScanningState, stopAllAudio, stopPokemonCry } from '@/lib/speech'
import { GENERATIONS } from '@/lib/typeColors'
import type { PokemonIndexItem } from '@/types/pokemon'
import type {
  QuizBankEntry,
  QuizCryDifficulty,
  QuizInputMode,
  QuizLoreClue,
  QuizLoreSource,
  QuizMode,
  QuizPreferences,
  QuizQuestion,
} from '@/types/quiz'

export interface QuizPageProps {
  items: PokemonIndexItem[]
}

const SESSION_STORAGE_KEY = 'pokedex-quiz-session-v1'
const QUIZ_PREFS_STORAGE_KEY = 'pokedex-quiz-prefs-v1'
const SESSION_MAX_AGE_MS = 2 * 60 * 60 * 1000
const LEGACY_GENERATIONS = [1, 2, 3, 4, 5] as const

interface PersistedQuizSession {
  version: 1
  mode: QuizMode
  uid: string
  answerId: number
  optionIds: number[]
  cryDifficulty: QuizCryDifficulty
  loreSource: QuizLoreSource
  isShinyEasterEgg: boolean
  loreClues: QuizLoreClue[]
  revealed: boolean
  isCorrect: boolean | null
  selectedAnswerId: number | null
  submittedName: string | null
  hintLevel: 0 | 1 | 2
  unlockedClues: number
  usedHint: boolean
  currentStreak: number
  roundPeakStreak: number
  roundBrokeRecord: boolean
  isNewRecord: boolean
  roundRunIds: number[]
  recentIds: number[]
  savedAt: number
}

interface PendingSwitch {
  label: string
  run: () => void
}

const MODE_OPTIONS: Array<{ value: QuizMode; label: string; icon: React.ReactNode }> = [
  { value: 'silhouette', label: '剪影猜宠', icon: <Eye /> },
  { value: 'cry', label: '听声辨宠', icon: <AudioLines /> },
  { value: 'lore', label: '冷知识文案', icon: <BookOpenText /> },
]

const MODE_META: Record<
  QuizMode,
  {
    title: string
    subtitle: string
    highlights: string[]
    accentClass: string
    icon: React.ReactNode
  }
> = {
  silhouette: {
    title: '剪影猜宝可梦',
    subtitle: '官方立绘纯黑剪影辨识，答对瞬间亮灯显影并播放原声叫声',
    highlights: [
      '支持 2 阶渐进提示（世代/属性 → 分类/首字），借力不破连胜',
      '无提示命中计入「一发入魂」完美战绩',
      '1/64 概率触发「异色邂逅」金色亮灯彩蛋',
    ],
    accentClass: 'text-sky-600 dark:text-sky-400',
    icon: <Eye className="size-7" />,
  },
  cry: {
    title: '听声辨宠',
    subtitle: '只听声纹猜真身，支持切换第 1–5 世代原汁原味掌机怀旧音效',
    highlights: [
      '现代高清音轨覆盖全图鉴，经典怀旧严格限定第 1–5 世代（649 只）',
      '按空格或 R 无限重听，网络不可用时支持免费跳过保留连胜',
      '揭晓后第 1–5 世代支持现代与怀旧叫声同台对比试听',
    ],
    accentClass: 'text-amber-600 dark:text-amber-400',
    icon: <AudioLines className="size-7" />,
  },
  lore: {
    title: '图鉴文案 / 冷知识猜谜',
    subtitle: '机密打码防剧透，凭百科冷知识与历代图鉴描述层层反推真身',
    highlights: [
      '自动遮罩本体与进化链名称，揭晓瞬间同步退雾显字高亮',
      '3 张递进线索卡槽（文案 → 补充/生态档案 → 属性与模糊剪影）',
      '自由切换混合题库、仅冷知识或仅图鉴描述',
    ],
    accentClass: 'text-emerald-600 dark:text-emerald-400',
    icon: <BookOpenText className="size-7" />,
  },
}

function isValidMode(raw: string | undefined): raw is QuizMode {
  return raw === 'silhouette' || raw === 'cry' || raw === 'lore'
}

function normalizeGenerations(gens: number[]): number[] {
  const unique = Array.from(new Set(gens.filter((g) => g >= 1 && g <= 9))).sort((a, b) => a - b)
  if (unique.length === 0 || unique.length === ALL_GENERATIONS.length) {
    return [...ALL_GENERATIONS]
  }
  return unique
}

function sameNumberArray(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false
  }
  return true
}

function buildFallbackBankEntry(item: PokemonIndexItem): QuizBankEntry {
  return {
    id: item.id,
    paddedId: item.paddedId,
    generation: item.generation,
    category: item.category,
    height: '',
    weight: '',
    abilities: item.abilities,
    hasLegacyCry: item.id <= LEGACY_CRY_MAX_ID,
    trivia: [],
    flavors: [],
  }
}

function isAutoplayBlockedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const name = 'name' in err ? String((err as { name?: unknown }).name ?? '') : ''
  const msg = 'message' in err ? String((err as { message?: unknown }).message ?? '') : ''
  const lower = `${name} ${msg}`.toLowerCase()
  return (
    name === 'NotAllowedError' ||
    lower.includes('notallowed') ||
    lower.includes('阻止') ||
    lower.includes('interact') ||
    lower.includes('autoplay')
  )
}

function readPersistedSession(): PersistedQuizSession | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PersistedQuizSession>
    if (parsed.version !== 1 || !isValidMode(parsed.mode)) return null
    if (typeof parsed.answerId !== 'number' || !Array.isArray(parsed.optionIds)) return null
    if (typeof parsed.savedAt !== 'number' || Date.now() - parsed.savedAt > SESSION_MAX_AGE_MS) {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY)
      return null
    }
    return parsed as PersistedQuizSession
  } catch {
    return null
  }
}

function clearPersistedSession(): void {
  try {
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY)
  } catch {
    // 忽略无痕模式下的存储限制
  }
}

export function QuizPage({ items }: QuizPageProps) {
  const isAndroid = isAndroidApp()
  const { mode: rawMode } = useParams<{ mode?: string }>()
  const navigate = useNavigate()
  const { isDark } = useTheme()
  const audioActivity = useAudioActivity()

  const mode: QuizMode = isValidMode(rawMode) ? rawMode : 'silhouette'

  // 非法路由参数回退到剪影模式
  useEffect(() => {
    if (rawMode && !isValidMode(rawMode)) {
      navigate('/quiz/silhouette', { replace: true })
    }
  }, [rawMode, navigate])

  const { bank, loading: bankLoading, error: bankError, reload: reloadBank } = useQuizBank()
  const stats = useQuizStats()

  const [prefs, setPrefs] = useState<QuizPreferences>(() => loadQuizPreferences())
  const [statsOpen, setStatsOpen] = useState(false)
  const [genSheetOpen, setGenSheetOpen] = useState(false)
  const [pendingSwitch, setPendingSwitch] = useState<PendingSwitch | null>(null)

  // 监听全站备份恢复或跨标签页对猜谜偏好的更新，避免旧内存态反向覆盖新存档
  useEffect(() => {
    if (typeof window === 'undefined') return
    const handleStorageSync = (event: StorageEvent) => {
      if (event.key === QUIZ_PREFS_STORAGE_KEY || event.key === null) {
        setPrefs(loadQuizPreferences())
      }
    }
    window.addEventListener('storage', handleStorageSync)
    return () => window.removeEventListener('storage', handleStorageSync)
  }, [])

  // 牌局状态
  const [question, setQuestion] = useState<QuizQuestion | null>(null)
  const [revealed, setRevealed] = useState(false)
  const [isCorrect, setIsCorrect] = useState<boolean | null>(null)
  const [selectedAnswerId, setSelectedAnswerId] = useState<number | null>(null)
  const [submittedName, setSubmittedName] = useState<string | null>(null)
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2>(0)
  const [unlockedClues, setUnlockedClues] = useState(1)
  const [usedHint, setUsedHint] = useState(false)
  const [currentStreak, setCurrentStreak] = useState(0)
  const [roundPeakStreak, setRoundPeakStreak] = useState(0)
  const [roundBrokeRecord, setRoundBrokeRecord] = useState(false)
  const [isNewRecordThisQuestion, setIsNewRecordThisQuestion] = useState(false)
  const [roundRunIds, setRoundRunIds] = useState<number[]>([])
  const [recentIds, setRecentIds] = useState<number[]>([])
  const [locked, setLocked] = useState(false)

  // 听声模式状态
  const [cryAudioStatus, setCryAudioStatus] = useState<CryAudioStatus>('idle')
  const [cryErrorMessage, setCryErrorMessage] = useState<string | null>(null)
  const [loadingCryVariant, setLoadingCryVariant] = useState<'latest' | 'legacy' | null>(null)

  // 引用管理（定时器与防竞态）
  const lockTimerRef = useRef<number | null>(null)
  const scanTimerRef = useRef<number | null>(null)
  const revealCryTimerRef = useRef<number | null>(null)
  const activeUidRef = useRef<string | null>(null)
  const cryRequestIdRef = useRef(0)
  const restoredForModeRef = useRef<string | null>(null)
  const notifiedNewRecordInRoundRef = useRef(false)
  const typingInputRef = useRef<HTMLInputElement | null>(null)

  const isLegacyCryMode = mode === 'cry' && prefs.cryDifficulty === 'legacy'

  // 派生生效世代：怀旧听声严格限定 1–5 世代
  const activeGenerations = useMemo<number[]>(() => {
    const normalized = normalizeGenerations(prefs.generations)
    if (isLegacyCryMode) {
      const legacyFiltered = normalized.filter((g) => g <= 5)
      return legacyFiltered.length > 0 ? legacyFiltered : [...LEGACY_GENERATIONS]
    }
    return normalized
  }, [prefs.generations, isLegacyCryMode])

  const scopeKey = useMemo(() => getScopeKey(activeGenerations), [activeGenerations])
  const scopeLabel = useMemo(
    () => getScopeLabel(scopeKey, activeGenerations),
    [scopeKey, activeGenerations],
  )
  const scopeStats = useMemo(
    () => getScopeStats(stats, mode, scopeKey),
    [stats, mode, scopeKey],
  )

  const eligiblePool = useMemo(
    () =>
      getEligiblePool(items, bank, {
        mode,
        generations: activeGenerations,
        cryDifficulty: prefs.cryDifficulty,
        loreSource: prefs.loreSource,
      }),
    [items, bank, mode, activeGenerations, prefs.cryDifficulty, prefs.loreSource],
  )

  const itemById = useMemo(() => {
    const map = new Map<number, PokemonIndexItem>()
    for (const item of items) map.set(item.id, item)
    return map
  }, [items])

  const updatePrefs = useCallback((updater: (prev: QuizPreferences) => QuizPreferences) => {
    setPrefs((prev) => {
      const next = updater(prev)
      saveQuizPreferences(next)
      return next
    })
  }, [])

  // 清理全部定时器与音频
  const clearAllTimers = useCallback(() => {
    if (lockTimerRef.current !== null) {
      window.clearTimeout(lockTimerRef.current)
      lockTimerRef.current = null
    }
    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current)
      scanTimerRef.current = null
    }
    if (revealCryTimerRef.current !== null) {
      window.clearTimeout(revealCryTimerRef.current)
      revealCryTimerRef.current = null
    }
  }, [])

  useEffect(() => {
    return () => {
      clearAllTimers()
      stopAllAudio()
      setScanningState(false)
    }
  }, [clearAllTimers])

  // 顶栏初代红白精灵球扫描呼吸联动
  const triggerScanPulse = useCallback(() => {
    if (scanTimerRef.current !== null) window.clearTimeout(scanTimerRef.current)
    setScanningState(true)
    scanTimerRef.current = window.setTimeout(() => {
      setScanningState(false)
      scanTimerRef.current = null
    }, 260)
  }, [])

  // 切题后 350ms 防误触锁
  const triggerAntiMisclickLock = useCallback(() => {
    if (lockTimerRef.current !== null) window.clearTimeout(lockTimerRef.current)
    setLocked(true)
    lockTimerRef.current = window.setTimeout(() => {
      setLocked(false)
      lockTimerRef.current = null
    }, 350)
  }, [])

  // 播放指定题目的叫声
  const playCryForQuestion = useCallback(
    async (
      target: PokemonIndexItem,
      variant: 'latest' | 'legacy',
      uid: string,
      options?: {
        silentError?: boolean
        notifyErrorToast?: boolean
        trigger?: 'manual' | 'auto'
      },
    ) => {
      const reqId = ++cryRequestIdRef.current
      setLoadingCryVariant(variant)
      setCryAudioStatus('loading')
      setCryErrorMessage(null)
      try {
        await playPokemonCry(target.id, target.slug, variant, {
          strictLegacy: variant === 'legacy',
          trigger: options?.trigger ?? 'manual',
          onStart: () => {
            if (activeUidRef.current === uid && cryRequestIdRef.current === reqId) {
              setLoadingCryVariant(null)
              setCryAudioStatus('playing')
            }
          },
        })
        if (activeUidRef.current === uid && cryRequestIdRef.current === reqId) {
          setLoadingCryVariant(null)
          setCryAudioStatus('idle')
        }
      } catch (err) {
        if (activeUidRef.current !== uid || cryRequestIdRef.current !== reqId) return
        setLoadingCryVariant(null)
        if (options?.silentError) {
          setCryAudioStatus('idle')
          return
        }
        const message =
          err instanceof Error ? err.message : '该叫声暂未缓存且无法联网获取'
        if (options?.notifyErrorToast) {
          setCryAudioStatus('idle')
          toast.error('叫声播放失败', { description: message })
          return
        }
        if (isAutoplayBlockedError(err)) {
          setCryAudioStatus('autoplay-blocked')
          setCryErrorMessage(null)
        } else {
          setCryAudioStatus('error')
          setCryErrorMessage(message)
        }
      }
    },
    [],
  )

  // 写入 sessionStorage（跳转详情页返回无感恢复牌局）
  const persistCurrentSession = useCallback(
    (override?: Partial<PersistedQuizSession>) => {
      if (!question && !override) {
        clearPersistedSession()
        return
      }
      if (!question) return
      const payload: PersistedQuizSession = {
        version: 1,
        mode,
        uid: question.uid,
        answerId: question.answer.id,
        optionIds: question.options.map((o) => o.id),
        cryDifficulty: question.cryDifficulty,
        loreSource: prefs.loreSource,
        isShinyEasterEgg: question.isShinyEasterEgg,
        loreClues: question.loreClues,
        revealed,
        isCorrect,
        selectedAnswerId,
        submittedName,
        hintLevel,
        unlockedClues,
        usedHint,
        currentStreak,
        roundPeakStreak,
        roundBrokeRecord,
        isNewRecord: isNewRecordThisQuestion,
        roundRunIds,
        recentIds,
        savedAt: Date.now(),
        ...override,
      }
      try {
        window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload))
      } catch {
        // 忽略存储配额错误
      }
    },
    [
      question,
      mode,
      prefs.loreSource,
      revealed,
      isCorrect,
      selectedAnswerId,
      submittedName,
      hintLevel,
      unlockedClues,
      usedHint,
      currentStreak,
      roundPeakStreak,
      roundBrokeRecord,
      isNewRecordThisQuestion,
      roundRunIds,
      recentIds,
    ],
  )

  // 状态变化自动同步牌局快照
  useEffect(() => {
    if (question) {
      persistCurrentSession()
    }
  }, [question, persistCurrentSession])

  // 首次加载或从详情页返回时无感恢复进行中/已揭晓牌局
  useEffect(() => {
    if (items.length === 0) return
    if (restoredForModeRef.current === mode) return
    restoredForModeRef.current = mode

    const saved = readPersistedSession()
    if (!saved || saved.mode !== mode) return

    const answer = itemById.get(saved.answerId)
    if (!answer) return

    const options = saved.optionIds
      .map((id) => itemById.get(id))
      .filter((item): item is PokemonIndexItem => Boolean(item))
    if (options.length === 0) return

    const restoredBankEntry = bank?.entries[String(answer.id)] ?? buildFallbackBankEntry(answer)
    const restoredQuestion: QuizQuestion = {
      uid: saved.uid || `restored-${answer.id}-${saved.savedAt}`,
      mode: saved.mode,
      answer,
      bankEntry: restoredBankEntry,
      options,
      cryDifficulty: saved.cryDifficulty ?? prefs.cryDifficulty,
      isShinyEasterEgg: Boolean(saved.isShinyEasterEgg),
      loreClues: Array.isArray(saved.loreClues) ? saved.loreClues : [],
    }

    activeUidRef.current = restoredQuestion.uid
    setQuestion(restoredQuestion)
    setRevealed(Boolean(saved.revealed))
    setIsCorrect(saved.isCorrect ?? null)
    setSelectedAnswerId(saved.selectedAnswerId ?? null)
    setSubmittedName(saved.submittedName ?? null)
    setHintLevel(saved.hintLevel ?? 0)
    setUnlockedClues(saved.unlockedClues ?? 1)
    setUsedHint(Boolean(saved.usedHint))
    setCurrentStreak(saved.currentStreak ?? 0)
    setRoundPeakStreak(saved.roundPeakStreak ?? 0)
    setRoundBrokeRecord(Boolean(saved.roundBrokeRecord))
    setIsNewRecordThisQuestion(Boolean(saved.isNewRecord))
    setRoundRunIds(Array.isArray(saved.roundRunIds) ? saved.roundRunIds : [])
    setRecentIds(Array.isArray(saved.recentIds) ? saved.recentIds : [])
    notifiedNewRecordInRoundRef.current = Boolean(saved.roundBrokeRecord)
  }, [items, itemById, mode, bank, prefs.cryDifficulty])

  // 恢复的牌局在 quiz-bank 加载完成后补全 bankEntry
  useEffect(() => {
    if (!bank || !question) return
    const freshEntry = bank.entries[String(question.answer.id)]
    if (!freshEntry) return
    if (
      question.bankEntry.flavors.length === 0 &&
      question.bankEntry.trivia.length === 0 &&
      (freshEntry.flavors.length > 0 || freshEntry.trivia.length > 0)
    ) {
      setQuestion((prev) => (prev ? { ...prev, bankEntry: freshEntry } : prev))
    }
  }, [bank, question])

  // 抽取下一题核心方法
  const drawNextQuestion = useCallback(
    (opts?: {
      poolOverride?: PokemonIndexItem[]
      modeOverride?: QuizMode
      generationsOverride?: number[]
      cryDifficultyOverride?: QuizCryDifficulty
      loreSourceOverride?: QuizLoreSource
      resetRound?: boolean
      excludeId?: number
    }) => {
      const targetMode = opts?.modeOverride ?? mode
      const targetGenerations = opts?.generationsOverride ?? activeGenerations
      const targetCryDifficulty = opts?.cryDifficultyOverride ?? prefs.cryDifficulty
      const targetLoreSource = opts?.loreSourceOverride ?? prefs.loreSource
      const pool = opts?.poolOverride ?? eligiblePool

      stopPokemonCry()
      if (revealCryTimerRef.current !== null) {
        window.clearTimeout(revealCryTimerRef.current)
        revealCryTimerRef.current = null
      }

      const nextRecent = opts?.resetRound
        ? opts.excludeId
          ? [opts.excludeId]
          : []
        : opts?.excludeId
          ? [...recentIds.slice(-23), opts.excludeId]
          : recentIds.slice(-24)

      const nextQuestion = buildQuestion(pool, items, bank, {
        mode: targetMode,
        cryDifficulty: targetCryDifficulty,
        loreSource: targetLoreSource,
        recentIds: nextRecent,
      })

      if (!nextQuestion) {
        toast.warning('当前筛选条件下暂无可用题目', {
          description: '请放宽世代范围或切换题源后再试。',
        })
        return
      }

      activeUidRef.current = nextQuestion.uid
      setPendingSwitch(null)
      setQuestion(nextQuestion)
      setRevealed(false)
      setIsCorrect(null)
      setSelectedAnswerId(null)
      setSubmittedName(null)
      setHintLevel(0)
      setUnlockedClues(1)
      setUsedHint(false)
      setIsNewRecordThisQuestion(false)
      setCryAudioStatus('idle')
      setCryErrorMessage(null)
      setLoadingCryVariant(null)

      if (opts?.resetRound) {
        resetCurrentStreak(targetMode, targetGenerations)
        setCurrentStreak(0)
        setRoundPeakStreak(0)
        setRoundBrokeRecord(false)
        setRoundRunIds([])
        notifiedNewRecordInRoundRef.current = false
      }

      setRecentIds([...nextRecent.slice(-23), nextQuestion.answer.id])
      triggerScanPulse()
      triggerAntiMisclickLock()

      if (targetMode === 'cry') {
        const mediaVariant = targetCryDifficulty === 'legacy' ? 'cry-legacy' : 'cry-latest'
        void playCryForQuestion(nextQuestion.answer, targetCryDifficulty, nextQuestion.uid, {
          trigger: 'auto',
        })
        // 后台静默预热当前音轨及池内下一候补音轨
        void preloadAudioMedia(nextQuestion.answer.id, mediaVariant, nextQuestion.answer.slug)
        const preloadCandidate = pool.find(
          (p) => p.id !== nextQuestion.answer.id && !nextRecent.includes(p.id),
        )
        if (preloadCandidate) {
          void preloadAudioMedia(preloadCandidate.id, mediaVariant, preloadCandidate.slug)
        }
      }
    },
    [
      mode,
      activeGenerations,
      prefs.cryDifficulty,
      prefs.loreSource,
      eligiblePool,
      recentIds,
      items,
      bank,
      triggerScanPulse,
      triggerAntiMisclickLock,
      playCryForQuestion,
    ],
  )

  // 连胜保护拦截器（当前连胜 > 0 且未结束时提示内联确认）
  const runWithStreakGuard = useCallback(
    (label: string, action: () => void) => {
      const hasActiveStreak =
        Boolean(question) && currentStreak > 0 && !(revealed && isCorrect === false)
      if (!hasActiveStreak) {
        setPendingSwitch(null)
        action()
        return
      }
      setPendingSwitch({
        label,
        run: () => {
          resetCurrentStreak(mode, activeGenerations)
          cryRequestIdRef.current += 1
          stopPokemonCry()
          clearPersistedSession()
          activeUidRef.current = null
          setLoadingCryVariant(null)
          setQuestion(null)
          setRevealed(false)
          setIsCorrect(null)
          setCurrentStreak(0)
          setRoundPeakStreak(0)
          setRoundBrokeRecord(false)
          setRoundRunIds([])
          setPendingSwitch(null)
          action()
        },
      })
    },
    [question, currentStreak, revealed, isCorrect, mode, activeGenerations],
  )

  // 重置回当前模式未开局态（用于无连胜时直接切模式/世代）
  const resetToLobby = useCallback(() => {
    stopPokemonCry()
    clearPersistedSession()
    activeUidRef.current = null
    setQuestion(null)
    setRevealed(false)
    setIsCorrect(null)
    setSelectedAnswerId(null)
    setSubmittedName(null)
    setHintLevel(0)
    setUnlockedClues(1)
    setUsedHint(false)
    setCurrentStreak(0)
    setRoundPeakStreak(0)
    setRoundBrokeRecord(false)
    setIsNewRecordThisQuestion(false)
    setRoundRunIds([])
    setCryAudioStatus('idle')
    setCryErrorMessage(null)
    setLoadingCryVariant(null)
  }, [])

  const hasActiveStreak =
    Boolean(question) && currentStreak > 0 && !(revealed && isCorrect === false)

  // P03 门控：安卓端在世代抽屉内触发连胜保护确认条时自动收起抽屉，避免确认条被 z-50 抽屉遮挡及返回键优先级倒挂
  useEffect(() => {
    if (isAndroid && pendingSwitch) {
      setGenSheetOpen(false)
    }
  }, [isAndroid, pendingSwitch])

  // 硬件返回键优先关闭连胜保护内联确认条
  useBackHandler(
    Boolean(pendingSwitch),
    () => {
      setPendingSwitch(null)
      return true
    },
    { priority: 20, id: 'quiz-pending-switch' },
  )

  // 存在进行中连胜时，按硬件返回键先弹出连胜保护确认条防误退
  useBackHandler(
    hasActiveStreak && !pendingSwitch && !statsOpen && !genSheetOpen,
    () => {
      runWithStreakGuard('退出当前猜谜挑战', () => {
        resetToLobby()
        navigate(-1)
      })
      return true
    },
    { priority: 5, id: 'quiz-active-streak-guard' },
  )

  // 切换三大玩法模式
  const handleSwitchMode = useCallback(
    (nextMode: QuizMode) => {
      if (nextMode === mode) return
      const nextLabel = MODE_OPTIONS.find((m) => m.value === nextMode)?.label ?? nextMode
      runWithStreakGuard(`切换至「${nextLabel}」`, () => {
        resetToLobby()
        restoredForModeRef.current = nextMode
        navigate(`/quiz/${nextMode}`, { replace: true })
      })
    },
    [mode, navigate, resetToLobby, runWithStreakGuard],
  )

  // 切换世代范围
  const applyGenerationChange = useCallback(
    (nextGens: number[], actionLabel: string) => {
      const normalizedNext = normalizeGenerations(nextGens)
      const effectiveNext = isLegacyCryMode
        ? normalizedNext.filter((g) => g <= 5)
        : normalizedNext
      if (sameNumberArray(effectiveNext, activeGenerations)) return

      runWithStreakGuard(actionLabel, () => {
        updatePrefs((prev) => ({ ...prev, generations: normalizedNext }))
        if (question) {
          resetToLobby()
        }
      })
    },
    [activeGenerations, isLegacyCryMode, question, resetToLobby, runWithStreakGuard, updatePrefs],
  )

  const handleToggleSingleGen = useCallback(
    (gen: number) => {
      if (isLegacyCryMode && gen > 5) return
      const maxCount = isLegacyCryMode ? LEGACY_GENERATIONS.length : ALL_GENERATIONS.length
      const isCurrentlyAll = activeGenerations.length >= maxCount

      if (isCurrentlyAll) {
        // 从全选点击某一代 -> 直接聚焦单选该世代
        applyGenerationChange([gen], `切换为第 ${gen} 世代题库`)
        return
      }

      if (activeGenerations.includes(gen)) {
        const remaining = activeGenerations.filter((g) => g !== gen)
        const next =
          remaining.length > 0
            ? remaining
            : isLegacyCryMode
              ? [...LEGACY_GENERATIONS]
              : [...ALL_GENERATIONS]
        applyGenerationChange(
          next,
          remaining.length > 0 ? `调整世代筛选` : '恢复全部可用世代',
        )
      } else {
        const next = [...activeGenerations, gen].sort((a, b) => a - b)
        applyGenerationChange(next, `加入第 ${gen} 世代题库`)
      }
    },
    [activeGenerations, applyGenerationChange, isLegacyCryMode],
  )

  // 切换听声难度（现代 / 经典怀旧 1–5 代）
  const handleChangeCryDifficulty = useCallback(
    (next: QuizCryDifficulty) => {
      if (next === prefs.cryDifficulty) return
      const label = next === 'legacy' ? '切换至「经典怀旧 (1–5代)」' : '切换至「现代音效」'
      runWithStreakGuard(label, () => {
        updatePrefs((prev) => ({ ...prev, cryDifficulty: next }))
        if (question) {
          const nextGens =
            next === 'legacy'
              ? activeGenerations.filter((g) => g <= 5).length > 0
                ? activeGenerations.filter((g) => g <= 5)
                : [...LEGACY_GENERATIONS]
              : normalizeGenerations(prefs.generations)
          const nextPool = getEligiblePool(items, bank, {
            mode: 'cry',
            generations: nextGens,
            cryDifficulty: next,
            loreSource: prefs.loreSource,
          })
          drawNextQuestion({
            poolOverride: nextPool,
            modeOverride: 'cry',
            generationsOverride: nextGens,
            cryDifficultyOverride: next,
            resetRound: true,
          })
        }
      })
    },
    [
      prefs.cryDifficulty,
      prefs.generations,
      prefs.loreSource,
      activeGenerations,
      items,
      bank,
      question,
      runWithStreakGuard,
      updatePrefs,
      drawNextQuestion,
    ],
  )

  // 切换冷知识题源
  const handleChangeLoreSource = useCallback(
    (next: QuizLoreSource) => {
      if (next === prefs.loreSource) return
      const labelMap: Record<QuizLoreSource, string> = {
        mixed: '混合题库',
        trivia: '仅冷知识',
        flavor: '仅图鉴描述',
      }
      runWithStreakGuard(`切换题源为「${labelMap[next]}」`, () => {
        updatePrefs((prev) => ({ ...prev, loreSource: next }))
        if (question) {
          const nextPool = getEligiblePool(items, bank, {
            mode: 'lore',
            generations: activeGenerations,
            cryDifficulty: prefs.cryDifficulty,
            loreSource: next,
          })
          drawNextQuestion({
            poolOverride: nextPool,
            modeOverride: 'lore',
            loreSourceOverride: next,
            resetRound: true,
          })
        }
      })
    },
    [
      prefs.loreSource,
      prefs.cryDifficulty,
      activeGenerations,
      items,
      bank,
      question,
      runWithStreakGuard,
      updatePrefs,
      drawNextQuestion,
    ],
  )

  // 切换四选一 / 大师手打联想（不影响连胜，随时无痛切）
  const handleChangeInputMode = useCallback(
    (next: QuizInputMode) => {
      if (next === prefs.inputMode) return
      updatePrefs((prev) => ({ ...prev, inputMode: next }))
    },
    [prefs.inputMode, updatePrefs],
  )

  // 提交作答
  const handleSubmitAnswer = useCallback(
    (pokemonId: number, label?: string) => {
      if (!question || revealed || locked) return

      const correct = pokemonId === question.answer.id
      const shinyHit = correct && mode === 'silhouette' && question.isShinyEasterEgg

      const result = recordQuizAnswer({
        mode,
        generations: activeGenerations,
        correct,
        usedHint,
        shinyEncountered: shinyHit,
      })

      setRevealed(true)
      setIsCorrect(correct)
      setSelectedAnswerId(pokemonId)
      setSubmittedName(label ?? itemById.get(pokemonId)?.nameZh ?? null)
      setIsNewRecordThisQuestion(result.isNewRecord)

      if (correct) {
        const nextStreakVal = result.nextStreak
        setCurrentStreak(nextStreakVal)
        setRoundPeakStreak((prev) => Math.max(prev, nextStreakVal))
        setRoundRunIds((prev) => [...prev, question.answer.id])

        if (result.isNewRecord) {
          setRoundBrokeRecord(true)
          if (!notifiedNewRecordInRoundRef.current) {
            notifiedNewRecordInRoundRef.current = true
            toast.success('刷新最高连胜纪录！', {
              description: `${MODE_META[mode].title} · ${scopeLabel} 新纪录：${result.bestStreak} 连胜`,
            })
          }
        }

        if (shinyHit) {
          toast.success('✨ 异色邂逅 1/64！', {
            description: `你发现了罕见的异色 ${question.answer.nameZh}！`,
          })
        }

        // 剪影模式答对延迟 180ms 自动播放叫声
        if (mode === 'silhouette') {
          if (revealCryTimerRef.current !== null) {
            window.clearTimeout(revealCryTimerRef.current)
          }
          const qUid = question.uid
          const ans = question.answer
          revealCryTimerRef.current = window.setTimeout(() => {
            if (activeUidRef.current !== qUid) return
            try {
              void playPokemonCry(ans.id, ans.slug, 'latest', { trigger: 'auto' }).catch(
                () => undefined,
              )
            } catch {
              // WebView 自动播放策略受限时静默忽略，不产生未捕获异常
            }
          }, 180)
        }
      } else {
        setCurrentStreak(0)
      }
    },
    [
      question,
      revealed,
      locked,
      mode,
      activeGenerations,
      usedHint,
      itemById,
      scopeLabel,
    ],
  )

  // 认输看答案（计错并进入结算）
  const handleGiveUp = useCallback(() => {
    if (!question || revealed || locked) return
    recordQuizAnswer({
      mode,
      generations: activeGenerations,
      correct: false,
      usedHint,
      shinyEncountered: false,
    })
    setRevealed(true)
    setIsCorrect(false)
    setSelectedAnswerId(null)
    setSubmittedName(null)
    setIsNewRecordThisQuestion(false)
    setCurrentStreak(0)
  }, [question, revealed, locked, mode, activeGenerations, usedHint])

  // 提示 / 翻开下一张线索（借力不破连胜）
  const handleRequestHintOrClue = useCallback(() => {
    if (!question || revealed) return
    if (mode === 'silhouette') {
      if (hintLevel < 2) {
        setHintLevel((prev) => (prev < 2 ? ((prev + 1) as 0 | 1 | 2) : prev))
        setUsedHint(true)
      }
    } else if (mode === 'lore') {
      const maxClues = Math.max(1, question.loreClues.length)
      if (unlockedClues < maxClues) {
        setUnlockedClues((prev) => Math.min(maxClues, prev + 1))
        setUsedHint(true)
      }
    }
  }, [question, revealed, mode, hintLevel, unlockedClues])

  // 媒体加载失败免费换题（绝不判错、绝不破连胜）
  const handleFreeSkip = useCallback(() => {
    if (!question || revealed) return
    toast.info('已免费更换下一题', {
      description: '当前连胜已安全保留。',
    })
    drawNextQuestion({ excludeId: question.answer.id })
  }, [question, revealed, drawNextQuestion])

  // 听声重播与揭晓后对比试听
  const handleReplayCry = useCallback(() => {
    if (!question) return
    const variant = mode === 'cry' ? question.cryDifficulty : 'latest'
    void playCryForQuestion(question.answer, variant, question.uid, {
      notifyErrorToast: revealed,
    })
  }, [question, mode, revealed, playCryForQuestion])

  const handlePlayCompareCry = useCallback(
    (variant: 'latest' | 'legacy') => {
      if (!question) return
      void playCryForQuestion(question.answer, variant, question.uid, {
        notifyErrorToast: true,
      })
    },
    [question, playCryForQuestion],
  )

  // 全局键盘快捷键（输入框聚焦 / 战绩弹窗打开时屏蔽）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (statsOpen) return
      if (e.metaKey || e.ctrlKey || e.altKey) return

      const active = document.activeElement as HTMLElement | null
      const tag = active?.tagName ?? ''
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        active?.isContentEditable
      ) {
        return
      }

      if (e.key === 'Escape' && pendingSwitch) {
        e.preventDefault()
        setPendingSwitch(null)
        return
      }

      // 1~4 四选一快捷键
      if (
        question &&
        !revealed &&
        !locked &&
        prefs.inputMode === 'choice' &&
        (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4')
      ) {
        const idx = Number(e.key) - 1
        const opt = question.options[idx]
        if (opt) {
          e.preventDefault()
          handleSubmitAnswer(opt.id, opt.nameZh)
        }
        return
      }

      // H 键：提示或翻开下一张线索
      if ((e.key === 'h' || e.key === 'H') && question && !revealed) {
        if (mode === 'silhouette' || mode === 'lore') {
          e.preventDefault()
          handleRequestHintOrClue()
        }
        return
      }

      // Space / R：听声模式重播叫声
      if (
        question &&
        mode === 'cry' &&
        (e.key === 'r' || e.key === 'R' || (e.code === 'Space' && tag !== 'BUTTON' && tag !== 'A'))
      ) {
        e.preventDefault()
        handleReplayCry()
        return
      }

      // Enter：开局 / 下一题 / 再来一局
      if (e.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A') {
        if (!question) {
          if (eligiblePool.length > 0 && !(mode === 'lore' && bankLoading)) {
            e.preventDefault()
            drawNextQuestion({ resetRound: true })
          }
        } else if (revealed) {
          e.preventDefault()
          if (isCorrect) {
            drawNextQuestion()
          } else {
            drawNextQuestion({ resetRound: true })
          }
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    statsOpen,
    pendingSwitch,
    question,
    revealed,
    locked,
    isCorrect,
    prefs.inputMode,
    mode,
    eligiblePool.length,
    bankLoading,
    handleSubmitAnswer,
    handleRequestHintOrClue,
    handleReplayCry,
    drawNextQuestion,
  ])

  const currentModeMeta = MODE_META[mode]
  const isAllAvailableSelected = isLegacyCryMode
    ? activeGenerations.length === LEGACY_GENERATIONS.length
    : activeGenerations.length === ALL_GENERATIONS.length
  const isChildhoodPreset = sameNumberArray(activeGenerations, [1, 2, 3])
  const isRecentPreset = !isLegacyCryMode && sameNumberArray(activeGenerations, [7, 8, 9])

  const loreNeedsBank = mode === 'lore' && !bank
  const androidActiveGenFilterCount = isAllAvailableSelected ? 0 : activeGenerations.length

  // P03 门控：安卓手机端紧凑布局（双列精简模式卡 + 抽屉世代筛选 + 答题界面单屏完整呈现），桌面/Web 零改动
  if (isAndroid) {
    return (
      <div className="flex flex-col gap-2">
        {/* 1. 极简顶部单行状态条：连胜/最佳 + 题库范围抽屉按钮 + 战绩墙 */}
        <div className="flex items-center justify-between gap-1.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 py-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex items-center gap-1">
              <Flame
                className={`size-4 shrink-0 ${
                  currentStreak > 0
                    ? 'text-orange-500 dark:text-orange-400'
                    : 'text-[var(--dex-text-muted)]'
                }`}
              />
              <span className="text-[11px] font-medium whitespace-nowrap text-[var(--dex-text-muted)]">
                连胜
              </span>
              <GlassCounter
                value={currentStreak}
                follow
                className="lg-num text-sm font-extrabold text-[var(--dex-text)]"
              />
            </div>

            <span aria-hidden className="h-3.5 w-px bg-[var(--dex-border)]" />

            <div className="flex items-center gap-1" title={`当前统计口径：${scopeLabel}`}>
              <Trophy className="size-3.5 shrink-0 text-amber-500 dark:text-amber-400" />
              <span className="text-[11px] font-medium whitespace-nowrap text-[var(--dex-text-muted)]">
                最佳
              </span>
              <GlassCounter
                value={scopeStats.bestStreak}
                className="lg-num text-sm font-extrabold text-amber-600 dark:text-amber-400"
              />
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setGenSheetOpen(true)}
              aria-label="选择题库世代范围"
              className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-bold whitespace-nowrap transition-colors active:scale-95 ${
                androidActiveGenFilterCount > 0
                  ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)]/14 text-[var(--dex-accent-text)]'
                  : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
              }`}
            >
              <SlidersHorizontal className="size-3 shrink-0" />
              <span className="max-w-22 truncate">{scopeLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => setStatsOpen(true)}
              aria-label="打开战绩墙"
              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 text-[11px] font-bold whitespace-nowrap text-[var(--dex-text)] active:scale-95"
            >
              <Trophy className="size-3.5 shrink-0 text-amber-500" />
              <span>战绩</span>
            </button>
          </div>
        </div>

        {/* 连胜保护轻量内联确认条 */}
        {pendingSwitch && (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-2xl border border-amber-400/70 bg-amber-50/90 px-3 py-2 text-xs dark:border-amber-400/45 dark:bg-amber-950/35"
          >
            <div className="flex items-start gap-1.5 text-amber-950 dark:text-amber-100">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-300" />
              <span className="leading-snug">
                当前 <strong className="lg-num">{currentStreak}</strong> 连胜，{pendingSwitch.label}将结束本局（最高纪录保留）？
              </span>
            </div>
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setPendingSwitch(null)}
                className="h-7.5 cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 text-[11px] font-semibold whitespace-nowrap text-[var(--dex-text)]"
              >
                继续当前局
              </button>
              <button
                type="button"
                onClick={pendingSwitch.run}
                className="h-7.5 cursor-pointer rounded-full bg-amber-600 px-3 text-[11px] font-bold whitespace-nowrap text-white"
              >
                确认切换
              </button>
            </div>
          </div>
        )}

        {/* 2. 主体：未开局展示紧凑 2×2 模式入口网格；已开局单屏紧凑呈现舞台与 2×2 四选一 */}
        {!question ? (
          <section
            aria-label="挑战准备舞台"
            className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3"
          >
            {/* 双列精简模式选择网格 + 题库范围快捷格 */}
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  {
                    value: 'silhouette' as QuizMode,
                    title: '剪影猜宠',
                    desc: '看轮廓猜真身 · 亮灯显影',
                    icon: Eye,
                    accent: 'text-sky-600 dark:text-sky-400',
                    activeRing:
                      'border-sky-500 bg-sky-50/85 dark:border-sky-400 dark:bg-sky-950/45',
                  },
                  {
                    value: 'cry' as QuizMode,
                    title: '听声辨宠',
                    desc: '现代 / 1–5代怀旧声纹',
                    icon: AudioLines,
                    accent: 'text-amber-600 dark:text-amber-400',
                    activeRing:
                      'border-amber-500 bg-amber-50/85 dark:border-amber-400 dark:bg-amber-950/45',
                  },
                  {
                    value: 'lore' as QuizMode,
                    title: '冷知识文案',
                    desc: '机密打码 · 3 阶线索反推',
                    icon: BookOpenText,
                    accent: 'text-emerald-600 dark:text-emerald-400',
                    activeRing:
                      'border-emerald-500 bg-emerald-50/85 dark:border-emerald-400 dark:bg-emerald-950/45',
                  },
                ] as const
              ).map((card) => {
                const IconComp = card.icon
                const active = mode === card.value
                return (
                  <button
                    key={card.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleSwitchMode(card.value)}
                    className={`flex cursor-pointer flex-col gap-1.5 rounded-2xl border p-3 text-left transition-colors active:scale-[0.98] ${
                      active
                        ? card.activeRing
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/65'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <IconComp className={`size-5 shrink-0 ${card.accent}`} />
                      {active && (
                        <span className="rounded-full bg-[var(--dex-accent)] px-1.5 py-0 text-[9.5px] font-bold whitespace-nowrap text-[var(--dex-accent-contrast)]">
                          已选
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-extrabold text-[var(--dex-text)]">
                      {card.title}
                    </div>
                    <p className="line-clamp-1 text-[11px] text-[var(--dex-text-muted)]">
                      {card.desc}
                    </p>
                  </button>
                )
              })}

              {/* 第 4 格：题库世代范围设置卡 */}
              <button
                type="button"
                onClick={() => setGenSheetOpen(true)}
                className="flex cursor-pointer flex-col gap-1.5 rounded-2xl border border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 p-3 text-left transition-colors active:scale-[0.98]"
              >
                <div className="flex items-center justify-between gap-1">
                  <SlidersHorizontal className="size-5 shrink-0 text-violet-600 dark:text-violet-400" />
                  <span className="lg-num rounded-full bg-[var(--dex-panel-bg)] px-1.5 py-0 text-[10px] font-bold whitespace-nowrap text-[var(--dex-text)]">
                    {loreNeedsBank && bankLoading ? '加载中' : `${eligiblePool.length}只`}
                  </span>
                </div>
                <div className="text-sm font-extrabold text-[var(--dex-text)]">题库世代范围</div>
                <p className="truncate text-[11px] text-[var(--dex-text-muted)]">
                  当前：{scopeLabel}
                </p>
              </button>
            </div>

            {/* 听声/文案模式专属精简配置条 */}
            {mode === 'cry' && (
              <div
                role="group"
                aria-label="听声难度选择"
                className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] p-1"
              >
                <button
                  type="button"
                  onClick={() => handleChangeCryDifficulty('latest')}
                  className={`h-8 cursor-pointer rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                    prefs.cryDifficulty === 'latest'
                      ? 'bg-[var(--dex-panel-bg)] text-[var(--dex-text)] shadow-xs'
                      : 'text-[var(--dex-text-muted)]'
                  }`}
                >
                  现代音效（全世代）
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeCryDifficulty('legacy')}
                  className={`h-8 cursor-pointer rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                    prefs.cryDifficulty === 'legacy'
                      ? 'bg-amber-500 text-white shadow-xs'
                      : 'text-[var(--dex-text-muted)]'
                  }`}
                >
                  经典怀旧（1–5代）
                </button>
              </div>
            )}

            {mode === 'lore' && (
              <div
                role="group"
                aria-label="冷知识与文案题源选择"
                className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] p-1"
              >
                {(
                  [
                    { value: 'mixed', label: '混合题库' },
                    { value: 'trivia', label: '仅冷知识' },
                    { value: 'flavor', label: '仅图鉴描述' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => handleChangeLoreSource(opt.value)}
                    className={`h-8 cursor-pointer rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                      prefs.loreSource === opt.value
                        ? 'bg-[var(--dex-panel-bg)] text-[var(--dex-text)] shadow-xs'
                        : 'text-[var(--dex-text-muted)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {/* 精简规则与成绩摘要行 */}
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--dex-border)]/75 bg-[var(--dex-panel-subtle)]/50 px-3 py-2 text-[11px]">
              <span className="truncate text-[var(--dex-text-muted)]">
                {currentModeMeta.subtitle}
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 font-bold whitespace-nowrap text-[var(--dex-text)]">
                <Award className="size-3.5 text-sky-500" />
                一发入魂 <span className="lg-num">{scopeStats.perfectCorrect}</span>
              </span>
            </div>

            {/* 开始挑战主按钮 / 题库错误重试 */}
            {mode === 'lore' && bankError ? (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-rose-400/50 bg-rose-50/80 px-4 py-3 text-xs text-rose-900 dark:border-rose-500/40 dark:bg-rose-950/35 dark:text-rose-100">
                <p>题库数据加载失败：{bankError}</p>
                <GlassButton
                  size="sm"
                  icon={<RefreshCw />}
                  iconPosition="start"
                  onClick={reloadBank}
                >
                  重试加载题库
                </GlassButton>
              </div>
            ) : (
              <button
                type="button"
                disabled={eligiblePool.length === 0 || (mode === 'lore' && bankLoading)}
                onClick={() => drawNextQuestion({ resetRound: true })}
                className="inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-[var(--dex-accent)] px-4 text-sm font-extrabold text-[var(--dex-accent-contrast)] shadow-sm transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-55"
              >
                <Play className="size-4 fill-current" />
                <span>
                  {mode === 'lore' && bankLoading
                    ? '正在加载题库…'
                    : eligiblePool.length === 0
                      ? '当前筛选暂无可用题目'
                      : `开始「${MODE_OPTIONS.find((m) => m.value === mode)?.label ?? '猜谜'}」挑战`}
                </span>
              </button>
            )}
          </section>
        ) : (
          <div className="flex flex-col gap-2">
            {/* 局内紧凑 3 模式快切胶囊条（高 ~32px，绝不换行） */}
            <div className="grid grid-cols-3 gap-1.5">
              {MODE_OPTIONS.map((opt) => {
                const active = mode === opt.value
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => handleSwitchMode(opt.value)}
                    className={`inline-flex h-8 cursor-pointer items-center justify-center gap-1 rounded-full border px-2 text-[11px] font-bold whitespace-nowrap transition-colors ${
                      active
                        ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]'
                    }`}
                  >
                    <span className="[&_svg]:size-3.5">{opt.icon}</span>
                    <span>{opt.label}</span>
                  </button>
                )
              })}
            </div>

            {/* 玩法主舞台：安卓端压缩内边距、剪影/声呐主体高度与提示托盘，确保单屏容纳 4 个大按钮 */}
            <div className="[&_[aria-label='剪影观测舞台']]:!rounded-2xl [&_[aria-label='剪影观测舞台']]:!p-2.5 [&_[aria-label='剪影观测舞台']_.min-h-\[248px\]]:!min-h-[146px] [&_[aria-label='剪影观测舞台']_.min-h-\[248px\]]:!py-1.5 [&_[aria-label='剪影观测舞台']_.size-48]:!size-36 [&_[aria-label='剪影观测舞台']_.size-52]:!size-36 [&_[aria-label='剪影观测舞台']_.min-h-\[54px\]]:!min-h-0 [&_[aria-label='剪影观测舞台']_.min-h-\[54px\]]:!px-2.5 [&_[aria-label='剪影观测舞台']_.min-h-\[54px\]]:!py-1.5 [&_[aria-label='听声辨宠声呐舞台']]:!rounded-2xl [&_[aria-label='听声辨宠声呐舞台']]:!p-2.5 [&_[aria-label='听声辨宠声呐舞台']_.min-h-\[256px\]]:!min-h-[152px] [&_[aria-label='听声辨宠声呐舞台']_.min-h-\[256px\]]:!gap-2 [&_[aria-label='听声辨宠声呐舞台']_.min-h-\[256px\]]:!py-1.5 [&_[aria-label='听声辨宠声呐舞台']_.size-48]:!size-36 [&_[aria-label='听声辨宠声呐舞台']_.size-44]:!size-34 [&_[aria-label='听声辨宠声呐舞台']_.size-24]:!size-20 [&_[aria-label='图鉴文案与冷知识推理舞台']]:!gap-2 [&_[aria-label='图鉴文案与冷知识推理舞台']]:!rounded-2xl [&_[aria-label='图鉴文案与冷知识推理舞台']]:!p-2.5 [&_[aria-label='图鉴文案与冷知识推理舞台']_.p-4]:!p-2.5 [&_[aria-label='图鉴文案与冷知识推理舞台']_.py-3\.5]:!py-2.5">
              {mode === 'silhouette' && (
                <QuizStageSilhouette
                  question={question}
                  revealed={revealed}
                  isCorrect={isCorrect}
                  hintLevel={hintLevel}
                  onRequestHint={handleRequestHintOrClue}
                  onFreeSkip={handleFreeSkip}
                  isDark={isDark}
                />
              )}

              {mode === 'cry' && (
                <QuizStageCry
                  question={question}
                  revealed={revealed}
                  isCorrect={isCorrect}
                  cryDifficulty={prefs.cryDifficulty}
                  onChangeDifficulty={handleChangeCryDifficulty}
                  onReplay={handleReplayCry}
                  onPlayCompare={handlePlayCompareCry}
                  onFreeSkip={handleFreeSkip}
                  audioStatus={cryAudioStatus}
                  audioErrorMessage={cryErrorMessage}
                  playingCryId={audioActivity.playingCryId}
                  playingCryVariant={audioActivity.playingCryVariant}
                  loadingCryId={audioActivity.loadingCryId}
                  loadingCryVariant={loadingCryVariant}
                  isDark={isDark}
                />
              )}

              {mode === 'lore' && (
                <QuizStageLore
                  question={question}
                  revealed={revealed}
                  isCorrect={isCorrect}
                  loreSource={prefs.loreSource}
                  onChangeLoreSource={handleChangeLoreSource}
                  unlockedClues={unlockedClues}
                  onUnlockNextClue={handleRequestHintOrClue}
                  isDark={isDark}
                />
              )}
            </div>

            {/* 统一作答区：安卓端改为 2×2 双列大按钮单手点选、隐藏纯键盘提示、压紧内边距 */}
            <div className="[&_[aria-label='作答与结果面板']]:!gap-2 [&_[aria-label='作答与结果面板']]:!rounded-2xl [&_[aria-label='作答与结果面板']]:!p-2.5 [&_[aria-label='作答与结果面板']>div:first-child>span]:hidden [&_[aria-label='作答与结果面板']>.grid]:!grid-cols-2 [&_[aria-label='作答与结果面板']>.grid]:!gap-2 [&_[aria-label='作答与结果面板']>.grid>button]:!min-h-[54px] [&_[aria-label='作答与结果面板']>.grid>button]:!gap-2 [&_[aria-label='作答与结果面板']>.grid>button]:!px-2.5 [&_[aria-label='作答与结果面板']>.grid>button]:!py-2">
              <QuizAnswerPanel
                question={question}
                mode={mode}
                inputMode={prefs.inputMode}
                onChangeInputMode={handleChangeInputMode}
                allItems={items}
                revealed={revealed}
                isCorrect={isCorrect}
                selectedAnswerId={selectedAnswerId}
                submittedName={submittedName}
                locked={locked}
                usedHint={usedHint}
                roundPeakStreak={roundPeakStreak}
                roundBrokeRecord={roundBrokeRecord}
                isNewRecord={isNewRecordThisQuestion}
                roundRunIds={roundRunIds}
                onSubmitAnswer={handleSubmitAnswer}
                onGiveUp={handleGiveUp}
                onNextQuestion={() => drawNextQuestion()}
                onRestartRound={() => drawNextQuestion({ resetRound: true })}
                onPlayCry={() => {
                  const variant = mode === 'cry' ? question.cryDifficulty : 'latest'
                  void playCryForQuestion(question.answer, variant, question.uid, {
                    notifyErrorToast: true,
                  })
                }}
                onSaveSessionBeforeDetail={() => persistCurrentSession()}
                typingInputRef={typingInputRef}
              />
            </div>
          </div>
        )}

        {/* 世代题库范围底部抽屉（内置硬件返回键关闭） */}
        <AndroidFilterSheet
          open={genSheetOpen}
          onClose={() => setGenSheetOpen(false)}
          title="选择题库世代范围"
          subtitle={`当前口径：${scopeLabel}`}
          activeCount={androidActiveGenFilterCount}
          resultCount={eligiblePool.length}
          resultUnit="只可选题"
          onReset={() =>
            applyGenerationChange(
              isLegacyCryMode ? [...LEGACY_GENERATIONS] : [...ALL_GENERATIONS],
              '恢复全部可用世代',
            )
          }
        >
          <div className="space-y-4">
            <div className="space-y-2">
              <span className="block text-xs font-bold text-[var(--dex-dialog-text)]">
                快捷世代组合
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    applyGenerationChange(
                      isLegacyCryMode ? [...LEGACY_GENERATIONS] : [...ALL_GENERATIONS],
                      '切换为全部可用世代',
                    )
                  }
                  className={`min-h-9 cursor-pointer rounded-xl border px-2 text-xs font-bold whitespace-nowrap ${
                    isAllAvailableSelected
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                  }`}
                >
                  {isLegacyCryMode ? '怀旧 1–5代' : '全部世代'}
                </button>
                <button
                  type="button"
                  onClick={() => applyGenerationChange([1, 2, 3], '切换为「童年 1–3 代」')}
                  className={`min-h-9 cursor-pointer rounded-xl border px-2 text-xs font-bold whitespace-nowrap ${
                    isChildhoodPreset
                      ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                  }`}
                >
                  童年 1–3代
                </button>
                <button
                  type="button"
                  disabled={isLegacyCryMode}
                  onClick={() => applyGenerationChange([7, 8, 9], '切换为「近年 7–9 代」')}
                  className={`min-h-9 rounded-xl border px-2 text-xs font-bold whitespace-nowrap ${
                    isLegacyCryMode
                      ? 'cursor-not-allowed border-[var(--dex-border)]/60 bg-[var(--dex-panel-subtle)]/50 text-[var(--dex-text-muted)] opacity-45'
                      : isRecentPreset
                        ? 'cursor-pointer border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                        : 'cursor-pointer border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                  }`}
                >
                  近年 7–9代
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-bold text-[var(--dex-dialog-text)]">
                自由单/多选世代
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {GENERATIONS.map((g) => {
                  const disabled = isLegacyCryMode && g.gen > 5
                  const selected = !disabled && activeGenerations.includes(g.gen)
                  return (
                    <button
                      key={g.gen}
                      type="button"
                      disabled={disabled}
                      onClick={() => handleToggleSingleGen(g.gen)}
                      className={`min-h-9 rounded-xl border px-2 text-xs font-semibold whitespace-nowrap ${
                        disabled
                          ? 'cursor-not-allowed border-dashed border-[var(--dex-border)]/70 text-[var(--dex-text-muted)] opacity-40'
                          : selected
                            ? 'cursor-pointer border-sky-500/80 bg-sky-500/18 text-sky-900 dark:border-sky-400/70 dark:bg-sky-400/20 dark:text-sky-100'
                            : 'cursor-pointer border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                      }`}
                    >
                      G{g.gen}·{g.region}
                    </button>
                  )
                })}
              </div>
              {isLegacyCryMode && (
                <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  怀旧音效仅覆盖第 1–5 世代（649 只），第 6–9 世代已自动锁定。
                </p>
              )}
            </div>
          </div>
        </AndroidFilterSheet>

        {/* 战绩墙弹窗 */}
        <QuizStatsDialog
          open={statsOpen}
          onOpenChange={setStatsOpen}
          stats={stats}
          initialMode={mode}
          onClearStats={() => {
            clearQuizStats()
            setCurrentStreak(0)
            setRoundPeakStreak(0)
            setRoundBrokeRecord(false)
            toast.success('已清空本地小游戏战绩')
          }}
        />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {/* 一体化顶部控制台：返回图鉴 + 三模式 GlassTabs + 滚筒连胜计数器 + 战绩墙 */}
      <header className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <GlassButton asChild size="lg" icon={<ArrowLeft />} iconPosition="start">
              <Link to="/">返回图鉴</Link>
            </GlassButton>

            <GlassTabs
              aria-label="选择「我是谁？」小游戏模式"
              size="md"
              value={mode}
              onValueChange={handleSwitchMode}
              options={MODE_OPTIONS}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* 两枚 GlassCounter 机械滚筒计数：当前连胜 / 当前口径最高连胜 */}
            <div className="flex items-center gap-2 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3.5 py-1.5">
              <div className="flex items-center gap-1.5">
                <Flame
                  className={`size-4 ${
                    currentStreak > 0
                      ? 'text-orange-500 dark:text-orange-400'
                      : 'text-[var(--dex-text-muted)]'
                  }`}
                />
                <span className="text-xs font-medium text-[var(--dex-text-muted)]">当前连胜</span>
                <GlassCounter
                  value={currentStreak}
                  follow
                  className="lg-num text-base font-extrabold text-[var(--dex-text)]"
                />
              </div>

              <span aria-hidden className="h-4 w-px bg-[var(--dex-border)]" />

              <div className="flex items-center gap-1.5" title={`当前统计口径：${scopeLabel}`}>
                <Trophy className="size-4 text-amber-500 dark:text-amber-400" />
                <span className="text-xs font-medium text-[var(--dex-text-muted)]">最佳</span>
                <GlassCounter
                  value={scopeStats.bestStreak}
                  className="lg-num text-base font-extrabold text-amber-600 dark:text-amber-400"
                />
              </div>
            </div>

            <GlassButton
              size="lg"
              icon={<Trophy />}
              iconPosition="start"
              onClick={() => setStatsOpen(true)}
            >
              战绩墙
            </GlassButton>
          </div>
        </div>

        {/* 世代限定栏：全世代 / 童年 1–3 代 / 近年 7–9 代 / 1–9 自由单多选 + 有效题库数 */}
        <div className="flex flex-col gap-2 border-t border-[var(--dex-border)]/70 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-semibold text-[var(--dex-text-muted)]">
                世代限定
              </span>

              <button
                type="button"
                onClick={() =>
                  applyGenerationChange(
                    isLegacyCryMode ? [...LEGACY_GENERATIONS] : [...ALL_GENERATIONS],
                    '切换为全部可用世代',
                  )
                }
                className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  isAllAvailableSelected
                    ? 'border-sky-500 bg-sky-600 text-white dark:border-sky-400 dark:bg-sky-500'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                {isLegacyCryMode ? '全部怀旧 (1–5代)' : '全部世代'}
              </button>

              <button
                type="button"
                onClick={() => applyGenerationChange([1, 2, 3], '切换为「童年 1–3 代」')}
                className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  isChildhoodPreset
                    ? 'border-sky-500 bg-sky-600 text-white dark:border-sky-400 dark:bg-sky-500'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                童年 1–3 代
              </button>

              <button
                type="button"
                disabled={isLegacyCryMode}
                onClick={() => applyGenerationChange([7, 8, 9], '切换为「近年 7–9 代」')}
                className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  isLegacyCryMode
                    ? 'cursor-not-allowed border-[var(--dex-border)]/60 bg-[var(--dex-panel-subtle)]/50 text-[var(--dex-text-muted)] opacity-45'
                    : isRecentPreset
                      ? 'cursor-pointer border-sky-500 bg-sky-600 text-white dark:border-sky-400 dark:bg-sky-500'
                      : 'cursor-pointer border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                近年 7–9 代
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-0.5 font-medium text-[var(--dex-text-muted)]">
                口径：{scopeLabel}
              </span>
              <span className="lg-num font-semibold text-[var(--dex-text)]">
                {loreNeedsBank && bankLoading ? '题库加载中…' : `有效题库 ${eligiblePool.length} 只`}
              </span>
            </div>
          </div>

          {/* 1–9 世代自由单/多选胶囊 */}
          <div className="flex flex-wrap items-center gap-1.5">
            {GENERATIONS.map((g) => {
              const disabled = isLegacyCryMode && g.gen > 5
              const selected = !disabled && activeGenerations.includes(g.gen)
              return (
                <button
                  key={g.gen}
                  type="button"
                  disabled={disabled}
                  onClick={() => handleToggleSingleGen(g.gen)}
                  title={
                    disabled
                      ? '怀旧音效仅覆盖第 1–5 世代（649 只）'
                      : `${g.label}（点击单选或组合多选）`
                  }
                  className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                    disabled
                      ? 'cursor-not-allowed border-dashed border-[var(--dex-border)]/70 bg-transparent text-[var(--dex-text-muted)] opacity-40'
                      : selected
                        ? 'cursor-pointer border-sky-500/80 bg-sky-500/15 font-semibold text-sky-900 dark:border-sky-400/70 dark:bg-sky-400/20 dark:text-sky-100'
                        : 'cursor-pointer border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text-muted)] hover:border-sky-400/60 hover:text-[var(--dex-text)]'
                  }`}
                >
                  第 {g.gen} 代 · {g.region}
                </button>
              )
            })}
          </div>

          {isLegacyCryMode && (
            <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
              怀旧音效仅覆盖第 1–5 世代（649 只），第 6–9 世代已自动锁定禁用。
            </p>
          )}
        </div>

        {/* 连胜保护轻量内联确认条 */}
        {pendingSwitch && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/70 bg-amber-50/90 px-4 py-3 text-xs dark:border-amber-400/45 dark:bg-amber-950/35"
          >
            <div className="flex items-center gap-2 text-amber-950 dark:text-amber-100">
              <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-300" />
              <span>
                当前已有 <strong className="lg-num">{currentStreak}</strong> 连胜，
                {pendingSwitch.label}将结束本局并重置当前连胜（历史最高纪录已保留），确定继续吗？
              </span>
            </div>
            <div className="flex items-center gap-2">
              <GlassButton size="sm" onClick={() => setPendingSwitch(null)}>
                继续当前局
              </GlassButton>
              <GlassButton
                size="sm"
                material="tinted"
                className="bg-amber-600 text-white"
                onClick={pendingSwitch.run}
              >
                确认切换
              </GlassButton>
            </div>
          </div>
        )}
      </header>

      {/* 主舞台区域：未开局展示模式大厅欢迎幕；已开局展示对应玩法舞台 + 作答面板 */}
      {!question ? (
        <section
          aria-label="挑战准备舞台"
          className="dex-grid-surface relative flex min-h-[380px] flex-col items-center justify-center gap-6 overflow-hidden rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-6 text-center sm:p-10"
        >
          {/* 若在听声或冷知识大厅，预先提供简洁的难度/题源快捷调节 */}
          {mode === 'cry' && (
            <div
              role="group"
              aria-label="听声难度选择"
              className="inline-flex items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] p-1"
            >
              <button
                type="button"
                onClick={() => handleChangeCryDifficulty('latest')}
                className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  prefs.cryDifficulty === 'latest'
                    ? 'bg-[var(--dex-panel-bg)] text-[var(--dex-text)] shadow-xs'
                    : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                现代音效（全世代）
              </button>
              <button
                type="button"
                onClick={() => handleChangeCryDifficulty('legacy')}
                className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  prefs.cryDifficulty === 'legacy'
                    ? 'bg-amber-500 text-white shadow-xs'
                    : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                经典怀旧（1–5代）
              </button>
            </div>
          )}

          {mode === 'lore' && (
            <div
              role="group"
              aria-label="冷知识与文案题源选择"
              className="inline-flex flex-wrap items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] p-1"
            >
              {(
                [
                  { value: 'mixed', label: '混合题库' },
                  { value: 'trivia', label: '仅冷知识' },
                  { value: 'flavor', label: '仅图鉴描述' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleChangeLoreSource(opt.value)}
                  className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                    prefs.loreSource === opt.value
                      ? 'bg-[var(--dex-panel-bg)] text-[var(--dex-text)] shadow-xs'
                      : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          <div className="flex max-w-xl flex-col items-center gap-3">
            <div
              className={`flex size-16 items-center justify-center rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 shadow-sm ${currentModeMeta.accentClass}`}
            >
              {currentModeMeta.icon}
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[var(--dex-text)] sm:text-3xl">
              {currentModeMeta.title}
            </h1>
            <p className="text-sm leading-relaxed text-[var(--dex-text-muted)]">
              {currentModeMeta.subtitle}
            </p>
          </div>

          {/* 当前模式亮点要点 */}
          <ul className="grid w-full max-w-2xl grid-cols-1 gap-2.5 text-left sm:grid-cols-3">
            {currentModeMeta.highlights.map((text, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2 rounded-2xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-bg)]/88 p-3 text-xs leading-relaxed text-[var(--dex-text-muted)] backdrop-blur-md"
              >
                <Sparkles className="mt-0.5 size-3.5 shrink-0 text-sky-500 dark:text-sky-400" />
                <span>{text}</span>
              </li>
            ))}
          </ul>

          {/* 口径速览指标 */}
          <div className="flex flex-wrap items-center justify-center gap-3 text-xs">
            <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-3.5 py-1.5 font-medium text-[var(--dex-text)]">
              当前题库：<strong className="lg-num">{eligiblePool.length}</strong> 只宝可梦
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-3.5 py-1.5 font-medium text-[var(--dex-text)]">
              <Trophy className="size-3.5 text-amber-500" />
              {scopeLabel}最佳：<strong className="lg-num">{scopeStats.bestStreak}</strong> 连胜
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-3.5 py-1.5 font-medium text-[var(--dex-text)]">
              <Award className="size-3.5 text-sky-500" />
              一发入魂：<strong className="lg-num">{scopeStats.perfectCorrect}</strong> 次
            </span>
          </div>

          {/* 错误兜底或醒目开始挑战主按钮 */}
          {mode === 'lore' && bankError ? (
            <div className="flex flex-col items-center gap-2.5 rounded-2xl border border-rose-400/50 bg-rose-50/80 px-5 py-4 text-xs text-rose-900 dark:border-rose-500/40 dark:bg-rose-950/35 dark:text-rose-100">
              <p>题库数据加载失败：{bankError}</p>
              <GlassButton
                size="md"
                icon={<RefreshCw />}
                iconPosition="start"
                onClick={reloadBank}
              >
                重试加载题库
              </GlassButton>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <GlassButton
                size="xl"
                material="tinted"
                className="bg-sky-600 text-white shadow-lg shadow-sky-600/20"
                disabled={eligiblePool.length === 0 || (mode === 'lore' && bankLoading)}
                icon={<Play className="fill-current" />}
                iconPosition="start"
                onClick={() => drawNextQuestion({ resetRound: true })}
              >
                {mode === 'lore' && bankLoading
                  ? '正在加载题库…'
                  : eligiblePool.length === 0
                    ? '当前筛选暂无可用题目'
                    : '开始挑战'}
              </GlassButton>
              <span className="text-[11px] text-[var(--dex-text-muted)]">
                按 Enter 即可开局 · 默认四选一，局内可随时切大师手打联想
              </span>
            </div>
          )}
        </section>
      ) : (
        <div className="flex flex-col gap-4">
          {/* 对应玩法主舞台 */}
          {mode === 'silhouette' && (
            <QuizStageSilhouette
              question={question}
              revealed={revealed}
              isCorrect={isCorrect}
              hintLevel={hintLevel}
              onRequestHint={handleRequestHintOrClue}
              onFreeSkip={handleFreeSkip}
              isDark={isDark}
            />
          )}

          {mode === 'cry' && (
            <QuizStageCry
              question={question}
              revealed={revealed}
              isCorrect={isCorrect}
              cryDifficulty={prefs.cryDifficulty}
              onChangeDifficulty={handleChangeCryDifficulty}
              onReplay={handleReplayCry}
              onPlayCompare={handlePlayCompareCry}
              onFreeSkip={handleFreeSkip}
              audioStatus={cryAudioStatus}
              audioErrorMessage={cryErrorMessage}
              playingCryId={audioActivity.playingCryId}
              playingCryVariant={audioActivity.playingCryVariant}
              loadingCryId={audioActivity.loadingCryId}
              loadingCryVariant={loadingCryVariant}
              isDark={isDark}
            />
          )}

          {mode === 'lore' && (
            <QuizStageLore
              question={question}
              revealed={revealed}
              isCorrect={isCorrect}
              loreSource={prefs.loreSource}
              onChangeLoreSource={handleChangeLoreSource}
              unlockedClues={unlockedClues}
              onUnlockNextClue={handleRequestHintOrClue}
              isDark={isDark}
            />
          )}

          {/* 统一作答、揭晓迷你图鉴档案卡与答错结算面板 */}
          <QuizAnswerPanel
            question={question}
            mode={mode}
            inputMode={prefs.inputMode}
            onChangeInputMode={handleChangeInputMode}
            allItems={items}
            revealed={revealed}
            isCorrect={isCorrect}
            selectedAnswerId={selectedAnswerId}
            submittedName={submittedName}
            locked={locked}
            usedHint={usedHint}
            roundPeakStreak={roundPeakStreak}
            roundBrokeRecord={roundBrokeRecord}
            isNewRecord={isNewRecordThisQuestion}
            roundRunIds={roundRunIds}
            onSubmitAnswer={handleSubmitAnswer}
            onGiveUp={handleGiveUp}
            onNextQuestion={() => drawNextQuestion()}
            onRestartRound={() => drawNextQuestion({ resetRound: true })}
            onPlayCry={() => {
              const variant = mode === 'cry' ? question.cryDifficulty : 'latest'
              void playCryForQuestion(question.answer, variant, question.uid, {
                notifyErrorToast: true,
              })
            }}
            onSaveSessionBeforeDetail={() => persistCurrentSession()}
            typingInputRef={typingInputRef}
          />
        </div>
      )}

      {/* 战绩墙弹窗 */}
      <QuizStatsDialog
        open={statsOpen}
        onOpenChange={setStatsOpen}
        stats={stats}
        initialMode={mode}
        onClearStats={() => {
          clearQuizStats()
          setCurrentStreak(0)
          setRoundPeakStreak(0)
          setRoundBrokeRecord(false)
          toast.success('已清空本地小游戏战绩')
        }}
      />
    </div>
  )
}

export default QuizPage
