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
  assert.match(ui, /applyLauncherIcon\(selected\)/);
  assert.doesNotMatch(ui, /private fun chooseAccent/);
  assert.doesNotMatch(ui, /private fun chooseAppIcon/);
  assert.match(ui, /fun styleCommandOutput/);
  assert.match(gradle, /versionCode = 46/);
  assert.match(gradle, /versionName = "1.2.15"/);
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
