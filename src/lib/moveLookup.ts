import {
  findSpeciesForm,
  getSpeciesForms,
  matchesAbilityOnForm,
} from '@/lib/pokemonSearch'
import { normalizeTypeZh } from '@/lib/typeColors'
import type {
  EggParentsMap,
  MoveLearnsetData,
  MoveMethodBucket,
  PokemonAbilityGroup,
  PokemonIndexItem,
  PokemonTypeZh,
} from '@/types/pokemon'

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
