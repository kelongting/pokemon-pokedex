import { describe, it, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'

// @ts-expect-error shared/*.mjs 为零依赖 ESM 共享模块，无独立 .d.ts
import { ASSET_IMAGE_CATEGORIES } from '../shared/mediaRegistry.mjs'
// @ts-expect-error shared/*.mjs 为零依赖 ESM 共享模块，无独立 .d.ts
import { ASSET_MEDIA_PATH_RE, handleAssetMediaRequest, isAssetMediaPath } from '../shared/assetMedia.mjs'
// @ts-expect-error shared/*.mjs 为零依赖 ESM 共享模块，无独立 .d.ts
import { findMediaInDir, importMediaPackFromZip } from '../shared/mediaPackImporter.mjs'
// @ts-expect-error electron/*.mjs 为零依赖 ESM 服务端模块，无独立 .d.ts
import { startMediaServer } from '../electron/mediaServer.mjs'
import {
  buildAssetMediaUrl,
  resolveBrowserImportedAssetBlobUrl,
  type AssetMediaCategory,
} from '../src/lib/mediaCache.ts'
import {
  clearBrowserImportedPack,
  importMediaPackToBrowserCache,
} from '../src/lib/zipBrowserImporter.ts'

// ---------------------------------------------------------------------------
// 测试辅助：GIF / APNG(PNG+acTL) / WebP / PNG 有效魔数与 Store ZIP 构造器
// ---------------------------------------------------------------------------

function makeValidGifBuffer(tag = 'gif-map'): Buffer {
  const header = Buffer.from('GIF89a', 'ascii')
  const payload = Buffer.from(`${tag}:${'G'.repeat(64)}`, 'utf8')
  return Buffer.concat([header, payload])
}

function makeValidApngBuffer(tag = 'apng-map'): Buffer {
  // 标准 PNG 签名 + 合法长度与类型的 acTL chunk，模拟 APNG 动图
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const actl = Buffer.alloc(20)
  actl.writeUInt32BE(8, 0)
  actl.write('acTL', 4, 'ascii')
  actl.writeUInt32BE(2, 8) // num_frames
  actl.writeUInt32BE(0, 12) // num_plays (loop)
  const payload = Buffer.from(`${tag}:${'A'.repeat(64)}`, 'utf8')
  return Buffer.concat([sig, actl, payload])
}

function makeValidPngBuffer(tag = 'png-scene'): Buffer {
  const header = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const payload = Buffer.from(`${tag}:${'P'.repeat(64)}`, 'utf8')
  return Buffer.concat([header, payload])
}

function makeValidWebpBuffer(tag = 'webp-scene'): Buffer {
  const header = Buffer.from([
    0x52, 0x49, 0x46, 0x46,
    0x40, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50,
  ])
  const payload = Buffer.from(`${tag}:${'W'.repeat(64)}`, 'utf8')
  return Buffer.concat([header, payload])
}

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

function crc32(buf: Buffer): number {
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function createStoreZipBuffer(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const chunks: Buffer[] = []
  const centralRecords: Buffer[] = []
  let offset = 0

  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8')
    const crc = crc32(data)
    const size = data.length

    const lfh = Buffer.alloc(30)
    lfh.writeUInt32LE(0x04034b50, 0)
    lfh.writeUInt16LE(20, 4)
    lfh.writeUInt16LE(0x0800, 6)
    lfh.writeUInt16LE(0, 8) // Store
    lfh.writeUInt32LE(crc, 14)
    lfh.writeUInt32LE(size, 18)
    lfh.writeUInt32LE(size, 22)
    lfh.writeUInt16LE(nameBuf.length, 26)
    lfh.writeUInt16LE(0, 28)

    chunks.push(lfh, nameBuf, data)

    const cdh = Buffer.alloc(46)
    cdh.writeUInt32LE(0x02014b50, 0)
    cdh.writeUInt16LE(20, 4)
    cdh.writeUInt16LE(20, 6)
    cdh.writeUInt16LE(0x0800, 8)
    cdh.writeUInt16LE(0, 10)
    cdh.writeUInt32LE(crc, 16)
    cdh.writeUInt32LE(size, 20)
    cdh.writeUInt32LE(size, 24)
    cdh.writeUInt16LE(nameBuf.length, 28)
    cdh.writeUInt32LE(offset, 42)

    centralRecords.push(Buffer.concat([cdh, nameBuf]))
    offset += 30 + nameBuf.length + size
  }

  const cdOffset = offset
  let cdSize = 0
  for (const rec of centralRecords) {
    chunks.push(rec)
    cdSize += rec.length
  }

  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(centralRecords.length, 8)
  eocd.writeUInt16LE(centralRecords.length, 10)
  eocd.writeUInt32LE(cdSize, 12)
  eocd.writeUInt32LE(cdOffset, 16)
  chunks.push(eocd)

  return Buffer.concat(chunks)
}

interface MockResponseState {
  statusCode: number
  headers: Record<string, string>
  body: Buffer
}

function createMockReqRes(method = 'GET') {
  const req = { method, headers: {} } as unknown as IncomingMessage
  const state: MockResponseState = {
    statusCode: 0,
    headers: {},
    body: Buffer.alloc(0),
  }
  const res = {
    get statusCode() {
      return state.statusCode
    },
    set statusCode(code: number) {
      state.statusCode = code
    },
    setHeader(name: string, value: string) {
      state.headers[name.toLowerCase()] = String(value)
    },
    end(chunk?: Buffer | string) {
      if (chunk === undefined) {
        state.body = Buffer.alloc(0)
      } else {
        state.body = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      }
    },
  } as unknown as ServerResponse

  function serveBufferWithRange(
    _req: IncomingMessage,
    response: ServerResponse,
    buf: Buffer,
    contentType: string,
    cacheState: string,
  ) {
    response.statusCode = 200
    response.setHeader('Content-Type', contentType)
    response.setHeader('X-Pokedex-Cache', cacheState)
    response.setHeader('Content-Length', String(buf.length))
    response.end(_req.method === 'HEAD' ? undefined : buf)
  }

  return { req, res, state, serveBufferWithRange }
}

const tempDirs: string[] = []
function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

after(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------------
// 1. 注册表、路径匹配与畸形路径拒绝
// ---------------------------------------------------------------------------

describe('location 资产媒体注册表与路径校验', () => {
  it('ASSET_IMAGE_CATEGORIES 包含全部 5 大受控资产分类', () => {
    assert.deepEqual([...ASSET_IMAGE_CATEGORIES], [
      'trainer',
      'badge',
      'item',
      'location-map',
      'location-scene',
    ])
  })

  it('isAssetMediaPath 与 ASSET_MEDIA_PATH_RE 正确识别并拦截 location 路由', () => {
    assert.equal(isAssetMediaPath('/api/media/location-map/kanto-gen1'), true)
    assert.equal(isAssetMediaPath('/api/media/location-map'), true)
    assert.equal(isAssetMediaPath('/api/media/location-scene/vermilion-city'), true)
    assert.equal(isAssetMediaPath('/api/media/location-scene/'), true)
    assert.equal(isAssetMediaPath('/api/media/location/kanto-gen1'), false)

    assert.ok(ASSET_MEDIA_PATH_RE.test('/api/media/location-map/kanto-gen1'))
    assert.ok(ASSET_MEDIA_PATH_RE.test('/api/media/location-map/paldea-apng-01'))
    assert.ok(ASSET_MEDIA_PATH_RE.test('/api/media/location-scene/pallet-town'))
    assert.ok(ASSET_MEDIA_PATH_RE.test('/api/media/location-scene/a'))

    const malformed = [
      '/api/media/location-map',
      '/api/media/location-map/',
      '/api/media/location-map/-kanto',
      '/api/media/location-map/Kanto-Gen1',
      '/api/media/location-map/kanto_gen1',
      '/api/media/location-map/kanto.gif',
      '/api/media/location-scene/../trainer/red',
      '/api/media/location-scene/a/b',
      `/api/media/location-scene/${'a'.repeat(65)}`,
    ]
    for (const bad of malformed) {
      assert.equal(ASSET_MEDIA_PATH_RE.test(bad), false, `应当拒绝畸形路径: ${bad}`)
    }
  })

  it('handleAssetMediaRequest 拒绝畸形 location 路径（400）及非法方法（405）', async () => {
    const root = makeTempDir('pokedex-loc-bad-')
    const importedDir = path.join(root, 'imported')
    const cacheDir = path.join(root, 'cache')
    fs.mkdirSync(importedDir, { recursive: true })
    fs.mkdirSync(cacheDir, { recursive: true })

    for (const pathname of [
      '/api/media/location-map',
      '/api/media/location-map/Bad_Slug',
      '/api/media/location-scene/foo/bar',
      '/api/media/location-scene/pallet-town\0.png',
    ]) {
      const ctx = createMockReqRes('GET')
      await handleAssetMediaRequest({
        req: ctx.req,
        res: ctx.res,
        pathname,
        manifestPaths: [],
        importedDir,
        cacheDir,
        serveBufferWithRange: ctx.serveBufferWithRange,
      })
      assert.equal(ctx.state.statusCode, 400, `畸形路径应返回 400: ${pathname}`)
    }

    const postCtx = createMockReqRes('POST')
    await handleAssetMediaRequest({
      req: postCtx.req,
      res: postCtx.res,
      pathname: '/api/media/location-map/kanto-gen1',
      manifestPaths: [],
      importedDir,
      cacheDir,
      serveBufferWithRange: postCtx.serveBufferWithRange,
    })
    assert.equal(postCtx.state.statusCode, 405)
  })
})

// ---------------------------------------------------------------------------
// 2. 52poke Referer 回源、魔数落盘与三级缓存（PACK > HIT > MISS）
// ---------------------------------------------------------------------------

describe('handleAssetMediaRequest location 52poke 回源与魔数缓存', () => {
  it('支持 GIF / APNG / WebP / PNG 魔数落盘并仅向 52poke 注入 Referer', async () => {
    const root = makeTempDir('pokedex-loc-tiers-')
    const importedDir = path.join(root, 'imported')
    const cacheDir = path.join(root, 'cache')
    fs.mkdirSync(importedDir, { recursive: true })
    fs.mkdirSync(cacheDir, { recursive: true })

    const missingManifest = path.join(root, 'not-exists.json')
    const locManifestPath = path.join(root, 'location-media-manifest.json')
    fs.writeFileSync(
      locManifestPath,
      JSON.stringify({
        version: 1,
        allowedHosts: ['media.52poke.com'],
        'location-map': {
          'kanto-gif': { urls: ['https://media.52poke.com/wiki/kanto.gif'], ext: 'gif' },
          'paldea-apng': { urls: ['https://media.52poke.com/wiki/paldea.png'], ext: 'png' },
        },
        'location-scene': {
          'vermilion-webp': { urls: ['https://media.52poke.com/wiki/vermilion.png'], ext: 'webp' },
          'pallet-png': { urls: ['https://media.52poke.com/wiki/pallet.png'], ext: 'png' },
        },
      }),
    )

    const gifBuf = makeValidGifBuffer('upstream-kanto-gif')
    const apngBuf = makeValidApngBuffer('upstream-paldea-apng')
    const webpBuf = makeValidWebpBuffer('upstream-vermilion-webp')
    const pngBuf = makeValidPngBuffer('upstream-pallet-png')

    const originalFetch = globalThis.fetch
    const calls: Array<{ url: string; referer?: string }> = []
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const hdrs = (init?.headers ?? {}) as Record<string, string>
      calls.push({ url, referer: hdrs.Referer })
      if (url.endsWith('kanto.gif')) {
        return new Response(new Uint8Array(gifBuf), { status: 200, headers: { 'Content-Type': 'image/gif' } })
      }
      if (url.endsWith('paldea.png')) {
        return new Response(new Uint8Array(apngBuf), { status: 200, headers: { 'Content-Type': 'image/png' } })
      }
      if (url.endsWith('vermilion.png')) {
        return new Response(new Uint8Array(webpBuf), { status: 200, headers: { 'Content-Type': 'image/png' } })
      }
      if (url.endsWith('pallet.png')) {
        return new Response(new Uint8Array(pngBuf), { status: 200, headers: { 'Content-Type': 'image/png' } })
      }
      return new Response('not found', { status: 404 })
    }) as typeof fetch

    try {
      const cases: Array<[string, string, Buffer, string]> = [
        ['/api/media/location-map/kanto-gif', 'image/gif', gifBuf, path.join(cacheDir, 'image', 'location-map', 'kanto-gif.gif')],
        ['/api/media/location-map/paldea-apng', 'image/png', apngBuf, path.join(cacheDir, 'image', 'location-map', 'paldea-apng.png')],
        ['/api/media/location-scene/vermilion-webp', 'image/webp', webpBuf, path.join(cacheDir, 'image', 'location-scene', 'vermilion-webp.webp')],
        ['/api/media/location-scene/pallet-png', 'image/png', pngBuf, path.join(cacheDir, 'image', 'location-scene', 'pallet-png.png')],
      ]

      for (const [pathname, expectedType, expectedBuf, expectedCachedPath] of cases) {
        const missCtx = createMockReqRes('GET')
        await handleAssetMediaRequest({
          req: missCtx.req,
          res: missCtx.res,
          pathname,
          manifestPaths: [missingManifest, locManifestPath],
          importedDir,
          cacheDir,
          serveBufferWithRange: missCtx.serveBufferWithRange,
        })
        assert.equal(missCtx.state.statusCode, 200)
        assert.equal(missCtx.state.headers['x-pokedex-cache'], 'MISS')
        assert.equal(missCtx.state.headers['content-type'], expectedType)
        assert.deepEqual(missCtx.state.body, expectedBuf)
        assert.equal(fs.existsSync(expectedCachedPath), true, `应落盘真实魔数文件: ${expectedCachedPath}`)
      }

      assert.equal(calls.length, 4)
      for (const call of calls) {
        assert.equal(call.referer, 'https://wiki.52poke.com/')
      }

      // 二次请求命中 HIT 不再回源
      const hitCtx = createMockReqRes('GET')
      await handleAssetMediaRequest({
        req: hitCtx.req,
        res: hitCtx.res,
        pathname: '/api/media/location-map/kanto-gif',
        manifestPaths: [missingManifest, locManifestPath],
        importedDir,
        cacheDir,
        serveBufferWithRange: hitCtx.serveBufferWithRange,
      })
      assert.equal(hitCtx.state.statusCode, 200)
      assert.equal(hitCtx.state.headers['x-pokedex-cache'], 'HIT')
      assert.equal(calls.length, 4)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

// ---------------------------------------------------------------------------
// 3. ZIP 导入、findMediaInDir 与 buildAssetMediaUrl 全流程
// ---------------------------------------------------------------------------

describe('离线 ZIP 图包导入 location 地图与场景全链路', () => {
  it('importMediaPackFromZip 导入 location-map / location-scene 并被 findMediaInDir 命中', async () => {
    const root = makeTempDir('pokedex-loc-zip-')
    const zipPath = path.join(root, 'location-pack.zip')
    const importedDir = path.join(root, 'imported-media')
    const cacheDir = path.join(root, 'cache-media')
    fs.mkdirSync(cacheDir, { recursive: true })

    const gifBuf = makeValidGifBuffer('zip-kanto-gif')
    const apngBuf = makeValidApngBuffer('zip-paldea-apng')
    const webpBuf = makeValidWebpBuffer('zip-vermilion-webp')
    const pngBuf = makeValidPngBuffer('zip-pallet-png')

    const zipBuf = createStoreZipBuffer([
      {
        name: 'manifest.json',
        data: Buffer.from(
          JSON.stringify({
            format: 'pokedex-image-pack',
            version: 1,
            packName: '地区图包测试',
            includesLocationAssets: true,
            locationMapAssetCount: 2,
            locationSceneAssetCount: 2,
          }),
          'utf8',
        ),
      },
      { name: 'image/location-map/kanto-gen1.gif', data: gifBuf },
      { name: 'image/location-map/paldea-apng.png', data: apngBuf },
      { name: 'image/location-scene/vermilion-city.webp', data: webpBuf },
      { name: 'image/location-scene/pallet-town.png', data: pngBuf },
      { name: 'image/location-map/BAD_NAME.gif', data: gifBuf },
      { name: 'image/location-scene/fake.png', data: Buffer.from('not-an-image-bytes-repeated-1234567890', 'utf8') },
    ])
    fs.writeFileSync(zipPath, zipBuf)

    const result = await importMediaPackFromZip(zipPath, importedDir)
    assert.equal(result.ok, true)
    assert.equal(result.importedFiles, 4)
    assert.equal(result.skippedFiles, 2)
    assert.equal(result.stats.variants['location-map'], 2)
    assert.equal(result.stats.variants['location-scene'], 2)
    assert.equal(result.stats.lastManifest?.includesLocationAssets, true)
    assert.equal(result.stats.lastManifest?.locationMapAssetCount, 2)
    assert.equal(result.stats.lastManifest?.locationSceneAssetCount, 2)

    const foundGif = await findMediaInDir(importedDir, 'image', 'location-map', 'kanto-gen1')
    assert.ok(foundGif)
    assert.equal(path.basename(foundGif), 'kanto-gen1.gif')
    assert.deepEqual(fs.readFileSync(foundGif), gifBuf)

    const foundApng = await findMediaInDir(importedDir, 'image', 'location-map', 'paldea-apng')
    assert.ok(foundApng)
    assert.equal(path.basename(foundApng), 'paldea-apng.png')
    assert.deepEqual(fs.readFileSync(foundApng), apngBuf)

    const foundWebp = await findMediaInDir(importedDir, 'image', 'location-scene', 'vermilion-city')
    assert.ok(foundWebp)
    assert.equal(path.basename(foundWebp), 'vermilion-city.webp')

    const foundPng = await findMediaInDir(importedDir, 'image', 'location-scene', 'pallet-town')
    assert.ok(foundPng)
    assert.equal(path.basename(foundPng), 'pallet-town.png')

    assert.equal(await findMediaInDir(importedDir, 'image', 'location-map', '../kanto-gen1'), null)
    assert.equal(await findMediaInDir(importedDir, 'audio', 'location-map', 'kanto-gen1'), null)

    const ctx = createMockReqRes('GET')
    await handleAssetMediaRequest({
      req: ctx.req,
      res: ctx.res,
      pathname: '/api/media/location-map/kanto-gen1',
      manifestPaths: [],
      importedDir,
      cacheDir,
      serveBufferWithRange: ctx.serveBufferWithRange,
    })
    assert.equal(ctx.state.statusCode, 200)
    assert.equal(ctx.state.headers['x-pokedex-cache'], 'PACK')
    assert.equal(ctx.state.headers['content-type'], 'image/gif')
    assert.deepEqual(ctx.state.body, gifBuf)
  })
})

// ---------------------------------------------------------------------------
// 4. 前端 buildAssetMediaUrl 与 zipBrowserImporter 48 条 LRU 淘汰内存保护
// ---------------------------------------------------------------------------

describe('前端 mediaCache 与 zipBrowserImporter location 支持', () => {
  it('buildAssetMediaUrl 支持 location-map 与 location-scene', () => {
    const mapCat: AssetMediaCategory = 'location-map'
    const sceneCat: AssetMediaCategory = 'location-scene'
    assert.equal(buildAssetMediaUrl(mapCat, 'kanto-gen1'), '/api/media/location-map/kanto-gen1')
    assert.equal(buildAssetMediaUrl(sceneCat, '  Pallet-Town  ', 3), '/api/media/location-scene/pallet-town?pv=3')
    assert.equal(buildAssetMediaUrl('location-map', '../bad'), '')
    assert.equal(buildAssetMediaUrl('location-scene', 'a/b'), '')
  })

  it('location Blob URL 超过 48 条时按 LRU 淘汰最旧条目并调用 revokeObjectURL', async () => {
    const totalEntries = 52
    const pngBuf = makeValidPngBuffer('lru-scene')
    const zipEntries = Array.from({ length: totalEntries }, (_, idx) => ({
      name: `image/location-scene/scene-${String(idx).padStart(2, '0')}.png`,
      data: pngBuf,
    }))
    const zipBuf = createStoreZipBuffer(zipEntries)

    const cacheStore = new Map<string, Response>()
    const localStorageMap = new Map<string, string>()
    const createdUrls: string[] = []
    const revokedUrls: string[] = []
    let urlSeq = 0

    const originalWindow = (globalThis as { window?: unknown }).window
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL

    URL.createObjectURL = () => {
      urlSeq += 1
      const next = `blob:loc-test-${urlSeq}`
      createdUrls.push(next)
      return next
    }
    URL.revokeObjectURL = (url: string) => {
      revokedUrls.push(url)
    }

    const fakeCache = {
      async put(key: string, res: Response) {
        cacheStore.set(key, res)
      },
      async match(key: string | { url: string }) {
        const k = typeof key === 'string' ? key : key.url
        const hit = cacheStore.get(k)
        return hit ? hit.clone() : undefined
      },
      async keys() {
        return Array.from(cacheStore.keys()).map((url) => ({ url }))
      },
    }

    ;(globalThis as { window?: unknown }).window = {
      location: { origin: 'http://127.0.0.1:5173' },
      caches: {
        async open() {
          return fakeCache
        },
        async delete() {
          cacheStore.clear()
          return true
        },
      },
      localStorage: {
        getItem(k: string) {
          return localStorageMap.get(k) ?? null
        },
        setItem(k: string, v: string) {
          localStorageMap.set(k, v)
        },
        removeItem(k: string) {
          localStorageMap.delete(k)
        },
      },
    }

    try {
      const zipFile = new File([new Uint8Array(zipBuf)], 'loc-lru.zip', { type: 'application/zip' })
      const importRes = await importMediaPackToBrowserCache(zipFile)
      assert.equal(importRes.ok, true)
      assert.equal(importRes.importedFiles, totalEntries)

      // 先加载 0..47（共 48 条），不应淘汰
      const urls = new Map<number, string>()
      for (let i = 0; i < 48; i += 1) {
        const u = await resolveBrowserImportedAssetBlobUrl('location-scene', `scene-${String(i).padStart(2, '0')}`)
        assert.ok(u)
        urls.set(i, u)
      }
      assert.equal(revokedUrls.length, 0)

      // 访问第 0 条将其刷新为最新使用，随后加载 48..51，最旧被淘汰的应是 1,2,3,4
      const refreshed0 = await resolveBrowserImportedAssetBlobUrl('location-scene', 'scene-00')
      assert.equal(refreshed0, urls.get(0))

      for (let i = 48; i < totalEntries; i += 1) {
        const u = await resolveBrowserImportedAssetBlobUrl('location-scene', `scene-${String(i).padStart(2, '0')}`)
        assert.ok(u)
        urls.set(i, u)
      }

      assert.equal(revokedUrls.length, 4)
      assert.deepEqual(revokedUrls, [urls.get(1), urls.get(2), urls.get(3), urls.get(4)])

      // 清空图包时同步清空队列并释放剩余 48 条 URL
      await clearBrowserImportedPack()
      assert.equal(revokedUrls.length, totalEntries)
    } finally {
      URL.createObjectURL = originalCreate
      URL.revokeObjectURL = originalRevoke
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window
      } else {
        ;(globalThis as { window?: unknown }).window = originalWindow
      }
    }
  })
})

// ---------------------------------------------------------------------------
// 5. Electron mediaServer 端到端 HTTP 集成测试（含 manifest 缺失安全降级）
// ---------------------------------------------------------------------------

describe('Electron mediaServer location 资产端到端 HTTP 链路', () => {
  it('location-media-manifest.json 缺失时不崩溃并安全 404，导入图包后命中 PACK / HIT', async () => {
    const root = makeTempDir('pokedex-electron-loc-')
    const distDir = path.join(root, 'dist')
    const cacheDir = path.join(root, 'cache')
    const importedDir = path.join(root, 'imported')
    fs.mkdirSync(path.join(distDir, 'data'), { recursive: true })
    fs.mkdirSync(path.join(cacheDir, 'image', 'location-scene'), { recursive: true })
    fs.writeFileSync(path.join(distDir, 'index.html'), '<!doctype html><html></html>', 'utf8')
    fs.writeFileSync(
      path.join(distDir, 'data', 'battle-media-manifest.json'),
      JSON.stringify({ version: 1, allowedHosts: ['media.52poke.com'], trainer: {}, badge: {} }),
    )
    fs.writeFileSync(
      path.join(distDir, 'data', 'item-media-manifest.json'),
      JSON.stringify({ version: 1, allowedHosts: ['media.52poke.com'], item: {} }),
    )
    // 故意不写入 location-media-manifest.json 验证安全降级

    const cachedScene = makeValidWebpBuffer('electron-cached-scene')
    fs.writeFileSync(path.join(cacheDir, 'image', 'location-scene', 'cerulean-city.webp'), cachedScene)

    const serverHandle = await startMediaServer({
      distDir,
      cacheDir,
      importedDir,
      host: '127.0.0.1',
      port: 0,
    })

    try {
      const origin = serverHandle.origin as string

      // 1) 未登记且无 manifest 时安全 404
      const missingRes = await fetch(`${origin}/api/media/location-map/not-in-manifest`)
      assert.equal(missingRes.status, 404)

      // 2) POST 导入含 location-map(GIF) 的图包
      const packGif = makeValidGifBuffer('electron-pack-kanto')
      const zipBuf = createStoreZipBuffer([
        { name: 'image/location-map/kanto-gen1.gif', data: packGif },
      ])
      const importRes = await fetch(`${origin}/api/media-pack/import`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/zip',
          'X-Pack-Name': encodeURIComponent('electron-loc-pack.zip'),
        },
        body: new Uint8Array(zipBuf),
      })
      assert.equal(importRes.status, 200)
      const importJson = (await importRes.json()) as {
        ok: boolean
        importedFiles: number
        stats: { variants: Record<string, number> }
      }
      assert.equal(importJson.ok, true)
      assert.equal(importJson.importedFiles, 1)
      assert.equal(importJson.stats.variants['location-map'], 1)

      // 3) 命中 PACK
      const packRes = await fetch(`${origin}/api/media/location-map/kanto-gen1`)
      assert.equal(packRes.status, 200)
      assert.equal(packRes.headers.get('x-pokedex-cache'), 'PACK')
      assert.equal(packRes.headers.get('content-type'), 'image/gif')
      assert.deepEqual(Buffer.from(await packRes.arrayBuffer()), packGif)

      // 4) 命中 HIT
      const hitRes = await fetch(`${origin}/api/media/location-scene/cerulean-city`)
      assert.equal(hitRes.status, 200)
      assert.equal(hitRes.headers.get('x-pokedex-cache'), 'HIT')
      assert.equal(hitRes.headers.get('content-type'), 'image/webp')
      assert.deepEqual(Buffer.from(await hitRes.arrayBuffer()), cachedScene)

      // 5) 畸形路径 400
      const badRes = await fetch(`${origin}/api/media/location-map/Bad_Name`)
      assert.equal(badRes.status, 400)
    } finally {
      await serverHandle.close()
    }
  })
})
