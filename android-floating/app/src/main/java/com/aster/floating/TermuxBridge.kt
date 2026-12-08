package com.aster.floating

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.app.PendingIntent
import android.content.pm.PackageManager

object TermuxBridge {
    const val RUN_PERMISSION = "com.termux.permission.RUN_COMMAND"
    const val ACTION_START = "com.aster.floating.START"
    const val ACTION_STOP = "com.aster.floating.STOP"

    fun hasPermission(context: Context): Boolean =
        context.checkSelfPermission(RUN_PERMISSION) == PackageManager.PERMISSION_GRANTED

    fun run(context: Context, operation: String): Boolean {
        if (!hasPermission(context)) return false
        if (context.packageManager.getLaunchIntentForPackage("com.termux") == null) return false
        val allowed = setOf("start", "stop", "restart", "status", "update", "check")
        if (operation !in allowed) return false
        val intent = Intent("com.termux.RUN_COMMAND").apply {
            component = ComponentName("com.termux", "com.termux.app.RunCommandService")
            putExtra("com.termux.RUN_COMMAND_PATH", "/data/data/com.termux/files/usr/bin/bash")
            putExtra("com.termux.RUN_COMMAND_ARGUMENTS", arrayOf("-lc", "cd \"/data/data/com.termux/files/home/Aster\" && case \"$operation\" in start|stop|restart|status) bash scripts/aster-service.sh \"$operation\" ;; update) bash scripts/update-aster.sh ;; check) npm test && npm run check ;; esac >> logs/companion-maintenance.log 2>&1"))
            putExtra("com.termux.RUN_COMMAND_WORKDIR", "/data/data/com.termux/files/home")
            putExtra("com.termux.RUN_COMMAND_BACKGROUND", true)
            putExtra("com.termux.RUN_COMMAND_COMMAND_LABEL", "Aster $operation")
            putExtra("com.termux.RUN_COMMAND_COMMAND_DESCRIPTION", "Runs the Aster $operation service command.")
        }
        return try {
            context.startService(intent)
            context.getSharedPreferences("aster_controls", Context.MODE_PRIVATE).edit().putString("last_operation", operation).apply()
            true
        } catch (_: SecurityException) {
            false
        } catch (_: Exception) {
            false
        }
    }

    fun runShellCommand(context: Context, command: String): Int? {
        if (!hasPermission(context) || command.isBlank() || command.length > 4000) return null
        if (context.packageManager.getLaunchIntentForPackage("com.termux") == null) return null
        val requestId = (System.currentTimeMillis() and 0x7fffffff).toInt()
        val resultIntent = Intent(context, AsterCommandResultReceiver::class.java).putExtra("command_id", requestId)
        val flags = PendingIntent.FLAG_ONE_SHOT or if (android.os.Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
        val resultPending = PendingIntent.getBroadcast(context, requestId, resultIntent, flags)
        val intent = Intent("com.termux.RUN_COMMAND").apply {
            component = ComponentName("com.termux", "com.termux.app.RunCommandService")
            putExtra("com.termux.RUN_COMMAND_PATH", "/data/data/com.termux/files/usr/bin/bash")
            putExtra("com.termux.RUN_COMMAND_ARGUMENTS", arrayOf("-lc", command))
            putExtra("com.termux.RUN_COMMAND_WORKDIR", "/data/data/com.termux/files/home")
            putExtra("com.termux.RUN_COMMAND_BACKGROUND", true)
            putExtra("com.termux.RUN_COMMAND_COMMAND_LABEL", "Aster Companion terminal")
            putExtra("com.termux.RUN_COMMAND_COMMAND_DESCRIPTION", "Runs a command explicitly entered by the device owner in Aster Companion.")
            putExtra("com.termux.RUN_COMMAND_PENDING_INTENT", resultPending)
        }
        return try {
            context.startService(intent)
            requestId
        } catch (_: Exception) { null }
    }

    fun openCompanionForPermission(context: Context) {
        val intent = context.packageManager.getLaunchIntentForPackage(context.packageName)
            ?: Intent(context, MainActivity::class.java)
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
    }
}
