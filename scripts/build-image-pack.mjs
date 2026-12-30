#!/usr/bin/env node
/**
 * 宝可梦全世代图片离线导入包构建脚本（零第三方依赖）
 *
 * 用法：
 *   node scripts/build-image-pack.mjs --preset=all --concurrency=24 --out=packs/pokemon-all-images-gen1-9.zip
 *   node scripts/build-image-pack.mjs --preset=all --reuse-pack=packs/pokemon-all-images-gen1-9.zip --out=packs/pokemon-all-images-gen1-9.zip
 *   node scripts/build-image-pack.mjs --preset=locations --reuse-pack=packs/pokemon-all-images-gen1-9.zip
 *   node scripts/build-image-pack.mjs --preset=core
 *   node scripts/build-image-pack.mjs --preset=core --limit=5 --keep-staging
 *   node scripts/build-image-pack.mjs --preset=all --no-item-assets
 *   node scripts/build-image-pack.mjs --preset=all --no-location-assets
 */

import { spawn, spawnSync } from 'node:child_process'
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
const ITEM_MEDIA_PATH = path.join(ROOT_DIR, 'public', 'data', 'item-media-manifest.json')
const LOCATION_MEDIA_PATH = path.join(ROOT_DIR, 'public', 'data', 'location-media-manifest.json')
const BATTLE_ASSET_CATEGORIES = Object.freeze(['trainer', 'badge'])
const LOCATION_ASSET_CATEGORIES = Object.freeze(['location-map', 'location-scene'])
const LOCATION_ASSET_CONCURRENCY = 5
const DEFAULT_OUT = 'packs/pokemon-all-images-gen1-9.zip'
const DEFAULT_LOCATIONS_OUT = 'packs/pokemon-locations-pack.zip'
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
  let outExplicit = false
  const opts = {
    preset: 'all',
    concurrency: 24,
    out: DEFAULT_OUT,
    keepStaging: false,
    limit: 0,
    reusePack: '',
    noForms: false,
    noBattleAssets: false,
    noItemAssets: false,
    noLocationAssets: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i]
    const takeValue = (flag) => {
      if (raw.startsWith(`${flag}=`)) return raw.slice(flag.length + 1).trim()
      if (raw === flag && i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
        i += 1
        return argv[i].trim()
      }
      return null
    }
    if (raw === '--keep-staging') {
      opts.keepStaging = true
    } else if (raw === '--no-forms') {
      opts.noForms = true
    } else if (raw === '--no-battle-assets') {
      opts.noBattleAssets = true
    } else if (raw === '--no-item-assets') {
      opts.noItemAssets = true
    } else if (raw === '--no-location-assets') {
      opts.noLocationAssets = true
    } else {
      const reusePack = takeValue('--reuse-pack')
      if (reusePack !== null) {
        opts.reusePack = reusePack
        continue
      }
      const preset = takeValue('--preset')
      if (preset !== null) {
        opts.preset = preset
        continue
      }
      const concurrency = takeValue('--concurrency')
      if (concurrency !== null) {
        const n = Number.parseInt(concurrency, 10)
        if (Number.isFinite(n) && n >= 1 && n <= 64) opts.concurrency = n
        continue
      }
      const out = takeValue('--out')
      if (out !== null) {
        opts.out = out
        outExplicit = true
        continue
      }
      const limit = takeValue('--limit')
      if (limit !== null) {
        const n = Number.parseInt(limit, 10)
        if (Number.isFinite(n) && n >= 1) opts.limit = n
      }
    }
  }
  if (opts.preset !== 'all' && opts.preset !== 'core' && opts.preset !== 'locations') {
    throw new Error(`不支持的 --preset 参数: ${opts.preset}（仅支持 all | core | locations）`)
  }
  if (opts.preset === 'locations' && !outExplicit) {
    opts.out = DEFAULT_LOCATIONS_OUT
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

function loadAssetCategoriesFromFile(filePath, allowedCategories, acc) {
  if (!fs.existsSync(filePath)) return
  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    for (const category of allowedCategories) {
      const rawMap = data?.[category]
      if (!rawMap || typeof rawMap !== 'object') continue
      for (const [slug, entry] of Object.entries(rawMap)) {
        if (!ASSET_SLUG_RE.test(slug) || !entry || !Array.isArray(entry.urls)) continue
        const urls = entry.urls.filter((u) => typeof u === 'string' && u.startsWith('https://'))
        if (urls.length > 0) {
          acc[category].set(slug, { slug, urls })
        }
      }
    }
  } catch {
    // 忽略损坏或不可读的 manifest 文件
  }
}

function loadAssetMediaManifests({ includeBattleAssets, includeItemAssets, includeLocationAssets }) {
  /** @type {Record<string, Map<string, { slug: string, urls: string[] }>>} */
  const acc = {}
  for (const category of ASSET_IMAGE_CATEGORIES) {
    acc[category] = new Map()
  }

  if (includeBattleAssets) {
    loadAssetCategoriesFromFile(BATTLE_MEDIA_PATH, BATTLE_ASSET_CATEGORIES, acc)
  }
  if (includeItemAssets) {
    loadAssetCategoriesFromFile(ITEM_MEDIA_PATH, ['item'], acc)
  }
  if (includeLocationAssets) {
    loadAssetCategoriesFromFile(LOCATION_MEDIA_PATH, LOCATION_ASSET_CATEGORIES, acc)
  }

  const result = {}
  for (const category of ASSET_IMAGE_CATEGORIES) {
    const list = Array.from(acc[category].values())
    list.sort((a, b) => a.slug.localeCompare(b.slug))
    result[category] = list
  }
  return result
}

function readReusePackManifest(zipPath) {
  if (!fs.existsSync('/usr/bin/unzip')) return null
  try {
    const res = spawnSync('/usr/bin/unzip', ['-p', zipPath, 'manifest.json'], {
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
    })
    if (res.status !== 0 || !res.stdout) return null
    const parsed = JSON.parse(res.stdout)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function restorePackToStaging(zipPath, stagingDir, includeGlobs = ['image/*']) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      '/usr/bin/unzip',
      ['-oq', zipPath, ...includeGlobs, '-x', '*.DS_Store', '*/.DS_Store', '__MACOSX/*', '-d', stagingDir],
      {
        stdio: 'inherit',
      },
    )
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
          const retryAfterRaw = res.headers.get('retry-after')
          const retryAfterSec = retryAfterRaw ? Number.parseInt(retryAfterRaw, 10) : Number.NaN
          const backoff =
            Number.isFinite(retryAfterSec) && retryAfterSec > 0
              ? Math.min(10000, Math.max(500, retryAfterSec * 1000))
              : 450 * (2 ** attempt) + Math.floor(Math.random() * 200)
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
    rateLimited: lastStatus === 429,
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

async function downloadAsset(category, slug, urls, categoryDir) {
  const existing = findExistingStagedFile(categoryDir, slug, ASSET_VALID_EXTS)
  if (existing) {
    return { status: 'cached', size: existing.size, path: existing.path, ext: existing.ext }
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
        return { status: 'cached', size: buf.length, path: dest, ext: realExt }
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
      const realExt = detectImageMagicExt(result.buf)
      if (!realExt) {
        sawNetworkErr = true
        lastError = '魔数扩展名识别失败'
        continue
      }
      const dest = path.join(categoryDir, `${slug}.${realExt}`)
      await atomicWriteFile(dest, result.buf)
      return { status: 'downloaded', size: result.buf.length, path: dest, ext: realExt }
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

function runSystemZip(stagingDir, outZipPath, includePaths = ['manifest.json', 'image']) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      '/usr/bin/zip',
      ['-0', '-rq', outZipPath, ...includePaths, '-x', '*.tmp', '.DS_Store', '*.DS_Store', '*/.DS_Store', '__MACOSX/*'],
      {
        cwd: stagingDir,
        stdio: 'inherit',
      },
    )
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`/usr/bin/zip 退出码 ${code}`))
    })
  })
}

async function cleanupStagingDir(stagingDir) {
  const rmOpts = { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }
  try {
    await fsp.rm(stagingDir, rmOpts)
    return { cleaned: true }
  } catch (firstErr) {
    // macOS Finder/Spotlight 可能在删除目录瞬间写入 .DS_Store 触发 ENOTEMPTY，先清理全部子项再重试删除目录
    try {
      const entries = await fsp.readdir(stagingDir)
      for (const name of entries) {
        await fsp.rm(path.join(stagingDir, name), rmOpts).catch(() => {})
      }
      await fsp.rm(stagingDir, rmOpts)
      return { cleaned: true }
    } catch (retryErr) {
      return { cleaned: false, error: retryErr || firstErr }
    }
  }
}

async function packZip(stagingDir, outZipPath, relEntries, includePaths = ['manifest.json', 'image']) {
  await fsp.mkdir(path.dirname(outZipPath), { recursive: true })
  const tmpZip = `${outZipPath}.${process.pid}.building.zip`
  await fsp.rm(tmpZip, { force: true })

  if (fs.existsSync('/usr/bin/zip')) {
    console.log(`[pack] 使用 /usr/bin/zip -0 -rq 原子打包 -> ${outZipPath}`)
    try {
      await runSystemZip(stagingDir, tmpZip, includePaths)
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
  const isLocationsPreset = opts.preset === 'locations'
  const targetVariants = opts.preset === 'core'
    ? CORE_VARIANTS
    : isLocationsPreset
      ? []
      : [...IMAGE_VARIANT_NAMES]
  const formMediaIds = !isLocationsPreset && !opts.noForms && opts.limit === 0 ? loadFormMediaIds() : []
  const wantBattleAssets = opts.preset === 'all' && !opts.noBattleAssets && opts.limit === 0
  const wantItemAssets = opts.preset === 'all' && !opts.noItemAssets && opts.limit === 0
  const wantLocationAssets = (opts.preset === 'all' || isLocationsPreset) && !opts.noLocationAssets && opts.limit === 0
  const assetManifest = loadAssetMediaManifests({
    includeBattleAssets: wantBattleAssets,
    includeItemAssets: wantItemAssets,
    includeLocationAssets: wantLocationAssets,
  })
  const totalBattleTargets = BATTLE_ASSET_CATEGORIES.reduce(
    (sum, cat) => sum + (assetManifest[cat]?.length || 0),
    0,
  )
  const totalItemTargets = assetManifest.item?.length || 0
  const totalLocationMapTargets = assetManifest['location-map']?.length || 0
  const totalLocationSceneTargets = assetManifest['location-scene']?.length || 0
  const enabledAssetCategories = ASSET_IMAGE_CATEGORIES.filter((cat) => {
    if (cat === 'item') return wantItemAssets
    if (LOCATION_ASSET_CATEGORIES.includes(cat)) return wantLocationAssets
    return wantBattleAssets
  })

  const startMs = Date.now()
  console.log(
    `[pack] 开始构建离线图片包 preset=${opts.preset} concurrency=${opts.concurrency} variants=${targetVariants.length} forms=${formMediaIds.length} battleAssets=${totalBattleTargets} itemAssets=${totalItemTargets} locationMapAssets=${totalLocationMapTargets} locationSceneAssets=${totalLocationSceneTargets}`,
  )
  console.log(`[pack] 暂存目录: ${STAGING_DIR}`)
  console.log(`[pack] 输出文件: ${outZipPath}`)

  if (isLocationsPreset) {
    // 独立地点扩展包构建前清空暂存区，防止残留精灵/对战/道具条目混入
    await cleanupStagingDir(STAGING_DIR)
  }
  await fsp.mkdir(path.join(STAGING_DIR, 'image'), { recursive: true })

  let reuseManifest = null
  if (reuseZipPath) {
    if (!fs.existsSync(reuseZipPath)) {
      throw new Error(`--reuse-pack 指定的旧包不存在: ${reuseZipPath}`)
    }
    reuseManifest = readReusePackManifest(reuseZipPath)
    const rStart = Date.now()
    const restoreGlobs = isLocationsPreset
      ? ['image/location-map/*', 'image/location-scene/*']
      : ['image/*']
    console.log(`[pack] 正在从旧包恢复${isLocationsPreset ? '地点增强图片' : '基础图片'} -> ${reuseZipPath}`)
    await restorePackToStaging(reuseZipPath, STAGING_DIR, restoreGlobs)
    console.log(
      `[pack] ✓ 旧包恢复完成 (${((Date.now() - rStart) / 1000).toFixed(1)}s)` +
        (!isLocationsPreset && reuseManifest?.includesForms ? '，旧包已含多形态，将跳过重复探测直接增量补齐缺失资产' : ''),
    )
  }

  // 若用户显式禁用某类资产，移除暂存区可能残留的对应子目录以保证 ZIP 与 manifest 一致
  if (opts.noBattleAssets) {
    for (const cat of BATTLE_ASSET_CATEGORIES) {
      await fsp.rm(path.join(STAGING_DIR, 'image', cat), { recursive: true, force: true }).catch(() => {})
    }
  }
  if (opts.noItemAssets) {
    await fsp.rm(path.join(STAGING_DIR, 'image', 'item'), { recursive: true, force: true }).catch(() => {})
  }
  if (opts.noLocationAssets) {
    for (const cat of LOCATION_ASSET_CATEGORIES) {
      await fsp.rm(path.join(STAGING_DIR, 'image', cat), { recursive: true, force: true }).catch(() => {})
    }
  }

  const reuseAlreadyHasForms = Boolean(reuseZipPath && reuseManifest?.includesForms === true)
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
    const variantFormIds =
      !reuseAlreadyHasForms && formMediaIds.length > 0 && FORM_ALL_VARIANTS.has(variant)
        ? formMediaIds
        : []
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
  let itemAssetCount = 0
  let locationMapAssetCount = 0
  let locationSceneAssetCount = 0
  for (const category of enabledAssetCategories) {
    const items = assetManifest[category] || []
    const categoryDir = path.join(STAGING_DIR, 'image', category)
    if (items.length === 0 && !fs.existsSync(categoryDir)) continue
    await fsp.mkdir(categoryDir, { recursive: true })

    const isLocationCategory = LOCATION_ASSET_CATEGORIES.includes(category)
    if (items.length > 0) {
      const assetConcurrency = isLocationCategory
        ? Math.min(opts.concurrency, LOCATION_ASSET_CONCURRENCY)
        : category === 'item'
          ? Math.min(opts.concurrency, 12)
          : Math.min(opts.concurrency, 8)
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

      const logProgress = () => {
        const now = Date.now()
        if (done === items.length || now - lastLog >= 1500) {
          lastLog = now
          const pct = ((done / items.length) * 100).toFixed(1)
          const sec = ((now - vStart) / 1000).toFixed(1)
          process.stdout.write(
            `\r[pack] ${category.padEnd(15)} ${String(done).padStart(4)}/${items.length} (${pct}%) | 新下=${downloaded} 复用=${cached} 缺失=${missing} 失败=${failed} | ${formatBytes(bytes)} | ${sec}s`,
          )
        }
      }

      if (isLocationCategory) {
        // 对 URL 列表完全相同的地点条目按组下载一次，原字节复制给同组 slug，减少 52poke 重复请求
        const groups = []
        const groupByKey = new Map()
        for (const item of items) {
          const key = item.urls.join('\n')
          let group = groupByKey.get(key)
          if (!group) {
            group = { urls: item.urls, slugs: [] }
            groupByKey.set(key, group)
            groups.push(group)
          }
          group.slugs.push(item.slug)
        }

        await runWithConcurrency(groups, assetConcurrency, async (group) => {
          // 优先查找同组内已落盘的缓存文件
          let seed = null
          const pendingSlugs = []
          for (const slug of group.slugs) {
            const existing = findExistingStagedFile(categoryDir, slug, ASSET_VALID_EXTS)
            if (existing) {
              if (!seed) seed = existing
              done += 1
              cached += 1
              bytes += existing.size
            } else {
              pendingSlugs.push(slug)
            }
          }

          if (pendingSlugs.length > 0) {
            if (seed) {
              const seedBuf = await fsp.readFile(seed.path)
              for (const slug of pendingSlugs) {
                await atomicWriteFile(path.join(categoryDir, `${slug}.${seed.ext}`), seedBuf)
                done += 1
                cached += 1
                bytes += seedBuf.length
              }
            } else {
              const primarySlug = pendingSlugs[0]
              const res = await downloadAsset(category, primarySlug, group.urls, categoryDir)
              done += 1
              if (res.status === 'downloaded' || res.status === 'cached') {
                if (res.status === 'downloaded') downloaded += 1
                else cached += 1
                bytes += res.size

                if (pendingSlugs.length > 1) {
                  const buf = await fsp.readFile(res.path)
                  for (let i = 1; i < pendingSlugs.length; i += 1) {
                    const dupSlug = pendingSlugs[i]
                    await atomicWriteFile(path.join(categoryDir, `${dupSlug}.${res.ext}`), buf)
                    done += 1
                    if (res.status === 'downloaded') downloaded += 1
                    else cached += 1
                    bytes += buf.length
                  }
                }
              } else if (res.status === 'missing') {
                missing += pendingSlugs.length
                done += pendingSlugs.length - 1
              } else {
                failed += pendingSlugs.length
                if (res.rateLimited) rateLimited += pendingSlugs.length
                done += pendingSlugs.length - 1
                if (failSamples.length < 5) failSamples.push(`${primarySlug}: ${res.error}`)
              }
            }
          }
          logProgress()
        })
      } else {
        await runWithConcurrency(items, assetConcurrency, async ({ slug, urls }) => {
          const res = await downloadAsset(category, slug, urls, categoryDir)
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
          logProgress()
        })
      }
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
    if (category === 'item') itemAssetCount = files.length
    if (category === 'location-map') locationMapAssetCount = files.length
    if (category === 'location-scene') locationSceneAssetCount = files.length

    const assetLabel =
      category === 'item'
        ? '道具百科图标'
        : category === 'location-map'
          ? '地点定位图'
          : category === 'location-scene'
            ? '地点实景图'
            : '对战模块原图'
    console.log(`[pack] ✓ ${category}: ${files.length} 张，${formatBytes(actualBytes)}（${assetLabel}）`)
  }

  const includesForms = formFileCount > 0
  const manifest = {
    format: 'pokedex-image-pack',
    version: 1,
    packName: isLocationsPreset
      ? '宝可梦地区地图增强离线包 (原版动图+实景)'
      : opts.preset === 'core'
        ? '宝可梦核心官图离线包 (Gen 1-9)'
        : '宝可梦全世代图片离线包 (Gen 1-9)',
    preset: opts.preset,
    createdAt: new Date().toISOString(),
    ...(isLocationsPreset ? {} : { pokemonRange: [1, opts.limit > 0 ? opts.limit : 1025] }),
    includesForms,
    basePokemonCount: isLocationsPreset ? 0 : 1025,
    formMediaIdsCount: formMediaIds.length,
    formFileCount,
    includesBattleAssets: trainerAssetCount > 0 || badgeAssetCount > 0,
    trainerAssetCount,
    badgeAssetCount,
    includesItemAssets: itemAssetCount > 0,
    itemAssetCount,
    includesLocationAssets: locationMapAssetCount > 0 || locationSceneAssetCount > 0,
    locationMapAssetCount,
    locationSceneAssetCount,
    variants: variantStats,
    fileCount: grandFiles,
    totalBytes: grandBytes,
  }
  await atomicWriteFile(path.join(STAGING_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2))

  let packerUsed = ''
  if (opts.preset === 'core' || opts.limit > 0) {
    const tmpCore = `${outZipPath}.${process.pid}.building.zip`
    await fsp.rm(tmpCore, { force: true })
    try {
      await createStoreZipNode(STAGING_DIR, tmpCore, relEntries)
      await fsp.rename(tmpCore, outZipPath)
    } catch (err) {
      await fsp.rm(tmpCore, { force: true }).catch(() => {})
      throw err
    }
    packerUsed = 'node-store'
  } else {
    const includePaths = isLocationsPreset
      ? [
          'manifest.json',
          ...LOCATION_ASSET_CATEGORIES.filter((cat) => fs.existsSync(path.join(STAGING_DIR, 'image', cat))).map(
            (cat) => `image/${cat}`,
          ),
        ]
      : ['manifest.json', 'image']
    packerUsed = await packZip(STAGING_DIR, outZipPath, relEntries, includePaths)
  }

  const zipStat = await fsp.stat(outZipPath)
  const elapsed = ((Date.now() - startMs) / 1000).toFixed(1)
  console.log('='.repeat(68))
  console.log(`[pack] 构建完成 (${packerUsed})，耗时 ${elapsed}s`)
  console.log(
    `[pack] 文件总数: ${grandFiles} 张（其中多形态文件 ${formFileCount} 张 / ${formMediaIds.length} 个形态 ID，训练家立绘 ${trainerAssetCount} 张，徽章 ${badgeAssetCount} 张，道具图标 ${itemAssetCount} 张，地点定位图 ${locationMapAssetCount} 张，地点实景图 ${locationSceneAssetCount} 张），原始总体积: ${formatBytes(grandBytes)}`,
  )
  console.log(`[pack] ZIP 体积: ${formatBytes(zipStat.size)} -> ${outZipPath}`)
  console.log(`[pack] 失败总数: ${totalFailed}（其中 429 限流: ${totalRateLimited}）`)
  console.log('='.repeat(68))

  if (!opts.keepStaging) {
    const cleanup = await cleanupStagingDir(STAGING_DIR)
    if (cleanup.cleaned) {
      console.log(`[pack] 已自动清理暂存目录: ${STAGING_DIR}`)
    } else {
      console.warn(
        `[pack] ⚠ 暂存目录清理遇到系统占用（已跳过，不影响产出包）: ${cleanup.error?.message || cleanup.error}`,
      )
    }
  } else {
    console.log(`[pack] 保留暂存目录 (--keep-staging): ${STAGING_DIR}`)
  }
}

main().catch((err) => {
  console.error(`[pack] FAIL: ${err?.message || err}`)
  process.exit(1)
})
