export type WikiCategoryId =
  | 'basics-types'
  | 'stats-growth'
  | 'moves-damage'
  | 'battle-field'
  | 'breeding-special'

export interface WikiCategoryMeta {
  id: WikiCategoryId
  shortLabel: string
  title: string
  subtitle: string
  expectedCount: number
  accentClass: string
}

export type WikiDifficulty = '入门' | '进阶' | '对战实战'

export type WikiEntityLink =
  | { kind: 'ability'; label: string; nameZh: string }
  | { kind: 'move'; label: string; nameZh: string }
  | { kind: 'item'; label: string; nameZh: string }
  | { kind: 'pokemon'; label: string; pokemonId: number; formKey?: string }
  | { kind: 'location'; label: string; locationId: string }
  | { kind: 'nature-dialog'; label: string; selectedNature?: string }
  | { kind: 'wiki'; label: string; slug: string }
  | { kind: 'route'; label: string; to: string }

export interface WikiMetricChip {
  label: string
  value: string
  hint?: string
  tone?: 'accent' | 'positive' | 'warning' | 'neutral'
}

export interface WikiQuickExample {
  badge?: string
  scene: string
  effect: string
}

export interface WikiCorePoint {
  heading: string
  detail: string
  ruleOfThumb?: string
}

export interface WikiDeepNote {
  title: string
  detail: string
}

export type WikiVisualBlock =
  | {
      kind: 'table'
      title: string
      intro?: string
      columns: string[]
      rows: string[][]
      compactRowIndices?: number[]
      highlightRowIndex?: number
      footnote?: string
    }
  | {
      kind: 'ladder'
      title: string
      intro?: string
      tiers: Array<{
        badge: string
        label: string
        examples: string[]
        tone?: 'high' | 'mid' | 'zero' | 'low'
      }>
      footnote?: string
    }
  | {
      kind: 'compare'
      title: string
      intro?: string
      items: Array<{
        heading: string
        badge?: string
        points: string[]
      }>
      footnote?: string
    }
  | {
      kind: 'formula'
      title: string
      plainSummary?: string
      expression: string
      variables: Array<{ symbol: string; meaning: string }>
      note?: string
    }
  | {
      kind: 'flow'
      title: string
      intro?: string
      steps: Array<{ order: string; title: string; detail: string }>
      footnote?: string
    }

export interface WikiPracticalCase {
  tag: string
  title: string
  summary: string
  entities?: WikiEntityLink[]
}

export interface WikiMythItem {
  myth: string
  truth: string
}

export interface WikiGenChange {
  generation: string
  change: string
}

export interface WikiCitation {
  title: string
  section?: string
  permalink: string
  archiveDate: string
}

export interface WikiArticle {
  id: string
  title: string
  subtitle?: string
  nameJa: string
  nameEn: string
  aliases: string[]
  pinyinHints?: string[]
  category: WikiCategoryId
  difficulty: WikiDifficulty
  featured?: boolean
  ruleBaseline: string
  introducedGen: number
  tldr: string
  quickExamples?: WikiQuickExample[]
  mentalModel?: string
  keyMetrics: WikiMetricChip[]
  coreSummary: Array<string | WikiCorePoint>
  visualBlocks: WikiVisualBlock[]
  practicalCases: WikiPracticalCase[]
  mythsAndExceptions: WikiMythItem[]
  deepNotes?: WikiDeepNote[]
  genChanges: WikiGenChange[]
  relatedEntities: WikiEntityLink[]
  relatedArticleIds: string[]
  citations: WikiCitation[]
}

export interface WikiIndexEntry {
  id: string
  title: string
  nameEn: string
  aliases: string[]
  pinyinHints?: string[]
  category: WikiCategoryId
  difficulty: WikiDifficulty
  featured?: boolean
  ruleBaseline: string
  tldr: string
  keyMetrics: WikiMetricChip[]
  visualBlockKinds: Array<WikiVisualBlock['kind']>
  hasGenChanges: boolean
  citationCount: number
  searchKeywords: string[]
}

export interface WikiIndexDataset {
  version: number
  archiveDate: string
  totalCount: number
  categoryCounts: Record<WikiCategoryId, number>
  items: WikiIndexEntry[]
}

export interface WikiArticlesDataset {
  version: number
  archiveDate: string
  totalCount: number
  categoryCounts: Record<WikiCategoryId, number>
  articles: Record<string, WikiArticle>
}
