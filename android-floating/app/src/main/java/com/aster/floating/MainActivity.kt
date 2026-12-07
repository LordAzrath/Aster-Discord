package com.aster.floating

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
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
            text = "Aster Floating Dashboard"
            textSize = 24f
            setTextColor(0xFFF4F1FF.toInt())
        }
        val description = TextView(this).apply {
            text = "A small, draggable dashboard window that stays above other apps. Aster must already be running in Termux at 127.0.0.1:8787. This app connects only to that local dashboard."
            textSize = 15f
            setTextColor(0xFFB8B2C9.toInt())
            setPadding(0, dp(14), 0, dp(22))
        }
        val start = Button(this).apply {
            text = "Start floating dashboard"
            setOnClickListener { startFloatingDashboard() }
        }
        val open = Button(this).apply {
            text = "Open full dashboard"
            setOnClickListener {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("http://localhost:8787")))
            }
        }
        layout.addView(title)
        layout.addView(description)
        layout.addView(start, LinearLayout.LayoutParams(-1, -2))
        layout.addView(open, LinearLayout.LayoutParams(-1, -2))
        setContentView(layout)
    }

    private fun startFloatingDashboard() {
        if (!Settings.canDrawOverlays(this)) {
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:$packageName")
            )
            startActivity(intent)
            return
        }

        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 42)
        } else {
            launchFloatingService()
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 42) launchFloatingService()
    }

    private fun launchFloatingService() {
        ContextCompat.startForegroundService(
            this,
            Intent(this, FloatingDashboardService::class.java)
        )
        finish()
    }
}
