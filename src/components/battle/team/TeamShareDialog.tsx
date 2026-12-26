import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Copy, Download, Upload, X } from 'lucide-react'
import { GlassButton } from '@/components/liquid-glass'
import { toast } from '@/components/liquid-glass/glass-toast'
import {
  decodeTeamImport,
  encodeTeamShareCode,
  formatTeamAsChineseText,
} from '@/lib/teamStorage'
import type { BattleRosterEntry } from '@/types/battle'
import type { SavedTeam, TeamMemberSlot } from '@/types/team'

export interface TeamShareDialogProps {
  open: boolean
  team: SavedTeam
  rosterMap: ReadonlyMap<string, BattleRosterEntry>
  onClose: () => void
  onImportTeam: (name: string, members: Array<TeamMemberSlot | null>) => void
}

export function TeamShareDialog({
  open,
  team,
  rosterMap,
  onClose,
  onImportTeam,
}: TeamShareDialogProps) {
  const [mode, setMode] = useState<'export' | 'import'>('export')
  const [importText, setImportText] = useState('')
  const [copiedKey, setCopiedKey] = useState<'text' | 'code' | 'json' | null>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const shareText = useMemo(
    () => (open ? formatTeamAsChineseText(team, rosterMap) : ''),
    [open, team, rosterMap],
  )
  const shareCode = useMemo(() => (open ? encodeTeamShareCode(team) : ''), [open, team])
  const jsonText = useMemo(
    () => (open ? JSON.stringify({ name: team.name, members: team.members }, null, 2) : ''),
    [open, team],
  )

  if (!open) return null

  const copyText = async (value: string, key: 'text' | 'code' | 'json', label: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      toast.success(`已复制${label}`)
      window.setTimeout(() => setCopiedKey(null), 1600)
    } catch {
      toast.error('剪贴板写入失败，请手动选中复制')
    }
  }

  const handleImportSubmit = () => {
    const res = decodeTeamImport(importText, rosterMap)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    onImportTeam(res.name, res.members)
    setImportText('')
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
        onClick={onClose}
      />

      <div className="relative z-10 flex w-full max-w-lg flex-col gap-4 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-screen-bg)]/96 p-5 shadow-2xl backdrop-blur-xl">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[var(--dex-text)]">分享与备份队伍</h2>
            <p className="text-xs text-[var(--dex-text-muted)]">
              复制中文战报直接发微信/贴吧，或用短码跨设备无损恢复
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭分享弹窗"
            className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
          >
            <X className="size-4" />
          </button>
        </div>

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

        {mode === 'export' ? (
          <div className="flex flex-col gap-3">
            <div className="rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-3">
              <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-all font-sans text-xs leading-relaxed text-[var(--dex-text)]">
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
                onClick={onClose}
                className="cursor-pointer rounded-full border border-[var(--dex-border)] px-4 py-1.5 text-xs font-semibold text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
              >
                取消
              </button>
              <GlassButton size="sm" icon={<Upload />} onClick={handleImportSubmit}>
                导入为新队伍
              </GlassButton>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
