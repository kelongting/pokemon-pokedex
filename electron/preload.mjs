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
  windowControl: (action) => {
    if (action === 'minimize' || action === 'maximize' || action === 'close') {
      ipcRenderer.send('window:control', action)
    }
  },
})
