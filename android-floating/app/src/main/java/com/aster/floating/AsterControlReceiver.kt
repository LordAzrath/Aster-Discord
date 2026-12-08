package com.aster.floating

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.widget.Toast

class AsterControlReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val operation = when (intent.action) {
            ACTION_START -> "start"
            ACTION_STOP -> "stop"
            ACTION_RESTART -> "restart"
            else -> return
        }
        if (!TermuxBridge.hasPermission(context)) {
            Toast.makeText(context, "Open Aster Companion and grant Termux command permission first.", Toast.LENGTH_LONG).show()
            TermuxBridge.openCompanionForPermission(context)
            return
        }
        val requestId = TermuxBridge.run(context, operation)
        Toast.makeText(context, if (requestId != null) "Aster $operation sent to Termux. Waiting for execution result." else "Termux rejected the command. Check setup.", Toast.LENGTH_LONG).show()
    }

    companion object {
        const val ACTION_START = "com.aster.floating.control.START"
        const val ACTION_STOP = "com.aster.floating.control.STOP"
        const val ACTION_RESTART = "com.aster.floating.control.RESTART"
    }
}
