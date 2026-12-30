import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Search, Sparkles, X } from 'lucide-react'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { TypeIcon } from '@/components/TypeIcon'
import { useTheme } from '@/hooks/useTheme'
import { ERA_ACTIVE_TYPES } from '@/lib/battleEngine'
import {
  expandSearchQueryVariants,
  normalizePokemonSearchText,
} from '@/lib/pokemonSearch'
import { ALL_TYPES, getTypeStyle } from '@/lib/typeColors'
import type { BattleRosterEntry, TypeChartEra } from '@/types/battle'
import type { PokemonTypeZh } from '@/types/pokemon'

interface TypePickerBarProps {
  era: TypeChartEra
  selectedTypes: PokemonTypeZh[]
  selectedEntry: BattleRosterEntry | null
  availableForms: BattleRosterEntry[]
  teraType: PokemonTypeZh | null
  teraEnabled: boolean
  roster: BattleRosterEntry[]
  onToggleType: (type: PokemonTypeZh) => void
  onClearTypes: () => void
  onSelectEntry: (entry: BattleRosterEntry) => void
  onClearEntry: () => void
  onToggleTeraEnabled: (enabled: boolean) => void
  onSelectTeraType: (type: PokemonTypeZh | null) => void
}

const REGIONAL_KEY_PREFIXES: Array<{ key: string; zh: string }> = [
  { key: 'alola', zh: '阿罗拉' },
  { key: 'galar', zh: '伽勒尔' },
  { key: 'hisui', zh: '洗翠' },
  { key: 'paldea', zh: '帕底亚' },
]

function getDisplayName(entry: BattleRosterEntry): string {
  if (entry.isDefault || !entry.formName || entry.formName === entry.speciesName) {
    return entry.speciesName
  }
  return entry.formName.includes(entry.speciesName)
    ? entry.formName
    : `${entry.speciesName}（${entry.formName}）`
}

function buildEntrySearchNames(entry: BattleRosterEntry): {
  speciesNorm: string
  formNames: string[]
  typesNorm: string[]
} {
  const speciesNorm = normalizePokemonSearchText(entry.speciesName)
  const formNorm = normalizePokemonSearchText(entry.formName)
  const names = new Set<string>()
  if (formNorm) names.add(formNorm)
  if (!entry.isDefault && formNorm) {
    if (speciesNorm && !formNorm.includes(speciesNorm)) {
      names.add(`${speciesNorm}${formNorm}`)
      names.add(`${formNorm}${speciesNorm}`)
    }
    const stripped = formNorm.replace(/(?:的样子|形态)$/g, '')
    if (stripped && stripped !== formNorm) {
      names.add(stripped)
      if (speciesNorm && !stripped.includes(speciesNorm)) {
        names.add(`${stripped}${speciesNorm}`)
        names.add(`${speciesNorm}${stripped}`)
      }
    }
    for (const { key, zh } of REGIONAL_KEY_PREFIXES) {
      if (entry.formKey === key || entry.formKey.startsWith(`${key}-`)) {
        names.add(`${zh}${speciesNorm}`)
        names.add(`${speciesNorm}${zh}`)
      }
    }
  }
  return {
    speciesNorm,
    formNames: Array.from(names),
    typesNorm: entry.types.map((t) => normalizePokemonSearchText(t)).filter(Boolean),
  }
}

export function TypePickerBar({
  era,
  selectedTypes,
  selectedEntry,
  availableForms,
  teraType,
  teraEnabled,
  roster,
  onToggleType,
  onClearTypes,
  onSelectEntry,
  onClearEntry,
  onToggleTeraEnabled,
  onSelectTeraType,
}: TypePickerBarProps) {
  const { isDark } = useTheme()
  const activeTypes = useMemo(() => new Set<PokemonTypeZh>(ERA_ACTIVE_TYPES[era]), [era])

  const [searchText, setSearchText] = useState('')
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const searchWrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (!searchWrapRef.current?.contains(event.target as Node)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [])

  const indexedRoster = useMemo(
    () =>
      roster.map((entry) => ({
        entry,
        ...buildEntrySearchNames(entry),
        idStr: String(entry.id),
        padded: String(entry.id).padStart(4, '0'),
      })),
    [roster],
  )

  const searchResults = useMemo(() => {
    const trimmed = searchText.trim()
    if (!trimmed) return []

    const variants = expandSearchQueryVariants(trimmed)
    const qLower = trimmed.toLowerCase()
    const qDigits = qLower.replace(/^#/, '')
    const isPureDigits = /^\d+$/.test(qDigits)

    const scored: Array<{ entry: BattleRosterEntry; score: number }> = []

    for (const row of indexedRoster) {
      const { entry, speciesNorm, formNames, typesNorm, idStr, padded } = row
      let best = Number.POSITIVE_INFINITY

      if (qDigits) {
        if (idStr === qDigits || padded === qDigits) {
          best = Math.min(best, entry.isDefault ? 1 : 4)
        } else if (isPureDigits && (padded.startsWith(qDigits) || idStr.startsWith(qDigits))) {
          best = Math.min(best, entry.isDefault ? 12 : 16)
        }
      }

      for (const v of variants) {
        if (!v) continue
        if (speciesNorm === v) {
          best = Math.min(best, entry.isDefault ? 1 : 6)
        } else if (speciesNorm.startsWith(v)) {
          best = Math.min(best, entry.isDefault ? 10 : 15)
        } else if (speciesNorm.includes(v)) {
          best = Math.min(best, entry.isDefault ? 22 : 27)
        }

        if (!entry.isDefault) {
          for (const fn of formNames) {
            if (fn === v) {
              best = Math.min(best, 0.5)
            } else if (fn.startsWith(v)) {
              best = Math.min(best, 3)
            } else if (fn.includes(v)) {
              const onlySpeciesHit = speciesNorm.includes(v)
              best = Math.min(best, onlySpeciesHit ? 26 : 8)
            }
          }
        }

        if (typesNorm.some((t) => t === v || t.includes(v))) {
          best = Math.min(best, entry.isDefault ? 30 : 34)
        }
      }

      if (Number.isFinite(best)) {
        scored.push({ entry, score: best })
      }
    }

    scored.sort((a, b) => {
      if (a.score !== b.score) return a.score - b.score
      if (a.entry.id !== b.entry.id) return a.entry.id - b.entry.id
      if (a.entry.isDefault !== b.entry.isDefault) return a.entry.isDefault ? -1 : 1
      return a.entry.formKey.localeCompare(b.entry.formKey)
    })

    return scored.slice(0, 12).map((s) => s.entry)
  }, [indexedRoster, searchText])

  return (
    <section
      aria-label="选择宝可梦或属性"
      className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/92 p-4 backdrop-blur-md"
    >
      {/* 第一行：速搜对手宝可梦 + 太晶化开关 */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div ref={searchWrapRef} className="relative w-full sm:max-w-sm">
          <div className="flex h-10 items-center gap-2 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/80 px-3.5 transition-colors focus-within:border-sky-500/70 focus-within:bg-[var(--dex-panel-bg)]">
            <Search className="size-4 shrink-0 text-[var(--dex-text-muted)]" />
            <input
              type="text"
              value={searchText}
              onFocus={() => setDropdownOpen(true)}
              onChange={(e) => {
                setSearchText(e.target.value)
                setDropdownOpen(true)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setDropdownOpen(false)
                } else if (e.key === 'Enter' && searchResults.length > 0) {
                  e.preventDefault()
                  onSelectEntry(searchResults[0])
                  setSearchText('')
                  setDropdownOpen(false)
                }
              }}
              placeholder="搜宝可梦 / 形态自动填属性（如 超级喷火龙 X / 445）"
              aria-label="搜索宝可梦并自动填入属性"
              className="min-w-0 flex-1 bg-transparent text-sm text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)]"
            />
            {searchText && (
              <button
                type="button"
                onClick={() => setSearchText('')}
                aria-label="清空搜索词"
                className="inline-flex size-5 cursor-pointer items-center justify-center rounded-full text-[var(--dex-text-muted)] hover:bg-black/8 hover:text-[var(--dex-text)] dark:hover:bg-white/10"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          {dropdownOpen && searchText.trim().length > 0 && (
            <div
              role="listbox"
              aria-label="匹配的宝可梦形态"
              className="absolute top-[calc(100%+6px)] right-0 left-0 z-30 max-h-72 overflow-y-auto rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-1.5 shadow-xl"
            >
              {searchResults.length === 0 ? (
                <p className="px-3 py-4 text-center text-xs text-[var(--dex-text-muted)]">
                  未找到匹配宝可梦，可换中文名或全国编号试试
                </p>
              ) : (
                searchResults.map((entry) => {
                  const active = selectedEntry?.key === entry.key
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => {
                        onSelectEntry(entry)
                        setSearchText('')
                        setDropdownOpen(false)
                      }}
                      className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition-colors ${
                        active
                          ? 'bg-sky-500/12 text-[var(--dex-text)]'
                          : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                      }`}
                    >
                      <MediaImage
                        id={entry.mediaId}
                        fallbackId={entry.id}
                        alt={getDisplayName(entry)}
                        className="size-9 shrink-0 rounded-lg bg-[var(--dex-panel-subtle)]/70 p-0.5"
                        eager
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-[var(--dex-text)]">
                            {getDisplayName(entry)}
                          </span>
                          <span className="lg-num shrink-0 text-[11px] text-[var(--dex-text-muted)]">
                            #{String(entry.id).padStart(4, '0')}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap gap-1">
                          {entry.types.map((t) => (
                            <TypeBadge key={t} type={t} size="sm" />
                          ))}
                        </div>
                      </div>
                    </button>
                  )
                })
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleTeraEnabled(!teraEnabled)}
            aria-pressed={teraEnabled}
            className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-all ${
              teraEnabled
                ? 'border-amber-400/90 bg-amber-100 text-amber-950 shadow-xs dark:border-amber-400/60 dark:bg-amber-500/20 dark:text-amber-100'
                : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text)] hover:border-amber-400/60'
            }`}
          >
            <Sparkles className="size-3.5" />
            模拟太晶化
            {teraEnabled && teraType ? ` · ${teraType}` : ''}
          </button>

          {(selectedTypes.length > 0 || selectedEntry || teraEnabled) && (
            <button
              type="button"
              onClick={() => {
                onClearTypes()
                onClearEntry()
                onToggleTeraEnabled(false)
                onSelectTeraType(null)
              }}
              className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] px-3 text-xs font-medium text-[var(--dex-text-muted)] transition-colors hover:bg-black/[0.04] hover:text-[var(--dex-text)] dark:hover:bg-white/[0.06]"
            >
              <X className="size-3.5" />
              清空
            </button>
          )}
        </div>
      </div>

      {/* 已选宝可梦概要与形态切换条 */}
      {selectedEntry && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/60 px-3 py-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <MediaImage
              id={selectedEntry.mediaId}
              fallbackId={selectedEntry.id}
              alt={getDisplayName(selectedEntry)}
              className="size-11 shrink-0 rounded-xl bg-[var(--dex-panel-bg)] p-1"
              eager
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate text-sm font-bold text-[var(--dex-text)]">
                  {getDisplayName(selectedEntry)}
                </span>
                <span className="lg-num text-[11px] text-[var(--dex-text-muted)]">
                  #{String(selectedEntry.id).padStart(4, '0')}
                </span>
                <div className="flex gap-1">
                  {selectedEntry.types.map((t) => (
                    <TypeBadge key={t} type={t} size="sm" />
                  ))}
                </div>
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--dex-text-muted)]">
                已自动带入真实形态属性，可点下方特性芯片切换防御修正
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {availableForms.length > 1 &&
              availableForms.map((form) => {
                const isCurrent = form.key === selectedEntry.key
                const shortLabel = form.isDefault
                  ? '普通形态'
                  : form.formName.replace(form.speciesName, '').replace(/^[·\-\s（(]+|[）)\s]+$/g, '') ||
                    form.formName
                return (
                  <button
                    key={form.key}
                    type="button"
                    onClick={() => onSelectEntry(form)}
                    className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      isCurrent
                        ? 'border-sky-500/70 bg-sky-500/15 text-sky-900 dark:border-sky-400/60 dark:bg-sky-500/25 dark:text-sky-100'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                    }`}
                  >
                    {shortLabel}
                  </button>
                )
              })}
            <button
              type="button"
              onClick={onClearEntry}
              aria-label="解除锁定宝可梦"
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 18 属性彩色快选胶囊（点 1～2 个） */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-[var(--dex-text)]">
              选择宝可梦属性
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {[0, 1].map((slotIdx) => {
                const t = selectedTypes[slotIdx]
                if (!t) {
                  return (
                    <span
                      key={slotIdx}
                      className="inline-flex h-6.5 w-14 items-center justify-center rounded-full border border-dashed border-[var(--dex-border)] text-[11px] text-[var(--dex-text-muted)]"
                    >
                      属性 {slotIdx + 1}
                    </span>
                  )
                }
                return (
                  <button
                    key={slotIdx}
                    type="button"
                    onClick={() => onToggleType(t)}
                    title={`点击移除「${t}」属性`}
                    aria-label={`移除对手属性：${t}`}
                    className="group inline-flex cursor-pointer items-center gap-0.5 rounded-full pr-1 transition-opacity hover:opacity-85"
                  >
                    <TypeBadge type={t} size="sm" />
                    <X className="size-3 text-[var(--dex-text-muted)] group-hover:text-[var(--dex-text)]" />
                  </button>
                )
              })}
            </div>
          </div>
          {era !== 'gen6+' && era !== 'inverse' && (
            <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
              {era === 'gen1' ? '第 1 世代不含恶 / 钢 / 妖精' : '第 2～5 世代不含妖精'}
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {ALL_TYPES.map((type) => {
            const style = getTypeStyle(type)
            const disabled = !activeTypes.has(type)
            const selected = selectedTypes.includes(type)
            return (
              <button
                key={type}
                type="button"
                disabled={disabled}
                aria-pressed={selected}
                onClick={() => onToggleType(type)}
                className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs transition-all disabled:cursor-not-allowed disabled:opacity-35 ${
                  selected
                    ? 'font-bold'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/65 font-medium text-[var(--dex-text)] hover:border-[var(--dex-text-muted)]/45 hover:bg-[var(--dex-panel-bg)]'
                }`}
                style={
                  selected
                    ? {
                        backgroundColor: style.hex,
                        color: '#ffffff',
                        borderColor: style.hex,
                        boxShadow: `0 0 0 2px var(--dex-panel-bg), 0 0 0 4px ${style.hex}, 0 4px 12px ${style.softGlow}`,
                      }
                    : undefined
                }
              >
                <TypeIcon
                  type={type}
                  className="size-3.5 shrink-0"
                  color={selected ? '#ffffff' : isDark ? style.textDark : style.hex}
                />
                {type}
                {selected && (
                  <Check className="size-3.5 shrink-0 stroke-[2.75]" aria-hidden="true" />
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* 太晶单属性展开面板 */}
      {teraEnabled && (
        <div className="flex flex-col gap-2 rounded-2xl border border-amber-300/80 bg-amber-50/75 p-3 dark:border-amber-500/35 dark:bg-amber-950/25">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-200">
              <Sparkles className="size-3.5" />
              选择太晶属性（防看太晶单属性 · 攻防对手原属性+太晶招）
            </span>
            {teraType && (
              <button
                type="button"
                onClick={() => onSelectTeraType(null)}
                className="cursor-pointer text-[11px] font-medium text-amber-800 underline-offset-2 hover:underline dark:text-amber-300"
              >
                取消太晶属性
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {ALL_TYPES.map((type) => {
              const style = getTypeStyle(type)
              const disabled = !activeTypes.has(type)
              const selected = teraType === type
              return (
                <button
                  key={type}
                  type="button"
                  disabled={disabled}
                  aria-pressed={selected}
                  onClick={() => onSelectTeraType(selected ? null : type)}
                  className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] transition-all disabled:cursor-not-allowed disabled:opacity-35 ${
                    selected
                      ? 'font-bold'
                      : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 font-medium text-[var(--dex-text)] hover:bg-[var(--dex-panel-bg)]'
                  }`}
                  style={
                    selected
                      ? {
                          backgroundColor: style.hex,
                          color: '#ffffff',
                          borderColor: style.hex,
                          boxShadow: `0 0 0 1.5px var(--dex-panel-bg), 0 0 0 3.5px ${style.hex}, 0 3px 10px ${style.softGlow}`,
                        }
                      : undefined
                  }
                >
                  <TypeIcon
                    type={type}
                    className="size-3 shrink-0"
                    color={selected ? '#ffffff' : isDark ? style.textDark : style.hex}
                  />
                  {type}
                  {selected && (
                    <Check className="size-3 shrink-0 stroke-[2.75]" aria-hidden="true" />
                  )}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}
