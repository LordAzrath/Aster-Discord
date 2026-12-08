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
        views.setTextViewText(R.id.widget_status, if (TermuxBridge.hasPermission(context)) "Local control ready" else "Setup required · tap Aster")
        return views
    }

    private fun pending(context: Context, action: String, code: Int): PendingIntent {
        val intent = Intent(context, AsterWidgetActionReceiver::class.java).setAction(action)
        return PendingIntent.getBroadcast(context, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    companion object {
        const val ACTION_START = "com.aster.floating.widget.START"
        const val ACTION_STOP = "com.aster.floating.widget.STOP"
        const val ACTION_DASHBOARD = "com.aster.floating.widget.DASHBOARD"
        const val ACTION_OPEN = "com.aster.floating.widget.OPEN"
    }
}
