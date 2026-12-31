import type {
  WikiArticle,
  WikiArticlesDataset,
  WikiCategoryId,
  WikiCategoryMeta,
  WikiDifficulty,
  WikiIndexDataset,
  WikiIndexEntry,
  WikiVisualBlock,
} from '../types/wiki.ts'
import { normalizeZhKey } from './dataLoader.ts'
import { matchPinyinScore } from './pinyinMatch.ts'

export const WIKI_CATEGORIES: readonly WikiCategoryMeta[] = [
  {
    id: 'basics-types',
    shortLabel: '基础与属性',
    title: '基础与属性',
    subtitle: '属性相克、本系加成、隐藏特性与形态分类的核心规则',
    expectedCount: 7,
    accentClass:
      'text-sky-700 bg-sky-50 border-sky-200/80 dark:text-sky-300 dark:bg-sky-500/15 dark:border-sky-400/30',
  },
  {
    id: 'stats-growth',
    shortLabel: '能力与养成',
    title: '能力与养成',
    subtitle: '种族值、个体值、努力值、性格修正与能力计算方法',
    expectedCount: 8,
    accentClass:
      'text-emerald-700 bg-emerald-50 border-emerald-200/80 dark:text-emerald-300 dark:bg-emerald-500/15 dark:border-emerald-400/30',
  },
  {
    id: 'moves-damage',
    shortLabel: '招式与伤害',
    title: '招式与伤害',
    subtitle: '伤害结算、优先度阶梯、击中要害与招式判定标签',
    expectedCount: 11,
    accentClass:
      'text-rose-700 bg-rose-50 border-rose-200/80 dark:text-rose-300 dark:bg-rose-500/15 dark:border-rose-400/30',
  },
  {
    id: 'battle-field',
    shortLabel: '对战与场控',
    title: '对战与场控',
    subtitle: '回合行动顺序、天气场地、入场障碍与异常状态机制',
    expectedCount: 10,
    accentClass:
      'text-amber-700 bg-amber-50 border-amber-200/80 dark:text-amber-300 dark:bg-amber-500/15 dark:border-amber-400/30',
  },
  {
    id: 'breeding-special',
    shortLabel: '培育与捕捉',
    title: '培育、捕捉与特殊体系',
    subtitle: '孵蛋遗传、捕获率公式、异色概率与世代特殊机制',
    expectedCount: 8,
    accentClass:
      'text-violet-700 bg-violet-50 border-violet-200/80 dark:text-violet-300 dark:bg-violet-500/15 dark:border-violet-400/30',
  },
] as const

const CATEGORY_MAP = new Map<WikiCategoryId, WikiCategoryMeta>(
  WIKI_CATEGORIES.map((meta) => [meta.id, meta]),
)

export function getWikiCategoryMeta(id: WikiCategoryId): WikiCategoryMeta {
  return CATEGORY_MAP.get(id) ?? WIKI_CATEGORIES[0]
}

let indexCache: WikiIndexDataset | null = null
let indexPromise: Promise<WikiIndexDataset> | null = null
let articlesCache: WikiArticlesDataset | null = null
let articlesPromise: Promise<WikiArticlesDataset> | null = null

async function fetchWikiJson<T>(url: string, label: string): Promise<T> {
  const res = await fetch(url, { headers: { Accept: 'application/json' } })
  const contentType = res.headers.get('content-type') ?? ''
  if (!res.ok) {
    throw new Error(`${label}暂未就绪（HTTP ${res.status}），请确认离线百科数据已生成。`)
  }
  if (!contentType.includes('json')) {
    throw new Error(`${label}返回了非 JSON 内容，请确认离线百科数据文件完整。`)
  }
  return (await res.json()) as T
}

export function getCachedWikiIndex(): WikiIndexDataset | null {
  return indexCache
}

export async function loadWikiIndex(force = false): Promise<WikiIndexDataset> {
  if (!force && indexCache) return indexCache
  if (!force && indexPromise) return indexPromise

  indexPromise = fetchWikiJson<WikiIndexDataset>('/data/wiki-index.json', '知识百科索引数据')
    .then((data) => {
      if (!data || !Array.isArray(data.items) || !data.categoryCounts) {
        throw new Error('知识百科索引数据格式异常。')
      }
      indexCache = data
      return data
    })
    .catch((err) => {
      indexPromise = null
      throw err
    })

  return indexPromise
}

export function getCachedWikiArticles(): WikiArticlesDataset | null {
  return articlesCache
}

export async function loadWikiArticles(force = false): Promise<WikiArticlesDataset> {
  if (!force && articlesCache) return articlesCache
  if (!force && articlesPromise) return articlesPromise

  articlesPromise = fetchWikiJson<WikiArticlesDataset>(
    '/data/wiki-articles.json',
    '知识百科详情数据',
  )
    .then((data) => {
      if (!data || typeof data.articles !== 'object' || data.articles === null) {
        throw new Error('知识百科详情数据格式异常。')
      }
      articlesCache = data
      return data
    })
    .catch((err) => {
      articlesPromise = null
      throw err
    })

  return articlesPromise
}

export async function getWikiArticleBySlug(slug: string): Promise<WikiArticle | null> {
  const clean = (slug ?? '').trim()
  if (!clean) return null
  const dataset = await loadWikiArticles()
  return dataset.articles[clean] ?? null
}

export interface WikiSearchOptions {
  category?: WikiCategoryId | 'all'
  difficulty?: WikiDifficulty | 'all'
  featuredOnly?: boolean
  blockKind?: WikiVisualBlock['kind'] | 'all'
  limit?: number
}

function compactAscii(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function scoreWikiEntry(
  entry: WikiIndexEntry,
  rawQuery: string,
  normQuery: string,
  asciiQuery: string,
): number {
  let score = 0

  const titleNorm = normalizeZhKey(entry.title)
  if (normQuery && titleNorm === normQuery) score = Math.max(score, 120)
  else if (normQuery && titleNorm.startsWith(normQuery)) score = Math.max(score, 96)
  else if (normQuery && titleNorm.includes(normQuery)) score = Math.max(score, 76)

  const titlePy = matchPinyinScore(rawQuery, entry.title)
  if (titlePy >= 40) score = Math.max(score, Math.round(titlePy * 0.85))

  for (const alias of entry.aliases) {
    const aliasNorm = normalizeZhKey(alias)
    if (normQuery && aliasNorm === normQuery) score = Math.max(score, 108)
    else if (normQuery && aliasNorm.startsWith(normQuery)) score = Math.max(score, 88)
    else if (normQuery && aliasNorm.includes(normQuery)) score = Math.max(score, 68)

    const aliasPy = matchPinyinScore(rawQuery, alias)
    if (aliasPy >= 40) score = Math.max(score, Math.round(aliasPy * 0.78))
  }

  const enNorm = compactAscii(entry.nameEn)
  if (asciiQuery && enNorm) {
    if (enNorm === asciiQuery) score = Math.max(score, 105)
    else if (enNorm.startsWith(asciiQuery)) score = Math.max(score, 84)
    else if (enNorm.includes(asciiQuery)) score = Math.max(score, 64)
  }

  if (asciiQuery && Array.isArray(entry.pinyinHints)) {
    for (const hint of entry.pinyinHints) {
      const hintNorm = compactAscii(hint)
      if (!hintNorm) continue
      if (hintNorm === asciiQuery) score = Math.max(score, 94)
      else if (hintNorm.startsWith(asciiQuery)) score = Math.max(score, 78)
      else if (hintNorm.includes(asciiQuery)) score = Math.max(score, 58)
    }
  }

  for (const kw of entry.searchKeywords) {
    const kwNorm = normalizeZhKey(kw)
    if (normQuery && kwNorm === normQuery) score = Math.max(score, 72)
    else if (normQuery && kwNorm.startsWith(normQuery)) score = Math.max(score, 56)
    else if (normQuery && kwNorm.includes(normQuery)) score = Math.max(score, 42)

    const kwPy = matchPinyinScore(rawQuery, kw)
    if (kwPy >= 60) score = Math.max(score, Math.round(kwPy * 0.55))
  }

  if (normQuery && normalizeZhKey(entry.tldr).includes(normQuery)) {
    score = Math.max(score, 28)
  }

  return score
}

/**
 * 知识百科轻量搜索与筛选：结合简繁归一化、英文名、拼音提示与拼音匹配打分。
 */
export function searchWikiIndex(
  entries: readonly WikiIndexEntry[],
  query: string,
  options: WikiSearchOptions = {},
): WikiIndexEntry[] {
  const {
    category = 'all',
    difficulty = 'all',
    featuredOnly = false,
    blockKind = 'all',
    limit,
  } = options

  const filtered = entries.filter((entry) => {
    if (category !== 'all' && entry.category !== category) return false
    if (difficulty !== 'all' && entry.difficulty !== difficulty) return false
    if (featuredOnly && !entry.featured) return false
    if (blockKind !== 'all' && !entry.visualBlockKinds.includes(blockKind)) return false
    return true
  })

  const rawQuery = (query ?? '').trim()
  const safeLimit =
    typeof limit === 'number' && Number.isFinite(limit) && limit > 0
      ? Math.floor(limit)
      : undefined

  if (!rawQuery) {
    return safeLimit ? filtered.slice(0, safeLimit) : filtered
  }

  const normQuery = normalizeZhKey(rawQuery)
  const asciiQuery = /^[a-z0-9\s\-_']+$/i.test(rawQuery) ? compactAscii(rawQuery) : ''

  const scored: Array<{ entry: WikiIndexEntry; score: number; order: number }> = []
  for (let i = 0; i < filtered.length; i += 1) {
    const entry = filtered[i]
    const score = scoreWikiEntry(entry, rawQuery, normQuery, asciiQuery)
    if (score > 0) {
      scored.push({ entry, score, order: i })
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    if (Boolean(b.entry.featured) !== Boolean(a.entry.featured)) {
      return b.entry.featured ? 1 : -1
    }
    return a.order - b.order
  })

  const result = scored.map((item) => item.entry)
  return safeLimit ? result.slice(0, safeLimit) : result
}
