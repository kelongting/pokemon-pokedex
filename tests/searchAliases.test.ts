import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  POKEMON_ALIAS_ENTRIES,
  findAliasMatches,
  getPokemonAliases,
  normalizeAliasText,
} from '../src/data/pokemonAliases.ts'
import {
  indexBattleRoster,
  searchBattleRoster,
} from '../src/lib/battleRosterSearch.ts'
import {
  hasPinyinMapping,
  matchPinyinScore,
  toPinyinFull,
  toPinyinInitials,
} from '../src/lib/pinyinMatch.ts'
import {
  getSpeciesForms,
  matchTextNormalized,
  matchesAbilityOnForm,
  searchPokemonForms,
} from '../src/lib/pokemonSearch.ts'
import type { BattleRosterDataset } from '../src/types/battle.ts'
import type { PokemonIndexItem } from '../src/types/pokemon.ts'

const DATA_DIR = path.resolve(process.cwd(), 'public/data')

const dexItems = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'pokedex-index.json'), 'utf8'),
) as PokemonIndexItem[]
const dexById = new Map<number, PokemonIndexItem>(dexItems.map((p) => [p.id, p]))

const abilitiesRaw = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'abilities.json'), 'utf8'),
) as Array<{ nameZh: string }>

const movesRaw = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'moves.json'), 'utf8'),
) as Array<{ nameZh: string; aliases?: string[] }>

const rosterData = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'battle-roster.json'), 'utf8'),
) as BattleRosterDataset
const indexedRoster = indexBattleRoster(rosterData.entries)

describe('离线拼音引擎（pinyinMatch）全量覆盖率与多音字精准度', () => {
  it('全量 1,025 只宝可梦、292 形态、318 特性、935 招式及全部俗称用字拼音覆盖率 100%', () => {
    const missing = new Set<string>()
    const checkText = (s?: string | null) => {
      if (!s) return
      for (const ch of s) {
        if (ch >= '\u4e00' && ch <= '\u9fff' && !hasPinyinMapping(ch)) {
          missing.add(ch)
        }
      }
    }

    assert.equal(dexItems.length, 1025)
    for (const p of dexItems) {
      checkText(p.nameZh)
      checkText(p.defaultFormName)
      checkText(p.originRegion)
      for (const t of p.types) checkText(t)
      for (const f of p.forms ?? []) checkText(f.name)
    }
    for (const ab of abilitiesRaw) checkText(ab.nameZh)
    for (const mv of movesRaw) {
      checkText(mv.nameZh)
      for (const al of mv.aliases ?? []) checkText(al)
    }
    for (const al of POKEMON_ALIAS_ENTRIES) checkText(al.alias)

    assert.deepEqual(
      Array.from(missing),
      [],
      `存在未覆盖拼音映射的汉字: ${Array.from(missing).join('')}`,
    )
  })

  it('首字母与全拼转换准确，正确处理特殊符号、全角字母与常见多音字语境', () => {
    assert.equal(toPinyinInitials('皮卡丘'), 'pkq')
    assert.equal(toPinyinFull('皮卡丘'), 'pikaqiu')
    assert.equal(toPinyinInitials('烈咬陆鲨'), 'lyls')
    assert.equal(toPinyinFull('烈咬陆鲨'), 'lieyaolusha')
    assert.equal(toPinyinInitials('班基拉斯'), 'bjls')
    assert.equal(toPinyinFull('班基拉斯'), 'banjilasi')
    assert.equal(toPinyinInitials('喷火龙'), 'phl')
    assert.equal(toPinyinFull('喷火龙'), 'penhuolong')
    assert.equal(toPinyinInitials('超级喷火龙X'), 'cjphlx')
    assert.equal(toPinyinInitials('谜拟Ｑ'), 'mnq')
    assert.equal(toPinyinInitials('厄诡椪'), 'egp')
    assert.equal(toPinyinFull('厄诡椪'), 'eguipeng')

    // 宝可梦语境多音字消歧
    assert.equal(toPinyinInitials('重泥挽马'), 'znwm')
    assert.equal(toPinyinInitials('三重攻击'), 'scgj')
    assert.equal(toPinyinInitials('长毛巨魔'), 'cmjm')
    assert.equal(toPinyinInitials('猫鼬探长'), 'mytz')
    assert.equal(toPinyinInitials('成长'), 'cz')
    assert.equal(toPinyinInitials('乐天河童'), 'ltht')
    assert.equal(toPinyinInitials('海神庄严交响乐'), 'hszyjxy')
    assert.equal(toPinyinInitials('子弹拳'), 'zdq')
    assert.equal(toPinyinInitials('弹跳'), 'tt')
    assert.equal(toPinyinInitials('绿毛虫'), 'lmc')
    assert.equal(toPinyinFull('绿毛虫'), 'lvmaochong')
    assert.equal(toPinyinInitials('呱呱泡蛙'), 'ggpw')
    assert.equal(toPinyinInitials('扒手猫'), 'psm')
    assert.equal(toPinyinInitials('穿著熊'), 'czx')
    assert.equal(toPinyinInitials('拳海参'), 'qhs')
    assert.equal(toPinyinInitials('饭匙蛇'), 'fcs')
    assert.equal(toPinyinFull('关都'), 'guandu')
    assert.equal(toPinyinFull('威吓'), 'weihe')
  })

  it('matchPinyinScore 精准打分、支持宽容备选读音，且绝不误扰非 ASCII 查询', () => {
    assert.equal(matchPinyinScore('pikaqiu', '皮卡丘'), 100)
    assert.equal(matchPinyinScore('pkq', '皮卡丘'), 95)
    assert.ok(matchPinyinScore('pika', '皮卡丘') >= 80)
    assert.ok(matchPinyinScore('pk', '皮卡丘') >= 70)
    assert.equal(matchPinyinScore('pikachu', '皮卡丘'), 0)

    // ü/u 与多音字宽容备选读音
    assert.equal(matchPinyinScore('lvmaochong', '绿毛虫'), 100)
    assert.equal(matchPinyinScore('lumaochong', '绿毛虫'), 100)
    assert.equal(matchPinyinScore('cmrt', '藏玛然特'), 95)
    assert.equal(matchPinyinScore('zmrt', '藏玛然特'), 95)
    assert.equal(matchPinyinScore('wh', '威吓'), 95)
    assert.equal(matchPinyinScore('wx', '威吓'), 95)

    // 纯中文、纯数字、日文与纯英文目标一律返回 0
    assert.equal(matchPinyinScore('皮卡丘', '皮卡丘'), 0)
    assert.equal(matchPinyinScore('0025', '皮卡丘'), 0)
    assert.equal(matchPinyinScore('ピカチュウ', '皮卡丘'), 0)
    assert.equal(matchPinyinScore('pikachu', 'Pikachu'), 0)
  })
})

describe('中文社区俗称与港台旧译名词典（pokemonAliases）完整性门禁', () => {
  it('收录量充足，全部 dexId、formKey 真实有效且与其他物种官译零冲突', () => {
    assert.ok(
      POKEMON_ALIAS_ENTRIES.length >= 300,
      `词典条目数不足: ${POKEMON_ALIAS_ENTRIES.length}`,
    )

    const officialNameToId = new Map<string, number>()
    for (const p of dexItems) {
      officialNameToId.set(normalizeAliasText(p.nameZh), p.id)
    }

    const dedup = new Set<string>()
    for (const entry of POKEMON_ALIAS_ENTRIES) {
      const species = dexById.get(entry.dexId)
      assert.ok(species, `无效 dexId: ${entry.dexId} (${entry.alias})`)

      if (entry.formKey && entry.formKey !== 'default') {
        const hasForm = (species.forms ?? []).some((f) => f.key === entry.formKey)
        assert.ok(
          hasForm,
          `无效 formKey: ${entry.dexId}:${entry.formKey} (${entry.alias})`,
        )
      }

      const norm = normalizeAliasText(entry.alias)
      assert.ok(norm.length > 0, `空别名: ${entry.dexId}`)

      const dedupKey = `${norm}|${entry.dexId}|${entry.formKey ?? ''}`
      assert.ok(!dedup.has(dedupKey), `重复别名条目: ${dedupKey}`)
      dedup.add(dedupKey)

      const conflictId = officialNameToId.get(norm)
      assert.ok(
        conflictId === undefined || conflictId === entry.dexId,
        `别名「${entry.alias}」(#${entry.dexId}) 与 #${conflictId} 官译重名冲突`,
      )
    }
  })

  it('getPokemonAliases 与 findAliasMatches 精确映射形态级与物种级俗称', () => {
    assert.ok(getPokemonAliases(248).includes('老班'))
    assert.ok(getPokemonAliases(892).includes('恶熊'))
    assert.ok(getPokemonAliases(892, 'rapid-strike').includes('水熊'))
    assert.ok(!getPokemonAliases(892, 'rapid-strike').includes('恶熊'))
    assert.ok(getPokemonAliases(6, 'mega-x').includes('老喷X'))
    assert.ok(getPokemonAliases(898, 'shadow').includes('黑马王'))
    assert.ok(getPokemonAliases(898, 'ice').includes('白马王'))

    const waterBear = findAliasMatches('水熊')
    assert.equal(waterBear[0]?.dexId, 892)
    assert.equal(waterBear[0]?.formKey, 'rapid-strike')

    const tradMatch = findAliasMatches('吸盤魔偶')
    assert.equal(tradMatch[0]?.dexId, 122)
  })
})

describe('全图鉴搜索引擎（searchPokemonForms）俗称、旧译、拼音与回归测试', () => {
  const topHit = (q: string) => searchPokemonForms(dexItems, q, { limit: 8 })[0]

  it('社区高频俗称与多形态外号精准命中首位', () => {
    const cases: Array<[query: string, expectedId: number, expectedFormKey?: string]> = [
      ['老班', 248, 'default'],
      ['地龙', 445, 'default'],
      ['土猫', 645, 'default'],
      ['灵兽土猫', 645, 'therian'],
      ['水熊', 892, 'rapid-strike'],
      ['恶熊', 892, 'default'],
      ['老喷', 6, 'default'],
      ['老喷X', 6, 'mega-x'],
      ['老喷Y', 6, 'mega-y'],
      ['盾菇', 591, 'default'],
      ['火隼', 663, 'default'],
      ['家门鸟', 663, 'default'],
      ['鬼剑', 681, 'default'],
      ['草钢', 598, 'default'],
      ['洗衣机', 479, 'wash'],
      ['微波炉', 479, 'heat'],
      ['电鬼', 479, 'default'],
      ['肥大', 149, 'default'],
      ['螳螂', 212, 'default'],
      ['黑马王', 898, 'shadow'],
      ['白马王', 898, 'ice'],
      ['多龙', 887, 'default'],
      ['剑狗', 888, 'default'],
      ['盾狗', 889, 'default'],
      ['面具鬼', 1017, 'default'],
      ['水椪', 1017, 'wellspring-mask'],
      ['龟龟', 1024, 'default'],
      ['发姐', 987, 'default'],
      ['黄金人', 1000, 'default'],
      ['大鲶鱼', 977, 'default'],
      ['寿司', 978, 'default'],
      ['血月熊', 901, 'bloodmoon'],
      ['钢鸦', 823, 'default'],
      ['忍蛙', 658, 'default'],
      ['智蛙', 658, 'battle-bond'],
    ]

    for (const [q, expectedId, expectedFormKey] of cases) {
      const hit = topHit(q)
      assert.ok(hit, `搜索「${q}」未返回结果`)
      assert.equal(hit.entry.id, expectedId, `搜索「${q}」首位应为 #${expectedId}，实得 #${hit.entry.id} ${hit.entry.displayName}`)
      if (expectedFormKey) {
        assert.equal(
          hit.entry.formKey,
          expectedFormKey,
          `搜索「${q}」首位形态应为 ${expectedFormKey}，实得 ${hit.entry.formKey}`,
        )
      }
    }

    // 验证“水熊”和“恶熊”严格互斥，不互相串形态
    const waterBearList = searchPokemonForms(dexItems, '水熊', { limit: 8 })
    assert.ok(waterBearList.every((m) => !(m.entry.id === 892 && m.entry.isDefault)))
    const darkBearList = searchPokemonForms(dexItems, '恶熊', { limit: 8 })
    assert.ok(darkBearList.every((m) => !(m.entry.id === 892 && m.entry.formKey === 'rapid-strike')))
  })

  it('港台旧译名与繁体输入精准命中首位', () => {
    const cases: Array<[query: string, expectedId: number]> = [
      ['比雕', 18],
      ['吸盘魔偶', 122],
      ['超能女皇', 282],
      ['乘龙', 131],
      ['烈空坐', 384],
      ['裂空座', 384],
      ['古拉顿', 383],
      ['海皇牙', 382],
      ['呆河马', 80],
      ['血翼飞龙', 373],
      ['谜拟丘', 778],
      ['谜拟Q', 778],
      ['比卡超', 25],
      ['启暴龙', 149],
      ['3D龙', 137],
      ['胡说树', 185],
      ['穿着熊', 760],
      ['老噴', 6],
      ['洗衣機', 479],
      ['乘龍', 131],
      ['吸盤魔偶', 122],
      ['惡熊', 892],
      ['靈獸土貓', 645],
    ]

    for (const [q, expectedId] of cases) {
      const hit = topHit(q)
      assert.ok(hit, `搜索旧译「${q}」未返回结果`)
      assert.equal(hit.entry.id, expectedId, `搜索旧译「${q}」首位应为 #${expectedId}，实得 #${hit.entry.id} ${hit.entry.displayName}`)
    }
  })

  it('拼音首字母与全拼秒搜精准命中首位', () => {
    const cases: Array<[query: string, expectedId: number, expectedFormKey?: string]> = [
      ['pkq', 25, 'default'],
      ['pikaqiu', 25, 'default'],
      ['lyls', 445, 'default'],
      ['lieyaolusha', 445, 'default'],
      ['bjls', 248, 'default'],
      ['phl', 6, 'default'],
      ['cjphlx', 6, 'mega-x'],
      ['mnq', 778, 'default'],
      ['egp', 1017, 'default'],
      ['lmc', 10, 'default'],
      ['lumaochong', 10, 'default'],
      ['laoban', 248, 'default'],
      ['xyj', 479, 'wash'],
      ['cmrt', 889, 'default'],
      ['zmrt', 889, 'default'],
    ]

    for (const [q, expectedId, expectedFormKey] of cases) {
      const hit = topHit(q)
      assert.ok(hit, `拼音搜索「${q}」未返回结果`)
      assert.equal(hit.entry.id, expectedId, `拼音搜索「${q}」首位应为 #${expectedId}，实得 #${hit.entry.id} ${hit.entry.displayName}`)
      if (expectedFormKey) {
        assert.equal(hit.entry.formKey, expectedFormKey, `拼音搜索「${q}」形态应为 ${expectedFormKey}，实得 ${hit.entry.formKey}`)
      }
    }
  })

  it('不破坏原有英文名、日文名、slug、编号、形态正名与排序优先级', () => {
    const regressionCases: Array<[query: string, expectedId: number, expectedFormKey?: string]> = [
      ['Pikachu', 25, 'default'],
      ['Charizard', 6, 'default'],
      ['Garchomp', 445, 'default'],
      ['Mew', 151, 'default'],
      ['mega charizard x', 6, 'mega-x'],
      ['alolan vulpix', 37, 'alola'],
      ['ピカチュウ', 25, 'default'],
      ['リザードン', 6, 'default'],
      ['ガブリアス', 445, 'default'],
      ['25', 25, 'default'],
      ['0025', 25, 'default'],
      ['#0445', 445, 'default'],
      ['超级喷火龙X', 6, 'mega-x'],
      ['阿罗拉九尾', 38, 'alola'],
    ]

    for (const [q, expectedId, expectedFormKey] of regressionCases) {
      const hit = topHit(q)
      assert.ok(hit, `回归测试「${q}」未返回结果`)
      assert.equal(hit.entry.id, expectedId, `回归测试「${q}」首位应为 #${expectedId}，实得 #${hit.entry.id} ${hit.entry.displayName}`)
      if (expectedFormKey) {
        assert.equal(hit.entry.formKey, expectedFormKey)
      }
    }

    // 精确匹配（Mew）的得分严格优于拼音匹配
    const mewRes = searchPokemonForms(dexItems, 'Mew', { limit: 5 })
    assert.equal(mewRes[0]?.entry.id, 151)
    assert.ok(mewRes[0].score <= 1)

    // 通用文本与特性筛选兼容拼音首字母
    assert.equal(matchTextNormalized('烈咬陆鲨', 'lyls'), true)
    assert.equal(matchTextNormalized('威吓', 'wx'), true)
    assert.equal(matchTextNormalized('威吓', 'wh'), true)
    const incineroar = getSpeciesForms(dexById.get(727)!)[0]
    assert.equal(matchesAbilityOnForm(incineroar.abilities, 'wx', 'hidden').matched, true)
    assert.equal(matchesAbilityOnForm(incineroar.abilities, '威吓', 'hidden', true).matched, true)
    assert.equal(matchesAbilityOnForm(incineroar.abilities, 'wx', 'hidden', true).matched, false)
  })
})

describe('冠军配队搜索引擎（battleRosterSearch）俗称、旧译与拼音秒搜', () => {
  const topRoster = (q: string) => searchBattleRoster(indexedRoster, q, 10)[0]

  it('在 battle-roster.json 全量形态库中精准命中俗称、旧译、拼音与原编号', () => {
    const cases: Array<[query: string, expectedId: number, expectedFormKey?: string]> = [
      ['老班', 248, 'default'],
      ['地龙', 445, 'default'],
      ['土猫', 645, 'default'],
      ['灵兽土猫', 645, 'therian'],
      ['水熊', 892, 'rapid-strike'],
      ['恶熊', 892, 'default'],
      ['老喷X', 6, 'mega-x'],
      ['盾菇', 591, 'default'],
      ['火隼', 663, 'default'],
      ['洗衣机', 479, 'wash'],
      ['黑马王', 898, 'shadow'],
      ['白马王', 898, 'ice'],
      ['血月熊', 901, 'bloodmoon'],
      ['比雕', 18, 'default'],
      ['吸盘魔偶', 122, 'default'],
      ['超能女皇', 282, 'default'],
      ['乘龙', 131, 'default'],
      ['裂空座', 384, 'default'],
      ['pkq', 25, 'default'],
      ['pikaqiu', 25, 'default'],
      ['lyls', 445, 'default'],
      ['bjls', 248, 'default'],
      ['phl', 6, 'default'],
      ['cjphlx', 6, 'mega-x'],
      ['laoban', 248, 'default'],
      ['xyj', 479, 'wash'],
      ['0445', 445, 'default'],
      ['喷火龙', 6, 'default'],
    ]

    for (const [q, expectedId, expectedFormKey] of cases) {
      const hit = topRoster(q)
      assert.ok(hit, `配队搜索「${q}」未返回结果`)
      assert.equal(hit.id, expectedId, `配队搜索「${q}」首位应为 #${expectedId}，实得 #${hit.id} ${hit.speciesName}`)
      if (expectedFormKey) {
        assert.equal(hit.formKey, expectedFormKey, `配队搜索「${q}」形态应为 ${expectedFormKey}，实得 ${hit.formKey}`)
      }
    }
  })
})
