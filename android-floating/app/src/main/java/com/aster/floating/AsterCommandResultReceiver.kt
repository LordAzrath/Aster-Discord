package com.aster.floating

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build

class AsterCommandResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getIntExtra("command_id", -1)
        if (id < 0) return

        val bundle = intent.getBundleExtra("result")
        val stdout = bundle?.getString("stdout").orEmpty()
        val stderr = bundle?.getString("stderr").orEmpty()
        val exitCode = bundle?.getInt("exitCode", -1) ?: -1
        val error = bundle?.getString("errmsg").orEmpty()
        // Termux returns Activity.RESULT_OK (-1) in "err" when no internal error occurred.
        // Normalise its documented success sentinel to zero for Companion state handling.
        val termuxError = bundle?.getInt("err", Activity.RESULT_OK) ?: Activity.RESULT_CANCELED
        val internalError = when {
            bundle == null -> 1
            termuxError == Activity.RESULT_OK -> 0
            termuxError == 0 -> -2
            else -> termuxError
        }
        val operation = intent.getStringExtra("operation")
        val source = intent.getStringExtra("source") ?: "companion"

        var apiCredentialStored = false
        if (operation == "api-connect" && bundle != null && exitCode == 0 && internalError == 0 && error.isBlank()) {
            val candidate = stdout.lineSequence().map { it.trim() }.lastOrNull { it.matches(Regex("[a-f0-9]{64}")) }.orEmpty()
            if (candidate.matches(Regex("[a-f0-9]{64}"))) {
                try {
                    AsterSecretStore.put(context, "companion_api_token", candidate)
                    apiCredentialStored = true
                } catch (_: Exception) {
                    apiCredentialStored = false
                }
            }
        }

        val output = if (operation == "api-connect") {
            if (apiCredentialStored) {
                "Companion API credential received and encrypted with Android Keystore. The credential was not displayed."
            } else {
                "Could not securely retrieve a one-time Companion API credential. If no bootstrap is waiting, tap Reset API, then Connect API."
            }
        } else buildString {
            append(if (bundle != null && exitCode == 0 && internalError == 0 && error.isBlank()) "✓ Completed successfully" else "⚠ Command failed")
            append("\n")
            if (bundle == null) {
                append("Termux returned no result bundle. Check that Termux is version 0.109 or newer.")
            } else if (stdout.isBlank() && stderr.isBlank() && error.isBlank() && internalError == 0) {
                append("(Command completed with no output.)")
            }
            if (internalError != 0) append("Termux internal error: ").append(internalError).append("\n")
            if (stdout.isNotBlank()) append(stdout)
            if (stderr.isNotBlank()) append("\n--- STDERR ---\n").append(stderr)
            if (error.isNotBlank()) append("\n--- TERMUX ERROR ---\n").append(error)
        }.takeLast(20000)

        val prefs = context.getSharedPreferences("aster_terminal", Context.MODE_PRIVATE)
        val activeRequestId = prefs.getInt("active_request_id", -1)
        val resultEditor = prefs.edit()
        if (activeRequestId == id) resultEditor.remove("active_request_id").remove("active_request_at")
        resultEditor
            .putString("result_$id", output)
            .putInt("exit_$id", exitCode)
            .putInt("internal_error_$id", if ((error.isNotBlank() && internalError == 0) || (operation == "api-connect" && !apiCredentialStored)) 1 else internalError)
            .putLong("result_time_$id", System.currentTimeMillis())
            .remove("pending_$id")
            .apply()

        val succeeded = bundle != null && exitCode == 0 && internalError == 0 && error.isBlank()
        if (operation != "status" || source == "companion") {
            if (!operation.isNullOrBlank()) {
                val safeResult = if (operation in setOf("notifications", "api-connect", "api-rotate")) {
                    "Sensitive credential or notification operation completed; command output omitted."
                } else output.take(1800)
                CompanionUi.recordActivity(context, operation, succeeded, safeResult, source)
            } else {
                CompanionUi.recordActivity(context, "Terminal command", succeeded, "Owner-entered terminal command completed.", source)
            }
        }
        if (!operation.isNullOrBlank() && succeeded) {
            context.getSharedPreferences("aster_controls", Context.MODE_PRIVATE).edit()
                .putString("last_operation", operation)
                .putLong("last_success_at", System.currentTimeMillis())
                .apply()
        }
        if (activeRequestId == id) {
            context.getSharedPreferences("aster_controls", Context.MODE_PRIVATE).edit()
                .putBoolean("command_pending", false).remove("pending_operation").remove("pending_since").apply()
        }
        AsterWidgetProvider.refresh(context)
        if (Build.VERSION.SDK_INT >= 24) {
            try { android.service.quicksettings.TileService.requestListeningState(context, android.content.ComponentName(context, AsterQuickTileService::class.java)) } catch (_: Exception) { }
        }
        if (operation == "status") {
            val state = when {
                succeeded && stdout.contains("Aster is running (PID") -> "running"
                succeeded && stdout.contains("Aster is not running.") -> "stopped"
                else -> "unknown"
            }
            context.getSharedPreferences("aster_controls", Context.MODE_PRIVATE).edit()
                .putString("verified_state", state)
                .putLong("verified_at", System.currentTimeMillis())
                .apply()
            AsterWidgetProvider.refresh(context)
            if (Build.VERSION.SDK_INT >= 24) {
                try { android.service.quicksettings.TileService.requestListeningState(context, android.content.ComponentName(context, AsterQuickTileService::class.java)) } catch (_: Exception) { }
            }
        } else if (!operation.isNullOrBlank() && operation in setOf("start", "stop", "restart")) {
            AsterWidgetProvider.refresh(context)
            if (source == "widget" || source == "tile") {
                try { TermuxBridge.run(context, "status", "verify") } catch (_: Exception) { }
            }
        }
    }
}
