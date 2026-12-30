#!/usr/bin/env node
/**
 * 校验离线图片导入包 ZIP 完整性、清单、变体覆盖与随机魔数抽检（零第三方依赖）。
 *
 * 用法：
 *   node scripts/verify_pack.mjs packs/pokemon-all-images-gen1-9.zip
 */

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import {
  ASSET_IMAGE_CATEGORIES,
  IMAGE_VARIANTS,
  IMAGE_VARIANT_NAMES,
  detectImageMagicExt,
  hasValidMediaMagic,
} from '../shared/mediaRegistry.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')
const DEFAULT_ZIP = path.join(ROOT_DIR, 'packs', 'pokemon-all-images-gen1-9.zip')
const FORMS_MEDIA_PATH = path.join(ROOT_DIR, 'public', 'data', 'forms-media-ids.json')
const BATTLE_MEDIA_PATH = path.join(ROOT_DIR, 'public', 'data', 'battle-media-manifest.json')
const ITEM_MEDIA_PATH = path.join(ROOT_DIR, 'public', 'data', 'item-media-manifest.json')
const LOCATION_MEDIA_PATH = path.join(ROOT_DIR, 'public', 'data', 'location-media-manifest.json')
const BATTLE_ASSET_CATEGORIES = Object.freeze(['trainer', 'badge'])
const LOCATION_ASSET_CATEGORIES = Object.freeze(['location-map', 'location-scene'])
const SPOT_FORM_IDS = [10242, 10034, 10035, 10196, 10103, 10001, 10008, 10273, 10276]
const SPOT_BATTLE_ASSETS = ['trainer/red', 'trainer/cynthia', 'trainer/leon', 'badge/galar-fire', 'badge/galar-water']
const SPOT_ITEM_ASSETS = ['item/master-ball', 'item/life-orb', 'item/sitrus-berry', 'item/leftovers', 'item/fire-stone']
const LOCATION_MIN_COVERAGE = 0.95
const MAX_TOTAL_ENTRIES = 30000
const MAX_TOTAL_SIZE_BYTES = 4 * 1024 * 1024 * 1024
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function isAnimatedPng(buf) {
  if (!buf || buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIG)) return false
  let offset = 8
  while (offset + 12 <= buf.length) {
    const chunkLen = buf.readUInt32BE(offset)
    const chunkType = buf.subarray(offset + 4, offset + 8).toString('ascii')
    if (chunkType === 'acTL') return true
    if (chunkType === 'IDAT' || chunkType === 'IEND') break
    offset += 12 + chunkLen
  }
  return false
}

function isGif8(buf) {
  return (
    Boolean(buf) &&
    buf.length >= 6 &&
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38
  )
}
const BASE_REQUIRED_VARIANTS = [
  'artwork', 'artwork-shiny', 'home', 'home-shiny',
  'sprite-gen1', 'sprite-gen2', 'sprite-gen3', 'sprite-gen4',
  'sprite-gen5', 'sprite-gen6', 'sprite-gen7', 'sprite-gen8',
]

const SIG_EOCD = 0x06054b50
const SIG_ZIP64_LOCATOR = 0x07064b50
const SIG_ZIP64_EOCD = 0x06044b50
const SIG_CDH = 0x02014b50
const SIG_LFH = 0x04034b50

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

async function readExact(fh, position, length) {
  const buf = Buffer.allocUnsafe(length)
  let offset = 0
  while (offset < length) {
    const { bytesRead } = await fh.read(buf, offset, length - offset, position + offset)
    if (bytesRead === 0) throw new Error('ZIP 读取意外结束')
    offset += bytesRead
  }
  return buf
}

async function listEntries(fh, fileSize) {
  const tailLen = Math.min(fileSize, 65557)
  const tailPos = fileSize - tailLen
  const tail = await readExact(fh, tailPos, tailLen)

  let eocdLocal = -1
  for (let i = tail.length - 22; i >= 0; i -= 1) {
    if (tail.readUInt32LE(i) !== SIG_EOCD) continue
    if (i + 22 + tail.readUInt16LE(i + 20) === tail.length) {
      eocdLocal = i
      break
    }
  }
  if (eocdLocal === -1) throw new Error('未找到 EOCD 记录')

  const eocdPos = tailPos + eocdLocal
  let totalEntries = tail.readUInt16LE(eocdLocal + 10)
  let cdSize = tail.readUInt32LE(eocdLocal + 12)
  let cdOffset = tail.readUInt32LE(eocdLocal + 16)

  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    const loc = await readExact(fh, eocdPos - 20, 20)
    if (loc.readUInt32LE(0) === SIG_ZIP64_LOCATOR) {
      const z64Pos = Number(loc.readBigUInt64LE(8))
      const z64 = await readExact(fh, z64Pos, 56)
      if (z64.readUInt32LE(0) === SIG_ZIP64_EOCD) {
        totalEntries = Number(z64.readBigUInt64LE(32))
        cdSize = Number(z64.readBigUInt64LE(40))
        cdOffset = Number(z64.readBigUInt64LE(48))
      }
    }
  }

  const cdBuf = await readExact(fh, cdOffset, cdSize)
  const entries = []
  let pos = 0
  for (let i = 0; i < totalEntries; i += 1) {
    if (cdBuf.readUInt32LE(pos) !== SIG_CDH) throw new Error(`CDH 签名异常 @${pos}`)
    const method = cdBuf.readUInt16LE(pos + 10)
    const compSize = cdBuf.readUInt32LE(pos + 20)
    const uncompSize = cdBuf.readUInt32LE(pos + 24)
    const nameLen = cdBuf.readUInt16LE(pos + 28)
    const extraLen = cdBuf.readUInt16LE(pos + 30)
    const commentLen = cdBuf.readUInt16LE(pos + 32)
    let localOffset = cdBuf.readUInt32LE(pos + 42)
    const name = cdBuf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8')

    // ZIP64 extra field
    const extraStart = pos + 46 + nameLen
    const extraEnd = extraStart + extraLen
    let realComp = compSize
    let realUncomp = uncompSize
    let ep = extraStart
    while (ep + 4 <= extraEnd) {
      const hid = cdBuf.readUInt16LE(ep)
      const hsz = cdBuf.readUInt16LE(ep + 2)
      if (hid === 1) {
        let p = ep + 4
        if (uncompSize === 0xffffffff && p + 8 <= ep + 4 + hsz) {
          realUncomp = Number(cdBuf.readBigUInt64LE(p))
          p += 8
        }
        if (compSize === 0xffffffff && p + 8 <= ep + 4 + hsz) {
          realComp = Number(cdBuf.readBigUInt64LE(p))
          p += 8
        }
        if (localOffset === 0xffffffff && p + 8 <= ep + 4 + hsz) {
          localOffset = Number(cdBuf.readBigUInt64LE(p))
        }
        break
      }
      ep += 4 + hsz
    }

    entries.push({ name, method, compSize: realComp, uncompSize: realUncomp, localOffset })
    pos += 46 + nameLen + extraLen + commentLen
  }
  return entries
}

async function readEntryBuffer(fh, entry) {
  const lfh = await readExact(fh, entry.localOffset, 30)
  if (lfh.readUInt32LE(0) !== SIG_LFH) throw new Error(`LFH 签名异常: ${entry.name}`)
  const nameLen = lfh.readUInt16LE(26)
  const extraLen = lfh.readUInt16LE(28)
  const dataPos = entry.localOffset + 30 + nameLen + extraLen
  const raw = await readExact(fh, dataPos, entry.compSize)
  if (entry.method === 0) return raw
  if (entry.method === 8) return zlib.inflateRawSync(raw)
  throw new Error(`不支持的压缩方法 ${entry.method}: ${entry.name}`)
}

async function main() {
  const zipArg = process.argv[2]
  const zipPath = zipArg
    ? path.isAbsolute(zipArg)
      ? zipArg
      : path.join(ROOT_DIR, zipArg)
    : DEFAULT_ZIP

  if (!fs.existsSync(zipPath)) {
    console.error(`FAIL: ZIP 文件不存在: ${zipPath}`)
    process.exit(1)
  }

  const stat = await fsp.stat(zipPath)
  console.log('='.repeat(68))
  console.log(`校验目标: ${zipPath}`)
  console.log(`ZIP 体积: ${formatBytes(stat.size)} (${stat.size.toLocaleString()} bytes)`)

  // 1. 系统 unzip -t 完整性检验
  if (fs.existsSync('/usr/bin/unzip')) {
    const res = spawnSync('/usr/bin/unzip', ['-tq', zipPath], { encoding: 'utf8' })
    if (res.status !== 0) {
      console.error(`FAIL: unzip -tq 报错:\n${res.stdout}\n${res.stderr}`)
      process.exit(1)
    }
    console.log('ZIP 完整性 (unzip -tq): PASS')
  }

  // 2. 读取 Central Directory 与 manifest.json
  const fh = await fsp.open(zipPath, 'r')
  try {
    const entries = await listEntries(fh, stat.size)
    const manifestEntry = entries.find((e) => e.name === 'manifest.json')
    if (!manifestEntry) {
      console.error('FAIL: 缺少 manifest.json')
      process.exit(1)
    }

    const manifestBuf = await readEntryBuffer(fh, manifestEntry)
    const manifest = JSON.parse(manifestBuf.toString('utf8'))
    console.log(
      `manifest: format=${manifest.format} version=${manifest.version} preset=${manifest.preset} packName="${manifest.packName}" fileCount=${manifest.fileCount}`,
    )
    if (manifest.format !== 'pokedex-image-pack' || manifest.version !== 1) {
      console.error('FAIL: manifest format/version 不合法')
      process.exit(1)
    }

    const isLocationsPreset = manifest.preset === 'locations'

    const mediaEntries = []
    const variantCounts = {}
    const baseVariantCounts = {}
    const formVariantCounts = {}
    const assetSlugsByCategory = Object.fromEntries(ASSET_IMAGE_CATEGORIES.map((cat) => [cat, new Set()]))
    const categoryRawBytes = Object.fromEntries(ASSET_IMAGE_CATEGORIES.map((cat) => [cat, 0]))
    const artworkIds = new Set()
    const entryByKey = new Map()
    let totalRawBytes = 0
    let formFilesTotal = 0
    let battleAssetFilesTotal = 0
    let itemAssetFilesTotal = 0
    let locationMapAssetFilesTotal = 0
    let locationSceneAssetFilesTotal = 0
    for (const e of entries) {
      if (e.name === 'manifest.json' || e.name.endsWith('/')) continue
      if (isLocationsPreset) {
        const locMatch = e.name.match(
          /^image\/(location-map|location-scene)\/([a-z0-9][a-z0-9-]{0,63})\.(png|gif|webp|jpg|jpeg)$/,
        )
        if (!locMatch) {
          console.error(`FAIL: 地点扩展包包含非白名单杂项条目: ${e.name}`)
          process.exit(1)
        }
        const [, category, slug] = locMatch
        variantCounts[category] = (variantCounts[category] || 0) + 1
        assetSlugsByCategory[category].add(slug)
        categoryRawBytes[category] += e.uncompSize
        entryByKey.set(`${category}/${slug}`, e)
        if (category === 'location-map') locationMapAssetFilesTotal += 1
        else locationSceneAssetFilesTotal += 1
        totalRawBytes += e.uncompSize
        mediaEntries.push(e)
        continue
      }
      const assetMatch = e.name.match(
        /^image\/(trainer|badge|item|location-map|location-scene)\/([a-z0-9][a-z0-9-]{0,63})\.(png|gif|webp|jpg|jpeg)$/,
      )
      if (assetMatch) {
        const [, category, slug] = assetMatch
        variantCounts[category] = (variantCounts[category] || 0) + 1
        assetSlugsByCategory[category].add(slug)
        categoryRawBytes[category] += e.uncompSize
        entryByKey.set(`${category}/${slug}`, e)
        if (category === 'item') itemAssetFilesTotal += 1
        else if (category === 'location-map') locationMapAssetFilesTotal += 1
        else if (category === 'location-scene') locationSceneAssetFilesTotal += 1
        else battleAssetFilesTotal += 1
        totalRawBytes += e.uncompSize
        mediaEntries.push(e)
        continue
      }
      const m = e.name.match(/^image\/([a-z0-9-]+)\/([1-9]\d*)\.(png|gif|webp)$/)
      if (!m) {
        console.error(`FAIL: 非白名单条目: ${e.name}`)
        process.exit(1)
      }
      const v = m[1]
      const idNum = Number.parseInt(m[2], 10)
      variantCounts[v] = (variantCounts[v] || 0) + 1
      if (idNum <= 1025) {
        baseVariantCounts[v] = (baseVariantCounts[v] || 0) + 1
      } else {
        formVariantCounts[v] = (formVariantCounts[v] || 0) + 1
        formFilesTotal += 1
      }
      if (v === 'artwork') artworkIds.add(idNum)
      entryByKey.set(`${v}/${idNum}`, e)
      totalRawBytes += e.uncompSize
      mediaEntries.push(e)
    }

    console.log('-'.repeat(68))
    if (isLocationsPreset) {
      console.log(
        `地点扩展包统计（总图片=${mediaEntries.length}，地点定位图=${locationMapAssetFilesTotal}，地点实景图=${locationSceneAssetFilesTotal}，原始大小=${formatBytes(totalRawBytes)}）:`,
      )
      for (const cat of LOCATION_ASSET_CATEGORIES) {
        const cnt = variantCounts[cat] || 0
        const label = cat === 'location-map' ? '地点定位图' : '地点实景图'
        console.log(`  ${cat.padEnd(16)} ${label} ${String(cnt).padStart(4)} 张 (${formatBytes(categoryRawBytes[cat] || 0)})`)
      }
    } else {
      console.log(
        `变体统计（总图片=${mediaEntries.length}，其中多形态=${formFilesTotal}，对战原图=${battleAssetFilesTotal}，道具图标=${itemAssetFilesTotal}，地点定位图=${locationMapAssetFilesTotal}，地点实景图=${locationSceneAssetFilesTotal}，原始大小=${formatBytes(totalRawBytes)}）:`,
      )
      for (const v of IMAGE_VARIANT_NAMES) {
        const baseCnt = baseVariantCounts[v] || 0
        const formCnt = formVariantCounts[v] || 0
        const maxId = IMAGE_VARIANTS[v].maxId
        const formNote = formCnt > 0 ? `  [+多形态 ${formCnt}]` : ''
        console.log(`  ${v.padEnd(16)} 基础 ${String(baseCnt).padStart(4)}/${String(maxId).padStart(4)} (${((baseCnt / maxId) * 100).toFixed(1)}%)${formNote}`)
      }
      for (const cat of ASSET_IMAGE_CATEGORIES) {
        const cnt = variantCounts[cat] || 0
        const label =
          cat === 'item'
            ? '道具图标'
            : cat === 'location-map'
              ? '地点定位图'
              : cat === 'location-scene'
                ? '地点实景图'
                : '对战原图'
        console.log(`  ${cat.padEnd(16)} ${label} ${String(cnt).padStart(4)} 张 (${formatBytes(categoryRawBytes[cat] || 0)})`)
      }
    }

    const errors = []
    if (isLocationsPreset) {
      if (typeof manifest.fileCount === 'number' && manifest.fileCount !== mediaEntries.length) {
        errors.push(`manifest.fileCount (${manifest.fileCount}) 与实际地点图片数 (${mediaEntries.length}) 不一致`)
      }
      if (!fs.existsSync(LOCATION_MEDIA_PATH)) {
        errors.push(`缺少地点清单文件: ${LOCATION_MEDIA_PATH}`)
      }
    } else {
      for (const rv of BASE_REQUIRED_VARIANTS) {
        const maxId = IMAGE_VARIANTS[rv].maxId
        if ((baseVariantCounts[rv] || 0) < maxId) {
          errors.push(`基础必齐变体 ${rv} 覆盖不足: ${baseVariantCounts[rv] || 0}/${maxId}`)
        }
      }

      // 校验多形态 artwork 覆盖率与必抽 9 个形态 ID
      if (fs.existsSync(FORMS_MEDIA_PATH)) {
        const fm = JSON.parse(await fsp.readFile(FORMS_MEDIA_PATH, 'utf8'))
        const fmIds = (fm.mediaIds || []).filter((x) => Number.isInteger(x) && x > 1025)
        const presentFormArtwork = fmIds.filter((x) => artworkIds.has(x))
        const missingFormArtwork = fmIds.filter((x) => !artworkIds.has(x))
        console.log('-'.repeat(68))
        console.log(
          `多形态 artwork 覆盖: ${presentFormArtwork.length}/${fmIds.length} (${((presentFormArtwork.length / Math.max(1, fmIds.length)) * 100).toFixed(2)}%)` +
          (missingFormArtwork.length ? ` | 缺失: ${missingFormArtwork.slice(0, 15).join(', ')}` : ''),
        )
        if (manifest.includesForms !== true) {
          errors.push('manifest.includesForms 未设为 true')
        }
      }

      // 重点形态 ID 魔数抽检
      let spotOk = 0
      const spotDetails = []
      for (const sid of SPOT_FORM_IDS) {
        const ent = entryByKey.get(`artwork/${sid}`)
        if (!ent) {
          errors.push(`必抽多形态官图缺失: artwork/${sid}`)
          continue
        }
        const buf = await readEntryBuffer(fh, ent)
        if (buf.length >= 32 && hasValidMediaMagic('image', buf)) {
          spotOk += 1
          spotDetails.push(`${sid}(${formatBytes(buf.length)})`)
        } else {
          errors.push(`必抽多形态魔数失败: artwork/${sid} (${buf.length}B)`)
        }
      }
      console.log(`重点形态 artwork 魔数抽检: ${spotOk}/${SPOT_FORM_IDS.length} -> ${spotDetails.join(', ')}`)

      // 校验对战模块训练家立绘与徽章覆盖率及魔数抽检
      if (fs.existsSync(BATTLE_MEDIA_PATH)) {
        const bm = JSON.parse(await fsp.readFile(BATTLE_MEDIA_PATH, 'utf8'))
        console.log('-'.repeat(68))
        for (const cat of BATTLE_ASSET_CATEGORIES) {
          const expectedSlugs = Object.keys(bm?.[cat] || {})
          const present = expectedSlugs.filter((s) => assetSlugsByCategory[cat].has(s))
          const missing = expectedSlugs.filter((s) => !assetSlugsByCategory[cat].has(s))
          console.log(
            `对战原图 ${cat.padEnd(8)} 覆盖: ${present.length}/${expectedSlugs.length} (${((present.length / Math.max(1, expectedSlugs.length)) * 100).toFixed(2)}%)` +
              (missing.length ? ` | 缺失: ${missing.slice(0, 15).join(', ')}` : ''),
          )
          if (missing.length > 0) {
            errors.push(`对战原图 ${cat} 缺失 ${missing.length} 张: ${missing.slice(0, 10).join(', ')}`)
          }
        }
        if (manifest.includesBattleAssets !== true) {
          errors.push('manifest.includesBattleAssets 未设为 true')
        }

        let battleSpotOk = 0
        const battleSpotDetails = []
        for (const key of SPOT_BATTLE_ASSETS) {
          const ent = entryByKey.get(key)
          if (!ent) {
            errors.push(`必抽对战原图缺失: ${key}`)
            continue
          }
          const buf = await readEntryBuffer(fh, ent)
          if (buf.length >= 32 && hasValidMediaMagic('image', buf)) {
            battleSpotOk += 1
            battleSpotDetails.push(`${key}(${formatBytes(buf.length)})`)
          } else {
            errors.push(`必抽对战原图魔数失败: ${key} (${buf.length}B)`)
          }
        }
        console.log(
          `重点对战原图魔数抽检: ${battleSpotOk}/${SPOT_BATTLE_ASSETS.length} -> ${battleSpotDetails.join(', ')}`,
        )
      }

      // 校验道具百科图标覆盖率及核心道具魔数抽检
      if (fs.existsSync(ITEM_MEDIA_PATH)) {
        const im = JSON.parse(await fsp.readFile(ITEM_MEDIA_PATH, 'utf8'))
        const expectedItemSlugs = Object.keys(im?.item || {})
        const presentItems = expectedItemSlugs.filter((s) => assetSlugsByCategory.item.has(s))
        const missingItems = expectedItemSlugs.filter((s) => !assetSlugsByCategory.item.has(s))
        console.log('-'.repeat(68))
        console.log(
          `道具图标 ${'item'.padEnd(8)} 覆盖: ${presentItems.length}/${expectedItemSlugs.length} (${((presentItems.length / Math.max(1, expectedItemSlugs.length)) * 100).toFixed(2)}%)` +
            (missingItems.length ? ` | 缺失: ${missingItems.slice(0, 15).join(', ')}` : ''),
        )
        if (missingItems.length > 0) {
          errors.push(`道具图标 item 缺失 ${missingItems.length} 张: ${missingItems.slice(0, 10).join(', ')}`)
        }
        if (manifest.includesItemAssets !== true) {
          errors.push('manifest.includesItemAssets 未设为 true')
        }
        if (typeof manifest.itemAssetCount === 'number' && manifest.itemAssetCount !== itemAssetFilesTotal) {
          errors.push(`manifest.itemAssetCount (${manifest.itemAssetCount}) 与实际道具图标数 (${itemAssetFilesTotal}) 不一致`)
        }

        let itemSpotOk = 0
        const itemSpotDetails = []
        for (const key of SPOT_ITEM_ASSETS) {
          const ent = entryByKey.get(key)
          if (!ent) {
            errors.push(`必抽道具图标缺失: ${key}`)
            continue
          }
          const buf = await readEntryBuffer(fh, ent)
          if (buf.length >= 32 && hasValidMediaMagic('image', buf)) {
            itemSpotOk += 1
            itemSpotDetails.push(`${key}(${formatBytes(buf.length)})`)
          } else {
            errors.push(`必抽道具图标魔数失败: ${key} (${buf.length}B)`)
          }
        }
        console.log(
          `重点道具图标魔数抽检: ${itemSpotOk}/${SPOT_ITEM_ASSETS.length} -> ${itemSpotDetails.join(', ')}`,
        )
      }
    }

    // 校验地点增强媒体覆盖率与 4 项动图/实景必抽硬断言
    if (fs.existsSync(LOCATION_MEDIA_PATH)) {
      const lm = JSON.parse(await fsp.readFile(LOCATION_MEDIA_PATH, 'utf8'))
      console.log('-'.repeat(68))
      for (const cat of LOCATION_ASSET_CATEGORIES) {
        const expectedSlugs = Object.keys(lm?.[cat] || {})
        const present = expectedSlugs.filter((s) => assetSlugsByCategory[cat].has(s))
        const missing = expectedSlugs.filter((s) => !assetSlugsByCategory[cat].has(s))
        const ratio = present.length / Math.max(1, expectedSlugs.length)
        console.log(
          `地点增强 ${cat.padEnd(14)} 覆盖: ${present.length}/${expectedSlugs.length} (${(ratio * 100).toFixed(2)}%)，原始体积=${formatBytes(categoryRawBytes[cat] || 0)}` +
            (missing.length ? ` | 缺失(${missing.length}): ${missing.slice(0, 15).join(', ')}` : ''),
        )
        if (isLocationsPreset) {
          if (missing.length > 0) {
            errors.push(
              `地点扩展包 ${cat} 未满覆: ${present.length}/${expectedSlugs.length} (缺失 ${missing.slice(0, 10).join(', ')})`,
            )
          }
        } else if (ratio < LOCATION_MIN_COVERAGE) {
          errors.push(
            `地点增强 ${cat} 覆盖率不足 95%: ${present.length}/${expectedSlugs.length} (${(ratio * 100).toFixed(2)}%)`,
          )
        }
      }
      if (manifest.includesLocationAssets !== true) {
        errors.push('manifest.includesLocationAssets 未设为 true')
      }
      if (
        typeof manifest.locationMapAssetCount === 'number' &&
        manifest.locationMapAssetCount !== locationMapAssetFilesTotal
      ) {
        errors.push(
          `manifest.locationMapAssetCount (${manifest.locationMapAssetCount}) 与实际地点定位图数 (${locationMapAssetFilesTotal}) 不一致`,
        )
      }
      if (
        typeof manifest.locationSceneAssetCount === 'number' &&
        manifest.locationSceneAssetCount !== locationSceneAssetFilesTotal
      ) {
        errors.push(
          `manifest.locationSceneAssetCount (${manifest.locationSceneAssetCount}) 与实际地点实景图数 (${locationSceneAssetFilesTotal}) 不一致`,
        )
      }

      const locationSpotChecks = [
        { key: 'location-map/sinnoh-route-221', mode: 'apng' },
        { key: 'location-map/johto-national-park', mode: 'gif8' },
        { key: 'location-scene/sinnoh-route-221', mode: 'image' },
        { key: 'location-scene/johto-national-park', mode: 'image' },
      ]
      let locSpotOk = 0
      const locSpotDetails = []
      for (const check of locationSpotChecks) {
        const ent = entryByKey.get(check.key)
        if (!ent) {
          errors.push(`必抽地点资产缺失: ${check.key}`)
          continue
        }
        const buf = await readEntryBuffer(fh, ent)
        const magicExt = detectImageMagicExt(buf)
        if (check.mode === 'apng') {
          if (buf.length >= 32 && magicExt === 'png' && isAnimatedPng(buf)) {
            locSpotOk += 1
            locSpotDetails.push(`${check.key}[APNG+acTL](${formatBytes(buf.length)})`)
          } else {
            errors.push(
              `必抽地点动图断言失败: ${check.key} (ext=${magicExt || 'unknown'}, acTL=${isAnimatedPng(buf)}, ${buf.length}B)`,
            )
          }
        } else if (check.mode === 'gif8') {
          if (buf.length >= 32 && isGif8(buf)) {
            const gifHeader = buf.subarray(0, 6).toString('ascii')
            locSpotOk += 1
            locSpotDetails.push(`${check.key}[${gifHeader}](${formatBytes(buf.length)})`)
          } else {
            errors.push(
              `必抽地点 GIF8 断言失败: ${check.key} (ext=${magicExt || 'unknown'}, ${buf.length}B)`,
            )
          }
        } else if (buf.length >= 32 && hasValidMediaMagic('image', buf)) {
          locSpotOk += 1
          locSpotDetails.push(`${check.key}[${magicExt}](${formatBytes(buf.length)})`)
        } else {
          errors.push(`必抽地点实景图魔数失败: ${check.key} (${buf.length}B)`)
        }
      }
      console.log(
        `重点地点增强动图/实景硬断言: ${locSpotOk}/${locationSpotChecks.length} -> ${locSpotDetails.join(', ')}`,
      )
    }

    // Android 硬上限余量检查
    const totalEntries = entries.length
    const entryHeadroom = MAX_TOTAL_ENTRIES - totalEntries
    const sizeHeadroom = MAX_TOTAL_SIZE_BYTES - stat.size
    const rawSizeHeadroom = MAX_TOTAL_SIZE_BYTES - totalRawBytes
    console.log('-'.repeat(68))
    console.log(
      `容量边界 (Android 上限): 条目 ${totalEntries}/${MAX_TOTAL_ENTRIES} (余量 ${entryHeadroom}) | ZIP ${formatBytes(stat.size)}/4.00 GiB (余量 ${formatBytes(sizeHeadroom)}) | 原始 ${formatBytes(totalRawBytes)}/4.00 GiB (余量 ${formatBytes(rawSizeHeadroom)})`,
    )
    if (totalEntries > MAX_TOTAL_ENTRIES) {
      errors.push(`ZIP 总条目超限: ${totalEntries} > ${MAX_TOTAL_ENTRIES}`)
    }
    if (stat.size > MAX_TOTAL_SIZE_BYTES) {
      errors.push(`ZIP 总大小超限: ${stat.size} > ${MAX_TOTAL_SIZE_BYTES}`)
    }
    if (totalRawBytes > MAX_TOTAL_SIZE_BYTES) {
      errors.push(`原始总大小超限: ${totalRawBytes} > ${MAX_TOTAL_SIZE_BYTES}`)
    }

    // 3. 随机抽检 20 张图片魔数有效且 >= 32B
    const sampleSize = Math.min(20, mediaEntries.length)
    const chosen = new Set()
    while (chosen.size < sampleSize) {
      chosen.add(Math.floor(Math.random() * mediaEntries.length))
    }
    let sampleOk = 0
    for (const idx of chosen) {
      const entry = mediaEntries[idx]
      const buf = await readEntryBuffer(fh, entry)
      if (buf.length >= 32 && hasValidMediaMagic('image', buf)) {
        sampleOk += 1
      } else {
        errors.push(`抽检魔数失败: ${entry.name} (${buf.length}B)`)
      }
    }
    console.log('-'.repeat(68))
    console.log(`随机魔数抽检: ${sampleOk}/${sampleSize} 通过`)
    console.log('='.repeat(68))

    if (errors.length > 0) {
      console.error('校验结果: FAIL')
      for (const err of errors) console.error(`  - ${err}`)
      process.exit(1)
    }
    console.log('校验结果: PASS')
  } finally {
    await fh.close()
  }
}

main().catch((err) => {
  console.error(`FAIL: ${err?.message || err}`)
  process.exit(1)
})
