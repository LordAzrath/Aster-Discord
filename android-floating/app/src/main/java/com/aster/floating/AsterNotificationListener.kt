package com.aster.floating

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.ComponentName
import android.os.Build
import android.util.Log
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean

class AsterNotificationListener : NotificationListenerService() {
    @Volatile private var bridgeSocket: ServerSocket? = null
    private val bridgeRunning = AtomicBoolean(false)
    private var bridgeThread: Thread? = null
    private val rateWindow = ArrayDeque<Long>()

    override fun onListenerConnected() {
        super.onListenerConnected()
        Log.i("AsterNotify", "Notification access connected; starting the loopback bridge.")
        startLocalNotificationBridge()
    }

    override fun onListenerDisconnected() {
        Log.w("AsterNotify", "Android disconnected the notification listener; stopping the bridge and requesting rebind.")
        stopLocalNotificationBridge()
        super.onListenerDisconnected()
        try { requestRebind(ComponentName(this, AsterNotificationListener::class.java)) }
        catch (error: Exception) { Log.e("AsterNotify", "Could not request listener rebind.", error) }
    }

    override fun onDestroy() {
        stopLocalNotificationBridge()
        super.onDestroy()
    }

    private fun startLocalNotificationBridge() {
        if (!bridgeRunning.compareAndSet(false, true)) return
        bridgeThread = Thread({
            try {
                while (bridgeRunning.get()) {
                    var server: ServerSocket? = null
                    try {
                        val activeServer = ServerSocket(8789, 8, InetAddress.getByName("127.0.0.1"))
                        server = activeServer
                        bridgeSocket = activeServer
                        Log.i("AsterNotify", "Local notification bridge listening on 127.0.0.1:8789.")
                        while (bridgeRunning.get()) {
                            try {
                                val socket = activeServer.accept()
                                Thread({ handleRequest(socket) }, "AsterNotifyRequest").start()
                            } catch (error: Exception) {
                                if (bridgeRunning.get()) Log.w("AsterNotify", "Local notification bridge accept failed; retrying.", error)
                            }
                        }
                    } catch (error: Exception) {
                        if (bridgeRunning.get()) Log.e("AsterNotify", "Could not bind the local notification bridge; retrying in 2 seconds.", error)
                    } finally {
                        try { server?.close() } catch (_: Exception) { }
                        if (bridgeSocket === server) bridgeSocket = null
                    }
                    if (bridgeRunning.get()) {
                        try { Thread.sleep(2000) } catch (_: InterruptedException) { Thread.currentThread().interrupt(); break }
                    }
                }
            } finally {
                bridgeSocket = null
                bridgeRunning.set(false)
                Log.i("AsterNotify", "Local notification bridge stopped.")
            }
        }, "AsterNativeNotificationBridge").apply { isDaemon = true; start() }
    }

    private fun stopLocalNotificationBridge() {
        bridgeRunning.set(false)
        try { bridgeSocket?.close() } catch (_: Exception) { }
        bridgeSocket = null
        bridgeThread = null
    }

    private fun handleRequest(socket: Socket) {
        socket.use { client ->
            try {
                client.soTimeout = 2500
                val input = client.getInputStream()
                val requestLine = readLine(input) ?: return
                val isHealthCheck = requestLine.startsWith("GET /health HTTP/")
                val isNotification = requestLine.startsWith("POST /notify HTTP/")
                if (!isHealthCheck && !isNotification) {
                    respond(client, 404, "Not found")
                    return
                }
                val headers = mutableMapOf<String, String>()
                while (true) {
                    val line = readLine(input) ?: return
                    if (line.isEmpty()) break
                    val split = line.indexOf(':')
                    if (split > 0) headers[line.substring(0, split).trim().lowercase()] = line.substring(split + 1).trim()
                }
                val supplied = headers["authorization"].orEmpty().removePrefix("Bearer ").toByteArray(Charsets.UTF_8)
                val secureToken = try { AsterSecretStore.get(this, "notification_token").orEmpty() } catch (_: Exception) { "" }
                val legacyToken = getSharedPreferences("aster_notification_bridge", MODE_PRIVATE)
                    .getString("token", "").orEmpty()
                val expectedToken = if (secureToken.matches(Regex("[a-f0-9]{64}"))) secureToken else legacyToken
                val expected = expectedToken.toByteArray(Charsets.UTF_8)
                if (expected.size != 64 || !MessageDigest.isEqual(supplied, expected)) {
                    respond(client, 401, "Unauthorized")
                    return
                }
                if (isHealthCheck) {
                    ensureNotificationChannel()
                    val manager = getSystemService(NotificationManager::class.java)
                    val enabled = manager.areNotificationsEnabled()
                    val channel = if (Build.VERSION.SDK_INT >= 26) manager.getNotificationChannel("aster-native-alerts") else null
                    val channelEnabled = if (Build.VERSION.SDK_INT >= 26) channel != null && channel.importance != NotificationManager.IMPORTANCE_NONE else true
                    if (!enabled) respond(client, 503, "Android has disabled notifications for Aster Companion.")
                    else if (!channelEnabled) respond(client, 503, "The Aster alerts notification channel is blocked.")
                    else respond(client, 200, "Aster Companion notification bridge is ready.")
                    return
                }
                val length = headers["content-length"]?.toIntOrNull() ?: 0
                if (length !in 1..8192) {
                    respond(client, 413, "Invalid body size")
                    return
                }
                val body = ByteArray(length)
                var offset = 0
                while (offset < length) {
                    val count = input.read(body, offset, length - offset)
                    if (count <= 0) return
                    offset += count
                }
                synchronized(rateWindow) {
                    val now = System.currentTimeMillis()
                    while (rateWindow.isNotEmpty() && now - rateWindow.first() > 60_000L) rateWindow.removeFirst()
                    if (rateWindow.size >= 20) {
                        respond(client, 429, "Rate limit")
                        return
                    }
                    rateWindow.addLast(now)
                }
                val payload = JSONObject(body.toString(Charsets.UTF_8))
                val title = payload.optString("title", "Aster").take(120).ifBlank { "Aster" }
                val text = payload.optString("body", "").take(1200)
                if (text.isBlank()) {
                    respond(client, 400, "Empty notification")
                    return
                }
                postAsterNotification(title, text)
                respond(client, 200, "OK")
            } catch (error: Exception) {
                Log.w("AsterNotify", "Rejected malformed local notification bridge request.", error)
                try { respond(client, 400, "Bad request") } catch (_: Exception) { }
            }
        }
    }

    private fun readLine(input: java.io.InputStream): String? {
        val output = ByteArrayOutputStream()
        while (output.size() <= 4096) {
            val value = input.read()
            if (value < 0) return if (output.size() == 0) null else output.toString(Charsets.US_ASCII.name()).trimEnd('\r')
            if (value == 10) return output.toString(Charsets.US_ASCII.name()).trimEnd('\r')
            output.write(value)
        }
        return null
    }

    private fun respond(socket: Socket, code: Int, message: String) {
        val reason = when (code) { 200 -> "OK"; 400 -> "Bad Request"; 401 -> "Unauthorized"; 404 -> "Not Found"; 413 -> "Payload Too Large"; 429 -> "Too Many Requests"; else -> "Error" }
        val bytes = message.toByteArray(Charsets.UTF_8)
        val header = "HTTP/1.1 $code $reason\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n"
        socket.getOutputStream().apply { write(header.toByteArray(Charsets.US_ASCII)); write(bytes); flush() }
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            getSystemService(NotificationManager::class.java).createNotificationChannel(
                NotificationChannel("aster-native-alerts", "Aster alerts", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "Direct alerts sent by the Aster Discord agent."
                    enableVibration(true)
                }
            )
        }
    }

    private fun postAsterNotification(title: String, text: String) {
        ensureNotificationChannel()
        val manager = getSystemService(NotificationManager::class.java)
        val open = PendingIntent.getActivity(
            this, 801,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, "aster-native-alerts") else Notification.Builder(this)
        manager.notify(
            (System.currentTimeMillis() % Int.MAX_VALUE).toInt(),
            builder.setSmallIcon(R.drawable.aster_notification_icon)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(Notification.BigTextStyle().bigText(text))
                .setContentIntent(open)
                .setAutoCancel(true)
                .build()
        )
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        if (sbn.isOngoing || sbn.packageName !in setOf("com.termux", "com.discord")) return
        val extras = sbn.notification.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty().take(180)
        val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT)
            ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString().orEmpty().take(1200)
        if (title.isBlank() && text.isBlank()) return
        if (sbn.packageName == "com.termux" && !title.startsWith("Aster", ignoreCase = true)) return
        saveToInbox(sbn.packageName, title.ifBlank { "Notification" }, text, sbn.postTime)
        // Deliberately do not mirror Termux notifications. Aster now posts directly
        // through the authenticated localhost bridge as Aster Companion.
    }

    private fun saveToInbox(packageName: String, title: String, text: String, postedAt: Long) {
        val prefs = getSharedPreferences("aster_notification_inbox", MODE_PRIVATE)
        val items = try { JSONArray(prefs.getString("items", "[]") ?: "[]") } catch (_: Exception) { JSONArray() }
        val item = JSONObject().put("package", packageName).put("title", title)
            .put("text", text).put("postedAt", postedAt)
        val retention = prefs.getInt("retention", 100).coerceIn(25, 500)
        val next = JSONArray()
        next.put(item)
        for (i in 0 until items.length()) {
            if (next.length() >= retention) break
            val old = items.optJSONObject(i) ?: continue
            if (old.optLong("postedAt") == postedAt && old.optString("package") == packageName && old.optString("title") == title) continue
            next.put(old)
        }
        prefs.edit().putString("items", next.toString()).apply()
    }
}
