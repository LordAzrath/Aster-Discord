package com.aster.floating

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.Editable
import android.text.InputFilter
import android.text.TextWatcher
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
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONArray
import org.json.JSONObject

class CompanionUi(
    private val activity: Activity,
    private val statusView: TextView,
    private val runOperation: (String, Boolean) -> Unit,
    private val actions: Map<String, () -> Unit>,
    private val chatConnected: () -> Boolean,
    private val sendChat: (String, String, String, (String?, String?, String?) -> Unit) -> Unit,
    private val cancelChat: (String, String, (Boolean, String?) -> Unit) -> Unit,
    private val getChatActivity: (String, String, (String?, String?) -> Unit) -> Unit,
    private val deleteChatSession: (String, (String?, String?) -> Unit) -> Unit,
    private val listChatSessions: ((String?, String?) -> Unit) -> Unit,
    private val loadChatSession: (String, (String?, String?) -> Unit) -> Unit,
    private val renameChatSession: (String, String, (String?, String?) -> Unit) -> Unit,
    private val forkChatSession: (String, String, String, (String?, String?) -> Unit) -> Unit,
    private val checkChatStatus: ((String?, String?) -> Unit) -> Unit,
    private val loadPendingActions: ((String?, JSONArray?) -> Unit) -> Unit,
    private val loadAgentTasks: ((String?, JSONArray?) -> Unit) -> Unit,
    private val createAgentTask: (String, String, (String?, String?) -> Unit) -> Unit,
    private val resumeAgentTask: (String, (String?, String?) -> Unit) -> Unit,
    private val reviewApproval: (JSONObject) -> Unit,
    private val rejectApproval: (JSONObject) -> Unit,
    private val loadCodeFiles: ((String?, JSONArray?) -> Unit) -> Unit,
    private val readCodeFile: (String, (String?, String?) -> Unit) -> Unit,
    private val proposeCodeAction: (String, String, String?, (String?, JSONObject?) -> Unit) -> Unit,
    private val loadDeliveries: ((String?, JSONArray?) -> Unit) -> Unit,
    private val createDelivery: (JSONObject, (String?, JSONObject?) -> Unit) -> Unit,
    private val approveDelivery: (String, Boolean, (String?, JSONObject?) -> Unit) -> Unit,
    private val cancelDelivery: (String, (String?, JSONObject?) -> Unit) -> Unit,
    private val rescheduleDelivery: (String, String, (String?, JSONObject?) -> Unit) -> Unit,
    private val resolveDelivery: (String, Boolean, (String?, JSONObject?) -> Unit) -> Unit
) {
    private val prefs = activity.getSharedPreferences("aster_companion_ui", Context.MODE_PRIVATE)
    private var bg = Color.rgb(17, 27, 39)
    private var surface = Color.rgb(27, 42, 56)
    private var surfaceAlt = Color.rgb(32, 55, 70)
    private var accent = Color.rgb(128, 200, 209)
    private var accentSecondary = Color.rgb(190, 151, 220)
    private var text = Color.rgb(237, 243, 247)
    private var muted = Color.rgb(169, 186, 200)
    private var outline = Color.rgb(48, 69, 84)
    private val success = Color.rgb(112, 201, 154)
    private val warning = Color.rgb(232, 173, 115)
    private val error = Color.rgb(220, 119, 119)
    private lateinit var root: LinearLayout
    private lateinit var headerTitle: TextView
    private lateinit var headerSubtitle: TextView
    private lateinit var pageHost: FrameLayout
    private val tabNames = listOf("Home", "Chat", "Activity", "Tools", "Devices", "Work", "Code", "Settings")
    private val tabMarks = listOf("⌂", "✦", "◷", "⌘", "▣", "✓", "</>", "⚙")
    private var selectedTab = (prefs.getInt("last_tab", 0).let { if (it == 6) 5 else it }).coerceIn(0, 7)
    private var activeChatInput: EditText? = null
    private var activeChatSessionId: String? = null
    private var pendingToolSearch = ""
    private var activitySearchQuery = ""
    private var activityOutcomeFilter = "all"
    private var activityCategoryFilter = "all"
    private var densityScale = 1f
    private val scrollPositions = mutableMapOf<Int, Int>().apply { for (index in 0..7) put(index, prefs.getInt("scroll_$index", 0)) }
    private var activeScrollView: ScrollView? = null

    private fun performUiAction(click: () -> Unit) {
        try {
            click()
        } catch (error: Exception) {
            recordActivity(activity, "Companion UI action", false, "Could not complete: " + error.javaClass.simpleName)
            CompanionFeedback.showError(activity, "Action failed (" + error.javaClass.simpleName + "). Check Activity or Devices for details.")
        }
    }

    private fun dp(value: Int): Int = (value * activity.resources.displayMetrics.density * densityScale).toInt()
    private fun prefDensity(): String = prefs.getString("density", "Comfortable") ?: "Comfortable"

    private fun refreshThemeColors() {
        val mode = prefs.getString("theme_mode", "Dark") ?: "Dark"
        val light = mode == "Light"
        val style = prefs.getString("theme_style", "Minimal") ?: "Minimal"
        // Visual identity and brightness are independent: each theme has a
        // deliberately distinctive palette in both Light and Ash Dark modes.
        val palettes = when (style) {
            "Celestial" -> if (light) intArrayOf(0xFFF0F3FF.toInt(), 0xFFFFFFFF.toInt(), 0xFFDCE5FF.toInt(), 0xFF365EDB.toInt(), 0xFF18264F.toInt(), 0xFF536B9B.toInt(), 0xFF9168E8.toInt(), 0xFFB8C8F0.toInt()) else intArrayOf(0xFF10152F.toInt(), 0xFF191F42.toInt(), 0xFF252F5A.toInt(), 0xFF9CC7FF.toInt(), 0xFFF1F4FF.toInt(), 0xFFB6C4E8.toInt(), 0xFFD0A9FF.toInt(), 0xFF46558B.toInt())
            "Fantasy" -> if (light) intArrayOf(0xFFF8F0FF.toInt(), 0xFFFFFAFF.toInt(), 0xFFEBDDF7.toInt(), 0xFF8A43B8.toInt(), 0xFF30203D.toInt(), 0xFF806A8D.toInt(), 0xFFC18B38.toInt(), 0xFFD8BDEB.toInt()) else intArrayOf(0xFF21142F.toInt(), 0xFF2D1C40.toInt(), 0xFF402653.toInt(), 0xFFE0A7FF.toInt(), 0xFFFFF3FF.toInt(), 0xFFCBB5D8.toInt(), 0xFFFFD27D.toInt(), 0xFF69477D.toInt())
            "Aurora" -> if (light) intArrayOf(0xFFE9FBF7.toInt(), 0xFFF9FFFD.toInt(), 0xFFD2F3EA.toInt(), 0xFF087F72.toInt(), 0xFF143A37.toInt(), 0xFF5C827A.toInt(), 0xFF268DB6.toInt(), 0xFFB1DDD2.toInt()) else intArrayOf(0xFF081F25.toInt(), 0xFF102D32.toInt(), 0xFF19413F.toInt(), 0xFF69F0C5.toInt(), 0xFFE9FFF8.toInt(), 0xFFA5CEC2.toInt(), 0xFF75DFFF.toInt(), 0xFF32665E.toInt())
            "Ember" -> if (light) intArrayOf(0xFFFFF2E9.toInt(), 0xFFFFFBF6.toInt(), 0xFFF6DDCB.toInt(), 0xFFC34E2D.toInt(), 0xFF3C211B.toInt(), 0xFF8C6A5C.toInt(), 0xFFE29A32.toInt(), 0xFFE9C1A7.toInt()) else intArrayOf(0xFF24140F.toInt(), 0xFF321C15.toInt(), 0xFF49271D.toInt(), 0xFFFF9566.toInt(), 0xFFFFF1E8.toInt(), 0xFFD8B7A5.toInt(), 0xFFFFD16A.toInt(), 0xFF704333.toInt())
            else -> if (light) intArrayOf(0xFFEAF2FA.toInt(), 0xFFF8FBFF.toInt(), 0xFFD8E7F4.toInt(), 0xFF176F91.toInt(), 0xFF172B40.toInt(), 0xFF5B748B.toInt(), 0xFF438FC1.toInt(), 0xFFB8CCDD.toInt()) else intArrayOf(0xFF071326.toInt(), 0xFF0D1C33.toInt(), 0xFF142A43.toInt(), 0xFF7BCBFF.toInt(), 0xFFEAF5FF.toInt(), 0xFFA6BED5.toInt(), 0xFF55A9DB.toInt(), 0xFF2C4968.toInt())
        }
        bg = palettes[0]; surface = palettes[1]; surfaceAlt = palettes[2]
        accent = palettes[3]; text = palettes[4]; muted = palettes[5]; accentSecondary = palettes[6]; outline = palettes[7]
        activity.window.statusBarColor = bg
        activity.window.navigationBarColor = bg
        if (Build.VERSION.SDK_INT >= 29) activity.window.isNavigationBarContrastEnforced = false
        activity.window.decorView.systemUiVisibility = if (light) {
            View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        } else 0
        if (::root.isInitialized) root.setBackgroundColor(bg)
        if (::headerTitle.isInitialized) headerTitle.setTextColor(text)
        if (::headerSubtitle.isInitialized) headerSubtitle.setTextColor(accentSecondary)
        applyLauncherIcon(style, if (light) "Light" else "Dark")
    }

    private fun showChoiceButtons(
        title: String,
        description: String,
        options: List<String>,
        selected: String,
        onSelect: (String) -> Unit
    ) {
        val choices = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(4), dp(8), dp(4), dp(4))
        }
        val dialog = AlertDialog.Builder(activity)
            .setTitle(title)
            .setMessage(description)
            .setView(choices)
            .setNegativeButton("Cancel", null)
            .create()
        options.forEach { option ->
            val selectedOption = option == selected
            val button = Button(activity).apply {
                text = (if (selectedOption) "✓  " else "     ") + option
                textSize = 14f
                isAllCaps = false
                gravity = Gravity.CENTER_VERTICAL
                setTextColor(this@CompanionUi.text)
                backgroundTintList = null
                background = rounded(if (selectedOption) surfaceAlt else surface, if (selectedOption) accent else outline, 12)
                foreground = RippleDrawable(ColorStateList.valueOf(Color.argb(42, Color.red(accent), Color.green(accent), Color.blue(accent))), null, null)
                stateListAnimator = null
                minHeight = dp(50)
                minimumHeight = dp(50)
                setPadding(dp(16), dp(6), dp(16), dp(6))
                setOnClickListener {
                    dialog.dismiss()
                    onSelect(option)
                }
            }
            choices.addView(button, LinearLayout.LayoutParams(-1, dp(50)).apply {
                bottomMargin = dp(7)
            })
        }
        dialog.show()
        dialog.window?.setLayout((activity.resources.displayMetrics.widthPixels * 0.88f).toInt(), -2)
    }

    private fun chooseThemeStyle() {
        val values = listOf("Minimal", "Celestial", "Fantasy", "Aurora", "Ember")
        val current = prefs.getString("theme_style", "Minimal") ?: "Minimal"
        showChoiceButtons(
            "Visual theme",
            "Choose a complete Aster identity. The palette, surfaces and launcher artwork all change together.",
            values,
            current
        ) { selected ->
            prefs.edit().putString("theme_style", selected).apply()
            refreshThemeColors()
            showTab(7)
            
        }
    }

    private fun chooseThemeMode() {
        val values = listOf("Light", "Ash Dark")
        val current = if (prefs.getString("theme_mode", "Dark") == "Light") "Light" else "Ash Dark"
        showChoiceButtons(
            "Display mode",
            "Choose the brightness treatment for the selected visual theme.",
            values,
            current
        ) { selected ->
            prefs.edit().putString("theme_mode", if (selected == "Light") "Light" else "Dark").apply()
            refreshThemeColors()
            showTab(7)
            
        }
    }

    private fun applyLauncherIcon(preset: String, mode: String) {
        val aliases = mapOf(
            "Minimal:Light" to "com.aster.floating.LauncherMinimalLight",
            "Minimal:Dark" to "com.aster.floating.LauncherMinimalDark",
            "Celestial:Light" to "com.aster.floating.LauncherCelestialLight",
            "Celestial:Dark" to "com.aster.floating.LauncherCelestialDark",
            "Fantasy:Light" to "com.aster.floating.LauncherFantasyLight",
            "Fantasy:Dark" to "com.aster.floating.LauncherFantasyDark",
            "Aurora:Light" to "com.aster.floating.LauncherAuroraLight",
            "Aurora:Dark" to "com.aster.floating.LauncherAuroraDark",
            "Ember:Light" to "com.aster.floating.LauncherEmberLight",
            "Ember:Dark" to "com.aster.floating.LauncherEmberDark"
        )
        val selected = "$preset:$mode"
        val manager = activity.packageManager
        aliases.forEach { (key, className) ->
            val state = if (key == selected) android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_ENABLED else android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DISABLED
            manager.setComponentEnabledSetting(android.content.ComponentName(activity.packageName, className), state, android.content.pm.PackageManager.DONT_KILL_APP)
        }
    }

    fun saveDraftNow() {
        val editor = prefs.edit().putInt("last_tab", selectedTab)
        activeScrollView?.let { editor.putInt("scroll_$selectedTab", it.scrollY) }
        val input = activeChatInput
        val sessionId = activeChatSessionId
        if (input != null && sessionId != null) {
            val key = "chat_draft_" + sessionId
            val draft = input.text?.toString().orEmpty()
            if (draft.isBlank()) editor.remove(key) else editor.putString(key, draft)
        }
        editor.commit()
    }

    fun refreshVisiblePage() {
        if (::pageHost.isInitialized) showTab(selectedTab)
    }

    fun styleCommandOutput(output: TextView, scroll: View, heading: TextView, panel: View) {
        output.setTextColor(text)
        output.textSize = 12f
        output.typeface = Typeface.MONOSPACE
        output.setPadding(dp(14), dp(14), dp(14), dp(16))
        output.setLineSpacing(dp(3).toFloat(), 1.02f)
        output.background = rounded(surfaceAlt, accent, 13)
        scroll.setBackgroundColor(bg)
        heading.setTextColor(accentSecondary)
        heading.textSize = 10f
        heading.letterSpacing = 0.1f
        heading.setTypeface(heading.typeface, Typeface.BOLD)
        heading.setPadding(dp(12), dp(10), dp(12), dp(10))
        heading.background = rounded(surface, accentSecondary, 10)
        panel.setPadding(dp(10), dp(8), dp(10), dp(10))
        panel.background = rounded(bg, accent, 16)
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
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            val keyboardVisible = insets.isVisible(WindowInsetsCompat.Type.ime())
            // This Activity draws edge-to-edge. Apply the IME bottom inset to the
            // root so the weighted chat viewport shrinks and its composer remains
            // above the keyboard, while retaining the navigation-bar inset when closed.
            view.setPadding(safe.left, safe.top, safe.right, maxOf(safe.bottom, if (keyboardVisible) ime.bottom else 0))
            (view as? ViewGroup)?.getChildAt(2)?.visibility = if (keyboardVisible) View.GONE else View.VISIBLE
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
        val savedTab = prefs.getInt("default_tab", 0).let { if (it == 6) 5 else it }.coerceIn(0, 7)
        prefs.edit().putInt("default_tab", savedTab).apply()
        showTab(savedTab)
        return root
    }

    private fun buildNavigation(): View {
        val bar = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            setPadding(dp(3), dp(5), dp(3), dp(7))
            background = rounded(surfaceAlt, outline, 16)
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
        bar.background = rounded(surfaceAlt, outline, 16)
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

    fun openTab(index: Int) { showTab(index.coerceIn(0, 7)) }

    private fun showTab(index: Int) {
        if (selectedTab == 1) saveDraftNow()
        refreshThemeColors()
        activeScrollView?.let { scroll ->
            scrollPositions[selectedTab] = scroll.scrollY
            prefs.edit().putInt("scroll_$selectedTab", scroll.scrollY).apply()
        }
        selectedTab = index.coerceIn(0, 7)
        headerTitle.text = tabNames[selectedTab].uppercase()
        headerSubtitle.text = when (selectedTab) {
            0 -> "YOUR ASTER CONTROL CENTRE"
            1 -> "CONVERSATIONS"
            2 -> "OPERATIONS AND HISTORY"
            3 -> "COMMANDS AND UTILITIES"
            4 -> "ANDROID AND TERMUX"
            5 -> "TASKS AND OWNER APPROVALS"
            6 -> "OWNER-APPROVED FILE WORKSPACE"
            else -> "COMPANION PREFERENCES"
        }
        pageHost.removeAllViews()
        val page = when (selectedTab) {
            0 -> homePage()
            1 -> chatPage()
            2 -> activityPage()
            3 -> toolsPage()
            4 -> devicesPage()
            5 -> tasksPage()
            6 -> codePage()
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
        // Keep approvals directly beneath Tasks on Home rather than making
        // the owner open a separate page just to see what is waiting.
        homeCardOrder().filter { cards.contains(it) && it != "approvals" }.forEach { key ->
            when (key) {
                "status" -> addStatusCard(content)
                "quick" -> addQuickActions(content)
                "activity" -> addRecentActivityCard(content)
                "notifications" -> addNotificationsCard(content)
                "termux" -> addTermuxCard(content)
                "tasks" -> {
                    addTasksCard(content)
                    if (cards.contains("approvals")) addApprovalsCard(content)
                }
                "updates" -> addUpdateCard(content)
            }
        }
        if (cards.contains("approvals") && !cards.contains("tasks")) addApprovalsCard(content)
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
            background = rounded(surfaceAlt, outline, 10)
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
        val panel = card(parent, "Tasks", "Current work and checkpoints, shown directly on Home.")
        val list = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        panel.addView(list, matchWrap())
        panel.addView(smallAction("↻", "Refresh tasks") { renderTasks(list) }.apply {
            layoutParams = LinearLayout.LayoutParams(-1, dp(38))
        })
        parent.addView(panel, matchWrap())
        renderTasks(list)
    }

    private fun addApprovalsCard(parent: LinearLayout) {
        val panel = card(parent, "Approvals", "Owner decisions waiting for you.")
        val list = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        panel.addView(list, matchWrap())
        panel.addView(smallAction("↻", "Refresh approvals") { renderApprovals(list) }.apply {
            layoutParams = LinearLayout.LayoutParams(-1, dp(38))
        })
        parent.addView(panel, matchWrap())
        renderApprovals(list)
    }

    private fun addUpdateCard(parent: LinearLayout) {
        val card = card(parent, "Updates", "Check the project and Companion separately.")
        card.addView(actionButton("Update Aster project", false) { actions["confirmUpdate"]?.invoke() }, matchWrap(dp(48)))
        card.addView(actionButton("Update Companion app", false) { actions["confirmAppUpdate"]?.invoke() }, matchWrap(dp(48)).apply { topMargin = dp(7) })
        parent.addView(card, matchWrap())
    }

    private fun currentChatSessionId(): String {
        val saved = prefs.getString("chat_session_id", null)
        if (!saved.isNullOrBlank() && saved.matches(Regex("[A-Za-z0-9_-]{1,80}"))) return saved
        val created = "companion-" + java.util.UUID.randomUUID().toString().replace("-", "")
        prefs.edit().putString("chat_session_id", created).putBoolean("chat_session_new_" + created, true).commit()
        return created
    }

    private fun chatPage(): View {
        val page = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(2), dp(16), dp(8))
        }
        val sessionId = currentChatSessionId()
        val draftKey = "chat_draft_" + sessionId
        val messageIdKey = "chat_message_id_" + sessionId
        activeChatSessionId = sessionId
        var modelReady = false
        var sending = false
        var composerInput: EditText? = null
        var sendButton: Button? = null
        var stopButton: Button? = null
        var currentMessageId: String? = null

        val chatHeader = LinearLayout(activity).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(4), 0, dp(8))
        }
        val titleBlock = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, -2, 1f)
        }
        titleBlock.addView(label("Aster", 17f, text, true))
        val statusRow = LinearLayout(activity).apply { gravity = Gravity.CENTER_VERTICAL }
        val statusDot = label("●", 10f, warning, true)
        val statusText = label(if (chatConnected()) "Checking AI availability…" else "Companion API not connected", 10f, muted, false)
        statusRow.addView(statusDot)
        statusRow.addView(statusText.apply { setPadding(dp(5), 0, 0, 0) })
        titleBlock.addView(statusRow)
        val activityText = label("Idle", 9f, muted, false)
        titleBlock.addView(activityText.apply { setPadding(dp(5), dp(2), 0, 0) })
        chatHeader.addView(titleBlock)

        fun setChatAvailability(ready: Boolean, reason: String = "") {
            modelReady = ready
            statusDot.text = if (ready) "●" else "!"
            statusDot.setTextColor(if (ready) success else error)
            statusText.text = if (ready) reason.ifBlank { "Ready" } else reason.ifBlank { "AI unavailable" }
            statusText.setTextColor(if (ready) success else error)
            composerInput?.isEnabled = chatConnected() && !sending
            sendButton?.isEnabled = ready && !sending
            stopButton?.isEnabled = sending
            stopButton?.visibility = if (sending) View.VISIBLE else View.GONE
        }
        fun refreshChatStatus() {
            if (!chatConnected()) {
                setChatAvailability(false, "Companion API not connected")
                return
            }
            statusText.text = "Checking AI availability…"
            statusText.setTextColor(muted)
            statusDot.text = "◌"
            statusDot.setTextColor(warning)
            checkChatStatus { response, failure ->
                activity.runOnUiThread {
                    if (response == null) {
                        setChatAvailability(false, failure ?: "AI status unavailable")
                    } else {
                        try {
                            val root = JSONObject(response)
                            val runtime = root.optJSONObject("runtime")
                            val ready = root.optBoolean("chatReady", runtime?.optBoolean("chatReady", false) ?: false)
                            val profile = runtime?.optJSONObject("modelProfile")
                            val profileName = profile?.optString("name").orEmpty()
                            val pricingTier = profile?.optString("pricingTier").orEmpty()
                            val readyLabel = if (profileName.isNotBlank()) profileName + if (pricingTier == "paid") " · paid models" else " · free models" else "Ready"
                            val reason = if (ready) readyLabel else root.optString(
                                "chatUnavailableReason",
                                runtime?.optString("chatUnavailableReason", "No model in the selected profile is ready.") ?: "No model in the selected profile is ready."
                            )
                            setChatAvailability(ready, reason)
                        } catch (_: Exception) {
                            setChatAvailability(false, "AI status could not be read")
                        }
                    }
                }
            }
        }
        chatHeader.addView(smallAction("↻", "Check AI availability") { refreshChatStatus() })
        chatHeader.addView(smallAction("⚡", "Test OpenRouter connection") { actions["testProvider"]?.invoke() })
        chatHeader.addView(smallAction("☷", "Chats") {
            if (!chatConnected()) {
                CompanionFeedback.showError(activity, "Connect the Companion API first.")
                return@smallAction
            }
            listChatSessions { response, failure ->
                activity.runOnUiThread {
                    if (response == null) {
                        CompanionFeedback.showError(activity, failure ?: "Could not load conversation history.")
                        return@runOnUiThread
                    }
                    try {
                        val conversations = JSONObject(response).optJSONArray("conversations") ?: JSONArray()
                        val items = ArrayList<JSONObject>()
                        for (index in 0 until conversations.length()) items.add(conversations.getJSONObject(index))

                        var dialogHolder: AlertDialog? = null
                        val panel = LinearLayout(activity).apply {
                            orientation = LinearLayout.VERTICAL
                            setPadding(dp(16), dp(8), dp(16), dp(8))
                            background = rounded(surface, outline, 18)
                            minimumHeight = activity.resources.displayMetrics.heightPixels - dp(128)
                        }
                        val newChat = actionButton("＋  New chat", true) {
                            val newSession = "companion-" + java.util.UUID.randomUUID().toString().replace("-", "")
                            prefs.edit().putString("chat_session_id", newSession).putBoolean("chat_session_new_" + newSession, true).commit()
                            dialogHolder?.dismiss()
                            refreshVisiblePage()
                        }
                        panel.addView(newChat, matchWrap(dp(48)).apply { bottomMargin = dp(10) })
                        val search = EditText(activity).apply {
                            hint = "Search chats"
                            setSingleLine(true)
                            textSize = 14f
                            setTextColor(this@CompanionUi.text)
                            setHintTextColor(muted)
                            background = rounded(surface, outline, 12)
                            setPadding(dp(12), dp(8), dp(12), dp(8))
                        }
                        panel.addView(search, matchWrap(dp(46)).apply { bottomMargin = dp(8) })
                        val list = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
                        val scroll = ScrollView(activity).apply {
                            isFillViewport = true
                            addView(list, ViewGroup.LayoutParams(-1, -2))
                        }
                        panel.addView(scroll, LinearLayout.LayoutParams(-1, 0, 1f))
                        fun renderConversations(query: String = "") {
                            list.removeAllViews()
                            val needle = query.trim().lowercase()
                            val matches = items.filter { item ->
                                val title = item.optString("title", "New conversation")
                                needle.isEmpty() || title.lowercase().contains(needle) || item.optString("preview").lowercase().contains(needle)
                            }
                            if (matches.isEmpty()) {
                                list.addView(label(if (items.isEmpty()) "No saved conversations yet. Start a new chat above." else "No conversations match that search.", 12f, muted, false).apply {
                                    setPadding(dp(8), dp(16), dp(8), dp(16))
                                })
                            }
                            val todayStart = java.util.Calendar.getInstance().apply {
                                set(java.util.Calendar.HOUR_OF_DAY, 0); set(java.util.Calendar.MINUTE, 0)
                                set(java.util.Calendar.SECOND, 0); set(java.util.Calendar.MILLISECOND, 0)
                            }.timeInMillis
                            val grouped = matches.groupBy { item ->
                                val updated = try {
                                    java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US).apply {
                                        timeZone = java.util.TimeZone.getTimeZone("UTC")
                                    }.parse(item.optString("updatedAt"))?.time ?: 0L
                                } catch (_: Exception) { 0L }
                                when {
                                    updated >= todayStart -> "Today"
                                    updated >= todayStart - 86400000L -> "Yesterday"
                                    updated >= todayStart - 7L * 86400000L -> "Previous 7 days"
                                    else -> "Older"
                                }
                            }
                            listOf("Today", "Yesterday", "Previous 7 days", "Older").forEach { groupName ->
                                val groupItems = grouped[groupName].orEmpty()
                                if (groupItems.isNotEmpty()) {
                                    list.addView(section(groupName))
                                    for (item in groupItems) {
                                        val id = item.optString("sessionId")
                                        val selected = id == sessionId
                                        val row = LinearLayout(activity).apply {
                                            orientation = LinearLayout.VERTICAL
                                            setPadding(dp(13), dp(11), dp(13), dp(11))
                                            background = rounded(if (selected) surfaceAlt else surface, outline, 12)
                                            isClickable = true
                                            isFocusable = true
                                        }
                                        row.addView(label(item.optString("title", "New conversation").replace("\n", " ").take(90), 13f, text, true))
                                        val date = item.optString("updatedAt").replace("T", " ").take(16)
                                        val current = if (selected) " · Current" else ""
                                        row.addView(label(item.optInt("messageCount", 0).toString() + " messages · " + date + current, 10f, muted, false).apply {
                                            setPadding(0, dp(4), 0, 0)
                                        })
                                        row.setOnClickListener {
                                            saveDraftNow()
                                            prefs.edit().putString("chat_session_id", id).remove("chat_session_new_" + id).commit()
                                            dialogHolder?.dismiss()
                                            refreshVisiblePage()
                                        }
                                        row.setOnLongClickListener {
                                            val currentTitle = item.optString("title", "New conversation")
                                            AlertDialog.Builder(activity).setTitle(currentTitle.take(70))
                                                .setItems(arrayOf("Rename conversation", "Continue in a new chat", "Delete conversation")) { _, choice ->
                                                    if (choice == 0) {
                                                        val titleInput = EditText(activity).apply {
                                                            setSingleLine(true); setText(currentTitle); setSelection(text.length)
                                                            filters = arrayOf(InputFilter.LengthFilter(100)); setPadding(dp(16), dp(12), dp(16), dp(12))
                                                        }
                                                        AlertDialog.Builder(activity).setTitle("Rename conversation").setView(titleInput)
                                                            .setNegativeButton("Cancel", null)
                                                            .setPositiveButton("Save") { _, _ ->
                                                                renameChatSession(id, titleInput.text.toString()) { _, failure ->
                                                                    if (failure != null) CompanionFeedback.showError(activity, failure)
                                                                    else { item.put("title", titleInput.text.toString().trim()); renderConversations(search.text.toString());  }
                                                                }
                                                            }.show()
                                                    } else if (choice == 1) {
                                                        val newId = "companion-" + java.util.UUID.randomUUID().toString().replace("-", "")
                                                        forkChatSession(id, newId, ("Continuation: " + currentTitle).take(100)) { _, failure ->
                                                            if (failure != null) CompanionFeedback.showError(activity, failure)
                                                            else { prefs.edit().putString("chat_session_id", newId).commit(); dialogHolder?.dismiss(); refreshVisiblePage() }
                                                        }
                                                    } else if (choice == 2) {
                                                        AlertDialog.Builder(activity).setTitle("Delete conversation?")
                                                            .setMessage("Permanently delete this conversation and its saved transcript? This cannot be undone.")
                                                            .setNegativeButton("Cancel", null)
                                                            .setPositiveButton("Delete") { _, _ ->
                                                                deleteChatSession(id) { _, failure ->
                                                                    if (failure != null) CompanionFeedback.showError(activity, failure)
                                                                    else {
                                                                        val cacheOrder = prefs.getString("chat_transcript_cache_order", "").orEmpty().split(',').filter { it.isNotBlank() && it != id }
                                                                        prefs.edit().remove("chat_draft_" + id).remove("chat_message_id_" + id)
                                                                            .remove("chat_transcript_cache_" + id)
                                                                            .putString("chat_transcript_cache_order", cacheOrder.joinToString(",")).apply()
                                                                        items.remove(item)
                                                                        if (id == sessionId) {
                                                                            prefs.edit().putString("chat_session_id", "companion-" + java.util.UUID.randomUUID().toString().replace("-", "")).apply()
                                                                            dialogHolder?.dismiss()
                                                                            refreshVisiblePage()
                                                                        } else renderConversations(search.text.toString())
                                                                    }
                                                                }
                                                            }.show()
                                                    }
                                                }.show()
                                            true
                                        }
                                        list.addView(row, matchWrap().apply { bottomMargin = dp(6) })
                                    }
                                }
                            }
                        }
                        renderConversations()
                        search.addTextChangedListener(object : TextWatcher {
                            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                                renderConversations(s?.toString().orEmpty())
                            }
                            override fun afterTextChanged(s: Editable?) {}
                        })
                        dialogHolder = AlertDialog.Builder(activity)
                            .setTitle("Chats")
                            .setView(panel)
                            .create()
                        dialogHolder?.show()
                        dialogHolder?.window?.apply {
                            setBackgroundDrawableResource(android.R.color.transparent)
                            setLayout(minOf(activity.resources.displayMetrics.widthPixels - dp(48), dp(360)), ViewGroup.LayoutParams.MATCH_PARENT)
                            setGravity(Gravity.START)
                        }
                    } catch (_: Exception) {
                        CompanionFeedback.showError(activity, "Aster returned an unreadable conversation list.")
                    }
                }
            }
        })
        chatHeader.addView(smallAction("＋", "New conversation") {
            prefs.edit().putString("chat_session_id", "companion-" + java.util.UUID.randomUUID().toString().replace("-", "")).apply()
            refreshVisiblePage()
        })
        page.addView(chatHeader, LinearLayout.LayoutParams(-1, dp(58)))

        val conversationScroll = ScrollView(activity).apply {
            isFillViewport = true
            clipToPadding = false
            isSmoothScrollingEnabled = true
        }
        val transcript = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(4), dp(8), dp(4), dp(12))
        }
        val latestButton = actionButton("↓ Latest", false) {
            conversationScroll.post { conversationScroll.smoothScrollTo(0, transcript.bottom) }
        }.apply {
            visibility = View.GONE
            elevation = dp(8).toFloat()
        }
        fun updateLatestButton() {
            val content = conversationScroll.getChildAt(0)
            val atBottom = content == null || content.bottom - conversationScroll.scrollY <= conversationScroll.height + dp(48)
            latestButton.visibility = if (atBottom) View.GONE else View.VISIBLE
        }
        conversationScroll.setOnScrollChangeListener { _, _, _, _, _ -> updateLatestButton() }
        fun addMessage(who: String, message: String, mine: Boolean, deliveryStatus: String = "sent", modelInfo: String? = null): TextView? {
            val bubble = LinearLayout(activity).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(dp(12), dp(9), dp(12), dp(9))
                background = rounded(if (mine) surfaceAlt else surface, outline, 14)
            }
            bubble.addView(label(who, 10f, accent, true))
            bubble.addView(label(message, 13f, text, false).apply { setPadding(0, dp(4), 0, 0) })
            if (!mine && !modelInfo.isNullOrBlank()) {
                bubble.addView(label("Model · " + modelInfo, 9f, muted, false).apply { setPadding(0, dp(7), 0, 0) })
            }
            val delivery = if (mine && deliveryStatus in setOf("pending", "failed", "interrupted")) label(
                when (deliveryStatus) { "pending" -> "Sending…"; "failed" -> "Not sent · retry below"; else -> "Interrupted · retry below" },
                9f, if (deliveryStatus == "pending") warning else error, false
            ).apply { setPadding(0, dp(5), 0, 0) } else null
            delivery?.let { bubble.addView(it) }
            val row = LinearLayout(activity).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = if (mine) Gravity.END else Gravity.START
                setPadding(dp(2), dp(4), dp(2), dp(4))
            }
            row.addView(bubble, LinearLayout.LayoutParams(-1, -2).apply {
                width = (activity.resources.displayMetrics.widthPixels * 0.78f).toInt()
            })
            val wasAtBottom = transcript.height <= conversationScroll.height || transcript.bottom - conversationScroll.scrollY <= conversationScroll.height + dp(48)
            transcript.addView(row)
            conversationScroll.post {
                if (wasAtBottom) conversationScroll.fullScroll(View.FOCUS_DOWN)
                updateLatestButton()
            }
            return delivery
        }
        fun modelDisplay(info: JSONObject?): String? {
            if (info == null) return null
            val modelLabel = info.optString("modelLabel").ifBlank { info.optString("model") }
            val role = info.optString("agentRole")
            val provider = info.optString("provider")
            val providerVerified = info.optBoolean("providerVerified", false)
            val verified = info.optBoolean("modelVerified", false)
            return listOf(
                modelLabel.takeIf { it.isNotBlank() },
                role.takeIf { it.isNotBlank() },
                provider.takeIf { providerVerified && it.isNotBlank() }?.let { "via " + it },
                if (verified) "model-confirmed" else "selected route"
            ).filterNotNull().joinToString(" · ").takeIf { it.isNotBlank() }
        }

        val transcriptCacheKey = "chat_transcript_cache_" + sessionId
        val transcriptCacheOrderKey = "chat_transcript_cache_order"

        fun rememberTranscriptCache() {
            val previous = prefs.getString(transcriptCacheOrderKey, "").orEmpty()
                .split(',').filter { it.isNotBlank() && it != sessionId }
            val retained = (listOf(sessionId) + previous).take(5)
            val editor = prefs.edit().putString(transcriptCacheOrderKey, retained.joinToString(","))
            previous.filter { it !in retained }.forEach { editor.remove("chat_transcript_cache_" + it) }
            editor.apply()
        }

        fun persistTranscriptCache(messages: JSONArray) {
            var cached = JSONArray()
            val start = maxOf(0, messages.length() - 30)
            for (index in start until messages.length()) {
                val item = messages.optJSONObject(index) ?: continue
                val role = item.optString("role")
                if (role != "user" && role != "assistant") continue
                val entry = JSONObject()
                    .put("role", role)
                    .put("content", item.optString("content").take(12000))
                    .put("messageId", item.optString("messageId").ifBlank { "archive-" + index + "-" + item.optString("createdAt") })
                    .put("deliveryStatus", item.optString("deliveryStatus", "sent"))
                    .put("createdAt", item.optString("createdAt"))
                modelDisplay(item.optJSONObject("modelInfo"))?.let { entry.put("modelInfo", it) }
                cached.put(entry)
            }
            while (cached.length() > 1 && cached.toString().length > 256000) {
                val trimmed = JSONArray()
                for (index in 1 until cached.length()) trimmed.put(cached.get(index))
                cached = trimmed
            }
            prefs.edit().putString(transcriptCacheKey, cached.toString()).apply()
            rememberTranscriptCache()
        }

        fun appendTranscriptCache(role: String, content: String, messageId: String, deliveryStatus: String, modelInfo: String? = null) {
            val existing = try { JSONArray(prefs.getString(transcriptCacheKey, "[]")) } catch (_: Exception) { JSONArray() }
            val next = JSONArray()
            for (index in 0 until existing.length()) {
                val item = existing.optJSONObject(index) ?: continue
                if (item.optString("role") == role && item.optString("messageId") == messageId) continue
                next.put(item)
            }
            val entry = JSONObject()
                .put("role", role)
                .put("content", content.take(12000))
                .put("messageId", messageId)
                .put("deliveryStatus", deliveryStatus)
                .put("createdAt", java.time.Instant.now().toString())
            if (!modelInfo.isNullOrBlank()) entry.put("modelInfo", modelInfo)
            next.put(entry)
            var cached = next
            while (cached.length() > 30 || (cached.length() > 1 && cached.toString().length > 256000)) {
                val trimmed = JSONArray()
                for (index in 1 until cached.length()) trimmed.put(cached.get(index))
                cached = trimmed
            }
            prefs.edit().putString(transcriptCacheKey, cached.toString()).commit()
            rememberTranscriptCache()
        }

        fun restoreTranscriptCache() {
            val raw = prefs.getString(transcriptCacheKey, null) ?: return
            try {
                val cached = JSONArray(raw)
                for (index in 0 until cached.length()) {
                    val item = cached.optJSONObject(index) ?: continue
                    val mine = item.optString("role") == "user"
                    addMessage(
                        if (mine) "YOU" else "ASTER",
                        item.optString("content"),
                        mine,
                        item.optString("deliveryStatus", "sent"),
                        item.optString("modelInfo").takeIf { it.isNotBlank() }
                    )
                }
                if (cached.length() > 0) conversationScroll.post { conversationScroll.fullScroll(View.FOCUS_DOWN) }
            } catch (_: Exception) {
                prefs.edit().remove(transcriptCacheKey).commit()
            }
        }

        fun pollPendingConversation() {
            if (activeChatSessionId != sessionId || selectedTab != 1) return
            loadChatSession(sessionId) { latest, _ ->
                if (activeChatSessionId != sessionId || selectedTab != 1) return@loadChatSession
                if (latest != null) {
                    val latestMessages = JSONObject(latest).optJSONArray("messages") ?: JSONArray()
                    val cachedMessages = try { JSONArray(prefs.getString(transcriptCacheKey, "[]")) } catch (_: Exception) { JSONArray() }
                    fun transcriptSignature(items: JSONArray): String = (maxOf(0, items.length() - 30) until items.length()).mapNotNull { index ->
                        items.optJSONObject(index)?.let { item ->
                            item.optString("messageId") + ":" + item.optString("deliveryStatus") + ":" + item.optString("content").hashCode()
                        }
                    }.joinToString("|")
                    if (transcriptSignature(latestMessages) != transcriptSignature(cachedMessages)) {
                        val previousScrollY = conversationScroll.scrollY
                        val wasAtBottom = conversationScroll.getChildAt(0)?.let {
                            it.bottom - conversationScroll.scrollY <= conversationScroll.height + dp(48)
                        } ?: true
                        persistTranscriptCache(latestMessages)
                        transcript.removeAllViews()
                        for (index in 0 until latestMessages.length()) {
                            val item = latestMessages.getJSONObject(index)
                            val mine = item.optString("role") == "user"
                            addMessage(if (mine) "YOU" else "ASTER", item.optString("content"), mine, item.optString("deliveryStatus", "sent"), modelDisplay(item.optJSONObject("modelInfo")))
                        }
                        if (wasAtBottom) conversationScroll.post { conversationScroll.fullScroll(View.FOCUS_DOWN) }
                        else conversationScroll.post { conversationScroll.scrollTo(0, previousScrollY) }
                        conversationScroll.post { updateLatestButton() }
                    }
                }
                conversationScroll.postDelayed({ pollPendingConversation() }, 3000)
            }
        }
        restoreTranscriptCache()
        if (chatConnected()) {
            loadChatSession(sessionId) { response, failure ->
                activity.runOnUiThread {
                    // A slow response for a previous chat must never replace the
                    // transcript or availability state of the chat now on screen.
                    if (activeChatSessionId != sessionId || selectedTab != 1) return@runOnUiThread
                    if (response != null) {
                        try {
                            val messages = JSONObject(response).optJSONArray("messages") ?: JSONArray()
                            persistTranscriptCache(messages)
                            transcript.removeAllViews()
                            for (index in 0 until messages.length()) {
                                val item = messages.getJSONObject(index)
                                val mine = item.optString("role") == "user"
                                addMessage(if (mine) "YOU" else "ASTER", item.optString("content"), mine, item.optString("deliveryStatus", "sent"), modelDisplay(item.optJSONObject("modelInfo")))
                            }
                            val savedDraft = prefs.getString(draftKey, "").orEmpty()
                            if (messages.length() >= 2 && savedDraft.isNotBlank()) {
                                val last = messages.getJSONObject(messages.length() - 1)
                                val previous = messages.getJSONObject(messages.length() - 2)
                                if (last.optString("role") == "assistant" && previous.optString("role") == "user" && previous.optString("content") == savedDraft) {
                                    prefs.edit().remove(draftKey).remove(messageIdKey).apply()
                                }
                            }
                            if (messages.length() > 0) conversationScroll.post { conversationScroll.fullScroll(View.FOCUS_DOWN) }
                            conversationScroll.postDelayed({ if (activeChatSessionId == sessionId && selectedTab == 1) pollPendingConversation() }, 3000)
                        } catch (_: Exception) {
                            setChatAvailability(false, "Saved conversation could not be read")
                        }
                    } else {
                        val isNewSession = prefs.getBoolean("chat_session_new_" + sessionId, false)
                        if (!(isNewSession && failure?.contains("HTTP 404") == true)) {
                            val hasLocalCopy = prefs.getString(transcriptCacheKey, null)?.isNotBlank() == true
                            setChatAvailability(false, (failure ?: "Conversation history unavailable.") + if (hasLocalCopy) " Showing the locally cached transcript." else " The saved transcript was not cleared.")
                        }
                    }
                }
            }
        } else {
            page.addView(actionButton("Connect Companion API", true) {
                actions["connectApi"]?.invoke()
            }, matchWrap(dp(48)).apply { bottomMargin = dp(8) })
            setChatAvailability(false, "Companion API not connected")
        }
        conversationScroll.addView(transcript, FrameLayout.LayoutParams(-1, -2))
        val conversationContainer = FrameLayout(activity).apply {
            addView(conversationScroll, FrameLayout.LayoutParams(-1, -1))
            addView(latestButton, FrameLayout.LayoutParams(-2, dp(44), Gravity.BOTTOM or Gravity.END).apply {
                setMargins(0, 0, dp(18), dp(14))
            })
        }
        page.addView(conversationContainer, LinearLayout.LayoutParams(-1, 0, 1f))
        conversationContainer.post { updateLatestButton() }

        val composer = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(9), dp(12), dp(9))
            background = rounded(surface, outline, 18)
        }
        val input = EditText(activity).apply {
            hint = "Message Aster…"
            setHintTextColor(muted)
            setTextColor(this@CompanionUi.text)
            textSize = 14f
            isEnabled = false
            background = null
            minLines = 2
            maxLines = 5
            filters = arrayOf(InputFilter.LengthFilter(48000))
            setPadding(dp(4), dp(4), dp(4), dp(4))
            setText(prefs.getString(draftKey, "").orEmpty())
            setSelection(text?.length ?: 0)
        }
        composerInput = input
        activeChatInput = input
        input.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                val draft = s?.toString().orEmpty()
                if (draft.isBlank()) prefs.edit().remove(draftKey).apply()
                else prefs.edit().putString(draftKey, draft).apply()
            }
            override fun afterTextChanged(s: Editable?) {}
        })
        composer.addView(input, matchWrap())

        val composerRow = LinearLayout(activity).apply { gravity = Gravity.CENTER_VERTICAL }
        composerRow.addView(label("Drafts save automatically · 48,000 character limit", 9f, muted, false), LinearLayout.LayoutParams(0, -2, 1f))
        val activityHandler = Handler(Looper.getMainLooper())
        var activityPoll: Runnable? = null
        val stop = actionButton("■", false) {
            val activeId = currentMessageId ?: return@actionButton
            stopButton?.isEnabled = false
            activityText.text = "Stopping…"
            cancelChat(sessionId, activeId) { cancelled, failure ->
                if (failure != null) CompanionFeedback.showError(activity, failure)
                else if (cancelled) activityText.text = "Cancellation requested"
            }
        }
        stopButton = stop
        stop.contentDescription = "Stop Aster's response"
        stop.visibility = View.GONE
        composerRow.addView(stop, LinearLayout.LayoutParams(dp(44), dp(44)).apply { marginEnd = dp(6) })
        val send = actionButton("↑", true) {
            val message = input.text?.toString()?.trim().orEmpty()
            if (message.isEmpty() || sending) return@actionButton
            if (!modelReady) {
                refreshChatStatus()
                return@actionButton
            }
            sending = true
            input.isEnabled = false
            sendButton?.isEnabled = false
            val messageId = prefs.getString(messageIdKey, null)?.takeIf { it.matches(Regex("[A-Za-z0-9_-]{1,80}")) }
                ?: java.util.UUID.randomUUID().toString().replace("-", "").also { prefs.edit().putString(messageIdKey, it).commit() }
            currentMessageId = messageId
            stop.visibility = View.VISIBLE
            stop.isEnabled = true
            activityText.text = "Preparing request…"
            activityPoll = object : Runnable {
                override fun run() {
                    if (!sending || currentMessageId != messageId) return
                    getChatActivity(sessionId, messageId) { response, _ ->
                        if (!sending || currentMessageId != messageId) return@getChatActivity
                        if (response != null) try {
                            val state = JSONObject(response)
                            val summary = state.optString("summary", "Aster is working…")
                            val tools = state.optJSONArray("tools") ?: JSONArray()
                            val names = (0 until tools.length()).map { tools.optString(it) }.filter { it.isNotBlank() }
                            activityText.text = if (names.isEmpty()) summary else summary + " · " + names.distinct().takeLast(3).joinToString(", ")
                        } catch (_: Exception) { activityText.text = "Aster is working…" }
                        activityHandler.postDelayed(this, 1100)
                    }
                }
            }
            activityHandler.postDelayed(activityPoll!!, 500)
            appendTranscriptCache("user", message, messageId, "pending")
            transcript.removeAllViews()
            restoreTranscriptCache()
            val thinking = label("Aster is thinking…", 11f, muted, false).apply {
                setPadding(dp(8), dp(8), dp(8), dp(8))
            }
            transcript.addView(thinking)
            conversationScroll.post { conversationScroll.fullScroll(View.FOCUS_DOWN) }
            sendChat(message, sessionId, messageId) { reply, failure, modelInfo ->
                transcript.removeView(thinking)
                sending = false
                currentMessageId = null
                stop.visibility = View.GONE
                activityPoll?.let { activityHandler.removeCallbacks(it) }
                activityText.text = if (failure?.contains("Stopped by the user", true) == true) "Stopped · draft kept" else if (reply != null) "Complete" else "Request failed"
                if (reply != null) {
                    appendTranscriptCache("user", message, messageId, "sent")
                    appendTranscriptCache("assistant", reply, messageId + "-assistant", "sent", modelInfo = modelInfo)
                    transcript.removeAllViews()
                    restoreTranscriptCache()
                    prefs.edit().remove("chat_session_new_" + sessionId).apply()
                    if (input.text?.toString()?.trim() == message) {
                        input.setText("")
                        prefs.edit().remove(draftKey).remove(messageIdKey).apply()
                    }
                    setChatAvailability(true)
                    conversationScroll.post { conversationScroll.fullScroll(View.FOCUS_DOWN) }
                } else {
                    val stopped = failure?.contains("Stopped by the user", true) == true
                    appendTranscriptCache("user", message, messageId, if (stopped) "interrupted" else "failed")
                    transcript.removeAllViews()
                    restoreTranscriptCache()
                    setChatAvailability(true, if (stopped) "Stopped · draft kept; tap Send to retry" else (failure ?: "Model unavailable") + " · draft kept; tap Send to retry")
                    input.isEnabled = chatConnected()
                    sendButton?.isEnabled = true
                }
            }
        }
        sendButton = send
        send.isEnabled = false
        composerRow.addView(send, LinearLayout.LayoutParams(dp(48), dp(48)))
        composer.addView(composerRow)
        page.addView(composer, LinearLayout.LayoutParams(-1, -2).apply {
            topMargin = dp(8)
            bottomMargin = dp(4)
        })
        if (chatConnected()) refreshChatStatus()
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
            background = rounded(surface, outline, 12)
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
        content.addView(actionButton("View runtime and maintenance logs", false) { runOperation("logs", true) }, matchWrap(dp(48)).apply { topMargin = dp(7) })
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
            background = rounded(surface, outline, 12)
            setPadding(dp(13), dp(11), dp(13), dp(11))
        }
        content.addView(search, matchWrap(dp(48)).apply { bottomMargin = dp(12) })
        val tools = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        content.addView(tools, matchWrap())
        val entries = listOf(
            "Commands" to listOf(Triple("Run Aster", "start", "Start the bot service"), Triple("Stop Aster", "stop", "Stop the bot service"), Triple("Restart Aster", "restart", "Restart the bot service"), Triple("Status", "status", "Check actual service state"), Triple("Update project", "update", "Pull updates and install dependencies"), Triple("Update Companion", "app-update", "Build and install the Android app"), Triple("Health check", "health", "Run health diagnostics"), Triple("Diagnose", "doctor", "Inspect common setup issues"), Triple("Logs", "logs", "View recent service logs"), Triple("Maintenance", "maintenance", "Run safe maintenance")),
            "Discord and approvals" to listOf(Triple("Pending actions", "pending", "Open the owner approval centre"), Triple("Local dashboard", "dashboard", "Open Discord dashboard"), Triple("Convenience controls", "convenience", "Open aliases, favourites and reaction presets"), Triple("Discord utilities", "discord-utils", "Open timestamp, mention and message-link tools")),
            "Memory and tasks" to listOf(Triple("Memory Reader", "memory-reader", "Browse Memory folders and inspect the SQLite database"), Triple("Memory workspace", "memory", "Open the existing Memory workspace"), Triple("Task workspace", "tasks", "Open the native Tasks tab")),
            "AI context visibility" to listOf(Triple("Hide All", "hide-all", "Hide Memory, history and conversation context; protected instructions and tool definitions stay present"), Triple("Show All", "show-all", "Restore all hidden reference context"), Triple("Hide Memory", "hide-memory", "Hide Memory records; protected instructions and tool definitions stay present"), Triple("Show Memory", "show-memory", "Restore Memory records"), Triple("Hide History", "hide-history", "Hide archived message and event history"), Triple("Show History", "show-history", "Restore archived message and event history"), Triple("Hide Conversation", "hide-conversation", "Hide the active chat transcript"), Triple("Show Conversation", "show-conversation", "Restore the active chat transcript")),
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
                            background = rounded(surface, outline, 13)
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
        content.addView(dashboard, matchWrap().apply { topMargin = dp(12) })
        return scroll
    }

    private fun runTool(id: String) {
        when (id) {
            "update" -> actions["confirmUpdate"]?.invoke()
            "app-update" -> actions["confirmAppUpdate"]?.invoke()
            "pending" -> showTab(6)
            "tasks" -> showTab(5)
            "memory-reader" -> actions["memoryReader"]?.invoke()
            "hide-all" -> actions["hideAll"]?.invoke()
            "show-all" -> actions["showAll"]?.invoke()
            "hide-core" -> actions["hideCore"]?.invoke()
            "show-core" -> actions["showCore"]?.invoke()
            "hide-instructions" -> actions["hideInstructions"]?.invoke()
            "show-instructions" -> actions["showInstructions"]?.invoke()
            "hide-memory" -> actions["hideMemory"]?.invoke()
            "show-memory" -> actions["showMemory"]?.invoke()
            "hide-history" -> actions["hideHistory"]?.invoke()
            "show-history" -> actions["showHistory"]?.invoke()
            "hide-conversation" -> actions["hideConversation"]?.invoke()
            "show-conversation" -> actions["showConversation"]?.invoke()
            "dashboard", "memory", "convenience", "discord-utils" -> actions["browser"]?.invoke()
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
            appendLine("Companion version: " + (activity.packageManager.getPackageInfo(activity.packageName, 0).versionName ?: "Unknown"))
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
        val access = card(content, "Access Control", "Manage the servers and users Aster is allowed to work with.")
        access.addView(label("Only the configured owner can change these lists. Owner IDs are protected against accidental lockout.", 12f, muted, false))
        access.addView(actionButton("Manage Allowed Users and Servers", false) { actions["accessControl"]?.invoke() }, matchWrap(dp(48)))
        content.addView(access, matchWrap())
        val aiVisibility = card(content, "AI Context Visibility", "Hide personal Memory, history and conversation context temporarily; protected Core instructions and tool guidance always remain active.")
        aiVisibility.addView(label("Use the Discord shortcuts “Aster Hide Memory”, “Aster Hide History” or “Aster Hide All”. Protected Core instructions and tool guidance always remain active; Show restores hidden reference context.", 12f, muted, false))
        aiVisibility.addView(actionButton("Manage AI Visibility", false) { actions["visibility"]?.invoke() }, matchWrap(dp(48)))
        content.addView(aiVisibility, matchWrap())
        val androidTools = card(content, "Android Integrations", "Optional capabilities are never treated as mandatory.")
        addStatusRow(androidTools, "Shizuku", if (activity.packageManager.getLaunchIntentForPackage("moe.shizuku.privileged.api") != null) "Installed" else "Not detected", muted)
        val termuxGuiInstalled = try { activity.packageManager.getPackageInfo("com.termux.gui", 0); true } catch (_: Exception) { false }
        addStatusRow(androidTools, "Termux:GUI", if (termuxGuiInstalled) "Installed · optional" else "Not detected · optional", muted)
        androidTools.addView(label("Termux:GUI is optional. Native Android and Termux controls remain available when it is absent.", 11f, muted, false))
        androidTools.addView(actionButton("Device and permission details", false) { actions["device"]?.invoke() }, matchWrap(dp(48)))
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

        services.addView(actionButton("Export diagnostic summary", false) { shareDeviceDiagnostics() }, matchWrap(dp(48)).apply { topMargin = dp(7) })
        content.addView(services, matchWrap())
        return scroll
    }

    private fun tasksPage(): View {
        val (scroll, content) = scrollPage()
        val tasks = card(content, "Agent Tasks", "Persistent work assigned to Aster, with checkpoints, notes and status history.")
        tasks.addView(label("Aster works through queued steps in the background. High-impact Discord actions still wait for owner approval.", 12f, muted, false))
        val list = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        tasks.addView(list, matchWrap())
        tasks.addView(actionButton("＋  Create task", true) { showCreateTaskDialog(list) }, matchWrap(dp(46)))
        tasks.addView(smallAction("↻", "Refresh tasks") { renderTasks(list) }.apply {
            layoutParams = LinearLayout.LayoutParams(-1, dp(42))
        })
        content.addView(tasks, matchWrap())
        renderTasks(list)
        addApprovalsCard(content)
        addDeliveriesCard(content)
        return scroll
    }


    private fun addDeliveriesCard(parent: LinearLayout) {
        val panel = card(parent, "Discord Delivery Outbox", "Owner-approved messages and Code file attachments, with confirmed receipts and safe one-shot openers.")
        panel.addView(label("Scheduled messages are held until approval. A one-shot opener posts once, then waits for a human reply without creating a follow-up queue. Uncertain sends are never retried automatically.", 11f, muted, false))
        val list = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        panel.addView(list, matchWrap())
        panel.addView(actionButton("＋  Create delivery", true) { showCreateDeliveryDialog(list) }, matchWrap(dp(44)))
        panel.addView(smallAction("↻", "Refresh deliveries") { renderDeliveries(list) }.apply {
            layoutParams = LinearLayout.LayoutParams(-1, dp(38))
        })
        parent.addView(panel, matchWrap())
        renderDeliveries(list)
    }

    private fun showCreateDeliveryDialog(list: LinearLayout) {
        val panel = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(4), dp(8), dp(4), 0) }
        fun field(hintText: String, single: Boolean = true) = EditText(activity).apply {
            hint = hintText; setTextColor(this@CompanionUi.text); setHintTextColor(muted)
            textSize = 12f; isSingleLine = single
            if (!single) { minLines = 3; maxLines = 5; gravity = Gravity.TOP }
            background = rounded(surface, outline, 12); setPadding(dp(12), dp(10), dp(12), dp(10))
        }
        val channel = field("Discord channel ID")
        val message = field("Message text (optional if attaching a file)", false)
        val file = field("Code workspace file name (optional)")
        val scheduled = field("Schedule time ISO-8601 with timezone (optional)")
        val opener = CheckBox(activity).apply {
            text = "One-shot conversation opener (send once, then stop)"
            setTextColor(this@CompanionUi.text); textSize = 11f
        }
        val restartOpener = CheckBox(activity).apply {
            text = "Arm this opener for the next Aster restart"
            setTextColor(this@CompanionUi.text); textSize = 11f
        }
        panel.addView(channel, matchWrap(dp(46)))
        panel.addView(message, matchWrap(dp(100)).apply { topMargin = dp(7) })
        panel.addView(file, matchWrap(dp(46)).apply { topMargin = dp(7) })
        panel.addView(scheduled, matchWrap(dp(46)).apply { topMargin = dp(7) })
        panel.addView(opener, matchWrap(dp(40)))
        panel.addView(restartOpener, matchWrap(dp(40)))
        val dialog = AlertDialog.Builder(activity).setTitle("Create Discord delivery").setView(panel)
            .setNegativeButton("Cancel", null).setPositiveButton("Request approval", null).create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val channelId = channel.text.toString().trim()
                val content = message.text.toString()
                val fileName = file.text.toString().trim()
                val time = scheduled.text.toString().trim()
                if (channelId.isBlank() || (content.isBlank() && fileName.isBlank()) || (content.isNotBlank() && fileName.isNotBlank())) {
                    CompanionFeedback.showError(activity, "Enter a channel ID and either message text or one Code file attachment.")
                    return@setOnClickListener
                }
                val body = JSONObject().put("channelId", channelId)
                if (content.isNotBlank()) body.put("content", content)
                if (fileName.isNotBlank()) body.put("fileName", fileName)
                if (restartOpener.isChecked && time.isNotBlank()) {
                    CompanionFeedback.showError(activity, "A next-restart opener cannot also have a scheduled time.")
                    return@setOnClickListener
                }
                if (restartOpener.isChecked) body.put("mode", "restart-opener")
                else if (opener.isChecked) {
                    body.put("mode", "opener")
                    if (time.isNotBlank()) body.put("scheduledAt", time)
                } else if (time.isNotBlank()) {
                    body.put("mode", "scheduled"); body.put("scheduledAt", time)
                } else body.put("mode", "immediate")
                dialog.getButton(AlertDialog.BUTTON_POSITIVE).isEnabled = false
                createDelivery(body) { failure, delivery ->
                    activity.runOnUiThread {
                        if (failure != null || delivery == null) {
                            CompanionFeedback.showError(activity, failure ?: "Aster did not return a delivery proposal.")
                            dialog.getButton(AlertDialog.BUTTON_POSITIVE).isEnabled = true
                        } else {
                            dialog.dismiss()
                            AlertDialog.Builder(activity).setTitle("Owner approval required")
                                .setMessage("The delivery is saved in the outbox and has not been sent. Approve it below when ready.")
                                .setPositiveButton("View outbox") { _, _ -> renderDeliveries(list) }.setNegativeButton("Close", null).show()
                            renderDeliveries(list)
                        }
                    }
                }
            }
        }
        dialog.show()
    }

    private fun showRescheduleDialog(list: LinearLayout, id: String, currentTime: String) {
        val input = EditText(activity).apply {
            hint = "2026-12-14T18:00:00+00:00"
            setText(currentTime)
            setTextColor(this@CompanionUi.text)
            setHintTextColor(muted)
            textSize = 13f
            isSingleLine = true
            background = rounded(surface, outline, 12)
            setPadding(dp(12), dp(10), dp(12), dp(10))
        }
        val dialog = AlertDialog.Builder(activity)
            .setTitle("Reschedule Discord delivery")
            .setMessage("Enter an ISO-8601 date and time with an explicit timezone, such as 2026-12-14T18:00:00+00:00.")
            .setView(input)
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Save time", null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val scheduledAt = input.text.toString().trim()
                if (scheduledAt.isBlank()) {
                    CompanionFeedback.showError(activity, "Enter a scheduled date and time with a timezone.")
                    return@setOnClickListener
                }
                dialog.getButton(AlertDialog.BUTTON_POSITIVE).isEnabled = false
                rescheduleDelivery(id, scheduledAt) { error, _ ->
                    activity.runOnUiThread {
                        if (error != null) {
                            CompanionFeedback.showError(activity, error)
                            dialog.getButton(AlertDialog.BUTTON_POSITIVE).isEnabled = true
                        } else {
                            dialog.dismiss()
                            renderDeliveries(list)
                        }
                    }
                }
            }
        }
        dialog.show()
    }

    private fun renderDeliveries(list: LinearLayout) {
        list.removeAllViews()
        list.addView(label("Loading delivery outbox…", 10f, muted, false), matchWrap())
        loadDeliveries { failure, deliveries ->
            activity.runOnUiThread {
                list.removeAllViews()
                if (failure != null) {
                    list.addView(label(failure, 11f, warning, false), matchWrap())
                    return@runOnUiThread
                }
                if (deliveries == null || deliveries.length() == 0) {
                    list.addView(label("No Discord deliveries yet.", 11f, muted, false), matchWrap())
                    return@runOnUiThread
                }
                for (index in 0 until deliveries.length()) {
                    val delivery = deliveries.optJSONObject(index) ?: continue
                    val id = delivery.optString("id")
                    val state = delivery.optString("status", "unknown")
                    val mode = delivery.optString("mode", "immediate")
                    val target = delivery.optString("channelName", delivery.optString("channelId"))
                    val description = delivery.optString("fileName").takeIf { it.isNotBlank() } ?: delivery.optString("content", "Message").take(100)
                    val item = card(list, description, "#" + target + "  ·  " + state.replace('-', ' ').uppercase())
                    item.addView(label("Mode: " + mode + "  ·  Scheduled: " + delivery.optString("scheduledAt"), 9f, muted, false))
                    if (delivery.optString("messageId").isNotBlank()) item.addView(label("Discord message ID: " + delivery.optString("messageId"), 9f, success, false))
                    if (delivery.optString("messageUrl").isNotBlank()) item.addView(label(delivery.optString("messageUrl"), 9f, accent, false))
                    if (delivery.optString("lastError").isNotBlank()) item.addView(label(delivery.optString("lastError"), 10f, warning, false))
                    if (state == "delivery-unknown") item.addView(label("Aster will not retry this automatically. Check Discord before taking action to avoid duplicate posts.", 10f, warning, false))
                    if (state == "armed-for-restart") item.addView(label("This opener is armed for the next Aster restart. It will post once after Discord reconnects, then wait for a human reply.", 10f, accent, false))
                    val controls = LinearLayout(activity).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
                    if (state == "delivery-unknown") {
                        controls.addView(actionButton("Confirm sent", true) {
                            resolveDelivery(id, true) { error, _ ->
                                activity.runOnUiThread { if (error != null) CompanionFeedback.showError(activity, error) else renderDeliveries(list) }
                            }
                        }, LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginEnd = dp(4) })
                        controls.addView(actionButton("Confirm not sent", false) {
                            resolveDelivery(id, false) { error, _ ->
                                activity.runOnUiThread { if (error != null) CompanionFeedback.showError(activity, error) else renderDeliveries(list) }
                            }
                        }, LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginStart = dp(4) })
                    }
                    if (state == "pending-approval") {
                        controls.addView(actionButton(if (mode == "restart-opener") "Arm next restart" else "Approve", true) {
                            approveDelivery(id, false) { error, _ ->
                                activity.runOnUiThread { if (error != null) CompanionFeedback.showError(activity, error) else renderDeliveries(list) }
                            }
                        }, LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginEnd = dp(4) })
                        controls.addView(actionButton("Send now", false) {
                            approveDelivery(id, true) { error, _ ->
                                activity.runOnUiThread { if (error != null) CompanionFeedback.showError(activity, error) else renderDeliveries(list) }
                            }
                        }, LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginStart = dp(4) })
                    } else if (state == "scheduled" || state == "armed-for-restart") {
                        controls.addView(actionButton("Send now", true) {
                            approveDelivery(id, true) { error, _ ->
                                activity.runOnUiThread { if (error != null) CompanionFeedback.showError(activity, error) else renderDeliveries(list) }
                            }
                        }, LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginEnd = dp(4) })
                        if (state == "scheduled") {
                            controls.addView(actionButton("Reschedule", false) {
                                showRescheduleDialog(list, id, delivery.optString("scheduledAt"))
                            }, LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginStart = dp(4); marginEnd = dp(4) })
                        }
                        controls.addView(actionButton("Cancel", false) {
                            cancelDelivery(id) { error, _ ->
                                activity.runOnUiThread { if (error != null) CompanionFeedback.showError(activity, error) else renderDeliveries(list) }
                            }
                        }, LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginStart = dp(4) })
                    }
                    if (controls.childCount > 0) item.addView(controls, matchWrap())
                    list.addView(item, matchWrap())
                }
            }
        }
    }

    private fun codePage(): View {
        val (scroll, content) = scrollPage()
        val workspace = card(content, "Aster Code Workspace", "Files created for Aster are kept in a dedicated private folder.")
        workspace.addView(label("Aster can draft JSON, text, JavaScript, Python and other supported files. Creating, editing, deleting and running files always creates an owner approval in Work. Files never provide general shell access.", 12f, muted, false))
        workspace.addView(label("JavaScript runs only on Node 25+ with network and filesystem restrictions, a short timeout and bounded output. Python runs only when Aster verifies bubblewrap network isolation and OS resource limits; otherwise execution remains disabled. Python output files are imported as separate owner-approved proposals before they can be attached to Discord.", 11f, warning, false))
        val list = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        workspace.addView(list, matchWrap())
        workspace.addView(actionButton("＋  Create file", true) { showCreateCodeFileDialog(list) }, matchWrap(dp(46)))
        workspace.addView(smallAction("↻", "Refresh files") { renderCodeFiles(list) }.apply {
            layoutParams = LinearLayout.LayoutParams(-1, dp(42))
        })
        content.addView(workspace, matchWrap())
        renderCodeFiles(list)
        return scroll
    }

    private fun renderCodeFiles(list: LinearLayout) {
        list.removeAllViews()
        list.addView(label("Loading Code workspace…", 11f, muted, false), matchWrap())
        loadCodeFiles { failure, files ->
            activity.runOnUiThread {
                list.removeAllViews()
                if (failure != null) {
                    list.addView(label(failure, 12f, warning, false), matchWrap())
                    list.addView(actionButton("Connect Companion API", false) { actions["connectApi"]?.invoke() }, matchWrap(dp(44)))
                    return@runOnUiThread
                }
                if (files == null || files.length() == 0) {
                    list.addView(label("No files yet. Create one here or ask Aster to draft a file in Chat.", 12f, muted, false), matchWrap())
                    return@runOnUiThread
                }
                for (index in 0 until files.length()) {
                    val file = files.optJSONObject(index) ?: continue
                    val name = file.optString("name")
                    val ext = file.optString("extension").uppercase()
                    val size = file.optLong("size")
                    val item = card(list, name, "$ext  ·  $size bytes")
                    item.addView(label("Modified " + file.optString("modifiedAt", "unknown"), 9f, muted, false))
                    item.addView(label("SHA-256  " + file.optString("fileHash", "unavailable"), 9f, muted, false))
                    val runDisabledReason = file.optString("runDisabledReason")
                    if (runDisabledReason.isNotBlank() && ext in setOf("PY", "JS", "MJS", "CJS")) {
                        item.addView(label(runDisabledReason, 10f, warning, false))
                    }
                    val row = LinearLayout(activity).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
                    row.addView(actionButton("View", false) { viewCodeFile(name) }, LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginEnd = dp(4) })
                    row.addView(actionButton("Edit", false) { editCodeFile(name, list) }, LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginStart = dp(4); marginEnd = dp(4) })
                    item.addView(row, matchWrap())
                    val controls = LinearLayout(activity).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
                    if (ext in setOf(".JS", ".MJS", ".CJS", ".PY") && file.optBoolean("canRun")) {
                        controls.addView(actionButton("Run", true) {
                            proposeCodeAction("run", name, null) { error, action ->
                                if (error != null) CompanionFeedback.showError(activity, "Run request failed: " + error.take(180))
                                else AlertDialog.Builder(activity).setTitle("Run request submitted")
                                    .setMessage("Aster has queued this exact file for owner approval. Review it in Work before execution.")
                                    .setNegativeButton("Close", null).setPositiveButton("Open Work") { _, _ -> showTab(5) }.show()
                            }
                        }, LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginEnd = dp(4) })
                    } else if (ext in setOf(".JS", ".MJS", ".CJS", ".PY")) {
                        controls.addView(label(file.optString("runDisabledReason", "Execution is not available on this runtime."), 10f, warning, false), LinearLayout.LayoutParams(0, dp(40), 1f).apply { weight = 1f })
                    }
                    controls.addView(actionButton("Delete", false) {
                        AlertDialog.Builder(activity).setTitle("Request file deletion")
                            .setMessage("Aster will queue deletion of " + name + ". The file remains until you approve the request in Work.")
                            .setNegativeButton("Cancel", null).setPositiveButton("Continue") { _, _ ->
                                proposeCodeAction("delete", name, null) { error, _ ->
                                    if (error != null) CompanionFeedback.showError(activity, "Delete request failed: " + error.take(180))
                                    else AlertDialog.Builder(activity).setTitle("Approval required").setMessage("Deletion is waiting in Work.").setPositiveButton("Open Work") { _, _ -> showTab(5) }.setNegativeButton("Close", null).show()
                                }
                            }.show()
                    }, LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginStart = dp(4) })
                    item.addView(controls, matchWrap())
                    list.addView(item, matchWrap())
                }
            }
        }
    }

    private fun viewCodeFile(name: String) {
        readCodeFile(name) { failure, content ->
            activity.runOnUiThread {
                if (failure != null || content == null) {
                    CompanionFeedback.showError(activity, failure ?: "File could not be read.")
                    return@runOnUiThread
                }
                val view = EditText(activity).apply {
                    setText(content)
                    setTextColor(this@CompanionUi.text)
                    setHintTextColor(muted)
                    textSize = 12f
                    typeface = Typeface.MONOSPACE
                    setFocusable(false)
                    setFocusableInTouchMode(false)
                    setPadding(dp(12), dp(10), dp(12), dp(10))
                    background = rounded(surface, outline, 12)
                }
                AlertDialog.Builder(activity).setTitle(name).setView(view)
                    .setPositiveButton("Close", null).setNeutralButton("Copy") { _, _ ->
                        val clipboard = activity.getSystemService(Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
                        clipboard.setPrimaryClip(android.content.ClipData.newPlainText(name, content))
                    }.show()
            }
        }
    }

    private fun showCreateCodeFileDialog(list: LinearLayout) {
        val panel = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(4), dp(8), dp(4), 0) }
        val nameInput = EditText(activity).apply {
            hint = "File name, e.g. notes.txt or config.json"
            setTextColor(this@CompanionUi.text); setHintTextColor(muted); setSingleLine(true); textSize = 13f
            background = rounded(surface, outline, 12); setPadding(dp(12), dp(10), dp(12), dp(10))
        }
        val contentInput = EditText(activity).apply {
            hint = "File contents"
            setTextColor(this@CompanionUi.text); setHintTextColor(muted); minLines = 7; maxLines = 12
            gravity = Gravity.TOP; textSize = 12f; typeface = Typeface.MONOSPACE
            background = rounded(surface, outline, 12); setPadding(dp(12), dp(10), dp(12), dp(10))
        }
        panel.addView(nameInput, matchWrap(dp(48)))
        panel.addView(contentInput, matchWrap(dp(190)).apply { topMargin = dp(8) })
        val dialog = AlertDialog.Builder(activity).setTitle("Create Code file").setView(panel)
            .setNegativeButton("Cancel", null).setPositiveButton("Request approval", null).create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val name = nameInput.text.toString().trim()
                val content = contentInput.text.toString()
                if (name.isBlank()) { CompanionFeedback.showError(activity, "Enter a file name."); return@setOnClickListener }
                dialog.getButton(AlertDialog.BUTTON_POSITIVE).isEnabled = false
                proposeCodeAction("create", name, content) { failure, _ ->
                    activity.runOnUiThread {
                        if (failure != null) {
                            CompanionFeedback.showError(activity, "Create request failed: " + failure.take(180))
                            dialog.getButton(AlertDialog.BUTTON_POSITIVE).isEnabled = true
                        } else {
                            dialog.dismiss()
                            AlertDialog.Builder(activity).setTitle("Approval required")
                                .setMessage("Aster has drafted " + name + ". It will be created only after you approve the request in Work.")
                                .setNegativeButton("Close", null).setPositiveButton("Open Work") { _, _ -> showTab(5) }.show()
                        }
                    }
                }
            }
        }
        dialog.show()
    }

    private fun editCodeFile(name: String, list: LinearLayout) {
        readCodeFile(name) { failure, content ->
            activity.runOnUiThread {
                if (failure != null || content == null) {
                    CompanionFeedback.showError(activity, failure ?: "File could not be read.")
                    return@runOnUiThread
                }
                val editor = EditText(activity).apply {
                    setText(content); setTextColor(this@CompanionUi.text); setHintTextColor(muted)
                    minLines = 8; maxLines = 14; gravity = Gravity.TOP; textSize = 12f; typeface = Typeface.MONOSPACE
                    background = rounded(surface, outline, 12); setPadding(dp(12), dp(10), dp(12), dp(10))
                }
                val dialog = AlertDialog.Builder(activity).setTitle("Edit " + name).setView(editor)
                    .setNegativeButton("Cancel", null).setPositiveButton("Request approval", null).create()
                dialog.setOnShowListener {
                    dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                        dialog.getButton(AlertDialog.BUTTON_POSITIVE).isEnabled = false
                        proposeCodeAction("edit", name, editor.text.toString()) { error, _ ->
                            activity.runOnUiThread {
                                if (error != null) {
                                    CompanionFeedback.showError(activity, "Edit request failed: " + error.take(180))
                                    dialog.getButton(AlertDialog.BUTTON_POSITIVE).isEnabled = true
                                } else {
                                    dialog.dismiss()
                                    AlertDialog.Builder(activity).setTitle("Approval required").setMessage("Your replacement for " + name + " is waiting in Work. The saved file has not changed yet.")
                                        .setNegativeButton("Close", null).setPositiveButton("Open Work") { _, _ -> showTab(5) }.show()
                                }
                            }
                        }
                    }
                }
                dialog.show()
            }
        }
    }

    private fun showCreateTaskDialog(list: LinearLayout) {
        val panel = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(4), dp(8), dp(4), 0)
        }
        val titleInput = EditText(activity).apply {
            hint = "Task title"
            setTextColor(this@CompanionUi.text)
            setHintTextColor(muted)
            setSingleLine(true)
            textSize = 14f
            background = rounded(surface, outline, 12)
            setPadding(dp(12), dp(10), dp(12), dp(10))
        }
        val goalInput = EditText(activity).apply {
            hint = "What should Aster do?"
            setTextColor(this@CompanionUi.text)
            setHintTextColor(muted)
            minLines = 3
            maxLines = 5
            textSize = 14f
            gravity = Gravity.TOP
            background = rounded(surface, outline, 12)
            setPadding(dp(12), dp(10), dp(12), dp(10))
        }
        panel.addView(titleInput, matchWrap(dp(48)))
        panel.addView(goalInput, matchWrap(dp(112)).apply { topMargin = dp(9) })
        val dialog = AlertDialog.Builder(activity).setTitle("Create an Aster task")
            .setView(panel)
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Create", null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val titleValue = titleInput.text.toString().trim()
                val goalValue = goalInput.text.toString().trim()
                if (titleValue.isBlank() || goalValue.isBlank()) {
                    CompanionFeedback.showError(activity, "Enter a task title and what Aster should do.")
                    return@setOnClickListener
                }
                dialog.getButton(AlertDialog.BUTTON_POSITIVE).isEnabled = false
                createAgentTask(titleValue, goalValue) { failure, _ ->
                    activity.runOnUiThread {
                        if (failure != null) {
                            CompanionFeedback.showError(activity, "Task was not created: " + failure.take(180))
                            dialog.getButton(AlertDialog.BUTTON_POSITIVE).isEnabled = true
                        } else {
                            dialog.dismiss()
                            renderTasks(list)
                        }
                    }
                }
            }
        }
        dialog.show()
    }

    private fun renderTasks(list: LinearLayout) {
        list.removeAllViews()
        list.addView(label("Loading tasks…", 11f, muted, false), matchWrap())
        loadAgentTasks { failure, tasks ->
            activity.runOnUiThread {
                list.removeAllViews()
                if (failure != null) {
                    list.addView(label(failure, 12f, warning, false), matchWrap())
                    list.addView(actionButton("Connect Companion API", false) { actions["connectApi"]?.invoke() }, matchWrap(dp(44)))
                    return@runOnUiThread
                }
                if (tasks == null || tasks.length() == 0) {
                    list.addView(label("No saved tasks yet.", 12f, muted, false), matchWrap())
                    return@runOnUiThread
                }
                for (index in 0 until tasks.length()) {
                    val task = tasks.optJSONObject(index) ?: continue
                    val title = task.optString("title", task.optString("name", "Untitled task"))
                    val state = task.optString("status", "unknown").replace('-', ' ').uppercase()
                    val priority = task.optInt("priority", 3)
                    val item = card(list, title, "$state  ·  Priority $priority")
                    val goal = task.optString("goal")
                    if (goal.isNotBlank()) item.addView(label(goal, 11f, muted, false))
                    val steps = task.optJSONArray("steps") ?: JSONArray()
                    if (steps.length() > 0) {
                        item.addView(label("CHECKPOINTS", 9f, accentSecondary, true))
                        for (stepIndex in 0 until minOf(steps.length(), 6)) {
                            val step = steps.optJSONObject(stepIndex) ?: continue
                            val stepState = step.optString("status", "pending").replace('-', ' ')
                            item.addView(label((if (stepState == "completed") "✓  " else "•  ") + step.optString("title", "Step") + " · " + stepState, 10f, if (stepState == "completed") success else muted, false))
                        }
                        if (steps.length() > 6) item.addView(label("+ ${steps.length() - 6} more checkpoints", 9f, muted, false))
                    }
                    task.optString("resultSummary").takeIf { it.isNotBlank() }?.let { item.addView(label(it, 10f, muted, false)) }
                    if (state == "WAITING APPROVAL") {
                        item.addView(label("Review and approve the related request in Approvals first. Resume only after it has been approved.", 10f, warning, false))
                        item.addView(actionButton("Resume after approval", true) {
                            resumeAgentTask(task.optString("id")) { failure, _ ->
                                activity.runOnUiThread {
                                    if (failure != null) CompanionFeedback.showError(activity, "Task could not resume: " + failure.take(180))
                                    else renderTasks(list)
                                }
                            }
                        }, matchWrap(dp(42)))
                    } else if (state == "PAUSED") {
                        item.addView(actionButton("Resume task", false) {
                            resumeAgentTask(task.optString("id")) { failure, _ ->
                                activity.runOnUiThread {
                                    if (failure != null) CompanionFeedback.showError(activity, "Task could not resume: " + failure.take(180))
                                    else renderTasks(list)
                                }
                            }
                        }, matchWrap(dp(42)))
                    }
                    item.addView(label("Updated " + task.optString("updatedAt", "unknown"), 9f, muted, false))
                    list.addView(item, matchWrap())
                }
            }
        }
    }

    private fun approvalsPage(): View {
        val (scroll, content) = scrollPage()
        val approvals = card(content, "Owner Approval Centre", "High-impact actions wait here until you approve or reject them.")
        approvals.addView(label("Pending requests are shown below with their exact previews. Every approval is single-use and rechecks permissions before execution.", 12f, muted, false))
        val list = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        approvals.addView(list, matchWrap())
        approvals.addView(smallAction("↻", "Refresh approvals") { renderApprovals(list) }.apply {
            layoutParams = LinearLayout.LayoutParams(-1, dp(42))
        })
        content.addView(approvals, matchWrap())
        renderApprovals(list)
        return scroll
    }

    private fun renderApprovals(list: LinearLayout) {
        list.removeAllViews()
        list.addView(label("Loading pending approvals…", 11f, muted, false), matchWrap())
        loadPendingActions { failure, actionsList ->
            activity.runOnUiThread {
                list.removeAllViews()
                if (failure != null) {
                    list.addView(label(failure, 12f, warning, false), matchWrap())
                    list.addView(actionButton("Connect Companion API", false) { actions["connectApi"]?.invoke() }, matchWrap(dp(44)))
                    return@runOnUiThread
                }
                if (actionsList == null || actionsList.length() == 0) {
                    list.addView(label("Nothing is waiting for approval.", 12f, muted, false), matchWrap())
                    return@runOnUiThread
                }
                for (index in 0 until actionsList.length()) {
                    val action = actionsList.optJSONObject(index) ?: continue
                    val title = action.optString("title", action.optString("type", "Discord action"))
                    val target = action.optString("targetName", action.optString("targetId", "Unknown target"))
                    val item = card(list, title, target + "  ·  Requested by " + action.optString("client", "local client"))
                    item.addView(label(action.optString("preview", "No preview was supplied."), 10f, muted, false))
                    item.addView(label("Expires " + action.optString("expiresAt", "soon"), 9f, warning, false))
                    val controls = LinearLayout(activity).apply {
                        orientation = LinearLayout.HORIZONTAL
                        gravity = Gravity.CENTER_VERTICAL
                    }
                    controls.addView(actionButton("Review & Approve", true) { reviewApproval(action) }, LinearLayout.LayoutParams(0, dp(44), 1f).apply { marginEnd = dp(5) })
                    controls.addView(actionButton("Reject", false) { rejectApproval(action) }, LinearLayout.LayoutParams(0, dp(44), 1f).apply { marginStart = dp(5) })
                    item.addView(controls)
                    list.addView(item, matchWrap())
                }
            }
        }
    }

    private fun settingsPage(): View {
        val (scroll, content) = scrollPage()
        val appearance = card(content, "Visual Identity", "Choose a complete Aster look, then set its brightness separately.")
        appearance.addView(settingRow("Visual theme", prefs.getString("theme_style", "Minimal") ?: "Minimal", "Changes colours, backgrounds, surfaces and launcher icon") { chooseThemeStyle() })
        appearance.addView(divider())
        appearance.addView(settingRow("Display mode", if (prefs.getString("theme_mode", "Dark") == "Light") "Light" else "Ash Dark", "Light or ash-dark variant of the selected theme") { chooseThemeMode() })
        appearance.addView(divider())
        appearance.addView(settingRow("Display density", prefDensity(), "Compact, comfortable or spacious") { chooseDensity() })
        appearance.addView(divider())
        appearance.addView(settingRow("Home screen", "Custom cards and order", "Choose visible cards and reorder them") { showHomeCustomiser() })
        appearance.addView(divider())
        appearance.addView(settingRow("Quick actions", "Custom selection", "Choose the actions shown on Home") { showQuickActionCustomiser() })
        appearance.addView(divider())
        appearance.addView(settingRow("Home card sizes", "Compact / Comfortable / Expanded", "Adjust individual Home card spacing") { showCardSizeEditor() })
        appearance.addView(divider())
        appearance.addView(settingRow("Default opening tab", tabNames[prefs.getInt("default_tab", 0).coerceIn(0, 7)], "Choose where Aster opens") { chooseDefaultTab() })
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
        val companionVersion = try { activity.packageManager.getPackageInfo(activity.packageName, 0).versionName ?: "Unknown" } catch (_: Exception) { "Unknown" }
        addStatusRow(app, "Companion version", companionVersion, text)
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
                showTab(7)
            }.setNegativeButton("Cancel", null).show()
    }

    private fun chooseDefaultTab() {
        val values = tabNames.toTypedArray()
        AlertDialog.Builder(activity).setTitle("Default opening tab")
            .setSingleChoiceItems(values, prefs.getInt("default_tab", 0).let { if (it == 6) 5 else it }.coerceIn(0, 7)) { dialog, which ->
                prefs.edit().putInt("default_tab", which).apply()
                dialog.dismiss()
                
                showTab(7)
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
            "approvals" to "Approvals",
            "updates" to "Update Actions"
        )
        val defaults = listOf("status", "quick", "activity", "notifications", "termux", "tasks", "approvals", "updates")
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
                    .putStringSet("home_cards", setOf("status", "quick", "activity", "notifications", "termux", "tasks", "approvals"))
                    .putString("home_card_order", JSONArray(defaults).toString())
                    .apply()
                showTab(0)
                
            }
            .setPositiveButton("Save") { _, _ ->
                val enabled = selected.filter { names.containsKey(it) }.toMutableSet().apply { add("status") }
                prefs.edit()
                    .putStringSet("home_cards", enabled)
                    .putString("home_card_order", JSONArray(ordered).toString())
                    .apply()
                showTab(0)
                
            }.show()
    }

    private fun homeCardOrder(): List<String> {
        val defaults = listOf("status", "quick", "activity", "notifications", "termux", "tasks", "approvals", "updates")
        val saved = try {
            val array = JSONArray(prefs.getString("home_card_order", "[]") ?: "[]")
            (0 until array.length()).map { array.optString(it) }.filter { it in defaults }
        } catch (_: Exception) { emptyList() }
        return (saved + defaults.filterNot { saved.contains(it) }).distinct()
    }

    private fun homeCards(): Set<String> =
        (prefs.getStringSet("home_cards", setOf("status", "quick", "activity", "notifications", "termux", "tasks", "approvals"))?.toSet()
            ?: setOf("status", "quick", "activity", "notifications", "termux", "tasks", "approvals")) + "status"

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
                        CompanionFeedback.showError(activity, "Home supports up to eight quick actions.")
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
                
            }
            .setPositiveButton("Save") { _, _ ->
                prefs.edit().putStringSet("quick_actions", selected).apply()
                showTab(0)
                
            }.show()
    }

    private fun showCardSizeEditor() {
        val cards = arrayOf("Aster Status", "Quick Actions", "Recent Activity", "Notifications", "Termux", "Tasks", "Approvals", "Updates")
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
                showTab(7)
                
            }.show()
    }

    private fun confirmClearActivity() {
        AlertDialog.Builder(activity).setTitle("Clear local activity?")
            .setMessage("This clears only the Companion's local operation history. It does not delete Aster logs, tasks, Memory or security audit records.")
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Clear history") { _, _ ->
                prefs.edit().remove("activity").apply()
                showTab(2)
                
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
            background = rounded(surface, outline, 17)
        }
        panel.addView(label(title, 15f, text, true))
        if (!subtitle.isNullOrBlank()) {
            panel.addView(label(subtitle, 10f, muted, false).apply { setPadding(0, dp(3), 0, dp(7)) })
        }
        return panel
    }

    private fun settingRow(title: String, value: String, detail: String, click: () -> Unit): View {
        // A single, full-width touch target avoids nested click listeners and
        // prevents the old title/value/Open-button row from squeezing on phones.
        val row = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(9), dp(12), dp(9))
            minimumHeight = dp(66)
            background = rounded(surfaceAlt, outline, 12)
            isClickable = true
            isFocusable = true
            contentDescription = "$title. $value. $detail. Activate to change."
            setOnClickListener { performUiAction(click) }
        }
        val top = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        top.addView(label(title, 13f, text, true), LinearLayout.LayoutParams(0, -2, 1f))
        val current = label(value, 11f, accent, true).apply {
            isSingleLine = true
            ellipsize = android.text.TextUtils.TruncateAt.END
            maxWidth = (activity.resources.displayMetrics.widthPixels * 0.30f).toInt()
            gravity = Gravity.END or Gravity.CENTER_VERTICAL
        }
        top.addView(current, LinearLayout.LayoutParams(-2, -2).apply { marginStart = dp(6) })
        top.addView(label("›", 22f, muted, false).apply {
            gravity = Gravity.CENTER
            setPadding(dp(7), 0, 0, 0)
        }, LinearLayout.LayoutParams(-2, -2))
        row.addView(top)
        row.addView(label(detail, 10f, muted, false).apply {
            maxLines = 2
            ellipsize = android.text.TextUtils.TruncateAt.END
            setPadding(0, dp(3), 0, 0)
        })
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
            val fill = if (primary) accent else surfaceAlt
            val ripple = ColorStateList.valueOf(Color.argb(58, Color.red(accent), Color.green(accent), Color.blue(accent)))
            background = RippleDrawable(ripple, rounded(fill, if (primary) accent else outline, 12), rounded(Color.WHITE, Color.TRANSPARENT, 12))
            foreground = null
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
            background = RippleDrawable(
                ColorStateList.valueOf(Color.argb(58, Color.red(accent), Color.green(accent), Color.blue(accent))),
                rounded(surfaceAlt, outline, 12),
                rounded(Color.WHITE, Color.TRANSPARENT, 12)
            )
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
        setBackgroundColor(Color.argb(90, Color.red(outline), Color.green(outline), Color.blue(outline)))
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