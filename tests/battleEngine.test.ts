import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  ABILITY_DEFENSE_MODIFIERS,
  DEFENSE_EXTREME_PRESETS,
  ERA_ACTIVE_TYPES,
  RESIST_BERRIES,
  RESIST_BERRY_MAP,
  TYPE_SPECIAL_TRAITS,
  analyzeBossTeam,
  analyzeOffensiveCoverage,
  calculateDefenseMatchups,
  calculateMoveMultiplier,
  enrichCounterRecommendations,
  getEffectiveMultiplier,
  recommendCounters,
  sortCounterRecommendations,
} from '../src/lib/battleEngine.ts'
import type {
  BattleRosterEntry,
  BossBattle,
  MoveDictLike,
  MoveLearnsetLike,
} from '../src/types/battle.ts'

// ---------------------------------------------------------------------------
// 构造轻量且真实的测试夹具
// ---------------------------------------------------------------------------

function makeRosterEntry(
  overrides: Partial<BattleRosterEntry> & Pick<BattleRosterEntry, 'id' | 'speciesName' | 'types'>,
): BattleRosterEntry {
  const baseStats = overrides.baseStats ?? {
    hp: 90,
    atk: 100,
    def: 90,
    spa: 100,
    spd: 90,
    spe: 90,
    total: 560,
  }
  return {
    key: overrides.key ?? `${overrides.id}:${overrides.formKey ?? 'default'}`,
    formKey: overrides.formKey ?? 'default',
    formName: overrides.formName ?? overrides.speciesName,
    formKind: overrides.formKind ?? 'default',
    mediaId: overrides.mediaId ?? overrides.id,
    generation: overrides.generation ?? 1,
    baseStats,
    abilities: overrides.abilities ?? { normal: [], hidden: [] },
    isFinalEvo: overrides.isFinalEvo ?? true,
    isDefault: overrides.isDefault ?? true,
    gens: overrides.gens ?? [1, 2, 3, 4, 5, 6, 7, 8, 9],
    tags: overrides.tags ?? [],
    ...overrides,
  }
}

const SAMPLE_ROSTER: BattleRosterEntry[] = [
  makeRosterEntry({
    id: 4,
    speciesName: '小火龙',
    types: ['火'],
    isFinalEvo: false,
    baseStats: { hp: 39, atk: 52, def: 43, spa: 60, spd: 50, spe: 65, total: 309 },
  }),
  makeRosterEntry({
    id: 6,
    speciesName: '喷火龙',
    types: ['火', '飞行'],
    abilities: { normal: ['猛火'], hidden: ['太阳之力'] },
    baseStats: { hp: 78, atk: 84, def: 78, spa: 109, spd: 85, spe: 100, total: 534 },
  }),
  makeRosterEntry({
    id: 59,
    speciesName: '风速狗',
    types: ['火'],
    abilities: { normal: ['威吓', '引火'], hidden: ['正义之心'] },
    baseStats: { hp: 90, atk: 110, def: 80, spa: 100, spd: 80, spe: 95, total: 555 },
  }),
  makeRosterEntry({
    id: 131,
    speciesName: '拉普拉斯',
    types: ['水', '冰'],
    abilities: { normal: ['储水', '硬壳盔甲'], hidden: ['湿润之躯'] },
    baseStats: { hp: 130, atk: 85, def: 80, spa: 85, spd: 95, spe: 60, total: 535 },
  }),
  makeRosterEntry({
    id: 184,
    speciesName: '玛力露丽',
    types: ['水', '妖精'],
    abilities: { normal: ['厚脂肪', '大力士'], hidden: ['食草'] },
    gens: [2, 3, 4, 5, 6, 7, 8, 9],
    baseStats: { hp: 100, atk: 50, def: 80, spa: 60, spd: 80, spe: 50, total: 420 },
  }),
  makeRosterEntry({
    id: 248,
    speciesName: '班基拉斯',
    types: ['岩石', '恶'],
    abilities: { normal: ['扬沙'], hidden: ['紧张感'] },
    gens: [2, 3, 4, 5, 6, 7, 8, 9],
    baseStats: { hp: 100, atk: 134, def: 110, spa: 95, spd: 100, spe: 61, total: 600 },
  }),
  makeRosterEntry({
    id: 445,
    speciesName: '烈咬陆鲨',
    types: ['龙', '地面'],
    abilities: { normal: ['沙隐'], hidden: ['粗糙皮肤'] },
    gens: [4, 5, 6, 7, 8, 9],
    baseStats: { hp: 108, atk: 130, def: 95, spa: 80, spd: 85, spe: 102, total: 600 },
  }),
  makeRosterEntry({
    id: 460,
    speciesName: '暴雪王',
    types: ['草', '冰'],
    abilities: { normal: ['降雪'], hidden: ['隔音'] },
    gens: [4, 5, 6, 7, 8, 9],
    baseStats: { hp: 90, atk: 92, def: 75, spa: 92, spd: 85, spe: 60, total: 494 },
  }),
  makeRosterEntry({
    id: 462,
    speciesName: '自爆磁怪',
    types: ['电', '钢'],
    abilities: { normal: ['磁力', '结实'], hidden: ['分析'] },
    gens: [4, 5, 6, 7, 8, 9],
    baseStats: { hp: 70, atk: 70, def: 115, spa: 130, spd: 90, spe: 60, total: 535 },
  }),
  makeRosterEntry({
    id: 468,
    speciesName: '波克基斯',
    types: ['妖精', '飞行'],
    abilities: { normal: ['活力', '天恩'], hidden: ['超幸运'] },
    gens: [4, 5, 6, 7, 8], // 模拟第 9 世代未过签
    baseStats: { hp: 85, atk: 50, def: 95, spa: 120, spd: 115, spe: 80, total: 545 },
  }),
  makeRosterEntry({
    id: 473,
    speciesName: '象牙猪',
    types: ['冰', '地面'],
    abilities: { normal: ['迟钝', '雪隐'], hidden: ['厚脂肪'] },
    gens: [4, 5, 6, 7, 8, 9],
    baseStats: { hp: 110, atk: 130, def: 80, spa: 70, spd: 60, spe: 80, total: 530 },
  }),
  makeRosterEntry({
    id: 485,
    speciesName: '席多蓝恩',
    types: ['火', '钢'],
    abilities: { normal: ['引火'], hidden: ['火焰之躯'] },
    tags: ['传说的宝可梦'],
    gens: [4, 5, 6, 7, 8, 9],
    baseStats: { hp: 91, atk: 90, def: 106, spa: 130, spd: 106, spe: 77, total: 600 },
  }),
  makeRosterEntry({
    id: 604,
    speciesName: '麻麻鳗鱼王',
    types: ['电'],
    abilities: { normal: ['飘浮'], hidden: [] },
    gens: [5, 6, 7, 8, 9],
    baseStats: { hp: 85, atk: 115, def: 80, spa: 105, spd: 80, spe: 50, total: 515 },
  }),
  makeRosterEntry({
    id: 700,
    speciesName: '仙子伊布',
    types: ['妖精'],
    abilities: { normal: ['迷人之躯'], hidden: ['妖精皮肤'] },
    gens: [6, 7, 8, 9],
    baseStats: { hp: 95, atk: 65, def: 65, spa: 110, spd: 130, spe: 60, total: 525 },
  }),
  makeRosterEntry({
    id: 703,
    speciesName: '小碎钻',
    types: ['岩石', '妖精'],
    abilities: { normal: ['恒净之躯'], hidden: ['结实'] },
    gens: [6, 7, 8, 9],
    baseStats: { hp: 50, atk: 50, def: 150, spa: 50, spd: 150, spe: 50, total: 500 },
  }),
  makeRosterEntry({
    id: 927,
    speciesName: '麻花犬',
    types: ['妖精'],
    abilities: { normal: ['焦香之躯'], hidden: ['芳香幕'] },
    gens: [9],
    baseStats: { hp: 57, atk: 80, def: 115, spa: 50, spd: 80, spe: 95, total: 477 },
  }),
  makeRosterEntry({
    id: 968,
    speciesName: '拖拖蚓',
    types: ['钢'],
    abilities: { normal: ['食土'], hidden: ['沙隐'] },
    gens: [9],
    baseStats: { hp: 70, atk: 85, def: 145, spa: 60, spd: 55, spe: 65, total: 480 },
  }),
  makeRosterEntry({
    id: 934,
    speciesName: '盐石巨灵',
    types: ['岩石'],
    abilities: { normal: ['洁净之盐', '结实'], hidden: ['恒净之躯'] },
    gens: [9],
    baseStats: { hp: 100, atk: 100, def: 130, spa: 45, spd: 90, spe: 35, total: 500 },
  }),
  makeRosterEntry({
    id: 149,
    speciesName: '快龙',
    types: ['龙', '飞行'],
    abilities: { normal: ['精神力'], hidden: ['多重鳞片'] },
    gens: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    baseStats: { hp: 91, atk: 134, def: 95, spa: 100, spd: 100, spe: 80, total: 600 },
  }),
]

// ---------------------------------------------------------------------------
// 1. 4 套世代相克规则
// ---------------------------------------------------------------------------

describe('4 套相克规则（Gen1 / Gen2-5 / Gen6+ / 反转对战）', () => {
  it('Gen1 规则：剔除恶/钢/妖精，鬼打超 0×，虫毒互克 2×，冰打火 1×', () => {
    assert.equal(ERA_ACTIVE_TYPES.gen1.length, 15)
    assert.equal(getEffectiveMultiplier('幽灵', ['超能力'], 'gen1'), 0)
    assert.equal(getEffectiveMultiplier('虫', ['毒'], 'gen1'), 2)
    assert.equal(getEffectiveMultiplier('毒', ['虫'], 'gen1'), 2)
    assert.equal(getEffectiveMultiplier('冰', ['火'], 'gen1'), 1)
  })

  it('Gen2-5 规则：剔除妖精，钢抗恶 0.5× 与幽灵 0.5×，鬼打超恢复 2×', () => {
    assert.equal(ERA_ACTIVE_TYPES['gen2-5'].length, 17)
    assert.equal(getEffectiveMultiplier('恶', ['钢'], 'gen2-5'), 0.5)
    assert.equal(getEffectiveMultiplier('幽灵', ['钢'], 'gen2-5'), 0.5)
    assert.equal(getEffectiveMultiplier('幽灵', ['超能力'], 'gen2-5'), 2)
    assert.equal(getEffectiveMultiplier('冰', ['火'], 'gen2-5'), 0.5)
    assert.equal(getEffectiveMultiplier('虫', ['毒'], 'gen2-5'), 0.5)
  })

  it('Gen6+ 规则：妖精克龙，钢不再抗恶/幽灵', () => {
    assert.equal(ERA_ACTIVE_TYPES['gen6+'].length, 18)
    assert.equal(getEffectiveMultiplier('妖精', ['龙'], 'gen6+'), 2)
    assert.equal(getEffectiveMultiplier('龙', ['妖精'], 'gen6+'), 0)
    assert.equal(getEffectiveMultiplier('恶', ['钢'], 'gen6+'), 1)
    assert.equal(getEffectiveMultiplier('幽灵', ['钢'], 'gen6+'), 1)
  })

  it('反转对战：2×→0.5×，0.5×→2×，0×→2×，双属性逐层反转相乘', () => {
    assert.equal(getEffectiveMultiplier('水', ['火'], 'inverse'), 0.5)
    assert.equal(getEffectiveMultiplier('火', ['水'], 'inverse'), 2)
    assert.equal(getEffectiveMultiplier('地面', ['飞行'], 'inverse'), 2)
    assert.equal(getEffectiveMultiplier('一般', ['幽灵'], 'inverse'), 2)
    assert.equal(getEffectiveMultiplier('一般', ['一般'], 'inverse'), 1)
    // 水+地面被电：水2→0.5，地面0→2，合成 1×
    assert.equal(getEffectiveMultiplier('电', ['水', '地面'], 'inverse'), 1)
    // 火+飞行被岩石：2*2 → 0.5*0.5 = 0.25×
    assert.equal(getEffectiveMultiplier('岩石', ['火', '飞行'], 'inverse'), 0.25)
  })
})

// ---------------------------------------------------------------------------
// 2. 特性防线修正表与真实 abilities.json 逐项核验
// ---------------------------------------------------------------------------

describe('特性防线修正（20+ 真实译名核验）', () => {
  it('全部修正表特性名 100% 精准存在于 public/data/abilities.json', () => {
    const raw = fs.readFileSync(path.resolve('public/data/abilities.json'), 'utf8')
    const abilities = JSON.parse(raw) as Array<{ nameZh: string }>
    const realNames = new Set(abilities.map((a) => a.nameZh))
    assert.ok(ABILITY_DEFENSE_MODIFIERS.length >= 20)
    for (const rule of ABILITY_DEFENSE_MODIFIERS) {
      assert.ok(realNames.has(rule.nameZh), `特性「${rule.nameZh}」未在 abilities.json 中找到！`)
    }
  })

  it('免疫与减伤特性精确改变倍率', () => {
    // 免疫类
    assert.equal(calculateDefenseMatchups(['电'], { targetAbility: '飘浮' }).multipliers['地面'], 0)
    assert.equal(calculateDefenseMatchups(['地面'], { targetAbility: '储水' }).multipliers['水'], 0)
    assert.equal(calculateDefenseMatchups(['岩石'], { targetAbility: '引水' }).multipliers['水'], 0)
    const drySkin = calculateDefenseMatchups(['草'], { targetAbility: '干燥皮肤' })
    assert.equal(drySkin.multipliers['水'], 0)
    assert.equal(drySkin.multipliers['火'], 2.5) // 2 × 1.25
    assert.equal(calculateDefenseMatchups(['钢'], { targetAbility: '引火' }).multipliers['火'], 0)
    assert.equal(calculateDefenseMatchups(['妖精'], { targetAbility: '焦香之躯' }).multipliers['火'], 0)
    assert.equal(calculateDefenseMatchups(['水'], { targetAbility: '蓄电' }).multipliers['电'], 0)
    assert.equal(calculateDefenseMatchups(['飞行'], { targetAbility: '避雷针' }).multipliers['电'], 0)
    assert.equal(calculateDefenseMatchups(['水'], { targetAbility: '电气引擎' }).multipliers['电'], 0)
    assert.equal(calculateDefenseMatchups(['水', '地面'], { targetAbility: '食草' }).multipliers['草'], 0)
    assert.equal(calculateDefenseMatchups(['钢'], { targetAbility: '食土' }).multipliers['地面'], 0)
    assert.equal(calculateDefenseMatchups(['电'], { targetAbility: '鳗鳗高升' }).multipliers['地面'], 0)

    // 减伤与特殊类
    const thickFat = calculateDefenseMatchups(['冰', '地面'], { targetAbility: '厚脂肪' })
    assert.equal(thickFat.multipliers['火'], 1) // 2 × 0.5
    assert.equal(thickFat.multipliers['冰'], 0.5) // 1 × 0.5
    assert.equal(calculateDefenseMatchups(['钢'], { targetAbility: '耐热' }).multipliers['火'], 1)
    assert.equal(calculateDefenseMatchups(['岩石'], { targetAbility: '洁净之盐' }).multipliers['幽灵'], 0.5)
    assert.equal(calculateDefenseMatchups(['虫', '水'], { targetAbility: '水泡' }).multipliers['火'], 0.5)
    assert.equal(calculateDefenseMatchups(['一般'], { targetAbility: '毛茸茸' }).multipliers['火'], 2)
    assert.equal(calculateDefenseMatchups(['地面'], { targetAbility: '过滤' }).multipliers['水'], 1.5)
    assert.equal(calculateDefenseMatchups(['岩石'], { targetAbility: '坚硬岩石' }).multipliers['格斗'], 1.5)
    assert.equal(calculateDefenseMatchups(['超能力'], { targetAbility: '棱镜装甲' }).multipliers['恶'], 1.5)

    // 神奇守护仅保留效果绝佳命中
    const wonder = calculateDefenseMatchups(['虫', '幽灵'], { targetAbility: '神奇守护' })
    assert.equal(wonder.multipliers['水'], 0)
    assert.equal(wonder.multipliers['格斗'], 0)
    assert.equal(wonder.multipliers['火'], 2)
    assert.equal(wonder.multipliers['幽灵'], 2)
    assert.equal(wonder.multipliers['恶'], 2)

    // 破格无视可忽略特性，但不无视棱镜装甲
    assert.equal(
      calculateDefenseMatchups(['电'], { targetAbility: '飘浮', ignoreTargetAbility: true }).multipliers['地面'],
      2,
    )
    assert.equal(
      calculateDefenseMatchups(['超能力'], { targetAbility: '棱镜装甲', ignoreTargetAbility: true }).multipliers['恶'],
      1.5,
    )

    // 满血减半提示存在
    const multiScale = calculateDefenseMatchups(['龙', '飞行'], { targetAbility: '多重鳞片' })
    assert.ok(multiScale.hints.some((h) => h.includes('满 HP')))
    const shadowShield = calculateDefenseMatchups(['超能力', '幽灵'], { targetAbility: '幻影防守' })
    assert.ok(shadowShield.hints.some((h) => h.includes('不可被破格')))
  })
})

// ---------------------------------------------------------------------------
// 3. 18 种抗性果、11 条属性特殊能力、百科极值预设与天气/场地修正
// ---------------------------------------------------------------------------

describe('抗性果、属性特殊能力、极值预设与天气/场地', () => {
  it('覆盖全部 18 种抗性果与全部 18 属性一一对应', () => {
    assert.equal(RESIST_BERRIES.length, 18)
    const covered = new Set(RESIST_BERRIES.map((b) => b.type))
    assert.equal(covered.size, 18)
    assert.equal(RESIST_BERRY_MAP.get('番荔果')?.type, '冰')
    assert.equal(RESIST_BERRY_MAP.get('巧可果')?.type, '火')
    assert.equal(RESIST_BERRY_MAP.get('腰木果')?.type, '地面')
    assert.equal(RESIST_BERRY_MAP.get('灯浆果')?.alwaysTrigger, true)
    assert.equal(RESIST_BERRY_MAP.get('洛玫果')?.type, '妖精')
  })

  it('包含 11 条官方属性隐性特殊能力与百科极值预设校验', () => {
    assert.equal(TYPE_SPECIAL_TRAITS.length, 11)
    for (const preset of DEFENSE_EXTREME_PRESETS) {
      const res = calculateDefenseMatchups(preset.types)
      const weakCount = res.buckets['4x'].length + res.buckets['2x'].length
      const resistCount = res.buckets['0.5x'].length + res.buckets['0.25x'].length
      if (preset.group === 'ironwall') assert.equal(weakCount, 1, `${preset.label} 应仅 1 弱点`)
      if (preset.group === 'resistance-king') {
        assert.equal(resistCount, 11, `${preset.label} 应为 11 抗`)
        assert.equal(res.buckets['0x'].length, 1, `${preset.label} 应为 1 免`)
      }
      if (preset.group === 'fragile') assert.equal(weakCount, 7, `${preset.label} 应为 7 弱点`)
    }
  })

  it('天气（晴雨沙雪）与场地（电/草/精/薄雾）修正准确', () => {
    // 雨天下草+钢弱火从 4× 变为 2×
    const rainFerro = calculateDefenseMatchups(['草', '钢'], { weather: 'rain' })
    assert.equal(rainFerro.multipliers['火'], 2)
    assert.ok(rainFerro.buckets['2x'].includes('火'))

    // 晴天下火招对草 3×，水招对火 1×
    const sunGrass = calculateDefenseMatchups(['草'], { weather: 'sun' })
    assert.equal(sunGrass.multipliers['火'], 3)
    assert.equal(calculateDefenseMatchups(['火'], { weather: 'sun' }).multipliers['水'], 1)

    // 沙暴岩石特防 / 雪天冰物防提示
    assert.ok(calculateDefenseMatchups(['岩石'], { weather: 'sand' }).hints.some((h) => h.includes('特防')))
    assert.ok(calculateDefenseMatchups(['冰'], { weather: 'snow' }).hints.some((h) => h.includes('防御')))

    // 薄雾场地对地面龙系招式减半，对飞行目标不生效
    const mistyGround = calculateDefenseMatchups(['龙'], { terrain: 'misty' })
    assert.equal(mistyGround.multipliers['龙'], 1) // 2 × 0.5
    const mistyAir = calculateDefenseMatchups(['龙', '飞行'], { terrain: 'misty' })
    assert.equal(mistyAir.multipliers['龙'], 2)

    // 青草场地提示地震减半
    assert.ok(calculateDefenseMatchups(['钢'], { terrain: 'grassy' }).terrainNotes.some((n) => n.includes('地震')))
  })
})

// ---------------------------------------------------------------------------
// 4. 太晶化攻防分离 & 过滤器 & 招式反查
// ---------------------------------------------------------------------------

describe('推荐打手引擎（太晶攻防分离 / 过滤 / 招式特例）', () => {
  it('火/飞太晶龙：防纯龙，进攻威胁同时考量火/飞/龙', () => {
    const res = recommendCounters(
      { types: ['火', '飞行'], teraType: '龙' },
      SAMPLE_ROSTER,
      { excludeLegendary: true, finalEvoOnly: true },
    )
    // 麻花犬（妖精 + 焦香之躯）：2× 本系克龙，且免疫对手火本系！
    const dachsbun = res.find((r) => r.entry.speciesName === '麻花犬')
    assert.ok(dachsbun)
    assert.equal(dachsbun.bestAttackMultiplier, 2)
    assert.equal(dachsbun.matchedAbility, '焦香之躯')
    assert.ok(dachsbun.highlights.some((h) => h.includes('免疫火')))
    // 象牙猪拥有梦特「厚脂肪」，火属性本系威胁被正确减半为 1×
    const mamo = res.find((r) => r.entry.speciesName === '象牙猪')
    assert.ok(mamo)
    assert.equal(mamo.matchedAbility, '厚脂肪')
    assert.equal(mamo.worstIncomingMultiplier, 1)
    assert.equal(mamo.worstIncomingType, '火')
    // 暴雪王（草+冰，无厚脂肪）冰打龙 2×，但被原火本系 4× 反杀威胁
    const aboma = res.find((r) => r.entry.speciesName === '暴雪王')
    assert.ok(aboma)
    assert.equal(aboma.worstIncomingMultiplier, 4)
    assert.equal(aboma.worstIncomingType, '火')
    // 麻花犬防端远优于暴雪王与象牙猪
    assert.ok(dachsbun.defenseScore > mamo.defenseScore)
    assert.ok(dachsbun.defenseScore > aboma.defenseScore)
  })

  it('同属太晶（如火/飞太晶火）计入 2.0× 适配威胁', () => {
    const res = recommendCounters(
      { types: ['火', '飞行'], teraType: '火' },
      SAMPLE_ROSTER,
      { excludeLegendary: true, finalEvoOnly: true },
    )
    const mamo = res.find((r) => r.entry.speciesName === '象牙猪')
    assert.ok(mamo)
    assert.equal(mamo.worstIncomingSource, 'tera-adapt-stab')
    assert.equal(mamo.worstIncomingType, '火')
  })

  it('默认最终进化 + 排除神兽 + 过签世代过滤生效', () => {
    const defaults = recommendCounters({ types: ['草'] }, SAMPLE_ROSTER)
    assert.equal(defaults.some((r) => r.entry.speciesName === '小火龙'), false)
    assert.equal(defaults.some((r) => r.entry.speciesName === '席多蓝恩'), false)

    const withAll = recommendCounters({ types: ['草'] }, SAMPLE_ROSTER, {
      finalEvoOnly: false,
      excludeLegendary: false,
    })
    assert.equal(withAll.some((r) => r.entry.speciesName === '小火龙'), true)
    assert.equal(withAll.some((r) => r.entry.speciesName === '席多蓝恩'), true)

    // 第 9 世代过签池应剔除模拟未过签的波克基斯
    const gen9Only = recommendCounters({ types: ['龙'] }, SAMPLE_ROSTER, { genFilter: 9 })
    assert.equal(gen9Only.some((r) => r.entry.speciesName === '波克基斯'), false)
    assert.equal(gen9Only.some((r) => r.entry.speciesName === '仙子伊布'), true)

    // 仅已收服过滤
    const caught = new Set([700])
    const caughtOnly = recommendCounters({ types: ['龙'] }, SAMPLE_ROSTER, {
      caughtOnly: true,
      caughtSet: caught,
    })
    assert.deepEqual(caughtOnly.map((r) => r.entry.id), [700])
  })

  it('招式反查识别冷冻干燥破水系，并自动过滤自爆坑招', () => {
    const movesMap = new Map<string, MoveDictLike>([
      ['冷冻干燥', { id: 573, nameZh: '冷冻干燥', type: '冰', category: '特殊', power: '70', accuracy: '100' }],
      ['大爆炸', { id: 153, nameZh: '大爆炸', type: '一般', category: '物理', power: '250', accuracy: '100' }],
      ['冰冻光束', { id: 58, nameZh: '冰冻光束', type: '冰', category: '特殊', power: '90', accuracy: '100' }],
      ['十万伏特', { id: 85, nameZh: '十万伏特', type: '电', category: '特殊', power: '90', accuracy: '100' }],
    ])
    const learnsetData: MoveLearnsetLike = {
      version: 1,
      formKeys: [''],
      byMove: {
        '573': [[131, 0, 9, 1, 'Lv.45']],
        '58': [[131, 0, 9, 2, 'TM135']],
        '153': [[131, 0, 9, 2, 'TM']],
        '85': [[131, 0, 9, 2, 'TM126']],
      },
    }
    const res = recommendCounters(
      { types: ['水', '地面'] },
      SAMPLE_ROSTER.filter((e) => e.id === 131),
      { genFilter: 9, movesMap, learnsetData },
    )
    assert.equal(res.length, 1)
    assert.equal(res[0].recommendedMoves[0].nameZh, '冷冻干燥')
    assert.equal(res[0].recommendedMoves[0].multiplier, 4) // 水2×(冷冻干燥) * 地面2×
    assert.ok(res[0].recommendedMoves.every((m) => m.nameZh !== '大爆炸'))
  })

  it('默认排除 Mega / 超极巨 / 原始回归形态（避免 Z-A Mega 混入朱紫推荐池）', () => {
    const withSpecialForms: BattleRosterEntry[] = [
      ...SAMPLE_ROSTER,
      makeRosterEntry({
        id: 670,
        formKey: 'mega',
        formName: '超级花叶蒂',
        speciesName: '花叶蒂',
        formKind: 'mega',
        isDefault: false,
        types: ['妖精'],
        abilities: { normal: ['妖精气场'], hidden: [] },
        gens: [9],
        baseStats: { hp: 74, atk: 85, def: 87, spa: 155, spd: 148, spe: 102, total: 651 },
      }),
      makeRosterEntry({
        id: 6,
        formKey: 'gmax',
        formName: '超极巨喷火龙',
        speciesName: '喷火龙',
        formKind: 'gmax',
        isDefault: false,
        types: ['火', '飞行'],
        gens: [8, 9],
      }),
    ]
    const defRes = recommendCounters({ types: ['火', '飞行'], teraType: '龙' }, withSpecialForms, {
      genFilter: 9,
    })
    assert.equal(defRes.some((r) => r.entry.formKind === 'mega'), false)
    assert.equal(defRes.some((r) => r.entry.formKind === 'gmax'), false)

    const optInRes = recommendCounters({ types: ['火', '飞行'], teraType: '龙' }, withSpecialForms, {
      genFilter: 9,
      includeSpecialBattleForms: true,
    })
    assert.equal(optInRes.some((r) => r.entry.formName === '超级花叶蒂'), true)
  })

  it('破格类打手穿透对手可忽略特性时，matchedAbility 正确回写破格特性', () => {
    const excadrill = makeRosterEntry({
      id: 530,
      speciesName: '龙头地鼠',
      types: ['地面', '钢'],
      abilities: { normal: ['拨沙', '沙之力'], hidden: ['破格'] },
      gens: [5, 6, 7, 8, 9],
      baseStats: { hp: 110, atk: 135, def: 60, spa: 50, spd: 65, spe: 88, total: 508 },
    })
    const res = recommendCounters(
      { types: ['电'], ability: '飘浮' },
      [excadrill],
      { finalEvoOnly: true },
    )
    assert.equal(res.length, 1)
    assert.equal(res[0].bestAttackMultiplier, 2)
    assert.equal(res[0].matchedAbility, '破格')
    assert.equal(res[0].matchedAbilityIsHidden, true)
    assert.ok(res[0].highlights.some((h) => h.includes('破格穿飘浮')))
  })

  it('非地区形态（如洛托姆家电形态）招式反查合并默认形态通用招式，且不串入其他形态专属招或地区形态', () => {
    const rotomWash = makeRosterEntry({
      id: 479,
      formKey: 'wash',
      formName: '清洗洛托姆',
      speciesName: '洛托姆',
      formKind: 'form',
      isDefault: false,
      types: ['电', '水'],
      abilities: { normal: ['飘浮'], hidden: [] },
      gens: [4, 9],
    })
    const rotomHeat = makeRosterEntry({
      id: 479,
      formKey: 'heat',
      formName: '加热洛托姆',
      speciesName: '洛托姆',
      formKind: 'form',
      isDefault: false,
      types: ['电', '火'],
      abilities: { normal: ['飘浮'], hidden: [] },
      gens: [4, 9],
    })
    const rotomFan = makeRosterEntry({
      id: 479,
      formKey: 'fan',
      formName: '旋转洛托姆',
      speciesName: '洛托姆',
      formKind: 'form',
      isDefault: false,
      types: ['电', '飞行'],
      abilities: { normal: ['飘浮'], hidden: [] },
      gens: [4, 9],
    })
    const rotomFrost = makeRosterEntry({
      id: 479,
      formKey: 'frost',
      formName: '结冰洛托姆',
      speciesName: '洛托姆',
      formKind: 'form',
      isDefault: false,
      types: ['电', '冰'],
      abilities: { normal: ['飘浮'], hidden: [] },
      gens: [4, 9],
    })
    const alolaNinetales = makeRosterEntry({
      id: 38,
      formKey: 'alola',
      formName: '阿罗拉九尾',
      speciesName: '九尾',
      formKind: 'regional',
      isDefault: false,
      types: ['冰', '妖精'],
      gens: [9],
    })
    const movesMap = new Map<string, MoveDictLike>([
      ['十万伏特', { id: 85, nameZh: '十万伏特', type: '电', category: '特殊', power: '90', accuracy: '100' }],
      ['水炮', { id: 56, nameZh: '水炮', type: '水', category: '特殊', power: '110', accuracy: '80' }],
      ['暴风雪', { id: 59, nameZh: '暴风雪', type: '冰', category: '特殊', power: '110', accuracy: '70' }],
      ['过热', { id: 315, nameZh: '过热', type: '火', category: '特殊', power: '130', accuracy: '90' }],
      ['喷射火焰', { id: 53, nameZh: '喷射火焰', type: '火', category: '特殊', power: '90', accuracy: '100' }],
      ['冰冻光束', { id: 58, nameZh: '冰冻光束', type: '冰', category: '特殊', power: '90', accuracy: '100' }],
    ])
    const learnsetData: MoveLearnsetLike = {
      version: 1,
      formKeys: ['', 'alola', 'wash', 'heat', 'fan', 'frost'],
      byMove: {
        // 默认形态含通用招十万伏特 + 脏数据暴风雪/水炮/过热
        '85': [[479, 0, 4, 2, 'TM24'], [479, 0, 9, 2, 'TM126']],
        '56': [[479, 0, 4, 8, '-'], [479, 2, 4, 1, '特殊'], [479, 2, 9, 1, '特殊']],
        '59': [[479, 0, 4, 8, '-'], [479, 5, 4, 1, '特殊']],
        '315': [[479, 0, 4, 8, '-'], [479, 3, 4, 1, '特殊']],
        '53': [[38, 0, 9, 1, 'Lv.20']],
        '58': [[38, 1, 9, 2, 'TM135']],
      },
    }
    // 清洗洛托姆仍继承默认形态十万伏特，且不串入暴风雪
    const rotomRes = recommendCounters({ types: ['飞行'] }, [rotomWash], {
      genFilter: 9,
      movesMap,
      learnsetData,
    })
    assert.ok(rotomRes[0].recommendedMoves.some((m) => m.nameZh === '十万伏特'))
    assert.equal(rotomRes[0].recommendedMoves.some((m) => m.nameZh === '暴风雪'), false)

    // 加热洛托姆与旋转洛托姆打龙/地面绝不推荐暴风雪；结冰洛托姆正常保留暴风雪
    const garchompRes = recommendCounters(
      { types: ['龙', '地面'] },
      [rotomHeat, rotomFan, rotomFrost],
      { genFilter: 4, movesMap, learnsetData },
    )
    const heatItem = garchompRes.find((r) => r.entry.formKey === 'heat')!
    const fanItem = garchompRes.find((r) => r.entry.formKey === 'fan')!
    const frostItem = garchompRes.find((r) => r.entry.formKey === 'frost')!
    assert.equal(heatItem.recommendedMoves.some((m) => m.nameZh === '暴风雪'), false)
    assert.equal(fanItem.recommendedMoves.some((m) => m.nameZh === '暴风雪'), false)
    assert.ok(frostItem.recommendedMoves.some((m) => m.nameZh === '暴风雪'))

    const ninetalesRes = recommendCounters({ types: ['草'] }, [alolaNinetales], {
      genFilter: 9,
      movesMap,
      learnsetData,
    })
    assert.equal(ninetalesRes[0].recommendedMoves.some((m) => m.nameZh === '喷射火焰'), false)
    assert.ok(ninetalesRes[0].recommendedMoves.some((m) => m.nameZh === '冰冻光束'))
  })

  it('effectiveOnly + limit: Infinity 下切换仅最终进化/排除神兽会真实改变总数（不再截死 48）', () => {
    const raw = fs.readFileSync(path.resolve('public/data/battle-roster.json'), 'utf8')
    const roster = (JSON.parse(raw) as { entries: BattleRosterEntry[] }).entries

    const base = recommendCounters(
      { types: ['格斗', '毒'] },
      roster,
      { finalEvoOnly: true, excludeLegendary: true, effectiveOnly: true, limit: Number.POSITIVE_INFINITY },
    )
    const withPreEvo = recommendCounters(
      { types: ['格斗', '毒'] },
      roster,
      { finalEvoOnly: false, excludeLegendary: true, effectiveOnly: true, limit: Number.POSITIVE_INFINITY },
    )
    const withLegend = recommendCounters(
      { types: ['格斗', '毒'] },
      roster,
      { finalEvoOnly: true, excludeLegendary: false, effectiveOnly: true, limit: Number.POSITIVE_INFINITY },
    )
    const withAll = recommendCounters(
      { types: ['格斗', '毒'] },
      roster,
      { finalEvoOnly: false, excludeLegendary: false, effectiveOnly: true, limit: Number.POSITIVE_INFINITY },
    )

    assert.ok(base.length > 48, `默认有效克制打手应超过 48 只，实际 ${base.length}`)
    assert.ok(withPreEvo.length > base.length, '关闭仅最终进化后总数应明显增加')
    assert.ok(withPreEvo.some((r) => !r.entry.isFinalEvo), '关闭仅最终进化后应包含未进化形态')
    assert.ok(withLegend.length > base.length, '关闭排除神兽后总数应明显增加')
    assert.ok(withAll.length > withPreEvo.length && withAll.length > withLegend.length)
    assert.ok(base.every((r) => r.bestAttackMultiplier >= 2))
  })

  it('无直接弱点（或极窄池无 2× 克制者）时 effectiveOnly 自动回退至稳健等倍推荐', () => {
    const res = recommendCounters(
      { types: ['电'], ability: '飘浮' },
      SAMPLE_ROSTER.filter((e) => e.id === 149 || e.id === 131), // 快龙、拉普拉斯均无 2× 本系克制
      { effectiveOnly: true, limit: Number.POSITIVE_INFINITY },
    )
    assert.equal(res.length, 2)
    assert.ok(res.every((r) => r.bestAttackMultiplier < 2))
  })

  it('enrichCounterRecommendations 按需补齐实招与破格回写且不污染原对象', () => {
    const excadrill = makeRosterEntry({
      id: 530,
      speciesName: '龙头地鼠',
      types: ['地面', '钢'],
      abilities: { normal: ['拨沙', '沙之力'], hidden: ['破格'] },
      gens: [5, 6, 7, 8, 9],
      baseStats: { hp: 110, atk: 135, def: 60, spa: 50, spd: 65, spe: 88, total: 508 },
    })
    const base = recommendCounters(
      { types: ['电'], ability: '飘浮' },
      [excadrill],
      { finalEvoOnly: true, effectiveOnly: false, limit: Number.POSITIVE_INFINITY },
    )
    const beforeMovesLen = base[0].recommendedMoves.length
    const movesMap = new Map<string, MoveDictLike>([
      ['地震', { id: 89, nameZh: '地震', type: '地面', category: '物理', power: '100', accuracy: '100' }],
    ])
    const learnsetData: MoveLearnsetLike = {
      version: 1,
      formKeys: [''],
      byMove: {
        '89': [[530, 0, 9, 2, 'TM149']],
      },
    }
    const enriched = enrichCounterRecommendations(base, { types: ['电'], ability: '飘浮' }, {
      genFilter: 9,
      movesMap,
      learnsetData,
    })
    assert.equal(beforeMovesLen, 0)
    assert.equal(base[0].recommendedMoves.length, 0, '不应原地修改原始推荐数组中的对象')
    assert.equal(enriched[0].recommendedMoves[0]?.nameZh, '地震')
    assert.equal(enriched[0].matchedAbility, '破格')
    assert.equal(enriched[0].matchedAbilityIsHidden, true)
  })

  it('sortCounterRecommendations 支持 4 档战术排序且不原地修改原数组', () => {
    const base = recommendCounters(
      { types: ['格斗', '毒'] },
      [
        makeRosterEntry({
          id: 1,
          speciesName: '铁壁怪',
          types: ['钢', '超能力'],
          baseStats: { hp: 130, atk: 60, def: 140, spa: 60, spd: 140, spe: 30, total: 560 },
        }),
        makeRosterEntry({
          id: 2,
          speciesName: '重炮手',
          types: ['超能力'],
          baseStats: { hp: 60, atk: 160, def: 50, spa: 160, spd: 50, spe: 60, total: 540 },
        }),
        makeRosterEntry({
          id: 3,
          speciesName: '极速手',
          types: ['地面'],
          baseStats: { hp: 70, atk: 90, def: 70, spa: 90, spd: 70, spe: 150, total: 540 },
        }),
      ],
      { finalEvoOnly: true, excludeLegendary: true, effectiveOnly: true, limit: Number.POSITIVE_INFINITY },
    )
    const snapshot = base.map((r) => r.entry.speciesName)

    const byDefense = sortCounterRecommendations(base, 'defense')
    assert.equal(byDefense[0].entry.speciesName, '铁壁怪')

    const byOffense = sortCounterRecommendations(base, 'offense')
    assert.equal(byOffense[0].entry.speciesName, '重炮手')

    const bySpeed = sortCounterRecommendations(base, 'speed')
    assert.equal(bySpeed[0].entry.speciesName, '极速手')

    const byBalanced = sortCounterRecommendations(base, 'balanced')
    assert.equal(byBalanced.length, 3)

    assert.deepEqual(
      base.map((r) => r.entry.speciesName),
      snapshot,
      'sortCounterRecommendations 不应原地修改原数组',
    )
  })
})

// ---------------------------------------------------------------------------
// 5. 打击面体检引擎（龙+火盲点 / 冷冻干燥 / 千箭齐发 / 飞身重压 / 补盲建议）
// ---------------------------------------------------------------------------

describe('打击面体检引擎', () => {
  it('龙 + 火盲点准确命中玛力露丽（水+妖精）与小碎钻（岩石+妖精）', () => {
    const cov = analyzeOffensiveCoverage(['龙', '火'], SAMPLE_ROSTER)
    const blindNames = cov.blindSpots.map((b) => b.nameZh)
    assert.ok(blindNames.includes('玛力露丽'), '水+妖精应抵抗龙(0×)和火(0.5×)')
    assert.ok(blindNames.includes('小碎钻'), '岩石+妖精应抵抗龙(0×)和火(0.5×)')
    assert.equal(blindNames.includes('席多蓝恩'), false, '纯属性层面火打火+钢为 1×')
    assert.ok(cov.suggestedAdditions.length > 0)
    assert.ok(cov.summaryText.includes('盲点'))
  })

  it('特例招式：冷冻干燥破水系、千箭齐发击落飞行、飞身重压双属性判定', () => {
    assert.equal(
      calculateMoveMultiplier('冰', ['水', '地面'], 'gen6+', { specialMoves: { freezeDry: true } }),
      4,
    )
    assert.equal(
      calculateMoveMultiplier('地面', ['电', '飞行'], 'gen6+', { specialMoves: { thousandArrows: true } }),
      2,
    )
    assert.equal(
      calculateMoveMultiplier('格斗', ['草', '格斗'], 'gen6+', { specialMoves: { flyingPress: true } }),
      4, // 对草：格斗(1)*飞行(2)=2×；对格斗：格斗(1)*飞行(2)=2×；合算 4×
    )

    const waterOnly = [makeRosterEntry({ id: 130, speciesName: '暴鲤龙', types: ['水', '飞行'] })]
    const covNoFlag = analyzeOffensiveCoverage(['冰'], waterOnly)
    assert.equal(covNoFlag.superEffectiveCount, 0)
    const covFreezeDry = analyzeOffensiveCoverage(['冰'], waterOnly, {
      specialMoves: { freezeDry: true },
    })
    assert.equal(covFreezeDry.superEffectiveCount, 1)
  })
})

// ---------------------------------------------------------------------------
// 6. Boss 整队分析（白金竹兰 vs BDSP 竹兰差异断言）
// ---------------------------------------------------------------------------

describe('Boss 整队分析与一穿多 MVP 推荐', () => {
  it('准确区分白金竹兰（Gen2-5 一般/飞行波克基斯）与 BDSP 竹兰（Gen6+ 妖精/飞行 + 番荔果烈咬陆鲨）', () => {
    const platinumCynthia: BossBattle = {
      id: 'cynthia-pt',
      title: '宝可梦联盟（白金）',
      games: ['白金'],
      gen: 4,
      typeChartEra: 'gen2-5',
      role: 'champion',
      battleFormat: 'single',
      isSignature: true,
      isRematch: false,
      difficulty: 'normal',
      branch: null,
      badge: null,
      gimmick: null,
      gimmickNotes: [],
      teraBadgeSlug: null,
      isSequentialBoss: false,
      team: [
        {
          dexId: 442,
          formKey: 'default',
          mediaId: 442,
          nameZh: '花岩怪',
          level: 58,
          types: ['幽灵', '恶'],
          ability: '压迫感',
          item: null,
          teraType: null,
          isMega: false,
          isGmax: false,
          moves: ['恶之波动', '暗影球', '精神强念', '银色旋风'],
          extraMoves: [],
        },
        {
          dexId: 468,
          formKey: 'default',
          mediaId: 468,
          nameZh: '波克基斯',
          level: 60,
          types: ['一般', '飞行'],
          ability: '活力',
          item: null,
          teraType: null,
          isMega: false,
          isGmax: false,
          moves: ['空气之刃', '波导弹', '水之波动', '电击波'],
          extraMoves: [],
        },
        {
          dexId: 445,
          formKey: 'default',
          mediaId: 445,
          nameZh: '烈咬陆鲨',
          level: 62,
          types: ['龙', '地面'],
          ability: '沙隐',
          item: null,
          teraType: null,
          isMega: false,
          isGmax: false,
          moves: ['龙之俯冲', '地震', '喷射火焰', '终极冲击'],
          extraMoves: [],
        },
      ],
    }

    const bdspCynthia: BossBattle = {
      ...platinumCynthia,
      id: 'cynthia-bdsp-rematch2',
      title: '宝可梦联盟（BDSP 二周目）',
      games: ['晶灿钻石', '明亮珍珠'],
      gen: 8,
      typeChartEra: 'gen6+',
      isRematch: true,
      team: [
        {
          ...platinumCynthia.team[0],
          level: 84,
        },
        {
          ...platinumCynthia.team[1],
          level: 86,
          types: ['妖精', '飞行'],
          ability: '天恩',
          item: '剩饭',
        },
        {
          ...platinumCynthia.team[2],
          level: 88,
          ability: '粗糙皮肤',
          item: '番荔果',
          moves: ['龙爪', '地震', '毒击', '剑舞'],
        },
      ],
    }

    const ptAnalysis = analyzeBossTeam(platinumCynthia, SAMPLE_ROSTER)
    const bdspAnalysis = analyzeBossTeam(bdspCynthia, SAMPLE_ROSTER)

    // 白金：Gen2-5 规则无妖精
    assert.equal(ptAnalysis.typeHeat.some((h) => h.type === '妖精'), false)
    const ptSteel = ptAnalysis.typeHeat.find((h) => h.type === '钢')!
    const ptTogekissVsSteel = ptSteel.perMember.find((m) => m.nameZh === '波克基斯')!
    assert.equal(ptTogekissVsSteel.multiplier, 1) // 钢打一般/飞行 = 1×

    // BDSP：Gen6+ 有妖精且克花岩怪，钢克妖精/飞行波克基斯 2×，烈咬陆鲨冰 4× 且带番荔果预警
    assert.equal(bdspAnalysis.typeHeat.some((h) => h.type === '妖精'), true)
    const bdspSteel = bdspAnalysis.typeHeat.find((h) => h.type === '钢')!
    const bdspTogekissVsSteel = bdspSteel.perMember.find((m) => m.nameZh === '波克基斯')!
    assert.equal(bdspTogekissVsSteel.multiplier, 2)

    const bdspIce = bdspAnalysis.typeHeat.find((h) => h.type === '冰')!
    const garchompIce = bdspIce.perMember.find((m) => m.nameZh === '烈咬陆鲨')!
    assert.equal(garchompIce.multiplier, 4)
    assert.equal(garchompIce.weakenedByBerry, '番荔果')
    assert.ok(bdspIce.berryBlockedNames.includes('烈咬陆鲨'))
    assert.ok(bdspAnalysis.warnings.some((w) => w.includes('番荔果')))
    assert.ok(ptAnalysis.warnings.some((w) => w.includes('第 2～5 世代')))

    // 一穿多 MVP 打手应非空、过滤神兽且默认排除 Mega/超极巨
    const bdspWithMega = analyzeBossTeam(bdspCynthia, [
      ...SAMPLE_ROSTER,
      makeRosterEntry({
        id: 36,
        formKey: 'mega',
        formName: '超级皮可西',
        speciesName: '皮可西',
        formKind: 'mega',
        isDefault: false,
        types: ['妖精', '飞行'],
        gens: [8, 9],
      }),
    ])
    assert.ok(bdspAnalysis.mvpCounters.length > 0)
    assert.equal(bdspAnalysis.mvpCounters.some((m) => m.entry.speciesName === '席多蓝恩'), false)
    assert.equal(bdspWithMega.mvpCounters.some((m) => m.entry.formKind === 'mega'), false)
    // 白金 Gen4 时代下 MVP 不含妖精属性（仙子伊布等）
    assert.equal(
      ptAnalysis.mvpCounters.some((m) => m.entry.types.includes('妖精')),
      false,
    )
    // 确认 MVP 打手在 BDSP 队伍中能算出真实冰/钢/妖精覆盖
    const mamoMvp = bdspAnalysis.mvpCounters.find((m) => m.entry.speciesName === '象牙猪')
    assert.ok(mamoMvp)
    assert.equal(mamoMvp.quadCount, 1)
  })
})
