import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { recommendNaturesForPokemon } from '../src/lib/natureRecommender.ts'
import { getFallbackNaturesDataset } from '../src/lib/natures.ts'
import type { PokemonIndexItem } from '../src/types/pokemon.ts'

const INDEX_PATH = path.resolve(process.cwd(), 'public/data/pokedex-index.json')
const rawIndex = JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8')) as
  | { items: PokemonIndexItem[] }
  | PokemonIndexItem[]
const ALL_POKEMON: PokemonIndexItem[] = Array.isArray(rawIndex) ? rawIndex : rawIndex.items
const VALID_NATURE_NAMES = new Set(getFallbackNaturesDataset().natures.map((n) => n.nameZh))

describe('三层推荐性格引擎（精校表 + 特性/招式修正 + 全量 1,025 只回归）', () => {
  it('覆盖全部 1,025 只宝可梦，每只均产出 1~3 项合法且互不重复的 25 性格推荐', () => {
    assert.equal(ALL_POKEMON.length, 1025)
    let singleCount = 0
    let multiCount = 0

    for (const p of ALL_POKEMON) {
      const plan = recommendNaturesForPokemon({
        dexId: p.id,
        nameZh: p.nameZh,
        stats: p.baseStats,
        types: p.types,
        abilities: p.abilities,
      })
      assert.ok(
        plan.recommendations.length >= 1 && plan.recommendations.length <= 3,
        `#${p.id} ${p.nameZh} 推荐数量异常: ${plan.recommendations.length}`,
      )
      assert.ok(plan.archetype.trim().length > 0, `#${p.id} 缺少定位标签`)
      assert.equal(plan.recommendations[0].isPrimary, true)

      const seen = new Set<string>()
      for (const rec of plan.recommendations) {
        assert.ok(
          VALID_NATURE_NAMES.has(rec.natureName),
          `#${p.id} ${p.nameZh} 产出了非法性格名: ${rec.natureName}`,
        )
        assert.ok(!seen.has(rec.natureName), `#${p.id} ${p.nameZh} 出现重复性格: ${rec.natureName}`)
        seen.add(rec.natureName)
        assert.ok(rec.roleTag.trim().length > 0)
        assert.ok(rec.reason.trim().length >= 8)
      }

      if (plan.recommendations.length === 1) singleCount += 1
      else multiCount += 1
    }

    assert.ok(singleCount >= 3, `应包含单推荐固定按钮案例，实际仅 ${singleCount}`)
    assert.ok(multiCount >= 1000, `绝大多数宝可梦（含 60 速段）应给出 2~3 项精简推荐，实际 ${multiCount}`)
  })

  it('无 56~64 速边界空洞：全图鉴规则层 60 速宝可梦均能给出耐久或空间备选', () => {
    const ruleSingles: string[] = []
    for (const p of ALL_POKEMON) {
      const plan = recommendNaturesForPokemon({
        dexId: p.id,
        nameZh: p.nameZh,
        stats: p.baseStats,
        types: p.types,
        abilities: p.abilities,
      })
      if (plan.source === 'rule' && plan.recommendations.length === 1) {
        ruleSingles.push(p.nameZh)
      }
    }
    assert.equal(ruleSingles.length, 0, `规则层不应出现因速度段空洞导致的单推荐：${ruleSingles.slice(0, 10).join(', ')}`)

    // 重点检查巨沼怪、西狮海壬、仙子伊布
    for (const [id, expectedSecondary] of [
      [260, '淘气'],
      [700, '温和'],
      [730, '温和'],
    ] as const) {
      const p = ALL_POKEMON.find((x) => x.id === id)!
      const plan = recommendNaturesForPokemon({
        dexId: p.id,
        nameZh: p.nameZh,
        stats: p.baseStats,
        types: p.types,
        abilities: p.abilities,
      })
      assert.ok(
        plan.recommendations.some((r) => r.natureName === expectedSecondary),
        `${p.nameZh} 应包含耐久备选 ${expectedSecondary}`,
      )
    }
  })

  it('贴吧/主流攻略核查回归：水箭龟、拉普拉斯、卡璞鸣鸣、天蝎王、吃吼霸、多边兽Ⅱ、洛托姆与土地云全部精准', () => {
    // 水箭龟（常规）不再误判为固执物攻
    const blastoise = recommendNaturesForPokemon({
      dexId: 9,
      nameZh: '水箭龟',
      stats: { hp: 79, atk: 83, def: 100, spa: 85, spd: 105, spe: 78 },
    })
    assert.equal(blastoise.recommendations[0].natureName, '内敛')

    // 拉普拉斯不扣特攻
    const lapras = recommendNaturesForPokemon({
      dexId: 131,
      nameZh: '拉普拉斯',
      stats: { hp: 130, atk: 85, def: 80, spa: 85, spd: 95, spe: 60 },
    })
    assert.equal(lapras.recommendations[0].natureName, '内敛')
    assert.ok(lapras.recommendations.every((r) => r.natureName !== '慎重' && r.natureName !== '淘气'))

    // 卡璞·鸣鸣首选胆小特攻
    const koko = recommendNaturesForPokemon({
      dexId: 785,
      nameZh: '卡璞・鸣鸣',
      stats: { hp: 70, atk: 115, def: 85, spa: 95, spd: 75, spe: 130 },
    })
    assert.equal(koko.recommendations[0].natureName, '胆小')

    // 天蝎王首选慎重/淘气毒疗盾
    const gliscor = recommendNaturesForPokemon({
      dexId: 472,
      nameZh: '天蝎王',
      stats: { hp: 75, atk: 95, def: 125, spa: 45, spd: 75, spe: 95 },
      abilities: ['怪力钳', '沙隐', '毒疗'],
    })
    assert.equal(gliscor.recommendations[0].natureName, '慎重')
    assert.ok(gliscor.recommendations.some((r) => r.natureName === '淘气'))

    // 吃吼霸首选淘气纯朴盾 + 固执合体备选
    const dondozo = recommendNaturesForPokemon({
      dexId: 977,
      nameZh: '吃吼霸',
      stats: { hp: 150, atk: 100, def: 115, spa: 65, spd: 65, spe: 35 },
      abilities: ['纯朴', '迟钝'],
    })
    assert.equal(dondozo.recommendations[0].natureName, '淘气')
    assert.ok(dondozo.recommendations.some((r) => r.natureName === '固执'))

    // 多边兽Ⅱ首选大胆奇石盾
    const porygon2 = recommendNaturesForPokemon({
      dexId: 233,
      nameZh: '多边兽Ⅱ',
      stats: { hp: 85, atk: 80, def: 90, spa: 105, spd: 95, spe: 60 },
    })
    assert.equal(porygon2.recommendations[0].natureName, '大胆')

    // 洛托姆清洗 vs 加热（即便共享带斜杠的种族值组名也不误串分支）
    const rotomWash = recommendNaturesForPokemon({
      dexId: 479,
      nameZh: '洛托姆',
      formKey: 'wash',
      formName: '清洗洛托姆',
      statSetLabel: '加热／清洗／结冰／旋转／切割洛托姆',
      stats: { hp: 50, atk: 65, def: 107, spa: 105, spd: 107, spe: 86 },
    })
    const rotomHeat = recommendNaturesForPokemon({
      dexId: 479,
      nameZh: '洛托姆',
      formKey: 'heat',
      formName: '加热洛托姆',
      statSetLabel: '加热／清洗／结冰／旋转／切割洛托姆',
      stats: { hp: 50, atk: 65, def: 107, spa: 105, spd: 107, spe: 86 },
    })
    assert.equal(rotomWash.archetype, '物耐鬼火游击')
    assert.equal(rotomHeat.archetype, '火电抗性中转')

    // 土地云化身 vs 灵兽精准分化
    const landoI = recommendNaturesForPokemon({
      dexId: 645,
      nameZh: '土地云',
      formKey: 'default',
      formName: '化身形态',
      stats: { hp: 89, atk: 125, def: 90, spa: 115, spd: 80, spe: 101 },
    })
    const landoT = recommendNaturesForPokemon({
      dexId: 645,
      nameZh: '土地云',
      formKey: 'therian',
      formName: '灵兽形态',
      stats: { hp: 89, atk: 145, def: 90, spa: 105, spd: 80, spe: 91 },
    })
    assert.equal(landoI.recommendations[0].natureName, '胆小')
    assert.equal(landoT.recommendations[0].natureName, '固执')
    assert.ok(landoT.recommendations.some((r) => r.natureName === '淘气'))
  })

  it('反直觉机制与形态分化物种精校准确', () => {
    // 幸福蛋：必须首选大胆补足物防
    const blissey = recommendNaturesForPokemon({
      dexId: 242,
      nameZh: '幸福蛋',
      stats: { hp: 255, atk: 10, def: 10, spa: 75, spd: 135, spe: 55 },
      abilities: ['自然回复', '天恩'],
    })
    assert.equal(blissey.recommendations[0].natureName, '大胆')

    // 喷火龙 Y / 普通 vs 超级喷火龙 X 形态分化
    const charizardNormal = recommendNaturesForPokemon({
      dexId: 6,
      nameZh: '喷火龙',
      formKey: 'default',
      stats: { hp: 78, atk: 84, def: 78, spa: 109, spd: 85, spe: 100 },
    })
    const charizardMegaX = recommendNaturesForPokemon({
      dexId: 6,
      nameZh: '喷火龙',
      formKey: 'mega-x',
      formName: '超级喷火龙X',
      stats: { hp: 78, atk: 130, def: 111, spa: 130, spd: 85, spe: 100 },
    })
    assert.equal(charizardNormal.recommendations[0].natureName, '胆小')
    assert.equal(charizardMegaX.recommendations[0].natureName, '爽朗')

    // 玛力露丽（大力士）
    const azumarill = recommendNaturesForPokemon({
      dexId: 184,
      nameZh: '玛力露丽',
      stats: { hp: 100, atk: 50, def: 80, spa: 60, spd: 80, spe: 50 },
      abilities: ['厚脂肪', '大力士'],
    })
    assert.equal(azumarill.recommendations[0].natureName, '固执')

    // 月月熊普通 vs 赫月分化
    const ursaluna = recommendNaturesForPokemon({
      dexId: 901,
      nameZh: '月月熊',
      formKey: 'default',
      stats: { hp: 130, atk: 140, def: 105, spa: 45, spd: 80, spe: 50 },
    })
    const ursalunaBlood = recommendNaturesForPokemon({
      dexId: 901,
      nameZh: '月月熊',
      formKey: 'bloodmoon',
      formName: '月月熊（赫月）',
      stats: { hp: 113, atk: 70, def: 120, spa: 135, spd: 65, spe: 52 },
    })
    assert.equal(ursaluna.recommendations[0].natureName, '勇敢')
    assert.equal(ursalunaBlood.recommendations[0].natureName, '冷静')

    // 单推荐固定按键案例（百变怪、君主蛇）
    const ditto = recommendNaturesForPokemon({
      dexId: 132,
      nameZh: '百变怪',
      stats: { hp: 48, atk: 48, def: 48, spa: 48, spd: 48, spe: 48 },
    })
    assert.equal(ditto.recommendations.length, 1)
    assert.equal(ditto.recommendations[0].natureName, '悠闲')

    const serperior = recommendNaturesForPokemon({
      dexId: 497,
      nameZh: '君主蛇',
      stats: { hp: 75, atk: 75, def: 95, spa: 75, spd: 95, spe: 113 },
    })
    assert.equal(serperior.recommendations.length, 1)
    assert.equal(serperior.recommendations[0].natureName, '胆小')
  })

  it('通用规则层能通过特性与招式池正确打破双攻平局与识别特殊定位', () => {
    // 大力士特性（未在精校表的物种如掘掘兔 #660）应自动走物攻而非盾牌
    const diggersby = recommendNaturesForPokemon({
      dexId: 660,
      nameZh: '掘地兔',
      stats: { hp: 85, atk: 56, def: 77, spa: 50, spd: 77, spe: 78 },
      abilities: ['捡拾', '颊囊', '大力士'],
    })
    assert.equal(diggersby.source, 'rule')
    assert.equal(diggersby.recommendations[0].natureName, '固执')

    // 双攻完全持平但招式池偏特攻强化时，应自动倾向特攻性格
    const balancedSpec = recommendNaturesForPokemon({
      dexId: 9999,
      nameZh: '测试特攻精灵',
      stats: { hp: 80, atk: 90, def: 75, spa: 90, spd: 75, spe: 105 },
      types: ['超能力'],
      movesByGen: {
        '9': {
          gen: 9,
          genLabel: '第九世代',
          levelUp: [
            { name: '诡计', type: '恶', category: '变化', power: '—', accuracy: '—', pp: '20' },
            { name: '精神强念', type: '超能力', category: '特殊', power: '90', accuracy: '100', pp: '10' },
            { name: '暗影球', type: '幽灵', category: '特殊', power: '80', accuracy: '100', pp: '15' },
          ],
          tm: [],
          egg: [],
          tutor: [],
        },
      },
    })
    assert.equal(balancedSpec.recommendations[0].natureName, '胆小')

    // 低速高特攻 + 戏法空间应首选冷静
    const trSweeper = recommendNaturesForPokemon({
      dexId: 9998,
      nameZh: '测试空间炮',
      stats: { hp: 95, atk: 55, def: 90, spa: 130, spd: 90, spe: 30 },
      types: ['超能力'],
      movesByGen: {
        '9': {
          gen: 9,
          genLabel: '第九世代',
          levelUp: [
            { name: '戏法空间', type: '超能力', category: '变化', power: '—', accuracy: '—', pp: '5' },
          ],
          tm: [],
          egg: [],
          tutor: [],
        },
      },
    })
    assert.equal(trSweeper.recommendations[0].natureName, '冷静')

    // 防物理招数量偏置：即使塞入 12 个非本系凑数物理 TM，本系顶级特攻招 Top 质量仍能正确定调特攻
    const topQualitySpec = recommendNaturesForPokemon({
      dexId: 9997,
      nameZh: '测试双攻接近特攻手',
      stats: { hp: 85, atk: 84, def: 90, spa: 85, spd: 90, spe: 78 },
      types: ['水'],
      movesByGen: {
        '9': {
          gen: 9,
          genLabel: '第九世代',
          levelUp: [
            { name: '水炮', type: '水', category: '特殊', power: '110', accuracy: '80', pp: '5' },
            { name: '冲浪', type: '水', category: '特殊', power: '90', accuracy: '100', pp: '15' },
            { name: '冰冻光束', type: '冰', category: '特殊', power: '90', accuracy: '100', pp: '10' },
            { name: '冷冻干燥', type: '冰', category: '特殊', power: '70', accuracy: '100', pp: '20' },
            { name: '波导弹', type: '格斗', category: '特殊', power: '80', accuracy: '—', pp: '20' },
          ],
          tm: Array.from({ length: 12 }, (_, i) => ({
            name: `凑数物理招${i}`,
            type: '一般',
            category: '物理',
            power: '75',
            accuracy: '100',
            pp: '15',
          })),
          egg: [],
          tutor: [],
        },
      },
    })
    assert.equal(topQualitySpec.source, 'rule')
    assert.equal(topQualitySpec.recommendations[0].natureName, '内敛')

    // 通用规则层：毒疗高物防物种（不走精校表）应优先识别为消耗盾而非纯物攻手
    const poisonHealTank = recommendNaturesForPokemon({
      dexId: 9996,
      nameZh: '测试毒疗盾',
      stats: { hp: 80, atk: 95, def: 120, spa: 45, spd: 80, spe: 92 },
      abilities: ['毒疗'],
    })
    assert.equal(poisonHealTank.source, 'rule')
    assert.ok(['淘气', '慎重'].includes(poisonHealTank.recommendations[0].natureName))
  })
})
