'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createMcpApiClient, validateLocalApiUrl } = require('../src/services/mcp-api-client');

const token = 'a'.repeat(64);

test('MCP API client accepts only a local IPv4 loopback URL', () => {
  assert.equal(validateLocalApiUrl('http://127.0.0.1:8788'), 'http://127.0.0.1:8788');
  for (const url of [
    'https://127.0.0.1:8788', 'http://localhost:8788', 'http://127.0.0.2:8788',
    'http://192.168.1.2:8788', 'http://127.0.0.1.evil.test:8788',
    'http://user:pass@127.0.0.1:8788', 'http://127.0.0.1:8788/path'
  ]) assert.throws(() => validateLocalApiUrl(url), /local/);
});

test('MCP API client sends scoped bearer auth and JSON bodies only to v1 routes', async () => {
  let request;
  const api = createMcpApiClient({
    baseUrl: 'http://127.0.0.1:8788',
    token,
    fetchImpl: async (url, options) => {
      request = { url, options };
      return new Response(JSON.stringify({ action: { status: 'pending' } }), {
        status: 202, headers: { 'content-type': 'application/json' }
      });
    }
  });
  const result = await api('POST', '/api/v1/actions/messages', { channelId: '123', content: 'Hello' });
  assert.equal(result.action.status, 'pending');
  assert.equal(request.options.headers.Authorization, 'Bearer ' + token);
  assert.equal(request.options.headers['Content-Type'], 'application/json');
  assert.equal(request.url, 'http://127.0.0.1:8788/api/v1/actions/messages');
  await assert.rejects(() => api('GET', 'https://example.com/steal'), /v1 routes/);
  await assert.rejects(() => api('GET', '/api/v1/../../etc/passwd'), /escaped|v1 routes/);
});

test('MCP API client bounds response size from both headers and streamed bytes', async () => {
  const oversizedHeader = createMcpApiClient({
    token, maxResponseBytes: 1024,
    fetchImpl: async () => new Response('{}', { headers: { 'content-length': '2048' } })
  });
  await assert.rejects(() => oversizedHeader('GET', '/api/v1/health'), /size limit/);

  const oversizedBody = createMcpApiClient({
    token, maxResponseBytes: 1024,
    fetchImpl: async () => new Response('x'.repeat(2048))
  });
  await assert.rejects(() => oversizedBody('GET', '/api/v1/health'), /size limit/);
});

test('MCP API client reports bounded timeout and safe connection errors', async () => {
  const timeout = createMcpApiClient({
    token, timeoutMs: 100,
    fetchImpl: async (_url, options) => {
      await new Promise((resolve, reject) => {
        // Keep the test process alive while AbortSignal.timeout's unref timer runs.
        const keepAlive = setTimeout(() => reject(new Error('Timeout signal did not fire.')), 500);
        options.signal.addEventListener('abort', () => {
          clearTimeout(keepAlive);
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        }, { once: true });
      });
    }
  });
  await assert.rejects(() => timeout('GET', '/api/v1/health'), /timed out after 100 ms/);

  const offline = createMcpApiClient({ token, fetchImpl: async () => { throw new Error('sensitive transport details'); } });
  await assert.rejects(() => offline('GET', '/api/v1/health'), /Check that Aster is running/);
});

test('MCP API client handles structured API errors without exposing raw response data', async () => {
  const api = createMcpApiClient({
    token,
    fetchImpl: async () => new Response(JSON.stringify({ error: 'Guild is not allowlisted.' }), { status: 404 })
  });
  await assert.rejects(() => api('GET', '/api/v1/guilds/12345678901234567'), /not allowlisted/);
});
