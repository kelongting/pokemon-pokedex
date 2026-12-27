import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { GAME_VERSIONS, getGameVersionById } from '../src/data/gameVersions.ts'
import {
  MOVE_GAME_ORDER_BY_GEN,
  buildMoveRowsForScope,
  extractCleanExtra,
  extractCooldownSeconds,
  extractMoveGame,
  formatDisplayLevel,
  getAvailableGamesInGen,
  getFormFilterKeyword,
  getGenDisplayCount,
  getMoveGameMeta,
  getTmCatalogGroupForMove,
  isCooldownSortContext,
  mapGlobalVersionToMoveTarget,
  matchesActiveFormMove,
  parseCooldownNumber,
  resolveDefaultGameForGen,
  resolveInitialGenAndGame,
} from '../src/lib/moveTableModel.ts'
import type { MoveEntry, PokemonFormProfile, PokemonGenMoves } from '../src/types/pokemon.ts'

function makeMove(overrides: Partial<MoveEntry> & Pick<MoveEntry, 'name'>): MoveEntry {
  return {
    type: '一般',
    category: '物理',
    power: '40',
    accuracy: '100',
    pp: '35',
    ...overrides,
  }
}

function makeForm(overrides: Partial<PokemonFormProfile> & Pick<PokemonFormProfile, 'key' | 'name'>): PokemonFormProfile {
  return {
    kind: 'form',
    mediaId: 10001,
    hasDistinctMedia: true,
    types: ['一般'],
    category: '测试宝可梦',
    abilitiesDetail: [],
    height: '1.0 m',
    weight: '10.0 kg',
    bodyShape: '人形',
    color: '蓝色',
    catchRate: '45',
    genderRatio: '50% 雄 / 50% 雌',
    eggGroups: ['陆上'],
    hatchCycles: '20',
    expAt100: '1,000,000',
    evYield: '速度 +1',
    ...overrides,
  }
}

describe('moveTableModel 分版本招式纯逻辑引擎', () => {
  it('1. 巴大蝶式 Gen 8 双版本（剑/盾 19 条 + 珍钻复刻 19 条完全一致）合并准确', () => {
    const names = Array.from({ length: 19 }, (_, idx) => ({
      name: `招式${idx + 1}`,
      moveId: 100 + idx,
      level: idx === 0 ? '进化' : idx === 1 ? '—' : String(idx * 2),
      type: idx % 2 === 0 ? '虫' : '飞行',
      category: idx % 3 === 0 ? '特殊' : '变化',
      power: idx % 3 === 0 ? String(40 + idx * 5) : '—',
      accuracy: idx % 3 === 0 ? '100' : '—',
      pp: '20',
    }))

    const bucket: PokemonGenMoves = {
      gen: 8,
      genLabel: '第 8 世代',
      levelUp: [
        ...names.map((item) => makeMove({ ...item, game: '剑/盾' })),
        ...names.map((item) => makeMove({ ...item, game: '晶灿钻石/明亮珍珠' })),
      ],
      tm: [],
      egg: [],
      tutor: [],
    }

    const available = getAvailableGamesInGen(bucket, 8)
    assert.deepEqual(
      available.map((g) => [g.key, g.count]),
      [
        ['剑/盾', 19],
        ['晶灿钻石/明亮珍珠', 19],
      ],
    )

    const swsh = buildMoveRowsForScope(bucket, 8, '剑/盾', 'levelUp')
    assert.equal(swsh.rows.length, 19)
    assert.equal(swsh.mergedDuplicateCount, 0)
    assert.equal(swsh.totalInScope, 19)

    const bdsp = buildMoveRowsForScope(bucket, 8, '晶灿钻石/明亮珍珠', 'levelUp')
    assert.equal(bdsp.rows.length, 19)
    assert.equal(bdsp.mergedDuplicateCount, 0)
    assert.equal(bdsp.totalInScope, 19)

    const merged = buildMoveRowsForScope(bucket, 8, 'all', 'levelUp')
    assert.equal(merged.rows.length, 19)
    assert.equal(merged.mergedDuplicateCount, 19)
    assert.equal(merged.countsByMethod.levelUp, 19)
    assert.equal(merged.totalInScope, 19)
    assert.equal(getGenDisplayCount(bucket, 8), 19)

    for (const row of merged.rows) {
      assert.equal(row.mergedCount, 2)
      assert.deepEqual(row.games, ['剑/盾', '晶灿钻石/明亮珍珠'])
    }
  })

  it('2. 皮卡丘式 Gen 8 三版本：剑/盾与珍钻复刻合并，阿尔宙斯因双等级与威力差异保留独立行', () => {
    const bucket: PokemonGenMoves = {
      gen: 8,
      genLabel: '第 8 世代',
      levelUp: [
        makeMove({
          name: '电光一闪',
          moveId: 98,
          game: '剑/盾',
          level: '4',
          type: '一般',
          power: '40',
          pp: '30',
        }),
        makeMove({
          name: '电光一闪',
          moveId: 98,
          game: '晶灿钻石/明亮珍珠',
          level: '4',
          type: '一般',
          power: '40',
          pp: '30',
        }),
        makeMove({
          name: '电光一闪',
          moveId: 98,
          game: '传说阿尔宙斯',
          level: '1 / 9',
          type: '一般',
          power: '40',
          pp: '20',
        }),
        makeMove({
          name: '十万伏特',
          moveId: 85,
          game: '剑/盾',
          level: '36',
          type: '电',
          category: '特殊',
          power: '90',
          pp: '15',
        }),
        makeMove({
          name: '十万伏特',
          moveId: 85,
          game: '晶灿钻石/明亮珍珠',
          level: '36',
          type: '电',
          category: '特殊',
          power: '90',
          pp: '15',
        }),
        makeMove({
          name: '十万伏特',
          moveId: 85,
          game: '传说阿尔宙斯',
          level: '29 / 40',
          type: '电',
          category: '特殊',
          power: '80',
          pp: '10',
        }),
      ],
      tm: [],
      egg: [],
      tutor: [],
    }

    const result = buildMoveRowsForScope(bucket, 8, 'all', 'levelUp')
    assert.equal(result.rows.length, 4)
    assert.equal(result.mergedDuplicateCount, 2)

    const mergedQa = result.rows.find((r) => r.move.name === '电光一闪' && r.games.length === 2)
    const plaQa = result.rows.find((r) => r.move.name === '电光一闪' && r.games[0] === '传说阿尔宙斯')
    assert.ok(mergedQa)
    assert.ok(plaQa)
    assert.deepEqual(mergedQa.games, ['剑/盾', '晶灿钻石/明亮珍珠'])
    assert.equal(plaQa.move.level, '1 / 9')
    assert.deepEqual(formatDisplayLevel(plaQa.move.level, '传说阿尔宙斯'), {
      display: '1 / 9',
      kind: 'dual',
    })
    assert.deepEqual(formatDisplayLevel('— / 10', '传说阿尔宙斯'), {
      display: '初始 / 10',
      kind: 'dual',
    })

    const plaThunder = result.rows.find((r) => r.move.name === '十万伏特' && r.games[0] === '传说阿尔宙斯')
    assert.ok(plaThunder)
    assert.equal(plaThunder.move.power, '80')
    assert.equal(getTmCatalogGroupForMove(8, '传说阿尔宙斯'), null)
  })

  it('3. 妙蛙种子式 Gen 9（朱/紫 + 传说Z-A）：冷却秒数提取、不误合并且支持冷却排序', () => {
    const bucket: PokemonGenMoves = {
      gen: 9,
      genLabel: '第 9 世代',
      levelUp: [
        makeMove({
          name: '撞击',
          moveId: 33,
          game: '朱/紫',
          level: '—',
          type: '一般',
          power: '40',
          accuracy: '100',
          pp: '35',
        }),
        makeMove({
          name: '撞击',
          moveId: 33,
          game: '传说Z-A',
          level: '— / 10',
          type: '一般',
          power: '40',
          accuracy: '—',
          pp: '—',
          extra: '发动4s',
        }),
        makeMove({
          name: '藤鞭',
          moveId: 22,
          game: '朱/紫',
          level: '3',
          type: '草',
          power: '45',
          accuracy: '100',
          pp: '25',
        }),
        makeMove({
          name: '藤鞭',
          moveId: 22,
          game: '传说Z-A',
          level: '3 / 6',
          type: '草',
          power: '45',
          accuracy: '—',
          pp: '—',
          extra: '发动6s · 需近身',
        }),
        makeMove({
          name: '日光束',
          moveId: 76,
          game: '传说Z-A',
          level: '36 / 39',
          type: '草',
          category: '特殊',
          power: '120',
          accuracy: '—',
          pp: '—',
          extra: '发动12s',
        }),
      ],
      tm: [],
      egg: [],
      tutor: [],
    }

    assert.deepEqual(extractCooldownSeconds('发动6s'), {
      cooldown: '6s',
      remainingExtra: '',
    })
    assert.deepEqual(extractCooldownSeconds('发动7.5s · 需蓄力'), {
      cooldown: '7.5s',
      remainingExtra: '需蓄力',
    })
    assert.equal(parseCooldownNumber('6s'), 6)
    assert.equal(parseCooldownNumber('发动7.5s'), 7.5)
    assert.equal(parseCooldownNumber('无冷却'), null)

    const mergedAll = buildMoveRowsForScope(bucket, 9, 'all', 'levelUp')
    assert.equal(mergedAll.rows.length, 5)
    assert.equal(mergedAll.mergedDuplicateCount, 0)
    assert.equal(isCooldownSortContext('all', mergedAll.rows), false)

    const zaVw = mergedAll.rows.find((r) => r.move.name === '藤鞭' && r.games[0] === '传说Z-A')
    assert.ok(zaVw)
    assert.equal(zaVw.cooldown, '6s')
    assert.equal(zaVw.cleanExtra, '需近身')
    assert.deepEqual(formatDisplayLevel(zaVw.move.level, '传说Z-A'), {
      display: '3 / 6',
      kind: 'dual',
    })

    const zaAsc = buildMoveRowsForScope(bucket, 9, '传说Z-A', 'levelUp', {
      sortKey: 'accuracy',
      sortAsc: true,
    })
    assert.equal(isCooldownSortContext('传说Z-A', zaAsc.rows), true)
    assert.deepEqual(
      zaAsc.rows.map((r) => r.cooldown),
      ['4s', '6s', '12s'],
    )

    const zaDesc = buildMoveRowsForScope(bucket, 9, '传说Z-A', 'levelUp', {
      sortKey: 'accuracy',
      sortAsc: false,
    })
    assert.deepEqual(
      zaDesc.rows.map((r) => r.cooldown),
      ['12s', '6s', '4s'],
    )

    const zaSearchCooldown = buildMoveRowsForScope(bucket, 9, '传说Z-A', 'levelUp', {
      keyword: '12s',
    })
    assert.deepEqual(
      zaSearchCooldown.rows.map((r) => r.move.name),
      ['日光束'],
    )
    assert.equal(getTmCatalogGroupForMove(9, '传说Z-A'), '传说 Z-A')
  })

  it('4. 单版本宝可梦（仅 Z-A / 仅阿尔宙斯 / Gen 1–6 无 game 字段）识别准确', () => {
    const zaOnly: PokemonGenMoves = {
      gen: 9,
      genLabel: '第 9 世代',
      levelUp: [makeMove({ name: '新招式', game: '传说Z-A', level: '1 / 5', extra: '发动5s' })],
      tm: [],
      egg: [],
      tutor: [],
    }
    const zaGames = getAvailableGamesInGen(zaOnly, 9)
    assert.equal(zaGames.length, 1)
    assert.equal(zaGames[0].key, '传说Z-A')
    assert.equal(zaGames[0].meta.isLegendsZA, true)
    assert.deepEqual(resolveDefaultGameForGen(zaOnly, 9, getGameVersionById('scarlet')), {
      game: '传说Z-A',
      fallbackNotice: null,
    })

    const plaOnly: PokemonGenMoves = {
      gen: 8,
      genLabel: '第 8 世代',
      levelUp: [makeMove({ name: '岩石斧', game: '传说阿尔宙斯', level: '1 / 10' })],
      tm: [],
      egg: [],
      tutor: [],
    }
    const plaGames = getAvailableGamesInGen(plaOnly, 8)
    assert.equal(plaGames.length, 1)
    assert.equal(plaGames[0].key, '传说阿尔宙斯')
    assert.equal(plaGames[0].meta.isLegendsArceus, true)
    assert.deepEqual(resolveDefaultGameForGen(plaOnly, 8, getGameVersionById('sword')), {
      game: '传说阿尔宙斯',
      fallbackNotice: null,
    })

    const gen5: PokemonGenMoves = {
      gen: 5,
      genLabel: '第 5 世代',
      levelUp: [makeMove({ name: '撞击', level: '1' })],
      tm: [makeMove({ name: '剧毒', extra: '招式学习器06' })],
      egg: [],
      tutor: [],
    }
    assert.deepEqual(getAvailableGamesInGen(gen5, 5), [])
    assert.equal(getTmCatalogGroupForMove(5, '黑/白'), null)
    assert.deepEqual(resolveDefaultGameForGen(gen5, 5, getGameVersionById('black')), {
      game: 'all',
      fallbackNotice: null,
    })
    assert.equal(getGenDisplayCount(gen5, 5), 2)
  })

  it('5. 升级排序遵循「进化 → 初始 → 等级升序 → 进化前」并清洗旧版 4 / —', () => {
    const bucket: PokemonGenMoves = {
      gen: 8,
      genLabel: '第 8 世代',
      levelUp: [
        makeMove({ name: '高等级技', game: '剑/盾', level: '44 / —' }),
        makeMove({ name: '十二级技', game: '剑/盾', level: '12' }),
        makeMove({ name: '四级技', game: '剑/盾', level: '4 / —' }),
        makeMove({ name: '一级技', game: '剑/盾', level: '1' }),
        makeMove({ name: '初始技', game: '剑/盾', level: '—' }),
        makeMove({ name: '进化技', game: '剑/盾', level: '进化 / —' }),
      ],
      preEvo: [
        makeMove({ name: '进化前技', game: '剑/盾', level: '15', extra: '进化前: 绿毛虫' }),
      ],
      tm: [],
      egg: [],
      tutor: [],
    }

    assert.deepEqual(formatDisplayLevel('4 / —', '剑/盾'), { display: 'Lv.4', kind: 'level' })
    assert.deepEqual(formatDisplayLevel('— / 13', '剑/盾'), { display: 'Lv.13', kind: 'level' })
    assert.deepEqual(formatDisplayLevel('无 / 13', undefined), { display: '无 / 13', kind: 'other' })
    assert.deepEqual(formatDisplayLevel('10 Y', undefined), { display: '10 Y', kind: 'other' })
    assert.deepEqual(formatDisplayLevel('进化', '剑/盾'), { display: '进化', kind: 'evo' })
    assert.deepEqual(formatDisplayLevel('—', '剑/盾'), { display: '初始', kind: 'initial' })

    const asc = buildMoveRowsForScope(bucket, 8, '剑/盾', 'levelUp', {
      sortKey: 'level',
      sortAsc: true,
    })
    assert.deepEqual(
      asc.rows.map((r) => r.move.name),
      ['进化技', '初始技', '一级技', '四级技', '十二级技', '高等级技', '进化前技'],
    )

    const desc = buildMoveRowsForScope(bucket, 8, '剑/盾', 'levelUp', {
      sortKey: 'level',
      sortAsc: false,
    })
    assert.deepEqual(
      desc.rows.map((r) => r.move.name),
      ['高等级技', '十二级技', '四级技', '一级技', '初始技', '进化技', '进化前技'],
    )
  })

  it('6. TM 排序（TM → TR → HM 编号序）、跨版本合并与 tmGameGroup 精准映射', () => {
    const bucket: PokemonGenMoves = {
      gen: 8,
      genLabel: '第 8 世代',
      levelUp: [makeMove({ name: '撞击', game: '剑/盾', level: '—' })],
      tm: [
        makeMove({
          name: '冲浪',
          moveId: 57,
          game: '剑/盾',
          type: '水',
          category: '特殊',
          power: '90',
          pp: '15',
          extra: '招式记录04',
        }),
        makeMove({
          name: '破坏光线',
          moveId: 63,
          game: '晶灿钻石/明亮珍珠',
          type: '一般',
          category: '特殊',
          power: '150',
          accuracy: '90',
          pp: '5',
          extra: '招式学习器68',
        }),
        makeMove({
          name: '破坏光线',
          moveId: 63,
          game: '剑/盾',
          type: '一般',
          category: '特殊',
          power: '150',
          accuracy: '90',
          pp: '5',
          extra: '招式学习器08',
        }),
        makeMove({
          name: '居合斩',
          moveId: 15,
          game: '剑/盾',
          type: '一般',
          power: '50',
          accuracy: '95',
          pp: '30',
          extra: '秘传学习器01',
        }),
        makeMove({
          name: '守住',
          moveId: 182,
          game: '剑/盾',
          type: '一般',
          category: '变化',
          power: '—',
          accuracy: '—',
          pp: '10',
          extra: '招式学习器25 · 仅限剑',
        }),
      ],
      egg: [],
      tutor: [],
    }

    const merged = buildMoveRowsForScope(bucket, 8, 'all', 'tm', {
      sortKey: 'level',
      sortAsc: true,
    })
    assert.equal(merged.rows.length, 4)
    assert.equal(merged.mergedDuplicateCount, 1)
    assert.deepEqual(
      merged.rows.map((r) => r.move.name),
      ['破坏光线', '守住', '冲浪', '居合斩'],
    )

    const hyperBeam = merged.rows[0]
    assert.equal(hyperBeam.mergedCount, 2)
    assert.equal(hyperBeam.cleanExtra, '')
    assert.deepEqual(hyperBeam.games, ['剑/盾', '晶灿钻石/明亮珍珠'])
    assert.deepEqual(hyperBeam.tmRefs, [
      { game: '剑/盾', label: '招式学习器08', code: 'TM08', tmGameGroup: '剑/盾' },
      {
        game: '晶灿钻石/明亮珍珠',
        label: '招式学习器68',
        code: 'TM68',
        tmGameGroup: '晶灿钻石/明亮珍珠',
      },
    ])

    const protect = merged.rows[1]
    assert.equal(protect.cleanExtra, '仅限剑')

    const byCode = buildMoveRowsForScope(bucket, 8, 'all', 'tm', { keyword: 'TM68' })
    assert.deepEqual(
      byCode.rows.map((r) => r.move.name),
      ['破坏光线'],
    )

    const byLabel = buildMoveRowsForScope(bucket, 8, 'all', 'tm', { keyword: '秘传学习器01' })
    assert.deepEqual(
      byLabel.rows.map((r) => r.move.name),
      ['居合斩'],
    )

    const allTab = buildMoveRowsForScope(bucket, 8, 'all', 'all', { sortKey: 'level', sortAsc: true })
    assert.equal(allTab.rows[0].source, 'levelUp')
    assert.equal(allTab.rows[1].source, 'tm')
    assert.equal(allTab.rows[1].move.name, '破坏光线')
    assert.equal(allTab.mergedDuplicateCount, 1)

    assert.equal(getTmCatalogGroupForMove(7, '日月/究极日月'), '太阳/月亮/究极日月')
    assert.equal(getTmCatalogGroupForMove(7, "Let's Go"), "Let's Go! 皮卡丘/伊布")
    assert.equal(getTmCatalogGroupForMove(9, '朱/紫'), '朱/紫')
  })

  it('7. 全局游玩版本联动：完整覆盖 39 款正作映射与同代/跨代温和回退提示', () => {
    assert.equal(GAME_VERSIONS.length, 39)
    for (const ver of GAME_VERSIONS) {
      const target = mapGlobalVersionToMoveTarget(ver)
      assert.ok(target, `版本 ${ver.id} 应有映射`)
      assert.equal(target.gen, ver.gen)
      if (ver.gen <= 6) {
        assert.equal(target.game, null)
      } else {
        assert.ok(target.game && MOVE_GAME_ORDER_BY_GEN[ver.gen].includes(target.game))
      }
    }
    assert.equal(mapGlobalVersionToMoveTarget(null), null)

    const movesByGen: Record<string, PokemonGenMoves> = {
      '7': {
        gen: 7,
        genLabel: '第 7 世代',
        levelUp: [
          makeMove({ name: '撞击', game: '日月/究极日月', level: '1' }),
          makeMove({ name: '撞击', game: "Let's Go", level: '1' }),
        ],
        tm: [],
        egg: [],
        tutor: [],
      },
      '8': {
        gen: 8,
        genLabel: '第 8 世代',
        levelUp: [
          makeMove({ name: '撞击', game: '剑/盾', level: '—' }),
          makeMove({ name: '撞击', game: '晶灿钻石/明亮珍珠', level: '—' }),
        ],
        tm: [],
        egg: [],
        tutor: [],
      },
    }

    // 未设全局版本：定位最新有数据世代（Gen 8）及首个主线游戏（剑/盾）
    assert.deepEqual(resolveInitialGenAndGame(movesByGen, 1, null), {
      gen: 8,
      game: '剑/盾',
      fallbackNotice: null,
    })

    // 命中同世代同游戏
    assert.deepEqual(resolveInitialGenAndGame(movesByGen, 1, getGameVersionById('shining-pearl')), {
      gen: 8,
      game: '晶灿钻石/明亮珍珠',
      fallbackNotice: null,
    })

    // 命中同世代但该游戏未收录（阿尔宙斯不在 Gen 8 的剑/盾+珍钻复刻内）
    const sameGenFallback = resolveInitialGenAndGame(
      movesByGen,
      1,
      getGameVersionById('legends-arceus'),
    )
    assert.equal(sameGenFallback.gen, 8)
    assert.equal(sameGenFallback.game, '剑/盾')
    assert.ok(sameGenFallback.fallbackNotice?.includes('宝可梦传说 阿尔宙斯'))
    assert.ok(sameGenFallback.fallbackNotice?.includes('剑/盾'))

    // 整代未收录（朱未收录于 Gen 9，跨代回退至 Gen 8 剑/盾）
    const crossGenFallback = resolveInitialGenAndGame(movesByGen, 1, getGameVersionById('scarlet'))
    assert.equal(crossGenFallback.gen, 8)
    assert.equal(crossGenFallback.game, '剑/盾')
    assert.equal(
      crossGenFallback.fallbackNotice,
      '当前游玩版本《宝可梦 朱》未收录此宝可梦，已自动定位至最近登场的第 8 世代（剑/盾）',
    )
  })

  it('8. 向后兼容旧版 extra 前缀（如 "剑/盾 · 招式学习器08"）与未知游戏安全兜底', () => {
    const legacyTm = makeMove({
      name: '破坏光线',
      moveId: 63,
      extra: '剑/盾 · 招式学习器08',
      type: '一般',
      category: '特殊',
      power: '150',
      accuracy: '90',
      pp: '5',
    })
    assert.equal(extractMoveGame(legacyTm, 8), '剑/盾')
    assert.equal(extractCleanExtra(legacyTm, 8), '招式学习器08')

    // Gen 1–6 不剥离 extra
    const legacyGen6 = makeMove({ name: '制裁光砾', extra: '荒漠市的阿尔宙斯 · 活动' })
    assert.equal(extractMoveGame(legacyGen6, 6), '')
    assert.equal(extractCleanExtra(legacyGen6, 6), '荒漠市的阿尔宙斯 · 活动')

    // 未知游戏 key 兜底
    const unknownMeta = getMoveGameMeta('测试版本')
    assert.equal(unknownMeta.label, '测试版本')
    assert.equal(unknownMeta.shortLabel, '测试版本')
    assert.ok(unknownMeta.badgeClass.length > 0)

    const bucket: PokemonGenMoves = {
      gen: 8,
      genLabel: '第 8 世代',
      levelUp: [makeMove({ name: '撞击', level: '4 / —', extra: '剑/盾' })],
      tm: [legacyTm],
      egg: [],
      tutor: [],
    }
    const rows = buildMoveRowsForScope(bucket, 8, '剑/盾', 'tm')
    assert.equal(rows.rows.length, 1)
    assert.deepEqual(rows.rows[0].tmRefs, [
      { game: '剑/盾', label: '招式学习器08', code: 'TM08', tmGameGroup: '剑/盾' },
    ])
  })

  it('9. 多形态 matchesActiveFormMove 精确 formKey 优先与关键词兜底', () => {
    const hisuiForm = makeForm({ key: 'hisui', name: '洗翠的样子' })
    const galarForm = makeForm({ key: 'galar', name: '伽勒尔的样子' })
    const kw = getFormFilterKeyword(hisuiForm)
    assert.equal(kw, '洗翠')

    // 精确 formKey 命中与排斥
    assert.equal(
      matchesActiveFormMove(
        makeMove({ name: '群魔乱舞', formKey: 'hisui', extra: '剑/盾' }),
        8,
        hisuiForm,
        kw,
      ),
      true,
    )
    assert.equal(
      matchesActiveFormMove(
        makeMove({ name: '冰冻光束', formKey: 'galar', extra: '洗翠备注误导' }),
        8,
        hisuiForm,
        kw,
      ),
      false,
    )

    // 无 formKey 时按关键词兜底
    assert.equal(
      matchesActiveFormMove(
        makeMove({ name: '冰锥', extra: '传说阿尔宙斯 · 洗翠的样子' }),
        8,
        hisuiForm,
        kw,
      ),
      true,
    )
    assert.equal(
      matchesActiveFormMove(
        makeMove({ name: '撞击', extra: '普通招式' }),
        8,
        galarForm,
        getFormFilterKeyword(galarForm),
      ),
      false,
    )

    // 默认形态始终 false
    assert.equal(
      matchesActiveFormMove(
        makeMove({ name: '群魔乱舞', formKey: 'hisui' }),
        8,
        makeForm({ key: 'default', name: '普通形态', kind: 'default' }),
        '',
      ),
      false,
    )

    // buildMoveRowsForScope 的 formOnly 精确筛选
    const bucket: PokemonGenMoves = {
      gen: 8,
      genLabel: '第 8 世代',
      levelUp: [
        makeMove({ name: '撞击', game: '剑/盾', level: '1' }),
        makeMove({ name: '洗翠专属', game: '传说阿尔宙斯', level: '1 / 9', formKey: 'hisui' }),
        makeMove({ name: '伽勒尔专属', game: '剑/盾', level: '12', formKey: 'galar' }),
      ],
      tm: [],
      egg: [],
      tutor: [],
    }
    const filtered = buildMoveRowsForScope(bucket, 8, 'all', 'levelUp', {
      activeFormKey: 'hisui',
      formOnly: true,
    })
    assert.deepEqual(
      filtered.rows.map((r) => r.move.name),
      ['洗翠专属'],
    )
  })
})
