import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  EVOLUTION_CATEGORY_ORDER,
  EV_STAT_ORDER,
  type EvolutionCategory,
  type EvolutionIndexDataset,
  type EvYieldsDataset,
} from '../src/lib/breedingEngine.ts'
import type { MoveEntryDict, PokemonIndexItem } from '../src/types/pokemon.ts'

const DATA_DIR = path.resolve(process.cwd(), 'public/data')

const evoRaw = fs.readFileSync(path.join(DATA_DIR, 'evolution-index.json'), 'utf8')
const evoData = JSON.parse(evoRaw) as EvolutionIndexDataset

const evRaw = fs.readFileSync(path.join(DATA_DIR, 'ev-yields.json'), 'utf8')
const evData = JSON.parse(evRaw) as EvYieldsDataset

const dexItems = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'pokedex-index.json'), 'utf8'),
) as PokemonIndexItem[]
const dexById = new Map<number, PokemonIndexItem>(dexItems.map((p) => [p.id, p]))

const movesList = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'moves.json'), 'utf8'),
) as MoveEntryDict[]
const moveNameSet = new Set<string>(movesList.map((m) => m.nameZh))

const ITEMS_JSON_PATH = path.join(DATA_DIR, 'items.json')
const itemsNameSet: Set<string> | null = fs.existsSync(ITEMS_JSON_PATH)
  ? (() => {
      const parsed = JSON.parse(fs.readFileSync(ITEMS_JSON_PATH, 'utf8')) as
        | Array<{ nameZh: string }>
        | { items?: Array<{ nameZh: string }> }
      const arr = Array.isArray(parsed) ? parsed : parsed.items ?? []
      return new Set(arr.map((it) => it.nameZh))
    })()
  : null

describe('public/data/evolution-index.json 特殊进化结构化索引校验', () => {
  it('顶层元数据完整、边 ID 唯一、无自环、分类计数与明细 100% 一致', () => {
    assert.equal(evoData.version, 1)
    assert.ok(evoData.edges.length >= 500, `进化边数量异常偏少: ${evoData.edges.length}`)
    assert.equal(evoData.totalEdges, evoData.edges.length)

    const seenIds = new Set<string>()
    const actualCounts: Record<EvolutionCategory, number> = {
      level: 0,
      stone: 0,
      'item-use': 0,
      'item-hold': 0,
      trade: 0,
      friendship: 0,
      move: 0,
      time: 0,
      weather: 0,
      location: 0,
      gender: 0,
      party: 0,
      special: 0,
    }
    let specialCount = 0

    for (const edge of evoData.edges) {
      assert.ok(!seenIds.has(edge.id), `发现重复进化边 id: ${edge.id}`)
      seenIds.add(edge.id)

      assert.ok(edge.fromId >= 1 && edge.fromId <= 1025, `非法 fromId: ${edge.fromId}`)
      assert.ok(edge.toId >= 1 && edge.toId <= 1025, `非法 toId: ${edge.toId}`)
      assert.ok(
        !(edge.fromId === edge.toId && (edge.fromForm ?? '') === (edge.toForm ?? '')),
        `发现自环进化边: ${edge.id}`,
      )

      const fromDex = dexById.get(edge.fromId)
      const toDex = dexById.get(edge.toId)
      assert.ok(fromDex && toDex)
      assert.equal(edge.fromNameZh, fromDex.nameZh, `fromNameZh 与图鉴不一致: ${edge.id}`)
      assert.equal(edge.toNameZh, toDex.nameZh, `toNameZh 与图鉴不一致: ${edge.id}`)
      assert.ok(edge.fromTypes.length >= 1 && edge.toTypes.length >= 1)
      assert.ok(edge.condition.length > 0, `空进化条件: ${edge.id}`)
      assert.ok(edge.categories.length >= 1, `空分类标签: ${edge.id}`)

      for (const c of edge.categories) {
        assert.ok(EVOLUTION_CATEGORY_ORDER.includes(c), `未知分类标签: ${c}`)
        actualCounts[c]++
      }

      const expectedSpecial = !(edge.categories.length === 1 && edge.categories[0] === 'level')
      assert.equal(edge.isSpecial, expectedSpecial, `isSpecial 判定异常: ${edge.id}`)
      if (edge.isSpecial) specialCount++
    }

    assert.equal(evoData.specialEdgesCount, specialCount)
    assert.deepEqual(evoData.categoryCounts, actualCounts)
  })

  it('零繁体异体残渣与反向生蛋脏尾（无 頑/釘/斬/賀/梟/盜/偵/蠑/生蛋/←）', () => {
    const dirtyPattern = /[頑釘斬賀梟盜偵蠑納←]|生蛋/
    for (const edge of evoData.edges) {
      const combined = `${edge.fromNameZh}|${edge.toNameZh}|${edge.fromForm ?? ''}|${edge.toForm ?? ''}|${edge.condition}`
      assert.ok(!dirtyPattern.test(combined), `发现未清洗脏串: ${edge.id} -> ${combined}`)
    }
  })

  it('全部 mentionedMoves 100% 外键命中 moves.json，mentionedItems 全部规范无脏项', () => {
    const allMentionedMoves = new Set<string>()
    const allMentionedItems = new Set<string>()

    for (const edge of evoData.edges) {
      for (const mv of edge.mentionedMoves) {
        assert.ok(moveNameSet.has(mv), `mentionedMoves 未命中 moves.json: ${mv} (${edge.id})`)
        allMentionedMoves.add(mv)
      }
      for (const item of edge.mentionedItems) {
        assert.ok(item.length >= 2 && !/[（()）\s]/.test(item), `道具名格式异常: ${item}`)
        assert.ok(!item.includes('薰香'), `不应把反向生蛋薰香误标为进化道具: ${item} (${edge.id})`)
        allMentionedItems.add(item)
        if (itemsNameSet) {
          // 若并行道具库已落盘，校验常见进化石/进化道具外键命中（允许极个别特殊道具名提示）
          assert.ok(
            itemsNameSet.has(item),
            `mentionedItems 未命中 public/data/items.json: ${item} (${edge.id})`,
          )
        }
      }
    }

    // 应精准覆盖全部 13 个进化提及招式与 10 种进化石
    assert.equal(allMentionedMoves.size, 13)
    for (const mv of ['原始之力', '模仿', '滚动', '龙声鼓舞', '愤怒之拳', '毒千针', '屏障猛攻']) {
      assert.ok(allMentionedMoves.has(mv), `缺失经典招式进化提及: ${mv}`)
    }
    for (const stone of [
      '火之石',
      '水之石',
      '雷之石',
      '叶之石',
      '月之石',
      '日之石',
      '光之石',
      '暗之石',
      '觉醒之石',
      '冰之石',
    ]) {
      assert.ok(allMentionedItems.has(stone), `缺失进化石提及: ${stone}`)
    }
  })

  it('精准收录核心特殊进化、多形态分支与单机免通讯 singlePlayerAlt 标注', () => {
    const byId = new Map(evoData.edges.map((e) => [e.id, e]))

    // 伊布全 8 种进化
    const eeveeEdges = evoData.edges.filter((e) => e.fromId === 133)
    assert.equal(eeveeEdges.length, 8)
    assert.ok(byId.get('133->700')?.categories.includes('friendship'))
    assert.ok(byId.get('133->700')?.categories.includes('move'))
    assert.deepEqual(byId.get('133->700')?.mentionedMoves, [])

    // 呆呆兽关都 + 伽勒尔共 4 条边精准匹配，无跨形态错连
    const slowpokeEdges = evoData.edges.filter((e) => e.fromId === 79)
    assert.equal(slowpokeEdges.length, 4)
    assert.deepEqual(byId.get('79:伽勒尔的样子->80:伽勒尔的样子')?.mentionedItems, ['伽勒豆蔻手环'])
    assert.deepEqual(byId.get('79:伽勒尔的样子->199:伽勒尔的样子')?.mentionedItems, ['伽勒豆蔻花圈'])

    // 特殊机制进化抽检
    assert.ok(byId.get('686->687')?.categories.includes('special')) // 好啦鱿倒置主机
    assert.ok(byId.get('922->923')?.categories.includes('special')) // 布土拨 1000 步
    assert.ok(byId.get('83:伽勒尔的样子->865')?.categories.includes('special')) // 伽勒尔大葱鸭 3 次要害
    assert.ok(byId.get('562:伽勒尔的样子->867')?.categories.includes('location')) // 伽勒尔哭哭面具
    assert.ok(byId.get('550:白条纹的样子->902:雄性的样子')?.categories.includes('gender')) // 幽尾玄鱼
    assert.deepEqual(byId.get('625->983')?.mentionedItems, ['头领凭证']) // 仆刀将军
    assert.ok(byId.get('999->1000')?.categories.includes('special')) // 赛富豪
    assert.equal(byId.get('868->869')?.mentionedItems.length, 7) // 小仙奶 7 种糖饰
    assert.ok(byId.get('1011->1019')?.mentionedMoves.includes('龙声鼓舞')) // 裹蜜虫 -> 蜜集大蛇
    assert.ok(byId.get('100:洗翠的样子->101:洗翠的样子')?.mentionedItems.includes('叶之石')) // 繁体修复验证
    assert.ok(byId.get('290->292')?.categories.includes('party')) // 脱壳忍者

    // 通讯进化单机替代标注：联系绳(4) + 传说阿尔宙斯直用道具(8) + 美纳斯美丽度(1) = 13
    const spAlts = evoData.edges.filter((e) => Boolean(e.singlePlayerAlt))
    assert.equal(spAlts.length, 13)
    assert.ok(byId.get('93->94')?.singlePlayerAlt?.includes('联系绳'))
    assert.ok(byId.get('123->212')?.singlePlayerAlt?.includes('金属膜'))
    assert.ok(byId.get('349->350')?.singlePlayerAlt?.includes('美丽度'))
  })
})

describe('public/data/ev-yields.json 努力值刷点与孵蛋基础索引校验', () => {
  it('完整覆盖全部 1,025 只基础物种 + 30 个独立产出形态 = 1,055 条记录', () => {
    assert.equal(evData.version, 1)
    assert.equal(evData.totalRecords, 1055)
    assert.equal(evData.records.length, 1055)

    const baseRecords = evData.records.filter((r) => !r.formKey)
    const formRecords = evData.records.filter((r) => Boolean(r.formKey))
    assert.equal(baseRecords.length, 1025)
    assert.equal(formRecords.length, 30)

    const baseIdSet = new Set(baseRecords.map((r) => r.id))
    assert.equal(baseIdSet.size, 1025)
    for (let pid = 1; pid <= 1025; pid++) {
      assert.ok(baseIdSet.has(pid), `缺失全国图鉴 #${pid}`)
    }
  })

  it('每条记录的 totalEv、isPure、primaryStat、hatchCycles 严格自洽', () => {
    let pureCount = 0
    let nullHatchCount = 0

    for (const r of evData.records) {
      const sum = EV_STAT_ORDER.reduce((acc, k) => acc + r.evYield[k], 0)
      assert.ok(sum >= 1 && sum <= 4, `EV 总产出异常: #${r.id} ${r.nameZh} sum=${sum}`)
      assert.equal(r.totalEv, sum)

      const nonZero = EV_STAT_ORDER.filter((k) => r.evYield[k] > 0)
      assert.equal(r.isPure, nonZero.length === 1, `isPure 判定错误: #${r.id} ${r.nameZh}`)
      if (r.isPure) pureCount++

      const maxYield = Math.max(...EV_STAT_ORDER.map((k) => r.evYield[k]))
      assert.equal(r.evYield[r.primaryStat], maxYield, `primaryStat 非最大产出: #${r.id}`)

      if (r.hatchCycles === null) {
        nullHatchCount++
        assert.ok(r.id >= 1020 && r.id <= 1025, `意外的空孵化周期: #${r.id} ${r.nameZh}`)
      } else {
        assert.ok(r.hatchCycles >= 5 && r.hatchCycles <= 121, `孵化周期超出合理范围: #${r.id} ${r.hatchCycles}`)
      }

      assert.ok(Array.isArray(r.eggGroups) && r.eggGroups.length >= 1)
      assert.ok(typeof r.genderRatio === 'string' && r.genderRatio.length > 0)
    }

    assert.equal(evData.pureCount, pureCount)
    // 1020-1025 共 6 只 + 太乐巴戈斯 2 形态 = 8 条未知孵化周期
    assert.equal(nullHatchCount, 8)
  })

  it('地区形态产出与分布世代下限准确，且过滤掉“不存在/赠送/传入”脏行', () => {
    const alolanDugtrio = evData.records.find((r) => r.id === 51 && r.formKey === 'alola')
    assert.ok(alolanDugtrio)
    assert.equal(alolanDugtrio.evYield.atk, 2)
    assert.equal(alolanDugtrio.isPure, true)
    // 阿罗拉形态不应出现在第 1-6 世代分布中
    for (const oldGen of ['1', '2', '3', '4', '5', '6']) {
      assert.equal(alolanDugtrio.versionsByGen[oldGen], undefined)
    }
    assert.ok(alolanDugtrio.versionsByGen['9']?.length)

    // 绿毛虫在朱紫不存在，绝不应出现在 Gen 9 刷点中
    const caterpie = evData.records.find((r) => r.id === 10 && !r.formKey)!
    assert.equal(caterpie.versionsByGen['9'], undefined)
    assert.ok(caterpie.versionsByGen['8']?.length)

    // 吉利蛋在朱紫有野外刷新点（西第2区等）
    const chansey = evData.records.find((r) => r.id === 113 && !r.formKey)!
    assert.equal(chansey.evYield.hp, 2)
    assert.equal(chansey.isPure, true)
    assert.ok(chansey.versionsByGen['9']?.some((s) => s.includes('朱') && s.includes('西第2区')))
  })
})
