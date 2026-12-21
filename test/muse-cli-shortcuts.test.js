'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const CANONICAL = ['status', 'setup', 'on', 'off', 'pair', 'pause', 'resume', 'test', 'revoke'];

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
  assert.deepEqual(saved.mcp, legacy.mcp);
  assert.deepEqual(saved.companion, legacy.companion);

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
  assert.match(android, /58 tools, locked to the paired server/);
});

test('tools surfaces state the 58-tool hybrid truth', () => {
  const { listMuseTools } = require('../src/services/muse-mcp-tools');
  assert.equal(listMuseTools().length, 58);
  for (const file of ['README.md', 'docs/MUSE-BRIDGE.md', 'public/dashboard.html']) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.match(text, /58 tools/, file + ' states 58 tools');
    assert.doesNotMatch(text, /read\/propose-only|secret bearer/, file + ' has no stale scope/secret text');
  }
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  for (const name of ['Pair', 'Pause', 'Resume']) {
    assert.ok(readme.includes('Aster Muse ' + name), 'README lists Aster Muse ' + name);
  }
});
