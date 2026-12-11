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
  assert.match(gradle, /versionCode = 47/);
  assert.match(gradle, /versionName = "1.2.16"/);
});

test('Android Companion settings rows expose explicit Open buttons as well as row taps', () => {
  const ui = read('android-floating/app/src/main/java/com/aster/floating/CompanionUi.kt');
  const settings = ui.slice(ui.indexOf('private fun settingsPage()'), ui.indexOf('private fun chooseInboxRetention()'));
  const settingRow = ui.slice(ui.indexOf('private fun settingRow('), ui.indexOf('private fun actionButton('));

  assert.match(settings, /settingRow\("Visual theme"/);
  assert.match(settings, /settingRow\("Display mode"/);
  assert.match(settingRow, /actionButton\("Open", false, click\)/);
  assert.match(settingRow, /setOnClickListener \{ performUiAction\(click\) \}/);
  assert.match(settingRow, /contentDescription = title/);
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
