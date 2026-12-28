package com.pokedex.liquidglass

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import java.io.FileInputStream
import java.util.concurrent.Executors

/**
 * 离线图包导入前台服务（FOREGROUND_SERVICE_TYPE_DATA_SYNC）：
 * - 实时通知栏进度与一键取消按钮
 * - 申请 PARTIAL_WAKE_LOCK 防止锁屏中断
 * - 独立工作线程流式写入单容器并在完成/失败/取消后释放全部资源
 */
class MediaPackImportService : Service() {
    private val worker = Executors.newSingleThreadExecutor { r ->
        Thread(r, "pokedex-pack-import-worker")
    }

    private var wakeLock: PowerManager.WakeLock? = null
    private var lastNotifyAt = 0L

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        ensureNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action
        val runtime = PokedexAppRuntime.getInstance(applicationContext)

        if (action == ACTION_CANCEL) {
            runtime.importManager.requestCancel()
            return START_NOT_STICKY
        }

        if (action != ACTION_START) {
            stopSelf(startId)
            return START_NOT_STICKY
        }

        val taskId = intent.getStringExtra(EXTRA_TASK_ID)
        val uriString = intent.getStringExtra(EXTRA_URI)
        val packName = intent.getStringExtra(EXTRA_PACK_NAME)
        val displayName = intent.getStringExtra(EXTRA_DISPLAY_NAME).orEmpty()

        if (taskId.isNullOrBlank() || uriString.isNullOrBlank()) {
            stopSelf(startId)
            return START_NOT_STICKY
        }

        startForegroundCompat(
            buildProgressNotification(
                title = "正在导入离线图包",
                content = "正在扫描压缩包目录...",
                processed = 0,
                total = 0,
                indeterminate = true,
            ),
        )
        acquireWakeLock()

        worker.execute {
            try {
                runImport(runtime, taskId, Uri.parse(uriString), packName, displayName)
            } finally {
                releaseWakeLock()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf(startId)
            }
        }

        return START_NOT_STICKY
    }

    private fun runImport(
        runtime: PokedexAppRuntime,
        taskId: String,
        uri: Uri,
        packName: String?,
        displayName: String,
    ) {
        val manager = runtime.importManager
        try {
            val pfd = contentResolver.openFileDescriptor(uri, "r")
                ?: throw MediaPackException("READ_FAILED", "无法打开所选图包文件，请重新选择后再试")

            pfd.use { descriptor ->
                FileInputStream(descriptor.fileDescriptor).use { fis ->
                    val channel = fis.channel
                    val outcome = MediaPackImporter.importFromChannel(
                        channel = channel,
                        displayName = displayName.ifBlank { packName ?: "离线图包.zip" },
                        packNameOverride = packName,
                        store = runtime.mediaPackStore,
                        isCancelled = { manager.isCancelRequested() },
                        onProgress = { progress ->
                            // 终态由 completeSuccess 统一发，避免双终态事件
                            if (progress.phase != "done") {
                                manager.updateProgress(taskId, progress)
                            }
                            updateNotificationThrottled(progress)
                        },
                    )
                    manager.completeSuccess(taskId, outcome)
                }
            }
        } catch (e: MediaPackException) {
            if (e.errorCode == "CANCELED" || manager.isCancelRequested()) {
                manager.completeCanceled(taskId)
            } else {
                manager.completeError(taskId, e.message)
            }
        } catch (e: SecurityException) {
            manager.completeError(taskId, "没有读取所选图包的权限，请重新选择文件")
        } catch (e: Exception) {
            if (manager.isCancelRequested()) {
                manager.completeCanceled(taskId)
            } else {
                manager.completeError(taskId, e.message ?: "导入离线图包失败")
            }
        }
    }

    private fun updateNotificationThrottled(progress: MediaPackImportProgressEvent) {
        val now = System.currentTimeMillis()
        val isStageBoundary = progress.phase == "scanning" || progress.phase == "finalizing"
        if (!isStageBoundary && now - lastNotifyAt < 400L) return
        lastNotifyAt = now

        val content = when (progress.phase) {
            "scanning" -> "正在扫描图包目录..."
            "finalizing" -> "正在写入索引并切换生效图包..."
            else -> {
                val pct = if (progress.total > 0) (progress.processed * 100 / progress.total) else 0
                "已完成 ${progress.processed}/${progress.total}（$pct%），成功 ${progress.imported} 项"
            }
        }
        val notification = buildProgressNotification(
            title = "正在导入离线图包",
            content = content,
            processed = progress.processed,
            total = progress.total,
            indeterminate = progress.phase == "scanning" || progress.phase == "finalizing" || progress.total <= 0,
        )
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        nm?.notify(NOTIFICATION_ID, notification)
    }

    private fun startForegroundCompat(notification: Notification) {
        val serviceType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
        } else {
            0
        }
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, serviceType)
    }

    private fun ensureNotificationChannel() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        val existing = nm.getNotificationChannel(CHANNEL_ID)
        if (existing == null) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "离线图包导入进度",
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                description = "显示宝可梦离线图包的后台导入进度"
                setShowBadge(false)
            }
            nm.createNotificationChannel(channel)
        }
    }

    private fun buildProgressNotification(
        title: String,
        content: String,
        processed: Int,
        total: Int,
        indeterminate: Boolean,
    ): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentPi = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val cancelIntent = Intent(this, MediaPackImportService::class.java).apply {
            action = ACTION_CANCEL
        }
        val cancelPi = PendingIntent.getService(
            this,
            1,
            cancelIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(content)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setContentIntent(contentPi)
            .setProgress(maxOf(total, 0), maxOf(processed, 0), indeterminate)
            .addAction(0, "取消导入", cancelPi)
            .build()
    }

    private fun acquireWakeLock() {
        try {
            val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
            val wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "PokedexLiquidGlass:MediaPackImport")
            wl.setReferenceCounted(false)
            wl.acquire(30L * 60L * 1000L) // 最长 30 分钟保护超时
            wakeLock = wl
        } catch (_: Exception) {
        }
    }

    private fun releaseWakeLock() {
        try {
            val wl = wakeLock
            wakeLock = null
            if (wl != null && wl.isHeld) {
                wl.release()
            }
        } catch (_: Exception) {
        }
    }

    override fun onDestroy() {
        releaseWakeLock()
        worker.shutdownNow()
        super.onDestroy()
    }

    companion object {
        const val ACTION_START = "com.pokedex.liquidglass.action.START_IMPORT"
        const val ACTION_CANCEL = "com.pokedex.liquidglass.action.CANCEL_IMPORT"
        const val EXTRA_TASK_ID = "extra_task_id"
        const val EXTRA_URI = "extra_uri"
        const val EXTRA_PACK_NAME = "extra_pack_name"
        const val EXTRA_DISPLAY_NAME = "extra_display_name"
        private const val CHANNEL_ID = "pokedex_media_pack_import"
        private const val NOTIFICATION_ID = 10025
    }
}
