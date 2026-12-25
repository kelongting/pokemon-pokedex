import type { PokemonIndexItem } from '@/types/pokemon'

export type QuizMode = 'silhouette' | 'cry' | 'lore'

export type QuizInputMode = 'choice' | 'typing'

export type QuizCryDifficulty = 'latest' | 'legacy'

export type QuizLoreSource = 'mixed' | 'trivia' | 'flavor'

export interface QuizMaskToken {
  term: string
  kind: 'self' | 'evolution'
}

export interface QuizTriviaEntry {
  text: string
  masks: QuizMaskToken[]
}

export interface QuizFlavorEntry {
  gen: number
  text: string
  masks: QuizMaskToken[]
}

export interface QuizBankEntry {
  id: number
  paddedId: string
  generation: number
  category: string
  height: string
  weight: string
  abilities: string[]
  hasLegacyCry: boolean
  trivia: QuizTriviaEntry[]
  flavors: QuizFlavorEntry[]
}

export interface QuizBankFile {
  version: number
  generatedAt: string
  totalPokemon: number
  triviaPokemonCount: number
  triviaEntryCount: number
  flavorEntryCount: number
  legacyCryMaxId: number
  entries: Record<string, QuizBankEntry>
}

export interface QuizLoreClue {
  kind: 'trivia' | 'flavor' | 'profile' | 'silhouette'
  label: string
  text?: string
  masks?: QuizMaskToken[]
  gen?: number
  profile?: {
    category: string
    height: string
    weight: string
    abilities: string[]
  }
}

export interface QuizQuestion {
  uid: string
  mode: QuizMode
  answer: PokemonIndexItem
  bankEntry: QuizBankEntry
  options: PokemonIndexItem[]
  cryDifficulty: QuizCryDifficulty
  isShinyEasterEgg: boolean
  loreClues: QuizLoreClue[]
}

export interface QuizScopeStats {
  bestStreak: number
  currentStreak: number
  totalPlayed: number
  totalCorrect: number
  perfectCorrect: number
  shinyEncountered: number
  updatedAt: string | null
}

export interface QuizStatsStore {
  version: 1
  byMode: Record<QuizMode, Record<string, QuizScopeStats>>
}

export interface QuizPreferences {
  generations: number[]
  inputMode: QuizInputMode
  cryDifficulty: QuizCryDifficulty
  loreSource: QuizLoreSource
}
