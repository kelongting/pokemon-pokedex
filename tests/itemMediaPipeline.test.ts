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
// 测试辅助：最小有效图片魔数与最小合法 Store ZIP 构造器
// ---------------------------------------------------------------------------

function makeValidPngBuffer(tag = 'png-body'): Buffer {
  // 8 字节 PNG 签名 + 填充数据，确保长度 >= 64B 且通过 PNG 魔数校验
  const header = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const payload = Buffer.from(`${tag}:${'A'.repeat(64)}`, 'utf8')
  return Buffer.concat([header, payload])
}

function makeValidWebpBuffer(tag = 'webp-body'): Buffer {
  // RIFF + 4B size + WEBP + 填充数据，长度 >= 64B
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

describe('item 资产媒体注册表与路径校验', () => {
  it('ASSET_IMAGE_CATEGORIES 包含 trainer、badge、item、location-map、location-scene', () => {
    assert.deepEqual([...ASSET_IMAGE_CATEGORIES], [
      'trainer',
      'badge',
      'item',
      'location-map',
      'location-scene',
    ])
  })

  it('isAssetMediaPath 正确识别 /api/media/item 命名空间并排除非资产路径', () => {
    assert.equal(isAssetMediaPath('/api/media/item/master-ball'), true)
    assert.equal(isAssetMediaPath('/api/media/item'), true)
    assert.equal(isAssetMediaPath('/api/media/item/'), true)
    assert.equal(isAssetMediaPath('/api/media/trainer/red'), true)
    assert.equal(isAssetMediaPath('/api/media/badge/galar-fire'), true)

    assert.equal(isAssetMediaPath('/api/media/items/master-ball'), false)
    assert.equal(isAssetMediaPath('/api/media/image/25/artwork'), false)
    assert.equal(isAssetMediaPath('/api/media/audio/25/cry-latest'), false)
    assert.equal(isAssetMediaPath('/api/cache/stats'), false)
    assert.equal(isAssetMediaPath(''), false)
  })

  it('ASSET_MEDIA_PATH_RE 接受合法 item slug 并拒绝畸形路径', () => {
    assert.ok(ASSET_MEDIA_PATH_RE.test('/api/media/item/master-ball'))
    assert.ok(ASSET_MEDIA_PATH_RE.test('/api/media/item/life-orb'))
    assert.ok(ASSET_MEDIA_PATH_RE.test('/api/media/item/tm001'))
    assert.ok(ASSET_MEDIA_PATH_RE.test('/api/media/item/a'))

    const malformed = [
      '/api/media/item',
      '/api/media/item/',
      '/api/media/item/-master-ball',
      '/api/media/item/Master-Ball',
      '/api/media/item/master_ball',
      '/api/media/item/master.ball',
      '/api/media/item/../trainer/red',
      '/api/media/item/a/b',
      `/api/media/item/${'a'.repeat(65)}`,
    ]
    for (const bad of malformed) {
      assert.equal(ASSET_MEDIA_PATH_RE.test(bad), false, `应当拒绝畸形路径: ${bad}`)
    }
  })

  it('handleAssetMediaRequest 拒绝所有畸形 item 路径（400）及非法方法（405）', async () => {
    const root = makeTempDir('pokedex-item-bad-')
    const importedDir = path.join(root, 'imported')
    const cacheDir = path.join(root, 'cache')
    fs.mkdirSync(importedDir, { recursive: true })
    fs.mkdirSync(cacheDir, { recursive: true })

    const badPaths = [
      '/api/media/item',
      '/api/media/item/',
      '/api/media/item/../etc/passwd',
      '/api/media/item/Master_Ball',
      '/api/media/item/foo/bar',
      '/api/media/item/master-ball\0.png',
    ]

    for (const pathname of badPaths) {
      const { req, res, state, serveBufferWithRange } = createMockReqRes('GET')
      await handleAssetMediaRequest({
        req,
        res,
        pathname,
        manifestPaths: [],
        importedDir,
        cacheDir,
        serveBufferWithRange,
      })
      assert.equal(state.statusCode, 400, `畸形路径应返回 400: ${pathname}`)
    }

    const postCtx = createMockReqRes('POST')
    await handleAssetMediaRequest({
      req: postCtx.req,
      res: postCtx.res,
      pathname: '/api/media/item/master-ball',
      manifestPaths: [],
      importedDir,
      cacheDir,
      serveBufferWithRange: postCtx.serveBufferWithRange,
    })
    assert.equal(postCtx.state.statusCode, 405)
  })
})

// ---------------------------------------------------------------------------
// 2. 多 manifest 合并、3 级优先级（PACK > HIT > MISS）与域名白名单安全校检
// ---------------------------------------------------------------------------

describe('handleAssetMediaRequest 多 manifest 与 3 级回源', () => {
  it('优先读 importedDir (PACK) -> 次选 cacheDir (HIT) -> 白名单回源并原子缓存 (MISS)', async () => {
    const root = makeTempDir('pokedex-item-tiers-')
    const importedDir = path.join(root, 'imported')
    const cacheDir = path.join(root, 'cache')
    fs.mkdirSync(path.join(importedDir, 'image', 'item'), { recursive: true })
    fs.mkdirSync(path.join(cacheDir, 'image', 'item'), { recursive: true })

    const battleManifestPath = path.join(root, 'battle-media-manifest.json')
    const itemManifestPath = path.join(root, 'item-media-manifest.json')

    const packPng = makeValidPngBuffer('pack-master-ball')
    const staleCachePng = makeValidPngBuffer('cache-master-ball')
    const hitPng = makeValidPngBuffer('cache-life-orb')
    const upstreamPng = makeValidPngBuffer('upstream-sitrus-berry')

    fs.writeFileSync(path.join(importedDir, 'image', 'item', 'master-ball.png'), packPng)
    fs.writeFileSync(path.join(cacheDir, 'image', 'item', 'master-ball.png'), staleCachePng)
    fs.writeFileSync(path.join(cacheDir, 'image', 'item', 'life-orb.png'), hitPng)

    fs.writeFileSync(
      battleManifestPath,
      JSON.stringify({
        version: 1,
        allowedHosts: ['media.52poke.com'],
        trainer: {
          red: { urls: ['https://media.52poke.com/wiki/red.png'], ext: 'png' },
        },
        badge: {},
      }),
    )
    fs.writeFileSync(
      itemManifestPath,
      JSON.stringify({
        version: 1,
        allowedHosts: ['media.52poke.com', 'cdn.jsdelivr.net', 'raw.githubusercontent.com'],
        item: {
          'sitrus-berry': {
            urls: ['https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/sitrus-berry.png'],
            ext: 'png',
          },
          'evil-host-item': {
            urls: [
              'http://cdn.jsdelivr.net/insecure.png',
              'https://evil.example.com/item.png',
              'https://user:pass@cdn.jsdelivr.net/auth.png',
            ],
            ext: 'png',
          },
        },
      }),
    )

    // 第 1 级：importedDir 优先于 cacheDir
    const packCtx = createMockReqRes('GET')
    await handleAssetMediaRequest({
      req: packCtx.req,
      res: packCtx.res,
      pathname: '/api/media/item/master-ball',
      manifestPaths: [battleManifestPath, itemManifestPath],
      importedDir,
      cacheDir,
      serveBufferWithRange: packCtx.serveBufferWithRange,
    })
    assert.equal(packCtx.state.statusCode, 200)
    assert.equal(packCtx.state.headers['x-pokedex-cache'], 'PACK')
    assert.equal(packCtx.state.headers['content-type'], 'image/png')
    assert.deepEqual(packCtx.state.body, packPng)

    // 第 2 级：命中 cacheDir
    const hitCtx = createMockReqRes('GET')
    await handleAssetMediaRequest({
      req: hitCtx.req,
      res: hitCtx.res,
      pathname: '/api/media/item/life-orb',
      manifestPaths: [battleManifestPath, itemManifestPath],
      importedDir,
      cacheDir,
      serveBufferWithRange: hitCtx.serveBufferWithRange,
    })
    assert.equal(hitCtx.state.statusCode, 200)
    assert.equal(hitCtx.state.headers['x-pokedex-cache'], 'HIT')
    assert.deepEqual(hitCtx.state.body, hitPng)

    // 第 3 级：拦截非法域名/非 https 协议（不得发起 fetch） + 合法白名单在线回源并原子落盘
    const originalFetch = globalThis.fetch
    const fetchedCalls: Array<{ url: string; headers: Record<string, string> }> = []
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const hdrs = (init?.headers ?? {}) as Record<string, string>
      fetchedCalls.push({ url, headers: { ...hdrs } })
      return new Response(new Uint8Array(upstreamPng), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      })
    }) as typeof fetch

    try {
      // 非法协议/未授权域名应直接被拦截返回 404，0 次上游请求
      const evilCtx = createMockReqRes('GET')
      await handleAssetMediaRequest({
        req: evilCtx.req,
        res: evilCtx.res,
        pathname: '/api/media/item/evil-host-item',
        manifestPaths: [battleManifestPath, itemManifestPath],
        importedDir,
        cacheDir,
        serveBufferWithRange: evilCtx.serveBufferWithRange,
      })
      assert.equal(evilCtx.state.statusCode, 404)
      assert.equal(fetchedCalls.length, 0)

      // 合法 jsDelivr 回源（不附带 52poke Referer）并原子落盘
      const missCtx = createMockReqRes('GET')
      await handleAssetMediaRequest({
        req: missCtx.req,
        res: missCtx.res,
        pathname: '/api/media/item/sitrus-berry',
        manifestPaths: [battleManifestPath, itemManifestPath],
        importedDir,
        cacheDir,
        serveBufferWithRange: missCtx.serveBufferWithRange,
      })
      assert.equal(missCtx.state.statusCode, 200)
      assert.equal(missCtx.state.headers['x-pokedex-cache'], 'MISS')
      assert.deepEqual(missCtx.state.body, upstreamPng)
      assert.equal(fetchedCalls.length, 1)
      assert.equal(fetchedCalls[0].headers.Referer, undefined)

      // 验证缓存已落盘，二次请求直接 HIT 且不再 fetch
      const cachedFile = path.join(cacheDir, 'image', 'item', 'sitrus-berry.png')
      assert.equal(fs.existsSync(cachedFile), true)

      const secondCtx = createMockReqRes('GET')
      await handleAssetMediaRequest({
        req: secondCtx.req,
        res: secondCtx.res,
        pathname: '/api/media/item/sitrus-berry',
        manifestPaths: [battleManifestPath, itemManifestPath],
        importedDir,
        cacheDir,
        serveBufferWithRange: secondCtx.serveBufferWithRange,
      })
      assert.equal(secondCtx.state.statusCode, 200)
      assert.equal(secondCtx.state.headers['x-pokedex-cache'], 'HIT')
      assert.equal(fetchedCalls.length, 1)

      // 同一配置下 battleManifest 的 trainer 也可正常走 52poke Referer 回源
      const trainerCtx = createMockReqRes('GET')
      await handleAssetMediaRequest({
        req: trainerCtx.req,
        res: trainerCtx.res,
        pathname: '/api/media/trainer/red',
        manifestPaths: [battleManifestPath, itemManifestPath],
        importedDir,
        cacheDir,
        serveBufferWithRange: trainerCtx.serveBufferWithRange,
      })
      assert.equal(trainerCtx.state.statusCode, 200)
      assert.equal(fetchedCalls.length, 2)
      assert.equal(fetchedCalls[1].headers.Referer, 'https://wiki.52poke.com/')

      // 向后兼容：仅传单字符串 manifestPath
      const singlePathCtx = createMockReqRes('GET')
      await handleAssetMediaRequest({
        req: singlePathCtx.req,
        res: singlePathCtx.res,
        pathname: '/api/media/item/not-in-manifest',
        manifestPath: itemManifestPath,
        importedDir,
        cacheDir,
        serveBufferWithRange: singlePathCtx.serveBufferWithRange,
      })
      assert.equal(singlePathCtx.state.statusCode, 404)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

// ---------------------------------------------------------------------------
// 3. 模拟小 ZIP 导入含 image/item/master-ball.png 并被 findMediaInDir 命中
// ---------------------------------------------------------------------------

describe('离线 ZIP 图包导入 item 道具图标全链路', () => {
  it('importMediaPackFromZip 导入 image/item/master-ball.png 且被 findMediaInDir 与媒体服务命中', async () => {
    const root = makeTempDir('pokedex-item-zip-')
    const zipPath = path.join(root, 'mini-item-pack.zip')
    const importedDir = path.join(root, 'imported-media')
    const cacheDir = path.join(root, 'cache-media')
    fs.mkdirSync(cacheDir, { recursive: true })

    const masterBallPng = makeValidPngBuffer('zip-master-ball')
    const redWebp = makeValidWebpBuffer('zip-trainer-red')
    const fakeMagic = Buffer.from('not-a-real-image-file-with-more-than-32-bytes-content', 'utf8')
    const manifestJson = Buffer.from(
      JSON.stringify({
        format: 'pokedex-image-pack',
        version: 1,
        packName: '迷你道具测试包',
        includesItemAssets: true,
        itemAssetCount: 1,
        variants: { item: 1, trainer: 1 },
      }),
      'utf8',
    )

    const zipBuf = createStoreZipBuffer([
      { name: 'manifest.json', data: manifestJson },
      { name: 'image/item/master-ball.png', data: masterBallPng },
      { name: 'image/trainer/red.webp', data: redWebp },
      { name: 'image/item/INVALID_SLUG.png', data: masterBallPng },
      { name: 'image/item/fake-magic.png', data: fakeMagic },
      { name: '../evil.png', data: masterBallPng },
      { name: 'image/unknown/foo.png', data: masterBallPng },
    ])
    fs.writeFileSync(zipPath, zipBuf)

    const importResult = await importMediaPackFromZip(zipPath, importedDir)
    assert.equal(importResult.ok, true)
    assert.equal(importResult.importedFiles, 2)
    assert.equal(importResult.skippedFiles, 4)
    assert.equal(importResult.stats.variants.item, 1)
    assert.equal(importResult.stats.variants.trainer, 1)
    assert.equal(importResult.stats.lastManifest?.includesItemAssets, true)
    assert.equal(importResult.stats.lastManifest?.itemAssetCount, 1)

    // findMediaInDir 命中 image/item/master-ball.png 与 image/trainer/red.webp
    const foundItem = await findMediaInDir(importedDir, 'image', 'item', 'master-ball')
    assert.ok(foundItem, 'findMediaInDir 应命中导入的 image/item/master-ball.png')
    assert.equal(path.basename(foundItem), 'master-ball.png')
    assert.deepEqual(fs.readFileSync(foundItem), masterBallPng)

    const foundTrainer = await findMediaInDir(importedDir, 'image', 'trainer', 'red')
    assert.ok(foundTrainer, 'findMediaInDir 应命中导入的 image/trainer/red.webp')
    assert.equal(path.basename(foundTrainer), 'red.webp')

    // findMediaInDir 拒绝畸形/越界 slug 与非法 kind
    assert.equal(await findMediaInDir(importedDir, 'image', 'item', '../red'), null)
    assert.equal(await findMediaInDir(importedDir, 'image', 'item', 'INVALID_SLUG'), null)
    assert.equal(await findMediaInDir(importedDir, 'image', 'item', 'nonexistent-item'), null)
    assert.equal(await findMediaInDir(importedDir, 'audio', 'item', 'master-ball'), null)

    // 串联 handleAssetMediaRequest 直接返回导入包内的 PNG（PACK）
    const { req, res, state, serveBufferWithRange } = createMockReqRes('GET')
    await handleAssetMediaRequest({
      req,
      res,
      pathname: '/api/media/item/master-ball',
      manifestPaths: [],
      importedDir,
      cacheDir,
      serveBufferWithRange,
    })
    assert.equal(state.statusCode, 200)
    assert.equal(state.headers['x-pokedex-cache'], 'PACK')
    assert.equal(state.headers['content-type'], 'image/png')
    assert.deepEqual(state.body, masterBallPng)
  })
})

// ---------------------------------------------------------------------------
// 4. 前端媒体 URL 构造与浏览器导入解析 API
// ---------------------------------------------------------------------------

describe('前端 mediaCache item 资产工具函数', () => {
  it('buildAssetMediaUrl 支持 item 分类并规范化 slug 与 packVersion', () => {
    const category: AssetMediaCategory = 'item'
    assert.equal(buildAssetMediaUrl(category, 'master-ball'), '/api/media/item/master-ball')
    assert.equal(buildAssetMediaUrl('item', '  Life-Orb  ', 2), '/api/media/item/life-orb?pv=2')
    assert.equal(buildAssetMediaUrl('trainer', 'red', 1), '/api/media/trainer/red?pv=1')
    assert.equal(buildAssetMediaUrl('badge', 'galar-fire'), '/api/media/badge/galar-fire')

    // 畸形/非法 slug 统一返回空串
    assert.equal(buildAssetMediaUrl('item', ''), '')
    assert.equal(buildAssetMediaUrl('item', null), '')
    assert.equal(buildAssetMediaUrl('item', undefined), '')
    assert.equal(buildAssetMediaUrl('item', '../master-ball'), '')
    assert.equal(buildAssetMediaUrl('item', 'master_ball'), '')
    assert.equal(buildAssetMediaUrl('item', 'a/b'), '')
    assert.equal(buildAssetMediaUrl('item', 'a'.repeat(65)), '')
  })

  it('resolveBrowserImportedAssetBlobUrl 接受 item 分类并在无浏览器环境安全返回 null', async () => {
    const result = await resolveBrowserImportedAssetBlobUrl('item', 'master-ball')
    assert.equal(result, null)
  })

  it('zipBrowserImporter 导入含 image/item/master-ball.png 的 ZIP 后可通过 resolveBrowserImportedAssetBlobUrl 命中', async () => {
    const masterBallPng = makeValidPngBuffer('browser-zip-master-ball')
    const zipBuf = createStoreZipBuffer([
      {
        name: 'manifest.json',
        data: Buffer.from(
          JSON.stringify({
            format: 'pokedex-image-pack',
            version: 1,
            packName: '浏览器道具测试包',
            includesItemAssets: true,
            itemAssetCount: 1,
            variants: { item: 1 },
          }),
          'utf8',
        ),
      },
      { name: 'image/item/master-ball.png', data: masterBallPng },
      { name: 'image/item/INVALID_NAME.png', data: masterBallPng },
    ])

    const cacheStore = new Map<string, Response>()
    const localStorageMap = new Map<string, string>()
    const originalWindow = (globalThis as { window?: unknown }).window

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

    const fakeWindow = {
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

    ;(globalThis as { window?: unknown }).window = fakeWindow
    try {
      const zipFile = new File([new Uint8Array(zipBuf)], 'browser-item-pack.zip', { type: 'application/zip' })
      const importRes = await importMediaPackToBrowserCache(zipFile)
      assert.equal(importRes.ok, true)
      assert.equal(importRes.importedFiles, 1)
      assert.equal(importRes.skippedFiles, 1)
      assert.equal(importRes.stats?.variants.item, 1)
      assert.equal(importRes.stats?.lastManifest?.includesItemAssets, true)

      const blobUrl = await resolveBrowserImportedAssetBlobUrl('item', 'master-ball')
      assert.ok(blobUrl && blobUrl.startsWith('blob:'), '应成功生成道具图标的 blob URL')
      assert.equal(await resolveBrowserImportedAssetBlobUrl('item', '../master-ball'), null)
      assert.equal(await resolveBrowserImportedAssetBlobUrl('item', 'missing-item'), null)

      await clearBrowserImportedPack()
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window
      } else {
        ;(globalThis as { window?: unknown }).window = originalWindow
      }
    }
  })
})

// ---------------------------------------------------------------------------
// 5. Electron mediaServer 真实 HTTP 端到端集成测试
// ---------------------------------------------------------------------------

describe('Electron mediaServer item 资产端到端 HTTP 链路', () => {
  it('支持 POST 导入含 item 的 ZIP 并通过 /api/media/item/:slug 命中 PACK / HIT / 400 / 404', async () => {
    const root = makeTempDir('pokedex-electron-item-')
    const distDir = path.join(root, 'dist')
    const cacheDir = path.join(root, 'cache')
    const importedDir = path.join(root, 'imported')
    fs.mkdirSync(path.join(distDir, 'data'), { recursive: true })
    fs.mkdirSync(path.join(cacheDir, 'image', 'item'), { recursive: true })
    fs.writeFileSync(path.join(distDir, 'index.html'), '<!doctype html><html></html>', 'utf8')
    fs.writeFileSync(
      path.join(distDir, 'data', 'battle-media-manifest.json'),
      JSON.stringify({ version: 1, allowedHosts: ['media.52poke.com'], trainer: {}, badge: {} }),
    )
    fs.writeFileSync(
      path.join(distDir, 'data', 'item-media-manifest.json'),
      JSON.stringify({ version: 1, allowedHosts: ['media.52poke.com', 'cdn.jsdelivr.net'], item: {} }),
    )

    const cachedPng = makeValidPngBuffer('electron-cached-leftovers')
    fs.writeFileSync(path.join(cacheDir, 'image', 'item', 'leftovers.png'), cachedPng)

    const serverHandle = await startMediaServer({
      distDir,
      cacheDir,
      importedDir,
      host: '127.0.0.1',
      port: 0,
    })

    try {
      const origin = serverHandle.origin as string

      // 1) POST 导入含 image/item/master-ball.png 的离线包
      const packPng = makeValidPngBuffer('electron-pack-master-ball')
      const zipBuf = createStoreZipBuffer([
        {
          name: 'manifest.json',
          data: Buffer.from(
            JSON.stringify({
              format: 'pokedex-image-pack',
              version: 1,
              packName: 'Electron 道具测试包',
              includesItemAssets: true,
              itemAssetCount: 1,
              variants: { item: 1 },
            }),
            'utf8',
          ),
        },
        { name: 'image/item/master-ball.png', data: packPng },
      ])

      const importRes = await fetch(`${origin}/api/media-pack/import`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/zip',
          'X-Pack-Name': encodeURIComponent('electron-item-pack.zip'),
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
      assert.equal(importJson.stats.variants.item, 1)

      // 2) GET /api/media/item/master-ball 命中 PACK
      const packRes = await fetch(`${origin}/api/media/item/master-ball`)
      assert.equal(packRes.status, 200)
      assert.equal(packRes.headers.get('x-pokedex-cache'), 'PACK')
      assert.equal(packRes.headers.get('content-type'), 'image/png')
      assert.deepEqual(Buffer.from(await packRes.arrayBuffer()), packPng)

      // 3) GET /api/media/item/leftovers 命中 HIT
      const hitRes = await fetch(`${origin}/api/media/item/leftovers`)
      assert.equal(hitRes.status, 200)
      assert.equal(hitRes.headers.get('x-pokedex-cache'), 'HIT')
      assert.deepEqual(Buffer.from(await hitRes.arrayBuffer()), cachedPng)

      // 4) 畸形路径拒绝 400
      const badRes = await fetch(`${origin}/api/media/item/Master_Ball`)
      assert.equal(badRes.status, 400)

      // 5) 未登记道具返回 404
      const missingRes = await fetch(`${origin}/api/media/item/not-in-manifest`)
      assert.equal(missingRes.status, 404)
    } finally {
      await serverHandle.close()
    }
  })
})
