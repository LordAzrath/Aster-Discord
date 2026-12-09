'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createNativeNotificationBridge } = require('../src/services/native-notification-bridge');

test('notification adapter sends an authenticated local alert without Discord dependencies', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-notify-test-'));
  const tokenPath = path.join(directory, 'token');
  const token = 'a'.repeat(64);
  fs.writeFileSync(tokenPath, token, { mode: 0o600 });
  const received = [];
  let resolveRequest;
  const requestReceived = new Promise(resolve => { resolveRequest = resolve; });
  const server = http.createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      received.push({ method: req.method, url: req.url, authorization: req.headers.authorization, payload: JSON.parse(body) });
      resolveRequest();
      res.writeHead(200);
      res.end('OK');
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const warnings = [];
  const bridge = createNativeNotificationBridge({
    tokenPath,
    port: server.address().port,
    logger: { warn: message => warnings.push(message) }
  });
  assert.equal(bridge.send('Aster test', 'Hello from the adapter', 'event-1'), true);
  let requestTimeout;
  await Promise.race([
    requestReceived,
    new Promise((_, reject) => {
      requestTimeout = setTimeout(() => reject(new Error('Notification request was not received within 2 seconds.')), 2000);
    })
  ]).finally(() => clearTimeout(requestTimeout));
  assert.equal(received.length, 1);
  assert.equal(received[0].method, 'POST');
  assert.equal(received[0].url, '/notify');
  assert.equal(received[0].authorization, 'Bearer ' + token);
  assert.deepEqual(received[0].payload, { title: 'Aster test', body: 'Hello from the adapter', id: 'event-1' });
  assert.deepEqual(warnings, []);
});

test('notification adapter refuses missing, malformed and empty notification inputs', () => {
  const warnings = [];
  const fakeHttp = { request() { throw new Error('HTTP must not be called'); } };
  const logger = { warn: message => warnings.push(message) };
  const missing = createNativeNotificationBridge({ tokenPath: '/definitely/missing/aster-token', httpModule: fakeHttp, logger });
  assert.equal(missing.send('Aster', 'hello'), false);

  const malformed = createNativeNotificationBridge({
    tokenPath: '/unused',
    fileSystem: { readFileSync: () => 'not-a-token' },
    httpModule: fakeHttp,
    logger
  });
  assert.equal(malformed.send('Aster', 'hello'), false);

  const empty = createNativeNotificationBridge({
    tokenPath: '/unused',
    fileSystem: { readFileSync: () => 'b'.repeat(64) },
    httpModule: fakeHttp,
    logger
  });
  assert.equal(empty.send('Aster', '  '), false);
  assert.equal(warnings.length, 3);
});

test('notification adapter reports Companion rejection instead of treating it as delivered', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-notify-reject-'));
  const tokenPath = path.join(directory, 'token');
  fs.writeFileSync(tokenPath, 'c'.repeat(64), { mode: 0o600 });
  const server = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => { res.writeHead(503); res.end('Notifications disabled'); });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); fs.rmSync(directory, { recursive: true, force: true }); });
  const bridge = createNativeNotificationBridge({ tokenPath, port: server.address().port, logger: { warn() {} } });
  assert.equal(await bridge.sendAsync('Aster', 'A real delivery check', 'event-503'), false);
});

test('notification adapter checks the authenticated Companion health endpoint', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-notify-health-'));
  const tokenPath = path.join(directory, 'token');
  fs.writeFileSync(tokenPath, 'd'.repeat(64), { mode: 0o600 });
  const server = http.createServer((req, res) => {
    assert.equal(req.method, 'GET');
    assert.equal(req.url, '/health');
    assert.equal(req.headers.authorization, 'Bearer ' + 'd'.repeat(64));
    res.writeHead(200);
    res.end('ready');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); fs.rmSync(directory, { recursive: true, force: true }); });
  const bridge = createNativeNotificationBridge({ tokenPath, port: server.address().port });
  assert.deepEqual(await bridge.checkHealth(), { connected: true, statusCode: 200, reason: 'ready' });
});
