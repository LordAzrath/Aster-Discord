package com.aster.floating

import android.Manifest
import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.core.content.ContextCompat

class MainActivity : Activity() {
    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(24), dp(28), dp(24), dp(24))
            setBackgroundColor(0xFF11101A.toInt())
        }
        val title = TextView(this).apply {
            text = "Aster Companion App"
            textSize = 28f
            setTextColor(0xFFF4F1FF.toInt())
        }
        val description = TextView(this).apply {
            text = "Your Discord control centre. Start Aster in Termux, inspect your servers and channels, read recent messages, send replies, and open a floating dashboard. Aster runs locally on your phone."
            textSize = 15f
            setTextColor(0xFFB8B2C9.toInt())
            setPadding(0, dp(14), 0, dp(18))
        }
        val start = Button(this).apply {
            text = "Start Aster in Termux"
            setOnClickListener { startAster() }
        }
        val floating = Button(this).apply {
            text = "Open floating dashboard"
            setOnClickListener { startFloatingDashboard() }
        }
        val open = Button(this).apply {
            text = "Open full dashboard"
            setOnClickListener {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("http://localhost:8787")))
            }
        }
        val setup = TextView(this).apply {
            text = "First-time setup: in Termux run:\nmkdir -p ~/.termux && echo 'allow-external-apps=true' >> ~/.termux/termux.properties\nThen run: termux-reload-settings\nFinally grant Aster the “Run commands in Termux environment” permission in Android Settings → Apps → Aster Companion App → Permissions. This permission lets Aster launch its own fixed start script."
            textSize = 12f
            setTextColor(0xFFB8B2C9.toInt())
            setPadding(0, dp(18), 0, 0)
        }
        layout.addView(title)
        layout.addView(description)
        layout.addView(start, LinearLayout.LayoutParams(-1, -2))
        layout.addView(floating, LinearLayout.LayoutParams(-1, -2))
        layout.addView(open, LinearLayout.LayoutParams(-1, -2))
        layout.addView(setup)
        setContentView(layout)
        // Launch Aster as soon as the app is opened; the service manager is idempotent.
        startAster()
    }

    private fun startAster() {
        try {
            val intent = Intent("com.termux.RUN_COMMAND").apply {
                component = ComponentName("com.termux", "com.termux.app.RunCommandService")
                putExtra("com.termux.RUN_COMMAND_PATH", "/data/data/com.termux/files/usr/bin/bash")
                putExtra("com.termux.RUN_COMMAND_ARGUMENTS", arrayOf("-lc", "cd ~/Aster && bash scripts/aster-service.sh start"))
                putExtra("com.termux.RUN_COMMAND_WORKDIR", "/data/data/com.termux/files/home")
                putExtra("com.termux.RUN_COMMAND_BACKGROUND", false)
                putExtra("com.termux.RUN_COMMAND_COMMAND_LABEL", "Start Aster")
                putExtra("com.termux.RUN_COMMAND_COMMAND_DESCRIPTION", "Starts the local Aster Discord bot using its Termux service manager.")
            }
            startService(intent)
            Toast.makeText(this, "Start command sent to Termux. Check its terminal for the result.", Toast.LENGTH_LONG).show()
        } catch (error: SecurityException) {
            Toast.makeText(this, "Termux permission is missing. Enable RUN_COMMAND permission and allow-external-apps in Termux.", Toast.LENGTH_LONG).show()
        } catch (error: Exception) {
            Toast.makeText(this, "Could not start Aster: ${error.message}", Toast.LENGTH_LONG).show()
        }
    }

    private fun startFloatingDashboard() {
        if (!Settings.canDrawOverlays(this)) {
            startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
            return
        }
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 42)
        } else launchFloatingService()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 42) launchFloatingService()
    }

    private fun launchFloatingService() {
        ContextCompat.startForegroundService(this, Intent(this, FloatingDashboardService::class.java))
        finish()
    }
}
