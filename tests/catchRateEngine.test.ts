import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  MOON_STONE_SPECIES_IDS,
  POKEBALL_CATALOG,
  ULTRA_BEAST_SPECIES_IDS,
  calculateBallCatchResult,
  calculateRequiredBalls,
  extractCatchTargetFromDetail,
  getPokedexCritMultiplier,
  parseCatchRateValue,
  parseWeightKgValue,
  simulateAllPokeballs,
  type CatchGenGroup,
  type CatchSimulationInput,
  type CatchTargetInfo,
} from '../src/lib/catchRateEngine.ts'
import type { PokemonDetail } from '../src/types/pokemon.ts'

const POKEMON_DATA_DIR = path.resolve(process.cwd(), 'public/data/pokemon')

function loadRealDetail(id: number): PokemonDetail {
  const padded = String(id).padStart(4, '0')
  const raw = fs.readFileSync(path.join(POKEMON_DATA_DIR, `${padded}.json`), 'utf8')
  return JSON.parse(raw) as PokemonDetail
}

function makeInput(
  overrides: Omit<Partial<CatchSimulationInput>, 'target'> & {
    target?: Partial<CatchTargetInfo>
  } = {},
): CatchSimulationInput {
  const defaultTarget: CatchTargetInfo = {
    id: 150,
    nameZh: '超梦',
    catchRate: 3,
    weightKg: 122,
    types: ['超能力'],
    baseSpeed: 130,
    baseHp: 106,
    isUltraBeast: false,
    isMoonStoneFamily: false,
    genderless: true,
  }
  const { target: targetOverride, ...rest } = overrides
  return {
    genGroup: 'gen8-9',
    hpPercent: 100,
    isOneHp: false,
    status: 'none',
    turn: 1,
    targetLevel: 70,
    playerLevel: 70,
    isNightOrCave: false,
    isWaterEncounter: false,
    isFishing: false,
    isAlreadyCaught: false,
    isOppositeGender: false,
    pokedexCaughtCount: 0,
    hasCatchingCharm: false,
    ...rest,
    target: {
      ...defaultTarget,
      ...targetOverride,
    },
  }
}

describe('全世代捕获率引擎核心公式与概率边界', () => {
  it('覆盖全部 5 个世代组，输出合法概率且 Gen 3-4 / Gen 5-9 基准数值与官方拆包一致', () => {
    const gens: CatchGenGroup[] = ['gen1-2', 'gen3-4', 'gen5', 'gen6-7', 'gen8-9']
    for (const genGroup of gens) {
      const res = calculateBallCatchResult('poke', makeInput({ genGroup }))
      assert.ok(res.totalChance > 0 && res.totalChance <= 1, `${genGroup} 概率越界`)
      assert.ok(Number.isFinite(res.expectedBalls) && res.expectedBalls >= 1)
    }

    // 超梦满血无状态精灵球：Gen 3-4 约 0.42%，Gen 8-9 提升至约 1.57%
    const g34 = calculateBallCatchResult('poke', makeInput({ genGroup: 'gen3-4' }))
    const g89 = calculateBallCatchResult('poke', makeInput({ genGroup: 'gen8-9' }))
    assert.ok(g34.totalChance > 0.0035 && g34.totalChance < 0.005, `Gen 3-4 预期约 0.42%，实得 ${g34.totalChance}`)
    assert.ok(g89.totalChance > 0.014 && g89.totalChance < 0.017, `Gen 8-9 预期约 1.57%，实得 ${g89.totalChance}`)
    assert.equal(g34.criticalTriggerChance, 0)
    assert.equal(g34.criticalCaptureChance, 0)
  })

  it('大师球在任何世代、血量、状态及究极异兽下恒为 100% 必中', () => {
    const scenarios: CatchSimulationInput[] = [
      makeInput({ genGroup: 'gen1-2' }),
      makeInput({ genGroup: 'gen3-4' }),
      makeInput({ genGroup: 'gen8-9', hpPercent: 100, status: 'none' }),
      makeInput({
        genGroup: 'gen8-9',
        target: { id: 797, nameZh: '铁火辉夜', catchRate: 45, weightKg: 999.9, isUltraBeast: true },
      }),
    ]
    for (const input of scenarios) {
      const master = calculateBallCatchResult('master', input)
      assert.equal(master.totalChance, 1)
      assert.equal(master.normalChance, 1)
      assert.equal(master.isGuaranteed, true)
      assert.equal(master.ballsFor50, 1)
      assert.equal(master.ballsFor90, 1)
      assert.equal(master.ballsFor95, 1)
      assert.equal(master.expectedBalls, 1)
    }
  })

  it('1 HP 刀背打 + 睡眠 严格高于 满血无状态，且血量/异常呈严格单调性', () => {
    const fullNone = calculateBallCatchResult('ultra', makeInput({ hpPercent: 100, status: 'none' }))
    const halfNone = calculateBallCatchResult('ultra', makeInput({ hpPercent: 50, status: 'none' }))
    const quarterNone = calculateBallCatchResult('ultra', makeInput({ hpPercent: 25, status: 'none' }))
    const oneHpNone = calculateBallCatchResult('ultra', makeInput({ isOneHp: true, hpPercent: 1, status: 'none' }))
    const oneHpPara = calculateBallCatchResult('ultra', makeInput({ isOneHp: true, hpPercent: 1, status: 'paralysis' }))
    const oneHpSleep = calculateBallCatchResult('ultra', makeInput({ isOneHp: true, hpPercent: 1, status: 'sleep' }))

    assert.ok(halfNone.totalChance > fullNone.totalChance)
    assert.ok(quarterNone.totalChance > halfNone.totalChance)
    assert.ok(oneHpNone.totalChance > quarterNone.totalChance)
    assert.ok(oneHpPara.totalChance > oneHpNone.totalChance)
    assert.ok(oneHpSleep.totalChance > oneHpPara.totalChance)
    assert.ok(oneHpSleep.totalChance > fullNone.totalChance * 3)
  })

  it('暴击捕获随图鉴档位与捕获护符提升，且严格拉高综合概率', () => {
    assert.equal(getPokedexCritMultiplier(650, 'gen3-4'), 0)
    assert.equal(getPokedexCritMultiplier(10, 'gen8-9'), 0)
    assert.equal(getPokedexCritMultiplier(100, 'gen8-9'), 0.5)
    assert.equal(getPokedexCritMultiplier(200, 'gen8-9'), 1.0)
    assert.equal(getPokedexCritMultiplier(400, 'gen8-9'), 1.5)
    assert.equal(getPokedexCritMultiplier(500, 'gen8-9'), 2.0)
    assert.equal(getPokedexCritMultiplier(650, 'gen8-9'), 2.5)
    assert.equal(getPokedexCritMultiplier(650, 'gen8-9', true), 5.0)

    const lowDex = calculateBallCatchResult(
      'ultra',
      makeInput({ isOneHp: true, status: 'sleep', pokedexCaughtCount: 10 }),
    )
    const highDex = calculateBallCatchResult(
      'ultra',
      makeInput({ isOneHp: true, status: 'sleep', pokedexCaughtCount: 650 }),
    )
    const withCharm = calculateBallCatchResult(
      'ultra',
      makeInput({ isOneHp: true, status: 'sleep', pokedexCaughtCount: 650, hasCatchingCharm: true }),
    )

    assert.equal(lowDex.criticalTriggerChance, 0)
    assert.equal(lowDex.totalChance, lowDex.normalChance)
    assert.ok(highDex.criticalTriggerChance > 0)
    assert.ok(highDex.criticalCaptureChance > 0)
    assert.ok(highDex.totalChance > lowDex.totalChance)
    assert.ok(withCharm.totalChance > highDex.totalChance)
  })

  it('50% / 90% / 95% 耗球数公式与平均期望耗球数准确无误', () => {
    const res = calculateBallCatchResult(
      'ultra',
      makeInput({ isOneHp: true, status: 'sleep', pokedexCaughtCount: 400 }),
    )
    const p = res.totalChance
    assert.equal(res.ballsFor50, Math.ceil(Math.log(0.5) / Math.log(1 - p)))
    assert.equal(res.ballsFor90, Math.ceil(Math.log(0.1) / Math.log(1 - p)))
    assert.equal(res.ballsFor95, Math.ceil(Math.log(0.05) / Math.log(1 - p)))
    assert.ok(res.ballsFor50 <= res.ballsFor90 && res.ballsFor90 <= res.ballsFor95)
    assert.ok(Math.abs(res.expectedBalls - 1 / p) < 1e-9)
    assert.equal(calculateRequiredBalls(1, 0.95), 1)
  })
})

describe('23 种主流精灵球条件倍率与世代差异验证', () => {
  it('球种清单覆盖 23 种主流精灵球', () => {
    assert.equal(POKEBALL_CATALOG.length, 23)
  })

  it('先机球：第 1 回合（Gen 8-9 为 5×，Gen 3-4 为 4×）远高于第 2 回合（1×）', () => {
    const t1G89 = calculateBallCatchResult('quick', makeInput({ genGroup: 'gen8-9', turn: 1 }))
    const t2G89 = calculateBallCatchResult('quick', makeInput({ genGroup: 'gen8-9', turn: 2 }))
    const t1G34 = calculateBallCatchResult('quick', makeInput({ genGroup: 'gen3-4', turn: 1 }))

    assert.equal(t1G89.effectiveMultiplier, 5)
    assert.equal(t1G89.isTriggered, true)
    assert.equal(t2G89.effectiveMultiplier, 1)
    assert.equal(t2G89.isTriggered, false)
    assert.ok(t1G89.totalChance > t2G89.totalChance)
    assert.equal(t1G34.effectiveMultiplier, 4)
  })

  it('黑暗球：夜晚/洞窟触发倍率（Gen 8-9 为 3×，Gen 5 为 3.5×）高于普通白天', () => {
    const nightG89 = calculateBallCatchResult('dusk', makeInput({ genGroup: 'gen8-9', isNightOrCave: true }))
    const dayG89 = calculateBallCatchResult('dusk', makeInput({ genGroup: 'gen8-9', isNightOrCave: false }))
    const nightG5 = calculateBallCatchResult('dusk', makeInput({ genGroup: 'gen5', isNightOrCave: true }))

    assert.equal(nightG89.effectiveMultiplier, 3)
    assert.equal(nightG89.isTriggered, true)
    assert.equal(dayG89.effectiveMultiplier, 1)
    assert.equal(dayG89.isTriggered, false)
    assert.ok(nightG89.totalChance > dayG89.totalChance)
    assert.equal(nightG5.effectiveMultiplier, 3.5)
  })

  it('计时球：回合递增并在 Gen 5+ 第 11 回合封顶 4×，Gen 3-4 第 31 回合封顶 4×', () => {
    const t1 = calculateBallCatchResult('timer', makeInput({ genGroup: 'gen8-9', turn: 1 }))
    const t5 = calculateBallCatchResult('timer', makeInput({ genGroup: 'gen8-9', turn: 5 }))
    const t11 = calculateBallCatchResult('timer', makeInput({ genGroup: 'gen8-9', turn: 11 }))
    const t30 = calculateBallCatchResult('timer', makeInput({ genGroup: 'gen8-9', turn: 30 }))

    assert.equal(t1.effectiveMultiplier, 1)
    assert.ok(t5.effectiveMultiplier > 2 && t5.effectiveMultiplier < 3)
    assert.equal(t11.effectiveMultiplier, 4)
    assert.equal(t30.effectiveMultiplier, 4)
    assert.equal(t11.totalChance, t30.totalChance)

    const g34t11 = calculateBallCatchResult('timer', makeInput({ genGroup: 'gen3-4', turn: 11 }))
    const g34t31 = calculateBallCatchResult('timer', makeInput({ genGroup: 'gen3-4', turn: 31 }))
    assert.equal(g34t11.effectiveMultiplier, 2)
    assert.equal(g34t31.effectiveMultiplier, 4)
  })

  it('沉重球：超重宝可梦（盖欧卡 352kg）远高于轻体重宝可梦（鬼斯 0.1kg），且不会低于下限 1', () => {
    const heavyKyogre = calculateBallCatchResult(
      'heavy',
      makeInput({
        target: { id: 382, nameZh: '盖欧卡', catchRate: 3, weightKg: 352, types: ['水'], baseSpeed: 90 },
      }),
    )
    const pokeKyogre = calculateBallCatchResult(
      'poke',
      makeInput({
        target: { id: 382, nameZh: '盖欧卡', catchRate: 3, weightKg: 352, types: ['水'], baseSpeed: 90 },
      }),
    )
    const lightGastly = calculateBallCatchResult(
      'heavy',
      makeInput({
        target: { id: 92, nameZh: '鬼斯', catchRate: 190, weightKg: 0.1, types: ['幽灵', '毒'], baseSpeed: 80 },
      }),
    )
    const pokeGastly = calculateBallCatchResult(
      'poke',
      makeInput({
        target: { id: 92, nameZh: '鬼斯', catchRate: 190, weightKg: 0.1, types: ['幽灵', '毒'], baseSpeed: 80 },
      }),
    )
    const lightLegendary = calculateBallCatchResult(
      'heavy',
      makeInput({
        target: { id: 151, nameZh: '梦幻', catchRate: 3, weightKg: 4, types: ['超能力'], baseSpeed: 100 },
      }),
    )

    assert.equal(heavyKyogre.catchRateDelta, 30)
    assert.equal(heavyKyogre.effectiveCatchRate, 33)
    assert.ok(heavyKyogre.totalChance > pokeKyogre.totalChance * 4)

    assert.equal(lightGastly.catchRateDelta, -20)
    assert.equal(lightGastly.effectiveCatchRate, 170)
    assert.ok(lightGastly.totalChance < pokeGastly.totalChance)

    // 极轻低捕获率目标修正后下限保底为 1，不会归零或变负
    assert.equal(lightLegendary.effectiveCatchRate, 1)
    assert.ok(lightLegendary.totalChance > 0)
  })

  it('究极球：对究极异兽 5× 且压制普通球至 0.1×；对普通宝可梦仅 0.1×', () => {
    const ubTarget: Partial<CatchTargetInfo> = {
      id: 797,
      nameZh: '铁火辉夜',
      catchRate: 45,
      weightKg: 999.9,
      types: ['钢', '飞行'],
      baseSpeed: 61,
      isUltraBeast: true,
    }
    const beastOnUb = calculateBallCatchResult('beast', makeInput({ target: ubTarget }))
    const ultraOnUb = calculateBallCatchResult('ultra', makeInput({ target: ubTarget }))
    const beastOnNormal = calculateBallCatchResult('beast', makeInput({ target: { isUltraBeast: false } }))
    const pokeOnNormal = calculateBallCatchResult('poke', makeInput({ target: { isUltraBeast: false } }))

    assert.equal(beastOnUb.effectiveMultiplier, 5)
    assert.equal(beastOnUb.isTriggered, true)
    assert.equal(ultraOnUb.effectiveMultiplier, 0.1)
    assert.equal(ultraOnUb.isUltraBeastPenalized, true)
    assert.ok(beastOnUb.totalChance > ultraOnUb.totalChance * 10)

    assert.equal(beastOnNormal.effectiveMultiplier, 0.1)
    assert.ok(beastOnNormal.totalChance < pokeOnNormal.totalChance)
  })

  it('其余战术/柑果球：重复球、捕网球、潜水球、巢穴球、梦境球、速度球、等级球、诱饵球、月亮球、甜蜜球均准确触发', () => {
    // 重复球
    assert.equal(calculateBallCatchResult('repeat', makeInput({ isAlreadyCaught: true })).effectiveMultiplier, 3.5)
    assert.equal(calculateBallCatchResult('repeat', makeInput({ genGroup: 'gen5', isAlreadyCaught: true })).effectiveMultiplier, 3)

    // 捕网球
    assert.equal(calculateBallCatchResult('net', makeInput({ target: { types: ['水'] } })).effectiveMultiplier, 3.5)
    assert.equal(calculateBallCatchResult('net', makeInput({ target: { types: ['虫', '飞行'] } })).effectiveMultiplier, 3.5)
    assert.equal(calculateBallCatchResult('net', makeInput({ target: { types: ['超能力'] } })).effectiveMultiplier, 1)

    // 潜水球与诱饵球
    assert.equal(calculateBallCatchResult('dive', makeInput({ isWaterEncounter: true })).effectiveMultiplier, 3.5)
    assert.equal(calculateBallCatchResult('dive', makeInput({ isFishing: true })).effectiveMultiplier, 3.5)
    assert.equal(calculateBallCatchResult('lure', makeInput({ genGroup: 'gen8-9', isFishing: true })).effectiveMultiplier, 4)
    assert.equal(calculateBallCatchResult('lure', makeInput({ genGroup: 'gen6-7', isFishing: true })).effectiveMultiplier, 5)

    // 巢穴球
    assert.equal(calculateBallCatchResult('nest', makeInput({ targetLevel: 1 })).effectiveMultiplier, 4)
    assert.equal(calculateBallCatchResult('nest', makeInput({ targetLevel: 20 })).effectiveMultiplier, 2.1)
    assert.equal(calculateBallCatchResult('nest', makeInput({ targetLevel: 50 })).effectiveMultiplier, 1)

    // 梦境球：仅 Gen 8-9 睡眠生效，冰冻不生效
    assert.equal(calculateBallCatchResult('dream', makeInput({ genGroup: 'gen8-9', status: 'sleep' })).effectiveMultiplier, 4)
    assert.equal(calculateBallCatchResult('dream', makeInput({ genGroup: 'gen8-9', status: 'freeze' })).effectiveMultiplier, 1)
    assert.equal(calculateBallCatchResult('dream', makeInput({ genGroup: 'gen5', status: 'sleep' })).effectiveMultiplier, 1)

    // 速度球
    assert.equal(calculateBallCatchResult('fast', makeInput({ target: { baseSpeed: 100 } })).effectiveMultiplier, 4)
    assert.equal(calculateBallCatchResult('fast', makeInput({ target: { baseSpeed: 99 } })).effectiveMultiplier, 1)

    // 等级球
    assert.equal(calculateBallCatchResult('level', makeInput({ targetLevel: 20, playerLevel: 80 })).effectiveMultiplier, 8)
    assert.equal(calculateBallCatchResult('level', makeInput({ targetLevel: 20, playerLevel: 40 })).effectiveMultiplier, 4)
    assert.equal(calculateBallCatchResult('level', makeInput({ targetLevel: 20, playerLevel: 25 })).effectiveMultiplier, 2)
    assert.equal(calculateBallCatchResult('level', makeInput({ targetLevel: 20, playerLevel: 20 })).effectiveMultiplier, 1)

    // 月亮球
    assert.equal(calculateBallCatchResult('moon', makeInput({ target: { isMoonStoneFamily: true } })).effectiveMultiplier, 4)
    assert.equal(calculateBallCatchResult('moon', makeInput({ target: { isMoonStoneFamily: false } })).effectiveMultiplier, 1)

    // 甜蜜球：同种异性 8×，无性别强制 1×
    assert.equal(
      calculateBallCatchResult('love', makeInput({ isOppositeGender: true, target: { genderless: false } })).effectiveMultiplier,
      8,
    )
    assert.equal(
      calculateBallCatchResult('love', makeInput({ isOppositeGender: true, target: { genderless: true } })).effectiveMultiplier,
      1,
    )
  })
})

describe('全量 1,025 只离线真实 JSON 档案解析与模拟回归检查', () => {
  it('字符串解析工具能正确处理真实格式与缺失回退', () => {
    assert.equal(parseCatchRateValue('3 （0.4%）'), 3)
    assert.equal(parseCatchRateValue('未知', 45), 45)
    assert.equal(parseWeightKgValue('999.9kg'), 999.9)
    assert.equal(parseWeightKgValue('???.?kg', 460), 460)
  })

  it('全图鉴 1,025 只宝可梦及其所有形态解析零异常，究极异兽与月之石链 100% 精准命中', () => {
    let ubCount = 0
    let moonCount = 0

    for (let id = 1; id <= 1025; id++) {
      const detail = loadRealDetail(id)
      const forms = detail.forms && detail.forms.length > 0 ? detail.forms : [null]

      for (const form of forms) {
        const info = extractCatchTargetFromDetail(detail, form)
        assert.ok(info.catchRate >= 1 && info.catchRate <= 255, `#${id} catchRate 异常: ${info.catchRate}`)
        assert.ok(info.weightKg > 0 && Number.isFinite(info.weightKg), `#${id} weightKg 异常: ${info.weightKg}`)
        assert.ok(info.types.length > 0, `#${id} types 为空`)
        assert.ok(info.baseSpeed > 0, `#${id} baseSpeed 异常`)
      }

      const defaultInfo = extractCatchTargetFromDetail(detail, detail.forms?.[0] ?? null)
      if (defaultInfo.isUltraBeast) ubCount += 1
      if (defaultInfo.isMoonStoneFamily) moonCount += 1
    }

    assert.equal(ubCount, ULTRA_BEAST_SPECIES_IDS.size)
    assert.equal(moonCount, MOON_STONE_SPECIES_IDS.size)
  })

  it('simulateAllPokeballs 对代表性真实宝可梦返回降序排行且 Top 3 排除大师球', () => {
    const sampleIds = [150, 382, 797, 35, 143, 122]
    for (const id of sampleIds) {
      const detail = loadRealDetail(id)
      const target = extractCatchTargetFromDetail(detail, detail.forms?.[0] ?? null)
      const summary = simulateAllPokeballs(
        makeInput({
          target,
          isOneHp: true,
          status: 'sleep',
          turn: 1,
          pokedexCaughtCount: 420,
        }),
      )

      assert.equal(summary.results.length, 23)
      assert.equal(summary.topRecommendations.length, 3)
      assert.ok(summary.topRecommendations.every((r) => r.meta.id !== 'master'))

      for (let i = 1; i < summary.results.length; i++) {
        assert.ok(
          summary.results[i - 1].totalChance >= summary.results[i].totalChance - 1e-9,
          `#${id} 结果未按综合捕获率降序排列`,
        )
      }
    }

    // 铁火辉夜（#0797）：Top 1 实战推荐必须是究极球
    const celesteela = extractCatchTargetFromDetail(loadRealDetail(797))
    const ubSummary = simulateAllPokeballs(makeInput({ target: celesteela, isOneHp: true, status: 'sleep' }))
    assert.equal(ubSummary.topRecommendations[0].meta.id, 'beast')

    // 盖欧卡（#0382，352kg，CR 3）：第 2 回合 1HP 无状态，沉重球（+30 = 等效 11×）必为 Top 1 实战推荐
    const kyogre = extractCatchTargetFromDetail(loadRealDetail(382))
    const kyogreSummary = simulateAllPokeballs(
      makeInput({ target: kyogre, isOneHp: true, status: 'none', turn: 2 }),
    )
    assert.equal(kyogreSummary.topRecommendations[0].meta.id, 'heavy')
  })
})
