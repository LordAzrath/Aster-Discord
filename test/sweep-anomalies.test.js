'use strict';

// Regressions from the 2026-12-21 live tool-test sweep anomalies.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { searchWeb, parseDuckDuckGoLite } = require('../src/services/web-research');
const { listMuseTools, resetMuseAgentChatLimiter } = require('../src/services/muse-mcp-tools');

function fakeResponse(body) {
  return {
    status: 200, ok: true,
    headers: { get: (name) => name.toLowerCase() === 'content-type' ? 'text/html' : null },
    body: (async function* () { yield Buffer.from(body); })(),
    text: async () => body
  };
}

test('web search falls back to DuckDuckGo Lite when HTML endpoint returns a bot-check page', async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(String(url));
    if (String(url).includes('html.duckduckgo.com')) return fakeResponse('<html><body>Please complete the captcha</body></html>');
    return fakeResponse('<html><body><a class="result-link" href="//lite.duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fdocs">Example Docs</a><td class="result-snippet">Useful snippet</td></body></html>');
  };
  const result = await searchWeb('example docs', { limit: 3, fetchImpl });
  assert.equal(seen.length, 2);
  assert.equal(result.resultCount, 1);
  assert.equal(result.results[0].url, 'https://example.com/docs');
  assert.equal(result.source, 'DuckDuckGo Lite search');
});

test('web search reports a warning instead of silent empty results', async () => {
  const fetchImpl = async () => fakeResponse('<html><body>no results here</body></html>');
  const result = await searchWeb('obscure query xyz', { fetchImpl });
  assert.equal(result.resultCount, 0);
  assert.match(result.warning, /bot-check|rate-limiting/);
});

test('lite parser extracts titles, urls and snippets', () => {
  const html = '<a class="result-link" href="https://example.org/a">Title A</a><td class="result-snippet">Snippet A</td>';
  const results = parseDuckDuckGoLite(html, 5);
  assert.deepEqual(results, [{ title: 'Title A', url: 'https://example.org/a', snippet: 'Snippet A' }]);
});

test('access control bridge tool is read-only retired status', () => {
  const tool = listMuseTools().find((item) => item.name === 'aster_request_access_control_change');
  assert.ok(tool);
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.match(tool.description, /[Rr]ead-only/);
  assert.deepEqual(tool.inputSchema.required, []);
});

test('agent chat surfaces chatReady=false with reason before sending', async () => {
  resetMuseAgentChatLimiter();
  const { createMuseGateway } = require('../src/services/muse-gateway');
  const bridge = {
    authenticate: () => ({ guildId: '123456789012345678', clientName: 'Muse' }),
    status: () => ({ paired: true, guildId: '123456789012345678', pausedWrites: false, pausedAll: false }),
    recordAudit: () => {}, getIdempotent: () => null, setIdempotent: () => {}
  };
  const gateway = createMuseGateway({
    bridge, client: { guilds: { cache: new Map() }, channels: { cache: new Map() } },
    ownerId: '234567890123456789',
    apiCall: async () => ({}),
    services: {
      agentRuntime: {
        getStatus: () => ({ chatReady: false, chatUnavailableReason: 'OpenRouter has temporarily rate-limited this account.' }),
        respond: async () => { throw new Error('must not be called'); }
      },
      agentConversationStore: { get: () => [], append: () => { throw new Error('must not store'); }, clear: () => {}, setMessageStatus: () => {} }
    },
    searchWeb: async () => ({}), openPage: async () => ({})
  });
  const response = await gateway.handleHttp({
    method: 'POST', authorization: 'Bearer test-token-1234567890',
    body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'aster_agent_chat', arguments: { message: 'hello Aster' } } }
  });
  const text = JSON.stringify(response.body);
  assert.match(text, /Aster chat is not ready/);
  assert.match(text, /rate-limited/);
  assert.match(text, /Message not sent/);
});

test('memory search hit path works for server-scope records', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-memory-search-'));
  try {
    const { createMemoryStore } = require('../src/services/sqlite-memory-store');
    const store = createMemoryStore({ root: dir, ownerUserIds: ['234567890123456789'] });
    const guildId = '123456789012345678';
    store.createRecord({ scope: 'server', guildId, title: 'Aster test note', body: 'Aster bridge verification record', type: 'note' }, '234567890123456789');
    const hits = store.search('Aster', { scope: 'server', guildId });
    assert.equal(hits.length, 1);
    assert.match(hits[0].title, /Aster test note/);
    assert.equal(store.search('zzqqxxyy', { scope: 'server', guildId }).length, 0);
    store.close?.();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
