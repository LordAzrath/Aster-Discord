package com.aster.floating

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.net.Uri
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.View
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var status: TextView
    private lateinit var companionUi: CompanionUi
    private val handler = Handler(Looper.getMainLooper())
    private var attempts = 0
    private var dashboardRetry: Runnable? = null
    private val filePickerRequest = 4101
    private val folderPickerRequest = 4102
    private val commandQueue = java.util.ArrayDeque<Pair<String, Boolean>>()
    private var commandInProgress = false
    private var activeOperation: String? = null

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.rgb(7, 14, 24)
        window.navigationBarColor = Color.rgb(7, 14, 24)
        if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
        createNotificationChannel()
        buildInterface()
        handleIncomingShare(intent)
        status.text = "Aster process state has not been verified. Refresh status from Home."
    }

    private fun buildInterface() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.rgb(17, 27, 39)
        window.navigationBarColor = Color.rgb(17, 27, 39)
        if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
        createNotificationChannel()
        status = TextView(this)
        val actions = mapOf<String, () -> Unit>(
            "device" to { showDeviceStatus() },
            "clipboard" to { showClipboardTools() },
            "files" to { openFilePicker() },
            "indexFolder" to { openFolderPicker() },
            "browseIndex" to { showIndexedFolder() },
            "cancelQueue" to { clearQueuedCommands() },
            "termuxHelp" to { showTermuxSetupHelp("Reconnect Aster Companion to Termux using the setup guide.") },
            "terminal" to { showTerminal() },
            "inbox" to { showNotificationInbox() },
            "connectApi" to { connectApi() },
            "resetApi" to { rotateApiConnection() },
            "museStatus" to { runControl("muse-status", true) },
            "museSetup" to { runControl("muse-setup", true) },
            "museOn" to { runControl("muse-on", true) },
            "museOff" to { runControl("muse-off", true) },
            "musePair" to { runControl("muse-pair", true) },
            "musePause" to { runControl("muse-pause", true) },
            "museResume" to { runControl("muse-resume", true) },
            "museTest" to { runControl("muse-test", true) },
            "museServe" to { runControl("muse-serve", true) },
            "museRevoke" to { runControl("muse-revoke", true) },
            "pendingActions" to { if (::companionUi.isInitialized) companionUi.openTab(5) else showPendingActions() },
            "tasks" to { if (::companionUi.isInitialized) companionUi.openTab(5) else showAgentTasks() },
            "memoryReader" to { showMemoryReader() },
            "accessControl" to { showAccessControl() },
            "visibility" to { showAgentVisibility() },
            "testProvider" to { testOpenRouterConnection() },
            "hideAll" to { setAgentVisibility("hide", "all") },
            "showAll" to { setAgentVisibility("show", "all") },
            "hideCore" to { setAgentVisibility("hide", "core") },
            "showCore" to { setAgentVisibility("show", "core") },
            "hideInstructions" to { setAgentVisibility("hide", "instructions") },
            "showInstructions" to { setAgentVisibility("show", "instructions") },
            "hideMemory" to { setAgentVisibility("hide", "memory") },
            "showMemory" to { setAgentVisibility("show", "memory") },
            "hideHistory" to { setAgentVisibility("hide", "history") },
            "showHistory" to { setAgentVisibility("show", "history") },
            "hideConversation" to { setAgentVisibility("hide", "conversation") },
            "showConversation" to { setAgentVisibility("show", "conversation") },
            "connectAlerts" to { connectNativeAlerts() },
            "stopAlerts" to { stopCompanionNotificationPolling() },
            "testAlerts" to { runControl("notifications-test") },
            "notificationAccess" to { openNotificationAccess() },
            "sendAlert" to { showNotificationComposer() },
            "browser" to { openDashboardInBrowser() },
            "confirmUpdate" to { confirmUpdate() },
            "confirmAppUpdate" to { confirmAppUpdate() }
        )
        val ui = CompanionUi(
            activity = this,
            statusView = status,
            runOperation = { operation, showOutput -> runControl(operation, showOutput) },
            actions = actions,
            chatConnected = { companionApiToken().matches(Regex("[a-f0-9]{64}")) },
            sendChat = { message, sessionId, messageId, callback -> sendAgentChat(message, sessionId, messageId, callback) },
            cancelChat = { sessionId, messageId, callback -> cancelAgentChat(sessionId, messageId, callback) },
            getChatActivity = { sessionId, messageId, callback -> getAgentChatActivity(sessionId, messageId, callback) },
            deleteChatSession = { sessionId, callback -> deleteAgentConversation(sessionId, callback) },
            listChatSessions = { callback -> listAgentConversations(callback) },
            loadChatSession = { sessionId, callback -> loadAgentConversation(sessionId, callback) },
            renameChatSession = { sessionId, title, callback -> renameAgentConversation(sessionId, title, callback) },
            forkChatSession = { sessionId, newSessionId, title, callback -> forkAgentConversation(sessionId, newSessionId, title, callback) },
            checkChatStatus = { callback -> checkAgentChatStatus(callback) },
            loadPendingActions = { callback -> loadPendingActionsForUi(callback) },
            loadAgentTasks = { callback -> loadAgentTasksForUi(callback) },
            createAgentTask = { title, goal, callback -> createAgentTask(title, goal, callback) },
            resumeAgentTask = { taskId, callback -> resumeAgentTask(taskId, callback) },
            reviewApproval = { action -> showActionDetails(action) },
            rejectApproval = { action -> resolvePendingAction(action, false) },
            loadCodeFiles = { callback -> loadCodeFilesForUi(callback) },
            readCodeFile = { name, callback -> readCodeFileForUi(name, callback) },
            proposeCodeAction = { operation, name, content, callback -> proposeCodeActionForUi(operation, name, content, callback) },
            loadDeliveries = { callback -> loadDiscordDeliveriesForUi(callback) },
            createDelivery = { body, callback -> createDiscordDeliveryForUi(body, callback) },
            approveDelivery = { id, fireNow, callback -> approveDiscordDeliveryForUi(id, fireNow, callback) },
            cancelDelivery = { id, callback -> cancelDiscordDeliveryForUi(id, callback) },
            rescheduleDelivery = { id, scheduledAt, callback -> rescheduleDiscordDeliveryForUi(id, scheduledAt, callback) },
            resolveDelivery = { id, sent, callback -> resolveDiscordDeliveryForUi(id, sent, callback) }
        )
        companionUi = ui
        setContentView(ui.build())
        ViewCompat.requestApplyInsets(window.decorView)
        status.text = "Status has not been verified yet. Refresh to check Aster."
    }
    private fun sectionLabel(value: String) = TextView(this).apply {
        text = value
        textSize = 9f
        letterSpacing = 0.16f
        setTypeface(typeface, android.graphics.Typeface.BOLD)
        setTextColor(0xFFA6C1C8.toInt())
        setPadding(dp(4), dp(5), dp(4), dp(2))
        contentDescription = value
    }

    private fun roundedSurface(fill: Int, stroke: Int, radiusDp: Int) = GradientDrawable().apply {
        setColor(fill)
        cornerRadius = dp(radiusDp).toFloat()
        setStroke(dp(1), stroke)
    }

    private fun toolbarButton(text: String, click: () -> Unit) = Button(this).apply {
        this.text = text
        textSize = 11f
        isAllCaps = false
        letterSpacing = 0.01f
        setTextColor(0xFFDCE9EA.toInt())
        backgroundTintList = null
        background = RippleDrawable(
            ColorStateList.valueOf(Color.argb(42, 90, 167, 181)),
            roundedSurface(0xFF152C3D.toInt(), 0xFF426579.toInt(), 12),
            roundedSurface(Color.WHITE, Color.TRANSPARENT, 12)
        )
        foreground = null
        setPadding(dp(11), 0, dp(11), 0)
        minHeight = dp(40)
        minimumHeight = dp(40)
        stateListAnimator = null
        elevation = 0f
        setOnClickListener { click() }
        layoutParams = LinearLayout.LayoutParams(-2, dp(40)).apply {
            marginEnd = dp(6)
        }
    }

    private fun controlButton(text: String, primary: Boolean = false, click: () -> Unit) = Button(this).apply {
        this.text = text
        textSize = 12f
        isAllCaps = false
        setTypeface(typeface, android.graphics.Typeface.BOLD)
        setTextColor(Color.WHITE)
        backgroundTintList = null
        val fill = if (primary) {
            GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(0xFF5AA7B5.toInt(), 0xFF2D6D88.toInt())).apply {
                cornerRadius = dp(13).toFloat()
                setStroke(dp(1), 0xFFA2D9D8.toInt())
            }
        } else roundedSurface(0xFF142B3D.toInt(), 0xFF426579.toInt(), 13)
        background = RippleDrawable(
            ColorStateList.valueOf(Color.argb(42, 90, 167, 181)),
            fill,
            roundedSurface(Color.WHITE, Color.TRANSPARENT, 13)
        )
        foreground = null
        setPadding(dp(14), 0, dp(14), 0)
        minHeight = dp(41)
        minimumHeight = dp(41)
        stateListAnimator = null
        elevation = if (primary) dp(3).toFloat() else 0f
        setOnClickListener { click() }
        layoutParams = LinearLayout.LayoutParams(-2, dp(41)).apply {
            marginEnd = dp(7)
        }
    }

    private fun runControl(operation: String, showOutput: Boolean = true) {
        if (!TermuxBridge.isInstalled(this)) {
            showTermuxSetupHelp("Termux is not installed or cannot be detected.")
            return
        }
        if (!TermuxBridge.hasPermission(this)) {
            showTermuxSetupHelp("Android has not granted Aster the Run commands in Termux permission.")
            return
        }
        if (commandInProgress) {
            if (operation == activeOperation || commandQueue.any { it.first == operation }) {
                CompanionFeedback.showError(this, "That operation is already running or queued.")
                return
            }
            if (commandQueue.size >= 8) {
                CompanionFeedback.showError(this, "Aster's command queue is full. Wait for an operation to finish.")
                return
            }
            commandQueue.addLast(operation to showOutput)
            status.text = operation + " queued · " + commandQueue.size + " waiting"

            return
        }
        commandInProgress = true
        activeOperation = operation
        dispatchControl(operation, showOutput)
    }

    private fun dispatchControl(operation: String, showOutput: Boolean, waitStartedAt: Long = System.currentTimeMillis()) {
        val requestId = TermuxBridge.run(this, operation)
        if (requestId == null) {
            if (TermuxBridge.isCommandBusy(this)) {
                if (System.currentTimeMillis() - waitStartedAt >= 600000L) {
                    status.text = "Timed out waiting for another Termux operation."
                    CompanionUi.recordActivity(this, operation, false, "Timed out waiting for the shared Termux command slot.")
                    finishCurrentCommand(false)
                    return
                }
                status.text = "Waiting for another Termux operation to finish…"
                handler.postDelayed({ dispatchControl(operation, showOutput, waitStartedAt) }, 500)
                return
            } else {
                status.text = "Termux rejected the command request."
                CompanionUi.recordActivity(this, operation, false, "Termux rejected the RUN_COMMAND request.")
                showTermuxSetupHelp("Aster could not submit the command. Check Termux, its RUN_COMMAND permission and allow-external-apps setting.")
            }
            finishCurrentCommand(true)
            return
        }
        status.text = "Sending " + operation + " to Termux…"
        if (showOutput) {
            val output = TextView(this).apply {
                text = "Waiting for Termux to execute the command…"
                textSize = 12f
                setPadding(dp(14), dp(14), dp(14), dp(16))
            }
            val scroll = android.widget.ScrollView(this).apply {
                isFillViewport = true
                setPadding(0, dp(8), 0, 0)
                addView(output, android.widget.FrameLayout.LayoutParams(-1, -2))
            }
            val heading = TextView(this).apply {
                text = "LIVE COMMAND OUTPUT  ·  " + operation.uppercase()
                gravity = Gravity.CENTER_VERTICAL
            }
            val panel = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                addView(heading, LinearLayout.LayoutParams(-1, -2))
                addView(scroll, LinearLayout.LayoutParams(-1, dp(350)).apply { topMargin = dp(9) })
            }
            companionUi.styleCommandOutput(output, scroll, heading, panel)
            val dialog = AlertDialog.Builder(this).setTitle("Aster · " + operation)
                .setView(panel).setPositiveButton("Close", null).create()
            dialog.show()
            dialog.window?.setLayout((resources.displayMetrics.widthPixels * 0.92f).toInt(), dp(440))
            watchCommandResult(requestId, operation, output, dialog)
        } else {
            watchCommandResult(requestId, operation, null, null)
        }

    }

    private fun clearQueuedCommands() {
        val count = commandQueue.size
        commandQueue.clear()
        if (count == 0) {

        } else {
            CompanionUi.recordActivity(this, "Queued commands cleared", true, count.toString() + " queued operation(s) cancelled. The currently running command was not interrupted.")
            CompanionFeedback.showError(this, count.toString() + " queued command(s) cancelled. The active command continues.")
        }
    }

    private fun finishCurrentCommand(continueQueue: Boolean) {
        commandInProgress = false
        activeOperation = null
        if (!continueQueue) {
            val discarded = commandQueue.size
            commandQueue.clear()
            if (discarded > 0) CompanionFeedback.showError(this, "Command queue paused after a timeout. Check Termux before retrying.")
            return
        }
        if (commandQueue.isNotEmpty()) {
            val next = commandQueue.removeFirst()
            handler.post { runControl(next.first, next.second) }
        }
    }

    private fun watchCommandResult(
        requestId: Int,
        operation: String,
        output: TextView?,
        dialog: AlertDialog?,
        onComplete: ((Boolean) -> Unit)? = null
    ) {
        val started = System.currentTimeMillis()
        val timeoutMs = if (operation in setOf("maintenance", "update", "app-update")) 600000L else 180000L
        val poll = object : Runnable {
            override fun run() {
                val prefs = getSharedPreferences("aster_terminal", MODE_PRIVATE)
                val result = prefs.getString("result_" + requestId, null)
                if (result != null) {
                    val exitCode = prefs.getInt("exit_" + requestId, -1)
                    val internalError = prefs.getInt("internal_error_" + requestId, 0)
                    val succeeded = exitCode == 0 && internalError == 0
                    if (operation in setOf("start", "stop", "restart") && commandQueue.none { it.first == "status" }) {
                        commandQueue.addFirst("status" to false)
                    }
                    status.text = if (succeeded) "Termux completed: " + operation else "Termux could not complete: " + operation
                    if (::companionUi.isInitialized) companionUi.refreshVisiblePage()
                    if (!succeeded) CompanionFeedback.showError(this@MainActivity, "Aster " + operation + " failed. See Activity for details.")
                    output?.text = result
                    prefs.edit()
                        .remove("result_" + requestId)
                        .remove("exit_" + requestId)
                        .remove("internal_error_" + requestId)
                        .remove("result_time_" + requestId)
                        .remove("submitted_" + requestId)
                        .remove("pending_" + requestId)
                        .apply()
                    onComplete?.invoke(succeeded)
                    finishCurrentCommand(true)
                    return
                }
                if (System.currentTimeMillis() - started >= timeoutMs) {
                    status.text = "No result received from Termux for " + operation + "."
                    CompanionFeedback.showError(this@MainActivity, operation + " timed out. The command queue has been paused.")
                    CompanionUi.recordActivity(this@MainActivity, operation, false, "Timed out waiting for Termux result.")
                    output?.text = "No result received within " + (timeoutMs / 60000) + " minutes.\n\nCheck Termux notifications and run Health Checkup from the app or Termux. Confirm Termux is version 0.109 or newer."
                    onComplete?.invoke(false)
                    finishCurrentCommand(false)
                    return
                }
                if (output != null && (dialog == null || dialog.isShowing)) {
                    val elapsed = ((System.currentTimeMillis() - started) / 1000L)
                    if (elapsed > 2L) output.text = "Running " + operation + "…\nElapsed: " + elapsed + " seconds\n\nClose this window to return to Aster. The operation will continue in the background."
                }
                handler.postDelayed(this, 400)
            }
        }
        handler.post(poll)
    }

    private fun showTermuxSetupHelp(reason: String) {
        val command = "cd ~/Aster && bash scripts/configure-termux-companion.sh"
        AlertDialog.Builder(this).setTitle("Termux connection needs attention")
            .setMessage("$reason\n\n1. Open Termux and run:\n$command\n\n2. In Android Settings → Apps → Aster Companion App → Permissions → Additional permissions, grant Run commands in Termux environment.\n\n3. In Android Settings → Apps → Termux → Permissions, allow any required notification/background operation and disable battery restrictions for reliable background execution.\n\n4. Reopen Aster Companion and tap Diagnose.\n\nBoth Android permission and allow-external-apps=true are required. Termux 0.109 or newer is required for execution results.")
            .setNegativeButton("Close", null)
            .setNeutralButton("Open app permissions") { _, _ ->
                startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
            }
            .setPositiveButton("Open Termux") { _, _ ->
                packageManager.getLaunchIntentForPackage("com.termux")?.let { startActivity(it) }
            }.show()
    }

    private fun confirmUpdate() {
        AlertDialog.Builder(this).setTitle("Update Aster")
            .setMessage("Pull the latest code, install dependencies and run checks? This does not rebuild the Companion APK.")
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Update") { _, _ -> runControl("update") }.show()
    }

    private fun confirmAppUpdate() {
        AlertDialog.Builder(this).setTitle("Build Companion APK")
            .setMessage("Run the signed APK updater in Termux. It reuses a matching successful build when possible, then opens Android's installer.")
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Continue") { _, _ -> runControl("app-update") }.show()
    }

    private fun openDashboardInBrowser() {
        try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("http://127.0.0.1:8787"))) }
        catch (_: Exception) { CompanionFeedback.showError(this, "Aster dashboard is not available yet.") }
    }

    private fun showDeviceStatus() {
        val battery = registerReceiver(null, android.content.IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = battery?.getIntExtra(android.os.BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = battery?.getIntExtra(android.os.BatteryManager.EXTRA_SCALE, 100) ?: 100
        val batteryText = if (level >= 0 && scale > 0) "${level * 100 / scale}%" else "Unavailable"
        val charging = battery?.getIntExtra(android.os.BatteryManager.EXTRA_STATUS, -1) in listOf(android.os.BatteryManager.BATTERY_STATUS_CHARGING, android.os.BatteryManager.BATTERY_STATUS_FULL)
        val notificationAccess = Settings.Secure.getString(contentResolver, "enabled_notification_listeners")?.contains(packageName) == true
        val connectivity = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val network = connectivity.activeNetwork
        val networkCapabilities = network?.let { connectivity.getNetworkCapabilities(it) }
        val networkText = when {
            networkCapabilities == null -> "Offline / unavailable"
            networkCapabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "Wi-Fi"
            networkCapabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "Mobile data"
            networkCapabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "Ethernet"
            else -> "Connected"
        }
        val termux = packageManager.getLaunchIntentForPackage("com.termux") != null
        val termuxApi = packageManager.getLaunchIntentForPackage("com.termux.api") != null
        val termuxBoot = packageManager.getLaunchIntentForPackage("com.termux.boot") != null
        val shizuku = packageManager.getLaunchIntentForPackage("moe.shizuku.privileged.api") != null
        val details = listOf(
            "${Build.MANUFACTURER} ${Build.MODEL}",
            "Android ${Build.VERSION.RELEASE} · API ${Build.VERSION.SDK_INT}",
            "Battery: $batteryText${if (charging) " · Charging" else ""}",
            "Network: $networkText",
            "Termux: ${if (termux) "Installed" else "Not detected"}",
            "RUN_COMMAND permission: ${if (TermuxBridge.hasPermission(this)) "Granted" else "Not granted"}",
            "Termux bridge: ${if (TermuxBridge.isInstalled(this) && TermuxBridge.hasPermission(this)) "Ready to test" else "Needs setup"}",
            "Termux allow-external-apps: run Aster Doctor to verify",
            "Notification access: ${if (notificationAccess) "Enabled" else "Not enabled"}",
            "Post notifications: ${if (Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) "Allowed" else "Not allowed"}",
            "Aster alert channel: ${if (Build.VERSION.SDK_INT >= 26) { val channel = getSystemService(NotificationManager::class.java).getNotificationChannel("aster-native-alerts"); if (channel == null) "Not created yet" else if (channel.importance == NotificationManager.IMPORTANCE_NONE) "Blocked" else "Enabled" } else "Available"}",
            "Alert test: use Test alerts after connecting alerts to verify the Termux-to-Android bridge.",
            "Termux:API: ${if (termuxApi) "Installed" else "Optional · not installed"}",
            "Termux:Boot: ${if (termuxBoot) "Installed" else "Optional · not installed"}",
            "Shizuku: ${if (shizuku) "Installed" else "Optional · not installed"}"
        ).joinToString("\n")
        AlertDialog.Builder(this).setTitle("Device & permissions")
            .setMessage(details)
            .setPositiveButton("Notification settings") { _, _ -> openNotificationAccess() }
            .setNegativeButton("Close", null).show()
    }


    private fun showClipboardTools() {
        val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val current = try {
            if (clipboard.hasPrimaryClip()) clipboard.primaryClip?.getItemAt(0)?.coerceToText(this)?.toString().orEmpty()
            else ""
        } catch (_: Exception) { "" }
        val preview = if (current.isBlank()) "Clipboard is empty or contains non-text content." else current.take(4000)
        AlertDialog.Builder(this).setTitle("Clipboard")
            .setMessage(preview)
            .setNeutralButton("Copy Aster status") { _, _ ->
                clipboard.setPrimaryClip(ClipData.newPlainText("Aster Companion status", status.text?.toString().orEmpty()))

            }
            .setPositiveButton("Close", null).show()
    }

    private fun openFilePicker() {
        try {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "*/*"
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            }
            startActivityForResult(intent, filePickerRequest)
        } catch (_: Exception) {
            CompanionFeedback.showError(this, "Android file picker is unavailable.")
        }
    }

    private fun openFolderPicker() {
        try {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            }
            startActivityForResult(intent, folderPickerRequest)
        } catch (_: Exception) {
            CompanionFeedback.showError(this, "Android folder picker is unavailable.")
        }
    }

    private fun describeUri(uri: Uri): String {
        var name = uri.lastPathSegment ?: "Selected item"
        var size: Long? = null
        try {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    val sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE)
                    if (nameIndex >= 0) name = cursor.getString(nameIndex) ?: name
                    if (sizeIndex >= 0 && !cursor.isNull(sizeIndex)) size = cursor.getLong(sizeIndex)
                }
            }
        } catch (_: Exception) {}
        val mime = contentResolver.getType(uri) ?: "Unknown type"
        return "Name: $name\nType: $mime\nSize: ${size?.let { "$it bytes" } ?: "Unavailable"}\nURI: $uri"
    }

    private fun saveFolderIndex(uri: Uri) {
        Thread {
            try {
                val rows = JSONArray()
                var count = 0
                val treeId = DocumentsContract.getTreeDocumentId(uri)
                val children = DocumentsContract.buildChildDocumentsUriUsingTree(uri, treeId)
                val columns = arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_SIZE, DocumentsContract.Document.COLUMN_LAST_MODIFIED)
                contentResolver.query(children, columns, null, null, null)?.use { cursor ->
                    while (cursor.moveToNext() && count < 200) {
                        val item = JSONObject()
                        item.put("documentId", cursor.getString(0) ?: "")
                        item.put("name", cursor.getString(1) ?: "")
                        item.put("mimeType", cursor.getString(2) ?: "")
                        item.put("size", if (cursor.isNull(3)) JSONObject.NULL else cursor.getLong(3))
                        item.put("lastModified", if (cursor.isNull(4)) JSONObject.NULL else cursor.getLong(4))
                        rows.put(item)
                        count++
                    }
                }
                getSharedPreferences("aster_local_file_index", Context.MODE_PRIVATE).edit()
                    .putString("tree_uri", uri.toString()).putString("entries", rows.toString())
                    .putLong("indexed_at", System.currentTimeMillis()).apply()
                runOnUiThread {
                    AlertDialog.Builder(this).setTitle("Local folder index")
                        .setMessage("Indexed " + count + " immediate child item(s). Only names, types, sizes and timestamps were stored. File contents were not read. The index is limited to 200 items.")
                        .setPositiveButton("Close", null).show()
                }
            } catch (error: Exception) {
                runOnUiThread { CompanionFeedback.showError(this, "Could not index this folder: " + error.javaClass.simpleName) }
            }
        }.start()
    }

    @Suppress("DEPRECATION")
    private fun sharedUris(intent: Intent): List<Uri> {
        if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
            return if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)?.toList().orEmpty()
            else intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)?.toList().orEmpty()
        }
        val single = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            else intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
        return listOfNotNull(single)
    }

    private fun handleIncomingShare(intent: Intent?) {
        if (intent == null || (intent.action != Intent.ACTION_SEND && intent.action != Intent.ACTION_SEND_MULTIPLE)) return
        val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString().orEmpty()
        val allUris = sharedUris(intent)
        val uris = allUris.distinct().take(10)
        Thread {
            val details = buildString {
                if (text.isNotBlank()) append(text.take(3000))
                uris.forEachIndexed { index, uri ->
                    if (isNotEmpty()) append("\n\n")
                    append("Shared file ").append(index + 1).append("\n").append(describeUri(uri))
                }
                if (isEmpty()) append("The shared item did not contain readable text or a file reference.")
                if (allUris.size > 10) append("\n\nOnly the first 10 shared files are shown.")
            }
            runOnUiThread {
                AlertDialog.Builder(this).setTitle("Shared with Aster Companion").setMessage(details)
                    .setNeutralButton("Copy shared text") { _, _ ->
                        if (text.isNotBlank()) {
                            val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                            clipboard.setPrimaryClip(ClipData.newPlainText("Shared with Aster", text))

                        } else CompanionFeedback.showError(this, "The share did not contain text.")
                    }.setPositiveButton("Close", null).show()
            }
        }.start()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingShare(intent)
    }

    @Deprecated("Android document picker callback")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (resultCode != Activity.RESULT_OK || data == null) return
        when (requestCode) {
            filePickerRequest -> {
                val selected = ArrayList<Uri>()
                data.data?.let(selected::add)
                data.clipData?.let { clip -> for (index in 0 until clip.itemCount) clip.getItemAt(index).uri?.let(selected::add) }
                val uris = selected.distinct().take(20)

                try {
                    val flags = data.flags and (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                    if (flags != 0) uris.forEach { contentResolver.takePersistableUriPermission(it, flags) }
                } catch (_: Exception) {}
                Thread {
                    val details = uris.mapIndexed { index, uri -> "File " + (index + 1) + "\n" + describeUri(uri) }.joinToString("\n\n")
                    runOnUiThread {
                        AlertDialog.Builder(this).setTitle("Selected file metadata")
                            .setMessage(details + if (selected.size > 20) "\n\nOnly the first 20 selected files are shown." else "")
                            .setPositiveButton("Close", null).show()
                    }
                }.start()
            }
            folderPickerRequest -> {
                val uri = data.data ?: return
                try {
                    val flags = data.flags and (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                    if (flags != 0) contentResolver.takePersistableUriPermission(uri, flags)
                } catch (_: Exception) {}
                saveFolderIndex(uri)
            }
        }
    }

    private fun showIndexedFolder() {
        val prefs = getSharedPreferences("aster_local_file_index", MODE_PRIVATE)
        val raw = prefs.getString("entries", "[]") ?: "[]"
        val entries = try { JSONArray(raw) } catch (_: Exception) { JSONArray() }
        if (entries.length() == 0) {

            return
        }
        val labels = ArrayList<String>()
        val details = ArrayList<String>()
        for (index in 0 until entries.length()) {
            val item = entries.optJSONObject(index) ?: continue
            val name = item.optString("name", "Unnamed item")
            val mime = item.optString("mimeType", "Unknown type")
            val size = if (item.isNull("size")) "Unknown size" else item.optLong("size").toString() + " bytes"
            val modified = if (item.isNull("lastModified")) "Unknown date" else item.optLong("lastModified").toString()
            labels.add(name)
            details.add("Name: " + name + "\nType: " + mime + "\nSize: " + size + "\nLast modified: " + modified)
        }
        AlertDialog.Builder(this).setTitle("Indexed folder · " + labels.size + " items")
            .setItems(labels.toTypedArray()) { _, which ->
                AlertDialog.Builder(this).setTitle(labels[which]).setMessage(details[which])
                    .setPositiveButton("Close", null).show()
            }.setPositiveButton("Close", null).show()
    }

    private fun showTerminal() {
        if (!TermuxBridge.isInstalled(this) || !TermuxBridge.hasPermission(this)) {
            showTermuxSetupHelp("The Terminal needs Termux installed and the RUN_COMMAND permission granted.")
            return
        }
        val command = EditText(this).apply {
            hint = "Choose a preset or enter an owner-approved command"
            setSingleLine(false)
            minLines = 2
            maxLines = 4
            textSize = 14f
        }
        val output = TextView(this).apply {
            text = "Command output will appear here."
            textSize = 12f
            typeface = android.graphics.Typeface.MONOSPACE
            setTextColor(0xFFE3EEF0.toInt())
            setPadding(dp(12), dp(12), dp(12), dp(12))
            setBackgroundColor(0xFF091725.toInt())
        }
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(8), dp(18), 0)
            addView(TextView(this@MainActivity).apply {
                text = "Commands run in your Termux environment with your Termux permissions. They can install software, access files and change or delete data. Every command requires a separate confirmation. Interactive terminal programs and persistent sessions still require Termux itself."
                textSize = 11f
                setTextColor(0xFFA6B7D3.toInt())
                setPadding(0, 0, 0, dp(10))
            })
            val presets = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                addView(toolbarButton("Start") { command.setText("cd ~/Aster && bash scripts/aster-service.sh start") })
                addView(toolbarButton("Stop") { command.setText("cd ~/Aster && bash scripts/aster-service.sh stop") })
                addView(toolbarButton("Restart") { command.setText("cd ~/Aster && bash scripts/aster-service.sh restart") })
                addView(toolbarButton("Status") { command.setText("cd ~/Aster && bash scripts/aster-service.sh status") })
                addView(toolbarButton("Logs") { command.setText("cd ~/Aster && bash scripts/aster-service.sh logs") })
                addView(toolbarButton("Doctor") { command.setText("cd ~/Aster && bash scripts/aster-doctor.sh") })
                addView(toolbarButton("Health") { command.setText("cd ~/Aster && bash scripts/aster-health.sh") })
                addView(toolbarButton("Update") { command.setText("cd ~/Aster && bash scripts/update-aster.sh") })
                addView(toolbarButton("Maintenance") { command.setText("cd ~/Aster && bash scripts/aster-maintenance.sh") })
                addView(toolbarButton("Shortcuts") { command.setText("cd ~/Aster && bash scripts/install-termux-shortcuts.sh") })
            }
            addView(HorizontalScrollView(this@MainActivity).apply {
                isHorizontalScrollBarEnabled = false
                addView(presets)
            })
            addView(command)
            addView(output, LinearLayout.LayoutParams(-1, dp(190)).apply { topMargin = dp(10) })
        }
        val dialog = AlertDialog.Builder(this).setTitle("Aster terminal")
            .setView(layout).setNegativeButton("Close", null)
            .setPositiveButton("Run command", null).create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val entered = command.text.toString().trim()
                if (entered.isEmpty()) {
                    output.text = "Enter a command first."
                    return@setOnClickListener
                }
                AlertDialog.Builder(this).setTitle("Confirm terminal command")
                    .setMessage("This command will execute in Termux with the permissions available to Termux:\n\n" +
                        entered.take(700) + (if (entered.length > 700) "…" else "") +
                        "\n\nIt may modify or delete files, install software or change device data. Continue only if you trust this command.")
                    .setNegativeButton("Cancel", null)
                    .setPositiveButton("Run in Termux") { _, _ ->
                        val requestId = TermuxBridge.runShellCommand(this, entered)
                        if (requestId == null) {
                            output.text = if (TermuxBridge.isCommandBusy(this)) {
                                "Another Termux command is currently running. Wait for it to finish, then retry."
                            } else {
                                "Termux rejected the command. Check RUN_COMMAND permission, allow-external-apps=true and that Termux is version 0.109 or newer."
                            }
                            return@setPositiveButton
                        }
                        output.text = "Running…"
                        var checks = 0
                        val poll = object : Runnable {
                            override fun run() {
                                val result = getSharedPreferences("aster_terminal", MODE_PRIVATE).getString("result_$requestId", null)
                                if (result != null) {
                                    output.text = result
                                    getSharedPreferences("aster_terminal", MODE_PRIVATE).edit()
                                        .remove("result_$requestId").remove("exit_$requestId")
                                        .remove("internal_error_$requestId").remove("result_time_$requestId")
                                        .remove("submitted_$requestId").remove("pending_$requestId").apply()
                                } else if (dialog.isShowing && checks++ < 360) {
                                    handler.postDelayed(this, 500)
                                } else if (dialog.isShowing) {
                                    output.text = "Still running or no response received after 3 minutes. The command may continue in Termux. Check Termux notifications and run Health Checkup."
                                }
                            }
                        }
                        handler.postDelayed(poll, 500)
                    }.show()
            }
        }
        dialog.show()
    }

    private fun showNotificationInbox() {
        val raw = getSharedPreferences("aster_notification_inbox", MODE_PRIVATE).getString("items", "[]") ?: "[]"
        val items = try { JSONArray(raw) } catch (_: Exception) { JSONArray() }
        val lines = ArrayList<String>()
        for (i in 0 until items.length()) {
            val item = items.optJSONObject(i) ?: continue
            val source = if (item.optString("package") == "com.discord") "Discord" else "Termux / Aster"
            val date = java.text.DateFormat.getDateTimeInstance().format(java.util.Date(item.optLong("postedAt")))
            lines.add("[$source] " + item.optString("title") + "\n" + item.optString("text") + "\n" + date)
        }
        val message = if (lines.isEmpty()) "No notifications captured yet. Notification access is optional for the private inbox. Use Connect alerts for Aster notifications." else lines.joinToString("\n\n")
        AlertDialog.Builder(this).setTitle("Aster notification inbox")
            .setMessage(message)
            .setNeutralButton("Clear inbox") { _, _ ->
                getSharedPreferences("aster_notification_inbox", MODE_PRIVATE).edit().remove("items").apply()

            }
            .setPositiveButton("Close", null).show()
    }

    private fun showNotificationComposer() {
        val title = EditText(this).apply { setText("Aster"); hint = "Notification title" }
        val body = EditText(this).apply { hint = "Write a notification…"; minLines = 2; maxLines = 5 }
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(8), dp(20), 0)
            addView(title)
            addView(body)
        }
        AlertDialog.Builder(this).setTitle("Send Android notification")
            .setView(layout).setNegativeButton("Cancel", null)
            .setPositiveButton("Send") { _, _ ->
                val text = body.text.toString().trim()
                if (text.isNotEmpty()) postLocalNotification(title.text.toString().trim().ifBlank { "Aster" }, text)
            }.show()
    }

    private fun postLocalNotification(title: String, text: String) {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 44)
            CompanionFeedback.showError(this, "Allow notifications, then send the alert again.")
            return
        }
        val open = PendingIntent.getActivity(this, 1, Intent(this, MainActivity::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val notification = android.app.Notification.Builder(this, "aster-activity")
            .setSmallIcon(R.drawable.aster_notification_icon).setContentTitle(title).setContentText(text)
            .setStyle(android.app.Notification.BigTextStyle().bigText(text)).setContentIntent(open).setAutoCancel(true).build()
        getSystemService(NotificationManager::class.java).notify((System.currentTimeMillis() % Int.MAX_VALUE).toInt(), notification)

    }

    private fun scheduleDashboardRetry() {
        if (dashboardRetry != null || attempts >= 12 || isFinishing || isDestroyed) return
        val retry = Runnable {
            dashboardRetry = null
            if (isFinishing || isDestroyed) return@Runnable
            attempts++
            webView.loadUrl("http://127.0.0.1:8787")
        }
        dashboardRetry = retry
        handler.postDelayed(retry, 1500)
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(NotificationChannel("aster-activity", "Aster activity", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Incoming Discord messages and Aster alerts."
            })
        }
    }

    private fun openNotificationAccess() {
        AlertDialog.Builder(this)
            .setTitle("Notification access")
            .setMessage("Notification access is optional and is used only for the private inbox that can read selected Discord and Termux notifications. Aster alerts now use Companion polling and do not require this permission.")
            .setNegativeButton("Not now", null)
            .setPositiveButton("Open settings") { _, _ ->
                try { startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
                catch (_: Exception) { CompanionFeedback.showError(this, "Open Android Settings → Notifications → Device & app notifications → Aster Companion.") }
            }.show()
    }

    private fun connectNativeAlerts() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 45)
            return
        }
        if (!TermuxBridge.hasPermission(this)) {
            showTermuxSetupHelp("Grant Run commands in Termux before connecting native notifications.")
            return
        }
        val bytes = ByteArray(32)
        java.security.SecureRandom().nextBytes(bytes)
        val token = bytes.joinToString("") { "%02x".format(it) }
        try {
            AsterSecretStore.put(this, "notification_token", token)
            getSharedPreferences("aster_notification_bridge", MODE_PRIVATE).edit().remove("token").apply()
        } catch (_: Exception) {
            status.text = "Could not securely store the notification credential."
            CompanionFeedback.showError(this, "Android Keystore could not store the notification token.")
            return
        }
        val requestId = TermuxBridge.configureNativeAlerts(this, token)
        if (requestId == null) {
            AsterSecretStore.remove(this, "notification_token")
            status.text = "Could not connect native notifications."
            CompanionFeedback.showError(this, "Termux rejected notification setup. Check its RUN_COMMAND permission.")
            return
        }
        status.text = "Connecting Aster Companion polling…"
        val output = TextView(this).apply {
            text = "Saving the Companion polling token in ~/Aster…"
            textSize = 12f
            typeface = android.graphics.Typeface.MONOSPACE
            setTextColor(0xFFE3EEF0.toInt())
            setPadding(dp(12), dp(12), dp(12), dp(12))
        }
        val scroll = android.widget.ScrollView(this).apply {
            addView(output, android.widget.FrameLayout.LayoutParams(-1, -2))
        }
        val dialog = AlertDialog.Builder(this).setTitle("Connect Aster alerts")
            .setView(scroll).setPositiveButton("Close", null).create()
        dialog.show()
        dialog.window?.setLayout((resources.displayMetrics.widthPixels * 0.92f).toInt(), dp(300))
        status.text = "Waiting for Termux to save the notification credential…"
        watchCommandResult(requestId, "notifications", output, dialog) { succeeded ->
            if (!succeeded) {
                AsterSecretStore.remove(this, "notification_token")
                stopService(Intent(this, CompanionNotificationPollingService::class.java))
                status.text = "Notification setup failed. The saved Android credential was cleared."
                CompanionFeedback.showError(this, "Termux could not save the notification credential. Check Activity, then reconnect alerts.")
                if (::companionUi.isInitialized) companionUi.refreshVisiblePage()
                return@watchCommandResult
            }
            try {
                if (Build.VERSION.SDK_INT >= 26) startForegroundService(Intent(this, CompanionNotificationPollingService::class.java))
                else startService(Intent(this, CompanionNotificationPollingService::class.java))
                status.text = "Aster alert polling is starting…"
            } catch (_: Exception) {
                AsterSecretStore.remove(this, "notification_token")
                status.text = "The alert service could not start."
                CompanionFeedback.showError(this, "Could not start Aster alert polling. Check notification permission and try again.")
            }
            if (::companionUi.isInitialized) companionUi.refreshVisiblePage()
        }
    }

    private fun connectApi() {
        if (companionApiToken().matches(Regex("[a-f0-9]{64}"))) {
            if (::companionUi.isInitialized) companionUi.openTab(1)
            return
        }
        requestApiCredential()
    }

    private fun requestApiCredential() {
        if (!TermuxBridge.isInstalled(this)) { showTermuxSetupHelp("Termux is required to connect the local Aster API."); return }
        if (!TermuxBridge.hasPermission(this)) { showTermuxSetupHelp("Grant Run commands in Termux before connecting the API."); return }
        runControl("api-connect")
    }

    private fun rotateApiConnection() {
        AlertDialog.Builder(this).setTitle("Reset Companion API connection")
            .setMessage("This creates a new Companion-only API credential, restarts Aster, and replaces the saved credential in Android Keystore. It does not change the notification token.")
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Reset API") { _, _ ->
                if (!TermuxBridge.isInstalled(this) || !TermuxBridge.hasPermission(this)) {
                    showTermuxSetupHelp("Grant Run commands in Termux before rotating the API credential.")
                } else {
                    AsterSecretStore.remove(this, "companion_api_token")
                    runControl("api-rotate")
                }
            }.show()
    }

    private fun companionApiToken(): String =
        AsterSecretStore.get(this, "companion_api_token").orEmpty()

    private fun apiRequest(
        method: String,
        path: String,
        token: String,
        body: JSONObject? = null,
        readTimeoutMs: Int = 5000,
        maxResponseBytes: Int = 8 * 1024 * 1024
    ): Pair<Int, String> {
        val connection = (java.net.URL("http://127.0.0.1:8788" + path).openConnection() as java.net.HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 5000
            readTimeout = readTimeoutMs
            useCaches = false
            setRequestProperty("Authorization", "Bearer " + token)
            setRequestProperty("Accept", "application/json")
            setRequestProperty("Connection", "close")
            if (body != null) { doOutput = true; setRequestProperty("Content-Type", "application/json") }
        }
        return try {
            if (body != null) connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            val code = connection.responseCode
            val stream = if (code in 200..299) connection.inputStream else connection.errorStream
            val response = stream?.use { input ->
                val output = java.io.ByteArrayOutputStream()
                val buffer = ByteArray(8192)
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    if (output.size() + count > maxResponseBytes) {
                        throw java.io.IOException("Aster API response exceeded the safe limit of " + (maxResponseBytes / 1024 / 1024) + " MB.")
                    }
                    output.write(buffer, 0, count)
                }
                String(output.toByteArray(), Charsets.UTF_8)
            }.orEmpty()
            code to response
        } finally { connection.disconnect() }
    }

    private fun mutateAgentConversation(method: String, path: String, body: JSONObject, callback: (String?, String?) -> Unit) {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) { callback(null, "Connect the Companion API first."); return }
        Thread {
            val result = try { apiRequest(method, path, token, body) } catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first in 200..299) callback(result.second, null)
                else callback(null, try { JSONObject(result.second).optString("error", "HTTP " + result.first) } catch (_: Exception) { "HTTP " + result.first })
            }
        }.start()
    }

    private fun cancelAgentChat(sessionId: String, messageId: String, callback: (Boolean, String?) -> Unit) {
        if (!sessionId.matches(Regex("[A-Za-z0-9_-]{1,80}")) || !messageId.matches(Regex("[A-Za-z0-9_-]{1,80}"))) { callback(false, "Invalid active chat request."); return }
        mutateAgentConversation("POST", "/api/v1/agent/chat/cancel", JSONObject().put("sessionId", sessionId).put("messageId", messageId)) { response, failure ->
            callback(response != null && JSONObject(response).optBoolean("cancelled"), failure)
        }
    }
    private fun getAgentChatActivity(sessionId: String, messageId: String, callback: (String?, String?) -> Unit) {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) { callback(null, "Connect the Companion API first."); return }
        Thread {
            val result = try { apiRequest("GET", "/api/v1/agent/chat/activity?sessionId=" + sessionId + "&messageId=" + messageId, token) }
                catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first == 200) callback(result.second, null)
                else callback(null, "Chat activity unavailable (HTTP " + result.first + ").")
            }
        }.start()
    }
    private fun deleteAgentConversation(id: String, callback: (String?, String?) -> Unit) {
        if (!id.matches(Regex("[A-Za-z0-9_-]{1,80}"))) { callback(null, "Invalid conversation identifier."); return }
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) { callback(null, "Connect the Companion API first."); return }
        Thread {
            val result = try { apiRequest("DELETE", "/api/v1/agent/conversations/" + id, token) }
                catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first in 200..299) callback(result.second, null)
                else callback(null, try { JSONObject(result.second).optString("error", "HTTP " + result.first) } catch (_: Exception) { "HTTP " + result.first })
            }
        }.start()
    }

    private fun renameAgentConversation(id: String, title: String, callback: (String?, String?) -> Unit) {
        if (!id.matches(Regex("[A-Za-z0-9_-]{1,80}"))) { callback(null, "Invalid conversation identifier."); return }
        mutateAgentConversation("PATCH", "/api/v1/agent/conversations/" + id, JSONObject().put("title", title), callback)
    }
    private fun forkAgentConversation(id: String, newId: String, title: String, callback: (String?, String?) -> Unit) {
        if (!id.matches(Regex("[A-Za-z0-9_-]{1,80}")) || !newId.matches(Regex("[A-Za-z0-9_-]{1,80}"))) { callback(null, "Invalid conversation identifier."); return }
        mutateAgentConversation("POST", "/api/v1/agent/conversations/" + id + "/fork", JSONObject().put("newSessionId", newId).put("title", title), callback)
    }

    private fun listAgentConversations(callback: (String?, String?) -> Unit) {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) { callback(null, "Connect the Companion API first."); return }
        Thread {
            val result = try { apiRequest("GET", "/api/v1/agent/conversations", token, readTimeoutMs = 30000, maxResponseBytes = 16 * 1024 * 1024) }
                catch (error: Exception) { 0 to (error.message ?: error.javaClass.simpleName) }
            runOnUiThread {
                if (result.first == 200) callback(result.second, null)
                else callback(null, "Could not load saved conversations (HTTP " + result.first + ").")
            }
        }.start()
    }

    private fun checkAgentChatStatus(callback: (String?, String?) -> Unit) {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) { callback(null, "Connect the Companion API first."); return }
        Thread {
            val result = try { apiRequest("GET", "/api/v1/agent/status", token) }
                catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first == 200) callback(result.second, null)
                else callback(null, "AI status check failed (HTTP " + result.first + ").")
            }
        }.start()
    }

    private fun loadAgentConversation(sessionId: String, callback: (String?, String?) -> Unit) {
        if (!sessionId.matches(Regex("[A-Za-z0-9_-]{1,80}"))) { callback(null, "Invalid conversation identifier."); return }
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) { callback(null, "Connect the Companion API first."); return }
        Thread {
            val result = try { apiRequest("GET", "/api/v1/agent/conversations/" + sessionId, token, readTimeoutMs = 60000, maxResponseBytes = 64 * 1024 * 1024) }
                catch (error: Exception) { 0 to (error.message ?: error.javaClass.simpleName) }
            runOnUiThread {
                if (result.first == 200) callback(result.second, null)
                else if (result.first == 404) callback(null, "Conversation archive did not contain this session (HTTP 404). The saved transcript was not cleared.")
                else callback(null, "Could not load this conversation (HTTP " + result.first + "). The saved transcript was not cleared.")
            }
        }.start()
    }

    private fun sendAgentChat(message: String, sessionId: String, messageId: String, callback: (String?, String?, String?) -> Unit) {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) {
            callback(null, "Connect the Companion API in Settings first.", null)
            return
        }
        Thread {
            val result = try {
                val (code, response) = apiRequest(
                    "POST", "/api/v1/agent/chat", token,
                    JSONObject().put("message", message).put("sessionId", sessionId).put("messageId", messageId),
                    600000
                )
                if (code !in 200..299) {
                    val detail = try { JSONObject(response).optString("error", JSONObject(response).optString("message", "HTTP " + code)) } catch (_: Exception) { "HTTP " + code }
                    Triple(null, detail, null)
                } else {
                    val body = JSONObject(response)
                    if (body.optString("status") == "cancelled") {
                        Triple(null, "Stopped by the user.", null)
                    } else if (body.optString("status") == "complete") {
                        val model = body.optJSONObject("modelInfo")
                        val modelLabel = model?.optString("modelLabel").orEmpty().ifBlank { model?.optString("model").orEmpty() }
                        val role = model?.optString("agentRole").orEmpty()
                        val provider = model?.optString("provider").orEmpty()
                        val providerVerified = model?.optBoolean("providerVerified", false) == true
                        val verified = model?.optBoolean("modelVerified", false) == true
                        val modelDisplay = listOf(
                            modelLabel,
                            role.takeIf { it.isNotBlank() },
                            provider.takeIf { providerVerified && it.isNotBlank() }?.let { "via " + it },
                            if (verified) "model-confirmed" else "selected route"
                        ).filterNotNull().filter { it.isNotBlank() }.joinToString(" · ").takeIf { it.isNotBlank() }
                        Triple(body.optString("reply").takeIf { it.isNotBlank() }, null, modelDisplay)
                    } else {
                        val base = body.optString("error", body.optString("message", "Aster could not complete that request."))
                        val failures = body.optJSONArray("failures")
                        val details = if (failures != null) (0 until failures.length()).mapNotNull { index ->
                            val item = failures.optJSONObject(index) ?: return@mapNotNull null
                            val model = item.optString("model", "model")
                            val reason = item.optString("reason", "request-failed")
                            val detail = item.optString("detail")
                            model + ": " + reason + if (detail.isNotBlank()) " — " + detail else ""
                        }.joinToString("\n") else ""
                        Triple(null, if (details.isNotBlank()) base + "\n\nDiagnostics:\n" + details.take(1200) else base, null)
                    }
                }
            } catch (error: Exception) {
                Triple(null, "Could not reach Aster. Confirm the bot is running. (" + error.javaClass.simpleName + ")", null)
            }
            runOnUiThread { callback(result.first, result.second, result.third) }
        }.start()
    }

    private fun showMemoryReader() {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) { connectApi(); return }
        Thread {
            val result = try { apiRequest("GET", "/api/v1/memory/reader/catalogue", token) }
                catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first != 200) {
                    AlertDialog.Builder(this).setTitle("Memory Reader unavailable")
                        .setMessage("The owner-only SQLite reader could not open Memory. HTTP " + result.first + "\n" + result.second.take(400))
                        .setPositiveButton("Retry") { _, _ -> showMemoryReader() }.setNegativeButton("Close", null).show()
                    return@runOnUiThread
                }
                try {
                    val root = JSONObject(result.second)
                    val catalogue = root.optJSONObject("catalogue") ?: JSONObject()
                    val folders = catalogue.optJSONArray("folders") ?: JSONArray()
                    val databases = root.optJSONArray("databases") ?: JSONArray()
                    val labels = ArrayList<String>()
                    val targets = ArrayList<Pair<String, String>>()
                    for (index in 0 until folders.length()) {
                        val item = folders.getJSONObject(index)
                        labels.add("📁 " + item.optString("name") + " · " + item.optInt("count") + " items")
                        targets.add("folder" to item.optString("path"))
                    }
                    for (databaseIndex in 0 until databases.length()) {
                        val database = databases.getJSONObject(databaseIndex)
                        val databaseName = database.optString("name", "memory.sqlite")
                        val tables = database.optJSONArray("tables") ?: JSONArray()
                        if (tables.length() == 0) {
                            labels.add("▣ " + databaseName + " · " + database.optString("error", "No readable tables"))
                            targets.add("database-error" to databaseName)
                        }
                        for (tableIndex in 0 until tables.length()) {
                            val item = tables.getJSONObject(tableIndex)
                            labels.add("▤ " + databaseName + " / " + item.optString("name") + " · " + item.optInt("rowCount") + " rows")
                            targets.add("table" to (databaseName + "|" + item.optString("name")))
                        }
                    }
                    val title = "Memory Reader · SQLite files"
                    AlertDialog.Builder(this).setTitle(title)
                        .setItems(labels.toTypedArray()) { _, which ->
                            val target = targets.getOrNull(which) ?: return@setItems
                            if (target.first == "folder") readMemoryFolder(target.second)
                            else if (target.first == "database-error") CompanionFeedback.showError(this, "No readable tables were found in " + target.second)
                            else {
                                val parts = target.second.split("|", limit = 2)
                                if (parts.size == 2) readMemoryTable(parts[1], parts[0])
                            }
                        }
                        .setNegativeButton("Close", null)
                        .setNeutralButton("Refresh") { _, _ -> showMemoryReader() }
                        .show()
                } catch (_: Exception) {
                    CompanionFeedback.showError(this, "Aster returned an unreadable Memory catalogue.")
                }
            }
        }.start()
    }

    private fun copyText(value: String) {
        val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(ClipData.newPlainText("Aster Memory", value))

    }

    private fun readMemoryFolder(folder: String, offset: Int = 0) {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) { connectApi(); return }
        val encoded = java.net.URLEncoder.encode(folder, "UTF-8")
        Thread {
            val result = try { apiRequest("GET", "/api/v1/memory/reader/folder?path=" + encoded + "&limit=50&offset=" + offset, token) }
                catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first != 200) {
                    AlertDialog.Builder(this).setTitle(folder).setMessage("Could not open this folder. HTTP " + result.first + "\n" + result.second.take(300))
                        .setPositiveButton("Close", null).show()
                    return@runOnUiThread
                }
                try {
                    val data = JSONObject(result.second)
                    val entries = data.optJSONArray("entries") ?: JSONArray()
                    val labels = Array(entries.length()) { index ->
                        val item = entries.getJSONObject(index)
                        when (item.optString("kind")) {
                            "folder" -> "📁 " + item.optString("name", item.optString("path"))
                            "document" -> "📄 " + item.optString("name", item.optString("title"))
                            "memory-record" -> "▤ " + item.optString("title", item.optString("id"))
                            else -> "▤ " + item.optString("title", item.optString("name", item.optString("id", "Record")))
                        }
                    }
                    val dialog = AlertDialog.Builder(this).setTitle(folder + " · " + data.optInt("total") + " items")
                        .setItems(labels) { _, which ->
                            val item = entries.getJSONObject(which)
                            val path = item.optString("path")
                            if (item.optString("kind") == "folder" && path.isNotBlank()) readMemoryFolder(path)
                            else {
                                val details = item.toString(2).take(12000)
                                AlertDialog.Builder(this).setTitle(item.optString("title", item.optString("name", item.optString("id", "Memory item"))))
                                    .setMessage(details).setPositiveButton("Close", null)
                                    .setNeutralButton("Copy") { _, _ -> copyText(details) }.show()
                            }
                        }.setNegativeButton("Back") { _, _ -> showMemoryReader() }
                        .setNeutralButton(if (data.optBoolean("hasMore")) "Next page" else "Refresh") { _, _ ->
                            if (data.optBoolean("hasMore")) readMemoryFolder(folder, offset + data.optInt("limit", 50))
                            else readMemoryFolder(folder, offset)
                        }
                    dialog.show()
                } catch (_: Exception) {
                    CompanionFeedback.showError(this, "Aster returned an unreadable folder listing.")
                }
            }
        }.start()
    }

    private fun readMemoryTable(table: String, database: String = "aster-memory.sqlite", offset: Int = 0) {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) { connectApi(); return }
        Thread {
            val result = try { apiRequest("GET", "/api/v1/memory/reader/table/" + table + "?database=" + java.net.URLEncoder.encode(database, "UTF-8") + "&limit=50&offset=" + offset, token) }
                catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first != 200) {
                    AlertDialog.Builder(this).setTitle(table).setMessage("Could not read this SQLite table. HTTP " + result.first + "\n" + result.second.take(300))
                        .setPositiveButton("Close", null).show()
                    return@runOnUiThread
                }
                try {
                    val data = JSONObject(result.second)
                    val rows = data.optJSONArray("rows") ?: JSONArray()
                    val labels = Array(rows.length()) { index ->
                        val row = rows.getJSONObject(index)
                        val title = when {
                            row.has("title") -> row.optString("title")
                            row.has("name") -> row.optString("name")
                            row.has("id") -> row.optString("id")
                            row.has("message_id") -> row.optString("message_id")
                            row.has("record_id") -> row.optString("record_id")
                            else -> "Row " + (offset + index + 1)
                        }
                        title.take(76)
                    }
                    AlertDialog.Builder(this).setTitle(table + " · " + data.optInt("total") + " rows")
                        .setItems(labels) { _, which ->
                            val details = rows.getJSONObject(which).toString(2).take(12000)
                            AlertDialog.Builder(this).setTitle(table + " row " + (offset + which + 1))
                                .setMessage(details).setPositiveButton("Close", null)
                                .setNeutralButton("Copy") { _, _ -> copyText(details) }.show()
                        }
                        .setNegativeButton("Back") { _, _ -> showMemoryReader() }
                        .setNeutralButton(if (data.optBoolean("hasMore")) "Next page" else "Refresh") { _, _ ->
                            if (data.optBoolean("hasMore")) readMemoryTable(table, database, offset + data.optInt("limit", 50))
                            else readMemoryTable(table, database, offset)
                        }.show()
                } catch (_: Exception) {
                    CompanionFeedback.showError(this, "Aster returned an unreadable SQLite table.")
                }
            }
        }.start()
    }

    private fun showAgentTasks() {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) { connectApi(); return }
        Thread {
            val result = try { apiRequest("GET", "/api/v1/agent/tasks?limit=50&includeSnoozed=true", token) }
                catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first != 200) {
                    AlertDialog.Builder(this).setTitle("Tasks unavailable").setMessage("Could not load Aster tasks. HTTP " + result.first)
                        .setPositiveButton("Retry") { _, _ -> showAgentTasks() }.setNegativeButton("Close", null).show()
                    return@runOnUiThread
                }
                try {
                    val tasks = JSONObject(result.second).optJSONArray("tasks") ?: JSONArray()
                    if (tasks.length() == 0) {
                        AlertDialog.Builder(this).setTitle("Aster Tasks").setMessage("There are no saved tasks yet.")
                            .setPositiveButton("Close", null).show()
                        return@runOnUiThread
                    }
                    val items = Array(tasks.length()) { tasks.getJSONObject(it) }
                    val labels = Array(items.size) { index ->
                        val item = items[index]
                        item.optString("title", item.optString("name", "Untitled task")) + " · " + item.optString("status", "unknown")
                    }
                    AlertDialog.Builder(this).setTitle("Aster Tasks")
                        .setItems(labels) { _, which ->
                            val item = items[which]
                            val detail = item.toString(2).take(5000)
                            AlertDialog.Builder(this).setTitle(item.optString("title", "Task"))
                                .setMessage(detail).setPositiveButton("Close", null).show()
                        }.setNegativeButton("Close", null).setNeutralButton("Refresh") { _, _ -> showAgentTasks() }.show()
                } catch (_: Exception) {
                    CompanionFeedback.showError(this, "Aster returned an unreadable task list.")
                }
            }
        }.start()
    }

    private fun showAccessControl() {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) { connectApi(); return }
        Thread {
            val result = try { apiRequest("GET", "/api/v1/access-control", token) }
                catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first != 200) {
                    AlertDialog.Builder(this).setTitle("Access control unavailable")
                        .setMessage("Owner access is required. HTTP " + result.first + "\n" + result.second.take(300))
                        .setPositiveButton("Close", null).show()
                    return@runOnUiThread
                }
                try {
                    val data = JSONObject(result.second)
                    val users = EditText(this).apply {
                        hint = "Discord user IDs, comma or newline separated"
                        setText((data.optJSONArray("authorisedUserIds") ?: JSONArray()).let { array -> (0 until array.length()).joinToString(", ") { array.optString(it) } })
                        minLines = 2; maxLines = 5; setTextColor(Color.WHITE)
                    }
                    val guilds = EditText(this).apply {
                        hint = "Discord server IDs, comma or newline separated"
                        setText((data.optJSONArray("allowedGuildIds") ?: JSONArray()).let { array -> (0 until array.length()).joinToString(", ") { array.optString(it) } })
                        minLines = 2; maxLines = 5; setTextColor(Color.WHITE)
                    }
                    val form = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(24, 8, 24, 4) }
                    form.addView(android.widget.TextView(this).apply { text = "Allowed Users"; setTextColor(Color.WHITE) })
                    form.addView(users)
                    form.addView(android.widget.TextView(this).apply { text = "Allowed Servers"; setTextColor(Color.WHITE); setPadding(0, 12, 0, 0) })
                    form.addView(guilds)
                    AlertDialog.Builder(this).setTitle("Aster Access Control").setView(form)
                        .setNegativeButton("Cancel", null)
                        .setPositiveButton("Save") { _, _ ->
                            fun parse(input: String) = input.split(',', '\n', '\r', ' ', '\t').map { it.trim() }.filter { it.isNotEmpty() }
                            val body = JSONObject().put("authorisedUserIds", JSONArray(parse(users.text.toString())))
                                .put("allowedGuildIds", JSONArray(parse(guilds.text.toString())))
                            Thread {
                                val saved = try { apiRequest("PUT", "/api/v1/access-control", token, body) }
                                    catch (error: Exception) { 0 to error.javaClass.simpleName }
                                runOnUiThread {
                                    if (saved.first in 200..299) {

                                    } else {
                                        AlertDialog.Builder(this).setTitle("Access settings not saved")
                                            .setMessage("Aster rejected the change. HTTP " + saved.first + "\n" + saved.second.take(500))
                                            .setPositiveButton("Close", null).show()
                                    }
                                }
                            }.start()
                        }.show()
                } catch (_: Exception) {
                    CompanionFeedback.showError(this, "Aster returned unreadable access settings.")
                }
            }
        }.start()
    }

    private fun setAgentVisibility(action: String, section: String) {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) { connectApi(); return }
        val body = JSONObject().put("action", action).put("section", section)
        Thread {
            val result = try { apiRequest("POST", "/api/v1/agent/visibility", token, body) }
                catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first in 200..299) {
                    val state = JSONObject(result.second)
                    val hidden = state.optJSONArray("hidden") ?: JSONArray()
                    val folders = state.optJSONArray("hiddenFolders") ?: JSONArray()
                    val hiddenLabels = (0 until hidden.length()).map { hidden.optString(it) }
                    val folderLabels = (0 until folders.length()).map { folders.optString(it) }
                    val summary = "Hidden sections: " + hiddenLabels.joinToString().ifBlank { "none" } +
                        "\nHidden folders: " + folderLabels.joinToString().ifBlank { "none" }

                } else {
                    CompanionFeedback.showError(this, "Could not change AI visibility (HTTP " + result.first + ").")
                }
            }
        }.start()
    }

    private fun testOpenRouterConnection() {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) { connectApi(); return }
        status.text = "Testing OpenRouter key and provider connectivity…"
        Thread {
            val result = try { apiRequest("POST", "/api/v1/agent/provider-test", token, JSONObject()) }
                catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first == 200) {
                    val data = try { JSONObject(result.second) } catch (_: Exception) { JSONObject() }
                    val label = data.optString("label").takeIf { it.isNotBlank() } ?: "OpenRouter key"
                    val remaining = if (data.has("limitRemaining") && !data.isNull("limitRemaining")) {
                        "\nProvider quota remaining: " + data.optDouble("limitRemaining")
                    } else ""
                    AlertDialog.Builder(this).setTitle("OpenRouter connected")
                        .setMessage("$label was accepted by OpenRouter.\n\nThis test did not request a model response or consume Aster's AI request allowance.$remaining")
                        .setPositiveButton("Close", null).show()
                    status.text = "OpenRouter key validated successfully."
                } else {
                    val message = try { JSONObject(result.second).optString("message", JSONObject(result.second).optString("error", result.second)) }
                        catch (_: Exception) { result.second }
                    AlertDialog.Builder(this).setTitle("OpenRouter connection failed")
                        .setMessage(message.ifBlank { "Could not validate the OpenRouter key. HTTP " + result.first })
                        .setPositiveButton("Close", null).show()
                    status.text = "OpenRouter connection test failed. See the diagnostic message."
                }
            }
        }.start()
    }

    private fun showAgentVisibility() {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) { connectApi(); return }
        val choices = arrayOf(
            "Hide Instructions", "Show Instructions", "Hide Core", "Show Core",
            "Hide Memory", "Show Memory", "Hide History", "Show History",
            "Hide Conversation", "Show Conversation", "Hide Servers", "Show Servers",
            "Hide Users", "Show Users", "Hide Misc", "Show Misc", "Hide Archive", "Show Archive",
            "Hide All", "Show All"
        )
        AlertDialog.Builder(this).setTitle("AI Context Visibility")
            .setItems(choices) { _, which ->
                val parts = choices[which].split(" ", limit = 2)
                val body = JSONObject().put("action", parts[0].lowercase()).put("section", parts[1].lowercase())
                Thread {
                    val result = try { apiRequest("POST", "/api/v1/agent/visibility", token, body) }
                        catch (error: Exception) { 0 to error.javaClass.simpleName }
                    runOnUiThread {
                        if (result.first in 200..299) {
                            val state = JSONObject(result.second)
                            val hidden = state.optJSONArray("hidden") ?: JSONArray()
                            val folders = state.optJSONArray("hiddenFolders") ?: JSONArray()
                            val hiddenLabels = (0 until hidden.length()).map { hidden.optString(it) }
                            val folderLabels = (0 until folders.length()).map { folders.optString(it) }
                            val summary = "Hidden sections: " + hiddenLabels.joinToString().ifBlank { "none" } +
                                "\nHidden folders: " + folderLabels.joinToString().ifBlank { "none" }

                        } else {
                            CompanionFeedback.showError(this, "Could not change AI visibility (HTTP " + result.first + ").")
                        }
                    }
                }.start()
            }.setNegativeButton("Close", null).show()
    }

    private fun loadPendingActionsForUi(callback: (String?, JSONArray?) -> Unit) {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) {
            callback("Connect the Companion API to load approval requests.", null)
            return
        }
        Thread {
            val result = try { apiRequest("GET", "/api/v1/actions/pending", token) }
                catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first == 200) {
                    val items = try { JSONObject(result.second).optJSONArray("actions") ?: JSONArray() } catch (_: Exception) { null }
                    callback(if (items == null) "Aster returned an unreadable approval list." else null, items)
                } else {
                    callback("Could not load approvals (HTTP " + result.first + "). " + result.second.take(180), null)
                }
            }
        }.start()
    }

    private fun resumeAgentTask(taskId: String, callback: (String?, String?) -> Unit) {
        if (!taskId.matches(Regex("[A-Za-z0-9_-]{1,80}"))) { callback("Invalid task identifier.", null); return }
        mutateAgentConversation("POST", "/api/v1/agent/tasks/" + taskId + "/resume", JSONObject().put("approved", true), callback)
    }

    private fun createAgentTask(title: String, goal: String, callback: (String?, String?) -> Unit) {
        val body = JSONObject()
            .put("title", title.take(180))
            .put("goal", goal.take(4000))
            .put("steps", JSONArray().put(JSONObject().put("title", goal.take(180))))
            .put("source", "companion")
        mutateAgentConversation("POST", "/api/v1/agent/tasks", body, callback)
    }

    private fun loadAgentTasksForUi(callback: (String?, JSONArray?) -> Unit) {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) {
            callback("Connect the Companion API to load tasks.", null)
            return
        }
        Thread {
            val result = try { apiRequest("GET", "/api/v1/agent/tasks?limit=50&includeSnoozed=true", token) }
                catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first == 200) {
                    val items = try { JSONObject(result.second).optJSONArray("tasks") ?: JSONArray() } catch (_: Exception) { null }
                    callback(if (items == null) "Aster returned an unreadable task list." else null, items)
                } else {
                    callback("Could not load tasks (HTTP " + result.first + "). " + result.second.take(180), null)
                }
            }
        }.start()
    }

    private fun loadDiscordDeliveriesForUi(callback: (String?, JSONArray?) -> Unit) {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) { callback("Connect the Companion API to view Discord deliveries.", null); return }
        Thread {
            val result = try { apiRequest("GET", "/api/v1/discord/deliveries?limit=100", token) } catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first == 200) {
                    val deliveries = try { JSONObject(result.second).optJSONArray("deliveries") ?: JSONArray() } catch (_: Exception) { null }
                    callback(if (deliveries == null) "Aster returned an unreadable delivery list." else null, deliveries)
                } else callback("Could not load Discord deliveries (HTTP " + result.first + "). " + result.second.take(180), null)
            }
        }.start()
    }

    private fun createDiscordDeliveryForUi(body: JSONObject, callback: (String?, JSONObject?) -> Unit) {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) { callback("Connect the Companion API to create a delivery.", null); return }
        Thread {
            val result = try { apiRequest("POST", "/api/v1/discord/deliveries", token, body) } catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first == 202) {
                    val delivery = try { JSONObject(result.second).optJSONObject("delivery") } catch (_: Exception) { null }
                    callback(if (delivery == null) "Aster returned an unreadable delivery proposal." else null, delivery)
                } else callback("Delivery proposal failed (HTTP " + result.first + "). " + result.second.take(220), null)
            }
        }.start()
    }

    private fun approveDiscordDeliveryForUi(id: String, fireNow: Boolean, callback: (String?, JSONObject?) -> Unit) {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}")) || !id.matches(Regex("[a-f0-9-]{36}", RegexOption.IGNORE_CASE))) { callback("A valid Companion connection and delivery ID are required.", null); return }
        val body = JSONObject().put("fireNow", fireNow)
        Thread {
            val result = try { apiRequest("POST", "/api/v1/discord/deliveries/" + id + "/approve", token, body) } catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first in 200..299) {
                    val delivery = try { JSONObject(result.second).optJSONObject("delivery") } catch (_: Exception) { null }
                    callback(if (delivery == null) "Aster returned an unreadable delivery receipt." else null, delivery)
                } else callback("Delivery approval failed (HTTP " + result.first + "). " + result.second.take(220), null)
            }
        }.start()
    }

    private fun cancelDiscordDeliveryForUi(id: String, callback: (String?, JSONObject?) -> Unit) {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}")) || !id.matches(Regex("[a-f0-9-]{36}", RegexOption.IGNORE_CASE))) { callback("A valid Companion connection and delivery ID are required.", null); return }
        Thread {
            val result = try { apiRequest("POST", "/api/v1/discord/deliveries/" + id + "/cancel", token, JSONObject()) } catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first in 200..299) {
                    val delivery = try { JSONObject(result.second).optJSONObject("delivery") } catch (_: Exception) { null }
                    callback(if (delivery == null) "Aster returned an unreadable cancellation receipt." else null, delivery)
                } else callback("Delivery cancellation failed (HTTP " + result.first + "). " + result.second.take(220), null)
            }
        }.start()
    }

    private fun rescheduleDiscordDeliveryForUi(id: String, scheduledAt: String, callback: (String?, JSONObject?) -> Unit) {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}")) || !id.matches(Regex("[a-f0-9-]{36}", RegexOption.IGNORE_CASE))) { callback("A valid Companion connection and delivery ID are required.", null); return }
        val body = JSONObject().put("scheduledAt", scheduledAt)
        Thread {
            val result = try { apiRequest("POST", "/api/v1/discord/deliveries/" + id + "/reschedule", token, body) } catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first in 200..299) {
                    val delivery = try { JSONObject(result.second).optJSONObject("delivery") } catch (_: Exception) { null }
                    callback(if (delivery == null) "Aster returned an unreadable reschedule receipt." else null, delivery)
                } else callback("Delivery reschedule failed (HTTP " + result.first + "). " + result.second.take(220), null)
            }
        }.start()
    }

    private fun resolveDiscordDeliveryForUi(id: String, sent: Boolean, callback: (String?, JSONObject?) -> Unit) {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}")) || !id.matches(Regex("[a-f0-9-]{36}", RegexOption.IGNORE_CASE))) { callback("A valid Companion connection and delivery ID are required.", null); return }
        val body = JSONObject().put("sent", sent)
        Thread {
            val result = try { apiRequest("POST", "/api/v1/discord/deliveries/" + id + "/resolve", token, body) } catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first in 200..299) {
                    val delivery = try { JSONObject(result.second).optJSONObject("delivery") } catch (_: Exception) { null }
                    callback(if (delivery == null) "Aster returned an unreadable delivery resolution." else null, delivery)
                } else callback("Delivery resolution failed (HTTP " + result.first + "). " + result.second.take(220), null)
            }
        }.start()
    }

    private fun loadCodeFilesForUi(callback: (String?, JSONArray?) -> Unit) {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) { callback("Connect the Companion API to use Code.", null); return }
        Thread {
            val result = try { apiRequest("GET", "/api/v1/code/files", token) } catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first == 200) {
                    val files = try { JSONObject(result.second).optJSONArray("files") ?: JSONArray() } catch (_: Exception) { null }
                    callback(if (files == null) "Aster returned an unreadable file list." else null, files)
                } else callback("Could not load Code files (HTTP " + result.first + "). " + result.second.take(180), null)
            }
        }.start()
    }

    private fun readCodeFileForUi(name: String, callback: (String?, String?) -> Unit) {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) { callback("Connect the Companion API to use Code.", null); return }
        val encoded = java.net.URLEncoder.encode(name, "UTF-8").replace("+", "%20")
        Thread {
            val result = try { apiRequest("GET", "/api/v1/code/files/" + encoded, token) } catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first == 200) {
                    val content = try { JSONObject(result.second).getJSONObject("file").getString("content") } catch (_: Exception) { null }
                    callback(if (content == null) "Aster returned an unreadable file." else null, content)
                } else callback("Could not read " + name + " (HTTP " + result.first + "). " + result.second.take(180), null)
            }
        }.start()
    }

    private fun proposeCodeActionForUi(operation: String, name: String, content: String?, callback: (String?, JSONObject?) -> Unit) {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) { callback("Connect the Companion API to use Code.", null); return }
        val body = JSONObject().put("operation", operation).put("name", name)
        if (content != null) body.put("content", content)
        Thread {
            val result = try { apiRequest("POST", "/api/v1/code/proposals", token, body) } catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first == 202) {
                    val action = try { JSONObject(result.second).optJSONObject("action") } catch (_: Exception) { null }
                    callback(if (action == null) "Aster returned an unreadable approval request." else null, action)
                } else callback("Could not submit Code approval (HTTP " + result.first + "). " + result.second.take(220), null)
            }
        }.start()
    }

    private fun showPendingActions() {
        val token = companionApiToken()
        if (!token.matches(Regex("[a-f0-9]{64}"))) {
            AlertDialog.Builder(this).setTitle("Connect Aster API")
                .setMessage("Connect the Companion to Aster local API first. This credential is separate from notification delivery.")
                .setNegativeButton("Close", null).setPositiveButton("Connect API") { _, _ -> connectApi() }.show()
            return
        }
        status.text = "Loading pending Aster actions…"
        Thread {
            val result = try { apiRequest("GET", "/api/v1/actions/pending", token) } catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first != 200) {
                    status.text = "Aster API is unavailable or the Companion credential needs reconnecting."
                    val message = if (result.first == 401) {
                        "The saved Companion API credential was rejected. Reset API to rotate the credential, restart Aster and reconnect. The notification connection is unaffected."
                    } else {
                        "Could not load pending actions. Confirm Aster is running and the local API is available. HTTP " + result.first
                    }
                    AlertDialog.Builder(this).setTitle("Aster actions unavailable")
                        .setMessage(message)
                        .setPositiveButton(if (result.first == 401) "Reset API" else "Retry") { _, _ ->
                            if (result.first == 401) rotateApiConnection() else showPendingActions()
                        }.setNegativeButton("Close", null).show()
                    return@runOnUiThread
                }
                try {
                    val actions = JSONObject(result.second).optJSONArray("actions") ?: JSONArray()
                    if (actions.length() == 0) {
                        status.text = "Aster API connected · no pending actions."
                        AlertDialog.Builder(this).setTitle("Pending Aster actions").setMessage("There are no actions waiting for your approval.").setPositiveButton("Close", null).show()
                        return@runOnUiThread
                    }
                    val labels = Array(actions.length()) { index ->
                        val action = actions.getJSONObject(index)
                        action.optString("title", action.optString("type", "Action")) + " · " + action.optString("client", "local client") + " · " + action.optString("targetName", action.optString("targetId", "unknown target"))
                    }
                    val items = Array(actions.length()) { index -> actions.getJSONObject(index) }
                    status.text = "Aster API connected · " + actions.length() + " pending action(s)."
                    AlertDialog.Builder(this).setTitle("Pending Aster actions")
                        .setItems(labels) { _, which -> showActionDetails(items[which]) }
                        .setNegativeButton("Close", null).setNeutralButton("Refresh") { _, _ -> showPendingActions() }.show()
                } catch (_: Exception) {
                    status.text = "Aster returned an unreadable pending-action list."
                    CompanionFeedback.showError(this, "Could not read pending actions.")
                }
            }
        }.start()
    }

    private fun showActionDetails(action: JSONObject) {
        val type = action.optString("type")
        val isDelete = (type == "code_workspace" && action.optString("operation") == "delete") || type == "delete_own_message" || (type == "thread_moderation" && action.optString("operation") == "delete") || (type == "automod_rule_change" && action.optString("operation") == "delete")
        val isBan = type == "ban_member"
        val isKick = type == "kick_member"
        val isPurge = type == "purge_messages"
        val isStructureDelete = type == "structure_change" && action.optString("operation") in setOf("delete_channel", "delete_role", "delete_channel_permission")
        val isPrune = type == "prune_members"
        val isModeration = type in setOf("timeout_member", "ban_member", "kick_member", "unban_member", "clear_timeout_member", "purge_messages", "set_member_nickname", "member_role_change", "voice_member_action")
        val message = buildString {
            append("Requested by: ").append(action.optString("client")).append("\n")
            append("Destination: ").append(action.optString("targetName", action.optString("targetId"))).append("\n")
            if (type == "code_workspace") {
                append("Workspace file: ").append(action.optString("targetName")).append("\n")
                append("Operation: ").append(action.optString("operation")).append("\n")
                if (action.optString("fileHash").isNotBlank()) append("SHA-256: ").append(action.optString("fileHash")).append("\n")
            } else if (type == "access_control_change") {
                append("Scope: Allowed Users and Allowed Servers\n")
            } else if (type == "thread_moderation") {
                append("Server ID: ").append(action.optString("guildId")).append("\n")
                append("Thread ID: ").append(action.optString("channelId")).append("\n")
                append("Operation: ").append(action.optString("operation")).append("\n")
            } else if (type == "automod_rule_change") {
                append("Server ID: ").append(action.optString("guildId")).append("\n")
                append("AutoMod rule ID: ").append(action.optString("ruleId", "(new rule)")).append("\n")
                append("Operation: ").append(action.optString("operation")).append("\n")
            } else if (isPrune) {
                append("Server ID: ").append(action.optString("guildId")).append("\n")
                append("Inactive for: ").append(action.optInt("days")).append(" days\n")
            } else if (isModeration) {
                append("Server ID: ").append(action.optString("guildId")).append("\n")
                append("Member/User ID: ").append(action.optString("memberId", action.optString("userId", action.optString("targetId")))).append("\n")
                if (action.optString("channelId").isNotBlank()) append("Channel ID: ").append(action.optString("channelId")).append("\n")
                if (action.optString("roleId").isNotBlank()) append("Role ID: ").append(action.optString("roleId")).append("\n")
                if (action.optString("operation").isNotBlank()) append("Operation: ").append(action.optString("operation")).append("\n")
            } else if (type == "structure_change") {
                append("Server ID: ").append(action.optString("guildId")).append("\n")
                if (action.optString("channelId").isNotBlank()) append("Channel ID: ").append(action.optString("channelId")).append("\n")
                if (action.optString("roleId").isNotBlank()) append("Role ID: ").append(action.optString("roleId")).append("\n")
                if (action.optString("targetId").isNotBlank()) append("Permission target ID: ").append(action.optString("targetId")).append("\n")
                append("Operation: ").append(action.optString("operation")).append("\n")
            } else append("Channel ID: ").append(action.optString("targetId")).append("\n")
            if (action.optString("messageId").isNotBlank()) append("Message: ").append(action.optString("messageId")).append("\n")
            append("Expires: ").append(action.optString("expiresAt")).append("\n\n")
            append(action.optString("preview", "(No preview)"))
        }
        val positiveLabel = when {
            isDelete -> "Review deletion"
            isBan -> "Review ban"
            isKick -> "Review kick"
            isPurge -> "Review purge"
            isPrune -> "Review member prune"
            isStructureDelete -> "Review deletion"
            type == "automod_rule_change" && action.optString("operation") == "delete" -> "Review rule deletion"
            type == "thread_moderation" && action.optString("operation") == "delete" -> "Review thread deletion"
            else -> "Approve"
        }
        AlertDialog.Builder(this).setTitle(action.optString("title", "Aster action")).setMessage(message)
            .setNegativeButton("Reject") { _, _ -> resolvePendingAction(action, false) }
            .setNeutralButton("Back", null)
            .setPositiveButton(positiveLabel) { _, _ ->
                when {
                    isDelete || isStructureDelete -> {
                        AlertDialog.Builder(this).setTitle("Confirm permanent deletion")
                            .setMessage((if (type == "code_workspace") "This permanently deletes the exact Code workspace file shown above and cannot be undone.\n\n" else "This deletes the exact Discord target shown above and cannot be undone.\n\n") + message)
                            .setNegativeButton("Cancel", null).setPositiveButton("Delete permanently") { _, _ -> resolvePendingAction(action, true) }.show()
                    }
                    isBan -> {
                        AlertDialog.Builder(this).setTitle("Confirm permanent ban")
                            .setMessage("This will ban the selected member from the server. Check the member and server IDs carefully.\n\n" + message)
                            .setNegativeButton("Cancel", null).setPositiveButton("Approve ban") { _, _ -> resolvePendingAction(action, true) }.show()
                    }
                    isKick -> {
                        AlertDialog.Builder(this).setTitle("Confirm member kick")
                            .setMessage("This removes the selected member from the server. They may rejoin if they have an invite.\n\n" + message)
                            .setNegativeButton("Cancel", null).setPositiveButton("Approve kick") { _, _ -> resolvePendingAction(action, true) }.show()
                    }
                    isPurge -> {
                        AlertDialog.Builder(this).setTitle("Confirm message purge")
                            .setMessage("Only the exact message IDs shown in the proposal will be deleted. Discord may skip messages older than 14 days.\n\n" + message)
                            .setNegativeButton("Cancel", null).setPositiveButton("Approve purge") { _, _ -> resolvePendingAction(action, true) }.show()
                    }
                    isPrune -> {
                        AlertDialog.Builder(this).setTitle("Confirm inactive-member prune")
                            .setMessage("This removes every eligible inactive member matching the requested age and role filters. Review the exact scope before continuing.\n\n" + message)
                            .setNegativeButton("Cancel", null).setPositiveButton("Approve prune") { _, _ -> resolvePendingAction(action, true) }.show()
                    }
                    else -> {
                        AlertDialog.Builder(this).setTitle("Approve this action?")
                            .setMessage("Aster will perform exactly the action shown above. This approval can be used only once, and live Discord permissions will be checked again.")
                            .setNegativeButton("Cancel", null).setPositiveButton("Approve once") { _, _ -> resolvePendingAction(action, true) }.show()
                    }
                }
            }.show()
    }

    private fun resolvePendingAction(action: JSONObject, approve: Boolean) {
        val token = companionApiToken()
        val id = action.optString("id")
        if (!id.matches(Regex("[a-f0-9-]{36}", RegexOption.IGNORE_CASE))) { CompanionFeedback.showError(this, "Invalid action identifier."); return }
        val route = "/api/v1/actions/" + id + if (approve) "/approve" else "/reject"
        val body = JSONObject()
        if (approve) {
            val type = action.optString("type")
            val operation = action.optString("operation")
            val confirmation = when {
                type == "code_workspace" && operation == "delete" -> "DELETE FILE " + action.optString("targetName")
                type == "delete_own_message" -> "DELETE " + action.optString("messageId")
                type == "structure_change" && operation == "delete_channel_permission" ->
                    "DELETE delete_channel_permission " + action.optString("channelId") + " " + action.optString("targetId")
                type == "structure_change" && operation in setOf("delete_channel", "delete_role") ->
                    "DELETE " + operation + " " + if (operation == "delete_role") action.optString("roleId") else action.optString("channelId")
                type == "thread_moderation" && operation == "delete" -> "DELETE THREAD " + action.optString("channelId")
                type == "automod_rule_change" && operation == "delete" -> "DELETE AUTOMOD " + action.optString("ruleId")
                type == "prune_members" -> "PRUNE " + action.optInt("days") + " DAYS"
                else -> ""
            }
            if (confirmation.isNotEmpty()) body.put("confirmation", confirmation)
        }
        status.text = if (approve) "Submitting approval to Aster…" else "Rejecting Aster action…"
        Thread {
            val result = try { apiRequest("POST", route, token, body) } catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first in 200..299) {
                    status.text = if (approve) "Aster action approved and executed." else "Aster action rejected."
                    if (approve && action.optString("type") == "code_workspace" && action.optString("operation") == "run") {
                        val details = try { JSONObject(result.second).optJSONObject("result") } catch (_: Exception) { null }
                        if (details != null) {
                            val artifacts = details.optJSONArray("artifacts") ?: JSONArray()
                            val warnings = details.optJSONArray("artifactWarnings") ?: JSONArray()
                            val output = buildString {
                                append("Exit code: ").append(details.optInt("exitCode", -1)).append("\n")
                                if (details.optBoolean("timedOut")) append("Execution timed out.\n")
                                if (artifacts.length() > 0) {
                                    append("\nGenerated files waiting for approval in Work:\n")
                                    for (index in 0 until artifacts.length()) {
                                        val artifact = artifacts.optJSONObject(index) ?: continue
                                        append("• ").append(artifact.optString("name")).append(" · ").append(artifact.optLong("size")).append(" bytes\n")
                                    }
                                }
                                if (details.optBoolean("artifactsTruncated")) append("Some generated files exceeded the sandbox output limits and were not imported.\n")
                                for (index in 0 until warnings.length()) {
                                    val warning = warnings.optJSONObject(index) ?: continue
                                    append("Skipped ").append(warning.optString("name")).append(": ").append(warning.optString("reason")).append("\n")
                                }
                                val stdout = details.optString("stdout")
                                val stderr = details.optString("stderr")
                                if (stdout.isNotBlank()) append("\nSTDOUT\n").append(stdout)
                                if (stderr.isNotBlank()) append("\nSTDERR\n").append(stderr)
                                if (isEmpty()) append("No output.")
                            }.take(10000)
                            AlertDialog.Builder(this).setTitle("Code execution result").setMessage(output)
                                .setPositiveButton(if (artifacts.length() > 0) "Open Work" else "Close") { _, _ ->
                                    if (artifacts.length() > 0 && ::companionUi.isInitialized) companionUi.openTab(5)
                                }.show()
                        }
                    }
                    if (::companionUi.isInitialized) companionUi.refreshVisiblePage()
                } else {
                    status.text = "Aster could not resolve that action."
                    AlertDialog.Builder(this).setTitle("Action was not completed")
                        .setMessage("Aster rejected the approval or the action is no longer pending. HTTP " + result.first + "\n" + result.second.take(400))
                        .setPositiveButton("Refresh") { _, _ -> if (::companionUi.isInitialized) companionUi.refreshVisiblePage() else showPendingActions() }.setNegativeButton("Close", null).show()
                }
            }
        }.start()
    }
    private fun stopCompanionNotificationPolling() {
        stopService(Intent(this, CompanionNotificationPollingService::class.java))
        status.text = "Aster alert polling stopped."

        handler.postDelayed({
            if (::companionUi.isInitialized) companionUi.refreshVisiblePage()
        }, 350)
    }

    private fun sendTestNotification() = showNotificationComposer()

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 43) {
            if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) runControl("start", false)
            else showTermuxSetupHelp("Android did not grant Termux command permission.")
        } else if (requestCode == 44 && grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            sendTestNotification()
        } else if (requestCode == 45) {
            if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                connectNativeAlerts()
            } else {
                status.text = "Notification permission was not granted."
                CompanionFeedback.showError(this, "Allow Aster Companion notifications in Android Settings before connecting alerts.")
            }
        }
    }

    override fun onBackPressed() {
        if (::companionUi.isInitialized && companionUi.handleBack()) return
        super.onBackPressed()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (::companionUi.isInitialized) companionUi.refreshVisiblePage()
        if (::webView.isInitialized) webView.onResume()
        ViewCompat.requestApplyInsets(window.decorView)
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) webView.onResume()
    }

    override fun onPause() {
        if (::companionUi.isInitialized) companionUi.saveDraftNow()
        if (::webView.isInitialized) webView.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        if (::webView.isInitialized) {
            webView.stopLoading()
            webView.destroy()
        }
        super.onDestroy()
    }
}
