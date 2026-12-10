package com.aster.floating

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast

class AsterWidgetActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            AsterWidgetProvider.ACTION_START, AsterWidgetProvider.ACTION_STOP -> {
                val operation = if (intent.action == AsterWidgetProvider.ACTION_START) "start" else "stop"
                if (!TermuxBridge.hasPermission(context)) {
                    Toast.makeText(context, "Open Aster Companion to grant Termux command permission.", Toast.LENGTH_LONG).show()
                    TermuxBridge.openCompanionForPermission(context)
                } else {
                    val requestId = TermuxBridge.run(context, operation, "widget")
                    Toast.makeText(context, if (requestId != null) "Aster $operation sent to Termux." else "Termux rejected the command. Check setup.", Toast.LENGTH_LONG).show()
                }
            }
            AsterWidgetProvider.ACTION_DASHBOARD -> {
                try { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("http://127.0.0.1:8787")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                catch (_: Exception) { Toast.makeText(context, "Could not open Aster dashboard.", Toast.LENGTH_LONG).show() }
            }
            AsterWidgetProvider.ACTION_OPEN -> TermuxBridge.openCompanionForPermission(context)
        }
    }
}
