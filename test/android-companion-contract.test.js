'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Android Companion honours Termux RESULT_OK internal-error semantics', () => {
  const receiver = read('android-floating/app/src/main/java/com/aster/floating/AsterCommandResultReceiver.kt');
  const activity = read('android-floating/app/src/main/java/com/aster/floating/MainActivity.kt');

  assert.match(receiver, /bundle\?\.getInt\("err", Activity\.RESULT_OK\)/);
  assert.match(receiver, /termuxError == Activity\.RESULT_OK -> 0/);
  assert.match(receiver, /termuxError == 0 -> -2/);
  assert.match(receiver, /bundle == null -> 1/);
  assert.match(receiver, /val succeeded = bundle != null && exitCode == 0 && internalError == 0/);
  assert.doesNotMatch(receiver, /append\(" · exit code "\)/);
  assert.match(activity, /internalError == 0/);
  assert.match(activity, /Termux could not complete:/);
});

test('Android Companion exposes five complete visual themes and a separate brightness mode', () => {
  const ui = read('android-floating/app/src/main/java/com/aster/floating/CompanionUi.kt');
  const gradle = read('android-floating/app/build.gradle.kts');

  for (const theme of ['Minimal', 'Celestial', 'Fantasy', 'Aurora', 'Ember']) {
    assert.ok(ui.includes('"' + theme + '"'), 'missing theme ' + theme);
  }
  assert.match(ui, /"Visual theme"/);
  assert.match(ui, /"Display mode"/);
  assert.match(ui, /applyLauncherIcon\(style, if \(light\) "Light" else "Dark"\)/);
  assert.doesNotMatch(ui, /private fun chooseAccent/);
  assert.doesNotMatch(ui, /private fun chooseAppIcon/);
  assert.match(ui, /fun styleCommandOutput/);
  assert.match(gradle, /versionCode = \d+/);
  assert.ok(gradle.includes('versionName = "' + require('../package.json').version + '"'), 'Android versionName must match package.json');
  assert.match(ui, /↓ Latest/);
  assert.match(ui, /updateLatestButton\(\)/);
  assert.match(ui, /conversationScroll\.smoothScrollTo/);
});

test('Android Companion theme and mode choices render real selectable buttons', () => {
  const ui = read('android-floating/app/src/main/java/com/aster/floating/CompanionUi.kt');
  const settings = ui.slice(ui.indexOf('private fun settingsPage()'), ui.indexOf('private fun chooseInboxRetention()'));
  const chooser = ui.slice(ui.indexOf('private fun showChoiceButtons'), ui.indexOf('private fun applyLauncherIcon'));

  assert.match(settings, /settingRow\("Visual theme"/);
  assert.match(settings, /settingRow\("Display mode"/);
  assert.match(settings, /Muse Integration/);
  for (const action of ['museStatus','museSetup','museOn','museOff','museTest','museRevoke','musePair','musePause','museResume']) assert.ok(settings.includes(action), 'missing Muse setting ' + action);
  const activity = read('android-floating/app/src/main/java/com/aster/floating/MainActivity.kt');
  for (const command of ['muse-status','muse-setup','muse-on','muse-off','muse-test','muse-revoke','muse-pair','muse-pause','muse-resume']) assert.ok(activity.includes('"' + command + '"'), 'missing Muse command ' + command);
  assert.match(chooser, /choices\.addView\(button/);
  assert.match(chooser, /setOnClickListener/);
  assert.match(chooser, /onSelect\(option\)/);
  assert.match(chooser, /"Minimal", "Celestial", "Fantasy", "Aurora", "Ember"/);
  assert.match(chooser, /"Light", "Ash Dark"/);
  assert.match(ui, /prefs\.edit\(\)\.putString\("theme_style", selected\)/);
  assert.match(ui, /prefs\.edit\(\)\.putString\("theme_mode", if \(selected == "Light"\) "Light" else "Dark"\)/);
  assert.match(ui, /refreshThemeColors\(\)/);
  assert.doesNotMatch(ui, /theme applied|mode applied/);
});

test('Android settings rows remain responsive without nested Open buttons', () => {
  const ui = read('android-floating/app/src/main/java/com/aster/floating/CompanionUi.kt');
  const settingRow = ui.slice(ui.indexOf('private fun settingRow('), ui.indexOf('private fun actionButton('));

  assert.match(settingRow, /single, full-width touch target/);
  assert.doesNotMatch(settingRow, /actionButton\("Open"/);
  assert.match(settingRow, /ellipsize = android\.text\.TextUtils\.TruncateAt\.END/);
  assert.match(settingRow, /maxLines = 2/);
  assert.match(settingRow, /setOnClickListener \{ performUiAction\(click\) \}/);
  assert.match(settingRow, /contentDescription =/);
});

test('Android Companion provides distinct artwork for every theme and brightness mode', () => {
  const manifest = read('android-floating/app/src/main/AndroidManifest.xml');
  const ui = read('android-floating/app/src/main/java/com/aster/floating/CompanionUi.kt');
  const themes = ['minimal', 'celestial', 'fantasy', 'aurora', 'ember'];
  const modes = ['light', 'dark'];

  for (const theme of themes) {
    for (const mode of modes) {
      const icon = read('android-floating/app/src/main/res/drawable/aster_icon_' + theme + '_' + mode + '.xml');
      assert.match(icon, /<vector/);
      const className = 'Launcher' + theme[0].toUpperCase() + theme.slice(1) + mode[0].toUpperCase() + mode.slice(1);
      assert.ok(manifest.includes(className), 'missing launcher alias ' + className);
    }
  }
  assert.ok(ui.includes('private fun applyLauncherIcon(preset: String, mode: String)'));
  assert.ok(ui.includes('applyLauncherIcon(style, if (light) "Light" else "Dark")'));
  assert.ok(manifest.includes('android:name=".LauncherMinimalDark" android:targetActivity=".MainActivity" android:enabled="true"'));
});

test('Android Companion has no floating overlay feature or permission', () => {
  const manifest = read('android-floating/app/src/main/AndroidManifest.xml');
  const ui = read('android-floating/app/src/main/java/com/aster/floating/CompanionUi.kt');
  const activity = read('android-floating/app/src/main/java/com/aster/floating/MainActivity.kt');
  assert.doesNotMatch(manifest, /SYSTEM_ALERT_WINDOW|FloatingDashboardService/);
  assert.doesNotMatch(ui, /Open floating dashboard|Overlay permission|Open overlay settings/);
  assert.doesNotMatch(activity, /startFloatingDashboard|Floating overlay|Overlay settings/);
  assert.equal(fs.existsSync(path.join(root, 'android-floating/app/src/main/java/com/aster/floating/FloatingDashboardService.kt')), false);
});

test('Android Companion Chat uses the authenticated local agent API instead of a placeholder', () => {
  const ui = read('android-floating/app/src/main/java/com/aster/floating/CompanionUi.kt');
  const activity = read('android-floating/app/src/main/java/com/aster/floating/MainActivity.kt');
  assert.match(ui, /sendChat\(message, sessionId, messageId/);
  assert.match(ui, /Model · /);
  assert.match(ui, /modelInfo = modelInfo/);
  assert.match(ui, /modelDisplay\(item\.optJSONObject\("modelInfo"\)\)/);
  assert.doesNotMatch(ui, /planned 1\.3\.x release|Provider connection required|isFocusable = false/);
  assert.match(activity, /api\/v1\/agent\/chat/);
  assert.match(activity, /modelInfo/);
  assert.match(activity, /model-confirmed/);
  assert.match(activity, /api\/v1\/agent\/conversations/);
  assert.match(activity, /listAgentConversations/);
  assert.match(ui, /chat_session_id/);
  assert.match(ui, /Conversation history/);
  assert.match(ui, /New conversation/);
  assert.match(ui, /loadChatSession\(sessionId\)/);
  assert.match(activity, /600000/);
  assert.match(activity, /checkAgentChatStatus/);
  assert.match(ui, /showCreateTaskDialog/);
  assert.match(ui, /Resume task/);
  assert.match(activity, /\/api\/v1\/agent\/tasks/);
  assert.match(activity, /resumeAgentTask/);
  assert.ok(ui.includes("getPackageInfo(activity.packageName, 0)"));
  assert.doesNotMatch(ui, /Companion version: 1\.2\.15/);
  assert.match(ui, /checkChatStatus/);
  assert.match(ui, /chat_draft_/);
  assert.match(ui, /val ime = insets\.getInsets\(WindowInsetsCompat\.Type\.ime\(\)\)/);
  assert.match(ui, /maxOf\(safe\.bottom, if \(keyboardVisible\) ime\.bottom else 0\)/);
  assert.match(ui, /addTextChangedListener/);
  assert.match(ui, /cancelChat\(sessionId, activeId\)/);
  assert.match(ui, /getChatActivity\(sessionId, messageId\)/);
  assert.match(ui, /Delete conversation/);
  assert.match(activity, /api\/v1\/agent\/chat\/cancel/);
  assert.match(activity, /api\/v1\/agent\/chat\/activity/);
  assert.match(activity, /deleteAgentConversation/);
  assert.match(activity, /override fun onConfigurationChanged/);
  assert.match(read('android-floating/app/src/main/AndroidManifest.xml'), /configChanges="orientation\|screenSize\|smallestScreenSize"/);
  assert.match(ui, /Search chats/);
  assert.match(ui, /AI availability/);
  assert.doesNotMatch(ui, /I'm connected and ready\. This conversation will be saved locally/);
  assert.doesNotMatch(ui, /addMessage\("ASTER", failure/);
});


test('Android Companion combines Tasks and Approvals in Work and adds the Code workspace tab', () => {
  const ui = read('android-floating/app/src/main/java/com/aster/floating/CompanionUi.kt');
  const activity = read('android-floating/app/src/main/java/com/aster/floating/MainActivity.kt');
  assert.match(ui, /listOf\("Home", "Chat", "Activity", "Tools", "Devices", "Work", "Code", "Settings"\)/);
  assert.match(ui, /private fun tasksPage\(\)/);
  assert.match(ui, /private fun codePage\(\)/);
  assert.match(ui, /5 -> tasksPage\(\)/);
  assert.match(ui, /6 -> codePage\(\)/);
  assert.match(ui, /loadCodeFiles/);
  assert.match(ui, /proposeCodeAction/);
  assert.match(activity, /api\/v1\/code\/files/);
  assert.match(activity, /api\/v1\/code\/proposals/);
  assert.doesNotMatch(ui, /Manage Allowed Users and Servers/);
  assert.match(ui, /Manage AI Visibility/);
  assert.match(activity, /\/api\/v1\/access-control/);
  assert.match(activity, /\/api\/v1\/agent\/visibility/);
  assert.match(activity, /\/api\/v1\/actions\/pending/);
  assert.match(activity, /Confirm permanent ban/);
});


test('Android Chats navigation uses a full-height theme-aware history drawer', () => {
  const ui = read('android-floating/app/src/main/java/com/aster/floating/CompanionUi.kt');
  assert.match(ui, /setTitle\("Chats"\)/);
  assert.match(ui, /hint = "Search chats"/);
  assert.match(ui, /minimumHeight = activity\.resources\.displayMetrics\.heightPixels - dp\(128\)/);
  assert.match(ui, /LinearLayout\.LayoutParams\(-1, 0, 1f\)/);
  assert.match(ui, /background = rounded\(surface, outline, 18\)/);
});

test('Android Companion restores the selected tab and does not rebuild chat on every resume', () => {
  const ui = read('android-floating/app/src/main/java/com/aster/floating/CompanionUi.kt');
  const activity = read('android-floating/app/src/main/java/com/aster/floating/MainActivity.kt');
  assert.match(ui, /private var selectedTab = \(prefs\.getInt\("last_tab", 0\)\.let \{ if \(it == 6\) 5 else it \}\)\.coerceIn\(0, 7\)/);
  assert.match(ui, /putInt\("last_tab", selectedTab\)/);
  assert.match(ui, /putInt\("scroll_\$selectedTab", scroll\.scrollY\)/);
  assert.match(ui, /prefs\.getInt\("scroll_\$index", 0\)/);
  const onResume = activity.slice(activity.indexOf('override fun onResume()'), activity.indexOf('override fun onPause()'));
  assert.doesNotMatch(onResume, /refreshVisiblePage/);
  assert.match(activity, /Conversation archive did not contain this session/);
  assert.doesNotMatch(activity, /callback\("\{\\"messages\\":\[\]\}", null\)/);
  assert.match(ui, /chat_session_new_/);
  assert.match(ui, /The saved transcript was not cleared/);
  assert.match(ui, /chat_transcript_cache_order/);
  assert.match(ui, /take\(5\)/);
  assert.match(ui, /messages.length\(\) - 30/);
  assert.match(ui, /256000/);
  assert.match(ui, /appendTranscriptCache\("user"/);
  assert.match(ui, /restoreTranscriptCache\(\)/);
});


test('Android Companion uses native themed button states and approval-free autonomous Work UI', () => {
  const ui = read('android-floating/app/src/main/java/com/aster/floating/CompanionUi.kt');
  const activity = read('android-floating/app/src/main/java/com/aster/floating/MainActivity.kt');
  const feedback = read('android-floating/app/src/main/java/com/aster/floating/CompanionFeedback.kt');
  assert.doesNotMatch(ui, /Toast\.|CompanionFeedback\.show\(/);
  assert.doesNotMatch(activity, /Toast\.|CompanionFeedback\.show\(/);
  assert.match(ui, /CompanionFeedback\.showError/);
  assert.match(feedback, /AlertDialog/);
  assert.match(feedback, /Couldn't complete that/);
  assert.match(ui, /RippleDrawable/);
  assert.match(activity, /RippleDrawable/);
  assert.doesNotMatch(ui, /addApprovalsCard/);
  assert.match(ui, /Current work and checkpoints, shown directly on Home/);
  assert.match(ui, /No approval queue is used for supported actions/);
  assert.match(ui, /loadPendingActions/);
  assert.match(ui, /loadAgentTasks/);
  assert.match(ui, /renderAutonomy/);
  assert.match(ui, /renderTasks/);
  assert.doesNotMatch(ui, /Review & Approve|Resume after approval/);
  assert.doesNotMatch(ui, /Open the Aster dashboard to view and manage existing tasks/);
  assert.match(activity, /Confirm inactive-member prune/);
  assert.match(activity, /DELETE AUTOMOD/);
});


test('Android Companion routes an existing API connection back to Chat, not Approvals', () => {
  const activity = read('android-floating/app/src/main/java/com/aster/floating/MainActivity.kt');
  const connect = activity.slice(activity.indexOf('private fun connectApi()'), activity.indexOf('private fun requestApiCredential()'));
  assert.match(connect, /companionUi\.openTab\(1\)/);
  assert.doesNotMatch(connect, /openTab\(6\)|showPendingActions/);
});

test('Android Companion uses shaped ripple backgrounds rather than empty grey foreground ripples', () => {
  const activity = read('android-floating/app/src/main/java/com/aster/floating/MainActivity.kt');
  const toolbar = activity.slice(activity.indexOf('private fun toolbarButton'), activity.indexOf('private fun controlButton'));
  const control = activity.slice(activity.indexOf('private fun controlButton'), activity.indexOf('private fun runControl'));
  assert.match(toolbar, /background = RippleDrawable\([\s\S]*roundedSurface\(Color\.WHITE, Color\.TRANSPARENT, 12\)/);
  assert.match(control, /background = RippleDrawable\([\s\S]*roundedSurface\(Color\.WHITE, Color\.TRANSPARENT, 13\)/);
  assert.match(toolbar, /foreground = null/);
  assert.match(control, /foreground = null/);
  assert.doesNotMatch(activity, /foreground = RippleDrawable\(ColorStateList\.valueOf\(Color\.argb\(42, 90, 167, 181\)\), null, null\)/);
});

test('Android alert polling starts only after Termux confirms the notification credential was saved', () => {
  const activity = read('android-floating/app/src/main/java/com/aster/floating/MainActivity.kt');
  const connect = activity.slice(activity.indexOf('private fun connectNativeAlerts()'), activity.indexOf('private fun connectApi()'));
  assert.match(activity, /onComplete: \(\(Boolean\) -> Unit\)\? = null/);
  assert.match(connect, /watchCommandResult\(requestId, "notifications", output, dialog\) \{ succeeded ->/);
  assert.ok(connect.indexOf('if (!succeeded)') < connect.indexOf('startForegroundService'));
  assert.match(connect, /AsterSecretStore\.remove\(this, "notification_token"\)/);
  assert.match(activity, /else if \(requestCode == 45\)/);
});


test('Android Settings actions remain on Settings instead of jumping to Agent Tasks', () => {
  const ui = read('android-floating/app/src/main/java/com/aster/floating/CompanionUi.kt');
  for (const name of ['chooseThemeStyle', 'chooseThemeMode', 'chooseDensity', 'chooseDefaultTab', 'confirmResetLayout']) {
    const start = ui.indexOf('private fun ' + name + '(');
    const end = ui.indexOf('\n    private fun ', start + 15);
    const body = ui.slice(start, end < 0 ? ui.length : end);
    assert.ok(start >= 0, 'missing ' + name);
    assert.match(body, /showTab\(7\)/, name + ' must return to Settings');
    assert.doesNotMatch(body, /showTab\(5\)/, name + ' must not jump to Tasks');
  }
});


test('Android Companion reads full conversation responses without silently truncating JSON', () => {
  const activity = read('android-floating/app/src/main/java/com/aster/floating/MainActivity.kt');
  const ui = read('android-floating/app/src/main/java/com/aster/floating/CompanionUi.kt');
  assert.match(activity, /maxResponseBytes: Int = 8 \* 1024 \* 1024/);
  assert.match(activity, /ByteArrayOutputStream\(\)/);
  assert.match(activity, /output\.size\(\) \+ count > maxResponseBytes/);
  assert.doesNotMatch(activity, /readText\(\)\.take\(100000\)/);
  assert.match(activity, /readTimeoutMs = 30000, maxResponseBytes = 16 \* 1024 \* 1024/);
  assert.match(activity, /readTimeoutMs = 60000, maxResponseBytes = 64 \* 1024 \* 1024/);
  assert.match(ui, /activeChatSessionId != sessionId \|\| selectedTab != 1/);
  assert.match(ui, /transcriptSignature/);
  assert.match(ui, /postDelayed\(\{ pollPendingConversation\(\) \}, 3000\)/);
});

test('Android Companion exposes owner-controlled rescheduling for approved Discord deliveries', () => {
  const ui = read('android-floating/app/src/main/java/com/aster/floating/CompanionUi.kt');
  const activity = read('android-floating/app/src/main/java/com/aster/floating/MainActivity.kt');
  assert.match(ui, /rescheduleDelivery/);
  assert.match(ui, /showRescheduleDialog/);
  assert.match(ui, /actionButton\("Reschedule"/);
  assert.match(ui, /explicit timezone/);
  assert.match(activity, /rescheduleDiscordDeliveryForUi/);
  assert.match(activity, /discord\/deliveries\/.*\/reschedule/);
});

test('Android Code workspace displays the detected reason when sandboxed execution is unavailable', () => {
  const ui = read('android-floating/app/src/main/java/com/aster/floating/CompanionUi.kt');
  assert.match(ui, /runDisabledReason/);
  assert.match(ui, /file\.optString\("runDisabledReason"\)/);
  assert.match(ui, /runDisabledReason\.isNotBlank\(\)/);
  assert.match(ui, /ext in setOf\("PY", "JS", "MJS", "CJS"\)/);
});
