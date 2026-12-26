import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  COMMON_NATURE_PRESETS,
  DEFAULT_NATURE_NAME,
  NATURE_STAT_ORDER,
  NEUTRAL_DIAGONAL_BY_STAT,
  calcHpStat,
  calcOtherStat,
  clearNaturesCache,
  findNatureByStats,
  formatNatureEffectLabel,
  formatNatureShortTag,
  getCachedNaturesDataset,
  getConfusedBerryHint,
  getFallbackNaturesDataset,
  getMintByName,
  getMintForNature,
  getNatureByName,
  getNatureMultiplier,
  loadNaturesDataset,
  matchesMintQuery,
  matchesNatureQuery,
  type BattleStatKey,
  type NaturesDataset,
} from '../src/lib/natures.ts'

const NATURES_JSON_PATH = path.resolve(process.cwd(), 'public/data/natures.json')
const rawJsonText = fs.readFileSync(NATURES_JSON_PATH, 'utf8')
const dataset = JSON.parse(rawJsonText) as NaturesDataset

describe('public/data/natures.json 离线数据完整性与结构校验', () => {
  it('文件体积轻量（< 15 KB）且顶层元数据齐全', () => {
    const sizeBytes = Buffer.byteLength(rawJsonText, 'utf8')
    assert.ok(sizeBytes > 2000 && sizeBytes < 15 * 1024, `natures.json 体积异常: ${sizeBytes} bytes`)
    assert.equal(dataset.version, 1)
    assert.equal(dataset.source, '52poke-wiki')
    assert.deepEqual(dataset.statOrder, ['atk', 'def', 'spa', 'spd', 'spe'])
    assert.ok(dataset.mintNote.includes('不会改变') && dataset.mintNote.includes('性格'))
  })

  it('严格包含 25 种性格（5 中性 + 20 修正）且中英日名称唯一、无繁体残余', () => {
    assert.equal(dataset.natures.length, 25)
    assert.equal(new Set(dataset.natures.map((n) => n.id)).size, 25)
    assert.equal(new Set(dataset.natures.map((n) => n.nameZh)).size, 25)
    assert.equal(new Set(dataset.natures.map((n) => n.nameJa)).size, 25)
    assert.equal(new Set(dataset.natures.map((n) => n.nameEn)).size, 25)

    const neutrals = dataset.natures.filter((n) => n.isNeutral)
    const modified = dataset.natures.filter((n) => !n.isNeutral)
    assert.equal(neutrals.length, 5)
    assert.equal(modified.length, 20)

    const forbiddenTrad = /[頑內斂溫膽靜樂閒馬順謹執奮澀擊禦異亂無響]/
    for (const n of dataset.natures) {
      assert.ok(n.id && n.nameZh && n.nameJa && n.nameEn, `性格字段缺失: ${JSON.stringify(n)}`)
      assert.ok(!forbiddenTrad.test(n.nameZh), `性格名含繁体字符: ${n.nameZh}`)
      assert.ok(!forbiddenTrad.test(n.mintNameZh), `薄荷名含繁体字符: ${n.mintNameZh}`)
    }
  })

  it('5×5 性格矩阵严格双射：20 修正全覆盖 + 5 对角线中性性格精确归位', () => {
    const seenIds = new Set<string>()
    for (const up of NATURE_STAT_ORDER) {
      for (const down of NATURE_STAT_ORDER) {
        const entry = findNatureByStats(up, down, dataset)
        assert.ok(entry, `5×5 矩阵 (${up}, ${down}) 未找到性格`)
        assert.ok(!seenIds.has(entry.id), `5×5 矩阵出现重复性格: ${entry.nameZh}`)
        seenIds.add(entry.id)

        if (up === down) {
          assert.equal(entry.isNeutral, true)
          assert.equal(entry.increasedStat, null)
          assert.equal(entry.decreasedStat, null)
          assert.equal(entry.nameZh, NEUTRAL_DIAGONAL_BY_STAT[up])
        } else {
          assert.equal(entry.isNeutral, false)
          assert.equal(entry.increasedStat, up)
          assert.equal(entry.decreasedStat, down)
        }
      }
    }
    assert.equal(seenIds.size, 25)

    // 特殊参数边界检查
    assert.equal(findNatureByStats(null, null, dataset)?.nameZh, DEFAULT_NATURE_NAME)
    assert.equal(findNatureByStats('atk', null, dataset), null)
    assert.equal(findNatureByStats(null, 'spe', dataset), null)
  })

  it('严格包含 21 种薄荷并与 25 种性格双向引用一致（5 中性统一对应认真薄荷）', () => {
    assert.equal(dataset.mints.length, 21)
    assert.equal(new Set(dataset.mints.map((m) => m.nameZh)).size, 21)
    assert.equal(new Set(dataset.mints.map((m) => m.nameEn)).size, 21)

    for (const n of dataset.natures) {
      const mint = getMintForNature(n, dataset)
      assert.ok(mint, `性格 ${n.nameZh} 缺少对应薄荷 ${n.mintNameZh}`)
      assert.equal(mint.nameZh, n.mintNameZh)
      assert.equal(mint.increasedStat, n.increasedStat)
      assert.equal(mint.decreasedStat, n.decreasedStat)
      assert.ok(mint.correspondingNatures.includes(n.nameZh))
      assert.ok(mint.description.length > 0)
    }

    const seriousMint = getMintByName('认真薄荷', dataset)
    assert.ok(seriousMint)
    assert.equal(seriousMint.increasedStat, null)
    assert.equal(seriousMint.decreasedStat, null)
    assert.deepEqual(
      [...seriousMint.correspondingNatures].sort(),
      ['勤奋', '坦率', '害羞', '浮躁', '认真'].sort(),
    )

    for (const m of dataset.mints) {
      if (m.nameZh !== '认真薄荷') {
        assert.equal(m.correspondingNatures.length, 1, `修正薄荷 ${m.nameZh} 应仅对应 1 个性格`)
      }
    }
  })

  it('口味与半血混乱树果对应 100% 准确（勿花/芭亚/异奇/乐芭/芒芒）', () => {
    const statToFlavor = {
      atk: '辣',
      def: '酸',
      spa: '涩',
      spd: '苦',
      spe: '甜',
    } as const
    const flavorToBerry = {
      辣: '勿花果',
      酸: '芭亚果',
      涩: '异奇果',
      苦: '乐芭果',
      甜: '芒芒果',
    } as const

    for (const n of dataset.natures) {
      const hint = getConfusedBerryHint(n, dataset)
      if (n.isNeutral) {
        assert.equal(n.favoriteFlavor, null)
        assert.equal(n.dislikedFlavor, null)
        assert.equal(n.confusedBerry, null)
        assert.equal(hint.isNeutral, true)
        assert.equal(hint.confusedBerry, null)
        assert.ok(hint.shortAlert.includes('不会混乱'))
      } else {
        assert.ok(n.increasedStat && n.decreasedStat)
        assert.equal(n.favoriteFlavor, statToFlavor[n.increasedStat])
        assert.equal(n.dislikedFlavor, statToFlavor[n.decreasedStat])
        assert.equal(n.confusedBerry, flavorToBerry[n.dislikedFlavor!])
        assert.equal(hint.isNeutral, false)
        assert.equal(hint.confusedBerry, n.confusedBerry)
        assert.ok(hint.summary.includes(n.confusedBerry!))
      }
    }

    // 典型实战性格抽检
    assert.equal(getNatureByName('固执', dataset)?.confusedBerry, '异奇果')
    assert.equal(getNatureByName('爽朗', dataset)?.confusedBerry, '异奇果')
    assert.equal(getNatureByName('内敛', dataset)?.confusedBerry, '勿花果')
    assert.equal(getNatureByName('胆小', dataset)?.confusedBerry, '勿花果')
    assert.equal(getNatureByName('勇敢', dataset)?.confusedBerry, '芒芒果')
    assert.equal(getNatureByName('冷静', dataset)?.confusedBerry, '芒芒果')
    assert.equal(getNatureByName('天真', dataset)?.confusedBerry, '乐芭果')
    assert.equal(getNatureByName('急躁', dataset)?.confusedBerry, '芭亚果')
  })

  it('内置同步兜底数据集与 public/data/natures.json 100% 一致', () => {
    assert.deepStrictEqual(getFallbackNaturesDataset(), dataset)
  })
})

describe('性格倍率计算、官方能力公式与查询筛选工具', () => {
  const ALL_STATS: BattleStatKey[] = ['hp', 'atk', 'def', 'spa', 'spd', 'spe']

  it('getNatureMultiplier 对全部 25 性格与 6 项能力返回准确倍率（HP 永远 1.0）', () => {
    for (const n of dataset.natures) {
      assert.equal(getNatureMultiplier(n, 'hp', dataset), 1.0)
      let boostCount = 0
      let dropCount = 0
      for (const s of ALL_STATS) {
        const m = getNatureMultiplier(n, s, dataset)
        if (m === 1.1) boostCount++
        else if (m === 0.9) dropCount++
        else assert.equal(m, 1.0)
      }
      if (n.isNeutral) {
        assert.equal(boostCount, 0)
        assert.equal(dropCount, 0)
      } else {
        assert.equal(boostCount, 1)
        assert.equal(dropCount, 1)
        assert.equal(getNatureMultiplier(n.nameZh, n.increasedStat!, dataset), 1.1)
        assert.equal(getNatureMultiplier(n.nameZh, n.decreasedStat!, dataset), 0.9)
      }
    }
  })

  it('官方能力实数公式计算准确（Lv.50 烈咬陆鲨固执/爽朗 + 脱壳忍者 HP=1）', () => {
    // 烈咬陆鲨种族值：HP 108 / 攻 130 / 防 95 / 特攻 80 / 特防 85 / 速 102
    // Lv.50, IV 31, EV 252
    assert.equal(calcHpStat(108, 31, 0, 50), 183)
    assert.equal(calcHpStat(1, 31, 252, 50), 1) // 脱壳忍者固定 1

    // 固执（+攻 -特攻）
    const adamant = getNatureByName('固执', dataset)!
    assert.equal(
      calcOtherStat(130, 31, 252, 50, getNatureMultiplier(adamant, 'atk', dataset)),
      200,
    )
    assert.equal(
      calcOtherStat(80, 31, 0, 50, getNatureMultiplier(adamant, 'spa', dataset)),
      90,
    )
    assert.equal(
      calcOtherStat(102, 31, 252, 50, getNatureMultiplier(adamant, 'spe', dataset)),
      154,
    )

    // 爽朗（+速 -特攻）
    const jolly = getNatureByName('爽朗', dataset)!
    assert.equal(
      calcOtherStat(130, 31, 252, 50, getNatureMultiplier(jolly, 'atk', dataset)),
      182,
    )
    assert.equal(
      calcOtherStat(102, 31, 252, 50, getNatureMultiplier(jolly, 'spe', dataset)),
      169,
    )
  })

  it('支持中/繁/英/日名称查找、实时筛选与常用实战预设校验', () => {
    assert.equal(getNatureByName('內斂', dataset)?.nameZh, '内敛')
    assert.equal(getNatureByName('Modest', dataset)?.nameZh, '内敛')
    assert.equal(getNatureByName('ひかえめ', dataset)?.nameZh, '内敛')
    assert.equal(getNatureByName('ADAMANT', dataset)?.nameZh, '固执')

    // 常用实战预设全部有效
    assert.ok(COMMON_NATURE_PRESETS.length >= 9)
    for (const preset of COMMON_NATURE_PRESETS) {
      const found = getNatureByName(preset.nameZh, dataset)
      assert.ok(found, `常用性格预设不存在: ${preset.nameZh}`)
      assert.ok(formatNatureEffectLabel(found).length > 0)
      assert.ok(formatNatureShortTag(found).length > 0)
    }

    // 关键词实时筛选：按性格、英文、薄荷、口味、混乱果都能精确命中
    const adamant = getNatureByName('固执', dataset)!
    const modest = getNatureByName('内敛', dataset)!
    const serious = getNatureByName('认真', dataset)!
    assert.equal(matchesNatureQuery(adamant, 'Adamant', dataset), true)
    assert.equal(matchesNatureQuery(adamant, '固执薄荷', dataset), true)
    assert.equal(matchesNatureQuery(adamant, '异奇果', dataset), true)
    assert.equal(matchesNatureQuery(adamant, '辣味', dataset), true)
    assert.equal(matchesNatureQuery(adamant, '勿花果', dataset), false)
    assert.equal(matchesNatureQuery(modest, '勿花果', dataset), true)
    assert.equal(matchesNatureQuery(serious, '认真薄荷', dataset), true)
    assert.equal(matchesNatureQuery(serious, '中性', dataset), true)

    // 薄荷筛选
    const seriousMint = getMintByName('认真薄荷', dataset)!
    assert.equal(matchesMintQuery(seriousMint, '勤奋'), true)
    assert.equal(matchesMintQuery(seriousMint, 'Serious Mint'), true)
  })

  it('loadNaturesDataset 支持缓存复用、强制刷新与异常后重试恢复', async () => {
    const originalFetch = globalThis.fetch
    let callCount = 0
    clearNaturesCache()
    assert.equal(getCachedNaturesDataset(), null)

    try {
      // 模拟首次失败，不应锁死后续重试
      globalThis.fetch = (async () =>
        new Response('not found', {
          status: 404,
          headers: { 'content-type': 'text/plain' },
        })) as typeof fetch
      await assert.rejects(() => loadNaturesDataset(), /HTTP 404/)
      assert.equal(getCachedNaturesDataset(), null)

      // 模拟成功加载与缓存命中
      globalThis.fetch = (async () => {
        callCount++
        return new Response(rawJsonText, {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }) as typeof fetch

      const first = await loadNaturesDataset()
      const second = await loadNaturesDataset()
      assert.equal(callCount, 1)
      assert.strictEqual(first, second)
      assert.strictEqual(getCachedNaturesDataset(), first)
      assert.equal(first.natures.length, 25)
      assert.equal(first.mints.length, 21)

      // 强制刷新重新请求
      await loadNaturesDataset(true)
      assert.equal(callCount, 2)
    } finally {
      clearNaturesCache()
      globalThis.fetch = originalFetch
    }
  })
})
