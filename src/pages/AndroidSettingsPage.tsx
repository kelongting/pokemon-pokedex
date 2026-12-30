import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArchiveRestore,
  CheckCircle2,
  ChevronDown,
  Copy,
  Database,
  FolderArchive,
  Gamepad2,
  HardDrive,
  Info,
  Moon,
  Palette,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react'
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog'
import { toast } from '@/components/liquid-glass/glass-toast'
import { OPEN_SKIN_GALLERY_EVENT } from '@/components/PokedexFrame'
import { GAME_VERSIONS, type GameVersionInfo } from '@/data/gameVersions'
import { useTheme } from '@/hooks/useTheme'
import {
  clearAndroidMediaPack,
  copyTextSafely,
  getAndroidCacheStats,
  getAndroidDeviceInfo,
  getAndroidMediaPackStats,
  subscribeAndroidMediaPackProgress,
  type AndroidDeviceInfo,
  type AndroidPickMediaPackResult,
} from '@/lib/androidNative'
import { setAndroidHdLiquidGlass, useAndroidPrefs } from '@/lib/androidPrefs'
import { OPEN_BACKUP_DIALOG_EVENT } from '@/lib/backupManager'
import { useGameContext } from '@/lib/gameContext'
import {
  cancelAndroidMediaPackImport,
  clearLocalCache,
  clearMediaPack,
  formatBytes,
  getAndroidMediaPackImportStatus,
  getCacheStats,
  getMediaPackStats,
  pickMediaPackViaAndroid,
  startAndroidMediaPackImport,
  syncAndroidMediaPackVersion,
} from '@/lib/mediaCache'
import { isAndroidApp } from '@/lib/platform'
import { getSkinDefinition } from '@/lib/skins'
import { getGenLabel } from '@/lib/typeColors'
import type { CacheStats, MediaPackImportProgress, MediaPackStats } from '@/types/pokemon'

const MAX_ONLINE_CACHE_BYTES = 419_430_400 // 400 MiB

const VERSIONS_BY_GEN: ReadonlyArray<{ gen: number; versions: GameVersionInfo[] }> = [
  9, 8, 7, 6, 5, 4, 3, 2, 1,
].map((gen) => ({
  gen,
  versions: GAME_VERSIONS.filter((v) => v.gen === gen),
}))

const MEDIA_PACK_ERROR_HINTS: Readonly<Record<string, string>> = {
  UNSEEKABLE_URI: '该文件来源无法随机读取（常见于部分云盘或中转应用）。请先将 .zip 图包保存到手机本地「下载」目录后重新选择。',
  CORRUPT_ZIP: '所选文件不是有效的 ZIP 压缩包或文件已损坏，请重新下载后重试。',
  NO_VALID_ENTRIES: '未在该压缩包中检测到受支持的宝可梦图片、道具、地点图集或叫声条目，请确认选择了正确的离线图包。',
  INSUFFICIENT_SPACE: '设备内部可用存储空间不足（需满足预计解压大小并保留至少 300 MB 系统安全余量），请清理空间后再导入。',
  PERMISSION_DENIED: '没有读取所选文件的权限，请重新通过系统文件选择器授权选取。',
  READ_FAILED: '读取所选压缩包失败，请确认文件完整且位于手机本地存储中。',
}

function getImportPhaseLabel(phase: MediaPackImportProgress['phase']): string {
  switch (phase) {
    case 'uploading':
      return '正在准备图包…'
    case 'scanning':
      return '正在扫描图包目录…'
    case 'importing':
      return '正在前台导入离线图包…'
    case 'finalizing':
      return '正在校验并写入单容器索引…'
    case 'done':
      return '离线图包导入完成'
    case 'canceled':
      return '已取消导入（旧图包已安全保留）'
    case 'error':
      return '离线图包导入失败'
    default:
      return '等待操作'
  }
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('zh-CN', { hour12: false })
}

export function AndroidSettingsPage() {
  const android = isAndroidApp()
  const { isDark, skin, setSkin, getPreferredSkinForPolarity, dialogOptics } = useTheme()
  const { selectedVersionId, versionInfo, setSelectedGameVersion } = useGameContext()
  const { hdLiquidGlass } = useAndroidPrefs()

  const [packStats, setPackStats] = useState<
    (MediaPackStats & { availableBytes?: number; packVersion?: number }) | null
  >(null)
  const [cacheStats, setCacheStats] = useState<(CacheStats & { maxBytes?: number }) | null>(null)
  const [deviceInfo, setDeviceInfo] = useState<AndroidDeviceInfo | null>(null)
  const [loadingStats, setLoadingStats] = useState(true)

  const [pickingPack, setPickingPack] = useState(false)
  const [pickedPreview, setPickedPreview] = useState<AndroidPickMediaPackResult | null>(null)
  const [replaceConfirmOpen, setReplaceConfirmOpen] = useState(false)
  const [removeConfirmOpen, setRemoveConfirmOpen] = useState(false)
  const [removeLocationsConfirmOpen, setRemoveLocationsConfirmOpen] = useState(false)

  const [importProgress, setImportProgress] = useState<MediaPackImportProgress | null>(null)
  const [cancelingImport, setCancelingImport] = useState(false)
  const [removingPack, setRemovingPack] = useState(false)
  const [removingLocations, setRemovingLocations] = useState(false)
  const [clearingCache, setClearingCache] = useState(false)
  const lastTerminalPhaseRef = useRef<string | null>(null)

  const isImporting = Boolean(
    importProgress?.importing ||
      importProgress?.phase === 'scanning' ||
      importProgress?.phase === 'importing' ||
      importProgress?.phase === 'finalizing' ||
      importProgress?.phase === 'uploading',
  )

  const refreshAllStats = useCallback(async () => {
    setLoadingStats(true)
    try {
      const [pStats, cStats, dInfo] = await Promise.all([
        android ? getAndroidMediaPackStats() : getMediaPackStats(),
        android ? getAndroidCacheStats() : getCacheStats(),
        android ? getAndroidDeviceInfo() : Promise.resolve(null),
      ])
      setPackStats(pStats)
      setCacheStats(cStats)
      setDeviceInfo(dInfo)
    } catch {
      // 保持已有显示，避免页面报错中断
    } finally {
      setLoadingStats(false)
    }
  }, [android])

  const syncImportStatus = useCallback(async () => {
    if (!android) return
    try {
      const status = await getAndroidMediaPackImportStatus()
      if (status.phase && status.phase !== 'idle') {
        setImportProgress(status)
        if (!status.importing && (status.phase === 'done' || status.phase === 'canceled')) {
          void refreshAllStats()
        }
      } else {
        setImportProgress((prev) => (prev?.importing ? null : prev))
      }
    } catch {
      // 静默忽略重连查询失败
    }
  }, [android, refreshAllStats])

  // 页面挂载：加载统计 + 自动重连后台前台服务导入进度
  useEffect(() => {
    void refreshAllStats()
    void syncImportStatus()
  }, [refreshAllStats, syncImportStatus])

  // 监听原生导入实时进度 + 切回前台自动重连进度
  useEffect(() => {
    if (!android) return
    const unsubProgress = subscribeAndroidMediaPackProgress((progress) => {
      setImportProgress(progress)
      const terminalKey = `${progress.taskId ?? ''}:${progress.phase}:${progress.updatedAt ?? ''}`
      if (!progress.importing && progress.phase === 'done' && lastTerminalPhaseRef.current !== terminalKey) {
        lastTerminalPhaseRef.current = terminalKey
        setPickedPreview(null)
        setCancelingImport(false)
        void refreshAllStats()
        toast.success('离线图包导入成功', {
          description: `已导入 ${progress.imported} 个资源文件（跳过 ${progress.skipped} 个）。`,
        })
      } else if (
        !progress.importing &&
        progress.phase === 'error' &&
        lastTerminalPhaseRef.current !== terminalKey
      ) {
        lastTerminalPhaseRef.current = terminalKey
        setCancelingImport(false)
        toast.error('离线图包导入失败', {
          description: progress.error || '导入过程中发生异常，旧图包未受影响。',
        })
      } else if (
        !progress.importing &&
        progress.phase === 'canceled' &&
        lastTerminalPhaseRef.current !== terminalKey
      ) {
        lastTerminalPhaseRef.current = terminalKey
        setCancelingImport(false)
        toast.info('已取消离线图包导入', {
          description: '临时文件已清理，原有离线图包完好保留。',
        })
      }
    })

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void syncImportStatus()
        void refreshAllStats()
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      unsubProgress()
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [android, refreshAllStats, syncImportStatus])

  const handlePickPack = async () => {
    if (!android) {
      toast.info('请在安卓客户端中使用系统文件选择器导入单容器离线图包')
      return
    }
    if (pickingPack || isImporting) return
    setPickingPack(true)
    try {
      const res = await pickMediaPackViaAndroid()
      if (res.canceled) return
      setPickedPreview(res)
      if (res.error || res.errorCode) {
        const hint = (res.errorCode && MEDIA_PACK_ERROR_HINTS[res.errorCode]) || res.error
        toast.error('图包预检未通过', { description: hint })
      } else if (res.hasSpace === false) {
        toast.error('可用空间不足', { description: MEDIA_PACK_ERROR_HINTS.INSUFFICIENT_SPACE })
      }
    } catch (err) {
      toast.error('无法打开文件选择器', {
        description: err instanceof Error ? err.message : '请稍后重试',
      })
    } finally {
      setPickingPack(false)
    }
  }

  const executeStartImport = async () => {
    if (!pickedPreview?.uri || isImporting) return
    setReplaceConfirmOpen(false)
    lastTerminalPhaseRef.current = null
    setCancelingImport(false)
    setImportProgress({
      importing: true,
      phase: 'scanning',
      processed: 0,
      total: pickedPreview.validEntryCount ?? pickedPreview.entryCount ?? 0,
      imported: 0,
      skipped: 0,
      bytesWritten: 0,
      currentFile: pickedPreview.displayName ?? '',
      error: null,
    })
    try {
      await startAndroidMediaPackImport(pickedPreview.uri, pickedPreview.displayName)
      toast.info('已启动后台前台导入服务', {
        description: '导入期间请保持电量充足；切到其他应用后再返回会自动续接进度。',
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : '启动导入服务失败'
      setImportProgress({
        importing: false,
        phase: 'error',
        processed: 0,
        total: 0,
        imported: 0,
        skipped: 0,
        bytesWritten: 0,
        currentFile: '',
        error: msg,
      })
      toast.error('无法启动导入', { description: msg })
    }
  }

  const handleRequestStartImport = () => {
    if (!pickedPreview?.uri || isImporting) return
    if (pickedPreview.error || pickedPreview.errorCode || pickedPreview.hasSpace === false) return
    if (packStats?.hasPack) {
      setReplaceConfirmOpen(true)
      return
    }
    void executeStartImport()
  }

  const handleCancelImport = async () => {
    if (!isImporting || cancelingImport) return
    setCancelingImport(true)
    try {
      const res = await cancelAndroidMediaPackImport()
      if (!res.canceled) {
        setCancelingImport(false)
      }
    } catch {
      setCancelingImport(false)
    }
  }

  const handleConfirmRemovePack = async () => {
    if (removingPack || removingLocations || isImporting) return
    setRemovingPack(true)
    try {
      const next = await clearMediaPack()
      setPackStats((prev) => ({
        ...next,
        availableBytes: prev?.availableBytes,
      }))
      setImportProgress(null)
      setPickedPreview(null)
      setRemoveConfirmOpen(false)
      void refreshAllStats()
      toast.success('已移除离线图片包', {
        description: '在线按需缓存完好保留；断网时仅已缓存的资源可继续显示。',
      })
    } catch (err) {
      toast.error('移除离线图片包失败', {
        description: err instanceof Error ? err.message : '请稍后重试',
      })
    } finally {
      setRemovingPack(false)
    }
  }

  const handleConfirmRemoveLocationsPack = async () => {
    if (removingLocations || removingPack || isImporting) return
    setRemovingLocations(true)
    try {
      const next = await clearAndroidMediaPack('locations')
      syncAndroidMediaPackVersion(next.packVersion)
      setPackStats((prev) => ({
        ...next,
        availableBytes: prev?.availableBytes,
      }))
      setRemoveLocationsConfirmOpen(false)
      void refreshAllStats()
      toast.success('已移除地点增强扩展包', {
        description: coreSlot
          ? '核心主图包完好保留，未受任何影响。'
          : '已释放地点扩展包存储空间。',
      })
    } catch (err) {
      toast.error('移除地点扩展包失败', {
        description: err instanceof Error ? err.message : '请稍后重试',
      })
    } finally {
      setRemovingLocations(false)
    }
  }

  const handleClearCache = async () => {
    if (clearingCache || isImporting) return
    setClearingCache(true)
    try {
      const next = await clearLocalCache()
      setCacheStats((prev) => ({
        ...next,
        maxBytes: prev?.maxBytes ?? MAX_ONLINE_CACHE_BYTES,
      }))
      toast.success('在线按需缓存已清空', {
        description: '已导入的离线图片包完好保留，不受影响。',
      })
    } catch (err) {
      toast.error('清空在线缓存失败', {
        description: err instanceof Error ? err.message : '请稍后重试',
      })
    } finally {
      setClearingCache(false)
    }
  }

  const handleToggleHdGlass = () => {
    const next = !hdLiquidGlass
    setAndroidHdLiquidGlass(next)
    toast.info(next ? '已开启高清液态玻璃（实验性）' : '已切回轻量光学材质', {
      description: next
        ? '已启用 WebGL2 实时折射渲染（支持切后台自动恢复），如遇耗电或掉帧可随时关闭。'
        : '已关闭 WebGL2 渲染与列表高斯模糊，提供最高滚动帧率与更低功耗。',
    })
  }

  const handleCopyDiagnostics = async () => {
    const lines = [
      `应用版本：${deviceInfo ? `${deviceInfo.appVersion} (${deviceInfo.versionCode})` : '非原生环境'}`,
      `应用包名：${deviceInfo?.packageName ?? '—'}`,
      `构建模式：${deviceInfo ? (deviceInfo.isDebug ? 'Debug' : 'Release') : 'Web'}`,
      `Android API：${deviceInfo?.androidSdkInt ?? '—'}`,
      `WebView：${deviceInfo ? `${deviceInfo.webViewVersion} (Chromium ${deviceInfo.webViewMajor}) · ${deviceInfo.webViewPackage}` : navigator.userAgent}`,
      `可用空间：${
        deviceInfo
          ? `${formatBytes(deviceInfo.availableInternalBytes)} / ${formatBytes(deviceInfo.totalInternalBytes)}`
          : '—'
      }`,
      `玻璃模式：${hdLiquidGlass ? '高清液态玻璃（实验性）' : '轻量光学材质（默认）'}`,
      `当前皮肤：${skin.name} (${skin.id})`,
      `离线图包：${packStats?.hasPack ? `${packStats.packName || '已导入'} (${packStats.fileCount} 项 / ${formatBytes(packStats.totalBytes)})` : '未导入'}`,
      ...(coreSlot
        ? [`核心主图包：${coreSlot.packName || '核心主包'} (${coreSlot.fileCount} 项 / ${formatBytes(coreSlot.totalBytes)})`]
        : []),
      ...(locationsSlot
        ? [`地点扩展包：${locationsSlot.packName || '地点扩展包'} (${locationsSlot.fileCount} 项 / ${formatBytes(locationsSlot.totalBytes)})`]
        : []),
      `在线缓存：${cacheStats ? `${cacheStats.fileCount} 项 / ${formatBytes(cacheStats.totalBytes)}` : '—'}`,
    ]
    const ok = await copyTextSafely(lines.join('\n'), '图鉴诊断信息')
    if (ok) {
      toast.success('已复制设备诊断信息')
    } else {
      toast.error('复制失败，请稍后重试')
    }
  }

  const availableSpaceBytes = useMemo(() => {
    if (typeof packStats?.availableBytes === 'number' && packStats.availableBytes > 0) {
      return packStats.availableBytes
    }
    if (typeof deviceInfo?.availableInternalBytes === 'number' && deviceInfo.availableInternalBytes > 0) {
      return deviceInfo.availableInternalBytes
    }
    return null
  }, [packStats?.availableBytes, deviceInfo?.availableInternalBytes])

  const coreSlot = useMemo(() => {
    const slot = packStats?.slots?.core
    if (!slot || (slot.fileCount <= 0 && slot.totalBytes <= 0)) return null
    return slot
  }, [packStats?.slots?.core])

  const locationsSlot = useMemo(() => {
    const slot = packStats?.slots?.locations
    if (!slot || (slot.fileCount <= 0 && slot.totalBytes <= 0)) return null
    return slot
  }, [packStats?.slots?.locations])

  const hasCoreSlot = Boolean(coreSlot)
  const hasLocationsSlot = Boolean(locationsSlot)
  const isDualSlotActive = hasCoreSlot && hasLocationsSlot
  const isIncrementalLocationsPick = pickedPreview?.detectedSlot === 'locations' && hasCoreSlot

  const packLocationAssetCounts = useMemo(() => {
    const fromVarMap = packStats?.variants?.['location-map']
    const fromVarScene = packStats?.variants?.['location-scene']
    const mapCount =
      typeof fromVarMap === 'number' && fromVarMap > 0
        ? fromVarMap
        : typeof packStats?.lastManifest?.locationMapAssetCount === 'number' &&
            packStats.lastManifest.locationMapAssetCount > 0
          ? packStats.lastManifest.locationMapAssetCount
          : 0
    const sceneCount =
      typeof fromVarScene === 'number' && fromVarScene > 0
        ? fromVarScene
        : typeof packStats?.lastManifest?.locationSceneAssetCount === 'number' &&
            packStats.lastManifest.locationSceneAssetCount > 0
          ? packStats.lastManifest.locationSceneAssetCount
          : 0
    return { mapCount, sceneCount, total: mapCount + sceneCount }
  }, [packStats])

  const cacheMaxBytes = cacheStats?.maxBytes || MAX_ONLINE_CACHE_BYTES
  const cachePercent = Math.min(
    100,
    Math.round(((cacheStats?.totalBytes ?? 0) / Math.max(1, cacheMaxBytes)) * 100),
  )

  const progressPercent =
    importProgress && importProgress.total > 0
      ? Math.min(100, Math.round((importProgress.processed / importProgress.total) * 100))
      : importProgress?.phase === 'done'
        ? 100
        : 0

  const previewErrorText = useMemo(() => {
    if (!pickedPreview) return null
    if (pickedPreview.errorCode && MEDIA_PACK_ERROR_HINTS[pickedPreview.errorCode]) {
      return MEDIA_PACK_ERROR_HINTS[pickedPreview.errorCode]
    }
    if (pickedPreview.error) return pickedPreview.error
    if (pickedPreview.hasSpace === false) return MEDIA_PACK_ERROR_HINTS.INSUFFICIENT_SPACE
    return null
  }, [pickedPreview])

  const canStartPickedImport = Boolean(
    pickedPreview && !pickedPreview.canceled && pickedPreview.uri && !previewErrorText && !isImporting,
  )

  const nextPolaritySkin = getSkinDefinition(getPreferredSkinForPolarity(isDark ? 'light' : 'dark'))

  return (
    <div className={`flex flex-col ${android ? 'gap-2.5' : 'gap-4'}`}>
      {android ? (
        <div className="flex items-center justify-between gap-2 px-0.5 text-xs">
          <span className="truncate font-medium text-[var(--dex-text-muted)]">
            离线资源、存档备份、皮肤外观与渲染性能
          </span>
          <button
            type="button"
            onClick={() => void refreshAllStats()}
            disabled={loadingStats}
            aria-label="刷新存储与设备状态"
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 text-[11px] font-semibold whitespace-nowrap text-[var(--dex-text)] active:scale-95 disabled:opacity-50"
          >
            <RefreshCw className={`size-3.5 ${loadingStats ? 'animate-spin' : ''}`} />
            <span>刷新</span>
          </button>
        </div>
      ) : (
        <header className="flex items-center justify-between gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4">
          <div>
            <h1 className="text-lg font-extrabold tracking-tight text-[var(--dex-text)]">
              应用设置与离线资源
            </h1>
            <p className="mt-0.5 text-xs text-[var(--dex-text-muted)]">
              管理单容器离线图包、在线缓存、存档备份、外观皮肤与渲染模式
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refreshAllStats()}
            disabled={loadingStats}
            aria-label="刷新存储与设备状态"
            className="inline-flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] active:scale-95 disabled:opacity-50"
          >
            <RefreshCw className={`size-4 ${loadingStats ? 'animate-spin' : ''}`} />
          </button>
        </header>
      )}

      {/* 区块 1：离线资源管理（单容器图包预检 + 前台服务导入 + 重连 + 移除二次确认） */}
      <section
        id="offline-pack"
        aria-label="离线资源管理"
        className={`flex flex-col border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] ${
          android ? 'gap-2.5 rounded-2xl p-3' : 'gap-3 rounded-3xl p-4'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="grid size-9 place-items-center rounded-xl bg-sky-500/14 text-sky-700 dark:bg-sky-400/20 dark:text-sky-200">
              <FolderArchive className="size-5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-[var(--dex-text)]">离线资源管理（双槽位图包）</h2>
              <p className="text-[11px] text-[var(--dex-text-muted)]">
                无网络环境下本地零延迟加载立绘、道具、地点图集与叫声，支持主包与地点扩展包独立共存
              </p>
            </div>
          </div>
          <span
            className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
              packStats?.hasPack
                ? 'bg-emerald-500/15 text-emerald-800 dark:bg-emerald-400/20 dark:text-emerald-200'
                : 'bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
            }`}
          >
            {loadingStats ? '读取中…' : packStats?.hasPack ? '已导入' : '未导入'}
          </span>
        </div>

        {/* O(1) 图包统计与设备可用空间 */}
        <div className="grid grid-cols-2 gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/65 p-3 text-xs">
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] text-[var(--dex-text-muted)]">当前图包</span>
            <span className="truncate font-semibold text-[var(--dex-text)]">
              {packStats?.hasPack ? packStats.packName || '离线图包' : '尚未导入'}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] text-[var(--dex-text-muted)]">已导入资源 / 占用</span>
            <span className="lg-num font-semibold text-[var(--dex-text)]">
              {packStats?.hasPack
                ? `${packStats.fileCount.toLocaleString('zh-CN')} 项 · ${formatBytes(packStats.totalBytes)}`
                : '0 项 · 0 B'}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] text-[var(--dex-text-muted)]">导入时间</span>
            <span className="lg-num font-medium text-[var(--dex-text)]">
              {formatDateTime(packStats?.importedAt)}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] text-[var(--dex-text-muted)]">设备可用存储空间</span>
            <span className="lg-num font-semibold text-sky-700 dark:text-sky-300">
              {availableSpaceBytes !== null ? formatBytes(availableSpaceBytes) : '待检测'}
            </span>
          </div>
          {packStats?.hasPack && packLocationAssetCounts.total > 0 && (
            <div className="col-span-2 flex flex-wrap items-center justify-between gap-1 border-t border-[var(--dex-border)]/70 pt-2">
              <span className="text-[11px] text-[var(--dex-text-muted)]">地点图集</span>
              <span className="lg-num font-semibold text-teal-700 dark:text-teal-300">
                地点原版定位图 {packLocationAssetCounts.mapCount.toLocaleString('zh-CN')} 张 · 地点游戏实景图{' '}
                {packLocationAssetCounts.sceneCount.toLocaleString('zh-CN')} 张
              </span>
            </div>
          )}
        </div>

        {/* 双槽位独立明细（核心主图包 + 地点增强扩展包） */}
        {packStats?.hasPack && (hasCoreSlot || hasLocationsSlot) && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex flex-col gap-1 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[var(--dex-text)]">核心主图包</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    hasCoreSlot
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]'
                  }`}
                >
                  {hasCoreSlot ? '已挂载' : '未导入'}
                </span>
              </div>
              {coreSlot ? (
                <>
                  <span className="truncate text-[11px] font-medium text-[var(--dex-text)]">
                    {coreSlot.packName || '核心主图包'}
                  </span>
                  <span className="lg-num text-[11px] text-[var(--dex-text-muted)]">
                    {coreSlot.fileCount.toLocaleString('zh-CN')} 项 · {formatBytes(coreSlot.totalBytes)}
                  </span>
                  <span className="lg-num text-[10px] text-[var(--dex-text-muted)]">
                    导入于 {formatDateTime(coreSlot.importedAt)}
                  </span>
                </>
              ) : (
                <span className="text-[11px] text-[var(--dex-text-muted)]">
                  暂未导入核心主图包，可随时导入并与地点扩展包共存。
                </span>
              )}
            </div>

            <div className="flex flex-col gap-1 rounded-2xl border border-teal-500/35 bg-teal-500/6 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[var(--dex-text)]">地点增强扩展包</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    hasLocationsSlot
                      ? 'bg-teal-500/20 text-teal-800 dark:text-teal-200'
                      : 'bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]'
                  }`}
                >
                  {hasLocationsSlot ? '独立槽位' : '未挂载'}
                </span>
              </div>
              {locationsSlot ? (
                <>
                  <span className="truncate text-[11px] font-medium text-[var(--dex-text)]">
                    {locationsSlot.packName || '地点增强扩展包'}
                  </span>
                  <span className="lg-num text-[11px] text-[var(--dex-text-muted)]">
                    {locationsSlot.fileCount.toLocaleString('zh-CN')} 项 ·{' '}
                    {formatBytes(locationsSlot.totalBytes)}
                  </span>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-1.5">
                    <span className="lg-num text-[10px] text-[var(--dex-text-muted)]">
                      {formatDateTime(locationsSlot.importedAt)}
                    </span>
                    <button
                      type="button"
                      disabled={isImporting || removingPack || removingLocations}
                      onClick={() => setRemoveLocationsConfirmOpen(true)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-rose-400/60 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-700 active:scale-[0.98] disabled:opacity-50 dark:border-rose-500/45 dark:text-rose-300"
                    >
                      <Trash2 className="size-3" />
                      <span>{removingLocations ? '移除中…' : '移除地点扩展包'}</span>
                    </button>
                  </div>
                </>
              ) : (
                <span className="text-[11px] text-[var(--dex-text-muted)]">
                  可独立导入地点定位动图与实景扩展包，不会覆盖核心主图包。
                </span>
              )}
            </div>
          </div>
        )}

        {/* 预检结果卡片 */}
        {pickedPreview && !pickedPreview.canceled && (
          <div
            className={`flex flex-col gap-2.5 rounded-2xl border p-3.5 text-xs ${
              previewErrorText
                ? 'border-rose-400/70 bg-rose-50/85 text-rose-950 dark:border-rose-500/50 dark:bg-rose-950/40 dark:text-rose-100'
                : 'border-sky-400/70 bg-sky-50/85 text-sky-950 dark:border-sky-500/45 dark:bg-sky-950/40 dark:text-sky-100'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5 font-bold">
                {previewErrorText ? (
                  <ShieldAlert className="size-4 shrink-0 text-rose-600 dark:text-rose-400" />
                ) : (
                  <CheckCircle2 className="size-4 shrink-0 text-sky-600 dark:text-sky-400" />
                )}
                <span className="truncate">
                  {previewErrorText ? '图包预检异常' : '图包预检通过，准备导入'}
                </span>
              </div>
              {!isImporting && (
                <button
                  type="button"
                  onClick={() => setPickedPreview(null)}
                  aria-label="关闭预检卡片"
                  className="-m-1 flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full opacity-75 active:opacity-100"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>

            {pickedPreview.displayName && (
              <p className="break-all font-semibold">{pickedPreview.displayName}</p>
            )}

            {!previewErrorText && isIncrementalLocationsPick && (
              <div className="flex items-start gap-2 rounded-xl border border-teal-500/50 bg-teal-500/12 px-2.5 py-2 text-[11px] font-semibold text-teal-900 dark:border-teal-400/45 dark:bg-teal-950/55 dark:text-teal-100">
                <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-teal-600 dark:text-teal-300" />
                <span>检测到独立地点扩展包，将增量挂载至独立槽位，不会覆盖现有主图包</span>
              </div>
            )}

            {!previewErrorText &&
              pickedPreview.detectedSlot === 'locations' &&
              !hasCoreSlot && (
                <div className="flex items-start gap-2 rounded-xl border border-teal-500/40 bg-teal-500/8 px-2.5 py-1.5 text-[11px] font-medium text-teal-900 dark:text-teal-200">
                  <Info className="mt-0.5 size-3.5 shrink-0 text-teal-600 dark:text-teal-300" />
                  <span>识别槽位：地点增强扩展包（独立槽位）。后续导入核心主图包可与之共存。</span>
                </div>
              )}

            {!previewErrorText &&
              pickedPreview.detectedSlot === 'core' &&
              hasLocationsSlot && (
                <div className="flex items-start gap-2 rounded-xl border border-sky-500/40 bg-sky-500/8 px-2.5 py-1.5 text-[11px] font-medium text-sky-900 dark:text-sky-200">
                  <Info className="mt-0.5 size-3.5 shrink-0 text-sky-600 dark:text-sky-300" />
                  <span>识别槽位：核心主图包。若新主包已自带地点图集，导入完成后会自动清理旧冗余扩展槽。</span>
                </div>
              )}

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              {typeof pickedPreview.fileSize === 'number' && pickedPreview.fileSize > 0 && (
                <div>
                  <span className="opacity-75">压缩包体积：</span>
                  <strong className="lg-num">{formatBytes(pickedPreview.fileSize)}</strong>
                </div>
              )}
              {typeof pickedPreview.validEntryCount === 'number' && (
                <div>
                  <span className="opacity-75">有效媒体条目：</span>
                  <strong className="lg-num">
                    {pickedPreview.validEntryCount.toLocaleString('zh-CN')}
                    {typeof pickedPreview.entryCount === 'number'
                      ? ` / ${pickedPreview.entryCount.toLocaleString('zh-CN')}`
                      : ''}
                  </strong>
                </div>
              )}
              {typeof pickedPreview.estimatedBytes === 'number' && (
                <div>
                  <span className="opacity-75">预计占用空间：</span>
                  <strong className="lg-num">{formatBytes(pickedPreview.estimatedBytes)}</strong>
                </div>
              )}
              {typeof pickedPreview.requiredBytes === 'number' && (
                <div>
                  <span className="opacity-75">最低需要空间：</span>
                  <strong className="lg-num">{formatBytes(pickedPreview.requiredBytes)}</strong>
                </div>
              )}
              {typeof pickedPreview.availableBytes === 'number' && (
                <div className="col-span-2">
                  <span className="opacity-75">当前设备可用：</span>
                  <strong className="lg-num">{formatBytes(pickedPreview.availableBytes)}</strong>
                  <span className="ml-1.5 opacity-75">
                    {pickedPreview.hasSpace === false ? '（空间不足）' : '（空间充足，含 300 MB 余量）'}
                  </span>
                </div>
              )}
            </div>

            {previewErrorText ? (
              <p className="leading-relaxed font-medium">{previewErrorText}</p>
            ) : (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={!canStartPickedImport}
                  onClick={handleRequestStartImport}
                  className="inline-flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-[var(--dex-accent)] px-4 text-sm font-bold text-[var(--dex-accent-contrast)] active:scale-[0.99] disabled:opacity-50"
                >
                  <Upload className="size-4" />
                  <span>
                    {isIncrementalLocationsPick
                      ? '增量挂载地点扩展包'
                      : packStats?.hasPack
                        ? '替换现有图包并导入'
                        : '开始前台导入'}
                  </span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* 实时前台服务导入进度条 + 取消按钮 */}
        {importProgress && importProgress.phase !== 'idle' && (
          <div className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] p-3.5 text-xs">
            <div className="flex items-center justify-between gap-2 font-semibold text-[var(--dex-text)]">
              <span>{getImportPhaseLabel(importProgress.phase)}</span>
              <span className="lg-num">{progressPercent}%</span>
            </div>
            <div
              className="h-2.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/12"
              role="progressbar"
              aria-label="离线图包导入进度"
              aria-valuenow={progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className={`h-full rounded-full transition-[width] duration-200 ${
                  importProgress.phase === 'error'
                    ? 'bg-rose-500'
                    : importProgress.phase === 'canceled'
                      ? 'bg-amber-500'
                      : importProgress.phase === 'done'
                        ? 'bg-emerald-500'
                        : 'bg-sky-500'
                }`}
                style={{
                  width: `${Math.max(
                    isImporting && progressPercent < 8 ? 8 : 0,
                    progressPercent,
                  )}%`,
                }}
              />
            </div>
            <div className="lg-num flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--dex-text-muted)]">
              <span>
                已处理 {importProgress.processed.toLocaleString('zh-CN')}
                {importProgress.total > 0 ? ` / ${importProgress.total.toLocaleString('zh-CN')}` : ''} ·
                成功 {importProgress.imported.toLocaleString('zh-CN')} · 跳过{' '}
                {importProgress.skipped.toLocaleString('zh-CN')}
              </span>
              <span>已写 {formatBytes(importProgress.bytesWritten)}</span>
            </div>
            {importProgress.currentFile && isImporting && (
              <p className="truncate font-mono text-[10px] text-[var(--dex-text-muted)]">
                正在处理：{importProgress.currentFile}
              </p>
            )}
            {importProgress.error && (
              <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                {importProgress.error}
              </p>
            )}
            {isImporting && (
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  disabled={cancelingImport}
                  onClick={() => void handleCancelImport()}
                  className="inline-flex min-h-12 cursor-pointer items-center gap-1.5 rounded-2xl border border-rose-400/70 bg-rose-500/10 px-4 text-xs font-bold text-rose-700 active:scale-[0.98] disabled:opacity-50 dark:border-rose-500/50 dark:text-rose-300"
                >
                  <XCircle className="size-4" />
                  <span>{cancelingImport ? '正在安全取消…' : '取消本次导入'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* 主操作按钮 */}
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={pickingPack || isImporting}
            onClick={() => void handlePickPack()}
            className="inline-flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-sky-600 px-4 text-sm font-bold text-white shadow-xs active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Upload className="size-4" />
            <span>
              {pickingPack
                ? '正在预检压缩包…'
                : isImporting
                  ? '导入进行中…'
                  : packStats?.hasPack
                    ? '选择新离线图包 (.zip)'
                    : '选择离线图包 (.zip)'}
            </span>
          </button>

          {packStats?.hasPack && (
            <button
              type="button"
              disabled={isImporting || removingPack || removingLocations}
              onClick={() => setRemoveConfirmOpen(true)}
              className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-1.5 rounded-2xl border border-rose-400/60 bg-rose-500/10 px-4 text-sm font-semibold text-rose-700 active:scale-[0.99] disabled:opacity-50 dark:border-rose-500/45 dark:text-rose-300"
            >
              <Trash2 className="size-4" />
              <span>
                {removingPack ? '移除中…' : isDualSlotActive ? '移除全部离线包' : '移除离线包'}
              </span>
            </button>
          )}
        </div>
      </section>

      {/* 区块 2：400 MB 在线按需缓存 */}
      <section
        aria-label="在线按需缓存"
        className={`flex flex-col border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] ${
          android ? 'gap-2.5 rounded-2xl p-3' : 'gap-3 rounded-3xl p-4'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="grid size-9 place-items-center rounded-xl bg-amber-500/15 text-amber-800 dark:bg-amber-400/20 dark:text-amber-200">
              <Database className="size-5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-[var(--dex-text)]">在线按需缓存（上限 400 MB）</h2>
              <p className="text-[11px] text-[var(--dex-text-muted)]">
                按需缓存联网加载的立绘与叫声，超出上限自动 LRU 淘汰
              </p>
            </div>
          </div>
          <span className="lg-num shrink-0 text-xs font-bold text-[var(--dex-text)]">
            {cachePercent}%
          </span>
        </div>

        <div className="h-2 w-full overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/[0.1]">
          <div
            className="h-full rounded-full bg-amber-500 transition-[width] duration-300"
            style={{ width: `${cachePercent}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--dex-text-muted)]">
          <span className="lg-num">
            已缓存 <strong className="text-[var(--dex-text)]">{cacheStats?.fileCount ?? 0}</strong> 项 ·{' '}
            <strong className="text-[var(--dex-text)]">
              {formatBytes(cacheStats?.totalBytes ?? 0)}
            </strong>{' '}
            / {formatBytes(cacheMaxBytes)}
          </span>
          <button
            type="button"
            disabled={clearingCache || isImporting}
            onClick={() => void handleClearCache()}
            className="inline-flex min-h-12 cursor-pointer items-center gap-1.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-4 text-xs font-bold text-[var(--dex-text)] active:scale-[0.98] disabled:opacity-50"
          >
            <Trash2 className="size-3.5" />
            <span>{clearingCache ? '清空中…' : '清空在线缓存'}</span>
          </button>
        </div>
      </section>

      {/* 区块 3：备份、外观与游玩版本 */}
      <section
        aria-label="存档外观与游戏版本"
        className={`flex flex-col border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] ${
          android ? 'gap-2.5 rounded-2xl p-3' : 'gap-3 rounded-3xl p-4'
        }`}
      >
        <h2 className="text-sm font-bold text-[var(--dex-text)]">存档备份、外观与游玩版本</h2>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent(OPEN_BACKUP_DIALOG_EVENT))}
            className="flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 p-3 text-left active:scale-[0.99]"
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-teal-500/15 text-teal-700 dark:bg-teal-400/20 dark:text-teal-200">
              <ArchiveRestore className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold text-[var(--dex-text)]">
                全站存档备份与恢复
              </span>
              <span className="block truncate text-[11px] text-[var(--dex-text-muted)]">
                导出 JSON 备份或从文件恢复收集、队伍与战绩
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent(OPEN_SKIN_GALLERY_EVENT))}
            className="flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 p-3 text-left active:scale-[0.99]"
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-fuchsia-500/15 text-fuchsia-700 dark:bg-fuchsia-400/20 dark:text-fuchsia-200">
              <Palette className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className="text-sm font-bold text-[var(--dex-text)]">外观与皮肤工坊</span>
                <span className="rounded-full bg-[var(--dex-panel-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--dex-text-muted)]">
                  {skin.name}
                </span>
              </span>
              <span className="block truncate text-[11px] text-[var(--dex-text-muted)]">
                6 款高定主题皮肤与详情页属性氛围联动
              </span>
            </span>
          </button>
        </div>

        {/* 快速切换浅/深极性 */}
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 px-3.5 py-2.5">
          <div className="flex items-center gap-2.5">
            {isDark ? (
              <Sun className="size-4 text-amber-400" />
            ) : (
              <Moon className="size-4 text-indigo-500" />
            )}
            <div>
              <p className="text-xs font-bold text-[var(--dex-text)]">快速切换浅色 / 深色模式</p>
              <p className="text-[11px] text-[var(--dex-text-muted)]">
                当前「{skin.name}」 · 点击切换为「{nextPolaritySkin.name}」
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSkin(nextPolaritySkin.id)}
            className="inline-flex min-h-12 shrink-0 cursor-pointer items-center gap-1.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-4 text-xs font-bold text-[var(--dex-text)] active:scale-[0.98]"
          >
            {isDark ? '切换浅色' : '切换深色'}
          </button>
        </div>

        {/* 游玩版本切换 */}
        <div className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="android-settings-game-version"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--dex-text)]"
            >
              <Gamepad2
                className="size-4"
                style={versionInfo ? { color: versionInfo.accentColor } : undefined}
              />
              <span>当前游玩版本（全局联动地区图鉴与招式机）</span>
            </label>
            {versionInfo && (
              <button
                type="button"
                onClick={() => setSelectedGameVersion(null)}
                className="inline-flex min-h-9 cursor-pointer items-center rounded-full px-2.5 text-xs font-semibold text-rose-600 dark:text-rose-400"
              >
                清空
              </button>
            )}
          </div>
          <div className="relative flex items-center">
            <select
              id="android-settings-game-version"
              value={selectedVersionId ?? ''}
              onChange={(e) => setSelectedGameVersion(e.target.value || null)}
              className="h-12 w-full cursor-pointer appearance-none rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] pr-10 pl-3.5 text-sm font-semibold text-[var(--dex-text)] outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
            >
              <option value="">全部版本（不限地区图鉴）</option>
              {VERSIONS_BY_GEN.map(({ gen, versions }) => (
                <optgroup key={gen} label={getGenLabel(gen)}>
                  {versions.map((ver) => (
                    <option key={ver.id} value={ver.id}>
                      {ver.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <ChevronDown
              aria-hidden
              className="pointer-events-none absolute right-3.5 size-4 text-[var(--dex-text-muted)]"
            />
          </div>
        </div>
      </section>

      {/* 区块 4：渲染性能（高清液态玻璃实验性开关，独立本地偏好不写入全站备份） */}
      <section
        aria-label="渲染与视觉性能"
        className={`flex flex-col border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] ${
          android ? 'gap-2.5 rounded-2xl p-3' : 'gap-3 rounded-3xl p-4'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-indigo-500/14 text-indigo-700 dark:bg-indigo-400/20 dark:text-indigo-200">
              <Sparkles className="size-5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-[var(--dex-text)]">
                高清液态玻璃（实验性）
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-[var(--dex-text-muted)]">
                安卓端默认使用轻量光学材质以保证高帧率与低功耗。开启后将在支持 WebGL2 的设备上启用实时光学折射与弹簧物理效果（仅保存在本机，不写入存档备份）。
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={hdLiquidGlass}
            aria-label="切换高清液态玻璃实验性开关"
            onClick={handleToggleHdGlass}
            className={`relative mt-1 inline-flex h-12 min-w-[68px] shrink-0 cursor-pointer items-center justify-center rounded-2xl border px-3 text-xs font-bold transition-colors ${
              hdLiquidGlass
                ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
            }`}
          >
            {hdLiquidGlass ? '已开启' : '已关闭'}
          </button>
        </div>

        <div className="flex items-start gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 px-3 py-2 text-[11px] leading-relaxed text-[var(--dex-text-muted)]">
          <Info className="mt-0.5 size-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
          <span>
            当前渲染策略：
            <strong className="ml-1 text-[var(--dex-text)]">
              {!android
                ? '桌面/Web 标准液态玻璃'
                : hdLiquidGlass
                  ? '高清液态玻璃（WebGL2 实时折射 + 上下文恢复）'
                  : '轻量光学材质（零 WebGL2 / 零列表模糊）'}
            </strong>
          </span>
        </div>
      </section>

      {/* 区块 5：设备与 WebView 诊断信息 */}
      <section
        aria-label="设备与 WebView 诊断信息"
        className={`flex flex-col border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] ${
          android ? 'gap-2.5 rounded-2xl p-3' : 'gap-3 rounded-3xl p-4'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="grid size-9 place-items-center rounded-xl bg-slate-500/14 text-slate-700 dark:bg-slate-400/20 dark:text-slate-200">
              <Smartphone className="size-5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-[var(--dex-text)]">设备与 WebView 诊断信息</h2>
              <p className="text-[11px] text-[var(--dex-text-muted)]">
                用于排查离线存储空间、系统 WebView 版本与运行环境
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyDiagnostics()}
            className="inline-flex min-h-12 shrink-0 cursor-pointer items-center gap-1.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3.5 text-xs font-semibold text-[var(--dex-text)] active:scale-95"
          >
            <Copy className="size-3.5" />
            <span>复制</span>
          </button>
        </div>

        <dl className="divide-y divide-[var(--dex-border)]/70 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 px-3.5 text-xs">
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-[var(--dex-text-muted)]">应用版本</dt>
            <dd className="lg-num font-semibold text-[var(--dex-text)]">
              {deviceInfo
                ? `v${deviceInfo.appVersion} (build ${deviceInfo.versionCode}) · ${deviceInfo.isDebug ? 'Debug' : 'Release'}`
                : '网页 / 桌面预览环境'}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-[var(--dex-text-muted)]">应用包名</dt>
            <dd className="truncate font-mono text-[11px] text-[var(--dex-text)]">
              {deviceInfo?.packageName ?? '—'}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-[var(--dex-text-muted)]">Android 系统 API</dt>
            <dd className="lg-num font-semibold text-[var(--dex-text)]">
              {deviceInfo ? `API ${deviceInfo.androidSdkInt}` : '—'}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-[var(--dex-text-muted)]">系统 WebView 版本</dt>
            <dd className="lg-num text-right font-semibold text-[var(--dex-text)]">
              {deviceInfo
                ? `${deviceInfo.webViewVersion}（Chromium ${deviceInfo.webViewMajor}）`
                : '浏览器内核'}
            </dd>
          </div>
          {deviceInfo?.webViewPackage && (
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-[var(--dex-text-muted)]">WebView 包名</dt>
              <dd className="truncate font-mono text-[11px] text-[var(--dex-text)]">
                {deviceInfo.webViewPackage}
              </dd>
            </div>
          )}
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="inline-flex items-center gap-1 text-[var(--dex-text-muted)]">
              <HardDrive className="size-3.5" />
              <span>内部存储（可用 / 总计）</span>
            </dt>
            <dd className="lg-num font-semibold text-[var(--dex-text)]">
              {deviceInfo
                ? `${formatBytes(deviceInfo.availableInternalBytes)} / ${formatBytes(deviceInfo.totalInternalBytes)}`
                : '—'}
            </dd>
          </div>
        </dl>
      </section>

      {/* 替换现有离线图包 / 增量挂载地点扩展包二次确认弹窗 */}
      <GlassDialog alert open={replaceConfirmOpen} onOpenChange={setReplaceConfirmOpen}>
        <GlassDialogContent
          tint={isDark ? 0.88 : 0.96}
          optics={dialogOptics}
          className="text-[var(--dex-dialog-text)]"
        >
          <GlassDialogTitle className="flex items-center gap-2 text-[var(--dex-dialog-text)]">
            {isIncrementalLocationsPick ? (
              <CheckCircle2 className="size-5 shrink-0 text-teal-500" />
            ) : (
              <AlertTriangle className="size-5 shrink-0 text-amber-500" />
            )}
            <span>
              {isIncrementalLocationsPick ? '增量挂载地点扩展包？' : '替换现有离线图包？'}
            </span>
          </GlassDialogTitle>
          <GlassDialogDescription className="text-[var(--dex-dialog-text-muted)]">
            {isIncrementalLocationsPick ? (
              <>
                <strong className="block pb-1.5 text-teal-700 dark:text-teal-300">
                  检测到独立地点扩展包，将增量挂载至独立槽位，不会覆盖现有主图包。
                </strong>
                核心主图包「{coreSlot?.packName || '核心主包'}」（
                {coreSlot?.fileCount.toLocaleString('zh-CN') ?? 0} 项）将完好保留；
                {hasLocationsSlot
                  ? '旧的地点增强扩展包会在新包校验通过后原子替换，中途取消或失败不会丢失旧包。'
                  : '即将挂载新包「' + (pickedPreview?.displayName || '地点扩展包') + '」。'}
              </>
            ) : (
              <>
                当前已导入「{packStats?.packName || '离线图包'}」（{packStats?.fileCount ?? 0} 项）。
                开始导入新包「{pickedPreview?.displayName || '所选图包'}
                」后，旧图包将安全保留直到新包完整校验成功后再原子切换；中途取消或失败不会丢失旧包。
              </>
            )}
          </GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose>取消</GlassDialogClose>
            <GlassDialogClose variant="solid" onClick={() => void executeStartImport()}>
              {isIncrementalLocationsPick ? '确认增量挂载' : '确认替换并导入'}
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>

      {/* 移除独立地点扩展包二次确认弹窗（不影响核心主图包） */}
      <GlassDialog
        alert
        open={removeLocationsConfirmOpen}
        onOpenChange={setRemoveLocationsConfirmOpen}
        dismissible={!removingLocations}
      >
        <GlassDialogContent
          tint={isDark ? 0.88 : 0.96}
          optics={dialogOptics}
          className="text-[var(--dex-dialog-text)]"
        >
          <GlassDialogTitle className="flex items-center gap-2 text-[var(--dex-dialog-text)]">
            <AlertTriangle className="size-5 shrink-0 text-amber-500" />
            <span>确认移除地点增强扩展包？</span>
          </GlassDialogTitle>
          <GlassDialogDescription className="text-[var(--dex-dialog-text-muted)]">
            移除「{locationsSlot?.packName || '地点增强扩展包'}」后将释放{' '}
            {formatBytes(locationsSlot?.totalBytes ?? 0)} 空间。
            {hasCoreSlot
              ? `现有的核心主图包（${coreSlot?.fileCount.toLocaleString('zh-CN') ?? 0} 项）将完好保留，不受任何影响。`
              : '断网状态下地点定位动图与游戏实景图将回退为离线互动底图。'}
          </GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose disabled={removingLocations}>取消</GlassDialogClose>
            <GlassDialogClose
              variant="destructive"
              disabled={removingLocations}
              onClick={() => void handleConfirmRemoveLocationsPack()}
            >
              {removingLocations ? '正在移除…' : '仅移除地点扩展包'}
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>

      {/* 移除离线图包二次确认弹窗（US-06 必选） */}
      <GlassDialog
        alert
        open={removeConfirmOpen}
        onOpenChange={setRemoveConfirmOpen}
        dismissible={!removingPack}
      >
        <GlassDialogContent
          tint={isDark ? 0.88 : 0.96}
          optics={dialogOptics}
          className="text-[var(--dex-dialog-text)]"
        >
          <GlassDialogTitle className="flex items-center gap-2 text-[var(--dex-dialog-text)]">
            <AlertTriangle className="size-5 shrink-0 text-rose-500" />
            <span>
              {isDualSlotActive ? '确认移除全部离线图片包？' : '确认移除离线图片包？'}
            </span>
          </GlassDialogTitle>
          <GlassDialogDescription className="text-[var(--dex-dialog-text-muted)]">
            移除后将释放 {formatBytes(packStats?.totalBytes ?? 0)} 空间
            {isDualSlotActive ? '（同时移除核心主图包与地点增强扩展包）' : ''}
            ，但在断网状态下将无法离线加载图包内的立绘、道具图标、地点图集与宝可梦叫声（在线按需缓存不受影响，联网后会自动按需重新加载）。
          </GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose disabled={removingPack}>取消</GlassDialogClose>
            <GlassDialogClose
              variant="destructive"
              disabled={removingPack}
              onClick={() => void handleConfirmRemovePack()}
            >
              {removingPack ? '正在移除…' : isDualSlotActive ? '确认移除全部' : '确认移除'}
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </div>
  )
}

export default AndroidSettingsPage
