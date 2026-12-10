package com.aster.floating

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import android.widget.Toast

class AsterWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        ids.forEach { id -> manager.updateAppWidget(id, buildViews(context)) }
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
    }

    private fun buildViews(context: Context): RemoteViews {
        val views = RemoteViews(context.packageName, R.layout.aster_widget)
        views.setOnClickPendingIntent(R.id.widget_start, pending(context, ACTION_START, 1))
        views.setOnClickPendingIntent(R.id.widget_stop, pending(context, ACTION_STOP, 2))
        views.setOnClickPendingIntent(R.id.widget_dashboard, pending(context, ACTION_DASHBOARD, 3))
        views.setOnClickPendingIntent(R.id.widget_brand, pending(context, ACTION_OPEN, 4))
        val controls = context.getSharedPreferences("aster_controls", Context.MODE_PRIVATE)
        val state = controls.getString("verified_state", "unknown")
        val checkedAt = controls.getLong("verified_at", 0L)
        val fresh = checkedAt > 0L && System.currentTimeMillis() - checkedAt < 90000L
        val commandPending = controls.getBoolean("command_pending", false) && System.currentTimeMillis() - controls.getLong("pending_since", 0L) < 900000L
        val pendingOperation = controls.getString("pending_operation", "command")
        val checkedLabel = if (checkedAt > 0L) java.text.SimpleDateFormat("HH:mm", java.util.Locale.getDefault()).format(java.util.Date(checkedAt)) else "unknown"
        val status = when {
            commandPending -> "Aster working · " + pendingOperation
            !TermuxBridge.isInstalled(context) -> "Termux not detected · tap Aster"
            !TermuxBridge.hasPermission(context) -> "Setup needed · tap Aster"
            !fresh -> "Aster state unknown · open Companion"
            state == "running" -> "Aster running · checked " + checkedLabel
            state == "stopped" -> "Aster stopped · checked " + checkedLabel
            else -> "Aster state unknown · check in Companion"
        }
        views.setTextViewText(R.id.widget_status, status)
        return views
    }

    companion object {
        private fun pending(context: Context, action: String, code: Int): PendingIntent {
            val intent = Intent(context, AsterWidgetActionReceiver::class.java).setAction(action)
            return PendingIntent.getBroadcast(context, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        }

        fun refresh(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val component = ComponentName(context, AsterWidgetProvider::class.java)
            val ids = manager.getAppWidgetIds(component)
            if (ids.isNotEmpty()) ids.forEach { manager.updateAppWidget(it, RemoteViews(context.packageName, R.layout.aster_widget).apply {
                setOnClickPendingIntent(R.id.widget_start, pending(context, ACTION_START, 1))
                setOnClickPendingIntent(R.id.widget_stop, pending(context, ACTION_STOP, 2))
                setOnClickPendingIntent(R.id.widget_dashboard, pending(context, ACTION_DASHBOARD, 3))
                setOnClickPendingIntent(R.id.widget_brand, pending(context, ACTION_OPEN, 4))
                val controls = context.getSharedPreferences("aster_controls", Context.MODE_PRIVATE)
                val state = controls.getString("verified_state", "unknown")
                val checkedAt = controls.getLong("verified_at", 0L)
                val fresh = checkedAt > 0L && System.currentTimeMillis() - checkedAt < 90000L
                val commandPending = controls.getBoolean("command_pending", false) && System.currentTimeMillis() - controls.getLong("pending_since", 0L) < 900000L
                val pendingOperation = controls.getString("pending_operation", "command")
                val checkedLabel = if (checkedAt > 0L) java.text.SimpleDateFormat("HH:mm", java.util.Locale.getDefault()).format(java.util.Date(checkedAt)) else "unknown"
                setTextViewText(R.id.widget_status, when {
                    commandPending -> "Aster working · " + pendingOperation
                    !TermuxBridge.isInstalled(context) -> "Termux not detected · tap Aster"
                    !TermuxBridge.hasPermission(context) -> "Setup needed · tap Aster"
                    !fresh -> "Aster state unknown · open Companion"
                    state == "running" -> "Aster running · checked " + checkedLabel
                    state == "stopped" -> "Aster stopped · checked " + checkedLabel
                    else -> "Aster state unknown · check in Companion"
                })
            }) }
        }

        const val ACTION_START = "com.aster.floating.widget.START"
        const val ACTION_STOP = "com.aster.floating.widget.STOP"
        const val ACTION_DASHBOARD = "com.aster.floating.widget.DASHBOARD"
        const val ACTION_OPEN = "com.aster.floating.widget.OPEN"
    }
}
