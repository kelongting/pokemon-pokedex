package com.pokedex.liquidglass

import org.json.JSONObject
import java.time.Instant
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

data class MediaPackImportStatusSnapshot(
    val taskId: String?,
    val importing: Boolean,
    val phase: String,
    val processed: Int,
    val total: Int,
    val imported: Int,
    val skipped: Int,
    val bytesWritten: Long,
    val currentFile: String,
    val error: String?,
    val packVersion: Long,
    val resultJson: String?,
    val updatedAt: String?,
) {
    fun toJsonObject(): JSONObject {
        val obj = JSONObject()
        obj.put("taskId", taskId ?: JSONObject.NULL)
        obj.put("importing", importing)
        obj.put("phase", phase)
        obj.put("processed", processed)
        obj.put("total", total)
        obj.put("imported", imported)
        obj.put("skipped", skipped)
        obj.put("bytesWritten", bytesWritten)
        obj.put("currentFile", currentFile)
        obj.put("error", error ?: JSONObject.NULL)
        obj.put("packVersion", packVersion)
        if (!resultJson.isNullOrBlank()) {
            try {
                obj.put("result", JSONObject(resultJson))
            } catch (_: Exception) {
                obj.put("result", JSONObject.NULL)
            }
        } else {
            obj.put("result", JSONObject.NULL)
        }
        obj.put("updatedAt", updatedAt ?: JSONObject.NULL)
        return obj
    }
}

/**
 * 进程内单例导入状态机：
 * 负责防并发锁、取消信号、后台恢复重连状态快照，以及向插件和 Activity 分发实时事件。
 */
class MediaPackImportManager(
    private val mediaPackStore: MediaPackStore,
    private val availableBytesProvider: () -> Long,
    private val onProgressEvent: (MediaPackImportStatusSnapshot) -> Unit,
    private val onPackUpdatedEvent: (packVersion: Long, hasPack: Boolean, fileCount: Int, totalBytes: Long) -> Unit,
    private val onKeepScreenOnChanged: (Boolean) -> Unit,
) {
    private val lock = Any()
    private val running = AtomicBoolean(false)
    private val cancelRequested = AtomicBoolean(false)

    @Volatile
    private var status = MediaPackImportStatusSnapshot(
        taskId = null,
        importing = false,
        phase = "idle",
        processed = 0,
        total = 0,
        imported = 0,
        skipped = 0,
        bytesWritten = 0L,
        currentFile = "",
        error = null,
        packVersion = mediaPackStore.getCurrentPackVersion(),
        resultJson = null,
        updatedAt = null,
    )

    fun isImporting(): Boolean = running.get()

    fun isCancelRequested(): Boolean = cancelRequested.get()

    fun getStatusSnapshot(): MediaPackImportStatusSnapshot = status.copy(
        packVersion = mediaPackStore.getCurrentPackVersion(),
    )

    /**
     * 尝试登记一个新导入任务。已有进行中任务时返回 null。
     */
    fun tryBeginTask(displayName: String): String? {
        if (!running.compareAndSet(false, true)) {
            return null
        }
        cancelRequested.set(false)
        val taskId = "imp-${UUID.randomUUID().toString().replace("-", "").take(12)}"
        val snap = MediaPackImportStatusSnapshot(
            taskId = taskId,
            importing = true,
            phase = "scanning",
            processed = 0,
            total = 0,
            imported = 0,
            skipped = 0,
            bytesWritten = 0L,
            currentFile = displayName,
            error = null,
            packVersion = mediaPackStore.getCurrentPackVersion(),
            resultJson = null,
            updatedAt = Instant.now().toString(),
        )
        synchronized(lock) {
            status = snap
        }
        onKeepScreenOnChanged(true)
        onProgressEvent(snap)
        return taskId
    }

    fun requestCancel(): Boolean {
        if (!running.get()) return false
        cancelRequested.set(true)
        return true
    }

    fun updateProgress(taskId: String, event: MediaPackImportProgressEvent) {
        val snap = synchronized(lock) {
            if (status.taskId != taskId) return
            val next = status.copy(
                importing = true,
                phase = event.phase,
                processed = event.processed,
                total = event.total,
                imported = event.imported,
                skipped = event.skipped,
                bytesWritten = event.bytesWritten,
                currentFile = event.currentFile,
                error = null,
                packVersion = mediaPackStore.getCurrentPackVersion(),
                updatedAt = Instant.now().toString(),
            )
            status = next
            next
        }
        onProgressEvent(snap)
    }

    fun completeSuccess(taskId: String, outcome: MediaPackImportOutcome) {
        val stats = mediaPackStore.getStats(availableBytesProvider())
        val resultObj = JSONObject().apply {
            put("ok", true)
            put("canceled", false)
            put("importedFiles", outcome.importedFiles)
            put("skippedFiles", outcome.skippedFiles)
            put("totalBytes", outcome.totalBytes)
            put("targetSlot", outcome.targetSlot)
            put("stats", stats.toJsonObject())
        }

        val snap = synchronized(lock) {
            val next = status.copy(
                taskId = taskId,
                importing = false,
                phase = "done",
                processed = maxOf(status.processed, outcome.importedFiles + outcome.skippedFiles),
                imported = outcome.importedFiles,
                skipped = outcome.skippedFiles,
                bytesWritten = outcome.totalBytes,
                currentFile = "",
                error = null,
                packVersion = stats.packVersion,
                resultJson = resultObj.toString(),
                updatedAt = Instant.now().toString(),
            )
            status = next
            next
        }

        running.set(false)
        cancelRequested.set(false)
        onKeepScreenOnChanged(false)
        onProgressEvent(snap)
        onPackUpdatedEvent(stats.packVersion, stats.hasPack, stats.fileCount, stats.totalBytes)
    }

    fun completeCanceled(taskId: String) {
        val resultObj = JSONObject().apply {
            put("ok", false)
            put("canceled", true)
            put("error", "已取消图包导入")
        }
        val snap = synchronized(lock) {
            val next = status.copy(
                taskId = taskId,
                importing = false,
                phase = "canceled",
                currentFile = "",
                error = "已取消图包导入",
                packVersion = mediaPackStore.getCurrentPackVersion(),
                resultJson = resultObj.toString(),
                updatedAt = Instant.now().toString(),
            )
            status = next
            next
        }
        running.set(false)
        cancelRequested.set(false)
        onKeepScreenOnChanged(false)
        onProgressEvent(snap)
    }

    fun completeError(taskId: String, message: String) {
        val resultObj = JSONObject().apply {
            put("ok", false)
            put("canceled", false)
            put("error", message)
        }
        val snap = synchronized(lock) {
            val next = status.copy(
                taskId = taskId,
                importing = false,
                phase = "error",
                currentFile = "",
                error = message,
                packVersion = mediaPackStore.getCurrentPackVersion(),
                resultJson = resultObj.toString(),
                updatedAt = Instant.now().toString(),
            )
            status = next
            next
        }
        running.set(false)
        cancelRequested.set(false)
        onKeepScreenOnChanged(false)
        onProgressEvent(snap)
    }

    fun resetAfterClear() {
        if (running.get()) return
        synchronized(lock) {
            status = MediaPackImportStatusSnapshot(
                taskId = null,
                importing = false,
                phase = "idle",
                processed = 0,
                total = 0,
                imported = 0,
                skipped = 0,
                bytesWritten = 0L,
                currentFile = "",
                error = null,
                packVersion = mediaPackStore.getCurrentPackVersion(),
                resultJson = null,
                updatedAt = Instant.now().toString(),
            )
        }
    }
}
