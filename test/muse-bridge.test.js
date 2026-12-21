'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { startApiServer } = require('../src/api-server');
const { startMuseMcpHttpServer } = require('../src/muse-mcp-http-server');
const { createMuseBridge } = require('../src/services/muse-bridge');
const { createToolRegistry } = require('../src/services/tool-registry');
const { createMemoryStore } = require('../src/services/memory-store');
const { createMemoryWorkspace } = require('../src/services/memory-workspace');
const { createCodeWorkspace } = require('../src/services/code-workspace');
const { listMuseTools, resetMuseAgentChatLimiter } = require('../src/services/muse-mcp-tools');
const { createAgentConversationStore } = require('../src/services/agent-conversation-store');

const GUILD_ID = '12345678901234567';
const OTHER_GUILD_ID = '22345678901234567';
const CHANNEL_ID = '23456789012345678';
const OTHER_CHANNEL_ID = '33456789012345678';
const OWNER_ID = '45678901234567890';
const MCP_TOKEN = 'a'.repeat(64);
const COMPANION_TOKEN = 'b'.repeat(64);

function harness() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-muse-bridge-'));
  const calls = [];
  const channel = { id: CHANNEL_ID, guildId: GUILD_ID, name: 'general' };
  const otherChannel = { id: OTHER_CHANNEL_ID, guildId: OTHER_GUILD_ID, name: 'elsewhere' };
  const client = {
    isReady: () => true,
    user: { id: '99999999999999999', tag: 'Aster#0001' },
    guilds: { cache: new Map([[GUILD_ID, { id: GUILD_ID, name: 'Paired' }], [OTHER_GUILD_ID, { id: OTHER_GUILD_ID, name: 'Other' }]]) },
    channels: { cache: new Map([[CHANNEL_ID, channel], [OTHER_CHANNEL_ID, otherChannel]]), fetch: async (id) => client.channels.cache.get(id) || null }
  };
  const discordService = {
    sendMessage: async (input) => { calls.push(['sendMessage', input]); return { id: 'sent-1', channelId: input.channelId, guildId: GUILD_ID }; },
    listAutoModerationRules: async ({ guildId }) => ({ guildId, rules: [{ id: '55555555555555555', name: 'Block scam links', enabled: true }] })
  };
  const agentConversationStore = createAgentConversationStore({});
  const agentRuntime = {
    getStatus: () => ({ chatReady: true }),
    respond: async (input) => {
      calls.push(['agentRespond', { guildId: input.guildId, conversation: input.conversation.length }]);
      return { status: 'complete', text: 'Aster reply', modelInfo: { model: 'test' }, toolCalls: 0, pendingApprovals: [] };
    }
  };
  const memoryStore = createMemoryStore({ root: path.join(root, 'memory'), ownerUserIds: [OWNER_ID] });
  const memoryWorkspace = createMemoryWorkspace({ memoryStore, ownerUserIds: [OWNER_ID], allowedGuildIds: [GUILD_ID], getJoinedGuildIds: () => [GUILD_ID, OTHER_GUILD_ID] });
  const codeWorkspace = createCodeWorkspace({ root: path.join(root, 'code-workspace'), approvalsPath: path.join(root, 'code-approvals.json') });
  const toolRegistry = createToolRegistry({ client, allowedGuildIds: [GUILD_ID], codeWorkspace });
  const credentialsFile = path.join(root, 'api-credentials.json');
  const credentials = {
    mcp: { token: MCP_TOKEN, scopes: ['read', 'propose', 'routine', 'moderation', 'structure', 'memory', 'code', 'delivery'] },
    companion: { tokenHash: crypto.createHash('sha256').update(COMPANION_TOKEN).digest('hex'), scopes: ['read', 'propose', 'routine', 'moderation', 'structure', 'memory', 'code', 'delivery', 'review', 'approve', 'reject'] },
    muse: { tokenHash: crypto.createHash('sha256').update('e'.repeat(64)).digest('hex'), scopes: ['read', 'propose'], enabled: true }
  };
  fs.writeFileSync(credentialsFile, JSON.stringify(credentials), { mode: 0o600 });
  const server = startApiServer({
    client,
    config: { ownerUserIds: [OWNER_ID], authorisedUserIds: [], allowedGuildIds: [], aiProvider: 'mock' },
    discordService,
    agentRuntime,
    agentConversationStore,
    toolRegistry,
    memoryStore,
    memoryWorkspace,
    codeWorkspace,
    port: 0,
    credentials,
    museBridgePath: path.join(root, 'muse-bridge.json'),
    requestLimiterPath: path.join(root, 'request-limiter.json')
  });
  // Hybrid: MCP is served by the separate 8790-style gateway, not the API.
  let gateway = null;
  const ready = (async () => {
    await server.ready;
    gateway = await startMuseMcpHttpServer({ port: 0, credentialsFile, gateway: server.museGateway, bridge: server.museBridge });
    return gateway;
  })();
  return {
    server, calls, root, memoryStore,
    get gateway() { return gateway; },
    async bases() { const started = await ready; return { api: server.url, mcp: started.url }; },
    async close() { if (gateway) await gateway.close(); server.close(); memoryStore.close(); }
  };
}

async function request(base, route, { method = 'GET', token = null, body = null, headers = {} } = {}) {
  const response = await fetch(base + route, {
    method,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
}

async function pair({ api, mcp }) {
  const started = await request(api, '/api/v1/muse/pairing/start', {
    method: 'POST', token: COMPANION_TOKEN, body: { guildId: GUILD_ID }
  });
  assert.equal(started.status, 200);
  assert.match(started.body.code, /^[0-9A-Z]{4}(-[0-9A-Z]{4}){4}$/);
  const redeemed = await request(mcp, '/muse/pair', {
    method: 'POST', body: { code: started.body.code, clientName: 'Muse' }
  });
  assert.equal(redeemed.status, 200);
  assert.match(redeemed.body.token, /^[a-f0-9]{64}$/);
  return redeemed.body.token;
}

function rpc(mcp, token, method, params = {}, id = 1) {
  return request(mcp, '/mcp', {
    method: 'POST', token, body: { jsonrpc: '2.0', id, method, params }
  });
}
function toolText(response) {
  return JSON.parse(response.body.result.content[0].text);
}

test('pairing code is one-time, hashed at rest and issues a revocable credential', async () => {
  const h = harness();
  try {
    const { api: base, mcp } = await h.bases();
    const root = h.root;
    // Unauthenticated MCP is rejected before pairing.
    const denied = await rpc(mcp, 'c'.repeat(64), 'tools/list');
    assert.equal(denied.status, 401);
    // Pairing admin requires the owner Companion credential, not the MCP token.
    const forbidden = await request(base, '/api/v1/muse/pairing/start', { method: 'POST', token: MCP_TOKEN, body: { guildId: GUILD_ID } });
    assert.equal(forbidden.status, 403);

    const started = await request(base, '/api/v1/muse/pairing/start', { method: 'POST', token: COMPANION_TOKEN, body: { guildId: GUILD_ID } });
    assert.equal(started.status, 200);
    const wrong = await request(mcp, '/muse/pair', { method: 'POST', body: { code: '0000-0000-0000-0000-0000' } });
    assert.equal(wrong.status, 401);
    const redeemed = await request(mcp, '/muse/pair', { method: 'POST', body: { code: started.body.code.toLowerCase() } });
    assert.equal(redeemed.status, 200);
    // One-time: the same code cannot be redeemed again.
    const replay = await request(mcp, '/muse/pair', { method: 'POST', body: { code: started.body.code } });
    assert.equal(replay.status, 409);
    // Neither the code nor the credential is stored in plaintext.
    const stored = fs.readFileSync(path.join(root, 'muse-bridge.json'), 'utf8');
    assert.ok(!stored.includes(started.body.code.replaceAll('-', '')));
    assert.ok(!stored.includes(redeemed.body.token));

    const status = await request(base, '/api/v1/muse/status', { token: COMPANION_TOKEN });
    assert.equal(status.body.paired, true);
    assert.equal(status.body.guildId, GUILD_ID);

    const revoked = await request(base, '/api/v1/muse/revoke', { method: 'POST', token: COMPANION_TOKEN, body: {} });
    assert.equal(revoked.body.paired, false);
    const afterRevoke = await rpc(mcp, redeemed.body.token, 'tools/list');
    assert.equal(afterRevoke.status, 401);
  } finally {
    await h.close();
  }
});

test('pairing expires and locks after too many attempts', () => {
  let now = 1000000;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-muse-bridge-unit-'));
  const bridge = createMuseBridge({ storagePath: path.join(root, 'state.json'), now: () => now });
  const first = bridge.startPairing({ guildId: GUILD_ID });
  now += 6 * 60 * 1000;
  assert.throws(() => bridge.redeemPairing({ code: first.code }), /expired/);
  bridge.startPairing({ guildId: GUILD_ID });
  for (let attempt = 0; attempt < 5; attempt += 1) {
    assert.throws(() => bridge.redeemPairing({ code: '0000-0000-0000-0000-0000' }), /incorrect/);
  }
  assert.equal(bridge.status().pairingActive, false);
  // Regenerating invalidates the previous code.
  const second = bridge.startPairing({ guildId: GUILD_ID });
  const third = bridge.startPairing({ guildId: GUILD_ID });
  assert.throws(() => bridge.redeemPairing({ code: second.code }), /incorrect/);
  const issued = bridge.redeemPairing({ code: third.code });
  assert.equal(bridge.authenticate(issued.token).guildId, GUILD_ID);
  assert.equal(bridge.authenticate('d'.repeat(64)), null);
});

test('MCP session: initialize, parity tools/list, guild lock, write audit, pause, idempotency', async () => {
  const h = harness();
  try {
    const { api: base, mcp } = await h.bases();
    const calls = h.calls;
    const token = await pair({ api: base, mcp });

    const initialized = await rpc(mcp, token, 'initialize', {
      protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' }
    });
    assert.equal(initialized.status, 200);
    assert.equal(initialized.body.result.protocolVersion, '2025-06-18');
    assert.equal(initialized.body.result.serverInfo.name, 'aster-muse-bridge');
    assert.ok(initialized.headers.get('mcp-session-id'));

    const listed = await rpc(mcp, token, 'tools/list');
    const names = listed.body.result.tools.map((entry) => entry.name);
    // Parity: every stdio MCP tool Aster's normal AI uses is present.
    const stdioSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'mcp-server.js'), 'utf8');
    const stdioTools = [...stdioSource.matchAll(/'(aster_[a-z_]+)'/g)].map((match) => match[1]);
    for (const name of new Set(stdioTools)) assert.ok(names.includes(name), 'missing parity tool ' + name);
    // Parity completion tools are present too.
    for (const name of ['aster_delivery', 'aster_tasks', 'aster_identity', 'aster_visibility', 'aster_execute_tool', 'aster_preview_action', 'aster_bridge_status']) {
      assert.ok(names.includes(name), 'missing ' + name);
    }
    assert.equal(names.length, listMuseTools().length);

    // Guild listing is filtered to the paired guild.
    const guilds = await rpc(mcp, token, 'tools/call', { name: 'aster_list_guilds', arguments: {} });
    const guildResult = JSON.parse(guilds.body.result.content[0].text);
    assert.deepEqual(guildResult.guilds.map((guild) => guild.id), [GUILD_ID]);

    // Cross-guild targeting is rejected server-side.
    const crossGuild = await rpc(mcp, token, 'tools/call', {
      name: 'aster_list_channels', arguments: { guildId: OTHER_GUILD_ID }
    });
    assert.equal(crossGuild.body.result.isError, true);
    assert.match(crossGuild.body.result.content[0].text, /locked to the paired/);
    const crossChannel = await rpc(mcp, token, 'tools/call', {
      name: 'aster_send_message', arguments: { channelId: OTHER_CHANNEL_ID, content: 'hi' }
    });
    assert.equal(crossChannel.body.result.isError, true);
    assert.equal(calls.length, 0);

    // A write in the paired guild executes and is audited; idempotency dedupes.
    const send = {
      name: 'aster_send_message',
      arguments: { channelId: CHANNEL_ID, content: 'hello from Muse' },
      _meta: { idempotencyKey: 'test-send-1' }
    };
    const sent = await rpc(mcp, token, 'tools/call', send);
    assert.equal(sent.body.result.isError, undefined);
    const resent = await rpc(mcp, token, 'tools/call', send);
    assert.equal(resent.body.result.isError, undefined);
    assert.equal(calls.filter(([name]) => name === 'sendMessage').length, 1);

    const bridgeStatus = await rpc(mcp, token, 'tools/call', { name: 'aster_bridge_status', arguments: {} });
    const statusResult = JSON.parse(bridgeStatus.body.result.content[0].text);
    assert.ok(statusResult.audit.some((entry) => entry.tool === 'aster_send_message' && entry.ok));

    // The read-tool gateway refuses non-read registry tools.
    const backdoor = await rpc(mcp, token, 'tools/call', {
      name: 'aster_execute_read_tool', arguments: { name: 'code.propose', input: { operation: 'create', name: 'x.txt', content: 'x' } }
    });
    assert.equal(backdoor.body.result.isError, true);
    assert.match(backdoor.body.result.content[0].text, /not read-only/);

    // Pause writes: writes blocked, reads still work. Pause all: everything blocked.
    await request(base, '/api/v1/muse/pause', { method: 'POST', token: COMPANION_TOKEN, body: { writes: true } });
    const blockedWrite = await rpc(mcp, token, 'tools/call', {
      name: 'aster_send_message', arguments: { channelId: CHANNEL_ID, content: 'blocked' }
    });
    assert.equal(blockedWrite.body.result.isError, true);
    assert.match(blockedWrite.body.result.content[0].text, /paused/);
    const allowedRead = await rpc(mcp, token, 'tools/call', { name: 'aster_health', arguments: {} });
    assert.equal(allowedRead.body.result.isError, undefined);

    await request(base, '/api/v1/muse/pause', { method: 'POST', token: COMPANION_TOKEN, body: { all: true } });
    const blockedRead = await rpc(mcp, token, 'tools/call', { name: 'aster_health', arguments: {} });
    assert.equal(blockedRead.body.result.isError, true);
  } finally {
    await h.close();
  }
});

test('pairing code presented as bearer credential is promoted once (Muse secure flow)', async () => {
  const h = harness();
  try {
    const { api: base, mcp } = await h.bases();
    const started = await request(base, '/api/v1/muse/pairing/start', { method: 'POST', token: COMPANION_TOKEN, body: { guildId: GUILD_ID } });
    assert.equal(started.status, 200);
    const listed = await rpc(mcp, started.body.code, 'tools/list');
    assert.equal(listed.status, 200);
    assert.ok(listed.body.result.tools.length > 50);
    // Still works on later calls, and the code can no longer be redeemed.
    const health = await rpc(mcp, started.body.code, 'tools/call', { name: 'aster_health', arguments: {} });
    assert.equal(health.body.result.isError, undefined);
    const replay = await request(mcp, '/muse/pair', { method: 'POST', body: { code: started.body.code } });
    assert.equal(replay.status, 409);
    const status = await request(base, '/api/v1/muse/status', { token: COMPANION_TOKEN });
    assert.equal(status.body.paired, true);
    assert.equal(status.body.pairingActive, false);
  } finally {
    await h.close();
  }
});

test('Memory and Code parity via MCP tools/call, with denial cases', async () => {
  const h = harness();
  try {
    const { api, mcp } = await h.bases();
    const token = await pair({ api, mcp });
    const call = (name, args) => rpc(mcp, token, 'tools/call', { name, arguments: args });

    // Memory: create (server scope locked to paired guild), read back, search,
    // update, archive, restore — same fashion as the normal AI.
    const created = await call('aster_manage_memory', {
      action: 'create',
      payload: { scope: 'server', guildId: GUILD_ID, title: 'Muse parity note', body: 'Paired Muse can use Memory.', tags: ['parity'] }
    });
    assert.equal(created.body.result.isError, undefined, created.body.result.content[0].text);
    const record = toolText(created).record;
    assert.ok(record.id);
    assert.equal(String(record.guildId || record.scopeId || GUILD_ID), GUILD_ID);

    const listed = await call('aster_memory_workspace', { operation: 'list_records', scope: 'server', guildId: GUILD_ID, query: 'parity' });
    assert.equal(listed.body.result.isError, undefined, listed.body.result.content[0].text);
    assert.ok(JSON.stringify(toolText(listed)).includes('Muse parity note'));

    const searched = await call('aster_search_server_memory', { guildId: GUILD_ID, query: 'parity' });
    assert.equal(searched.body.result.isError, undefined, searched.body.result.content[0].text);

    const updated = await call('aster_manage_memory', { action: 'update', recordId: record.id, payload: { body: 'Updated by Muse.' } });
    assert.equal(updated.body.result.isError, undefined, updated.body.result.content[0].text);

    const archived = await call('aster_manage_memory', { action: 'delete', recordId: record.id });
    assert.equal(archived.body.result.isError, undefined, archived.body.result.content[0].text);
    const restored = await call('aster_manage_memory', { action: 'restore', recordId: record.id });
    assert.equal(restored.body.result.isError, undefined, restored.body.result.content[0].text);

    const core = await call('aster_get_core_instructions', {});
    assert.equal(core.body.result.isError, undefined, core.body.result.content[0].text);

    // Denial: writing Memory scoped to another guild is locked out.
    const foreignWrite = await call('aster_manage_memory', {
      action: 'create', payload: { scope: 'server', guildId: OTHER_GUILD_ID, title: 'Nope', body: 'Nope' }
    });
    assert.equal(foreignWrite.body.result.isError, true);
    // Denial: Memory for another guild is locked out server-side.
    const foreign = await call('aster_search_server_memory', { guildId: OTHER_GUILD_ID, query: 'parity' });
    assert.equal(foreign.body.result.isError, true);
    assert.match(foreign.body.result.content[0].text, /locked to the paired/);

    // Code workspace: create, list, read, edit, delete — never executed.
    const codeCreate = await call('aster_code_propose', { operation: 'create', name: 'claude-note.txt', content: 'hello code space' });
    assert.equal(codeCreate.body.result.isError, undefined, codeCreate.body.result.content[0].text);
    const codeList = await call('aster_code_files', {});
    assert.ok(JSON.stringify(toolText(codeList)).includes('claude-note.txt'));
    const codeRead = await call('aster_code_files', { name: 'claude-note.txt' });
    assert.ok(JSON.stringify(toolText(codeRead)).includes('hello code space'));
    const codeEdit = await call('aster_code_propose', { operation: 'edit', name: 'claude-note.txt', content: 'edited by Muse' });
    assert.equal(codeEdit.body.result.isError, undefined, codeEdit.body.result.content[0].text);

    // Denial: path traversal out of the Code workspace is blocked.
    const traversal = await call('aster_code_propose', { operation: 'create', name: '../escape.txt', content: 'nope' });
    assert.equal(traversal.body.result.isError, true);
    const traversalRead = await call('aster_code_files', { name: '../../api-credentials.json' });
    assert.equal(traversalRead.body.result.isError, true);

    const codeDelete = await call('aster_code_propose', { operation: 'delete', name: 'claude-note.txt' });
    assert.equal(codeDelete.body.result.isError, undefined, codeDelete.body.result.content[0].text);

    // Denial: unauthenticated calls cannot reach Memory or Code.
    const unauth = await rpc(mcp, 'd'.repeat(64), 'tools/call', { name: 'aster_code_files', arguments: {} });
    assert.equal(unauth.status, 401);
  } finally {
    await h.close();
  }
});


test('agent chat and AutoMod listing work through the gateway; pause blocks chat', async () => {
  resetMuseAgentChatLimiter();
  const h = harness();
  try {
    const { api, mcp } = await h.bases();
    const token = await pair({ api, mcp });
    const call = (name, args) => rpc(mcp, token, 'tools/call', { name, arguments: args });

    const chat = await call('aster_agent_chat', { message: 'hello Aster', sessionId: 'e2e' });
    assert.equal(chat.body.result.isError, undefined, chat.body.result.content[0].text);
    assert.equal(toolText(chat).reply, 'Aster reply');
    const chatAgain = await call('aster_agent_chat', { message: 'again', sessionId: 'e2e' });
    assert.equal(chatAgain.body.result.isError, undefined);
    assert.deepEqual(h.calls.filter(([name]) => name === 'agentRespond').map(([, input]) => input.conversation), [0, 2]);

    const automod = await call('aster_list_automod_rules', {});
    assert.equal(automod.body.result.isError, undefined, automod.body.result.content[0].text);
    assert.equal(toolText(automod).rules[0].name, 'Block scam links');
    const foreign = await call('aster_list_automod_rules', { guildId: OTHER_GUILD_ID });
    assert.equal(foreign.body.result.isError, true);

    // Agent chat is a write: pause-writes blocks it, reads still work.
    await request(api, '/api/v1/muse/pause', { method: 'POST', token: COMPANION_TOKEN, body: { writes: true } });
    const blocked = await call('aster_agent_chat', { message: 'blocked', sessionId: 'e2e' });
    assert.equal(blocked.body.result.isError, true);
    assert.match(blocked.body.result.content[0].text, /paused/);
    const read = await call('aster_list_automod_rules', {});
    assert.equal(read.body.result.isError, undefined);

    // Audit shows agent chat without the message body.
    const status = await call('aster_bridge_status', {});
    const audit = toolText(status).audit;
    assert.ok(audit.some((entry) => entry.tool === 'aster_agent_chat' && entry.ok));
    assert.ok(!JSON.stringify(audit).includes('hello Aster'));
    assert.ok(toolText(status).authDiagnostics);
  } finally {
    resetMuseAgentChatLimiter();
    await h.close();
  }
});
