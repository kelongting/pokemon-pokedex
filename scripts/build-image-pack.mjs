#!/usr/bin/env node
/**
 * 宝可梦全世代图片离线导入包构建脚本（零第三方依赖）
 *
 * 用法：
 *   node scripts/build-image-pack.mjs --preset=all --concurrency=24 --out=packs/pokemon-all-images-gen1-9.zip
 *   node scripts/build-image-pack.mjs --preset=core
 *   node scripts/build-image-pack.mjs --preset=core --limit=5 --keep-staging
 */

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ASSET_IMAGE_CATEGORIES,
  IMAGE_VARIANTS,
  IMAGE_VARIANT_NAMES,
  detectImageMagicExt,
  extFromUrlAndHeader,
  hasValidMediaMagic,
  isAcceptableUpstreamContentType,
} from '../shared/mediaRegistry.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')
const STAGING_DIR = path.join(ROOT_DIR, '.cache', 'pack-staging')
const LOCAL_MEDIA_CACHE_DIR = path.join(ROOT_DIR, '.cache', 'media', 'image')
const FORMS_MEDIA_PATH = path.join(ROOT_DIR, 'public', 'data', 'forms-media-ids.json')
const BATTLE_MEDIA_PATH = path.join(ROOT_DIR, 'public', 'data', 'battle-media-manifest.json')
const DEFAULT_OUT = 'packs/pokemon-all-images-gen1-9.zip'
const CORE_VARIANTS = ['artwork', 'artwork-shiny']
const FORM_ALL_VARIANTS = new Set([
  'artwork',
  'artwork-shiny',
  'home',
  'home-shiny',
  'home-female',
  'showdown',
  'showdown-shiny',
])
const OPTIONAL_SPARSE_VARIANTS = new Set(['home-female', 'showdown', 'showdown-shiny'])
const VALID_EXTS = ['png', 'gif', 'webp']
const ASSET_VALID_EXTS = ['png', 'webp', 'gif', 'jpg', 'jpeg']
const ASSET_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/
const REQUEST_TIMEOUT_MS = 15000
const MAX_RETRIES = 3

// ---------------------------------------------------------------------------
// CLI 参数解析
// ---------------------------------------------------------------------------
function parseArgs(argv) {
  const opts = {
    preset: 'all',
    concurrency: 24,
    out: DEFAULT_OUT,
    keepStaging: false,
    limit: 0,
    reusePack: '',
    noForms: false,
    noBattleAssets: false,
  }
  for (const raw of argv) {
    if (raw === '--keep-staging') {
      opts.keepStaging = true
    } else if (raw === '--no-forms') {
      opts.noForms = true
    } else if (raw === '--no-battle-assets') {
      opts.noBattleAssets = true
    } else if (raw.startsWith('--reuse-pack=')) {
      opts.reusePack = raw.slice('--reuse-pack='.length).trim()
    } else if (raw.startsWith('--preset=')) {
      opts.preset = raw.slice('--preset='.length).trim()
    } else if (raw.startsWith('--concurrency=')) {
      const n = Number.parseInt(raw.slice('--concurrency='.length), 10)
      if (Number.isFinite(n) && n >= 1 && n <= 64) opts.concurrency = n
    } else if (raw.startsWith('--out=')) {
      opts.out = raw.slice('--out='.length).trim()
    } else if (raw.startsWith('--limit=')) {
      const n = Number.parseInt(raw.slice('--limit='.length), 10)
      if (Number.isFinite(n) && n >= 1) opts.limit = n
    }
  }
  if (opts.preset !== 'all' && opts.preset !== 'core') {
    throw new Error(`不支持的 --preset 参数: ${opts.preset}（仅支持 all | core）`)
  }
  return opts
}

function loadFormMediaIds() {
  if (!fs.existsSync(FORMS_MEDIA_PATH)) return []
  try {
    const data = JSON.parse(fs.readFileSync(FORMS_MEDIA_PATH, 'utf8'))
    const ids = Array.isArray(data?.mediaIds) ? data.mediaIds : []
    return ids.filter((x) => Number.isInteger(x) && x > 1025)
  } catch {
    return []
  }
}

function loadBattleMediaManifest() {
  if (!fs.existsSync(BATTLE_MEDIA_PATH)) return { trainer: [], badge: [] }
  try {
    const data = JSON.parse(fs.readFileSync(BATTLE_MEDIA_PATH, 'utf8'))
    const result = {}
    for (const category of ASSET_IMAGE_CATEGORIES) {
      const rawMap = data?.[category]
      const list = []
      if (rawMap && typeof rawMap === 'object') {
        for (const [slug, entry] of Object.entries(rawMap)) {
          if (!ASSET_SLUG_RE.test(slug) || !entry || !Array.isArray(entry.urls)) continue
          const urls = entry.urls.filter((u) => typeof u === 'string' && u.startsWith('https://'))
          if (urls.length > 0) list.push({ slug, urls })
        }
      }
      list.sort((a, b) => a.slug.localeCompare(b.slug))
      result[category] = list
    }
    return result
  } catch {
    return { trainer: [], badge: [] }
  }
}

function restorePackToStaging(zipPath, stagingDir) {
  return new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/unzip', ['-oq', zipPath, 'image/*', '-d', stagingDir], {
      stdio: 'inherit',
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`/usr/bin/unzip 恢复旧包失败，退出码 ${code}`))
    })
  })
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function atomicWriteFile(destPath, buf) {
  await fsp.mkdir(path.dirname(destPath), { recursive: true })
  const tmpPath = `${destPath}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  try {
    await fsp.writeFile(tmpPath, buf)
    await fsp.rename(tmpPath, destPath)
  } catch (err) {
    await fsp.rm(tmpPath, { force: true }).catch(() => {})
    throw err
  }
}

function findExistingStagedFile(variantDir, id, exts = VALID_EXTS) {
  for (const ext of exts) {
    const p = path.join(variantDir, `${id}.${ext}`)
    try {
      const st = fs.statSync(p)
      if (st.isFile() && st.size >= 32) {
        return { path: p, size: st.size, ext }
      }
    } catch {
      // ignore
    }
  }
  return null
}

// ---------------------------------------------------------------------------
// 单张下载（含 404 快速跳过 + 429/5xx/网络错误 3 次指数退避重试 + 魔数校验）
// ---------------------------------------------------------------------------
async function fetchWithRetry(url, kind, extraHeaders = null) {
  let lastStatus = 0
  let lastErr = null
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'PokedexLiquidGlass-PackBuilder/1.0',
          Accept: 'image/webp,image/png,image/gif,image/*,*/*;q=0.8',
          ...(extraHeaders || {}),
        },
      })
      clearTimeout(timer)
      lastStatus = res.status

      if (res.status === 404) {
        // 资源确实不存在，不重试，立刻返回以便回退下一个备选 URL
        return { ok: false, notFound: true, status: 404 }
      }

      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`HTTP ${res.status}`)
        if (attempt < MAX_RETRIES) {
          const backoff = 450 * (2 ** attempt) + Math.floor(Math.random() * 200)
          await sleep(backoff)
          continue
        }
        return { ok: false, rateLimited: res.status === 429, status: res.status, error: lastErr.message }
      }

      if (!res.ok) {
        return { ok: false, status: res.status, error: `HTTP ${res.status}` }
      }

      const headerType = res.headers.get('content-type') || ''
      if (!isAcceptableUpstreamContentType(kind, headerType)) {
        return { ok: false, status: res.status, error: `非图片响应头: ${headerType}` }
      }

      const arrayBuf = await res.arrayBuffer()
      const buf = Buffer.from(arrayBuf)
      if (buf.length < 32 || !hasValidMediaMagic(kind, buf)) {
        return { ok: false, status: res.status, error: `魔数或体积校验失败 (${buf.length}B)` }
      }

      return { ok: true, buf, headerType, url }
    } catch (err) {
      clearTimeout(timer)
      lastErr = err
      if (attempt < MAX_RETRIES) {
        const backoff = 450 * (2 ** attempt) + Math.floor(Math.random() * 200)
        await sleep(backoff)
        continue
      }
    }
  }
  return {
    ok: false,
    status: lastStatus,
    error: lastErr?.message || String(lastErr || '未知网络错误'),
  }
}

async function downloadVariantId(variant, spec, id, variantDir) {
  const existing = findExistingStagedFile(variantDir, id)
  if (existing) {
    return { status: 'cached', size: existing.size }
  }

  const urls = spec.urls(id)
  let sawNetworkErr = false
  let sawRateLimit = false
  let lastError = ''

  for (let i = 0; i < urls.length; i += 1) {
    const url = urls[i]
    const result = await fetchWithRetry(url, 'image')
    if (result.ok) {
      const ext = extFromUrlAndHeader(result.url, result.headerType, spec.ext)
      const dest = path.join(variantDir, `${id}.${ext}`)
      await atomicWriteFile(dest, result.buf)
      return { status: 'downloaded', size: result.buf.length }
    }
    if (result.rateLimited) sawRateLimit = true
    if (!result.notFound) {
      sawNetworkErr = true
      lastError = result.error || `HTTP ${result.status}`
    } else if (i === 0 && variant === 'home-female') {
      // jsDelivr 与 raw 源同步，home-female 绝大多数无雌性差分，404 即跳过避免翻倍请求
      return { status: 'missing' }
    }
  }

  if (sawNetworkErr) {
    return { status: 'failed', rateLimited: sawRateLimit, error: lastError }
  }
  return { status: 'missing' }
}

async function downloadBattleAsset(category, slug, urls, categoryDir) {
  const existing = findExistingStagedFile(categoryDir, slug, ASSET_VALID_EXTS)
  if (existing) {
    return { status: 'cached', size: existing.size }
  }

  // 若本地运行缓存已有合法图片，直接复用并按真实魔数落盘
  const localCacheDir = path.join(LOCAL_MEDIA_CACHE_DIR, category)
  const cachedLocal = findExistingStagedFile(localCacheDir, slug, ASSET_VALID_EXTS)
  if (cachedLocal) {
    try {
      const buf = await fsp.readFile(cachedLocal.path)
      const realExt = detectImageMagicExt(buf)
      if (buf.length >= 32 && realExt) {
        const dest = path.join(categoryDir, `${slug}.${realExt}`)
        await atomicWriteFile(dest, buf)
        return { status: 'cached', size: buf.length }
      }
    } catch {
      // 回退在线下载
    }
  }

  let sawNetworkErr = false
  let sawRateLimit = false
  let lastError = ''

  for (const url of urls) {
    let extraHeaders = { 'User-Agent': 'Mozilla/5.0 (compatible; PokedexDesktop/1.0)' }
    try {
      const host = new URL(url).hostname.toLowerCase()
      if (host === 'media.52poke.com' || host.endsWith('.52poke.com')) {
        extraHeaders = {
          ...extraHeaders,
          Referer: 'https://wiki.52poke.com/',
        }
      }
    } catch {
      continue
    }

    const result = await fetchWithRetry(url, 'image', extraHeaders)
    if (result.ok) {
      const realExt = detectImageMagicExt(result.buf) || extFromUrlAndHeader(result.url, result.headerType, 'webp')
      const dest = path.join(categoryDir, `${slug}.${realExt}`)
      await atomicWriteFile(dest, result.buf)
      return { status: 'downloaded', size: result.buf.length }
    }
    if (result.rateLimited) sawRateLimit = true
    if (!result.notFound) {
      sawNetworkErr = true
      lastError = result.error || `HTTP ${result.status}`
    }
  }

  if (sawNetworkErr) {
    return { status: 'failed', rateLimited: sawRateLimit, error: lastError }
  }
  return { status: 'missing' }
}

// ---------------------------------------------------------------------------
// 并发队列执行
// ---------------------------------------------------------------------------
async function runWithConcurrency(items, concurrency, workerFn) {
  let cursor = 0
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const idx = cursor
      cursor += 1
      if (idx >= items.length) break
      await workerFn(items[idx], idx)
    }
  })
  await Promise.all(workers)
}

// ---------------------------------------------------------------------------
// 纯 Node ZIP Store (method=0) 兜底打包器（无需外部 zip 命令）
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let c = i
    for (let j = 0; j < 8; j += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function writeAll(ws, buf) {
  return new Promise((resolve, reject) => {
    if (ws.write(buf)) {
      resolve()
    } else {
      ws.once('drain', resolve)
      ws.once('error', reject)
    }
  })
}

async function createStoreZipNode(stagingDir, outZipPath, relEntries) {
  await fsp.mkdir(path.dirname(outZipPath), { recursive: true })
  const tmpZip = `${outZipPath}.${process.pid}.tmp`
  const ws = fs.createWriteStream(tmpZip)
  const centralRecords = []
  let offset = 0

  try {
    for (const relPath of relEntries) {
      const absPath = path.join(stagingDir, relPath)
      const data = await fsp.readFile(absPath)
      const nameBuf = Buffer.from(relPath.replace(/\\/g, '/'), 'utf8')
      const crc = crc32(data)
      const size = data.length

      const lfh = Buffer.alloc(30)
      lfh.writeUInt32LE(0x04034b50, 0)
      lfh.writeUInt16LE(20, 4)
      lfh.writeUInt16LE(0x0800, 6) // UTF-8
      lfh.writeUInt16LE(0, 8) // Store
      lfh.writeUInt16LE(0, 10)
      lfh.writeUInt16LE(0, 12)
      lfh.writeUInt32LE(crc, 14)
      lfh.writeUInt32LE(size, 18)
      lfh.writeUInt32LE(size, 22)
      lfh.writeUInt16LE(nameBuf.length, 26)
      lfh.writeUInt16LE(0, 28)

      await writeAll(ws, lfh)
      await writeAll(ws, nameBuf)
      await writeAll(ws, data)

      const cdh = Buffer.alloc(46)
      cdh.writeUInt32LE(0x02014b50, 0)
      cdh.writeUInt16LE(20, 4)
      cdh.writeUInt16LE(20, 6)
      cdh.writeUInt16LE(0x0800, 8)
      cdh.writeUInt16LE(0, 10)
      cdh.writeUInt16LE(0, 12)
      cdh.writeUInt16LE(0, 14)
      cdh.writeUInt32LE(crc, 16)
      cdh.writeUInt32LE(size, 20)
      cdh.writeUInt32LE(size, 24)
      cdh.writeUInt16LE(nameBuf.length, 28)
      cdh.writeUInt16LE(0, 30)
      cdh.writeUInt16LE(0, 32)
      cdh.writeUInt16LE(0, 34)
      cdh.writeUInt16LE(0, 36)
      cdh.writeUInt32LE(0, 38)
      cdh.writeUInt32LE(offset, 42)
      centralRecords.push(Buffer.concat([cdh, nameBuf]))

      offset += 30 + nameBuf.length + size
    }

    const cdOffset = offset
    let cdSize = 0
    for (const rec of centralRecords) {
      await writeAll(ws, rec)
      cdSize += rec.length
    }

    const eocd = Buffer.alloc(22)
    eocd.writeUInt32LE(0x06054b50, 0)
    eocd.writeUInt16LE(0, 4)
    eocd.writeUInt16LE(0, 6)
    eocd.writeUInt16LE(centralRecords.length, 8)
    eocd.writeUInt16LE(centralRecords.length, 10)
    eocd.writeUInt32LE(cdSize, 12)
    eocd.writeUInt32LE(cdOffset, 16)
    eocd.writeUInt16LE(0, 20)
    await writeAll(ws, eocd)

    await new Promise((resolve, reject) => {
      ws.end((err) => (err ? reject(err) : resolve()))
    })
    await fsp.rename(tmpZip, outZipPath)
  } catch (err) {
    ws.destroy()
    await fsp.rm(tmpZip, { force: true }).catch(() => {})
    throw err
  }
}

function runSystemZip(stagingDir, outZipPath) {
  return new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/zip', ['-0', '-rq', outZipPath, 'manifest.json', 'image'], {
      cwd: stagingDir,
      stdio: 'inherit',
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`/usr/bin/zip 退出码 ${code}`))
    })
  })
}

async function packZip(stagingDir, outZipPath, relEntries) {
  await fsp.mkdir(path.dirname(outZipPath), { recursive: true })
  const tmpZip = `${outZipPath}.${process.pid}.building.zip`
  await fsp.rm(tmpZip, { force: true })

  if (fs.existsSync('/usr/bin/zip')) {
    console.log(`[pack] 使用 /usr/bin/zip -0 -rq 原子打包 -> ${outZipPath}`)
    try {
      await runSystemZip(stagingDir, tmpZip)
      await fsp.rename(tmpZip, outZipPath)
      return 'system-zip'
    } catch (err) {
      console.warn(`[pack] 系统 zip 失败 (${err.message})，回退纯 Node Store 打包器`)
      await fsp.rm(tmpZip, { force: true }).catch(() => {})
    }
  }
  console.log(`[pack] 使用纯 Node ZIP Store 原子打包 -> ${outZipPath}`)
  await createStoreZipNode(stagingDir, tmpZip, relEntries)
  await fsp.rename(tmpZip, outZipPath)
  return 'node-store'
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------
async function main() {
  const opts = parseArgs(process.argv.slice(2))
  const outZipPath = path.isAbsolute(opts.out) ? opts.out : path.join(ROOT_DIR, opts.out)
  const reuseZipPath = opts.reusePack
    ? (path.isAbsolute(opts.reusePack) ? opts.reusePack : path.join(ROOT_DIR, opts.reusePack))
    : ''
  const targetVariants = opts.preset === 'core' ? CORE_VARIANTS : [...IMAGE_VARIANT_NAMES]
  const formMediaIds = !opts.noForms && opts.limit === 0 ? loadFormMediaIds() : []
  const includesForms = formMediaIds.length > 0
  const battleManifest =
    opts.preset === 'all' && !opts.noBattleAssets && opts.limit === 0
      ? loadBattleMediaManifest()
      : { trainer: [], badge: [] }
  const totalBattleTargets = ASSET_IMAGE_CATEGORIES.reduce(
    (sum, cat) => sum + (battleManifest[cat]?.length || 0),
    0,
  )
  const includesBattleAssets = totalBattleTargets > 0

  const startMs = Date.now()
  console.log(
    `[pack] 开始构建离线图片包 preset=${opts.preset} concurrency=${opts.concurrency} variants=${targetVariants.length} forms=${formMediaIds.length} battleAssets=${totalBattleTargets}`,
  )
  console.log(`[pack] 暂存目录: ${STAGING_DIR}`)
  console.log(`[pack] 输出文件: ${outZipPath}`)

  await fsp.mkdir(path.join(STAGING_DIR, 'image'), { recursive: true })

  if (reuseZipPath) {
    if (!fs.existsSync(reuseZipPath)) {
      throw new Error(`--reuse-pack 指定的旧包不存在: ${reuseZipPath}`)
    }
    const rStart = Date.now()
    console.log(`[pack] 正在从旧包恢复基础图片 -> ${reuseZipPath}`)
    await restorePackToStaging(reuseZipPath, STAGING_DIR)
    console.log(`[pack] ✓ 旧包恢复完成 (${((Date.now() - rStart) / 1000).toFixed(1)}s)`)
  }

  const variantStats = {}
  const relEntries = ['manifest.json']
  let grandFiles = 0
  let grandBytes = 0
  let formFileCount = 0
  let totalRateLimited = 0
  let totalFailed = 0

  for (const variant of targetVariants) {
    const spec = IMAGE_VARIANTS[variant]
    const maxId = opts.limit > 0 ? Math.min(opts.limit, spec.maxId) : spec.maxId
    const variantDir = path.join(STAGING_DIR, 'image', variant)
    await fsp.mkdir(variantDir, { recursive: true })

    const baseIds = reuseZipPath ? [] : Array.from({ length: maxId }, (_, i) => i + 1)
    const variantFormIds = includesForms && FORM_ALL_VARIANTS.has(variant) ? formMediaIds : []
    const ids = [...baseIds, ...variantFormIds]

    if (ids.length > 0) {
      let done = 0
      let downloaded = 0
      let cached = 0
      let missing = 0
      let failed = 0
      let rateLimited = 0
      let bytes = 0
      const vStart = Date.now()
      let lastLog = 0
      const failSamples = []

      await runWithConcurrency(ids, opts.concurrency, async (id) => {
        const res = await downloadVariantId(variant, spec, id, variantDir)
        done += 1
        if (res.status === 'downloaded') {
          downloaded += 1
          bytes += res.size
        } else if (res.status === 'cached') {
          cached += 1
          bytes += res.size
        } else if (res.status === 'missing') {
          missing += 1
        } else {
          failed += 1
          if (res.rateLimited) rateLimited += 1
          if (failSamples.length < 5) failSamples.push(`#${id}: ${res.error}`)
        }

        const now = Date.now()
        if (done === ids.length || now - lastLog >= 1500) {
          lastLog = now
          const pct = ((done / ids.length) * 100).toFixed(1)
          const sec = ((now - vStart) / 1000).toFixed(1)
          process.stdout.write(
            `\r[pack] ${variant.padEnd(15)} ${String(done).padStart(4)}/${ids.length} (${pct}%) | 新下=${downloaded} 复用=${cached} 缺失=${missing} 失败=${failed} | ${formatBytes(bytes)} | ${sec}s`,
          )
        }
      })
      process.stdout.write('\n')

      if (failSamples.length > 0) {
        console.warn(`[pack]   ${variant} 失败样本: ${failSamples.join('; ')}`)
      }

      totalFailed += failed
      totalRateLimited += rateLimited

      const isCoreCheck = ['artwork', 'artwork-shiny', 'home', 'home-shiny'].includes(variant)
      if (!reuseZipPath && isCoreCheck && maxId >= 50 && failed / ids.length > 0.02) {
        throw new Error(
          `核心变体 ${variant} 失败率过高 (${failed}/${ids.length} = ${((failed / ids.length) * 100).toFixed(2)}%)，触发熔断停止！`,
        )
      }
    }

    // 扫描该变体最终实盘文件（含基础 1..maxId 与多形态 >1025）
    const files = (await fsp.readdir(variantDir))
      .filter((f) => /^[1-9]\d*\.(png|gif|webp)$/.test(f))
      .sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10))

    let actualBytes = 0
    let vFormFiles = 0
    for (const f of files) {
      const idNum = Number.parseInt(f, 10)
      if (idNum > 1025) vFormFiles += 1
      const st = await fsp.stat(path.join(variantDir, f))
      actualBytes += st.size
      relEntries.push(`image/${variant}/${f}`)
    }
    variantStats[variant] = files.length
    grandFiles += files.length
    grandBytes += actualBytes
    formFileCount += vFormFiles

    const sparseTag = OPTIONAL_SPARSE_VARIANTS.has(variant) ? '（部分精灵无差分）' : ''
    const formTag = vFormFiles > 0 ? `（含多形态 ${vFormFiles} 张）` : ''
    console.log(
      `[pack] ✓ ${variant}: ${files.length} 张，${formatBytes(actualBytes)} ${formTag}${sparseTag}`,
    )
  }

  let trainerAssetCount = 0
  let badgeAssetCount = 0
  if (includesBattleAssets) {
    const assetConcurrency = Math.min(opts.concurrency, 8)
    for (const category of ASSET_IMAGE_CATEGORIES) {
      const items = battleManifest[category] || []
      const categoryDir = path.join(STAGING_DIR, 'image', category)
      await fsp.mkdir(categoryDir, { recursive: true })

      if (items.length > 0) {
        let done = 0
        let downloaded = 0
        let cached = 0
        let missing = 0
        let failed = 0
        let rateLimited = 0
        let bytes = 0
        const vStart = Date.now()
        let lastLog = 0
        const failSamples = []

        await runWithConcurrency(items, assetConcurrency, async ({ slug, urls }) => {
          const res = await downloadBattleAsset(category, slug, urls, categoryDir)
          done += 1
          if (res.status === 'downloaded') {
            downloaded += 1
            bytes += res.size
          } else if (res.status === 'cached') {
            cached += 1
            bytes += res.size
          } else if (res.status === 'missing') {
            missing += 1
          } else {
            failed += 1
            if (res.rateLimited) rateLimited += 1
            if (failSamples.length < 5) failSamples.push(`${slug}: ${res.error}`)
          }

          const now = Date.now()
          if (done === items.length || now - lastLog >= 1500) {
            lastLog = now
            const pct = ((done / items.length) * 100).toFixed(1)
            const sec = ((now - vStart) / 1000).toFixed(1)
            process.stdout.write(
              `\r[pack] ${category.padEnd(15)} ${String(done).padStart(4)}/${items.length} (${pct}%) | 新下=${downloaded} 复用=${cached} 缺失=${missing} 失败=${failed} | ${formatBytes(bytes)} | ${sec}s`,
            )
          }
        })
        process.stdout.write('\n')

        if (failSamples.length > 0) {
          console.warn(`[pack]   ${category} 失败样本: ${failSamples.join('; ')}`)
        }

        totalFailed += failed
        totalRateLimited += rateLimited
      }

      const files = (await fsp.readdir(categoryDir))
        .filter((f) => /^[a-z0-9][a-z0-9-]{0,63}\.(png|webp|gif|jpg|jpeg)$/.test(f))
        .sort()

      let actualBytes = 0
      for (const f of files) {
        const st = await fsp.stat(path.join(categoryDir, f))
        actualBytes += st.size
        relEntries.push(`image/${category}/${f}`)
      }
      variantStats[category] = files.length
      grandFiles += files.length
      grandBytes += actualBytes
      if (category === 'trainer') trainerAssetCount = files.length
      if (category === 'badge') badgeAssetCount = files.length

      console.log(`[pack] ✓ ${category}: ${files.length} 张，${formatBytes(actualBytes)}（对战模块原图）`)
    }
  }

  const manifest = {
    format: 'pokedex-image-pack',
    version: 1,
    packName:
      opts.preset === 'core'
        ? '宝可梦核心官图离线包 (Gen 1-9)'
        : '宝可梦全世代图片离线包 (Gen 1-9)',
    preset: opts.preset,
    createdAt: new Date().toISOString(),
    pokemonRange: [1, opts.limit > 0 ? opts.limit : 1025],
    includesForms,
    basePokemonCount: 1025,
    formMediaIdsCount: formMediaIds.length,
    formFileCount,
    includesBattleAssets: trainerAssetCount > 0 || badgeAssetCount > 0,
    trainerAssetCount,
    badgeAssetCount,
    variants: variantStats,
    fileCount: grandFiles,
    totalBytes: grandBytes,
  }
  await atomicWriteFile(path.join(STAGING_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2))

  let packerUsed = ''
  if (opts.preset === 'core' || opts.limit > 0) {
    const tmpCore = `${outZipPath}.${process.pid}.building.zip`
    await fsp.rm(tmpCore, { force: true })
    await createStoreZipNode(STAGING_DIR, tmpCore, relEntries)
    await fsp.rename(tmpCore, outZipPath)
    packerUsed = 'node-store'
  } else {
    packerUsed = await packZip(STAGING_DIR, outZipPath, relEntries)
  }

  const zipStat = await fsp.stat(outZipPath)
  const elapsed = ((Date.now() - startMs) / 1000).toFixed(1)
  console.log('='.repeat(68))
  console.log(`[pack] 构建完成 (${packerUsed})，耗时 ${elapsed}s`)
  console.log(
    `[pack] 文件总数: ${grandFiles} 张（其中多形态文件 ${formFileCount} 张 / ${formMediaIds.length} 个形态 ID，训练家立绘 ${trainerAssetCount} 张，徽章 ${badgeAssetCount} 张），原始总体积: ${formatBytes(grandBytes)}`,
  )
  console.log(`[pack] ZIP 体积: ${formatBytes(zipStat.size)} -> ${outZipPath}`)
  console.log(`[pack] 失败总数: ${totalFailed}（其中 429 限流: ${totalRateLimited}）`)
  console.log('='.repeat(68))

  if (!opts.keepStaging) {
    await fsp.rm(STAGING_DIR, { recursive: true, force: true })
    console.log(`[pack] 已自动清理暂存目录: ${STAGING_DIR}`)
  } else {
    console.log(`[pack] 保留暂存目录 (--keep-staging): ${STAGING_DIR}`)
  }
}

main().catch((err) => {
  console.error(`[pack] FAIL: ${err?.message || err}`)
  process.exit(1)
})
