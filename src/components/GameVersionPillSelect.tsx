import { Gamepad2, X } from 'lucide-react'
import { GAME_VERSIONS, getGameVersionById, type GameVersionInfo } from '@/data/gameVersions'
import { useGameContext } from '@/lib/gameContext'

export interface GameVersionPillSelectProps {
  /** 可选受控值；不传时直接联动全局 useGameContext */
  value?: string | null
  onChange?: (versionId: string | null) => void
  placeholder?: string
  compact?: boolean
  showClear?: boolean
  className?: string
  ariaLabel?: string
}

const VERSIONS_BY_GEN: ReadonlyArray<{ gen: number; versions: readonly GameVersionInfo[] }> = (() => {
  const byGen = new Map<number, GameVersionInfo[]>()
  for (const v of GAME_VERSIONS) {
    const arr = byGen.get(v.gen)
    if (arr) arr.push(v)
    else byGen.set(v.gen, [v])
  }
  return Array.from(byGen.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([gen, versions]) => ({ gen, versions }))
})()

/**
 * 原生轻 DOM 药丸式游玩版本选择器（零 WebGL2 玻璃开销）。
 * 对齐 HomePage 与 DistributionTab 风格，默认直连全局游玩版本上下文。
 */
export function GameVersionPillSelect({
  value,
  onChange,
  placeholder = '设定游玩版本…',
  compact = false,
  showClear = true,
  className = '',
  ariaLabel = '选择当前游玩版本',
}: GameVersionPillSelectProps) {
  const gameCtx = useGameContext()
  const isControlled = value !== undefined || onChange !== undefined
  const activeVersionId = isControlled ? (value ?? null) : gameCtx.selectedVersionId
  const activeVersion = getGameVersionById(activeVersionId) ?? null

  const handleSelectChange = (nextRaw: string) => {
    const next = nextRaw.trim() || null
    if (isControlled) {
      onChange?.(next)
    } else {
      gameCtx.setSelectedGameVersion(next)
    }
  }

  return (
    <div
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full border transition-colors ${
        activeVersion
          ? 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] shadow-xs'
          : 'border-dashed border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75 text-[var(--dex-text-muted)]'
      } ${compact ? 'h-7 px-2.5 text-[11px]' : 'h-9 px-3 text-xs'} ${className}`}
      style={
        activeVersion
          ? { borderColor: `${activeVersion.accentColor}66` }
          : undefined
      }
    >
      {activeVersion ? (
        <span
          aria-hidden
          className="size-2 shrink-0 rounded-full"
          style={{ backgroundColor: activeVersion.accentColor }}
        />
      ) : (
        <Gamepad2 className={`${compact ? 'size-3' : 'size-3.5'} shrink-0 opacity-75`} />
      )}

      <select
        aria-label={ariaLabel}
        value={activeVersionId ?? ''}
        onChange={(e) => handleSelectChange(e.target.value)}
        className={`max-w-[11rem] cursor-pointer truncate bg-transparent pr-1 font-medium outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] sm:max-w-[13rem] ${
          activeVersion ? 'text-[var(--dex-text)]' : 'text-[var(--dex-text-muted)]'
        }`}
      >
        <option value="" className="bg-white text-neutral-900 dark:bg-slate-900 dark:text-slate-100">
          {placeholder}
        </option>
        {VERSIONS_BY_GEN.map(({ gen, versions }) => (
          <optgroup
            key={gen}
            label={`第 ${gen} 世代`}
            className="bg-white text-neutral-700 dark:bg-slate-900 dark:text-slate-300"
          >
            {versions.map((v) => (
              <option
                key={v.id}
                value={v.id}
                className="bg-white text-neutral-900 dark:bg-slate-900 dark:text-slate-100"
              >
                {v.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>

      {showClear && activeVersion && (
        <button
          type="button"
          onClick={() => handleSelectChange('')}
          title="清除当前游玩版本筛选"
          aria-label="清除当前游玩版本"
          className="flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] transition-colors hover:bg-black/10 hover:text-[var(--dex-text)] dark:hover:bg-white/15"
        >
          <X className="size-3" />
        </button>
      )}
    </div>
  )
}
