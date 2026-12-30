import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  decodePooledSpans,
  getShapeCenter,
  inferRegionsFromContext,
  normalizeLocationQueryText,
  resolveLocationSpans,
} from '../src/lib/locationResolver.ts'
import {
  getLocationsDerivedIndex,
  resolveCanonicalLocationId,
  searchLocations,
} from '../src/lib/locationsLoader.ts'
import type { LocationsIndexDataset } from '../src/types/location.ts'

const MOCK_DATASET: LocationsIndexDataset = {
  version: 1,
  source: '52poke',
  archiveDate: '2026-09-27',
  locationCount: 6,
  regions: [
    {
      id: 'sinnoh',
      nameZh: '神奥',
      genLabel: '第 4 世代',
      defaultCanvasId: 'sinnoh',
      canvasIds: ['sinnoh'],
      locationCount: 2,
    },
    {
      id: 'johto',
      nameZh: '城都',
      genLabel: '第 2 世代',
      defaultCanvasId: 'johto',
      canvasIds: ['johto'],
      locationCount: 1,
    },
    {
      id: 'kanto',
      nameZh: '关都',
      genLabel: '第 1 世代',
      defaultCanvasId: 'kanto',
      canvasIds: ['kanto'],
      locationCount: 2,
    },
    {
      id: 'paldea',
      nameZh: '帕底亚',
      genLabel: '第 9 世代',
      defaultCanvasId: 'paldea',
      canvasIds: ['paldea'],
      locationCount: 1,
    },
  ],
  canvases: {
    sinnoh: {
      id: 'sinnoh',
      regionId: 'sinnoh',
      labelZh: '神奥地区',
      file: '/maps/regions/sinnoh.webp',
      sourceFile: '神奥 BDSP Map.png',
      coordWidth: 366,
      coordHeight: 300,
      pixelWidth: 366,
      pixelHeight: 300,
      renderMode: 'smooth',
    },
    johto: {
      id: 'johto',
      regionId: 'johto',
      labelZh: '城都地区',
      file: '/maps/regions/johto.png',
      sourceFile: '城都 HGSS Map.png',
      coordWidth: 192,
      coordHeight: 145,
      pixelWidth: 192,
      pixelHeight: 145,
      renderMode: 'pixelated',
    },
    kanto: {
      id: 'kanto',
      regionId: 'kanto',
      labelZh: '关都地区',
      file: '/maps/regions/kanto.webp',
      sourceFile: '关都 LGPE Map.jpg',
      coordWidth: 1106,
      coordHeight: 992,
      pixelWidth: 1106,
      pixelHeight: 992,
      renderMode: 'smooth',
    },
    paldea: {
      id: 'paldea',
      regionId: 'paldea',
      labelZh: '帕底亚地区',
      file: '/maps/regions/paldea.webp',
      sourceFile: '帕底亚 SV Map.png',
      coordWidth: 3000,
      coordHeight: 3000,
      pixelWidth: 1600,
      pixelHeight: 1600,
      renderMode: 'smooth',
    },
  },
  locations: [
    {
      id: 'sinnoh-route-221',
      nameZh: '221号道路',
      fullNameZh: '221号道路（神奥）',
      wikiTitle: '２２１号道路（神奥）',
      regionId: 'sinnoh',
      category: 'route',
      generations: [4, 8],
      pinyinInitials: '221hdl',
      coordinateType: 'exact_polygon',
      mapCanvasId: 'sinnoh',
      shapes: [{ type: 'rect', coords: [100, 200, 120, 210] }],
      center: [110, 205],
      wildCount: 10,
      itemCount: 4,
      tmCount: 1,
      connectionCount: 2,
    },
    {
      id: 'sinnoh-route-21',
      nameZh: '21号道路',
      fullNameZh: '21号道路（神奥假测试）',
      wikiTitle: '２１号道路（神奥）',
      regionId: 'sinnoh',
      category: 'route',
      generations: [4],
      pinyinInitials: '21hdl',
      coordinateType: 'region_only',
      mapCanvasId: 'sinnoh',
      wildCount: 0,
      itemCount: 0,
      tmCount: 0,
      connectionCount: 0,
    },
    {
      id: 'johto-national-park',
      nameZh: '自然公园',
      fullNameZh: '自然公园',
      wikiTitle: '自然公园',
      regionId: 'johto',
      category: 'dungeon',
      generations: [2, 4],
      pinyinInitials: 'zrgy',
      aliases: ['捕虫大会公园'],
      coordinateType: 'exact_polygon',
      mapCanvasId: 'johto',
      shapes: [{ type: 'circle', coords: [80, 70, 6] }],
      center: [80, 70],
      wildCount: 15,
      itemCount: 6,
      tmCount: 2,
      connectionCount: 3,
    },
    {
      id: 'kanto-route-2',
      nameZh: '2号道路',
      fullNameZh: '2号道路（关都）',
      wikiTitle: '２号道路（关都）',
      regionId: 'kanto',
      category: 'route',
      generations: [1, 2, 3, 4, 7],
      pinyinInitials: '2hdl',
      coordinateType: 'exact_polygon',
      mapCanvasId: 'kanto',
      shapes: [{ type: 'rect', coords: [40, 60, 48, 80] }],
      wildCount: 8,
      itemCount: 2,
      tmCount: 0,
      connectionCount: 3,
    },
    {
      id: 'kanto-route-22',
      nameZh: '22号道路',
      fullNameZh: '22号道路（关都）',
      wikiTitle: '２２号道路（关都）',
      regionId: 'kanto',
      category: 'route',
      generations: [1, 2, 3, 4, 7],
      pinyinInitials: '22hdl',
      coordinateType: 'exact_polygon',
      mapCanvasId: 'kanto',
      wildCount: 6,
      itemCount: 1,
      tmCount: 0,
      connectionCount: 2,
    },
    {
      id: 'paldea-mesagoza',
      nameZh: '桌台市',
      fullNameZh: '桌台市',
      wikiTitle: '桌台市',
      regionId: 'paldea',
      category: 'town',
      generations: [9],
      pinyinInitials: 'zts',
      coordinateType: 'region_only',
      mapCanvasId: 'paldea',
      wildCount: 0,
      itemCount: 12,
      tmCount: 0,
      connectionCount: 3,
    },
  ],
  subPageToParent: {
    捕虫大赛: 'johto-national-park',
    '沐光森林/宝可梦巢穴D': 'johto-national-park',
  },
}

describe('locationResolver 归一化与解码', () => {
  it('正确转换全角数字、繁简常用字与多余空白', () => {
    assert.equal(normalizeLocationQueryText('２２１號道路（神奧）'), '221号道路(神奥)')
    assert.equal(normalizeLocationQueryText('  關都地區　漣蔭鎮  '), '关都地区 涟荫镇')
    assert.equal(normalizeLocationQueryText('闖鬱塵窪鱗宮門學藍綠飛雲樂慶'), '闯郁尘洼鳞宫门学蓝绿飞云乐庆')
  })

  it('正确解码池化 locSpans 并对越界下标安全降级', () => {
    const pool = ['paldea-mesagoza', 'sinnoh-route-221']
    const decoded = decodePooledSpans(
      ['信使鸟包包（', ['桌台市', 0], '）', ['坏索引', 99], ['负索引', -1], ' / ', ['221号道路', 1]],
      pool,
    )
    assert.deepEqual(decoded, [
      '信使鸟包包（',
      ['桌台市', 'paldea-mesagoza'],
      '）坏索引负索引 / ',
      ['221号道路', 'sinnoh-route-221'],
    ])
    assert.deepEqual(decodePooledSpans([['桌台市', 0]], undefined), ['桌台市'])
  })
})

describe('locationResolver 上下文地区推断与零假链接防线', () => {
  it('优先根据 DLC、versionId 和版本名精确推断地区', () => {
    assert.deepEqual(inferRegionsFromContext({ dlcName: '碧之假面', versionId: 'scarlet', gen: 9 }), ['kitakami'])
    assert.deepEqual(inferRegionsFromContext({ dlcName: '蓝之圆盘', gen: 9 }), ['blueberry'])
    assert.deepEqual(inferRegionsFromContext({ versionId: 'legends-arceus' }), ['hisui'])
    assert.deepEqual(inferRegionsFromContext({ versionId: 'diamond' }), ['sinnoh'])
    assert.deepEqual(inferRegionsFromContext({ versions: '晶灿钻石／明亮珍珠' }), ['sinnoh'])
    assert.deepEqual(inferRegionsFromContext({ versions: '红宝石／蓝宝石' }), ['hoenn'])
    assert.deepEqual(inferRegionsFromContext({ versions: '火红／叶绿' }), ['kanto', 'sevii'])
    assert.deepEqual(inferRegionsFromContext({ versions: '红／绿／蓝' }), ['kanto'])
  })

  it('优先消费构建期 spans 并核验 locationId，不存在时降级纯文本', () => {
    const spans = resolveLocationSpans(
      '在221号道路或不存在地点捕捉',
      ['在', ['221号道路', 'sinnoh-route-221'], '或', ['不存在地点', 'ghost-loc'], '捕捉'],
      MOCK_DATASET,
    )
    assert.deepEqual(spans, ['在', ['221号道路', 'sinnoh-route-221'], '或不存在地点捕捉'])

    // subPageToParent 回退
    const subSpans = resolveLocationSpans(
      '捕虫大赛奖品',
      [['捕虫大赛', '捕虫大赛']],
      MOCK_DATASET,
    )
    assert.deepEqual(subSpans, [['捕虫大赛', 'johto-national-park']])
  })

  it('无 spans 时仅在唯一目标地区上下文精确命中，长词优先且不切中数字内部', () => {
    const hit = resolveLocationSpans(
      '前往２２１号道路捕捉，不在21号道路',
      undefined,
      MOCK_DATASET,
      { versionId: 'platinum' },
    )
    assert.deepEqual(hit, [
      '前往',
      ['２２１号道路', 'sinnoh-route-221'],
      '捕捉，不在',
      ['21号道路', 'sinnoh-route-21'],
    ])

    // 防止 2号道路 误切中 22号道路
    const kantoHit = resolveLocationSpans('22号道路与2号道路', undefined, MOCK_DATASET, {
      versionId: 'red',
    })
    assert.deepEqual(kantoHit, [
      ['22号道路', 'kanto-route-22'],
      '与',
      ['2号道路', 'kanto-route-2'],
    ])

    // 多地区上下文（如朱紫本体+DLC 共 3 地区）不猜测纯文本
    assert.deepEqual(
      resolveLocationSpans('在桌台市购买', undefined, MOCK_DATASET, { versionId: 'scarlet' }),
      ['在桌台市购买'],
    )
  })

  it('确保常见非地点噪声词零假链接', () => {
    for (const noise of ['朋友狩猎', '★结晶', '道具打印机', '进化', '孵蛋']) {
      assert.deepEqual(
        resolveLocationSpans(noise, undefined, MOCK_DATASET, { versionId: 'platinum' }),
        [noise],
      )
      assert.deepEqual(
        resolveLocationSpans(noise, undefined, MOCK_DATASET, { versionId: 'red' }),
        [noise],
      )
    }
  })
})

describe('getShapeCenter 几何质心计算', () => {
  it('正确计算 rect、circle、poly 中心点并选择面积最大图形', () => {
    assert.deepEqual(getShapeCenter([{ type: 'rect', coords: [10, 20, 30, 60] }]), [20, 40])
    assert.deepEqual(getShapeCenter([{ type: 'circle', coords: [50, 80, 12] }]), [50, 80])
    assert.deepEqual(
      getShapeCenter([{ type: 'poly', coords: [0, 0, 40, 0, 40, 20, 0, 20] }]),
      [20, 10],
    )
    assert.deepEqual(
      getShapeCenter([
        { type: 'circle', coords: [1, 1, 2] },
        { type: 'rect', coords: [100, 100, 140, 140] },
      ]),
      [120, 120],
    )
    assert.equal(getShapeCenter([]), null)
    assert.equal(getShapeCenter(undefined), null)
  })
})

describe('locationsLoader 派生索引、回退解析与检索', () => {
  it('正确建立 WeakMap 派生索引并支持 subPageToParent 回退', () => {
    const derived = getLocationsDerivedIndex(MOCK_DATASET)
    assert.equal(derived.byId.get('sinnoh-route-221')?.nameZh, '221号道路')
    assert.equal(derived.byRegion.get('kanto')?.length, 2)
    assert.equal(derived.byCanvas.get('sinnoh')?.length, 2)

    assert.equal(resolveCanonicalLocationId('sinnoh-route-221', MOCK_DATASET), 'sinnoh-route-221')
    assert.equal(resolveCanonicalLocationId('捕虫大赛', MOCK_DATASET), 'johto-national-park')
    assert.equal(resolveCanonicalLocationId('沐光森林/宝可梦巢穴D', MOCK_DATASET), 'johto-national-park')
    assert.equal(resolveCanonicalLocationId('unknown-place', MOCK_DATASET), null)
  })

  it('搜索兼容纯道路数字、全角数字、繁简字、拼音首字母与别名', () => {
    assert.equal(searchLocations(MOCK_DATASET, '221')[0]?.id, 'sinnoh-route-221')
    assert.equal(searchLocations(MOCK_DATASET, '２２１號道路')[0]?.id, 'sinnoh-route-221')
    assert.equal(searchLocations(MOCK_DATASET, 'zrgy')[0]?.id, 'johto-national-park')
    assert.equal(searchLocations(MOCK_DATASET, '捕虫大会公园')[0]?.id, 'johto-national-park')
    assert.equal(searchLocations(MOCK_DATASET, '22', 5, 'kanto')[0]?.id, 'kanto-route-22')
    assert.equal(searchLocations(MOCK_DATASET, '22', 5, 'johto').length, 0)
  })
})
