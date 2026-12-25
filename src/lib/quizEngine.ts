import type { PokemonIndexItem } from '@/types/pokemon'
import type {
  QuizBankEntry,
  QuizBankFile,
  QuizCryDifficulty,
  QuizFlavorEntry,
  QuizLoreClue,
  QuizLoreSource,
  QuizMaskToken,
  QuizMode,
  QuizQuestion,
  QuizTriviaEntry,
} from '@/types/quiz'

export const LEGACY_CRY_MAX_ID = 649

export const SHINY_EASTER_EGG_RATE = 1 / 64

export interface TextSegment {
  text: string
  maskKind?: 'self' | 'evolution'
}

let questionCounter = 0

function shuffle<T>(list: readonly T[]): T[] {
  const copy = [...list]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = copy[i]
    copy[i] = copy[j]
    copy[j] = tmp
  }
  return copy
}

function pickRandom<T>(list: readonly T[]): T {
  return list[Math.floor(Math.random() * list.length)]
}

function normalizeGenerationSet(generations: number[]): Set<number> {
  const set = new Set<number>()
  for (const gen of generations) {
    if (Number.isInteger(gen) && gen >= 1 && gen <= 9) {
      set.add(gen)
    }
  }
  return set
}

function isLegacyCryAllowed(item: PokemonIndexItem, bank: QuizBankFile | null): boolean {
  if (item.id > LEGACY_CRY_MAX_ID) return false
  const entry = bank?.entries[String(item.id)]
  if (entry && entry.hasLegacyCry === false) return false
  return true
}

function hasSharedType(a: PokemonIndexItem, b: PokemonIndexItem): boolean {
  for (const t of a.types) {
    if (b.types.includes(t)) return true
  }
  return false
}

function createFallbackBankEntry(item: PokemonIndexItem): QuizBankEntry {
  return {
    id: item.id,
    paddedId: item.paddedId,
    generation: item.generation,
    category: item.category || '未知分类',
    height: '未知',
    weight: '未知',
    abilities: Array.isArray(item.abilities) ? [...item.abilities] : [],
    hasLegacyCry: item.id <= LEGACY_CRY_MAX_ID,
    trivia: [],
    flavors: [],
  }
}

function buildOptions(
  answer: PokemonIndexItem,
  pool: PokemonIndexItem[],
  allItems: PokemonIndexItem[],
  bank: QuizBankFile | null,
  isLegacyCry: boolean,
): PokemonIndexItem[] {
  const distractors: PokemonIndexItem[] = []
  const usedIds = new Set<number>([answer.id])
  const needCount = 3

  const collectFromBucket = (candidates: PokemonIndexItem[]) => {
    if (distractors.length >= needCount || candidates.length === 0) return
    for (const item of shuffle(candidates)) {
      if (usedIds.has(item.id)) continue
      usedIds.add(item.id)
      distractors.push(item)
      if (distractors.length >= needCount) return
    }
  }

  const collectLayered = (source: PokemonIndexItem[]) => {
    if (distractors.length >= needCount) return
    const sameGenAndType: PokemonIndexItem[] = []
    const sameGenOnly: PokemonIndexItem[] = []
    const sameTypeOnly: PokemonIndexItem[] = []
    const remaining: PokemonIndexItem[] = []

    for (const item of source) {
      if (usedIds.has(item.id)) continue
      const sameGen = item.generation === answer.generation
      const sameType = hasSharedType(answer, item)
      if (sameGen && sameType) {
        sameGenAndType.push(item)
      } else if (sameGen) {
        sameGenOnly.push(item)
      } else if (sameType) {
        sameTypeOnly.push(item)
      } else {
        remaining.push(item)
      }
    }

    collectFromBucket(sameGenAndType)
    collectFromBucket(sameGenOnly)
    collectFromBucket(sameTypeOnly)
    collectFromBucket(remaining)
  }

  const legalPool = isLegacyCry ? pool.filter((item) => isLegacyCryAllowed(item, bank)) : pool
  collectLayered(legalPool)

  if (distractors.length < needCount) {
    const legalAll = isLegacyCry ? allItems.filter((item) => isLegacyCryAllowed(item, bank)) : allItems
    collectLayered(legalAll)
  }

  return shuffle([answer, ...distractors])
}

function createProfileClue(bankEntry: QuizBankEntry): QuizLoreClue {
  return {
    kind: 'profile',
    label: '生态档案线索',
    profile: {
      category: bankEntry.category || '未知分类',
      height: bankEntry.height || '未知',
      weight: bankEntry.weight || '未知',
      abilities: Array.isArray(bankEntry.abilities) ? [...bankEntry.abilities] : [],
    },
  }
}

function createTriviaClue(entry: QuizTriviaEntry, slotNumber: 1 | 2): QuizLoreClue {
  return {
    kind: 'trivia',
    label: slotNumber === 1 ? '线索 1 · 百科冷知识' : '线索 2 · 进阶冷知识',
    text: entry.text,
    masks: entry.masks,
  }
}

function createFlavorClue(entry: QuizFlavorEntry, slotNumber: 1 | 2): QuizLoreClue {
  return {
    kind: 'flavor',
    label: `线索 ${slotNumber} · 第 ${entry.gen} 世代图鉴`,
    text: entry.text,
    masks: entry.masks,
    gen: entry.gen,
  }
}

function buildLoreClues(bankEntry: QuizBankEntry, loreSource: QuizLoreSource): QuizLoreClue[] {
  const triviaList = bankEntry.trivia.filter((item) => Boolean(item?.text?.trim()))
  const flavorList = bankEntry.flavors.filter((item) => Boolean(item?.text?.trim()))

  let firstClue: QuizLoreClue
  let usedTriviaIdx = -1
  let usedFlavorIdx = -1
  let usedFirstText = ''

  if (loreSource === 'trivia') {
    if (triviaList.length > 0) {
      usedTriviaIdx = Math.floor(Math.random() * triviaList.length)
      usedFirstText = triviaList[usedTriviaIdx].text
      firstClue = createTriviaClue(triviaList[usedTriviaIdx], 1)
    } else if (flavorList.length > 0) {
      usedFlavorIdx = Math.floor(Math.random() * flavorList.length)
      usedFirstText = flavorList[usedFlavorIdx].text
      firstClue = createFlavorClue(flavorList[usedFlavorIdx], 1)
    } else {
      firstClue = createProfileClue(bankEntry)
    }
  } else if (loreSource === 'flavor') {
    if (flavorList.length > 0) {
      usedFlavorIdx = Math.floor(Math.random() * flavorList.length)
      usedFirstText = flavorList[usedFlavorIdx].text
      firstClue = createFlavorClue(flavorList[usedFlavorIdx], 1)
    } else if (triviaList.length > 0) {
      usedTriviaIdx = Math.floor(Math.random() * triviaList.length)
      usedFirstText = triviaList[usedTriviaIdx].text
      firstClue = createTriviaClue(triviaList[usedTriviaIdx], 1)
    } else {
      firstClue = createProfileClue(bankEntry)
    }
  } else {
    const preferTrivia = triviaList.length > 0 && (flavorList.length === 0 || Math.random() < 0.65)
    if (preferTrivia) {
      usedTriviaIdx = Math.floor(Math.random() * triviaList.length)
      usedFirstText = triviaList[usedTriviaIdx].text
      firstClue = createTriviaClue(triviaList[usedTriviaIdx], 1)
    } else if (flavorList.length > 0) {
      usedFlavorIdx = Math.floor(Math.random() * flavorList.length)
      usedFirstText = flavorList[usedFlavorIdx].text
      firstClue = createFlavorClue(flavorList[usedFlavorIdx], 1)
    } else {
      firstClue = createProfileClue(bankEntry)
    }
  }

  const remainingTrivia = triviaList.filter(
    (entry, idx) => idx !== usedTriviaIdx && entry.text !== usedFirstText,
  )
  const remainingFlavors = flavorList.filter(
    (entry, idx) => idx !== usedFlavorIdx && entry.text !== usedFirstText,
  )
  const usedFlavorGen = usedFlavorIdx >= 0 ? flavorList[usedFlavorIdx].gen : null
  const diffGenFlavors =
    usedFlavorGen === null
      ? remainingFlavors
      : remainingFlavors.filter((entry) => entry.gen !== usedFlavorGen)

  let secondClue: QuizLoreClue | null = null

  if (loreSource === 'trivia') {
    if (remainingTrivia.length > 0) {
      secondClue = createTriviaClue(pickRandom(remainingTrivia), 2)
    }
  } else if (loreSource === 'flavor') {
    if (diffGenFlavors.length > 0) {
      secondClue = createFlavorClue(pickRandom(diffGenFlavors), 2)
    } else if (remainingFlavors.length > 0) {
      secondClue = createFlavorClue(pickRandom(remainingFlavors), 2)
    }
  } else {
    if (firstClue.kind === 'trivia') {
      if (remainingFlavors.length > 0 && remainingTrivia.length > 0) {
        secondClue =
          Math.random() < 0.65
            ? createFlavorClue(pickRandom(remainingFlavors), 2)
            : createTriviaClue(pickRandom(remainingTrivia), 2)
      } else if (remainingFlavors.length > 0) {
        secondClue = createFlavorClue(pickRandom(remainingFlavors), 2)
      } else if (remainingTrivia.length > 0) {
        secondClue = createTriviaClue(pickRandom(remainingTrivia), 2)
      }
    } else if (firstClue.kind === 'flavor') {
      if (remainingTrivia.length > 0) {
        secondClue = createTriviaClue(pickRandom(remainingTrivia), 2)
      } else if (diffGenFlavors.length > 0) {
        secondClue = createFlavorClue(pickRandom(diffGenFlavors), 2)
      } else if (remainingFlavors.length > 0) {
        secondClue = createFlavorClue(pickRandom(remainingFlavors), 2)
      }
    }
  }

  if (!secondClue) {
    secondClue = createProfileClue(bankEntry)
  }

  const thirdClue: QuizLoreClue = {
    kind: 'silhouette',
    label: '终极线索 · 属性与轮廓',
  }

  return [firstClue, secondClue, thirdClue]
}

export function getEligiblePool(
  indexItems: PokemonIndexItem[],
  bank: QuizBankFile | null,
  params: {
    mode: QuizMode
    generations: number[]
    cryDifficulty: QuizCryDifficulty
    loreSource: QuizLoreSource
  },
): PokemonIndexItem[] {
  if (!Array.isArray(indexItems) || indexItems.length === 0) return []

  const genSet = normalizeGenerationSet(params.generations)
  const filterByGen = genSet.size > 0 && genSet.size < 9

  return indexItems.filter((item) => {
    if (filterByGen && !genSet.has(item.generation)) {
      return false
    }

    if (params.mode === 'cry' && params.cryDifficulty === 'legacy') {
      if (!isLegacyCryAllowed(item, bank)) {
        return false
      }
    }

    if (params.mode === 'lore') {
      if (!bank) return false
      const entry = bank.entries[String(item.id)]
      if (!entry) return false
      const hasTrivia = Array.isArray(entry.trivia) && entry.trivia.length > 0
      const hasFlavors = Array.isArray(entry.flavors) && entry.flavors.length > 0
      if (params.loreSource === 'trivia') return hasTrivia
      if (params.loreSource === 'flavor') return hasFlavors
      return hasTrivia || hasFlavors
    }

    return true
  })
}

export function buildQuestion(
  pool: PokemonIndexItem[],
  allItems: PokemonIndexItem[],
  bank: QuizBankFile | null,
  params: {
    mode: QuizMode
    cryDifficulty: QuizCryDifficulty
    loreSource: QuizLoreSource
    recentIds?: number[]
    shinyRoll?: number
  },
): QuizQuestion | null {
  if (!Array.isArray(pool) || pool.length === 0) return null

  const recentSet = new Set(params.recentIds ?? [])
  const freshCandidates = pool.filter((item) => !recentSet.has(item.id))
  const answer = pickRandom(freshCandidates.length > 0 ? freshCandidates : pool)

  const bankEntry = bank?.entries[String(answer.id)] ?? createFallbackBankEntry(answer)
  const isLegacyCry = params.mode === 'cry' && params.cryDifficulty === 'legacy'
  const options = buildOptions(answer, pool, allItems, bank, isLegacyCry)

  const roll = params.shinyRoll ?? Math.random()
  const isShinyEasterEgg = params.mode === 'silhouette' && roll < SHINY_EASTER_EGG_RATE

  const loreClues = params.mode === 'lore' ? buildLoreClues(bankEntry, params.loreSource) : []

  questionCounter += 1
  const uid = `quiz-${questionCounter}-${Date.now().toString(36)}-${params.mode}-${answer.id}`

  return {
    uid,
    mode: params.mode,
    answer,
    bankEntry,
    options,
    cryDifficulty: params.cryDifficulty,
    isShinyEasterEgg,
    loreClues,
  }
}

function isAsciiAlphaNum(ch: string | undefined): boolean {
  if (!ch) return false
  const code = ch.charCodeAt(0)
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122)
  )
}

function hasAsciiLetter(text: string): boolean {
  return /[A-Za-z]/.test(text)
}

export function segmentMaskedText(text: string, masks: QuizMaskToken[]): TextSegment[] {
  if (!text) return []
  if (!Array.isArray(masks) || masks.length === 0) {
    return [{ text }]
  }

  // 去重并按词长降序排序，同词优先保留 'self' 遮罩级别
  const deduped = new Map<string, QuizMaskToken>()
  for (const token of masks) {
    if (!token || typeof token.term !== 'string') continue
    const term = token.term.trim()
    if (!term) continue
    const key = hasAsciiLetter(term) ? term.toLowerCase() : term
    const existing = deduped.get(key)
    if (!existing || (existing.kind !== 'self' && token.kind === 'self')) {
      deduped.set(key, { term, kind: token.kind === 'evolution' ? 'evolution' : 'self' })
    }
  }

  if (deduped.size === 0) {
    return [{ text }]
  }

  const orderedMasks = Array.from(deduped.values()).sort((a, b) => {
    if (b.term.length !== a.term.length) return b.term.length - a.term.length
    if (a.kind === b.kind) return 0
    return a.kind === 'self' ? -1 : 1
  })

  const occupied = new Uint8Array(text.length)
  const spans: Array<{ start: number; end: number; kind: 'self' | 'evolution' }> = []
  const lowerText = text.toLowerCase()

  for (const token of orderedMasks) {
    const asciiMode = hasAsciiLetter(token.term)
    const haystack = asciiMode ? lowerText : text
    const needle = asciiMode ? token.term.toLowerCase() : token.term
    const needleLen = needle.length
    const checkStartBoundary = asciiMode && isAsciiAlphaNum(needle[0])
    const checkEndBoundary = asciiMode && isAsciiAlphaNum(needle[needleLen - 1])

    let searchFrom = 0
    while (searchFrom <= haystack.length - needleLen) {
      const idx = haystack.indexOf(needle, searchFrom)
      if (idx === -1) break
      const end = idx + needleLen

      const boundaryOk =
        (!checkStartBoundary || !isAsciiAlphaNum(text[idx - 1])) &&
        (!checkEndBoundary || !isAsciiAlphaNum(text[end]))

      if (boundaryOk) {
        let overlaps = false
        for (let pos = idx; pos < end; pos += 1) {
          if (occupied[pos] !== 0) {
            overlaps = true
            break
          }
        }
        if (!overlaps) {
          for (let pos = idx; pos < end; pos += 1) {
            occupied[pos] = 1
          }
          spans.push({ start: idx, end, kind: token.kind })
          searchFrom = end
          continue
        }
      }

      searchFrom = idx + 1
    }
  }

  if (spans.length === 0) {
    return [{ text }]
  }

  spans.sort((a, b) => a.start - b.start)

  const segments: TextSegment[] = []
  let cursor = 0

  for (const span of spans) {
    if (span.start > cursor) {
      segments.push({ text: text.slice(cursor, span.start) })
    }
    segments.push({
      text: text.slice(span.start, span.end),
      maskKind: span.kind,
    })
    cursor = span.end
  }

  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor) })
  }

  return segments
}

function compactName(raw: string): string {
  return raw.toLowerCase().replace(/[\s\u3000·・•\-'.:：♀♂]/g, '')
}

function scoreNameMatch(rawName: string | undefined, query: string, compactQuery: string): number {
  if (!rawName) return Number.POSITIVE_INFINITY
  const normalized = rawName.trim().toLowerCase()
  if (!normalized) return Number.POSITIVE_INFINITY

  if (normalized === query) return 0
  if (normalized.startsWith(query)) return 2
  if (normalized.includes(query)) return 4

  if (compactQuery) {
    const compacted = compactName(normalized)
    if (compacted === compactQuery) return 1
    if (compacted.startsWith(compactQuery)) return 3
    if (compacted.includes(compactQuery)) return 5
  }

  return Number.POSITIVE_INFINITY
}

export function searchPokemonCandidates(
  query: string,
  items: PokemonIndexItem[],
  limit = 8,
): PokemonIndexItem[] {
  const normalizedQuery = query.trim().toLowerCase()
  if (!normalizedQuery || limit <= 0 || !Array.isArray(items) || items.length === 0) {
    return []
  }

  const compactQuery = compactName(normalizedQuery)
  const scored: Array<{ item: PokemonIndexItem; score: number; nameLen: number }> = []

  for (const item of items) {
    // 仅匹配三语名称（中文 / 英文 / 日文），避免编号匹配泄露提示信息
    const zhScore = scoreNameMatch(item.nameZh, normalizedQuery, compactQuery)
    const enScore = scoreNameMatch(item.nameEn, normalizedQuery, compactQuery)
    const jaScore = scoreNameMatch(item.nameJa, normalizedQuery, compactQuery)

    const bestScore = Math.min(zhScore, enScore + 0.1, jaScore + 0.2)
    if (!Number.isFinite(bestScore)) continue

    scored.push({
      item,
      score: bestScore,
      nameLen: item.nameZh.length,
    })
  }

  scored.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score
    if (a.nameLen !== b.nameLen) return a.nameLen - b.nameLen
    return a.item.id - b.item.id
  })

  return scored.slice(0, limit).map((entry) => entry.item)
}
