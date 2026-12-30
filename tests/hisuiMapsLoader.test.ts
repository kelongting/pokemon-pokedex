import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'

import type { HisuiZoneId, HisuiZoneMapDataset } from '../src/types/location.ts'
import {
  clearHisuiZoneMapCache,
  filterHisuiSpots,
  getCachedHisuiZoneMap,
  getDefaultHisuiEnabledLayers,
  getHisuiPokemonKey,
  getHisuiSpotSpawns,
  HISUI_LAYER_KEYS,
  HISUI_LAYER_META,
  isHisuiPokemonCaught,
  loadHisuiZoneMap,
  searchHisuiPokemon,
} from '../src/lib/hisuiMapsLoader.ts'

function createSampleDataset(zoneId: HisuiZoneId): HisuiZoneMapDataset {
  return {
    version: 1,
    zoneId,
    locationId: `hisui-${zoneId}`,
    nameZh: `测试区域-${zoneId}`,
    archiveDate: '2026-09-27',
    imageFile: `/maps/hisui/${zoneId}.jpg`,
    coordWidth: 1024,
    coordHeight: 1024,
    layerCounts: {
      ground: 1,
      water: 1,
      air: 0,
      alpha: 1,
      distortion: 1,
      outbreak: 0,
      tree_ore: 0,
      special: 1,
    },
    spots: [
      {
        spotId: 's-alpha-1',
        x: 200,
        y: 300,
        radius: 18,
        layer: 'alpha',
        rawType: '头目',
        spawns: [
          {
            pokemonId: 123,
            nameZh: '飞天螳螂',
            rawType: '头目',
            time: '全天',
            weather: '全天气',
            alphaLevel: 'Lv.42',
            alphaRate: '100%',
          },
        ],
      },
      {
        spotId: 's-ground-1',
        x: 420,
        y: 520,
        radius: 36,
        layer: 'ground',
        rawType: '草丛',
        spawns: [
          {
            pokemonId: 58,
            formKey: 'hisui',
            formLabel: '洗翠的样子',
            nameZh: '卡蒂狗',
            rawType: '普通',
            time: '全天',
            weather: '晴朗',
            level: 'Lv.16-20',
            rate: '30%',
          },
          {
            pokemonId: 123,
            nameZh: '飞天螳螂',
            rawType: '普通',
            time: '白天',
            weather: '晴朗',
            level: 'Lv.18-22',
            rate: '15%',
          },
        ],
      },
      {
        spotId: 's-water-1',
        x: 680,
        y: 740,
        radius: 28,
        layer: 'water',
        rawType: '水面',
        spawns: [
          {
            pokemonId: 129,
            nameZh: '鲤鱼王',
            rawType: '水面',
            time: '全天',
            weather: '全天气',
            level: 'Lv.12-18',
            rate: '60%',
          },
        ],
      },
      {
        spotId: 's-distortion-1',
        x: 512,
        y: 512,
        radius: 60,
        layer: 'distortion',
        rawType: '时空歪曲',
        spawns: [
          {
            pokemonId: 137,
            nameZh: '多边兽',
            rawType: '时空歪曲',
            time: '全天',
            weather: '全天气',
            level: 'Lv.50-55',
            rate: '20%',
          },
        ],
      },
      {
        spotId: 's-special-1',
        x: 100,
        y: 120,
        radius: 14,
        layer: 'special',
        rawType: '特殊',
        isIconMarker: true,
        spawns: [
          {
            pokemonId: 492,
            nameZh: '谢米',
            rawType: '特殊',
            time: '全天',
            weather: '全天气',
            level: 'Lv.30',
            rate: '固定',
          },
        ],
      },
    ],
    pokemonList: [
      {
        pokemonId: 123,
        nameZh: '飞天螳螂',
        pinyinInitials: 'fttl',
        spotIds: ['s-alpha-1', 's-ground-1'],
        hasAlpha: true,
        layers: ['alpha', 'ground'],
      },
      {
        pokemonId: 58,
        formKey: 'hisui',
        formLabel: '洗翠的样子',
        nameZh: '卡蒂狗',
        pinyinInitials: 'kdg',
        spotIds: ['s-ground-1'],
        hasAlpha: false,
        layers: ['ground'],
      },
      {
        pokemonId: 129,
        nameZh: '鲤鱼王',
        pinyinInitials: 'lyw',
        spotIds: ['s-water-1'],
        hasAlpha: false,
        layers: ['water'],
      },
      {
        pokemonId: 137,
        nameZh: '多边兽',
        pinyinInitials: 'dbs',
        spotIds: ['s-distortion-1'],
        hasAlpha: false,
        layers: ['distortion'],
      },
      {
        pokemonId: 492,
        nameZh: '谢米',
        pinyinInitials: 'xm',
        spotIds: ['s-special-1'],
        hasAlpha: false,
        layers: ['special'],
      },
    ],
  }
}

describe('hisuiMapsLoader 契约与核心逻辑', () => {
  beforeEach(() => {
    clearHisuiZoneMapCache()
  })

  it('8 图层元信息完整且默认开启 alpha / distortion / special', () => {
    assert.equal(HISUI_LAYER_KEYS.length, 8)
    const defaults = getDefaultHisuiEnabledLayers()
    assert.deepEqual(Array.from(defaults).sort(), ['alpha', 'distortion', 'special'])
    for (const key of HISUI_LAYER_KEYS) {
      const meta = HISUI_LAYER_META[key]
      assert.ok(meta.labelZh.length > 0)
      assert.ok(meta.color.startsWith('#'))
    }
  })

  it('getHisuiPokemonKey 与 isHisuiPokemonCaught 精确区分普通与地区形态', () => {
    assert.equal(getHisuiPokemonKey(123), '123')
    assert.equal(getHisuiPokemonKey(123, 'default'), '123')
    assert.equal(getHisuiPokemonKey(58, 'hisui'), '58:hisui')
    assert.equal(getHisuiPokemonKey(58, ' hisui '), '58:hisui')

    const caughtSet = new Set<number>([58])
    const formCaughtSet = new Set<string>(['123'])
    // 普通卡蒂狗已收服，绝不能把洗翠卡蒂狗误判为已收服
    assert.equal(isHisuiPokemonCaught(58, undefined, caughtSet, formCaughtSet), true)
    assert.equal(isHisuiPokemonCaught(58, 'hisui', caughtSet, formCaughtSet), false)
    assert.equal(
      isHisuiPokemonCaught(58, 'hisui', caughtSet, new Set<string>(['58:hisui'])),
      true,
    )
    assert.equal(isHisuiPokemonCaught(123, undefined, caughtSet, formCaughtSet), true)
    assert.equal(isHisuiPokemonCaught(129, undefined, caughtSet, formCaughtSet), false)
  })

  it('filterHisuiSpots 选中宝可梦时保留并点亮其全部 spotIds（不误藏未开图层点位）', () => {
    const ds = createSampleDataset('obsidian-fieldlands')
    const defaults = getDefaultHisuiEnabledLayers()

    // 未选宝可梦：仅默认 3 图层可见
    const base = filterHisuiSpots(ds, { enabledLayers: defaults })
    assert.deepEqual(
      base.visibleSpots.map((s) => s.spotId),
      ['s-alpha-1', 's-distortion-1', 's-special-1'],
    )
    assert.equal(base.highlightedSpotIds.size, 0)

    // 选中飞天螳螂：除了 alpha 外，ground 层的 s-ground-1 也必须被保留并高亮
    const byScyther = filterHisuiSpots(ds, {
      enabledLayers: defaults,
      selectedPokemonKey: '123',
    })
    assert.ok(byScyther.highlightedSpotIds.has('s-alpha-1'))
    assert.ok(byScyther.highlightedSpotIds.has('s-ground-1'))
    assert.ok(byScyther.visibleSpots.some((s) => s.spotId === 's-ground-1'))

    // 即使所有图层全关，选中洗翠卡蒂狗仍能显示其所在刷新点
    const emptyLayers = filterHisuiSpots(ds, {
      enabledLayers: new Set(),
      selectedPokemonKey: '58:hisui',
    })
    assert.deepEqual(
      emptyLayers.visibleSpots.map((s) => s.spotId),
      ['s-ground-1'],
    )
    assert.deepEqual(Array.from(emptyLayers.highlightedSpotIds), ['s-ground-1'])
  })

  it('searchHisuiPokemon 支持中文名、拼音首字母、编号与形态筛选', () => {
    const ds = createSampleDataset('obsidian-fieldlands')
    assert.equal(searchHisuiPokemon(ds, '飞天螳螂')[0]?.pokemonId, 123)
    assert.equal(searchHisuiPokemon(ds, 'fttl')[0]?.pokemonId, 123)
    assert.equal(searchHisuiPokemon(ds, '58')[0]?.formKey, 'hisui')
    assert.equal(searchHisuiPokemon(ds, '#0129')[0]?.pokemonId, 129)
    assert.equal(searchHisuiPokemon(ds, '洗翠')[0]?.pokemonId, 58)
    assert.equal(searchHisuiPokemon(ds, '不存在的名字xyz').length, 0)
    // 空查询优先头目
    assert.equal(searchHisuiPokemon(ds, '')[0]?.pokemonId, 123)
  })

  it('getHisuiSpotSpawns 支持 spawnsBySpot 去重字典回退且保持高亮兼容', () => {
    const ds = createSampleDataset('crimson-mirelands')
    const sharedSpotA = {
      spotId: 'mmo-shared',
      x: 110,
      y: 220,
      radius: 20,
      layer: 'outbreak' as const,
      rawType: '大大大量出现',
      spawns: [],
    }
    const sharedSpotB = {
      spotId: 'mmo-shared',
      x: 330,
      y: 440,
      radius: 20,
      layer: 'outbreak' as const,
      rawType: '大大大量出现',
      spawns: [],
    }
    ds.spots.push(sharedSpotA, sharedSpotB)
    ds.spawnsBySpot = {
      'mmo-shared': [
        {
          pokemonId: 570,
          formKey: 'hisui',
          formLabel: '洗翠的样子',
          nameZh: '索罗亚',
          rawType: '大大大量出现',
          time: '全天',
          weather: '全天气',
          level: 'Lv.25-30',
          rate: '100%',
        },
      ],
    }

    assert.equal(getHisuiSpotSpawns(ds, sharedSpotA).length, 1)
    assert.equal(getHisuiSpotSpawns(ds, sharedSpotB)[0]?.pokemonId, 570)
    // 内联非空 spawns 优先于字典
    assert.equal(getHisuiSpotSpawns(ds, ds.spots[0])[0]?.pokemonId, 123)

    // pokemonList 缺省时，filterHisuiSpots 仍可通过 spawnsBySpot 回退命中并点亮全部同 spotId 圆点
    const filtered = filterHisuiSpots(ds, {
      enabledLayers: getDefaultHisuiEnabledLayers(),
      selectedPokemonKey: '570:hisui',
    })
    assert.deepEqual(Array.from(filtered.highlightedSpotIds), ['mmo-shared'])
    assert.equal(filtered.visibleSpots.filter((s) => s.spotId === 'mmo-shared').length, 2)
  })

  it('loadHisuiZoneMap 具备容量 3 的 LRU 缓存与并发去重', async () => {
    const requestedUrls: string[] = []
    const originalFetch = globalThis.fetch
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input)
      requestedUrls.push(url)
      const match = url.match(/\/data\/hisui-maps\/([^.]+)\.json/)
      const zoneId = (match?.[1] ?? 'obsidian-fieldlands') as HisuiZoneId
      return new Response(JSON.stringify(createSampleDataset(zoneId)), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as typeof fetch

    try {
      // 并发请求同一区域只触发 1 次网络 fetch
      const [a1, a2] = await Promise.all([
        loadHisuiZoneMap('obsidian-fieldlands'),
        loadHisuiZoneMap('obsidian-fieldlands'),
      ])
      assert.equal(a1.zoneId, 'obsidian-fieldlands')
      assert.equal(a2.zoneId, 'obsidian-fieldlands')
      assert.equal(requestedUrls.length, 1)

      // 依次加载第 2、3 个区域
      await loadHisuiZoneMap('crimson-mirelands')
      await loadHisuiZoneMap('cobalt-coastlands')
      // 访问第 1 个区域刷新 LRU 热度（现在最久未用变为 crimson-mirelands）
      assert.ok(getCachedHisuiZoneMap('obsidian-fieldlands'))

      // 加载第 4 个区域，应淘汰 crimson-mirelands
      await loadHisuiZoneMap('coronet-highlands')
      assert.equal(getCachedHisuiZoneMap('crimson-mirelands'), null)
      assert.ok(getCachedHisuiZoneMap('obsidian-fieldlands'))
      assert.ok(getCachedHisuiZoneMap('cobalt-coastlands'))
      assert.ok(getCachedHisuiZoneMap('coronet-highlands'))
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
