import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  GAME_VERSIONS,
  GAME_VERSION_MAP,
  getGameVersionById,
  getGameVersionPairIds,
  getGameVersionsByGen,
  getGameVersionsByPairId,
  matchesAvailabilityVersion,
  type RegionalDexDataset,
  type VersionExclusivesDataset,
} from '../src/data/gameVersions.ts'

interface PokedexIndexEntry {
  id: number
  nameZh: string
  regionalDex?: Record<string, string>
  forms?: Array<{ key: string; name: string }>
}

const ROOT = process.cwd()
const POKEDEX_INDEX_PATH = path.resolve(ROOT, 'public/data/pokedex-index.json')
const REGIONAL_DEXES_PATH = path.resolve(ROOT, 'public/data/regional-dexes.json')
const VERSION_EXCLUSIVES_PATH = path.resolve(ROOT, 'public/data/version-exclusives.json')

const pokedexIndex = JSON.parse(fs.readFileSync(POKEDEX_INDEX_PATH, 'utf8')) as PokedexIndexEntry[]
const regionalDexRaw = fs.readFileSync(REGIONAL_DEXES_PATH, 'utf8')
const versionExclusivesRaw = fs.readFileSync(VERSION_EXCLUSIVES_PATH, 'utf8')

const regionalDexData = JSON.parse(regionalDexRaw) as RegionalDexDataset
const versionExclusivesData = JSON.parse(versionExclusivesRaw) as VersionExclusivesDataset

const pokemonById = new Map<number, PokedexIndexEntry>(pokedexIndex.map((p) => [p.id, p]))
const validFormsById = new Map<number, Set<string>>(
  pokedexIndex.map((p) => [p.id, new Set((p.forms ?? []).map((f) => f.key))]),
)

const FORBIDDEN_TEMPLATE_RE = /\{\{|\}\}|\[\[|\]\]|-\{|\}-/
const FORBIDDEN_TRAD_RE = /[寶夢圖鑑編號豐緣奧眾羅鎧島異藍關雙單態擊連條紋樣頭蓋龍戰護鋼鐵蝦揮擲蕩葉惡飛貓馬電風蟲鳥獸龜鶴鱗蔥遊蒼響瑪圓絲蠍頓飄鴨錄傳說與僅為點過進還獲參團體極險貼紙兌換]/

function collectStrings(node: unknown, acc: string[] = []): string[] {
  if (typeof node === 'string') {
    acc.push(node)
  } else if (Array.isArray(node)) {
    for (const item of node) collectStrings(item, acc)
  } else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      acc.push(k)
      collectStrings(v, acc)
    }
  }
  return acc
}

describe('public/data/regional-dexes.json 全世代官方地区图鉴总表校验', () => {
  it('顶层元数据齐全、无模板脏串且无繁体字符残留', () => {
    assert.ok(regionalDexData.generatedAt, '缺少 generatedAt')
    assert.equal(regionalDexData.source, '52poke-wiki')
    assert.ok(Array.isArray(regionalDexData.dexes) && regionalDexData.dexes.length >= 20)

    const allStrings = collectStrings(regionalDexData)
    for (const s of allStrings) {
      assert.ok(!FORBIDDEN_TEMPLATE_RE.test(s), `regional-dexes.json 含模板脏串: ${s}`)
      assert.ok(!FORBIDDEN_TRAD_RE.test(s), `regional-dexes.json 含繁体字符: ${s}`)
    }
  })

  it('全部核心地区图鉴条数精准、编号严格连续递增且不撞号不漏号', () => {
    const dexById = new Map(regionalDexData.dexes.map((d) => [d.id, d]))
    assert.equal(dexById.size, regionalDexData.dexes.length, '存在重复的地区图鉴 id')

    const expectedRanges: Record<string, [number, number]> = {
      paldea: [1, 400],
      kitakami: [1, 200],
      blueberry: [1, 243],
      lumiose: [1, 232],
      hyperspace: [1, 132],
      hisui: [1, 242],
      galar: [1, 400],
      'isle-of-armor': [1, 211],
      'crown-tundra': [1, 210],
      'kanto-lgpe': [1, 153],
      'alola-usum': [1, 403],
      'alola-sm': [1, 302],
      'hoenn-oras': [1, 211],
      'kalos-central': [1, 153],
      'kalos-coastal': [1, 153],
      'kalos-mountain': [1, 151],
      'unova-b2w2': [0, 300],
      'unova-bw': [0, 155],
      'johto-hgss': [1, 256],
      'sinnoh-pt': [1, 210],
      'sinnoh-bdsp': [1, 151],
      'hoenn-rse': [1, 202],
      'johto-gsc': [1, 251],
      kanto: [1, 151],
    }

    for (const [dexId, [start, end]] of Object.entries(expectedRanges)) {
      const dex = dexById.get(dexId)
      assert.ok(dex, `缺少地区图鉴: ${dexId}`)
      const expectedLen = end - start + 1
      assert.equal(dex.totalCount, expectedLen, `${dexId} totalCount 异常`)
      assert.equal(dex.entries.length, expectedLen, `${dexId} entries.length 异常`)

      for (let i = 0; i < dex.entries.length; i++) {
        assert.equal(
          dex.entries[i].dexNumber,
          start + i,
          `${dexId} 第 ${i} 项编号不连续或撞号：期望 ${start + i}，实际 ${dex.entries[i].dexNumber}`,
        )
      }
    }

    // 关键形态与边界宝可梦精准 spot-check
    const paldea = dexById.get('paldea')!
    assert.equal(paldea.entries[0].pokemonId, 906) // #001 新叶喵
    assert.equal(paldea.entries[399].pokemonId, 1008) // #400 密勒顿
    assert.deepEqual(paldea.entries[52], { dexNumber: 53, pokemonId: 194, formKey: 'paldea' })
    assert.deepEqual(paldea.entries[222], {
      dexNumber: 223,
      pokemonId: 128,
      formKey: 'paldea-combat-breed',
    })

    const kitakami = dexById.get('kitakami')!
    assert.deepEqual(kitakami.entries[193], {
      dexNumber: 194,
      pokemonId: 550,
      formKey: 'white-striped',
    })
    assert.deepEqual(kitakami.entries[195], {
      dexNumber: 196,
      pokemonId: 901,
      formKey: 'bloodmoon',
    })
    assert.equal(kitakami.entries[199].pokemonId, 1017) // #200 厄诡椪

    const blueberry = dexById.get('blueberry')!
    assert.ok(blueberry.totalCount >= 240)
    assert.equal(blueberry.entries[240].pokemonId, 1009) // #241 波荡水
    assert.equal(blueberry.entries[241].pokemonId, 1010) // #242 铁斑叶
    assert.equal(blueberry.entries[242].pokemonId, 1025) // #243 桃歹郎

    const hisui = dexById.get('hisui')!
    assert.deepEqual(hisui.entries[2], { dexNumber: 3, pokemonId: 724, formKey: 'hisui' })
    assert.deepEqual(hisui.entries[201], { dexNumber: 202, pokemonId: 215, formKey: 'hisui' })
    assert.equal(hisui.entries[241].pokemonId, 491) // #242 达克莱伊

    const crownTundra = dexById.get('crown-tundra')!
    assert.deepEqual(crownTundra.entries[103], {
      dexNumber: 104,
      pokemonId: 555,
      formKey: 'galar-standard',
    })
    assert.equal(crownTundra.entries[209].pokemonId, 898) // #210 蕾冠王

    const isleOfArmor = dexById.get('isle-of-armor')!
    assert.deepEqual(isleOfArmor.entries[0], { dexNumber: 1, pokemonId: 79, formKey: 'galar' })
    assert.equal(isleOfArmor.entries[100].pokemonId, 892) // #101 武道熊师（去重不撞号）
  })

  it('全量地区图鉴条目的 pokemonId 与 formKey 100% 命中 pokedex-index.json', () => {
    let totalEntries = 0
    let formEntries = 0
    for (const dex of regionalDexData.dexes) {
      assert.ok(dex.gen >= 1 && dex.gen <= 9, `${dex.id} gen 非法: ${dex.gen}`)
      assert.ok(dex.name && dex.region, `${dex.id} 缺少名称或大区`)
      assert.ok(dex.gameVersionIds.length > 0, `${dex.id} 缺少 gameVersionIds`)

      for (const entry of dex.entries) {
        totalEntries++
        assert.ok(
          entry.pokemonId >= 1 && entry.pokemonId <= 1025 && pokemonById.has(entry.pokemonId),
          `${dex.id} #${entry.dexNumber} pokemonId 非法: ${entry.pokemonId}`,
        )
        if (entry.formKey !== undefined) {
          formEntries++
          const validForms = validFormsById.get(entry.pokemonId)!
          assert.ok(
            validForms.has(entry.formKey),
            `${dex.id} #${entry.dexNumber} (pid=${entry.pokemonId}) formKey 未命中: ${entry.formKey}`,
          )
        }
      }
    }
    assert.ok(totalEntries > 5000, `总地区图鉴条目过少: ${totalEntries}`)
    assert.ok(formEntries >= 90, `特定形态标注条目异常偏少: ${formEntries}`)
  })
})

describe('public/data/version-exclusives.json 双版本限定宝可梦对照校验', () => {
  it('文件体积处于合理范围、覆盖 1–9 世代全部 20 组对照且无脏串/繁体', () => {
    const sizeBytes = Buffer.byteLength(versionExclusivesRaw, 'utf8')
    assert.ok(
      sizeBytes >= 30 * 1024 && sizeBytes <= 90 * 1024,
      `version-exclusives.json 体积异常: ${sizeBytes} bytes`,
    )
    assert.ok(versionExclusivesData.generatedAt)
    assert.equal(versionExclusivesData.source, '52poke-wiki')

    const expectedPairIds = [
      'sv',
      'sv-teal',
      'sv-indigo',
      'swsh',
      'swsh-ioa',
      'swsh-ct',
      'bdsp',
      'lgpe',
      'usum',
      'sm',
      'oras',
      'xy',
      'b2w2',
      'bw',
      'hgss',
      'dp',
      'frlg',
      'rs',
      'gs',
      'rgby',
    ]
    const actualIds = versionExclusivesData.pairs.map((p) => p.id)
    assert.deepEqual(actualIds, expectedPairIds)

    const allStrings = collectStrings(versionExclusivesData)
    for (const s of allStrings) {
      assert.ok(!FORBIDDEN_TEMPLATE_RE.test(s), `version-exclusives.json 含模板脏串: ${s}`)
      assert.ok(!FORBIDDEN_TRAD_RE.test(s), `version-exclusives.json 含繁体字符: ${s}`)
    }
  })

  it('全量限定条目的 pokemonId / formKey / dexId 100% 外键命中且同版本无重复', () => {
    const dexIdSet = new Set(regionalDexData.dexes.map((d) => d.id))
    let totalRecords = 0

    for (const pair of versionExclusivesData.pairs) {
      assert.ok(dexIdSet.has(pair.dexId), `pair ${pair.id} 的 dexId=${pair.dexId} 不存在`)
      assert.ok(pair.versions.length >= 2 && pair.versions.length <= 4)

      for (const ver of pair.versions) {
        const list = pair.exclusivesByVersion[ver.id]
        assert.ok(Array.isArray(list) && list.length > 0, `pair ${pair.id}.${ver.id} 限定列表为空`)
        assert.match(ver.color, /^#[0-9a-fA-F]{6}$/, `${pair.id}.${ver.id} 颜色格式非法`)

        const seen = new Set<string>()
        for (const item of list) {
          totalRecords++
          assert.ok(
            item.pokemonId >= 1 && item.pokemonId <= 1025 && pokemonById.has(item.pokemonId),
            `${pair.id}.${ver.id} pokemonId 非法: ${item.pokemonId}`,
          )
          if (item.formKey !== undefined) {
            const validForms = validFormsById.get(item.pokemonId)!
            assert.ok(
              validForms.has(item.formKey),
              `${pair.id}.${ver.id} (pid=${item.pokemonId}) formKey 未命中: ${item.formKey}`,
            )
          }
          const dedupKey = `${item.pokemonId}:${item.formKey ?? ''}`
          assert.ok(!seen.has(dedupKey), `${pair.id}.${ver.id} 出现重复条目: ${dedupKey}`)
          seen.add(dedupKey)
        }
      }
    }
    assert.ok(totalRecords >= 950, `版本限定总记录数偏少: ${totalRecords}`)
  })

  it('朱/紫（本体+碧之假面+蓝之圆盘）与剑/盾、BDSP、LGPE、USUM、XY、B2W2、BW 核心限定精准无误', () => {
    const pairById = new Map(versionExclusivesData.pairs.map((p) => [p.id, p]))
    const hasEntry = (pairId: string, versionId: string, pokemonId: number, formKey?: string) => {
      const list = pairById.get(pairId)!.exclusivesByVersion[versionId]
      return list.some(
        (e) => e.pokemonId === pokemonId && (formKey === undefined || e.formKey === formKey),
      )
    }

    // 朱 / 紫本体
    for (const pid of [246, 633, 936, 984, 987, 1005, 1007, 1009]) {
      assert.ok(hasEntry('sv', 'scarlet', pid), `朱本体应包含 #${pid}`)
      assert.ok(!hasEntry('sv', 'violet', pid), `紫本体不应包含 #${pid}`)
    }
    assert.ok(hasEntry('sv', 'scarlet', 128, 'paldea-blaze-breed'))
    for (const pid of [371, 885, 937, 990, 991, 1006, 1008, 1010]) {
      assert.ok(hasEntry('sv', 'violet', pid), `紫本体应包含 #${pid}`)
      assert.ok(!hasEntry('sv', 'scarlet', pid), `朱本体不应包含 #${pid}`)
    }
    assert.ok(hasEntry('sv', 'violet', 128, 'paldea-aqua-breed'))

    // 碧之假面 & 蓝之圆盘
    assert.ok(hasEntry('sv-teal', 'scarlet', 207) && hasEntry('sv-teal', 'scarlet', 845))
    assert.ok(hasEntry('sv-teal', 'violet', 190) && hasEntry('sv-teal', 'violet', 877))
    assert.ok(hasEntry('sv-indigo', 'scarlet', 37, 'alola'))
    assert.ok(hasEntry('sv-indigo', 'scarlet', 1020) && hasEntry('sv-indigo', 'scarlet', 1021))
    assert.ok(hasEntry('sv-indigo', 'violet', 27, 'alola'))
    assert.ok(hasEntry('sv-indigo', 'violet', 1022) && hasEntry('sv-indigo', 'violet', 1023))

    // 剑 / 盾（本体 + 铠岛 + 雪原，含 791/792 竖线修复校验）
    assert.ok(hasEntry('swsh', 'sword', 83, 'galar'))
    assert.ok(hasEntry('swsh', 'sword', 555, 'galar-standard'))
    assert.ok(hasEntry('swsh', 'sword', 841) && hasEntry('swsh', 'sword', 888))
    assert.ok(hasEntry('swsh', 'shield', 77, 'galar'))
    assert.ok(hasEntry('swsh', 'shield', 222, 'galar'))
    assert.ok(hasEntry('swsh', 'shield', 842) && hasEntry('swsh', 'shield', 889))
    assert.ok(hasEntry('swsh-ioa', 'sword', 127) && hasEntry('swsh-ioa', 'shield', 214))
    assert.ok(hasEntry('swsh-ct', 'sword', 791) && hasEntry('swsh-ct', 'shield', 792))

    // BDSP / LGPE / USUM / XY / B2W2 / BW
    assert.ok(hasEntry('bdsp', 'brilliant-diamond', 483) && hasEntry('bdsp', 'shining-pearl', 484))
    assert.ok(hasEntry('lgpe', 'lets-go-pikachu', 25, 'starter'))
    assert.ok(hasEntry('lgpe', 'lets-go-eevee', 133, 'starter'))
    assert.ok(hasEntry('usum', 'ultra-sun', 800, 'dusk'))
    assert.ok(hasEntry('usum', 'ultra-sun', 105, 'alola'))
    assert.ok(hasEntry('usum', 'ultra-moon', 800, 'dawn'))
    assert.ok(hasEntry('usum', 'ultra-moon', 20, 'alola'))
    assert.ok(hasEntry('usum', 'ultra-moon', 550, 'blue-striped'))
    assert.ok(hasEntry('xy', 'x', 6, 'mega-x') && hasEntry('xy', 'y', 6, 'mega-y'))
    assert.ok(hasEntry('b2w2', 'black-2', 646, 'black') && hasEntry('b2w2', 'white-2', 646, 'white'))
    const whiteForestEntry = pairById
      .get('bw')!
      .exclusivesByVersion['white'].find((e) => e.pokemonId === 16)
    assert.equal(whiteForestEntry?.note, '白森林限定')
  })
})

describe('src/data/gameVersions.ts 游玩版本元数据与跨数据双向外键校验', () => {
  it('覆盖 1–9 世代全部主线及传说版本，ID 唯一且查询函数工作准确', () => {
    assert.equal(GAME_VERSIONS.length, 39)
    assert.equal(GAME_VERSION_MAP.size, GAME_VERSIONS.length)

    for (let gen = 1; gen <= 9; gen++) {
      const list = getGameVersionsByGen(gen)
      assert.ok(list.length >= 3, `第 ${gen} 世代版本数量异常: ${list.length}`)
      for (const v of list) {
        assert.equal(v.gen, gen)
        assert.equal(getGameVersionById(v.id), v)
        assert.match(v.accentColor, /^#[0-9a-fA-F]{6}$/)
        assert.ok(v.availabilityKeywords.length > 0)
      }
    }

    assert.equal(getGameVersionById('non-existent'), undefined)
    assert.equal(getGameVersionById(null), undefined)

    const scarlet = getGameVersionById('scarlet')!
    assert.equal(scarlet.counterpartVersionId, 'violet')
    assert.deepEqual(getGameVersionPairIds(scarlet), ['sv', 'sv-teal', 'sv-indigo'])
    assert.deepEqual(
      getGameVersionsByPairId('sv-indigo').map((v) => v.id),
      ['scarlet', 'violet'],
    )
  })

  it('GAME_VERSIONS 与 regional-dexes.json、version-exclusives.json 双向外键 100% 闭环', () => {
    const dexIdSet = new Set(regionalDexData.dexes.map((d) => d.id))
    const pairById = new Map(versionExclusivesData.pairs.map((p) => [p.id, p]))

    // 正向：gameVersions -> regional-dexes & version-exclusives
    for (const v of GAME_VERSIONS) {
      assert.ok(v.dexIds.length > 0, `版本 ${v.id} 缺少 dexIds`)
      for (const dexId of v.dexIds) {
        assert.ok(dexIdSet.has(dexId), `版本 ${v.id} 引用了不存在的 dexId: ${dexId}`)
      }
      for (const pairId of getGameVersionPairIds(v)) {
        const pair = pairById.get(pairId)
        assert.ok(pair, `版本 ${v.id} 引用了不存在的 pairId: ${pairId}`)
        assert.ok(
          pair.versions.some((pv) => pv.id === v.id),
          `版本 ${v.id} 不在 pair ${pairId} 的 versions 中`,
        )
      }
      if (v.counterpartVersionId) {
        assert.ok(
          GAME_VERSION_MAP.has(v.counterpartVersionId),
          `版本 ${v.id} 的 counterpartVersionId=${v.counterpartVersionId} 不存在`,
        )
      }
    }

    // 反向：regional-dexes & version-exclusives -> gameVersions
    for (const dex of regionalDexData.dexes) {
      for (const vid of dex.gameVersionIds) {
        assert.ok(GAME_VERSION_MAP.has(vid), `地区图鉴 ${dex.id} 引用了未知版本: ${vid}`)
      }
    }
    for (const pair of versionExclusivesData.pairs) {
      for (const pv of pair.versions) {
        assert.ok(GAME_VERSION_MAP.has(pv.id), `版本对照 ${pair.id} 引用了未知版本: ${pv.id}`)
      }
    }
  })

  it('matchesAvailabilityVersion 精确匹配详情页分布版本且防跨版本误命中', () => {
    const scarlet = getGameVersionById('scarlet')!
    const violet = getGameVersionById('violet')!
    const black = getGameVersionById('black')!
    const black2 = getGameVersionById('black-2')!
    const red = getGameVersionById('red')!
    const ruby = getGameVersionById('ruby')!
    const lgp = getGameVersionById('lets-go-pikachu')!
    const lge = getGameVersionById('lets-go-eevee')!
    const pla = getGameVersionById('legends-arceus')!

    // 词元边界防护
    assert.equal(matchesAvailabilityVersion('黑2 白2', black, 5), false)
    assert.equal(matchesAvailabilityVersion('黑2 白2', black2, 5), true)
    assert.equal(matchesAvailabilityVersion('黑 白 黑2 白2', black, 5), true)
    assert.equal(matchesAvailabilityVersion('红宝石 蓝宝石 绿宝石', red), false)
    assert.equal(matchesAvailabilityVersion('红宝石 蓝宝石 绿宝石', ruby, 3), true)
    assert.equal(matchesAvailabilityVersion("Let's Go！伊布", lgp, 7), false)
    assert.equal(matchesAvailabilityVersion("Let's Go！皮卡丘／伊布", lgp, 7), true)
    assert.equal(matchesAvailabilityVersion("Let's Go！皮卡丘／伊布", lge, 7), true)
    assert.equal(matchesAvailabilityVersion('传说 阿尔宙斯', pla, 8), true)
    assert.equal(matchesAvailabilityVersion('朱／紫', scarlet, 9), true)
    assert.equal(matchesAvailabilityVersion('朱／紫', violet, 9), true)

    // 抽检真实离线详情文件（#0001 妙蛙种子 / #0888 苍响 / #0906 新叶喵 / #1007 故勒顿）
    const sword = getGameVersionById('sword')!
    const shield = getGameVersionById('shield')!

    const bulbasaur = JSON.parse(
      fs.readFileSync(path.resolve(ROOT, 'public/data/pokemon/0001.json'), 'utf8'),
    ) as { distributions?: { availabilityByGen?: Array<{ gen: number; rows: Array<{ versions: string }> }> } }
    const bulbaGen1 = bulbasaur.distributions?.availabilityByGen?.find((g) => g.gen === 1)
    assert.ok(bulbaGen1 && bulbaGen1.rows.some((r) => matchesAvailabilityVersion(r.versions, red, 1)))
    assert.ok(!bulbaGen1!.rows.some((r) => matchesAvailabilityVersion(r.versions, ruby, 1)))

    const isRegularObtainRow = (r: { location?: string; method?: string }) =>
      Boolean((r.location && r.location.trim()) || (r.method && r.method.trim()))

    const zacian = JSON.parse(
      fs.readFileSync(path.resolve(ROOT, 'public/data/pokemon/0888.json'), 'utf8'),
    ) as { distributions?: { availabilityByGen?: Array<{ gen: number; rows: Array<{ versions: string; location?: string; method?: string }> }> } }
    const zacianGen8 = zacian.distributions?.availabilityByGen?.find((g) => g.gen === 8)
    assert.ok(zacianGen8 && zacianGen8.rows.length > 0)
    assert.ok(zacianGen8.rows.some((r) => isRegularObtainRow(r) && matchesAvailabilityVersion(r.versions, sword, 8)))
    // 排除纯跨列活动/暂无获得提示行后，盾版不应存在苍响的常规获取行
    assert.ok(!zacianGen8.rows.some((r) => isRegularObtainRow(r) && matchesAvailabilityVersion(r.versions, shield, 8)))

    const sprigatito = JSON.parse(
      fs.readFileSync(path.resolve(ROOT, 'public/data/pokemon/0906.json'), 'utf8'),
    ) as { distributions?: { availabilityByGen?: Array<{ gen: number; rows: Array<{ versions: string }> }> } }
    const sprigGen9 = sprigatito.distributions?.availabilityByGen?.find((g) => g.gen === 9)
    assert.ok(sprigGen9 && sprigGen9.rows.some((r) => matchesAvailabilityVersion(r.versions, scarlet, 9)))
    assert.ok(sprigGen9 && sprigGen9.rows.some((r) => matchesAvailabilityVersion(r.versions, violet, 9)))

    const koraidon = JSON.parse(
      fs.readFileSync(path.resolve(ROOT, 'public/data/pokemon/1007.json'), 'utf8'),
    ) as { distributions?: { availabilityByGen?: Array<{ gen: number; rows: Array<{ versions: string; location?: string; method?: string }> }> } }
    const koraidonGen9 = koraidon.distributions?.availabilityByGen?.find((g) => g.gen === 9)
    assert.ok(koraidonGen9 && koraidonGen9.rows.length > 0)
    assert.ok(koraidonGen9.rows.some((r) => isRegularObtainRow(r) && matchesAvailabilityVersion(r.versions, scarlet, 9)))
    // 排除纯跨列活动/暂无获得提示行后，紫版不应存在故勒顿的常规获取行
    assert.ok(!koraidonGen9.rows.some((r) => isRegularObtainRow(r) && matchesAvailabilityVersion(r.versions, violet, 9)))

    // #0025 皮卡丘 Gen 1–9 全世代获得方式完整性回归（修复 td.hide 漏行后不得缺失任何世代）
    const pikachu = JSON.parse(
      fs.readFileSync(path.resolve(ROOT, 'public/data/pokemon/0025.json'), 'utf8'),
    ) as { distributions?: { availabilityByGen?: Array<{ gen: number; rows: Array<{ versions: string; locSpans?: unknown[] }> }> } }
    const pikaGens = (pikachu.distributions?.availabilityByGen ?? []).map((g) => g.gen).sort((a, b) => a - b)
    assert.deepEqual(pikaGens, [1, 2, 3, 4, 5, 6, 7, 8, 9])
    const pikaTotalRows = (pikachu.distributions?.availabilityByGen ?? []).reduce((s, g) => s + g.rows.length, 0)
    assert.ok(pikaTotalRows >= 40, `皮卡丘 Gen 1–9 获得方式总行数应 >= 40，实际=${pikaTotalRows}`)
  })

  it('pokedex-index.json 与 pokemon/*.json 地区图鉴字段与官方总表严格同步且零阿罗拉粘连脏键', () => {
    const dirtyRe = /#|\d{2,}|美乐美乐|阿卡拉|乌拉乌拉|波尼/
    const allKeys = new Set<string>()
    for (const p of pokedexIndex) {
      const rmap = p.regionalDex ?? {}
      assert.ok(Object.keys(rmap).length > 0, `#${p.id} ${p.nameZh} 缺少 regionalDex`)
      for (const [k, v] of Object.entries(rmap)) {
        allKeys.add(k)
        assert.ok(!dirtyRe.test(k), `#${p.id} regionalDex 存在脏键: ${k}`)
        assert.match(v, /^#\d{3,4}$/, `#${p.id} regionalDex 编号格式异常: ${k}=${v}`)
      }
    }
    assert.equal(allKeys.size, regionalDexData.dexes.length, `规范键数应与官方地区图鉴数一致 (${allKeys.size} vs ${regionalDexData.dexes.length})`)

    // 绿毛虫 (#0010)：彻底消除 "美乐美乐 #017（阿卡拉）" 粘连脏条目
    const caterpie = JSON.parse(
      fs.readFileSync(path.resolve(ROOT, 'public/data/pokemon/0010.json'), 'utf8'),
    ) as {
      distributions?: {
        regionalDexList?: Array<{ dexId?: string; region: string; subRegion?: string; number: string }>
      }
    }
    const caterpieDex = caterpie.distributions?.regionalDexList ?? []
    assert.ok(caterpieDex.length >= 6)
    for (const entry of caterpieDex) {
      assert.ok(entry.dexId, '绿毛虫 regionalDexList 缺少 dexId')
      assert.ok(!dirtyRe.test(entry.region), `绿毛虫存在粘连脏条目: ${JSON.stringify(entry)}`)
    }

    // 皮卡丘 (#0025)：补齐帕底亚本篇/北上乡、伽勒尔本篇/铠岛、洗翠、密阿雷等全部官方图鉴
    const pikachu = JSON.parse(
      fs.readFileSync(path.resolve(ROOT, 'public/data/pokemon/0025.json'), 'utf8'),
    ) as {
      distributions?: {
        regionalDexList?: Array<{ dexId?: string; region: string; subRegion?: string; number: string }>
      }
    }
    const pikaByDex = new Map(
      (pikachu.distributions?.regionalDexList ?? []).map((e) => [e.dexId, e.number]),
    )
    assert.equal(pikaByDex.get('paldea'), '#074')
    assert.equal(pikaByDex.get('kitakami'), '#021')
    assert.equal(pikaByDex.get('galar'), '#194')
    assert.equal(pikaByDex.get('isle-of-armor'), '#085')
    assert.equal(pikaByDex.get('hisui'), '#056')
    assert.equal(pikaByDex.get('lumiose'), '#053')
  })
})
