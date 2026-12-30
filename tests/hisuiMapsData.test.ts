import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'

import type { HisuiLayerKey, HisuiZoneId, HisuiZoneMapDataset } from '../src/types/location.ts'
import { getHisuiSpotSpawns } from '../src/lib/hisuiMapsLoader.ts'

const ROOT = path.resolve(import.meta.dirname, '..')
const IMG_DIR = path.join(ROOT, 'public', 'maps', 'hisui')
const DATA_DIR = path.join(ROOT, 'public', 'data', 'hisui-maps')
const LOC_IDX_PATH = path.join(ROOT, 'public', 'data', 'locations-index.json')

const ZONES: HisuiZoneId[] = [
  'obsidian-fieldlands',
  'crimson-mirelands',
  'cobalt-coastlands',
  'coronet-highlands',
  'alabaster-icelands',
]

const VALID_LAYERS = new Set<HisuiLayerKey>([
  'ground',
  'water',
  'air',
  'alpha',
  'distortion',
  'outbreak',
  'tree_ore',
  'special',
])

const TEMPLATE_JUNK_RE = /(\{\{\{|\}\}\}|\{\{|\}\}|\[\[|\]\]|-\{|\}-|#invoke:|UNIQ--|表达式错误|表達式錯誤)/
const FULLWIDTH_DIGIT_RE = /[０-９]/
const FORBIDDEN_TRAD_RE = /[蟄蓮豐闔叢廈茲桿萊錐缽鰍緋靂菫稜鬍墾廂塢檜蕪聶產倉偵櫛韋倫盃鐸蒐繽鐺儘顫佈棄蕩樸釣颳艱墳儷欖樑邇啟闖漣蔭烏蔥窪鬱塵鱗關區鎮號園館宮門學藍綠飛雲奧樂慶]/

function readWebpSize(filePath: string): [number, number] {
  const buf = fs.readFileSync(filePath)
  assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF', `非有效 RIFF 文件: ${filePath}`)
  assert.equal(buf.subarray(8, 12).toString('ascii'), 'WEBP', `非有效 WebP 文件: ${filePath}`)
  let pos = 12
  while (pos + 8 <= buf.length) {
    const chunk = buf.subarray(pos, pos + 4).toString('ascii')
    const size = buf.readUInt32LE(pos + 4)
    const payload = buf.subarray(pos + 8, pos + 8 + size)
    if (chunk === 'VP8X' && payload.length >= 10) {
      const w = 1 + payload[4] + (payload[5] << 8) + (payload[6] << 16)
      const h = 1 + payload[7] + (payload[8] << 8) + (payload[9] << 16)
      return [w, h]
    }
    if (chunk === 'VP8L' && payload.length >= 5 && payload[0] === 0x2f) {
      const bits = payload.readUInt32LE(1)
      return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1]
    }
    if (chunk === 'VP8 ' && payload.length >= 10 && payload[3] === 0x9d && payload[4] === 0x01 && payload[5] === 0x2a) {
      return [payload.readUInt16LE(6) & 0x3fff, payload.readUInt16LE(8) & 0x3fff]
    }
    pos += 8 + size + (size & 1)
  }
  throw new Error(`无法解析 WebP 宽高: ${filePath}`)
}

describe('洗翠 5 主区 1024×1024 精细刷怪图离线契约', () => {
  it('5 张 1024×1024 WebP 底图与 manifest.json 体积与尺寸达标', () => {
    const manifestPath = path.join(IMG_DIR, 'manifest.json')
    assert.ok(fs.existsSync(manifestPath), '缺少 public/maps/hisui/manifest.json')
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      version: number
      archiveDate: string
      zones: Record<string, { coordWidth: number; coordHeight: number; imageFile: string; bytes: number }>
    }
    assert.equal(manifest.version, 1)
    assert.equal(manifest.archiveDate, '2026-09-27')

    let totalBytes = 0
    for (const zid of ZONES) {
      const imgPath = path.join(IMG_DIR, `${zid}.webp`)
      assert.ok(fs.existsSync(imgPath), `缺少底图: ${imgPath}`)
      const size = fs.statSync(imgPath).size
      assert.ok(size > 10 * 1024 && size <= 350 * 1024, `底图体积超界 ${zid}: ${(size / 1024).toFixed(1)} KB`)
      const [w, h] = readWebpSize(imgPath)
      assert.equal(w, 1024, `${zid} 宽度应为 1024`)
      assert.equal(h, 1024, `${zid} 高度应为 1024`)
      assert.equal(manifest.zones[zid]?.coordWidth, 1024)
      assert.equal(manifest.zones[zid]?.coordHeight, 1024)
      totalBytes += size
    }
    assert.ok(totalBytes <= 1.5 * 1024 * 1024, `底图总体积超过 1.5 MB: ${(totalBytes / 1024 / 1024).toFixed(2)} MB`)
  })

  it('5 份刷怪点 JSON 契约、坐标边界、spawnsBySpot 完整性与零繁体/零残渣', () => {
    const locIdx = JSON.parse(fs.readFileSync(LOC_IDX_PATH, 'utf8')) as {
      locations: Array<{ id: string; hisuiZoneId?: string }>
    }
    const locById = new Map(locIdx.locations.map((l) => [l.id, l]))

    let totalJsonBytes = 0
    let totalSpots = 0
    for (const zid of ZONES) {
      const fp = path.join(DATA_DIR, `${zid}.json`)
      assert.ok(fs.existsSync(fp), `缺少刷怪数据: ${fp}`)
      const rawBytes = fs.statSync(fp).size
      assert.ok(rawBytes <= 700 * 1024, `${zid}.json 超过 700 KB: ${(rawBytes / 1024).toFixed(1)} KB`)
      totalJsonBytes += rawBytes

      const rawText = fs.readFileSync(fp, 'utf8')
      assert.ok(!TEMPLATE_JUNK_RE.test(rawText), `${zid}.json 存在模板残渣`)
      assert.ok(!FULLWIDTH_DIGIT_RE.test(rawText), `${zid}.json 存在全角数字`)
      assert.ok(!FORBIDDEN_TRAD_RE.test(rawText), `${zid}.json 存在繁体漏字`)

      const ds = JSON.parse(rawText) as HisuiZoneMapDataset
      assert.equal(ds.version, 1)
      assert.equal(ds.zoneId, zid)
      assert.equal(ds.archiveDate, '2026-09-27')
      assert.equal(ds.imageFile, `/maps/hisui/${zid}.webp`)
      assert.equal(ds.coordWidth, 1024)
      assert.equal(ds.coordHeight, 1024)

      const mainLoc = locById.get(ds.locationId)
      assert.ok(mainLoc, `未命中主区地点: ${ds.locationId}`)
      assert.equal(mainLoc.hisuiZoneId, zid, `${ds.locationId} hisuiZoneId 未透传`)

      totalSpots += ds.spots.length
      const seenLayerCounts: Record<string, number> = {}
      const spotIdSet = new Set<string>()
      for (const sp of ds.spots) {
        assert.ok(sp.x >= 0 && sp.x <= 1024, `${zid} spot ${sp.spotId} x 越界: ${sp.x}`)
        assert.ok(sp.y >= 0 && sp.y <= 1024, `${zid} spot ${sp.spotId} y 越界: ${sp.y}`)
        assert.ok(VALID_LAYERS.has(sp.layer), `${zid} 非法图层: ${sp.layer}`)
        seenLayerCounts[sp.layer] = (seenLayerCounts[sp.layer] ?? 0) + 1
        spotIdSet.add(sp.spotId)

        // 通过前端真实读取 helper 核验 spawnsBySpot 兜底
        const sps = getHisuiSpotSpawns(ds, sp)
        for (const rec of sps) {
          assert.ok(Number.isInteger(rec.pokemonId) && rec.pokemonId >= 1 && rec.pokemonId <= 1025)
          assert.ok(rec.nameZh.length > 0)
        }
      }
      for (const lk of VALID_LAYERS) {
        assert.equal(ds.layerCounts[lk] ?? 0, seenLayerCounts[lk] ?? 0, `${zid} layerCounts.${lk} 不一致`)
      }

      // pokemonList 完整性校验（区分洗翠/形态等 formKey）
      assert.ok(ds.pokemonList.length >= 80, `${zid} pokemonList 偏少: ${ds.pokemonList.length}`)
      for (const p of ds.pokemonList) {
        assert.ok(p.pokemonId >= 1 && p.pokemonId <= 1025)
        assert.ok(p.spotIds.length > 0)
        for (const sid of p.spotIds) {
          assert.ok(spotIdSet.has(sid), `${zid} pokemonList 引用不存在的 spotId: ${sid}`)
        }
      }
    }

    assert.ok(totalJsonBytes <= 2.5 * 1024 * 1024, `5 份 JSON 总体积超过 2.5 MB: ${(totalJsonBytes / 1024 / 1024).toFixed(2)} MB`)
    assert.ok(totalSpots >= 2000, `总刷新点应 >= 2000，实际=${totalSpots}`)
  })
})
