import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import type {
  RegionalDexDataset,
  VersionExclusivesDataset,
} from '../src/data/gameVersions.ts'
import {
  buildMissingTradeListText,
  evaluateVersionAvailability,
  GAME_CONTEXT_STORAGE_KEY,
  getGameContextSnapshot,
  setSelectedGameVersion,
  subscribeGameContext,
  syncGameContextFromStorage,
} from '../src/lib/gameContext.ts'
import {
  buildCollectionKey,
  getProgressSnapshot,
  restoreProgress,
  setCaughtBatch,
  syncProgressFromStorage,
  toggleCaught,
  toggleFormCaught,
  toggleShinyCaught,
} from '../src/lib/storage.ts'
import type { PokemonDetail, PokemonIndexItem } from '../src/types/pokemon.ts'

// ---------------------------------------------------------------------------
// 加载真实离线数据
// ---------------------------------------------------------------------------

const dataDir = path.resolve(process.cwd(), 'public/data')
const regionalDexes = JSON.parse(
  fs.readFileSync(path.join(dataDir, 'regional-dexes.json'), 'utf8'),
) as RegionalDexDataset
const versionExclusives = JSON.parse(
  fs.readFileSync(path.join(dataDir, 'version-exclusives.json'), 'utf8'),
) as VersionExclusivesDataset
const indexList = JSON.parse(
  fs.readFileSync(path.join(dataDir, 'pokedex-index.json'), 'utf8'),
) as PokemonIndexItem[]

const indexMap = new Map<number, PokemonIndexItem>(indexList.map((item) => [item.id, item]))

function loadDetailFixture(id: number): PokemonDetail {
  const padded = String(id).padStart(4, '0')
  return JSON.parse(
    fs.readFileSync(path.join(dataDir, 'pokemon', `${padded}.json`), 'utf8'),
  ) as PokemonDetail
}

// ---------------------------------------------------------------------------
// 浏览器全局环境 Mock（localStorage + EventTarget）
// ---------------------------------------------------------------------------

interface MockBrowserEnv {
  store: Map<string, string>
  dispatchStorage: (key: string | null, newValue: string | null) => void
  reset: () => void
}

function installMockBrowserEnv(): MockBrowserEnv {
  const store = new Map<string, string>()
  const target = new EventTarget()

  const localStorageMock = {
    get length() {
      return store.size
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null
    },
    setItem(key: string, value: string) {
      store.set(key, String(value))
    },
    removeItem(key: string) {
      store.delete(key)
    },
    clear() {
      store.clear()
    },
  }

  const mockWindow = {
    localStorage: localStorageMock,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  }

  Object.defineProperty(globalThis, 'window', {
    value: mockWindow,
    configurable: true,
    writable: true,
  })
  Object.defineProperty(globalThis, 'localStorage', {
    value: localStorageMock,
    configurable: true,
    writable: true,
  })

  return {
    store,
    dispatchStorage(key: string | null, newValue: string | null) {
      const evt = new Event('storage') as Event & {
        key: string | null
        newValue: string | null
      }
      Object.defineProperty(evt, 'key', { value: key, configurable: true })
      Object.defineProperty(evt, 'newValue', { value: newValue, configurable: true })
      target.dispatchEvent(evt)
    },
    reset() {
      store.clear()
      syncGameContextFromStorage()
      syncProgressFromStorage()
    },
  }
}

const env = installMockBrowserEnv()

// ---------------------------------------------------------------------------
// 测试套件 1：全局游玩版本上下文持久化与订阅
// ---------------------------------------------------------------------------

describe('gameContext 全局游玩版本持久化', () => {
  beforeEach(() => {
    env.reset()
  })

  it('初始状态为 null，并支持持久化读写与订阅通知', () => {
    assert.equal(getGameContextSnapshot().selectedVersionId, null)

    const events: Array<string | null> = []
    const unsub = subscribeGameContext(() => {
      events.push(getGameContextSnapshot().selectedVersionId)
    })

    try {
      setSelectedGameVersion('scarlet')
      assert.equal(getGameContextSnapshot().selectedVersionId, 'scarlet')
      assert.deepEqual(
        JSON.parse(env.store.get(GAME_CONTEXT_STORAGE_KEY) ?? '{}'),
        { selectedVersionId: 'scarlet' },
      )
      assert.deepEqual(events, ['scarlet'])

      // 重复设置同一版本不触发多余通知
      setSelectedGameVersion('scarlet')
      assert.deepEqual(events, ['scarlet'])

      // 切换到对版
      setSelectedGameVersion('violet')
      assert.equal(getGameContextSnapshot().selectedVersionId, 'violet')
      assert.deepEqual(events, ['scarlet', 'violet'])

      // 清除版本
      setSelectedGameVersion(null)
      assert.equal(getGameContextSnapshot().selectedVersionId, null)
      assert.deepEqual(events, ['scarlet', 'violet', null])
    } finally {
      unsub()
    }
  })

  it('遇到非法版本 ID 或损坏 JSON 时安全回退为 null', () => {
    setSelectedGameVersion('non-existent-version')
    assert.equal(getGameContextSnapshot().selectedVersionId, null)

    env.store.set(GAME_CONTEXT_STORAGE_KEY, '{broken json')
    syncGameContextFromStorage()
    assert.equal(getGameContextSnapshot().selectedVersionId, null)

    env.store.set(GAME_CONTEXT_STORAGE_KEY, JSON.stringify({ selectedVersionId: 'sword' }))
    syncGameContextFromStorage()
    assert.equal(getGameContextSnapshot().selectedVersionId, 'sword')
  })

  it('收到跨标签 storage 事件时实时刷新并通知订阅者', () => {
    let notified = 0
    const unsub = subscribeGameContext(() => {
      notified += 1
    })
    try {
      const payload = JSON.stringify({ selectedVersionId: 'legends-arceus' })
      env.store.set(GAME_CONTEXT_STORAGE_KEY, payload)
      env.dispatchStorage(GAME_CONTEXT_STORAGE_KEY, payload)

      assert.equal(notified, 1)
      assert.equal(getGameContextSnapshot().selectedVersionId, 'legends-arceus')
    } finally {
      unsub()
    }
  })
})

// ---------------------------------------------------------------------------
// 测试套件 2：evaluateVersionAvailability 精准版本获取状态判定
// ---------------------------------------------------------------------------

describe('evaluateVersionAvailability 版本获取状态判定', () => {
  it('《朱》与《紫》下准确判定故勒顿、密勒顿及原分布表漏行的苍炎刃鬼', () => {
    const koraidonDetail = loadDetailFixture(1007)
    const miraidonDetail = loadDetailFixture(1008)
    const ceruledgeDetail = loadDetailFixture(937)

    // 《朱》下：故勒顿 = 本版独占，密勒顿 = 对版限定，苍炎刃鬼 = 对版限定
    const koraidonInScarlet = evaluateVersionAvailability(1007, 'default', 'scarlet', {
      regionalDexes,
      versionExclusives,
      detail: koraidonDetail,
    })
    assert.ok(koraidonInScarlet)
    assert.equal(koraidonInScarlet.status, 'version-exclusive-own')
    assert.equal(koraidonInScarlet.exclusivePairId, 'sv')
    assert.ok(koraidonInScarlet.dexMatches.some((m) => m.dexId === 'paldea' && m.dexNumber === 399))
    assert.ok(koraidonInScarlet.locationSummaries.some((s) => s.includes('第零区')))

    const miraidonInScarlet = evaluateVersionAvailability(1008, 'default', 'scarlet', {
      regionalDexes,
      versionExclusives,
      detail: miraidonDetail,
    })
    assert.ok(miraidonInScarlet)
    assert.equal(miraidonInScarlet.status, 'version-exclusive-counterpart')
    assert.ok(miraidonInScarlet.counterpartVersions?.some((v) => v.id === 'violet'))
    assert.match(miraidonInScarlet.headline, /紫/)

    const ceruledgeInScarlet = evaluateVersionAvailability(937, null, 'scarlet', {
      regionalDexes,
      versionExclusives,
      detail: ceruledgeDetail,
    })
    assert.ok(ceruledgeInScarlet)
    assert.equal(ceruledgeInScarlet.status, 'version-exclusive-counterpart')
    assert.ok(ceruledgeInScarlet.exclusiveNote?.includes('咒术之铠'))

    // 《紫》下完全镜像翻转
    const miraidonInViolet = evaluateVersionAvailability(1008, 'default', 'violet', {
      regionalDexes,
      versionExclusives,
      detail: miraidonDetail,
    })
    assert.equal(miraidonInViolet?.status, 'version-exclusive-own')

    const koraidonInViolet = evaluateVersionAvailability(1007, 'default', 'violet', {
      regionalDexes,
      versionExclusives,
      detail: koraidonDetail,
    })
    assert.equal(koraidonInViolet?.status, 'version-exclusive-counterpart')

    const ceruledgeInViolet = evaluateVersionAvailability(937, 'default', 'violet', {
      regionalDexes,
      versionExclusives,
      detail: ceruledgeDetail,
    })
    assert.equal(ceruledgeInViolet?.status, 'version-exclusive-own')
  })

  it('精准区分同一物种的不同形态版本限定（帕底亚肯泰罗、超级喷火龙 X/Y）', () => {
    const blazeInScarlet = evaluateVersionAvailability(128, 'paldea-blaze-breed', 'scarlet', {
      regionalDexes,
      versionExclusives,
    })
    assert.equal(blazeInScarlet?.status, 'version-exclusive-own')
    assert.ok(blazeInScarlet?.dexMatches.some((m) => m.dexId === 'paldea' && m.dexNumber === 223))

    const aquaInScarlet = evaluateVersionAvailability(128, 'paldea-aqua-breed', 'scarlet', {
      regionalDexes,
      versionExclusives,
    })
    assert.equal(aquaInScarlet?.status, 'version-exclusive-counterpart')

    const megaXInX = evaluateVersionAvailability(6, 'mega-x', 'x', {
      regionalDexes,
      versionExclusives,
    })
    assert.equal(megaXInX?.status, 'version-exclusive-own')

    const megaYInX = evaluateVersionAvailability(6, 'mega-y', 'x', {
      regionalDexes,
      versionExclusives,
    })
    assert.equal(megaYInX?.status, 'version-exclusive-counterpart')
  })

  it('准确识别野生可捕、仅进化/孵蛋、DLC 地区图鉴收录与未收录（HOME）四类非限定状态', () => {
    const pikachuDetail = loadDetailFixture(25)
    const pikachuInScarlet = evaluateVersionAvailability(25, 'default', 'scarlet', {
      regionalDexes,
      versionExclusives,
      detail: pikachuDetail,
    })
    assert.equal(pikachuInScarlet?.status, 'wild')
    assert.ok((pikachuInScarlet?.locationSummaries.length ?? 0) > 0)

    const meowscaradaDetail = loadDetailFixture(908)
    const meowscaradaInScarlet = evaluateVersionAvailability(908, 'default', 'scarlet', {
      regionalDexes,
      versionExclusives,
      detail: meowscaradaDetail,
    })
    assert.equal(meowscaradaInScarlet?.status, 'evolve-or-breed')
    assert.match(meowscaradaInScarlet?.description ?? '', /蒂蕾喵|进化/)

    const gholdengoDetail = loadDetailFixture(1000)
    const gholdengoInScarlet = evaluateVersionAvailability(1000, 'default', 'scarlet', {
      regionalDexes,
      versionExclusives,
      detail: gholdengoDetail,
    })
    assert.equal(gholdengoInScarlet?.status, 'evolve-or-breed')

    // 妙蛙种子修复 td.hide 漏行后，在《朱/紫 零之秘宝》蓝莓学园海岸区可野生捕获且收录于蓝莓学园图鉴 #164
    const bulbasaurDetail = loadDetailFixture(1)
    const bulbasaurInScarlet = evaluateVersionAvailability(1, 'default', 'scarlet', {
      regionalDexes,
      versionExclusives,
      detail: bulbasaurDetail,
    })
    assert.equal(bulbasaurInScarlet?.status, 'wild')
    assert.ok(bulbasaurInScarlet?.dexMatches.some((m) => m.dexId === 'blueberry' && m.dexNumber === 164))

    // 阿利多斯（#0168）在《朱》中收录于北上乡图鉴 #2 且无直接野生/常规进化获取行，应判为 in-dex（绝不误判为 home-or-unavailable）
    const ariadosDetail = loadDetailFixture(168)
    const ariadosInScarlet = evaluateVersionAvailability(168, 'default', 'scarlet', {
      regionalDexes,
      versionExclusives,
      detail: ariadosDetail,
    })
    assert.equal(ariadosInScarlet?.status, 'in-dex')
    assert.ok(ariadosInScarlet?.dexMatches.some((m) => m.dexId === 'kitakami' && m.dexNumber === 2))

    // 比克提尼（#494）未收录于朱/紫任何地区图鉴
    const victiniInScarlet = evaluateVersionAvailability(494, 'default', 'scarlet', {
      regionalDexes,
      versionExclusives,
    })
    assert.equal(victiniInScarlet?.status, 'home-or-unavailable')

    // 未选版本或无效版本返回 null
    assert.equal(evaluateVersionAvailability(25, 'default', null, { regionalDexes }), null)
    assert.equal(evaluateVersionAvailability(25, 'default', 'invalid', { regionalDexes }), null)
  })

  it('多版本对照组（红宝石 / 蓝宝石 / 绿宝石）判定准确', () => {
    const kyogreInRuby = evaluateVersionAvailability(382, 'default', 'ruby', {
      regionalDexes,
      versionExclusives,
    })
    assert.equal(kyogreInRuby?.status, 'version-exclusive-counterpart')
    const counterpartIds = kyogreInRuby?.counterpartVersions?.map((v) => v.id) ?? []
    assert.ok(counterpartIds.includes('sapphire'))
    assert.ok(counterpartIds.includes('emerald'))

    const kyogreInEmerald = evaluateVersionAvailability(382, 'default', 'emerald', {
      regionalDexes,
      versionExclusives,
    })
    assert.equal(kyogreInEmerald?.status, 'version-exclusive-own')
  })
})

// ---------------------------------------------------------------------------
// 测试套件 3：buildMissingTradeListText 换宠清单生成
// ---------------------------------------------------------------------------

describe('buildMissingTradeListText 换宠清单纯文本生成', () => {
  it('准确区分已收服与缺漏对方限定，并列出我方已抓交换筹码及形态名', () => {
    const svPair = versionExclusives.pairs.find((p) => p.id === 'sv')
    assert.ok(svPair)

    // 模拟《朱》玩家：已抓到故勒顿(1007)、红莲铠骑(936)，且已换到紫限定的梦妖(200)与铁包袱(991)
    const caughtSet = new Set<number>([1007, 936, 200, 991])
    const text = buildMissingTradeListText(svPair, 'scarlet', caughtSet, indexMap)

    assert.match(text, /《宝可梦 朱 \/ 紫》（帕底亚本体）/)
    assert.match(text, /我的版本：《朱》/)
    assert.match(text, /目标交换：《紫》/)

    // 缺漏清单中必须包含密勒顿、苍炎刃鬼、肯泰罗水澜种，且不应包含已收服的梦妖与铁包袱
    assert.match(text, /#1008 密勒顿/)
    assert.match(text, /#0937 苍炎刃鬼/)
    assert.match(text, /#0128 肯泰罗/)
    assert.doesNotMatch(text, /#0200 梦妖/)
    assert.doesNotMatch(text, /#0991 铁包袱/)

    // 我方已抓筹码中应包含故勒顿与红莲铠骑
    assert.match(text, /立即可提供的《朱》限定筹码（共 2 只）/)
    assert.match(text, /#1007 故勒顿/)
    assert.match(text, /#0936 红莲铠骑/)
  })

  it('当对方版本限定全部收服时输出集齐祝福文案', () => {
    const tealPair = versionExclusives.pairs.find((p) => p.id === 'sv-teal')
    assert.ok(tealPair)

    const allVioletIds = (tealPair.exclusivesByVersion.violet ?? []).map((e) => e.pokemonId)
    const caughtSet = new Set<number>(allVioletIds)
    const text = buildMissingTradeListText(tealPair, 'scarlet', caughtSet, indexMap)

    assert.match(text, /已全部集齐（0 只缺漏）/)
  })
})

// ---------------------------------------------------------------------------
// 测试套件 4：storage.ts 异色与多形态收服扩展及 100% 向后兼容
// ---------------------------------------------------------------------------

describe('storage.ts 异色与形态收服扩展及向后兼容', () => {
  beforeEach(() => {
    env.reset()
  })

  it('100% 向后兼容仅有旧 5 个字段的 localStorage 存档', () => {
    const legacyPayload = {
      favorites: [25],
      seen: [1, 25],
      caught: [25],
      compareIds: [6, 25],
      compareForms: ['mega-x', null],
    }
    env.store.set('pokedex-trainer-progress-v1', JSON.stringify(legacyPayload))
    const snap = syncProgressFromStorage()

    assert.deepEqual(snap.favorites, [25])
    assert.deepEqual(snap.caught, [25])
    assert.deepEqual(snap.compareForms, ['mega-x', null])
    assert.deepEqual(snap.shinyCaught, [])
    assert.deepEqual(snap.formCaught, [])
  })

  it('支持 toggleShinyCaught 与 toggleFormCaught 规范化、去重、稳定排序与取消', () => {
    assert.equal(buildCollectionKey(25), '25')
    assert.equal(buildCollectionKey(25, 'default'), '25')
    assert.equal(buildCollectionKey(6, 'mega-x'), '6:mega-x')

    assert.equal(toggleShinyCaught('25'), true)
    assert.equal(toggleShinyCaught('6:mega-x'), true)
    assert.equal(toggleShinyCaught('6'), true)
    // 25:default 规范化为 "25"，再次 toggle 视为取消 "25"
    assert.equal(toggleShinyCaught('25:default'), false)
    assert.equal(toggleShinyCaught('invalid-key'), false)

    assert.deepEqual(getProgressSnapshot().shinyCaught, ['6', '6:mega-x'])

    assert.equal(toggleFormCaught('128:paldea-blaze-breed'), true)
    assert.equal(toggleFormCaught('6:mega-x'), true)
    assert.deepEqual(getProgressSnapshot().formCaught, ['6:mega-x', '128:paldea-blaze-breed'])

    assert.equal(toggleFormCaught('6:mega-x'), false)
    assert.deepEqual(getProgressSnapshot().formCaught, ['128:paldea-blaze-breed'])

    // 验证已持久化到 localStorage
    const persisted = JSON.parse(env.store.get('pokedex-trainer-progress-v1') ?? '{}')
    assert.deepEqual(persisted.shinyCaught, ['6', '6:mega-x'])
    assert.deepEqual(persisted.formCaught, ['128:paldea-blaze-breed'])
  })

  it('restoreProgress 不传 shinyCaught/formCaught 时完整保留既有数据，传入时清洗更新', () => {
    toggleCaught(1)
    toggleShinyCaught('25')
    toggleFormCaught('6:mega-x')

    // 模拟旧版 backupManager 仅传 5 个基础字段调用 restoreProgress
    restoreProgress({
      favorites: [150],
      seen: [1, 150],
      caught: [150],
      compareIds: [],
      compareForms: [null, null],
    })

    const afterLegacyRestore = getProgressSnapshot()
    assert.deepEqual(afterLegacyRestore.caught, [150])
    assert.deepEqual(afterLegacyRestore.shinyCaught, ['25'])
    assert.deepEqual(afterLegacyRestore.formCaught, ['6:mega-x'])

    // 显式传入 shinyCaught / formCaught 时执行清洗、去重与覆盖
    restoreProgress({
      favorites: [],
      seen: [6],
      caught: [6],
      compareIds: [],
      compareForms: [null, null],
      shinyCaught: ['006:mega-y', '25:default', 'bad!', '6:mega-y'],
      formCaught: ['37:alola'],
    })

    const afterExplicitRestore = getProgressSnapshot()
    assert.deepEqual(afterExplicitRestore.shinyCaught, ['6:mega-y', '25'])
    assert.deepEqual(afterExplicitRestore.formCaught, ['37:alola'])
  })

  it('setCaughtBatch 支持批量标记已收服并自动维持 seen 不变式', () => {
    setCaughtBatch([1, 4, 7], true)
    const afterMark = getProgressSnapshot()
    assert.deepEqual(afterMark.caught, [1, 4, 7])
    assert.deepEqual(afterMark.seen, [1, 4, 7])

    setCaughtBatch([4], false)
    const afterUnmark = getProgressSnapshot()
    assert.deepEqual(afterUnmark.caught, [1, 7])
    assert.deepEqual(afterUnmark.seen, [1, 4, 7])
  })
})
