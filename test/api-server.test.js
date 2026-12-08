'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { startApiServer } = require('../src/api-server');

const MCP_TOKEN = 'a'.repeat(64);
const REST_TOKEN = 'c'.repeat(64);
const COMPANION_TOKEN = 'b'.repeat(64);
const GUILD_ID = '12345678901234567';
const CHANNEL_ID = '23456789012345678';
const MESSAGE_ID = '34567890123456789';

function harness() {
  const calls = [];
  const channel = {
    id: CHANNEL_ID, guildId: GUILD_ID, name: 'general', type: 0, parentId: null,
    permissionsFor: () => ({ has: () => true }),
    isTextBased: () => true
  };
  const guild = {
    id: GUILD_ID, name: 'Allowed server', memberCount: 4, description: 'Test guild',
    channels: { fetch: async () => new Map([[CHANNEL_ID, channel]]) }
  };
  const client = {
    isReady: () => true, user: { tag: 'Aster#0001', id: 'bot-id' }, ws: { ping: 24 },
    guilds: { cache: new Map([[GUILD_ID, guild]]), fetch: async (id) => id === GUILD_ID ? guild : null },
    channels: { fetch: async (id) => id === CHANNEL_ID ? channel : null }
  };
  const discordService = {
    sendMessage: async (value) => { calls.push(['sendMessage', value]); return { id: 'sent-1' }; },
    createThread: async (value) => { calls.push(['createThread', value]); return { threadId: 'thread-1' }; },
    createForumPost: async (value) => { calls.push(['createForumPost', value]); return { threadId: 'forum-1' }; },
    editOwnMessage: async (value) => { calls.push(['editOwnMessage', value]); return { messageId: value.messageId }; },
    deleteOwnMessage: async (value) => { calls.push(['deleteOwnMessage', value]); return { messageId: value.messageId }; }
  };
  const api = startApiServer({
    client, config: { allowedGuildIds: [GUILD_ID], aiProvider: 'mock' }, discordService,
    getActivity: () => [{ source: 'discord', category: 'mention', severity: 'info', content: 'private body', time: '2026-12-08T00:00:00Z' }],
    credentials: {
      mcp: { token: MCP_TOKEN, scopes: ['read', 'propose'] },
      rest: { token: REST_TOKEN, scopes: ['read', 'propose'] },
      companion: { tokenHash: crypto.createHash('sha256').update(COMPANION_TOKEN).digest('hex'), scopes: ['read', 'review', 'approve', 'reject'] }
    },
    port: 0
  });
  return { api, calls };
}

async function setup(t) {
  const h = harness();
  const address = await h.api.ready;
  const base = 'http://127.0.0.1:' + address.port;
  t.after(() => h.api.close());
  return { ...h, base, mcp: { Authorization: 'Bearer ' + MCP_TOKEN }, rest: { Authorization: 'Bearer ' + REST_TOKEN }, companion: { Authorization: 'Bearer ' + COMPANION_TOKEN } };
}

test('API requires a valid scoped bearer credential', async (t) => {
  const { base, mcp } = await setup(t);
  assert.equal((await fetch(base + '/api/v1/health')).status, 401);
  assert.equal((await fetch(base + '/api/v1/health', { headers: mcp })).status, 200);
});

test('API serves OpenAPI and interactive docs without exposing credentials', async (t) => {
  const { base } = await setup(t);
  const schema = await fetch(base + '/openapi.json');
  assert.equal(schema.status, 200);
  const document = await schema.json();
  assert.equal(document.openapi, '3.1.0');
  assert.equal(JSON.stringify(document).includes(MCP_TOKEN), false);
  assert.equal((await fetch(base + '/docs')).status, 200);
  assert.equal((await fetch(base + '/docs/swagger-ui-bundle.js')).status, 200);
});

test('guild and channel reads are restricted to configured allowlists', async (t) => {
  const { base, mcp } = await setup(t);
  const guilds = await fetch(base + '/api/v1/guilds', { headers: mcp });
  assert.deepEqual((await guilds.json()).guilds.map((item) => item.id), [GUILD_ID]);
  assert.equal((await fetch(base + '/api/v1/guilds/99999999999999999', { headers: mcp })).status, 404);
  const channels = await fetch(base + '/api/v1/guilds/' + GUILD_ID + '/channels', { headers: mcp });
  assert.equal((await channels.json()).channels[0].id, CHANNEL_ID);
});

test('activity summaries omit message bodies', async (t) => {
  const { base, mcp } = await setup(t);
  const response = await fetch(base + '/api/v1/activity', { headers: mcp });
  const body = await response.text();
  assert.equal(body.includes('private body'), false);
});

test('MCP can propose a write but only Companion can approve it', async (t) => {
  const { base, mcp, companion, calls } = await setup(t);
  const proposed = await fetch(base + '/api/v1/actions/messages', {
    method: 'POST', headers: { ...mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelId: CHANNEL_ID, content: 'Approved message' })
  });
  assert.equal(proposed.status, 202);
  const action = (await proposed.json()).action;
  assert.equal(calls.length, 0);
  const deniedPending = await fetch(base + '/api/v1/actions/pending', { headers: mcp });
  assert.equal(deniedPending.status, 403);
  const pending = await fetch(base + '/api/v1/actions/pending', { headers: companion });
  assert.equal((await pending.json()).actions[0].id, action.id);
  const denied = await fetch(base + '/api/v1/actions/' + action.id + '/approve', {
    method: 'POST', headers: { ...mcp, 'Content-Type': 'application/json' }, body: '{}'
  });
  assert.equal(denied.status, 403);
  const approved = await fetch(base + '/api/v1/actions/' + action.id + '/approve', {
    method: 'POST', headers: { ...companion, 'Content-Type': 'application/json' }, body: '{}'
  });
  assert.equal(approved.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].content, 'Approved message');
});

test('delete proposals require a second confirmation at approval time', async (t) => {
  const { base, mcp, companion, calls } = await setup(t);
  const proposal = await fetch(base + '/api/v1/actions/messages/' + MESSAGE_ID, {
    method: 'DELETE', headers: { ...mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelId: CHANNEL_ID })
  });
  const id = (await proposal.json()).action.id;
  const denied = await fetch(base + '/api/v1/actions/' + id + '/approve', {
    method: 'POST', headers: { ...companion, 'Content-Type': 'application/json' }, body: '{}'
  });
  assert.equal(denied.status, 400);
  assert.equal(calls.length, 0);
  const approved = await fetch(base + '/api/v1/actions/' + id + '/approve', {
    method: 'POST', headers: { ...companion, 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirmation: 'DELETE ' + MESSAGE_ID })
  });
  assert.equal(approved.status, 200);
  assert.equal(calls[0][0], 'deleteOwnMessage');
});

test('API rejects unexpected Host headers', async (t) => {
  const { base } = await setup(t);
  const response = await new Promise((resolve, reject) => {
    const request = http.get(base + '/openapi.json', { headers: { Host: 'example.com' } }, resolve);
    request.on('error', reject);
  });
  assert.equal(response.statusCode, 403);
  response.resume();
});

test('action audit exposes metadata without proposal message bodies', async (t) => {
  const { base, mcp, companion } = await setup(t);
  await fetch(base + '/api/v1/actions/messages', {
    method: 'POST', headers: { ...mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelId: CHANNEL_ID, content: 'Do not put this in the audit.' })
  });
  const response = await fetch(base + '/api/v1/actions/audit', { headers: companion });
  assert.equal(response.status, 200);
  const body = await response.text();
  assert.match(body, /proposed/);
  assert.equal(body.includes('Do not put this in the audit.'), false);
});

test('REST and MCP use separate proposal credentials while Companion alone can approve', async (t) => {
  const { base, rest, calls } = await setup(t);
  const health = await fetch(base + '/api/v1/health', { headers: rest });
  assert.equal(health.status, 200);
  const proposal = await fetch(base + '/api/v1/actions/messages', {
    method: 'POST', headers: { ...rest, 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelId: CHANNEL_ID, content: 'REST proposal' })
  });
  assert.equal(proposal.status, 202);
  const actionId = (await proposal.json()).action.id;
  const denied = await fetch(base + '/api/v1/actions/' + actionId + '/approve', {
    method: 'POST', headers: { ...rest, 'Content-Type': 'application/json' }, body: '{}'
  });
  assert.equal(denied.status, 403);
  assert.equal(calls.length, 0);
});
