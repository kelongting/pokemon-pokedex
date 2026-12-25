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
import { IMAGE_VARIANTS, IMAGE_VARIANT_NAMES, hasValidMediaMagic } from '../shared/mediaRegistry.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')
const DEFAULT_ZIP = path.join(ROOT_DIR, 'packs', 'pokemon-all-images-gen1-9.zip')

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

    const mediaEntries = []
    const variantCounts = {}
    let totalRawBytes = 0
    for (const e of entries) {
      if (e.name === 'manifest.json' || e.name.endsWith('/')) continue
      const m = e.name.match(/^image\/([a-z0-9-]+)\/([1-9]\d*)\.(png|gif|webp)$/)
      if (!m) {
        console.error(`FAIL: 非白名单条目: ${e.name}`)
        process.exit(1)
      }
      const v = m[1]
      variantCounts[v] = (variantCounts[v] || 0) + 1
      totalRawBytes += e.uncompSize
      mediaEntries.push(e)
    }

    console.log('-'.repeat(68))
    console.log(`变体统计（总图片=${mediaEntries.length}，原始大小=${formatBytes(totalRawBytes)}）:`)
    for (const v of IMAGE_VARIANT_NAMES) {
      const cnt = variantCounts[v] || 0
      const maxId = IMAGE_VARIANTS[v].maxId
      console.log(`  ${v.padEnd(16)} ${String(cnt).padStart(4)} / ${String(maxId).padStart(4)} (${((cnt / maxId) * 100).toFixed(1)}%)`)
    }

    // 校验核心 artwork 覆盖 1025/1025
    const errors = []
    if ((variantCounts.artwork || 0) < 1025) {
      errors.push(`artwork 覆盖不足: ${variantCounts.artwork || 0}/1025`)
    }
    if ((variantCounts['artwork-shiny'] || 0) < 1025) {
      errors.push(`artwork-shiny 覆盖不足: ${variantCounts['artwork-shiny'] || 0}/1025`)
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
