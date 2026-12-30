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
const FORBIDDEN_TRAD_RE = /[蟄蓮豐闔叢廈茲桿萊錐缽鰍緋靂菫稜鬍墾廂塢檜蕪聶產倉偵櫛韋倫盃鐸蒐繽鐺儘顫佈棄蕩樸釣颳艱墳儷欖樑邇啟闖漣蔭烏蔥窪鬱塵鱗關區鎮號園館宮門學藍綠飛雲奧樂慶]/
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

    // 第三期增加开放世界 parentLocationId 与 hisuiZoneId（无 subLocations），上限由 850 KB 放宽至 900 KB
    const rawBytes = fs.statSync(path.join(DATA_DIR, 'locations-index.json')).size
    assert.ok(rawBytes <= 900 * 1024, `locations-index.json 超过 900 KB: ${(rawBytes / 1024).toFixed(1)} KB`)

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

    // 关都高清 LGPE 主画布 + HGSS 边界副画布 + 旁支/漏洞剔除 + 父地点坐标继承
    const kCanvas = manifest.canvases.kanto as { file?: string; renderMode?: string; coordWidth: number; coordHeight: number }
    assert.ok(kCanvas && kCanvas.file === '/maps/regions/kanto.webp' && kCanvas.renderMode === 'smooth' && kCanvas.coordWidth >= 1000)
    assert.ok(manifest.canvases['kanto-hgss'])

    const removedIds = [
      'kanto-house', 'kanto-glitch-city', 'kanto-camp-starlight', 'kanto-olivine-lake',
      'kanto-olivine-fishing-hole', 'kanto-ruins-of-truth', 'kanto-secret-cove',
      'kanto-cobalt-island', 'kanto-cobalt-coast', 'kanto-cobalt-fishing-hole',
      'kanto-ochre-woods', 'kanto-ochre-fishing-hole', 'kanto-mintale-town', 'kanto-mt-snowfall',
      'sinnoh-mystery-zone',
    ]
    for (const badId of removedIds) {
      assert.ok(!locById.has(badId), `旁支/漏洞词条不应存在: ${badId}`)
    }

    for (const kid of ['kanto-seafoam-islands', 'kanto-route-2', 'kanto-victory-road']) {
      const kl = locById.get(kid)
      assert.ok(kl && kl.mapCanvasId === 'kanto' && kl.coordinateType === 'exact_polygon', `${kid} 应为高清 kanto exact_polygon`)
    }
    for (const kid of ['kanto-route-23', 'kanto-route-26', 'kanto-route-27', 'kanto-route-28', 'kanto-tohjo-falls']) {
      const kl = locById.get(kid)
      assert.ok(kl && kl.mapCanvasId === 'kanto-hgss' && kl.coordinateType === 'exact_polygon', `${kid} 应为 kanto-hgss exact_polygon`)
    }
    for (const inhId of ['kanto-pokemon-league-reception-gate', 'kanto-cerulean-cave', 'kalos-prism-tower', 'galar-tower-summit']) {
      const il = locById.get(inhId)
      assert.ok(
        il && il.coordinateType === 'parent_inherited' && (il.shapes?.length ?? 0) > 0 && Array.isArray(il.center),
        `${inhId} 应为带 shapes/center 的 parent_inherited`,
      )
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

  it('开放世界父子层级导览、hisuiZoneId 透传与繁体漏字净化回归', () => {
    const hisuiReg = readRegion('hisui').locations
    const zaReg = readRegion('lumiose-za').locations
    const blueberryReg = readRegion('blueberry').locations
    const paldeaReg = readRegion('paldea').locations

    // 开放世界全节点保持 region_only，绝不伪造坐标
    for (const rmap of [hisuiReg, zaReg, blueberryReg, paldeaReg, readRegion('kitakami').locations]) {
      for (const det of Object.values(rmap)) {
        assert.equal(det.coordinateType, 'region_only', `开放世界节点不应改写 coordinateType: ${det.id}`)
      }
    }

    // 洗翠 5 大主区含 hisuiZoneId 且直属子区合计 >= 60，二阶子节点如冬蛰洞穴透传 hisuiZoneId
    const zonePairs: Array<[string, string]> = [
      ['hisui-obsidian-fieldlands', 'obsidian-fieldlands'],
      ['hisui-crimson-mirelands', 'crimson-mirelands'],
      ['hisui-cobalt-coastlands', 'cobalt-coastlands'],
      ['hisui-coronet-highlands', 'coronet-highlands'],
      ['hisui-alabaster-icelands', 'alabaster-icelands'],
    ]
    let hisuiSubTotal = 0
    for (const [locId, zoneId] of zonePairs) {
      const det = hisuiReg[locId]
      assert.ok(det)
      assert.equal(det.hisuiZoneId, zoneId)
      assert.equal(locById.get(locId)?.hisuiZoneId, zoneId)
      hisuiSubTotal += det.subLocations?.length ?? 0
    }
    assert.ok(hisuiSubTotal >= 60, `洗翠 5 大主区直属子区应 >= 60，实际=${hisuiSubTotal}`)
    assert.equal(hisuiReg['hisui-hibernal-cave']?.nameZh, '冬蛰洞穴')
    assert.equal(hisuiReg['hisui-hibernal-cave']?.hisuiZoneId, 'alabaster-icelands')
    assert.equal(hisuiReg['hisui-crimson-mirelands']?.nameZh, '红莲湿地')
    assert.ok((hisuiReg['hisui-jubilife-village']?.subLocations?.length ?? 0) >= 5)

    // 传说 Z-A 密阿雷市直属子区 >= 50
    assert.ok((zaReg['lumiose-za-lumiose-city-za']?.subLocations?.length ?? 0) >= 50)
    assert.ok((zaReg['lumiose-za-hyperspace-lumiose']?.subLocations?.length ?? 0) >= 8)

    // 蓝莓学园生态巨蛋与帕底亚桌台市/第零区层级
    assert.ok((blueberryReg['blueberry-terarium-dome']?.subLocations?.length ?? 0) >= 5)
    assert.ok((paldeaReg['paldea-area-zero']?.subLocations?.length ?? 0) >= 4)

    // 繁体漏字净化样本（含桧扇市升级为 exact_polygon）
    assert.equal(locById.get('unova-aspertia-city')?.nameZh, '桧扇市')
    assert.equal(locById.get('unova-aspertia-city')?.coordinateType, 'exact_polygon')
    assert.equal(locById.get('paldea-artazon')?.nameZh, '深钵镇')
    assert.equal(locById.get('kalos-prism-tower')?.nameZh, '棱镜塔')
    assert.equal(locById.get('alola-lush-jungle')?.nameZh, '树荫丛林')
    assert.equal(locById.get('galar-wedgehurst')?.nameZh, '木杆镇')
    assert.equal(locById.get('hoenn-mauville-hills')?.nameZh, '紫堇新城')
  })

  it('地点道具条件、商店价格、版本中文化、设施清单与全库防回归', () => {
    const asciiVgRe = /(?<![A-Za-z])(?:xy|dppt|dpt|dp|pt|bdsp|sv|za|swsh|pla|lgpe|usum|sm|oras|bw|b2w2|bw-b2w2|hgss|frlg|rse|rgby|yel|gs|gsc|vg\d+)(?![A-Za-z])/
    const genCondRe = /第([一二三四五六七八九1-9])世代/
    const cnGenMap: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }
    const dupCurrRe = /(₽\s*₽|(?<![A-Za-z])W\s*W(?![A-Za-z])|BP\s*BP|\$\s*\$|代币\s*代币|粉末\s*粉末)/
    const pickupShopRe = /(购买|出售|售卖|售出|售价|贩卖机|自动贩卖机|友好商店|百货公司|百货店|店铺|商人|商店|超市|药房|花店|露天市场|小摊|卖场|旧货店|竞技商店|美食广场|书报亭|信使鸟包包|抽签店|古董店)/
    const pickupRealPosRe = /(商店旁|兑换处旁边|兑换处旁|购物广场附近|百货门口|商店门口|友好商店旁|友好商店下方|商店外|商店北|商店南|商店东|商店西|商店后|商店前|商店内|两个商店中间|两个商店的中间|店铺旁|市场旁|市场附近|摊位旁|商店右侧|商店左侧|花店后|花店南边|超市入口的东边|超市北边|自动贩卖机东边|瓦特商店\s*[东南西北]边的峭壁旁)/
    const trainerJunkRe = /(招式未知|在对战中不会使用道具)/
    const lvRe = /Lv\.\s*\d+/
    const gen3PlusRegions = new Set([
      'hoenn', 'sinnoh', 'unova', 'kalos', 'alola', 'galar',
      'hisui', 'paldea', 'kitakami', 'blueberry', 'lumiose-za',
    ])

    const regionCache = new Map<string, RegionLocationsDetailDataset['locations']>()
    let ownTotal = 0
    let ownCond = 0
    let allTotal = 0
    let allCond = 0
    let shopTotal = 0
    let shopPrice = 0
    let tmTotal = 0
    let tmCond = 0
    let tmNoMove = 0
    let facLocs = 0

    for (const reg of indexData.regions) {
      const ds = readRegion(reg.id)
      regionCache.set(reg.id, ds.locations)
      for (const det of Object.values(ds.locations)) {
        if ((det.facilities?.length ?? 0) > 0) facLocs++
        if (gen3PlusRegions.has(reg.id)) {
          assert.ok(
            !(det.generations ?? []).some((g) => g === 1 || g === 2),
            `Gen3+地区误含Gen1/2世代标签: ${det.id} -> ${JSON.stringify(det.generations)}`,
          )
        }
        const hasOwnItem = Boolean(det.verification?.hasOwnItemTable)
        const seenRows = new Set<string>()
        for (const it of det.items ?? []) {
          allTotal++
          const cd = it.condition?.trim() ?? ''
          const pr = it.price?.trim() ?? ''
          const vr = it.versions ?? ''
          const sk = it.shopKey ?? ''
          const bk = it.bucket
          if (cd) allCond++
          if (hasOwnItem) {
            ownTotal++
            if (cd) ownCond++
          }
          if (bk === 'shop') {
            shopTotal++
            if (pr) shopPrice++
          }
          if (bk === 'tm') {
            tmTotal++
            if (cd) tmCond++
            if (!it.moveNameZh?.trim()) tmNoMove++
          }
          if (bk !== 'shop' && bk !== 'tm') {
            assert.equal(pr, '', `非 shop/tm 桶携带价格: ${det.id} [${bk}] ${it.nameZh} -> ${pr}`)
          }
          const mGen = genCondRe.exec(cd)
          if (mGen) {
            const tok = mGen[1]
            const expectGen = cnGenMap[tok] ?? Number(tok)
            if (expectGen > 0) {
              assert.equal(it.gen, expectGen, `condition 世代与 item.gen 不符: ${det.id} ${it.nameZh} gen=${it.gen} expect=${expectGen} (${cd})`)
            }
          }
          if (gen3PlusRegions.has(reg.id)) {
            assert.ok(it.gen !== 1 && it.gen !== 2, `Gen3+地区道具误标Gen1/2: ${det.id} ${it.nameZh} gen=${it.gen}`)
          }
          if (bk === 'pickup') {
            const chk = `${cd} ${sk}`
            assert.ok(
              !pickupShopRe.test(chk) || pickupRealPosRe.test(chk),
              `pickup 疑似商店/NPC 误归: ${det.id} ${it.nameZh} -> ${chk}`,
            )
          }
          const rowKey = JSON.stringify([bk, it.itemId ?? '', it.nameZh, it.gen ?? null, vr, pr, cd, sk, it.tmId ?? '', it.tmCode ?? ''])
          assert.ok(!seenRows.has(rowKey), `精确重复道具行: ${det.id} ${it.nameZh} [${bk}] gen=${it.gen}`)
          seenRows.add(rowKey)
          if (pr) {
            assert.ok(!dupCurrRe.test(pr), `重复币种: ${det.id} ${it.nameZh} -> ${pr}`)
          }
          assert.ok(!trainerJunkRe.test(it.nameZh), `训练家/对战残渣混入道具: ${det.id} [${bk}] ${it.nameZh}`)
          assert.ok(!asciiVgRe.test(vr), `版本残留内部英文代码: ${det.id} ${it.nameZh} -> ${vr}`)
          assert.ok(
            !it.nameZh.includes('不计一次性购买') && !it.nameZh.includes('附赠的纪念球'),
            `表尾说明误收为道具: ${det.id} -> ${it.nameZh}`,
          )
        }
      }
    }

    assert.ok(ownTotal > 0 && ownCond / ownTotal >= 0.85, `自有道具表 condition 非空率不足 85%: ${ownCond}/${ownTotal}`)
    assert.ok(allTotal > 0 && allCond / allTotal >= 0.85, `全库 condition 非空率不足 85%: ${allCond}/${allTotal}`)
    assert.ok(shopTotal > 0 && shopPrice / shopTotal >= 0.85, `商店 price 非空率不足 85%: ${shopPrice}/${shopTotal}`)
    assert.ok(tmTotal > 0 && tmCond / tmTotal >= 0.7, `TM condition 非空率不足 70%: ${tmCond}/${tmTotal}`)
    assert.ok(tmNoMove <= 5, `TM 缺 moveNameZh 超过 5 条: ${tmNoMove}`)
    assert.ok(facLocs >= 250, `facilities 非空地点数不足 250: ${facLocs}`)

    const getLoc = (reg: string, id: string) => {
      const det = regionCache.get(reg)?.[id]
      assert.ok(det, `缺少地点详情: ${reg}/${id}`)
      return det
    }

    // 既有 5 个黄金样本
    const lumiose = getLoc('kalos', 'kalos-lumiose-city')
    assert.ok((lumiose.facilities?.length ?? 0) > 0)
    for (const kn of ['隐形眼镜盒', '先制之爪', '达人带']) {
      const hit = lumiose.items.find((x) => x.nameZh.includes(kn))
      assert.ok(hit?.condition?.trim(), `密阿雷市 ${kn} 应保留获取条件`)
    }
    const masterBall = lumiose.items.find((x) => x.nameZh === '大师球')
    assert.ok(masterBall && masterBall.bucket !== 'pickup', '密阿雷市大师球不应误归 pickup')
    assert.ok(lumiose.items.some((x) => x.bucket === 'shop' && Boolean(x.price?.trim())), '密阿雷市商店应含价格')

    const r221 = getLoc('sinnoh', 'sinnoh-route-221')
    assert.ok(r221.items.some((x) => (x.condition ?? '').includes('西北角')), '221号道路应保留西北角位置说明')

    const park = getLoc('johto', 'johto-national-park')
    const parkCondCount = park.items.filter((x) => Boolean(x.condition?.trim())).length
    assert.ok(parkCondCount >= Math.floor(park.items.length * 0.7), '自然公园道具应保留充足位置说明')

    const celadon = getLoc('kanto', 'kanto-celadon-department-store')
    assert.ok((celadon.facilities?.length ?? 0) > 0, '玉虹百货公司应包含楼层 facilities')
    const celShops = celadon.items.filter((x) => x.bucket === 'shop')
    assert.ok(celShops.length > 0 && celShops.filter((x) => Boolean(x.price?.trim())).length / celShops.length >= 0.8)

    const mesagoza = getLoc('paldea', 'paldea-mesagoza')
    assert.ok((mesagoza.facilities?.length ?? 0) > 0, '桌台市应包含 facilities')
    assert.ok(mesagoza.items.some((x) => (x.condition ?? '').includes('南方出口附近')), '桌台市应保留南方出口附近条件')

    // 本轮全库修复黄金样本全量回归
    const slateport = getLoc('hoenn', 'hoenn-slateport-city')
    for (const xnm of ['要害攻击', '命中强化', '力量强化', '防御强化', '特攻强化', '特防强化', '速度强化', '能力防守']) {
      const hits = slateport.items.filter((x) => x.nameZh === xnm)
      assert.ok(hits.length > 0, `凯那市缺少 ${xnm}`)
      assert.ok(!hits.some((x) => x.bucket === 'pickup'), `凯那市 ${xnm} 不应出现在 pickup`)
      assert.ok(hits.some((x) => x.bucket === 'shop' && x.gen === 6 && Boolean(x.price?.trim())), `凯那市 ${xnm} 应在 shop 且 gen===6 且带价`)
    }
    for (const inm of ['饱腹薰香', '悠闲薰香', '幸运薰香', '奇异薰香', '洁净薰香', '岩石薰香', '花朵薰香', '海潮薰香', '涟漪薰香']) {
      const hits = slateport.items.filter((x) => x.nameZh === inm)
      assert.ok(hits.length > 0, `凯那市缺少 ${inm}`)
      assert.ok(!hits.some((x) => x.bucket === 'pickup'), `凯那市 ${inm} 不应出现在 pickup`)
      assert.ok(hits.some((x) => x.bucket === 'shop' && Boolean(x.price?.trim())), `凯那市 ${inm} 应在 shop 且带价`)
    }
    for (const [tcode, eprice] of [['TM10', '₽3000'], ['TM43', '₽3000'], ['TM01', '₽5000']] as const) {
      assert.ok(
        slateport.items.some((x) => x.bucket === 'tm' && x.tmCode === tcode && x.price === eprice),
        `凯那市缺少 ${tcode} ${eprice}`,
      )
    }
    assert.ok(
      slateport.items.some((x) => x.nameZh === '元气粉' && x.bucket === 'shop' && (x.price ?? '').includes('50 粉末')),
      '凯那市元气粉应在 shop 且含 50 粉末',
    )
    assert.ok(
      slateport.items.some((x) => (x.nameZh === '美味之水' || x.nameZh === '劲爽汽水') && x.bucket === 'shop' && Boolean(x.price?.trim())),
      '凯那市应含自动贩卖机饮品',
    )
    assert.ok(!slateport.items.some((x) => JSON.stringify(x).includes('武斗道馆')), '凯那市不应存在武斗道馆误挂行')

    const hauOli = getLoc('alola', 'alola-hau-oli-city')
    assert.ok(hauOli.items.filter((x) => x.bucket === 'shop').length >= 50, '好奥乐市 shop 数量应 >= 50')
    assert.ok(
      !hauOli.items.some((x) => x.bucket === 'pickup' && /友好商店|店员|商店/.test(x.condition ?? '')),
      '好奥乐市友好商店道具不应混入 pickup',
    )

    const aether = getLoc('alola', 'alola-aether-paradise')
    const discs = aether.items.filter((x) => x.nameZh.includes('存储碟'))
    assert.equal(discs.length, 17, '以太乐园应有 17 个独立存储碟')
    assert.ok(
      discs.every((x) => x.bucket === 'npc' && (x.condition ?? '').includes('格拉吉欧') && !x.nameZh.includes('全部的')),
      '以太乐园 17 个存储碟应全在 npc 且带格拉吉欧赠送条件',
    )
    assert.ok(
      aether.items.some((x) => x.nameZh === '究极球' && x.bucket === 'shop' && Boolean(x.price?.trim())),
      '以太乐园入口究极球应在 shop 且带价',
    )

    const konikoni = getLoc('alola', 'alola-konikoni-city')
    assert.ok(
      konikoni.items.filter((x) => x.bucket === 'tm' && (x.price ?? '').replaceAll(',', '').includes('10000')).length >= 9,
      '可霓可市带 ₽10000 标价的 TM 应 >= 9 条',
    )

    const celCorner = getLoc('kanto', 'kanto-celadon-game-corner')
    assert.ok(celCorner.items.some((x) => (x.price ?? '').includes('代币')), '玉虹游戏城应含代币兑换奖品')
    assert.ok(
      !celCorner.items.some((x) => lvRe.test(`${x.nameZh} ${x.condition ?? ''}`)),
      '玉虹游戏城不应混入宝可梦奖品 (Lv.)',
    )

    const ssAnne = getLoc('kanto', 'kanto-s-s-anne')
    assert.ok(
      !ssAnne.items.some((x) => lvRe.test(`${x.nameZh} ${x.condition ?? ''}`)),
      '圣特安努号不应混入训练家残渣 (Lv.)',
    )

    const snowslide = getLoc('galar', 'galar-snowslide-slope')
    const trItems = snowslide.items.filter((x) => /^TR\d{2}$/.test(x.tmCode ?? ''))
    assert.equal(trItems.length, 100, '雪中溪谷应含 100 条 TR00~TR99')
    assert.ok(trItems.every((x) => (x.price ?? '').includes('W')), '雪中溪谷 TR00~TR99 均应带 W 价')
    assert.ok(!snowslide.items.some((x) => !x.price?.trim() && x.nameZh.includes('W')), '雪中溪谷不应存在双列粘连空价脏行')

    const ulaula = getLoc('alola', 'alola-ula-ula-island')
    assert.ok(
      !ulaula.items.some((x) => (x.condition ?? '').includes('大考验') || x.nameZh === '剧毒石板'),
      '乌拉乌拉岛不应存在大考验/剧毒石板误挂',
    )

    const reflCave = getLoc('kalos', 'kalos-reflection-cave')
    const glitCave = getLoc('kalos', 'kalos-glittering-cave')
    assert.ok(
      ![...reflCave.items, ...glitCave.items].some((x) => (x.condition ?? '').includes('除闪耀洞窟')),
      '卡洛斯洞窟不应存在『除闪耀洞窟』碎岩误挂',
    )
    const hammer = getLoc('galar', 'galar-hammerlocke')
    assert.ok(
      !hammer.items.some((x) => x.nameZh === '神奇糖果' && x.bucket === 'pickup' && (x.price ?? '').includes('20 BP')),
      '拳关市隐藏神奇糖果不应携带 20 BP',
    )
    const devon = getLoc('hoenn', 'hoenn-devon-corporation')
    assert.ok(
      !devon.items.some((x) => x.nameZh.includes('重复球') || (x.condition ?? '').includes('重复球')),
      '得文公司不应存在重复球误挂',
    )

    for (const pid of ['paldea-mesagoza', 'paldea-cascarrafa', 'paldea-levincia'] as const) {
      const d = getLoc('paldea', pid)
      const delib = d.items.filter((x) => (x.condition ?? '').includes('信使鸟包包') || (x.shopKey ?? '').includes('信使鸟包包'))
      assert.ok(delib.length > 0, `${pid} 应含信使鸟包包条目`)
      assert.ok(delib.every((x) => x.bucket === 'shop' && (x.price ?? '').includes('₽')), `${pid} 信使鸟包包应全在 shop 且含 ₽ 标价`)
    }

    const mirage2 = getLoc('hoenn', 'hoenn-mirage-island-2')
    assert.ok(mirage2.wildEncounters.length > 0, '幻之岛（第六世代）wildEncounters 应 > 0')
    assert.ok(
      ![...mirage2.items, ...mirage2.wildEncounters].some((x) => JSON.stringify(x).includes('特别体验版')),
      '幻之岛（第六世代）不应含特别体验版条目',
    )

    const twoIsl = getLoc('sevii', 'sevii-two-island')
    const twoMk = twoIsl.items.filter((x) => (x.condition ?? '').includes('露天市场') || (x.shopKey ?? '').includes('露天市场'))
    assert.ok(twoMk.length >= 9 && twoMk.every((x) => Boolean(x.price?.trim())), '第二岛露天市场应存在且全带价')

    const flower = getLoc('hoenn', 'hoenn-pretty-petal-flower-shop')
    const pots = flower.items.filter((x) => x.nameZh.includes('盆') || (x.condition ?? '').includes('盆'))
    assert.ok(pots.length >= 10 && pots.every((x) => Boolean(x.price?.trim())), '圣橙华花店盆栽应存在且全带价')

    const dome = getLoc('johto', 'johto-pokeathlon-dome')
    const domeShops = dome.items.filter((x) => x.bucket === 'shop')
    assert.ok(
      domeShops.length >= 25 && domeShops.some((x) => (x.price ?? '').includes('P')) && domeShops.some((x) => (x.price ?? '').includes('₽')),
      '宝可全能竞技赛巨蛋应含 ₽/P 双币与竞技商店',
    )

    const ramanas = getLoc('sinnoh', 'sinnoh-ramanas-park')
    const shards = ramanas.items.filter((x) => x.bucket === 'shop' && ((x.price ?? '').includes('谜之碎片') || (x.price ?? '').includes('神秘碎片')))
    assert.ok(shards.length >= 20, '玫瑰公园神秘碎片商店应 >= 20 条')
  })
})
