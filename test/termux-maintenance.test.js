'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const shortcuts = fs.readFileSync(path.join(root, 'scripts/install-termux-shortcuts.sh'), 'utf8');
const service = fs.readFileSync(path.join(root, 'scripts/aster-service.sh'), 'utf8');
const health = fs.readFileSync(path.join(root, 'scripts/aster-health.sh'), 'utf8');
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');

test('Aster-prefixed commands switch into the project directory before dispatch', () => {
  const body = shortcuts.slice(shortcuts.indexOf('Aster() {'), shortcuts.indexOf('# Standalone command functions'));
  assert.match(body, /cd "\$ASTER_ROOT" \|\| return 1/);
  assert.ok(body.indexOf('cd "$ASTER_ROOT" || return 1') < body.indexOf('aster_dispatch "$@"'));
});

test('Termux commands expose standalone and Aster-prefixed app update synonyms', () => {
  for (const value of ['Aster()', 'Update()', 'App()', 'Companion()', 'Boot()', 'UpdateApp()', 'aster_dispatch', 'Aster Update App', 'Aster App Update', 'Update App', 'App Update']) {
    assert.ok(shortcuts.includes(value), 'missing command alias: ' + value);
  }
});

test('Termux Widget exposes standalone operational and maintenance shortcuts', () => {
  for (const value of ['"Health Checkup"', '"Maintenance"', '"Reliability"', '"Stability"', '"Security"', '"Feature Freeze"', '"Update App"', '"Notifications Test"']) {
    assert.ok(shortcuts.includes(value), 'missing Widget shortcut: ' + value);
  }
  assert.match(shortcuts, /write_shortcut "Update App"/);
  assert.doesNotMatch(shortcuts, /write_shortcut "App Update"/);
  assert.match(shortcuts, /rm -f "\$SHORTCUTS\/App Update"/);
  assert.match(shortcuts, /name without the "Aster " prefix|entries are intentionally standalone/i);
});

test('service manager serializes operations and detects duplicate Aster processes', () => {
  assert.ok(service.includes('acquire_control_lock'));
  assert.match(service, /multiple Aster processes/i);
  assert.ok(service.includes('mapfile -t pids'));
  assert.ok(service.includes('kill -TERM'));
});

test('health checkup inspects authenticated Companion polling without exposing its token', () => {
  assert.ok(health.includes('127.0.0.1:8787/api/companion/health'));
  assert.ok(health.includes("p.connected?'connected':'waiting'"));
  assert.ok(health.includes('lastPollAt'));
  assert.equal(health.includes('127.0.0.1:8789/health'), false);
  assert.ok(health.includes('token-missing') === false);
  assert.ok(health.includes('Companion → Connect alerts'));
  assert.ok(health.includes('Connect alerts'));
  assert.ok(health.includes('notification-settings.json'));
  assert.equal(health.includes('echo "$token"'), false);
});

test('notification documentation describes Companion polling rather than the retired alert bridge', () => {
  assert.ok(readme.includes('/api/companion/events'));
  assert.ok(readme.includes('/api/companion/health'));
  assert.ok(readme.includes('Notification Access is optional'));
  assert.equal(readme.includes('Aster 0.9.6 continues to send alerts'), false);
  assert.equal(readme.includes('same 127.0.0.1:8789 bridge used for real alerts'), false);
});

test('Backup command has standalone and Aster-prefixed aliases, with one prefix-free Widget entry', () => {
  for (const value of ['write_shortcut "Backup"', 'backup|save|snapshot|archive|bkup', 'Backup()', 'BackUp()', 'Bkup()', 'Aster Back Up', 'aster_backup']) {
    assert.ok(shortcuts.includes(value), 'missing backup command alias: ' + value);
  }
  assert.match(shortcuts, /write_shortcut "Backup" 'bash scripts\/backup-aster\.sh/);
});

test('backup script verifies archives and excludes recursive backup contents and heavy generated folders', () => {
  const backup = fs.readFileSync(path.join(root, 'scripts/backup-aster.sh'), 'utf8');
  assert.ok(backup.includes('tar -tzf "$TEMP_ARCHIVE"'));
  assert.ok(backup.includes("--exclude='./Aster Back Up'"));
  assert.ok(backup.includes("--exclude='./Aster-Backups'"));
  assert.ok(backup.includes('BACKUP_DIR="$STORAGE_ROOT/Aster/Aster-Backups"'));
  assert.ok(backup.includes('Shared internal storage is not available to Termux.'));
  assert.ok(backup.includes('termux-setup-storage'));
  assert.ok(backup.includes("--exclude='./node_modules'"));
  assert.ok(backup.includes("--exclude='./.git'"));
  assert.equal(backup.includes('chmod 600 "$ARCHIVE"'), false);
  assert.ok(backup.includes('Shared storage does not provide reliable per-file chmod isolation'));
  assert.ok(backup.includes('mv "$TEMP_ARCHIVE" "$ARCHIVE"'));
});


test('App updater waits for the exact workflow dispatch it created', () => {
  const updater = fs.readFileSync(path.join(root, 'scripts/update-aster-app.sh'), 'utf8');
  assert.match(updater, /REQUEST_ID=.*date -u/);
  assert.match(updater, /--field "request_id=\$REQUEST_ID"/);
  assert.match(updater, /--event workflow_dispatch/);
  assert.match(updater, /displayTitle/);
  assert.ok(updater.includes('contains(\\\"$REQUEST_ID\\\")'));
  assert.match(updater, /gh run watch "\$RUN_ID"/);
  const dispatchBlock = updater.slice(updater.indexOf('Give this dispatch'), updater.indexOf('if [ -z "$APK" ]'));
  assert.equal(dispatchBlock.includes('--json databaseId'), false);
});

test('Android workflows use current Node 24 compatible action majors and avoid canceling dispatch builds', () => {
  const releaseWorkflow = fs.readFileSync(path.join(root, '.github/workflows/android-floating.yml'), 'utf8');
  const checksWorkflow = fs.readFileSync(path.join(root, '.github/workflows/aster-checks.yml'), 'utf8');
  for (const workflow of [releaseWorkflow, checksWorkflow]) {
    assert.doesNotMatch(workflow, /actions\/checkout@v4/);
    assert.doesNotMatch(workflow, /actions\/setup-java@v4/);
    assert.doesNotMatch(workflow, /gradle\/actions\/setup-gradle@v4/);\n    assert.doesNotMatch(workflow, /actions\/upload-artifact@v4/);
  }
  assert.match(checksWorkflow, /actions\/setup-node@v5/);
  assert.match(releaseWorkflow, /actions\/setup-java@v5/);\n  assert.match(releaseWorkflow, /actions\/upload-artifact@v5/);\n  assert.match(checksWorkflow, /actions\/upload-artifact@v5/);
  assert.match(releaseWorkflow, /inputs\.request_id/);
  assert.match(releaseWorkflow, /cancel-in-progress: false/);
});
