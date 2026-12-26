import {
  expandSearchQueryVariants,
  normalizePokemonSearchText,
} from './pokemonSearch.ts'
import type { BattleRosterEntry } from '../types/battle.ts'

const REGIONAL_KEY_PREFIXES: ReadonlyArray<{ key: string; zh: string }> = [
  { key: 'alola', zh: '阿罗拉' },
  { key: 'galar', zh: '伽勒尔' },
  { key: 'hisui', zh: '洗翠' },
  { key: 'paldea', zh: '帕底亚' },
]

export function getRosterDisplayName(entry: BattleRosterEntry): string {
  if (entry.isDefault || !entry.formName || entry.formName === entry.speciesName) {
    return entry.speciesName
  }
  return entry.formName.includes(entry.speciesName)
    ? entry.formName
    : `${entry.speciesName}（${entry.formName}）`
}

export interface IndexedRosterEntry {
  entry: BattleRosterEntry
  speciesNorm: string
  formNames: string[]
  typesNorm: string[]
  idStr: string
  paddedId: string
}

export function buildEntrySearchNames(entry: BattleRosterEntry): {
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

export function indexBattleRoster(roster: readonly BattleRosterEntry[]): IndexedRosterEntry[] {
  return roster.map((entry) => ({
    entry,
    ...buildEntrySearchNames(entry),
    idStr: String(entry.id),
    paddedId: String(entry.id).padStart(4, '0'),
  }))
}

export function searchBattleRoster(
  indexed: readonly IndexedRosterEntry[],
  rawQuery: string,
  limit = 16,
): BattleRosterEntry[] {
  const q = rawQuery.trim()
  if (!q) return []
  const variants = expandSearchQueryVariants(q)
  if (variants.length === 0) return []

  const scored: Array<{ entry: BattleRosterEntry; score: number }> = []
  for (const item of indexed) {
    let best = 0
    for (const v of variants) {
      const nv = normalizePokemonSearchText(v)
      if (!nv) continue
      if (item.idStr === nv || item.paddedId === nv) {
        best = Math.max(best, 1000)
      } else if (item.speciesNorm === nv) {
        best = Math.max(best, item.entry.isDefault ? 950 : 880)
      } else if (item.formNames.some((fn) => fn === nv)) {
        best = Math.max(best, 940)
      } else if (item.speciesNorm.startsWith(nv)) {
        best = Math.max(best, item.entry.isDefault ? 780 : 720)
      } else if (item.formNames.some((fn) => fn.startsWith(nv))) {
        best = Math.max(best, 760)
      } else if (item.idStr.startsWith(nv) || item.paddedId.startsWith(nv)) {
        best = Math.max(best, 700)
      } else if (item.speciesNorm.includes(nv)) {
        best = Math.max(best, item.entry.isDefault ? 600 : 540)
      } else if (item.formNames.some((fn) => fn.includes(nv))) {
        best = Math.max(best, 560)
      } else if (item.typesNorm.some((tn) => tn === nv)) {
        best = Math.max(best, 400 + (item.entry.isFinalEvo ? 40 : 0) + item.entry.baseStats.total * 0.05)
      }
    }
    if (best > 0) {
      scored.push({
        entry: item.entry,
        score: best + (item.entry.isDefault ? 5 : 0) + (item.entry.isFinalEvo ? 3 : 0),
      })
    }
  }

  scored.sort((a, b) => b.score - a.score || a.entry.id - b.entry.id)
  return scored.slice(0, limit).map((s) => s.entry)
}
