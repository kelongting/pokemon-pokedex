import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  BREEDING_RULES_REFERENCE,
  EV_STAT_META,
  EV_STAT_ORDER,
  HATCH_ACCELERATION_ABILITIES,
  calculateEvTrainingPlan,
  calculateHatchSteps,
  filterEvTargets,
  inferAllIvRanges,
  inferIvRange,
  validateEvSpread,
  type EvYieldsDataset,
} from '../src/lib/breedingEngine.ts'
import {
  METHOD_BIT,
  findMultiStepEggChains,
  getMoveLearners,
  hasNonEggMethodMask,
  queryEggParents,
} from '../src/lib/moveLookup.ts'
import {
  calcHpStat,
  calcOtherStat,
  getNatureMultiplier,
  type BattleStatKey,
} from '../src/lib/natures.ts'
import type {
  EggParentsMap,
  MoveEntryDict,
  MoveLearnsetData,
  PokemonIndexItem,
} from '../src/types/pokemon.ts'

const DATA_DIR = path.resolve(process.cwd(), 'public/data')

const evYieldsData = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'ev-yields.json'), 'utf8'),
) as EvYieldsDataset

const dexItems = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'pokedex-index.json'), 'utf8'),
) as PokemonIndexItem[]
const dexById = new Map<number, PokemonIndexItem>(dexItems.map((p) => [p.id, p]))

const movesList = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'moves.json'), 'utf8'),
) as MoveEntryDict[]

const learnsets = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'move-learnsets.json'), 'utf8'),
) as MoveLearnsetData

const eggParents = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'egg-parents.json'), 'utf8'),
) as EggParentsMap

describe('刷 EV 筛选器（filterEvTargets）与真实 ev-yields.json 联调', () => {
  it('按目标维度产出降序 + 纯产出优先排序，并正确支持 pureOnly / minYield', () => {
    const atkAll = filterEvTargets(evYieldsData.records, { stat: 'atk' })
    assert.ok(atkAll.length > 200)
    // 第一条应为纯 +3 攻击产出
    assert.equal(atkAll[0].evYield.atk, 3)
    assert.equal(atkAll[0].isPure, true)

    // 检验排序单调性：产出降序 -> 同产出下纯产出排在非纯产出前面
    for (let i = 1; i < atkAll.length; i++) {
      const prev = atkAll[i - 1]
      const curr = atkAll[i]
      assert.ok(prev.evYield.atk >= curr.evYield.atk)
      if (prev.evYield.atk === curr.evYield.atk) {
        if (!prev.isPure && curr.isPure) {
          assert.fail(`非纯产出 #${prev.id} 排在了同产出纯产出 #${curr.id} 前面`)
        }
      }
    }

    const pureHp2Plus = filterEvTargets(evYieldsData.records, {
      stat: 'hp',
      pureOnly: true,
      minYield: 2,
    })
    assert.ok(pureHp2Plus.length > 30)
    assert.ok(pureHp2Plus.every((r) => r.isPure && r.evYield.hp >= 2))
    assert.ok(pureHp2Plus.some((r) => r.id === 113)) // 吉利蛋 HP+2
  })

  it('按世代与版本关键词精准筛选，且“红”不误匹配“红宝石/火红”', () => {
    const svHpPure = filterEvTargets(evYieldsData.records, {
      stat: 'hp',
      pureOnly: true,
      gen: 9,
      versionKeyword: '朱紫',
    })
    assert.ok(svHpPure.length > 20)
    assert.ok(svHpPure.some((r) => r.id === 113)) // 吉利蛋
    assert.ok(svHpPure.some((r) => r.id === 915)) // 爱吃豚
    assert.ok(!svHpPure.some((r) => r.id === 10)) // 绿毛虫不在朱紫

    // 单字版本名“红”仅匹配 Gen 1 红版，绝不误中 Gen 3 红宝石
    const redGen3 = filterEvTargets(evYieldsData.records, {
      stat: 'spe',
      gen: 3,
      versionKeyword: '红',
    })
    assert.equal(redGen3.length, 0)

    const rubyGen3 = filterEvTargets(evYieldsData.records, {
      stat: 'spe',
      gen: 3,
      versionKeyword: '红宝石',
    })
    assert.ok(rubyGen3.length > 10)

    // 独立形态可被精准检索（阿罗拉三地鼠为纯攻击 +2，而非默认三地鼠速度 +2）
    const alolanAtk = filterEvTargets(evYieldsData.records, {
      stat: 'atk',
      pureOnly: true,
      search: '阿罗拉三地鼠',
    })
    assert.equal(alolanAtk.length, 1)
    assert.equal(alolanAtk[0].id, 51)
    assert.equal(alolanAtk[0].formKey, 'alola')
  })
})

describe('EV 培育预算与方案计算器（calculateEvTrainingPlan / validateEvSpread）', () => {
  it('0 → 252：25 瓶饮料 + 2 根羽毛最省钱，力量护具(+8) + 病毒(×2) 精准战斗次数', () => {
    const planNoVirus = calculateEvTrainingPlan(0, 252, {
      stat: 'atk',
      powerItem: true,
      hasPokerus: false,
      battleYield: 1,
    })
    assert.equal(planNoVirus.direction, 'increase')
    assert.equal(planNoVirus.delta, 252)
    assert.equal(planNoVirus.vitamins, 25)
    assert.equal(planNoVirus.feathers, 2)
    assert.equal(planNoVirus.vitaminCost, 250000)
    assert.equal(planNoVirus.vitaminsOnlyCount, 26)
    assert.equal(planNoVirus.savedByFeathers, 10000)
    assert.equal(planNoVirus.evPerBattle, 9) // 1 + 8
    assert.equal(planNoVirus.battlesNeeded, 28) // 252 / 9 = 28 恰好整除
    assert.equal(planNoVirus.remainderEvAfterExactBattles, 0)
    assert.equal(planNoVirus.battleHitsExactOrCap, true)
    assert.equal(planNoVirus.berriesNeeded, 0)
    assert.equal(planNoVirus.statMeta?.vitaminNameZh, '攻击增强剂')
    assert.equal(planNoVirus.statMeta?.featherNameZh, '肌力之羽')
    assert.equal(planNoVirus.statMeta?.powerItemNameZh, '力量护腕')

    // 开启宝可病毒 ×2：单场 18 EV，14 场恰好 252
    const planVirus = calculateEvTrainingPlan(0, 252, {
      stat: 'spe',
      powerItem: true,
      hasPokerus: true,
      battleYield: 1,
    })
    assert.equal(planVirus.evPerBattle, 18)
    assert.equal(planVirus.battlesNeeded, 14)
    assert.equal(planVirus.exactBattles, 14)
    assert.equal(planVirus.remainderEvAfterExactBattles, 0)

    // 打 +2 怪 + 力量护具(+8) + 病毒(×2) = 20 EV/场，13 场达 252 封顶（12 整场 + 12 零头）
    const planYield2 = calculateEvTrainingPlan(0, 252, {
      powerItem: true,
      hasPokerus: true,
      battleYield: 2,
    })
    assert.equal(planYield2.evPerBattle, 20)
    assert.equal(planYield2.exactBattles, 12)
    assert.equal(planYield2.remainderEvAfterExactBattles, 12)
    assert.equal(planYield2.battlesNeeded, 13)
    assert.equal(planYield2.battleHitsExactOrCap, true) // 252 封顶自动截断

    // Gen 6 力量护具为 +4
    const planGen6 = calculateEvTrainingPlan(0, 100, {
      powerItem: true,
      hasPokerus: false,
      battleYield: 1,
      gen: 6,
    })
    assert.equal(planGen6.powerItemBonus, 4)
    assert.equal(planGen6.evPerBattle, 5)
    assert.equal(planGen6.battlesNeeded, 20)
  })

  it('非封顶精确目标（0 → 124）绝不超标，洗旧努力值精确计算 6 种降努力值树果与回补', () => {
    const precise = calculateEvTrainingPlan(0, 124, { battleYield: 2, powerItem: true })
    assert.equal(precise.vitamins, 12)
    assert.equal(precise.feathers, 4)
    assert.equal(precise.vitaminCost, 120000)
    assert.equal(precise.evPerBattle, 10)
    assert.equal(precise.exactBattles, 12)
    assert.equal(precise.remainderEvAfterExactBattles, 4)
    assert.equal(precise.battleHitsExactOrCap, false)

    // 彻底清零 252 → 0 需 26 颗降努力值树果
    const clearAll = calculateEvTrainingPlan(252, 0, { stat: 'spd' })
    assert.equal(clearAll.direction, 'decrease')
    assert.equal(clearAll.berriesNeeded, 26)
    assert.equal(clearAll.evAfterBerries, 0)
    assert.equal(clearAll.refillEvAfterBerries, 0)
    assert.equal(clearAll.statMeta?.reducingBerryNameZh, '萄葡果')

    // 105 → 100：吃 1 颗树果降到 95，自动提示需补回 5 根羽毛
    const trim = calculateEvTrainingPlan(105, 100, { stat: 'hp' })
    assert.equal(trim.direction, 'decrease')
    assert.equal(trim.berriesNeeded, 1)
    assert.equal(trim.evAfterBerries, 95)
    assert.equal(trim.refillEvAfterBerries, 5)
    assert.equal(trim.feathers, 5)
    assert.equal(trim.statMeta?.reducingBerryNameZh, '榴石果')

    // 核对全部 6 颗降努力值树果官译
    assert.deepEqual(
      EV_STAT_ORDER.map((k) => EV_STAT_META[k].reducingBerryNameZh),
      ['榴石果', '藻根果', '比巴果', '哈密果', '萄葡果', '茄番果'],
    )

    // 6 维分配校验
    const validSpread = validateEvSpread({ hp: 4, atk: 252, spe: 252 })
    assert.equal(validSpread.valid, true)
    assert.equal(validSpread.totalEv, 508)
    assert.equal(validSpread.remainingEv, 2)
    assert.deepEqual(validSpread.wastedRemainderStats, [])

    const invalidSpread = validateEvSpread({ hp: 252, atk: 252, spe: 10 })
    assert.equal(invalidSpread.valid, false)
    assert.equal(invalidSpread.overflowTotal, 4)
    assert.deepEqual(invalidSpread.wastedRemainderStats, ['spe'])
  })
})

describe('个体值（IV）实数逆推器精准闭环校验（inferIvRange / inferAllIvRanges）', () => {
  it('正向算实数 → 逆推必含原 IV（覆盖全部 0..31 × 6 维 × 多等级/性格/EV，Lv.100 唯一精确）', () => {
    const garchompBase: Record<BattleStatKey, number> = {
      hp: 108,
      atk: 130,
      def: 95,
      spa: 80,
      spd: 85,
      spe: 102,
    }
    const levels = [1, 25, 50, 100]
    const evCases = [0, 4, 252]
    const natureCases = ['认真', '固执', '爽朗', '勇敢']

    for (const level of levels) {
      for (const nature of natureCases) {
        for (const ev of evCases) {
          for (const statKey of EV_STAT_ORDER) {
            const mult = getNatureMultiplier(nature, statKey)
            for (let trueIv = 0; trueIv <= 31; trueIv++) {
              const statVal =
                statKey === 'hp'
                  ? calcHpStat(garchompBase[statKey], trueIv, ev, level)
                  : calcOtherStat(garchompBase[statKey], trueIv, ev, level, mult)

              const res = inferIvRange({
                baseStat: garchompBase[statKey],
                statKey,
                level,
                observedStat: statVal,
                ev,
                natureMultiplier: mult,
              })

              assert.equal(res.valid, true)
              assert.ok(
                res.matchingIvs.includes(trueIv),
                `逆推漏掉了真实 IV=${trueIv}: stat=${statKey} lv=${level} ev=${ev} mult=${mult}`,
              )
              assert.ok(res.minIv !== null && res.maxIv !== null)
              assert.ok(res.minIv <= trueIv && trueIv <= res.maxIv)

              // Lv.100 且性格非 0.9 向下取整碰撞时：HP 与 1.0/1.1 倍率下每 +1 IV 至少 +1 实数，必唯一锁定！
              if (level === 100 && mult >= 1.0) {
                assert.equal(res.isExact, true)
                assert.equal(res.minIv, trueIv)
                assert.equal(res.maxIv, trueIv)
              }
            }
          }
        }
      }
    }
  })

  it('精确处理脱壳忍者 HP=1、不可能实数报错与 6 维批量逆推', () => {
    // 脱壳忍者 HP 种族值 = 1，实数恒为 1
    const shedinjaOk = inferIvRange({
      baseStat: 1,
      statKey: 'hp',
      level: 50,
      observedStat: 1,
      ev: 0,
    })
    assert.equal(shedinjaOk.valid, true)
    assert.equal(shedinjaOk.minIv, 0)
    assert.equal(shedinjaOk.maxIv, 31)
    assert.equal(shedinjaOk.matchingIvs.length, 32)

    const shedinjaBad = inferIvRange({
      baseStat: 1,
      statKey: 'hp',
      level: 50,
      observedStat: 2,
      ev: 0,
    })
    assert.equal(shedinjaBad.valid, false)
    assert.ok(shedinjaBad.reason?.includes('1–1'))

    // 6 维批量逆推（Lv.50 固执烈咬陆鲨 6V，252攻/252速/4HP）
    const batchOk = inferAllIvRanges({
      baseStats: { hp: 108, atk: 130, def: 95, spa: 80, spd: 85, spe: 102 },
      level: 50,
      nature: '固执',
      evs: { hp: 4, atk: 252, spe: 252 },
      observedStats: { hp: 184, atk: 200, def: 115, spa: 90, spd: 105, spe: 154 },
    })
    assert.equal(batchOk.allValid, true)
    assert.deepEqual(batchOk.invalidStats, [])
    assert.equal(batchOk.totalEv, 508)
    assert.ok(batchOk.results.atk.matchingIvs.includes(31))
    assert.ok(batchOk.results.spe.matchingIvs.includes(31))

    // 故意填入超限实数触发不可能组合检测
    const batchBad = inferAllIvRanges({
      baseStats: { hp: 108, atk: 130, def: 95, spa: 80, spd: 85, spe: 102 },
      level: 50,
      nature: '固执',
      evs: { hp: 4, atk: 252, spe: 252 },
      observedStats: { hp: 184, atk: 250, def: 115, spa: 90, spd: 105, spe: 154 },
    })
    assert.equal(batchBad.allValid, false)
    assert.deepEqual(batchBad.invalidStats, ['atk'])
    assert.ok(batchBad.results.atk.reason?.includes('不可能'))
  })
})

describe('孵蛋步数计算器与遗传规则速查表', () => {
  it('准确计算 Gen 2–9 各世代步数、火焰之躯减半与不可孵蛋边界', () => {
    const gen9Normal = calculateHatchSteps(20, false, 9)
    assert.equal(gen9Normal.canHatch, true)
    assert.equal(gen9Normal.stepsPerCycle, 128)
    assert.equal(gen9Normal.baseSteps, 2560)
    assert.equal(gen9Normal.effectiveSteps, 2560)
    assert.equal(gen9Normal.stepsSaved, 0)

    const gen9Flame = calculateHatchSteps(20, true, 9)
    assert.equal(gen9Flame.effectiveCycles, 10)
    assert.equal(gen9Flame.effectiveSteps, 1280)
    assert.equal(gen9Flame.stepsSaved, 1280)

    // Gen 5/6 每周期 257 步，20 周期 = 5140 步
    const gen6 = calculateHatchSteps(20, false, 6)
    assert.equal(gen6.stepsPerCycle, 257)
    assert.equal(gen6.baseSteps, 5140)

    // Gen 2 无特性系统，火焰之躯不生效
    const gen2 = calculateHatchSteps(20, true, 2)
    assert.equal(gen2.baseSteps, 5120)
    assert.equal(gen2.effectiveSteps, 5120)
    assert.equal(gen2.stepsSaved, 0)

    // Gen 4 鲤鱼王（5 周期）按官方规则需走 6 个 255 步周期 = 1530 步
    const gen4Magikarp = calculateHatchSteps(5, false, 4)
    assert.equal(gen4Magikarp.baseSteps, 1530)

    // 未知/不可孵蛋返回 canHatch=false
    const unhatchable = calculateHatchSteps(null, true, 9)
    assert.equal(unhatchable.canHatch, false)
    assert.equal(unhatchable.effectiveSteps, null)

    assert.deepEqual(HATCH_ACCELERATION_ABILITIES, ['火焰之躯', '熔岩铠甲', '蒸汽机'])
    assert.ok(BREEDING_RULES_REFERENCE.length >= 6)
    for (const id of [
      'destiny-knot',
      'power-items-iv',
      'everstone-nature-form',
      'hidden-ability',
      'pokeball-inheritance',
      'gen9-mirror-herb',
    ]) {
      assert.ok(
        BREEDING_RULES_REFERENCE.some((r) => r.id === id),
        `缺失核心遗传规则条目: ${id}`,
      )
    }
  })
})

describe('2–3 步跨蛋群遗传链 BFS 算法（findMultiStepEggChains）与真实离线数据验证', () => {
  function assertValidChainInvariants(
    res: ReturnType<typeof findMultiStepEggChains>,
    expectedMinSteps: 1 | 2 | 3,
  ) {
    assert.equal(res.canBreedEggMove, true)
    assert.equal(res.minStepsFound, expectedMinSteps)
    assert.ok(res.paths.length >= 1, `未找到任何合法路径: ${res.targetNameZh} - ${res.moveName}`)

    for (const p of res.paths) {
      assert.equal(p.nodes.length, p.steps + 1)
      assert.equal(p.edges.length, p.steps)
      assert.equal(p.nodes[0].role, 'source')
      assert.equal(p.nodes[p.nodes.length - 1].role, 'target')
      assert.equal(p.nodes[p.nodes.length - 1].pid, res.targetPid)

      // 1. 严禁环路（节点 pid 全部互异）
      const pidSet = new Set(p.nodes.map((n) => n.pid))
      assert.equal(pidSet.size, p.nodes.length, `检测到环路: ${p.summary}`)

      // 2. 起始亲本必须能以非蛋招式直接学会，且非纯雌、非无性别、非未发现
      const src = p.nodes[0]
      assert.ok(hasNonEggMethodMask(src.methodMask), `起始亲本不能直接习得招式: ${src.nameZh}`)
      assert.ok(!src.genderRatio.includes('无性别') && !src.genderRatio.includes('雌性 100%'))
      assert.ok(src.eggGroups.some((g) => !g.includes('未发现') && !g.includes('百变怪')))

      // 3. 所有中间桥接亲本必须为双性别（非纯雌、非纯雄、非无性别）+ 至少 2 个有效蛋群 + 能蛋招习得
      for (const bridge of p.nodes.slice(1, -1)) {
        assert.equal(bridge.role, 'bridge')
        assert.ok(
          !bridge.genderRatio.includes('无性别') &&
            !bridge.genderRatio.includes('雌性 100%') &&
            !bridge.genderRatio.includes('雄性 100%'),
          `中间桥梁性别非法: ${bridge.nameZh} (${bridge.genderRatio})`,
        )
        const validBridgeGroups = bridge.eggGroups.filter(
          (g) => !g.includes('未发现') && !g.includes('百变怪'),
        )
        assert.ok(validBridgeGroups.length >= 2, `中间桥梁不是双蛋群: ${bridge.nameZh}`)
        assert.ok(
          (bridge.methodMask & METHOD_BIT.egg) !== 0 ||
            Boolean(eggParents[String(bridge.pid)]?.[`${res.gen}:${res.moveId}`]),
          `中间桥梁不能遗传该招: ${bridge.nameZh}`,
        )
      }

      // 4. 每条边两端必共享所标注的 primaryEggGroup，且跨步蛋群不走回头路
      for (let i = 0; i < p.edges.length; i++) {
        const edge = p.edges[i]
        const fromItem = dexById.get(edge.fromPid)!
        const toItem = dexById.get(edge.toPid)!
        assert.ok(fromItem.eggGroups?.includes(edge.primaryEggGroup))
        assert.ok(toItem.eggGroups?.includes(edge.primaryEggGroup))
      }
      assert.equal(new Set(p.eggGroupTrail).size, p.eggGroupTrail.length, `蛋群走回头路: ${p.summary}`)
    }
  }

  it('真实 2 步跨蛋群遗传链：Gen 4 妙蛙种子「撒娇」（妖精→蘑蘑菇→植物）与 Gen 6 小火龙「双倍奉还」（陆上→滑滑小子→龙）', () => {
    const bulbaCharm = findMultiStepEggChains(1, '撒娇', {
      gen: 4,
      learnsets,
      indexItems: dexItems,
      eggParents,
      moves: movesList,
    })
    assert.equal(bulbaCharm.directParentCount, 0)
    assertValidChainInvariants(bulbaCharm, 2)
    assert.ok(
      bulbaCharm.paths.some(
        (p) => p.steps === 2 && p.nodes[1].pid === 285 && p.eggGroupTrail[0] === '妖精' && p.eggGroupTrail[1] === '植物',
      ),
      `应找到经由蘑蘑菇(#285)的 2 步链，实际返回: ${bulbaCharm.paths.map((p) => p.summary).join(' | ')}`,
    )

    const charCounter = findMultiStepEggChains(4, '双倍奉还', {
      gen: 6,
      learnsets,
      indexItems: dexItems,
      eggParents,
      moves: movesList,
    })
    assert.equal(charCounter.directParentCount, 0)
    assertValidChainInvariants(charCounter, 2)
    assert.ok(
      charCounter.paths.some((p) => p.steps === 2 && p.nodes[1].pid === 559),
      `应找到经由滑滑小子(#559)的 2 步链，实际返回: ${charCounter.paths.map((p) => p.summary).join(' | ')}`,
    )
  })

  it('真实 3 步跨蛋群遗传链：Gen 4 妙蛙种子「污泥攻击」（不定形→无壳海兔→水中1→水跃鱼→怪兽→妙蛙种子）', () => {
    const bulbaSludge = findMultiStepEggChains(1, '污泥攻击', {
      gen: 4,
      learnsets,
      indexItems: dexItems,
      eggParents,
      moves: movesList,
    })
    assert.equal(bulbaSludge.directParentCount, 0)
    assertValidChainInvariants(bulbaSludge, 3)
    assert.ok(
      bulbaSludge.paths.some(
        (p) =>
          p.steps === 3 &&
          p.nodes[1].pid === 422 &&
          p.nodes[2].pid === 258 &&
          p.eggGroupTrail.join('>') === '不定形>水中1>怪兽',
      ),
      `应找到经典 3 步链(瓦斯弹→无壳海兔→水跃鱼→妙蛙种子)，实际返回: ${bulbaSludge.paths.map((p) => p.summary).join(' | ')}`,
    )
  })

  it('真实 1 步直系优先与非法目标（无性别/未发现群/百变怪）正确拦截，且不影响原有 moveLookup 导出', () => {
    // 1 步直系：Gen 4 妙蛙种子「花瓣舞」（走路草同植物群直接升级学会）
    const directRes = findMultiStepEggChains(1, '花瓣舞', {
      gen: 4,
      learnsets,
      indexItems: dexItems,
      eggParents,
      moves: movesList,
    })
    assert.ok(directRes.directParentCount > 0)
    assertValidChainInvariants(directRes, 1)

    // 无性别宝可梦（小磁怪 #81）被拦截
    const genderless = findMultiStepEggChains(81, '十万伏特', {
      gen: 9,
      learnsets,
      indexItems: dexItems,
      eggParents,
      moves: movesList,
    })
    assert.equal(genderless.canBreedEggMove, false)
    assert.equal(genderless.paths.length, 0)
    assert.equal(genderless.picnicMirrorHerbEligible, true)
    assert.ok(genderless.blockedReason?.includes('无性别'))

    // 未发现蛋群（皮丘 #172 / 超梦 #150）被拦截
    const undiscovered = findMultiStepEggChains(150, '自我再生', {
      gen: 9,
      learnsets,
      indexItems: dexItems,
      eggParents,
      moves: movesList,
    })
    assert.equal(undiscovered.canBreedEggMove, false)
    assert.ok(undiscovered.blockedReason?.includes('未发现'))

    // 回归验证原有导出函数 100% 行为不变
    const legacyParents = queryEggParents(1, 80, 2, learnsets, eggParents, dexItems)
    assert.equal(legacyParents.targetPid, 1)
    assert.ok(legacyParents.parents.length > 0)

    const learners = getMoveLearners(124, learnsets, dexById, { gen: 4, method: 'egg' })
    assert.ok(learners.some((l) => l.id === 1))
  })
})
