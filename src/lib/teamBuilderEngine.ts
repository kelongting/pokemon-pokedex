import {
  ABILITY_DEFENSE_MODIFIER_MAP,
  ERA_ACTIVE_TYPES,
  analyzeBossTeam,
  analyzeOffensiveCoverage,
  buildIncomingThreats,
  calculateDefenseMatchups,
  calculateMoveMultiplier,
  evaluateCounterCore,
  getEffectiveMultiplier,
  getOrBuildLearnsetReverseIndex,
  isLegendaryEntry,
  isSpecialBattleForm,
  resolveFormIndex,
} from './battleEngine.ts'
import { ALL_TYPES, normalizeTypeZh } from './typeColors.ts'
import type {
  BattleRosterEntry,
  BossBattle,
  MoveDictLike,
  MoveLearnsetLike,
  SpecialMoveCoverageFlags,
  StarterBranch,
  TypeChartEra,
} from '../types/battle.ts'
import type { PokemonTypeZh } from '../types/pokemon.ts'
import type {
  CoreGenerationResult,
  DefenseLampLevel,
  TeamBalanceReport,
  TeamDefenseMemberCell,
  TeamDefenseReport,
  TeamDefenseTypeSummary,
  TeamDiagnosticItem,
  TeamFixProposal,
  TeamGrade,
  TeamHealthReport,
  TeamMemberSlot,
  TeamOffenseReport,
  TeamRecommendOptions,
  TeamRecommendationCandidate,
  TeamSpeedEntry,
  TeamSynergyBadge,
  TeamVsBossMemberMatch,
  TeamVsBossRating,
  TeamVsBossReport,
} from '../types/team.ts'

// ---------------------------------------------------------------------------
// 1. 精编白名单（官方简体中文名，零噪声误报）
// ---------------------------------------------------------------------------

export const WEATHER_SETTER_ABILITIES: Readonly<Record<string, 'rain' | 'sun' | 'sand' | 'snow'>> = {
  降雨: 'rain',
  始源之海: 'rain',
  日照: 'sun',
  绯红脉动: 'sun',
  终结之地: 'sun',
  扬沙: 'sand',
  降雪: 'snow',
}

export const WEATHER_BENEFIT_ABILITIES: Readonly<Record<string, Array<'rain' | 'sun' | 'sand' | 'snow'>>> = {
  悠游自如: ['rain'],
  雨盘: ['rain'],
  干燥皮肤: ['rain'],
  叶绿素: ['sun'],
  太阳之力: ['sun'],
  古代活性: ['sun'],
  拨沙: ['sand'],
  沙之力: ['sand'],
  拨雪: ['snow'],
  冰冻之躯: ['snow'],
}

export const TERRAIN_SETTER_ABILITIES: Readonly<Record<string, 'electric' | 'grassy' | 'psychic' | 'misty'>> = {
  电气制造者: 'electric',
  强子引擎: 'electric',
  青草制造者: 'grassy',
  精神制造者: 'psychic',
  薄雾制造者: 'misty',
}

export const TERRAIN_BENEFIT_ABILITIES: Readonly<Record<string, Array<'electric' | 'grassy' | 'psychic' | 'misty'>>> = {
  夸克充能: ['electric'],
  冲浪之尾: ['electric'],
  草之毛皮: ['grassy'],
}

export const TACTICAL_PRIORITY_ABILITIES = new Set<string>([
  '降雨',
  '始源之海',
  '日照',
  '绯红脉动',
  '终结之地',
  '扬沙',
  '降雪',
  '电气制造者',
  '强子引擎',
  '青草制造者',
  '精神制造者',
  '薄雾制造者',
  '威吓',
  '再生力',
  '恶作剧之心',
  '魔法防守',
  '魔法镜',
  '黄金之躯',
  '纯朴',
  '多重鳞片',
  '结实',
  '画皮',
  '尾甲',
  '破格',
  '大力士',
  '技术高手',
  '无形拳',
  '不服输',
  '好胜',
  '大将',
  '毒疗',
  '灾祸之玉',
  '灾祸之剑',
  '灾祸之简',
  '灾祸之鼎',
  '悠游自如',
  '叶绿素',
  '拨沙',
  '拨雪',
  '太阳之力',
  '古代活性',
  '夸克充能',
  '冲浪之尾',
  '人马一体',
  '洁净之盐',
  '储水',
  '飘浮',
  '引火',
  '避雷针',
  '食草',
  '厚脂肪',
  '变幻自如',
  '恒净之躯',
  '强行',
  '持久力',
  '穿透',
  '热交换',
  '心眼',
  '掉出种子',
])

const SPEED_CONTROL_MOVES = new Set<string>([
  '顺风',
  '戏法空间',
  '冰冻之风',
  '电网',
  '电磁波',
  '岩石封锁',
  '大声咆哮',
])

const PIVOT_MOVES = new Set<string>([
  '急速折返',
  '伏特替换',
  '快速折返',
  '抛下狠话',
  '接棒',
  '冷笑话',
])

const SETUP_MOVES = new Set<string>([
  '剑舞',
  '龙之舞',
  '诡计',
  '冥想',
  '蝶舞',
  '健美',
  '破壳',
  '腹鼓',
  '铁壁',
  '生长',
  '咒术',
])

const HAZARD_SETTER_MOVES = new Set<string>(['隐形岩', '撒菱', '毒菱', '黏黏网'])
const HAZARD_REMOVAL_MOVES = new Set<string>(['高速旋转', '清除浓雾', '大扫除'])

const RECOVERY_MOVES = new Set<string>([
  '自我再生',
  '羽栖',
  '生蛋',
  '晨光',
  '月光',
  '光合作用',
  '偷懒',
  '吸取力量',
  '睡觉',
  '喝牛奶',
  '花粉团',
])

const PROTECT_REDIRECT_MOVES = new Set<string>([
  '守住',
  '看穿',
  '尖刺防守',
  '广域防守',
  '看我嘛',
  '愤怒粉',
  '击掌奇袭',
  '帮助',
])

const SCREEN_DISRUPT_MOVES = new Set<string>([
  '极光幕',
  '光墙',
  '反射壁',
  '挑衅',
  '磷火',
  '蘑菇孢子',
  '拍落',
  '再来一次',
  '黑雾',
  '剧毒',
])

const EXTRA_PRIORITY_MOVES = new Set<string>(['青草滑梯'])

const SELF_KO_OR_TRAP_MOVES = new Set<string>([
  '玉石俱碎',
  '大爆炸',
  '薄雾炸裂',
  '搏命',
  '自爆',
  '破坏光线',
  '终极冲击',
  '爆炸烈焰',
  '加农水炮',
  '疯狂植物',
  '时光咆哮',
  '岩石炮',
  '日光束',
  '日光刃',
  '神鸟猛击',
  '火箭头锤',
  '挖洞',
  '飞翔',
  '潜水',
  '暗影潜袭',
  '潜灵奇袭',
  '弹跳',
  '逆鳞',
  '大闹一番',
  '花瓣舞',
  '水溅跃',
  '珍藏',
])

const OGERPON_MASK_MOVE_TYPE: Readonly<Record<string, PokemonTypeZh>> = {
  'wellspring-mask': '水',
  'hearthflame-mask': '火',
  'cornerstone-mask': '岩石',
}

const WEATHER_LABELS: Record<'rain' | 'sun' | 'sand' | 'snow', string> = {
  rain: '雨天',
  sun: '晴天',
  sand: '沙暴',
  snow: '雪天',
}

const TERRAIN_LABELS: Record<'electric' | 'grassy' | 'psychic' | 'misty', string> = {
  electric: '电气场地',
  grassy: '青草场地',
  psychic: '精神场地',
  misty: '薄雾场地',
}

// ---------------------------------------------------------------------------
// 2. 基础工具：展示名、动态招式属性、特性/道具默认推荐
// ---------------------------------------------------------------------------

export function getMemberDisplayName(entry: BattleRosterEntry): string {
  if (entry.isDefault || !entry.formName || entry.formName === entry.speciesName) {
    return entry.speciesName
  }
  return entry.formName.includes(entry.speciesName)
    ? entry.formName
    : `${entry.speciesName}（${entry.formName}）`
}

const GEN_GAMES_SHORT: Readonly<Record<number, string>> = {
  1: '红/绿/蓝/黄',
  2: '金/银/水晶',
  3: '红/蓝/绿宝石',
  4: '珍钻/白金',
  5: '黑/白·黑2/白2',
  6: 'X/Y',
  7: '日/月·究极',
  8: '剑/盾',
  9: '朱/紫',
}

/**
 * 获取宝可梦形态真正首次可登场的世代（解决阿罗拉九尾 generation=1 实为第 7 代、Mega 实为第 6 代等陷阱）
 */
export function getEntryFirstGen(entry: BattleRosterEntry): number {
  if (entry.gens.length > 0) {
    return Math.min(...entry.gens)
  }
  return entry.generation
}

/**
 * 将游玩世代映射为对应的官方属性相克时代
 */
export function getEraForGen(gen: number | null | undefined): TypeChartEra {
  if (gen === 1) return 'gen1'
  if (gen !== null && gen !== undefined && gen >= 2 && gen <= 5) return 'gen2-5'
  return 'gen6+'
}

/**
 * 将现代属性列表还原为对应相克时代的有效属性（如第 5 代皮可西纯妖精→一般、第 1 代小磁怪电/钢→电）
 */
export function resolveEraTypes(types: readonly PokemonTypeZh[], era: TypeChartEra): PokemonTypeZh[] {
  if (era === 'gen6+' || era === 'inverse') return [...types]
  const activeSet = new Set(ERA_ACTIVE_TYPES[era])
  const filtered = types.filter((t) => activeSet.has(t))
  return filtered.length > 0 ? filtered : ['一般']
}

function getGenNoticeLabel(gen: number): string {
  const games = GEN_GAMES_SHORT[gen]
  return games ? `第 ${gen} 世代（${games}）` : `第 ${gen} 世代`
}

export function buildRosterKeyMap(roster: readonly BattleRosterEntry[]): Map<string, BattleRosterEntry> {
  const map = new Map<string, BattleRosterEntry>()
  for (const entry of roster) {
    map.set(entry.key, entry)
  }
  return map
}

export function resolveEffectiveMoveType(
  moveName: string,
  baseMoveType: PokemonTypeZh,
  entry: BattleRosterEntry | null | undefined,
): PokemonTypeZh {
  if (moveName === '棘藤棒' && entry) {
    const override = OGERPON_MASK_MOVE_TYPE[entry.formKey]
    if (override) return override
  }
  return baseMoveType
}

export function getEntryAllAbilities(entry: BattleRosterEntry): Array<{ name: string; isHidden: boolean }> {
  const out: Array<{ name: string; isHidden: boolean }> = []
  for (const name of entry.abilities.normal) {
    if (name) out.push({ name, isHidden: false })
  }
  for (const name of entry.abilities.hidden) {
    if (name && !out.some((x) => x.name === name)) out.push({ name, isHidden: true })
  }
  return out
}

export function pickBestAbility(entry: BattleRosterEntry): string | null {
  const all = getEntryAllAbilities(entry)
  if (all.length === 0) return null

  let best = all[0]
  let bestScore = -1
  for (const cand of all) {
    let score = cand.isHidden ? 2 : 3
    if (WEATHER_SETTER_ABILITIES[cand.name] || TERRAIN_SETTER_ABILITIES[cand.name]) score += 45
    else if (TACTICAL_PRIORITY_ABILITIES.has(cand.name)) score += 32
    const defRule = ABILITY_DEFENSE_MODIFIER_MAP.get(cand.name)
    if (defRule?.category === 'immune') score += 26
    else if (defRule?.category === 'resist' || defRule?.category === 'special') score += 16
    if (score > bestScore) {
      bestScore = score
      best = cand
    }
  }
  return best.name
}

export function getCultivationHint(entry: BattleRosterEntry): string {
  const { hp, atk, def, spa, spd, spe } = entry.baseStats
  const bulk = hp + (def + spd) / 2
  const isPhysical = atk >= spa + 10
  const isSpecial = spa >= atk + 10
  if (bulk >= 200 && Math.max(atk, spa) < 100) {
    return def >= spd
      ? '偏物理耐久盾牌 · 推荐淘气/大胆（偏重物防与 HP）'
      : '偏特耐盾牌/辅助 · 推荐慎重/温和（偏重特防与 HP）'
  }
  if (spe <= 55 && Math.max(atk, spa) >= 100) {
    return isSpecial
      ? '适合戏法空间特攻 · 推荐冷静（+特攻 -速度）'
      : '适合戏法空间物攻 · 推荐勇敢（+物攻 -速度）'
  }
  if (isPhysical) {
    return spe >= 85
      ? '偏高速物攻手 · 推荐爽朗（+速度 -特攻）或固执'
      : '偏重装物攻手 · 推荐固执（+物攻 -特攻）'
  }
  if (isSpecial) {
    return spe >= 85
      ? '偏高速特攻手 · 推荐胆小（+速度 -物攻）或内敛'
      : '偏重装特攻手 · 推荐内敛（+特攻 -物攻）'
  }
  return spe >= 95
    ? '偏双刀高速 · 推荐天真/急躁或按主招式选胆小/爽朗'
    : '攻守均衡 · 可按队内需要偏重物攻或特耐培养'
}

export function pickDefaultItemForEntry(
  entry: BattleRosterEntry,
  moves: readonly string[],
  ability: string | null,
  usedItems?: ReadonlySet<string>,
): string | null {
  if (entry.id === 1017) {
    if (entry.formKey === 'wellspring-mask') return '水井面具'
    if (entry.formKey === 'hearthflame-mask') return '火灶面具'
    if (entry.formKey === 'cornerstone-mask') return '础石面具'
  }
  const { hp, def, spd, spe, atk, spa } = entry.baseStats
  const bulk = hp + (def + spd) / 2
  const rockWeak = getEffectiveMultiplier('岩石', entry.types, 'gen6+') >= 4
  const weather = ability ? WEATHER_SETTER_ABILITIES[ability] : undefined

  const candidates: string[] = []
  if (ability === '毒疗') candidates.push('剧毒宝珠')
  if (ability === '古代活性' || ability === '夸克充能') candidates.push('驱劲能量')
  if (weather === 'sun') candidates.push('炽热岩石')
  if (weather === 'rain') candidates.push('潮湿岩石')
  if (weather === 'sand') candidates.push('沙沙岩石')
  if (weather === 'snow') candidates.push('冰冷岩石')
  if (moves.includes('极光幕') || (moves.includes('光墙') && moves.includes('反射壁'))) {
    candidates.push('光之黏土')
  }
  if (rockWeak) candidates.push('厚底靴')
  if (bulk >= 195 && Math.max(atk, spa) <= 105) {
    candidates.push('吃剩的东西', '凸凸头盔', '文柚果')
  } else if (spe >= 100 && bulk < 165) {
    candidates.push('气势披带', '生命宝珠', '达人带')
  } else if (spd >= 90 && moves.every((m) => !isLikelyStatusMoveName(m))) {
    candidates.push('突击背心', '生命宝珠', '达人带')
  } else {
    candidates.push('生命宝珠', '吃剩的东西', '文柚果', '厚底靴', '达人带', '木子果')
  }
  candidates.push('文柚果', '木子果', '达人带', '厚底靴', '突击背心', '吃剩的东西', '生命宝珠')

  for (const item of candidates) {
    if (!usedItems?.has(item)) return item
  }
  return candidates[0] ?? null
}

function isLikelyStatusMoveName(name: string): boolean {
  return (
    SETUP_MOVES.has(name) ||
    RECOVERY_MOVES.has(name) ||
    PROTECT_REDIRECT_MOVES.has(name) ||
    HAZARD_SETTER_MOVES.has(name) ||
    SCREEN_DISRUPT_MOVES.has(name) ||
    name === '顺风' ||
    name === '戏法空间' ||
    name === '电磁波' ||
    name === '抛下狠话' ||
    name === '接棒' ||
    name === '冷笑话' ||
    name === '清除浓雾' ||
    name === '大扫除'
  )
}

function getMoveByIdMap(movesMap: ReadonlyMap<string, MoveDictLike>): Map<number, MoveDictLike> {
  const byId = new Map<number, MoveDictLike>()
  for (const mv of movesMap.values()) {
    if (mv && typeof mv.id === 'number' && !byId.has(mv.id)) {
      byId.set(mv.id, mv)
    }
  }
  return byId
}

const learnsetByIdMapCache = new WeakMap<ReadonlyMap<string, MoveDictLike>, Map<number, MoveDictLike>>()

function getCachedMoveByIdMap(movesMap: ReadonlyMap<string, MoveDictLike>): Map<number, MoveDictLike> {
  let cached = learnsetByIdMapCache.get(movesMap)
  if (!cached) {
    cached = getMoveByIdMap(movesMap)
    learnsetByIdMapCache.set(movesMap, cached)
  }
  return cached
}

function parseMovePower(raw: string): number {
  const n = Number.parseInt(String(raw ?? '').trim(), 10)
  return Number.isFinite(n) && n > 0 ? n : 0
}

function parseMoveAccuracy(raw: string): number | null {
  const text = String(raw ?? '').trim()
  if (!text || text === '—' || text === '-' || text === '必中') return null
  const n = Number.parseInt(text, 10)
  return Number.isFinite(n) && n > 0 ? n : null
}

function isPriorityAttackMove(mv: MoveDictLike): boolean {
  if (mv.isZMove || mv.isMaxMove || mv.isGmaxMove) return false
  if (mv.category !== '物理' && mv.category !== '特殊') return false
  return Boolean((mv.priority && mv.priority > 0) || EXTRA_PRIORITY_MOVES.has(mv.nameZh))
}

export interface LearnableMoveOption {
  move: MoveDictLike
  effectiveType: PokemonTypeZh
  isStab: boolean
  power: number
  accuracy: number | null
  gen: number
  easeScore: number
  tag: '本系' | '补盲' | '先制' | '控速' | '中转' | '强化' | '回复' | '守住' | '钉子' | '干扰' | '招式'
}

function easeFromMask(mask: number): number {
  let score = 0
  if (mask & 1) score = Math.max(score, 100)
  if (mask & 2) score = Math.max(score, 90)
  if (mask & 8) score = Math.max(score, 70)
  if (mask & 16) score = Math.max(score, 55)
  if (mask & 4) score = Math.max(score, 40)
  return score
}

function classifyUtilityMoveTag(mv: MoveDictLike): LearnableMoveOption['tag'] | null {
  const name = mv.nameZh
  if (SPEED_CONTROL_MOVES.has(name)) return '控速'
  if (PIVOT_MOVES.has(name)) return '中转'
  if (SETUP_MOVES.has(name)) return '强化'
  if (RECOVERY_MOVES.has(name)) return '回复'
  if (PROTECT_REDIRECT_MOVES.has(name)) return '守住'
  if (HAZARD_SETTER_MOVES.has(name) || HAZARD_REMOVAL_MOVES.has(name)) return '钉子'
  if (SCREEN_DISRUPT_MOVES.has(name)) return '干扰'
  if (isPriorityAttackMove(mv)) return '先制'
  return null
}

/**
 * 获取某只宝可梦（按形态防串招）真实可学的招式清单
 */
export function getLearnableMovesForEntry(
  entry: BattleRosterEntry,
  movesMap: ReadonlyMap<string, MoveDictLike>,
  learnsetData: MoveLearnsetLike,
  genFilter?: number | null,
): LearnableMoveOption[] {
  const reverse = getOrBuildLearnsetReverseIndex(learnsetData)
  const formIdx = resolveFormIndex(entry, learnsetData.formKeys)
  const byId = getCachedMoveByIdMap(movesMap)

  const candidates = new Map<number, { gen: number; ease: number }>()
  const mergeList = (list: ReturnType<typeof reverse.bySpeciesForm.get>, guardNonDefault: boolean) => {
    if (!list) return
    const nonDefSet = guardNonDefault ? reverse.nonDefaultFormMovesByPid.get(entry.id) : undefined
    for (const item of list) {
      if (genFilter !== null && genFilter !== undefined && item.gen !== genFilter) continue
      if (guardNonDefault && nonDefSet?.has(item.moveId)) continue
      const ease = easeFromMask(item.mask)
      const prev = candidates.get(item.moveId)
      if (!prev || item.gen > prev.gen || (item.gen === prev.gen && ease > prev.ease)) {
        candidates.set(item.moveId, { gen: item.gen, ease })
      }
    }
  }

  mergeList(reverse.bySpeciesForm.get(`${entry.id}:${formIdx}`), false)
  // 与 battleEngine.ts 保持一致：非地区、非默认形态合并默认形态通用招（同时防串入其他形态专属招）
  if (formIdx === 0 && !entry.isDefault && entry.formKind !== 'regional') {
    // 已走 formIdx === 0
  } else if (formIdx !== 0 && entry.formKind !== 'regional') {
    mergeList(reverse.bySpeciesForm.get(`${entry.id}:0`), true)
  }

  // 如果指定世代下没有任何记录，回退全世代
  if (candidates.size === 0 && genFilter !== null && genFilter !== undefined) {
    return getLearnableMovesForEntry(entry, movesMap, learnsetData, null)
  }

  const out: LearnableMoveOption[] = []
  for (const [moveId, info] of candidates.entries()) {
    const mv = byId.get(moveId)
    if (!mv || mv.isZMove || mv.isMaxMove || mv.isGmaxMove) continue
    const baseType = normalizeTypeZh(mv.type)
    if (!baseType) continue
    const effectiveType = resolveEffectiveMoveType(mv.nameZh, baseType, entry)
    const isAttack = mv.category === '物理' || mv.category === '特殊'
    const isStab = isAttack && entry.types.includes(effectiveType)
    const utilTag = classifyUtilityMoveTag(mv)
    const tag: LearnableMoveOption['tag'] = utilTag ?? (isStab ? '本系' : isAttack ? '补盲' : '招式')
    out.push({
      move: mv,
      effectiveType,
      isStab,
      power: parseMovePower(mv.power),
      accuracy: parseMoveAccuracy(mv.accuracy),
      gen: info.gen,
      easeScore: info.ease,
      tag,
    })
  }
  return out
}

/**
 * 为任意宝可梦自动生成 4 招实用推荐（1~2 本系 + 1~2 补盲 + 1 功能招）
 */
export function buildRecommendedMovesForEntry(
  entry: BattleRosterEntry,
  movesMap: ReadonlyMap<string, MoveDictLike>,
  learnsetData: MoveLearnsetLike,
  genFilter?: number | null,
): string[] {
  const options = getLearnableMovesForEntry(entry, movesMap, learnsetData, genFilter)
  if (options.length === 0) return []

  const { atk, spa, hp, def, spd } = entry.baseStats
  const prefersPhysical = atk >= spa
  const isBulky = hp + (def + spd) / 2 >= 195 && Math.max(atk, spa) <= 105

  const scoreAttack = (opt: LearnableMoveOption, usedTypes: ReadonlySet<PokemonTypeZh>): number => {
    if (opt.move.category !== '物理' && opt.move.category !== '特殊') return -999
    if (opt.power < 40) return -999
    if (SELF_KO_OR_TRAP_MOVES.has(opt.move.nameZh)) return -200
    const acc = opt.accuracy === null ? 1 : opt.accuracy / 100
    const sideFit =
      (opt.move.category === '物理' && prefersPhysical) ||
      (opt.move.category === '特殊' && !prefersPhysical)
        ? 1.25
        : 0.65
    const stabBonus = opt.isStab ? 1.48 : 1.0
    const dupPenalty = usedTypes.has(opt.effectiveType) ? 0.35 : 1.0
    const prioBonus = isPriorityAttackMove(opt.move) ? 26 : 0
    const pivotBonus = PIVOT_MOVES.has(opt.move.nameZh) ? 22 : 0
    const specialBonus = opt.move.nameZh === '棘藤棒' ? 35 : opt.move.nameZh === '冷冻干燥' ? 18 : 0
    return opt.power * acc * sideFit * stabBonus * dupPenalty + prioBonus + pivotBonus + specialBonus + opt.easeScore * 0.05
  }

  const chosen: string[] = []
  const usedTypes = new Set<PokemonTypeZh>()

  const pickBest = (predicate: (opt: LearnableMoveOption) => boolean, scorer: (opt: LearnableMoveOption) => number) => {
    let best: LearnableMoveOption | null = null
    let bestVal = -9999
    for (const opt of options) {
      if (chosen.includes(opt.move.nameZh)) continue
      if (!predicate(opt)) continue
      const val = scorer(opt)
      if (val > bestVal) {
        bestVal = val
        best = opt
      }
    }
    if (best && bestVal > -500) {
      chosen.push(best.move.nameZh)
      if (best.move.category === '物理' || best.move.category === '特殊') {
        usedTypes.add(best.effectiveType)
      }
      return true
    }
    return false
  }

  // 1) 为每个本系属性挑 1 招最靠谱输出
  for (const t of entry.types) {
    if (chosen.length >= 2) break
    pickBest(
      (opt) => opt.isStab && opt.effectiveType === t && (opt.move.category === '物理' || opt.move.category === '特殊'),
      (opt) => scoreAttack(opt, usedTypes),
    )
  }

  // 2) 补 1 个高价值功能变化招（盾牌优先回复/干扰；攻手优先强化/守住/控速）
  const utilScore = (opt: LearnableMoveOption): number => {
    const name = opt.move.nameZh
    if (name === '戏法空间' && entry.baseStats.spe <= 55) return 96
    if (name === '顺风' && entry.baseStats.spe >= 80) return 92
    if (name === '极光幕' && entry.types.includes('冰')) return 95
    if (isBulky) {
      if (RECOVERY_MOVES.has(name)) return 94
      if (name === '铁壁' || name === '冥想' || name === '隐形岩' || name === '清除浓雾' || name === '抛下狠话') return 88
      if (name === '电磁波' || name === '磷火' || name === '剧毒' || name === '守住' || name === '蘑菇孢子') return 84
      return 60
    }
    if (name === '龙之舞' || name === '蝶舞' || name === '破壳' || name === '诡计' || name === '剑舞' || name === '冥想') return 90
    if (name === '蘑菇孢子' || name === '守住' || name === '看穿' || name === '尖刺防守') return 80
    if (name === '羽栖' || name === '自我再生' || name === '偷懒' || name === '晨光' || name === '月光') return 78
    if (name === '隐形岩' || name === '挑衅' || name === '抛下狠话' || name === '再来一次') return 72
    return 50
  }

  // 先补 1 个高价值补盲攻招
  if (chosen.length < 3) {
    pickBest(
      (opt) =>
        (opt.move.category === '物理' || opt.move.category === '特殊') &&
        !usedTypes.has(opt.effectiveType),
      (opt) => scoreAttack(opt, usedTypes),
    )
  }

  // 再补 1 个变化功能招（优先）
  if (chosen.length < 4) {
    pickBest(
      (opt) => opt.move.category === '变化' && classifyUtilityMoveTag(opt.move) !== null,
      (opt) => utilScore(opt) + opt.easeScore * 0.04,
    )
  }

  // 兜底填满 4 招（优先不重复属性攻击招）
  while (chosen.length < 4) {
    const added = pickBest(
      (opt) => opt.move.category === '物理' || opt.move.category === '特殊',
      (opt) => scoreAttack(opt, usedTypes),
    )
    if (!added) break
  }

  return chosen.slice(0, 4)
}

export function inferMemberRoleLabel(
  entry: BattleRosterEntry,
  slot: Pick<TeamMemberSlot, 'ability' | 'moves' | 'locked'>,
): string {
  if (slot.locked) return '本命核心'
  if (slot.ability && WEATHER_SETTER_ABILITIES[slot.ability]) {
    return `${WEATHER_LABELS[WEATHER_SETTER_ABILITIES[slot.ability]]}手`
  }
  if (slot.ability && TERRAIN_SETTER_ABILITIES[slot.ability]) {
    return `${TERRAIN_LABELS[TERRAIN_SETTER_ABILITIES[slot.ability]].slice(0, 2)}场手`
  }
  if (slot.moves.some((m) => m === '顺风' || m === '戏法空间')) return '控速核心'
  const { hp, atk, def, spa, spd, spe } = entry.baseStats
  const bulk = hp + (def + spd) / 2
  const hasPivot = slot.moves.some((m) => PIVOT_MOVES.has(m))
  const hasRecovery = slot.moves.some((m) => RECOVERY_MOVES.has(m))
  const hasSupport = slot.moves.some((m) => PROTECT_REDIRECT_MOVES.has(m) || SCREEN_DISRUPT_MOVES.has(m))
  if (bulk >= 200 && Math.max(atk, spa) <= 105) {
    return hasPivot ? '联防中转' : hasRecovery ? '联防盾牌' : '前排重盾'
  }
  if (slot.ability === '威吓' && hasPivot) return '威吓中转'
  if (hasSupport && Math.max(atk, spa) < 105) return '辅助控场'
  if (atk >= spa + 12) return spe >= 100 ? '高速物攻' : '物攻主力'
  if (spa >= atk + 12) return spe >= 100 ? '高速特攻' : '特攻主力'
  return hasPivot ? '游击辅攻' : '均衡攻手'
}

// ---------------------------------------------------------------------------
// 3. 18 属性防线矩阵与红绿灯
// ---------------------------------------------------------------------------

export function analyzeTeamDefense(
  slots: ReadonlyArray<TeamMemberSlot | null>,
  rosterMap: ReadonlyMap<string, BattleRosterEntry>,
  era: TypeChartEra = 'gen6+',
): TeamDefenseReport {
  const activeTypes = ERA_ACTIVE_TYPES[era]
  const members: Array<{ slotIndex: number; slot: TeamMemberSlot; entry: BattleRosterEntry; multipliers: Partial<Record<PokemonTypeZh, number>>; abilityImmSet: Set<PokemonTypeZh> }> = []

  slots.forEach((slot, slotIndex) => {
    if (!slot) return
    const entry = rosterMap.get(slot.entryKey)
    if (!entry) return
    const eraTypes = resolveEraTypes(entry.types, era)
    // 初代（Gen 1）无特性机制，不应用特性防御修正
    const ability =
      era === 'gen1'
        ? null
        : slot.ability && (entry.abilities.normal.includes(slot.ability) || entry.abilities.hidden.includes(slot.ability))
          ? slot.ability
          : null
    const matchup = calculateDefenseMatchups(eraTypes, {
      era,
      targetAbility: ability,
      targetItem: slot.item,
    })
    const abilityRule = ability ? ABILITY_DEFENSE_MODIFIER_MAP.get(ability) : undefined
    const abilityImmSet = new Set<PokemonTypeZh>(
      abilityRule?.category === 'immune' ? abilityRule.affectedTypes : [],
    )
    members.push({
      slotIndex,
      slot,
      entry,
      multipliers: matchup.multipliers,
      abilityImmSet,
    })
  })

  const summaries: TeamDefenseTypeSummary[] = []
  const dangerTypes: PokemonTypeZh[] = []
  const warnTypes: PokemonTypeZh[] = []
  const ironwallTypes: PokemonTypeZh[] = []
  let coveredCount = 0

  for (const type of activeTypes) {
    let weakCount = 0
    let quadWeakCount = 0
    let resistCount = 0
    let immuneCount = 0
    let neutralCount = 0
    const cells: TeamDefenseMemberCell[] = []

    for (const m of members) {
      let mult = m.multipliers[type] ?? 1
      let itemNote: string | null = null
      // 气球对未受击前的地面招提供临时免疫提示（但不彻底掩盖底板弱点，以单独标注说明）
      if (type === '地面' && m.slot.item === '气球' && mult > 0) {
        itemNote = '气球临时免疫'
        mult = 0
      }
      if (mult === 0) immuneCount += 1
      else if (mult < 1) resistCount += 1
      else if (mult >= 4) {
        weakCount += 1
        quadWeakCount += 1
      } else if (mult >= 2) {
        weakCount += 1
      } else {
        neutralCount += 1
      }
      cells.push({
        slotIndex: m.slotIndex,
        entryKey: m.entry.key,
        nameZh: getMemberDisplayName(m.entry),
        mediaId: m.entry.mediaId,
        dexId: m.entry.id,
        multiplier: mult,
        abilityBlocked: m.abilityImmSet.has(type) || Boolean(itemNote),
        itemNote,
      })
    }

    const answerCount = resistCount + immuneCount
    if (answerCount > 0) coveredCount += 1

    let level: DefenseLampLevel = 'safe'
    if (members.length >= 2) {
      if ((weakCount >= 3 && answerCount <= 1) || (weakCount >= 4 && answerCount <= 2)) {
        level = 'danger'
        dangerTypes.push(type)
      } else if (
        weakCount >= 3 ||
        (weakCount >= 2 && answerCount === 0) ||
        (quadWeakCount >= 1 && answerCount === 0)
      ) {
        level = 'warn'
        warnTypes.push(type)
      } else if (weakCount === 0 && answerCount >= 2) {
        level = 'ironwall'
        ironwallTypes.push(type)
      }
    }

    summaries.push({
      type,
      weakCount,
      quadWeakCount,
      resistCount,
      immuneCount,
      neutralCount,
      level,
      cells,
    })
  }

  return {
    era,
    memberCount: members.length,
    summaries,
    dangerTypes,
    warnTypes,
    ironwallTypes,
    coveredCount,
  }
}

// ---------------------------------------------------------------------------
// 4. 全队进攻打击面（无 4 属性截断 + 厄诡椪棘藤棒动态属性）
// ---------------------------------------------------------------------------

export function analyzeTeamOffense(
  slots: ReadonlyArray<TeamMemberSlot | null>,
  roster: readonly BattleRosterEntry[],
  rosterMap: ReadonlyMap<string, BattleRosterEntry>,
  movesMap?: ReadonlyMap<string, MoveDictLike> | null,
  era: TypeChartEra = 'gen6+',
  genFilter: number | null = null,
): TeamOffenseReport {
  const activeSet = new Set(ERA_ACTIVE_TYPES[era])
  const atkTypeSet = new Set<PokemonTypeZh>()
  const specialMoves: SpecialMoveCoverageFlags = {}
  const specialMoveNotes: string[] = []
  let usedMovesData = false

  for (const slot of slots) {
    if (!slot) continue
    const entry = rosterMap.get(slot.entryKey)
    if (!entry) continue

    let memberHasAttackMove = false
    if (movesMap && slot.moves.length > 0) {
      for (const mvName of slot.moves) {
        const mv = movesMap.get(mvName)
        if (!mv) continue
        if (mv.category === '物理' || mv.category === '特殊') {
          const baseType = normalizeTypeZh(mv.type)
          if (baseType) {
            const effType = resolveEffectiveMoveType(mvName, baseType, entry)
            const mappedType = activeSet.has(effType) ? effType : '一般'
            atkTypeSet.add(mappedType)
            memberHasAttackMove = true
            usedMovesData = true
            if (mvName === '冷冻干燥' && !specialMoves.freezeDry) {
              specialMoves.freezeDry = true
              specialMoveNotes.push('冷冻干燥（对水属性强制 2×）')
            } else if (mvName === '千箭齐发' && !specialMoves.thousandArrows) {
              specialMoves.thousandArrows = true
              specialMoveNotes.push('千箭齐发（击落飞行系）')
            } else if (mvName === '飞身重压' && !specialMoves.flyingPress) {
              specialMoves.flyingPress = true
              specialMoveNotes.push('飞身重压（格斗+飞行双属性判定）')
            }
            if (mvName === '棘藤棒' && effType !== baseType) {
              specialMoveNotes.push(`棘藤棒（面具形态变为${effType}属性）`)
            }
          }
        }
      }
    }
    if (!memberHasAttackMove) {
      for (const t of resolveEraTypes(entry.types, era)) atkTypeSet.add(t)
    }
  }

  const attackTypes = ALL_TYPES.filter((t) => atkTypeSet.has(t) && activeSet.has(t))
  const cov = analyzeOffensiveCoverage(attackTypes, roster, {
    era,
    genFilter,
    finalEvoOnly: true,
    maxAttackTypes: 18,
    specialMoves,
  })

  const missingSuperEffectiveTypes: PokemonTypeZh[] = []
  for (const t of ERA_ACTIVE_TYPES[era]) {
    const mult = cov.singleTypeMultipliers[t] ?? 1
    if (mult < 2) missingSuperEffectiveTypes.push(t)
  }

  const blindSpots = [...cov.blindSpots]
    .sort((a, b) => {
      const ea = rosterMap.get(a.key)
      const eb = rosterMap.get(b.key)
      return (eb?.baseStats.total ?? 0) - (ea?.baseStats.total ?? 0)
    })
    .slice(0, 24)

  const immuneSpots = [...cov.immuneSpots]
    .sort((a, b) => {
      const ea = rosterMap.get(a.key)
      const eb = rosterMap.get(b.key)
      return (eb?.baseStats.total ?? 0) - (ea?.baseStats.total ?? 0)
    })
    .slice(0, 24)

  return {
    attackTypes,
    usedMovesData,
    poolCount: cov.poolCount,
    superEffectiveCount: cov.superEffectiveCount,
    neutralCount: cov.neutralCount,
    resistedCount: cov.resistedCount,
    immuneCount: cov.immuneCount,
    superEffectiveRate: cov.superEffectiveRate,
    neutralOrBetterRate: cov.neutralOrBetterRate,
    blindSpots,
    immuneSpots,
    missingSuperEffectiveTypes,
    specialMoveNotes: Array.from(new Set(specialMoveNotes)),
  }
}

// ---------------------------------------------------------------------------
// 5. 物特/速线均衡、体系协同与 4 维复合健康体检
// ---------------------------------------------------------------------------

export function analyzeTeamBalanceAndSynergy(
  slots: ReadonlyArray<TeamMemberSlot | null>,
  rosterMap: ReadonlyMap<string, BattleRosterEntry>,
  movesMap?: ReadonlyMap<string, MoveDictLike> | null,
): { balance: TeamBalanceReport; synergies: TeamSynergyBadge[]; isSpecialized: boolean; archetypeLabel: string | null } {
  const members: Array<{ slotIndex: number; slot: TeamMemberSlot; entry: BattleRosterEntry }> = []
  slots.forEach((slot, slotIndex) => {
    if (!slot) return
    const entry = rosterMap.get(slot.entryKey)
    if (!entry) return
    members.push({ slotIndex, slot, entry })
  })

  let physicalCount = 0
  let specialCount = 0
  let supportOrTankCount = 0
  let totalStatsSum = 0
  let bulkSum = 0
  let hasHighSpeed = false
  let hasPriorityMove = false
  let hasSpeedControl = false
  let hasPivotMove = false
  let hasHazardRemoval = false
  let hasHazardSetter = false
  let hasRecoveryMove = false
  let hasProtectOrRedirect = false
  let hasSetupMove = false
  let totalMovesCount = 0
  let statusMovesCount = 0
  let hasTrickRoom = false
  let hasTailwind = false
  let hasVeilOrScreens = false
  let intimidateCount = 0

  const weatherSetters = new Set<'rain' | 'sun' | 'sand' | 'snow'>()
  const weatherBenefiters = new Map<'rain' | 'sun' | 'sand' | 'snow', number>()
  const terrainSetters = new Set<'electric' | 'grassy' | 'psychic' | 'misty'>()
  const terrainBenefiters = new Map<'electric' | 'grassy' | 'psychic' | 'misty', number>()
  const typePresence = new Set<PokemonTypeZh>()
  const speedEntries: TeamSpeedEntry[] = []

  for (const { slotIndex, slot, entry } of members) {
    const { hp, atk, def, spa, spd, spe, total } = entry.baseStats
    const bulk = hp + (def + spd) / 2
    totalStatsSum += total
    bulkSum += bulk
    if (spe >= 105) hasHighSpeed = true
    for (const t of entry.types) typePresence.add(t)

    let physMoves = 0
    let specMoves = 0
    let statMoves = 0
    for (const mvName of slot.moves) {
      totalMovesCount += 1
      if (SPEED_CONTROL_MOVES.has(mvName)) hasSpeedControl = true
      if (mvName === '戏法空间') hasTrickRoom = true
      if (mvName === '顺风') hasTailwind = true
      if (mvName === '极光幕' || mvName === '光墙' || mvName === '反射壁') hasVeilOrScreens = true
      if (PIVOT_MOVES.has(mvName)) hasPivotMove = true
      if (HAZARD_REMOVAL_MOVES.has(mvName)) hasHazardRemoval = true
      if (HAZARD_SETTER_MOVES.has(mvName)) hasHazardSetter = true
      if (RECOVERY_MOVES.has(mvName)) hasRecoveryMove = true
      if (PROTECT_REDIRECT_MOVES.has(mvName)) hasProtectOrRedirect = true
      if (SETUP_MOVES.has(mvName)) hasSetupMove = true
      if (EXTRA_PRIORITY_MOVES.has(mvName)) hasPriorityMove = true

      const mv = movesMap?.get(mvName)
      if (mv) {
        if (mv.category === '物理') physMoves += 1
        else if (mv.category === '特殊') specMoves += 1
        else if (mv.category === '变化') statMoves += 1
        if (isPriorityAttackMove(mv)) hasPriorityMove = true
      } else if (isLikelyStatusMoveName(mvName)) {
        statMoves += 1
      }
    }
    statusMovesCount += statMoves

    if (bulk >= 200 && Math.max(atk, spa) <= 105) {
      supportOrTankCount += 1
    } else if (statMoves >= 3 && Math.max(atk, spa) < 115) {
      supportOrTankCount += 1
    } else if (physMoves > specMoves + 1 || (atk >= spa + 10 && physMoves >= specMoves)) {
      physicalCount += 1
    } else if (specMoves > physMoves + 1 || (spa >= atk + 10 && specMoves >= physMoves)) {
      specialCount += 1
    } else if (atk >= spa) {
      physicalCount += 1
    } else {
      specialCount += 1
    }

    if (slot.ability) {
      if (slot.ability === '威吓') intimidateCount += 1
      const wSet = WEATHER_SETTER_ABILITIES[slot.ability]
      if (wSet) weatherSetters.add(wSet)
      const wBens = WEATHER_BENEFIT_ABILITIES[slot.ability]
      if (wBens) {
        for (const w of wBens) weatherBenefiters.set(w, (weatherBenefiters.get(w) ?? 0) + 1)
      }
      const tSet = TERRAIN_SETTER_ABILITIES[slot.ability]
      if (tSet) terrainSetters.add(tSet)
      const tBens = TERRAIN_BENEFIT_ABILITIES[slot.ability]
      if (tBens) {
        for (const t of tBens) terrainBenefiters.set(t, (terrainBenefiters.get(t) ?? 0) + 1)
      }
    }

    const tier: TeamSpeedEntry['tier'] =
      spe <= 55 ? 'slow' : spe < 95 ? 'mid' : spe < 115 ? 'fast' : 'ultra'
    speedEntries.push({
      slotIndex,
      entryKey: entry.key,
      nameZh: getMemberDisplayName(entry),
      mediaId: entry.mediaId,
      dexId: entry.id,
      spe,
      tier,
    })
  }

  speedEntries.sort((a, b) => b.spe - a.spe)

  const synergies: TeamSynergyBadge[] = []
  let isSpecialized = false
  let archetypeLabel: string | null = null

  // 天气轴与冲突
  if (weatherSetters.size >= 2) {
    const names = [...weatherSetters].map((w) => WEATHER_LABELS[w]).join(' + ')
    // 双天气若同时包含空间重炮煤炭龟则视作可控切换，其余提醒互斥
    const isIntentionalTrSun = hasTrickRoom && weatherSetters.has('sun') && weatherSetters.size === 2
    synergies.push({
      id: 'weather-conflict',
      kind: isIntentionalTrSun ? 'weather' : 'conflict',
      label: isIntentionalTrSun ? `双轴切换：${names}` : `天气冲突：${names}`,
      detail: isIntentionalTrSun
        ? '可依对手阵容切换天气与空间节奏，注意别误顶自家天气。'
        : '队内存在互斥天气特性，互相覆盖会削弱队友输出。',
      isWarning: !isIntentionalTrSun,
    })
    isSpecialized = true
    archetypeLabel = `${names}双轴`
  } else if (weatherSetters.size === 1) {
    const w = [...weatherSetters][0]
    const ben = weatherBenefiters.get(w) ?? 0
    const label = WEATHER_LABELS[w]
    synergies.push({
      id: `weather-${w}`,
      kind: 'weather',
      label: ben > 0 ? `${label}体系（+${ben} 联动）` : `${label}核心`,
      detail:
        ben > 0
          ? `已形成「${label}启动 + ${ben} 只受惠手」的成熟联动轴。`
          : `已具备${label}启动手，可搭配对应加速或增伤队友放大收益。`,
    })
    isSpecialized = true
    archetypeLabel = `${label}体系`
  }

  // 场地轴
  if (terrainSetters.size >= 1) {
    const tList = [...terrainSetters]
    const t = tList[0]
    const tLabel = TERRAIN_LABELS[t]
    const ben = terrainBenefiters.get(t) ?? 0
    if (terrainSetters.size >= 2) {
      const names = tList.map((k) => TERRAIN_LABELS[k].slice(0, 2)).join(' + ')
      synergies.push({
        id: 'terrain-multi',
        kind: 'terrain',
        label: `双场地：${names}`,
        detail: '两位场地手可反制对手场地，注意轮换时机避免互顶。',
      })
    } else {
      synergies.push({
        id: `terrain-${t}`,
        kind: 'terrain',
        label: ben > 0 ? `${tLabel}（+${ben} 联动）` : tLabel,
        detail: `开局铺设${tLabel}，为全队提供场地增益并覆盖对手场地。`,
      })
      if (!archetypeLabel) archetypeLabel = tLabel
    }
    if (t === 'electric' || t === 'psychic') isSpecialized = true
  }

  // 控速轴
  if (hasTrickRoom && hasTailwind) {
    synergies.push({
      id: 'speed-dual',
      kind: 'speed',
      label: '顺风 + 空间双轴',
      detail: '既能抢先手顺风强攻，又能反开戏法空间针对高速队。',
    })
    isSpecialized = true
    if (!archetypeLabel) archetypeLabel = '顺风空间双轴'
  } else if (hasTrickRoom) {
    const slowCount = speedEntries.filter((e) => e.spe <= 60).length
    synergies.push({
      id: 'speed-tr',
      kind: 'speed',
      label: slowCount >= 2 ? `重空间轴（${slowCount} 慢速核）` : '戏法空间轴',
      detail: '通过戏法空间反转速度顺序，让低速重炮先手清屏。',
    })
    isSpecialized = true
    if (!archetypeLabel) archetypeLabel = '戏法空间'
  } else if (hasTailwind) {
    synergies.push({
      id: 'speed-tw',
      kind: 'speed',
      label: '顺风速攻轴',
      detail: '先手开顺风实现全队速度翻倍，抢占先手权压制对手。',
    })
    isSpecialized = true
    if (!archetypeLabel) archetypeLabel = '顺风速攻'
  }

  // 双墙与经典三角
  if (hasVeilOrScreens) {
    synergies.push({
      id: 'defense-screens',
      kind: 'defense',
      label: '开墙强化轴',
      detail: '极光幕/双墙降低全队受击伤害，创造安全强化推队窗口。',
    })
    isSpecialized = true
  }

  if (typePresence.has('水') && typePresence.has('火') && typePresence.has('草')) {
    synergies.push({
      id: 'tri-fwg',
      kind: 'defense',
      label: '水火草联防三角',
      detail: '经典的互抗三属性核心，对位换人极其丝滑稳健。',
    })
  }
  if (typePresence.has('龙') && typePresence.has('钢') && typePresence.has('妖精')) {
    synergies.push({
      id: 'tri-dfs',
      kind: 'defense',
      label: '龙钢仙联防三角',
      detail: '覆盖免疫龙/毒且互抗弱点，单打平衡队黄金结构。',
    })
  }
  if (intimidateCount >= 1) {
    synergies.push({
      id: 'intimidate',
      kind: 'pivot',
      label: intimidateCount >= 2 ? `双威吓轮转` : '威吓防线',
      detail: '登场自动降低对手物攻，配合中转招式反复削弱敌方核心。',
    })
  }
  if (hasPivotMove) {
    synergies.push({
      id: 'pivot-loop',
      kind: 'pivot',
      label: '游击中转轴',
      detail: '拥有折返/伏特替换/抛下狠话等招式，安全夺取换人先手。',
    })
  }

  const count = Math.max(1, members.length)
  return {
    balance: {
      physicalCount,
      specialCount,
      supportOrTankCount,
      avgTotalStats: Math.round(totalStatsSum / count),
      avgBulkIndex: Math.round(bulkSum / count),
      speedEntries,
      hasHighSpeed,
      hasPriorityMove,
      hasSpeedControl,
      hasPivotMove,
      hasHazardRemoval,
      hasHazardSetter,
      hasRecoveryMove,
      hasProtectOrRedirect,
      hasSetupMove,
      totalMovesCount,
      statusMovesCount,
    },
    synergies,
    isSpecialized,
    archetypeLabel,
  }
}

/**
 * 4 维复合评分（防线 35% + 打击面 25% + 均衡/速线 20% + 体系协同与功能招 20%）
 * 特化体系（如世锦赛冠军密勒顿、晴天、重空间）减轻 1~2 个常见共弱惩罚，避免误杀真神队
 */
export function analyzeTeamHealth(
  slots: ReadonlyArray<TeamMemberSlot | null>,
  roster: readonly BattleRosterEntry[],
  rosterMap: ReadonlyMap<string, BattleRosterEntry>,
  movesMap?: ReadonlyMap<string, MoveDictLike> | null,
  genFilter: number | null = null,
): TeamHealthReport {
  const era = getEraForGen(genFilter)
  const activeTypeCount = ERA_ACTIVE_TYPES[era].length
  const filledCount = slots.filter((s) => s !== null && rosterMap.has(s.entryKey)).length
  const defense = analyzeTeamDefense(slots, rosterMap, era)
  const offense = analyzeTeamOffense(slots, roster, rosterMap, movesMap, era, genFilter)
  const { balance, synergies, isSpecialized, archetypeLabel } = analyzeTeamBalanceAndSynergy(
    slots,
    rosterMap,
    movesMap,
  )

  if (filledCount === 0) {
    return {
      memberCount: 0,
      score: 0,
      grade: 'C',
      summaryLine: '先从上方选 1 只本命核心，或挑一套冠军模板开始吧！',
      isSpecializedArchetype: false,
      archetypeLabel: null,
      breakdown: { defense: 0, offense: 0, balance: 0, synergy: 0 },
      defense,
      offense,
      balance,
      synergies: [],
      diagnostics: [],
    }
  }

  // —— 维度 1：防线联防（35 分） ——
  let defScore = 35
  const dangerPenaltyPerType = isSpecialized ? 4.5 : 8.5
  const warnPenaltyPerType = isSpecialized ? 1.5 : 3.2
  defScore -= Math.min(26, defense.dangerTypes.length * dangerPenaltyPerType)
  defScore -= Math.min(12, defense.warnTypes.length * warnPenaltyPerType)
  if (filledCount >= 4) {
    const covTarget = Math.max(10, activeTypeCount - 4)
    const covBonus = Math.min(4, Math.max(0, defense.coveredCount - covTarget) * 1)
    defScore += covBonus
  }
  defScore = Math.max(4, Math.min(35, Math.round(defScore)))

  // —— 维度 2：进攻打击面（25 分） ——
  let offScore = 0
  if (offense.superEffectiveRate >= 0.92) offScore = 24
  else if (offense.superEffectiveRate >= 0.8) offScore = 22
  else if (offense.superEffectiveRate >= 0.65) offScore = 19
  else if (offense.superEffectiveRate >= 0.5) offScore = 16
  else offScore = Math.max(6, Math.round(offense.superEffectiveRate * 30))
  // 若无 0x 免疫盲点且等倍覆盖极高，额外奖励
  if (offense.immuneCount === 0 && offense.neutralOrBetterRate >= 0.97) offScore += 1
  if (offense.missingSuperEffectiveTypes.length >= 6) offScore -= 3
  offScore = Math.max(4, Math.min(25, Math.round(offScore)))

  // —— 维度 3：物特 / 角色 / 速线均衡（20 分） ——
  let balScore = 20
  if (filledCount >= 4) {
    if (balance.physicalCount === 0 || balance.specialCount === 0) balScore -= 7
    else if (balance.physicalCount >= 5 || balance.specialCount >= 5) balScore -= 4
    if (balance.supportOrTankCount === 0 && !balance.hasProtectOrRedirect && balance.avgBulkIndex < 175) {
      balScore -= 4
    }
    if (!balance.hasHighSpeed && !balance.hasPriorityMove && !balance.hasSpeedControl) {
      balScore -= 5
    } else if (!balance.hasHighSpeed && !balance.hasPriorityMove && !synergies.some((s) => s.id === 'speed-tr')) {
      balScore -= 2
    }
  } else {
    balScore = Math.min(18, 12 + filledCount)
  }
  balScore = Math.max(4, Math.min(20, Math.round(balScore)))

  // —— 维度 4：体系协同与功能招（20 分） ——
  let synScore = 8
  const positiveSynergies = synergies.filter((s) => !s.isWarning).length
  const conflictCount = synergies.filter((s) => s.isWarning).length
  synScore += Math.min(6, positiveSynergies * 2.2)
  if (balance.hasPivotMove) synScore += 1.5
  if (balance.hasRecoveryMove) synScore += 1.5
  if (balance.hasProtectOrRedirect) synScore += 1.5
  if (balance.hasSetupMove) synScore += 1.2
  if (balance.hasHazardRemoval || balance.hasHazardSetter) synScore += 1.2
  if (balance.hasPriorityMove) synScore += 1.2
  if (balance.hasSpeedControl) synScore += 1.5
  if (balance.totalMovesCount >= filledCount * 3 && balance.statusMovesCount === 0) {
    synScore -= 4
  }
  synScore -= conflictCount * 6
  synScore = Math.max(2, Math.min(20, Math.round(synScore)))

  let rawScore = defScore + offScore + balScore + synScore
  if (filledCount < 6) {
    rawScore = Math.min(82, Math.round(rawScore * (0.45 + 0.55 * (filledCount / 6))))
  }
  const score = Math.max(10, Math.min(100, rawScore))
  const grade: TeamGrade = score >= 88 ? 'S' : score >= 76 ? 'A' : score >= 62 ? 'B' : 'C'

  // —— 诊断条（最多 3 条最关键白话诊断：红 → 黄 → 绿） ——
  const diagnostics: TeamDiagnosticItem[] = []

  const conflictSyn = synergies.find((s) => s.isWarning)
  if (conflictSyn) {
    diagnostics.push({
      id: 'diag-conflict',
      severity: 'danger',
      title: conflictSyn.label,
      detail: conflictSyn.detail,
      actionHint: '建议保留主轴并替换冲突成员',
    })
  }

  if (defense.dangerTypes.length > 0 && filledCount >= 3) {
    const worstType = defense.dangerTypes
      .map((t) => defense.summaries.find((s) => s.type === t)!)
      .sort((a, b) => b.weakCount - a.weakCount || a.resistCount + a.immuneCount - (b.resistCount + b.immuneCount))[0]
    diagnostics.push({
      id: `diag-weak-${worstType.type}`,
      severity: isSpecialized ? 'warn' : 'danger',
      title: isSpecialized
        ? `${archetypeLabel ?? '特化体系'}偏弱【${worstType.type}】`
        : `防线漏洞：${worstType.weakCount} 只怕【${worstType.type}】`,
      detail: isSpecialized
        ? `队内 ${worstType.weakCount} 只弱${worstType.type}（${worstType.resistCount + worstType.immuneCount} 只抗/免），属于强攻体系常见取舍，注意轮转兜底。`
        : `只有 ${worstType.resistCount + worstType.immuneCount} 只抵抗或免疫${worstType.type}，容易被对手一招推队。`,
      focusType: worstType.type,
      actionHint: `找抗${worstType.type}补位`,
    })
  } else if (defense.warnTypes.length > 0 && filledCount >= 4) {
    const t = defense.warnTypes[0]
    const sum = defense.summaries.find((s) => s.type === t)!
    diagnostics.push({
      id: `diag-warn-${t}`,
      severity: 'warn',
      title: `留意【${t}】威胁（${sum.weakCount} 弱 / ${sum.resistCount + sum.immuneCount} 抗免）`,
      detail: `遇到主力带${t}系招式的对手时注意保留联防位。`,
      focusType: t,
      actionHint: `找抗${t}补位`,
    })
  }

  if (filledCount >= 4 && (balance.physicalCount === 0 || balance.specialCount === 0)) {
    const isAllPhys = balance.specialCount === 0
    diagnostics.push({
      id: 'diag-atk-skew',
      severity: 'danger',
      title: isAllPhys ? '清一色物攻，怕高物防铁盾' : '清一色特攻，怕特耐盾牌',
      detail: isAllPhys
        ? '缺少特攻手，遇到威吓手、磷火或铁壁物盾容易刮痧。'
        : '缺少物攻手，遇到高特防盾或突击背心容易打不动。',
    })
  } else if (filledCount >= 5 && (balance.physicalCount >= 5 || balance.specialCount >= 5)) {
    const isPhysHeavy = balance.physicalCount >= 5
    diagnostics.push({
      id: 'diag-atk-lean',
      severity: 'warn',
      title: isPhysHeavy ? '输出偏物攻（建议补特攻手）' : '输出偏特攻（建议补物攻手）',
      detail: '均衡配置物特双轴，遇到单一防御端特化盾时更从容。',
    })
  }

  if (filledCount >= 4 && !balance.hasHighSpeed && !balance.hasPriorityMove && !balance.hasSpeedControl) {
    diagnostics.push({
      id: 'diag-speed',
      severity: 'warn',
      title: '缺少高速、先制或控速手段',
      detail: '全队整体偏慢，建议补一只高速清场手、先制招或顺风/戏法空间手。',
    })
  } else if (balance.totalMovesCount >= filledCount * 3 && balance.statusMovesCount === 0 && filledCount >= 4) {
    diagnostics.push({
      id: 'diag-all-attack',
      severity: 'warn',
      title: '全是纯攻击招，缺少变化功能招',
      detail: '建议在精调抽屉给队员换 1 个守住、强化、回复或干扰招提升容错。',
    })
  }

  if (diagnostics.length < 3 && defense.dangerTypes.length === 0 && filledCount >= 5) {
    diagnostics.push({
      id: 'diag-def-good',
      severity: 'good',
      title: `防线稳健：${defense.coveredCount}/${activeTypeCount} 属性有联防抗性`,
      detail: '全队无明显 3+ 共弱死穴，换人兜底容错很高。',
    })
  }
  if (diagnostics.length < 3 && offense.superEffectiveRate >= 0.72 && filledCount >= 4) {
    diagnostics.push({
      id: 'diag-off-good',
      severity: 'good',
      title: `打击面宽广：${Math.round(offense.superEffectiveRate * 100)}% 最终进化被克制`,
      detail: '全队攻击属性覆盖充足，极少遇到被完全锁死的盲点。',
    })
  }
  if (diagnostics.length < 3 && positiveSynergies > 0) {
    const firstPos = synergies.find((s) => !s.isWarning)!
    diagnostics.push({
      id: 'diag-syn-good',
      severity: 'good',
      title: `体系成型：${firstPos.label}`,
      detail: firstPos.detail,
    })
  }

  const finalDiagnostics = diagnostics.slice(0, 3)

  // 一句话总评
  let summaryLine = ''
  if (filledCount < 6) {
    summaryLine = `已上阵 ${filledCount}/6 只，点「一键补齐」即可自动配出均衡完整阵容。`
  } else if (grade === 'S') {
    summaryLine = isSpecialized
      ? `标准冠军级${archetypeLabel ?? '特化体系'}，联动与火力均属顶配。`
      : '攻防俱佳、无明显共弱漏洞，直接带去打 Boss 或排位都没问题！'
  } else if (grade === 'A') {
    summaryLine =
      defense.dangerTypes.length > 0 && isSpecialized
        ? `成熟${archetypeLabel ?? '体系'}，留意【${defense.dangerTypes[0]}】轮转即可发挥强劲战力。`
        : '整体结构非常扎实的强队，小幅微调招式就能达到 S 级。'
  } else if (grade === 'B') {
    summaryLine = finalDiagnostics[0]?.title
      ? `已能实战，优先解决「${finalDiagnostics[0].title}」会稳很多。`
      : '阵容骨架合理，建议补强联防或打击面盲点。'
  } else {
    summaryLine = '存在较明显的共弱或攻速失衡，点「一键修复短板」看看优化方案。'
  }

  return {
    memberCount: filledCount,
    score,
    grade,
    summaryLine,
    isSpecializedArchetype: isSpecialized,
    archetypeLabel,
    breakdown: {
      defense: defScore,
      offense: offScore,
      balance: balScore,
      synergy: synScore,
    },
    defense,
    offense,
    balance,
    synergies,
    diagnostics: finalDiagnostics,
  }
}

// ---------------------------------------------------------------------------
// 6. 智能补位推荐 & 围绕本命一键成队 & 一键安全修复预览
// ---------------------------------------------------------------------------

export function recommendTeamAdditions(
  currentSlots: ReadonlyArray<TeamMemberSlot | null>,
  roster: readonly BattleRosterEntry[],
  options: TeamRecommendOptions = {},
): TeamRecommendationCandidate[] {
  const focus = options.focus ?? 'balanced'
  const finalEvoOnly = options.finalEvoOnly ?? true
  const excludeLegendary = options.excludeLegendary ?? true
  const includeSpecialBattleForms = options.includeSpecialBattleForms ?? false
  const caughtOnly = options.caughtOnly ?? false
  const caughtSet = options.caughtSet
  const genFilter = options.genFilter ?? null
  const nativeGenOnly = Boolean(options.nativeGenOnly && genFilter !== null)
  const era = getEraForGen(genFilter)
  const targetResistType = options.targetResistType ?? null
  const limit = options.limit ?? 12
  const movesMap = options.movesMap ?? null
  const learnsetData = options.learnsetData ?? null

  const rosterMap = buildRosterKeyMap(roster)
  const existingSpeciesIds = new Set<number>()
  const existingMembers: Array<{ slot: TeamMemberSlot; entry: BattleRosterEntry }> = []
  const usedItems = new Set<string>()
  for (const s of currentSlots) {
    if (!s) continue
    const e = rosterMap.get(s.entryKey)
    if (!e) continue
    existingSpeciesIds.add(e.id)
    existingMembers.push({ slot: s, entry: e })
    if (s.item) usedItems.add(s.item)
  }

  const defReport = analyzeTeamDefense(currentSlots, rosterMap, era)
  const offReport = analyzeTeamOffense(currentSlots, roster, rosterMap, movesMap, era, genFilter)
  const { balance } = analyzeTeamBalanceAndSynergy(currentSlots, rosterMap, movesMap)

  const priorityWeakTypes = new Set<PokemonTypeZh>([
    ...defReport.dangerTypes,
    ...defReport.warnTypes,
  ])
  if (targetResistType) priorityWeakTypes.add(targetResistType)

  // 当只有 1 只核心时，重点补它自己的 4x / 2x 弱点
  const coreWeakTypes = new Map<PokemonTypeZh, number>()
  if (existingMembers.length === 1) {
    const core = existingMembers[0]
    const cm = calculateDefenseMatchups(resolveEraTypes(core.entry.types, era), {
      era,
      targetAbility: era === 'gen1' ? null : core.slot.ability,
    })
    for (const t of cm.buckets['4x']) coreWeakTypes.set(t, 4)
    for (const t of cm.buckets['2x']) coreWeakTypes.set(t, 2)
  }

  const existingWeatherSet = new Set<'rain' | 'sun' | 'sand' | 'snow'>()
  const existingTerrainSet = new Set<'electric' | 'grassy' | 'psychic' | 'misty'>()
  const existingTypes = new Set<PokemonTypeZh>()
  let hasTrickRoomTeam = false
  for (const m of existingMembers) {
    for (const t of resolveEraTypes(m.entry.types, era)) existingTypes.add(t)
    if (m.slot.ability && WEATHER_SETTER_ABILITIES[m.slot.ability]) {
      existingWeatherSet.add(WEATHER_SETTER_ABILITIES[m.slot.ability])
    }
    if (m.slot.ability && TERRAIN_SETTER_ABILITIES[m.slot.ability]) {
      existingTerrainSet.add(TERRAIN_SETTER_ABILITIES[m.slot.ability])
    }
    if (m.slot.moves.includes('戏法空间')) hasTrickRoomTeam = true
  }

  const needSpecial = balance.physicalCount > balance.specialCount + (existingMembers.length <= 2 ? 0 : 1)
  const needPhysical = balance.specialCount > balance.physicalCount + (existingMembers.length <= 2 ? 0 : 1)
  const needTank = existingMembers.length >= 2 && balance.supportOrTankCount === 0
  const needSpeed = existingMembers.length >= 2 && !balance.hasHighSpeed && !hasTrickRoomTeam

  const missingOffenseTypes = new Set<PokemonTypeZh>(offReport.missingSuperEffectiveTypes)

  const seenDefaultKeys = new Set<string>()
  const candidates: Array<{
    entry: BattleRosterEntry
    score: number
    resolvedDangerTypes: PokemonTypeZh[]
    coveredBlindTypes: PokemonTypeZh[]
    highlights: string[]
    bestAbility: string | null
    isCaught: boolean
    isInGen: boolean
  }> = []

  const wDef = focus === 'defense' ? 1.8 : focus === 'offense' ? 0.65 : focus === 'speed-role' ? 0.85 : 1.15
  const wOff = focus === 'offense' ? 1.8 : focus === 'defense' ? 0.65 : focus === 'speed-role' ? 0.9 : 1.0
  const wBal = focus === 'speed-role' ? 1.8 : focus === 'balanced' ? 1.1 : 0.75

  for (const entry of roster) {
    if (existingSpeciesIds.has(entry.id)) continue
    if (!includeSpecialBattleForms && isSpecialBattleForm(entry)) continue
    if (finalEvoOnly && !entry.isFinalEvo) continue
    if (excludeLegendary && isLegendaryEntry(entry)) continue
    const isInGen = genFilter === null || entry.gens.includes(genFilter)
    if (!isInGen) continue
    if (nativeGenOnly && getEntryFirstGen(entry) !== genFilter) continue
    const isCaught = Boolean(caughtSet?.has(entry.id))
    if (caughtOnly && !isCaught) continue

    // 每个物种优先保留常规形态和强力地区/战斗形态，避免无关形态刷屏
    const dedupTag = `${entry.id}:${entry.formKind === 'regional' ? entry.formKey : entry.isDefault ? 'default' : entry.formKey}`
    if (seenDefaultKeys.has(dedupTag)) continue
    seenDefaultKeys.add(dedupTag)

    const eraTypes = resolveEraTypes(entry.types, era)
    const bestAbility = era === 'gen1' ? null : pickBestAbility(entry)
    const dm = calculateDefenseMatchups(eraTypes, {
      era,
      targetAbility: bestAbility,
    })

    // 1. 联防补洞分
    let defGain = 0
    const resolvedDangerTypes: PokemonTypeZh[] = []
    if (targetResistType) {
      const m = dm.multipliers[targetResistType] ?? 1
      if (m === 0) defGain += 55
      else if (m <= 0.25) defGain += 45
      else if (m <= 0.5) defGain += 32
      else if (m >= 2) defGain -= 38
    }

    for (const dt of defReport.dangerTypes) {
      const m = dm.multipliers[dt] ?? 1
      if (m === 0) {
        defGain += 26
        resolvedDangerTypes.push(dt)
      } else if (m <= 0.5) {
        defGain += m <= 0.25 ? 21 : 16
        resolvedDangerTypes.push(dt)
      } else if (m >= 2) {
        defGain -= 16
      }
    }
    for (const wt of defReport.warnTypes) {
      const m = dm.multipliers[wt] ?? 1
      if (m === 0) {
        defGain += 14
        if (!resolvedDangerTypes.includes(wt)) resolvedDangerTypes.push(wt)
      } else if (m <= 0.5) {
        defGain += 9
      } else if (m >= 2) {
        defGain -= 9
      }
    }
    for (const [ct, mult] of coreWeakTypes.entries()) {
      const m = dm.multipliers[ct] ?? 1
      if (m === 0) {
        defGain += mult >= 4 ? 28 : 16
        if (!resolvedDangerTypes.includes(ct)) resolvedDangerTypes.push(ct)
      } else if (m <= 0.5) {
        defGain += mult >= 4 ? 22 : 12
        if (!resolvedDangerTypes.includes(ct)) resolvedDangerTypes.push(ct)
      } else if (m >= 2) {
        defGain -= mult >= 4 ? 10 : 5
      }
    }
    // 惩罚和队伍属性过度重合（避免建议 3 只火/龙扎堆）
    for (const t of eraTypes) {
      const sameCount = existingMembers.filter((m) => resolveEraTypes(m.entry.types, era).includes(t)).length
      if (sameCount >= 2) defGain -= 16
      else if (sameCount === 1) defGain -= 4
    }

    // 2. 进攻补盲分
    let offGain = 0
    const coveredBlindTypes: PokemonTypeZh[] = []
    for (const mt of missingOffenseTypes) {
      if (eraTypes.some((atk) => getEffectiveMultiplier(atk, [mt], era) >= 2)) {
        offGain += 12
        coveredBlindTypes.push(mt)
      }
    }
    // 额外评估对主流高防单属性的本系覆盖
    const keyMetaDefenders: PokemonTypeZh[] =
      era === 'gen1'
        ? ['水', '地面', '超能力', '龙', '飞行']
        : era === 'gen2-5'
          ? ['水', '钢', '地面', '龙', '飞行']
          : ['水', '钢', '地面', '妖精', '龙', '飞行']
    for (const kt of keyMetaDefenders) {
      if (eraTypes.some((atk) => getEffectiveMultiplier(atk, [kt], era) >= 2)) {
        offGain += 3
      }
    }

    // 3. 角色 / 物特 / 速线互补分
    let balGain = 0
    const { hp, atk, def, spa, spd, spe, total } = entry.baseStats
    const bulk = hp + (def + spd) / 2
    const highlights: string[] = []

    if (needSpecial && spa >= atk + 8 && spa >= 90) {
      balGain += 18 + (spa - 90) * 0.25
      highlights.push('补特攻轴')
    } else if (needPhysical && atk >= spa + 8 && atk >= 90) {
      balGain += 18 + (atk - 90) * 0.25
      highlights.push('补物攻轴')
    }
    if (needTank && bulk >= 190) {
      balGain += 16 + (bulk - 190) * 0.15
      highlights.push('补耐久联防')
    }
    if (needSpeed && spe >= 100) {
      balGain += 14 + (spe - 100) * 0.2
      highlights.push('补高速先手')
    } else if (hasTrickRoomTeam && spe <= 55 && Math.max(atk, spa) >= 100) {
      balGain += 22
      highlights.push('契合空间低速')
    }

    // 4. 体系协同加分（天气 / 场地 / 水火草 & 龙钢仙三角）
    let synGain = 0
    if (bestAbility) {
      const wBens = WEATHER_BENEFIT_ABILITIES[bestAbility]
      if (wBens?.some((w) => existingWeatherSet.has(w))) {
        synGain += 26
        highlights.push(`契合${bestAbility}联动`)
      }
      const tBens = TERRAIN_BENEFIT_ABILITIES[bestAbility]
      if (tBens?.some((t) => existingTerrainSet.has(t))) {
        synGain += 22
        highlights.push(`蹭场地触发${bestAbility}`)
      }
      const wSet = WEATHER_SETTER_ABILITIES[bestAbility]
      if (wSet && existingWeatherSet.size > 0 && !existingWeatherSet.has(wSet)) {
        synGain -= 28 // 避免推荐互斥天气手
      }
      if (bestAbility === '威吓' && existingMembers.every((m) => m.slot.ability !== '威吓')) {
        synGain += 12
        highlights.push('威吓降物攻')
      }
    }
    // 经典三角补齐奖励
    const triTargets: Array<[PokemonTypeZh, PokemonTypeZh, PokemonTypeZh, string]> = [
      ['水', '火', '草', '凑水火草三角'],
      ['龙', '钢', '妖精', '凑龙钢仙三角'],
    ]
    for (const [a, b, c, label] of triTargets) {
      if (era !== 'gen6+' && c === '妖精') continue
      const missing = [a, b, c].filter((t) => !existingTypes.has(t))
      if (missing.length === 1 && eraTypes.includes(missing[0])) {
        synGain += 16
        highlights.push(label)
      }
    }

    // 5. 种族值稳健度基础分（避免低种族值冷门宠霸榜）
    const bstScore = Math.max(-18, Math.min(28, (total - 460) * 0.16))
    const finalScore = defGain * wDef + offGain * wOff + balGain * wBal + synGain + bstScore

    if (resolvedDangerTypes.length > 0) {
      const first = resolvedDangerTypes[0]
      const m = dm.multipliers[first] ?? 1
      highlights.unshift(m === 0 ? `免疫${first}` : `抗${first}`)
    }
    if (coveredBlindTypes.length > 0) {
      highlights.push(`补打${coveredBlindTypes.slice(0, 2).join('/')}`)
    }

    candidates.push({
      entry,
      score: Math.round(finalScore * 10) / 10,
      resolvedDangerTypes,
      coveredBlindTypes,
      highlights: Array.from(new Set(highlights)).slice(0, 3),
      bestAbility,
      isCaught,
      isInGen,
    })
  }

  candidates.sort((a, b) => b.score - a.score || b.entry.baseStats.total - a.entry.baseStats.total)

  const picked = candidates.slice(0, limit)
  return picked.map((cand) => {
    const recMoves =
      movesMap && learnsetData
        ? buildRecommendedMovesForEntry(cand.entry, movesMap, learnsetData, genFilter)
        : []
    const recItem = pickDefaultItemForEntry(cand.entry, recMoves, cand.bestAbility, usedItems)
    const roleLabel = inferMemberRoleLabel(cand.entry, {
      ability: cand.bestAbility,
      moves: recMoves,
    })
    let reason = ''
    const candEraTypes = resolveEraTypes(cand.entry.types, era)
    const candTargetMult = targetResistType
      ? calculateDefenseMatchups(candEraTypes, { era, targetAbility: cand.bestAbility }).multipliers[targetResistType] ?? 1
      : 1
    if (targetResistType && candTargetMult <= 0.5) {
      const isImm = candTargetMult === 0
      reason = `${isImm ? '免疫' : '抵抗'}全队怕的${targetResistType}系`
    } else if (cand.highlights.length > 0) {
      reason = cand.highlights.join(' · ')
    } else {
      reason = `属性互补，种族值 ${cand.entry.baseStats.total} 稳健可靠`
    }

    return {
      entry: cand.entry,
      score: cand.score,
      roleLabel,
      reason,
      highlights: cand.highlights,
      recommendedAbility: cand.bestAbility,
      recommendedMoves: recMoves,
      recommendedItem: recItem,
      resolvedDangerTypes: cand.resolvedDangerTypes,
      coveredBlindTypes: cand.coveredBlindTypes,
      isCaught: cand.isCaught,
      isInGen: cand.isInGen,
    }
  })
}

/**
 * 围绕 1 只本命核心（或当前未满 6 只的阵容）一键补齐至 6 人完整阵容
 */
export function generateTeamFromCore(
  initialSlots: ReadonlyArray<TeamMemberSlot | null>,
  roster: readonly BattleRosterEntry[],
  options: Omit<TeamRecommendOptions, 'limit' | 'focus'> & { coreEntry?: BattleRosterEntry | null } = {},
): CoreGenerationResult {
  const rosterMap = buildRosterKeyMap(roster)
  const slots: TeamMemberSlot[] = []
  const usedItems = new Set<string>()

  // 决定本次生成真正生效的游玩世代（方案 A：自动匹配本命初登场世代 / 不兼容时自动升级至本命世代）
  let effectiveGen: number | null = options.genFilter ?? null
  let genNotice: string | null = null
  let switchedForCompat = false
  const wantsAutoGen = Boolean(options.autoMatchCoreGen)

  if (options.coreEntry) {
    const coreFirstGen = getEntryFirstGen(options.coreEntry)
    const coreName = getMemberDisplayName(options.coreEntry)
    if (wantsAutoGen) {
      effectiveGen = coreFirstGen
      genNotice = `已按「${coreName}」初登场的${getGenNoticeLabel(coreFirstGen)}配队（仅含 1–${coreFirstGen} 代可用宝可梦）`
    } else if (effectiveGen !== null && !options.coreEntry.gens.includes(effectiveGen)) {
      const oldGen = effectiveGen
      effectiveGen = coreFirstGen
      switchedForCompat = true
      genNotice = `「${coreName}」未在第 ${oldGen} 世代登场，已自动切至${getGenNoticeLabel(coreFirstGen)}配队`
    }
  } else if (wantsAutoGen) {
    const existingEntries = initialSlots
      .map((s) => (s ? rosterMap.get(s.entryKey) : null))
      .filter((e): e is BattleRosterEntry => Boolean(e))
    if (existingEntries.length > 0) {
      effectiveGen = Math.max(...existingEntries.map((e) => getEntryFirstGen(e)))
      genNotice = `已跟随队伍自动锁定${getGenNoticeLabel(effectiveGen)}`
    }
  }

  const wantsNativeOnly = switchedForCompat ? false : Boolean(options.nativeGenOnly && effectiveGen !== null)
  const effectiveOptions: TeamRecommendOptions = {
    ...options,
    genFilter: effectiveGen,
    nativeGenOnly: wantsNativeOnly,
  }

  if (options.coreEntry) {
    const core = options.coreEntry
    const ability = effectiveGen === 1 ? null : pickBestAbility(core)
    const moves =
      options.movesMap && options.learnsetData
        ? buildRecommendedMovesForEntry(core, options.movesMap, options.learnsetData, effectiveGen)
        : []
    const item = pickDefaultItemForEntry(core, moves, ability, usedItems)
    if (item) usedItems.add(item)
    slots.push({
      entryKey: core.key,
      ability,
      moves,
      item,
      roleLabel: '本命核心',
      reason: '围绕你的本命构建联防、打击面与攻速均衡阵容',
      locked: true,
    })
  } else {
    for (const s of initialSlots) {
      if (!s) continue
      if (rosterMap.has(s.entryKey) && slots.length < 6) {
        slots.push({ ...s })
        if (s.item) usedItems.add(s.item)
      }
    }
  }

  let fallbackNote: string | null = null
  const wantsCaughtOnly = Boolean(options.caughtOnly)

  while (slots.length < 6) {
    let recs = recommendTeamAdditions(slots, roster, {
      ...effectiveOptions,
      focus: 'balanced',
      limit: 6,
    })
    // 若开启“仅已收服”但不足 6 只，先放宽已收服
    if (recs.length === 0 && wantsCaughtOnly) {
      recs = recommendTeamAdditions(slots, roster, {
        ...effectiveOptions,
        caughtOnly: false,
        focus: 'balanced',
        limit: 6,
      })
      if (!fallbackNote) {
        fallbackNote = '你的已收服宝可梦不足以凑满 6 只互补阵容，已为你优先选用已收服并补齐其余最优搭档。'
      }
    }
    // 若开启“仅限本代新宠”但候选不足 6 只，放宽至同世代全过签池
    if (recs.length === 0 && wantsNativeOnly) {
      recs = recommendTeamAdditions(slots, roster, {
        ...effectiveOptions,
        caughtOnly: false,
        nativeGenOnly: false,
        focus: 'balanced',
        limit: 6,
      })
      if (!fallbackNote && effectiveGen !== null) {
        fallbackNote = `第 ${effectiveGen} 世代本土新宠不足以凑满互补阵容，已补充同世代可获得的其余老宠。`
      }
    }
    if (recs.length === 0 && options.excludeLegendary !== false) {
      recs = recommendTeamAdditions(slots, roster, {
        ...effectiveOptions,
        excludeLegendary: false,
        caughtOnly: false,
        nativeGenOnly: false,
        focus: 'balanced',
        limit: 6,
      })
    }
    const pick = recs[0]
    if (!pick) break
    const item = pickDefaultItemForEntry(pick.entry, pick.recommendedMoves, pick.recommendedAbility, usedItems)
    if (item) usedItems.add(item)
    slots.push({
      entryKey: pick.entry.key,
      ability: pick.recommendedAbility,
      moves: pick.recommendedMoves,
      item,
      roleLabel: pick.roleLabel,
      reason: pick.reason,
      locked: false,
    })
  }

  const coreEntry = options.coreEntry ?? (slots[0] ? rosterMap.get(slots[0].entryKey) : null)
  const coreName = coreEntry ? getMemberDisplayName(coreEntry) : '均衡'
  return {
    members: slots.slice(0, 6),
    teamName: `${coreName}核心队`,
    fallbackNote,
    resolvedGen: effectiveGen,
    genNotice,
  }
}

/**
 * 一键修复短板：安全预览替换方案（绝不替换已锁定核心）
 */
export function proposeTeamFixes(
  currentSlots: ReadonlyArray<TeamMemberSlot | null>,
  roster: readonly BattleRosterEntry[],
  options: Omit<TeamRecommendOptions, 'limit' | 'focus'> = {},
): TeamFixProposal[] {
  const genFilter = options.genFilter ?? null
  const era = getEraForGen(genFilter)
  const rosterMap = buildRosterKeyMap(roster)
  const before = analyzeTeamHealth(currentSlots, roster, rosterMap, options.movesMap, genFilter)
  const unlockedIndices: number[] = []
  currentSlots.forEach((slot, idx) => {
    if (slot && !slot.locked && rosterMap.has(slot.entryKey)) unlockedIndices.push(idx)
  })
  if (unlockedIndices.length === 0) return []

  const worstType = before.defense.dangerTypes[0] ?? before.defense.warnTypes[0] ?? null
  const skewAllPhys = before.balance.physicalCount >= 5
  const skewAllSpec = before.balance.specialCount >= 5

  // 评估每个可替换槽位的“拖累度”
  const culpritScores = unlockedIndices.map((idx) => {
    const slot = currentSlots[idx]!
    const entry = rosterMap.get(slot.entryKey)!
    let drag = 0
    const dm = calculateDefenseMatchups(resolveEraTypes(entry.types, era), {
      era,
      targetAbility: era === 'gen1' ? null : slot.ability,
    })
    for (const dt of before.defense.dangerTypes) {
      const m = dm.multipliers[dt] ?? 1
      if (m >= 4) drag += 40
      else if (m >= 2) drag += 25
    }
    for (const wt of before.defense.warnTypes) {
      const m = dm.multipliers[wt] ?? 1
      if (m >= 2) drag += 10
    }
    if (skewAllPhys && entry.baseStats.atk >= entry.baseStats.spa) drag += 14
    if (skewAllSpec && entry.baseStats.spa >= entry.baseStats.atk) drag += 14
    drag += Math.max(0, (540 - entry.baseStats.total) * 0.1)
    return { idx, drag }
  })
  culpritScores.sort((a, b) => b.drag - a.drag)

  const proposals: TeamFixProposal[] = []
  const seenReplacementKeys = new Set<string>()

  for (const culprit of culpritScores.slice(0, 2)) {
    const oldSlot = currentSlots[culprit.idx]!
    const oldEntry = rosterMap.get(oldSlot.entryKey)!
    const withoutCulprit = currentSlots.map((s, i) => (i === culprit.idx ? null : s))
    const recs = recommendTeamAdditions(withoutCulprit, roster, {
      ...options,
      focus: worstType ? 'defense' : skewAllPhys || skewAllSpec ? 'speed-role' : 'balanced',
      targetResistType: worstType,
      limit: 6,
    })

    for (const rec of recs) {
      if (rec.entry.id === oldEntry.id || seenReplacementKeys.has(rec.entry.key)) continue
      const newSlot: TeamMemberSlot = {
        entryKey: rec.entry.key,
        ability: rec.recommendedAbility,
        moves: rec.recommendedMoves,
        item: rec.recommendedItem,
        roleLabel: rec.roleLabel,
        reason: rec.reason,
        locked: false,
      }
      const nextSlots = currentSlots.map((s, i) => (i === culprit.idx ? newSlot : s))
      const after = analyzeTeamHealth(nextSlots, roster, rosterMap, options.movesMap, genFilter)
      const delta = after.score - before.score
      if (delta <= 0 && proposals.length > 0) continue

      const improvements: string[] = []
      const fixedDanger = before.defense.dangerTypes.filter((t) => !after.defense.dangerTypes.includes(t))
      if (fixedDanger.length > 0) {
        improvements.push(`消除【${fixedDanger.join('、')}】共弱红灯`)
      }
      if (after.offense.superEffectiveRate > before.offense.superEffectiveRate + 0.02) {
        improvements.push(
          `打击面 ${Math.round(before.offense.superEffectiveRate * 100)}% → ${Math.round(after.offense.superEffectiveRate * 100)}%`,
        )
      }
      if (after.balance.physicalCount > 0 && after.balance.specialCount > 0 && (before.balance.physicalCount === 0 || before.balance.specialCount === 0)) {
        improvements.push('补齐物攻/特攻双轴')
      }
      if (improvements.length === 0) improvements.push(rec.reason)

      seenReplacementKeys.add(rec.entry.key)
      proposals.push({
        slotIndex: culprit.idx,
        oldEntry,
        oldSlot,
        newEntry: rec.entry,
        newSlot,
        beforeScore: before.score,
        afterScore: after.score,
        scoreDelta: delta,
        summary: `将「${getMemberDisplayName(oldEntry)}」替换为「${getMemberDisplayName(rec.entry)}」`,
        improvements,
      })
      if (proposals.length >= 3) break
    }
    if (proposals.length >= 3) break
  }

  proposals.sort((a, b) => b.scoreDelta - a.scoreDelta)
  return proposals.slice(0, 3)
}

// ---------------------------------------------------------------------------
// 7. 配队 ↔ Boss 攻坚双向评估与针对性配队
// ---------------------------------------------------------------------------

export function evaluateTeamAgainstBoss(
  slots: ReadonlyArray<TeamMemberSlot | null>,
  battle: BossBattle,
  rosterMap: ReadonlyMap<string, BattleRosterEntry>,
  movesMap?: ReadonlyMap<string, MoveDictLike> | null,
  branch?: StarterBranch | null,
): TeamVsBossReport {
  const era: TypeChartEra = battle.typeChartEra ?? 'gen6+'
  const bossTeam = branch
    ? battle.team.filter((m) => !m.branch || m.branch === branch)
    : battle.team

  const myMembers: Array<{ slotIndex: number; slot: TeamMemberSlot; entry: BattleRosterEntry }> = []
  slots.forEach((slot, slotIndex) => {
    if (!slot) return
    const entry = rosterMap.get(slot.entryKey)
    if (entry) myMembers.push({ slotIndex, slot, entry })
  })

  if (myMembers.length === 0 || bossTeam.length === 0) {
    return {
      battleId: battle.id,
      rating: '存在翻车风险',
      summaryText: '当前队伍暂无成员，请先在「冠军配队」中添加宝可梦。',
      coveredCount: 0,
      totalBossCount: bossTeam.length,
      safeCount: 0,
      riskyCount: bossTeam.length,
      aceWarning: null,
      matches: [],
    }
  }

  let coveredCount = 0
  let safeCount = 0
  let riskyCount = 0
  const matches: TeamVsBossMemberMatch[] = []

  bossTeam.forEach((bossMon, bossIndex) => {
    const defendTypes = bossMon.teraType ? [bossMon.teraType] : bossMon.types
    const oppMoveTypes: PokemonTypeZh[] = []
    if (movesMap) {
      for (const mvName of [...bossMon.moves, ...bossMon.extraMoves]) {
        const mv = movesMap.get(mvName)
        if (mv && (mv.category === '物理' || mv.category === '特殊')) {
          const mt = normalizeTypeZh(mv.type)
          if (mt && !oppMoveTypes.includes(mt)) oppMoveTypes.push(mt)
        }
      }
    }
    const threats = buildIncomingThreats(
      {
        types: bossMon.types,
        teraType: bossMon.teraType,
        ability: bossMon.ability,
        item: bossMon.item,
        opponentMoveTypes: oppMoveTypes,
      },
      era,
    )

    let best: {
      slotIndex: number
      entry: BattleRosterEntry
      bestAtkType: PokemonTypeZh
      bestAtkMult: number
      worstIncMult: number
      worstIncType: PokemonTypeZh
      score: number
    } | null = null

    for (const mine of myMembers) {
      const coreEval = evaluateCounterCore(
        mine.entry,
        defendTypes,
        bossMon.ability ? ABILITY_DEFENSE_MODIFIER_MAP.get(bossMon.ability) ?? null : null,
        threats,
        era,
        'none',
        'none',
        'both',
        false,
        false,
        battle.gen,
      )
      // 同步检查我方实际配招是否能打出更高倍率克制
      let atkMult = coreEval.bestAttackMultiplier
      let atkType = coreEval.bestAttackType
      if (movesMap && mine.slot.moves.length > 0) {
        for (const mvName of mine.slot.moves) {
          const mv = movesMap.get(mvName)
          if (!mv || (mv.category !== '物理' && mv.category !== '特殊')) continue
          const base = normalizeTypeZh(mv.type)
          if (!base) continue
          const eff = resolveEffectiveMoveType(mvName, base, mine.entry)
          const mult = calculateMoveMultiplier(eff, defendTypes, era, {
            moveName: mvName,
          })
          if (mult > atkMult) {
            atkMult = mult
            atkType = eff
          }
        }
      }
      const rankScore =
        (atkMult >= 4 ? 42 : atkMult >= 2 ? 28 : atkMult >= 1 ? 10 : -10) +
        (coreEval.worstIncomingMultiplier === 0
          ? 24
          : coreEval.worstIncomingMultiplier <= 0.5
            ? 16
            : coreEval.worstIncomingMultiplier < 2
              ? 4
              : coreEval.worstIncomingMultiplier >= 4
                ? -26
                : -12) +
        coreEval.score * 0.2

      if (!best || rankScore > best.score) {
        best = {
          slotIndex: mine.slotIndex,
          entry: mine.entry,
          bestAtkType: atkType,
          bestAtkMult: atkMult,
          worstIncMult: coreEval.worstIncomingMultiplier,
          worstIncType: coreEval.worstIncomingType,
          score: rankScore,
        }
      }
    }

    let verdict: TeamVsBossMemberMatch['verdict'] = 'even'
    if (best) {
      if (best.bestAtkMult >= 2) coveredCount += 1
      if (best.worstIncMult < 2) safeCount += 1
      else riskyCount += 1

      if (best.bestAtkMult >= 2 && best.worstIncMult < 1) verdict = 'dominate'
      else if (best.bestAtkMult >= 2 && best.worstIncMult < 2) verdict = 'advantage'
      else if (best.bestAtkMult < 2 && best.worstIncMult >= 2) verdict = 'risky'
      else verdict = 'even'
    }

    matches.push({
      bossIndex,
      bossNameZh: bossMon.nameZh,
      bossDexId: bossMon.dexId,
      bossMediaId: bossMon.mediaId,
      bossTypes: bossMon.types,
      bossTeraType: bossMon.teraType,
      bestCounterSlotIndex: best?.slotIndex ?? null,
      bestCounterEntry: best?.entry ?? null,
      bestCounterName: best ? getMemberDisplayName(best.entry) : null,
      bestAttackType: best?.bestAtkType ?? null,
      bestAttackMultiplier: best?.bestAtkMult ?? 1,
      worstIncomingMultiplier: best?.worstIncMult ?? 1,
      worstIncomingType: best?.worstIncType ?? null,
      verdict,
    })
  })

  const totalBossCount = bossTeam.length
  const aceMatch = matches[matches.length - 1]
  const aceWarning =
    aceMatch && aceMatch.verdict === 'risky'
      ? `面对王牌「${aceMatch.bossNameZh}」缺乏稳妥接招手（最易被${aceMatch.worstIncomingType ?? '主力招'}反打），建议微调联防或补克制位。`
      : aceMatch && aceMatch.worstIncomingMultiplier >= 2 && aceMatch.bestCounterName
        ? `打王牌「${aceMatch.bossNameZh}」时留意「${aceMatch.bestCounterName}」怕它的${aceMatch.worstIncomingType ?? ''}招，尽量抢先手或满血切入。`
        : null

  let rating: TeamVsBossRating = '势均力敌'
  if (coveredCount >= Math.ceil(totalBossCount * 0.8) && riskyCount <= Math.floor(totalBossCount * 0.25)) {
    rating = '优势稳赢'
  } else if (coveredCount < Math.ceil(totalBossCount * 0.5) || riskyCount > Math.floor(totalBossCount * 0.5)) {
    rating = '存在翻车风险'
  }

  const summaryText = `我方 ${myMembers.length} 只可克制对手 ${coveredCount}/${totalBossCount} 只，安全接招 ${safeCount}/${totalBossCount} 只${riskyCount > 0 ? `，${riskyCount} 只存在被反打风险` : ''}。`

  return {
    battleId: battle.id,
    rating,
    summaryText,
    coveredCount,
    totalBossCount,
    safeCount,
    riskyCount,
    aceWarning,
    matches,
  }
}

/**
 * 针对指定 Boss 场次一键生成 6 人攻坚阵容（复用 analyzeBossTeam MVP + 补全联防）
 */
export function generateTeamForBoss(
  battle: BossBattle,
  bossTrainerName: string,
  roster: readonly BattleRosterEntry[],
  options: Omit<TeamRecommendOptions, 'limit' | 'focus'> & { branch?: StarterBranch | null } = {},
): CoreGenerationResult {
  const targetGen = options.genFilter ?? null
  const wantsNativeOnly = Boolean(options.nativeGenOnly && targetGen !== null)
  let mvpFallbackNote: string | null = null

  const baseAnalyzeOptions = {
    branch: options.branch ?? null,
    excludeLegendary: options.excludeLegendary ?? true,
    includeSpecialBattleForms: options.includeSpecialBattleForms ?? false,
    caughtOnly: options.caughtOnly ?? false,
    caughtSet: options.caughtSet,
    limit: 10,
    movesMap: options.movesMap ?? undefined,
    learnsetData: options.learnsetData ?? undefined,
  }

  let analysis = wantsNativeOnly && targetGen !== null
    ? analyzeBossTeam(
        battle,
        roster.filter((entry) => entry.gens.includes(targetGen) && getEntryFirstGen(entry) === targetGen),
        { ...baseAnalyzeOptions, onlyInGen: false },
      )
    : analyzeBossTeam(battle, roster, {
        ...baseAnalyzeOptions,
        onlyInGen: Boolean(targetGen),
      })

  if (wantsNativeOnly && targetGen !== null && analysis.mvpCounters.length === 0) {
    analysis = analyzeBossTeam(battle, roster, {
      ...baseAnalyzeOptions,
      onlyInGen: Boolean(targetGen),
    })
    mvpFallbackNote = `第 ${targetGen} 世代本土新宠不足以凑齐攻坚核心，已放宽至同世代过签池。`
  }

  const slots: TeamMemberSlot[] = []
  const usedIds = new Set<number>()
  const usedItems = new Set<string>()

  // 优先选出最多 3 位主属性互补的 MVP 核心
  const primaryTypesUsed = new Set<PokemonTypeZh>()
  for (const mvp of analysis.mvpCounters) {
    if (slots.length >= 3) break
    if (usedIds.has(mvp.entry.id)) continue
    if (slots.length >= 1 && primaryTypesUsed.has(mvp.entry.types[0])) continue
    const ability = mvp.matchedAbility ?? pickBestAbility(mvp.entry)
    const moves =
      options.movesMap && options.learnsetData
        ? buildRecommendedMovesForEntry(mvp.entry, options.movesMap, options.learnsetData, battle.gen)
        : mvp.recommendedMoves.slice(0, 4).map((m) => m.nameZh)
    const item = pickDefaultItemForEntry(mvp.entry, moves, ability, usedItems)
    if (item) usedItems.add(item)
    slots.push({
      entryKey: mvp.entry.key,
      ability,
      moves,
      item,
      roleLabel: '攻坚核心',
      reason: `可有效克制 ${bossTrainerName} ${mvp.coveredCount}/${analysis.teamMembers.length} 只成员`,
      locked: slots.length === 0,
    })
    usedIds.add(mvp.entry.id)
    primaryTypesUsed.add(mvp.entry.types[0])
  }

  const filled = generateTeamFromCore(slots, roster, {
    ...options,
    genFilter: targetGen,
    nativeGenOnly: wantsNativeOnly,
    coreEntry: null,
  })

  return {
    members: filled.members,
    teamName: `攻坚·${bossTrainerName}队`,
    fallbackNote: [mvpFallbackNote, filled.fallbackNote].filter(Boolean).join(' · ') || null,
    resolvedGen: filled.resolvedGen,
    genNotice: filled.genNotice,
  }
}
