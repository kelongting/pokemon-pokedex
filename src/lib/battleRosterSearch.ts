import {
  getPokemonAliasRecords,
  getSpeciesSharedAliasRecords,
} from '../data/pokemonAliases.ts'
import { matchPinyinScore } from './pinyinMatch.ts'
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

export interface IndexedRosterAlias {
  raw: string
  norm: string
  priority: number
}

export interface IndexedRosterEntry {
  entry: BattleRosterEntry
  displayName: string
  speciesNorm: string
  formNames: string[]
  typesNorm: string[]
  speciesAliases: IndexedRosterAlias[]
  formAliases: IndexedRosterAlias[]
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

function mapRosterAliases(
  records: ReadonlyArray<{ alias: string; priority?: number }>,
): IndexedRosterAlias[] {
  return records
    .map((r) => ({
      raw: r.alias,
      norm: normalizePokemonSearchText(r.alias),
      priority: r.priority ?? 1,
    }))
    .filter((r) => Boolean(r.norm))
}

export function indexBattleRoster(roster: readonly BattleRosterEntry[]): IndexedRosterEntry[] {
  return roster.map((entry) => ({
    entry,
    displayName: getRosterDisplayName(entry),
    ...buildEntrySearchNames(entry),
    speciesAliases: entry.isDefault
      ? mapRosterAliases(getPokemonAliasRecords(entry.id))
      : mapRosterAliases(getSpeciesSharedAliasRecords(entry.id)),
    formAliases: entry.isDefault
      ? []
      : mapRosterAliases(getPokemonAliasRecords(entry.id, entry.formKey)),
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
  const cleanAsciiLen = q.replace(/[\s\-_'’·・.]+/g, '').length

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

      // 俗称、外号与港台旧译名匹配
      for (const sa of item.speciesAliases) {
        const prioPenalty = (sa.priority - 1) * 15
        if (sa.norm === nv) {
          best = Math.max(best, (item.entry.isDefault ? 935 : 860) - prioPenalty)
        } else if (sa.norm.startsWith(nv)) {
          best = Math.max(best, (item.entry.isDefault ? 750 : 700) - (sa.priority - 1) * 10)
        } else if (nv.length >= 2 && sa.norm.includes(nv)) {
          best = Math.max(best, (item.entry.isDefault ? 545 : 510) - (sa.priority - 1) * 10)
        }
      }

      if (!item.entry.isDefault && item.formAliases.length > 0) {
        const speciesAliasMatched = item.speciesAliases.some(
          (sa) => sa.norm === nv || sa.norm.startsWith(nv) || (nv.length >= 2 && sa.norm.includes(nv)),
        )
        for (const fa of item.formAliases) {
          const prioPenalty = (fa.priority - 1) * 15
          if (fa.norm === nv) {
            best = Math.max(best, 945 - prioPenalty)
          } else if (fa.norm.startsWith(nv)) {
            best = Math.max(best, (speciesAliasMatched ? 855 : 755) - (fa.priority - 1) * 10)
          } else if (nv.length >= 2 && fa.norm.includes(nv)) {
            best = Math.max(best, (speciesAliasMatched ? 535 : 555) - (fa.priority - 1) * 10)
          }
        }
      }
    }

    // 拼音首字母与全拼匹配（仅纯 ASCII 含字母查询生效）
    const speciesPy = matchPinyinScore(q, item.entry.speciesName)
    if (speciesPy >= 95) {
      best = Math.max(best, item.entry.isDefault ? 910 : 840)
    } else if (speciesPy >= 80) {
      best = Math.max(best, item.entry.isDefault ? 745 : 695)
    } else if (speciesPy >= 65) {
      best = Math.max(best, item.entry.isDefault ? 715 : 665)
    } else if (speciesPy >= 40) {
      best = Math.max(best, item.entry.isDefault ? 530 : 490)
    }

    if (!item.entry.isDefault) {
      const formPy = Math.max(
        matchPinyinScore(q, item.displayName),
        matchPinyinScore(q, item.entry.formName),
      )
      if (formPy > speciesPy) {
        if (formPy >= 95) best = Math.max(best, 900)
        else if (formPy >= 80) best = Math.max(best, 735)
        else if (formPy >= 65) best = Math.max(best, 705)
      }
    }

    if (cleanAsciiLen >= 3) {
      for (const sa of item.speciesAliases) {
        if (matchPinyinScore(q, sa.raw) >= 95) {
          best = Math.max(best, (item.entry.isDefault ? 875 : 810) - (sa.priority - 1) * 15)
        }
      }
      if (!item.entry.isDefault) {
        for (const fa of item.formAliases) {
          if (matchPinyinScore(q, fa.raw) >= 95) {
            best = Math.max(best, 890 - (fa.priority - 1) * 15)
          }
        }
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
