import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  centerHorizontalTabInContainer,
  computeCenteredScrollLeft,
  resetAndroidPageScrollTop,
} from '../src/lib/androidScroll.ts'

import {
  getPlatformKind,
  isAndroidApp,
  isElectronApp,
  isWebApp,
} from '../src/lib/platform.ts'
import {
  dispatchHardwareBack,
  getBackHandlerCount,
  registerBackHandler,
} from '../src/lib/backHandler.ts'
import {
  ANDROID_PREFS_STORAGE_KEY,
  getAndroidPrefsSnapshot,
  isLightweightGlassActive,
  setAndroidHdLiquidGlass,
  subscribeAndroidPrefs,
  syncAndroidGlassDomAttributes,
} from '../src/lib/androidPrefs.ts'
import {
  clearAndroidMediaPack,
  copyTextSafely,
  getAndroidMediaPackStats,
  openExternalUrlSafely,
  pickAndroidMediaPack,
} from '../src/lib/androidNative.ts'
import {
  BACKUP_STORAGE_KEYS,
  createFullBackupSnapshot,
  downloadFullBackupFile,
  exportFullBackupFile,
  OPEN_BACKUP_DIALOG_EVENT,
} from '../src/lib/backupManager.ts'
import {
  buildUpstreamUrls,
  clearLocalCache,
  clearMediaPack,
  getCacheStats,
  getMediaPackStats,
  getMediaPackVersion,
  hasBrowserImportedPackSync,
  hasLocalMediaProxySync,
  resolveMediaFallbackBlobUrl,
  subscribeMediaPackVersion,
  syncAndroidMediaPackVersion,
} from '../src/lib/mediaCache.ts'
import {
  getAudioActivitySnapshot,
  getSpeechStatusSnapshot,
  playPokemonCry,
  refreshSpeechStatus,
  speakDexText,
  stopAllAudio,
  stopPokemonCry,
  subscribeSpeechStatus,
} from '../src/lib/speech.ts'

interface MockEnvSnapshot {
  hadWindow: boolean
  windowVal: unknown
  hadDocument: boolean
  documentVal: unknown
  hadCapacitor: boolean
  capacitorVal: unknown
  hadNavigator: boolean
  navigatorDesc: PropertyDescriptor | undefined
}

function captureEnv(): MockEnvSnapshot {
  const g = globalThis as Record<string, unknown>
  return {
    hadWindow: 'window' in g,
    windowVal: g.window,
    hadDocument: 'document' in g,
    documentVal: g.document,
    hadCapacitor: 'Capacitor' in g,
    capacitorVal: g.Capacitor,
    hadNavigator: 'navigator' in g,
    navigatorDesc: Object.getOwnPropertyDescriptor(g, 'navigator'),
  }
}

function restoreEnv(snap: MockEnvSnapshot): void {
  const g = globalThis as Record<string, unknown>
  if (snap.hadWindow) g.window = snap.windowVal
  else delete g.window

  if (snap.hadDocument) g.document = snap.documentVal
  else delete g.document

  if (snap.hadCapacitor) g.Capacitor = snap.capacitorVal
  else delete g.Capacitor

  if (snap.hadNavigator && snap.navigatorDesc) {
    Object.defineProperty(g, 'navigator', snap.navigatorDesc)
  } else if (!snap.hadNavigator) {
    delete g.navigator
  }
}

function createMockStorage() {
  const store = new Map<string, string>()
  return {
    store,
    storage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, String(value))
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
      clear: () => {
        store.clear()
      },
    },
  }
}

function createAndroidMock(pluginOverrides: Record<string, unknown> = {}) {
  const listeners = new Map<string, Set<(payload: unknown) => void>>()
  const plugin: Record<string, unknown> = {
    addListener: (eventName: string, cb: (payload: unknown) => void) => {
      let set = listeners.get(eventName)
      if (!set) {
        set = new Set()
        listeners.set(eventName, set)
      }
      set.add(cb)
      return {
        remove: async () => {
          set?.delete(cb)
        },
      }
    },
    ...pluginOverrides,
  }

  const capacitor = {
    isNativePlatform: () => true,
    getPlatform: () => 'android',
    Plugins: {
      PokedexNative: plugin,
    },
  }

  const emit = (eventName: string, payload: unknown) => {
    const set = listeners.get(eventName)
    if (!set) return
    for (const cb of Array.from(set)) cb(payload)
  }

  return { capacitor, plugin, emit, listeners }
}

describe('platform.ts 平台判定与三端隔离', () => {
  it('无 window/Capacitor 的 Node 环境下安全识别为 web 且无副作用', () => {
    const snap = captureEnv()
    try {
      const g = globalThis as Record<string, unknown>
      delete g.window
      delete g.document
      delete g.Capacitor

      assert.equal(isAndroidApp(), false)
      assert.equal(isElectronApp(), false)
      assert.equal(isWebApp(), true)
      assert.equal(getPlatformKind(), 'web')
    } finally {
      restoreEnv(snap)
    }
  })

  it('精确区分 Electron、Android Capacitor 与非原生 Capacitor', () => {
    const snap = captureEnv()
    try {
      const g = globalThis as Record<string, unknown>
      delete g.Capacitor
      g.window = { electronAPI: { isElectron: true } }
      assert.equal(isElectronApp(), true)
      assert.equal(isAndroidApp(), false)
      assert.equal(isWebApp(), false)
      assert.equal(getPlatformKind(), 'electron')

      g.window = {}
      g.Capacitor = {
        isNativePlatform: () => false,
        getPlatform: () => 'android',
      }
      assert.equal(isAndroidApp(), false)
      assert.equal(getPlatformKind(), 'web')

      g.Capacitor = {
        isNativePlatform: () => true,
        getPlatform: () => 'ios',
      }
      assert.equal(isAndroidApp(), false)

      g.Capacitor = {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
      }
      assert.equal(isAndroidApp(), true)
      assert.equal(isElectronApp(), false)
      assert.equal(isWebApp(), false)
      assert.equal(getPlatformKind(), 'android')
    } finally {
      restoreEnv(snap)
    }
  })
})

describe('backHandler.ts 全局 LIFO 硬件返回栈', () => {
  it('空栈返回 false，支持优先级降序 + 同优先级 LIFO 倒序 + 返回值冒泡与注销', () => {
    assert.equal(getBackHandlerCount(), 0)
    assert.equal(dispatchHardwareBack(), false)

    const calls: string[] = []
    const unsubLow = registerBackHandler(
      () => {
        calls.push('low')
        return true
      },
      { priority: 0, id: 'low' },
    )
    const unsubMid1 = registerBackHandler(
      () => {
        calls.push('mid-1')
        return true
      },
      { priority: 10, id: 'mid-1' },
    )
    const unsubMid2 = registerBackHandler(
      () => {
        calls.push('mid-2-bubble')
        return false
      },
      { priority: 10, id: 'mid-2' },
    )
    const unsubHigh = registerBackHandler(
      () => {
        calls.push('high-void')
      },
      { priority: 20, id: 'high' },
    )

    try {
      assert.equal(getBackHandlerCount(), 4)

      // 最高优先级无返回值（void）也视为已消费
      assert.equal(dispatchHardwareBack(), true)
      assert.deepEqual(calls, ['high-void'])

      // 注销 high 后，同优先级 mid-2 先执行并返回 false 冒泡给 mid-1
      unsubHigh()
      assert.equal(getBackHandlerCount(), 3)
      calls.length = 0
      assert.equal(dispatchHardwareBack(), true)
      assert.deepEqual(calls, ['mid-2-bubble', 'mid-1'])

      // 注销 mid-1 后，mid-2 返回 false 继续冒泡到 low
      unsubMid1()
      calls.length = 0
      assert.equal(dispatchHardwareBack(), true)
      assert.deepEqual(calls, ['mid-2-bubble', 'low'])

      // 注销 low 后仅剩返回 false 的 mid-2，最终应返回 false 交给路由/退后台
      unsubLow()
      calls.length = 0
      assert.equal(dispatchHardwareBack(), false)
      assert.deepEqual(calls, ['mid-2-bubble'])
    } finally {
      unsubHigh()
      unsubMid2()
      unsubMid1()
      unsubLow()
    }

    assert.equal(getBackHandlerCount(), 0)
  })

  it('高优先级回调在冒泡前注销低优先级回调时，不会再执行已注销项', () => {
    const calls: string[] = []
    let unsubVictim: () => void = () => {}
    unsubVictim = registerBackHandler(
      () => {
        calls.push('victim')
        return true
      },
      { priority: 0 },
    )
    const unsubTop = registerBackHandler(
      () => {
        calls.push('top')
        unsubVictim()
        return false
      },
      { priority: 10 },
    )

    try {
      assert.equal(dispatchHardwareBack(), false)
      assert.deepEqual(calls, ['top'])
    } finally {
      unsubTop()
      unsubVictim()
    }
    assert.equal(getBackHandlerCount(), 0)
  })
})

describe('androidPrefs.ts 轻量材质开关与 P03 DOM 隔离', () => {
  it('安卓端默认轻量材质，切换高清同步独立键与 DOM 属性，非安卓端始终关闭轻量门控', () => {
    const snap = captureEnv()
    const { store, storage } = createMockStorage()
    const dataset: Record<string, string | undefined> = {}

    try {
      const g = globalThis as Record<string, unknown>
      g.window = { localStorage: storage }
      g.document = { documentElement: { dataset } }
      const { capacitor } = createAndroidMock()
      g.Capacitor = capacitor

      assert.equal(
        Object.values(BACKUP_STORAGE_KEYS).includes(ANDROID_PREFS_STORAGE_KEY as never),
        false,
      )
      assert.equal(getAndroidPrefsSnapshot().hdLiquidGlass, false)
      assert.equal(isLightweightGlassActive(), true)

      syncAndroidGlassDomAttributes()
      assert.equal(dataset.androidApp, 'true')
      assert.equal(dataset.glassMode, 'lightweight')

      let notified = 0
      const unsub = subscribeAndroidPrefs(() => {
        notified += 1
      })
      try {
        setAndroidHdLiquidGlass(true)
        assert.equal(notified, 1)
        assert.equal(getAndroidPrefsSnapshot().hdLiquidGlass, true)
        assert.equal(isLightweightGlassActive(), false)
        assert.equal(dataset.glassMode, 'hd')
        assert.equal(store.get(ANDROID_PREFS_STORAGE_KEY), '{"hdLiquidGlass":true}')

        setAndroidHdLiquidGlass(false)
        assert.equal(dataset.glassMode, 'lightweight')
        assert.equal(isLightweightGlassActive(), true)
      } finally {
        unsub()
      }

      // 切回 Web 端时必须清除安卓 DOM 标记，确保 Web/macOS 零受影响
      delete g.Capacitor
      assert.equal(isLightweightGlassActive(), false)
      syncAndroidGlassDomAttributes()
      assert.equal(dataset.androidApp, undefined)
      assert.equal(dataset.glassMode, undefined)
    } finally {
      restoreEnv(snap)
    }
  })
})

describe('mediaCache.ts 与 zipBrowserImporter.ts 安卓短路与隔离', () => {
  it('安卓端短路代理统计、彻底隔离浏览器图包键与 Blob 降级，并补全 4 个叫声上游', async () => {
    const snap = captureEnv()
    const { store, storage } = createMockStorage()
    store.set(
      'pokedex-imported-media-meta-v1',
      JSON.stringify({ fileCount: 999, totalBytes: 123456, packName: 'stale-browser-pack' }),
    )

    let clearedCacheCalls = 0
    let clearedPackCalls = 0

    try {
      const g = globalThis as Record<string, unknown>
      g.window = { localStorage: storage }
      const { capacitor } = createAndroidMock({
        getCacheStats: async () => ({
          fileCount: 12,
          totalBytes: 2048,
          maxBytes: 419_430_400,
          cacheDir: '/data/cache/media-cache',
          source: 'proxy',
        }),
        clearCache: async () => {
          clearedCacheCalls += 1
          return {
            cleared: true,
            deletedFiles: 12,
            deletedBytes: 2048,
            fileCount: 0,
            totalBytes: 0,
            maxBytes: 419_430_400,
            cacheDir: '/data/cache/media-cache',
            source: 'proxy',
          }
        },
        getMediaPackStats: async () => ({
          fileCount: 16,
          totalBytes: 8192,
          importedDir: '/data/files/media-packs',
          hasPack: true,
          packName: 'mini.zip',
          importedAt: '2026-12-28T00:00:00Z',
          variants: { artwork: 3 },
          lastManifest: null,
          packVersion: 7,
          availableBytes: 1_000_000_000,
          source: 'proxy',
        }),
        clearMediaPack: async () => {
          clearedPackCalls += 1
          return {
            cleared: true,
            deletedFiles: 16,
            deletedBytes: 8192,
            fileCount: 0,
            totalBytes: 0,
            importedDir: '/data/files/media-packs',
            hasPack: false,
            packName: null,
            importedAt: null,
            variants: {},
            lastManifest: null,
            packVersion: 8,
            availableBytes: 1_000_008_192,
            source: 'proxy',
          }
        },
      })
      g.Capacitor = capacitor

      assert.equal(hasLocalMediaProxySync(), true)
      assert.equal(hasBrowserImportedPackSync(), false)
      assert.equal(await resolveMediaFallbackBlobUrl('image', 25, 'artwork'), null)
      assert.equal(await resolveMediaFallbackBlobUrl('audio', 25, 'cry-latest', 'pikachu'), null)

      const cacheStats = await getCacheStats()
      assert.equal(cacheStats.fileCount, 12)
      assert.equal(cacheStats.maxBytes, 419_430_400)
      assert.equal(cacheStats.source, 'proxy')

      const clearedCache = await clearLocalCache()
      assert.equal(clearedCacheCalls, 1)
      assert.equal(clearedCache.fileCount, 0)

      let packUpdates = 0
      const unsubPack = subscribeMediaPackVersion(() => {
        packUpdates += 1
      })
      try {
        const packStats = await getMediaPackStats()
        assert.equal(packStats.hasPack, true)
        assert.equal(packStats.fileCount, 16)
        assert.ok(getMediaPackVersion() >= 7)

        const synced = syncAndroidMediaPackVersion(10)
        assert.equal(synced, 10)
        assert.equal(getMediaPackVersion(), 10)
        assert.equal(packUpdates, 1)

        const clearedPack = await clearMediaPack()
        assert.equal(clearedPackCalls, 1)
        assert.equal(clearedPack.hasPack, false)
        assert.equal(packUpdates, 2)
      } finally {
        unsubPack()
      }

      // 校验叫声上游补全（main + master 共 4 个 OGG 源 + Showdown MP3 兜底）
      const latestUrls = buildUpstreamUrls('audio', 25, 'cry-latest', 'pikachu')
      assert.equal(latestUrls.length, 5)
      assert.ok(latestUrls.some((u) => u.includes('cries@main/cries/pokemon/latest/25.ogg')))
      assert.ok(latestUrls.some((u) => u.includes('cries@master/cries/pokemon/latest/25.ogg')))
      assert.ok(latestUrls.some((u) => u.includes('/main/cries/pokemon/latest/25.ogg')))
      assert.ok(latestUrls.some((u) => u.includes('/master/cries/pokemon/latest/25.ogg')))
      assert.ok(latestUrls.some((u) => u.endsWith('/cries/pikachu.mp3')))

      const legacyUrls = buildUpstreamUrls('audio', 25, 'cry-legacy')
      assert.equal(legacyUrls.length, 4)
      assert.deepEqual(buildUpstreamUrls('audio', 650, 'cry-legacy'), [])
    } finally {
      restoreEnv(snap)
    }
  })
})

describe('backupManager.ts 与 androidNative.ts 导出/剪贴板/外链契约', () => {
  it('保留同步 downloadFullBackupFile，安卓 exportFullBackupFile 走 SAF 并正确处理成功/取消/失败', async () => {
    const snap = captureEnv()
    const { storage } = createMockStorage()
    const savedCalls: Array<{ filename: string; mimeType: string; content: string }> = []
    let nextResult: Record<string, unknown> = {
      canceled: false,
      saved: true,
      uri: 'content://com.android.providers.downloads.documents/document/42',
      displayName: 'custom-backup.json',
      byteLength: 512,
    }

    try {
      const g = globalThis as Record<string, unknown>
      g.window = { localStorage: storage }
      delete g.document
      delete g.Capacitor

      assert.equal(OPEN_BACKUP_DIALOG_EVENT, 'pokedex:open-backup-dialog')

      // 非安卓端保持原有同步导出行为
      const snapshot = createFullBackupSnapshot()
      const syncRes = downloadFullBackupFile(snapshot)
      assert.ok(syncRes.filename.endsWith('.json'))
      assert.ok(syncRes.byteLength > 0)

      const webAsyncRes = await exportFullBackupFile(snapshot)
      assert.equal(webAsyncRes.snapshot, snapshot)

      // 安卓端走 SAF saveTextDocument
      const { capacitor } = createAndroidMock({
        saveTextDocument: async (opts: { filename: string; mimeType: string; content: string }) => {
          savedCalls.push(opts)
          return nextResult
        },
      })
      g.Capacitor = capacitor

      const okRes = await exportFullBackupFile(snapshot)
      assert.equal(savedCalls.length, 1)
      assert.equal(savedCalls[0].mimeType, 'application/json')
      assert.equal(okRes.canceled, false)
      assert.equal(okRes.filename, 'custom-backup.json')
      assert.equal(okRes.savedUri, 'content://com.android.providers.downloads.documents/document/42')

      // 用户取消保存不抛错
      nextResult = { canceled: true, saved: false }
      const cancelRes = await exportFullBackupFile(snapshot)
      assert.equal(cancelRes.canceled, true)

      // 写入失败抛出清晰错误
      nextResult = { canceled: false, saved: false, error: '目标目录无写入权限' }
      await assert.rejects(() => exportFullBackupFile(snapshot), /目标目录无写入权限/)
    } finally {
      restoreEnv(snap)
    }
  })

  it('copyTextSafely 安卓走原生 ClipboardManager，openExternalUrlSafely 严格校验 http(s) 协议', async () => {
    const snap = captureEnv()
    const copiedPayloads: Array<{ text: string; label?: string }> = []
    const openedUrls: string[] = []

    try {
      const g = globalThis as Record<string, unknown>
      g.window = {}
      const { capacitor } = createAndroidMock({
        copyToClipboard: async (opts: { text: string; label?: string }) => {
          copiedPayloads.push(opts)
          return { copied: true }
        },
        openExternalUrl: async (opts: { url: string }) => {
          openedUrls.push(opts.url)
          return { opened: true }
        },
      })
      g.Capacitor = capacitor

      assert.equal(await copyTextSafely('PKT1:demo', '队伍短码'), true)
      assert.deepEqual(copiedPayloads, [{ text: 'PKT1:demo', label: '队伍短码' }])

      assert.equal(await openExternalUrlSafely('https://wiki.52poke.com/wiki/皮卡丘'), true)
      assert.equal(openedUrls.length, 1)
      assert.equal(await openExternalUrlSafely('javascript:alert(1)'), false)
      assert.equal(await openExternalUrlSafely('file:///etc/passwd'), false)
      assert.equal(openedUrls.length, 1)
    } finally {
      restoreEnv(snap)
    }
  })
})

describe('speech.ts 浏览器错误/超时兜底与安卓原生 TTS/AudioFocus 桥接', () => {
  it('浏览器端修复吞错（真实错误 reject，取消静默 resolve）与启动超时兜底', async () => {
    const snap = captureEnv()
    class FakeUtterance {
      text: string
      lang = ''
      rate = 1
      pitch = 1
      voice: unknown = null
      onstart: (() => void) | null = null
      onend: (() => void) | null = null
      onerror: ((e: { error?: string }) => void) | null = null
      constructor(text: string) {
        this.text = text
      }
    }

    let nextBehavior: 'error' | 'canceled' | 'hang' = 'error'
    let cancelCount = 0

    try {
      const g = globalThis as Record<string, unknown>
      delete g.Capacitor
      const speechSynthesisMock = {
        speaking: false,
        pending: false,
        getVoices: () => [],
        cancel: () => {
          cancelCount += 1
        },
        speak: (u: FakeUtterance) => {
          if (nextBehavior === 'error') {
            setTimeout(() => u.onerror?.({ error: 'synthesis-failed' }), 5)
          } else if (nextBehavior === 'canceled') {
            setTimeout(() => u.onerror?.({ error: 'canceled' }), 5)
          }
          // hang: 既不触发 onstart 也不触发 onend/onerror
        },
      }
      g.SpeechSynthesisUtterance = FakeUtterance
      g.window = {
        speechSynthesis: speechSynthesisMock,
        SpeechSynthesisUtterance: FakeUtterance,
      }

      assert.equal(getSpeechStatusSnapshot().supported, true)

      nextBehavior = 'error'
      await assert.rejects(() => speakDexText('皮卡丘'), /语音朗读失败/)
      assert.equal(getAudioActivitySnapshot().speaking, false)

      nextBehavior = 'canceled'
      await speakDexText('妙蛙种子')
      assert.equal(getAudioActivitySnapshot().speaking, false)

      nextBehavior = 'hang'
      const beforeCancel = cancelCount
      await assert.rejects(
        () => speakDexText('杰尼龟', { startTimeoutMs: 25, maxDurationMs: 200 }),
        /响应超时/,
      )
      assert.ok(cancelCount > beforeCancel)
      assert.equal(getAudioActivitySnapshot().speaking, false)
    } finally {
      stopAllAudio()
      delete (globalThis as Record<string, unknown>).SpeechSynthesisUtterance
      restoreEnv(snap)
    }
  })

  it('安卓端桥接原生 TTS 状态、缺中文引擎禁用原因，以及 audioFocusLost 立即停播', async () => {
    const snap = captureEnv()
    let stopSpeakingCalls = 0
    const spokenTexts: string[] = []
    let ttsAvailable = false

    try {
      const g = globalThis as Record<string, unknown>
      g.window = {}
      const { capacitor, emit } = createAndroidMock({
        getTtsStatus: async () =>
          ttsAvailable
            ? {
                ready: true,
                supported: true,
                zhAvailable: true,
                speaking: false,
                engineName: 'com.google.android.tts',
                reason: null,
              }
            : {
                ready: true,
                supported: false,
                zhAvailable: false,
                speaking: false,
                engineName: null,
                reason: '未检测到系统中文语音引擎，请在系统设置中安装中文 TTS',
              },
        speakText: async (opts: { text: string }) => {
          spokenTexts.push(opts.text)
          return { utteranceId: 'utt-1' }
        },
        stopSpeaking: async () => {
          stopSpeakingCalls += 1
          return { stopped: true }
        },
      })
      g.Capacitor = capacitor

      let statusUpdates = 0
      const unsubStatus = subscribeSpeechStatus(() => {
        statusUpdates += 1
      })

      try {
        const unsupportedSnap = await refreshSpeechStatus()
        assert.equal(unsupportedSnap.supported, false)
        assert.match(unsupportedSnap.reason ?? '', /中文/)
        assert.ok(statusUpdates >= 1)

        await assert.rejects(() => speakDexText('皮卡丘'), /中文/)
        assert.equal(spokenTexts.length, 0)

        // 切换为支持中文 TTS 并验证播报与 audioFocusLost 停播
        ttsAvailable = true
        const readySnap = await refreshSpeechStatus()
        assert.equal(readySnap.supported, true)
        assert.equal(readySnap.reason, null)

        const speakPromise = speakDexText('皮卡丘的脸颊上有电力袋')
        await new Promise((r) => setTimeout(r, 15))
        assert.equal(spokenTexts.length, 1)
        assert.equal(getAudioActivitySnapshot().speaking, true)

        emit('audioFocusLost', { reason: 'background' })
        await speakPromise
        assert.ok(stopSpeakingCalls >= 1)
        assert.equal(getAudioActivitySnapshot().speaking, false)
      } finally {
        unsubStatus()
      }
    } finally {
      stopAllAudio()
      restoreEnv(snap)
    }
  })

  it('安卓端播叫声不申请原生音频焦点，loss/transient 不误杀，background 立即停播', async () => {
    const snap = captureEnv()
    const g = globalThis as Record<string, unknown>
    const hadAudio = 'Audio' in g
    const audioVal = g.Audio
    let requestFocusCalls = 0
    let abandonFocusCalls = 0
    let pauseCalls = 0
    let lastAudio: FakeAudio | null = null

    class FakeAudio {
      src = ''
      preload = ''
      volume = 1
      currentTime = 0
      private listeners = new Map<string, Set<() => void>>()
      constructor() {
        lastAudio = this
      }
      addEventListener(name: string, fn: () => void) {
        let set = this.listeners.get(name)
        if (!set) {
          set = new Set()
          this.listeners.set(name, set)
        }
        set.add(fn)
      }
      removeEventListener(name: string, fn: () => void) {
        this.listeners.get(name)?.delete(fn)
      }
      play() {
        return Promise.resolve()
      }
      pause() {
        pauseCalls += 1
      }
      emitEnded() {
        for (const fn of Array.from(this.listeners.get('ended') ?? [])) fn()
      }
    }

    try {
      g.Audio = FakeAudio
      g.window = {}
      const { capacitor, emit } = createAndroidMock({
        requestAudioFocus: async () => {
          requestFocusCalls += 1
          return { granted: true }
        },
        abandonAudioFocus: async () => {
          abandonFocusCalls += 1
          return { abandoned: true }
        },
        getTtsStatus: async () => ({
          ready: true,
          supported: true,
          zhAvailable: true,
          speaking: false,
          engineName: 'mock-tts',
          reason: null,
        }),
        stopSpeaking: async () => ({ stopped: true }),
      })
      g.Capacitor = capacitor

      const playPromise = playPokemonCry(25, 'pikachu')
      await new Promise((r) => setTimeout(r, 15))

      assert.equal(requestFocusCalls, 0)
      assert.ok(abandonFocusCalls >= 1)
      assert.equal(getAudioActivitySnapshot().playingCryId, 25)
      assert.equal(pauseCalls, 0)

      emit('audioFocusLost', { reason: 'loss' })
      assert.equal(pauseCalls, 0)
      assert.equal(getAudioActivitySnapshot().playingCryId, 25)

      emit('audioFocusLost', { reason: 'transient' })
      assert.equal(pauseCalls, 0)
      assert.equal(getAudioActivitySnapshot().playingCryId, 25)

      emit('audioFocusLost', { reason: 'background' })
      await playPromise
      assert.ok(pauseCalls >= 1)
      assert.equal(getAudioActivitySnapshot().playingCryId, null)

      stopPokemonCry()
      assert.ok(lastAudio !== null)
    } finally {
      stopAllAudio()
      if (hadAudio) g.Audio = audioVal
      else delete g.Audio
      restoreEnv(snap)
    }
  })
})

describe('安卓横向标签居中与详情页置顶滚动隔离', () => {
  it('computeCenteredScrollLeft 正确处理靠左、中间偏移、靠右及未溢出边界', () => {
    // 1. 靠左项钳制到 0
    assert.equal(
      computeCenteredScrollLeft(
        {
          scrollLeft: 0,
          clientWidth: 320,
          scrollWidth: 640,
          getBoundingClientRect: () => ({ left: 16, width: 320 }),
        },
        {
          getBoundingClientRect: () => ({ left: 24, width: 64 }),
        },
      ),
      0,
    )

    // 2. 中间项在存在容器水平偏移和既有 scrollLeft 时准确居中
    // delta = (256 - 16) - (320 - 80) / 2 = 240 - 120 = 120; rawTarget = 40 + 120 = 160
    assert.equal(
      computeCenteredScrollLeft(
        {
          scrollLeft: 40,
          clientWidth: 320,
          scrollWidth: 640,
          getBoundingClientRect: () => ({ left: 16, width: 320 }),
        },
        {
          getBoundingClientRect: () => ({ left: 256, width: 80 }),
        },
      ),
      160,
    )

    // 3. 靠右项钳制到 scrollWidth - clientWidth (320)
    assert.equal(
      computeCenteredScrollLeft(
        {
          scrollLeft: 200,
          clientWidth: 320,
          scrollWidth: 640,
          getBoundingClientRect: () => ({ left: 16, width: 320 }),
        },
        {
          getBoundingClientRect: () => ({ left: 400, width: 90 }),
        },
      ),
      320,
    )

    // 4. 未溢出时返回 0
    assert.equal(
      computeCenteredScrollLeft(
        {
          scrollLeft: 12,
          clientWidth: 400,
          scrollWidth: 360,
          getBoundingClientRect: () => ({ left: 0, width: 400 }),
        },
        {
          getBoundingClientRect: () => ({ left: 220, width: 80 }),
        },
      ),
      0,
    )
  })

  it('centerHorizontalTabInContainer 在非安卓端零副作用，在安卓端仅做纯横向滚动', () => {
    const snap = captureEnv()
    const g = globalThis as Record<string, unknown>

    try {
      let windowScrollCalls = 0
      let containerScrollCalls: ScrollToOptions[] = []
      const container = {
        scrollLeft: 40,
        clientWidth: 320,
        scrollWidth: 640,
        getBoundingClientRect: () => ({ left: 16, width: 320 }),
        scrollTo: (opts: ScrollToOptions) => {
          containerScrollCalls.push(opts)
        },
      }
      const item = {
        getBoundingClientRect: () => ({ left: 256, width: 80 }),
      }

      // 非安卓端（Web/桌面）
      g.window = {
        scrollTo: () => {
          windowScrollCalls += 1
        },
      }
      delete g.Capacitor
      assert.equal(centerHorizontalTabInContainer(container, item), false)
      assert.equal(containerScrollCalls.length, 0)
      assert.equal(windowScrollCalls, 0)
      assert.equal(container.scrollLeft, 40)

      // 安卓端：只调用容器 scrollTo({ left, behavior })，不含 top，也不触发 window.scrollTo
      const { capacitor } = createAndroidMock()
      g.Capacitor = capacitor
      assert.equal(centerHorizontalTabInContainer(container, item), true)
      assert.equal(containerScrollCalls.length, 1)
      assert.equal(containerScrollCalls[0]?.left, 160)
      assert.equal(containerScrollCalls[0]?.behavior, 'smooth')
      assert.equal('top' in containerScrollCalls[0], false)
      assert.equal(windowScrollCalls, 0)

      // 目标位置与当前 scrollLeft 差值 < 1 时跳过滚动
      containerScrollCalls = []
      container.scrollLeft = 160
      const centeredItem = {
        getBoundingClientRect: () => ({ left: 136, width: 80 }),
      }
      assert.equal(centerHorizontalTabInContainer(container, centeredItem), false)
      assert.equal(containerScrollCalls.length, 0)

      // 容器缺少 scrollTo 时降级直接写入 scrollLeft
      const fallbackContainer = {
        scrollLeft: 40,
        clientWidth: 320,
        scrollWidth: 640,
        getBoundingClientRect: () => ({ left: 16, width: 320 }),
      }
      assert.equal(centerHorizontalTabInContainer(fallbackContainer, item), true)
      assert.equal(fallbackContainer.scrollLeft, 160)
      assert.equal(windowScrollCalls, 0)
    } finally {
      restoreEnv(snap)
    }
  })

  it('resetAndroidPageScrollTop 在非安卓端无副作用，在安卓端归零 window 与 document 垂直滚动', () => {
    const snap = captureEnv()
    const g = globalThis as Record<string, unknown>

    try {
      const windowScrollCalls: ScrollToOptions[] = []
      const docElement = { scrollTop: 420 }
      const docBody = { scrollTop: 180 }

      g.window = {
        scrollTo: (opts: ScrollToOptions) => {
          windowScrollCalls.push(opts)
        },
      }
      g.document = {
        documentElement: docElement,
        body: docBody,
      }

      // 非安卓端（Web/桌面）
      delete g.Capacitor
      assert.equal(resetAndroidPageScrollTop(), false)
      assert.equal(windowScrollCalls.length, 0)
      assert.equal(docElement.scrollTop, 420)
      assert.equal(docBody.scrollTop, 180)

      // 安卓端
      const { capacitor } = createAndroidMock()
      g.Capacitor = capacitor
      assert.equal(resetAndroidPageScrollTop(), true)
      assert.equal(windowScrollCalls.length, 1)
      assert.deepEqual(windowScrollCalls[0], { top: 0, left: 0, behavior: 'auto' })
      assert.equal(docElement.scrollTop, 0)
      assert.equal(docBody.scrollTop, 0)
    } finally {
      restoreEnv(snap)
    }
  })

  it('防回归：详情页与对战工坊均移除 scrollIntoView 并接入安卓专属滚动辅助函数', () => {
    const rootDir = path.resolve(import.meta.dirname, '..')
    const detailSrc = fs.readFileSync(path.join(rootDir, 'src/pages/PokemonDetailPage.tsx'), 'utf8')
    const battleSrc = fs.readFileSync(path.join(rootDir, 'src/pages/BattleWorkshopPage.tsx'), 'utf8')

    assert.equal(detailSrc.includes('.scrollIntoView('), false)
    assert.equal(detailSrc.includes('centerHorizontalTabInContainer('), true)
    assert.equal(detailSrc.includes('resetAndroidPageScrollTop('), true)

    assert.equal(battleSrc.includes('.scrollIntoView('), false)
    assert.equal(battleSrc.includes('centerHorizontalTabInContainer('), true)
  })
})

describe('androidNative.ts 双槽位图包参数透传与字段兼容', () => {
  it('支持 detectedSlot / slots 返回兼容并正确透传 clearAndroidMediaPack 槽位参数', async () => {
    const snap = captureEnv()
    const clearArgs: Array<{ slot?: 'all' | 'core' | 'locations' } | undefined> = []

    try {
      const g = globalThis as Record<string, unknown>
      g.window = {}
      const { capacitor } = createAndroidMock({
        pickMediaPack: async () => ({
          canceled: false,
          uri: 'content://downloads/pokemon-locations-pack.zip',
          displayName: 'pokemon-locations-pack.zip',
          fileSize: 102400,
          seekable: true,
          entryCount: 2025,
          validEntryCount: 2024,
          estimatedBytes: 100000,
          requiredBytes: 314_672_800,
          availableBytes: 2_000_000_000,
          hasSpace: true,
          detectedSlot: 'locations',
        }),
        getMediaPackStats: async () => ({
          fileCount: 15227,
          totalBytes: 2_067_503_890,
          importedDir: '/data/files/media-packs',
          hasPack: true,
          packName: '宝可梦全世代图片离线包 (Gen 1-9)',
          importedAt: '2026-12-29T12:00:00Z',
          variants: { artwork: 1302, 'location-map': 792, 'location-scene': 1232 },
          lastManifest: { includesLocationAssets: true, locationMapAssetCount: 792, locationSceneAssetCount: 1232 },
          packVersion: 3,
          availableBytes: 5_000_000_000,
          source: 'proxy',
          slots: {
            core: {
              packName: '宝可梦全世代图片离线包 (Gen 1-9)',
              fileCount: 13203,
              totalBytes: 1_900_000_000,
              importedAt: '2026-12-28T10:00:00Z',
            },
            locations: {
              packName: '宝可梦地区地图增强离线包 (原版动图+实景)',
              fileCount: 2024,
              totalBytes: 167_503_890,
              importedAt: '2026-12-29T12:00:00Z',
            },
          },
        }),
        clearMediaPack: async (opts?: { slot?: 'all' | 'core' | 'locations' }) => {
          clearArgs.push(opts)
          return {
            cleared: true,
            deletedFiles: opts?.slot === 'locations' ? 2024 : 15227,
            deletedBytes: opts?.slot === 'locations' ? 167_503_890 : 2_067_503_890,
            fileCount: opts?.slot === 'locations' ? 13203 : 0,
            totalBytes: opts?.slot === 'locations' ? 1_900_000_000 : 0,
            importedDir: '/data/files/media-packs',
            hasPack: opts?.slot === 'locations',
            packName: opts?.slot === 'locations' ? '宝可梦全世代图片离线包 (Gen 1-9)' : null,
            importedAt: opts?.slot === 'locations' ? '2026-12-28T10:00:00Z' : null,
            variants: opts?.slot === 'locations' ? { artwork: 1302 } : {},
            lastManifest: null,
            packVersion: 4,
            availableBytes: 5_167_503_890,
            source: 'proxy',
            slots:
              opts?.slot === 'locations'
                ? {
                    core: {
                      packName: '宝可梦全世代图片离线包 (Gen 1-9)',
                      fileCount: 13203,
                      totalBytes: 1_900_000_000,
                      importedAt: '2026-12-28T10:00:00Z',
                    },
                  }
                : {},
          }
        },
      })
      g.Capacitor = capacitor

      const picked = await pickAndroidMediaPack()
      assert.equal(picked.detectedSlot, 'locations')

      const stats = await getAndroidMediaPackStats()
      assert.equal(stats.slots?.core?.fileCount, 13203)
      assert.equal(stats.slots?.locations?.fileCount, 2024)

      const clearedLoc = await clearAndroidMediaPack('locations')
      assert.equal(clearedLoc.hasPack, true)
      assert.equal(clearedLoc.deletedFiles, 2024)
      assert.equal(clearedLoc.slots?.locations, undefined)
      assert.equal(clearedLoc.slots?.core?.fileCount, 13203)

      const clearedDefault = await clearAndroidMediaPack()
      assert.equal(clearedDefault.hasPack, false)

      assert.deepEqual(clearArgs, [{ slot: 'locations' }, undefined])
    } finally {
      restoreEnv(snap)
    }
  })
})
