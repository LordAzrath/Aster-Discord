'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const { hashToken } = require('../src/services/api-credentials');
const { readMuseCredentials, equalToken, startMuseMcpHttpServer } = require('../src/muse-mcp-http-server');

function fixture(t, enabled = false) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-muse-gateway-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'api-credentials.json');
  const token = 'a'.repeat(64);
  fs.writeFileSync(file, JSON.stringify({ muse: { tokenHash: hashToken(token), scopes: ['read', 'propose'], enabled } }), { mode: 0o600 });
  fs.writeFileSync(path.join(directory, 'api-muse-bootstrap'), token + '\n', { mode: 0o600 });
  return { directory, file, token };
}

async function freePort() {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function rawGet(port, headers = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port, path: '/health', method: 'GET', headers }, response => {
      response.resume();
      response.on('end', () => resolve(response.statusCode));
    });
    request.on('error', reject);
    request.end();
  });
}

test('Muse credentials are read from the protected bootstrap file and default to disabled', t => {
  const { file, token } = fixture(t, false);
  const credentials = readMuseCredentials(file);
  assert.equal(credentials.token, token);
  assert.deepEqual(credentials.scopes, ['read', 'propose']);
  assert.equal(credentials.enabled, false);
});

test('Muse bearer comparison accepts only the exact high-entropy token', () => {
  const token = 'b'.repeat(64);
  assert.equal(equalToken(token, token), true);
  assert.equal(equalToken(token.toUpperCase(), token), true);
  assert.equal(equalToken('c'.repeat(64), token), false);
  assert.equal(equalToken('short', token), false);
  assert.equal(equalToken(null, token), false);
});

test('Muse gateway refuses disabled integration and non-loopback binds', async t => {
  const { file } = fixture(t, false);
  const port = await freePort();
  await assert.rejects(() => startMuseMcpHttpServer({ credentialsFile: file, port }), /disabled/);
  await assert.rejects(() => startMuseMcpHttpServer({ credentialsFile: file, host: '0.0.0.0', port: 8789 }), /127.0.0.1/);
});

test('Muse gateway authenticates every MCP request and honours immediate disable', async t => {
  const { file, token } = fixture(t, true);
  const port = await freePort();
  const gateway = await startMuseMcpHttpServer({ credentialsFile: file, port });
  t.after(() => gateway.close());

  const health = await fetch('http://127.0.0.1:' + port + '/health');
  assert.equal(health.status, 200);
  assert.equal((await health.json()).enabled, true);

  const hostDenied = await rawGet(port, { Host: 'untrusted.example' });
  assert.equal(hostDenied, 403);
  const originDenied = await fetch('http://127.0.0.1:' + port + '/health', { headers: { Origin: 'https://untrusted.example' } });
  assert.equal(originDenied.status, 403);

  const denied = await fetch('http://127.0.0.1:' + port + '/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + 'c'.repeat(64) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
  });
  assert.equal(denied.status, 401);

  const allowed = await fetch('http://127.0.0.1:' + port + '/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} })
  });
  assert.equal(allowed.status, 200);
  const reader = allowed.body.getReader();
  let responseTimeout;
  const firstChunk = await Promise.race([
    reader.read(),
    new Promise((_, reject) => { responseTimeout = setTimeout(() => reject(new Error('Muse tools/list response timed out.')), 5000); })
  ]);
  clearTimeout(responseTimeout);
  await reader.cancel();
  const catalogue = new TextDecoder().decode(firstChunk.value || new Uint8Array());
  assert.match(catalogue, /aster_health/);
  assert.match(catalogue, /aster_code_propose/);

  const current = JSON.parse(fs.readFileSync(file, 'utf8'));
  current.muse.enabled = false;
  fs.writeFileSync(file, JSON.stringify(current), { mode: 0o600 });
  const disabled = await fetch('http://127.0.0.1:' + port + '/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
  });
  assert.equal(disabled.status, 503);
});
