import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  formatItemPageRangeLabel,
  groupItemsByCategory,
  resolveAdjacentPreviewId,
  resolveEffectivePreviewId,
  shouldShowCategoryDividers,
  toggleListColumnSort,
} from '../src/lib/itemListHelpers.ts'
import type { ItemsDataset } from '../src/lib/itemsLoader.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')
const itemsData = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, 'public', 'data', 'items.json'), 'utf8'),
) as ItemsDataset

describe('itemListHelpers 列表预览核心逻辑', () => {
  it('表头排序列点击切换状态机正确', () => {
    assert.equal(toggleListColumnSort('default', 'gen'), 'gen-desc')
    assert.equal(toggleListColumnSort('gen-desc', 'gen'), 'gen-asc')
    assert.equal(toggleListColumnSort('gen-asc', 'gen'), 'default')

    assert.equal(toggleListColumnSort('default', 'fling'), 'fling-desc')
    assert.equal(toggleListColumnSort('fling-desc', 'fling'), 'default')

    assert.equal(toggleListColumnSort('default', 'wild'), 'wild-desc')
    assert.equal(toggleListColumnSort('wild-desc', 'wild'), 'default')

    assert.equal(toggleListColumnSort('default', 'boss'), 'boss-desc')
    assert.equal(toggleListColumnSort('boss-desc', 'boss'), 'default')
    assert.equal(toggleListColumnSort('wild-desc', 'boss'), 'boss-desc')
  })

  it('分类分组头判定与全量道具数据切片准确无遗漏', () => {
    const all = itemsData.items
    assert.ok(all.length >= 770, `道具数量偏少: ${all.length} (期望 >= 770)`)
    assert.equal(all.length, itemsData.itemCount)

    assert.equal(shouldShowCategoryDividers(all, 'default', false), true)
    assert.equal(shouldShowCategoryDividers(all, 'boss-desc', false), false)
    assert.equal(shouldShowCategoryDividers(all, 'default', true), false)

    const onlyPokeballs = all.filter((i) => i.category === 'pokeball')
    assert.equal(shouldShowCategoryDividers(onlyPokeballs, 'default', false), false)

    const sections = groupItemsByCategory(all)
    assert.equal(sections.length, 9)
    const totalCount = sections.reduce((sum, sec) => sum + sec.items.length, 0)
    assert.equal(totalCount, itemsData.itemCount)
    assert.equal(sections[0].category, 'pokeball')
    assert.equal(sections[0].startIndex, 0)
    assert.equal(sections[1].startIndex, sections[0].items.length)
  })

  it('快速跳页滑块首尾道具预览标签正确且越界安全钳位', () => {
    const all = itemsData.items
    const labelPage1 = formatItemPageRangeLabel(all, 1, 60)
    assert.ok(labelPage1.includes('~'), `首页应含首尾分隔符，实得: ${labelPage1}`)
    assert.ok(labelPage1.startsWith(all[0].nameZh.slice(0, 3)))

    const lastPage = Math.ceil(all.length / 60)
    const labelLast = formatItemPageRangeLabel(all, lastPage + 10, 60)
    assert.ok(labelLast.length > 0)

    assert.equal(formatItemPageRangeLabel([all[0]], 1, 60), all[0].nameZh)
    assert.equal(formatItemPageRangeLabel([], 1, 60), '')
  })

  it('选中项回落与键盘上下边界推进安全准确', () => {
    const sample = itemsData.items.slice(0, 5)
    assert.equal(resolveEffectivePreviewId([], 'master-ball'), null)
    assert.equal(resolveEffectivePreviewId(sample, null), sample[0].id)
    assert.equal(resolveEffectivePreviewId(sample, 'not-in-list'), sample[0].id)
    assert.equal(resolveEffectivePreviewId(sample, sample[2].id), sample[2].id)

    assert.equal(resolveAdjacentPreviewId(sample, sample[0].id, -1), sample[0].id)
    assert.equal(resolveAdjacentPreviewId(sample, sample[0].id, 1), sample[1].id)
    assert.equal(resolveAdjacentPreviewId(sample, sample[4].id, 1), sample[4].id)
    assert.equal(resolveAdjacentPreviewId(sample, sample[4].id, -1), sample[3].id)
    assert.equal(resolveAdjacentPreviewId(sample, 'missing', 1), sample[0].id)
  })
})
