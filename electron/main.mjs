import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, nativeImage, nativeTheme, shell } from 'electron'
import {
  clearImportedPack,
  computeImportedPackStats,
  importMediaPackFromZip,
} from '../shared/mediaPackImporter.mjs'
import { clearCacheDir, computeCacheStats, startMediaServer } from './mediaServer.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const APP_TITLE = '宝可梦液态玻璃图鉴'
const PROJECT_ROOT = path.resolve(__dirname, '..')
const DIST_DIR = path.join(PROJECT_ROOT, 'dist')
const PRELOAD_PATH = path.join(__dirname, 'preload.mjs')
const APP_ICON_PATH = path.join(PROJECT_ROOT, 'build', 'icon.png')

const DEV_URL = process.env.ELECTRON_DEV_URL?.trim() || ''
const PREFERRED_PORT = 47821
const MAX_PORT_RETRIES = 20

let mainWindow = null
let mediaServer = null
let allowedOrigin = ''
let isImportingPack = false

function loadAppIcon() {
  if (!fs.existsSync(APP_ICON_PATH)) return undefined
  const img = nativeImage.createFromPath(APP_ICON_PATH)
  return img.isEmpty() ? undefined : img
}

function isSameAllowedOrigin(rawUrl) {
  if (!allowedOrigin || !rawUrl) return false
  try {
    return new URL(rawUrl).origin === allowedOrigin
  } catch {
    return false
  }
}

function isSafeExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:'
  } catch {
    return false
  }
}

function openExternalSafely(rawUrl) {
  if (isSafeExternalUrl(rawUrl)) {
    void shell.openExternal(rawUrl)
  }
}

function getCacheDir() {
  return path.join(app.getPath('userData'), 'media-cache')
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/

function getAppearanceFilePath() {
  return path.join(app.getPath('userData'), 'window-appearance.json')
}

function readSavedAppearance() {
  try {
    const filePath = getAppearanceFilePath()
    if (!fs.existsSync(filePath)) {
      return { windowBgHex: '#10151f', polarity: 'dark' }
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    const windowBgHex =
      typeof parsed?.windowBgHex === 'string' && HEX_COLOR_RE.test(parsed.windowBgHex)
        ? parsed.windowBgHex
        : '#10151f'
    const polarity = parsed?.polarity === 'light' ? 'light' : 'dark'
    return { windowBgHex, polarity }
  } catch {
    return { windowBgHex: '#10151f', polarity: 'dark' }
  }
}

function saveAppearance(payload) {
  try {
    const filePath = getAppearanceFilePath()
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, JSON.stringify(payload), 'utf8')
  } catch {
    // 忽略受限目录写入错误
  }
}

function getImportedDir() {
  // 开发态与 Vite 共用工作区 .cache/imported-media，生产态使用 userData/imported-media
  if (DEV_URL) {
    return path.join(PROJECT_ROOT, '.cache', 'imported-media')
  }
  return path.join(app.getPath('userData'), 'imported-media')
}

async function fetchDevProxyCache(endpoint, method = 'GET') {
  if (!DEV_URL) return null
  try {
    const target = new URL(endpoint, DEV_URL).toString()
    const res = await fetch(target, { method, headers: { Accept: 'application/json' } })
    if (!res.ok) return null
    const contentType = res.headers.get('content-type') ?? ''
    if (!contentType.includes('json')) return null
    return await res.json()
  } catch {
    return null
  }
}

async function closeMediaServer() {
  if (!mediaServer) return
  const current = mediaServer
  mediaServer = null
  try {
    await current.close()
  } catch {
    // 忽略退出时关闭异常
  }
}

function registerIpcHandlers() {
  ipcMain.handle('cache:stats', async () => {
    if (DEV_URL) {
      const proxyStats = await fetchDevProxyCache('/api/cache/stats', 'GET')
      if (proxyStats) return proxyStats
    }
    return computeCacheStats(getCacheDir())
  })

  ipcMain.handle('cache:clear', async () => {
    if (DEV_URL) {
      const proxyResult = await fetchDevProxyCache('/api/cache', 'DELETE')
      if (proxyResult) return proxyResult
    }
    return clearCacheDir(getCacheDir())
  })

  ipcMain.handle('media-pack:stats', async () => {
    return computeImportedPackStats(getImportedDir())
  })

  ipcMain.handle('media-pack:clear', async () => {
    if (isImportingPack) {
      throw new Error('图包正在导入中，请等待导入完成后再移除')
    }
    return clearImportedPack(getImportedDir())
  })

  ipcMain.handle('media-pack:pick-and-import', async (event) => {
    if (isImportingPack) {
      throw new Error('已有图包正在导入中，请稍候')
    }

    const parent = BrowserWindow.fromWebContents(event.sender) ?? mainWindow ?? undefined
    const selection = await dialog.showOpenDialog(parent, {
      title: '选择宝可梦离线图包 (.zip)',
      properties: ['openFile'],
      filters: [{ name: '宝可梦图包', extensions: ['zip'] }],
    })

    if (selection.canceled || selection.filePaths.length === 0) {
      return { canceled: true }
    }

    const zipPath = selection.filePaths[0]
    const importedDir = getImportedDir()
    isImportingPack = true

    try {
      const result = await importMediaPackFromZip(zipPath, importedDir, {
        packName: path.basename(zipPath),
        onProgress: (progress) => {
          if (!event.sender.isDestroyed()) {
            event.sender.send('media-pack:progress', progress)
          }
        },
      })
      return { canceled: false, ...result }
    } finally {
      isImportingPack = false
    }
  })

  ipcMain.on('appearance:sync', (event, payload) => {
    if (!payload || typeof payload !== 'object') return
    const { windowBgHex, polarity } = payload
    if (
      typeof windowBgHex !== 'string' ||
      !HEX_COLOR_RE.test(windowBgHex) ||
      (polarity !== 'light' && polarity !== 'dark')
    ) {
      return
    }
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
    if (win && !win.isDestroyed()) {
      win.setBackgroundColor(windowBgHex)
    }
    nativeTheme.themeSource = polarity
    saveAppearance({ windowBgHex, polarity })
  })

  ipcMain.on('window:control', (event, action) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return
    if (action === 'minimize') win.minimize()
    else if (action === 'maximize') {
      if (win.isMaximized()) win.unmaximize()
      else win.maximize()
    } else if (action === 'close') win.close()
  })
}

function isAddrInUseError(err) {
  return Boolean(err && typeof err === 'object' && 'code' in err && err.code === 'EADDRINUSE')
}

async function startMediaServerWithPreferredPort(baseOptions) {
  for (let offset = 0; offset < MAX_PORT_RETRIES; offset += 1) {
    const port = PREFERRED_PORT + offset
    try {
      return await startMediaServer({
        ...baseOptions,
        port,
      })
    } catch (err) {
      if (isAddrInUseError(err)) {
        continue
      }
      throw err
    }
  }
  return startMediaServer({
    ...baseOptions,
    port: 0,
  })
}

async function ensureAppUrl() {
  if (DEV_URL) {
    allowedOrigin = new URL(DEV_URL).origin
    return DEV_URL
  }

  const indexPath = path.join(DIST_DIR, 'index.html')
  if (!fs.existsSync(indexPath)) {
    throw new Error('未找到生产构建文件 dist/index.html，请先执行 npm run build:web。')
  }

  if (!mediaServer) {
    mediaServer = await startMediaServerWithPreferredPort({
      distDir: DIST_DIR,
      cacheDir: getCacheDir(),
      importedDir: getImportedDir(),
      host: '127.0.0.1',
    })
  }
  allowedOrigin = mediaServer.origin
  return mediaServer.origin
}

async function createMainWindow() {
  const targetUrl = await ensureAppUrl()

  const isMac = process.platform === 'darwin'
  const appIcon = loadAppIcon()
  const savedAppearance = readSavedAppearance()
  nativeTheme.themeSource = savedAppearance.polarity
  const win = new BrowserWindow({
    title: APP_TITLE,
    width: 1360,
    height: 880,
    minWidth: 960,
    minHeight: 680,
    show: false,
    backgroundColor: savedAppearance.windowBgHex,
    ...(appIcon ? { icon: appIcon } : {}),
    ...(isMac
      ? {
          titleBarStyle: 'hiddenInset',
          trafficLightPosition: { x: 16, y: 16 },
        }
      : {}),
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      // 保持 WebGL2 硬件加速开启，不做禁用 GPU 配置
      webgl: true,
    },
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!isSameAllowedOrigin(url)) {
      openExternalSafely(url)
    }
    return { action: 'deny' }
  })

  win.webContents.on('will-navigate', (event, url) => {
    if (!isSameAllowedOrigin(url)) {
      event.preventDefault()
      openExternalSafely(url)
    }
  })

  win.once('ready-to-show', () => {
    win.show()
  })

  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })

  mainWindow = win
  await win.loadURL(targetUrl)
}

const hasSingleInstanceLock = app.requestSingleInstanceLock()
if (!hasSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.setName(APP_TITLE)

  app.whenReady().then(async () => {
    if (process.platform === 'darwin' && app.dock) {
      const dockIcon = loadAppIcon()
      if (dockIcon) {
        app.dock.setIcon(dockIcon)
      }
    }
    registerIpcHandlers()
    try {
      await createMainWindow()
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      dialog.showErrorBox('启动失败', message)
      await closeMediaServer()
      app.quit()
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        void createMainWindow().catch((err) => {
          const message = err instanceof Error ? err.message : String(err)
          dialog.showErrorBox('窗口创建失败', message)
        })
      }
    })
  })

  app.on('before-quit', () => {
    void closeMediaServer()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })
}
