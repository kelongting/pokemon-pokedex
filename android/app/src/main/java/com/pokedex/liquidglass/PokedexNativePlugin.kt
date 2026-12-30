package com.pokedex.liquidglass

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import androidx.activity.result.ActivityResult
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.ContextCompat
import androidx.core.content.pm.PackageInfoCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject
import java.io.FileInputStream
import java.nio.charset.StandardCharsets
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

@CapacitorPlugin(name = "PokedexNative")
class PokedexNativePlugin : Plugin() {

    private data class PendingSaveDoc(
        val filename: String,
        val mimeType: String,
        val content: String,
    )

    private val ioExecutor = Executors.newCachedThreadPool { r ->
        Thread(r, "pokedex-native-io").apply { isDaemon = true }
    }
    private val pendingSaves = ConcurrentHashMap<String, PendingSaveDoc>()

    private val runtime: PokedexAppRuntime
        get() = PokedexAppRuntime.getInstance(context.applicationContext)

    override fun load() {
        super.load()
        runtime.attachPlugin(this)
        runtime.ttsController.ensureInitialized()
    }

    override fun handleOnDestroy() {
        runtime.detachPlugin(this)
        pendingSaves.clear()
        ioExecutor.shutdownNow()
        super.handleOnDestroy()
    }

    fun emitNativeEvent(eventName: String, payload: JSONObject) {
        try {
            val jsObj = JSObject(payload.toString())
            notifyListeners(eventName, jsObj)
        } catch (_: Exception) {
        }
    }

    @PluginMethod
    fun getDeviceInfo(call: PluginCall) {
        val ctx = context.applicationContext
        val pkgName = ctx.packageName
        var appVersion = "1.0.0"
        var versionCode = 1L
        try {
            val pkgInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                ctx.packageManager.getPackageInfo(pkgName, PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                ctx.packageManager.getPackageInfo(pkgName, 0)
            }
            appVersion = pkgInfo.versionName ?: appVersion
            versionCode = PackageInfoCompat.getLongVersionCode(pkgInfo)
        } catch (_: Exception) {
        }

        val webViewCheck = WebViewVersionGuard.check(ctx, activity?.intent)
        val obj = JSONObject().apply {
            put("appVersion", appVersion)
            put("versionCode", versionCode)
            put("packageName", pkgName)
            put("isDebug", BuildConfig.DEBUG)
            put("androidSdkInt", Build.VERSION.SDK_INT)
            put("webViewVersion", webViewCheck.versionName)
            put("webViewMajor", webViewCheck.majorVersion)
            put("webViewPackage", webViewCheck.packageName)
            put("availableInternalBytes", runtime.queryAvailableInternalBytes())
            put("totalInternalBytes", runtime.queryTotalInternalBytes())
        }
        call.resolve(JSObject(obj.toString()))
    }

    @PluginMethod
    fun getWindowInsets(call: PluginCall) {
        val insets = runtime.latestWindowInsets
        call.resolve(JSObject(insets.toJsonObject().toString()))
    }

    @PluginMethod
    fun getMediaPackStats(call: PluginCall) {
        val stats = runtime.mediaPackStore.getStats(runtime.queryAvailableInternalBytes())
        call.resolve(JSObject(stats.toJsonObject().toString()))
    }

    @PluginMethod
    fun pickMediaPack(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(
                Intent.EXTRA_MIME_TYPES,
                arrayOf("application/zip", "application/x-zip-compressed", "application/octet-stream"),
            )
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        }
        try {
            startActivityForResult(call, intent, "handlePickMediaPackResult")
        } catch (e: Exception) {
            val obj = JSONObject().apply {
                put("canceled", false)
                put("error", e.message ?: "无法打开系统文件选择器")
                put("errorCode", "READ_FAILED")
            }
            call.resolve(JSObject(obj.toString()))
        }
    }

    @ActivityCallback
    fun handlePickMediaPackResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK || result.data?.data == null) {
            call.resolve(JSObject().put("canceled", true))
            return
        }

        val uri = result.data!!.data!!
        val ctx = context.applicationContext

        // 尝试持久化读权限，便于后台服务跨生命周期读取；不支持持久化时忽略
        try {
            val takeFlags = (result.data?.flags ?: 0) and Intent.FLAG_GRANT_READ_URI_PERMISSION
            if (takeFlags != 0) {
                ctx.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
        } catch (_: Exception) {
        }

        ioExecutor.execute {
            val (displayName, queriedSize) = queryUriMetadata(ctx, uri)
            val availableBytes = runtime.queryAvailableInternalBytes()

            try {
                val pfd = ctx.contentResolver.openFileDescriptor(uri, "r")
                if (pfd == null) {
                    val obj = JSONObject().apply {
                        put("canceled", false)
                        put("uri", uri.toString())
                        put("displayName", displayName)
                        put("fileSize", queriedSize)
                        put("seekable", false)
                        put("availableBytes", availableBytes)
                        put("hasSpace", false)
                        put("error", "无法读取所选文件，请将其保存到本地存储后再试")
                        put("errorCode", "READ_FAILED")
                    }
                    call.resolve(JSObject(obj.toString()))
                    return@execute
                }

                val inspect = pfd.use { descriptor ->
                    FileInputStream(descriptor.fileDescriptor).use { fis ->
                        MediaPackImporter.inspectZipChannel(fis.channel, availableBytes)
                    }
                }

                val obj = JSONObject().apply {
                    put("canceled", false)
                    put("uri", uri.toString())
                    put("displayName", displayName)
                    put("fileSize", if (inspect.fileSize > 0L) inspect.fileSize else queriedSize)
                    put("seekable", inspect.seekable)
                    put("entryCount", inspect.entryCount)
                    put("validEntryCount", inspect.validEntryCount)
                    put("estimatedBytes", inspect.estimatedBytes)
                    put("requiredBytes", inspect.requiredBytes)
                    put("availableBytes", inspect.availableBytes)
                    put("hasSpace", inspect.hasSpace)
                    if (inspect.detectedSlot != null) put("detectedSlot", inspect.detectedSlot)
                    if (inspect.error != null) put("error", inspect.error)
                    if (inspect.errorCode != null) put("errorCode", inspect.errorCode)
                }
                call.resolve(JSObject(obj.toString()))
            } catch (e: SecurityException) {
                val obj = JSONObject().apply {
                    put("canceled", false)
                    put("uri", uri.toString())
                    put("displayName", displayName)
                    put("fileSize", queriedSize)
                    put("seekable", false)
                    put("availableBytes", availableBytes)
                    put("hasSpace", false)
                    put("error", "没有读取该文件的权限，请重新选择本地图包文件")
                    put("errorCode", "PERMISSION_DENIED")
                }
                call.resolve(JSObject(obj.toString()))
            } catch (e: Exception) {
                val obj = JSONObject().apply {
                    put("canceled", false)
                    put("uri", uri.toString())
                    put("displayName", displayName)
                    put("fileSize", queriedSize)
                    put("seekable", false)
                    put("availableBytes", availableBytes)
                    put("hasSpace", false)
                    put("error", e.message ?: "预检图包文件失败")
                    put("errorCode", "READ_FAILED")
                }
                call.resolve(JSObject(obj.toString()))
            }
        }
    }

    @PluginMethod
    fun startMediaPackImport(call: PluginCall) {
        val rawUri = call.getString("uri")?.trim().orEmpty()
        if (rawUri.isEmpty()) {
            call.reject("缺少图包文件 URI", "INVALID_URI")
            return
        }
        val parsedUri = try {
            Uri.parse(rawUri)
        } catch (_: Exception) {
            null
        }
        val scheme = parsedUri?.scheme?.lowercase()
        if (parsedUri == null || (scheme != "content" && scheme != "file")) {
            call.reject("无效的图包文件 URI：$rawUri", "INVALID_URI")
            return
        }

        val packName = call.getString("packName")?.trim()?.takeIf { it.isNotEmpty() }
        val (displayName, _) = queryUriMetadata(context.applicationContext, parsedUri)
        val taskId = runtime.importManager.tryBeginTask(packName ?: displayName)
        if (taskId == null) {
            call.reject("已有图包正在导入中，请稍候", "IMPORT_IN_PROGRESS")
            return
        }

        val serviceIntent = Intent(context.applicationContext, MediaPackImportService::class.java).apply {
            action = MediaPackImportService.ACTION_START
            putExtra(MediaPackImportService.EXTRA_TASK_ID, taskId)
            putExtra(MediaPackImportService.EXTRA_URI, rawUri)
            if (packName != null) {
                putExtra(MediaPackImportService.EXTRA_PACK_NAME, packName)
            }
            putExtra(MediaPackImportService.EXTRA_DISPLAY_NAME, displayName)
        }

        try {
            ContextCompat.startForegroundService(context.applicationContext, serviceIntent)
            val res = JSObject()
                .put("started", true)
                .put("taskId", taskId)
            call.resolve(res)
        } catch (e: Exception) {
            runtime.importManager.completeError(taskId, e.message ?: "启动图包导入服务失败")
            call.reject(e.message ?: "启动图包导入服务失败", "INVALID_URI")
        }
    }

    @PluginMethod
    fun getMediaPackImportStatus(call: PluginCall) {
        val status = runtime.importManager.getStatusSnapshot()
        call.resolve(JSObject(status.toJsonObject().toString()))
    }

    @PluginMethod
    fun cancelMediaPackImport(call: PluginCall) {
        val canceled = runtime.importManager.requestCancel()
        if (canceled) {
            try {
                val cancelIntent = Intent(context.applicationContext, MediaPackImportService::class.java).apply {
                    action = MediaPackImportService.ACTION_CANCEL
                }
                context.applicationContext.startService(cancelIntent)
            } catch (_: Exception) {
            }
        }
        call.resolve(JSObject().put("canceled", canceled))
    }

    @PluginMethod
    fun clearMediaPack(call: PluginCall) {
        if (runtime.importManager.isImporting()) {
            call.reject("图包正在导入中，请等待导入完成或先取消导入", "IMPORT_IN_PROGRESS")
            return
        }
        val rawSlot = call.getString("slot")?.trim()?.lowercase() ?: "all"
        if (rawSlot != "all" && rawSlot != "core" && rawSlot != "locations") {
            call.reject("不支持的图包槽位参数：$rawSlot", "INVALID_SLOT")
            return
        }
        ioExecutor.execute {
            val result = runtime.mediaPackStore.clearPack(runtime.queryAvailableInternalBytes(), rawSlot)
            runtime.importManager.resetAfterClear()
            val stats = result.stats
            runtime.dispatchEvent(
                "packUpdated",
                JSONObject()
                    .put("packVersion", stats.packVersion)
                    .put("hasPack", stats.hasPack)
                    .put("fileCount", stats.fileCount)
                    .put("totalBytes", stats.totalBytes),
            )
            call.resolve(JSObject(result.toJsonObject().toString()))
        }
    }

    @PluginMethod
    fun getCacheStats(call: PluginCall) {
        val stats = runtime.onlineMediaCache.getStats()
        call.resolve(JSObject(stats.toJsonObject().toString()))
    }

    @PluginMethod
    fun clearCache(call: PluginCall) {
        ioExecutor.execute {
            val result = runtime.onlineMediaCache.clear()
            call.resolve(JSObject(result.toJsonObject().toString()))
        }
    }

    @PluginMethod
    fun getTtsStatus(call: PluginCall) {
        val status = runtime.ttsController.getStatus()
        call.resolve(JSObject(status.toJsonObject().toString()))
    }

    @PluginMethod
    fun speakText(call: PluginCall) {
        val text = call.getString("text") ?: ""
        val rate = call.getDouble("rate")?.toFloat()
        val pitch = call.getDouble("pitch")?.toFloat()
        when (val result = runtime.ttsController.speak(text, rate, pitch)) {
            is SpeakResult.Started -> {
                call.resolve(JSObject().put("utteranceId", result.utteranceId))
            }
            is SpeakResult.Failed -> {
                call.reject(result.message, result.errorCode)
            }
        }
    }

    @PluginMethod
    fun stopSpeaking(call: PluginCall) {
        val stopped = runtime.ttsController.stop()
        call.resolve(JSObject().put("stopped", stopped))
    }

    @PluginMethod
    fun requestAudioFocus(call: PluginCall) {
        val granted = runtime.audioFocusController.requestFocus()
        call.resolve(JSObject().put("granted", granted))
    }

    @PluginMethod
    fun abandonAudioFocus(call: PluginCall) {
        val abandoned = runtime.audioFocusController.abandonFocus()
        call.resolve(JSObject().put("abandoned", abandoned))
    }

    @PluginMethod
    fun saveTextDocument(call: PluginCall) {
        val filename = call.getString("filename")?.trim().orEmpty().ifEmpty { "pokedex-export.txt" }
        val mimeType = call.getString("mimeType")?.trim().orEmpty().ifEmpty { "text/plain" }
        val content = call.getString("content")
        if (content == null) {
            call.reject("缺少待导出的文档内容", "WRITE_FAILED")
            return
        }

        pendingSaves[call.callbackId] = PendingSaveDoc(
            filename = filename,
            mimeType = mimeType,
            content = content,
        )

        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = mimeType
            putExtra(Intent.EXTRA_TITLE, filename)
        }

        try {
            startActivityForResult(call, intent, "handleSaveTextDocumentResult")
        } catch (e: Exception) {
            pendingSaves.remove(call.callbackId)
            call.reject(e.message ?: "无法打开系统文件保存对话框", "WRITE_FAILED")
        }
    }

    @ActivityCallback
    fun handleSaveTextDocumentResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val pending = pendingSaves.remove(call.callbackId)
        if (result.resultCode != Activity.RESULT_OK || result.data?.data == null) {
            val canceledObj = JSONObject()
                .put("canceled", true)
                .put("saved", false)
            call.resolve(JSObject(canceledObj.toString()))
            return
        }

        if (pending == null) {
            call.reject("导出任务上下文已失效，请重新尝试导出", "WRITE_FAILED")
            return
        }

        val uri = result.data!!.data!!
        val ctx = context.applicationContext

        ioExecutor.execute {
            try {
                val bytes = pending.content.toByteArray(StandardCharsets.UTF_8)
                val outStream = ctx.contentResolver.openOutputStream(uri, "wt")
                    ?: ctx.contentResolver.openOutputStream(uri, "w")
                    ?: throw IllegalStateException("无法打开目标文档输出流")

                outStream.use { os ->
                    os.write(bytes)
                    os.flush()
                }

                val (displayName, _) = queryUriMetadata(ctx, uri)
                val obj = JSONObject().apply {
                    put("canceled", false)
                    put("saved", true)
                    put("uri", uri.toString())
                    put("displayName", displayName.ifBlank { pending.filename })
                    put("byteLength", bytes.size)
                }
                call.resolve(JSObject(obj.toString()))
            } catch (e: Exception) {
                call.reject(e.message ?: "写入导出文档失败", "WRITE_FAILED")
            }
        }
    }

    @PluginMethod
    fun copyToClipboard(call: PluginCall) {
        val text = call.getString("text") ?: ""
        val label = call.getString("label")?.takeIf { it.isNotBlank() } ?: "宝可梦图鉴"
        val act = activity
        val runCopy = {
            try {
                val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                if (cm != null) {
                    cm.setPrimaryClip(ClipData.newPlainText(label, text))
                    call.resolve(JSObject().put("copied", true))
                } else {
                    call.resolve(JSObject().put("copied", false))
                }
            } catch (_: Exception) {
                call.resolve(JSObject().put("copied", false))
            }
        }
        if (act != null) {
            act.runOnUiThread(runCopy)
        } else {
            runCopy()
        }
    }

    @PluginMethod
    fun openExternalUrl(call: PluginCall) {
        val rawUrl = call.getString("url")?.trim().orEmpty()
        val parsed = try {
            Uri.parse(rawUrl)
        } catch (_: Exception) {
            null
        }
        val scheme = parsed?.scheme?.lowercase()
        if (parsed == null || (scheme != "http" && scheme != "https") || parsed.host.isNullOrBlank()) {
            call.reject("仅支持打开 http:// 或 https:// 外部链接", "INVALID_URL")
            return
        }

        val act = activity
        if (act == null) {
            call.reject("当前窗口不可用", "INVALID_URL")
            return
        }

        act.runOnUiThread {
            val opened = try {
                val customTabs = CustomTabsIntent.Builder()
                    .setShowTitle(true)
                    .build()
                customTabs.launchUrl(act, parsed)
                true
            } catch (_: Exception) {
                try {
                    val viewIntent = Intent(Intent.ACTION_VIEW, parsed).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    act.startActivity(viewIntent)
                    true
                } catch (_: Exception) {
                    false
                }
            }
            call.resolve(JSObject().put("opened", opened))
        }
    }

    @PluginMethod
    fun setSystemBarsStyle(call: PluginCall) {
        val isDark = call.getBoolean("isDark") ?: false
        val headerBgHex = call.getString("headerBgHex")
        val navBgHex = call.getString("navBgHex")

        val mainActivity = (activity as? MainActivity) ?: runtime.getCurrentActivity()
        if (mainActivity != null) {
            mainActivity.applySystemBarsStyle(
                isDark = isDark,
                headerBgHex = headerBgHex,
                navBgHex = navBgHex,
            )
        }
        call.resolve(JSObject().put("applied", true))
    }

    @PluginMethod
    fun minimizeApp(call: PluginCall) {
        val act = activity
        if (act != null) {
            act.runOnUiThread {
                act.moveTaskToBack(true)
                call.resolve(JSObject().put("minimized", true))
            }
        } else {
            call.resolve(JSObject().put("minimized", false))
        }
    }

    private fun queryUriMetadata(ctx: Context, uri: Uri): Pair<String, Long> {
        var displayName = uri.lastPathSegment?.substringAfterLast('/') ?: "media-pack.zip"
        var size = -1L
        try {
            ctx.contentResolver.query(
                uri,
                arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE),
                null,
                null,
                null,
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (nameIdx >= 0) {
                        val nameVal = cursor.getString(nameIdx)
                        if (!nameVal.isNullOrBlank()) {
                            displayName = nameVal
                        }
                    }
                    val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
                    if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
                        size = cursor.getLong(sizeIdx)
                    }
                }
            }
        } catch (_: Exception) {
        }
        return displayName to size
    }
}
