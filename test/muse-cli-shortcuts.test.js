'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const CANONICAL = ['status', 'setup', 'on', 'off', 'pair', 'pause', 'resume', 'test', 'serve', 'revoke'];

function cli(args, dataDir) {
  return spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'aster-muse.js'), ...args], {
    cwd: ROOT, encoding: 'utf8',
    env: { ...process.env, ASTER_DATA_DIR: dataDir }
  });
}

function legacyCredentials() {
  const hex = 'a'.repeat(64);
  return {
    version: 2,
    mcp: { token: hex, scopes: ['read', 'propose'] },
    rest: { token: 'b'.repeat(64), scopes: ['read', 'propose'] },
    companion: { tokenHash: 'c'.repeat(64), scopes: ['read', 'propose', 'review', 'approve', 'reject'] },
    companionWindows: { tokenHash: 'd'.repeat(64), scopes: ['read', 'review', 'approve', 'reject'] }
    // No muse entry: pre-1.3.6.4 file, Aster not restarted since update.
  };
}

test('Aster Muse On self-heals a pre-1.3.6.4 credentials file', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-muse-cli-'));
  const legacy = legacyCredentials();
  fs.writeFileSync(path.join(dataDir, 'api-credentials.json'), JSON.stringify(legacy, null, 2));

  const on = cli(['on'], dataDir);
  assert.equal(on.status, 0, on.stderr);
  assert.match(on.stdout, /Muse integration enabled/);
  assert.doesNotMatch(on.stdout + on.stderr, /Run Aster Update/);

  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'api-credentials.json'), 'utf8'));
  assert.equal(saved.muse.enabled, true);
  // Tokens are untouched; authority-class scopes are migrated in place.
  assert.equal(saved.mcp.token, legacy.mcp.token);
  assert.equal(saved.companion.tokenHash, legacy.companion.tokenHash);
  for (const scope of ['moderation', 'structure', 'memory', 'code', 'delivery']) {
    assert.ok(saved.mcp.scopes.includes(scope));
    assert.ok(saved.companion.scopes.includes(scope));
  }
  assert.deepEqual(saved.rest.scopes, ['read', 'propose']);

  const status = cli(['status'], dataDir);
  assert.equal(status.status, 0, status.stderr);
  assert.match(status.stdout, /State: not set up/);

  const pair = cli(['pair', '12345678901234567'], dataDir);
  assert.equal(pair.status, 0, pair.stderr);
  assert.match(pair.stdout, /pairing code/);

  const revoke = cli(['revoke'], dataDir);
  assert.equal(revoke.status, 0, revoke.stderr);
  const after = cli(['status'], dataDir);
  assert.match(after.stdout, /State: revoked/);
});

test('Aster Muse CLI works on a fresh install with no credentials file', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-muse-cli-'));
  const on = cli(['on'], dataDir);
  assert.equal(on.status, 0, on.stderr);
  assert.match(on.stdout, /enabled/);
});

test('corrupt credentials are reported and left untouched', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-muse-cli-'));
  const file = path.join(dataDir, 'api-credentials.json');
  fs.writeFileSync(file, '{not json');
  const result = cli(['on'], dataDir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /invalid/);
  assert.doesNotMatch(result.stderr, /Run Aster Update/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{not json');
});

test('unknown Muse subcommand errors with a suggestion', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-muse-cli-'));
  const result = cli(['oj'], dataDir);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Unknown Aster Muse command: oj\. Did you mean "on"\?/);
});

test('Muse shortcuts follow the same rules as every other shortcut', () => {
  const registry = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'aster-command-map.json'), 'utf8'));
  const muse = registry.commands.filter(c => c.command.startsWith('muse'));
  assert.deepEqual(muse.map(c => c.command),
    ['muse', ...CANONICAL.map(name => 'muse-' + name)],
    'registry order is canonical, revoke last');
  for (const entry of muse) {
    assert.ok(entry.synonyms.length >= 5, entry.command + ' has at least five synonyms like other families');
    assert.ok(entry.orientations.length >= 4, entry.command + ' has both word orders');
    for (const synonym of entry.synonyms) assert.match(synonym, /^[a-z0-9]+$/);
  }

  const installer = fs.readFileSync(path.join(ROOT, 'scripts', 'install-termux-shortcuts.sh'), 'utf8');
  const widgetOrder = [...installer.matchAll(/"Muse (\w+):Muse \w+"/g)].map(m => m[1].toLowerCase());
  assert.deepEqual(widgetOrder, CANONICAL.filter(name => name !== 'revoke'),
    'widgets follow canonical order; revoke is command-only');
  for (const helper of ['AsterMuseStatus', 'AsterMuseOn', 'AsterMuseOff']) {
    assert.ok(installer.includes(helper + '()'), helper + ' shell helper exists');
  }

  const bridge = fs.readFileSync(path.join(ROOT, 'android-floating/app/src/main/java/com/aster/floating/TermuxBridge.kt'), 'utf8');
  for (const name of CANONICAL) {
    assert.ok(bridge.includes('"muse-' + name + '"'), 'TermuxBridge allowlists muse-' + name);
    assert.ok(bridge.includes('aster-muse.js ' + name), 'TermuxBridge dispatches muse-' + name);
  }

  const windows = fs.readFileSync(path.join(ROOT, 'windows', 'Program.cs'), 'utf8');
  const buttonOrder = [...windows.matchAll(/Execute\("muse-(\w+)"\)/g)].map(m => m[1]);
  assert.deepEqual(buttonOrder, CANONICAL, 'Windows Companion buttons follow canonical order');

  const android = fs.readFileSync(path.join(ROOT, 'android-floating/app/src/main/java/com/aster/floating/CompanionUi.kt'), 'utf8');
  assert.doesNotMatch(android, /secret bearer/);
  assert.match(android, /60 tools, locked to the paired server/);
});

test('tools surfaces state the 60-tool truth', () => {
  const { listMuseTools } = require('../src/services/muse-mcp-tools');
  assert.equal(listMuseTools().length, 60);
  for (const file of ['README.md', 'docs/MUSE-BRIDGE.md', 'public/dashboard.html']) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.match(text, /60 tools/, file + ' states 60 tools');
    assert.doesNotMatch(text, /read\/propose-only|secret bearer/, file + ' has no stale scope/secret text');
  }
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  for (const name of ['Pair', 'Pause', 'Resume']) {
    assert.ok(readme.includes('Aster Muse ' + name), 'README lists Aster Muse ' + name);
  }
});

test('every registry command works bare inside the Aster directory', () => {
  const registry = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'aster-command-map.json'), 'utf8'));
  const installer = fs.readFileSync(path.join(ROOT, 'scripts', 'install-termux-shortcuts.sh'), 'utf8');
  const bareList = installer.match(/for name in ([^;]+); do/)[1].trim().split(/\s+/);
  const camel = name => name.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join('');
  for (const entry of registry.commands) {
    assert.ok(bareList.includes(camel(entry.command)),
      'bare name ' + camel(entry.command) + ' installed for registry command ' + entry.command);
  }
  // Family heads: `Muse On`, `Memory Status`, `Update App` two-word forms.
  for (const head of ['Muse', 'Memory', 'App', 'Companion', 'Boot', 'Health', 'Notifications']) {
    assert.ok(bareList.includes(head), 'bare family head ' + head + ' installed');
  }
  assert.ok(bareList.indexOf('Muse') < bareList.indexOf('MuseStatus'), 'Muse head precedes Muse subcommands');
  assert.equal(bareList[bareList.indexOf('MuseTest') + 1], 'MuseServe', 'MuseServe installed after MuseTest');
  assert.equal(bareList[bareList.indexOf('MuseServe') + 1], 'MuseRevoke', 'MuseRevoke installed, last in family');
});

test('Aster prefix only cds then runs the bare command; Aster alone only cds', { skip: process.platform === 'win32' && 'Termux bash installer is Android/Linux only; Windows bare shims are registry-generated' }, () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-bare-'));
  const prefix = path.join(home, 'prefix');
  fs.mkdirSync(path.join(prefix, 'bin'), { recursive: true });
  fs.symlinkSync(ROOT, path.join(home, 'Aster'), 'dir');
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-bare-data-'));
  const env = { ...process.env, HOME: home, PREFIX: prefix, ASTER_DATA_DIR: dataDir, ASTER_ROOT: ROOT };
  const install = spawnSync('bash', [path.join(ROOT, 'scripts', 'install-termux-shortcuts.sh')],
    { cwd: ROOT, encoding: 'utf8', env });
  assert.equal(install.status, 0, install.stderr);
  for (const name of ['Muse', 'MuseRevoke', 'Open', 'Update', 'Memory']) {
    assert.ok(fs.existsSync(path.join(prefix, 'bin', name)), 'bare wrapper installed: ' + name);
  }
  const binPath = path.join(prefix, 'bin') + ':' + process.env.PATH;
  const shell = script => spawnSync('bash', ['-c', script],
    { cwd: home, encoding: 'utf8', env: { ...env, PATH: binPath } });

  // Aster alone: cds into the Aster directory and runs nothing else.
  const alone = shell('source "$HOME/.bashrc" >/dev/null 2>&1; Aster; echo "PWD=$PWD"');
  assert.equal(alone.status, 0, alone.stderr);
  assert.match(alone.stdout, new RegExp('PWD=' + ROOT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\n?$'));

  // Bare Muse family inside the Aster directory.
  const bare = shell('cd "$HOME/Aster" && Muse Status; echo "EXIT=$?"');
  assert.match(bare.stdout, /State:/, bare.stdout + bare.stderr);
  assert.match(bare.stdout, /EXIT=0/);
  const bareHead = shell('cd "$HOME/Aster" && Muse; echo "EXIT=$?"');
  assert.match(bareHead.stdout, /State:/);
  const bareTypo = shell('cd "$HOME/Aster" && Muse Oj; echo "EXIT=$?"');
  assert.match(bareTypo.stderr, /Unknown Aster Muse command: Oj\. Did you mean "Aster Muse On"\?/);
  assert.match(bareTypo.stdout, /EXIT=2/);

  // Equivalence: Aster Muse Status === (cd Aster && Muse Status),
  // including exit code and ending cwd.
  const prefixed = shell('source "$HOME/.bashrc" >/dev/null 2>&1; Aster Muse Status; echo "EXIT=$?"; echo "PWD=$PWD"');
  assert.match(prefixed.stdout, /State:/, prefixed.stdout + prefixed.stderr);
  assert.match(prefixed.stdout, /EXIT=0/);
  assert.match(prefixed.stdout, new RegExp('PWD=' + ROOT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  const stateLine = out => (out.match(/State:.*/) || [''])[0];
  assert.equal(stateLine(prefixed.stdout), stateLine(bare.stdout), 'prefixed and bare forms agree');

  // Bare form also resolves from a subdirectory of Aster.
  const sub = shell('mkdir -p "$HOME/Aster/scripts" && cd "$HOME/Aster/scripts" && Muse Status; echo "EXIT=$?"');
  assert.match(sub.stdout, /EXIT=0/, sub.stdout + sub.stderr);
});

test('Companion Tools sections list the Muse family in canonical order', () => {
  const android = fs.readFileSync(path.join(ROOT,
    'android-floating/app/src/main/java/com/aster/floating/CompanionUi.kt'), 'utf8');
  const toolsSection = android.slice(android.indexOf('private fun toolsPage'), android.indexOf('private fun runTool'));
  const androidOrder = [...toolsSection.matchAll(/Triple\("Muse \w+", "muse-(\w+)"/g)].map(m => m[1]);
  assert.deepEqual(androidOrder, CANONICAL, 'Android Tools tab lists Muse family canonically, revoke last');
  for (const name of CANONICAL) {
    assert.ok(android.includes('"muse-' + name + '" -> actions['), 'Android Tools dispatch muse-' + name);
  }
  const bridge = fs.readFileSync(path.join(ROOT,
    'android-floating/app/src/main/java/com/aster/floating/TermuxBridge.kt'), 'utf8');
  for (const id of ['backup', 'model', 'publicity', 'memory-status', 'memory-verify',
    'memory-optimize', 'memory-reindex', 'app-setup', 'boot-setup']) {
    assert.ok(toolsSection.includes('"' + id + '"'), 'Android Tools lists ' + id);
    assert.ok(bridge.includes('"' + id + '"'), 'TermuxBridge allowlists ' + id);
  }

  const windows = fs.readFileSync(path.join(ROOT, 'windows', 'Program.cs'), 'utf8');
  const winTools = windows.slice(windows.indexOf('private void BuildToolsTab'), windows.indexOf('private void BuildDevicesTab'));
  const winOrder = [...winTools.matchAll(/\("Muse \w+","muse-(\w+)"\)/g)].map(m => m[1]);
  assert.deepEqual(winOrder, CANONICAL, 'Windows Tools tab lists Muse family canonically, revoke last');
});
