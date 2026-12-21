'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ensureApiCredentials, hashToken, OWNER_SCOPES, AI_SCOPES } = require('../src/services/api-credentials');

test('API credentials are generated separately for MCP, Muse and Companion with restrictive file modes', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-api-credentials-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'data', 'api-credentials.json');
  const first = ensureApiCredentials(file);
  assert.match(first.mcp.token, /^[a-f0-9]{64}$/);
  assert.match(first.rest.token, /^[a-f0-9]{64}$/);
  assert.notEqual(first.rest.token, first.mcp.token);
  assert.deepEqual(first.rest.scopes, ['read', 'propose']);
  assert.match(first.companion.tokenHash, /^[a-f0-9]{64}$/);
  const bootstrapFile = path.join(directory, 'data', 'api-companion-bootstrap');
  const bootstrapToken = fs.readFileSync(bootstrapFile, 'utf8').trim();
  assert.match(bootstrapToken, /^[a-f0-9]{64}$/);
  assert.equal(hashToken(bootstrapToken), first.companion.tokenHash);
  assert.equal(fs.readFileSync(file, 'utf8').includes(bootstrapToken), false);
  assert.notEqual(first.mcp.token, bootstrapToken);
  assert.deepEqual(first.mcp.scopes, [...AI_SCOPES]);
  assert.deepEqual(first.companion.scopes, [...OWNER_SCOPES]);
  assert.match(first.muse.tokenHash, /^[a-f0-9]{64}$/);
  assert.deepEqual(first.muse.scopes, ['read', 'propose']);
  assert.equal(first.muse.enabled, false);
  // No reusable Muse token is written to disk: pairing issues the credential.
  assert.equal(fs.existsSync(path.join(directory, 'data', 'api-muse-bootstrap')), false);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(fs.statSync(bootstrapFile).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
  }
  const second = ensureApiCredentials(file);
  assert.equal(second.mcp.token, first.mcp.token);
  assert.equal(second.rest.token, first.rest.token);
  assert.equal(second.companion.tokenHash, first.companion.tokenHash);
  assert.equal(second.muse.tokenHash, first.muse.tokenHash);
});

test('invalid existing API credentials fail closed rather than silently rotating', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-api-invalid-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'api-credentials.json');
  fs.writeFileSync(file, JSON.stringify({ mcp: { token: 'bad' } }));
  assert.throws(() => ensureApiCredentials(file), /invalid/);
});

test('existing Companion credentials gain review and proposal scopes without token rotation', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-api-migrate-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'api-credentials.json');
  const original = {
    version: 1,
    mcp: { token: 'd'.repeat(64), scopes: ['read', 'propose'] },
    companion: { token: 'e'.repeat(64), scopes: ['read', 'approve', 'reject'] }
  };
  fs.writeFileSync(file, JSON.stringify(original), { mode: 0o600 });
  const migrated = ensureApiCredentials(file);
  assert.equal(migrated.companion.token, undefined);
  assert.equal(migrated.companion.tokenHash, hashToken(original.companion.token));
  assert.equal(fs.readFileSync(path.join(directory, 'api-companion-bootstrap'), 'utf8').trim(), original.companion.token);
  assert.ok(migrated.companion.scopes.includes('review'));
  assert.ok(migrated.companion.scopes.includes('propose'));
  assert.equal(migrated.mcp.token, original.mcp.token);
  assert.match(migrated.rest.token, /^[a-f0-9]{64}$/);
  assert.deepEqual(migrated.rest.scopes, ['read', 'propose']);
  assert.equal(migrated.mcp.scopes.includes('review'), false);
  for (const scope of ['moderation', 'structure', 'memory', 'code', 'delivery']) {
    assert.ok(migrated.mcp.scopes.includes(scope), 'mcp gains ' + scope);
    assert.ok(migrated.companion.scopes.includes(scope), 'companion gains ' + scope);
    assert.equal(migrated.rest.scopes.includes(scope), false, 'generic rest must not gain ' + scope);
  }
  assert.ok(migrated.companionWindows.scopes.includes('propose'));
});
