import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import {
  AlertTriangle,
  ArchiveRestore,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Download,
  FileJson,
  Gamepad2,
  HardDriveDownload,
  Heart,
  Info,
  Layers,
  ShieldCheck,
  Sparkles,
  Trophy,
  Upload,
} from 'lucide-react'
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog'
import { toast } from '@/components/liquid-glass/glass-toast'
import { getGameVersionById } from '@/data/gameVersions'
import { useTheme } from '@/hooks/useTheme'
import { useTrainerProgress } from '@/hooks/useTrainerProgress'
import { copyTextSafely } from '@/lib/androidNative'
import { useBackHandler } from '@/lib/backHandler'
import {
  applyFullBackup,
  BACKUP_STORAGE_KEYS,
  exportFullBackupFile,
  parseAndValidateBackup,
  serializeFullBackup,
  summarizeBackupData,
  type BackupApplyMode,
  type ParseBackupResult,
} from '@/lib/backupManager'
import { useGameContext } from '@/lib/gameContext'
import { isAndroidApp } from '@/lib/platform'
import { loadQuizPreferences, useQuizStats } from '@/lib/quizStorage'
import { getSkinDefinition } from '@/lib/skins'
import { useCustomTeams } from '@/lib/teamStorage'
import type { QuizPreferences } from '@/types/quiz'

export interface BackupRestoreDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

const PILL_BTN_BASE =
  'inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition-colors outline-none active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-sky-500/70 focus-visible:ring-offset-1 focus-visible:ring-offset-white dark:focus-visible:ring-sky-400/80 dark:focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-45 [&_svg]:size-3.5 [&_svg]:shrink-0'

const PILL_BTN_SECONDARY = `${PILL_BTN_BASE} border border-neutral-300/90 bg-neutral-100/95 text-neutral-800 shadow-xs hover:bg-neutral-200/90 dark:border-white/15 dark:bg-white/10 dark:text-slate-100 dark:hover:bg-white/16`
const PILL_BTN_PRIMARY = `${PILL_BTN_BASE} bg-sky-600 text-white shadow-xs hover:bg-sky-700 dark:bg-sky-500 dark:hover:bg-sky-400`
const PILL_BTN_SUCCESS = `${PILL_BTN_BASE} bg-emerald-600 text-white shadow-xs hover:bg-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-400`
const PILL_BTN_DANGER = `${PILL_BTN_BASE} bg-rose-600 text-white shadow-xs hover:bg-rose-700 dark:bg-rose-500 dark:hover:bg-rose-400`

function formatDateTime(iso: string | null): string {
  if (!iso) return '未知时间'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function readLocalBossDefeatedIds(): string[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(BACKUP_STORAGE_KEYS.bossDefeated)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
  } catch {
    return []
  }
}

function formatQuizPrefsSummary(prefs: QuizPreferences): string {
  const inputLabel = prefs.inputMode === 'typing' ? '手打联想' : '四选一'
  const cryLabel = prefs.cryDifficulty === 'legacy' ? '经典怀旧' : '现代音效'
  const loreLabel =
    prefs.loreSource === 'trivia'
      ? '仅冷知识'
      : prefs.loreSource === 'flavor'
        ? '仅图鉴'
        : '混合题库'
  const genLabel =
    prefs.generations.length >= 9 || prefs.generations.length === 0
      ? '全世代'
      : `第 ${prefs.generations.join('/')} 代`
  return `${inputLabel} · ${cryLabel} · ${loreLabel} · ${genLabel}`
}

export function BackupRestoreDialog({ open, onOpenChange }: BackupRestoreDialogProps) {
  const { theme, isDark, skin, dialogOptics, detailAmbientMode } = useTheme()
  const progress = useTrainerProgress()
  const { state: teamsState } = useCustomTeams()
  const quizStats = useQuizStats()
  const { selectedVersionId, versionInfo } = useGameContext()

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [showPasteBox, setShowPasteBox] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [sourceFileName, setSourceFileName] = useState<string | null>(null)
  const [parsedResult, setParsedResult] = useState<ParseBackupResult | null>(null)
  const [importMode, setImportMode] = useState<BackupApplyMode>('merge')
  const [copiedBackup, setCopiedBackup] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false)
  const [localBossDefeatedIds, setLocalBossDefeatedIds] = useState<string[]>(() =>
    readLocalBossDefeatedIds(),
  )
  const [localQuizPrefs, setLocalQuizPrefs] = useState<QuizPreferences>(() => loadQuizPreferences())

  useEffect(() => {
    if (!open) return
    setLocalBossDefeatedIds(readLocalBossDefeatedIds())
    setLocalQuizPrefs(loadQuizPreferences())
  }, [open])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onStorage = (event: StorageEvent) => {
      if (event.key === BACKUP_STORAGE_KEYS.bossDefeated || event.key === null) {
        setLocalBossDefeatedIds(readLocalBossDefeatedIds())
      }
      if (event.key === BACKUP_STORAGE_KEYS.quizPrefs || event.key === null) {
        setLocalQuizPrefs(loadQuizPreferences())
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const localSummary = useMemo(
    () =>
      summarizeBackupData({
        progress: {
          favorites: progress.favorites,
          seen: progress.seen,
          caught: progress.caught,
          compareIds: progress.compareIds,
          compareForms: progress.compareForms,
          shinyCaught: progress.shinyCaught,
          formCaught: progress.formCaught,
        },
        teams: teamsState,
        quizStats,
        quizPrefs: localQuizPrefs,
        theme,
        skin: skin.id,
        detailAmbient: detailAmbientMode,
        selectedVersionId,
        bossDefeatedIds: localBossDefeatedIds,
      }),
    [
      progress,
      teamsState,
      quizStats,
      localQuizPrefs,
      theme,
      skin.id,
      detailAmbientMode,
      selectedVersionId,
      localBossDefeatedIds,
    ],
  )

  const parsedVersionInfo = useMemo(() => {
    if (!parsedResult || !parsedResult.ok) return null
    return getGameVersionById(parsedResult.preview.summary.selectedVersionId) ?? null
  }, [parsedResult])

  const parsedHasVersionField =
    parsedResult?.ok === true && parsedResult.backup.data.selectedVersionId !== undefined
  const parsedHasBossField =
    parsedResult?.ok === true && parsedResult.backup.data.bossDefeatedIds !== undefined
  const parsedHasAmbientField =
    parsedResult?.ok === true && parsedResult.backup.data.detailAmbient !== undefined
  const hasPendingRestoreDraft = Boolean(parsedResult) || Boolean(pasteText.trim())

  useEffect(() => {
    if (!open) {
      setShowPasteBox(false)
      setPasteText('')
      setSourceFileName(null)
      setParsedResult(null)
      setImportMode('merge')
      setCopiedBackup(false)
      setConfirmDiscardOpen(false)
    }
  }, [open])

  const handleDialogOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen && hasPendingRestoreDraft && !confirmDiscardOpen) {
        setConfirmDiscardOpen(true)
        return
      }
      setConfirmDiscardOpen(false)
      onOpenChange(nextOpen)
    },
    [hasPendingRestoreDraft, confirmDiscardOpen, onOpenChange],
  )

  const handleForceCloseDialog = useCallback(() => {
    setConfirmDiscardOpen(false)
    onOpenChange(false)
  }, [onOpenChange])

  // 硬件返回键：恢复确认态防误退（优先级高于 GlassDialog 的 10）
  useBackHandler(
    open && confirmDiscardOpen,
    () => {
      setConfirmDiscardOpen(false)
      return true
    },
    { priority: 25, id: 'backup-restore-discard-confirm' },
  )

  useBackHandler(
    open && hasPendingRestoreDraft && !confirmDiscardOpen,
    () => {
      setConfirmDiscardOpen(true)
      return true
    },
    { priority: 20, id: 'backup-restore-pending-guard' },
  )

  const handleExportDownload = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const result = await exportFullBackupFile()
      if (result.canceled) {
        toast.info('已取消保存备份文件')
        return
      }
      const shinyPart =
        result.snapshot.summary.shinyCaughtCount > 0
          ? ` · 异色 ${result.snapshot.summary.shinyCaughtCount} 只`
          : ''
      toast.success(
        `已导出全站备份 ${result.filename}（收服 ${result.snapshot.summary.caughtCount} 只${shinyPart} · 队伍 ${result.snapshot.summary.nonEmptyTeamCount} 支）`,
      )
    } catch (err) {
      toast.error(
        err instanceof Error && err.message
          ? `备份导出失败：${err.message}`
          : '备份导出失败，请重试或尝试复制 JSON 文本。',
      )
    } finally {
      setExporting(false)
    }
  }

  const handleCopyJson = async () => {
    const json = serializeFullBackup()
    const copied = await copyTextSafely(json, '宝可梦图鉴全站备份 JSON')
    if (copied) {
      setCopiedBackup(true)
      toast.success('已复制全站备份 JSON 到剪贴板')
      window.setTimeout(() => setCopiedBackup(false), 1600)
    } else {
      toast.error('剪贴板写入失败，请使用「一键导出备份 JSON」保存文件。')
    }
  }

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    try {
      const text = await file.text()
      const res = parseAndValidateBackup(text)
      setSourceFileName(file.name)
      setPasteText('')
      setShowPasteBox(false)
      setConfirmDiscardOpen(false)
      setParsedResult(res)
      if (!res.ok) {
        toast.error(res.error)
      }
    } catch {
      const errRes: ParseBackupResult = {
        ok: false,
        error: '无法读取所选文件，请确认文件权限正常。',
      }
      setSourceFileName(file.name)
      setConfirmDiscardOpen(false)
      setParsedResult(errRes)
      toast.error(errRes.error)
    }
  }

  const handleParsePaste = () => {
    const res = parseAndValidateBackup(pasteText)
    setSourceFileName(null)
    setConfirmDiscardOpen(false)
    setParsedResult(res)
    if (!res.ok) {
      toast.error(res.error)
    }
  }

  const handleResetDraft = () => {
    setSourceFileName(null)
    setPasteText('')
    setParsedResult(null)
    setConfirmDiscardOpen(false)
  }

  const handleConfirmImport = () => {
    if (!parsedResult || !parsedResult.ok) return
    const outcome = applyFullBackup(parsedResult, importMode)
    if (!outcome.ok) {
      toast.error(outcome.error)
      return
    }
    setLocalBossDefeatedIds(readLocalBossDefeatedIds())
    setLocalQuizPrefs(loadQuizPreferences())
    const modeLabel = importMode === 'merge' ? '智能合并' : '完整覆盖'
    const shinyPart =
      outcome.summary.shinyCaughtCount > 0 ? ` · 异色 ${outcome.summary.shinyCaughtCount} 只` : ''
    toast.success(
      `${modeLabel}成功：当前共收服 ${outcome.summary.caughtCount} 只${shinyPart} · 收藏 ${outcome.summary.favoritesCount} 只 · 队伍 ${outcome.summary.teamCount} 支`,
    )
    handleResetDraft()
    setShowPasteBox(false)
  }

  return (
    <GlassDialog open={open} onOpenChange={handleDialogOpenChange}>
      <GlassDialogContent
        tint={isDark ? 0.86 : 0.94}
        optics={dialogOptics}
        className={`w-[min(32rem,calc(100%-2rem))] ${isDark ? 'text-white' : 'text-neutral-900'}`}
      >
        <GlassDialogTitle className="flex items-center gap-2 text-neutral-900 dark:text-white">
          <ArchiveRestore className="size-5 text-sky-600 dark:text-sky-400" />
          全站存档备份与恢复
        </GlassDialogTitle>
        <GlassDialogDescription className="text-neutral-600 dark:text-slate-300">
          一键导出图鉴与异色进度、游玩版本、冠军配队、Boss 攻略、猜谜战绩与偏好、皮肤与氛围设置，换设备或清缓存后无损还原。
        </GlassDialogDescription>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          aria-hidden="true"
          tabIndex={-1}
          onChange={(e) => void handleFileChange(e)}
        />

        {confirmDiscardOpen && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/75 bg-amber-50/95 px-3 py-2 text-xs text-amber-950 dark:border-amber-500/45 dark:bg-amber-950/55 dark:text-amber-100"
          >
            <div className="flex items-center gap-1.5">
              <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-300" />
              <span>当前有待确认恢复的备份草稿，确定放弃并关闭吗？</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className={PILL_BTN_SECONDARY}
                onClick={() => setConfirmDiscardOpen(false)}
              >
                继续恢复
              </button>
              <button
                type="button"
                className={PILL_BTN_DANGER}
                onClick={handleForceCloseDialog}
              >
                放弃并关闭
              </button>
            </div>
          </div>
        )}

        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto py-1">
          {/* 区块 1：当前本地存档汇总 + 导出 */}
          <section className="flex flex-col gap-3 rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] p-3.5 text-sm text-[var(--dex-dialog-text)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <HardDriveDownload className="size-4 text-sky-600 dark:text-sky-400" />
                当前本地存档
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-100/90 px-2 py-0.5 text-[11px] font-medium text-sky-800 dark:bg-sky-500/20 dark:text-sky-200">
                  <Gamepad2 className="size-3" />
                  {versionInfo ? `《${versionInfo.shortName}》` : '游玩版本：不限'}
                </span>
                <span className="rounded-full border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-subtle-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--dex-dialog-text-muted)]">
                  {skin.name} · 氛围{detailAmbientMode === 'off' ? '关闭' : '柔和'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-subtle-bg)] px-2.5 py-2">
                <div className="flex items-center gap-1 text-[11px] text-[var(--dex-dialog-text-muted)]">
                  <Sparkles className="size-3 text-emerald-500" />
                  已收服
                </div>
                <div className="lg-num mt-0.5 text-base font-bold">{localSummary.caughtCount}</div>
                <div className="text-[10px] text-[var(--dex-dialog-text-muted)]">
                  异色 {localSummary.shinyCaughtCount} · 遇见 {localSummary.seenCount}
                </div>
              </div>

              <div className="rounded-xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-subtle-bg)] px-2.5 py-2">
                <div className="flex items-center gap-1 text-[11px] text-[var(--dex-dialog-text-muted)]">
                  <Heart className="size-3 text-rose-500" />
                  收藏 / 攻略
                </div>
                <div className="lg-num mt-0.5 text-base font-bold">
                  {localSummary.favoritesCount}
                </div>
                <div className="text-[10px] text-[var(--dex-dialog-text-muted)]">
                  Boss {localSummary.bossDefeatedCount} 场 · 对比 {localSummary.compareCount}/2
                </div>
              </div>

              <div className="rounded-xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-subtle-bg)] px-2.5 py-2">
                <div className="flex items-center gap-1 text-[11px] text-[var(--dex-dialog-text-muted)]">
                  <Layers className="size-3 text-sky-500" />
                  已存队伍
                </div>
                <div className="lg-num mt-0.5 text-base font-bold">
                  {localSummary.teamCount}
                </div>
                <div className="text-[10px] text-[var(--dex-dialog-text-muted)]">
                  共 {localSummary.teamMemberCount} 只成员
                </div>
              </div>

              <div className="rounded-xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-subtle-bg)] px-2.5 py-2">
                <div className="flex items-center gap-1 text-[11px] text-[var(--dex-dialog-text-muted)]">
                  <Trophy className="size-3 text-amber-500" />
                  猜谜战绩
                </div>
                <div className="lg-num mt-0.5 text-base font-bold">
                  {localSummary.quizBestStreak} 连胜
                </div>
                <div className="text-[10px] text-[var(--dex-dialog-text-muted)]">
                  {localSummary.quizScopeCount} 项记录 · 答对 {localSummary.quizTotalCorrect}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                disabled={exporting}
                className={PILL_BTN_PRIMARY}
                onClick={() => void handleExportDownload()}
              >
                <Download />
                {exporting
                  ? '正在导出…'
                  : isAndroidApp()
                    ? '保存备份文件（系统位置）'
                    : '一键导出备份 JSON'}
              </button>
              <button
                type="button"
                className={PILL_BTN_SECONDARY}
                onClick={() => void handleCopyJson()}
              >
                {copiedBackup ? <Check /> : <Copy />}
                {copiedBackup ? '已复制 JSON' : '复制备份文本'}
              </button>
            </div>
          </section>

          {/* 区块 2：导入与恢复 */}
          <section className="flex flex-col gap-3 rounded-2xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-card-bg)] p-3.5 text-sm text-[var(--dex-dialog-text)]">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Upload className="size-4 text-emerald-600 dark:text-emerald-400" />
                恢复备份存档
              </span>
              {parsedResult && (
                <button
                  type="button"
                  onClick={handleResetDraft}
                  className="cursor-pointer text-xs font-medium text-neutral-500 underline-offset-2 hover:text-neutral-800 hover:underline dark:text-slate-400 dark:hover:text-white"
                >
                  重新选择
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={PILL_BTN_SECONDARY}
                onClick={() => fileInputRef.current?.click()}
              >
                <FileJson />
                选择备份文件导入
              </button>
              <button
                type="button"
                className={PILL_BTN_SECONDARY}
                onClick={() => setShowPasteBox((v) => !v)}
              >
                <ClipboardPaste />
                {showPasteBox ? '收起 JSON 粘贴框' : '粘贴 JSON 文本'}
              </button>
            </div>

            {showPasteBox && (
              <div className="flex flex-col gap-2">
                <textarea
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  rows={5}
                  placeholder='粘贴此前导出的 {"format": "pokedex-full-backup", ...} 完整 JSON 内容…'
                  className="w-full rounded-xl border border-neutral-300/90 bg-white/95 p-2.5 font-mono text-xs leading-relaxed text-neutral-900 outline-none placeholder:font-sans placeholder:text-neutral-400 focus:border-sky-500 dark:border-white/15 dark:bg-slate-900/70 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    className={PILL_BTN_SECONDARY}
                    disabled={!pasteText.trim()}
                    onClick={handleParsePaste}
                  >
                    校验并预览备份
                  </button>
                </div>
              </div>
            )}

            {/* 校验失败提示 */}
            {parsedResult && !parsedResult.ok && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-300/90 bg-rose-50/90 p-3 text-xs text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/12 dark:text-rose-200"
              >
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <div className="flex flex-col gap-0.5">
                  <span className="font-semibold">
                    {sourceFileName ? `文件「${sourceFileName}」校验未通过` : '备份内容校验未通过'}
                  </span>
                  <span>{parsedResult.error}</span>
                </div>
              </div>
            )}

            {/* 校验成功：导入预览卡片 + 合并/覆盖策略 + 确认 */}
            {parsedResult && parsedResult.ok && (
              <div className="flex flex-col gap-3 rounded-xl border border-emerald-300/80 bg-emerald-50/65 p-3 dark:border-emerald-500/35 dark:bg-emerald-500/10">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                    <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
                    {sourceFileName ? `已校验：${sourceFileName}` : '备份校验通过'}
                  </span>
                  <span className="text-[11px] text-neutral-600 dark:text-slate-300">
                    v{parsedResult.preview.version} · 导出于{' '}
                    {formatDateTime(parsedResult.preview.exportedAt)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5 text-xs">
                  <div className="rounded-lg bg-white/80 px-2.5 py-1.5 dark:bg-black/25">
                    <span className="text-neutral-500 dark:text-slate-400">收服 / 遇见：</span>
                    <span className="lg-num font-semibold">
                      {parsedResult.preview.summary.caughtCount} /{' '}
                      {parsedResult.preview.summary.seenCount} 只
                    </span>
                  </div>
                  <div className="rounded-lg bg-white/80 px-2.5 py-1.5 dark:bg-black/25">
                    <span className="text-neutral-500 dark:text-slate-400">异色收服：</span>
                    <span className="lg-num font-semibold">
                      {parsedResult.backup.data.progress.shinyCaught !== undefined
                        ? `${parsedResult.preview.summary.shinyCaughtCount} 只${
                            parsedResult.preview.summary.formCaughtCount > 0
                              ? ` · 形态 ${parsedResult.preview.summary.formCaughtCount}`
                              : ''
                          }`
                        : '旧备份（保留本地）'}
                    </span>
                  </div>
                  <div className="rounded-lg bg-white/80 px-2.5 py-1.5 dark:bg-black/25">
                    <span className="text-neutral-500 dark:text-slate-400">收藏宝可梦：</span>
                    <span className="lg-num font-semibold">
                      {parsedResult.preview.summary.favoritesCount} 只
                    </span>
                  </div>
                  <div className="rounded-lg bg-white/80 px-2.5 py-1.5 dark:bg-black/25">
                    <span className="text-neutral-500 dark:text-slate-400">游玩版本：</span>
                    <span className="font-semibold">
                      {parsedVersionInfo
                        ? `《${parsedVersionInfo.shortName}》`
                        : parsedHasVersionField
                          ? '全世代（不限）'
                          : '旧备份（保留本地）'}
                    </span>
                  </div>
                  <div className="rounded-lg bg-white/80 px-2.5 py-1.5 dark:bg-black/25">
                    <span className="text-neutral-500 dark:text-slate-400">冠军配队：</span>
                    <span className="lg-num font-semibold">
                      {parsedResult.preview.summary.teamCount} 支（
                      {parsedResult.preview.summary.teamMemberCount} 成员）
                    </span>
                  </div>
                  <div className="rounded-lg bg-white/80 px-2.5 py-1.5 dark:bg-black/25">
                    <span className="text-neutral-500 dark:text-slate-400">猜谜记录：</span>
                    <span className="lg-num font-semibold">
                      {parsedResult.preview.summary.quizScopeCount} 项（最高{' '}
                      {parsedResult.preview.summary.quizBestStreak} 连胜）
                    </span>
                  </div>
                  <div className="rounded-lg bg-white/80 px-2.5 py-1.5 dark:bg-black/25">
                    <span className="text-neutral-500 dark:text-slate-400">Boss 攻略：</span>
                    <span className="lg-num font-semibold">
                      {parsedHasBossField
                        ? `已击败 ${parsedResult.preview.summary.bossDefeatedCount} 场`
                        : importMode === 'merge'
                          ? '未含此项（保留本地）'
                          : '未含此项（覆盖置空）'}
                    </span>
                  </div>
                  <div className="rounded-lg bg-white/80 px-2.5 py-1.5 dark:bg-black/25">
                    <span className="text-neutral-500 dark:text-slate-400">详情页氛围：</span>
                    <span className="font-semibold">
                      {parsedHasAmbientField
                        ? parsedResult.backup.data.detailAmbient === 'off'
                          ? '已关闭'
                          : '柔和开启'
                        : importMode === 'merge'
                          ? '旧备份（保留本地）'
                          : '旧备份（默认柔和）'}
                    </span>
                  </div>
                  <div className="rounded-lg bg-white/80 px-2.5 py-1.5 dark:bg-black/25 sm:col-span-2">
                    <span className="text-neutral-500 dark:text-slate-400">外观皮肤：</span>
                    <span className="font-semibold">
                      {parsedResult.preview.summary.skin
                        ? `${getSkinDefinition(parsedResult.preview.summary.skin).name} · ${
                            parsedResult.preview.summary.theme === 'dark' ? '深色' : '浅色'
                          }`
                        : parsedResult.preview.summary.theme === 'dark'
                          ? '深色经典（旧备份）'
                          : '浅色经典（旧备份）'}
                    </span>
                  </div>
                  <div className="rounded-lg bg-white/80 px-2.5 py-1.5 dark:bg-black/25 sm:col-span-2">
                    <span className="text-neutral-500 dark:text-slate-400">猜谜偏好：</span>
                    <span className="font-semibold">
                      {formatQuizPrefsSummary(parsedResult.backup.data.quizPrefs)}
                    </span>
                  </div>
                </div>

                {parsedResult.preview.warnings.length > 0 && (
                  <div className="rounded-lg border border-amber-300/80 bg-amber-50/90 px-2.5 py-2 text-[11px] leading-relaxed text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/12 dark:text-amber-200">
                    {parsedResult.preview.warnings.map((w, idx) => (
                      <div key={idx}>• {w}</div>
                    ))}
                  </div>
                )}

                {/* 导入模式单选 */}
                <div
                  className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                  role="radiogroup"
                  aria-label="选择导入方式"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={importMode === 'merge'}
                    onClick={() => setImportMode('merge')}
                    className={`flex cursor-pointer flex-col gap-0.5 rounded-xl border p-2.5 text-left transition-colors ${
                      importMode === 'merge'
                        ? 'border-sky-500 bg-sky-50/90 text-neutral-900 ring-1 ring-sky-500/40 dark:border-sky-400 dark:bg-sky-500/15 dark:text-white'
                        : 'border-neutral-200/90 bg-white/75 text-neutral-700 hover:border-neutral-300 dark:border-white/12 dark:bg-white/[0.04] dark:text-slate-200'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                      <ShieldCheck className="size-3.5 text-sky-600 dark:text-sky-400" />
                      智能合并（推荐）
                    </span>
                    <span className="text-[11px] leading-snug text-neutral-600 dark:text-slate-300">
                      保留现有数据，收藏/收服/Boss 攻略取并集，队伍按 ID 去重合并，猜谜取最高分。
                    </span>
                  </button>

                  <button
                    type="button"
                    role="radio"
                    aria-checked={importMode === 'replace'}
                    onClick={() => setImportMode('replace')}
                    className={`flex cursor-pointer flex-col gap-0.5 rounded-xl border p-2.5 text-left transition-colors ${
                      importMode === 'replace'
                        ? 'border-rose-500 bg-rose-50/90 text-neutral-900 ring-1 ring-rose-500/40 dark:border-rose-400 dark:bg-rose-500/15 dark:text-white'
                        : 'border-neutral-200/90 bg-white/75 text-neutral-700 hover:border-neutral-300 dark:border-white/12 dark:bg-white/[0.04] dark:text-slate-200'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                      <AlertTriangle className="size-3.5 text-rose-600 dark:text-rose-400" />
                      完整覆盖
                    </span>
                    <span className="text-[11px] leading-snug text-neutral-600 dark:text-slate-300">
                      完全还原为备份文件内容，当前未备份的本地进度、队伍与战绩将被替换。
                    </span>
                  </button>
                </div>

                <div className="flex items-center justify-end gap-2 pt-0.5">
                  <button
                    type="button"
                    className={importMode === 'replace' ? PILL_BTN_DANGER : PILL_BTN_SUCCESS}
                    onClick={handleConfirmImport}
                  >
                    <Check />
                    {importMode === 'merge' ? '确认智能合并导入' : '确认完整覆盖恢复'}
                  </button>
                </div>
              </div>
            )}

            {/* 兼容规则与未覆盖项如实说明 */}
            <div className="flex items-start gap-2 rounded-xl border border-[var(--dex-dialog-border)] bg-[var(--dex-dialog-subtle-bg)] px-3 py-2 text-[11px] leading-relaxed text-[var(--dex-dialog-text-muted)]">
              <Info className="mt-0.5 size-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
              <div className="flex flex-col gap-1">
                <span>
                  <strong className="font-semibold text-[var(--dex-dialog-text)]">
                    v1.2 旧备份兼容：
                  </strong>
                  旧版备份若缺少异色收服、形态收集或游玩版本字段，恢复时（含覆盖模式）均自动保留当前设备已有数据，不会误清空。
                </span>
                <span>
                  <strong className="font-semibold text-[var(--dex-dialog-text)]">
                    未纳入备份的本地项：
                  </strong>
                  离线图包与在线媒体缓存、道具页视图偏好、安卓端高清液态玻璃开关（仅跟随当前设备）不会随 JSON 备份迁移。
                </span>
              </div>
            </div>
          </section>
        </div>

        <GlassDialogFooter>
          <GlassDialogClose>关闭</GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}
