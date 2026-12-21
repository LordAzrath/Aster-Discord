package com.aster.floating

import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import java.util.concurrent.atomic.AtomicInteger

object TermuxBridge {
    const val RUN_PERMISSION = "com.termux.permission.RUN_COMMAND"
    const val ACTION_START = "com.aster.floating.START"
    const val ACTION_STOP = "com.aster.floating.STOP"

    private const val TERMUX_PACKAGE = "com.termux"
    private const val TERMUX_SERVICE = "com.termux.app.RunCommandService"
    private const val TERMUX_HOME = "/data/data/com.termux/files/home"
    private const val BASH = "/data/data/com.termux/files/usr/bin/bash"
    private val requestCounter = AtomicInteger((System.currentTimeMillis() and 0x7fffffff).toInt())
    private val commandLock = Any()
    private const val COMMAND_LOCK_MAX_AGE_MS = 900000L

    fun isCommandBusy(context: Context): Boolean {
        val prefs = context.getSharedPreferences("aster_terminal", Context.MODE_PRIVATE)
        val id = prefs.getInt("active_request_id", -1)
        val startedAt = prefs.getLong("active_request_at", 0L)
        return id >= 0 && System.currentTimeMillis() - startedAt < COMMAND_LOCK_MAX_AGE_MS
    }

    private val operations = setOf(
        "start", "stop", "restart", "status", "logs",
        "update", "check", "doctor", "health", "maintenance", "app-update", "shortcuts", "setup", "notifications-test", "api-connect", "api-rotate",
        "backup", "model", "publicity", "memory-status", "memory-verify", "memory-optimize", "memory-reindex", "app-setup", "boot-setup",
        "muse-status", "muse-setup", "muse-on", "muse-off", "muse-pair", "muse-pause", "muse-resume", "muse-test", "muse-serve", "muse-revoke"
    )

    fun hasPermission(context: Context): Boolean =
        context.checkSelfPermission(RUN_PERMISSION) == PackageManager.PERMISSION_GRANTED

    fun isInstalled(context: Context): Boolean = try {
        if (Build.VERSION.SDK_INT >= 33) {
            context.packageManager.getPackageInfo(TERMUX_PACKAGE, PackageManager.PackageInfoFlags.of(0))
        } else {
            @Suppress("DEPRECATION")
            context.packageManager.getPackageInfo(TERMUX_PACKAGE, 0)
        }
        true
    } catch (_: PackageManager.NameNotFoundException) {
        false
    }

    fun run(context: Context, operation: String, source: String = "companion"): Int? {
        if (operation !in operations) return null
        val command = when (operation) {
            "start", "stop", "restart", "status", "logs" ->
                "bash scripts/aster-service.sh $operation"
            "update" -> "bash scripts/update-aster.sh"
            "check" -> "npm test && npm run check"
            "doctor" -> "bash scripts/aster-doctor.sh"
            "health" -> "bash scripts/aster-health.sh"
            "maintenance" -> "bash scripts/aster-maintenance.sh"
            "app-update" -> "bash scripts/update-aster-app.sh"
            "shortcuts" -> "bash scripts/install-termux-shortcuts.sh"
            "setup" -> "bash scripts/configure-termux-companion.sh"
            "notifications-test" -> "bash scripts/test-native-notifications.sh"
            "api-connect" -> "node scripts/print-companion-api-token.js"
            "api-rotate" -> "bash scripts/rotate-companion-api-token.sh"
            "backup" -> "bash scripts/backup-aster.sh"
            "model" -> "node scripts/aster-model-profile.js show"
            "publicity" -> "bash scripts/aster-publicity.sh"
            "memory-status" -> "node scripts/aster-memory.js status"
            "memory-verify" -> "node scripts/aster-memory.js verify"
            "memory-optimize" -> "node scripts/aster-memory.js optimize"
            "memory-reindex" -> "node scripts/aster-memory.js reindex"
            "app-setup" -> "bash scripts/setup-android-signing.sh"
            "boot-setup" -> "bash scripts/setup-termux-boot.sh"
            "muse-status" -> "node scripts/aster-muse.js status"
            "muse-setup" -> "node scripts/aster-muse.js setup"
            "muse-on" -> "node scripts/aster-muse.js on && bash scripts/aster-service.sh restart"
            "muse-off" -> "node scripts/aster-muse.js off"
            "muse-pair" -> "node scripts/aster-muse.js pair"
            "muse-pause" -> "node scripts/aster-muse.js pause"
            "muse-resume" -> "node scripts/aster-muse.js resume"
            "muse-test" -> "node scripts/aster-muse.js test"
            "muse-serve" -> "node scripts/aster-muse.js serve status"
            "muse-revoke" -> "node scripts/aster-muse.js revoke"
            else -> return null
        }
        val wrapped = "cd \"\$HOME/Aster\" || { echo 'Aster folder not found at ~/Aster'; exit 20; }; $command"
        return runShellCommand(context, wrapped, "Aster $operation", "Runs the Aster $operation task in Termux.", operation, source)
    }

    fun configureNativeAlerts(context: Context, token: String): Int? {
        if (!token.matches(Regex("[a-f0-9]{64}"))) return null
        val command = "bash scripts/configure-native-notifications.sh $token"
        return runShellCommand(
            context,
            "cd \"\$HOME/Aster\" || exit 20; $command",
            "Connect Aster alerts",
            "Saves the Companion polling token locally in the Aster project.",
            "notifications"
        )
    }

    fun runShellCommand(
        context: Context,
        command: String,
        label: String = "Aster Companion terminal",
        description: String = "Runs a command explicitly entered by the device owner in Aster Companion.",
        operation: String? = null,
        source: String = "companion"
    ): Int? {
        if (!hasPermission(context) || command.isBlank() || command.length > 4000) return null
        if (!isInstalled(context)) return null
        val service = ComponentName(TERMUX_PACKAGE, TERMUX_SERVICE)
        try {
            val serviceInfo = context.packageManager.getServiceInfo(service, 0)
            if (!serviceInfo.exported) return null
        } catch (_: Exception) {
            return null
        }

        synchronized(commandLock) {
            val prefs = context.getSharedPreferences("aster_terminal", Context.MODE_PRIVATE)
            val activeId = prefs.getInt("active_request_id", -1)
            val activeAt = prefs.getLong("active_request_at", 0L)
            if (activeId >= 0 && System.currentTimeMillis() - activeAt < COMMAND_LOCK_MAX_AGE_MS) return null
            if (activeId >= 0) {
                prefs.edit().remove("active_request_id").remove("active_request_at").remove("pending_$activeId").apply()
                context.getSharedPreferences("aster_controls", Context.MODE_PRIVATE).edit()
                    .putBoolean("command_pending", false).remove("pending_operation").remove("pending_since").apply()
                AsterWidgetProvider.refresh(context)
            }

            val requestId = requestCounter.updateAndGet { if (it >= Int.MAX_VALUE - 1) 1 else it + 1 }
            val resultIntent = Intent(context, AsterCommandResultReceiver::class.java)
                .putExtra("command_id", requestId)
                .putExtra("operation", operation)
                .putExtra("source", source)
            val flags = PendingIntent.FLAG_ONE_SHOT or
                if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
            val resultPending = try {
                PendingIntent.getBroadcast(context, requestId, resultIntent, flags)
            } catch (_: Exception) {
                return null
            }

            val intent = Intent("com.termux.RUN_COMMAND").apply {
                component = service
                putExtra("com.termux.RUN_COMMAND_PATH", BASH)
                putExtra("com.termux.RUN_COMMAND_ARGUMENTS", arrayOf("-lc", command))
                putExtra("com.termux.RUN_COMMAND_WORKDIR", TERMUX_HOME)
                putExtra("com.termux.RUN_COMMAND_BACKGROUND", true)
                putExtra("com.termux.RUN_COMMAND_COMMAND_LABEL", label.take(80))
                putExtra("com.termux.RUN_COMMAND_COMMAND_DESCRIPTION", description.take(240))
                putExtra("com.termux.RUN_COMMAND_PENDING_INTENT", resultPending)
            }
            val now = System.currentTimeMillis()
            prefs.edit()
                .putString("pending_$requestId", label)
                .putLong("submitted_$requestId", now)
                .putInt("active_request_id", requestId)
                .putLong("active_request_at", now)
                .remove("result_$requestId")
                .remove("exit_$requestId")
                .remove("internal_error_$requestId")
                .apply()
            val controls = context.getSharedPreferences("aster_controls", Context.MODE_PRIVATE)
            controls.edit().putBoolean("command_pending", true)
                .putString("pending_operation", operation ?: "terminal")
                .putLong("pending_since", now).apply()
            AsterWidgetProvider.refresh(context)
            return try {
                if (context.startService(intent) == null) {
                    prefs.edit().remove("pending_$requestId").remove("submitted_$requestId")
                        .remove("active_request_id").remove("active_request_at").apply()
                    controls.edit().putBoolean("command_pending", false).remove("pending_operation").remove("pending_since").apply()
                    AsterWidgetProvider.refresh(context)
                    null
                } else requestId
            } catch (_: SecurityException) {
                prefs.edit().remove("pending_$requestId").remove("submitted_$requestId")
                    .remove("active_request_id").remove("active_request_at").apply()
                controls.edit().putBoolean("command_pending", false).remove("pending_operation").remove("pending_since").apply()
                AsterWidgetProvider.refresh(context)
                null
            } catch (_: Exception) {
                prefs.edit().remove("pending_$requestId").remove("submitted_$requestId")
                    .remove("active_request_id").remove("active_request_at").apply()
                controls.edit().putBoolean("command_pending", false).remove("pending_operation").remove("pending_since").apply()
                AsterWidgetProvider.refresh(context)
                null
            }
        }
    }


    fun openCompanionForPermission(context: Context) {
        val intent = context.packageManager.getLaunchIntentForPackage(context.packageName)
            ?: Intent(context, MainActivity::class.java)
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
    }
}
