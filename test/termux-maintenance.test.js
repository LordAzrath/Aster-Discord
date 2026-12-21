'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const shortcuts = fs.readFileSync(path.join(root, 'scripts/install-termux-shortcuts.sh'), 'utf8');
const service = fs.readFileSync(path.join(root, 'scripts/aster-service.sh'), 'utf8');
const updater = fs.readFileSync(path.join(root, 'scripts/update-aster.sh'), 'utf8');
const health = fs.readFileSync(path.join(root, 'scripts/aster-health.sh'), 'utf8');
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
const commandMap = JSON.parse(fs.readFileSync(path.join(root, 'scripts/aster-command-map.json'), 'utf8'));
const commandRunner = path.join(root, 'scripts/aster-command.js');
const commandModule = require(commandRunner);

function normalize(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function titlePhrase(value) {
  return value.split(/\s+/).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
}

function resolveCommand(tokens) {
  return commandModule.resolve(tokens);
}

function createInstalledShell() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-command-home-'));
  const project = path.join(home, 'Aster');
  fs.mkdirSync(path.join(project, 'scripts'), { recursive: true });
  for (const file of ['install-termux-shortcuts.sh', 'aster-command.js', 'aster-command-map.json', 'project-shortcut-dispatch.sh']) {
    fs.copyFileSync(path.join(root, 'scripts', file), path.join(project, 'scripts', file));
  }
  const install = spawnSync('bash', [path.join(project, 'scripts', 'install-termux-shortcuts.sh')], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home }
  });
  assert.equal(install.status, 0, install.stderr || install.stdout);
  return home;
}

test('every registered command has at least three true synonyms and unique aliases', () => {
  const aliases = new Map();
  for (const entry of commandMap.commands) {
    assert.ok(entry.synonyms.length >= 3, entry.command + ' needs at least three synonyms');
    assert.ok(Array.isArray(entry.orientations), entry.command + ' must declare orientations separately');
    for (const alias of [entry.command, ...entry.synonyms, ...entry.orientations]) {
      const key = normalize(alias);
      assert.ok(!aliases.has(key) || aliases.get(key) === entry.command, 'ambiguous alias: ' + alias);
      aliases.set(key, entry.command);
    }
  }
  assert.equal(commandMap.commands.length, 44);
});

test('every canonical command has a concrete dispatcher handler', () => {
  const runner = fs.readFileSync(commandRunner, 'utf8');
  for (const entry of commandMap.commands) {
    assert.ok(runner.includes("'" + entry.command + "'"), 'missing dispatcher handler: ' + entry.command);
  }
  for (const script of [
    'backup-aster.sh', 'update-aster.sh', 'update-aster-app.sh', 'run-aster.sh',
    'aster-service.sh', 'aster-doctor.sh', 'aster-health.sh', 'aster-maintenance.sh',
    'install-termux-shortcuts.sh', 'setup-android-signing.sh',
    'configure-termux-companion.sh', 'setup-termux-boot.sh',
    'test-native-notifications.sh', 'aster-memory.js', 'aster-publicity.sh'
  ]) {
    assert.ok(fs.existsSync(path.join(root, 'scripts', script)), 'missing command target: ' + script);
  }
});

test('Aster Muse command family is registered for Termux and Android shortcuts', () => {
  const expected = ['muse','muse-setup','muse-on','muse-off','muse-status','muse-test','muse-revoke','muse-pair','muse-pause','muse-resume'];
  for (const command of expected) {
    const entry = commandMap.commands.find(item => item.command === command);
    assert.ok(entry, 'missing Muse command ' + command);
    assert.ok(entry.synonyms.length >= 3);
    assert.ok(fs.readFileSync(commandRunner, 'utf8').includes("'" + command + "'"));
  }
});

test('every synonym and orientation resolves to the intended canonical command', () => {
  for (const entry of commandMap.commands) {
    for (const phrase of [entry.command, ...entry.synonyms, ...entry.orientations]) {
      const result = resolveCommand(phrase.split(/\s+/));
      assert.equal(result.command, entry.command, phrase + ' should resolve to ' + entry.command);
      assert.equal(result.consumed, phrase.split(/\s+/).length, phrase + ' should consume its full phrase');
    }
  }
});

test('installed shell exposes Aster prefix helpers and dispatches prefixed forms globally', { skip: process.platform === 'win32' }, () => {
  const home = createInstalledShell();
  try {
    const checkFunctions = spawnSync('bash', ['--noprofile', '--norc', '-c',
      'source "$HOME/.bashrc"; for name in Aster aster AsterHelp AsterUpdate AsterRun AsterStart AsterStop AsterRestart AsterStatus AsterLogs AsterDoctor AsterCheck AsterShortcuts; do [ "$(type -t "$name")" = function ] || { echo "missing shell function: $name"; exit 1; }; done'
    ], { encoding: 'utf8', env: { ...process.env, HOME: home } });
    assert.equal(checkFunctions.status, 0, checkFunctions.stderr || checkFunctions.stdout);

    const prefixed = spawnSync('bash', ['--noprofile', '--norc', '-c',
      'source "$HOME/.bashrc"; cd /; Aster Backup; Aster App Update; Aster Test Notifications; Aster Memory Search sample; Aster Memory Verify; Aster Memory Optimize; Aster Record History note-1; Aster Open Dashboard'
    ], { encoding: 'utf8', env: { ...process.env, HOME: home, ASTER_COMMAND_RESOLVE_ONLY: '1' } });
    assert.equal(prefixed.status, 0, prefixed.stderr || prefixed.stdout);
    const results = prefixed.stdout.trim().split(/\r?\n/).map((line) => JSON.parse(line));
    assert.deepEqual(results.map((item) => item.command), ['backup', 'update-app', 'notifications-test', 'memory-search', 'memory-verify', 'memory-optimize', 'memory-record-history', 'dashboard']);

    const open = spawnSync('bash', ['--noprofile', '--norc', '-c',
      'source "$HOME/.bashrc"; cd /; Aster; printf "%s" "$PWD"'
    ], { encoding: 'utf8', env: { ...process.env, HOME: home } });
    assert.equal(open.status, 0, open.stderr || open.stdout);
    assert.equal(open.stdout, path.join(home, 'Aster'));
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('Aster prefix dispatcher is globally available and Aster alone opens the project', () => {
  assert.match(shortcuts, /aster_command\(\)/);
  assert.match(shortcuts, /Aster\(\) \{\s+local root/);
  assert.ok(shortcuts.includes('AsterHelp()'));
  assert.ok(shortcuts.includes('AsterUpdate()'));
  assert.ok(shortcuts.includes('cd "$root" && node "$root/scripts/aster-command.js"'));
});

test('generated aliases do not shadow critical Bash builtins', { skip: process.platform === 'win32' }, () => {
  const home = createInstalledShell();
  try {
    const result = spawnSync('bash', ['--noprofile', '--norc', '-c',
      'source "$HOME/.bashrc"; printf "%s %s %s %s %s\\n" "$(type -t command)" "$(type -t test)" "$(type -t history)" "$(type -t help)" "$(type -t enable)"'
    ], { encoding: 'utf8', env: { ...process.env, HOME: home } });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), 'builtin builtin builtin builtin builtin');
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('Termux Widget has one namespaced entry per action and no duplicate App Update entry', () => {
  const entries = ['Backup:Backup', 'Update:Update', 'Update App:Update App', 'Run:Run', 'Start:Start', 'Stop:Stop', 'Restart:Restart', 'Status:Status', 'Logs:Logs', 'Dashboard:Dashboard', 'Diagnose:Diagnose', 'Health Checkup:Health Checkup', 'Check:Check', 'Maintenance:Maintenance', 'Publicity:Publicity', 'Shortcuts:Shortcuts', 'App Setup:App Setup', 'Companion Setup:Companion Setup', 'Boot Setup:Boot Setup', 'Notifications Test:Notifications Test', 'Notifications Setup:Notifications Setup', 'Model:Model', 'Memory Status:Memory Status', 'Memory Verify:Memory Verify', 'Memory Optimize:Memory Optimize', 'Muse Status:Muse Status', 'Muse Setup:Muse Setup', 'Muse On:Muse On', 'Muse Off:Muse Off', 'Muse Test:Muse Test', 'Muse Pair:Muse Pair', 'Muse Pause:Muse Pause', 'Muse Resume:Muse Resume'];
  for (const entry of entries) assert.ok(shortcuts.includes('"' + entry + '"'), 'missing Widget entry: ' + entry);
  assert.match(shortcuts, /"Update App:Update App"/);
  assert.doesNotMatch(shortcuts, /"App Update:App Update"/);
  assert.ok(shortcuts.includes('target="$SHORTCUTS/Aster $label"'));
  assert.ok(shortcuts.includes('rm -f "$SHORTCUTS/$old"'));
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
  assert.ok(health.includes('Companion → Connect alerts'));
  assert.ok(health.includes('notification-settings.json'));
  assert.ok(health.includes('Unified command registry is valid'));
  assert.ok(health.includes('aster-command-map.json'));
  assert.equal(health.includes('echo "$token"'), false);
});

test('backup runs end-to-end, includes Memory, and excludes generated and recursive data', { skip: process.platform === 'win32' }, () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-backup-home-'));
  const project = path.join(home, 'Aster');
  const storage = path.join(home, 'storage', 'shared');
  const memory = path.join(project, 'Memory');
  fs.mkdirSync(path.join(project, 'src'), { recursive: true });
  fs.mkdirSync(memory, { recursive: true });
  fs.mkdirSync(path.join(project, 'node_modules', 'large-package'), { recursive: true });
  fs.mkdirSync(path.join(project, '.git', 'objects'), { recursive: true });
  fs.mkdirSync(path.join(project, 'Aster-Backups'), { recursive: true });
  fs.mkdirSync(storage, { recursive: true });
  fs.writeFileSync(path.join(project, 'src', 'index.js'), '/* test */');
  fs.writeFileSync(path.join(project, '.env'), 'TOKEN=not-a-real-token');
  fs.writeFileSync(path.join(memory, 'core.md'), '# Core');
  fs.writeFileSync(path.join(project, 'node_modules', 'large-package', 'ignored.js'), 'ignored');
  fs.writeFileSync(path.join(project, '.git', 'objects', 'ignored'), 'ignored');
  fs.writeFileSync(path.join(project, 'Aster-Backups', 'old.tar.gz'), 'ignored');

  try {
    const result = spawnSync('bash', [path.join(root, 'scripts', 'backup-aster.sh')], {
      encoding: 'utf8',
      env: { ...process.env, HOME: home, ASTER_ROOT: project, ASTER_STORAGE_ROOT: storage }
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /\[OK\] Backup created and gzip\/tar integrity verified/);
    const destination = path.join(storage, 'Aster', 'Aster-Backups');
    const archives = fs.readdirSync(destination).filter((name) => name.endsWith('.tar.gz'));
    assert.equal(archives.length, 1);
    const archive = path.join(destination, archives[0]);
    const listing = spawnSync('tar', ['-tzf', archive], { encoding: 'utf8' });
    assert.equal(listing.status, 0, listing.stderr);
    assert.match(listing.stdout, /Memory\/core\.md/);
    assert.match(listing.stdout, /src\/index\.js/);
    assert.doesNotMatch(listing.stdout, /node_modules|\.git\/|Aster-Backups/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('backup fails clearly when shared storage is unavailable', { skip: process.platform === 'win32' }, () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-backup-missing-'));
  const project = path.join(home, 'Aster');
  fs.mkdirSync(path.join(project, 'src'), { recursive: true });
  fs.writeFileSync(path.join(project, 'src', 'index.js'), '/* test */');
  try {
    const result = spawnSync('bash', [path.join(root, 'scripts', 'backup-aster.sh')], {
      encoding: 'utf8',
      env: { ...process.env, HOME: home, ASTER_ROOT: project, ASTER_STORAGE_ROOT: path.join(home, 'not-mounted') }
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stdout + result.stderr, /termux-setup-storage/i);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('notification documentation describes Companion polling rather than the retired alert bridge', () => {
  assert.ok(readme.includes('/api/companion/events'));
  assert.ok(readme.includes('/api/companion/health'));
  assert.ok(readme.includes('Notification Access is optional'));
  assert.equal(readme.includes('Aster 0.9.6 continues to send alerts'), false);
  assert.equal(readme.includes('same 127.0.0.1:8789 bridge used for real alerts'), false);
});

test('Termux updater reads Y/N from a single input source and re-prompts on empty replies', () => {
  // Regression: reading /dev/tty first and falling back to stdin on an
  // empty reply could consume the typed answer and validate the next line
  // instead, cancelling the update despite a clear Y on Termux.
  assert.ok(updater.includes('read -r REPLY </dev/tty'), 'controlling terminal remains available for launcher invocations');
  assert.equal(updater.includes('|| [[ -z "$REPLY" ]]'), false, 'no second fallback read may consume the answer');
  assert.match(updater, /\[ -t 0 \]/, 'terminal stdin is read directly');
  assert.match(updater, /Please answer Y or N\./, 'empty/invalid replies re-prompt');
  assert.match(updater, /ASTER_AUTO_PRESERVE_LOCAL=1 Aster Update/, 'non-interactive route is documented in the error');
  assert.match(updater, /Update cancelled; nothing was changed/);
  assert.match(updater, /git stash push --include-untracked/);
  assert.match(updater, /git pull --ff-only origin main/);
  assert.match(updater, /pre-update-.*BASHPID/);
  assert.match(updater, /y\|yes\)/);
  assert.match(updater, /tar -tzf/);
  assert.match(updater, /Verified local \.env\/data\/Memory paths remain present/);
});

test('App updater reuses the latest signed APK while Android source is unchanged', () => {
  const appUpdater = fs.readFileSync(path.join(root, 'scripts/update-aster-app.sh'), 'utf8');
  assert.match(appUpdater, /ANDROID_TREE_SHA/);
  assert.match(appUpdater, /Reusing the existing signed APK build/);
  assert.match(appUpdater, /Android source changed since the last build/);
  assert.match(appUpdater, /Not starting another identical APK build automatically/);
  assert.ok(appUpdater.includes('REQUEST_ID="$(date -u'));
  assert.ok(appUpdater.includes('--field "request_id=$REQUEST_ID"'));
  assert.match(appUpdater, /--event workflow_dispatch/);
  assert.match(appUpdater, /displayTitle/);
  assert.ok(appUpdater.includes('contains(\\\"$REQUEST_ID\\\")'));
  assert.match(appUpdater, /gh run watch "\$RUN_ID"/);
});

test('Android workflows pin actions to full SHAs and avoid canceling dispatch builds', () => {
  const releaseWorkflow = fs.readFileSync(path.join(root, '.github/workflows/android-floating.yml'), 'utf8');
  const checksWorkflow = fs.readFileSync(path.join(root, '.github/workflows/aster-checks.yml'), 'utf8');
  for (const workflow of [releaseWorkflow, checksWorkflow]) {
    assert.doesNotMatch(workflow, /actions\/checkout@v4/);
    assert.doesNotMatch(workflow, /actions\/setup-java@v4/);
    assert.doesNotMatch(workflow, /gradle\/actions\/setup-gradle@v4/);
    assert.doesNotMatch(workflow, /actions\/upload-artifact@v4/);
  }
  assert.match(checksWorkflow, /actions\/setup-node@[0-9a-f]{40} # v5/);
  assert.match(releaseWorkflow, /actions\/setup-java@[0-9a-f]{40} # v5/);
  assert.match(releaseWorkflow, /actions\/upload-artifact@[0-9a-f]{40} # v6/);
  assert.match(checksWorkflow, /actions\/upload-artifact@[0-9a-f]{40} # v6/);
  assert.match(releaseWorkflow, /inputs\.request_id/);
  assert.match(releaseWorkflow, /cancel-in-progress: false/);
});

test('Termux start, update and diagnostics enforce the SQLite-compatible Node minimum', () => {
  const update = fs.readFileSync(path.join(root, 'scripts/update-aster.sh'), 'utf8');
  const run = fs.readFileSync(path.join(root, 'scripts/run-aster.sh'), 'utf8');
  const service = fs.readFileSync(path.join(root, 'scripts/aster-service.sh'), 'utf8');
  const doctor = fs.readFileSync(path.join(root, 'scripts/aster-doctor.sh'), 'utf8');
  const windows = fs.readFileSync(path.join(root, 'windows/aster.ps1'), 'utf8');
  for (const source of [update, run, service, doctor, windows]) assert.match(source, /22\.13/);
  assert.match(readme, /Node\.js \*\*22\.13 or newer\*\*/);
});


test('Update asks before proceeding and preserves local files while applying the rest of a release', { skip: process.platform === 'win32' }, () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-update-preserve-'));
  const source = path.join(temp, 'source');
  const bare = path.join(temp, 'origin.git');
  const project = path.join(temp, 'Aster');
  const fakeBin = path.join(temp, 'bin');
  const home = path.join(temp, 'home');
  fs.mkdirSync(fakeBin, { recursive: true });
  fs.mkdirSync(home, { recursive: true });

  const git = (cwd, args) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return result.stdout.trim();
  };

  try {
    git(temp, ['init', '--bare', '--initial-branch=main', bare]);
    fs.mkdirSync(source);
    git(source, ['init', '--initial-branch=main']);
    git(source, ['config', 'user.name', 'Aster Test']);
    git(source, ['config', 'user.email', 'aster-test@example.invalid']);
    fs.writeFileSync(path.join(source, 'tracked.txt'), 'release base\n');
    fs.writeFileSync(path.join(source, 'deleted-local.txt'), 'release base deletion target\n');
    git(source, ['add', '.']);
    git(source, ['commit', '-m', 'base']);
    git(source, ['remote', 'add', 'origin', bare]);
    git(source, ['push', '-u', 'origin', 'main']);
    git(temp, ['clone', bare, project]);

    fs.writeFileSync(path.join(source, 'release-file.txt'), 'new release file\n');
    fs.writeFileSync(path.join(source, 'tracked.txt'), 'upstream version\n');
    fs.writeFileSync(path.join(source, 'deleted-local.txt'), 'upstream replacement\n');
    git(source, ['add', '.']);
    git(source, ['commit', '-m', 'release update']);
    git(source, ['push', 'origin', 'main']);

    fs.writeFileSync(path.join(project, 'tracked.txt'), 'my local version\n');
    fs.unlinkSync(path.join(project, 'deleted-local.txt'));
    fs.writeFileSync(path.join(project, 'local-only.txt'), 'keep me\n');
    fs.writeFileSync(path.join(project, 'package-lock.json'), '{"local":true}\n');
    fs.writeFileSync(path.join(project, '.env'), 'OPENROUTER_API_KEY=private-test-value\n');
    fs.mkdirSync(path.join(project, 'data'), { recursive: true });
    fs.mkdirSync(path.join(project, 'Memory'), { recursive: true });
    fs.writeFileSync(path.join(project, 'data', 'memory.sqlite'), 'private-memory-db');
    fs.writeFileSync(path.join(project, 'Memory', 'core.md'), 'private-memory-core');

    fs.writeFileSync(path.join(fakeBin, 'node'), '#!/bin/sh\n[ "$1" = "-e" ] && exit 0\nexit 0\n');
    fs.writeFileSync(path.join(fakeBin, 'npm'), '#!/bin/sh\nexit 0\n');
    fs.chmodSync(path.join(fakeBin, 'node'), 0o755);
    fs.chmodSync(path.join(fakeBin, 'npm'), 0o755);

    const updater = path.join(root, 'scripts', 'update-aster.sh');
    const env = {
      ...process.env,
      HOME: home,
      ASTER_ROOT: project,
      PATH: fakeBin + path.delimiter + process.env.PATH
    };
    const accepted = spawnSync('bash', [updater], {
      cwd: project, input: '  Y \r\n', encoding: 'utf8', env
    });
    assert.equal(accepted.status, 0, accepted.stderr || accepted.stdout);
    assert.match(accepted.stdout, /Continue updating while preserving these local files\? \(Y\/N\)/);
    assert.match(accepted.stdout, /Update applied without rolling back release files/);
    assert.equal(fs.readFileSync(path.join(project, 'tracked.txt'), 'utf8'), 'upstream version\n', 'incoming release must not be overwritten by a local edit');
    assert.equal(fs.readFileSync(path.join(project, 'deleted-local.txt'), 'utf8'), 'upstream replacement\n', 'incoming release must not be undone by a local deletion');
    assert.equal(fs.readFileSync(path.join(project, 'local-only.txt'), 'utf8'), 'keep me\n');
    assert.equal(fs.readFileSync(path.join(project, 'package-lock.json'), 'utf8'), '{"local":true}\n');
    assert.equal(fs.readFileSync(path.join(project, '.env'), 'utf8'), 'OPENROUTER_API_KEY=private-test-value\n');
    assert.equal(fs.readFileSync(path.join(project, 'data', 'memory.sqlite'), 'utf8'), 'private-memory-db');
    assert.equal(fs.readFileSync(path.join(project, 'Memory', 'core.md'), 'utf8'), 'private-memory-core');
    assert.match(accepted.stdout, /Private config and Memory backup verified/);
    assert.match(accepted.stdout, /Verified local \.env\/data\/Memory paths remain present/);
    assert.equal(fs.readFileSync(path.join(project, 'release-file.txt'), 'utf8'), 'new release file\n');
    assert.match(git(project, ['stash', 'list']), /Aster updater: preserve local files/, 'overlapping local edits must remain recoverable in the stash');
    assert.match(accepted.stdout, /Conflicting local copies remain safely in Git stash/);

    fs.writeFileSync(path.join(source, 'later-release.txt'), 'later\n');
    git(source, ['add', '.']);
    git(source, ['commit', '-m', 'later release']);
    git(source, ['push', 'origin', 'main']);

    const declined = spawnSync('bash', [updater], {
      cwd: project, input: 'N\n', encoding: 'utf8', env
    });
    assert.equal(declined.status, 0, declined.stderr || declined.stdout);
    assert.match(declined.stdout, /Update cancelled/);
    assert.equal(fs.existsSync(path.join(project, 'later-release.txt')), false);
    assert.equal(fs.readFileSync(path.join(project, 'tracked.txt'), 'utf8'), 'upstream version\n');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});


test('Update prompt accepts yes variants, re-prompts on empty/invalid, and cancels safely on no/EOF', { skip: process.platform === 'win32' }, () => {
  // Regression: on Termux, answering Y/y to the preserve-local-files prompt
  // repeatedly cancelled the update. The prompt must read from one source,
  // tolerate whitespace/CRLF/escape noise, and re-prompt instead of
  // treating an empty or garbled reply as a refusal.
  function simulate(answer, options = {}) {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-update-prompt-'));
    try {
      const bare = path.join(temp, 'origin.git');
      const source = path.join(temp, 'source');
      const project = path.join(temp, 'Aster');
      const home = path.join(temp, 'home');
      fs.mkdirSync(path.join(source, 'scripts'), { recursive: true });
      fs.mkdirSync(home, { recursive: true });
      const git = (cwd, args) => {
        const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
        assert.equal(result.status, 0, result.stderr || result.stdout);
      };
      git(temp, ['init', '--bare', '--initial-branch=main', bare]);
      for (const file of ['update-aster.sh', 'aster-command.js', 'aster-command-map.json', 'report-dependency-changes.js']) {
        fs.copyFileSync(path.join(root, 'scripts', file), path.join(source, 'scripts', file));
      }
      fs.writeFileSync(path.join(source, 'package.json'), '{"name":"aster","version":"9.9.9.9"}\n');
      fs.writeFileSync(path.join(source, 'package-lock.json'), '{"name":"aster","version":"9.9.9.9","lockfileVersion":3,"packages":{"":{"name":"aster","version":"9.9.9.9"}}}\n');
      git(source, ['init', '--initial-branch=main']);
      git(source, ['config', 'user.name', 'Aster Test']);
      git(source, ['config', 'user.email', 'aster-test@example.invalid']);
      git(source, ['add', '.']);
      git(source, ['commit', '-m', 'base']);
      git(source, ['remote', 'add', 'origin', bare]);
      git(source, ['push', '-u', 'origin', 'main']);
      git(temp, ['clone', bare, project]);
      fs.writeFileSync(path.join(source, 'release.txt'), 'new release\n');
      git(source, ['add', '.']);
      git(source, ['commit', '-m', 'release']);
      git(source, ['push', 'origin', 'main']);
      fs.writeFileSync(path.join(project, 'you.save'), 'keep me\n');
      fs.writeFileSync(path.join(project, '.env'), 'PRIVATE=1\n');
      fs.mkdirSync(path.join(project, 'node_modules'), { recursive: true });
      const env = { ...process.env, HOME: home, ASTER_ROOT: project, ...(options.env || {}) };
      delete env.ASTER_AUTO_PRESERVE_LOCAL;
      if (options.env) Object.assign(env, options.env);
      let result;
      if (options.prefix) {
        // Simulate the Aster shell function: cd into the project, then dispatch.
        const script = 'Aster() { cd "$ASTER_ROOT" && node "$ASTER_ROOT/scripts/aster-command.js" "$@"; }; Aster Update';
        result = spawnSync('bash', ['-c', script], { cwd: home, input: answer, encoding: 'utf8', env });
      } else if (options.dispatch) {
        result = spawnSync('node', [path.join(project, 'scripts', 'aster-command.js'), 'Update', ...(options.args || [])],
          { cwd: project, input: answer, encoding: 'utf8', env });
      } else {
        result = spawnSync('bash', [path.join(project, 'scripts', 'update-aster.sh'), ...(options.args || [])],
          { cwd: project, input: answer, encoding: 'utf8', env });
      }
      return {
        status: result.status,
        stdout: result.stdout,
        pulled: fs.existsSync(path.join(project, 'release.txt')),
        kept: fs.existsSync(path.join(project, 'you.save'))
          ? fs.readFileSync(path.join(project, 'you.save'), 'utf8') : null
      };
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  }

  for (const answer of ['Y\n', 'y\n', 'yes\n', 'Yes\n', ' Y\n', 'y \r\n', '\x1b[200~Y\x1b[201~\n']) {
    const run = simulate(answer);
    assert.equal(run.status, 0, JSON.stringify(answer) + ': ' + run.stdout);
    assert.equal(run.pulled, true, JSON.stringify(answer) + ' must proceed with the update');
    assert.equal(run.kept, 'keep me\n', 'untracked local file must be preserved');
  }
  // Empty or invalid replies re-prompt instead of cancelling.
  for (const answer of ['\nY\n', 'maybe\ny\n', '\n\nyes\n']) {
    const run = simulate(answer);
    assert.equal(run.pulled, true, JSON.stringify(answer) + ' must re-prompt then proceed: ' + run.stdout);
    assert.match(run.stdout, /Please answer Y or N\./);
  }
  // Explicit no and EOF cancel safely without pulling or losing local files.
  for (const answer of ['N\n', 'n\n', 'no\n']) {
    const run = simulate(answer);
    assert.equal(run.status, 0, run.stdout);
    assert.equal(run.pulled, false);
    assert.equal(run.kept, 'keep me\n');
    assert.match(run.stdout, /Update cancelled/);
  }
  const eof = simulate('');
  assert.equal(eof.pulled, false);
  assert.equal(eof.kept, 'keep me\n');
  assert.match(eof.stdout, /No interactive terminal input available/);
  // Bare dispatch and the Aster-prefix form behave identically.
  assert.equal(simulate('Y\n', { dispatch: true }).pulled, true, 'bare Update dispatch must accept Y');
  assert.equal(simulate('y\n', { prefix: true }).pulled, true, 'Aster Update prefix must accept y');
  // Non-interactive confirmation routes (also the one-time workaround for a
  // device whose installed updater still has the prompt bug).
  const envRun = simulate('', { env: { ASTER_AUTO_PRESERVE_LOCAL: '1' } });
  assert.equal(envRun.pulled, true, 'ASTER_AUTO_PRESERVE_LOCAL=1 must update without prompting');
  assert.equal(envRun.kept, 'keep me\n');
  const flagRun = simulate('', { dispatch: true, args: ['--yes'] });
  assert.equal(flagRun.pulled, true, 'Aster Update --yes must update without prompting');
  assert.equal(flagRun.kept, 'keep me\n');
});


test('maintenance syntax checks discover nested source, service and test modules', () => {
  const checker = fs.readFileSync(path.join(root, 'scripts/check.js'), 'utf8');
  assert.match(checker, /function collectFiles/);
  assert.match(checker, /\['src', 'public', 'scripts', 'test'\]/);
  assert.match(checker, /flatMap\(collectFiles\)/);
  for (const file of ['src/services/identity-profile.js', 'src/services/memory-workspace.js', 'src/services/tool-registry.js']) {
    assert.ok(fs.existsSync(path.join(root, file)), 'expected maintenance-covered source file: ' + file);
  }
});

test('fatal unhandled rejections trigger orderly shutdown with a failing exit status', () => {
  const source = fs.readFileSync(path.join(root, 'src/index.js'), 'utf8');
  assert.match(source, /process\.on\('unhandledRejection'[\s\S]*?shutdownAster\('unhandledRejection', 1\)/);
  assert.match(source, /async function shutdownAster\(signal, exitCode = 0\)/);
  assert.match(source, /memoryStore\.close\(\)/);
  assert.doesNotMatch(source, /process\.exit\(0\)/);
});

test('Companion updater distinguishes runner allocation failures from build failures', () => {
  const updater = fs.readFileSync(path.join(root, 'scripts/update-aster-app.sh'), 'utf8');
  assert.match(updater, /actions\/runs\/\$RUN_ID\/jobs/);
  assert.match(updater, /runner-provisioning failure/);
  assert.match(updater, /runner started the job or build steps ran/);
  assert.match(updater, /No APK was downloaded or installed/);
});

test('Android and Windows Companion release metadata aligns with package.json', () => {
  const packageInfo = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const gradle = fs.readFileSync(path.join(root, 'android-floating/app/build.gradle.kts'), 'utf8');
  const windows = fs.readFileSync(path.join(root, 'windows/Companion.csproj'), 'utf8');
  assert.match(packageInfo.version, /^\d+\.\d+\.\d+(\.\d+)?$/);
  assert.match(gradle, /versionCode = \d+/);
  assert.ok(gradle.includes('versionName = "' + packageInfo.version + '"'));
  assert.ok(windows.includes('<Version>' + packageInfo.version + '</Version>'));
});


test('AI diagnostics report missing opt-ins without displaying the OpenRouter secret', () => {
  const script = path.join(root, 'scripts/aster-ai-diagnostics.js');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-ai-diagnostics-'));
  const envFile = path.join(temp, '.env');
  fs.writeFileSync(envFile, 'AI_PROVIDER=openrouter\nOPENROUTER_API_KEY=private-openrouter-key\nAI_ENABLED=false\nAI_EXTERNAL_PROCESSING_ENABLED=false\n');
  try {
    const result = spawnSync(process.execPath, [script, envFile], { encoding: 'utf8', env: process.env });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /AI_ENABLED: false/);
    assert.match(result.stdout, /AI_EXTERNAL_PROCESSING_ENABLED: false/);
    assert.doesNotMatch(result.stdout, /private-openrouter-key/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('Publicity is a read-only repository exposure audit with secret-safe reporting', () => {
  const audit = fs.readFileSync(path.join(root, 'scripts/aster-publicity.sh'), 'utf8');
  assert.match(audit, /read-only/i);
  assert.match(audit, /gitleaks git/);
  assert.match(audit, /--redact/);
  assert.match(audit, /gh secret list/);
  assert.match(audit, /actions\/artifacts/);
  assert.match(audit, /No credentials are printed/);
  assert.match(audit, /Do NOT change repository visibility/);
  assert.match(fs.readFileSync(path.join(root, 'scripts/aster-command.js'), 'utf8'), /case 'publicity':[\s\S]*?aster-publicity\.sh/);
});
test('Termux supervisor pauses repeated crashes instead of restarting forever', () => {
  const supervisor = fs.readFileSync(path.join(root, 'scripts/aster-supervisor.sh'), 'utf8');
  assert.match(supervisor, /RESTART_WINDOW_SECONDS=600/);
  assert.match(supervisor, /MAX_RESTARTS_IN_WINDOW=5/);
  assert.match(supervisor, /CRASH LOOP/);
  assert.match(supervisor, /restart_count/);
  assert.match(supervisor, /Node exited cleanly without a stop request/);
});

test('conversation handling journals model output before Discord delivery', () => {
  const source = fs.readFileSync(path.join(root, 'src/index.js'), 'utf8');
  const journal = source.indexOf("deliveryStatus: 'pending' });");
  const delivery = source.indexOf("await message.channel.send({ content: output.slice", journal);
  assert.ok(journal >= 0 && delivery > journal);
  assert.match(source, /agentConversationStore\.setMessageStatus\(scope, responseMessageId, 'sent'\)/);
  assert.match(source, /agentConversationStore\.setMessageStatus\(responseScope, responseMessageId, 'failed'\)/);
});

test('health diagnostics report automatic restart counts and crash-loop pauses', () => {
  const health = fs.readFileSync(path.join(root, 'scripts/aster-health.sh'), 'utf8');
  assert.match(health, /restart-history/);
  assert.match(health, /Automatic restarts are paused after repeated crashes/);
  assert.match(health, /automatically restarted Aster/);
});
