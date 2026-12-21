'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { hashToken } = require('../src/services/api-credentials');
const { createMuseBridge } = require('../src/services/muse-bridge');
const { readMuseCredentials, startMuseMcpHttpServer } = require('../src/muse-mcp-http-server');

const GUILD_ID = '12345678901234567';

function fixture(t, enabled = false) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-muse-gateway-'));
  // No rmSync after-hook here: the gateway test must close the server
  // (and its limiter SQLite file) before deleting the directory, or
  // Windows fails the cleanup with EBUSY on the still-open database.
  const cleanup = () => fs.rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  const file = path.join(directory, 'api-credentials.json');
  fs.writeFileSync(file, JSON.stringify({ muse: { tokenHash: hashToken('a'.repeat(64)), scopes: ['read', 'propose'], enabled } }), { mode: 0o600 });
  const bridge = createMuseBridge({ storagePath: path.join(directory, 'muse-bridge.json') });
  const gateway = {
    handleHttp: async ({ authorization, body }) => {
      const token = /^Bearer\s+(.+)$/.exec(String(authorization || ''))?.[1];
      if (!token || !bridge.authenticate(token)) {
        return { status: 401, headers: { 'WWW-Authenticate': 'Bearer realm="aster-muse-bridge"' }, body: { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Pair first.' } } };
      }
      return { status: 200, headers: {}, body: { jsonrpc: '2.0', id: body?.id ?? null, result: { tools: [] } } };
    }
  };
  return { directory, file, bridge, gateway, cleanup };
}

async function rawGet(port, headers = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port, path: '/health', method: 'GET', headers }, response => {
      response.resume();
      response.on('end', () => resolve(response.statusCode));
    });
    request.setTimeout(10000, () => request.destroy(new Error('rawGet timed out')));
    request.on('error', reject);
    request.end();
  });
}

test('Muse enable switch is read from api-credentials and defaults to disabled', t => {
  const { file, cleanup } = fixture(t, false);
  t.after(cleanup);
  const credentials = readMuseCredentials(file);
  assert.deepEqual(credentials.scopes, ['read', 'propose']);
  assert.equal(credentials.enabled, false);
  assert.equal(credentials.token, undefined);
});

test('Muse gateway refuses disabled integration and non-loopback binds', async t => {
  const { file, bridge, gateway, cleanup } = fixture(t, false);
  t.after(cleanup);
  await assert.rejects(() => startMuseMcpHttpServer({ credentialsFile: file, port: 0, bridge, gateway }), /disabled/);
  await assert.rejects(() => startMuseMcpHttpServer({ credentialsFile: file, host: '0.0.0.0', port: 0, bridge, gateway }), /127.0.0.1/);
});

test('Muse gateway pairs via one-time code, rejects unauthenticated requests and honours immediate disable', async t => {
  const { file, bridge, gateway, cleanup } = fixture(t, true);
  const server = await startMuseMcpHttpServer({ credentialsFile: file, port: 0, bridge, gateway });
  t.after(async () => { await server.close(); cleanup(); });
  const base = server.url;

  const health = await fetch(base + '/health', { signal: AbortSignal.timeout(10000) });
  assert.equal(health.status, 200);
  const healthBody = await health.json();
  assert.equal(healthBody.enabled, true);
  assert.equal(healthBody.paired, false);

  const hostDenied = await rawGet(server.port, { Host: 'untrusted.example' });
  assert.equal(hostDenied, 403);
  const originDenied = await fetch(base + '/health', { headers: { Origin: 'https://untrusted.example' }, signal: AbortSignal.timeout(10000) });
  assert.equal(originDenied.status, 403);
  await originDenied.text();

  const denied = await fetch(base + '/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + 'c'.repeat(64) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    signal: AbortSignal.timeout(10000)
  });
  assert.equal(denied.status, 401);
  await denied.text();

  const pairing = bridge.startPairing({ guildId: GUILD_ID });
  const redeemed = await fetch(base + '/muse/pair', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: pairing.code }),
    signal: AbortSignal.timeout(10000)
  });
  assert.equal(redeemed.status, 200);
  const { token } = await redeemed.json();
  assert.match(token, /^[a-f0-9]{64}$/);

  const allowed = await fetch(base + '/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    signal: AbortSignal.timeout(10000)
  });
  assert.equal(allowed.status, 200);
  await allowed.text();

  const current = JSON.parse(fs.readFileSync(file, 'utf8'));
  current.muse.enabled = false;
  fs.writeFileSync(file, JSON.stringify(current), { mode: 0o600 });
  const disabled = await fetch(base + '/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} }),
    signal: AbortSignal.timeout(10000)
  });
  assert.equal(disabled.status, 503);
  await disabled.text();
});
