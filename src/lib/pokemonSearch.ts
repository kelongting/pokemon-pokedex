import {
  getPokemonAliasRecords,
  getSpeciesSharedAliasRecords,
} from '../data/pokemonAliases.ts'
import { normalizeZhKey } from './dataLoader.ts'
import { matchPinyinScore } from './pinyinMatch.ts'
import type {
  PokemonAbilityGroup,
  PokemonBaseStats,
  PokemonFormKind,
  PokemonIndexFormSummary,
  PokemonIndexItem,
  PokemonTypeZh,
} from '../types/pokemon.ts'

export type AbilityMatchScope = 'all' | 'normal' | 'hidden'

export interface PokemonFormEntry {
  species: PokemonIndexItem
  id: number
  dexNumber: string
  paddedId: string
  nameZh: string
  nameJa: string
  nameEn: string
  generation: number
  originRegion: string
  formKey: string
  formName: string
  /** 面向展示的完整形态名：如“喷火龙”、“超级喷火龙X”、“阿罗拉六尾”、“代欧奇希斯（攻击形态）” */
  displayName: string
  isDefault: boolean
  formKind: PokemonFormKind
  mediaId: number
  hasDistinctMedia: boolean
  types: PokemonTypeZh[]
  baseStats: PokemonBaseStats
  abilities: PokemonAbilityGroup
  allAbilities: string[]
  slug: string
}

export interface AbilityFormMatchResult {
  matched: boolean
  matchedName?: string
  isHidden?: boolean
}

export interface AbilityFormCountEntry {
  name: string
  count: number
  normalCount: number
  hiddenCount: number
}

export interface FormSearchMatch {
  entry: PokemonFormEntry
  /** 越小越靠前 */
  score: number
  /** 是否命中了该形态专属的形态名/英文 slug（用于区分搜“喷火龙”和搜“超级喷火龙X”） */
  matchedByFormName: boolean
}

const EXTRA_TRAD_CHARS: Record<string, string> = {
  凱: '凯',
  陣: '阵',
  檔: '档',
  鴨: '鸭',
  獸: '兽',
  靈: '灵',
  鋼: '钢',
  電: '电',
  龍: '龙',
  惡: '恶',
  飛: '飞',
  蟲: '虫',
  鬥: '斗',
  達: '达',
  羅: '罗',
  亞: '亚',
  歐: '欧',
  傑: '杰',
  瑪: '玛',
  萊: '莱',
  薩: '萨',
  貝: '贝',
  爾: '尔',
  斯: '斯',
  蘭: '兰',
  葉: '叶',
  蔥: '葱',
  齒: '齿',
  髮: '发',
  鳥: '鸟',
  魚: '鱼',
  龜: '龟',
  鷹: '鹰',
  鶴: '鹤',
  鳳: '凤',
  貓: '猫',
  熊: '熊',
  獅: '狮',
  馬: '马',
  驢: '驴',
  豬: '猪',
  雞: '鸡',
  鵝: '鹅',
  變: '变',
  態: '态',
  樣: '样',
  極: '极',
  巨: '巨',
  熱: '热',
  凍: '冻',
  轉: '转',
  切: '切',
  擊: '击',
  連: '连',
  戰: '战',
  熾: '炽',
  瀾: '澜',
  頑: '顽',
  釘: '钉',
  斬: '斩',
  賀: '贺',
  梟: '枭',
  盜: '盗',
  偵: '侦',
  蠑: '蝾',
  噴: '喷',
  盤: '盘',
  機: '机',
  爐: '炉',
  鎧: '铠',
  鴉: '鸦',
  劍: '剑',
  謎: '谜',
  擬: '拟',
  衛: '卫',
  雙: '双',
  鐵: '铁',
  鑽: '钻',
  夢: '梦',
  強: '强',
  長: '长',
  樂: '乐',
  綠: '绿',
  單: '单',
  傳: '传',
  調: '调',
  殼: '壳',
}

const ENGLISH_FORM_PREFIX_ALIASES: Array<[RegExp, string]> = [
  [/^alolan(?=[a-z0-9])/i, 'alola'],
  [/^galarian(?=[a-z0-9])/i, 'galar'],
  [/^hisuian(?=[a-z0-9])/i, 'hisui'],
  [/^paldean(?=[a-z0-9])/i, 'paldea'],
  [/^gigantamax(?=[a-z0-9])/i, 'gmax'],
]

const REGIONAL_PREFIX_LABELS: Record<string, string> = {
  alola: '阿罗拉',
  galar: '伽勒尔',
  hisui: '洗翠',
  paldea: '帕底亚',
}

const REGIONAL_SUFFIX_PATTERNS: Array<{ key: string; prefix: string }> = [
  { key: 'alola', prefix: '阿罗拉' },
  { key: 'galar', prefix: '伽勒尔' },
  { key: 'hisui', prefix: '洗翠' },
  { key: 'paldea', prefix: '帕底亚' },
]

/**
 * 统一宝可梦/形态/特性文本归一化：
 * - NFKC 全角转半角（如 `１０％` -> `10%`、`Ｘ` -> `X`）
 * - 去除所有空白、中英文括号、连接符、标点
 * - 繁简归一化并转小写
 */
export function normalizePokemonSearchText(raw: string): string {
  if (!raw) return ''
  const nfkc = raw.normalize('NFKC')
  let mapped = ''
  for (const ch of nfkc) {
    mapped += EXTRA_TRAD_CHARS[ch] ?? ch
  }
  return normalizeZhKey(mapped).replace(/[/／、,，.。:：;；+＋~～]/g, '')
}

/**
 * 为用户输入的搜索词生成规范化变体集合：
 * - 去空格/繁简归一：`超级喷火龙 X` -> `超级喷火龙x`
 * - Mega / M 简称：`Mega喷火龙` / `M喷火龙X` -> `超级喷火龙` / `超级喷火龙x`
 * - 超极巨简称：`超极巨喷火龙` -> `超极巨化喷火龙`
 * - 原始回归简称：`原始回归固拉多` <-> `原始固拉多`
 * - 英文词序重排：`mega charizard x` <-> `charizardmegax`，`alolan vulpix` <-> `vulpixalola`
 */
export function expandSearchQueryVariants(raw: string): string[] {
  const trimmed = raw.trim()
  if (!trimmed) return []

  const variants = new Set<string>()
  const base = normalizePokemonSearchText(trimmed)
  if (!base) return []
  variants.add(base)

  // Mega / M 前缀 -> 超级
  if (/^mega/i.test(base)) {
    const rest = base.slice(4)
    if (rest) {
      variants.add(`超级${rest}`)
      if (/^[\u4e00-\u9fff]/.test(rest)) {
        variants.add(`m${rest}`)
      }
      // 支持 `mega charizard x` 匹配 `charizardmegax`
      const xyMatch = rest.match(/^([a-z]+)([xyz])$/)
      if (xyMatch) {
        variants.add(`${xyMatch[1]}mega${xyMatch[2]}`)
      } else if (/^[a-z0-9]+$/.test(rest)) {
        variants.add(`${rest}mega`)
      }
    }
  }
  if (/^m(?=[\u4e00-\u9fff])/.test(base)) {
    variants.add(`超级${base.slice(1)}`)
  }
  if (base.startsWith('超级') && base.length > 2) {
    variants.add(`mega${base.slice(2)}`)
  }

  // 超极巨 <-> 超极巨化
  if (base.includes('超极巨') && !base.includes('超极巨化')) {
    variants.add(base.replace(/超极巨/g, '超极巨化'))
  }
  if (base.includes('超极巨化')) {
    variants.add(base.replace(/超极巨化/g, '超极巨'))
  }
  if (/^(gmax|gigantamax)/i.test(base)) {
    const rest = base.replace(/^(?:gigantamax|gmax)/i, '')
    if (rest) {
      variants.add(`超极巨化${rest}`)
      variants.add(`超极巨${rest}`)
      if (/^[a-z0-9]+$/.test(rest)) {
        variants.add(`${rest}gmax`)
      }
    }
  }

  // 原始 <-> 原始回归
  if (base.includes('原始回归')) {
    variants.add(base.replace(/原始回归/g, '原始'))
  } else if (base.startsWith('原始') && base.length > 2) {
    variants.add(`原始回归${base.slice(2)}`)
  }
  if (/^primal/i.test(base)) {
    const rest = base.slice(6)
    if (rest) {
      variants.add(`原始${rest}`)
      if (/^[a-z0-9]+$/.test(rest)) variants.add(`${rest}primal`)
    }
  }

  // 英文地区前缀：`alolan vulpix` -> `vulpixalola`
  for (const [re, regionKey] of ENGLISH_FORM_PREFIX_ALIASES) {
    if (re.test(base)) {
      const rest = base.replace(re, '')
      if (rest) {
        variants.add(`${regionKey}${rest}`)
        variants.add(`${rest}${regionKey}`)
        const zhPrefix = REGIONAL_PREFIX_LABELS[regionKey]
        if (zhPrefix) variants.add(`${zhPrefix}${rest}`)
      }
    }
  }

  // 中文地区前缀去掉“的样子”/“形态”
  const stripped = base.replace(/(?:的样子|形态)$/g, '')
  if (stripped && stripped !== base) {
    variants.add(stripped)
  }

  // 英文空格分词重排（如 `charizard mega x` / `mega charizard x` / `vulpix alola`）
  const tokens = trimmed
    .normalize('NFKC')
    .toLowerCase()
    .split(/[\s\-_/]+/)
    .map((t) => t.trim())
    .filter(Boolean)
  if (tokens.length >= 2) {
    const mappedTokens = tokens.map((t) => {
      if (t === 'alolan') return 'alola'
      if (t === 'galarian') return 'galar'
      if (t === 'hisuian') return 'hisui'
      if (t === 'paldean') return 'paldea'
      if (t === 'gigantamax') return 'gmax'
      return t
    })
    const joined = normalizePokemonSearchText(mappedTokens.join(''))
    if (joined) variants.add(joined)
    if (mappedTokens[0] === 'mega' || mappedTokens[0] === 'gmax' || mappedTokens[0] === 'primal' || mappedTokens[0] in REGIONAL_PREFIX_LABELS) {
      const reordered = normalizePokemonSearchText(
        [mappedTokens[1], mappedTokens[0], ...mappedTokens.slice(2)].join(''),
      )
      if (reordered) variants.add(reordered)
    }
  }

  return Array.from(variants)
}

/** 单段文本归一化包含匹配（适用于弹窗内筛选、对手搜索等；兼容 >=2 字母拼音首字母/全拼匹配） */
export function matchTextNormalized(haystack: string | undefined | null, rawQuery: string): boolean {
  const trimmed = rawQuery.trim()
  if (!trimmed) return true
  if (!haystack) return false
  const normHay = normalizePokemonSearchText(haystack)
  if (!normHay) return false
  const variants = expandSearchQueryVariants(trimmed)
  if (variants.some((v) => normHay.includes(v))) return true
  if (trimmed.length >= 2 && matchPinyinScore(trimmed, haystack) >= 65) return true
  return false
}

/** 提取默认形态的普通/隐藏特性分组（兼容老数据结构回退） */
export function getDefaultFormAbilities(item: PokemonIndexItem): PokemonAbilityGroup {
  if (item.abilitiesDetail) {
    return {
      normal: (item.abilitiesDetail.normal ?? []).filter((a) => Boolean(a) && a !== '未知'),
      hidden: (item.abilitiesDetail.hidden ?? []).filter((a) => Boolean(a) && a !== '未知'),
    }
  }
  return {
    normal: (item.abilities ?? []).filter((a) => Boolean(a) && a !== '未知'),
    hidden: [],
  }
}

function flattenAbilities(group: PokemonAbilityGroup): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const name of [...group.normal, ...group.hidden]) {
    if (!name || name === '未知' || seen.has(name)) continue
    seen.add(name)
    out.push(name)
  }
  return out
}

function buildDisplayFormName(speciesName: string, formName: string, isDefault: boolean): string {
  const cleanSpecies = speciesName.trim()
  const cleanForm = formName.trim()
  if (isDefault) return cleanSpecies
  if (!cleanForm || cleanForm === cleanSpecies) return cleanSpecies
  if (cleanForm.includes(cleanSpecies)) return cleanForm

  // 如 `阿罗拉的样子` -> `阿罗拉六尾`，`帕底亚的样子 斗战种` -> `帕底亚肯泰罗（斗战种）`
  const regionalMatch = cleanForm.match(/^(阿罗拉|伽勒尔|洗翠|帕底亚)的样子(?:\s*(.+))?$/)
  if (regionalMatch) {
    const [, region, sub] = regionalMatch
    return sub ? `${region}${cleanSpecies}（${sub.trim()}）` : `${region}${cleanSpecies}`
  }

  // 如 `超极巨化的样子` -> `超极巨化美录梅塔`
  if (cleanForm === '超极巨化的样子') {
    return `超极巨化${cleanSpecies}`
  }

  return `${cleanSpecies}（${cleanForm}）`
}

const speciesFormsCache = new WeakMap<PokemonIndexItem, PokemonFormEntry[]>()

function convertSummaryToEntry(
  item: PokemonIndexItem,
  summary: PokemonIndexFormSummary,
): PokemonFormEntry {
  const abilities: PokemonAbilityGroup = {
    normal: (summary.abilities?.normal ?? []).filter((a) => Boolean(a) && a !== '未知'),
    hidden: (summary.abilities?.hidden ?? []).filter((a) => Boolean(a) && a !== '未知'),
  }
  return {
    species: item,
    id: item.id,
    dexNumber: item.dexNumber,
    paddedId: item.paddedId,
    nameZh: item.nameZh,
    nameJa: item.nameJa,
    nameEn: item.nameEn,
    generation: item.generation,
    originRegion: item.originRegion,
    formKey: summary.key,
    formName: summary.name,
    displayName: buildDisplayFormName(item.nameZh, summary.name, false),
    isDefault: false,
    formKind: summary.kind,
    mediaId:
      typeof summary.mediaId === 'number' && Number.isFinite(summary.mediaId) && summary.mediaId > 0
        ? summary.mediaId
        : item.id,
    hasDistinctMedia: summary.hasDistinctMedia !== false,
    types: summary.types?.length ? summary.types : item.types,
    baseStats: summary.baseStats ?? item.baseStats,
    abilities,
    allAbilities: flattenAbilities(abilities),
    slug: summary.slug ?? item.slug,
  }
}

/**
 * 将单只 `PokemonIndexItem` 展开为完整形态列表：`[defaultForm, ...extraForms]`。
 * 结果基于 WeakMap 缓存，避免渲染循环重复分配对象。
 */
export function getSpeciesForms(item: PokemonIndexItem): PokemonFormEntry[] {
  const cached = speciesFormsCache.get(item)
  if (cached) return cached

  const defaultAbilities = getDefaultFormAbilities(item)
  const defaultEntry: PokemonFormEntry = {
    species: item,
    id: item.id,
    dexNumber: item.dexNumber,
    paddedId: item.paddedId,
    nameZh: item.nameZh,
    nameJa: item.nameJa,
    nameEn: item.nameEn,
    generation: item.generation,
    originRegion: item.originRegion,
    formKey: 'default',
    formName: item.defaultFormName || item.nameZh,
    displayName: item.nameZh,
    isDefault: true,
    formKind: 'default',
    mediaId: item.id,
    hasDistinctMedia: true,
    types: item.types,
    baseStats: item.baseStats,
    abilities: defaultAbilities,
    allAbilities: flattenAbilities(defaultAbilities),
    slug: item.slug,
  }

  const out: PokemonFormEntry[] = [defaultEntry]
  const summaries = item.forms ?? []

  if (summaries.length > 0) {
    for (const summary of summaries) {
      if (!summary || !summary.key || summary.key === 'default') continue
      out.push(convertSummaryToEntry(item, summary))
    }
  } else if ((item.regionalForms?.length ?? 0) > 0) {
    // 兼容过渡期老索引：若尚无 forms 字段，则从 regionalForms 降级展开
    for (const rf of item.regionalForms) {
      if (!rf.formKey) continue
      out.push({
        species: item,
        id: item.id,
        dexNumber: item.dexNumber,
        paddedId: item.paddedId,
        nameZh: item.nameZh,
        nameJa: item.nameJa,
        nameEn: item.nameEn,
        generation: item.generation,
        originRegion: item.originRegion,
        formKey: rf.formKey,
        formName: rf.name,
        displayName: buildDisplayFormName(item.nameZh, rf.name, false),
        isDefault: false,
        formKind: 'regional',
        mediaId: rf.mediaId ?? item.id,
        hasDistinctMedia: Boolean(rf.mediaId && rf.mediaId !== item.id),
        types: rf.types?.length ? rf.types : item.types,
        baseStats: item.baseStats,
        abilities: defaultAbilities,
        allAbilities: flattenAbilities(defaultAbilities),
        slug: `${item.slug}-${rf.formKey}`,
      })
    }
  }

  speciesFormsCache.set(item, out)
  return out
}

/** 按 formKey 定位形态实体（缺省、空串或 'default' 时返回默认形态） */
export function findSpeciesForm(
  item: PokemonIndexItem,
  formKey?: string | null,
): PokemonFormEntry {
  const forms = getSpeciesForms(item)
  if (!formKey || formKey === 'default') return forms[0]
  return forms.find((f) => f.formKey === formKey) ?? forms[0]
}

/** 按中文形态名（如进化链里的 `阿罗拉的样子`）定位形态实体 */
export function findSpeciesFormByName(
  item: PokemonIndexItem,
  rawFormName?: string | null,
): PokemonFormEntry | null {
  const trimmed = rawFormName?.trim()
  if (!trimmed) return null
  const forms = getSpeciesForms(item)
  const normTarget = normalizePokemonSearchText(trimmed)
  if (!normTarget) return null

  // 1. 精确匹配 formName / displayName / 地区前缀
  for (const form of forms) {
    if (form.isDefault) continue
    const normForm = normalizePokemonSearchText(form.formName)
    const normDisplay = normalizePokemonSearchText(form.displayName)
    if (normForm === normTarget || normDisplay === normTarget) return form
  }

  // 2. 地区关键字匹配（如 `阿罗拉的样子` -> `formKey === 'alola'`）
  for (const { key, prefix } of REGIONAL_SUFFIX_PATTERNS) {
    if (normTarget.includes(prefix)) {
      const candidates = forms.filter(
        (f) => !f.isDefault && (f.formKey === key || f.formKey.startsWith(`${key}-`) || normalizePokemonSearchText(f.formName).includes(prefix)),
      )
      if (candidates.length === 1) return candidates[0]
      if (candidates.length > 1) {
        const sub = normTarget.replace(prefix, '').replace(/的样子/g, '')
        if (sub) {
          const hit = candidates.find(
            (f) =>
              normalizePokemonSearchText(f.formName).includes(sub) ||
              normalizePokemonSearchText(f.displayName).includes(sub),
          )
          if (hit) return hit
        }
        return candidates[0]
      }
    }
  }

  // 3. 模糊包含匹配
  const stripped = normTarget.replace(/(?:的样子|形态)$/g, '')
  for (const form of forms) {
    if (form.isDefault) continue
    const normForm = normalizePokemonSearchText(form.formName)
    const normDisplay = normalizePokemonSearchText(form.displayName)
    if (
      normForm.includes(normTarget) ||
      normTarget.includes(normForm) ||
      (stripped && (normForm.includes(stripped) || normDisplay.includes(stripped)))
    ) {
      return form
    }
  }

  return null
}

/** 构造指向指定形态的详情页路由 */
export function buildFormDetailUrl(paddedId: string, formKey?: string | null): string {
  const cleanKey = formKey?.trim()
  if (!cleanKey || cleanKey === 'default') {
    return `/pokemon/${paddedId}`
  }
  return `/pokemon/${paddedId}?form=${encodeURIComponent(cleanKey)}`
}

/** 判断指定形态是否命中特性筛选（支持区分普通/隐藏，精确或包含匹配） */
export function matchesAbilityOnForm(
  abilities: PokemonAbilityGroup,
  rawQuery: string,
  scope: AbilityMatchScope = 'all',
  exact = false,
): AbilityFormMatchResult {
  const qNorm = normalizePokemonSearchText(rawQuery)
  if (!qNorm) return { matched: true }

  const matchOne = (name: string): boolean => {
    const n = normalizePokemonSearchText(name)
    if (!n) return false
    if (exact) return n === qNorm
    if (n.includes(qNorm)) return true
    return rawQuery.trim().length >= 2 && matchPinyinScore(rawQuery, name) >= 65
  }

  if (scope === 'all' || scope === 'normal') {
    const hitNormal = abilities.normal.find(matchOne)
    if (hitNormal) {
      return { matched: true, matchedName: hitNormal, isHidden: false }
    }
  }

  if (scope === 'all' || scope === 'hidden') {
    const hitHidden = abilities.hidden.find(matchOne)
    if (hitHidden) {
      return { matched: true, matchedName: hitHidden, isHidden: true }
    }
  }

  return { matched: false }
}

/** 按真实形态维度聚合全图鉴特性统计（解决特性联想计数与特性弹窗口径一致） */
export function collectAbilityFormCounts(items: PokemonIndexItem[]): AbilityFormCountEntry[] {
  const map = new Map<string, { normal: number; hidden: number; total: number }>()

  for (const item of items) {
    const forms = getSpeciesForms(item)
    for (const form of forms) {
      const seenInForm = new Set<string>()
      for (const ab of form.abilities.normal) {
        if (!ab || ab === '未知') continue
        const rec = map.get(ab) ?? { normal: 0, hidden: 0, total: 0 }
        rec.normal += 1
        if (!seenInForm.has(ab)) {
          rec.total += 1
          seenInForm.add(ab)
        }
        map.set(ab, rec)
      }
      for (const ab of form.abilities.hidden) {
        if (!ab || ab === '未知') continue
        const rec = map.get(ab) ?? { normal: 0, hidden: 0, total: 0 }
        rec.hidden += 1
        if (!seenInForm.has(ab)) {
          rec.total += 1
          seenInForm.add(ab)
        }
        map.set(ab, rec)
      }
    }
  }

  return Array.from(map.entries())
    .map(([name, rec]) => ({
      name,
      count: rec.total,
      normalCount: rec.normal,
      hiddenCount: rec.hidden,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-Hans-CN'))
}

interface IndexedAliasItem {
  raw: string
  norm: string
  priority: number
}

interface FormSearchIndex {
  /** 仅该形态专属名称候选（含物种名+形态名组合、去除“的样子”变体） */
  formNames: string[]
  /** 该形态英文 slug 归一化 */
  formSlug: string
  /** 物种三语名归一化 */
  speciesZh: string
  speciesEn: string
  speciesJa: string
  /** 物种级别名（默认形态含 'default' 专属别名；非默认形态仅继承物种共享别名） */
  speciesAliases: IndexedAliasItem[]
  /** 非默认形态专属别名（如“水熊”、“老喷X”、“洗衣机”、“黑马王”） */
  formAliases: IndexedAliasItem[]
  /** 形态专属特性原文（供拼音匹配） */
  rawAbilities: string[]
  /** 形态专属特性归一化 */
  abilities: string[]
  /** 形态专属属性归一化 */
  types: string[]
  /** 地区图鉴编号归一化 */
  regionalDexValues: string[]
  /** 来源地区归一化 */
  originRegion: string
  idStr: string
  paddedId: string
  dexNumber: string
}

const formSearchIndexCache = new WeakMap<PokemonFormEntry, FormSearchIndex>()

function getFormSearchIndex(entry: PokemonFormEntry): FormSearchIndex {
  const cached = formSearchIndexCache.get(entry)
  if (cached) return cached

  const speciesZh = normalizePokemonSearchText(entry.nameZh)
  const speciesEn = normalizePokemonSearchText(entry.nameEn)
  const speciesJa = normalizePokemonSearchText(entry.nameJa)
  const formNamesSet = new Set<string>()

  const pushName = (raw: string | undefined) => {
    if (!raw) return
    const norm = normalizePokemonSearchText(raw)
    if (norm) formNamesSet.add(norm)
  }

  pushName(entry.formName)
  pushName(entry.displayName)

  if (!entry.isDefault) {
    const cleanForm = normalizePokemonSearchText(entry.formName)
    if (cleanForm && !cleanForm.includes(speciesZh)) {
      pushName(`${entry.nameZh}${entry.formName}`)
      pushName(`${entry.formName}${entry.nameZh}`)
    }
    const stripped = cleanForm.replace(/(?:的样子|形态)$/g, '')
    if (stripped && stripped !== cleanForm) {
      formNamesSet.add(stripped)
      if (!stripped.includes(speciesZh)) {
        formNamesSet.add(`${stripped}${speciesZh}`)
        formNamesSet.add(`${speciesZh}${stripped}`)
      }
    }
    // 针对 `阿罗拉六尾` 也反向支持 `六尾阿罗拉`
    for (const { key, prefix } of REGIONAL_SUFFIX_PATTERNS) {
      if (entry.formKey === key || entry.formKey.startsWith(`${key}-`)) {
        formNamesSet.add(`${prefix}${speciesZh}`)
        formNamesSet.add(`${speciesZh}${prefix}`)
      }
    }
  } else if (entry.species.defaultFormName) {
    pushName(entry.species.defaultFormName)
    pushName(`${entry.nameZh}${entry.species.defaultFormName}`)
  }

  const mapAliases = (
    records: ReadonlyArray<{ alias: string; priority?: number }>,
  ): IndexedAliasItem[] =>
    records
      .map((r) => ({
        raw: r.alias,
        norm: normalizePokemonSearchText(r.alias),
        priority: r.priority ?? 1,
      }))
      .filter((r) => Boolean(r.norm))

  const speciesAliases = entry.isDefault
    ? mapAliases(getPokemonAliasRecords(entry.id))
    : mapAliases(getSpeciesSharedAliasRecords(entry.id))
  const formAliases = entry.isDefault
    ? []
    : mapAliases(getPokemonAliasRecords(entry.id, entry.formKey))

  const formSlug = normalizePokemonSearchText(entry.slug)
  const idx: FormSearchIndex = {
    formNames: Array.from(formNamesSet),
    formSlug,
    speciesZh,
    speciesEn,
    speciesJa,
    speciesAliases,
    formAliases,
    rawAbilities: entry.allAbilities.filter(Boolean),
    abilities: entry.allAbilities.map(normalizePokemonSearchText).filter(Boolean),
    types: entry.types.map(normalizePokemonSearchText).filter(Boolean),
    regionalDexValues: Object.values(entry.species.regionalDex ?? {})
      .map((v) => v.toLowerCase().replace(/^#/, ''))
      .filter(Boolean),
    originRegion: normalizePokemonSearchText(entry.originRegion),
    idStr: String(entry.id),
    paddedId: entry.paddedId.toLowerCase(),
    dexNumber: entry.dexNumber.toLowerCase(),
  }

  formSearchIndexCache.set(entry, idx)
  return idx
}

export interface FormScoreDetail {
  score: number
  matchedByFormName: boolean
}

/**
 * 为单个形态实体打分：
 * - 返回 `score = Infinity` 表示不匹配；
 * - 返回 `matchedByFormName = true` 表示明确命中了该非默认形态的专属名称或英文 slug。
 */
export function scoreFormSearchMatch(
  entry: PokemonFormEntry,
  rawQuery: string,
  options?: { includeAbility?: boolean; includeType?: boolean; includeRegion?: boolean; includeDex?: boolean },
): FormScoreDetail {
  const trimmed = rawQuery.trim()
  if (!trimmed) return { score: Number.POSITIVE_INFINITY, matchedByFormName: false }

  const variants = expandSearchQueryVariants(trimmed)
  if (variants.length === 0) return { score: Number.POSITIVE_INFINITY, matchedByFormName: false }

  const includeAbility = options?.includeAbility !== false
  const includeType = options?.includeType !== false
  const includeRegion = options?.includeRegion !== false
  const includeDex = options?.includeDex !== false

  const idx = getFormSearchIndex(entry)
  const qLower = trimmed.toLowerCase()
  const qDigits = qLower.replace(/^#/, '')
  const isPureDigits = /^\d+$/.test(qDigits)

  let bestScore = Number.POSITIVE_INFINITY
  let matchedByFormName = false

  const consider = (score: number, byFormName: boolean) => {
    if (score < bestScore) {
      bestScore = score
      matchedByFormName = byFormName
    } else if (score === bestScore && byFormName) {
      matchedByFormName = true
    }
  }

  // 1. 编号精准 / 前缀 / 包含匹配（仅默认形态优先）
  if (includeDex && qDigits) {
    if (idx.idStr === qDigits || idx.paddedId === qDigits || idx.dexNumber === qLower) {
      consider(entry.isDefault ? 1 : 4, false)
    } else if (isPureDigits && (idx.paddedId.startsWith(qDigits) || idx.idStr.startsWith(qDigits))) {
      consider(entry.isDefault ? 12 : 16, false)
    } else if (
      isPureDigits &&
      (idx.paddedId.includes(qDigits) ||
        idx.regionalDexValues.some((v) => v.includes(qDigits)))
    ) {
      consider(entry.isDefault ? 30 : 34, false)
    }
  }

  for (const v of variants) {
    if (!v) continue

    // 2. 物种名称匹配
    if (idx.speciesZh === v || idx.speciesEn === v || idx.speciesJa === v) {
      consider(entry.isDefault ? 1 : 6, false)
    } else if (
      idx.speciesZh.startsWith(v) ||
      idx.speciesEn.startsWith(v) ||
      idx.speciesJa.startsWith(v)
    ) {
      consider(entry.isDefault ? 10 : 15, false)
    } else if (
      idx.speciesZh.includes(v) ||
      idx.speciesEn.includes(v) ||
      idx.speciesJa.includes(v)
    ) {
      consider(entry.isDefault ? 22 : 27, false)
    }

    // 2.5 中文社区俗称、外号与港台旧译名匹配
    for (const sa of idx.speciesAliases) {
      const prioOffset = (sa.priority - 1) * 0.2
      if (sa.norm === v) {
        consider((entry.isDefault ? 1.2 : 6.5) + prioOffset, false)
      } else if (sa.norm.startsWith(v)) {
        consider((entry.isDefault ? 10.5 : 15.5) + prioOffset, false)
      } else if (v.length >= 2 && sa.norm.includes(v)) {
        consider((entry.isDefault ? 23 : 28) + prioOffset, false)
      }
    }

    if (!entry.isDefault && idx.formAliases.length > 0) {
      const speciesAliasAlreadyMatches = idx.speciesAliases.some(
        (sa) => sa.norm === v || sa.norm.startsWith(v) || (v.length >= 2 && sa.norm.includes(v)),
      )
      for (const fa of idx.formAliases) {
        const prioOffset = (fa.priority - 1) * 0.2
        if (fa.norm === v) {
          consider(0.7 + prioOffset, true)
        } else if (fa.norm.startsWith(v)) {
          consider(
            (speciesAliasAlreadyMatches ? 6.8 : 3.5) + prioOffset,
            !speciesAliasAlreadyMatches,
          )
        } else if (v.length >= 2 && fa.norm.includes(v)) {
          consider(
            (speciesAliasAlreadyMatches ? 27.5 : 9) + prioOffset,
            !speciesAliasAlreadyMatches,
          )
        }
      }
    }

    // 3. 非默认形态专属名称与英文 slug 匹配
    if (!entry.isDefault) {
      for (const fn of idx.formNames) {
        if (fn === v) {
          consider(0.5, true)
        } else if (fn.startsWith(v)) {
          const isOnlySpeciesHit = idx.speciesZh.startsWith(v)
          consider(isOnlySpeciesHit ? 14 : 3, !isOnlySpeciesHit)
        } else if (fn.includes(v)) {
          const isOnlySpeciesHit = idx.speciesZh.includes(v)
          consider(isOnlySpeciesHit ? 26 : 8, !isOnlySpeciesHit)
        }
      }
      if (idx.formSlug && idx.formSlug !== idx.speciesEn) {
        if (idx.formSlug === v) {
          consider(0.8, true)
        } else if (idx.formSlug.startsWith(v)) {
          const isOnlySpeciesHit = idx.speciesEn.startsWith(v)
          consider(isOnlySpeciesHit ? 14 : 5, !isOnlySpeciesHit)
        } else if (idx.formSlug.includes(v)) {
          const isOnlySpeciesHit = idx.speciesEn.includes(v)
          consider(isOnlySpeciesHit ? 26 : 11, !isOnlySpeciesHit)
        }
      }
    } else if (entry.species.defaultFormName) {
      for (const fn of idx.formNames) {
        if (fn === v) consider(1.5, false)
        else if (fn.includes(v)) consider(14, false)
      }
    }

    // 4. 形态专属特性匹配
    if (includeAbility) {
      for (const ab of idx.abilities) {
        if (ab === v) {
          consider(entry.isDefault ? 18 : 19, false)
        } else if (ab.includes(v)) {
          consider(entry.isDefault ? 32 : 33, false)
        }
      }
    }

    // 5. 形态专属属性匹配
    if (includeType) {
      for (const t of idx.types) {
        if (t === v) {
          consider(entry.isDefault ? 28 : 29, false)
        } else if (t.includes(v)) {
          consider(entry.isDefault ? 38 : 39, false)
        }
      }
    }

    // 6. 来源地区匹配（如“关都”“帕底亚”）
    if (includeRegion && idx.originRegion && idx.originRegion.includes(v)) {
      consider(entry.isDefault ? 36 : 42, false)
    }
  }

  // 7. 拼音首字母与全拼匹配（仅在纯 ASCII 字母查询时触发，避免影响中文/日文/编号检索）
  const speciesPy = matchPinyinScore(trimmed, entry.nameZh)
  if (speciesPy >= 95) {
    consider(entry.isDefault ? 1.8 : 6.8, false)
  } else if (speciesPy >= 80) {
    consider(entry.isDefault ? 11.5 : 16.5, false)
  } else if (speciesPy >= 65) {
    consider(entry.isDefault ? 13.5 : 18.5, false)
  } else if (speciesPy >= 40) {
    consider(entry.isDefault ? 24.5 : 29.5, false)
  } else if (speciesPy >= 20) {
    consider(entry.isDefault ? 35 : 41, false)
  }

  if (!entry.isDefault) {
    const formDisplayPy = Math.max(
      matchPinyinScore(trimmed, entry.displayName),
      matchPinyinScore(trimmed, entry.formName),
    )
    if (formDisplayPy >= 65 && formDisplayPy > speciesPy) {
      const specificFormPy = speciesPy < 65
      if (formDisplayPy >= 95) {
        consider(specificFormPy ? 2.2 : 6.6, specificFormPy)
      } else if (formDisplayPy >= 80) {
        consider(specificFormPy ? 6.2 : 16, specificFormPy)
      } else {
        consider(specificFormPy ? 12.5 : 18, specificFormPy)
      }
    }
  }

  // 别名拼音精确匹配（要求查询长度 >= 3 且首字母/全拼完全匹配，如 laoban / dilong / xyj / wbl）
  const cleanAsciiLen = trimmed.replace(/[\s\-_'’·・.]+/g, '').length
  if (cleanAsciiLen >= 3) {
    for (const sa of idx.speciesAliases) {
      if (matchPinyinScore(trimmed, sa.raw) >= 95) {
        const prioOffset = (sa.priority - 1) * 0.2
        consider((entry.isDefault ? 3.8 : 8.5) + prioOffset, false)
      }
    }
    if (!entry.isDefault) {
      for (const fa of idx.formAliases) {
        if (matchPinyinScore(trimmed, fa.raw) >= 95) {
          const prioOffset = (fa.priority - 1) * 0.2
          consider(2.5 + prioOffset, true)
        }
      }
    }
  }

  if (includeAbility && cleanAsciiLen >= 2) {
    for (const ab of idx.rawAbilities) {
      const abPy = matchPinyinScore(trimmed, ab)
      if (abPy >= 95) {
        consider(entry.isDefault ? 20.5 : 21.5, false)
      } else if (abPy >= 80) {
        consider(entry.isDefault ? 33.5 : 34.5, false)
      }
    }
  }

  return { score: bestScore, matchedByFormName }
}

/**
 * 在全图鉴物种+形态中执行统一排序搜索（供顶栏、对比页、对战选人复用）。
 */
export function searchPokemonForms(
  items: PokemonIndexItem[],
  rawQuery: string,
  options?: {
    limit?: number
    includeAbility?: boolean
    includeType?: boolean
    includeRegion?: boolean
    includeDex?: boolean
  },
): FormSearchMatch[] {
  const trimmed = rawQuery.trim()
  if (!trimmed) return []

  const results: FormSearchMatch[] = []
  for (const item of items) {
    const forms = getSpeciesForms(item)
    const speciesMatches: FormSearchMatch[] = []
    let hasSpecificFormHit = false

    for (const form of forms) {
      const detail = scoreFormSearchMatch(form, trimmed, options)
      if (!Number.isFinite(detail.score)) continue
      if (!form.isDefault && detail.matchedByFormName) {
        hasSpecificFormHit = true
      }
      speciesMatches.push({
        entry: form,
        score: detail.score,
        matchedByFormName: detail.matchedByFormName,
      })
    }

    if (speciesMatches.length === 0) continue

    if (hasSpecificFormHit) {
      // 用户明确搜了特定形态（如“超级喷火龙 X”或“阿罗拉六尾”）：只推具体命中的形态
      for (const m of speciesMatches) {
        if (!m.entry.isDefault && m.matchedByFormName) {
          results.push(m)
        }
      }
    } else {
      // 用户搜物种名/编号（如“喷火龙”）：默认形态最前，同时带出其子形态方便一键直达
      for (const m of speciesMatches) {
        results.push(m)
      }
    }
  }

  results.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score
    if (a.entry.id !== b.entry.id) return a.entry.id - b.entry.id
    if (a.entry.isDefault !== b.entry.isDefault) return a.entry.isDefault ? -1 : 1
    return a.entry.formKey.localeCompare(b.entry.formKey)
  })

  const limit = options?.limit ?? 18
  return limit > 0 ? results.slice(0, limit) : results
}
