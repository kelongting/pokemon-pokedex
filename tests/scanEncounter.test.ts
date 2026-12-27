import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import {
  buildScanCatchFeedback,
  buildScanEncounter,
  resetScanEncounterHistory,
  SCAN_ENCOUNTER_CRY_VOLUME,
  SHINY_EASTER_EGG_CHANCE,
} from '../src/lib/scanEncounter.ts'
import type { PokemonFormEntry } from '../src/lib/pokemonSearch.ts'
import type { PokemonTypeZh } from '../src/types/pokemon.ts'

function makeEntry(overrides: Partial<PokemonFormEntry> & { tags?: string[]; category?: string } = {}): PokemonFormEntry {
  const { tags = [], category = '海兔宝可梦', ...rest } = overrides
  return {
    species: {
      id: rest.id ?? 422,
      dexNumber: rest.dexNumber ?? '#0422',
      paddedId: rest.paddedId ?? '0422',
      nameZh: rest.nameZh ?? '无壳海兔',
      nameJa: rest.nameJa ?? 'カラナクシ',
      nameEn: rest.nameEn ?? 'Shellos',
      slug: rest.slug ?? 'shellos',
      generation: rest.generation ?? 4,
      originRegion: rest.originRegion ?? '神奥',
      types: rest.types ?? ['水'],
      category,
      abilities: ['黏着'],
      tags,
      regionalForms: [],
      regionalDex: {},
      baseStats: { hp: 76, atk: 48, def: 48, spa: 57, spd: 62, spe: 34, total: 325 },
    },
    id: 422,
    dexNumber: '#0422',
    paddedId: '0422',
    nameZh: '无壳海兔',
    nameJa: 'カラナクシ',
    nameEn: 'Shellos',
    generation: 4,
    originRegion: '神奥',
    formKey: 'default',
    formName: '默认形态',
    displayName: '无壳海兔',
    isDefault: true,
    formKind: 'default',
    mediaId: 422,
    hasDistinctMedia: false,
    types: ['水'],
    baseStats: { hp: 76, atk: 48, def: 48, spa: 57, spd: 62, spe: 34, total: 325 },
    abilities: { normal: ['黏着'], hidden: ['沙之力'] },
    allAbilities: ['黏着', '沙之力'],
    slug: 'shellos',
    ...rest,
  }
}

describe('随机扫描动画遭遇文案与互动引擎', () => {
  it('音量常量严格低于默认自动播放（0.22）且彩蛋概率合理', () => {
    assert.ok(SCAN_ENCOUNTER_CRY_VOLUME > 0 && SCAN_ENCOUNTER_CRY_VOLUME < 0.22)
    assert.ok(SHINY_EASTER_EGG_CHANCE > 0 && SHINY_EASTER_EGG_CHANCE <= 0.08)
  })

  it('首次遇见普通宝可梦生成惊喜初见文案、启用一键扔球收服，且连续抽取不重复', () => {
    resetScanEncounterHistory()
    const entry = makeEntry()
    const titles = new Set<string>()
    for (let i = 0; i < 6; i += 1) {
      const res = buildScanEncounter(entry, {
        wasSeen: false,
        wasCaught: false,
        forceShinyEasterEgg: false,
        random: () => 0.01,
      })
      assert.equal(res.tier, 'first-seen')
      assert.equal(res.tone, 'success')
      assert.equal(res.canQuickCatch, true)
      assert.equal(res.catchActionLabel, '扔球收服')
      assert.ok(res.title.includes('无壳海兔'))
      assert.ok(res.description.includes('神奥') && res.description.includes('海兔宝可梦'))
      titles.add(res.title)
    }
    assert.equal(titles.size, 6, '连续 6 次初见遭遇应自动避开重复模板')
  })

  it('已遇未收与已收服状态区分文案与快捷收服开关', () => {
    resetScanEncounterHistory()
    const entry = makeEntry()
    const reEnc = buildScanEncounter(entry, {
      wasSeen: true,
      wasCaught: false,
      forceShinyEasterEgg: false,
      random: () => 0.2,
    })
    assert.equal(reEnc.tier, 're-encounter')
    assert.equal(reEnc.canQuickCatch, true)

    const caught = buildScanEncounter(entry, {
      wasSeen: true,
      wasCaught: true,
      forceShinyEasterEgg: false,
      random: () => 0.2,
    })
    assert.equal(caught.tier, 'already-caught')
    assert.equal(caught.tone, 'info')
    assert.equal(caught.canQuickCatch, false)
  })

  it('幻之、传说、究极异兽、悖谬与特殊形态均触发高能警告色调与专属文案', () => {
    resetScanEncounterHistory()
    const cases: Array<{
      entry: PokemonFormEntry
      expectedTier: string
    }> = [
      { entry: makeEntry({ displayName: '时拉比', tags: ['幻之宝可梦'] }), expectedTier: 'mythical' },
      { entry: makeEntry({ displayName: '烈空坐', tags: ['传说的宝可梦'] }), expectedTier: 'legendary' },
      { entry: makeEntry({ displayName: '虚吾伊德', tags: ['究极异兽'] }), expectedTier: 'ultra-beast' },
      { entry: makeEntry({ displayName: '振翼发', tags: ['悖谬宝可梦'] }), expectedTier: 'paradox' },
      { entry: makeEntry({ displayName: '阿罗拉六尾', formKind: 'regional', types: ['冰'] }), expectedTier: 'special-form' },
      { entry: makeEntry({ displayName: '超级喷火龙X', formKind: 'mega', types: ['火', '龙'] }), expectedTier: 'special-form' },
    ]
    for (const c of cases) {
      const res = buildScanEncounter(c.entry, {
        wasSeen: false,
        wasCaught: false,
        forceShinyEasterEgg: false,
        random: () => 0.3,
      })
      assert.equal(res.tier, c.expectedTier)
      assert.equal(res.tone, 'warning')
      assert.ok(res.title.includes(c.entry.displayName))
    }
  })

  it('小概率触发闪光奇遇彩蛋文案并引导查看异色', () => {
    resetScanEncounterHistory()
    const entry = makeEntry({ displayName: '皮卡丘', types: ['电'], category: '鼠宝可梦' })
    const res = buildScanEncounter(entry, {
      wasSeen: false,
      wasCaught: false,
      random: () => 0.01,
    })
    assert.equal(res.tier, 'shiny-easter')
    assert.equal(res.isShinyEasterEgg, true)
    assert.equal(res.tone, 'warning')
    assert.ok(res.title.includes('✨') && res.description.includes('异色'))
  })

  it('全部 18 种属性均有专属生态场景短句且收服反馈文案完整', () => {
    const allTypes: PokemonTypeZh[] = [
      '一般', '火', '水', '电', '草', '冰', '格斗', '毒', '地面',
      '飞行', '超能力', '虫', '岩石', '幽灵', '龙', '恶', '钢', '妖精',
    ]
    for (const type of allTypes) {
      const res = buildScanEncounter(makeEntry({ types: [type] }), {
        wasSeen: false,
        wasCaught: false,
        forceShinyEasterEgg: false,
        random: () => 0.5,
      })
      assert.ok(res.description.length >= 16, `${type} 属性场景文案过短`)
    }

    const normalCatch = buildScanCatchFeedback('无壳海兔', 'first-seen', () => 0.1)
    assert.ok(normalCatch.title.includes('无壳海兔'))
    const rareCatch = buildScanCatchFeedback('烈空坐', 'legendary', () => 0.1)
    assert.ok(rareCatch.title.includes('烈空坐'))
  })
})
