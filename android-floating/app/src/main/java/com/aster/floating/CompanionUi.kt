package com.aster.floating

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONArray
import org.json.JSONObject

class CompanionUi(
    private val activity: Activity,
    private val statusView: TextView,
    private val runOperation: (String, Boolean) -> Unit,
    private val actions: Map<String, () -> Unit>
) {
    private val prefs = activity.getSharedPreferences("aster_companion_ui", Context.MODE_PRIVATE)
    private var bg = Color.rgb(17, 27, 39)
    private var surface = Color.rgb(27, 42, 56)
    private var surfaceAlt = Color.rgb(32, 55, 70)
    private var accent = Color.rgb(128, 200, 209)
    private var accentSecondary = Color.rgb(190, 151, 220)
    private var text = Color.rgb(237, 243, 247)
    private var muted = Color.rgb(169, 186, 200)
    private val accentPresets = linkedMapOf(
        "Aster Teal" to Pair("#80C8D1", "#BE97DC"),
        "Ocean" to Pair("#3B82F6", "#22C1C3"),
        "Royal" to Pair("#6366F1", "#A78BFA"),
        "Amethyst" to Pair("#9B6DCC", "#D58BC8"),
        "Rose" to Pair("#E8799A", "#B58AE8"),
        "Crimson" to Pair("#D94B62", "#F29A72"),
        "Ember" to Pair("#D97745", "#E9B65C"),
        "Gold" to Pair("#C49A45", "#E6C875"),
        "Sage" to Pair("#729B78", "#B7C98A"),
        "Forest" to Pair("#28765D", "#79B69B"),
        "Mint" to Pair("#45A99A", "#9AD9C2"),
        "Arctic" to Pair("#67A9D8", "#A5D7E8"),
        "Silver" to Pair("#8C9AA8", "#C4CCD4"),
        "Monochrome" to Pair("#A1A1AA", "#E4E4E7"),
        "Sunset" to Pair("#E27670", "#E8A65C")
    )
    private val success = Color.rgb(112, 201, 154)
    private val warning = Color.rgb(232, 173, 115)
    private val error = Color.rgb(220, 119, 119)
    private lateinit var root: LinearLayout
    private lateinit var headerTitle: TextView
    private lateinit var headerSubtitle: TextView
    private lateinit var pageHost: FrameLayout
    private val tabNames = listOf("Home", "Chat", "Activity", "Tools", "Devices", "Settings")
    private val tabMarks = listOf("⌂", "✦", "◷", "⌘", "▣", "⚙")
    private var selectedTab = 0
    private var pendingToolSearch = ""
    private var activitySearchQuery = ""
    private var activityOutcomeFilter = "all"
    private var activityCategoryFilter = "all"
    private var densityScale = 1f
    private val scrollPositions = mutableMapOf<Int, Int>()
    private var activeScrollView: ScrollView? = null

    private fun performUiAction(click: () -> Unit) {
        try {
            click()
        } catch (error: Exception) {
            recordActivity(activity, "Companion UI action", false, "Could not complete: " + error.javaClass.simpleName)
            Toast.makeText(activity, "Action failed (" + error.javaClass.simpleName + "). Check Activity or Devices for details.", Toast.LENGTH_LONG).show()
        }
    }

    private fun dp(value: Int): Int = (value * activity.resources.displayMetrics.density * densityScale).toInt()
    private fun prefDensity(): String = prefs.getString("density", "Comfortable") ?: "Comfortable"

    private fun refreshThemeColors() {
        val light = prefs.getString("theme_mode", "Dark") == "Light"
        val style = prefs.getString("theme_style", "Minimal") ?: "Minimal"
        val palettes = when (style) {
            "Celestial" -> if (light) intArrayOf(0xFFF0F3FA.toInt(), 0xFFFFFFFF.toInt(), 0xFFE3EAF7.toInt(), 0xFF263D70.toInt(), 0xFF18233D.toInt(), 0xFF64748B.toInt()) else intArrayOf(0xFF252B38.toInt(), 0xFF30394A.toInt(), 0xFF39465B.toInt(), 0xFF8DB8FF.toInt(), 0xFFF0F3FA.toInt(), 0xFFB6C3D8.toInt())
            "Fantasy" -> if (light) intArrayOf(0xFFF5F0E7.toInt(), 0xFFFFFCF5.toInt(), 0xFFEDE2D2.toInt(), 0xFF805B91.toInt(), 0xFF30283A.toInt(), 0xFF82766D.toInt()) else intArrayOf(0xFF302C32.toInt(), 0xFF3B3540.toInt(), 0xFF4A414D.toInt(), 0xFFD0A6E0.toInt(), 0xFFF5F0E7.toInt(), 0xFFC6B9C8.toInt())
            "Aurora" -> if (light) intArrayOf(0xFFEDF5F1.toInt(), 0xFFFAFFFC.toInt(), 0xFFDDECE5.toInt(), 0xFF287E72.toInt(), 0xFF203B36.toInt(), 0xFF6B827B.toInt()) else intArrayOf(0xFF242F2E.toInt(), 0xFF2E3C39.toInt(), 0xFF394B46.toInt(), 0xFF80D6C0.toInt(), 0xFFEDF5F1.toInt(), 0xFFB1C8BF.toInt())
            "Ember" -> if (light) intArrayOf(0xFFF7F0E9.toInt(), 0xFFFFFBF6.toInt(), 0xFFEFE0D1.toInt(), 0xFFAD6545.toInt(), 0xFF382A24.toInt(), 0xFF88766A.toInt()) else intArrayOf(0xFF302B28.toInt(), 0xFF3D3530.toInt(), 0xFF4B4038.toInt(), 0xFFE2A477.toInt(), 0xFFF7F0E9.toInt(), 0xFFC9B9AA.toInt())
            else -> if (light) intArrayOf(0xFFF1F3F5.toInt(), 0xFFFFFFFF.toInt(), 0xFFE5E9ED.toInt(), 0xFF526D82.toInt(), 0xFF202B35.toInt(), 0xFF71808D.toInt()) else intArrayOf(0xFF272B30.toInt(), 0xFF32373D.toInt(), 0xFF3D444C.toInt(), 0xFF80C8D1.toInt(), 0xFFF0F3F5.toInt(), 0xFFB4BEC7.toInt())
        }
        bg = palettes[0]; surface = palettes[1]; surfaceAlt = palettes[2]
        text = palettes[4]; muted = palettes[5]
        val primary = prefs.getString("accent_primary", "#80C8D1") ?: "#80C8D1"
        val secondary = prefs.getString("accent_secondary", "#BE97DC") ?: "#BE97DC"
        accent = Color.parseColor(primary)
        accentSecondary = Color.parseColor(secondary)
        activity.window.statusBarColor = bg
        activity.window.navigationBarColor = bg
        if (Build.VERSION.SDK_INT >= 29) activity.window.isNavigationBarContrastEnforced = false
        activity.window.decorView.systemUiVisibility = if (light) {
            View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        } else 0
        if (::headerSubtitle.isInitialized) headerSubtitle.setTextColor(accentSecondary)
    }

    private fun chooseThemeStyle() {
        val values = arrayOf("Minimal", "Celestial", "Fantasy", "Aurora", "Ember")
        val current = values.indexOf(prefs.getString("theme_style", "Minimal")).coerceAtLeast(0)
        AlertDialog.Builder(activity).setTitle("Visual theme")
            .setMessage("Themes change colours and surfaces only. Your layout and Aster data stay untouched.")
            .setSingleChoiceItems(values, current) { dialog, which ->
                prefs.edit().putString("theme_style", values[which]).apply()
                dialog.dismiss(); showTab(5)
            }.setNegativeButton("Cancel", null).show()
    }

    private fun chooseThemeMode() {
        val values = arrayOf("Light", "Ash Dark")
        val current = if (prefs.getString("theme_mode", "Dark") == "Light") 0 else 1
        AlertDialog.Builder(activity).setTitle("Light or dark mode")
            .setSingleChoiceItems(values, current) { dialog, which ->
                prefs.edit().putString("theme_mode", if (which == 0) "Light" else "Dark").apply()
                dialog.dismiss(); showTab(5)
            }.setNegativeButton("Cancel", null).show()
    }

    private fun chooseAccent(primary: Boolean) {
        val names = accentPresets.keys.toTypedArray()
        val key = if (primary) "accent_primary" else "accent_secondary"
        val currentColor = prefs.getString(key, if (primary) "#80C8D1" else "#BE97DC")
        val current = names.indexOfFirst { accentPresets[it]?.let { pair -> (if (primary) pair.first else pair.second).equals(currentColor, true) } == true }.coerceAtLeast(0)
        AlertDialog.Builder(activity).setTitle(if (primary) "Primary accent colour" else "Secondary accent colour")
            .setItems(names) { _, which ->
                val pair = accentPresets[names[which]]!!
                prefs.edit().putString(key, if (primary) pair.first else pair.second).apply()
                showTab(5)
            }.setNegativeButton("Cancel", null).show()
    }

    private fun chooseAppIcon() {
        val names = arrayOf("Minimal", "Celestial", "Fantasy", "Aurora", "Ember")
        val current = prefs.getString("app_icon", "Minimal") ?: "Minimal"
        AlertDialog.Builder(activity).setTitle("App icon preset")
            .setMessage("Changes the Aster launcher icon. Android may take a moment to refresh it.")
            .setSingleChoiceItems(names, names.indexOf(current).coerceAtLeast(0)) { dialog, which ->
                val selected = names[which]
                prefs.edit().putString("app_icon", selected).apply()
                applyLauncherIcon(selected)
                dialog.dismiss()
                Toast.makeText(activity, selected + " icon selected.", Toast.LENGTH_SHORT).show()
                showTab(5)
            }.setNegativeButton("Cancel", null).show()
    }

    private fun applyLauncherIcon(preset: String) {
        val aliases = mapOf(
            "Minimal" to "com.aster.floating.LauncherMinimal",
            "Celestial" to "com.aster.floating.LauncherCelestial",
            "Fantasy" to "com.aster.floating.LauncherFantasy",
            "Aurora" to "com.aster.floating.LauncherAurora",
            "Ember" to "com.aster.floating.LauncherEmber"
        )
        val manager = activity.packageManager
        aliases.forEach { (name, className) ->
            val state = if (name == preset) android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_ENABLED else android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DISABLED
            manager.setComponentEnabledSetting(android.content.ComponentName(activity.packageName, className), state, android.content.pm.PackageManager.DONT_KILL_APP)
        }
    }

    fun refreshVisiblePage() {
        if (::pageHost.isInitialized) showTab(selectedTab)
    }

    fun handleBack(): Boolean {
        if (selectedTab != 0) {
            showTab(0)
            return true
        }
        return false
    }

    fun build(): View {
        refreshThemeColors()
        applyLauncherIcon(prefs.getString("app_icon", "Minimal") ?: "Minimal")
        densityScale = when (prefDensity()) {
            "Compact" -> 0.88f
            "Spacious" -> 1.12f
            else -> 1f
        }
        root = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(bg)
            fitsSystemWindows = false
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            insets
        }
        val header = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(18), dp(10), dp(16), dp(10))
        }
        val brand = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, -2, 1f)
        }
        headerTitle = label("ASTER", 18f, text, true).apply { letterSpacing = 0.12f }
        headerSubtitle = label("COMPANION", 10f, muted, false).apply { letterSpacing = 0.12f }
        brand.addView(headerTitle)
        brand.addView(headerSubtitle)
        header.addView(brand)
        header.addView(smallAction("⌕", "Search") { openGlobalSearch() })
        header.addView(smallAction("⋯", "More") { showAppMenu() })
        root.addView(header, LinearLayout.LayoutParams(-1, dp(58)))
        pageHost = FrameLayout(activity)
        root.addView(pageHost, LinearLayout.LayoutParams(-1, 0, 1f))
        root.addView(buildNavigation(), LinearLayout.LayoutParams(-1, dp(68)))
        val savedTab = prefs.getInt("default_tab", 0).coerceIn(0, 5)
        showTab(savedTab)
        return root
    }

    private fun buildNavigation(): View {
        val bar = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            setPadding(dp(3), dp(5), dp(3), dp(7))
            background = rounded(Color.rgb(20, 32, 45), Color.rgb(42, 61, 77), 16)
        }
        tabNames.forEachIndexed { index, name ->
            val item = LinearLayout(activity).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                isClickable = true
                isFocusable = true
                setPadding(0, dp(5), 0, dp(3))
                contentDescription = name
                setOnClickListener { showTab(index) }
            }
            val mark = label(tabMarks[index], 19f, muted, false).apply { gravity = Gravity.CENTER }
            val caption = label(name, 10f, muted, false).apply { gravity = Gravity.CENTER }
            item.addView(mark)
            item.addView(caption)
            item.layoutParams = LinearLayout.LayoutParams(0, -1, 1f)
            item.tag = "nav_" + index
            bar.addView(item)
        }
        return bar
    }

    private fun refreshNavigation() {
        val bar = root.getChildAt(root.childCount - 1) as? LinearLayout ?: return
        for (i in 0 until bar.childCount) {
            val item = bar.getChildAt(i) as LinearLayout
            val active = i == selectedTab
            val mark = item.getChildAt(0) as TextView
            val caption = item.getChildAt(1) as TextView
            mark.setTextColor(if (active) accent else muted)
            caption.setTextColor(if (active) accent else muted)
            item.background = if (active) rounded(surfaceAlt, Color.TRANSPARENT, 12) else null
        }
    }

    private fun showTab(index: Int) {
        refreshThemeColors()
        activeScrollView?.let { scrollPositions[selectedTab] = it.scrollY }
        selectedTab = index.coerceIn(0, 5)
        headerTitle.text = tabNames[selectedTab].uppercase()
        headerSubtitle.text = when (selectedTab) {
            0 -> "YOUR ASTER CONTROL CENTRE"
            1 -> "CONVERSATIONS"
            2 -> "OPERATIONS AND HISTORY"
            3 -> "COMMANDS AND UTILITIES"
            4 -> "ANDROID AND TERMUX"
            else -> "COMPANION PREFERENCES"
        }
        pageHost.removeAllViews()
        val page = when (selectedTab) {
            0 -> homePage()
            1 -> chatPage()
            2 -> activityPage()
            3 -> toolsPage()
            4 -> devicesPage()
            else -> settingsPage()
        }
        pageHost.addView(page, FrameLayout.LayoutParams(-1, -1))
        val targetTab = selectedTab
        val nextScrollView = findScrollView(page)
        activeScrollView = nextScrollView
        nextScrollView?.post { nextScrollView.scrollTo(0, scrollPositions[targetTab] ?: 0) }
        refreshNavigation()
        prefs.edit().putInt("last_tab", selectedTab).apply()
    }

    private fun findScrollView(view: View): ScrollView? {
        if (view is ScrollView) return view
        if (view is ViewGroup) {
            for (index in 0 until view.childCount) {
                val found = findScrollView(view.getChildAt(index))
                if (found != null) return found
            }
        }
        return null
    }

    private fun scrollPage(): Pair<ScrollView, LinearLayout> {
        val content = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(8), dp(16), dp(22))
        }
        val scroll = ScrollView(activity).apply {
            isFillViewport = false
            clipToPadding = false
            setPadding(0, 0, 0, 0)
            addView(content, FrameLayout.LayoutParams(-1, -2))
            overScrollMode = View.OVER_SCROLL_IF_CONTENT_SCROLLS
        }
        return scroll to content
    }

    private fun homePage(): View {
        val (scroll, content) = scrollPage()
        val cards = homeCards()
        homeCardOrder().filter { cards.contains(it) }.forEach { key ->
            when (key) {
                "status" -> addStatusCard(content)
                "quick" -> addQuickActions(content)
                "activity" -> addRecentActivityCard(content)
                "notifications" -> addNotificationsCard(content)
                "termux" -> addTermuxCard(content)
                "tasks" -> addTasksCard(content)
                "updates" -> addUpdateCard(content)
            }
        }
        val customisation = card(content, "Personalise Home", "Choose the cards, quick actions and sizing you want.")
        val firstRow = LinearLayout(activity).apply { orientation = LinearLayout.HORIZONTAL }
        firstRow.addView(actionButton("Edit cards", false) { showHomeCustomiser() }, LinearLayout.LayoutParams(0, dp(48), 1f).apply { marginEnd = dp(6) })
        firstRow.addView(actionButton("Quick actions", false) { showQuickActionCustomiser() }, LinearLayout.LayoutParams(0, dp(48), 1f).apply { marginStart = dp(6) })
        customisation.addView(firstRow)
        customisation.addView(actionButton("Adjust card sizes", false) { showCardSizeEditor() }, matchWrap(dp(48)).apply { topMargin = dp(7) })
        content.addView(customisation, matchWrap())
        return scroll
    }

    private fun addStatusCard(parent: LinearLayout) {
        val card = card(parent, "Aster Status", "Live state is verified only when a check completes.")
        val termuxInstalled = activity.packageManager.getLaunchIntentForPackage("com.termux") != null
        val termuxPermission = TermuxBridge.hasPermission(activity)
        val controls = activity.getSharedPreferences("aster_controls", Context.MODE_PRIVATE)
        val verifiedState = controls.getString("verified_state", "unknown")
        val verifiedAt = controls.getLong("verified_at", 0L)
        val fresh = verifiedAt > 0L && System.currentTimeMillis() - verifiedAt < 90000L
        val processLabel = when { !fresh -> "Unknown / stale"; verifiedState == "running" -> "Running"; verifiedState == "stopped" -> "Stopped"; else -> "Unknown" }
        val processColor = if (fresh && verifiedState == "running") success else if (fresh && verifiedState == "stopped") warning else muted
        addStatusRow(card, "Aster process", processLabel, processColor)
        addStatusRow(card, "Discord gateway", "Not verified by process check", muted)
        val apiCredential = try { AsterSecretStore.get(activity, "companion_api_token").orEmpty().matches(Regex("[a-f0-9]{64}")) } catch (_: Exception) { false }
        addStatusRow(card, "Companion API credential", if (apiCredential) "Saved securely" else "Not configured", if (apiCredential) success else muted)
        addStatusRow(card, "Termux", if (termuxInstalled) "Installed" else "Not detected", if (termuxInstalled) success else warning)
        addStatusRow(card, "Termux command permission", if (termuxPermission) "Granted" else "Not granted", if (termuxPermission) success else warning)
        val polling = activity.getSharedPreferences("aster_companion_polling", Context.MODE_PRIVATE)
        val pollingActive = polling.getBoolean("active", false) && System.currentTimeMillis() - polling.getLong("heartbeat_at", 0L) < 30000L
        addStatusRow(card, "Alert polling", if (pollingActive) "Running" else if (polling.getBoolean("active", false)) "Stale / unknown" else "Stopped", if (pollingActive) success else muted)
        if (fresh) addStatusRow(card, "Last process check", java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.getDefault()).format(java.util.Date(verifiedAt)), muted)
        statusView.apply {
            text = when { !fresh -> "Aster process state is unknown or stale. Refresh to verify."; verifiedState == "running" -> "Aster process is running. Discord gateway connectivity is a separate check."; verifiedState == "stopped" -> "Aster process is stopped."; else -> "Aster process state could not be verified." }
            textSize = 11f
            setTextColor(this@CompanionUi.text)
            setPadding(dp(10), dp(9), dp(10), dp(9))
            background = rounded(Color.rgb(20, 34, 47), Color.rgb(52, 72, 88), 10)
        }
        // statusView is owned by MainActivity and reused across page refreshes.
        // The previous Home page may still own it inside its detached card, so
        // detach it before attaching it to the newly-created status card.
        (statusView.parent as? ViewGroup)?.removeView(statusView)
        card.addView(statusView, matchWrap(dp(48)))
        card.addView(actionButton("Refresh status", true) { runOperation("status", false) }, matchWrap(dp(48)).apply { topMargin = dp(10) })
        parent.addView(card, matchWrap())
    }

    private fun notificationPermissionGranted(): Boolean =
        Build.VERSION.SDK_INT < 33 || activity.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED

    private fun notificationPermissionLabel(): String =
        if (notificationPermissionGranted()) "Display permission granted" else "Display permission needed"

    private fun addStatusRow(parent: LinearLayout, name: String, value: String, color: Int) {
        val row = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(6), 0, dp(6))
        }
        row.addView(label(name, 12f, muted, false), LinearLayout.LayoutParams(0, -2, 1f))
        row.addView(label(value, 12f, color, true))
        parent.addView(row)
    }

    private fun addQuickActions(parent: LinearLayout) {
        val card = card(parent, "Quick Actions", "Choose frequently used operations.")
        val actionsList = listOf(
            Triple("Run", "start", true),
            Triple("Stop", "stop", false),
            Triple("Restart", "restart", false),
            Triple("Status", "status", false),
            Triple("Update", "update", false),
            Triple("Update App", "app-update", false),
            Triple("Terminal", "terminal", false),
            Triple("Dashboard", "dashboard", false),
            Triple("Health Check", "health", false),
            Triple("Logs", "logs", false),
            Triple("Diagnose", "doctor", false),
            Triple("Shortcuts", "shortcuts", false)
        )
        val selected = prefs.getStringSet("quick_actions", setOf("start", "status", "update", "app-update")) ?: emptySet()
        val grid = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        val visibleActions = actionsList.filter { selected.contains(it.second) }
        if (visibleActions.isEmpty()) {
            grid.addView(label("No quick actions selected. Use Personalise Home to add some.", 12f, muted, false))
        }
        visibleActions.chunked(2).forEach { pair ->
            val row = LinearLayout(activity).apply { orientation = LinearLayout.HORIZONTAL }
            pair.forEach { item ->
                val button = actionButton(item.first, item.third) {
                    when (item.second) {
                        "update" -> actions["confirmUpdate"]?.invoke()
                        "app-update" -> actions["confirmAppUpdate"]?.invoke()
                        "terminal" -> actions["terminal"]?.invoke()
                        "dashboard" -> actions["browser"]?.invoke()
                        else -> runOperation(item.second, true)
                    }
                }
                row.addView(button, LinearLayout.LayoutParams(0, dp(48), 1f).apply { marginEnd = dp(7); bottomMargin = dp(7) })
            }
            grid.addView(row)
        }
        card.addView(grid)
        parent.addView(card, matchWrap())
    }

    private fun addRecentActivityCard(parent: LinearLayout) {
        val card = card(parent, "Recent Activity", "Latest Companion operations.")
        val entries = readActivity().take(3)
        if (entries.isEmpty()) {
            card.addView(label("No recorded operations yet.", 12f, muted, false))
        } else {
            entries.forEach { item ->
                addStatusRow(card, item.optString("title", "Operation"), item.optString("result", "Unknown"), if (item.optBoolean("success")) success else error)
            }
        }
        card.addView(actionButton("View activity", false) { showTab(2) }, matchWrap(dp(48)).apply { topMargin = dp(6) })
        parent.addView(card, matchWrap())
    }

    private fun addNotificationsCard(parent: LinearLayout) {
        val card = card(parent, "Notifications", "Permission and delivery are separate checks.")
        addStatusRow(card, "Android display permission", notificationPermissionLabel(), if (notificationPermissionGranted()) success else warning)
        addStatusRow(card, "Notification listener", if (notificationListenerEnabled()) "Enabled" else "Optional · disabled", if (notificationListenerEnabled()) success else muted)
        val polling = activity.getSharedPreferences("aster_companion_polling", Context.MODE_PRIVATE)
        val pollingActive = polling.getBoolean("active", false) && System.currentTimeMillis() - polling.getLong("heartbeat_at", 0L) < 30000L
        addStatusRow(card, "Alert polling service", if (pollingActive) "Running" else if (polling.getBoolean("active", false)) "Stale / unknown" else "Stopped", if (pollingActive) success else muted)
        val lastPoll = polling.getLong("last_success_at", 0L)
        addStatusRow(card, "Last verified poll", if (lastPoll > 0L) java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.getDefault()).format(java.util.Date(lastPoll)) else "Not yet verified", muted)
        card.addView(actionButton("Notification settings", false) { actions["notificationAccess"]?.invoke() }, matchWrap(dp(48)))
        parent.addView(card, matchWrap())
    }

    private fun notificationListenerEnabled(): Boolean {
        val enabled = Settings.Secure.getString(activity.contentResolver, "enabled_notification_listeners").orEmpty()
        return enabled.contains(activity.packageName)
    }

    private fun addTermuxCard(parent: LinearLayout) {
        val card = card(parent, "Termux", "Installation does not prove the Aster service is running.")
        val installed = activity.packageManager.getLaunchIntentForPackage("com.termux") != null
        addStatusRow(card, "Termux package", if (installed) "Installed" else "Not detected", if (installed) success else warning)
        addStatusRow(card, "Run commands permission", if (TermuxBridge.hasPermission(activity)) "Granted" else "Required", if (TermuxBridge.hasPermission(activity)) success else warning)
        card.addView(actionButton("Termux setup", false) { actions["termuxHelp"]?.invoke() }, matchWrap(dp(48)))
        parent.addView(card, matchWrap())
    }

    private fun addTasksCard(parent: LinearLayout) {
        val card = card(parent, "Tasks", "Task information is managed by Aster's task workspace.")
        card.addView(label("Open the Aster dashboard to view and manage existing tasks.", 12f, muted, false))
        card.addView(actionButton("Open dashboard", false) { actions["browser"]?.invoke() }, matchWrap(dp(48)))
        parent.addView(card, matchWrap())
    }

    private fun addUpdateCard(parent: LinearLayout) {
        val card = card(parent, "Updates", "Check the project and Companion separately.")
        card.addView(actionButton("Update Aster project", false) { actions["confirmUpdate"]?.invoke() }, matchWrap(dp(48)))
        card.addView(actionButton("Update Companion app", false) { actions["confirmAppUpdate"]?.invoke() }, matchWrap(dp(48)).apply { topMargin = dp(7) })
        parent.addView(card, matchWrap())
    }

    private fun chatPage(): View {
        val page = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(2), dp(16), dp(8))
        }
        val chatHeader = LinearLayout(activity).apply { gravity = Gravity.CENTER_VERTICAL; setPadding(0, dp(4), 0, dp(8)) }
        val titleBlock = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL; layoutParams = LinearLayout.LayoutParams(0, -2, 1f) }
        titleBlock.addView(label("Aster", 17f, text, true))
        titleBlock.addView(label("AI provider not connected", 10f, muted, false))
        chatHeader.addView(titleBlock)
        chatHeader.addView(smallAction("☷", "Conversation history") {
            AlertDialog.Builder(activity).setTitle("Conversation history")
                .setMessage("There are no saved conversations yet. Conversation storage will be enabled with the AI chat integration.")
                .setPositiveButton("Close", null).show()
        })
        chatHeader.addView(smallAction("＋", "New conversation") {
            AlertDialog.Builder(activity).setTitle("New conversation")
                .setMessage("A conversation can be started after an AI provider is configured in the 1.3.x update.")
                .setPositiveButton("Understood", null).show()
        })
        page.addView(chatHeader, LinearLayout.LayoutParams(-1, dp(54)))

        val conversationScroll = ScrollView(activity).apply { isFillViewport = true; clipToPadding = false }
        val empty = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(12), dp(24), dp(12), dp(24))
        }
        val emblem = label("✦", 42f, accent, true).apply { gravity = Gravity.CENTER }
        empty.addView(emblem, matchWrap(dp(58)))
        empty.addView(label("What would you like to work on?", 19f, text, true).apply { gravity = Gravity.CENTER })
        empty.addView(label("Aster's conversation interface is ready. Connect an AI provider in the planned 1.3.x release to start sending messages.", 12f, muted, false).apply {
            gravity = Gravity.CENTER
            setPadding(dp(12), dp(8), dp(12), dp(14))
        })
        empty.addView(actionButton("Check Aster status", false) { showTab(0) }, LinearLayout.LayoutParams(-1, dp(48)).apply { bottomMargin = dp(7) })
        empty.addView(actionButton("Browse tools", false) { showTab(3) }, LinearLayout.LayoutParams(-1, dp(48)).apply { bottomMargin = dp(7) })
        empty.addView(actionButton("Manage devices", false) { showTab(4) }, LinearLayout.LayoutParams(-1, dp(48)))
        conversationScroll.addView(empty, FrameLayout.LayoutParams(-1, -1))
        page.addView(conversationScroll, LinearLayout.LayoutParams(-1, 0, 1f))

        val composer = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(9), dp(12), dp(9))
            background = rounded(surface, Color.rgb(55, 77, 92), 18)
        }
        val input = EditText(activity).apply {
            hint = "Connect an AI provider to message Aster"
            setHintTextColor(muted)
            setTextColor(this@CompanionUi.text)
            textSize = 14f
            isEnabled = false
            isFocusable = false
            background = null
            minLines = 2
            maxLines = 5
        }
        composer.addView(input, matchWrap())
        val composerRow = LinearLayout(activity).apply { gravity = Gravity.CENTER_VERTICAL }
        val attach = smallAction("＋", "Attachments unavailable until chat is connected") { }
        attach.isEnabled = false
        attach.alpha = 0.45f
        composerRow.addView(attach)
        composerRow.addView(label("Provider connection required", 10f, muted, false), LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = dp(7) })
        val send = actionButton("↑", true) { }
        send.isEnabled = false
        send.alpha = 0.45f
        composerRow.addView(send, LinearLayout.LayoutParams(dp(48), dp(48)))
        composer.addView(composerRow)
        page.addView(composer, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(8); bottomMargin = dp(4) })
        return page
    }

    private fun activityPage(): View {
        val (scroll, content) = scrollPage()
        val entries = readActivity()
        val summary = card(content, "Activity Overview", "Local record of Companion-initiated operations.")
        val completed = entries.count { it.optBoolean("success") }
        val failed = entries.size - completed
        addStatusRow(summary, "Recorded operations", entries.size.toString(), text)
        addStatusRow(summary, "Successful", completed.toString(), success)
        addStatusRow(summary, "Failed or timed out", failed.toString(), if (failed > 0) error else muted)
        content.addView(summary, matchWrap())

        val search = EditText(activity).apply {
            hint = "Search activity, time or source"
            setHintTextColor(muted)
            setTextColor(this@CompanionUi.text)
            textSize = 14f
            setSingleLine(true)
            background = rounded(surface, Color.rgb(55, 77, 92), 12)
            setPadding(dp(13), dp(11), dp(13), dp(11))
        }
        content.addView(search, matchWrap(dp(48)).apply { bottomMargin = dp(8) })

        val list = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        val listCard = card(content, "Operation History", "Newest entries first.")
        listCard.addView(list)
        fun categoryOf(item: JSONObject): String {
            val stored = item.optString("category")
            if (stored.isNotBlank()) return stored
            val title = item.optString("title").lowercase()
            return when {
                title.contains("notification") || title.contains("alert") -> "Notifications"
                title.contains("update") -> "Updates"
                title in setOf("start", "stop", "restart", "status") -> "Services"
                title.contains("api") || title.contains("connect") -> "Connections"
                else -> "Commands"
            }
        }

        fun render(filter: String) {
            list.removeAllViews()
            val query = filter.trim()
            val filtered = entries.filter { item ->
                val succeeded = item.optBoolean("success")
                val outcomeMatches = when (activityOutcomeFilter) {
                    "success" -> succeeded
                    "failed" -> !succeeded
                    else -> true
                }
                val category = categoryOf(item)
                val categoryMatches = activityCategoryFilter == "all" || category.equals(activityCategoryFilter, true)
                val searchable = listOf(
                    item.optString("title"),
                    item.optString("details"),
                    item.optString("time"),
                    item.optString("source", "companion"),
                    category
                ).joinToString(" ")
                outcomeMatches && categoryMatches && searchable.contains(query, true)
            }
            if (filtered.isEmpty()) list.addView(label("No matching activity.", 12f, muted, false))
            filtered.forEach { item ->
                val row = LinearLayout(activity).apply {
                    orientation = LinearLayout.VERTICAL
                    setPadding(0, dp(9), 0, dp(9))
                    isClickable = true
                    isFocusable = true
                }
                val top = LinearLayout(activity).apply { gravity = Gravity.CENTER_VERTICAL }
                top.addView(label(item.optString("title", "Operation"), 13f, text, true), LinearLayout.LayoutParams(0, -2, 1f))
                top.addView(label(if (item.optBoolean("success")) "Succeeded" else "Failed", 11f, if (item.optBoolean("success")) success else error, true))
                row.addView(top)
                row.addView(label(
                    item.optString("time") + " · " + categoryOf(item) + " · " + item.optString("source", "companion"),
                    10f, muted, false
                ))
                row.setOnClickListener {
                    val details = "Category: " + categoryOf(item) +
                        "\nSource: " + item.optString("source", "companion") +
                        "\nTime: " + item.optString("time") +
                        "\nOutcome: " + item.optString("result", "Unknown") +
                        "\n\n" + item.optString("details", "No output was captured.")
                    AlertDialog.Builder(activity).setTitle(item.optString("title", "Operation"))
                        .setMessage(details)
                        .setPositiveButton("Close", null)
                        .setNeutralButton("Copy") { _, _ -> copyText(details) }.show()
                }
                list.addView(row)
                list.addView(divider())
            }
        }

        val filterRow = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val outcomeButton = actionButton(when (activityOutcomeFilter) { "success" -> "Outcome: Succeeded"; "failed" -> "Outcome: Failed"; else -> "Outcome: All" }, false) {
            val labels = arrayOf("All outcomes", "Succeeded", "Failed")
            AlertDialog.Builder(activity).setTitle("Filter by outcome")
                .setItems(labels) { _, which ->
                    activityOutcomeFilter = when (which) { 1 -> "success"; 2 -> "failed"; else -> "all" }
                    (filterRow.getChildAt(0) as? Button)?.text = when (activityOutcomeFilter) {
                        "success" -> "Outcome: Succeeded"
                        "failed" -> "Outcome: Failed"
                        else -> "Outcome: All"
                    }
                    render(search.text.toString())
                }.show()
        }
        filterRow.addView(outcomeButton, LinearLayout.LayoutParams(0, dp(46), 1f).apply { marginEnd = dp(5) })
        val categoryButton = actionButton(if (activityCategoryFilter == "all") "Type: All" else "Type: " + activityCategoryFilter, false) {
            val labels = arrayOf("All types", "Commands", "Services", "Updates", "Notifications", "Connections")
            AlertDialog.Builder(activity).setTitle("Filter by type")
                .setItems(labels) { _, which ->
                    activityCategoryFilter = if (which == 0) "all" else labels[which]
                    (filterRow.getChildAt(1) as? Button)?.text = if (activityCategoryFilter == "all") "Type: All" else "Type: " + activityCategoryFilter
                    render(search.text.toString())
                }.show()
        }
        filterRow.addView(categoryButton, LinearLayout.LayoutParams(0, dp(46), 1f).apply { marginStart = dp(5) })
        content.addView(filterRow, matchWrap(dp(46)).apply { bottomMargin = dp(8) })
        content.addView(listCard, matchWrap())
        search.setText(activitySearchQuery)
        render(activitySearchQuery)
        search.addTextChangedListener(SimpleTextWatcher {
            activitySearchQuery = it
            render(it)
        })
        content.addView(actionButton("Open notification inbox", false) { actions["inbox"]?.invoke() }, matchWrap(dp(48)))
        content.addView(actionButton("Clear queued commands", false) { actions["cancelQueue"]?.invoke() }, matchWrap(dp(48)))
        content.addView(actionButton("Refresh history", false) { showTab(2) }, matchWrap(dp(48)))
        return scroll
    }

    private fun toolsPage(): View {
        val (scroll, content) = scrollPage()
        val search = EditText(activity).apply {
            hint = "Find a command or tool"
            setHintTextColor(muted)
            setTextColor(this@CompanionUi.text)
            textSize = 14f
            setSingleLine(true)
            background = rounded(surface, Color.rgb(55, 77, 92), 12)
            setPadding(dp(13), dp(11), dp(13), dp(11))
        }
        content.addView(search, matchWrap(dp(48)).apply { bottomMargin = dp(12) })
        val tools = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        content.addView(tools, matchWrap())
        val entries = listOf(
            "Commands" to listOf(Triple("Run Aster", "start", "Start the bot service"), Triple("Stop Aster", "stop", "Stop the bot service"), Triple("Restart Aster", "restart", "Restart the bot service"), Triple("Status", "status", "Check actual service state"), Triple("Update project", "update", "Pull updates and install dependencies"), Triple("Update Companion", "app-update", "Build and install the Android app"), Triple("Health check", "health", "Run health diagnostics"), Triple("Diagnose", "doctor", "Inspect common setup issues"), Triple("Logs", "logs", "View recent service logs"), Triple("Maintenance", "maintenance", "Run safe maintenance")),
            "Discord and approvals" to listOf(Triple("Pending actions", "pending", "Review owner approval requests"), Triple("Local dashboard", "dashboard", "Open Discord dashboard"), Triple("Convenience controls", "convenience", "Open aliases, favourites and reaction presets"), Triple("Discord utilities", "discord-utils", "Open timestamp, mention and message-link tools")),
            "Memory and tasks" to listOf(Triple("Memory workspace", "memory", "Open the existing Memory workspace"), Triple("Task workspace", "tasks", "Open Aster task management")),
            "Shortcuts and setup" to listOf(Triple("Install shortcuts", "shortcuts", "Refresh Termux and widget shortcuts"), Triple("Companion setup", "setup", "Reconnect Termux integration")),
            "Terminal and files" to listOf(Triple("Terminal", "terminal", "Run an owner-entered command"), Triple("Choose files", "files", "Inspect selected file metadata"), Triple("Index folder", "index", "Index immediate folder metadata"), Triple("Browse indexed folder", "browse-index", "Review saved folder metadata"), Triple("Clipboard", "clipboard", "View clipboard while foregrounded")),
            "Notifications" to listOf(Triple("Notification inbox", "inbox", "Review available notifications"), Triple("Connect alerts", "connect-alerts", "Start notification polling"), Triple("Test alerts", "test-alerts", "Test notification delivery"), Triple("Stop alerts", "stop-alerts", "Stop notification polling"))
        )
        val allTools = entries.flatMap { it.second }
        val favourites = card(content, "Favourites", "Your locally pinned Companion tools.")
        val favouriteIds = prefs.getStringSet("favourite_tools", emptySet()) ?: emptySet()
        val favouriteItems = allTools.filter { favouriteIds.contains(it.second) }
        if (favouriteItems.isEmpty()) {
            favourites.addView(label("No favourites yet. Use the star beside a tool to pin it here.", 11f, muted, false))
        } else {
            favouriteItems.forEach { item ->
                favourites.addView(actionButton(item.first, false) { runTool(item.second) }, matchWrap(dp(48)))
            }
        }
        content.addView(favourites,  matchWrap())
        fun render(query: String) {
            tools.removeAllViews()
            entries.forEach { group ->
                val matching = group.second.filter { (it.first + " " + it.third).contains(query, true) }
                if (matching.isNotEmpty()) {
                    tools.addView(section(group.first))
                    matching.forEach { item ->
                        val row = LinearLayout(activity).apply {
                            orientation = LinearLayout.VERTICAL
                            setPadding(dp(13), dp(11), dp(13), dp(11))
                            background = rounded(surface, Color.rgb(47, 68, 83), 13)
                            isClickable = true
                            isFocusable = true
                            setOnClickListener { runTool(item.second) }
                        }
                        val titleRow = LinearLayout(activity).apply { gravity = Gravity.CENTER_VERTICAL }
                        titleRow.addView(label(item.first, 13f, text, true), LinearLayout.LayoutParams(0, -2, 1f))
                        val pinned = (prefs.getStringSet("favourite_tools", emptySet()) ?: emptySet()).contains(item.second)
                        titleRow.addView(label(if (pinned) "★" else "☆", 18f, accent, true).apply {
                            contentDescription = if (pinned) "Remove favourite" else "Add favourite"
                            isClickable = true
                            setOnClickListener { toggleFavouriteTool(item.second) }
                        })
                        row.addView(titleRow)
                        row.addView(label(item.third, 11f, muted, false))
                        tools.addView(row, matchWrap().apply { bottomMargin = dp(7) })
                    }
                }
            }
            if (tools.childCount == 0) tools.addView(label("No matching tools.", 12f, muted, false))
        }
        val initialQuery = pendingToolSearch
        pendingToolSearch = ""
        if (initialQuery.isNotBlank()) search.setText(initialQuery)
        render(initialQuery)
        search.addTextChangedListener(SimpleTextWatcher {
            pendingToolSearch = it
            render(it)
        })
        val dashboard = card(content, "Dashboard", "The existing full Discord dashboard remains available.")
        dashboard.addView(actionButton("Open dashboard in browser", false) { actions["browser"]?.invoke() }, matchWrap(dp(48)))
        dashboard.addView(actionButton("Open floating dashboard", false) { actions["floating"]?.invoke() }, matchWrap(dp(48)).apply { topMargin = dp(7) })
        content.addView(dashboard, matchWrap().apply { topMargin = dp(12) })
        return scroll
    }

    private fun runTool(id: String) {
        when (id) {
            "update" -> actions["confirmUpdate"]?.invoke()
            "app-update" -> actions["confirmAppUpdate"]?.invoke()
            "pending" -> actions["pendingActions"]?.invoke()
            "dashboard", "memory", "tasks", "convenience", "discord-utils" -> actions["browser"]?.invoke()
            "shortcuts" -> runOperation("shortcuts", true)
            "setup" -> runOperation("setup", true)
            "terminal" -> actions["terminal"]?.invoke()
            "files" -> actions["files"]?.invoke()
            "index" -> actions["indexFolder"]?.invoke()
            "browse-index" -> actions["browseIndex"]?.invoke()
            "clipboard" -> actions["clipboard"]?.invoke()
            "inbox" -> actions["inbox"]?.invoke()
            "connect-alerts" -> actions["connectAlerts"]?.invoke()
            "test-alerts" -> actions["testAlerts"]?.invoke()
            "stop-alerts" -> actions["stopAlerts"]?.invoke()
            else -> runOperation(id, true)
        }
    }

    private fun shareDeviceDiagnostics() {
        val termuxInstalled = TermuxBridge.isInstalled(activity)
        val termuxVersion = try { activity.packageManager.getPackageInfo("com.termux", 0).versionName ?: "Unknown" } catch (_: Exception) { "Not detected" }
        val controls = activity.getSharedPreferences("aster_controls", Context.MODE_PRIVATE)
        val polling = activity.getSharedPreferences("aster_companion_polling", Context.MODE_PRIVATE)
        val state = controls.getString("verified_state", "unknown")
        val checkedAt = controls.getLong("verified_at", 0L)
        val fresh = checkedAt > 0L && System.currentTimeMillis() - checkedAt < 90000L
        val summary = buildString {
            appendLine("Aster Companion diagnostic summary")
            appendLine("Companion version: 1.2.12")
            appendLine("Device: " + Build.MANUFACTURER + " " + Build.MODEL)
            appendLine("Android: " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")")
            appendLine("Termux: " + if (termuxInstalled) termuxVersion else "Not detected")
            appendLine("RUN_COMMAND permission: " + if (TermuxBridge.hasPermission(activity)) "Granted" else "Not granted")
            appendLine("Aster process: " + if (fresh) state else "Unknown / stale")
            appendLine("Notification display permission: " + notificationPermissionLabel())
            val pollingActive = polling.getBoolean("active", false) && System.currentTimeMillis() - polling.getLong("heartbeat_at", 0L) < 30000L
            appendLine("Notification polling service: " + if (pollingActive) "Running" else if (polling.getBoolean("active", false)) "Stale / unknown" else "Stopped")
            appendLine("Last successful poll: " + polling.getLong("last_success_at", 0L))
            appendLine("Last polling error: " + (polling.getString("last_error", null) ?: "None recorded"))
            appendLine("No API tokens, passwords or message contents are included.")
        }
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_SUBJECT, "Aster Companion diagnostics")
            putExtra(Intent.EXTRA_TEXT, summary)
        }
        activity.startActivity(Intent.createChooser(intent, "Share diagnostic summary"))
    }

    private fun toggleFavouriteTool(id: String) {
        val favourites = (prefs.getStringSet("favourite_tools", emptySet()) ?: emptySet()).toMutableSet()
        if (!favourites.add(id)) favourites.remove(id)
        prefs.edit().putStringSet("favourite_tools", favourites).apply()
        showTab(3)
        Toast.makeText(activity, if (favourites.contains(id)) "Tool added to favourites." else "Tool removed from favourites.", Toast.LENGTH_SHORT).show()
    }

    private fun devicesPage(): View {
        val (scroll, content) = scrollPage()
        val device = card(content, "Android Device", Build.MANUFACTURER + " " + Build.MODEL)
        addStatusRow(device, "Android", Build.VERSION.RELEASE + " · API " + Build.VERSION.SDK_INT, text)
        val connectivity = activity.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val network = connectivity.activeNetwork?.let { connectivity.getNetworkCapabilities(it) }
        val networkName = when {
            network == null -> "Offline / unavailable"
            network.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "Wi-Fi"
            network.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "Mobile data"
            network.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "Ethernet"
            else -> "Connected"
        }
        addStatusRow(device, "Network", networkName, muted)
        val battery = activity.registerReceiver(null, android.content.IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = battery?.getIntExtra(android.os.BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = battery?.getIntExtra(android.os.BatteryManager.EXTRA_SCALE, 100) ?: 100
        addStatusRow(device, "Battery", if (level >= 0 && scale > 0) (level * 100 / scale).toString() + "%" else "Unavailable", muted)
        content.addView(device, matchWrap())
        val termux = card(content, "Termux Integration", "The package and command permission are checked independently.")
        val installed = activity.packageManager.getLaunchIntentForPackage("com.termux") != null
        addStatusRow(termux, "Termux", if (installed) "Installed" else "Not detected", if (installed) success else warning)
        val termuxVersion = try { activity.packageManager.getPackageInfo("com.termux", 0).versionName ?: "Version unavailable" } catch (_: Exception) { "Not detected" }
        addStatusRow(termux, "Termux version", termuxVersion, muted)
        addStatusRow(termux, "RUN_COMMAND", if (TermuxBridge.hasPermission(activity)) "Granted" else "Not granted", if (TermuxBridge.hasPermission(activity)) success else warning)
        addStatusRow(termux, "Termux:API", if (activity.packageManager.getLaunchIntentForPackage("com.termux.api") != null) "Installed" else "Optional / not detected", muted)
        addStatusRow(termux, "Termux:Boot", if (activity.packageManager.getLaunchIntentForPackage("com.termux.boot") != null) "Installed" else "Optional / not detected", muted)
        termux.addView(actionButton("Termux setup guide", false) { actions["termuxHelp"]?.invoke() }, matchWrap(dp(48)))
        termux.addView(actionButton("Open terminal", false) { actions["terminal"]?.invoke() }, matchWrap(dp(48)).apply { topMargin = dp(7) })
        content.addView(termux, matchWrap())
        val notifications = card(content, "Notifications", "Permission, credential and delivery state are checked separately.")
        addStatusRow(notifications, "Post notifications", if (notificationPermissionGranted()) "Granted" else "Required", if (notificationPermissionGranted()) success else warning)
        addStatusRow(notifications, "Notification listener", if (notificationListenerEnabled()) "Enabled" else "Optional / disabled", muted)
        val polling = activity.getSharedPreferences("aster_companion_polling", Context.MODE_PRIVATE)
        val pollingActive = polling.getBoolean("active", false) && System.currentTimeMillis() - polling.getLong("heartbeat_at", 0L) < 30000L
        val notificationTokenSaved = try { AsterSecretStore.get(activity, "notification_token").orEmpty().matches(Regex("[a-f0-9]{64}")) } catch (_: Exception) { false }
        addStatusRow(notifications, "Notification credential", if (notificationTokenSaved) "Stored securely" else "Not configured", if (notificationTokenSaved) success else warning)
        addStatusRow(notifications, "Polling service", if (pollingActive) "Running" else if (polling.getBoolean("active", false)) "Stale / unknown" else "Stopped", if (pollingActive) success else muted)
        val lastPoll = polling.getLong("last_success_at", 0L)
        addStatusRow(notifications, "Last successful poll", if (lastPoll > 0L) java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.getDefault()).format(java.util.Date(lastPoll)) else "Not yet verified", muted)
        val pollError = polling.getString("last_error", null)
        if (!pollError.isNullOrBlank()) addStatusRow(notifications, "Last connection issue", pollError.take(70), warning)
        notifications.addView(actionButton("Connect alerts", true) { actions["connectAlerts"]?.invoke() }, matchWrap(dp(48)))
        notifications.addView(actionButton("Test delivery", false) { actions["testAlerts"]?.invoke() }, matchWrap(dp(48)).apply { topMargin = dp(7) })
        notifications.addView(actionButton("Stop alerts", false) { actions["stopAlerts"]?.invoke() }, matchWrap(dp(48)).apply { topMargin = dp(7) })
        notifications.addView(actionButton("Notification access settings", false) { actions["notificationAccess"]?.invoke() }, matchWrap(dp(48)).apply { topMargin = dp(7) })
        content.addView(notifications, matchWrap())
        val androidTools = card(content, "Android Integrations", "Optional capabilities are never treated as mandatory.")
        addStatusRow(androidTools, "Shizuku", if (activity.packageManager.getLaunchIntentForPackage("moe.shizuku.privileged.api") != null) "Installed" else "Not detected", muted)
        val termuxGuiInstalled = try { activity.packageManager.getPackageInfo("com.termux.gui", 0); true } catch (_: Exception) { false }
        addStatusRow(androidTools, "Termux:GUI", if (termuxGuiInstalled) "Installed · optional" else "Not detected · optional", muted)
        addStatusRow(androidTools, "Overlay permission", if (Settings.canDrawOverlays(activity)) "Granted" else "Not granted", if (Settings.canDrawOverlays(activity)) success else warning)
        androidTools.addView(label("Termux:GUI is optional. Native Android and Termux controls remain available when it is absent.", 11f, muted, false))
        androidTools.addView(actionButton("Device and permission details", false) { actions["device"]?.invoke() }, matchWrap(dp(48)))
        androidTools.addView(actionButton("Open overlay settings", false) {
            activity.startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, android.net.Uri.parse("package:" + activity.packageName)))
        }, matchWrap(dp(48)).apply { topMargin = dp(7) })
        content.addView(androidTools, matchWrap())
        val widget = card(content, "Widgets and Shortcuts", "Android home-screen and Quick Settings integrations.")
        val widgetInstances = try {
            android.appwidget.AppWidgetManager.getInstance(activity)
                .getAppWidgetIds(android.content.ComponentName(activity, AsterWidgetProvider::class.java)).size
        } catch (_: Exception) { 0 }
        addStatusRow(widget, "Aster home-screen widget", if (widgetInstances > 0) widgetInstances.toString() + " added" else "Not added", if (widgetInstances > 0) success else muted)
        addStatusRow(widget, "Quick Settings tile", "Available in Android tile picker", muted)
        val termuxWidgetInstalled = try {
            activity.packageManager.getPackageInfo("com.termux.widget", 0)
            true
        } catch (_: Exception) { false }
        addStatusRow(widget, "Termux:Widget", if (termuxWidgetInstalled) "Installed" else "Optional / not detected", if (termuxWidgetInstalled) success else muted)
        widget.addView(label("Quick Settings tiles and Android widgets are added or removed through Android's system UI. Termux:Widget shortcuts are managed by the installer.", 12f, muted, false))
        widget.addView(actionButton("Install / refresh shortcuts", false) { runOperation("shortcuts", true) }, matchWrap(dp(48)))
        widget.addView(actionButton("Open notification inbox", false) { actions["inbox"]?.invoke() }, matchWrap(dp(48)).apply { topMargin = dp(7) })
        content.addView(widget, matchWrap())
        val services = card(content, "Services and Connections", "Cached state is labelled stale until a fresh check completes.")
        val controls = activity.getSharedPreferences("aster_controls", Context.MODE_PRIVATE)
        val verifiedState = controls.getString("verified_state", "unknown")
        val verifiedAt = controls.getLong("verified_at", 0L)
        val stateFresh = verifiedAt > 0L && System.currentTimeMillis() - verifiedAt < 90000L
        val processLabel = when { !stateFresh -> "Unknown / stale"; verifiedState == "running" -> "Running"; verifiedState == "stopped" -> "Stopped"; else -> "Unknown" }
        addStatusRow(services, "Aster bot process", processLabel, if (stateFresh && verifiedState == "running") success else if (stateFresh && verifiedState == "stopped") warning else muted)
        addStatusRow(services, "Last process check", if (stateFresh) java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.getDefault()).format(java.util.Date(verifiedAt)) else "Not recently verified", muted)
        addStatusRow(services, "Local dashboard", "127.0.0.1:8787 · not verified", muted)
        val apiCredentialSaved = try { AsterSecretStore.get(activity, "companion_api_token").orEmpty().matches(Regex("[a-f0-9]{64}")) } catch (_: Exception) { false }
        addStatusRow(services, "Companion API", "127.0.0.1:8788", muted)
        addStatusRow(services, "API credential", if (apiCredentialSaved) "Stored securely" else "Not configured", if (apiCredentialSaved) success else warning)
        services.addView(actionButton("Check Aster process", true) { runOperation("status", false) }, matchWrap(dp(48)))
        services.addView(actionButton("Connect Companion API", false) { actions["connectApi"]?.invoke() }, matchWrap(dp(48)).apply { topMargin = dp(7) })
        services.addView(actionButton("Review pending approvals", false) { actions["pendingActions"]?.invoke() }, matchWrap(dp(48)).apply { topMargin = dp(7) })
        services.addView(actionButton("Export diagnostic summary", false) { shareDeviceDiagnostics() }, matchWrap(dp(48)).apply { topMargin = dp(7) })
        content.addView(services, matchWrap())
        return scroll
    }

    private fun settingsPage(): View {
        val (scroll, content) = scrollPage()
        val appearance = card(content, "Appearance", "Personalise the Companion's look. These choices are cosmetic only.")
        appearance.addView(settingRow("Visual theme", prefs.getString("theme_style", "Minimal") ?: "Minimal", "Minimal, Celestial, Fantasy, Aurora or Ember") { chooseThemeStyle() })
        appearance.addView(divider())
        appearance.addView(settingRow("Colour mode", if (prefs.getString("theme_mode", "Dark") == "Light") "Light" else "Ash Dark", "Soft ash surfaces in dark mode — never pure black") { chooseThemeMode() })
        appearance.addView(divider())
        appearance.addView(settingRow("App icon", prefs.getString("app_icon", "Minimal") ?: "Minimal", "Choose a preset launcher icon") { chooseAppIcon() })
        appearance.addView(divider())
        appearance.addView(settingRow("Primary accent", prefs.getString("accent_primary", "#80C8D1") ?: "#80C8D1", "Main highlights, active navigation and primary actions") { chooseAccent(true) })
        appearance.addView(divider())
        appearance.addView(settingRow("Secondary accent", prefs.getString("accent_secondary", "#BE97DC") ?: "#BE97DC", "Supporting highlights and secondary details") { chooseAccent(false) })
        appearance.addView(divider())
        appearance.addView(settingRow("Display density", prefDensity(), "Compact, comfortable or spacious") { chooseDensity() })
        appearance.addView(divider())
        appearance.addView(settingRow("Home screen", "Custom cards and order", "Choose visible cards and reorder them") { showHomeCustomiser() })
        appearance.addView(divider())
        appearance.addView(settingRow("Quick actions", "Custom selection", "Choose the actions shown on Home") { showQuickActionCustomiser() })
        appearance.addView(divider())
        appearance.addView(settingRow("Home card sizes", "Compact / Comfortable / Expanded", "Adjust individual Home card spacing") { showCardSizeEditor() })
        appearance.addView(divider())
        appearance.addView(settingRow("Default opening tab", tabNames[prefs.getInt("default_tab", 0).coerceIn(0, 5)], "Choose where Aster opens") { chooseDefaultTab() })
        content.addView(appearance, matchWrap())
        val notifications = card(content, "Notifications", "Notification delivery preferences.")
        notifications.addView(settingRow("Notification access", if (notificationListenerEnabled()) "Enabled" else "Optional", "Open Android notification-listener settings") { actions["notificationAccess"]?.invoke() })
        notifications.addView(divider())
        notifications.addView(settingRow("Aster alerts", "Android channel", "Adjust sound, vibration, priority and Do Not Disturb behaviour") { openAlertChannelSettings("aster-native-alerts") })
        notifications.addView(divider())
        notifications.addView(settingRow("Activity alerts", "Android channel", "Configure operational notification behaviour") { openAlertChannelSettings("aster-activity") })
        notifications.addView(divider())
        val inboxPrefs = activity.getSharedPreferences("aster_notification_inbox", Context.MODE_PRIVATE)
        notifications.addView(settingRow("Inbox retention", inboxPrefs.getInt("retention", 100).toString() + " items", "Choose how many local notifications to keep") { chooseInboxRetention() })
        notifications.addView(divider())
        notifications.addView(settingRow("Send test alert", "Manual", "Create a local notification") { actions["sendAlert"]?.invoke() })
        content.addView(notifications, matchWrap())
        val privacy = card(content, "Privacy and Security", "Credentials remain in app-private storage.")
        privacy.addView(settingRow("Companion API credential", "Stored securely", "Credential value is never displayed") { actions["connectApi"]?.invoke() })
        privacy.addView(divider())
        privacy.addView(settingRow("Rotate API credential", "Owner action", "Replaces the Companion-only credential") { actions["resetApi"]?.invoke() })
        privacy.addView(divider())
        privacy.addView(settingRow("Clipboard", "Foreground only", "Read clipboard only when explicitly opened") { actions["clipboard"]?.invoke() })
        content.addView(privacy, matchWrap())
        val app = card(content, "Application", "Aster Companion Android release.")
        addStatusRow(app, "Companion version", "1.2.14", text)
        addStatusRow(app, "Android API", Build.VERSION.SDK_INT.toString(), muted)
        app.addView(actionButton("Check for Companion update", false) { actions["confirmAppUpdate"]?.invoke() }, matchWrap(dp(48)))
        app.addView(actionButton("Open project dashboard", false) { actions["browser"]?.invoke() }, matchWrap(dp(48)).apply { topMargin = dp(7) })
        content.addView(app, matchWrap())
        val advanced = card(content, "Advanced", "Diagnostics and recovery.")
        advanced.addView(settingRow("Run diagnostics", "Owner initiated", "Inspect Termux and Companion setup") { runOperation("doctor", true) })
        advanced.addView(divider())
        advanced.addView(settingRow("Restore default Home layout", "Reset layout only", "Does not delete Aster data or credentials") { confirmResetLayout() })
        advanced.addView(divider())
        advanced.addView(settingRow("Clear local activity history", "Local history only", "Does not erase security audit records") { confirmClearActivity() })
        content.addView(advanced, matchWrap())
        return scroll
    }

    private fun chooseInboxRetention() {
        val options = arrayOf("25", "50", "100", "200", "500")
        val prefs = activity.getSharedPreferences("aster_notification_inbox", Context.MODE_PRIVATE)
        val current = options.indexOf(prefs.getInt("retention", 100).toString()).coerceAtLeast(0)
        AlertDialog.Builder(activity).setTitle("Notification inbox retention")
            .setSingleChoiceItems(options, current) { dialog, which ->
                val limit = options[which].toInt()
                prefs.edit().putInt("retention", limit).apply()
                dialog.dismiss()
                Toast.makeText(activity, "Inbox retention set to " + limit + " items.", Toast.LENGTH_SHORT).show()
            }.setNegativeButton("Cancel", null).show()
    }

    private fun openAlertChannelSettings(channelId: String) {
        if (Build.VERSION.SDK_INT >= 26) {
            val intent = Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
                .putExtra(Settings.EXTRA_CHANNEL_ID, channelId)
            activity.startActivity(intent)
        } else {
            activity.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName))
        }
    }

    private fun chooseDensity() {
        val values = arrayOf("Compact", "Comfortable", "Spacious")
        val current = values.indexOf(prefDensity()).coerceAtLeast(0)
        AlertDialog.Builder(activity).setTitle("Display density")
            .setSingleChoiceItems(values, current) { dialog, which ->
                prefs.edit().putString("density", values[which]).apply()
                dialog.dismiss()
                densityScale = when (values[which]) { "Compact" -> 0.88f; "Spacious" -> 1.12f; else -> 1f }
                showTab(5)
            }.setNegativeButton("Cancel", null).show()
    }

    private fun chooseDefaultTab() {
        val values = tabNames.toTypedArray()
        AlertDialog.Builder(activity).setTitle("Default opening tab")
            .setSingleChoiceItems(values, prefs.getInt("default_tab", 0).coerceIn(0, 5)) { dialog, which ->
                prefs.edit().putInt("default_tab", which).apply()
                dialog.dismiss()
                Toast.makeText(activity, "Default opening tab saved.", Toast.LENGTH_SHORT).show()
                showTab(5)
            }.setNegativeButton("Cancel", null).show()
    }

    private fun showHomeCustomiser() {
        val names = linkedMapOf(
            "status" to "Aster Status",
            "quick" to "Quick Actions",
            "activity" to "Recent Activity",
            "notifications" to "Notifications",
            "termux" to "Termux Status",
            "tasks" to "Tasks",
            "updates" to "Update Actions"
        )
        val defaults = listOf("status", "quick", "activity", "notifications", "termux", "tasks", "updates")
        val selected = homeCards().toMutableSet()
        val ordered = homeCardOrder().toMutableList()
        val box = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        fun renderOrder() {
            box.removeAllViews()
            ordered.forEachIndexed { index, key ->
                val row = LinearLayout(activity).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                }
                val check = CheckBox(activity).apply {
                    text = names[key] ?: key
                    setTextColor(this@CompanionUi.text)
                    textSize = 13f
                    isChecked = selected.contains(key) || key == "status"
                    isEnabled = key != "status"
                    setPadding(dp(4), dp(5), dp(4), dp(5))
                    setOnCheckedChangeListener { _, checked ->
                        if (checked) selected.add(key) else selected.remove(key)
                    }
                }
                row.addView(check, LinearLayout.LayoutParams(0, dp(48), 1f))
                row.addView(smallAction("↑", "Move card up") {
                    if (index > 0) {
                        val moved = ordered.removeAt(index)
                        ordered.add(index - 1, moved)
                        renderOrder()
                    }
                })
                row.addView(smallAction("↓", "Move card down") {
                    if (index < ordered.lastIndex) {
                        val moved = ordered.removeAt(index)
                        ordered.add(index + 1, moved)
                        renderOrder()
                    }
                })
                box.addView(row)
                box.addView(divider())
            }
        }
        renderOrder()
        AlertDialog.Builder(activity).setTitle("Customise Home")
            .setMessage("Choose visible cards and use the arrows to change their order. Aster Status remains visible.")
            .setView(box)
            .setNegativeButton("Cancel", null)
            .setNeutralButton("Restore defaults") { _, _ ->
                prefs.edit()
                    .putStringSet("home_cards", setOf("status", "quick", "activity", "notifications", "termux"))
                    .putString("home_card_order", JSONArray(defaults).toString())
                    .apply()
                showTab(0)
                Toast.makeText(activity, "Default Home layout restored.", Toast.LENGTH_SHORT).show()
            }
            .setPositiveButton("Save") { _, _ ->
                val enabled = selected.filter { names.containsKey(it) }.toMutableSet().apply { add("status") }
                prefs.edit()
                    .putStringSet("home_cards", enabled)
                    .putString("home_card_order", JSONArray(ordered).toString())
                    .apply()
                showTab(0)
                Toast.makeText(activity, "Home cards and order saved.", Toast.LENGTH_SHORT).show()
            }.show()
    }

    private fun homeCardOrder(): List<String> {
        val defaults = listOf("status", "quick", "activity", "notifications", "termux", "tasks", "updates")
        val saved = try {
            val array = JSONArray(prefs.getString("home_card_order", "[]") ?: "[]")
            (0 until array.length()).map { array.optString(it) }.filter { it in defaults }
        } catch (_: Exception) { emptyList() }
        return (saved + defaults.filterNot { saved.contains(it) }).distinct()
    }

    private fun homeCards(): Set<String> =
        (prefs.getStringSet("home_cards", setOf("status", "quick", "activity", "notifications", "termux"))?.toSet()
            ?: setOf("status", "quick", "activity", "notifications", "termux")) + "status"

    private fun showQuickActionCustomiser() {
        val options = linkedMapOf(
            "start" to "Run Aster",
            "stop" to "Stop Aster",
            "restart" to "Restart Aster",
            "status" to "Status",
            "update" to "Update project",
            "app-update" to "Update Companion",
            "terminal" to "Terminal",
            "dashboard" to "Dashboard",
            "health" to "Health check",
            "logs" to "Logs",
            "doctor" to "Diagnose",
            "shortcuts" to "Install shortcuts"
        )
        val defaults = setOf("start", "status", "update", "app-update")
        val selected = (prefs.getStringSet("quick_actions", defaults) ?: defaults).toMutableSet()
        val list = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        val checks = options.map { (id, title) ->
            CheckBox(activity).apply {
                text = title
                textSize = 14f
                setTextColor(this@CompanionUi.text)
                isChecked = selected.contains(id)
                setPadding(dp(8), dp(6), dp(8), dp(6))
                setOnCheckedChangeListener { button, checked ->
                    if (checked && selected.size >= 8 && !selected.contains(id)) {
                        button.isChecked = false
                        Toast.makeText(activity, "Home supports up to eight quick actions.", Toast.LENGTH_SHORT).show()
                    } else if (checked) {
                        selected.add(id)
                    } else {
                        selected.remove(id)
                    }
                }
            }
        }
        checks.forEach { list.addView(it) }
        val scroll = ScrollView(activity).apply { addView(list, FrameLayout.LayoutParams(-1, -2)) }
        AlertDialog.Builder(activity).setTitle("Quick Actions")
            .setMessage("Choose up to eight actions for Home.")
            .setView(scroll)
            .setNegativeButton("Cancel", null)
            .setNeutralButton("Restore defaults") { _, _ ->
                prefs.edit().putStringSet("quick_actions", defaults).apply()
                showTab(0)
                Toast.makeText(activity, "Default quick actions restored.", Toast.LENGTH_SHORT).show()
            }
            .setPositiveButton("Save") { _, _ ->
                prefs.edit().putStringSet("quick_actions", selected).apply()
                showTab(0)
                Toast.makeText(activity, "Quick actions saved.", Toast.LENGTH_SHORT).show()
            }.show()
    }

    private fun showCardSizeEditor() {
        val cards = arrayOf("Aster Status", "Quick Actions", "Recent Activity", "Notifications", "Termux", "Tasks", "Updates")
        AlertDialog.Builder(activity).setTitle("Choose a card")
            .setItems(cards) { _, index ->
                val key = "home_card_size_" + cards[index].lowercase().replace(Regex("[^a-z0-9]+"), "_")
                val sizes = arrayOf("Compact", "Comfortable", "Expanded")
                val current = sizes.indexOf(prefs.getString(key, "Comfortable")).coerceAtLeast(0)
                AlertDialog.Builder(activity).setTitle(cards[index] + " size")
                    .setSingleChoiceItems(sizes, current) { dialog, which ->
                        prefs.edit().putString(key, sizes[which]).apply()
                        dialog.dismiss()
                        showTab(0)
                        Toast.makeText(activity, cards[index] + " size saved.", Toast.LENGTH_SHORT).show()
                    }.setNegativeButton("Cancel", null).show()
            }.setNegativeButton("Close", null).show()
    }

    private fun confirmResetLayout() {
        AlertDialog.Builder(activity).setTitle("Restore default layout?")
            .setMessage("This resets Home cards, quick actions, display density and the default opening tab. It does not delete Aster data, credentials or history.")
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Restore") { _, _ ->
                val editor = prefs.edit().remove("home_cards").remove("home_card_order").remove("quick_actions").remove("density").putInt("default_tab", 0)
                prefs.all.keys.filter { it.startsWith("home_card_size_") }.forEach { editor.remove(it) }
                editor.apply()
                showTab(5)
                Toast.makeText(activity, "Default layout restored.", Toast.LENGTH_SHORT).show()
            }.show()
    }

    private fun confirmClearActivity() {
        AlertDialog.Builder(activity).setTitle("Clear local activity?")
            .setMessage("This clears only the Companion's local operation history. It does not delete Aster logs, tasks, Memory or security audit records.")
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Clear history") { _, _ ->
                prefs.edit().remove("activity").apply()
                showTab(2)
                Toast.makeText(activity, "Local activity history cleared.", Toast.LENGTH_SHORT).show()
            }.show()
    }

    private fun openGlobalSearch() {
        val input = EditText(activity).apply {
            hint = "Search tools and commands"
            setHintTextColor(muted)
            setTextColor(this@CompanionUi.text)
        }
        AlertDialog.Builder(activity).setTitle("Search Aster")
            .setView(input)
            .setNegativeButton("Close", null)
            .setPositiveButton("Search") { _, _ ->
                val query = input.text.toString().trim()
                if (query.isNotEmpty()) {
                    pendingToolSearch = query
                    showTab(3)
                }
            }.show()
    }

    private fun showAppMenu() {
        val options = arrayOf("Refresh current page", "Customise Home", "Open dashboard", "Device details")
        AlertDialog.Builder(activity).setItems(options) { _, which ->
            when (which) {
                0 -> showTab(selectedTab)
                1 -> showHomeCustomiser()
                2 -> actions["browser"]?.invoke()
                3 -> actions["device"]?.invoke()
            }
        }.show()
    }

    private fun runToolWithFeedback(operation: String) {
        statusView.text = "Submitting " + operation + " to Termux…"
        runOperation(operation, true)
    }

    private fun section(title: String): View = label(title.uppercase(), 10f, accentSecondary, true).apply {
        letterSpacing = 0.1f
        setPadding(dp(3), dp(12), dp(3), dp(8))
    }

    private fun card(parent: LinearLayout, title: String, subtitle: String? = null): LinearLayout {
        val sizeKey = "home_card_size_" + title.lowercase().replace(Regex("[^a-z0-9]+"), "_")
        val cardSize = prefs.getString(sizeKey, "Comfortable")
        val verticalPadding = when (cardSize) { "Compact" -> 8; "Expanded" -> 19; else -> 13 }
        val panel = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(verticalPadding), dp(14), dp(verticalPadding))
            background = rounded(surface, Color.rgb(48, 69, 84), 17)
        }
        panel.addView(label(title, 15f, text, true))
        if (!subtitle.isNullOrBlank()) {
            panel.addView(label(subtitle, 10f, muted, false).apply { setPadding(0, dp(3), 0, dp(7)) })
        }
        return panel
    }

    private fun settingRow(title: String, value: String, detail: String, click: () -> Unit): View {
        val row = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(10), 0, dp(10))
            minimumHeight = dp(48)
            isClickable = true
            isFocusable = true
            setOnClickListener { performUiAction(click) }
        }
        val top = LinearLayout(activity).apply { gravity = Gravity.CENTER_VERTICAL }
        top.addView(label(title, 13f, text, true), LinearLayout.LayoutParams(0, -2, 1f))
        top.addView(label(value, 11f, accent, true))
        row.addView(top)
        row.addView(label(detail, 10f, muted, false))
        return row
    }

    private fun actionButton(title: String, primary: Boolean = false, click: () -> Unit): Button =
        Button(activity).apply {
            text = title
            textSize = 12f
            isAllCaps = false
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(if (primary) Color.rgb(12, 30, 39) else this@CompanionUi.text)
            backgroundTintList = null
            background = rounded(if (primary) accent else surfaceAlt, if (primary) accent else Color.rgb(66, 91, 108), 12)
            stateListAnimator = null
            minHeight = dp(48)
            minimumHeight = dp(48)
            setPadding(dp(12), dp(4), dp(12), dp(4))
            setOnClickListener {
                isEnabled = false
                alpha = 0.72f
                try {
                    performUiAction(click)
                } finally {
                    postDelayed({
                        isEnabled = true
                        alpha = 1f
                    }, 500)
                }
            }
        }

    private fun smallAction(mark: String, description: String, click: () -> Unit): View =
        TextView(activity).apply {
            text = mark
            textSize = 23f
            gravity = Gravity.CENTER
            setTextColor(muted)
            contentDescription = description
            minWidth = dp(48)
            minHeight = dp(48)
            isClickable = true
            isFocusable = true
            setOnClickListener {
                if (!isEnabled) return@setOnClickListener
                isEnabled = false
                alpha = 0.72f
                performUiAction(click)
                postDelayed({
                    isEnabled = true
                    alpha = 1f
                }, 400)
            }
        }

    private fun label(value: String, size: Float, color: Int, bold: Boolean): TextView =
        TextView(activity).apply {
            text = value
            textSize = size
            setTextColor(color)
            if (bold) setTypeface(typeface, Typeface.BOLD)
            setPadding(0, dp(2), 0, dp(2))
        }

    private fun rounded(fill: Int, stroke: Int, radius: Int): GradientDrawable =
        GradientDrawable().apply {
            setColor(fill)
            cornerRadius = dp(radius).toFloat()
            if (stroke != Color.TRANSPARENT) setStroke(dp(1), stroke)
        }

    private fun divider(): View = View(activity).apply {
        setBackgroundColor(Color.rgb(52, 70, 86))
        layoutParams = LinearLayout.LayoutParams(-1, dp(1)).apply {
            topMargin = dp(4)
            bottomMargin = dp(4)
        }
    }

    private fun matchWrap(height: Int = -2): LinearLayout.LayoutParams =
        LinearLayout.LayoutParams(-1, height).apply { bottomMargin = dp(10) }

    private fun copyText(value: String) {
        val clipboard = activity.getSystemService(Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
        clipboard.setPrimaryClip(android.content.ClipData.newPlainText("Aster activity", value))
        Toast.makeText(activity, "Copied to clipboard.", Toast.LENGTH_SHORT).show()
    }

    private fun readActivity(): List<JSONObject> {
        val raw = prefs.getString("activity", "[]") ?: "[]"
        return try {
            val array = JSONArray(raw)
            (0 until array.length()).map { array.getJSONObject(it) }
        } catch (_: Exception) { emptyList() }
    }

    companion object {
        fun recordActivity(
            context: Context,
            operation: String,
            succeeded: Boolean,
            details: String,
            source: String = "companion"
        ) {
            val prefs = context.getSharedPreferences("aster_companion_ui", Context.MODE_PRIVATE)
            val array = try { JSONArray(prefs.getString("activity", "[]") ?: "[]") } catch (_: Exception) { JSONArray() }
            val normalized = operation.lowercase()
            val category = when {
                normalized.contains("notification") || normalized.contains("alert") -> "Notifications"
                normalized.contains("update") -> "Updates"
                normalized in setOf("start", "stop", "restart", "status") -> "Services"
                normalized.contains("api") || normalized.contains("connect") -> "Connections"
                else -> "Commands"
            }
            val now = System.currentTimeMillis()
            val entry = JSONObject()
                .put("title", operation.replaceFirstChar { it.uppercase() })
                .put("category", category)
                .put("source", source.take(32))
                .put("success", succeeded)
                .put("result", if (succeeded) "Succeeded" else "Failed")
                .put("details", details.take(1800))
                .put("timeMs", now)
                .put("time", java.text.SimpleDateFormat("yyyy-MM-dd HH:mm:ss", java.util.Locale.getDefault()).format(java.util.Date(now)))
            val next = JSONArray()
            next.put(entry)
            for (i in 0 until minOf(array.length(), 99)) next.put(array.getJSONObject(i))
            prefs.edit().putString("activity", next.toString()).apply()
        }
    }
}

private class SimpleTextWatcher(private val changed: (String) -> Unit) : android.text.TextWatcher {
    override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
    override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) { changed(s?.toString().orEmpty()) }
    override fun afterTextChanged(s: android.text.Editable?) {}
}