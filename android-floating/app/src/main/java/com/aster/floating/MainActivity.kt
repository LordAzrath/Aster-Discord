package com.aster.floating

import android.Manifest
import android.app.Activity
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
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var progress: ProgressBar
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
        toolbar.addView(brand, LinearLayout.LayoutParams(0, dp(44), 1f))
        toolbar.addView(toolbarButton("Notifications") { openNotificationAccess() })
        toolbar.addView(toolbarButton("Test alert") { sendTestNotification() })
        toolbar.addView(toolbarButton("Reload") { webView.reload() })
        root.addView(toolbar)
        status = TextView(this).apply {
            text = "Connecting to Aster…"
            textSize = 12f
            setTextColor(Color.rgb(166, 183, 211))
            setPadding(dp(14), dp(5), dp(14), dp(5))
            setBackgroundColor(Color.rgb(13, 25, 48))
        }
        root.addView(status)
        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            isIndeterminate = true
        }
        root.addView(progress, LinearLayout.LayoutParams(-1, dp(2)))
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
                    if (uri.scheme == "http" && (uri.host == "127.0.0.1" || uri.host == "localhost")) return false
                    return try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                        true
                    } catch (_: Exception) { true }
                }
                override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                    progress.visibility = View.VISIBLE
                    status.text = "Opening local Aster dashboard…"
                }
                override fun onPageFinished(view: WebView, url: String) {
                    progress.visibility = View.GONE
                    status.text = "Aster dashboard · local connection"
                }
                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: android.webkit.WebResourceError) {
                    if (request.isForMainFrame) {
                        progress.visibility = View.GONE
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
        try { startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
        catch (_: Exception) { Toast.makeText(this, "Open Android Settings → Notifications → Device & app notifications → Aster Companion.", Toast.LENGTH_LONG).show() }
    }

    private fun sendTestNotification() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 44)
            return
        }
        val open = PendingIntent.getActivity(this, 1, Intent(this, MainActivity::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val notification = android.app.Notification.Builder(this, "aster-activity")
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("Aster notifications are working")
            .setContentText("The Companion app can post Android notifications.")
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        getSystemService(NotificationManager::class.java).notify(7001, notification)
        Toast.makeText(this, "Test notification sent.", Toast.LENGTH_SHORT).show()
    }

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
