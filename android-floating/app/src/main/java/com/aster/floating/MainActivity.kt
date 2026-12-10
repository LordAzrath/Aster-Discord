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
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var status: TextView
    private val handler = Handler(Looper.getMainLooper())
    private var attempts = 0
    private var dashboardRetry: Runnable? = null
    private val filePickerRequest = 4101
    private val folderPickerRequest = 4102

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
        status.text = "Local dashboard · use Start when you want to run Aster. Opening Companion will not start or restart the bot."
    }

    private fun buildInterface() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.rgb(7, 14, 24))
            setPadding(dp(10), dp(8), dp(10), dp(8))
            ViewCompat.setOnApplyWindowInsetsListener(this) { view, insets ->
                val bars = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
                )
                view.setPadding(bars.left + dp(10), bars.top + dp(8), bars.right + dp(10), bars.bottom + dp(8))
                insets
            }
        }

        val topScroll = android.widget.ScrollView(this).apply {
            isFillViewport = false
            isVerticalScrollBarEnabled = false
            clipToPadding = false
            overScrollMode = View.OVER_SCROLL_IF_CONTENT_SCROLLS
        }
        val topContent = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, 0, 0, dp(2))
        }
        topScroll.addView(topContent, android.widget.FrameLayout.LayoutParams(-1, -2))

        val hero = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(14), dp(12), dp(14), dp(12))
            background = GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                intArrayOf(0xFF24445A.toInt(), 0xFF102B40.toInt(), 0xFF091725.toInt())
            ).apply {
                cornerRadius = dp(20).toFloat()
                setStroke(dp(1), 0xFF527D8D.toInt())
            }
            elevation = dp(3).toFloat()
        }
        val mark = ImageView(this).apply {
            setImageResource(R.drawable.aster_launcher_foreground)
            scaleType = ImageView.ScaleType.FIT_CENTER
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(0xFF0A1B29.toInt())
                setStroke(dp(1), 0xFF8ABBC2.toInt())
            }
            setPadding(dp(5), dp(5), dp(5), dp(5))
            contentDescription = "Aster star"
        }
        hero.addView(mark, LinearLayout.LayoutParams(dp(54), dp(54)))
        val brandText = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(13), 0, 0, 0)
        }
        brandText.addView(TextView(this).apply {
            text = "ASTER"
            textSize = 21f
            letterSpacing = 0.14f
            setTextColor(Color.WHITE)
            setTypeface(typeface, android.graphics.Typeface.BOLD)
        })
        brandText.addView(TextView(this).apply {
            text = "COMPANION  /  LOCAL COMMAND DECK"
            textSize = 9f
            letterSpacing = 0.09f
            setTextColor(0xFFAAD8D8.toInt())
        })
        hero.addView(brandText, LinearLayout.LayoutParams(0, -2, 1f))
        hero.addView(TextView(this).apply {
            text = "LOCAL"
            textSize = 9f
            letterSpacing = 0.1f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(0xFFE7C994.toInt())
            gravity = Gravity.CENTER
            background = roundedSurface(0xFF102638.toInt(), 0xFF527D8D.toInt(), 9)
            contentDescription = "Local device service"
        }, LinearLayout.LayoutParams(dp(52), dp(30)))
        topContent.addView(hero, LinearLayout.LayoutParams(-1, dp(82)).apply { bottomMargin = dp(8) })

        status = TextView(this).apply {
            text = "Connecting to Aster…"
            textSize = 12f
            letterSpacing = 0.01f
            setTextColor(0xFFD2E3E8.toInt())
            setPadding(dp(13), dp(9), dp(13), dp(9))
            background = roundedSurface(0xFF102438.toInt(), 0xFF36576A.toInt(), 13)
        }
        topContent.addView(status, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(8) })

        topContent.addView(sectionLabel("BOT COMMANDS"), LinearLayout.LayoutParams(-1, dp(24)))

        val controls = HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            clipToPadding = false
            setPadding(0, dp(1), 0, dp(4))
        }
        val controlRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        controlRow.addView(controlButton("Start", true) { runControl("start") })
        controlRow.addView(controlButton("Status") { runControl("status") })
        controlRow.addView(controlButton("Stop") { runControl("stop") })
        controlRow.addView(controlButton("Restart") { runControl("restart") })
        controlRow.addView(controlButton("Update") { confirmUpdate() })
        controlRow.addView(controlButton("Check") { runControl("check") })
        controlRow.addView(controlButton("Setup") { runControl("setup") })
        controlRow.addView(controlButton("Shortcuts") { runControl("shortcuts") })
        controlRow.addView(controlButton("Logs") { runControl("logs") })
        controlRow.addView(controlButton("Health Checkup") { runControl("health") })
        controlRow.addView(controlButton("Diagnose") { runControl("doctor") })
        controlRow.addView(controlButton("Maintenance") { runControl("maintenance") })
        controlRow.addView(controlButton("Update App") { confirmAppUpdate() })
        controls.addView(controlRow)
        topContent.addView(controls, LinearLayout.LayoutParams(-1, dp(48)).apply { bottomMargin = dp(3) })

        topContent.addView(sectionLabel("COMPANION & DEVICE TOOLS"), LinearLayout.LayoutParams(-1, dp(24)))

        val toolsScroll = HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            clipToPadding = false
            setPadding(0, 0, 0, dp(5))
        }
        val tools = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        tools.addView(toolbarButton("Device") { showDeviceStatus() })
        tools.addView(toolbarButton("Clipboard") { showClipboardTools() })
        tools.addView(toolbarButton("Files") { openFilePicker() })
        tools.addView(toolbarButton("Index folder") { openFolderPicker() })
        tools.addView(toolbarButton("Termux") { showTermuxSetupHelp("Use this setup guide to reconnect the Companion to Termux.") })
        tools.addView(toolbarButton("Terminal") { showTerminal() })
        tools.addView(toolbarButton("Inbox") { showNotificationInbox() })
        tools.addView(toolbarButton("Connect API") { connectApi() })
        tools.addView(toolbarButton("Reset API") { rotateApiConnection() })
        tools.addView(toolbarButton("Actions") { showPendingActions() })
        tools.addView(toolbarButton("Connect alerts") { connectNativeAlerts() })
        tools.addView(toolbarButton("Stop alerts") { stopCompanionNotificationPolling() })
        tools.addView(toolbarButton("Test alerts") { runControl("notifications-test") })
        tools.addView(toolbarButton("Access") { openNotificationAccess() })
        tools.addView(toolbarButton("Send alert") { showNotificationComposer() })
        tools.addView(toolbarButton("Browser") { openDashboardInBrowser() })
        tools.addView(toolbarButton("Floating") { startFloatingDashboard() })
        toolsScroll.addView(tools)
        topContent.addView(toolsScroll, LinearLayout.LayoutParams(-1, dp(47)).apply { bottomMargin = dp(5) })

        var compactControls = true
        val dockToggle = Button(this).apply {
            text = "⌃  COMMAND & TOOLS"
            textSize = 11f
            isAllCaps = false
            setTextColor(0xFFE3EEF0.toInt())
            backgroundTintList = null
            background = roundedSurface(0xFF142B3D.toInt(), 0xFF426579.toInt(), 12)
            stateListAnimator = null
            setOnClickListener {
                compactControls = !compactControls
                topScroll.visibility = if (compactControls) View.GONE else View.VISIBLE
                text = if (compactControls) "⌃  COMMAND & TOOLS" else "⌄  HIDE COMMANDS"
                val controlsParams = topScroll.layoutParams as LinearLayout.LayoutParams
                controlsParams.weight = 0.34f
                topScroll.layoutParams = controlsParams
                val dashboardParams = root.getChildAt(root.childCount - 1).layoutParams as LinearLayout.LayoutParams
                dashboardParams.weight = if (compactControls) 1f else 0.66f
                root.getChildAt(root.childCount - 1).layoutParams = dashboardParams
                root.requestLayout()
            }
        }
        root.addView(dockToggle, LinearLayout.LayoutParams(-1, dp(36)).apply { bottomMargin = dp(6) })

        topScroll.visibility = View.GONE
        root.addView(topScroll, LinearLayout.LayoutParams(-1, 0, 0.34f))
        val dashboardFrame = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = roundedSurface(0xFF081725.toInt(), 0xFF36586B.toInt(), 17)
            clipToOutline = true
            elevation = dp(2).toFloat()
        }
        // Keep the WebView as the primary surface; the native controls are an optional drawer above it.

        webView = WebView(this).apply {
            setBackgroundColor(Color.rgb(7, 14, 24))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = false
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.javaScriptCanOpenWindowsAutomatically = false
            settings.setSupportMultipleWindows(false)
            if (Build.VERSION.SDK_INT >= 26) settings.safeBrowsingEnabled = true
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val uri = request.url
                    val localDashboard = uri.scheme == "http" &&
                        uri.userInfo == null &&
                        (uri.host == "127.0.0.1" || uri.host == "localhost") &&
                        uri.port == 8787
                    if (localDashboard) return false
                    if (uri.scheme != "https" && uri.scheme != "http") return true
                    return try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                        true
                    } catch (_: Exception) { true }
                }
                override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                    status.text = "Opening local Aster dashboard…"
                }
                override fun onPageFinished(view: WebView, url: String) {
                    if (url == "http://127.0.0.1:8787/" || url == "http://127.0.0.1:8787") {
                        status.text = "Aster dashboard  ·  local connection"
                        dashboardRetry?.let { handler.removeCallbacks(it) }
                        dashboardRetry = null
                        attempts = 0
                    }
                }
                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: android.webkit.WebResourceError) {
                    if (request.isForMainFrame) {
                        status.text = if (attempts >= 12) {
                            "Dashboard unavailable. Start Aster in Termux, then tap Browser to retry."
                        } else {
                            "Aster is starting or unavailable. Retrying…"
                        }
                        scheduleDashboardRetry()
                    }
                }
            }
        }
        dashboardFrame.addView(webView, LinearLayout.LayoutParams(-1, 0, 1f))
        root.addView(dashboardFrame, LinearLayout.LayoutParams(-1, 0, 1f))
        setContentView(root)
        ViewCompat.requestApplyInsets(root)
        webView.loadUrl("http://127.0.0.1:8787")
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
        background = roundedSurface(0xFF152C3D.toInt(), 0xFF426579.toInt(), 12)
        setPadding(dp(11), 0, dp(11), 0)
        minHeight = dp(39)
        minimumHeight = dp(39)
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
        background = if (primary) {
            GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(0xFF5AA7B5.toInt(), 0xFF2D6D88.toInt())).apply {
                cornerRadius = dp(13).toFloat()
                setStroke(dp(1), 0xFFA2D9D8.toInt())
            }
        } else roundedSurface(0xFF142B3D.toInt(), 0xFF426579.toInt(), 13)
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
        val requestId = TermuxBridge.run(this, operation)
        if (requestId == null) {
            status.text = "Termux rejected the command request."
            showTermuxSetupHelp("Aster could not submit the command. Check Termux, its RUN_COMMAND permission and allow-external-apps setting.")
            return
        }
        status.text = "Sending $operation to Termux…"
        if (showOutput) {
            val output = TextView(this).apply {
                text = "Waiting for Termux to execute the command…"
                textSize = 12f
                typeface = android.graphics.Typeface.MONOSPACE
                setTextColor(0xFFE3EEF0.toInt())
                setPadding(dp(12), dp(12), dp(12), dp(12))
                setBackgroundColor(0xFF091725.toInt())
            }
            val scroll = android.widget.ScrollView(this).apply {
                addView(output, android.widget.FrameLayout.LayoutParams(-1, -2))
            }
            val dialog = AlertDialog.Builder(this).setTitle("Aster · $operation")
                .setView(scroll).setPositiveButton("Close", null).create()
            dialog.show()
            dialog.window?.setLayout((resources.displayMetrics.widthPixels * 0.92f).toInt(), dp(420))
            watchCommandResult(requestId, operation, output, dialog)
        } else {
            watchCommandResult(requestId, operation, null, null)
        }
        Toast.makeText(this, "Sent to Termux. Waiting for its result…", Toast.LENGTH_SHORT).show()
    }

    private fun watchCommandResult(
        requestId: Int,
        operation: String,
        output: TextView?,
        dialog: AlertDialog?
    ) {
        val started = System.currentTimeMillis()
        val timeoutMs = if (operation in setOf("maintenance", "update", "app-update")) 600000L else 180000L
        val poll = object : Runnable {
            override fun run() {
                val prefs = getSharedPreferences("aster_terminal", MODE_PRIVATE)
                val result = prefs.getString("result_$requestId", null)
                if (result != null) {
                    val exitCode = prefs.getInt("exit_$requestId", -1)
                    val internalError = prefs.getInt("internal_error_$requestId", 0)
                    val succeeded = exitCode == 0 && internalError == 0
                    status.text = if (succeeded) {
                        "Termux completed: $operation"
                    } else {
                        "Termux failed: $operation · exit $exitCode"
                    }
                    output?.text = result
                    prefs.edit()
                        .remove("result_$requestId")
                        .remove("exit_$requestId")
                        .remove("internal_error_$requestId")
                        .remove("result_time_$requestId")
                        .remove("submitted_$requestId")
                        .apply()
                    return
                }
                if (System.currentTimeMillis() - started >= timeoutMs) {
                    status.text = "No result received from Termux for $operation."
                    output?.text = "No result received within ${timeoutMs / 60000} minutes.\n\nCheck Termux notifications and run Health Checkup from the app or Termux. Confirm Termux is version 0.109 or newer."
                    return
                }
                if (dialog == null || dialog.isShowing) handler.postDelayed(this, 400)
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
        catch (_: Exception) { Toast.makeText(this, "Aster dashboard is not available yet.", Toast.LENGTH_LONG).show() }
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
            "Floating overlay: ${if (Settings.canDrawOverlays(this)) "Allowed" else "Not allowed"}",
            "Termux:API: ${if (termuxApi) "Installed" else "Optional · not installed"}",
            "Termux:Boot: ${if (termuxBoot) "Installed" else "Optional · not installed"}",
            "Shizuku: ${if (shizuku) "Installed" else "Optional · not installed"}"
        ).joinToString("\n")
        AlertDialog.Builder(this).setTitle("Device & permissions")
            .setMessage(details)
            .setPositiveButton("Notification settings") { _, _ -> openNotificationAccess() }
            .setNeutralButton("Overlay settings") { _, _ -> startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))) }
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
                Toast.makeText(this, "Aster status copied.", Toast.LENGTH_SHORT).show()
            }
            .setPositiveButton("Close", null).show()
    }

    private fun openFilePicker() {
        try {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "*/*"
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            }
            startActivityForResult(intent, filePickerRequest)
        } catch (_: Exception) {
            Toast.makeText(this, "Android file picker is unavailable.", Toast.LENGTH_LONG).show()
        }
    }

    private fun openFolderPicker() {
        try {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            }
            startActivityForResult(intent, folderPickerRequest)
        } catch (_: Exception) {
            Toast.makeText(this, "Android folder picker is unavailable.", Toast.LENGTH_LONG).show()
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
        val rows = JSONArray()
        var count = 0
        try {
            val treeId = DocumentsContract.getTreeDocumentId(uri)
            val children = DocumentsContract.buildChildDocumentsUriUsingTree(uri, treeId)
            val columns = arrayOf(
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE,
                DocumentsContract.Document.COLUMN_SIZE,
                DocumentsContract.Document.COLUMN_LAST_MODIFIED
            )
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
                .putString("tree_uri", uri.toString())
                .putString("entries", rows.toString())
                .putLong("indexed_at", System.currentTimeMillis())
                .apply()
            AlertDialog.Builder(this).setTitle("Local folder index")
                .setMessage("Indexed $count immediate child item(s). Only names, types, sizes and timestamps were stored. File contents were not read. The index is limited to 200 items.")
                .setPositiveButton("Close", null).show()
        } catch (error: Exception) {
            Toast.makeText(this, "Could not index this folder: ${error.message}", Toast.LENGTH_LONG).show()
        }
    }

    private fun handleIncomingShare(intent: Intent?) {
        if (intent?.action != Intent.ACTION_SEND) return
        val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString().orEmpty()
        val uri = try { intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM) } catch (_: Exception) { null }
        val details = buildString {
            if (text.isNotBlank()) append(text.take(3000))
            if (uri != null) {
                if (isNotEmpty()) append("\n\n")
                append(describeUri(uri))
            }
            if (isEmpty()) append("The shared item did not contain readable text or a file reference.")
        }
        AlertDialog.Builder(this).setTitle("Shared with Aster Companion")
            .setMessage(details)
            .setNeutralButton("Copy shared text") { _, _ ->
                val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                clipboard.setPrimaryClip(ClipData.newPlainText("Shared with Aster", text))
                Toast.makeText(this, "Shared text copied.", Toast.LENGTH_SHORT).show()
            }
            .setPositiveButton("Close", null).show()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingShare(intent)
    }

    @Deprecated("Android document picker callback")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (resultCode != Activity.RESULT_OK) return
        val uri = data?.data ?: return
        try {
            val flags = data.flags and (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            if (flags != 0) contentResolver.takePersistableUriPermission(uri, flags)
        } catch (_: Exception) {}
        when (requestCode) {
            filePickerRequest -> AlertDialog.Builder(this).setTitle("Selected file metadata")
                .setMessage(describeUri(uri)).setPositiveButton("Close", null).show()
            folderPickerRequest -> saveFolderIndex(uri)
        }
    }

    private fun showTerminal() {
        if (!TermuxBridge.isInstalled(this) || !TermuxBridge.hasPermission(this)) {
            showTermuxSetupHelp("The Terminal needs Termux installed and the RUN_COMMAND permission granted.")
            return
        }
        val command = EditText(this).apply {
            hint = "e.g. pkg update && pkg upgrade -y"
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
                text = "Runs in your Termux environment with your Termux permissions. Commands can install software, access files and change or delete data. Interactive terminal programs such as nano/vim and persistent sessions still require Termux itself."
                textSize = 11f
                setTextColor(0xFFA6B7D3.toInt())
                setPadding(0, 0, 0, dp(10))
            })
            val presets = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                addView(toolbarButton("Status") { command.setText("cd ~/Aster && bash scripts/aster-service.sh status") })
                addView(toolbarButton("Logs") { command.setText("cd ~/Aster && bash scripts/aster-service.sh logs") })
                addView(toolbarButton("Doctor") { command.setText("cd ~/Aster && bash scripts/aster-doctor.sh") })
            }
            addView(presets)
            addView(command)
            addView(output, LinearLayout.LayoutParams(-1, dp(190)).apply { topMargin = dp(10) })
        }
        val dialog = AlertDialog.Builder(this).setTitle("Aster terminal")
            .setView(layout).setNegativeButton("Close", null)
            .setPositiveButton("Run command", null).create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val text = command.text.toString().trim()
                if (text.isEmpty()) {
                    output.text = "Enter a command first."
                    return@setOnClickListener
                }
                val requestId = TermuxBridge.runShellCommand(this, text)
                if (requestId == null) {
                    output.text = "Termux rejected the command. Check RUN_COMMAND permission, allow-external-apps=true and that Termux is version 0.109 or newer."
                    return@setOnClickListener
                }
                output.text = "Running…"
                var checks = 0
                val poll = object : Runnable {
                    override fun run() {
                        val result = getSharedPreferences("aster_terminal", MODE_PRIVATE).getString("result_$requestId", null)
                        if (result != null) {
                            output.text = result
                            getSharedPreferences("aster_terminal", MODE_PRIVATE).edit()
                                .remove("result_$requestId")
                                .remove("exit_$requestId")
                                .remove("internal_error_$requestId")
                                .remove("result_time_$requestId")
                                .remove("submitted_$requestId")
                                .remove("pending_$requestId")
                                .apply()
                        } else if (dialog.isShowing && checks++ < 360) {
                            handler.postDelayed(this, 500)
                        } else if (dialog.isShowing) {
                            output.text = "Still running or no response received after 3 minutes. Check Termux notifications and run Health Checkup."
                        }
                    }
                }
                handler.postDelayed(poll, 500)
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
                Toast.makeText(this, "Notification inbox cleared.", Toast.LENGTH_SHORT).show()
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
            Toast.makeText(this, "Allow notifications, then send the alert again.", Toast.LENGTH_LONG).show()
            return
        }
        val open = PendingIntent.getActivity(this, 1, Intent(this, MainActivity::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val notification = android.app.Notification.Builder(this, "aster-activity")
            .setSmallIcon(R.drawable.aster_notification_icon).setContentTitle(title).setContentText(text)
            .setStyle(android.app.Notification.BigTextStyle().bigText(text)).setContentIntent(open).setAutoCancel(true).build()
        getSystemService(NotificationManager::class.java).notify((System.currentTimeMillis() % Int.MAX_VALUE).toInt(), notification)
        Toast.makeText(this, "Notification sent.", Toast.LENGTH_SHORT).show()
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
                catch (_: Exception) { Toast.makeText(this, "Open Android Settings → Notifications → Device & app notifications → Aster Companion.", Toast.LENGTH_LONG).show() }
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
        getSharedPreferences("aster_notification_bridge", MODE_PRIVATE).edit()
            .putString("token", token)
            .apply()
        val requestId = TermuxBridge.configureNativeAlerts(this, token)
        if (requestId == null) {
            getSharedPreferences("aster_notification_bridge", MODE_PRIVATE).edit().remove("token").apply()
            status.text = "Could not connect native notifications."
            Toast.makeText(this, "Termux rejected notification setup. Check its RUN_COMMAND permission.", Toast.LENGTH_LONG).show()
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
        try {
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(Intent(this, CompanionNotificationPollingService::class.java))
            else startService(Intent(this, CompanionNotificationPollingService::class.java))
            status.text = "Aster alert polling is starting…"
        } catch (_: Exception) {
            status.text = "The alert service could not start. Check Android notification permission."
            Toast.makeText(this, "Could not start Aster alert polling. Check notification permission and try again.", Toast.LENGTH_LONG).show()
        }
        watchCommandResult(requestId, "notifications", output, dialog)
    }

    private fun connectApi() {
        if (companionApiToken().matches(Regex("[a-f0-9]{64}"))) { showPendingActions(); return }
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

    private fun apiRequest(method: String, path: String, token: String, body: JSONObject? = null): Pair<Int, String> {
        val connection = (java.net.URL("http://127.0.0.1:8788" + path).openConnection() as java.net.HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 3000
            readTimeout = 5000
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
            val response = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText().take(16000) }.orEmpty()
            code to response
        } finally { connection.disconnect() }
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
                    Toast.makeText(this, "Could not read pending actions.", Toast.LENGTH_LONG).show()
                }
            }
        }.start()
    }

    private fun showActionDetails(action: JSONObject) {
        val isDelete = action.optString("type") == "delete_own_message"
        val message = buildString {
            append("Requested by: ").append(action.optString("client")).append("\n")
            append("Destination: ").append(action.optString("targetName", action.optString("targetId"))).append("\n")
            append("Channel ID: ").append(action.optString("targetId")).append("\n")
            if (action.optString("messageId").isNotBlank()) append("Message: ").append(action.optString("messageId")).append("\n")
            append("Expires: ").append(action.optString("expiresAt")).append("\n\n")
            append(action.optString("preview", "(No preview)"))
        }
        AlertDialog.Builder(this).setTitle(action.optString("title", "Aster action")).setMessage(message)
            .setNegativeButton("Reject") { _, _ -> resolvePendingAction(action, false) }
            .setNeutralButton("Back", null)
            .setPositiveButton(if (isDelete) "Review deletion" else "Approve") { _, _ ->
                if (isDelete) {
                    AlertDialog.Builder(this).setTitle("Confirm permanent deletion")
                        .setMessage("This permanently deletes the Aster-authored Discord message and cannot be undone.\n\nMessage ID: " + action.optString("messageId"))
                        .setNegativeButton("Cancel", null).setPositiveButton("Delete permanently") { _, _ -> resolvePendingAction(action, true) }.show()
                } else {
                    AlertDialog.Builder(this).setTitle("Approve this action?")
                        .setMessage("Aster will perform exactly the action shown above. This approval can be used only once.")
                        .setNegativeButton("Cancel", null).setPositiveButton("Approve once") { _, _ -> resolvePendingAction(action, true) }.show()
                }
            }.show()
    }

    private fun resolvePendingAction(action: JSONObject, approve: Boolean) {
        val token = companionApiToken()
        val id = action.optString("id")
        if (!id.matches(Regex("[a-f0-9-]{36}", RegexOption.IGNORE_CASE))) { Toast.makeText(this, "Invalid action identifier.", Toast.LENGTH_LONG).show(); return }
        val route = "/api/v1/actions/" + id + if (approve) "/approve" else "/reject"
        val body = JSONObject()
        if (approve && action.optString("type") == "delete_own_message") body.put("confirmation", "DELETE " + action.optString("messageId"))
        status.text = if (approve) "Submitting approval to Aster…" else "Rejecting Aster action…"
        Thread {
            val result = try { apiRequest("POST", route, token, body) } catch (error: Exception) { 0 to error.javaClass.simpleName }
            runOnUiThread {
                if (result.first in 200..299) {
                    status.text = if (approve) "Aster action approved and executed." else "Aster action rejected."
                    Toast.makeText(this, if (approve) "Action approved." else "Action rejected.", Toast.LENGTH_SHORT).show()
                    showPendingActions()
                } else {
                    status.text = "Aster could not resolve that action."
                    AlertDialog.Builder(this).setTitle("Action was not completed")
                        .setMessage("Aster rejected the approval or the action is no longer pending. HTTP " + result.first + "\n" + result.second.take(400))
                        .setPositiveButton("Refresh") { _, _ -> showPendingActions() }.setNegativeButton("Close", null).show()
                }
            }
        }.start()
    }
    private fun stopCompanionNotificationPolling() {
        stopService(Intent(this, CompanionNotificationPollingService::class.java))
        status.text = "Aster alert polling stopped."
        Toast.makeText(this, "Aster alerts paused.", Toast.LENGTH_SHORT).show()
    }

    private fun startFloatingDashboard() {
        if (!Settings.canDrawOverlays(this)) {
            AlertDialog.Builder(this).setTitle("Floating dashboard permission")
                .setMessage("Android requires permission to display the floating Aster panel over other apps.")
                .setNegativeButton("Cancel", null)
                .setPositiveButton("Open settings") { _, _ ->
                    startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
                }.show()
            return
        }
        try {
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(Intent(this, FloatingDashboardService::class.java))
            else startService(Intent(this, FloatingDashboardService::class.java))
        } catch (_: Exception) {
            Toast.makeText(this, "Could not open floating dashboard. Check notification permission.", Toast.LENGTH_LONG).show()
        }
    }

    private fun sendTestNotification() = showNotificationComposer()

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 43) {
            if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) runControl("start", false)
            else showTermuxSetupHelp("Android did not grant Termux command permission.")
        } else if (requestCode == 44 && grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            sendTestNotification()
        } else if (requestCode == 45 && grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            connectNativeAlerts()
        }
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) webView.onResume()
    }

    override fun onPause() {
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
