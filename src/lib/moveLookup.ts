import {
  findSpeciesForm,
  getSpeciesForms,
  matchesAbilityOnForm,
} from './pokemonSearch.ts'
import { normalizeTypeZh } from './typeColors.ts'
import type {
  EggParentsMap,
  MoveEntryDict,
  MoveLearnsetData,
  MoveMethodBucket,
  PokemonAbilityGroup,
  PokemonIndexItem,
  PokemonTypeZh,
} from '../types/pokemon.ts'

export const METHOD_BIT: Record<MoveMethodBucket, number> = {
  levelUp: 1,
  tm: 2,
  egg: 4,
  tutor: 8,
  preEvo: 16,
}

export const METHOD_ORDER: MoveMethodBucket[] = ['levelUp', 'tm', 'egg', 'tutor', 'preEvo']

export const METHOD_LABELS: Record<MoveMethodBucket, string> = {
  levelUp: '升级',
  tm: '学习器',
  egg: '蛋招式',
  tutor: '传授',
  preEvo: '进化前',
}

/** 从位掩码解析出命中的习得方式桶（按省事度优先顺序） */
export function parseMethodMask(mask: number): MoveMethodBucket[] {
  const result: MoveMethodBucket[] = []
  for (const bucket of METHOD_ORDER) {
    if ((mask & METHOD_BIT[bucket]) !== 0) {
      result.push(bucket)
    }
  }
  return result
}

/**
 * 习得省事度评分（数值越小越省事）：
 * 升级(1) < 学习器(2) < 传授(3) < 进化前(4) < 蛋招式(5)
 */
export function getEaseScore(mask: number): number {
  if ((mask & METHOD_BIT.levelUp) !== 0) return 1
  if ((mask & METHOD_BIT.tm) !== 0) return 2
  if ((mask & METHOD_BIT.tutor) !== 0) return 3
  if ((mask & METHOD_BIT.preEvo) !== 0) return 4
  if ((mask & METHOD_BIT.egg) !== 0) return 5
  return 9
}

export function isEasyMethodMask(mask: number): boolean {
  return (mask & (METHOD_BIT.levelUp | METHOD_BIT.tm)) !== 0
}

export function hasNonEggMethodMask(mask: number): boolean {
  return (mask & ~METHOD_BIT.egg) !== 0
}

function resolveFormMeta(
  item: PokemonIndexItem,
  formKey: string,
): {
  formName?: string
  mediaId: number
  types: PokemonTypeZh[]
  baseStats: PokemonIndexItem['baseStats']
  abilities: string[]
  abilitiesDetail: PokemonAbilityGroup
} {
  const cleanKey = formKey.trim()
  const forms = getSpeciesForms(item)
  const defaultForm = forms[0]
  if (!cleanKey || cleanKey === 'default') {
    return {
      formName: undefined,
      mediaId: defaultForm.mediaId,
      types: defaultForm.types,
      baseStats: defaultForm.baseStats,
      abilities: defaultForm.allAbilities,
      abilitiesDetail: defaultForm.abilities,
    }
  }

  const matched = forms.find((f) => f.formKey === cleanKey)
  if (matched) {
    return {
      formName: matched.isDefault ? undefined : matched.formName,
      mediaId: matched.mediaId,
      types: matched.types,
      baseStats: matched.baseStats,
      abilities: matched.allAbilities,
      abilitiesDetail: matched.abilities,
    }
  }

  const fallback = findSpeciesForm(item, cleanKey)
  return {
    formName: cleanKey,
    mediaId: fallback.mediaId,
    types: fallback.types,
    baseStats: fallback.baseStats,
    abilities: fallback.allAbilities,
    abilitiesDetail: fallback.abilities,
  }
}

function appendHints(target: string[], rawHint?: string): void {
  if (!rawHint) return
  for (const part of rawHint.split('/')) {
    const cleaned = part.trim()
    if (cleaned && !target.includes(cleaned)) {
      target.push(cleaned)
    }
  }
}

export interface MoveLearnerItem {
  id: number
  paddedId: string
  nameZh: string
  nameEn: string
  formKey: string
  formName?: string
  mediaId: number
  types: PokemonTypeZh[]
  baseStats: PokemonIndexItem['baseStats']
  abilities: string[]
  abilitiesDetail: PokemonAbilityGroup
  methodMask: number
  methods: MoveMethodBucket[]
  hints: string[]
  hintText: string
  isStab: boolean
  hasPreEvo: boolean
  easeScore: number
}

export interface GetMoveLearnersOptions {
  gen: number | 'all'
  method: MoveMethodBucket | 'all'
  attackType?: string
}

/**
 * 查询某个招式的习得宝可梦清单，按 `pid + formKey` 去重合并。
 */
export function getMoveLearners(
  moveId: number,
  learnsets: MoveLearnsetData,
  indexMap: Map<number, PokemonIndexItem>,
  options: GetMoveLearnersOptions,
): MoveLearnerItem[] {
  const tuples = learnsets.byMove[String(moveId)]
  if (!tuples || tuples.length === 0) return []

  const reqGen = options.gen
  const reqBit = options.method === 'all' ? 0 : METHOD_BIT[options.method]
  const normAttackType = options.attackType ? normalizeTypeZh(options.attackType) : null

  const merged = new Map<
    string,
    { pid: number; formKey: string; mask: number; hints: string[] }
  >()

  for (const tup of tuples) {
    const [pid, formIdx, gen, mask, hint] = tup
    if (reqGen !== 'all' && gen !== reqGen) continue
    if (reqBit !== 0 && (mask & reqBit) === 0) continue

    const formKey = learnsets.formKeys[formIdx] ?? ''
    const key = `${pid}:${formKey}`
    const existing = merged.get(key)
    if (!existing) {
      const hints: string[] = []
      appendHints(hints, hint)
      merged.set(key, { pid, formKey, mask, hints })
    } else {
      existing.mask |= mask
      appendHints(existing.hints, hint)
    }
  }

  const out: MoveLearnerItem[] = []
  for (const rec of merged.values()) {
    const item = indexMap.get(rec.pid)
    if (!item) continue
    const formMeta = resolveFormMeta(item, rec.formKey)
    const isStab = Boolean(normAttackType && formMeta.types.includes(normAttackType))
    const methods = parseMethodMask(rec.mask)
    out.push({
      id: item.id,
      paddedId: item.paddedId,
      nameZh: item.nameZh,
      nameEn: item.nameEn,
      formKey: rec.formKey,
      formName: formMeta.formName,
      mediaId: formMeta.mediaId,
      types: formMeta.types,
      baseStats: formMeta.baseStats,
      abilities: formMeta.abilities,
      abilitiesDetail: formMeta.abilitiesDetail,
      methodMask: rec.mask,
      methods,
      hints: rec.hints,
      hintText: rec.hints.slice(0, 3).join(' / '),
      isStab,
      hasPreEvo: (rec.mask & METHOD_BIT.preEvo) !== 0,
      easeScore: getEaseScore(rec.mask),
    })
  }

  out.sort((a, b) => {
    if (a.easeScore !== b.easeScore) return a.easeScore - b.easeScore
    if (a.id !== b.id) return a.id - b.id
    return a.formKey.localeCompare(b.formKey)
  })
  return out
}

export type ComboMethodFilter = 'all' | 'noEgg' | 'easyOnly'
export type ComboSortBy = 'ease' | 'id' | 'total' | 'spe' | 'atk' | 'spa'

export interface ComboSlotQuery {
  moveIds: number[]
  methodFilter?: ComboMethodFilter
}

export interface ComboMatchedSlot {
  slotIndex: number
  moveId: number
  moveName: string
  methodMask: number
  hint: string
}

export interface ComboMatchItem {
  id: number
  paddedId: string
  nameZh: string
  nameEn: string
  formKey: string
  formName?: string
  mediaId: number
  types: PokemonTypeZh[]
  abilities: string[]
  abilitiesDetail: PokemonAbilityGroup
  eggGroups: string[]
  baseStats: PokemonIndexItem['baseStats']
  easeTotal: number
  matchedSlots: ComboMatchedSlot[]
}

export interface ComboNearMatchItem extends ComboMatchItem {
  missingSlotIndex: number
}

export interface QueryMoveComboOptions {
  gen: number | 'all'
  ability?: string
  type?: string
  eggGroup?: string
  onlyCaught?: Set<number>
  sortBy?: ComboSortBy
  moveNameById?: Map<number, string>
}

export interface ComboQueryResult {
  matches: ComboMatchItem[]
  allGenCountHint: number | null
  nearMatches: ComboNearMatchItem[]
  activeSlotCount: number
}

function matchesSlotMethodFilter(mask: number, filter: ComboMethodFilter): boolean {
  if (filter === 'noEgg') return hasNonEggMethodMask(mask)
  if (filter === 'easyOnly') return isEasyMethodMask(mask)
  return mask > 0
}

function sortComboItems<T extends ComboMatchItem>(items: T[], sortBy: ComboSortBy): T[] {
  return [...items].sort((a, b) => {
    if (sortBy === 'ease') {
      if (a.easeTotal !== b.easeTotal) return a.easeTotal - b.easeTotal
      if (a.baseStats.total !== b.baseStats.total) return b.baseStats.total - a.baseStats.total
      return a.id - b.id
    }
    if (sortBy === 'total') {
      if (a.baseStats.total !== b.baseStats.total) return b.baseStats.total - a.baseStats.total
      return a.id - b.id
    }
    if (sortBy === 'spe') {
      if (a.baseStats.spe !== b.baseStats.spe) return b.baseStats.spe - a.baseStats.spe
      return a.id - b.id
    }
    if (sortBy === 'atk') {
      if (a.baseStats.atk !== b.baseStats.atk) return b.baseStats.atk - a.baseStats.atk
      return a.id - b.id
    }
    if (sortBy === 'spa') {
      if (a.baseStats.spa !== b.baseStats.spa) return b.baseStats.spa - a.baseStats.spa
      return a.id - b.id
    }
    if (a.id !== b.id) return a.id - b.id
    return a.formKey.localeCompare(b.formKey)
  })
}

/**
 * 多招式组合反查（Slot-based AND-of-ORs）。
 * - 槽间为 AND，槽内 moveIds[] 为 OR；
 * - 严格在目标单世代内匹配（或 gen = 'all' 时跨世代并集）；
 * - 附带 allGenCountHint 与 nearMatches（差 1 槽近邻候选）。
 */
export function queryMoveCombo(
  slots: ComboSlotQuery[],
  learnsets: MoveLearnsetData,
  indexItems: PokemonIndexItem[],
  options: QueryMoveComboOptions,
): ComboQueryResult {
  const activeSlots = slots
    .map((slot, rawIndex) => ({
      slotIndex: rawIndex,
      moveIds: Array.from(new Set(slot.moveIds.filter((id) => Number.isFinite(id) && id > 0))),
      methodFilter: slot.methodFilter ?? 'all',
    }))
    .filter((s) => s.moveIds.length > 0)

  if (activeSlots.length === 0) {
    return {
      matches: [],
      allGenCountHint: null,
      nearMatches: [],
      activeSlotCount: 0,
    }
  }

  const indexMap = new Map<number, PokemonIndexItem>()
  for (const it of indexItems) indexMap.set(it.id, it)

  const normTypeFilter = options.type && options.type !== 'all' ? normalizeTypeZh(options.type) : null
  const abilityFilter = options.ability && options.ability !== 'all' ? options.ability.trim() : ''
  const eggGroupFilter = options.eggGroup && options.eggGroup !== 'all' ? options.eggGroup.trim() : ''
  const sortBy = options.sortBy ?? 'ease'

  const passesFormFilters = (
    item: PokemonIndexItem,
    formMeta: ReturnType<typeof resolveFormMeta>,
  ): boolean => {
    if (options.onlyCaught && !options.onlyCaught.has(item.id)) return false
    if (normTypeFilter && !formMeta.types.includes(normTypeFilter)) return false
    if (
      abilityFilter &&
      !matchesAbilityOnForm(formMeta.abilitiesDetail, abilityFilter, 'all', true).matched
    ) {
      return false
    }
    if (eggGroupFilter && !(item.eggGroups ?? []).includes(eggGroupFilter)) return false
    return true
  }

  const buildSlotMapsForGen = (targetGen: number | 'all') => {
    // 每槽位：entityKey (`pid:formKey`) -> 最优匹配凭证
    const slotMaps: Array<Map<string, ComboMatchedSlot & { pid: number; formKey: string; ease: number }>> = []
    const allEntityKeys = new Set<string>()

    for (const slot of activeSlots) {
      const entityBest = new Map<string, ComboMatchedSlot & { pid: number; formKey: string; ease: number }>()
      for (const mid of slot.moveIds) {
        const tuples = learnsets.byMove[String(mid)]
        if (!tuples) continue
        // 先按 entity 汇总当前 moveId 在目标世代内的掩码与提示
        const perEntity = new Map<string, { pid: number; formKey: string; mask: number; hints: string[] }>()
        for (const tup of tuples) {
          const [pid, formIdx, gen, mask, hint] = tup
          if (targetGen !== 'all' && gen !== targetGen) continue
          const formKey = learnsets.formKeys[formIdx] ?? ''
          const key = `${pid}:${formKey}`
          const prev = perEntity.get(key)
          if (!prev) {
            const hints: string[] = []
            appendHints(hints, hint)
            perEntity.set(key, { pid, formKey, mask, hints })
          } else {
            prev.mask |= mask
            appendHints(prev.hints, hint)
          }
        }

        const moveName = options.moveNameById?.get(mid) ?? `#${mid}`
        for (const [key, agg] of perEntity.entries()) {
          if (!matchesSlotMethodFilter(agg.mask, slot.methodFilter)) continue
          const ease = getEaseScore(agg.mask)
          const prevBest = entityBest.get(key)
          if (!prevBest || ease < prevBest.ease) {
            entityBest.set(key, {
              slotIndex: slot.slotIndex,
              moveId: mid,
              moveName,
              methodMask: agg.mask,
              hint: agg.hints.slice(0, 2).join(' / '),
              pid: agg.pid,
              formKey: agg.formKey,
              ease,
            })
            allEntityKeys.add(key)
          }
        }
      }
      slotMaps.push(entityBest)
    }

    return { slotMaps, allEntityKeys }
  }

  const runForGen = (targetGen: number | 'all', includeNear: boolean) => {
    const { slotMaps, allEntityKeys } = buildSlotMapsForGen(targetGen)
    const exactList: ComboMatchItem[] = []
    const exactKeys = new Set<string>()
    const nearRaw: ComboNearMatchItem[] = []

    const n = slotMaps.length
    for (const key of allEntityKeys) {
      let hitCount = 0
      let missingPos = -1
      let easeTotal = 0
      const matchedSlots: ComboMatchedSlot[] = []
      let pid = 0
      let formKey = ''

      for (let i = 0; i < n; i++) {
        const hit = slotMaps[i].get(key)
        if (hit) {
          hitCount++
          easeTotal += hit.ease
          pid = hit.pid
          formKey = hit.formKey
          matchedSlots.push({
            slotIndex: hit.slotIndex,
            moveId: hit.moveId,
            moveName: hit.moveName,
            methodMask: hit.methodMask,
            hint: hit.hint,
          })
        } else {
          missingPos = i
        }
      }

      if (hitCount !== n && !(includeNear && n >= 2 && hitCount === n - 1)) {
        continue
      }
      const item = indexMap.get(pid)
      if (!item) continue
      const formMeta = resolveFormMeta(item, formKey)
      if (!passesFormFilters(item, formMeta)) continue

      const baseObj: ComboMatchItem = {
        id: item.id,
        paddedId: item.paddedId,
        nameZh: item.nameZh,
        nameEn: item.nameEn,
        formKey,
        formName: formMeta.formName,
        mediaId: formMeta.mediaId,
        types: formMeta.types,
        abilities: formMeta.abilities,
        abilitiesDetail: formMeta.abilitiesDetail,
        eggGroups: item.eggGroups ?? [],
        baseStats: formMeta.baseStats,
        easeTotal,
        matchedSlots,
      }

      if (hitCount === n) {
        exactKeys.add(key)
        exactList.push(baseObj)
      } else if (includeNear && missingPos >= 0) {
        nearRaw.push({
          ...baseObj,
          missingSlotIndex: activeSlots[missingPos].slotIndex,
        })
      }
    }

    return {
      matches: sortComboItems(exactList, sortBy),
      nearMatches: sortComboItems(nearRaw, sortBy).slice(0, 30),
    }
  }

  const primary = runForGen(options.gen, activeSlots.length >= 2)
  let allGenCountHint: number | null = null
  if (options.gen !== 'all' && primary.matches.length === 0) {
    allGenCountHint = runForGen('all', false).matches.length
  }

  return {
    matches: primary.matches,
    allGenCountHint,
    nearMatches: activeSlots.length >= 2 && primary.matches.length <= 2 ? primary.nearMatches : [],
    activeSlotCount: activeSlots.length,
  }
}

export interface EggParentCandidate {
  pid: number
  paddedId: string
  nameZh: string
  types: PokemonTypeZh[]
  eggGroups: string[]
  genderRatio: string
  methodMask: number
  methods: MoveMethodBucket[]
  hint: string
  source: 'official' | 'eggGroup'
  canBeMale: boolean
  chain: boolean
  preGen: boolean
  wild: boolean
}

export interface EggParentsQueryResult {
  targetPid: number
  targetNameZh: string
  moveId: number
  gen: number
  targetEggGroups: string[]
  targetGenderRatio: string
  isFemaleOnly: boolean
  isMaleOnly: boolean
  isGenderless: boolean
  isUndiscovered: boolean
  chain: boolean
  preGen: boolean
  wild: boolean
  picnicMirrorHerbEligible: boolean
  parents: EggParentCandidate[]
}

export interface QueryEggParentsOptions {
  /** 是否在官方亲代列表为空时补充同蛋群兜底候选（默认 true） */
  includeEggGroupFallback?: boolean
}

function parseGenderFlags(genderRatio: string): {
  isFemaleOnly: boolean
  isMaleOnly: boolean
  isGenderless: boolean
} {
  const s = (genderRatio || '').trim()
  if (!s || s.includes('无性别') || s === '—') {
    return { isFemaleOnly: false, isMaleOnly: false, isGenderless: s.includes('无性别') }
  }
  const hasMale = /雄|♂/.test(s)
  const hasFemale = /雌|♀/.test(s)
  const maleZero = /(?:雄性?|♂)\s*0(?:\.0+)?%|0(?:\.0+)?%\s*(?:雄性?|♂)/.test(s)
  const femaleZero = /(?:雌性?|♀)\s*0(?:\.0+)?%|0(?:\.0+)?%\s*(?:雌性?|♀)/.test(s)
  const onlyFemale = s.includes('只有雌') || s.includes('全部雌') || maleZero || (hasFemale && !hasMale)
  const onlyMale = s.includes('只有雄') || s.includes('全部雄') || femaleZero || (hasMale && !hasFemale)
  return {
    isFemaleOnly: onlyFemale,
    isMaleOnly: onlyMale,
    isGenderless: false,
  }
}

/**
 * 查询某只宝可梦在指定世代遗传指定蛋招式的 1 步直系亲本列表。
 * 结合 egg-parents.json 的官方 data-msp / 亲代图标列表 + 同蛋群可公方兜底。
 */
export function queryEggParents(
  targetPid: number,
  moveId: number,
  gen: number,
  learnsets: MoveLearnsetData,
  eggParents: EggParentsMap,
  indexItems: PokemonIndexItem[],
  options: QueryEggParentsOptions = {},
): EggParentsQueryResult {
  const indexMap = new Map<number, PokemonIndexItem>()
  for (const it of indexItems) indexMap.set(it.id, it)

  const target = indexMap.get(targetPid)
  const targetEggGroups = target?.eggGroups ?? []
  const targetGenderRatio = target?.genderRatio ?? ''
  const gFlags = parseGenderFlags(targetGenderRatio)
  const isUndiscovered = targetEggGroups.length === 0 || targetEggGroups.every((eg) => eg.includes('未发现'))

  const officialRec = eggParents[String(targetPid)]?.[`${gen}:${moveId}`]
  const chain = Boolean(officialRec?.chain)
  const preGen = Boolean(officialRec?.preGen)
  const wild = Boolean(officialRec?.wild)

  // 建立该 moveId 在目标世代所有习得者（默认/全形态聚合到 pid 维度）
  const learnerByPid = new Map<number, { mask: number; hints: string[] }>()
  for (const tup of learnsets.byMove[String(moveId)] ?? []) {
    const [pid, _formIdx, tGen, mask, hint] = tup
    if (tGen !== gen) continue
    const prev = learnerByPid.get(pid)
    if (!prev) {
      const hints: string[] = []
      appendHints(hints, hint)
      learnerByPid.set(pid, { mask, hints })
    } else {
      prev.mask |= mask
      appendHints(prev.hints, hint)
    }
  }

  const parents: EggParentCandidate[] = []
  const seenPids = new Set<number>()

  const pushCandidate = (pid: number, source: 'official' | 'eggGroup') => {
    if (seenPids.has(pid) || pid === targetPid) return
    const pItem = indexMap.get(pid)
    if (!pItem) return
    const pg = parseGenderFlags(pItem.genderRatio ?? '')
    const canBeMale = !pg.isFemaleOnly && !pg.isGenderless
    const learn = learnerByPid.get(pid)
    const mask = learn?.mask ?? 0
    const hints = learn?.hints ?? []

    seenPids.add(pid)
    parents.push({
      pid,
      paddedId: pItem.paddedId,
      nameZh: pItem.nameZh,
      types: pItem.types,
      eggGroups: pItem.eggGroups ?? [],
      genderRatio: pItem.genderRatio ?? '',
      methodMask: mask,
      methods: parseMethodMask(mask),
      hint: hints.slice(0, 2).join(' / ') || (source === 'official' ? '官方亲代' : '同蛋群'),
      source,
      canBeMale,
      chain,
      preGen,
      wild,
    })
  }

  // 1. 官方直系亲代（来自 52poke ZIM data-msp 或亲代图标）
  for (const pid of officialRec?.parents ?? []) {
    pushCandidate(pid, 'official')
  }

  // 2. 若官方记录无亲代且允许兜底，按共享蛋群 + 可为雄性 + 当世代会该招式筛选
  const allowFallback = options.includeEggGroupFallback !== false
  if (allowFallback && parents.length === 0 && !isUndiscovered) {
    const validGroups = new Set(targetEggGroups.filter((eg) => !eg.includes('未发现') && !eg.includes('百变怪')))
    for (const [pid, learn] of learnerByPid.entries()) {
      if (pid === targetPid || seenPids.has(pid)) continue
      const pItem = indexMap.get(pid)
      if (!pItem) continue
      const pGroups = pItem.eggGroups ?? []
      if (!pGroups.some((eg) => validGroups.has(eg))) continue
      const pg = parseGenderFlags(pItem.genderRatio ?? '')
      if (pg.isFemaleOnly || pg.isGenderless) continue
      // 优先非纯蛋招式来源，但也保留可连锁的蛋招式亲代
      if (learn.mask > 0) {
        pushCandidate(pid, 'eggGroup')
      }
    }
  }

  // 排序：官方直系优先 > 习得省事度 > 图鉴编号
  parents.sort((a, b) => {
    if (a.source !== b.source) return a.source === 'official' ? -1 : 1
    const ea = getEaseScore(a.methodMask)
    const eb = getEaseScore(b.methodMask)
    if (ea !== eb) return ea - eb
    return a.pid - b.pid
  })

  return {
    targetPid,
    targetNameZh: target?.nameZh ?? `#${targetPid}`,
    moveId,
    gen,
    targetEggGroups,
    targetGenderRatio,
    isFemaleOnly: gFlags.isFemaleOnly,
    isMaleOnly: gFlags.isMaleOnly,
    isGenderless: gFlags.isGenderless,
    isUndiscovered,
    chain,
    preGen,
    wild,
    picnicMirrorHerbEligible: gen >= 9,
    parents,
  }
}

// ---------------------------------------------------------------------------
// 2–3 步跨蛋群遗传链 BFS 查找（findMultiStepEggChains）
// ---------------------------------------------------------------------------

export interface EggChainNode {
  pid: number
  paddedId: string
  nameZh: string
  types: PokemonTypeZh[]
  eggGroups: string[]
  genderRatio: string
  role: 'source' | 'bridge' | 'target'
  methodMask: number
  methods: MoveMethodBucket[]
  hint: string
  easeScore: number
}

export interface EggChainEdge {
  fromPid: number
  toPid: number
  sharedEggGroups: string[]
  primaryEggGroup: string
  isOfficialParent: boolean
}

export interface MultiStepEggChainPath {
  /** 遗传步数：1=直系亲本，2=1只双蛋群桥梁，3=2只双蛋群桥梁 */
  steps: 1 | 2 | 3
  /** 物种链：[起始亲本, ...中间桥接亲本, 目标子代] */
  nodes: EggChainNode[]
  /** 逐步交配边（长度等于 steps） */
  edges: EggChainEdge[]
  /** 依次跨越的蛋群轨迹，如 ['不定形', '水中1', '怪兽'] */
  eggGroupTrail: string[]
  /** 综合便捷度评分（越小越推荐） */
  score: number
  /** 一句话可读路径摘要 */
  summary: string
}

export interface FindMultiStepEggChainsOptions {
  /** 目标世代（1–9） */
  gen: number
  learnsets: MoveLearnsetData
  indexItems: PokemonIndexItem[]
  eggParents?: EggParentsMap
  /** 当 moveName 为中文招式名时提供招式词典用于映射 moveId */
  moves?: ReadonlyArray<Pick<MoveEntryDict, 'id' | 'nameZh'> & { aliases?: string[] }>
  /** 显式传入 moveId（优先级高于 moveName 文本查表） */
  moveId?: number
  /** 最大搜索步数（1..3，默认 3） */
  maxDepth?: 1 | 2 | 3
  /** 最多返回的高可行性推荐路径数（默认 12） */
  maxPaths?: number
  /** 找到更短步数后是否只返回最短步数路径（默认 true） */
  shortestOnly?: boolean
  /** 是否跳过 1 步直系，强制仅搜索 2–3 步跨蛋群链（默认 false） */
  multiStepOnly?: boolean
}

export interface MultiStepEggChainsResult {
  targetPid: number
  targetNameZh: string
  moveId: number | null
  moveName: string
  gen: number
  targetEggGroups: string[]
  canBreedEggMove: boolean
  blockedReason?: string
  minStepsFound: 1 | 2 | 3 | null
  directParentCount: number
  picnicMirrorHerbEligible: boolean
  paths: MultiStepEggChainPath[]
}

function getBreedableEggGroups(eggGroups?: string[]): string[] {
  if (!eggGroups || eggGroups.length === 0) return []
  return eggGroups.filter((eg) => eg && !eg.includes('未发现') && !eg.includes('百变怪'))
}

function intersectStrings(a: readonly string[], b: readonly string[]): string[] {
  if (a.length === 0 || b.length === 0) return []
  const setB = new Set(b)
  return a.filter((x) => setB.has(x))
}

function resolveMoveIdAndName(
  moveNameOrId: string | number,
  options: FindMultiStepEggChainsOptions,
): { moveId: number | null; moveName: string } {
  const moves = options.moves ?? []

  if (typeof options.moveId === 'number' && Number.isFinite(options.moveId) && options.moveId > 0) {
    const found = moves.find((m) => m.id === options.moveId)
    const label =
      typeof moveNameOrId === 'string' && moveNameOrId.trim()
        ? moveNameOrId.trim()
        : found?.nameZh ?? `#${options.moveId}`
    return { moveId: options.moveId, moveName: label }
  }

  if (typeof moveNameOrId === 'number' && Number.isFinite(moveNameOrId) && moveNameOrId > 0) {
    const found = moves.find((m) => m.id === moveNameOrId)
    return { moveId: moveNameOrId, moveName: found?.nameZh ?? `#${moveNameOrId}` }
  }

  const raw = String(moveNameOrId ?? '').trim()
  if (!raw) return { moveId: null, moveName: '' }

  if (/^\d+$/.test(raw)) {
    const parsedId = Number(raw)
    const found = moves.find((m) => m.id === parsedId)
    return { moveId: parsedId, moveName: found?.nameZh ?? `#${parsedId}` }
  }

  const exact = moves.find((m) => m.nameZh === raw)
  if (exact) return { moveId: exact.id, moveName: exact.nameZh }

  const byAlias = moves.find((m) => m.aliases?.includes(raw))
  if (byAlias) return { moveId: byAlias.id, moveName: byAlias.nameZh }

  return { moveId: null, moveName: raw }
}

/**
 * 2–3 步跨蛋群遗传链 BFS 查找算法：
 * - 基于物种 `eggGroups` 构建双蛋群桥梁图，在指定世代内执行最深 3 步反向分层 BFS；
 * - 严格校验：
 *   1) 起始亲本必须能以非蛋招式直接学会该招且可为雄性、非未发现/百变怪群；
 *   2) 中间桥接亲本必须自身在该世代能遗传该蛋招、拥有双性别（可母可公）且具备双蛋群桥接能力；
 *   3) 单调扩展可达蛋群，彻底排除无性别/未发现非法桥梁、环路与同蛋群无效绕路；
 * - 结合官方 `egg-parents.json` 背书与习得省事度评分排序，按桥梁多样性精选高可行性推荐路径。
 */
export function findMultiStepEggChains(
  targetPokemonId: number,
  moveName: string | number,
  options: FindMultiStepEggChainsOptions,
): MultiStepEggChainsResult {
  const { gen, learnsets, indexItems, eggParents } = options
  const maxDepth = options.maxDepth ?? 3
  const maxPaths = Math.max(1, options.maxPaths ?? 12)
  const shortestOnly = options.shortestOnly !== false
  const multiStepOnly = Boolean(options.multiStepOnly)

  const indexMap = new Map<number, PokemonIndexItem>()
  for (const it of indexItems) indexMap.set(it.id, it)

  const target = indexMap.get(targetPokemonId)
  const { moveId, moveName: resolvedMoveName } = resolveMoveIdAndName(moveName, options)
  const targetEggGroups = target?.eggGroups ?? []
  const targetValidGroups = getBreedableEggGroups(targetEggGroups)
  const picnicMirrorHerbEligible = gen >= 9

  const makeBlocked = (reason: string): MultiStepEggChainsResult => ({
    targetPid: targetPokemonId,
    targetNameZh: target?.nameZh ?? `#${targetPokemonId}`,
    moveId,
    moveName: resolvedMoveName,
    gen,
    targetEggGroups,
    canBreedEggMove: false,
    blockedReason: reason,
    minStepsFound: null,
    directParentCount: 0,
    picnicMirrorHerbEligible,
    paths: [],
  })

  if (!target) {
    return makeBlocked(`未找到全国图鉴 #${targetPokemonId} 对应的宝可梦。`)
  }
  if (!moveId) {
    return makeBlocked(`未能在招式词典中定位招式「${resolvedMoveName || String(moveName)}」。`)
  }

  const targetGender = parseGenderFlags(target.genderRatio ?? '')
  if (targetValidGroups.length === 0) {
    return makeBlocked('目标宝可梦属于「未发现」或不可跨物种遗传蛋群，无法通过蛋群遗传链生蛋继承。')
  }
  if (targetGender.isGenderless) {
    return makeBlocked('目标宝可梦为无性别，仅能与百变怪孵蛋，无法通过蛋群遗传链继承蛋招式。')
  }

  // 聚合该招式在指定世代的所有习得者（按 pid 合并）
  const learnerByPid = new Map<number, { mask: number; hints: string[] }>()
  for (const tup of learnsets.byMove[String(moveId)] ?? []) {
    const [pid, _formIdx, tGen, mask, hint] = tup
    if (tGen !== gen) continue
    const prev = learnerByPid.get(pid)
    if (!prev) {
      const hints: string[] = []
      appendHints(hints, hint)
      learnerByPid.set(pid, { mask, hints })
    } else {
      prev.mask |= mask
      appendHints(prev.hints, hint)
    }
  }

  const getOfficialParentsSet = (pid: number): Set<number> => {
    const rec = eggParents?.[String(pid)]?.[`${gen}:${moveId}`]
    return new Set(rec?.parents ?? [])
  }

  const targetLearn = learnerByPid.get(targetPokemonId)
  const targetOfficialRecord = eggParents?.[String(targetPokemonId)]?.[`${gen}:${moveId}`]
  const targetCanLearnAsEgg =
    Boolean(targetOfficialRecord) ||
    Boolean(targetLearn && (targetLearn.mask & METHOD_BIT.egg) !== 0)

  if (!targetCanLearnAsEgg) {
    if (targetLearn && hasNonEggMethodMask(targetLearn.mask)) {
      return makeBlocked(`「${target.nameZh}」在第 ${gen} 世代可直接习得「${resolvedMoveName}」，无需蛋群遗传链。`)
    }
    return makeBlocked(`「${resolvedMoveName}」不是「${target.nameZh}」在第 ${gen} 世代可遗传的蛋招式。`)
  }

  if (targetGender.isMaleOnly && !targetOfficialRecord) {
    return makeBlocked('纯雄性宝可梦仅能与百变怪孵蛋，无法从公方亲本继承蛋招式。')
  }

  // 预先计算每个相关物种的有效蛋群与性别能力
  const validGroupsByPid = new Map<number, string[]>()
  const genderByPid = new Map<number, ReturnType<typeof parseGenderFlags>>()
  const getValidGroups = (pid: number): string[] => {
    let g = validGroupsByPid.get(pid)
    if (!g) {
      g = getBreedableEggGroups(indexMap.get(pid)?.eggGroups)
      validGroupsByPid.set(pid, g)
    }
    return g
  }
  const getGender = (pid: number) => {
    let f = genderByPid.get(pid)
    if (!f) {
      f = parseGenderFlags(indexMap.get(pid)?.genderRatio ?? '')
      genderByPid.set(pid, f)
    }
    return f
  }

  // 1. 收集所有合法「直接会该招的可公方起始亲本」与「合法双蛋群中间桥接亲本」
  const directSourcePids: number[] = []
  const directSourceSet = new Set<number>()
  const bridgePids: number[] = []
  const bridgeSet = new Set<number>()

  for (const [pid, learn] of learnerByPid.entries()) {
    if (pid === targetPokemonId) continue
    const pItem = indexMap.get(pid)
    if (!pItem) continue
    const vGroups = getValidGroups(pid)
    if (vGroups.length === 0) continue
    const gf = getGender(pid)
    if (gf.isGenderless) continue

    // 起始亲本：能以非蛋招式直接学会 + 可为雄性
    if (hasNonEggMethodMask(learn.mask) && !gf.isFemaleOnly) {
      directSourcePids.push(pid)
      directSourceSet.add(pid)
    }

    // 双蛋群桥接亲本：能以蛋招式学会 + 双性别（非纯雄非纯雌非无性别）+ 至少 2 个可繁殖蛋群
    const hasEgg =
      (learn.mask & METHOD_BIT.egg) !== 0 ||
      Boolean(eggParents?.[String(pid)]?.[`${gen}:${moveId}`])
    if (hasEgg && !gf.isFemaleOnly && !gf.isMaleOnly && vGroups.length >= 2) {
      bridgePids.push(pid)
      bridgeSet.add(pid)
    }
  }

  // 同时补录只出现在 eggParents 中（但未出现在 learnsets.egg）的双蛋群桥梁（极少数边缘场景）
  if (eggParents) {
    const key = `${gen}:${moveId}`
    for (const [pidStr, recMap] of Object.entries(eggParents)) {
      if (!recMap[key]) continue
      const pid = Number(pidStr)
      if (!Number.isFinite(pid) || pid === targetPokemonId || bridgeSet.has(pid)) continue
      const pItem = indexMap.get(pid)
      if (!pItem) continue
      const vGroups = getValidGroups(pid)
      const gf = getGender(pid)
      if (vGroups.length >= 2 && !gf.isFemaleOnly && !gf.isMaleOnly && !gf.isGenderless) {
        bridgePids.push(pid)
        bridgeSet.add(pid)
      }
    }
  }

  const buildNode = (pid: number, role: 'source' | 'bridge' | 'target'): EggChainNode => {
    const item = indexMap.get(pid)!
    const learn = learnerByPid.get(pid)
    const mask = learn?.mask ?? (role === 'source' ? 0 : METHOD_BIT.egg)
    const hints = learn?.hints ?? []
    return {
      pid,
      paddedId: item.paddedId,
      nameZh: item.nameZh,
      types: item.types,
      eggGroups: item.eggGroups ?? [],
      genderRatio: item.genderRatio ?? '',
      role,
      methodMask: mask,
      methods: parseMethodMask(mask),
      hint: hints.slice(0, 2).join(' / ') || (role === 'target' ? '目标蛋招式' : '蛋招式继承'),
      easeScore: getEaseScore(mask),
    }
  }

  const buildChainPath = (
    pidSequence: number[],
    chosenEggGroups: string[],
  ): MultiStepEggChainPath => {
    const steps = (pidSequence.length - 1) as 1 | 2 | 3
    const nodes: EggChainNode[] = pidSequence.map((pid, idx) => {
      const role =
        idx === 0 ? 'source' : idx === pidSequence.length - 1 ? 'target' : 'bridge'
      return buildNode(pid, role)
    })

    const edges: EggChainEdge[] = []
    let officialHits = 0
    for (let i = 0; i < steps; i++) {
      const fromPid = pidSequence[i]
      const toPid = pidSequence[i + 1]
      const shared = intersectStrings(getValidGroups(fromPid), getValidGroups(toPid))
      const primaryEggGroup = chosenEggGroups[i] || shared[0] || ''
      const isOfficialParent = getOfficialParentsSet(toPid).has(fromPid)
      if (isOfficialParent) officialHits++
      edges.push({
        fromPid,
        toPid,
        sharedEggGroups: shared,
        primaryEggGroup,
        isOfficialParent,
      })
    }

    const sourceEase = nodes[0].easeScore
    const pidTieBreak = pidSequence.reduce((acc, id) => acc + id, 0) * 0.0001
    const score = steps * 100 + sourceEase * 10 - officialHits * 5 + pidTieBreak

    const summaryParts: string[] = [nodes[0].nameZh]
    for (let i = 0; i < edges.length; i++) {
      summaryParts.push(`-[${edges[i].primaryEggGroup}]→ ${nodes[i + 1].nameZh}`)
    }

    return {
      steps,
      nodes,
      edges,
      eggGroupTrail: edges.map((e) => e.primaryEggGroup),
      score,
      summary: summaryParts.join(' '),
    }
  }

  // 按蛋群建立倒排表加速 BFS 邻接查询
  const sourcesByGroup = new Map<string, number[]>()
  for (const sid of directSourcePids) {
    for (const g of getValidGroups(sid)) {
      let arr = sourcesByGroup.get(g)
      if (!arr) {
        arr = []
        sourcesByGroup.set(g, arr)
      }
      arr.push(sid)
    }
  }

  const bridgesByGroup = new Map<string, number[]>()
  for (const bid of bridgePids) {
    for (const g of getValidGroups(bid)) {
      let arr = bridgesByGroup.get(g)
      if (!arr) {
        arr = []
        bridgesByGroup.set(g, arr)
      }
      arr.push(bid)
    }
  }

  // ---- 第 1 步（直系亲本：S → T） ----
  const targetGroupSet = new Set(targetValidGroups)
  const step1Paths: MultiStepEggChainPath[] = []
  const directStep1Sources = new Set<number>()

  for (const g of targetValidGroups) {
    for (const sid of sourcesByGroup.get(g) ?? []) {
      if (directStep1Sources.has(sid)) continue
      directStep1Sources.add(sid)
      const shared = intersectStrings(getValidGroups(sid), targetValidGroups)
      step1Paths.push(buildChainPath([sid, targetPokemonId], [shared[0] ?? g]))
    }
  }

  const directParentCount = directStep1Sources.size
  const collectedPaths: MultiStepEggChainPath[] = []

  if (!multiStepOnly && step1Paths.length > 0) {
    collectedPaths.push(...step1Paths)
  }

  // ---- 第 2 步（单桥跨蛋群：S → B1 → T） ----
  const shouldSearchStep2 =
    maxDepth >= 2 && (multiStepOnly || step1Paths.length === 0 || !shortestOnly)

  const step2Paths: MultiStepEggChainPath[] = []
  const step2SeenKey = new Set<string>()
  const step2ReachableSources = new Set<number>()
  // 记录与目标 T 一步相连的桥梁 B1（供第 3 步作为尾桥 B2 复用）
  const tailBridges: Array<{ pid: number; groupToTarget: string; newGroups: string[] }> = []

  if (shouldSearchStep2 || maxDepth >= 3) {
    const tailSeen = new Set<number>()
    for (const gToT of targetValidGroups) {
      for (const bPid of bridgesByGroup.get(gToT) ?? []) {
        if (tailSeen.has(bPid) || directSourceSet.has(bPid)) {
          // 若 bPid 本身已能直接学会该招，则它本身就是 1 步直系亲本，无需作为需再遗传的桥梁
          continue
        }
        tailSeen.add(bPid)
        const bGroups = getValidGroups(bPid)
        const newGroups = bGroups.filter((bg) => !targetGroupSet.has(bg))
        if (newGroups.length === 0) continue
        tailBridges.push({ pid: bPid, groupToTarget: gToT, newGroups })
      }
    }
  }

  if (shouldSearchStep2) {
    for (const tb of tailBridges) {
      for (const g1 of tb.newGroups) {
        for (const sid of sourcesByGroup.get(g1) ?? []) {
          if (sid === tb.pid || sid === targetPokemonId) continue
          // 避免把本来 1 步就能直传的起始亲本绕成 2 步
          if (directStep1Sources.has(sid)) continue
          const pathKey = `${sid}>${tb.pid}>${targetPokemonId}`
          if (step2SeenKey.has(pathKey)) continue
          step2SeenKey.add(pathKey)
          step2ReachableSources.add(sid)
          step2Paths.push(buildChainPath([sid, tb.pid, targetPokemonId], [g1, tb.groupToTarget]))
        }
      }
    }
    if (step2Paths.length > 0) {
      collectedPaths.push(...step2Paths)
    }
  }

  // ---- 第 3 步（双桥跨蛋群：S → B1 → B2 → T） ----
  const hasShorterResult =
    (!multiStepOnly && step1Paths.length > 0) || step2Paths.length > 0
  const shouldSearchStep3 = maxDepth >= 3 && (!hasShorterResult || !shortestOnly)

  const step3Paths: MultiStepEggChainPath[] = []
  if (shouldSearchStep3 && tailBridges.length > 0) {
    const step3SeenKey = new Set<string>()
    for (const b2 of tailBridges) {
      const knownGroupsBeforeB2 = new Set<string>([...targetValidGroups, ...b2.newGroups])
      for (const g2 of b2.newGroups) {
        for (const b1Pid of bridgesByGroup.get(g2) ?? []) {
          if (b1Pid === b2.pid || b1Pid === targetPokemonId) continue
          if (directSourceSet.has(b1Pid)) continue
          const b1Groups = getValidGroups(b1Pid)
          // B1 必须进一步开拓出 T 与 B2 均未覆盖的新蛋群，彻底杜绝环路和同群绕远
          const b1NewGroups = b1Groups.filter((bg) => !knownGroupsBeforeB2.has(bg))
          if (b1NewGroups.length === 0) continue

          for (const g1 of b1NewGroups) {
            for (const sid of sourcesByGroup.get(g1) ?? []) {
              if (sid === b1Pid || sid === b2.pid || sid === targetPokemonId) continue
              if (directStep1Sources.has(sid) || step2ReachableSources.has(sid)) continue
              const pathKey = `${sid}>${b1Pid}>${b2.pid}>${targetPokemonId}`
              if (step3SeenKey.has(pathKey)) continue
              step3SeenKey.add(pathKey)
              step3Paths.push(
                buildChainPath(
                  [sid, b1Pid, b2.pid, targetPokemonId],
                  [g1, g2, b2.groupToTarget],
                ),
              )
            }
          }
        }
      }
    }
    if (step3Paths.length > 0) {
      collectedPaths.push(...step3Paths)
    }
  }

  // 排序与多样性精选：优先最短步数与最优便捷度，并平衡不同中间桥梁
  collectedPaths.sort((a, b) => a.score - b.score)

  const selected: MultiStepEggChainPath[] = []
  const overflow: MultiStepEggChainPath[] = []
  const bridgeSkeletonCount = new Map<string, number>()

  for (const path of collectedPaths) {
    if (selected.length >= maxPaths) break
    const skeleton =
      path.steps === 1
        ? `direct:${path.eggGroupTrail[0]}`
        : path.nodes
            .slice(1, -1)
            .map((n) => n.pid)
            .join('>')
    const capPerSkeleton = path.steps === 1 ? maxPaths : 2
    const used = bridgeSkeletonCount.get(skeleton) ?? 0
    if (used < capPerSkeleton) {
      selected.push(path)
      bridgeSkeletonCount.set(skeleton, used + 1)
    } else {
      overflow.push(path)
    }
  }

  for (const extra of overflow) {
    if (selected.length >= maxPaths) break
    selected.push(extra)
  }

  const minStepsFound: 1 | 2 | 3 | null =
    selected.length > 0
      ? (Math.min(...selected.map((p) => p.steps)) as 1 | 2 | 3)
      : null

  return {
    targetPid: targetPokemonId,
    targetNameZh: target.nameZh,
    moveId,
    moveName: resolvedMoveName,
    gen,
    targetEggGroups,
    canBreedEggMove: true,
    minStepsFound,
    directParentCount,
    picnicMirrorHerbEligible,
    paths: selected,
  }
}
