package com.aster.floating

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.graphics.PixelFormat
import android.os.Build
import android.os.IBinder
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.TextView

class FloatingDashboardService : Service() {
    private lateinit var windowManager: WindowManager
    private var panel: View? = null
    private var webView: WebView? = null
    private var params: WindowManager.LayoutParams? = null

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    override fun onCreate() {
        super.onCreate()
        startAsForegroundService()
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
        showPanel()
    }

    private fun startAsForegroundService() {
        val manager = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        val channelId = "aster-floating-dashboard"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel(channelId, "Aster Companion App floating dashboard", NotificationManager.IMPORTANCE_LOW)
            )
        }
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, channelId)
        } else {
            Notification.Builder(this)
        }
        val notification = builder.setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("Aster Companion App is floating")
            .setContentText("Tap Aster Companion App to open its controls.")
            .setOngoing(true)
            .build()
        startForeground(7, notification)
    }

    private fun showPanel() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(0xFF11101A.toInt())
            elevation = dp(14).toFloat()
        }

        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(8), dp(8), dp(8))
            setBackgroundColor(0xFF262137.toInt())
        }
        val title = TextView(this).apply {
            text = "ASTER COMPANION  •  FLOATING"
            textSize = 12f
            setTextColor(0xFFEDE7FF.toInt())
            setPadding(0, 0, dp(8), 0)
        }
        val spacer = View(this)
        val openFull = TextView(this).apply {
            text = "↗"
            textSize = 20f
            setTextColor(0xFFBDA7FF.toInt())
            setPadding(dp(10), dp(2), dp(10), dp(2))
            setOnClickListener {
                val intent = Intent(Intent.ACTION_VIEW, android.net.Uri.parse("http://localhost:8787"))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
            }
        }
        val close = TextView(this).apply {
            text = "×"
            textSize = 24f
            setTextColor(0xFFFFB4C0.toInt())
            setPadding(dp(10), 0, dp(8), 0)
            setOnClickListener { stopSelf() }
        }
        header.addView(title)
        header.addView(spacer, LinearLayout.LayoutParams(0, 1, 1f))
        header.addView(openFull)
        header.addView(close)

        val browser = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.javaScriptCanOpenWindowsAutomatically = false
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val host = request.url.host
                    if (host == "127.0.0.1" || host == "localhost") return false
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, request.url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    } catch (_: Exception) { }
                    return true
                }
            }
            setBackgroundColor(0xFF0D0C14.toInt())
            loadUrl("http://localhost:8787")
        }
        webView = browser
        root.addView(header, LinearLayout.LayoutParams(-1, dp(44)))
        root.addView(browser, LinearLayout.LayoutParams(-1, 0, 1f))

        val windowParams = WindowManager.LayoutParams(
            (resources.displayMetrics.widthPixels - dp(24)).coerceAtMost(dp(420)),
            (resources.displayMetrics.heightPixels - dp(100)).coerceAtMost(dp(620)),
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.END
            x = dp(12)
            y = dp(90)
        }
        params = windowParams

        var startX = 0f
        var startY = 0f
        var initialX = 0
        var initialY = 0
        header.setOnTouchListener { _, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    startX = event.rawX
                    startY = event.rawY
                    initialX = windowParams.x
                    initialY = windowParams.y
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    windowParams.x = (initialX - (event.rawX - startX)).toInt().coerceAtLeast(0)
                    windowParams.y = (initialY + (event.rawY - startY)).toInt().coerceAtLeast(0)
                    try { windowManager.updateViewLayout(root, windowParams) } catch (_: Exception) {}
                    true
                }
                else -> false
            }
        }

        panel = root
        try {
            windowManager.addView(root, windowParams)
        } catch (error: Exception) {
            browser.destroy()
            panel = null
            webView = null
            stopSelf()
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_NOT_STICKY

    override fun onDestroy() {
        panel?.let {
            try { windowManager.removeView(it) } catch (_: Exception) {}
        }
        panel = null
        webView?.destroy()
        webView = null
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
