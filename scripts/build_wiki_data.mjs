import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const SOURCES_DIR = path.join(ROOT, 'scripts', 'wiki-sources')
const DATA_DIR = path.join(ROOT, 'public', 'data')
const OUT_ARTICLES_PATH = path.join(DATA_DIR, 'wiki-articles.json')
const OUT_INDEX_PATH = path.join(DATA_DIR, 'wiki-index.json')

const ARCHIVE_DATE = '2026-09'
const DATASET_VERSION = 1
const EXPECTED_TOTAL = 44

const SOURCE_FILES = [
  '01-basics-types.json',
  '02-stats-growth.json',
  '03-moves-damage.json',
  '04-battle-field.json',
  '05-breeding-special.json',
]

const EXPECTED_CATEGORY_COUNTS = {
  'basics-types': 7,
  'stats-growth': 8,
  'moves-damage': 11,
  'battle-field': 10,
  'breeding-special': 8,
}

const CATEGORY_ORDER = Object.keys(EXPECTED_CATEGORY_COUNTS)
const VALID_CATEGORIES = new Set(CATEGORY_ORDER)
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
  { term: '保护护垫', suggestion: '请改用官方译名“部位护具”（Protective Pads）' },
  { term: '老千骰子', suggestion: '请改用官方译名“机变骰子”（Loaded Dice）' },
  { term: '专家带', suggestion: '请改用官方译名“达人带”（Expert Belt）' },
  { term: '长驱直入', suggestion: '请核对本地数据官方译名（如“坚毅”“直冲钻”等）' },
  { term: '喉咙喷雾', suggestion: '请改用官方译名“爽喉喷雾”（Throat Spray）' },
]

const INTERNAL_NOTE_TERMS = ['合并“威力”', '百科道具页首段', '口径辨析']

function isNonEmptyString(val) {
  return typeof val === 'string' && val.trim().length > 0
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}

function isValidRouteTo(to) {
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

function loadReferenceDatasets() {
  const abilitiesRaw = readJson(path.join(DATA_DIR, 'abilities.json'))
  const movesRaw = readJson(path.join(DATA_DIR, 'moves.json'))
  const itemsRaw = readJson(path.join(DATA_DIR, 'items.json'))
  const pokedexRaw = readJson(path.join(DATA_DIR, 'pokedex-index.json'))
  const locationsRaw = readJson(path.join(DATA_DIR, 'locations-index.json'))

  if (!Array.isArray(abilitiesRaw)) throw new Error('public/data/abilities.json 顶层应为数组')
  if (!Array.isArray(movesRaw)) throw new Error('public/data/moves.json 顶层应为数组')
  if (!itemsRaw || !Array.isArray(itemsRaw.items)) {
    throw new Error('public/data/items.json 顶层应包含 items 数组')
  }
  if (!Array.isArray(pokedexRaw)) throw new Error('public/data/pokedex-index.json 顶层应为数组')
  if (!locationsRaw || !Array.isArray(locationsRaw.locations)) {
    throw new Error('public/data/locations-index.json 顶层应包含 locations 数组')
  }

  const abilities = new Set(abilitiesRaw.map((item) => item?.nameZh).filter(isNonEmptyString))
  const moves = new Set(movesRaw.map((item) => item?.nameZh).filter(isNonEmptyString))
  const items = new Set(itemsRaw.items.map((item) => item?.nameZh).filter(isNonEmptyString))
  const locations = new Set(locationsRaw.locations.map((item) => item?.id).filter(isNonEmptyString))

  const pokemonIds = new Set()
  const pokemonForms = new Map()
  for (const mon of pokedexRaw) {
    if (typeof mon?.id !== 'number' || !Number.isInteger(mon.id)) continue
    pokemonIds.add(mon.id)
    const forms = new Set(['default'])
    if (Array.isArray(mon.regionalForms)) {
      for (const rf of mon.regionalForms) {
        if (isNonEmptyString(rf?.formKey)) forms.add(rf.formKey)
      }
    }
    pokemonForms.set(mon.id, forms)
  }

  // 辅助加载 battle-roster.json 以兼容 Mega / 形态切换等非地区形态 formKey 校验
  const battleRosterPath = path.join(DATA_DIR, 'battle-roster.json')
  if (fs.existsSync(battleRosterPath)) {
    const roster = readJson(battleRosterPath)
    if (Array.isArray(roster?.entries)) {
      for (const entry of roster.entries) {
        if (typeof entry?.id === 'number' && isNonEmptyString(entry?.formKey)) {
          const set = pokemonForms.get(entry.id)
          if (set) set.add(entry.formKey)
        }
      }
    }
  }

  return { abilities, moves, items, pokemonIds, pokemonForms, locations }
}

function scanForbiddenTerms(value, fieldPath, articleId, errors) {
  if (typeof value === 'string') {
    for (const rule of FORBIDDEN_MISTRANSLATIONS) {
      if (value.includes(rule.term)) {
        errors.push(`[${articleId}] ${fieldPath} 命中禁用误译词“${rule.term}”：${rule.suggestion}`)
      }
    }
    return
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      scanForbiddenTerms(value[i], `${fieldPath}[${i}]`, articleId, errors)
    }
    return
  }
  if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value)) {
      scanForbiddenTerms(nested, `${fieldPath}.${key}`, articleId, errors)
    }
  }
}

function validateVisualBlock(block, idx, articleId, errors) {
  const prefix = `[${articleId}] visualBlocks[${idx}]`
  if (!block || typeof block !== 'object') {
    errors.push(`${prefix} 必须是对象`)
    return
  }
  if (!isNonEmptyString(block.title)) {
    errors.push(`${prefix}.title 不能为空`)
  }
  switch (block.kind) {
    case 'table':
      if (block.intro !== undefined && !isNonEmptyString(block.intro)) {
        errors.push(`${prefix}.intro 若提供则必须为非空字符串`)
      }
      if (!Array.isArray(block.columns) || block.columns.length === 0 || !block.columns.every(isNonEmptyString)) {
        errors.push(`${prefix}.columns 必须为非空字符串数组`)
      }
      if (!Array.isArray(block.rows) || block.rows.length === 0) {
        errors.push(`${prefix}.rows 必须为非空二维数组`)
      } else if (Array.isArray(block.columns)) {
        for (let r = 0; r < block.rows.length; r += 1) {
          const row = block.rows[r]
          if (!Array.isArray(row) || row.length !== block.columns.length) {
            errors.push(`${prefix}.rows[${r}] 列数与 columns 不一致`)
          } else if (!row.every((cell) => typeof cell === 'string')) {
            errors.push(`${prefix}.rows[${r}] 单元格必须为字符串`)
          }
        }
      }
      if (block.compactRowIndices !== undefined) {
        if (!Array.isArray(block.compactRowIndices) || block.compactRowIndices.length === 0) {
          errors.push(`${prefix}.compactRowIndices 若提供则必须为非空整数数组`)
        } else {
          const seenIndices = new Set()
          const maxRowIdx = Array.isArray(block.rows) ? block.rows.length - 1 : -1
          for (let i = 0; i < block.compactRowIndices.length; i += 1) {
            const rowIdx = block.compactRowIndices[i]
            if (typeof rowIdx !== 'number' || !Number.isInteger(rowIdx)) {
              errors.push(`${prefix}.compactRowIndices[${i}] 必须为整数`)
            } else if (maxRowIdx >= 0 && (rowIdx < 0 || rowIdx > maxRowIdx)) {
              errors.push(`${prefix}.compactRowIndices[${i}] 索引越界：${rowIdx}（有效范围 0–${maxRowIdx}）`)
            } else if (seenIndices.has(rowIdx)) {
              errors.push(`${prefix}.compactRowIndices[${i}] 存在重复索引：${rowIdx}`)
            } else {
              seenIndices.add(rowIdx)
            }
          }
        }
      }
      if (block.highlightRowIndex !== undefined) {
        const maxRowIdx = Array.isArray(block.rows) ? block.rows.length - 1 : -1
        if (typeof block.highlightRowIndex !== 'number' || !Number.isInteger(block.highlightRowIndex)) {
          errors.push(`${prefix}.highlightRowIndex 若提供则必须为整数`)
        } else if (maxRowIdx >= 0 && (block.highlightRowIndex < 0 || block.highlightRowIndex > maxRowIdx)) {
          errors.push(
            `${prefix}.highlightRowIndex 索引越界：${block.highlightRowIndex}（有效范围 0–${maxRowIdx}）`,
          )
        }
      }
      break
    case 'ladder':
      if (block.intro !== undefined && !isNonEmptyString(block.intro)) {
        errors.push(`${prefix}.intro 若提供则必须为非空字符串`)
      }
      if (!Array.isArray(block.tiers) || block.tiers.length === 0) {
        errors.push(`${prefix}.tiers 必须为非空数组`)
      } else {
        for (let t = 0; t < block.tiers.length; t += 1) {
          const tier = block.tiers[t]
          if (!tier || !isNonEmptyString(tier.badge) || !isNonEmptyString(tier.label)) {
            errors.push(`${prefix}.tiers[${t}] 必须包含非空 badge 与 label`)
          }
          if (!Array.isArray(tier?.examples)) {
            errors.push(`${prefix}.tiers[${t}].examples 必须为数组`)
          }
          if (tier?.tone !== undefined && !VALID_LADDER_TONES.has(tier.tone)) {
            errors.push(`${prefix}.tiers[${t}].tone 非法：${tier.tone}`)
          }
        }
      }
      break
    case 'compare':
      if (block.intro !== undefined && !isNonEmptyString(block.intro)) {
        errors.push(`${prefix}.intro 若提供则必须为非空字符串`)
      }
      if (!Array.isArray(block.items) || block.items.length === 0) {
        errors.push(`${prefix}.items 必须为非空数组`)
      } else {
        for (let c = 0; c < block.items.length; c += 1) {
          const item = block.items[c]
          if (!item || !isNonEmptyString(item.heading)) {
            errors.push(`${prefix}.items[${c}].heading 不能为空`)
          }
          if (!Array.isArray(item?.points) || item.points.length === 0 || !item.points.every(isNonEmptyString)) {
            errors.push(`${prefix}.items[${c}].points 必须为非空字符串数组`)
          }
        }
      }
      break
    case 'formula':
      if (block.plainSummary !== undefined && !isNonEmptyString(block.plainSummary)) {
        errors.push(`${prefix}.plainSummary 若提供则必须为非空字符串`)
      }
      if (!isNonEmptyString(block.expression)) {
        errors.push(`${prefix}.expression 不能为空`)
      }
      if (!Array.isArray(block.variables) || block.variables.length === 0) {
        errors.push(`${prefix}.variables 必须为非空数组`)
      } else {
        for (let v = 0; v < block.variables.length; v += 1) {
          const variable = block.variables[v]
          if (!variable || !isNonEmptyString(variable.symbol) || !isNonEmptyString(variable.meaning)) {
            errors.push(`${prefix}.variables[${v}] 必须包含非空 symbol 与 meaning`)
          }
        }
      }
      break
    case 'flow':
      if (block.intro !== undefined && !isNonEmptyString(block.intro)) {
        errors.push(`${prefix}.intro 若提供则必须为非空字符串`)
      }
      if (!Array.isArray(block.steps) || block.steps.length === 0) {
        errors.push(`${prefix}.steps 必须为非空数组`)
      } else {
        for (let s = 0; s < block.steps.length; s += 1) {
          const step = block.steps[s]
          if (
            !step ||
            !isNonEmptyString(step.order) ||
            !isNonEmptyString(step.title) ||
            !isNonEmptyString(step.detail)
          ) {
            errors.push(`${prefix}.steps[${s}] 必须包含非空 order、title 与 detail`)
          }
        }
      }
      break
    default:
      errors.push(`${prefix}.kind 非法：${String(block.kind)}`)
  }
}

function validateEntityLink(link, locLabel, articleId, refs, allSlugs, isPartial, errors, warnings) {
  const prefix = `[${articleId}] ${locLabel}`
  if (!link || typeof link !== 'object') {
    errors.push(`${prefix} 必须是对象`)
    return
  }
  if (!isNonEmptyString(link.label)) {
    errors.push(`${prefix}.label 不能为空`)
  }
  switch (link.kind) {
    case 'ability':
      if (!isNonEmptyString(link.nameZh) || !refs.abilities.has(link.nameZh)) {
        errors.push(`${prefix} 引用的特性不存在：${String(link.nameZh)}`)
      }
      break
    case 'move':
      if (!isNonEmptyString(link.nameZh) || !refs.moves.has(link.nameZh)) {
        errors.push(`${prefix} 引用的招式不存在：${String(link.nameZh)}`)
      }
      break
    case 'item':
      if (!isNonEmptyString(link.nameZh) || !refs.items.has(link.nameZh)) {
        errors.push(`${prefix} 引用的道具不存在：${String(link.nameZh)}`)
      }
      break
    case 'pokemon':
      if (typeof link.pokemonId !== 'number' || !refs.pokemonIds.has(link.pokemonId)) {
        errors.push(`${prefix} 引用的宝可梦编号不存在：${String(link.pokemonId)}`)
      } else if (link.formKey !== undefined) {
        const forms = refs.pokemonForms.get(link.pokemonId)
        if (!isNonEmptyString(link.formKey) || !forms || !forms.has(link.formKey)) {
          errors.push(`${prefix} 引用的宝可梦形态不存在：#${link.pokemonId}:${String(link.formKey)}`)
        }
      }
      break
    case 'location':
      if (!isNonEmptyString(link.locationId) || !refs.locations.has(link.locationId)) {
        errors.push(`${prefix} 引用的地点 ID 不存在：${String(link.locationId)}`)
      }
      break
    case 'nature-dialog':
      if (link.selectedNature !== undefined && !isNonEmptyString(link.selectedNature)) {
        errors.push(`${prefix}.selectedNature 若提供则不能为空`)
      }
      break
    case 'wiki':
      if (!isNonEmptyString(link.slug)) {
        errors.push(`${prefix}.slug 不能为空`)
      } else if (!allSlugs.has(link.slug)) {
        if (isPartial) {
          warnings.push(`${prefix} 引用的百科 slug 暂未在当前分片中加载：${link.slug}`)
        } else {
          errors.push(`${prefix} 引用的百科 slug 不存在：${link.slug}`)
        }
      }
      break
    case 'route':
      if (!isValidRouteTo(link.to)) {
        errors.push(`${prefix} 引用的站内路由不合法：${String(link.to)}`)
      }
      break
    default:
      errors.push(`${prefix}.kind 非法：${String(link.kind)}`)
  }
}

function buildSearchKeywords(article) {
  const seen = new Set()
  const keywords = []
  const push = (raw) => {
    if (!isNonEmptyString(raw)) return
    const clean = raw.trim()
    if (!seen.has(clean)) {
      seen.add(clean)
      keywords.push(clean)
    }
  }

  push(article.title)
  if (article.subtitle) push(article.subtitle)
  push(article.nameJa)
  push(article.nameEn)
  for (const alias of article.aliases) push(alias)
  for (const metric of article.keyMetrics) {
    push(metric.label)
    push(metric.value)
  }
  for (const block of article.visualBlocks) {
    push(block.title)
  }
  for (const entity of article.relatedEntities) {
    push(entity.label)
    if ('nameZh' in entity && isNonEmptyString(entity.nameZh)) {
      push(entity.nameZh)
    }
  }

  return keywords
}

function toIndexEntry(article) {
  const blockKinds = Array.from(new Set(article.visualBlocks.map((b) => b.kind)))
  const entry = {
    id: article.id,
    title: article.title,
    nameEn: article.nameEn,
    aliases: article.aliases,
    category: article.category,
    difficulty: article.difficulty,
    ruleBaseline: article.ruleBaseline,
    tldr: article.tldr,
    keyMetrics: article.keyMetrics,
    visualBlockKinds: blockKinds,
    hasGenChanges: article.genChanges.length > 0,
    citationCount: article.citations.length,
    searchKeywords: buildSearchKeywords(article),
  }
  if (Array.isArray(article.pinyinHints) && article.pinyinHints.length > 0) {
    entry.pinyinHints = article.pinyinHints
  }
  if (article.featured) {
    entry.featured = true
  }
  return entry
}

function extractArticlesFromSource(raw, fileName) {
  if (Array.isArray(raw)) return raw
  if (raw && typeof raw === 'object') {
    if (Array.isArray(raw.articles)) return raw.articles
    if (Array.isArray(raw.items)) return raw.items
  }
  throw new Error(`源文件 ${fileName} 顶层必须是文章数组，或包含 articles / items 数组的对象`)
}

function main() {
  const args = new Set(process.argv.slice(2))
  const isPartial = args.has('--partial')

  const missingFiles = []
  const loadedArticles = []

  for (const fileName of SOURCE_FILES) {
    const filePath = path.join(SOURCES_DIR, fileName)
    if (!fs.existsSync(filePath)) {
      missingFiles.push(fileName)
      continue
    }
    const raw = readJson(filePath)
    const list = extractArticlesFromSource(raw, fileName)
    for (const item of list) {
      loadedArticles.push({ fileName, article: item })
    }
  }

  if (missingFiles.length > 0 && !isPartial) {
    console.error(`[build_wiki_data] 缺少 ${missingFiles.length} 个百科源文件：`)
    for (const name of missingFiles) {
      console.error(`  - scripts/wiki-sources/${name}`)
    }
    console.error('请补齐全部 5 个分片，或仅用于调试时附加 --partial 参数（--partial 不会写出正式数据文件）。')
    process.exit(1)
  }

  const errors = []
  const warnings = []
  const refs = loadReferenceDatasets()

  const categoryCounts = {
    'basics-types': 0,
    'stats-growth': 0,
    'moves-damage': 0,
    'battle-field': 0,
    'breeding-special': 0,
  }

  const slugSet = new Set()
  const articlesMap = {}

  // 第一轮：收集并校验 slug 唯一性
  for (const { fileName, article } of loadedArticles) {
    if (!article || typeof article !== 'object') {
      errors.push(`[${fileName}] 存在非对象条目`)
      continue
    }
    if (!isNonEmptyString(article.id) || !SLUG_RE.test(article.id)) {
      errors.push(`[${fileName}] 非法或缺失 slug id：${String(article.id)}`)
      continue
    }
    if (slugSet.has(article.id)) {
      errors.push(`[${fileName}] 重复 slug id：${article.id}`)
      continue
    }
    slugSet.add(article.id)
    articlesMap[article.id] = article
  }

  // 第二轮：严格字段、引用与禁用词校验
  for (const { fileName, article } of loadedArticles) {
    if (!article || typeof article !== 'object' || !isNonEmptyString(article.id)) continue
    const id = article.id

    for (const field of ['title', 'nameJa', 'nameEn', 'ruleBaseline', 'tldr']) {
      if (!isNonEmptyString(article[field])) {
        errors.push(`[${id}] (${fileName}) 必填字段 ${field} 不能为空`)
      }
    }
    if (article.subtitle !== undefined && typeof article.subtitle !== 'string') {
      errors.push(`[${id}] subtitle 若提供则必须为字符串`)
    }
    for (const field of ['subtitle', 'tldr']) {
      const value = article[field]
      if (typeof value !== 'string') continue
      for (const term of INTERNAL_NOTE_TERMS) {
        if (value.includes(term)) {
          const msg = `[${id}] ${field} 包含内部编辑备注词“${term}”，请改为面向玩家的自然语言`
          if (isPartial) {
            warnings.push(msg)
          } else {
            errors.push(msg)
          }
        }
      }
    }
    if (article.quickExamples !== undefined) {
      if (
        !Array.isArray(article.quickExamples) ||
        article.quickExamples.length < 1 ||
        article.quickExamples.length > 4
      ) {
        errors.push(
          `[${id}] quickExamples 若提供则必须为 1–4 条数组，当前 ${Array.isArray(article.quickExamples) ? article.quickExamples.length : '非数组'}`,
        )
      } else {
        for (let i = 0; i < article.quickExamples.length; i += 1) {
          const ex = article.quickExamples[i]
          if (!ex || typeof ex !== 'object' || !isNonEmptyString(ex.scene) || !isNonEmptyString(ex.effect)) {
            errors.push(`[${id}] quickExamples[${i}] 必须包含非空 scene 与 effect`)
          }
          if (ex?.badge !== undefined && !isNonEmptyString(ex.badge)) {
            errors.push(`[${id}] quickExamples[${i}].badge 若提供则必须为非空字符串`)
          }
        }
      }
    }
    if (article.mentalModel !== undefined && !isNonEmptyString(article.mentalModel)) {
      errors.push(`[${id}] mentalModel 若提供则必须为非空字符串`)
    }
    if (!Array.isArray(article.aliases) || !article.aliases.every(isNonEmptyString)) {
      errors.push(`[${id}] aliases 必须为非空字符串组成的数组`)
    }
    if (
      article.pinyinHints !== undefined &&
      (!Array.isArray(article.pinyinHints) || !article.pinyinHints.every(isNonEmptyString))
    ) {
      errors.push(`[${id}] pinyinHints 若提供则必须为字符串数组`)
    }
    if (!VALID_CATEGORIES.has(article.category)) {
      errors.push(`[${id}] 非法 category：${String(article.category)}`)
    } else {
      categoryCounts[article.category] += 1
    }
    if (!VALID_DIFFICULTIES.has(article.difficulty)) {
      errors.push(`[${id}] 非法 difficulty：${String(article.difficulty)}`)
    }
    if (
      typeof article.introducedGen !== 'number' ||
      !Number.isInteger(article.introducedGen) ||
      article.introducedGen < 1 ||
      article.introducedGen > 9
    ) {
      errors.push(`[${id}] introducedGen 必须为 1–9 之间的整数`)
    }

    if (!Array.isArray(article.keyMetrics) || article.keyMetrics.length < 3 || article.keyMetrics.length > 4) {
      errors.push(`[${id}] keyMetrics 数量必须为 3–4 条，当前 ${Array.isArray(article.keyMetrics) ? article.keyMetrics.length : '非数组'}`)
    } else {
      for (let i = 0; i < article.keyMetrics.length; i += 1) {
        const m = article.keyMetrics[i]
        if (!m || !isNonEmptyString(m.label) || !isNonEmptyString(m.value)) {
          errors.push(`[${id}] keyMetrics[${i}] 必须包含非空 label 与 value`)
        }
        if (m?.tone !== undefined && !VALID_METRIC_TONES.has(m.tone)) {
          errors.push(`[${id}] keyMetrics[${i}].tone 非法：${String(m.tone)}`)
        }
      }
    }

    if (
      !Array.isArray(article.coreSummary) ||
      article.coreSummary.length < 2 ||
      article.coreSummary.length > 4
    ) {
      errors.push(
        `[${id}] coreSummary 必须为 2–4 条非空字符串或结构化对象`,
      )
    } else {
      for (let i = 0; i < article.coreSummary.length; i += 1) {
        const entry = article.coreSummary[i]
        if (typeof entry === 'string') {
          if (!isNonEmptyString(entry)) {
            errors.push(`[${id}] coreSummary[${i}] 不能为空字符串`)
          }
        } else if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
          if (!isNonEmptyString(entry.heading) || !isNonEmptyString(entry.detail)) {
            errors.push(`[${id}] coreSummary[${i}] 结构化项必须包含非空 heading 与 detail`)
          }
          if (entry.ruleOfThumb !== undefined && !isNonEmptyString(entry.ruleOfThumb)) {
            errors.push(`[${id}] coreSummary[${i}].ruleOfThumb 若提供则必须为非空字符串`)
          }
        } else {
          errors.push(`[${id}] coreSummary[${i}] 必须为非空字符串或包含 heading/detail 的对象`)
        }
      }
    }

    if (!Array.isArray(article.visualBlocks) || article.visualBlocks.length < 1) {
      errors.push(`[${id}] visualBlocks 至少需要 1 个可视化块`)
    } else {
      for (let i = 0; i < article.visualBlocks.length; i += 1) {
        validateVisualBlock(article.visualBlocks[i], i, id, errors)
      }
    }

    if (!Array.isArray(article.practicalCases) || article.practicalCases.length < 2) {
      errors.push(`[${id}] practicalCases 至少需要 2 条实战案例`)
    } else {
      for (let i = 0; i < article.practicalCases.length; i += 1) {
        const pc = article.practicalCases[i]
        if (!pc || !isNonEmptyString(pc.tag) || !isNonEmptyString(pc.title) || !isNonEmptyString(pc.summary)) {
          errors.push(`[${id}] practicalCases[${i}] 必须包含非空 tag、title 与 summary`)
        }
        if (pc?.entities !== undefined) {
          if (!Array.isArray(pc.entities)) {
            errors.push(`[${id}] practicalCases[${i}].entities 必须为数组`)
          } else {
            for (let j = 0; j < pc.entities.length; j += 1) {
              validateEntityLink(
                pc.entities[j],
                `practicalCases[${i}].entities[${j}]`,
                id,
                refs,
                slugSet,
                isPartial,
                errors,
                warnings,
              )
            }
          }
        }
      }
    }

    if (!Array.isArray(article.mythsAndExceptions) || article.mythsAndExceptions.length < 2) {
      errors.push(`[${id}] mythsAndExceptions 至少需要 2 条误区与例外`)
    } else {
      for (let i = 0; i < article.mythsAndExceptions.length; i += 1) {
        const item = article.mythsAndExceptions[i]
        if (!item || !isNonEmptyString(item.myth) || !isNonEmptyString(item.truth)) {
          errors.push(`[${id}] mythsAndExceptions[${i}] 必须包含非空 myth 与 truth`)
        }
      }
    }

    if (article.deepNotes !== undefined) {
      if (!Array.isArray(article.deepNotes)) {
        errors.push(`[${id}] deepNotes 若提供则必须为数组`)
      } else {
        for (let i = 0; i < article.deepNotes.length; i += 1) {
          const note = article.deepNotes[i]
          if (!note || typeof note !== 'object' || !isNonEmptyString(note.title) || !isNonEmptyString(note.detail)) {
            errors.push(`[${id}] deepNotes[${i}] 必须包含非空 title 与 detail`)
          }
        }
      }
    }

    if (!Array.isArray(article.genChanges) || article.genChanges.length < 1) {
      errors.push(`[${id}] genChanges 至少需要 1 条世代变更记录`)
    } else {
      for (let i = 0; i < article.genChanges.length; i += 1) {
        const gc = article.genChanges[i]
        if (!gc || !isNonEmptyString(gc.generation) || !isNonEmptyString(gc.change)) {
          errors.push(`[${id}] genChanges[${i}] 必须包含非空 generation 与 change`)
        }
      }
    }

    if (!Array.isArray(article.relatedEntities)) {
      errors.push(`[${id}] relatedEntities 必须为数组`)
    } else {
      for (let i = 0; i < article.relatedEntities.length; i += 1) {
        validateEntityLink(
          article.relatedEntities[i],
          `relatedEntities[${i}]`,
          id,
          refs,
          slugSet,
          isPartial,
          errors,
          warnings,
        )
      }
    }

    if (!Array.isArray(article.relatedArticleIds) || !article.relatedArticleIds.every(isNonEmptyString)) {
      errors.push(`[${id}] relatedArticleIds 必须为非空字符串数组`)
    } else {
      for (const relId of article.relatedArticleIds) {
        if (relId === id) {
          errors.push(`[${id}] relatedArticleIds 不能引用自身：${relId}`)
        } else if (!slugSet.has(relId)) {
          if (isPartial) {
            warnings.push(`[${id}] relatedArticleIds 目标暂未在当前分片中加载：${relId}`)
          } else {
            errors.push(`[${id}] relatedArticleIds 指向不存在的文章：${relId}`)
          }
        }
      }
    }

    if (!Array.isArray(article.citations) || article.citations.length < 1) {
      errors.push(`[${id}] citations 至少需要 1 条出处引用`)
    } else {
      for (let i = 0; i < article.citations.length; i += 1) {
        const cit = article.citations[i]
        if (!cit || !isNonEmptyString(cit.title)) {
          errors.push(`[${id}] citations[${i}].title 不能为空`)
        }
        if (
          !cit ||
          !isNonEmptyString(cit.permalink) ||
          !/^https?:\/\//.test(cit.permalink) ||
          !cit.permalink.includes('oldid=')
        ) {
          errors.push(`[${id}] citations[${i}].permalink 必须是包含 oldid= 的有效 URL`)
        }
        if (!cit || cit.archiveDate !== ARCHIVE_DATE) {
          errors.push(`[${id}] citations[${i}].archiveDate 必须严格等于 "${ARCHIVE_DATE}"`)
        }
      }
    }

    scanForbiddenTerms(article, 'article', id, errors)
  }

  // 总数与分类计数硬门禁（非 --partial 模式）
  if (!isPartial) {
    if (slugSet.size !== EXPECTED_TOTAL) {
      errors.push(`文章总数硬门禁未通过：期望 ${EXPECTED_TOTAL}，实际 ${slugSet.size}`)
    }
    for (const cat of CATEGORY_ORDER) {
      const expected = EXPECTED_CATEGORY_COUNTS[cat]
      const actual = categoryCounts[cat]
      if (actual !== expected) {
        errors.push(`分类 ${cat} 计数硬门禁未通过：期望 ${expected}，实际 ${actual}`)
      }
    }
  }

  if (warnings.length > 0) {
    console.warn(`[build_wiki_data] 警告（${warnings.length}）：`)
    for (const w of warnings) console.warn(`  ⚠ ${w}`)
  }

  if (errors.length > 0) {
    console.error(`[build_wiki_data] 校验失败，共 ${errors.length} 处错误：`)
    for (const e of errors) console.error(`  ✗ ${e}`)
    process.exit(1)
  }

  if (isPartial) {
    console.log(
      `[build_wiki_data] --partial 调试校验通过：已加载 ${slugSet.size} 篇（缺失 ${missingFiles.length} 个分片），未写出正式产物。`,
    )
    console.log('分类统计：', categoryCounts)
    return
  }

  // 稳定排序后输出紧凑 JSON
  const orderedArticles = []
  for (const cat of CATEGORY_ORDER) {
    for (const { article } of loadedArticles) {
      if (article.category === cat) orderedArticles.push(article)
    }
  }

  const orderedArticlesMap = {}
  const indexItems = []
  for (const article of orderedArticles) {
    orderedArticlesMap[article.id] = article
    indexItems.push(toIndexEntry(article))
  }

  const articlesDataset = {
    version: DATASET_VERSION,
    archiveDate: ARCHIVE_DATE,
    totalCount: orderedArticles.length,
    categoryCounts,
    articles: orderedArticlesMap,
  }

  const indexDataset = {
    version: DATASET_VERSION,
    archiveDate: ARCHIVE_DATE,
    totalCount: indexItems.length,
    categoryCounts,
    items: indexItems,
  }

  fs.mkdirSync(DATA_DIR, { recursive: true })
  const articlesJson = JSON.stringify(articlesDataset)
  const indexJson = JSON.stringify(indexDataset)
  fs.writeFileSync(OUT_ARTICLES_PATH, articlesJson, 'utf8')
  fs.writeFileSync(OUT_INDEX_PATH, indexJson, 'utf8')

  console.log(`[build_wiki_data] 构建成功：共 ${orderedArticles.length} 篇词条`)
  console.log('分类统计：', categoryCounts)
  console.log(`  - public/data/wiki-articles.json (${(Buffer.byteLength(articlesJson) / 1024).toFixed(1)} KB)`)
  console.log(`  - public/data/wiki-index.json (${(Buffer.byteLength(indexJson) / 1024).toFixed(1)} KB)`)
}

main()
