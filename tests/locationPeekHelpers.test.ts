import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
  buildFullMapUrl,
  extractMoveNameFromLocationItem,
  isLocationItemSourceMatch,
  isLocationWildSourceMatch,
  normalizeTmCode,
  parseTmSourceName,
  PEEK_ITEMS_PREVIEW_LIMIT,
  PEEK_WILD_PREVIEW_LIMIT,
  prioritizeLocationItems,
  prioritizeLocationWild,
} from '../src/lib/locationPeekHelpers.ts'
import type {
  LocationDetail,
  LocationItemEntry,
  LocationSourceContext,
  LocationWildEncounter,
  RegionLocationsDetailDataset,
} from '../src/types/location.ts'

interface TmCatalogEntryFixture {
  id: string
  gen: number
  gameGroup: string
  kind: 'TM' | 'TR' | 'HM'
  code: string
  number: number
  moveId: number
  moveNameZh: string
  obtain: string
  locSpans?: Array<string | [string, number]>
}

interface TmCatalogFixture {
  locPool: string[]
  entries: TmCatalogEntryFixture[]
}

const DATA_DIR = path.resolve(process.cwd(), 'public/data')

function loadAllRegionLocations(): Map<string, LocationDetail> {
  const dir = path.join(DATA_DIR, 'locations')
  const map = new Map<string, LocationDetail>()
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.json')) continue
    const data = JSON.parse(
      fs.readFileSync(path.join(dir, file), 'utf8'),
    ) as RegionLocationsDetailDataset
    for (const [id, detail] of Object.entries(data.locations)) {
      map.set(id, detail)
    }
  }
  return map
}

describe('locationPeekHelpers 基础解析与归一化', () => {
  it('正确归一化招式机编号并解析中文/标准名称', () => {
    assert.equal(normalizeTmCode('TM003'), 'TM3')
    assert.equal(normalizeTmCode('tm 03'), 'TM3')
    assert.equal(normalizeTmCode('TR00'), 'TR0')
    assert.equal(normalizeTmCode('HM01'), 'HM1')
    assert.equal(normalizeTmCode(''), '')

    assert.deepEqual(parseTmSourceName('TM03 精神冲击'), {
      code: 'TM3',
      moveName: '精神冲击',
    })
    assert.deepEqual(parseTmSourceName('招式学习器10（冰冻牙）'), {
      code: 'TM10',
      moveName: '冰冻牙',
    })
    assert.deepEqual(parseTmSourceName('招式学习器（头锤）'), {
      code: undefined,
      moveName: '头锤',
    })
    assert.deepEqual(parseTmSourceName('招式记录25（精神冲击）'), {
      code: 'TR25',
      moveName: '精神冲击',
    })
    assert.deepEqual(parseTmSourceName('秘传学习器03（冲浪）'), {
      code: 'HM3',
      moveName: '冲浪',
    })
    assert.deepEqual(parseTmSourceName('地震'), {
      moveName: '地震',
    })

    assert.equal(
      extractMoveNameFromLocationItem({
        nameZh: '招式学习器（头锤）',
        bucket: 'tm',
        gen: 9,
        versions: '传说 Z-A',
      }),
      '头锤',
    )
    assert.equal(
      extractMoveNameFromLocationItem({
        nameZh: 'TM03 精神冲击',
        moveNameZh: '精神冲击',
        bucket: 'tm',
        gen: 6,
        versions: 'X/Y/ORAS',
      }),
      '精神冲击',
    )
  })
})

describe('locationPeekHelpers 招式机黄金样本与全量回归', () => {
  it('卡洛斯冠军之路 TM03 精神冲击自动置顶且完整保留拿法说明', () => {
    const kalos = JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, 'locations/region-kalos.json'), 'utf8'),
    ) as RegionLocationsDetailDataset
    const victoryRoad = kalos.locations['kalos-victory-road']
    assert.ok(victoryRoad, '应存在卡洛斯冠军之路')
    assert.equal(victoryRoad.items.length, 60)

    const tmCat = JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, 'tm-catalog.json'), 'utf8'),
    ) as TmCatalogFixture
    const psyshock = tmCat.entries.find((e) => e.id === 'gen6-tm03')
    assert.ok(psyshock, '应存在 gen6-tm03')

    const sourceContext: LocationSourceContext = {
      kind: 'tm',
      id: psyshock.id,
      nameZh: `${psyshock.code} ${psyshock.moveNameZh}`,
      versions: psyshock.gameGroup,
      gen: psyshock.gen,
      detailText: psyshock.obtain,
    }

    const collapsed = prioritizeLocationItems(victoryRoad.items, sourceContext, false)
    assert.equal(collapsed.matchedCount, 1)
    assert.equal(collapsed.visible.length, PEEK_ITEMS_PREVIEW_LIMIT)
    assert.equal(collapsed.hiddenCount, 60 - PEEK_ITEMS_PREVIEW_LIMIT)
    assert.equal(collapsed.visible[0].isSourceMatch, true)
    assert.equal(collapsed.visible[0].originalIndex, 59)
    assert.equal(collapsed.visible[0].entry.tmId, 'gen6-tm03')
    assert.match(collapsed.visible[0].entry.condition ?? '', /第二个洞穴东南侧出口/)

    // 确认其余项保持原始相对顺序（原第 0 项紧跟命中项之后）
    assert.equal(collapsed.visible[1].originalIndex, 0)
    assert.equal(collapsed.visible[1].isSourceMatch, false)

    const expanded = prioritizeLocationItems(victoryRoad.items, sourceContext, true)
    assert.equal(expanded.visible.length, 60)
    assert.equal(expanded.hiddenCount, 0)
    assert.equal(expanded.visible[0].entry.tmId, 'gen6-tm03')
  })

  it('全量 TM 地点超链接在默认折叠态下 100% 置顶命中', () => {
    const tmCat = JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, 'tm-catalog.json'), 'utf8'),
    ) as TmCatalogFixture
    const locationMap = loadAllRegionLocations()

    let checked = 0
    for (const entry of tmCat.entries) {
      if (!entry.locSpans) continue
      for (const span of entry.locSpans) {
        if (!Array.isArray(span)) continue
        const locId = tmCat.locPool[span[1]]
        const detail = locationMap.get(locId)
        if (!detail) continue
        checked += 1

        const result = prioritizeLocationItems(
          detail.items,
          {
            kind: 'tm',
            id: entry.id,
            nameZh: `${entry.code} ${entry.moveNameZh}`,
            versions: entry.gameGroup,
            gen: entry.gen,
            detailText: entry.obtain,
          },
          false,
        )

        assert.ok(
          result.matchedCount >= 1,
          `${entry.id} (${entry.code} ${entry.moveNameZh}) 应在 ${locId} 命中`,
        )
        assert.equal(
          result.visible[0].isSourceMatch,
          true,
          `${entry.id} 应置于 ${locId} visible[0]`,
        )
        assert.equal(
          result.visible[0].entry.tmId,
          entry.id,
          `${entry.id} 应精确置顶自身条目`,
        )
      }
    }

    assert.ok(checked >= 1900, `期望检查至少 1900 条 TM 地点超链接，实际为 ${checked}`)
  })
})

describe('locationPeekHelpers 兜底匹配、优先级与边界保护', () => {
  it('无 tmId 条目按编号/招式名兜底匹配，且跨世代同招式不误命中', () => {
    const iceFangLoc: LocationItemEntry = {
      nameZh: '招式学习器10（冰冻牙）',
      bucket: 'tm',
      gen: 9,
      versions: '朱 紫',
      tmCode: 'TM10',
      moveNameZh: '冰冻牙',
    }
    const headbuttLoc: LocationItemEntry = {
      nameZh: '招式学习器（头锤）',
      bucket: 'tm',
      gen: 9,
      versions: '传说 Z-A',
    }
    const gen6Psyshock: LocationItemEntry = {
      nameZh: 'TM03 精神冲击',
      bucket: 'tm',
      gen: 6,
      versions: 'X/Y/ORAS',
      tmCode: 'TM03',
      moveNameZh: '精神冲击',
    }

    // TM010 冰冻牙 命中 tmCode: TM10 + moveNameZh: 冰冻牙（无 tmId）
    assert.equal(
      isLocationItemSourceMatch(iceFangLoc, {
        kind: 'tm',
        id: 'missing-id',
        nameZh: 'TM010 冰冻牙',
        gen: 9,
      }),
      true,
    )

    // 无 tmCode 的「招式学习器（头锤）」可按招式名兜底
    assert.equal(
      isLocationItemSourceMatch(headbuttLoc, {
        kind: 'tm',
        id: 'missing-headbutt',
        nameZh: 'TM042 头锤',
        gen: 9,
      }),
      true,
    )

    // 跨世代同招式不误命中
    assert.equal(
      isLocationItemSourceMatch(gen6Psyshock, {
        kind: 'tm',
        id: 'gen9-tm054',
        nameZh: 'TM054 精神冲击',
        gen: 9,
      }),
      false,
    )
    assert.equal(
      isLocationItemSourceMatch(gen6Psyshock, {
        kind: 'tm',
        id: 'gen5-tm03',
        nameZh: 'TM03 精神冲击',
        gen: 5,
      }),
      false,
    )
  })

  it('道具与野生宝可梦按同世代/版本优先置顶，且命中数超预览上限时永不裁切', () => {
    const fillerItems: LocationItemEntry[] = Array.from({ length: 30 }, (_, i) => ({
      itemId: `filler-${i}`,
      nameZh: `普通道具${i}`,
      bucket: 'pickup',
      gen: 9,
      versions: '朱/紫',
    }))
    const targetGen5: LocationItemEntry = {
      itemId: 'rare-candy',
      nameZh: '神奇糖果',
      bucket: 'pickup',
      gen: 5,
      versions: '黑/白',
    }
    const targetGen6Exact: LocationItemEntry = {
      itemId: 'rare-candy',
      nameZh: '神奇糖果',
      bucket: 'pickup',
      gen: 6,
      versions: 'XY',
    }
    const targetGen6Other: LocationItemEntry = {
      itemId: 'rare-candy',
      nameZh: '神奇糖果',
      bucket: 'pickup',
      gen: 6,
      versions: 'ORAS',
    }

    const resItems = prioritizeLocationItems(
      [...fillerItems, targetGen5, targetGen6Other, targetGen6Exact],
      {
        kind: 'item',
        id: 'rare-candy',
        nameZh: '神奇糖果',
        gen: 6,
        versions: 'X/Y',
      },
      false,
    )
    assert.equal(resItems.matchedCount, 3)
    assert.equal(resItems.visible.length, PEEK_ITEMS_PREVIEW_LIMIT)
    assert.equal(resItems.visible[0].entry.versions, 'XY')
    assert.equal(resItems.visible[1].entry.versions, 'ORAS')
    assert.equal(resItems.visible[2].entry.gen, 5)
    assert.equal(resItems.visible[0].isExactVersionMatch, true)
    assert.equal(resItems.visible[2].isExactVersionMatch, false)
    assert.equal(resItems.visible[3].originalIndex, 0)

    // 无 sourceContext 保持原序
    const neutral = prioritizeLocationItems([...fillerItems, targetGen5], undefined, false)
    assert.equal(neutral.matchedCount, 0)
    assert.equal(neutral.visible[0].originalIndex, 0)
    assert.equal(neutral.hiddenCount, 31 - PEEK_ITEMS_PREVIEW_LIMIT)

    // 命中项超过默认预览上限时，默认未展开态也必须全部保留
    const manyMatches: LocationWildEncounter[] = Array.from({ length: 25 }, (_, i) => ({
      pokemonId: 25,
      nameZh: '皮卡丘',
      gen: i === 24 ? 9 : 8,
      versions: i === 24 ? '朱/紫' : '剑/盾',
      method: '草丛',
    }))
    const nonMatches: LocationWildEncounter[] = Array.from({ length: 5 }, (_, i) => ({
      pokemonId: 10 + i,
      nameZh: `其他${i}`,
      gen: 9,
      versions: '朱/紫',
      method: '草丛',
    }))

    const resWild = prioritizeLocationWild(
      [...nonMatches, ...manyMatches],
      {
        kind: 'pokemon',
        id: 25,
        nameZh: '皮卡丘',
        gen: 9,
        versions: '朱/紫',
      },
      false,
    )
    assert.equal(resWild.matchedCount, 25)
    assert.ok(resWild.visible.length >= PEEK_WILD_PREVIEW_LIMIT)
    assert.equal(resWild.visible.length, 25)
    assert.equal(resWild.hiddenCount, 5)
    assert.equal(resWild.visible[0].entry.gen, 9)
    assert.equal(resWild.visible[0].entry.versions, '朱/紫')

    // 野生字符串 ID 兜底
    assert.equal(
      isLocationWildSourceMatch(
        { pokemonId: 25, nameZh: '皮卡丘', gen: 9, versions: '朱/紫', method: '草丛' },
        { kind: 'pokemon', id: 'pikachu', nameZh: '皮卡丘' },
      ),
      true,
    )
  })
})

describe('buildFullMapUrl 路由参数透传', () => {
  it('按当前标签与来源上下文构造 URL，非来源地点不透传 pokemon', () => {
    assert.equal(
      buildFullMapUrl('kalos-victory-road', {
        versionId: 'x',
        activeTab: 'items',
        sourceContext: { kind: 'tm', id: 'gen6-tm03', nameZh: 'TM03 精神冲击' },
        isAtSourceLocation: true,
      }),
      '/maps/kalos-victory-road?ver=x&tab=items',
    )

    assert.equal(
      buildFullMapUrl('kanto-viridian-forest', {
        versionId: 'red',
        activeTab: 'wild',
        sourceContext: { kind: 'pokemon', id: 25, nameZh: '皮卡丘' },
        isAtSourceLocation: true,
      }),
      '/maps/kanto-viridian-forest?ver=red&pokemon=25',
    )

    assert.equal(
      buildFullMapUrl('kanto-pewter-city', {
        versionId: 'red',
        activeTab: 'wild',
        sourceContext: { kind: 'pokemon', id: 25, nameZh: '皮卡丘' },
        isAtSourceLocation: false,
      }),
      '/maps/kanto-pewter-city?ver=red',
    )

    assert.equal(
      buildFullMapUrl('kalos-victory-road', {
        activeTab: 'connections',
        isAtSourceLocation: false,
      }),
      '/maps/kalos-victory-road',
    )
  })
})
