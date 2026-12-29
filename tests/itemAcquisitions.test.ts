import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it } from 'node:test'
import {
  buildVersionPairComparison,
  compareItemsByPriceAsc,
  CURRENCY_ORDER,
  findMatchedAcquisitionHint,
  formatAcquisitionCopyLine,
  getAcquisitionDerivedIndex,
  hydrateItemAcquisitionsDataset,
  matchesAcquisitionFilter,
  resolveItemVersionStatus,
  type ItemAcquisitionsDataset,
  type MinimalGameVersion,
} from '../src/lib/itemAcquisitions.ts'

const ROOT = resolve(import.meta.dirname, '..')
const itemsRaw = readFileSync(resolve(ROOT, 'public/data/items.json'), 'utf8')
const acqRaw = readFileSync(resolve(ROOT, 'public/data/item-acquisitions.json'), 'utf8')
const pokedexRaw = readFileSync(resolve(ROOT, 'public/data/pokedex-index.json'), 'utf8')

const itemsDoc = JSON.parse(itemsRaw) as {
  itemCount: number
  items: Array<{ id: string; nameZh: string; category: string; gen?: number }>
}
const pokedexList = JSON.parse(pokedexRaw) as Array<{ id: number; nameZh: string }>
const validPokemonIds = new Set(pokedexList.map((p) => p.id))
const itemIdSet = new Set(itemsDoc.items.map((i) => i.id))

const acqRawDoc = JSON.parse(acqRaw) as Record<string, unknown>
const acqDataset: ItemAcquisitionsDataset = hydrateItemAcquisitionsDataset(acqRawDoc)
const derived = getAcquisitionDerivedIndex(acqDataset)

const VALID_39_VERSIONS = new Set([
  'scarlet', 'violet', 'legends-za',
  'legends-arceus', 'brilliant-diamond', 'shining-pearl', 'sword', 'shield',
  'lets-go-pikachu', 'lets-go-eevee', 'ultra-sun', 'ultra-moon', 'sun', 'moon',
  'omega-ruby', 'alpha-sapphire', 'x', 'y',
  'black-2', 'white-2', 'black', 'white',
  'heartgold', 'soulsilver', 'platinum', 'diamond', 'pearl',
  'firered', 'leafgreen', 'emerald', 'ruby', 'sapphire',
  'crystal', 'gold', 'silver',
  'yellow', 'red', 'green', 'blue',
])

const SCARLET: MinimalGameVersion = {
  id: 'scarlet',
  name: '宝可梦 朱',
  shortName: '朱',
  gen: 9,
  counterpartVersionId: 'violet',
  accentColor: '#dc2626',
}

const VIOLET: MinimalGameVersion = {
  id: 'violet',
  name: '宝可梦 紫',
  shortName: '紫',
  gen: 9,
  counterpartVersionId: 'scarlet',
  accentColor: '#7c3aed',
}

const EMERALD: MinimalGameVersion = {
  id: 'emerald',
  name: '宝可梦 绿宝石',
  shortName: '绿宝石',
  gen: 3,
  accentColor: '#059669',
}

describe('public/data/item-acquisitions.json 完整性与黄金样本校验', () => {
  it('体积 ≤1,550 KB，全量道具 1:1 外键闭环，39 版本白名单与覆盖率 ≥99%', () => {
    const sizeKb = Buffer.byteLength(acqRaw, 'utf8') / 1024
    // 含紧凑锚点池 locPool + e[12]/e[13]（locSpans/condLocSpans，保留向后兼容 null 槽位）
    assert.ok(sizeKb >= 300 && sizeKb <= 1550, `体积异常: ${sizeKb.toFixed(1)} KB`)
    assert.equal(acqDataset.version, 1)
    assert.ok(itemsDoc.itemCount >= 770, `items.json itemCount 偏少: ${itemsDoc.itemCount} (期望 >= 770)`)
    assert.equal(itemsDoc.itemCount, itemsDoc.items.length, 'items.json itemCount 与数组长度不一致')
    assert.equal(acqDataset.itemCount, itemsDoc.itemCount)
    assert.equal(Object.keys(acqDataset.items).length, itemsDoc.itemCount)

    for (const id of Object.keys(acqDataset.items)) {
      assert.ok(itemIdSet.has(id), `孤立道具外键: ${id}`)
    }
    for (const id of itemIdSet) {
      assert.ok(id in acqDataset.items, `缺少道具记录: ${id}`)
    }

    for (const [vg, vers] of Object.entries(acqDataset.versionGroups)) {
      assert.ok(Array.isArray(vers) && vers.length > 0, `空 versionGroup: ${vg}`)
      for (const v of vers) {
        assert.ok(VALID_39_VERSIONS.has(v), `非法版本 ID: ${vg} -> ${v}`)
      }
    }

    let available = 0
    for (const [id, rec] of Object.entries(acqDataset.items)) {
      if (rec.status === 'available') available += 1
      for (const e of rec.entries ?? []) {
        assert.ok(e.gen >= 1 && e.gen <= 9, `非法 gen: ${id}`)
        assert.ok(e.location.length > 0, `空 location: ${id}`)
        if (e.price !== undefined) {
          assert.ok(e.price > 0 && CURRENCY_ORDER.includes(e.currency!), `非法价格/货币: ${id}`)
        }
      }
      for (const wh of rec.wildHolders ?? []) {
        assert.ok(validPokemonIds.has(wh.pokemonId), `wildHolders 无效物种: ${id} -> ${wh.pokemonId}`)
      }
      for (const tc of rec.timeCapsule ?? []) {
        assert.ok(validPokemonIds.has(tc.pokemonId), `timeCapsule 无效物种: ${id} -> ${tc.pokemonId}`)
      }
    }

    const rate = (available / itemsDoc.itemCount) * 100
    assert.ok(rate >= 99.0, `覆盖率不足 99%: ${available}/${itemsDoc.itemCount} (${rate.toFixed(2)}%)`)
  })

  it('零模板残渣、零漏网繁体字（匯/韋/烏/鑲）与关键黄金样本断言', () => {
    const checkNoTpl = (val: unknown): void => {
      if (typeof val === 'string') {
        assert.ok(!/\{\{|\}\}|\[\[\s*\{\{\{/.test(val), `检测到模板残渣: ${val}`)
      } else if (Array.isArray(val)) {
        for (const el of val) checkNoTpl(el)
      } else if (val && typeof val === 'object') {
        for (const v of Object.values(val as Record<string, unknown>)) checkNoTpl(v)
      }
    }
    checkNoTpl(acqDataset)
    for (const trad of ['匯', '韋', '烏', '寶', '夢', '鑽', '銀', '鐵', '鑲']) {
      assert.ok(!acqRaw.includes(trad), `检测到漏网繁体字: ${trad}`)
    }

    // 大师球不可有 shop 价格
    const mb = acqDataset.items['master-ball']
    assert.ok(!mb.entries?.some((e) => e.method === 'shop' && typeof e.price === 'number'))

    // 庆祝之铠 / 咒术之铠 双版独占判定
    const auspiciousItem = itemsDoc.items.find((i) => i.id === 'auspicious-armor')!
    const maliciousItem = itemsDoc.items.find((i) => i.id === 'malicious-armor')!
    assert.equal(resolveItemVersionStatus(auspiciousItem, acqDataset.items['auspicious-armor'], SCARLET, derived).status, 'buyable')
    assert.equal(resolveItemVersionStatus(auspiciousItem, acqDataset.items['auspicious-armor'], VIOLET, derived).status, 'counterpart_only')
    assert.equal(resolveItemVersionStatus(maliciousItem, acqDataset.items['malicious-armor'], VIOLET, derived).status, 'buyable')
    assert.equal(resolveItemVersionStatus(maliciousItem, acqDataset.items['malicious-armor'], SCARLET, derived).status, 'counterpart_only')

    // 信使鸟包包核心对战道具售价精确
    for (const [id, expectedPrice] of [
      ['leftovers', 20000],
      ['choice-scarf', 100000],
      ['focus-sash', 50000],
      ['rocky-helmet', 50000],
    ] as const) {
      const s = derived.byItemAndVersion.get(id)?.get('scarlet')
      assert.equal(s?.bestBuyPrice?.price, expectedPrice, `${id} 《朱》最低直购价不符`)
      assert.equal(s?.bestBuyPrice?.currency, '₽')
    }

    // 未登场提示 & 妖精宝石未实装
    assert.equal(resolveItemVersionStatus(auspiciousItem, acqDataset.items['auspicious-armor'], EMERALD, derived).status, 'unavailable')
    assert.ok(resolveItemVersionStatus(auspiciousItem, acqDataset.items['auspicious-armor'], EMERALD, derived).headline.includes('尚未登场'))
    assert.equal(acqDataset.items['fairy-gem'].status, 'unobtainable')
    assert.equal(acqDataset.items['chimechite'].status, 'available')

    // 精选高价值常驻功能物黄金样本断言
    for (const id of [
      'shiny-charm',
      'dna-splicers',
      'rotom-catalog',
      'red-canari-plush',
      'scroll-of-darkness',
      'gimmighoul-coin',
      'exp-share',
      'escape-rope',
    ]) {
      const rec = acqDataset.items[id]
      assert.ok(rec, `缺少精选重要物品获取记录: ${id}`)
      assert.equal(rec.status, 'available', `${id} 状态应为 available，实得: ${rec.status}`)
      assert.ok((rec.entries?.length ?? 0) > 0, `${id} 应具备非空 entries`)
    }

    // 非卖品防误标商店断言
    for (const id of [
      'gracidea',
      'prison-bottle',
      'good-rod',
      'old-rod',
      'vs-seeker',
      'exp-share',
    ]) {
      const rec = acqDataset.items[id]
      assert.ok(rec, `缺少非卖品获取记录: ${id}`)
      const shopEntries = (rec.entries ?? []).filter((e) => e.method === 'shop')
      assert.equal(
        shopEntries.length,
        0,
        `${id} 为非卖品，不应包含 method === 'shop' 条目: ${JSON.stringify(shopEntries)}`,
      )
    }
  })
})

describe('src/lib/itemAcquisitions.ts 核心纯函数单测', () => {
  it('双版差异对比能正确分离共有途径与独有途径，并识别完全一致', () => {
    const auspiciousDiff = buildVersionPairComparison(
      acqDataset.items['auspicious-armor'],
      'scarlet',
      'violet',
      acqDataset,
    )
    assert.equal(auspiciousDiff.isIdentical, false)
    assert.ok(auspiciousDiff.onlyAEntries.length > 0)
    assert.equal(auspiciousDiff.onlyBEntries.length, 0)

    const scarfDiff = buildVersionPairComparison(
      acqDataset.items['choice-scarf'],
      'scarlet',
      'violet',
      acqDataset,
    )
    assert.equal(scarfDiff.isIdentical, true)
    assert.ok(scarfDiff.sharedEntries.length >= 1)
  })

  it('多货币四档排序：₽ 升序排在特殊货币之前，不可购沉底', () => {
    const sampleIds = ['choice-scarf', 'leftovers', 'focus-sash', 'master-ball', 'fairy-gem']
    const refs = sampleIds.map((id) => itemsDoc.items.find((i) => i.id === id)!)
    refs.sort((a, b) => compareItemsByPriceAsc(a, b, 'scarlet', derived))
    assert.equal(refs[0].id, 'leftovers') // ₽20,000
    assert.equal(refs[1].id, 'focus-sash') // ₽50,000
    assert.equal(refs[2].id, 'choice-scarf') // ₽100,000
    assert.deepEqual(
      new Set([refs[3].id, refs[4].id]),
      new Set(['master-ball', 'fairy-gem']),
    ) // 不可购均沉底至桶 3
  })

  it('途径筛选、商店反查提示与一键复制文案格式准确', () => {
    assert.equal(matchesAcquisitionFilter('leftovers', 'shop', 'scarlet', derived), true)
    assert.equal(matchesAcquisitionFilter('master-ball', 'shop', 'scarlet', derived), false)
    assert.equal(matchesAcquisitionFilter('leftovers', 'wild', null, derived), true)

    const hint = findMatchedAcquisitionHint('leftovers', '信使鸟包包', acqDataset, 'scarlet')
    assert.ok(hint && hint.includes('信使鸟包包') && hint.includes('20,000'))

    const line = formatAcquisitionCopyLine('吃剩的东西', '朱', {
      location: '信使鸟包包',
      price: 20000,
      currency: '₽',
      condition: '玻瓶市',
    })
    assert.equal(line, '吃剩的东西｜《朱》信使鸟包包（玻瓶市） - ₽20,000')
  })
})
