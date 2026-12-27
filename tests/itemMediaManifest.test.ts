import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

interface ItemEntry {
  id: string
  nameZh: string
  nameEn: string
  category: string
  gen?: number
}

interface ItemsDataset {
  version: number
  itemCount: number
  items: ItemEntry[]
}

interface ItemMediaManifestEntry {
  urls: string[]
  ext: string
}

interface ItemMediaManifest {
  version: number
  allowedHosts: string[]
  itemCount: number
  item: Record<string, ItemMediaManifestEntry>
}

const DATA_DIR = path.resolve(process.cwd(), 'public/data')
const ITEMS_PATH = path.join(DATA_DIR, 'items.json')
const MANIFEST_PATH = path.join(DATA_DIR, 'item-media-manifest.json')

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/
const ALLOWED_HOST_POOL = new Set([
  'media.52poke.com',
  'cdn.jsdelivr.net',
  'raw.githubusercontent.com',
])
const VALID_EXTS = new Set(['png', 'webp', 'gif', 'jpg', 'jpeg'])
const WIKI_PATH_RE = /^\/wiki\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/.+/
const PLACEHOLDER_TOKENS = [
  'Bag_未知_Sprite',
  'Bag_无_SV_Sprite',
  'Bag_None_Sprite',
  '/None.png',
]
// 第 2 世代《金/银/水晶》独有且第 3 世代废除，任天堂从未绘制官方背包图标的历史道具
const KNOWN_NO_ICON_GEN2_SLUGS = new Set([
  'berserk-gene',
  'pink-bow',
  'polkadot-bow',
  'brick-piece',
])

const itemsDataset = JSON.parse(fs.readFileSync(ITEMS_PATH, 'utf8')) as ItemsDataset
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) as ItemMediaManifest

describe('public/data/item-media-manifest.json 结构、覆盖率与 URL 白名单校验', () => {
  it('顶层 Schema 与 battle-media-manifest.json 同构且 allowedHosts 合法', () => {
    assert.equal(manifest.version, 1)
    assert.ok(Array.isArray(manifest.allowedHosts), 'allowedHosts 必须为数组')
    assert.deepEqual(
      manifest.allowedHosts,
      ['media.52poke.com', 'cdn.jsdelivr.net', 'raw.githubusercontent.com'],
      'allowedHosts 应精确包含三大官方/CDN 域名',
    )
    assert.ok(manifest.item && typeof manifest.item === 'object' && !Array.isArray(manifest.item))
    const keys = Object.keys(manifest.item)
    assert.equal(manifest.itemCount, keys.length, 'itemCount 必须等于 item 字典条目数')
  })

  it('items.json 全部道具 id 均为合法 slug，manifest 100% 闭环外键且覆盖率 >= 99%', () => {
    assert.ok(
      itemsDataset.items.length >= 770,
      `items.json 收录数量偏少: ${itemsDataset.items.length} (期望 >= 770)`,
    )
    assert.equal(
      itemsDataset.itemCount,
      itemsDataset.items.length,
      'items.json itemCount 必须等于 items 长度',
    )
    const itemIdSet = new Set<string>()
    for (const item of itemsDataset.items) {
      assert.match(item.id, SLUG_RE, `items.json 存在非法 slug: ${item.id}`)
      itemIdSet.add(item.id)
    }

    const manifestKeys = Object.keys(manifest.item)
    for (const slug of manifestKeys) {
      assert.match(slug, SLUG_RE, `manifest 存在非法 slug: ${slug}`)
      assert.ok(itemIdSet.has(slug), `manifest 存在孤立 slug（未在 items.json 中）: ${slug}`)
    }

    const missing = [...itemIdSet].filter((id) => !(id in manifest.item))
    const unexpectedMissing = missing.filter((id) => !KNOWN_NO_ICON_GEN2_SLUGS.has(id))
    assert.deepEqual(unexpectedMissing, [], `存在意外未覆盖道具: ${unexpectedMissing.join(', ')}`)

    const coverage = manifestKeys.length / itemIdSet.size
    assert.ok(
      coverage >= 0.99,
      `覆盖率不足 99%: ${manifestKeys.length}/${itemIdSet.size} (${(coverage * 100).toFixed(2)}%)`,
    )
  })

  it('全部 URL 符合 HTTPS、白名单域名、去重、无空格、无占位符与 MediaWiki 哈希路径规范', () => {
    const allowedSet = new Set(manifest.allowedHosts)
    let multiHostCount = 0

    for (const [slug, entry] of Object.entries(manifest.item)) {
      assert.ok(VALID_EXTS.has(entry.ext), `${slug} 非法 ext: ${entry.ext}`)
      assert.ok(Array.isArray(entry.urls), `${slug} urls 必须为数组`)
      assert.ok(
        entry.urls.length >= 1 && entry.urls.length <= 4,
        `${slug} urls 长度必须在 1–4 之间，当前=${entry.urls.length}`,
      )
      assert.equal(new Set(entry.urls).size, entry.urls.length, `${slug} urls 含重复项`)

      const hostsForItem = new Set<string>()
      for (const rawUrl of entry.urls) {
        assert.equal(typeof rawUrl, 'string')
        assert.ok(rawUrl.length > 0 && rawUrl.length <= 1024, `${slug} URL 长度异常`)
        assert.ok(!/\s/.test(rawUrl), `${slug} URL 含未编码空白字符: ${rawUrl}`)

        const parsed = new URL(rawUrl)
        assert.equal(parsed.protocol, 'https:', `${slug} 仅允许 https 协议: ${rawUrl}`)
        assert.equal(parsed.username, '', `${slug} URL 禁止携带凭据`)
        assert.equal(parsed.password, '', `${slug} URL 禁止携带凭据`)

        const host = parsed.hostname.toLowerCase()
        assert.ok(ALLOWED_HOST_POOL.has(host) && allowedSet.has(host), `${slug} 越权域名: ${host}`)
        hostsForItem.add(host)

        const decodedPath = decodeURIComponent(parsed.pathname)
        for (const tok of PLACEHOLDER_TOKENS) {
          assert.ok(!decodedPath.includes(tok), `${slug} 不得包含占位符图片: ${decodedPath}`)
        }
        if (host === 'media.52poke.com') {
          assert.match(parsed.pathname, WIKI_PATH_RE, `${slug} 52poke 路径不符合 MediaWiki MD5 结构: ${rawUrl}`)
        }
      }

      if (hostsForItem.size >= 2) {
        multiHostCount += 1
      }
    }

    // 绝大多数现代道具应具备双源（52poke + CDN）跨域名容灾备份
    assert.ok(
      multiHostCount >= 650,
      `具备多域名容灾备份的道具数量偏少: ${multiHostCount} (期望 >= 650)`,
    )
  })

  it('全世代核心道具与特殊命名/DLC/洗翠/Z-A 道具 100% 精确收录', () => {
    const mustHaveSlugs = [
      // 精灵球（含洗翠球与奇异球）
      'master-ball',
      'poke-ball',
      'beast-ball',
      'feather-ball',
      'gigaton-ball',
      'jet-ball',
      'leaden-ball',
      'wing-ball',
      'strange-ball',
      // 树果（含洗翠花啤果与金银树果）
      'sitrus-berry',
      'oran-berry',
      'lum-berry',
      'hopo-berry',
      'golden-razz-berry',
      // 核心对战道具
      'life-orb',
      'focus-sash',
      'leftovers',
      'choice-scarf',
      'heavy-duty-boots',
      'assault-vest',
      'booster-energy',
      'clear-amulet',
      // 进化石 / 超级石 / Z 纯晶 / 传说 Z-A 新增
      'fire-stone',
      'charizardite-x',
      'charizardite-y',
      'mewtwonite-x',
      'buginium-z',
      'mimikium-z',
      'ultranecrozium-z',
      'absolite-z',
      'garchompite-z',
      'lucarionite-z',
      'raichunite-x',
      'raichunite-y',
      // 全角字母 / DLC / 洗翠 / 复数变体
      'exp-candy-xl',
      'exp-candy-xs',
      'hp-up',
      'pp-max',
      'elixir',
      'ability-patch',
      'stellar-tera-shard',
      'grit-rock',
      'mega-shard',
      'colorful-screw',
      'mysterious-shard-l',
      'wishing-pieces',
      // 精选高价值常驻功能重要物品与掉落进化物
      'shiny-charm',
      'oval-charm',
      'catching-charm',
      'mark-charm',
      'glimmering-charm',
      'red-canari-plush',
      'rotom-catalog',
      'dna-splicers',
      'reins-of-unity',
      'reveal-glass',
      'prison-bottle',
      'gracidea',
      'scroll-of-darkness',
      'scroll-of-waters',
      'gimmighoul-coin',
      'blank-plate',
      'legend-plate',
      'teal-mask',
      'exp-share',
      'escape-rope',
      'tera-orb',
    ]

    for (const slug of mustHaveSlugs) {
      const entry = manifest.item[slug]
      assert.ok(entry, `核心道具未出现在 manifest 中: ${slug}`)
      assert.ok(entry.urls.length >= 1, `核心道具无可用 URL: ${slug}`)
    }
  })
})
