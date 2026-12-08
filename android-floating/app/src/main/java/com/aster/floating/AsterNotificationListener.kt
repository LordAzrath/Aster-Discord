package com.aster.floating

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONArray
import org.json.JSONObject

class AsterNotificationListener : NotificationListenerService() {
    override fun onNotificationPosted(sbn: StatusBarNotification) {
        if (sbn.isOngoing || sbn.packageName !in setOf("com.termux", "com.discord")) return
        val extras = sbn.notification.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty().take(180)
        val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT)
            ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString().orEmpty().take(1200)
        if (title.isBlank() && text.isBlank()) return
        if (sbn.packageName == "com.termux" && !title.startsWith("Aster", ignoreCase = true)) return

        saveToInbox(sbn.packageName, title.ifBlank { "Notification" }, text, sbn.postTime)

        // Mirror Aster service alerts into the Companion channel. Discord's own
        // notifications stay in the system shade and are only indexed in the inbox.
        if (sbn.packageName == "com.termux") mirrorAsterAlert(title, text, sbn.id)
    }

    private fun saveToInbox(packageName: String, title: String, text: String, postedAt: Long) {
        val prefs = getSharedPreferences("aster_notification_inbox", MODE_PRIVATE)
        val items = try { JSONArray(prefs.getString("items", "[]") ?: "[]") } catch (_: Exception) { JSONArray() }
        val item = JSONObject().put("package", packageName).put("title", title)
            .put("text", text).put("postedAt", postedAt)
        val next = JSONArray()
        next.put(item)
        for (i in 0 until items.length()) {
            if (next.length() >= 100) break
            val old = items.optJSONObject(i) ?: continue
            if (old.optLong("postedAt") == postedAt && old.optString("package") == packageName && old.optString("title") == title) continue
            next.put(old)
        }
        prefs.edit().putString("items", next.toString()).apply()
    }

    private fun mirrorAsterAlert(title: String, text: String, sourceId: Int) {
        val manager = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(NotificationChannel("aster-activity", "Aster activity", NotificationManager.IMPORTANCE_HIGH))
        }
        val open = PendingIntent.getActivity(
            this, sourceId,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, "aster-activity") else Notification.Builder(this)
        manager.notify(
            800000 + (sourceId % 100000),
            notification.setSmallIcon(R.drawable.aster_notification_icon)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(Notification.BigTextStyle().bigText(text))
                .setContentIntent(open)
                .setAutoCancel(true)
                .build()
        )
    }
}
