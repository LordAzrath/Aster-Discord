package com.aster.floating

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.LinkedHashSet
import java.util.concurrent.atomic.AtomicBoolean

class CompanionNotificationPollingService : Service() {
    private val running = AtomicBoolean(false)
    @Volatile private var worker: Thread? = null

    override fun onCreate() {
        super.onCreate()
        createChannels()
        startAsForegroundService()
        getSharedPreferences("aster_companion_polling", MODE_PRIVATE).edit()
            .putBoolean("active", true)
            .putLong("started_at", System.currentTimeMillis())
            .remove("last_error")
            .apply()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (running.compareAndSet(false, true)) {
            worker = Thread({ pollLoop() }, "AsterCompanionPoller").apply {
                isDaemon = true
                start()
            }
        }
        return START_STICKY
    }

    private fun createChannels() {
        if (Build.VERSION.SDK_INT < 26) return
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(
            CHANNEL_SERVICE, "Aster alert connection", NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Shows when Companion is actively receiving Aster alerts."
            setShowBadge(false)
        })
        manager.createNotificationChannel(NotificationChannel(
            CHANNEL_ALERTS, "Aster alerts", NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Direct Discord messages, mentions, replies and Aster alerts."
            enableVibration(true)
        })
    }

    private fun startAsForegroundService() {
        val manager = getSystemService(NotificationManager::class.java)
        val openIntent = PendingIntent.getActivity(
            this, 911, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val stopIntent = PendingIntent.getService(
            this, 912, Intent(this, CompanionNotificationPollingService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL_SERVICE) else Notification.Builder(this)
        val notice = builder.setSmallIcon(R.drawable.aster_notification_icon)
            .setContentTitle("Aster alerts are active")
            .setContentText("Companion is receiving local Discord alerts. Tap Stop to pause.")
            .setContentIntent(openIntent)
            .addAction(Notification.Action.Builder(null, "Stop alerts", stopIntent).build())
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .build()
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(SERVICE_NOTIFICATION_ID, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(SERVICE_NOTIFICATION_ID, notice)
        }
    }

    private fun pollLoop() {
        var delayMs = POLL_INTERVAL_MS
        while (running.get()) {
            getSharedPreferences("aster_companion_polling", MODE_PRIVATE).edit()
                .putLong("heartbeat_at", System.currentTimeMillis())
                .apply()
            try {
                val legacyPrefs = getSharedPreferences("aster_notification_bridge", MODE_PRIVATE)
                var token = AsterSecretStore.get(this, "notification_token").orEmpty()
                if (!token.matches(Regex("[a-f0-9]{64}"))) {
                    val legacy = legacyPrefs.getString("token", "").orEmpty()
                    if (legacy.matches(Regex("[a-f0-9]{64}"))) {
                        try {
                            AsterSecretStore.put(this, "notification_token", legacy)
                            legacyPrefs.edit().remove("token").apply()
                            token = legacy
                        } catch (_: Exception) {
                            getSharedPreferences("aster_companion_polling", MODE_PRIVATE).edit()
                                .putString("last_error", "Could not migrate notification credential to Android Keystore.")
                                .apply()
                        }
                    }
                }
                if (token.matches(Regex("[a-f0-9]{64}"))) legacyPrefs.edit().remove("token").apply()
                if (!token.matches(Regex("[a-f0-9]{64}"))) {
                    getSharedPreferences("aster_companion_polling", MODE_PRIVATE).edit().putString("last_error", "Notification token is not configured.").putLong("last_error_at", System.currentTimeMillis()).apply()
                    delayMs = 10000L
                } else {
                    val result = request("GET", "/api/companion/events", token)
                    if (result.first == 200) {
                        getSharedPreferences("aster_companion_polling", MODE_PRIVATE).edit()
                            .putLong("last_success_at", System.currentTimeMillis())
                            .remove("last_error")
                            .apply()
                        val payload = JSONObject(result.second)
                        val events = payload.optJSONArray("events") ?: JSONArray()
                        val delivered = deliverEvents(events, token)
                        delayMs = if (delivered) POLL_INTERVAL_MS else (delayMs * 2).coerceAtMost(MAX_BACKOFF_MS)
                    } else {
                        Log.w(TAG, "Aster polling endpoint returned HTTP ${result.first}.")
                        getSharedPreferences("aster_companion_polling", MODE_PRIVATE).edit()
                            .putString("last_error", "HTTP " + result.first)
                            .putLong("last_error_at", System.currentTimeMillis())
                            .apply()
                        delayMs = (delayMs * 2).coerceAtMost(MAX_BACKOFF_MS)
                    }
                }
            } catch (error: Exception) {
                Log.w(TAG, "Aster local polling attempt failed: ${error.javaClass.simpleName}")
                getSharedPreferences("aster_companion_polling", MODE_PRIVATE).edit()
                    .putString("last_error", error.javaClass.simpleName)
                    .putLong("last_error_at", System.currentTimeMillis())
                    .apply()
                delayMs = (delayMs * 2).coerceAtMost(MAX_BACKOFF_MS)
            }
            try { Thread.sleep(delayMs) }
            catch (_: InterruptedException) { Thread.currentThread().interrupt(); break }
        }
    }

    private fun deliverEvents(events: JSONArray, token: String): Boolean {
        val manager = getSystemService(NotificationManager::class.java)
        if (!manager.areNotificationsEnabled()) return false
        val prefs = getSharedPreferences("aster_companion_polling", MODE_PRIVATE)
        val seen = LinkedHashSet<String>()
        try {
            val saved = JSONArray(prefs.getString("delivered_ids", "[]") ?: "[]")
            for (index in 0 until saved.length()) saved.optString(index).takeIf { it.isNotBlank() }?.let(seen::add)
        } catch (_: Exception) { }
        val acknowledged = ArrayList<String>()
        for (index in 0 until events.length()) {
            val event = events.optJSONObject(index) ?: continue
            val id = event.optString("id").take(128)
            if (id.isBlank()) continue
            if (!seen.contains(id)) {
                val title = event.optString("title", "Aster").take(120).ifBlank { "Aster" }
                val body = event.optString("body", "").take(1200)
                if (body.isBlank()) continue
                postAlert(id, title, body)
                seen.add(id)
            }
            acknowledged.add(id)
        }
        while (seen.size > MAX_REMEMBERED_IDS) seen.remove(seen.first())
        prefs.edit().putString("delivered_ids", JSONArray(seen.toList()).toString()).apply()
        if (acknowledged.isEmpty()) return true
        return try {
            request("POST", "/api/companion/ack", token, JSONObject().put("ids", JSONArray(acknowledged)).toString()).first == 200
        } catch (_: Exception) { false }
    }

    private fun postAlert(eventId: String, title: String, body: String) {
        val openIntent = PendingIntent.getActivity(
            this, eventId.hashCode(), Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL_ALERTS) else Notification.Builder(this)
        val notification = builder.setSmallIcon(R.drawable.aster_notification_icon)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(Notification.BigTextStyle().bigText(body))
            .setContentIntent(openIntent)
            .setAutoCancel(true)
            .setCategory(Notification.CATEGORY_MESSAGE)
            .build()
        getSystemService(NotificationManager::class.java).notify(eventId.hashCode(), notification)
    }

    private fun request(method: String, path: String, token: String, body: String? = null): Pair<Int, String> {
        val connection = (URL(BASE_URL + path).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 2500
            readTimeout = 2500
            useCaches = false
            setRequestProperty("Authorization", "Bearer " + token)
            setRequestProperty("Accept", "application/json")
            setRequestProperty("Connection", "close")
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
        }
        return try {
            if (body != null) connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            val code = connection.responseCode
            val stream = if (code in 200..299) connection.inputStream else connection.errorStream
            val response = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText().take(12000) }.orEmpty()
            code to response
        } finally {
            connection.disconnect()
        }
    }

    override fun onDestroy() {
        running.set(false)
        getSharedPreferences("aster_companion_polling", MODE_PRIVATE).edit()
            .putBoolean("active", false)
            .putLong("stopped_at", System.currentTimeMillis())
            .apply()
        worker?.interrupt()
        worker = null
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        const val ACTION_STOP = "com.aster.floating.notifications.STOP"
        private const val TAG = "AsterPolling"
        private const val BASE_URL = "http://127.0.0.1:8787"
        private const val CHANNEL_SERVICE = "aster-alert-service"
        private const val CHANNEL_ALERTS = "aster-native-alerts"
        private const val SERVICE_NOTIFICATION_ID = 912
        private const val POLL_INTERVAL_MS = 5000L
        private const val MAX_BACKOFF_MS = 60000L
        private const val MAX_REMEMBERED_IDS = 200
    }
}
