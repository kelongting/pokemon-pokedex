import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import {
  DEFAULT_DARK_SKIN,
  DEFAULT_LIGHT_SKIN,
  getDefaultSkinForPolarity,
  getSkinDefinition,
  getSkinsByPolarity,
  isValidSkinId,
  SKIN_DEFINITIONS,
} from '../src/lib/skins.ts'
import {
  applySkin,
  DETAIL_AMBIENT_STORAGE_KEY,
  getDetailAmbientSnapshot,
  getPreferredSkinForPolarity,
  getSkinSnapshot,
  getThemeSnapshot,
  LAST_DARK_SKIN_KEY,
  LAST_LIGHT_SKIN_KEY,
  setDetailAmbientMode,
  SKIN_STORAGE_KEY,
  syncAppearanceFromStorage,
  THEME_STORAGE_KEY,
  toggleSkinPolarity,
} from '../src/lib/theme.ts'
import {
  applyFullBackup,
  BACKUP_FORMAT,
  BACKUP_STORAGE_KEYS,
  BACKUP_VERSION,
  createFullBackupSnapshot,
  parseAndValidateBackup,
} from '../src/lib/backupManager.ts'

const HEX_6_RE = /^#[0-9a-fA-F]{6}$/

/** sRGB 相对亮度计算（WCAG 2.1） */
function relativeLuminance(hex: string): number {
  const clean = hex.slice(1)
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
}

function createDomAndStorageMock() {
  const store = new Map<string, string>()
  const classSet = new Set<string>()
  const dataset: Record<string, string | undefined> = {}
  const styles = new Map<string, string>()
  const syncedElectronPayloads: Array<{ windowBgHex: string; polarity: string }> = []
  let failWriteKey: string | null = null

  const localStorageMock = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, val: string) => {
      if (failWriteKey && key === failWriteKey) {
        throw new Error(`mock quota error for ${key}`)
      }
      store.set(key, val)
    },
    removeItem: (key: string) => {
      store.delete(key)
    },
    clear: () => {
      store.clear()
    },
  }

  const classListMock = {
    add: (...names: string[]) => {
      for (const n of names) classSet.add(n)
    },
    remove: (...names: string[]) => {
      for (const n of names) classSet.delete(n)
    },
    toggle: (name: string, force?: boolean) => {
      if (force === true) {
        classSet.add(name)
        return true
      }
      if (force === false) {
        classSet.delete(name)
        return false
      }
      if (classSet.has(name)) {
        classSet.delete(name)
        return false
      }
      classSet.add(name)
      return true
    },
    contains: (name: string) => classSet.has(name),
    forEach: (cb: (cls: string) => void) => {
      for (const cls of [...classSet]) cb(cls)
    },
  }

  const prevWindow = (globalThis as Record<string, unknown>).window
  const prevDocument = (globalThis as Record<string, unknown>).document

  const mockWindow = {
    localStorage: localStorageMock,
    matchMedia: () => ({ matches: false }),
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
    electronAPI: {
      syncAppearance: (payload: { windowBgHex: string; polarity: string }) => {
        syncedElectronPayloads.push(payload)
      },
    },
  }
  const mockDocument = {
    documentElement: {
      dataset,
      classList: classListMock,
      style: {
        setProperty: (k: string, v: string) => styles.set(k, v),
        removeProperty: (k: string) => styles.delete(k),
        getPropertyValue: (k: string) => styles.get(k) ?? '',
      },
    },
  }

  ;(globalThis as Record<string, unknown>).window = mockWindow
  ;(globalThis as Record<string, unknown>).document = mockDocument

  return {
    store,
    classSet,
    dataset,
    styles,
    syncedElectronPayloads,
    setFailWriteKey: (key: string | null) => {
      failWriteKey = key
    },
    restore: () => {
      if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window
      else (globalThis as Record<string, unknown>).window = prevWindow
      if (prevDocument === undefined) delete (globalThis as Record<string, unknown>).document
      else (globalThis as Record<string, unknown>).document = prevDocument
    },
  }
}

describe('多皮肤注册表与光学亮度红线（skins.ts）', () => {
  it('包含 6 款唯一皮肤（3 浅 + 3 深），且所有 Hex 字段严格为 6 位 #rrggbb', () => {
    assert.equal(SKIN_DEFINITIONS.length, 6)
    const ids = new Set(SKIN_DEFINITIONS.map((s) => s.id))
    assert.equal(ids.size, 6)
    assert.equal(getSkinsByPolarity('light').length, 3)
    assert.equal(getSkinsByPolarity('dark').length, 3)
    assert.equal(getDefaultSkinForPolarity('light'), DEFAULT_LIGHT_SKIN)
    assert.equal(getDefaultSkinForPolarity('dark'), DEFAULT_DARK_SKIN)
    assert.equal(isValidSkinId('terastal-prism'), true)
    assert.equal(isValidSkinId('unknown-skin'), false)

    for (const skin of SKIN_DEFINITIONS) {
      for (const field of [
        skin.glassSurfaceHex,
        skin.scrubberSurfaceHex,
        skin.windowBgHex,
        skin.pageBackdropHex,
        skin.chassisDeepHex,
        skin.dialogTintHex,
        skin.searchTintHex,
        skin.accentHex,
      ]) {
        assert.match(field, HEX_6_RE, `${skin.id} 包含非法 Hex: ${field}`)
      }
      assert.equal(skin.sweepColors.length, 4)
      for (const c of skin.sweepColors) {
        assert.match(c, HEX_6_RE, `${skin.id} sweepColors 非法 Hex: ${c}`)
      }
    }
  })

  it('严格满足明暗极性亮度红线：浅色 L >= 0.86，深色 L <= 0.14', () => {
    for (const skin of SKIN_DEFINITIONS) {
      const lum = relativeLuminance(skin.glassSurfaceHex)
      if (skin.polarity === 'light') {
        assert.ok(lum >= 0.86, `浅色皮肤 ${skin.id} 亮度过低: ${lum.toFixed(3)}`)
      } else {
        assert.ok(lum <= 0.14, `深色皮肤 ${skin.id} 亮度过高: ${lum.toFixed(3)}`)
      }
    }
  })
})

describe('双轴状态同步、极性记忆快切与备份向后兼容', () => {
  it('applySkin 同步写入 DOM 属性、唯一 skin-* 类名、6 位 --glass-surface 与 Electron 外观通知', () => {
    const mock = createDomAndStorageMock()
    try {
      syncAppearanceFromStorage()
      applySkin('hisui-washi')
      assert.equal(mock.dataset.theme, 'light')
      assert.equal(mock.dataset.skin, 'hisui-washi')
      assert.equal(mock.classSet.has('dark'), false)
      assert.equal(mock.classSet.has('skin-hisui-washi'), true)
      assert.equal(mock.styles.get('--glass-surface'), '#f8f5ee')
      assert.equal(mock.store.get(THEME_STORAGE_KEY), 'light')
      assert.equal(mock.store.get(SKIN_STORAGE_KEY), 'hisui-washi')
      assert.equal(mock.store.get(LAST_LIGHT_SKIN_KEY), 'hisui-washi')
      assert.equal(mock.syncedElectronPayloads.at(-1)?.windowBgHex, '#f3efe6')
      assert.equal(mock.syncedElectronPayloads.at(-1)?.polarity, 'light')

      // 切换深色皮肤时必须清除旧 skin-* 类名，仅保留唯一新 skin-* 类名
      applySkin('terastal-prism')
      assert.equal(mock.dataset.theme, 'dark')
      assert.equal(mock.dataset.skin, 'terastal-prism')
      assert.equal(mock.classSet.has('dark'), true)
      assert.equal(mock.classSet.has('skin-hisui-washi'), false)
      assert.equal(mock.classSet.has('skin-terastal-prism'), true)
      assert.equal(mock.styles.get('--glass-surface'), '#0f131d')
      assert.equal(mock.store.get(LAST_DARK_SKIN_KEY), 'terastal-prism')
      assert.equal(getThemeSnapshot(), 'dark')
      assert.equal(getSkinSnapshot(), 'terastal-prism')

      // 极性记忆快切：反复切换应在「洗翠古卷」与「星晶第零」间往返
      assert.equal(getPreferredSkinForPolarity('light'), 'hisui-washi')
      const toggledLight = toggleSkinPolarity()
      assert.equal(toggledLight.id, 'hisui-washi')
      const toggledDark = toggleSkinPolarity()
      assert.equal(toggledDark.id, 'terastal-prism')

      // 详情页氛围开关持久化
      setDetailAmbientMode('off')
      assert.equal(getDetailAmbientSnapshot(), 'off')
      assert.equal(mock.dataset.detailAmbient, 'off')
      assert.equal(mock.store.get(DETAIL_AMBIENT_STORAGE_KEY), 'off')
    } finally {
      mock.restore()
    }
  })

  it('全站备份导出包含 skin 与 detailAmbient，支持合法还原、非法过滤、旧备份兼容与异常回滚', () => {
    const mock = createDomAndStorageMock()
    try {
      syncAppearanceFromStorage()
      applySkin('luxury-obsidian')
      setDetailAmbientMode('off')

      const snapshot = createFullBackupSnapshot()
      assert.equal(snapshot.summary.theme, 'dark')
      assert.equal(snapshot.summary.skin, 'luxury-obsidian')
      assert.equal(snapshot.summary.detailAmbient, 'off')
      assert.equal(snapshot.data.skin, 'luxury-obsidian')

      // 合法导入替换
      applySkin('premier-porcelain')
      setDetailAmbientMode('soft')
      const parsedValid = parseAndValidateBackup(JSON.stringify(snapshot))
      assert.equal(parsedValid.ok, true)
      if (!parsedValid.ok) return
      const replaced = applyFullBackup(parsedValid, 'replace')
      assert.equal(replaced.ok, true, replaced.ok ? '' : replaced.error)
      assert.equal(getSkinSnapshot(), 'luxury-obsidian')
      assert.equal(getDetailAmbientSnapshot(), 'off')

      // 非法 skin 与 detailAmbient 温和过滤并回退极性默认
      const invalidPayload = {
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        exportedAt: '2026-12-27T00:00:00.000Z',
        data: {
          theme: 'light',
          skin: 'neon-garbage',
          detailAmbient: 'rainbow',
        },
      }
      const parsedInvalid = parseAndValidateBackup(JSON.stringify(invalidPayload))
      assert.equal(parsedInvalid.ok, true)
      if (parsedInvalid.ok) {
        assert.equal(parsedInvalid.backup.data.skin, undefined)
        assert.equal(parsedInvalid.backup.data.detailAmbient, undefined)
        assert.ok(parsedInvalid.preview.warnings.length >= 2)
      }

      // 旧版无 skin 字段备份向后兼容
      const legacyPayload = {
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        exportedAt: '2026-12-20T00:00:00.000Z',
        data: { theme: 'light' },
      }
      const parsedLegacy = parseAndValidateBackup(JSON.stringify(legacyPayload))
      assert.equal(parsedLegacy.ok, true)
      const legacyReplace = applyFullBackup(parsedLegacy, 'replace')
      assert.equal(legacyReplace.ok, true)
      assert.equal(getSkinSnapshot(), getSkinDefinition(DEFAULT_LIGHT_SKIN).id)
      assert.equal(getDetailAmbientSnapshot(), 'soft')

      // 写入失败触发完整回滚
      applySkin('hisui-washi')
      mock.setFailWriteKey(BACKUP_STORAGE_KEYS.detailAmbient)
      const failResult = applyFullBackup(parsedValid, 'replace')
      assert.equal(failResult.ok, false)
      mock.setFailWriteKey(null)
      assert.equal(getSkinSnapshot(), 'hisui-washi')
      assert.equal(mock.store.get(SKIN_STORAGE_KEY), 'hisui-washi')
    } finally {
      mock.restore()
    }
  })
})
