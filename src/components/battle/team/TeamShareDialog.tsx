import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Loader2,
  Sparkles,
  Terminal,
  Upload,
  X,
} from 'lucide-react'
import { GlassButton } from '@/components/liquid-glass'
import { toast } from '@/components/liquid-glass/glass-toast'
import { copyTextSafely } from '@/lib/androidNative'
import { useBackHandler } from '@/lib/backHandler'
import {
  loadAbilitiesList,
  loadMovesList,
  loadPokedexIndex,
} from '@/lib/dataLoader'
import {
  exportTeamToShowdown,
  looksLikeShowdownText,
  parseShowdownTeam,
  type ShowdownCodeLookups,
} from '@/lib/showdownCodec'
import {
  decodeTeamImport,
  encodeTeamShareCode,
  formatTeamAsChineseText,
} from '@/lib/teamStorage'
import type { BattleRosterEntry } from '@/types/battle'
import type { AbilityEntry, MoveEntryDict, PokemonIndexItem } from '@/types/pokemon'
import type { SavedTeam, TeamMemberSlot } from '@/types/team'

export interface TeamShareDialogProps {
  open: boolean
  team: SavedTeam
  rosterMap: ReadonlyMap<string, BattleRosterEntry>
  movesMap?: ReadonlyMap<string, MoveEntryDict> | null
  onClose: () => void
  onImportTeam: (name: string, members: Array<TeamMemberSlot | null>) => void
}

type ExportFormatTab = 'chinese' | 'showdown'
type ImportFormatTab = 'code' | 'showdown'

export function TeamShareDialog({
  open,
  team,
  rosterMap,
  movesMap,
  onClose,
  onImportTeam,
}: TeamShareDialogProps) {
  const [mode, setMode] = useState<'export' | 'import'>('export')
  const [exportTab, setExportTab] = useState<ExportFormatTab>('chinese')
  const [importTab, setImportTab] = useState<ImportFormatTab>('code')
  const [importText, setImportText] = useState('')
  const [showdownImportText, setShowdownImportText] = useState('')
  const [showdownTeamName, setShowdownTeamName] = useState('')
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false)
  const [copiedKey, setCopiedKey] = useState<'text' | 'code' | 'json' | 'showdown' | null>(null)

  // Showdown 英文翻译字典按需加载并复用 dataLoader 内存缓存
  const [speciesList, setSpeciesList] = useState<PokemonIndexItem[] | null>(null)
  const [abilitiesList, setAbilitiesList] = useState<AbilityEntry[] | null>(null)
  const [fallbackMoves, setFallbackMoves] = useState<MoveEntryDict[] | null>(null)
  const [loadingDicts, setLoadingDicts] = useState(false)

  const hasUnsavedDraft =
    mode === 'import' &&
    Boolean(importText.trim() || showdownImportText.trim() || showdownTeamName.trim())

  const handleForceClose = useCallback(() => {
    setConfirmDiscardOpen(false)
    setImportText('')
    setShowdownImportText('')
    setShowdownTeamName('')
    onClose()
  }, [onClose])

  const handleRequestClose = useCallback(() => {
    if (hasUnsavedDraft && !confirmDiscardOpen) {
      setConfirmDiscardOpen(true)
      return
    }
    setConfirmDiscardOpen(false)
    onClose()
  }, [hasUnsavedDraft, confirmDiscardOpen, onClose])

  useEffect(() => {
    if (!open) {
      setConfirmDiscardOpen(false)
    }
  }, [open])

  useBackHandler(
    open && confirmDiscardOpen,
    () => {
      setConfirmDiscardOpen(false)
      return true
    },
    { priority: 20, id: 'team-share-discard-confirm' },
  )

  useBackHandler(
    open && !confirmDiscardOpen,
    () => {
      handleRequestClose()
      return true
    },
    { priority: 10, id: 'team-share-dialog' },
  )

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDiscardOpen) {
          setConfirmDiscardOpen(false)
        } else {
          handleRequestClose()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, confirmDiscardOpen, handleRequestClose])

  useEffect(() => {
    if (!open) return
    const needSpecies = !speciesList
    const needAbilities = !abilitiesList
    const needMoves = !movesMap && !fallbackMoves
    if (!needSpecies && !needAbilities && !needMoves) return

    let active = true
    setLoadingDicts(true)
    Promise.all([
      needSpecies ? loadPokedexIndex().catch(() => null) : Promise.resolve(speciesList),
      needAbilities ? loadAbilitiesList().catch(() => null) : Promise.resolve(abilitiesList),
      needMoves ? loadMovesList().catch(() => null) : Promise.resolve(fallbackMoves),
    ])
      .then(([sp, ab, mv]) => {
        if (!active) return
        if (sp) setSpeciesList(sp)
        if (ab) setAbilitiesList(ab)
        if (mv) setFallbackMoves(mv)
      })
      .finally(() => {
        if (active) setLoadingDicts(false)
      })

    return () => {
      active = false
    }
  }, [open, speciesList, abilitiesList, movesMap, fallbackMoves])

  const showdownLookups = useMemo<ShowdownCodeLookups>(
    () => ({
      rosterMap,
      speciesList,
      moves: movesMap ?? fallbackMoves,
      abilities: abilitiesList,
    }),
    [rosterMap, speciesList, movesMap, fallbackMoves, abilitiesList],
  )

  const shareText = useMemo(
    () => (open ? formatTeamAsChineseText(team, rosterMap) : ''),
    [open, team, rosterMap],
  )
  const shareCode = useMemo(() => (open ? encodeTeamShareCode(team) : ''), [open, team])
  const jsonText = useMemo(
    () => (open ? JSON.stringify({ name: team.name, members: team.members }, null, 2) : ''),
    [open, team],
  )
  const showdownExportText = useMemo(
    () => (open ? exportTeamToShowdown(team.members, showdownLookups) : ''),
    [open, team.members, showdownLookups],
  )
  const showdownParsePreview = useMemo(() => {
    if (!open || mode !== 'import' || importTab !== 'showdown' || !showdownImportText.trim()) {
      return null
    }
    return parseShowdownTeam(showdownImportText, showdownLookups)
  }, [open, mode, importTab, showdownImportText, showdownLookups])

  if (!open) return null

  const copyText = async (
    value: string,
    key: 'text' | 'code' | 'json' | 'showdown',
    label: string,
  ) => {
    if (!value.trim()) {
      toast.error('当前队伍暂无可导出的宝可梦成员')
      return
    }
    const copied = await copyTextSafely(value, label)
    if (copied) {
      setCopiedKey(key)
      toast.success(`已复制${label}`)
      window.setTimeout(() => setCopiedKey(null), 1600)
    } else {
      toast.error('剪贴板写入失败，请手动选中复制')
    }
  }

  const handleImportSubmit = () => {
    const res = decodeTeamImport(importText, rosterMap)
    if (!res.ok) {
      // 智能检测是否误把 Showdown 文本贴进了短码框
      if (looksLikeShowdownText(importText)) {
        setShowdownImportText(importText)
        setImportTab('showdown')
        toast.info('检测到 Showdown 格式文本，已切换至 Showdown 预览导入')
        return
      }
      toast.error(res.error)
      return
    }
    onImportTeam(res.name, res.members)
    setImportText('')
    onClose()
  }

  const handleShowdownImportSubmit = () => {
    const res = showdownParsePreview ?? parseShowdownTeam(showdownImportText, showdownLookups)
    if (!res.ok) {
      toast.error(res.error ?? '未能识别有效 Showdown 队伍文本')
      return
    }
    const finalName = showdownTeamName.trim().slice(0, 28) || 'Showdown 导入队伍'
    onImportTeam(finalName, res.members)
    if (res.warnings.length > 0) {
      toast.info(`已载入 ${res.parsedCount} 只宝可梦（含 ${res.warnings.length} 条兼容提示）`)
    }
    setShowdownImportText('')
    setShowdownTeamName('')
    onClose()
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="分享与备份队伍"
    >
      <div
        className="fixed inset-0 bg-slate-950/45 backdrop-blur-[2px]"
        onClick={handleRequestClose}
      />

      <div className="relative z-10 flex max-h-[90dvh] w-full max-w-xl flex-col gap-4 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-screen-bg)]/96 p-5 shadow-2xl backdrop-blur-xl">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[var(--dex-text)]">分享与备份队伍</h2>
            <p className="text-xs text-[var(--dex-text-muted)]">
              支持中文战报、PKT1 短码、JSON 与 Pokémon Showdown 文本双向导入导出
            </p>
          </div>
          <button
            type="button"
            onClick={handleRequestClose}
            aria-label="关闭分享弹窗"
            className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
          >
            <X className="size-4" />
          </button>
        </div>

        {confirmDiscardOpen && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-400/70 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-400/45 dark:bg-amber-950/35 dark:text-amber-100"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-300" />
              <span>当前有未导入的队伍文本草稿，确认放弃并关闭吗？</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setConfirmDiscardOpen(false)}
                className="cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-3 py-1 font-semibold text-[var(--dex-text)]"
              >
                继续编辑
              </button>
              <button
                type="button"
                onClick={handleForceClose}
                className="cursor-pointer rounded-full bg-rose-600 px-3 py-1 font-semibold text-white hover:bg-rose-700"
              >
                放弃并关闭
              </button>
            </div>
          </div>
        )}

        {/* 顶层模式切换：导出 vs 导入 */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex w-fit rounded-full bg-black/[0.05] p-1 dark:bg-white/[0.08]">
            <button
              type="button"
              onClick={() => setMode('export')}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                mode === 'export'
                  ? 'bg-white text-neutral-900 shadow-xs dark:bg-neutral-700 dark:text-white'
                  : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
              }`}
            >
              <Download className="size-3.5" />
              导出分享
            </button>
            <button
              type="button"
              onClick={() => setMode('import')}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                mode === 'import'
                  ? 'bg-white text-neutral-900 shadow-xs dark:bg-neutral-700 dark:text-white'
                  : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
              }`}
            >
              <Upload className="size-3.5" />
              导入恢复
            </button>
          </div>

          {/* 二级格式切换 */}
          {mode === 'export' ? (
            <div className="inline-flex rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setExportTab('chinese')}
                className={`cursor-pointer rounded-full px-2.5 py-1 font-semibold transition-colors ${
                  exportTab === 'chinese'
                    ? 'bg-white text-neutral-900 shadow-xs dark:bg-neutral-700 dark:text-white'
                    : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                中文战报 / 短码
              </button>
              <button
                type="button"
                onClick={() => setExportTab('showdown')}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 font-semibold transition-colors ${
                  exportTab === 'showdown'
                    ? 'bg-white text-neutral-900 shadow-xs dark:bg-neutral-700 dark:text-white'
                    : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                <Terminal className="size-3" />
                Showdown 格式
              </button>
            </div>
          ) : (
            <div className="inline-flex rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setImportTab('code')}
                className={`cursor-pointer rounded-full px-2.5 py-1 font-semibold transition-colors ${
                  importTab === 'code'
                    ? 'bg-white text-neutral-900 shadow-xs dark:bg-neutral-700 dark:text-white'
                    : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                短码 / JSON
              </button>
              <button
                type="button"
                onClick={() => setImportTab('showdown')}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 font-semibold transition-colors ${
                  importTab === 'showdown'
                    ? 'bg-white text-neutral-900 shadow-xs dark:bg-neutral-700 dark:text-white'
                    : 'text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                }`}
              >
                <Terminal className="size-3" />
                Showdown 文本
              </button>
            </div>
          )}
        </div>

        {/* 主内容区 */}
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
          {mode === 'export' ? (
            exportTab === 'chinese' ? (
              <div className="flex flex-col gap-3">
                <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-3">
                  <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all font-sans text-xs leading-relaxed text-[var(--dex-text)]">
                    {shareText}
                  </pre>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <GlassButton
                    size="sm"
                    icon={copiedKey === 'text' ? <Check /> : <Copy />}
                    onClick={() => void copyText(shareText, 'text', '中文分享文本')}
                  >
                    复制中文分享文本
                  </GlassButton>
                  <GlassButton
                    size="sm"
                    icon={copiedKey === 'code' ? <Check /> : <Copy />}
                    onClick={() => void copyText(shareCode, 'code', '紧凑分享短码')}
                  >
                    仅复制短码
                  </GlassButton>
                  <GlassButton
                    size="sm"
                    icon={copiedKey === 'json' ? <Check /> : <Copy />}
                    onClick={() => void copyText(jsonText, 'json', 'JSON 备份')}
                  >
                    复制 JSON
                  </GlassButton>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-3">
                  {loadingDicts && !speciesList ? (
                    <div className="flex items-center gap-2 py-8 text-xs text-[var(--dex-text-muted)]">
                      <Loader2 className="size-4 animate-spin" />
                      正在加载招式与特性英文对照词典…
                    </div>
                  ) : showdownExportText ? (
                    <pre className="max-h-60 overflow-auto whitespace-pre-wrap font-mono text-xs leading-relaxed text-[var(--dex-text)]">
                      {showdownExportText}
                    </pre>
                  ) : (
                    <p className="py-6 text-center text-xs text-[var(--dex-text-muted)]">
                      当前阵容为空，先往队伍中添加宝可梦后再导出 Showdown 文本。
                    </p>
                  )}
                </div>
                <p className="text-[11px] leading-relaxed text-[var(--dex-text-muted)]">
                  标准 Pokémon Showdown Paste 格式（自动映射 Mega、地区形态、武道熊师连击流、厄诡椪面具、道具、特性与招式英文名），可直接粘贴到 Showdown Teambuilder 或 Pokepaste。
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <GlassButton
                    size="sm"
                    disabled={!showdownExportText}
                    icon={copiedKey === 'showdown' ? <Check /> : <Copy />}
                    onClick={() => void copyText(showdownExportText, 'showdown', 'Showdown 文本')}
                  >
                    {copiedKey === 'showdown' ? '已复制 Showdown 文本' : '一键复制 Showdown 文本'}
                  </GlassButton>
                </div>
              </div>
            )
          ) : importTab === 'code' ? (
            <div className="flex flex-col gap-3">
              <textarea
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                rows={6}
                placeholder="在此粘贴整段中文分享文本、PKT1: 开头的短码，或 JSON 备份内容…"
                className="w-full rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-3 text-xs leading-relaxed text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)] focus:border-sky-400/70"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleRequestClose}
                  className="cursor-pointer rounded-full border border-[var(--dex-border)] px-4 py-1.5 text-xs font-semibold text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
                >
                  取消
                </button>
                <GlassButton size="sm" icon={<Upload />} onClick={handleImportSubmit}>
                  导入为新队伍
                </GlassButton>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="showdown-team-name"
                  className="shrink-0 text-xs font-medium text-[var(--dex-text-muted)]"
                >
                  队伍名称
                </label>
                <input
                  id="showdown-team-name"
                  type="text"
                  maxLength={28}
                  value={showdownTeamName}
                  onChange={(e) => setShowdownTeamName(e.target.value)}
                  placeholder="Showdown 导入队伍（选填）"
                  className="w-full rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-3 py-1.5 text-xs text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)] focus:border-sky-400/70"
                />
              </div>

              <textarea
                value={showdownImportText}
                onChange={(e) => setShowdownImportText(e.target.value)}
                rows={6}
                placeholder={`在此粘贴英文或中文 Showdown 文本（支持 1–6 只、昵称、形态后缀、EVs/性格自动容错），例如：\nGarchomp @ Choice Scarf\nAbility: Rough Skin\nTera Type: Steel\n- Earthquake\n- Dragon Claw`}
                className="w-full rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-3 font-mono text-xs leading-relaxed text-[var(--dex-text)] outline-none placeholder:font-sans placeholder:text-[var(--dex-text-muted)] focus:border-sky-400/70"
              />

              {loadingDicts && !speciesList && (
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--dex-text-muted)]">
                  <Loader2 className="size-3.5 animate-spin" />
                  正在同步英文招式与特性词典以提升解析准确度…
                </div>
              )}

              {/* 实时解析预览 */}
              {showdownParsePreview && (
                showdownParsePreview.ok ? (
                  <div className="flex flex-col gap-2 rounded-2xl border border-emerald-400/45 bg-emerald-500/[0.07] p-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="size-3.5" />
                        已识别 {showdownParsePreview.parsedCount} 只宝可梦
                      </span>
                      <span className="text-[11px] text-[var(--dex-text-muted)]">
                        确认后将创建为新队伍
                      </span>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      {showdownParsePreview.meta.map((item) => {
                        const slot = showdownParsePreview.members[item.slotIndex]
                        if (!slot) return null
                        return (
                          <div
                            key={`${item.slotIndex}-${item.entryKey}`}
                            className="flex flex-col gap-0.5 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 px-2.5 py-2 text-xs"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-[var(--dex-text)]">
                                {item.slotIndex + 1}. {item.speciesDisplay}
                              </span>
                              {item.nickname && (
                                <span className="text-[11px] text-[var(--dex-text-muted)]">
                                  ({item.nickname})
                                </span>
                              )}
                              {slot.item && (
                                <span className="rounded-full bg-sky-500/12 px-2 py-0.5 text-[10px] font-medium text-sky-700 dark:text-sky-300">
                                  @ {slot.item}
                                </span>
                              )}
                              {slot.ability && (
                                <span className="rounded-full bg-violet-500/12 px-2 py-0.5 text-[10px] font-medium text-violet-700 dark:text-violet-300">
                                  特性：{slot.ability}
                                </span>
                              )}
                              {item.teraType && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300">
                                  <Sparkles className="size-2.5" />
                                  太晶{item.teraType}
                                </span>
                              )}
                              {item.nature && (
                                <span className="rounded-full bg-black/[0.06] px-2 py-0.5 text-[10px] text-[var(--dex-text-muted)] dark:bg-white/[0.08]">
                                  {item.nature}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[var(--dex-text-muted)]">
                              {slot.moves.length > 0
                                ? `招式：${slot.moves.join(' / ')}`
                                : '招式：暂无（入队后可手动补配）'}
                            </div>
                          </div>
                        )
                      })}
                    </div>

                    {showdownParsePreview.warnings.length > 0 && (
                      <div className="flex flex-col gap-0.5 rounded-xl border border-amber-400/50 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-amber-800 dark:text-amber-200">
                        <div className="inline-flex items-center gap-1 font-semibold">
                          <AlertTriangle className="size-3.5 shrink-0" />
                          兼容解析提示（不影响整队载入）
                        </div>
                        {showdownParsePreview.warnings.map((w, idx) => (
                          <div key={idx}>• {w}</div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex items-start gap-2 rounded-2xl border border-rose-400/50 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-200">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                    <span>{showdownParsePreview.error}</span>
                  </div>
                )
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleRequestClose}
                  className="cursor-pointer rounded-full border border-[var(--dex-border)] px-4 py-1.5 text-xs font-semibold text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
                >
                  取消
                </button>
                <GlassButton
                  size="sm"
                  disabled={!showdownParsePreview?.ok}
                  icon={<Upload />}
                  onClick={handleShowdownImportSubmit}
                >
                  {showdownParsePreview?.ok
                    ? `载入为新队伍（${showdownParsePreview.parsedCount} 只）`
                    : '载入为新队伍'}
                </GlassButton>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
