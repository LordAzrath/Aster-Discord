package com.aster.floating

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import org.json.JSONArray

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var status: TextView
    private val handler = Handler(Looper.getMainLooper())
    private var attempts = 0

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.rgb(5, 11, 25)
        window.navigationBarColor = Color.rgb(5, 11, 25)
        if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
        createNotificationChannel()
        buildInterface()
        requestNotificationPermissionIfNeeded()
        ensureTermuxAndStart()
    }

    private fun buildInterface() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.rgb(5, 11, 25))
        }
        val toolbar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(7), dp(12), dp(7))
            setBackgroundColor(Color.rgb(10, 24, 48))
        }
        val brand = TextView(this).apply {
            text = "✦  ASTER"
            textSize = 18f
            setTextColor(Color.WHITE)
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            gravity = Gravity.CENTER_VERTICAL
        }
        toolbar.addView(brand, LinearLayout.LayoutParams(dp(112), dp(44)))
        toolbar.addView(toolbarButton("Device") { showDeviceStatus() })
        toolbar.addView(toolbarButton("Terminal") { showTerminal() })
        toolbar.addView(toolbarButton("Inbox") { showNotificationInbox() })
        toolbar.addView(toolbarButton("Access") { openNotificationAccess() })
        toolbar.addView(toolbarButton("Send alert") { showNotificationComposer() })
        toolbar.addView(toolbarButton("Browser") { openDashboardInBrowser() })
        toolbar.addView(toolbarButton("Floating") { startFloatingDashboard() })
        val toolbarScroll = HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled = false; addView(toolbar) }
        root.addView(toolbarScroll)

        val controls = HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled = false; setBackgroundColor(Color.rgb(8, 19, 38)) }
        val controlRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(dp(8), dp(5), dp(8), dp(5)) }
        controlRow.addView(controlButton("Start") { runControl("start") })
        controlRow.addView(controlButton("Stop") { runControl("stop") })
        controlRow.addView(controlButton("Restart") { runControl("restart") })
        controlRow.addView(controlButton("Update") { confirmUpdate() })
        controlRow.addView(controlButton("Check") { runControl("check") })
        controls.addView(controlRow)
        root.addView(controls)
        status = TextView(this).apply {
            text = "Connecting to Aster…"
            textSize = 12f
            setTextColor(Color.rgb(166, 183, 211))
            setPadding(dp(14), dp(5), dp(14), dp(5))
            setBackgroundColor(Color.rgb(13, 25, 48))
        }
        root.addView(status)
        webView = WebView(this).apply {
            setBackgroundColor(Color.rgb(5, 11, 25))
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
                        (uri.host == "127.0.0.1" || uri.host == "localhost") &&
                        (uri.port == -1 || uri.port == 8787)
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
                    status.text = "Aster dashboard · local connection"
                }
                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: android.webkit.WebResourceError) {
                    if (request.isForMainFrame) {
                        status.text = "Aster is starting or unavailable. Retrying…"
                        scheduleDashboardRetry()
                    }
                }
            }
        }
        root.addView(webView, LinearLayout.LayoutParams(-1, 0, 1f))
        setContentView(root)
        webView.loadUrl("http://127.0.0.1:8787")
    }

    private fun toolbarButton(text: String, click: () -> Unit) = Button(this).apply {
        this.text = text
        textSize = 11f
        isAllCaps = false
        setTextColor(Color.WHITE)
        setPadding(dp(8), 0, dp(8), 0)
        setOnClickListener { click() }
    }

    private fun controlButton(text: String, click: () -> Unit) = Button(this).apply {
        this.text = text
        textSize = 11f
        isAllCaps = false
        setTextColor(Color.WHITE)
        setPadding(dp(10), 0, dp(10), 0)
        setOnClickListener { click() }
    }

    private fun runControl(operation: String) {
        if (!TermuxBridge.hasPermission(this)) {
            ensureTermuxAndStart()
            return
        }
        val ok = TermuxBridge.run(this, operation)
        status.text = if (ok) "Aster $operation requested. Check the dashboard for live status." else "Could not send $operation to Termux. Check RUN_COMMAND permission."
        Toast.makeText(this, if (ok) "Aster $operation requested." else "Termux command failed.", Toast.LENGTH_SHORT).show()
    }

    private fun confirmUpdate() {
        AlertDialog.Builder(this).setTitle("Update Aster")
            .setMessage("Pull the latest code, install dependencies and run checks?")
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Update") { _, _ -> runControl("update") }.show()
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
        val termux = packageManager.getLaunchIntentForPackage("com.termux") != null
        val termuxApi = packageManager.getLaunchIntentForPackage("com.termux.api") != null
        val termuxBoot = packageManager.getLaunchIntentForPackage("com.termux.boot") != null
        val shizuku = packageManager.getLaunchIntentForPackage("moe.shizuku.privileged.api") != null
        val details = listOf(
            "${Build.MANUFACTURER} ${Build.MODEL}",
            "Android ${Build.VERSION.RELEASE} · API ${Build.VERSION.SDK_INT}",
            "Battery: $batteryText${if (charging) " · Charging" else ""}",
            "Termux: ${if (termux) "Installed" else "Not detected"}",
            "RUN_COMMAND: ${if (TermuxBridge.hasPermission(this)) "Granted" else "Not granted"}",
            "Notification access: ${if (notificationAccess) "Enabled" else "Not enabled"}",
            "Post notifications: ${if (Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) "Allowed" else "Not allowed"}",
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

    private fun showTerminal() {
        if (!TermuxBridge.hasPermission(this)) {
            ensureTermuxAndStart()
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
            setTextColor(0xFFDCEBFF.toInt())
            setPadding(dp(12), dp(12), dp(12), dp(12))
            setBackgroundColor(0xFF071226.toInt())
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
                    output.text = "Could not submit command. Check Termux RUN_COMMAND permission and allow-external-apps setting."
                    return@setOnClickListener
                }
                output.text = "Running…"
                var checks = 0
                val poll = object : Runnable {
                    override fun run() {
                        val result = getSharedPreferences("aster_terminal", MODE_PRIVATE).getString("result_$requestId", null)
                        if (result != null) {
                            output.text = result
                        } else if (dialog.isShowing && checks++ < 120) {
                            handler.postDelayed(this, 500)
                        } else if (dialog.isShowing) {
                            output.text = "Still running or no response received. Check Termux notifications and try again."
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
        val message = if (lines.isEmpty()) "No notifications captured yet. Enable notification access and allow Discord and Termux notifications." else lines.joinToString("\n\n")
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
            .setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle(title).setContentText(text)
            .setStyle(android.app.Notification.BigTextStyle().bigText(text)).setContentIntent(open).setAutoCancel(true).build()
        getSystemService(NotificationManager::class.java).notify((System.currentTimeMillis() % Int.MAX_VALUE).toInt(), notification)
        Toast.makeText(this, "Notification sent.", Toast.LENGTH_SHORT).show()
    }

    private fun ensureTermuxAndStart() {
        if (packageManager.getLaunchIntentForPackage("com.termux") == null) {
            status.text = "Termux is required to run Aster. Install Termux to continue."
            return
        }
        if (checkSelfPermission(TermuxBridge.RUN_PERMISSION) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(TermuxBridge.RUN_PERMISSION), 43)
            status.text = "Allow Termux command access to start Aster."
            return
        }
        if (!TermuxBridge.run(this, "start")) {
            status.text = "Could not start Aster. Check Termux command permission and setup."
        } else {
            status.text = "Starting Aster in the background… · enable Notifications to mirror Termux alerts"
            scheduleDashboardRetry()
        }
    }

    private fun scheduleDashboardRetry() {
        handler.removeCallbacksAndMessages(null)
        attempts = 0
        val retry = object : Runnable {
            override fun run() {
                attempts++
                webView.loadUrl("http://127.0.0.1:8787")
                if (attempts < 12) handler.postDelayed(this, 1200)
            }
        }
        handler.postDelayed(retry, 1000)
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 44)
        }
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
            .setMessage("Aster can collect notifications from Discord and Termux into its private inbox. Android requires notification access. The app filters to those two packages and keeps at most 100 recent entries on this device. It does not upload them.")
            .setNegativeButton("Not now", null)
            .setPositiveButton("Open settings") { _, _ ->
                try { startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
                catch (_: Exception) { Toast.makeText(this, "Open Android Settings → Notifications → Device & app notifications → Aster Companion.", Toast.LENGTH_LONG).show() }
            }.show()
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
            if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) ensureTermuxAndStart()
            else status.text = "Termux command permission is required to start Aster."
        } else if (requestCode == 44 && grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            sendTestNotification()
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
