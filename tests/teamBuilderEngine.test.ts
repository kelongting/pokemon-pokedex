import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { COMPETITIVE_ITEM_MAP } from '../src/data/competitiveItems.ts'
import {
  POPULAR_CORE_KEYS,
  POPULAR_CORE_KEYS_BY_GEN,
  TEAM_TEMPLATES,
} from '../src/data/teamTemplates.ts'
import {
  analyzeTeamDefense,
  analyzeTeamHealth,
  analyzeTeamOffense,
  buildRecommendedMovesForEntry,
  buildRosterKeyMap,
  evaluateTeamAgainstBoss,
  generateTeamForBoss,
  generateTeamFromCore,
  getEntryFirstGen,
  getLearnableMovesForEntry,
  pickBestAbility,
  proposeTeamFixes,
  resolveEffectiveMoveType,
  resolveEraTypes,
} from '../src/lib/teamBuilderEngine.ts'
import {
  decodeTeamImport,
  encodeTeamShareCode,
  formatTeamAsChineseText,
} from '../src/lib/teamStorage.ts'
import {
  isSpecialBattleForm,
  resolveFormIndex,
  getOrBuildLearnsetReverseIndex,
} from '../src/lib/battleEngine.ts'
import type {
  BattleRosterDataset,
  BossBattlesDataset,
  MoveDictLike,
  MoveLearnsetLike,
} from '../src/types/battle.ts'
import type { SavedTeam, TeamMemberSlot } from '../src/types/team.ts'

const DATA_DIR = path.resolve(process.cwd(), 'public/data')

const rosterData = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'battle-roster.json'), 'utf8'),
) as BattleRosterDataset
const roster = rosterData.entries
const rosterMap = buildRosterKeyMap(roster)

const abilitiesRaw = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'abilities.json'), 'utf8'),
) as Array<{ nameZh: string }>
const abilityNameSet = new Set(abilitiesRaw.map((a) => a.nameZh))

const movesList = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'moves.json'), 'utf8'),
) as MoveDictLike[]
const movesMap = new Map<string, MoveDictLike>(movesList.map((m) => [m.nameZh, m]))

const learnsetData = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'move-learnsets.json'), 'utf8'),
) as MoveLearnsetLike

const bossData = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'boss-battles.json'), 'utf8'),
) as BossBattlesDataset

describe('15 套冠军配队模板 100% 真实数据机检门禁', () => {
  it('共 15 套模板，10 只人气本命全部精确命中 battle-roster.json', () => {
    assert.equal(TEAM_TEMPLATES.length, 15)
    for (const key of POPULAR_CORE_KEYS) {
      assert.ok(rosterMap.has(key), `人气本命 key 缺失: ${key}`)
    }
  })

  it('全部 90 只成员形态、特性、360 个招式与道具全部合法合规', () => {
    const reverse = getOrBuildLearnsetReverseIndex(learnsetData)

    for (const tpl of TEAM_TEMPLATES) {
      assert.equal(tpl.members.length, 6, `${tpl.id} 成员数不为 6`)
      const seenSpecies = new Set<number>()
      const seenItems = new Set<string>()

      for (const m of tpl.members) {
        const entry = rosterMap.get(m.entryKey)
        assert.ok(entry, `[${tpl.id}] 未找到形态 key: ${m.entryKey}`)
        assert.ok(!seenSpecies.has(entry.id), `[${tpl.id}] 同队物种重复: ${entry.speciesName}`)
        seenSpecies.add(entry.id)
        assert.ok(entry.gens.includes(9), `[${tpl.id}] ${entry.speciesName} 未在 Gen 9 过签`)

        // A 类新手模板严禁神兽/幻兽
        if (tpl.category === 'beginner') {
          assert.ok(
            !entry.tags.includes('传说的宝可梦') && !entry.tags.includes('幻之宝可梦'),
            `[${tpl.id}] 新手模板混入神兽: ${entry.speciesName}`,
          )
        }

        // 特性合法性
        assert.ok(abilityNameSet.has(m.ability), `[${tpl.id}] 特性不存在于 abilities.json: ${m.ability}`)
        const hasAb =
          entry.abilities.normal.includes(m.ability) || entry.abilities.hidden.includes(m.ability)
        assert.ok(hasAb, `[${tpl.id}] ${entry.speciesName} 不拥有特性 ${m.ability}`)

        // 道具存在性与条款检查
        const itemInfo = COMPETITIVE_ITEM_MAP.get(m.item)
        assert.ok(itemInfo, `[${tpl.id}] 道具缺失于精编字典: ${m.item}`)
        if (!tpl.allowDuplicateItems) {
          assert.ok(!seenItems.has(m.item), `[${tpl.id}] 出现重复道具: ${m.item}（${entry.speciesName}）`)
          seenItems.add(m.item)
        }

        // 4 招存在且 Gen 9 真实可学
        assert.equal(m.moves.length, 4, `[${tpl.id}] ${entry.speciesName} 招式不为 4 个`)
        const formIdx = resolveFormIndex(entry, learnsetData.formKeys)
        const learnableIds = new Set<number>()
        for (const it of reverse.bySpeciesForm.get(`${entry.id}:${formIdx}`) ?? []) {
          if (it.gen === 9) learnableIds.add(it.moveId)
        }
        if (formIdx !== 0 && entry.formKind !== 'regional') {
          const nonDefSet = reverse.nonDefaultFormMovesByPid.get(entry.id)
          for (const it of reverse.bySpeciesForm.get(`${entry.id}:0`) ?? []) {
            if (it.gen === 9 && !nonDefSet?.has(it.moveId)) learnableIds.add(it.moveId)
          }
        }
        for (const mvName of m.moves) {
          const mv = movesMap.get(mvName)
          assert.ok(mv, `[${tpl.id}] 招式不存在于 moves.json: ${mvName}`)
          assert.ok(
            learnableIds.has(mv.id),
            `[${tpl.id}] ${entry.speciesName}(${entry.key}) Gen 9 无法习得 ${mvName}(id=${mv.id})`,
          )
        }

        // 严禁讲究锁招却配纯变化强化/回复且无戏法
        if (itemInfo.isChoiceLock) {
          const hasTrick = m.moves.includes('戏法') || m.moves.includes('掉包')
          const statusCount = m.moves.filter((mn) => movesMap.get(mn)?.category === '变化').length
          assert.ok(
            hasTrick || statusCount === 0,
            `[${tpl.id}] ${entry.speciesName} 携带锁招道具「${m.item}」却配了 ${statusCount} 个变化招且无戏法`,
          )
        }
      }
    }
  })
})

describe('配队核心计算引擎（评分校准、无截断打击面、动态属性、防坑防串招）', () => {
  it('A1 万金油队与 C2 2024 世锦赛密勒顿队均获 A/S 高分，6 只弱地脆皮队触发明显红灯告警', () => {
    const tplToSlots = (id: string): TeamMemberSlot[] => {
      const tpl = TEAM_TEMPLATES.find((t) => t.id === id)!
      return tpl.members.map((m, idx) => ({
        entryKey: m.entryKey,
        ability: m.ability,
        moves: [...m.moves],
        item: m.item,
        roleLabel: m.roleLabel,
        locked: idx === 0,
      }))
    }

    const a1Health = analyzeTeamHealth(tplToSlots('a1-fwg-dfs-balance'), roster, rosterMap, movesMap)
    assert.ok(a1Health.score >= 76, `A1 评分过低: ${a1Health.score}`)
    assert.equal(a1Health.defense.dangerTypes.length, 0)

    const c2Health = analyzeTeamHealth(tplToSlots('c2-wcs2024-miraidon'), roster, rosterMap, movesMap)
    assert.ok(c2Health.score >= 76, `2024 WCS 冠军密勒顿队不应被低估，实得: ${c2Health.score}`)

    // 刻意构造 6 只全物攻且共弱地面/岩石的坏队
    const badSlots: TeamMemberSlot[] = [
      '6:default',
      '59:default',
      '136:default',
      '257:default',
      '392:default',
      '911:default',
    ].map((entryKey) => ({
      entryKey,
      ability: pickBestAbility(rosterMap.get(entryKey)!),
      moves: [],
      item: null,
    }))
    const badHealth = analyzeTeamHealth(badSlots, roster, rosterMap, movesMap)
    assert.ok(badHealth.defense.dangerTypes.includes('地面'), '全火队必须触发地面共弱红灯')
    assert.ok(badHealth.score < a1Health.score - 15, `坏队(${badHealth.score})应明显低于 A1(${a1Health.score})`)
  })

  it('厄诡椪三面具「棘藤棒」动态属性修正生效，且全队打击面不截断在 4 属性', () => {
    assert.equal(resolveEffectiveMoveType('棘藤棒', '草', rosterMap.get('1017:wellspring-mask')), '水')
    assert.equal(resolveEffectiveMoveType('棘藤棒', '草', rosterMap.get('1017:hearthflame-mask')), '火')
    assert.equal(resolveEffectiveMoveType('棘藤棒', '草', rosterMap.get('1017:cornerstone-mask')), '岩石')
    assert.equal(resolveEffectiveMoveType('棘藤棒', '草', rosterMap.get('1017:default')), '草')

    const c1 = TEAM_TEMPLATES.find((t) => t.id === 'c1-sv-singles-five-kings')!
    const slots: TeamMemberSlot[] = c1.members.map((m) => ({
      entryKey: m.entryKey,
      ability: m.ability,
      moves: [...m.moves],
      item: m.item,
    }))
    const off = analyzeTeamOffense(slots, roster, rosterMap, movesMap, 'gen6+')
    assert.ok(off.attackTypes.length > 6, `全队打击属性不应被截断为 4 个，实际 ${off.attackTypes.length}`)
    assert.ok(off.attackTypes.includes('水'), '水井面具棘藤棒应计入水属性攻击面')
  })

  it('围绕本命一键成队：默认排除特殊 Mega/神兽、锁核保护且安全修复绝不改锁定槽位', () => {
    const charizard = rosterMap.get('6:default')!
    const res = generateTeamFromCore([], roster, {
      coreEntry: charizard,
      excludeLegendary: true,
      genFilter: 9,
      movesMap,
      learnsetData,
    })
    assert.equal(res.members.length, 6)
    assert.equal(res.members[0].entryKey, '6:default')
    assert.equal(res.members[0].locked, true)

    const seen = new Set<number>()
    for (const m of res.members) {
      const e = rosterMap.get(m.entryKey)!
      assert.ok(!isSpecialBattleForm(e), `默认推荐不应混入特殊形态: ${e.key}`)
      assert.ok(!seen.has(e.id), `成队出现重复物种: ${e.speciesName}`)
      seen.add(e.id)
      assert.ok(e.gens.includes(9), `过签 Gen 9 失败: ${e.speciesName}`)
    }

    // 9 个无特性 Z-A 新 Mega 安全判空验证
    const emptyAbMegas = roster.filter((r) => r.abilities.normal.length === 0 && r.abilities.hidden.length === 0)
    for (const m of emptyAbMegas.slice(0, 5)) {
      assert.equal(pickBestAbility(m), null)
    }

    // 安全修复测试：绝不替换 locked=true 的槽位
    const fixes = proposeTeamFixes(res.members, roster, { movesMap, learnsetData })
    for (const f of fixes) {
      assert.notEqual(f.slotIndex, 0, '一键修复绝不能替换已锁定的本命核心')
    }
  })

  it('Boss 迎战评估与针对 Boss 一键配队闭环正常，无串招与报错', () => {
    const cynthia = bossData.trainers.find((t) => t.nameZh.includes('竹兰')) ?? bossData.trainers[0]
    const battle = cynthia.battles[0]
    const gen = generateTeamForBoss(battle, cynthia.nameZh, roster, {
      excludeLegendary: true,
      movesMap,
      learnsetData,
    })
    assert.equal(gen.members.length, 6)

    const report = evaluateTeamAgainstBoss(gen.members, battle, rosterMap, movesMap)
    assert.equal(report.totalBossCount, battle.team.length)
    assert.ok(report.coveredCount >= 1)
    assert.ok(report.matches.length === battle.team.length)

    // 伽勒尔达摩狒狒招式反查防崩验证
    const galarDarm = rosterMap.get('555:galar-standard')
    if (galarDarm) {
      const mvs = getLearnableMovesForEntry(galarDarm, movesMap, learnsetData, 8)
      assert.ok(Array.isArray(mvs))
    }
    const charizardMoves = buildRecommendedMovesForEntry(rosterMap.get('6:default')!, movesMap, learnsetData, 9)
    assert.equal(charizardMoves.length, 4)
  })

  it('中文分享文本与 PKT1: 紧凑短码双向无损导入导出', () => {
    const a1 = TEAM_TEMPLATES[0]
    const team: SavedTeam = {
      id: 't1',
      name: a1.name,
      members: a1.members.map((m, idx) => ({
        entryKey: m.entryKey,
        ability: m.ability,
        moves: [...m.moves],
        item: m.item,
        roleLabel: m.roleLabel,
        locked: idx === 0,
      })),
      updatedAt: 1,
    }
    const text = formatTeamAsChineseText(team, rosterMap)
    assert.ok(text.includes(a1.name))
    assert.ok(text.includes('PKT1:'))

    const code = encodeTeamShareCode(team)
    const parsedFromCode = decodeTeamImport(code, rosterMap)
    assert.equal(parsedFromCode.ok, true)
    if (parsedFromCode.ok) {
      assert.equal(parsedFromCode.name, a1.name)
      assert.equal(parsedFromCode.members[0]?.entryKey, a1.members[0].entryKey)
      assert.deepEqual(parsedFromCode.members[0]?.moves, a1.members[0].moves)
    }

    const parsedFromText = decodeTeamImport(text, rosterMap)
    assert.equal(parsedFromText.ok, true)
  })

  it('防线矩阵对特性免疫（如飘浮/储水）与气球正确生效', () => {
    const def = analyzeTeamDefense(
      [
        { entryKey: '479:wash', ability: '飘浮', moves: [], item: null },
        { entryKey: '1017:wellspring-mask', ability: '储水', moves: [], item: '水井面具' },
      ],
      rosterMap,
      'gen6+',
    )
    const groundRow = def.summaries.find((s) => s.type === '地面')!
    assert.equal(groundRow.cells[0].multiplier, 0)
    const waterRow = def.summaries.find((s) => s.type === '水')!
    assert.equal(waterRow.cells[1].multiplier, 0)
  })
})

describe('全链路世代智能配队（方案 A）', () => {
  it('POPULAR_CORE_KEYS_BY_GEN 1–9 世代共 90 个代表 key 全部存在且本代过签', () => {
    for (let g = 1; g <= 9; g += 1) {
      const list = POPULAR_CORE_KEYS_BY_GEN[g]
      assert.equal(list.length, 10, `第 ${g} 世代热门代表应为 10 只`)
      for (const k of list) {
        const entry = rosterMap.get(k)
        assert.ok(entry, `第 ${g} 世代热门 key 缺失: ${k}`)
        assert.ok(entry.gens.includes(g), `第 ${g} 世代热门 ${entry.speciesName}(${k}) 未在该代过签`)
      }
    }
  })

  it('getEntryFirstGen 准确识别地区/超级形态实际登场世代，resolveEraTypes 兼容旧世代改属', () => {
    assert.equal(getEntryFirstGen(rosterMap.get('38:alola')!), 7)
    assert.equal(getEntryFirstGen(rosterMap.get('6:mega-x')!), 6)
    assert.equal(getEntryFirstGen(rosterMap.get('637:default')!), 5)

    assert.deepEqual(resolveEraTypes(['妖精'], 'gen2-5'), ['一般'])
    assert.deepEqual(resolveEraTypes(['妖精'], 'gen1'), ['一般'])
    assert.deepEqual(resolveEraTypes(['电', '钢'], 'gen1'), ['电'])
    assert.deepEqual(resolveEraTypes(['冰', '妖精'], 'gen6+'), ['冰', '妖精'])
  })

  it('围绕第 5 世代火神蛾自动成队：严格锁定 1–5 代，0 只未来世代混入，体检为 17 属性无妖精', () => {
    const volcarona = rosterMap.get('637:default')!
    const res = generateTeamFromCore([], roster, {
      coreEntry: volcarona,
      autoMatchCoreGen: true,
      excludeLegendary: true,
      movesMap,
      learnsetData,
    })
    assert.equal(res.resolvedGen, 5)
    assert.equal(res.members.length, 6)
    assert.ok(res.genNotice && res.genNotice.includes('第 5 世代'))

    for (const m of res.members) {
      const e = rosterMap.get(m.entryKey)!
      assert.ok(e.gens.includes(5), `第 5 代配队不应混入未来世代: ${e.speciesName}(${e.key})`)
      assert.ok(getEntryFirstGen(e) <= 5, `成员初登场世代超标: ${e.speciesName}`)
    }

    const health = analyzeTeamHealth(res.members, roster, rosterMap, movesMap, 5)
    assert.equal(health.defense.era, 'gen2-5')
    assert.equal(health.defense.summaries.length, 17)
    assert.ok(!health.defense.summaries.some((s) => s.type === '妖精'))

    // 一键修复短板同样严格锁在第 5 世代池内
    const fixes = proposeTeamFixes(res.members, roster, {
      genFilter: 5,
      excludeLegendary: true,
      movesMap,
      learnsetData,
    })
    for (const f of fixes) {
      assert.ok(f.newEntry.gens.includes(5), `第 5 代修复候选混入未来世代: ${f.newEntry.speciesName}`)
    }
  })

  it('仅限本代新宠（nativeGenOnly=true）时第 5 世代全员均为合众本土新宠', () => {
    const volcarona = rosterMap.get('637:default')!
    const res = generateTeamFromCore([], roster, {
      coreEntry: volcarona,
      genFilter: 5,
      nativeGenOnly: true,
      excludeLegendary: true,
      movesMap,
      learnsetData,
    })
    assert.equal(res.resolvedGen, 5)
    assert.equal(res.members.length, 6)
    for (const m of res.members) {
      const e = rosterMap.get(m.entryKey)!
      assert.equal(getEntryFirstGen(e), 5, `开启仅限本代新宠后混入非合众宠: ${e.speciesName}`)
    }
  })

  it('锁定第 5 世代但强选第 7 世代阿罗拉九尾时，自动切至第 7 世代并给出提示', () => {
    const alolanNinetales = rosterMap.get('38:alola')!
    const res = generateTeamFromCore([], roster, {
      coreEntry: alolanNinetales,
      genFilter: 5,
      excludeLegendary: true,
      movesMap,
      learnsetData,
    })
    assert.equal(res.resolvedGen, 7)
    assert.ok(res.genNotice && res.genNotice.includes('第 7 世代'))
    for (const m of res.members) {
      const e = rosterMap.get(m.entryKey)!
      assert.ok(e.gens.includes(7), `兼容切换后队友必须过签第 7 世代: ${e.speciesName}`)
    }
  })

  it('电龙核心在第 9 世代下开启 nativeGenOnly 时保留电龙且其余 5 位均为第 9 代新宠', () => {
    const ampharos = rosterMap.get('181:default')!
    const nativeRes = generateTeamFromCore([], roster, {
      coreEntry: ampharos,
      genFilter: 9,
      nativeGenOnly: true,
      excludeLegendary: true,
      movesMap,
      learnsetData,
    })
    assert.equal(nativeRes.resolvedGen, 9)
    assert.equal(nativeRes.members.length, 6)
    assert.equal(nativeRes.members[0]?.entryKey, '181:default')
    for (const m of nativeRes.members.slice(1)) {
      const e = rosterMap.get(m.entryKey)!
      assert.equal(
        getEntryFirstGen(e),
        9,
        `开启 nativeGenOnly 后第 9 代队友混入老宠: ${e.speciesName}`,
      )
      assert.ok(![376, 445, 658].includes(e.id), `不应包含回归老宠: ${e.speciesName}`)
    }

    // 对照关闭 nativeGenOnly 时按第 9 代全过签池配队，结果与推荐池一致
    const fullRes = generateTeamFromCore([], roster, {
      coreEntry: ampharos,
      genFilter: 9,
      nativeGenOnly: false,
      excludeLegendary: true,
      movesMap,
      learnsetData,
    })
    assert.equal(fullRes.resolvedGen, 9)
    assert.equal(fullRes.members.length, 6)
    assert.equal(fullRes.members[0]?.entryKey, '181:default')
    for (const m of fullRes.members) {
      const e = rosterMap.get(m.entryKey)!
      assert.ok(e.gens.includes(9), `全过签池成员必须过签第 9 世代: ${e.speciesName}`)
    }
    assert.ok(
      fullRes.members.slice(1).some((m) => getEntryFirstGen(rosterMap.get(m.entryKey)!) < 9),
      '关闭 nativeGenOnly 时应允许推荐第 9 代过签老宠',
    )
  })

  it('核心不在目标世代且 nativeGenOnly=true 时自动切至核心世代并凑齐 6 人', () => {
    const alolanNinetales = rosterMap.get('38:alola')!
    const res = generateTeamFromCore([], roster, {
      coreEntry: alolanNinetales,
      genFilter: 5,
      nativeGenOnly: true,
      excludeLegendary: true,
      movesMap,
      learnsetData,
    })
    assert.equal(res.resolvedGen, 7)
    assert.equal(res.members.length, 6)
    assert.equal(res.fallbackNote, null, '跨代兼容自动切代后不应误触发第 7 代本土新宠不足回退')
    assert.ok(res.genNotice && res.genNotice.includes('第 7 世代'))
    for (const m of res.members) {
      const e = rosterMap.get(m.entryKey)!
      assert.ok(e.gens.includes(7), `兼容切换后全员必须过签第 7 世代: ${e.speciesName}`)
    }
  })

  it('generateTeamForBoss 在 genFilter=9 且 nativeGenOnly=true 时全员均为第 9 代本土新宠', () => {
    const geeta = bossData.trainers.find((t) => t.id === 'geeta')!
    const battle = geeta.battles.find((b) => b.gen === 9) ?? geeta.battles[0]
    const res = generateTeamForBoss(battle, geeta.nameZh, roster, {
      genFilter: 9,
      nativeGenOnly: true,
      excludeLegendary: true,
      movesMap,
      learnsetData,
    })
    assert.equal(res.resolvedGen, 9)
    assert.equal(res.members.length, 6)
    for (const m of res.members) {
      const e = rosterMap.get(m.entryKey)!
      assert.equal(
        getEntryFirstGen(e),
        9,
        `Boss 攻坚队开启 nativeGenOnly 后混入非第 9 代宠: ${e.speciesName}`,
      )
    }
  })

  it('TeamBuilderPanel 源码防回归：重配不写死关闭 nativeGenOnly，双端菜单同步提示重配', () => {
    const panelPath = path.resolve(
      process.cwd(),
      'src/components/battle/team/TeamBuilderPanel.tsx',
    )
    const src = fs.readFileSync(panelPath, 'utf8')
    const startIdx = src.indexOf('const handleRebuildForGen =')
    const endIdx = src.indexOf('const handleFillRemaining =')
    assert.ok(startIdx >= 0 && endIdx > startIdx, '未找到 handleRebuildForGen 函数区间')
    const fnBody = src.slice(startIdx, endIdx)

    assert.ok(!fnBody.includes('nativeGenOnly: false'), 'handleRebuildForGen 不得硬编码 nativeGenOnly: false')
    assert.ok(!fnBody.includes('setNativeGenOnly(false)'), 'handleRebuildForGen 不得无条件 setNativeGenOnly(false)')
    assert.ok(fnBody.includes('nativeGenOnly: requestedNative'), 'handleRebuildForGen 须透传 requestedNative')

    const nativeLabelMatches = src.match(/本土新宠重配/g) ?? []
    assert.equal(nativeLabelMatches.length, 2, '桌面端与安卓端菜单须均包含「本土新宠重配」动态按钮文案')
    const offerRebuildMatches = src.match(/offerRebuild:\s*true/g) ?? []
    assert.equal(offerRebuildMatches.length, 2, '桌面端与安卓端菜单须均开启 offerRebuild 提示')
  })
})
