package com.aster.floating

import android.Manifest
import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

private object AsterPalette {
    const val background = 0xFF050B19.toInt()
    const val surface = 0xFF101B32.toInt()
    const val surfaceAlt = 0xFF142341.toInt()
    const val blue = 0xFF4C91FF.toInt()
    const val cyan = 0xFF8BD7FF.toInt()
    const val text = 0xFFF4F8FF.toInt()
    const val muted = 0xFFA6B7D3.toInt()
}

class AsterMark(context: android.content.Context) : View(context) {
    private val glow = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x55458FFF; style = Paint.Style.STROKE; strokeWidth = 12f }
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; style = Paint.Style.STROKE; strokeWidth = 5f; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND }
    private val core = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFFB9E7FF.toInt(); style = Paint.Style.FILL }
    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val s = minOf(width, height).toFloat()
        val cx = width / 2f; val cy = height / 2f
        canvas.save(); canvas.translate(cx, cy); canvas.scale(s / 100f, s / 100f)
        val outer = Path().apply {
            moveTo(0f, -43f)
            cubicTo(3f, -15f, 15f, -3f, 43f, 0f)
            cubicTo(15f, 3f, 3f, 15f, 0f, 43f)
            cubicTo(-3f, 15f, -15f, 3f, -43f, 0f)
            cubicTo(-15f, -3f, -3f, -15f, 0f, -43f)
            close()
        }
        canvas.drawPath(outer, glow); canvas.drawPath(outer, line)
        val star = Path().apply {
            moveTo(0f, -16f); cubicTo(2f, -5f, 5f, -2f, 16f, 0f)
            cubicTo(5f, 2f, 2f, 5f, 0f, 16f)
            cubicTo(-2f, 5f, -5f, 2f, -16f, 0f)
            cubicTo(-5f, -2f, -2f, -5f, 0f, -16f); close()
        }
        canvas.drawPath(star, core); canvas.restore()
    }
}

class MainActivity : Activity() {
    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
    private fun panel(): GradientDrawable = GradientDrawable().apply {
        cornerRadius = dp(22).toFloat()
        setColor(AsterPalette.surface)
        setStroke(dp(1), 0xFF20385D.toInt())
    }
    private fun label(value: String, size: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
        text = value; textSize = size; setTextColor(color)
        if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD)
    }
    private fun action(text: String, primary: Boolean = false, onClick: () -> Unit) = Button(this).apply {
        this.text = text; textSize = 14f; isAllCaps = false
        setTextColor(if (primary) Color.WHITE else AsterPalette.text)
        background = GradientDrawable().apply {
            cornerRadius = dp(15).toFloat()
            setColor(if (primary) 0xFF2869D7.toInt() else AsterPalette.surfaceAlt)
            setStroke(dp(1), if (primary) 0xFF5CA5FF.toInt() else 0xFF2A4268.toInt())
        }
        setPadding(dp(12), dp(8), dp(12), dp(8))
        setOnClickListener { onClick() }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = AsterPalette.background
        window.navigationBarColor = AsterPalette.background
        if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false

        val scroll = ScrollView(this).apply { clipToPadding = false; isFillViewport = true }
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(22), dp(18), dp(22), dp(28))
            background = GradientDrawable(GradientDrawable.Orientation.TL_BR,
                intArrayOf(0xFF0A1832.toInt(), AsterPalette.background, 0xFF020611.toInt()))
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(dp(22), bars.top + dp(18), dp(22), bars.bottom + dp(28))
            insets
        }

        val brand = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        brand.addView(AsterMark(this), LinearLayout.LayoutParams(dp(74), dp(74)))
        val brandText = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(14), 0, 0, 0) }
        brandText.addView(label("ASTER", 27f, AsterPalette.text, true))
        brandText.addView(label("COMPANION  •  CONTROL CENTRE", 10f, AsterPalette.cyan, true))
        brand.addView(brandText)
        root.addView(brand)

        val intro = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; background = panel()
            setPadding(dp(20), dp(19), dp(20), dp(19))
        }
        intro.addView(label("Your Discord, at a glance.", 21f, AsterPalette.text, true))
        intro.addView(label("A local companion for your Aster bot. Start the service, open the dashboard, or keep it within reach as a floating panel.", 14f, AsterPalette.muted).apply {
            setPadding(0, dp(8), 0, dp(14))
        })
        intro.addView(action("Start Aster in Termux", true) { startAster() }, LinearLayout.LayoutParams(-1, dp(52)))
        root.addView(intro, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(22) })

        root.addView(label("QUICK ACCESS", 11f, AsterPalette.cyan, true).apply {
            setPadding(dp(3), dp(24), 0, dp(10))
        })
        val quick = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; background = panel(); setPadding(dp(14), dp(8), dp(14), dp(8)) }
        quick.addView(action("Open full dashboard  ↗") { openDashboard() }, LinearLayout.LayoutParams(-1, dp(50)).apply { topMargin = dp(5); bottomMargin = dp(6) })
        quick.addView(action("Open floating dashboard") { startFloatingDashboard() }, LinearLayout.LayoutParams(-1, dp(50)).apply { topMargin = dp(6); bottomMargin = dp(5) })
        root.addView(quick)

        val info = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; background = panel(); setPadding(dp(18), dp(16), dp(18), dp(16)) }
        info.addView(label("RUNS LOCALLY", 12f, AsterPalette.cyan, true))
        info.addView(label("Aster runs in Termux on this phone. The companion app does not use a paid AI service and does not send your bot token anywhere.", 13f, AsterPalette.muted).apply { setPadding(0, dp(7), 0, 0) })
        root.addView(info, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(16) })

        root.addView(label("FIRST-TIME SETUP", 11f, AsterPalette.cyan, true).apply { setPadding(dp(3), dp(24), 0, dp(9)) })
        val setup = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; background = panel(); setPadding(dp(18), dp(15), dp(18), dp(16)) }
        setup.addView(label("1. In Termux, allow trusted companion commands:", 13f, AsterPalette.text, true))
        setup.addView(label("cd ~/Aster && bash scripts/configure-termux-companion.sh", 12f, AsterPalette.cyan).apply { setPadding(0, dp(8), 0, dp(12)) })
        setup.addView(label("2. In Android Settings → Apps → Aster Companion App → Permissions → Additional permissions, allow “Run commands in Termux environment”. If Android does not show a prompt, open App info below and grant it there.", 12f, AsterPalette.muted))
        setup.addView(action("Open Aster app permissions") { startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) }, LinearLayout.LayoutParams(-1, dp(48)).apply { topMargin = dp(10) })
        root.addView(setup)

        root.addView(label("DEVICE & PERMISSIONS", 11f, AsterPalette.cyan, true).apply { setPadding(dp(3), dp(24), 0, dp(9)) })
        val device = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; background = panel(); setPadding(dp(18), dp(15), dp(18), dp(16)) }
        val battery = registerReceiver(null, android.content.IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = battery?.getIntExtra(android.os.BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = battery?.getIntExtra(android.os.BatteryManager.EXTRA_SCALE, 100) ?: 100
        val percent = if (level >= 0 && scale > 0) (level * 100 / scale).toString() + "%" else "Unavailable"
        val charging = battery?.getIntExtra(android.os.BatteryManager.EXTRA_STATUS, -1) in listOf(android.os.BatteryManager.BATTERY_STATUS_CHARGING, android.os.BatteryManager.BATTERY_STATUS_FULL)
        val termuxInstalled = packageManager.getLaunchIntentForPackage("com.termux") != null
        val shizukuInstalled = packageManager.getLaunchIntentForPackage("moe.shizuku.privileged.api") != null
        val apiInstalled = packageManager.getLaunchIntentForPackage("com.termux.api") != null
        device.addView(label("${Build.MANUFACTURER} ${Build.MODEL}", 16f, AsterPalette.text, true))
        device.addView(label("Android ${Build.VERSION.RELEASE}  •  API ${Build.VERSION.SDK_INT}", 12f, AsterPalette.muted).apply { setPadding(0, dp(4), 0, dp(12)) })
        fun statusLine(name: String, value: String) {
            device.addView(label("$name    $value", 12f, AsterPalette.muted).apply { setPadding(0, dp(4), 0, dp(4)) })
        }
        statusLine("Battery", percent + if (charging) " · Charging" else "")
        statusLine("Termux", if (termuxInstalled) "Installed" else "Not found")
        statusLine("RUN_COMMAND", if (TermuxBridge.hasPermission(this)) "Permission granted" else "Permission required")
        statusLine("Floating overlay", if (Settings.canDrawOverlays(this)) "Allowed" else "Not yet allowed")
        statusLine("Termux:API", if (apiInstalled) "Installed" else "Optional")
        statusLine("Shizuku", if (shizukuInstalled) "Installed · optional" else "Not installed · optional")
        statusLine("Quick Settings", "Add Aster from Edit tiles")
        statusLine("Home-screen widget", "Long-press home screen → Widgets → Aster")
        statusLine("Auto-start", "Optional · Termux:Boot")
        device.addView(action("Open Termux") { try { val launch = packageManager.getLaunchIntentForPackage("com.termux"); if (launch != null) startActivity(launch) else Toast.makeText(this, "Termux is not installed.", Toast.LENGTH_LONG).show() } catch (_: Exception) { Toast.makeText(this, "Could not open Termux.", Toast.LENGTH_LONG).show() } }, LinearLayout.LayoutParams(-1, dp(46)).apply { topMargin = dp(10) })
        root.addView(device)

        root.addView(label("ASTER  •  BUILT FOR YOUR PHONE", 10f, 0xFF647A9D.toInt()).apply {
            gravity = Gravity.CENTER; setPadding(0, dp(26), 0, 0)
        })
        scroll.addView(root)
        setContentView(scroll)
        // Preserve the established launcher behaviour: opening Aster also asks Termux to start the bot.
        startAster()
    }

    private fun openDashboard() {
        try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("http://127.0.0.1:8787"))) }
        catch (_: Exception) { Toast.makeText(this, "Could not open the local dashboard. Start Aster first.", Toast.LENGTH_LONG).show() }
    }

    private fun startAster() {
        val permission = "com.termux.permission.RUN_COMMAND"
        if (packageManager.getLaunchIntentForPackage("com.termux") == null) {
            Toast.makeText(this, "Termux is not installed. Install/open Termux first.", Toast.LENGTH_LONG).show()
            return
        }
        if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(permission), 43)
            Toast.makeText(this, "Allow Aster command access to Termux, then it can start the bot.", Toast.LENGTH_LONG).show()
            return
        }
        sendStartCommand()
    }

    private fun sendStartCommand() {
        try {
            val intent = Intent("com.termux.RUN_COMMAND").apply {
                component = ComponentName("com.termux", "com.termux.app.RunCommandService")
                putExtra("com.termux.RUN_COMMAND_PATH", "/data/data/com.termux/files/usr/bin/bash")
                putExtra("com.termux.RUN_COMMAND_ARGUMENTS", arrayOf("-lc", "cd \"/data/data/com.termux/files/home/Aster\" && bash scripts/aster-service.sh start"))
                putExtra("com.termux.RUN_COMMAND_WORKDIR", "/data/data/com.termux/files/home")
                putExtra("com.termux.RUN_COMMAND_BACKGROUND", true)
                putExtra("com.termux.RUN_COMMAND_COMMAND_LABEL", "Start Aster")
                putExtra("com.termux.RUN_COMMAND_COMMAND_DESCRIPTION", "Starts the local Aster Discord bot in the background.")
            }
            startService(intent)
            Toast.makeText(this, "Aster start command sent to Termux.", Toast.LENGTH_LONG).show()
        } catch (error: SecurityException) {
            Toast.makeText(this, "Termux denied the command. Grant Run commands in Termux environment to Aster.", Toast.LENGTH_LONG).show()
            try { startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) } catch (_: Exception) { }
        } catch (error: Exception) {
            Toast.makeText(this, "Could not start Aster: ${error.message}", Toast.LENGTH_LONG).show()
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 43) {
            if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) sendStartCommand()
            else Toast.makeText(this, "Permission not granted. Use Open Aster app permissions in First-time Setup.", Toast.LENGTH_LONG).show()
        }
        if (requestCode == 42) {
            if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) launchFloatingService()
            else {
                Toast.makeText(this, "Notification permission was denied; the floating panel can still open.", Toast.LENGTH_LONG).show()
                launchFloatingService()
            }
        }
    }

    private fun startFloatingDashboard() {
        if (!Settings.canDrawOverlays(this)) {
            startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
            Toast.makeText(this, "Allow display over other apps, then tap the floating dashboard button again.", Toast.LENGTH_LONG).show()
            return
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 42)
        } else launchFloatingService()
    }

    private fun launchFloatingService() {
        try {
            ContextCompat.startForegroundService(this, Intent(this, FloatingDashboardService::class.java))
        } catch (error: Exception) {
            Toast.makeText(this, "Could not open floating dashboard: ${error.message}", Toast.LENGTH_LONG).show()
        }
    }
}
