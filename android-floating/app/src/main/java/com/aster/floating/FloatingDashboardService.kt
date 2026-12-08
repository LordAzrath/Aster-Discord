package com.aster.floating

import android.app.Notification
import android.app.NotificationChannel
import android.app.PendingIntent
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.IBinder
import android.view.Gravity
import android.view.MotionEvent
import android.view.WindowInsets
import android.view.View
import android.view.WindowManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.ImageView
import android.widget.TextView

class FloatingDashboardService : Service() {
    private lateinit var windowManager: WindowManager
    private var panel: View? = null
    private var webView: WebView? = null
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
            manager.createNotificationChannel(NotificationChannel(channelId, "Aster floating dashboard", NotificationManager.IMPORTANCE_LOW).apply {
                description = "Keeps the Aster floating dashboard available while it is open."
            })
        }
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, channelId) else Notification.Builder(this)
        val dashboardIntent = Intent(Intent.ACTION_VIEW, android.net.Uri.parse("http://127.0.0.1:8787")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val dashboardPending = PendingIntent.getActivity(this, 71, dashboardIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val closeIntent = Intent(this, FloatingDashboardService::class.java).setAction(ACTION_CLOSE)
        val closePending = PendingIntent.getService(this, 72, closeIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        fun controlPending(action: String, requestCode: Int): PendingIntent {
            val control = Intent(this, AsterControlReceiver::class.java).setAction(action)
            return PendingIntent.getBroadcast(this, requestCode, control, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        }
        val notification = builder.setSmallIcon(R.drawable.aster_notification_icon)
            .setContentTitle("Aster floating panel is active")
            .setContentText("Android shows an ongoing-service indicator while the panel is open. Close the panel to remove it.")
            .setContentIntent(dashboardPending)
            .addAction(Notification.Action.Builder(null, "Start Aster", controlPending(AsterControlReceiver.ACTION_START, 73)).build())
            .addAction(Notification.Action.Builder(null, "Stop Aster", controlPending(AsterControlReceiver.ACTION_STOP, 74)).build())
            .addAction(Notification.Action.Builder(null, "Dashboard", dashboardPending).build())
            .addAction(Notification.Action.Builder(null, "Close panel", closePending).build())
            .setOngoing(true).build()
        startForeground(7, notification)
    }

    private fun showPanel() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable().apply {
                cornerRadius = dp(22).toFloat()
                setColor(0xFF071226.toInt())
                setStroke(dp(1), 0xFF31558B.toInt())
            }
            clipToOutline = true
            elevation = dp(18).toFloat()
        }
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(8), dp(8), dp(8))
            background = GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(0xFF173B70.toInt(), 0xFF0C1B36.toInt()))
        }
        header.addView(ImageView(this).apply {
            setImageResource(R.drawable.aster_launcher_foreground)
            scaleType = ImageView.ScaleType.FIT_CENTER
            contentDescription = "Aster star"
        }, LinearLayout.LayoutParams(dp(34), dp(34)))
        val titleBlock = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(9), 0, dp(4), 0) }
        titleBlock.addView(TextView(this).apply { text = "ASTER"; textSize = 13f; setTextColor(Color.WHITE); setTypeface(typeface, android.graphics.Typeface.BOLD) })
        titleBlock.addView(TextView(this).apply { text = "LIVE DASHBOARD"; textSize = 9f; setTextColor(0xFF9CCBFF.toInt()) })
        header.addView(titleBlock)
        header.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
        header.addView(TextView(this).apply {
            text = "↗"; textSize = 21f; setTextColor(0xFFB8DCFF.toInt()); gravity = Gravity.CENTER
            setPadding(dp(12), dp(4), dp(12), dp(4)); contentDescription = "Open full dashboard"
            setOnClickListener { startActivity(Intent(Intent.ACTION_VIEW, android.net.Uri.parse("http://127.0.0.1:8787")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        })
        header.addView(TextView(this).apply {
            text = "×"; textSize = 25f; setTextColor(0xFFFFC2CC.toInt()); gravity = Gravity.CENTER
            setPadding(dp(10), dp(2), dp(8), dp(2)); contentDescription = "Close floating dashboard"
            setOnClickListener { stopSelf() }
        })

        val browser = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.javaScriptCanOpenWindowsAutomatically = false
            settings.setSupportMultipleWindows(false)
            if (Build.VERSION.SDK_INT >= 26) settings.safeBrowsingEnabled = true
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val uri = request.url
                    val local = uri.scheme == "http" && (uri.host == "127.0.0.1" || uri.host == "localhost") && uri.userInfo == null && uri.port == 8787
                    if (local) return false
                    if (uri.scheme == "https" || uri.scheme == "http") {
                        try { startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { }
                    }
                    return true
                }
            }
            setBackgroundColor(0xFF050B19.toInt())
            loadUrl("http://127.0.0.1:8787")
        }
        webView = browser
        root.addView(header, LinearLayout.LayoutParams(-1, dp(54)))
        root.addView(browser, LinearLayout.LayoutParams(-1, 0, 1f))

        val metrics = windowManager.currentWindowMetrics
        val safeInsets = metrics.windowInsets.getInsets(
            WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout()
        )
        val usableWidth = (metrics.bounds.width() - safeInsets.left - safeInsets.right).coerceAtLeast(dp(280))
        val usableHeight = (metrics.bounds.height() - safeInsets.top - safeInsets.bottom).coerceAtLeast(dp(280))
        val panelWidth = (usableWidth - dp(24)).coerceAtMost(dp(440))
        val panelHeight = (usableHeight - dp(32)).coerceAtMost(dp(680))
        val windowParams = WindowManager.LayoutParams(
            panelWidth,
            panelHeight,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply { gravity = Gravity.TOP or Gravity.END; x = dp(12); y = safeInsets.top + dp(12) }

        var startX = 0f; var startY = 0f; var initialX = 0; var initialY = 0
        header.setOnTouchListener { _, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> { startX = event.rawX; startY = event.rawY; initialX = windowParams.x; initialY = windowParams.y; true }
                MotionEvent.ACTION_MOVE -> {
                    val current = windowManager.currentWindowMetrics
                    val safe = current.windowInsets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                    val maxX = (current.bounds.width() - safe.left - safe.right - root.width).coerceAtLeast(0)
                    val maxY = (current.bounds.height() - safe.top - safe.bottom - root.height).coerceAtLeast(0)
                    windowParams.x = (initialX - (event.rawX - startX)).toInt().coerceIn(0, maxX)
                    windowParams.y = (initialY + (event.rawY - startY)).toInt().coerceIn(0, maxY)
                    try { windowManager.updateViewLayout(root, windowParams) } catch (_: Exception) { }
                    true
                }
                else -> false
            }
        }
        panel = root
        try { windowManager.addView(root, windowParams) }
        catch (_: Exception) { browser.destroy(); panel = null; webView = null; stopSelf() }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_CLOSE) {
            stopSelf()
            return START_NOT_STICKY
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        panel?.let { try { windowManager.removeView(it) } catch (_: Exception) { } }
        panel = null
        webView?.let { it.stopLoading(); it.loadUrl("about:blank"); it.destroy() }
        webView = null
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }
    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        const val ACTION_CLOSE = "com.aster.floating.action.CLOSE_PANEL"
    }
}
