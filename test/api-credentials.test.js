'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ensureApiCredentials } = require('../src/services/api-credentials');

test('API credentials are generated separately for MCP and Companion with restrictive file modes', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-api-credentials-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'data', 'api-credentials.json');
  const first = ensureApiCredentials(file);
  assert.match(first.mcp.token, /^[a-f0-9]{64}$/);
  assert.match(first.companion.token, /^[a-f0-9]{64}$/);
  assert.notEqual(first.mcp.token, first.companion.token);
  assert.deepEqual(first.mcp.scopes, ['read', 'propose']);
  assert.deepEqual(first.companion.scopes, ['read', 'review', 'approve', 'reject']);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
  const second = ensureApiCredentials(file);
  assert.equal(second.mcp.token, first.mcp.token);
  assert.equal(second.companion.token, first.companion.token);
});

test('invalid existing API credentials fail closed rather than silently rotating', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-api-invalid-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'api-credentials.json');
  fs.writeFileSync(file, JSON.stringify({ mcp: { token: 'bad' } }));
  assert.throws(() => ensureApiCredentials(file), /invalid/);
});

test('existing Companion credentials gain review scope without token rotation', (t) => {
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
  assert.equal(migrated.companion.token, original.companion.token);
  assert.ok(migrated.companion.scopes.includes('review'));
  assert.equal(migrated.mcp.token, original.mcp.token);
  assert.equal(migrated.mcp.scopes.includes('review'), false);
});
