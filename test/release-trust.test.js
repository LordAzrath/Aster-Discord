'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const workflowNames = fs.readdirSync(path.join(root, '.github/workflows')).filter((name) => name.endsWith('.yml'));
const workflows = Object.fromEntries(workflowNames.map((name) => [name, read('.github/workflows/' + name)]));

test('every GitHub Action is pinned to a full commit SHA with a version comment', () => {
  for (const [name, text] of Object.entries(workflows)) {
    for (const line of text.split('\n')) {
      const match = line.match(/uses:\s*(\S+)/);
      if (!match) continue;
      assert.match(match[1], /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/, `${name}: unpinned action ${match[1]}`);
      assert.match(line, /# v\d/, `${name}: pinned action needs a version comment: ${line.trim()}`);
    }
  }
});

test('only the coordinated publish job can write or publish a release', () => {
  for (const [name, text] of Object.entries(workflows)) {
    if (name !== 'publish-release.yml') {
      assert.doesNotMatch(text, /contents:\s*write/, `${name} must be read-only`);
      assert.doesNotMatch(text, /action-gh-release/, `${name} must not publish releases`);
      assert.doesNotMatch(text, /overwrite_files:\s*true/, `${name} must not overwrite release files`);
    }
  }
  const publish = workflows['publish-release.yml'];
  assert.equal((publish.match(/contents:\s*write/g) || []).length, 1, 'exactly one write grant');
  assert.match(publish, /overwrite_files:\s*false/);
  assert.match(publish, /environment:\s*release/);
  assert.match(publish, /SHA256SUMS\.txt/);
  assert.match(publish, /sbom\.cdx\.json/);
  assert.match(publish, /attest-build-provenance@[0-9a-f]{40}/);
  assert.match(publish, /Aster-Windows-x64-v\$\{RELEASE_VERSION\}\.zip/);
  assert.match(publish, /Aster-Companion-v\$\{RELEASE_VERSION\}\.apk/);
});

test('pull-request Android builds are unsigned and secret-free; signing is release-gated', () => {
  const android = workflows['android-floating.yml'];
  const debugJob = android.slice(android.indexOf('build-debug:'), android.indexOf('build-signed:'));
  assert.match(debugJob, /assembleDebug/);
  assert.doesNotMatch(debugJob, /secrets\./);
  assert.doesNotMatch(debugJob, /assembleRelease/);
  const signedJob = android.slice(android.indexOf('build-signed:'));
  assert.match(signedJob, /environment:\s*release/);
  assert.match(signedJob, /app-release\.apk\.sha256/);
  assert.doesNotMatch(android, /pull_request:[\s\S]*?contents:\s*write/);
});

test('npm ci is used everywhere dependencies are installed', () => {
  const surfaces = [
    ...Object.values(workflows),
    read('README.md'),
    read('scripts/update-aster.sh'),
    read('windows/aster.ps1'),
  ];
  for (const text of surfaces) assert.doesNotMatch(text, /npm(?:\.cmd)? install\b/);
  assert.match(workflows['aster-checks.yml'], /npm ci/);
  assert.match(read('scripts/update-aster.sh'), /report-dependency-changes\.js/);
});

test('Dependabot covers GitHub Actions and npm', () => {
  const dependabot = read('.github/dependabot.yml');
  assert.match(dependabot, /package-ecosystem:\s*"github-actions"/);
  assert.match(dependabot, /package-ecosystem:\s*"npm"/);
});

test('version surfaces all match package.json (single source of truth)', () => {
  const { checkVersionConsistency } = require('../scripts/check-version-consistency');
  const { version, problems } = checkVersionConsistency();
  assert.deepEqual(problems, [], `version drift from ${version}: ${JSON.stringify(problems)}`);
  assert.match(read('scripts/check.js'), /check-version-consistency/);
});

test('Windows installer verifies a versioned asset checksum and docs inspect first', () => {
  const installer = read('scripts/install-windows.ps1');
  assert.match(installer, /Aster-Windows-x64-\$tag\.zip/);
  assert.match(installer, /SHA256SUMS\.txt/);
  assert.match(installer, /Get-FileHash/);
  assert.match(installer, /Refusing to install/);
  for (const doc of [read('README.md'), read('docs/WINDOWS.md')]) {
    assert.doesNotMatch(doc, /irm https:\/\/raw\.githubusercontent\.com[^\n]*\|\s*iex/);
    assert.match(doc, /Get-FileHash/);
    assert.match(doc, /inspect|read it/i);
  }
});

test('Android updater verifies checksum, package, version and signing certificate', () => {
  const updater = read('scripts/update-aster-app.sh');
  assert.match(updater, /apk\.sha256/);
  assert.match(updater, /com\.aster\.floating/);
  assert.match(updater, /versionCode/);
  assert.match(updater, /apksigner verify --print-certs/);
  assert.match(updater, /ASTER_COMPANION_CERT_SHA256/);
  assert.match(updater, /refusing to install/i);
});

test('secret redaction covers tokens, keys, Authorization and structured values', () => {
  const { redactText, redactValue, redactErrorMessage } = require('../src/services/redact');
  const discordToken = 'a'.repeat(24) + '.' + 'b'.repeat(6) + '.' + 'c'.repeat(27);
  const samples = [
    'Authorization: Bearer abcdef1234567890',
    'DISCORD_TOKEN=super-secret-value',
    'key is sk-or-v1-' + 'x'.repeat(32),
    'token ' + discordToken,
    'https://discord.com/api/webhooks/123456789012345678/abcdef-token-value',
    'https://example.test/cb?token=abcdef123456&ok=1',
    '"api_key": "abcdef123456"',
  ];
  for (const sample of samples) {
    const redacted = redactText(sample);
    assert.ok(redacted.includes('[REDACTED]'), sample);
    assert.doesNotMatch(redacted, /super-secret|abcdef123456|sk-or-v1-x|abcdef-token/);
  }
  const structured = redactValue({ ok: 1, discord_token: 'nope', nested: { apiKey: 'nope', note: 'Bearer abcdef1234567890' } });
  assert.equal(structured.ok, 1);
  assert.equal(structured.discord_token, '[REDACTED]');
  assert.equal(structured.nested.apiKey, '[REDACTED]');
  assert.doesNotMatch(structured.nested.note, /abcdef/);
  assert.doesNotMatch(redactErrorMessage(new Error('failed with DISCORD_TOKEN=hunter2hunter2')), /hunter2/);
  // Redaction is wired into log/error surfaces.
  assert.match(read('src/dashboard.js'), /redactText\(raw\)/);
  assert.match(read('src/api-server.js'), /redactText\(value\.error\)/);
  assert.match(read('src/mcp-server.js'), /redactErrorMessage/);
});

test('dashboard URLs are https-only and images are Discord-host-only', () => {
  const { safeHttpsUrl, safeDiscordImageUrl, DISCORD_IMAGE_HOSTS } = require('../src/services/safe-url');
  assert.equal(safeHttpsUrl('https://example.com/x'), 'https://example.com/x');
  for (const bad of ['javascript:alert(1)', 'data:text/html;base64,x', 'http://example.com', '//example.com', 'https://user:pass@example.com', '', null, 42]) {
    assert.equal(safeHttpsUrl(bad), '', String(bad));
  }
  assert.ok(safeDiscordImageUrl('https://cdn.discordapp.com/avatars/1/2.png'));
  assert.equal(safeDiscordImageUrl('https://evil.example.com/x.png'), '');
  assert.equal(safeDiscordImageUrl('https://cdn.discordapp.com.evil.example.com/x.png'), '');
  const client = read('public/dashboard.js');
  assert.match(client, /function safeHttpsUrl/);
  assert.match(client, /function safeImageUrl/);
  assert.doesNotMatch(client, /<img src="'\+esc\((?:e\.image|g\.icon|g\.banner|u\.avatar|u\.banner)\)/);
  const server = read('src/dashboard.js');
  for (const host of DISCORD_IMAGE_HOSTS) assert.ok(server.includes('DISCORD_IMAGE_HOSTS'), host);
  assert.match(server, /img-src 'self' data: " \+ DISCORD_IMAGE_HOSTS/);
});

test('SBOM generation and dependency-change reporting work from the lockfile', () => {
  const { generateSbom } = require('../scripts/generate-sbom');
  const lock = JSON.parse(read('package-lock.json'));
  const pkg = JSON.parse(read('package.json'));
  const sbom = generateSbom(lock, pkg);
  assert.equal(sbom.bomFormat, 'CycloneDX');
  assert.equal(sbom.metadata.component.version, pkg.version);
  assert.ok(sbom.components.length >= 5);
  assert.ok(sbom.components.every((component) => component.name && component.version));

  const { diffDependencies } = require('../scripts/report-dependency-changes');
  const before = { packages: { '': {}, 'node_modules/a': { version: '1.0.0' }, 'node_modules/b': { version: '2.0.0' } } };
  const after = { packages: { '': {}, 'node_modules/a': { version: '1.1.0' }, 'node_modules/c': { version: '3.0.0' } } };
  assert.deepEqual(diffDependencies(before, after), [
    'added c@3.0.0',
    'removed b@2.0.0',
    'updated a 1.0.0 -> 1.1.0',
  ]);
});

test('package metadata and licence status are explicit without inventing a licence', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.match(pkg.repository.url, /LordAzrath\/Aster-Discord/);
  assert.match(pkg.homepage, /LordAzrath\/Aster-Discord/);
  assert.match(pkg.bugs.url, /issues/);
  assert.equal(pkg.license, undefined, 'no licence may be invented');
  assert.match(read('CONTRIBUTING.md'), /no licence file/i);
  assert.match(read('SECURITY.md'), /Supported versions/);
  assert.doesNotMatch(read('SECURITY.md'), /Empty `ALLOWED_USER_IDS` means deny all/);
});
