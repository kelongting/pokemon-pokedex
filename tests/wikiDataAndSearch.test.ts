import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'

import { NAV_COMMAND_ITEMS, NAV_ENTRIES, resolveRouteLocation } from '../src/config/navigation.ts'
import {
  clearEncyclopediaHistory,
  getEncyclopediaHistorySnapshot,
  parseResumeDialogState,
  peekEncyclopediaHistory,
  popEncyclopediaHistory,
  pushEncyclopediaHistory,
} from '../src/lib/encyclopediaBridge.ts'
import { searchWikiIndex } from '../src/lib/wikiLoader.ts'
import type {
  WikiArticlesDataset,
  WikiCategoryId,
  WikiEntityLink,
  WikiIndexDataset,
  WikiVisualBlock,
} from '../src/types/wiki.ts'

const ROOT = path.resolve(import.meta.dirname, '..')
const DATA_DIR = path.join(ROOT, 'public', 'data')

const EXPECTED_ARCHIVE_DATE = '2026-09'
const EXPECTED_TOTAL = 44
const EXPECTED_CATEGORY_COUNTS: Record<WikiCategoryId, number> = {
  'basics-types': 7,
  'stats-growth': 8,
  'moves-damage': 11,
  'battle-field': 10,
  'breeding-special': 8,
}
const VALID_DIFFICULTIES = new Set(['入门', '进阶', '对战实战'])
const VALID_METRIC_TONES = new Set(['accent', 'positive', 'warning', 'neutral'])
const VALID_LADDER_TONES = new Set(['high', 'mid', 'zero', 'low'])
const VALID_ROUTE_PREFIXES = [
  '/',
  '/pokemon/',
  '/compare',
  '/battle',
  '/moves',
  '/abilities',
  '/items',
  '/maps',
  '/evolutions',
  '/breeding',
  '/collection',
  '/catch',
  '/quiz',
  '/wiki',
]
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/
const FORBIDDEN_MISTRANSLATIONS = [
  '保护护垫',
  '老千骰子',
  '专家带',
  '长驱直入',
  '喉咙喷雾',
] as const
const FORBIDDEN_EDITORIAL_PHRASES = [
  '合并“威力”',
  '百科道具页首段',
  '口径辨析',
] as const
const FORBIDDEN_METRIC_FORMULA_RE = /\b2\s*\/\s*2\b|\b3\s*\/\s*3\b|0\.8\^n|F\s*>\s*255|2732\s*\/\s*4096|\bmod\s+[56]\b|4\s*\+\s*8n/i

function isWikiCorePoint(val: unknown): val is { heading: string; detail: string; ruleOfThumb?: string } {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false
  const candidate = val as Record<string, unknown>
  if (!isNonEmptyString(candidate.heading) || !isNonEmptyString(candidate.detail)) return false
  if (candidate.ruleOfThumb !== undefined && !isNonEmptyString(candidate.ruleOfThumb)) return false
  return true
}

function readJson<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T
}

function isNonEmptyString(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0
}

function isValidRouteTo(to: string): boolean {
  if (!isNonEmptyString(to) || !to.startsWith('/')) return false
  const pathname = to.split(/[?#]/, 1)[0]
  if (pathname === '/') return true
  if (pathname.startsWith('/pokemon/')) {
    return /^\/pokemon\/\d+(?:\/.*)?$/.test(pathname)
  }
  return VALID_ROUTE_PREFIXES.some((prefix) => {
    if (prefix === '/' || prefix === '/pokemon/') return false
    return pathname === prefix || pathname.startsWith(`${prefix}/`)
  })
}

function collectForbiddenHits(value: unknown, fieldPath: string, hits: string[]): void {
  if (typeof value === 'string') {
    for (const term of FORBIDDEN_MISTRANSLATIONS) {
      if (value.includes(term)) {
        hits.push(`${fieldPath}: ${term}`)
      }
    }
    return
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      collectForbiddenHits(value[i], `${fieldPath}[${i}]`, hits)
    }
    return
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      collectForbiddenHits(v, `${fieldPath}.${k}`, hits)
    }
  }
}

function assertVisualBlock(block: WikiVisualBlock, context: string): void {
  assert.ok(isNonEmptyString(block.title), `${context}.title 不能为空`)
  switch (block.kind) {
    case 'table':
      assert.ok(
        Array.isArray(block.columns) && block.columns.length > 0 && block.columns.every(isNonEmptyString),
        `${context}.columns 须为非空字符串数组`,
      )
      assert.ok(Array.isArray(block.rows) && block.rows.length > 0, `${context}.rows 须为非空二维数组`)
      for (const [r, row] of block.rows.entries()) {
        assert.equal(row.length, block.columns.length, `${context}.rows[${r}] 列数不匹配`)
        assert.ok(row.every((cell) => typeof cell === 'string'), `${context}.rows[${r}] 单元格须为字符串`)
      }
      if (block.compactRowIndices !== undefined) {
        assert.ok(Array.isArray(block.compactRowIndices), `${context}.compactRowIndices 须为数组`)
        const seenRows = new Set<number>()
        for (const [idxPos, rowIdx] of block.compactRowIndices.entries()) {
          assert.ok(
            Number.isInteger(rowIdx) && rowIdx >= 0 && rowIdx < block.rows.length,
            `${context}.compactRowIndices[${idxPos}] 越界或非整数: ${rowIdx} (rows.length=${block.rows.length})`,
          )
          assert.ok(!seenRows.has(rowIdx), `${context}.compactRowIndices 存在重复行号: ${rowIdx}`)
          seenRows.add(rowIdx)
        }
      }
      if (block.highlightRowIndex !== undefined) {
        assert.ok(
          Number.isInteger(block.highlightRowIndex) &&
            block.highlightRowIndex >= 0 &&
            block.highlightRowIndex < block.rows.length,
          `${context}.highlightRowIndex 越界或非整数: ${block.highlightRowIndex} (rows.length=${block.rows.length})`,
        )
      }
      break
    case 'ladder':
      assert.ok(Array.isArray(block.tiers) && block.tiers.length > 0, `${context}.tiers 须为非空数组`)
      for (const [t, tier] of block.tiers.entries()) {
        assert.ok(isNonEmptyString(tier.badge) && isNonEmptyString(tier.label), `${context}.tiers[${t}] 缺 badge/label`)
        assert.ok(Array.isArray(tier.examples), `${context}.tiers[${t}].examples 须为数组`)
        if (tier.tone !== undefined) {
          assert.ok(VALID_LADDER_TONES.has(tier.tone), `${context}.tiers[${t}].tone 非法: ${tier.tone}`)
        }
      }
      break
    case 'compare':
      assert.ok(Array.isArray(block.items) && block.items.length > 0, `${context}.items 须为非空数组`)
      for (const [c, item] of block.items.entries()) {
        assert.ok(isNonEmptyString(item.heading), `${context}.items[${c}].heading 不能为空`)
        assert.ok(
          Array.isArray(item.points) && item.points.length > 0 && item.points.every(isNonEmptyString),
          `${context}.items[${c}].points 须为非空字符串数组`,
        )
      }
      break
    case 'formula':
      assert.ok(isNonEmptyString(block.plainSummary), `${context}.plainSummary 不能为空`)
      assert.ok(isNonEmptyString(block.expression), `${context}.expression 不能为空`)
      assert.ok(Array.isArray(block.variables) && block.variables.length > 0, `${context}.variables 须为非空数组`)
      for (const [v, variable] of block.variables.entries()) {
        assert.ok(
          isNonEmptyString(variable.symbol) && isNonEmptyString(variable.meaning),
          `${context}.variables[${v}] 缺 symbol/meaning`,
        )
      }
      break
    case 'flow':
      assert.ok(Array.isArray(block.steps) && block.steps.length > 0, `${context}.steps 须为非空数组`)
      for (const [s, step] of block.steps.entries()) {
        assert.ok(
          isNonEmptyString(step.order) && isNonEmptyString(step.title) && isNonEmptyString(step.detail),
          `${context}.steps[${s}] 缺 order/title/detail`,
        )
      }
      break
    default:
      assert.fail(`${context}.kind 非法: ${String((block as { kind?: unknown }).kind)}`)
  }
}

const articlesPath = path.join(DATA_DIR, 'wiki-articles.json')
const indexPath = path.join(DATA_DIR, 'wiki-index.json')
const articlesData = readJson<WikiArticlesDataset>(articlesPath)
const indexData = readJson<WikiIndexDataset>(indexPath)
const articleIds = Object.keys(articlesData.articles)
const articleIdSet = new Set(articleIds)

describe('知识百科数据契约（wiki-articles + wiki-index）', () => {
  it('数量、5 大分类计数、featured 与双文件一致性达标', () => {
    assert.ok(fs.existsSync(articlesPath), '缺少 public/data/wiki-articles.json')
    assert.ok(fs.existsSync(indexPath), '缺少 public/data/wiki-index.json')

    const indexBytes = fs.statSync(indexPath).size
    const articlesBytes = fs.statSync(articlesPath).size
    assert.ok(indexBytes > 0 && indexBytes <= 150 * 1024, `wiki-index.json 体积超出预期: ${(indexBytes / 1024).toFixed(1)} KB`)
    assert.ok(articlesBytes > 0 && articlesBytes <= 1024 * 1024, `wiki-articles.json 体积超出预期: ${(articlesBytes / 1024).toFixed(1)} KB`)

    assert.equal(articlesData.version, 1)
    assert.equal(indexData.version, 1)
    assert.equal(articlesData.archiveDate, EXPECTED_ARCHIVE_DATE)
    assert.equal(indexData.archiveDate, EXPECTED_ARCHIVE_DATE)
    assert.equal(articlesData.totalCount, EXPECTED_TOTAL)
    assert.equal(indexData.totalCount, EXPECTED_TOTAL)
    assert.equal(articleIds.length, EXPECTED_TOTAL)
    assert.equal(indexData.items.length, EXPECTED_TOTAL)
    assert.deepEqual(articlesData.categoryCounts, EXPECTED_CATEGORY_COUNTS)
    assert.deepEqual(indexData.categoryCounts, EXPECTED_CATEGORY_COUNTS)

    const actualCounts: Record<WikiCategoryId, number> = {
      'basics-types': 0,
      'stats-growth': 0,
      'moves-damage': 0,
      'battle-field': 0,
      'breeding-special': 0,
    }
    const seenIndexIds = new Set<string>()
    for (const item of indexData.items) {
      assert.match(item.id, SLUG_RE, `索引非法 slug: ${item.id}`)
      assert.ok(!seenIndexIds.has(item.id), `索引重复 slug: ${item.id}`)
      seenIndexIds.add(item.id)

      const full = articlesData.articles[item.id]
      assert.ok(full, `索引条目在详情库中缺失: ${item.id}`)
      actualCounts[item.category] += 1

      assert.equal(item.title, full.title, `[${item.id}] title 不一致`)
      assert.equal(item.nameEn, full.nameEn, `[${item.id}] nameEn 不一致`)
      assert.deepEqual(item.aliases, full.aliases, `[${item.id}] aliases 不一致`)
      assert.equal(item.category, full.category, `[${item.id}] category 不一致`)
      assert.equal(item.difficulty, full.difficulty, `[${item.id}] difficulty 不一致`)
      assert.equal(Boolean(item.featured), Boolean(full.featured), `[${item.id}] featured 不一致`)
      assert.equal(item.ruleBaseline, full.ruleBaseline, `[${item.id}] ruleBaseline 不一致`)
      assert.equal(item.tldr, full.tldr, `[${item.id}] tldr 不一致`)
      assert.deepEqual(item.keyMetrics, full.keyMetrics, `[${item.id}] keyMetrics 不一致`)
      assert.deepEqual(
        item.visualBlockKinds,
        Array.from(new Set(full.visualBlocks.map((b) => b.kind))),
        `[${item.id}] visualBlockKinds 不一致`,
      )
      assert.equal(item.hasGenChanges, full.genChanges.length > 0, `[${item.id}] hasGenChanges 不一致`)
      assert.equal(item.citationCount, full.citations.length, `[${item.id}] citationCount 不一致`)
      assert.ok(
        Array.isArray(item.searchKeywords) && item.searchKeywords.length > 0 && item.searchKeywords.every(isNonEmptyString),
        `[${item.id}] searchKeywords 须为非空字符串数组`,
      )
    }

    assert.deepEqual(actualCounts, EXPECTED_CATEGORY_COUNTS)
    assert.equal(seenIndexIds.size, articleIds.length)

    // featured 列表存在、数量合理且覆盖全部 5 个分类
    const featuredItems = indexData.items.filter((item) => item.featured)
    assert.ok(
      featuredItems.length >= 5 && featuredItems.length <= 16,
      `featured 词条数量不合理: ${featuredItems.length}`,
    )
    const featuredCategories = new Set(featuredItems.map((item) => item.category))
    for (const cat of Object.keys(EXPECTED_CATEGORY_COUNTS) as WikiCategoryId[]) {
      assert.ok(featuredCategories.has(cat), `featured 缺少分类代表词条: ${cat}`)
    }
  })

  it('全部 44 篇词条必填字段、结构块与归档出处完整达标', () => {
    for (const [key, article] of Object.entries(articlesData.articles)) {
      assert.equal(article.id, key, `对象键与 article.id 不一致: ${key}`)
      assert.match(article.id, SLUG_RE, `非法 slug: ${article.id}`)

      for (const field of ['title', 'nameJa', 'nameEn', 'ruleBaseline', 'tldr'] as const) {
        assert.ok(isNonEmptyString(article[field]), `[${key}] 缺少必填字段 ${field}`)
      }
      assert.ok(
        Array.isArray(article.aliases) && article.aliases.every(isNonEmptyString),
        `[${key}] aliases 须为非空字符串数组`,
      )
      assert.ok(VALID_DIFFICULTIES.has(article.difficulty), `[${key}] 非法难度: ${article.difficulty}`)
      assert.ok(
        Number.isInteger(article.introducedGen) && article.introducedGen >= 1 && article.introducedGen <= 9,
        `[${key}] introducedGen 超出 1–9: ${article.introducedGen}`,
      )

      assert.ok(
        Array.isArray(article.keyMetrics) && article.keyMetrics.length >= 3 && article.keyMetrics.length <= 4,
        `[${key}] keyMetrics 须为 3–4 条，实际 ${article.keyMetrics?.length}`,
      )
      for (const [i, metric] of article.keyMetrics.entries()) {
        assert.ok(isNonEmptyString(metric.label) && isNonEmptyString(metric.value), `[${key}] keyMetrics[${i}] 缺 label/value`)
        if (metric.tone !== undefined) {
          assert.ok(VALID_METRIC_TONES.has(metric.tone), `[${key}] keyMetrics[${i}].tone 非法: ${metric.tone}`)
        }
      }

      assert.ok(
        Array.isArray(article.coreSummary) &&
          article.coreSummary.length >= 2 &&
          article.coreSummary.length <= 4 &&
          article.coreSummary.every(isWikiCorePoint),
        `[${key}] coreSummary 须为 2–4 条结构化 WikiCorePoint 对象（含非空 heading 与 detail）`,
      )

      assert.ok(Array.isArray(article.visualBlocks) && article.visualBlocks.length >= 1, `[${key}] visualBlocks 至少 1 个`)
      for (const [i, block] of article.visualBlocks.entries()) {
        assertVisualBlock(block, `[${key}] visualBlocks[${i}]`)
      }

      assert.ok(Array.isArray(article.practicalCases) && article.practicalCases.length >= 2, `[${key}] practicalCases 至少 2 条`)
      for (const [i, pc] of article.practicalCases.entries()) {
        assert.ok(
          isNonEmptyString(pc.tag) && isNonEmptyString(pc.title) && isNonEmptyString(pc.summary),
          `[${key}] practicalCases[${i}] 缺 tag/title/summary`,
        )
      }

      assert.ok(
        Array.isArray(article.mythsAndExceptions) && article.mythsAndExceptions.length >= 2,
        `[${key}] mythsAndExceptions 至少 2 条`,
      )
      for (const [i, myth] of article.mythsAndExceptions.entries()) {
        assert.ok(isNonEmptyString(myth.myth) && isNonEmptyString(myth.truth), `[${key}] mythsAndExceptions[${i}] 缺 myth/truth`)
      }

      assert.ok(Array.isArray(article.genChanges) && article.genChanges.length >= 1, `[${key}] genChanges 至少 1 条`)
      for (const [i, gc] of article.genChanges.entries()) {
        assert.ok(isNonEmptyString(gc.generation) && isNonEmptyString(gc.change), `[${key}] genChanges[${i}] 缺 generation/change`)
      }

      assert.ok(Array.isArray(article.citations) && article.citations.length >= 1, `[${key}] citations 至少 1 条`)
      for (const [i, cit] of article.citations.entries()) {
        assert.ok(isNonEmptyString(cit.title), `[${key}] citations[${i}].title 不能为空`)
        assert.ok(
          isNonEmptyString(cit.permalink) && /^https?:\/\//.test(cit.permalink) && cit.permalink.includes('oldid='),
          `[${key}] citations[${i}].permalink 须含 oldid=: ${cit.permalink}`,
        )
        assert.equal(cit.archiveDate, EXPECTED_ARCHIVE_DATE, `[${key}] citations[${i}].archiveDate 须为 ${EXPECTED_ARCHIVE_DATE}`)
      }
    }
  })

  it('站内实体引用与关联词条 100% 零断链', () => {
    const abilitiesRaw = readJson<Array<{ nameZh: string }>>(path.join(DATA_DIR, 'abilities.json'))
    const movesRaw = readJson<Array<{ nameZh: string }>>(path.join(DATA_DIR, 'moves.json'))
    const itemsRaw = readJson<{ items: Array<{ nameZh: string }> }>(path.join(DATA_DIR, 'items.json'))
    const pokedexRaw = readJson<Array<{ id: number; regionalForms?: Array<{ formKey?: string }> }>>(
      path.join(DATA_DIR, 'pokedex-index.json'),
    )
    const locationsRaw = readJson<{ locations: Array<{ id: string }> }>(path.join(DATA_DIR, 'locations-index.json'))

    const abilities = new Set(abilitiesRaw.map((x) => x.nameZh))
    const moves = new Set(movesRaw.map((x) => x.nameZh))
    const items = new Set(itemsRaw.items.map((x) => x.nameZh))
    const locations = new Set(locationsRaw.locations.map((x) => x.id))
    const pokemonForms = new Map<number, Set<string>>()
    for (const mon of pokedexRaw) {
      const forms = new Set(['default'])
      for (const rf of mon.regionalForms ?? []) {
        if (rf.formKey) forms.add(rf.formKey)
      }
      pokemonForms.set(mon.id, forms)
    }

    const battleRosterPath = path.join(DATA_DIR, 'battle-roster.json')
    if (fs.existsSync(battleRosterPath)) {
      const roster = readJson<{ entries?: Array<{ id?: number; formKey?: string }> }>(battleRosterPath)
      for (const entry of roster.entries ?? []) {
        if (typeof entry.id === 'number' && isNonEmptyString(entry.formKey)) {
          pokemonForms.get(entry.id)?.add(entry.formKey)
        }
      }
    }

    let entityLinkCount = 0
    let wikiLinkCount = 0

    const checkLink = (link: WikiEntityLink, ctx: string): void => {
      entityLinkCount += 1
      assert.ok(isNonEmptyString(link.label), `${ctx}.label 不能为空`)
      switch (link.kind) {
        case 'ability':
          assert.ok(abilities.has(link.nameZh), `${ctx} 特性断链: ${link.nameZh}`)
          break
        case 'move':
          assert.ok(moves.has(link.nameZh), `${ctx} 招式断链: ${link.nameZh}`)
          break
        case 'item':
          assert.ok(items.has(link.nameZh), `${ctx} 道具断链: ${link.nameZh}`)
          break
        case 'pokemon': {
          const forms = pokemonForms.get(link.pokemonId)
          assert.ok(forms, `${ctx} 宝可梦断链: #${link.pokemonId}`)
          if (link.formKey !== undefined) {
            assert.ok(forms.has(link.formKey), `${ctx} 宝可梦形态断链: #${link.pokemonId}:${link.formKey}`)
          }
          break
        }
        case 'location':
          assert.ok(locations.has(link.locationId), `${ctx} 地点断链: ${link.locationId}`)
          break
        case 'nature-dialog':
          if (link.selectedNature !== undefined) {
            assert.ok(isNonEmptyString(link.selectedNature), `${ctx}.selectedNature 不能为空`)
          }
          break
        case 'wiki':
          wikiLinkCount += 1
          assert.ok(articleIdSet.has(link.slug), `${ctx} 百科 slug 断链: ${link.slug}`)
          break
        case 'route':
          assert.ok(isValidRouteTo(link.to), `${ctx} 非法站内路由: ${link.to}`)
          break
        default:
          assert.fail(`${ctx}.kind 非法: ${String((link as { kind?: unknown }).kind)}`)
      }
    }

    for (const [id, article] of Object.entries(articlesData.articles)) {
      for (const [i, link] of article.relatedEntities.entries()) {
        checkLink(link, `[${id}] relatedEntities[${i}]`)
      }
      for (const [i, pc] of article.practicalCases.entries()) {
        for (const [j, link] of (pc.entities ?? []).entries()) {
          checkLink(link, `[${id}] practicalCases[${i}].entities[${j}]`)
        }
      }
      assert.ok(Array.isArray(article.relatedArticleIds), `[${id}] relatedArticleIds 须为数组`)
      for (const relId of article.relatedArticleIds) {
        assert.notEqual(relId, id, `[${id}] relatedArticleIds 不能引用自身`)
        assert.ok(articleIdSet.has(relId), `[${id}] relatedArticleIds 断链: ${relId}`)
      }
    }

    assert.ok(entityLinkCount >= 100, `站内实体链接总量异常偏少: ${entityLinkCount}`)
    assert.ok(wikiLinkCount >= 1, '至少应存在 { kind: "wiki" } 词条内互链')
  })

  it('全库无禁用误译词', () => {
    const hits: string[] = []
    collectForbiddenHits(articlesData, 'wiki-articles', hits)
    collectForbiddenHits(indexData, 'wiki-index', hits)
    assert.deepEqual(hits, [], `命中禁用误译词:\n${hits.join('\n')}`)
  })

  it('全部 44 篇词条满足三阶大白话可读性硬断言', () => {
    assert.equal(articleIds.length, EXPECTED_TOTAL)
    let formulaCount = 0
    let tableCompactCount = 0
    let tableHighlightCount = 0
    let quickExampleTotal = 0

    for (const [id, article] of Object.entries(articlesData.articles)) {
      // 1) coreSummary 须全为结构化 WikiCorePoint 对象（非纯字符串）
      assert.ok(
        Array.isArray(article.coreSummary) && article.coreSummary.length >= 1,
        `[${id}] coreSummary 不能为空`,
      )
      for (const [i, item] of article.coreSummary.entries()) {
        assert.notEqual(typeof item, 'string', `[${id}] coreSummary[${i}] 仍为纯字符串`)
        assert.ok(isWikiCorePoint(item), `[${id}] coreSummary[${i}] 缺非空 heading 或 detail`)
      }

      // 2) quickExamples >= 1（每项含非空 scene 与 effect）且含非空 mentalModel
      assert.ok(
        Array.isArray(article.quickExamples) && article.quickExamples.length >= 1,
        `[${id}] quickExamples 至少 1 条`,
      )
      for (const [i, ex] of article.quickExamples.entries()) {
        assert.ok(
          isNonEmptyString(ex.scene) && isNonEmptyString(ex.effect),
          `[${id}] quickExamples[${i}] 缺非空 scene 或 effect`,
        )
        quickExampleTotal += 1
      }
      assert.ok(isNonEmptyString(article.mentalModel), `[${id}] mentalModel 不能为空`)

      // 3) formula 块须具非空 plainSummary；table 行号索引合法
      for (const [i, block] of article.visualBlocks.entries()) {
        if (block.kind === 'formula') {
          formulaCount += 1
          assert.ok(isNonEmptyString(block.plainSummary), `[${id}] visualBlocks[${i}].plainSummary 不能为空`)
        } else if (block.kind === 'table') {
          if (block.compactRowIndices !== undefined) {
            tableCompactCount += 1
            assert.ok(Array.isArray(block.compactRowIndices), `[${id}] visualBlocks[${i}].compactRowIndices 须为数组`)
            const seen = new Set<number>()
            for (const rowIdx of block.compactRowIndices) {
              assert.ok(
                Number.isInteger(rowIdx) && rowIdx >= 0 && rowIdx < block.rows.length,
                `[${id}] visualBlocks[${i}].compactRowIndices 越界或非整数: ${rowIdx}`,
              )
              assert.ok(!seen.has(rowIdx), `[${id}] visualBlocks[${i}].compactRowIndices 存在重复: ${rowIdx}`)
              seen.add(rowIdx)
            }
          }
          if (block.highlightRowIndex !== undefined) {
            tableHighlightCount += 1
            assert.ok(
              Number.isInteger(block.highlightRowIndex) &&
                block.highlightRowIndex >= 0 &&
                block.highlightRowIndex < block.rows.length,
              `[${id}] visualBlocks[${i}].highlightRowIndex 越界或非整数: ${block.highlightRowIndex}`,
            )
          }
        }
      }

      // 4) subtitle 与 tldr 不含内部编辑腔
      for (const field of ['subtitle', 'tldr'] as const) {
        const text = article[field]
        if (text === undefined) continue
        for (const phrase of FORBIDDEN_EDITORIAL_PHRASES) {
          assert.ok(!text.includes(phrase), `[${id}] ${field} 含内部编辑腔 "${phrase}": ${text}`)
        }
      }

      // 5) keyMetrics 不含原始公式中间项
      for (const [i, metric] of article.keyMetrics.entries()) {
        for (const subField of ['label', 'value', 'hint'] as const) {
          const text = metric[subField]
          if (typeof text !== 'string') continue
          assert.equal(
            FORBIDDEN_METRIC_FORMULA_RE.test(text),
            false,
            `[${id}] keyMetrics[${i}].${subField} 含原始公式中间项: ${text}`,
          )
        }
      }

      // 6) citations 全部保留 oldid= 与 archiveDate === '2026-09'
      assert.ok(Array.isArray(article.citations) && article.citations.length >= 1, `[${id}] citations 至少 1 条`)
      for (const [i, cit] of article.citations.entries()) {
        assert.ok(
          isNonEmptyString(cit.permalink) && cit.permalink.includes('oldid='),
          `[${id}] citations[${i}].permalink 须含 oldid=: ${cit.permalink}`,
        )
        assert.equal(cit.archiveDate, EXPECTED_ARCHIVE_DATE, `[${id}] citations[${i}].archiveDate 须为 ${EXPECTED_ARCHIVE_DATE}`)
      }
    }

    assert.ok(quickExampleTotal >= EXPECTED_TOTAL, `quickExamples 总数异常偏少: ${quickExampleTotal}`)
    assert.ok(formulaCount >= 1, '至少应存在 1 个 formula 块供校验')
    assert.ok(tableCompactCount + tableHighlightCount >= 1, '至少应存在 table compact/highlight 配置供校验')
  })
})

describe('searchWikiIndex 检索、兼容性与筛选', () => {
  const entries = indexData.items

  it('支持中文直搜、别名、英文缩写、繁体兼容与拼音匹配', () => {
    // 中文直搜
    assert.equal(searchWikiIndex(entries, '优先度')[0]?.id, 'priority')
    assert.equal(searchWikiIndex(entries, '隐藏特性')[0]?.id, 'hidden-ability')
    assert.equal(searchWikiIndex(entries, '属性一致加成')[0]?.id, 'stab')

    // 别名与英文缩写
    assert.equal(searchWikiIndex(entries, '梦特')[0]?.id, 'hidden-ability')
    assert.equal(searchWikiIndex(entries, 'STAB')[0]?.id, 'stab')
    assert.equal(searchWikiIndex(entries, 'stab')[0]?.id, 'stab')
    assert.equal(searchWikiIndex(entries, 'EV')[0]?.id, 'effort-values')
    assert.equal(searchWikiIndex(entries, 'IV')[0]?.id, 'individual-values')
    assert.equal(searchWikiIndex(entries, '努力值')[0]?.id, 'effort-values')
    assert.equal(searchWikiIndex(entries, '刷闪')[0]?.id, 'shiny-pokemon-hunting')

    // 繁体兼容（覆盖 normalizeZhKey 映射与日文原名命中）
    assert.equal(searchWikiIndex(entries, '優先度')[0]?.id, 'priority')
    assert.equal(searchWikiIndex(entries, '隱藏特性')[0]?.id, 'hidden-ability')
    assert.equal(searchWikiIndex(entries, '基礎點數')[0]?.id, 'effort-values')
    assert.equal(searchWikiIndex(entries, '種族值')[0]?.id, 'base-stats')
    assert.equal(searchWikiIndex(entries, '異色寶可夢')[0]?.id, 'shiny-pokemon-hunting')

    // 拼音首字母与全拼
    assert.equal(searchWikiIndex(entries, 'yxd')[0]?.id, 'priority')
    assert.equal(searchWikiIndex(entries, 'youxiandu')[0]?.id, 'priority')
    assert.equal(searchWikiIndex(entries, 'nlz')[0]?.id, 'effort-values')
    assert.equal(searchWikiIndex(entries, 'gtz')[0]?.id, 'individual-values')
    assert.equal(searchWikiIndex(entries, 'mt')[0]?.id, 'hidden-ability')
    assert.equal(searchWikiIndex(entries, 'shuashan')[0]?.id, 'shiny-pokemon-hunting')
  })

  it('支持分类、难度、featuredOnly、blockKind 与 limit 组合过滤', () => {
    assert.equal(searchWikiIndex(entries, '').length, EXPECTED_TOTAL)
    assert.equal(searchWikiIndex(entries, '', { limit: 5 }).length, 5)

    for (const [cat, expected] of Object.entries(EXPECTED_CATEGORY_COUNTS) as Array<[WikiCategoryId, number]>) {
      const hits = searchWikiIndex(entries, '', { category: cat })
      assert.equal(hits.length, expected, `分类 ${cat} 过滤数量不符`)
      assert.ok(hits.every((item) => item.category === cat))
    }

    const battleOnly = searchWikiIndex(entries, '', { difficulty: '对战实战' })
    assert.ok(battleOnly.length > 0 && battleOnly.every((item) => item.difficulty === '对战实战'))

    const featuredOnly = searchWikiIndex(entries, '', { featuredOnly: true })
    assert.ok(featuredOnly.length >= 5 && featuredOnly.every((item) => item.featured === true))

    const ladderOnly = searchWikiIndex(entries, '', { blockKind: 'ladder' })
    assert.ok(ladderOnly.length > 0 && ladderOnly.every((item) => item.visualBlockKinds.includes('ladder')))

    const combined = searchWikiIndex(entries, '优先度', {
      category: 'moves-damage',
      difficulty: '进阶',
      limit: 1,
    })
    assert.ok(combined.length <= 1)
    for (const item of combined) {
      assert.equal(item.category, 'moves-damage')
      assert.equal(item.difficulty, '进阶')
    }
    const exactCombined = searchWikiIndex(entries, 'STAB', { category: 'stats-growth' })
    assert.equal(exactCombined.some((item) => item.id === 'stab'), false)
  })
})

describe('导航与百科桥接层支持 wiki', () => {
  it('navigation.ts 中 encyclopedia 分组共 8 项偶数，且 /wiki 路由解析正确', () => {
    const encyclopediaEntries = NAV_ENTRIES.filter((e) => e.group === 'encyclopedia')
    assert.equal(encyclopediaEntries.length, 8)
    assert.equal(encyclopediaEntries.length % 2, 0)

    const wikiNav = encyclopediaEntries.find((e) => e.id === 'wiki')
    assert.ok(wikiNav, 'encyclopedia 分组缺少 wiki 入口')
    assert.equal(wikiNav.to, '/wiki')
    assert.equal(wikiNav.inLauncherRoutes, true)

    const expectedRoute = {
      id: 'wiki',
      title: '知识百科',
      shortLabel: '知识百科',
      subtitleText: '当前 · 知识百科',
      isHome: false,
      isLauncherPage: true,
    }
    assert.deepEqual(resolveRouteLocation('/wiki'), expectedRoute)
    assert.deepEqual(resolveRouteLocation('/wiki/priority'), expectedRoute)
    assert.deepEqual(resolveRouteLocation('/wiki/hidden-ability/'), expectedRoute)

    assert.ok(NAV_COMMAND_ITEMS.some((cmd) => cmd.to === '/wiki'))
  })

  it('encyclopediaBridge.ts 完整支持 wiki 与 wikiSlug 入栈、去重、出栈与回溯解析', () => {
    clearEncyclopediaHistory()
    assert.equal(getEncyclopediaHistorySnapshot().length, 0)

    // 空 name 不入栈
    pushEncyclopediaHistory({ kind: 'wiki', name: '   ', wikiSlug: 'priority' })
    assert.equal(getEncyclopediaHistorySnapshot().length, 0)

    // 正常入栈（含前后空格清理）
    pushEncyclopediaHistory({ kind: 'wiki', name: ' 优先度 ', wikiSlug: 'priority' })
    assert.deepEqual(peekEncyclopediaHistory(), {
      kind: 'wiki',
      name: '优先度',
      wikiSlug: 'priority',
    })

    // 栈顶同 kind + 同 name 原地更新
    pushEncyclopediaHistory({ kind: 'wiki', name: '优先度', wikiSlug: 'priority-updated' })
    assert.equal(getEncyclopediaHistorySnapshot().length, 1)
    assert.equal(peekEncyclopediaHistory()?.wikiSlug, 'priority-updated')

    // 混合入栈与 LIFO 出栈
    pushEncyclopediaHistory({ kind: 'ability', name: '威吓' })
    pushEncyclopediaHistory({ kind: 'wiki', name: '隐藏特性', wikiSlug: 'hidden-ability' })
    assert.equal(getEncyclopediaHistorySnapshot().length, 3)

    assert.deepEqual(popEncyclopediaHistory(), {
      kind: 'wiki',
      name: '隐藏特性',
      wikiSlug: 'hidden-ability',
    })
    assert.deepEqual(popEncyclopediaHistory(), { kind: 'ability', name: '威吓' })
    assert.deepEqual(popEncyclopediaHistory(), {
      kind: 'wiki',
      name: '优先度',
      wikiSlug: 'priority-updated',
    })
    assert.equal(popEncyclopediaHistory(), null)

    // parseResumeDialogState 支持 wiki 与 wikiSlug 并做字段清洗
    assert.deepEqual(
      parseResumeDialogState({
        resumeDialog: {
          kind: 'wiki',
          name: ' 优先度 ',
          wikiSlug: ' priority ',
        },
      }),
      {
        kind: 'wiki',
        name: '优先度',
        wikiSlug: 'priority',
      },
    )
    assert.deepEqual(
      parseResumeDialogState({
        resumeDialog: {
          kind: 'wiki',
          name: '属性一致加成',
          wikiSlug: '   ',
        },
      }),
      {
        kind: 'wiki',
        name: '属性一致加成',
      },
    )
    assert.equal(
      parseResumeDialogState({
        resumeDialog: { kind: 'wiki', name: '  ', wikiSlug: 'stab' },
      }),
      null,
    )
    assert.equal(
      parseResumeDialogState({
        resumeDialog: { kind: 'unknown', name: '优先度', wikiSlug: 'priority' },
      }),
      null,
    )
  })
})
