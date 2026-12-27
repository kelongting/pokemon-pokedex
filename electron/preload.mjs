import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  platform: process.platform,
  getCacheStats: () => ipcRenderer.invoke('cache:stats'),
  clearCache: () => ipcRenderer.invoke('cache:clear'),
  getMediaPackStats: () => ipcRenderer.invoke('media-pack:stats'),
  clearMediaPack: () => ipcRenderer.invoke('media-pack:clear'),
  pickAndImportMediaPack: () => ipcRenderer.invoke('media-pack:pick-and-import'),
  onMediaPackProgress: (listener) => {
    if (typeof listener !== 'function') {
      return () => {}
    }
    const handler = (_event, progress) => {
      listener(progress)
    }
    ipcRenderer.on('media-pack:progress', handler)
    return () => {
      ipcRenderer.removeListener('media-pack:progress', handler)
    }
  },
  syncAppearance: (payload) => {
    if (!payload || typeof payload !== 'object') return
    const { windowBgHex, polarity } = payload
    if (
      typeof windowBgHex === 'string' &&
      /^#[0-9a-fA-F]{6}$/.test(windowBgHex) &&
      (polarity === 'light' || polarity === 'dark')
    ) {
      ipcRenderer.send('appearance:sync', { windowBgHex, polarity })
    }
  },
  windowControl: (action) => {
    if (action === 'minimize' || action === 'maximize' || action === 'close') {
      ipcRenderer.send('window:control', action)
    }
  },
})
