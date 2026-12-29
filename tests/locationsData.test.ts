import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'

import type { LocationsIndexDataset, RegionLocationsDetailDataset } from '../src/types/location.ts'
import { hydrateItemAcquisitionsDataset } from '../src/lib/itemAcquisitions.ts'

const ROOT = path.resolve(import.meta.dirname, '..')
const DATA_DIR = path.join(ROOT, 'public', 'data')
const LOC_DIR = path.join(DATA_DIR, 'locations')
const MANIFEST_PATH = path.join(ROOT, 'public', 'maps', 'regions', 'manifest.json')

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/
const FULLWIDTH_DIGIT_RE = /[０-９]/
const FORBIDDEN_TRAD_RE = /[闖漣蔭烏蔥窪鬱塵鱗關區鎮號園館宮門學藍綠飛雲奧樂慶]/
const TEMPLATE_JUNK_RE = /(\{\{\{|\}\}\}|\{\{|\}\}|\[\[|\]\]|-\{|\}-|#invoke:|UNIQ--|表达式错误|表達式錯誤)/

function readJson<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T
}

const indexData = readJson<LocationsIndexDataset>(path.join(DATA_DIR, 'locations-index.json'))
const manifest = readJson<{ version: number; canvases: Record<string, { coordWidth: number; coordHeight: number; regionId: string }> }>(MANIFEST_PATH)
const locById = new Map(indexData.locations.map((l) => [l.id, l]))

function readRegion(regionId: string): RegionLocationsDetailDataset {
  return readJson<RegionLocationsDetailDataset>(path.join(LOC_DIR, `region-${regionId}.json`))
}

describe('地点主库与底图契约（locations-index + region-*）', () => {
  it('顶层结构、规模、ASCII slug 唯一性与底图 manifest 对齐', () => {
    assert.equal(indexData.version, 1)
    assert.equal(indexData.source, '52poke')
    assert.equal(indexData.archiveDate, '2026-09-27')
    assert.equal(indexData.locationCount, indexData.locations.length)
    assert.ok(indexData.locationCount >= 1100 && indexData.locationCount <= 1400, `地点数超出预期范围: ${indexData.locationCount}`)
    assert.equal(indexData.regions.length, 14)

    // Wave 1 注入轻量媒体标记（无 URL），上限由 750 KB 放宽至 850 KB
    const rawBytes = fs.statSync(path.join(DATA_DIR, 'locations-index.json')).size
    assert.ok(rawBytes <= 850 * 1024, `locations-index.json 超过 850 KB: ${(rawBytes / 1024).toFixed(1)} KB`)

    const seenIds = new Set<string>()
    for (const loc of indexData.locations) {
      assert.match(loc.id, SLUG_RE, `非法 slug: ${loc.id}`)
      assert.ok(!seenIds.has(loc.id), `重复 slug: ${loc.id}`)
      seenIds.add(loc.id)

      assert.ok(manifest.canvases[loc.mapCanvasId], `画布未命中 manifest: ${loc.id} -> ${loc.mapCanvasId}`)
      assert.ok(!FULLWIDTH_DIGIT_RE.test(loc.nameZh), `nameZh 含全角数字: ${loc.id} -> ${loc.nameZh}`)
      assert.ok(!FULLWIDTH_DIGIT_RE.test(loc.fullNameZh), `fullNameZh 含全角数字: ${loc.id} -> ${loc.fullNameZh}`)
      assert.ok(!FORBIDDEN_TRAD_RE.test(loc.nameZh), `nameZh 含繁体字: ${loc.id} -> ${loc.nameZh}`)
      assert.ok(!FORBIDDEN_TRAD_RE.test(loc.fullNameZh), `fullNameZh 含繁体字: ${loc.id} -> ${loc.fullNameZh}`)
      assert.ok(!TEMPLATE_JUNK_RE.test(loc.nameZh), `nameZh 含模板残渣: ${loc.id} -> ${loc.nameZh}`)
      assert.match(loc.pinyinInitials, /^[a-z0-9]*$/, `pinyinInitials 含非法字符: ${loc.id} -> ${loc.pinyinInitials}`)
    }

    // 14 个地区分片全部存在且体积受控
    let totalRegionBytes = 0
    for (const reg of indexData.regions) {
      const fp = path.join(LOC_DIR, `region-${reg.id}.json`)
      assert.ok(fs.existsSync(fp), `缺少地区分片: ${fp}`)
      const size = fs.statSync(fp).size
      assert.ok(size <= 2.5 * 1024 * 1024, `分片超出 2.5 MB: region-${reg.id}.json`)
      totalRegionBytes += size
      const ds = readRegion(reg.id)
      assert.equal(ds.regionId, reg.id)
      assert.equal(Object.keys(ds.locations).length, reg.locationCount)
    }
    assert.ok(totalRegionBytes <= 15 * 1024 * 1024, `分片总体积超出 15 MB`)
  })

  it('276 个剑盾宝可梦巢穴子页与捕虫大赛正确归属父地点', () => {
    const subMap = indexData.subPageToParent ?? {}
    assert.equal(subMap['捕虫大赛'], 'johto-national-park')
    const denEntries = Object.entries(subMap).filter(([k]) => k.includes('/宝可梦巢穴'))
    assert.ok(denEntries.length >= 270, `剑盾巢穴子页映射数应 >= 270，实际=${denEntries.length}`)
    for (const [sub, pid] of Object.entries(subMap)) {
      assert.ok(locById.has(pid), `subPageToParent 死链: ${sub} -> ${pid}`)
    }
  })

  it('高危黄金样本全量回归（221号道路、自然公园+捕虫大赛、6冠军之路、5个2号道路、南第1/2区）', () => {
    // 221号道路（神奥）
    const r221 = locById.get('sinnoh-route-221')
    assert.ok(r221)
    assert.equal(r221.nameZh, '221号道路')
    assert.equal(r221.coordinateType, 'exact_polygon')
    assert.equal(r221.mapCanvasId, 'sinnoh')
    assert.ok((r221.shapes?.length ?? 0) > 0)

    // 自然公园 + 捕虫大赛聚合
    const park = readRegion('johto').locations['johto-national-park']
    assert.ok(park)
    assert.equal(park.coordinateType, 'exact_polygon')
    assert.ok(park.linkedSubPages?.includes('捕虫大赛'))
    assert.ok(park.wildEncounters.some((w) => w.sourceSubPage === '捕虫大赛'), '自然公园应包含捕虫大赛来源野生宝可梦')

    // 6 个冠军之路全部独立存在且无消歧页混入
    const vrIds = [
      'kanto-victory-road',
      'hoenn-victory-road',
      'sinnoh-victory-road',
      'unova-victory-road-bw',
      'unova-victory-road-b2w2',
      'kalos-victory-road',
    ]
    for (const id of vrIds) {
      assert.ok(locById.has(id), `缺少冠军之路: ${id}`)
    }
    assert.equal(locById.get('unova-victory-road-bw')?.coordinateType, 'region_only')
    assert.equal(locById.get('unova-victory-road-b2w2')?.coordinateType, 'exact_polygon')

    // 5 处 2 号道路全部独立存在且均具备 exact_polygon
    const r2Ids = ['kanto-route-2', 'unova-route-2', 'kalos-route-2', 'alola-route-2', 'galar-route-2']
    for (const id of r2Ids) {
      const item = locById.get(id)
      assert.ok(item, `缺少 2 号道路: ${id}`)
      assert.equal(item.coordinateType, 'exact_polygon', `${id} 应为 exact_polygon`)
    }
    assert.equal(locById.get('alola-route-2')?.mapCanvasId, 'alola-melemele')

    // 帕底亚南第1区/南第2区诚实标注 region_only，绝不胡乱标点
    for (const pid of ['paldea-south-province-area-one', 'paldea-south-province-area-two']) {
      const item = locById.get(pid)
      assert.ok(item)
      assert.equal(item.coordinateType, 'region_only')
      assert.equal(item.shapes, undefined)
      assert.ok(item.coordinateNote)
    }

    // 排除 6 个 Pokopia 衍生城镇
    const titles = new Set(indexData.locations.map((l) => l.wikiTitle))
    for (const bad of ['乾巴巴荒野的城鎮', '空空鎮', '冒泡泡海底的城鎮']) {
      assert.ok(!titles.has(bad), `不应包含 Pokopia 衍生城镇: ${bad}`)
    }
  })

  it('精灵、道具、招式机 locSpans 零死链且零假链接', () => {
    const forbiddenFakeTexts = new Set(['朋友狩猎', '道具打印机', '结晶', '★结晶', '进化', '交换', '赠送', '孵化'])

    // 精灵侧：抽检皮卡丘 + 全量校验死链
    let pkLinked = 0
    for (let id = 1; id <= 1025; id++) {
      const pad = String(id).padStart(4, '0')
      const pk = readJson<{ distributions?: { availabilityByGen?: Array<{ rows: Array<{ locSpans?: Array<string | [string, string]> }> }> } }>(
        path.join(DATA_DIR, 'pokemon', `${pad}.json`),
      )
      for (const g of pk.distributions?.availabilityByGen ?? []) {
        for (const r of g.rows) {
          for (const sp of r.locSpans ?? []) {
            if (Array.isArray(sp)) {
              pkLinked++
              assert.ok(!forbiddenFakeTexts.has(sp[0]), `#${pad} 存在假链接: ${sp[0]}`)
              assert.ok(locById.has(sp[1]), `#${pad} locSpans 死链: ${sp[0]} -> ${sp[1]}`)
            }
          }
        }
      }
    }
    assert.ok(pkLinked >= 8000, `精灵侧有效地点锚点过少: ${pkLinked}`)

    // 道具侧：通过真实 hydrateItemAcquisitionsDataset 解包校验
    const acqRaw = readJson<unknown>(path.join(DATA_DIR, 'item-acquisitions.json'))
    const acq = hydrateItemAcquisitionsDataset(acqRaw)
    assert.ok(Array.isArray(acq.locPool) && acq.locPool.length > 500)
    for (const lid of acq.locPool) {
      assert.ok(locById.has(lid), `item-acquisitions locPool 死链: ${lid}`)
    }
    let itemLinked = 0
    for (const [itemId, rec] of Object.entries(acq.items)) {
      for (const e of rec.entries ?? []) {
        for (const sp of [...(e.locSpans ?? []), ...(e.condLocSpans ?? [])]) {
          if (Array.isArray(sp)) {
            itemLinked++
            assert.ok(!forbiddenFakeTexts.has(sp[0]), `${itemId} 存在假链接: ${sp[0]}`)
            assert.ok(sp[1] >= 0 && sp[1] < acq.locPool.length, `${itemId} pool 下标越界: ${sp[1]}`)
          }
        }
      }
    }
    assert.ok(itemLinked >= 5000, `道具侧有效地点锚点过少: ${itemLinked}`)

    // TM 侧
    const tm = readJson<{ locPool?: string[]; entries: Array<{ id: string; locSpans?: Array<string | [string, number]> }> }>(
      path.join(DATA_DIR, 'tm-catalog.json'),
    )
    assert.ok(Array.isArray(tm.locPool) && tm.locPool.length > 200)
    for (const lid of tm.locPool) {
      assert.ok(locById.has(lid), `tm-catalog locPool 死链: ${lid}`)
    }
    let tmLinked = 0
    for (const e of tm.entries) {
      for (const sp of e.locSpans ?? []) {
        if (Array.isArray(sp)) {
          tmLinked++
          assert.ok(sp[1] >= 0 && sp[1] < tm.locPool.length, `${e.id} TM pool 下标越界: ${sp[1]}`)
        }
      }
    }
    assert.ok(tmLinked >= 800, `TM 侧有效地点锚点过少: ${tmLinked}`)
  })

  it('地点媒体清单 location-media-manifest.json 契约、双向一致性、保动画与 exact_point 边界', () => {
    const mediaManifestPath = path.join(DATA_DIR, 'location-media-manifest.json')
    assert.ok(fs.existsSync(mediaManifestPath), '缺少 public/data/location-media-manifest.json')
    const rawBytes = fs.statSync(mediaManifestPath).size
    assert.ok(rawBytes <= 1.5 * 1024 * 1024, `location-media-manifest.json 超过 1.5 MiB: ${(rawBytes / 1024 / 1024).toFixed(2)} MiB`)

    interface LocationMapEntry {
      urls: string[]
      ext: 'png' | 'gif' | 'webp' | 'jpg'
      animated: boolean
      format: 'apng' | 'gif' | 'static'
      sourceFile: string
    }
    interface LocationSceneEntry {
      urls: string[]
      ext: 'png' | 'gif' | 'webp' | 'jpg'
      sourceFile: string
    }
    interface LocationMediaManifest {
      version: number
      source: string
      archiveDate: string
      allowedHosts: string[]
      'location-map': Record<string, LocationMapEntry>
      'location-scene': Record<string, LocationSceneEntry>
    }
    type LocWithMedia = (typeof indexData.locations)[number] & {
      hasOriginalMap?: boolean
      originalMapAnimated?: boolean
      originalMapSourceFile?: string
      hasSceneImage?: boolean
      sceneSourceFile?: string
    }

    const mm = readJson<LocationMediaManifest>(mediaManifestPath)
    assert.equal(mm.version, 1)
    assert.equal(mm.source, '52poke')
    assert.equal(mm.archiveDate, '2026-09-27')
    assert.deepEqual(mm.allowedHosts, ['media.52poke.com'])

    const maps = mm['location-map']
    const scenes = mm['location-scene']
    assert.ok(Object.keys(maps).length >= 700, `location-map 数量偏少: ${Object.keys(maps).length}`)
    assert.ok(Object.keys(scenes).length >= 1100, `location-scene 数量偏少: ${Object.keys(scenes).length}`)

    for (const [slug, ent] of Object.entries(maps)) {
      assert.match(slug, SLUG_RE, `location-map 非法 slug: ${slug}`)
      assert.ok(locById.has(slug), `location-map 未命中 locations-index: ${slug}`)
      assert.ok(ent.urls.length >= 1, `location-map.${slug} urls 为空`)
      assert.ok(['png', 'gif', 'webp', 'jpg'].includes(ent.ext), `location-map.${slug} ext 异常: ${ent.ext}`)
      assert.equal(typeof ent.animated, 'boolean')
      assert.ok(['apng', 'gif', 'static'].includes(ent.format), `location-map.${slug} format 异常: ${ent.format}`)
      assert.ok(ent.sourceFile.length > 0, `location-map.${slug} 缺 sourceFile`)
      for (const u of ent.urls) {
        assert.ok(u.startsWith('https://media.52poke.com/wiki/'), `location-map.${slug} 非法 URL: ${u}`)
        assert.ok(!u.includes('/thumb/'), `location-map.${slug} 严禁 /thumb/: ${u}`)
      }
    }

    for (const [slug, ent] of Object.entries(scenes)) {
      assert.match(slug, SLUG_RE, `location-scene 非法 slug: ${slug}`)
      assert.ok(locById.has(slug), `location-scene 未命中 locations-index: ${slug}`)
      assert.ok(ent.urls.length >= 1, `location-scene.${slug} urls 为空`)
      assert.ok(['png', 'gif', 'webp', 'jpg'].includes(ent.ext), `location-scene.${slug} ext 异常: ${ent.ext}`)
      assert.ok(ent.sourceFile.length > 0, `location-scene.${slug} 缺 sourceFile`)
      for (const u of ent.urls) {
        assert.ok(u.startsWith('https://media.52poke.com/wiki/'), `location-scene.${slug} 非法 URL: ${u}`)
      }
    }

    // 双向一致性 + 禁止 URL 渗入索引 + exact_point 边界检查
    for (const rawLoc of indexData.locations) {
      const loc = rawLoc as LocWithMedia
      const jsonStr = JSON.stringify(loc)
      assert.ok(!jsonStr.includes('https://') && !jsonStr.includes('http://'), `locations-index 严禁混入 URL: ${loc.id}`)
      const m = maps[loc.id]
      const s = scenes[loc.id]
      assert.equal(Boolean(loc.hasOriginalMap), Boolean(m), `hasOriginalMap 不一致: ${loc.id}`)
      if (m) {
        assert.equal(Boolean(loc.originalMapAnimated), m.animated, `originalMapAnimated 不一致: ${loc.id}`)
      }
      assert.equal(Boolean(loc.hasSceneImage), Boolean(s), `hasSceneImage 不一致: ${loc.id}`)

      if (loc.coordinateType === 'exact_point') {
        const cm = manifest.canvases[loc.mapCanvasId]
        assert.ok(cm, `exact_point 缺少画布: ${loc.id} -> ${loc.mapCanvasId}`)
        assert.ok(Array.isArray(loc.shapes) && loc.shapes.length > 0, `exact_point 缺 shapes: ${loc.id}`)
        for (const sh of loc.shapes) {
          if (sh.type === 'rect') {
            const [x1, y1, x2, y2] = sh.coords
            assert.ok(0 <= x1 && x1 < x2 && x2 <= cm.coordWidth, `exact_point ${loc.id} x 越界`)
            assert.ok(0 <= y1 && y1 < y2 && y2 <= cm.coordHeight, `exact_point ${loc.id} y 越界`)
          }
        }
        if (loc.center) {
          assert.ok(0 <= loc.center[0] && loc.center[0] <= cm.coordWidth, `exact_point ${loc.id} center.x 越界`)
          assert.ok(0 <= loc.center[1] && loc.center[1] <= cm.coordHeight, `exact_point ${loc.id} center.y 越界`)
        }
      }
    }

    // 黄金样本
    const r221 = locById.get('sinnoh-route-221') as LocWithMedia | undefined
    assert.ok(r221)
    assert.equal(r221.hasOriginalMap, true)
    assert.equal(r221.originalMapAnimated, true)
    assert.equal(r221.hasSceneImage, true)
    assert.equal(maps['sinnoh-route-221'].format, 'apng')
    assert.equal(maps['sinnoh-route-221'].sourceFile, '神奥 ２２１号道路 Map.png')
    assert.equal(scenes['sinnoh-route-221'].sourceFile, '神奥 ２２１号道路 Pt.png')

    const park = locById.get('johto-national-park') as LocWithMedia | undefined
    assert.ok(park)
    assert.equal(park.hasOriginalMap, true)
    assert.equal(park.originalMapAnimated, true)
    assert.equal(park.hasSceneImage, true)
    assert.equal(maps['johto-national-park'].format, 'gif')
    assert.equal(maps['johto-national-park'].sourceFile, '城都 自然公园 Map.gif')
    assert.equal(scenes['johto-national-park'].sourceFile, '自然公园 白天 HGSS.png')
  })
})
