'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startDashboard } = require('../src/dashboard');
const { createEventEngine } = require('../src/services/event-engine');
const { createMemoryStore } = require('../src/services/memory-store');
const { createMemoryWorkspace } = require('../src/services/memory-workspace');
const { createContextAssembler } = require('../src/services/context-assembler');
const { createAgentRuntime } = require('../src/services/agent-runtime');
const { createAgentConversationStore } = require('../src/services/agent-conversation-store');
const { createIdentityProfile } = require('../src/services/identity-profile');
const { createConvenienceKit } = require('../src/services/convenience-kit');

function makeHarness() {
  const sent = [];
  const deleted = [];
  const target = { id: '32345678901234567', author: { id: 'bot-id' }, delete: async () => deleted.push(true) };
  const channel = {
    id: '22345678901234567',
    guildId: '12345678901234567',
    isThread: () => false,
    isTextBased: () => true,
    isSendable: () => true,
    permissionsFor: () => ({ has: () => true, toArray: () => ['ViewChannel', 'SendMessages'], bitfield: { toString: () => '3' } }),
    permissionOverwrites: { cache: new Map() },
    messages: {
      fetch: async (id) => {
        if (id && typeof id === 'object') return new Map([['history-1', {
          id: 'history-1', author: { username: 'Tester', bot: false }, content: 'Recent Discord message',
          createdTimestamp: Date.now(), attachments: new Map()
        }]]);
        if (id !== target.id) throw new Error('Unknown message');
        return target;
      }
    },
    send: async (payload) => {
      sent.push(payload);
      return { id: 'sent-' + sent.length };
    }
  };
  const blockedChannel = { ...channel, id: '22345678901234568', guildId: '12345678901234568' };
  const role = { id: 'role-1', name: 'Test role', hexColor: '#123456', position: 1, hoist: false, mentionable: false, managed: false, permissions: { bitfield: { toString: () => '1' }, toArray: () => ['ViewChannel'] } };
  const testUser = { id: '12345678901234567', username: 'testuser', globalName: 'Test User', tag: 'testuser#0001', bot: false, system: false, createdAt: new Date('2020-01-01T00:00:00Z'), displayAvatarURL: () => 'https://cdn.example/avatar.png', bannerURL: () => null, flags: { toArray: () => [] } };
  const member = { user: testUser, nickname: 'Tester Nick', displayName: 'Tester Nick', joinedAt: new Date('2024-01-01T00:00:00Z'), premiumSince: null, roles: { cache: new Map([['role-1', role]]) }, permissions: { toArray: () => ['ViewChannel'] }, communicationDisabledUntil: null, displayAvatarURL: () => 'https://cdn.example/member.png' };
  const guild = {
    id: '12345678901234567', name: 'Allowed Test Server', description: 'Test server description',
    iconURL: () => 'https://cdn.example/server.png', bannerURL: () => null, splashURL: () => null,
    ownerId: '12345678901234567', memberCount: 3, preferredLocale: 'en-GB', verificationLevel: 1, explicitContentFilter: 1, mfaLevel: 0, premiumTier: 1, premiumSubscriptionCount: 2, vanityURLCode: null,
    fetchOwner: async () => ({ user: testUser }),
    channels: { cache: new Map([[channel.id, channel]]), fetch: async () => new Map([[channel.id, channel]]) },
    roles: { cache: new Map([['role-1', role]]), fetch: async () => new Map([['role-1', role]]) },
    members: { fetchMe: async () => ({ permissions: { toArray: () => ['ViewChannel'], bitfield: { toString: () => '1' } } }), fetch: async (id) => { if (id !== testUser.id) throw new Error('Unknown member'); return member; } }
  };
  const client = {
    guilds: { cache: new Map([[guild.id, guild]]), fetch: async (id) => id === guild.id ? guild : null },
    channels: {
      fetch: async (id) => id === channel.id ? channel : id === blockedChannel.id ? blockedChannel : null
    },
    isReady: () => true,
    user: { tag: 'Aster#0001', id: 'bot-id' },
    ws: { ping: 42 }
  };
  const config = { allowedGuildIds: ['12345678901234567'], authorisedUserIds: ['12345678901234567'], ownerUserIds: ['12345678901234567'], aiProvider: 'mock' };
  const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-dashboard-test-'));
  const logDir = path.join(testDir, 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  fs.writeFileSync(path.join(logDir, 'aster.log'), 'Aster started\\nDISCORD_TOKEN=super-secret-value\\n');
  const companionTokenPath = path.join(testDir, '.aster-notify-token');
  fs.writeFileSync(companionTokenPath, 'f'.repeat(64), { mode: 0o600 });
  const ownerUserIds = ['12345678901234567'];
  const memoryStore = createMemoryStore({ root: path.join(testDir, 'Memory'), ownerUserIds });
  const agentRuntime = createAgentRuntime({ contextAssembler: createContextAssembler({ memoryStore }), ownerUserIds });
  const agentConversationStore = createAgentConversationStore();
  const identityProfile = createIdentityProfile({ ownerUserIds, creatorUserIds: ownerUserIds, storage: memoryStore });
  const memoryWorkspace = createMemoryWorkspace({ memoryStore, ownerUserIds, allowedGuildIds: config.allowedGuildIds });
  const convenienceKit = createConvenienceKit({ ownerUserIds, storage: memoryStore });
  const approvalBroker = { getAudit: () => [{ id: 'audit-1', type: 'send_message', status: 'completed', targetId: '22345678901234567', at: '2026-12-10T00:00:00.000Z' }] };
  const eventEngine = createEventEngine();
  eventEngine.publish({ id: 'event-test-1', source: 'runtime', category: 'error', severity: 'error', title: 'Test error', body: 'A safe diagnostic event.' });
  const dashboard = startDashboard({
    client,
    config,
    eventEngine,
    notificationSettingsPath: path.join(testDir, 'notification-settings.json'),
    companionTokenPath,
    getNotificationHealth: async () => ({ connected: true, reason: 'ready' }),
    accessFilePath: path.join(testDir, 'access-control.json'),
    logDirectory: logDir,
    getActivity: () => [{ id: 'message-1', content: 'hello', alert: true }],
    memoryStore, memoryWorkspace, agentRuntime, agentConversationStore, identityProfile, convenienceKit, approvalBroker,
    port: 0
  });
  return { dashboard, sent, deleted, testDir, eventEngine, agentConversationStore, identityProfile, memoryStore, memoryWorkspace, convenienceKit };
}

async function setup(t) {
  const harness = makeHarness();
  const address = await harness.dashboard.ready;
  const base = 'http://127.0.0.1:' + address.port;
  const page = await fetch(base);
  assert.equal(page.status, 200);
  const html = await page.text();
  const token = html.match(/name="aster-dashboard-token" content="([^"]+)"/)?.[1];
  assert.ok(token, 'dashboard page should provide a per-run session token');
  t.after(() => { harness.dashboard.close(); harness.memoryStore.close(); fs.rmSync(harness.testDir, { recursive: true, force: true }); });
  return { ...harness, base, token };
}


test('private dashboard chat prepares context locally without model calls', async (t) => {
  const { base, token, agentConversationStore } = await setup(t);
  const headers = { Authorization: 'Bearer ' + token };
  const status = await fetch(base + '/api/agent/status', { headers });
  assert.equal(status.status, 200);
  assert.equal((await status.json()).runtime.modelCallsEnabled, false);

  const sent = await fetch(base + '/api/agent/chat', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ message: 'Help me organise my RP ideas.' })
  });
  assert.equal(sent.status, 200);
  const result = await sent.json();
  assert.equal(result.status, 'disabled');
  assert.equal(result.reply, null);
  assert.match(result.message, /No model request was made/);
  assert.equal(agentConversationStore.get({ userId: '12345678901234567', channelId: 'companion' }).length, 1);

  const cleared = await fetch(base + '/api/agent/clear', {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', Origin: base }, body: '{}'
  });
  assert.equal(cleared.status, 200);
  assert.equal(agentConversationStore.get({ userId: '12345678901234567', channelId: 'companion' }).length, 0);
});

test('dashboard exposes owner-authenticated activity mode controls', async (t) => {
  const { base, token } = await setup(t);
  const headers = { Authorization: 'Bearer ' + token };
  const status = await fetch(base + '/api/identity/status', { headers });
  assert.equal(status.status, 200);
  assert.equal((await status.json()).identity.mode, 'balanced');
  const changed = await fetch(base + '/api/identity/mode', {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ mode: 'quiet' })
  });
  assert.equal(changed.status, 200);
  assert.equal((await changed.json()).identity.mode, 'quiet');
  const personable = await fetch(base + '/api/identity/mode', {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify({ mode: 'personable' })
  });
  assert.equal(personable.status, 200);
  assert.equal((await personable.json()).identity.mode, 'personable');
  const unauthorised = await fetch(base + '/api/identity/mode', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ mode: 'creative' })
  });
  assert.equal(unauthorised.status, 401);
});

test('private dashboard chat rejects unauthenticated requests', async (t) => {
  const { base } = await setup(t);
  const response = await fetch(base + '/api/agent/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'hello' })
  });
  assert.equal(response.status, 401);
});

test('Companion polling requires its shared token and acknowledges queued events', async (t) => {
  const { base, eventEngine } = await setup(t);
  const companionToken = 'f'.repeat(64);
  const unauthorised = await fetch(base + '/api/companion/events');
  assert.equal(unauthorised.status, 401);

  const headers = { Authorization: 'Bearer ' + companionToken };
  const polled = await fetch(base + '/api/companion/events', { headers });
  assert.equal(polled.status, 200);
  const payload = await polled.json();
  assert.equal(payload.events.length, 1);
  assert.equal(payload.events[0].id, 'event-test-1');
  assert.equal(payload.pollIntervalMs, 5000);

  const ack = await fetch(base + '/api/companion/ack', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: ['event-test-1'] })
  });
  assert.equal(ack.status, 200);
  assert.equal((await ack.json()).delivered, 1);
  assert.equal(eventEngine.getPendingNotifications().length, 0);

  const health = await fetch(base + '/api/companion/health', { headers });
  assert.equal((await health.json()).connected, true);
});

test('Companion polling rejects malformed acknowledgement payloads', async (t) => {
  const { base } = await setup(t);
  const response = await fetch(base + '/api/companion/ack', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + 'f'.repeat(64), 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: ['valid', 12] })
  });
  assert.equal(response.status, 400);
});

test('dashboard serves its UI only on loopback hostnames', async (t) => {
  const { base } = await setup(t);
  const response = await new Promise((resolve, reject) => {
    const request = http.get(base, { headers: { Host: 'example.com' } }, resolve);
    request.on('error', reject);
  });
  assert.equal(response.statusCode, 403);
  response.resume();
});

test('dashboard API requires its per-run bearer token', async (t) => {
  const { base } = await setup(t);
  const response = await fetch(base + '/api/state');
  assert.equal(response.status, 401);
});

test('dashboard state exposes all joined guild channels', async (t) => {
  const { base, token } = await setup(t);
  const response = await fetch(base + '/api/state', {
    headers: { Authorization: 'Bearer ' + token }
  });
  assert.equal(response.status, 200);
  const state = await response.json();
  assert.equal(state.status, 'online');
  assert.equal(state.latency, 42);
  assert.equal(state.channels.length, 1);
  assert.equal(state.channels[0].guildId, '12345678901234567');
  assert.equal(state.activity[0].alert, true);
});

test('dashboard sends only to joined channels and suppresses mentions', async (t) => {
  const { base, token, sent } = await setup(t);
  const blocked = await fetch(base + '/api/send', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ channelId: '22345678901234568', content: 'nope' })
  });
  assert.equal(blocked.status, 403);

  const allowed = await fetch(base + '/api/send', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ channelId: '22345678901234567', content: '@everyone hello' })
  });
  assert.equal(allowed.status, 200);
  assert.deepEqual(sent[0].allowedMentions, { parse: [] });
});

test('dashboard replies to the selected message without pinging its author', async (t) => {
  const { base, token, sent } = await setup(t);
  const response = await fetch(base + '/api/reply', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ channelId: '22345678901234567', messageId: '32345678901234567', content: 'A reply' })
  });
  assert.equal(response.status, 200);
  assert.deepEqual(sent[0].reply, { messageReference: '32345678901234567' });
  assert.deepEqual(sent[0].allowedMentions, { parse: [], repliedUser: false });
});

test('dashboard rejects a cross-origin message action', async (t) => {
  const { base, token } = await setup(t);
  const response = await fetch(base + '/api/send', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Origin: 'http://attacker.invalid' },
    body: JSON.stringify({ channelId: '22345678901234567', content: 'nope' })
  });
  assert.equal(response.status, 403);
});

test('dashboard serves separate static assets with a strict content policy', async (t) => {
  const { base, token } = await setup(t);
  const page = await fetch(base);
  const html = await page.text();
  assert.match(page.headers.get('content-security-policy') || '', /script-src 'self'/);
  assert.match(html, /src="\/dashboard\.js" defer/);
  assert.match(html, /href="\/dashboard\.css"/);

  const [script, style] = await Promise.all([
    fetch(base + '/dashboard.js', { headers: { Authorization: 'Bearer ' + token } }),
    fetch(base + '/dashboard.css')
  ]);
  assert.equal(script.status, 200);
  assert.equal(style.status, 200);
  assert.match(script.headers.get('content-type') || '', /javascript/);
  assert.match(style.headers.get('content-type') || '', /text\/css/);
  const scriptText = await script.text();
  const styleText = await style.text();
  assert.match(scriptText, /installAsterNavigation/);
  assert.match(scriptText, /data-aster-view/);
  assert.match(scriptText, /activate\('overview'\)/);
  assert.match(styleText, /\.aster-navigation/);
  assert.match(styleText, /\.aster-view-heading/);
  assert.match(styleText, /\.layout main,\.layout aside\{display:grid/);
  assert.doesNotMatch(styleText, /\.layout main,\.layout aside\{display:contents/);
});

test('diagnostics export contains operational metrics but no private content or identifiers', async (t) => {
  const { base, token } = await setup(t);
  const response = await fetch(base + '/api/diagnostics', {
    headers: { Authorization: 'Bearer ' + token }
  });
  assert.equal(response.status, 200);
  const report = await response.json();
  assert.equal(report.application.aiEnabled, false);
  assert.equal(report.application.persistentMemoryEnabled, false);
  assert.equal(report.discord.status, 'online');
  assert.equal(report.discord.gatewayLatencyMs, 42);
  assert.equal(report.privacy.includesMessageContent, false);
  assert.equal(report.privacy.includesDiscordUserIds, false);
  assert.equal(report.privacy.includesChannelIds, false);
  assert.equal(report.privacy.includesCredentials, false);
  assert.equal(JSON.stringify(report).includes('12345678901234567'), false);
  assert.equal(JSON.stringify(report).includes('Recent Discord message'), false);
});

test('server explorer returns metadata for joined servers, roles and channel permissions', async (t) => {
  const { base, token } = await setup(t);
  const response = await fetch(base + '/api/server?guildId=12345678901234567', { headers: { Authorization: 'Bearer ' + token } });
  assert.equal(response.status, 200);
  const server = await response.json();
  assert.equal(server.description, 'Test server description');
  assert.equal(server.roles[0].name, 'Test role');
  assert.equal(server.channels[0].id, '22345678901234567');
  assert.ok(server.channels[0].permissions.includes('ViewChannel'));
});

test('member lookup accepts numeric Discord snowflakes and rejects malformed IDs', async (t) => {
  const { base, token } = await setup(t);
  const valid = await fetch(base + '/api/member?guildId=12345678901234567&userId=12345678901234567', { headers: { Authorization: 'Bearer ' + token } });
  assert.equal(valid.status, 200);
  const member = await valid.json();
  assert.equal(member.username, 'testuser');
  assert.equal(member.nickname, 'Tester Nick');
  assert.equal(member.id, '12345678901234567');
  const invalid = await fetch(base + '/api/member?guildId=12345678901234567&userId=not-a-snowflake', { headers: { Authorization: 'Bearer ' + token } });
  assert.equal(invalid.status, 400);
});
test('dashboard can browse recent messages from a joined channel', async (t) => {
  const { base, token } = await setup(t);
  const response = await fetch(base + '/api/messages?channelId=22345678901234567', {
    headers: { Authorization: 'Bearer ' + token }
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.messages[0].content, 'Recent Discord message');
  assert.equal(data.nextBefore, 'history-1');
  assert.equal(data.hasMore, false);
});

test('dashboard allowlist endpoint is permanently retired', async (t) => {
  const { base, token } = await setup(t);
  const response = await fetch(base + '/api/admin/access', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ ownerId: '12345678901234567', id: '23456789012345678', action: 'add-user' })
  });
  assert.equal(response.status, 410);
});

test('dashboard allowlist endpoint remains retired for every caller', async (t) => {
  const { base, token } = await setup(t);
  const response = await fetch(base + '/api/admin/access', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ ownerId: '99999999999999999', id: '23456789012345678', action: 'add-user' })
  });
  assert.equal(response.status, 410);
});

test('retired access controls reject every caller', async (t) => {
  const { base, token } = await setup(t);
  const response = await fetch(base + '/api/admin/access', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ ownerId: '99999999999999999', id: '23456789012345678', action: 'add-user' })
  });
  assert.equal(response.status, 410);
});

test('dashboard log viewer is authenticated and redacts credentials', async (t) => {
  const { base, token } = await setup(t);
  const denied = await fetch(base + '/api/logs');
  assert.equal(denied.status, 401);
  const response = await fetch(base + '/api/logs', { headers: { Authorization: 'Bearer ' + token } });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.match(result.logs[0].lines, /Aster started/);
  assert.match(result.logs[0].lines, /DISCORD_TOKEN=\[REDACTED\]/);
  assert.equal(result.logs[0].lines.includes('super-secret-value'), false);
});

test('Activity Centre API lists events and supports mark-read and memory-only clear', async (t) => {
  const { base, token, eventEngine } = await setup(t);
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Origin: base };
  const listed = await fetch(base + '/api/events', { headers });
  assert.equal(listed.status, 200);
  const data = await listed.json();
  assert.equal(data.events[0].id, 'event-test-1');
  assert.equal(data.events[0].unread, true);
  const marked = await fetch(base + '/api/events/read', { method: 'POST', headers, body: JSON.stringify({}) });
  assert.equal(marked.status, 200);
  assert.equal((await marked.json()).updated, 1);
  assert.equal(eventEngine.getHealth().unread, 0);
  const cleared = await fetch(base + '/api/events/clear', { method: 'POST', headers, body: JSON.stringify({}) });
  assert.equal(cleared.status, 200);
  const result = await cleared.json();
  assert.equal(result.storage, 'memory-only');
  assert.equal(result.cleared, 1);
});

test('health endpoint reports Gateway, Companion polling and runtime status', async (t) => {
  const { base, token } = await setup(t);
  const response = await fetch(base + '/api/health', { headers: { Authorization: 'Bearer ' + token } });
  assert.equal(response.status, 200);
  const health = await response.json();
  assert.equal(health.gateway.connected, true);
  assert.equal(health.notifications.connected, false);
  assert.equal(health.notifications.mode, 'companion-polling');
  assert.equal(health.notifications.reason, 'companion-not-polling');
  assert.equal(typeof health.runtime.memoryBytes, 'number');
  assert.ok(health.events.buffered >= 1);
  assert.equal(health.notificationPreferences.mention, true);
});

test('notification preference API persists category settings and keeps event access authenticated', async (t) => {
  const { base, token, eventEngine } = await setup(t);
  const denied = await fetch(base + '/api/notification-settings');
  assert.equal(denied.status, 401);
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Origin: base };
  const saved = await fetch(base + '/api/notification-settings', { method: 'POST', headers, body: JSON.stringify({ categories: { mention: false, error: true } }) });
  assert.equal(saved.status, 200);
  const result = await saved.json();
  assert.equal(result.categories.mention, false);
  assert.equal(result.categories.error, true);
  assert.equal(result.saved, true);
  assert.equal(result.enabledCount, 7);
  assert.equal(result.disabledCount, 1);
  assert.equal(eventEngine.getPreferences().mention, false);
  const readback = await fetch(base + '/api/notification-settings', { headers: { Authorization: 'Bearer ' + token } });
  assert.equal((await readback.json()).categories.mention, false);
});

test('dashboard can delete only an Aster-authored message through the shared service', async (t) => {
  const { base, token, deleted } = await setup(t);
  const response = await fetch(base + '/api/message/delete', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ channelId: '22345678901234567', messageId: '32345678901234567' })
  });
  assert.equal(response.status, 200);
  assert.deepEqual(deleted, [true]);
});

test('notification preferences reject malformed payloads instead of silently saving defaults', async (t) => {
  const { base, token } = await setup(t);
  const response = await fetch(base + '/api/notification-settings', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ categories: ['mention', false] })
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /must be an object/);
  const unknown = await fetch(base + '/api/notification-settings', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ categories: { unknownCategory: true } })
  });
  assert.equal(unknown.status, 400);
});

test('dashboard exposes owner-only SQLite Memory status and maintenance controls', async (t) => {
  const h = await setup(t);
  const auth = { Authorization: 'Bearer ' + h.token };
  const agentStatus = await fetch(h.base + '/api/agent/status', { headers: auth });
  assert.equal(agentStatus.status, 200);
  const status = await fetch(h.base + '/api/memory/status', { headers: auth });
  assert.equal(status.status, 200);
  assert.equal((await status.json()).memory.backend, 'sqlite');

  const headers = { ...auth, 'Content-Type': 'application/json', Origin: h.base };
  const verify = await fetch(h.base + '/api/memory/verify', { method: 'POST', headers, body: '{}' });
  assert.equal(verify.status, 200);
  assert.equal((await verify.json()).ok, true);

  const optimize = await fetch(h.base + '/api/memory/optimize', { method: 'POST', headers, body: '{}' });
  assert.equal(optimize.status, 200);
  assert.equal((await optimize.json()).optimized, true);

  const crossOrigin = await fetch(h.base + '/api/memory/optimize', { method: 'POST', headers: { ...headers, Origin: 'https://evil.example' }, body: '{}' });
  assert.equal(crossOrigin.status, 403);
});


test('Memory Workspace API browses, edits, archives and restores owner records', async (t) => {
  const { base, token } = await setup(t);
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Origin: base };
  const created = await fetch(base + '/api/memory/records', {
    method: 'POST', headers, body: JSON.stringify({ scope: 'misc', title: 'Workspace test', type: 'note', tags: ['test'], body: 'Initial Memory body.' })
  });
  assert.equal(created.status, 201);
  const record = (await created.json()).record;
  assert.ok(record.id);

  const listed = await fetch(base + '/api/memory/records?scope=misc', { headers });
  assert.equal(listed.status, 200);
  assert.equal((await listed.json()).records[0].id, record.id);

  const detail = await fetch(base + '/api/memory/records/' + record.id, { headers });
  assert.equal((await detail.json()).record.body, 'Initial Memory body.');

  const updated = await fetch(base + '/api/memory/records/' + record.id, {
    method: 'PATCH', headers, body: JSON.stringify({ body: 'Updated Memory body.' })
  });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).record.revision, 2);

  const history = await fetch(base + '/api/memory/records/' + record.id + '/history', { headers });
  assert.equal((await history.json()).history[0].body, 'Initial Memory body.');

  const archived = await fetch(base + '/api/memory/records/' + record.id + '/archive', { method: 'POST', headers, body: '{}' });
  assert.equal(archived.status, 200);
  const archivedList = await fetch(base + '/api/memory/records?scope=misc&status=archived', { headers });
  assert.equal((await archivedList.json()).records[0].id, record.id);

  const restored = await fetch(base + '/api/memory/records/' + record.id + '/restore', { method: 'POST', headers, body: '{}' });
  assert.equal(restored.status, 200);
  const activeList = await fetch(base + '/api/memory/records?scope=misc', { headers });
  assert.equal((await activeList.json()).records[0].id, record.id);
});

test('Memory Workspace proposals apply immediately and legacy review calls are idempotent', async (t) => {
  const { base, token } = await setup(t);
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Origin: base };
  const proposalResponse = await fetch(base + '/api/memory/proposals', {
    method: 'POST', headers, body: JSON.stringify({ action: 'create', payload: { scope: 'misc', title: 'Queued note', body: 'Review me.' } })
  });
  assert.equal(proposalResponse.status, 201);
  const proposal = (await proposalResponse.json()).proposal;
  const queue = await fetch(base + '/api/memory/review', { headers });
  assert.equal((await queue.json()).proposals[0].id, proposal.id);
  assert.equal(proposal.status, 'approved');
  const reviewed = await fetch(base + '/api/memory/review/' + proposal.id, {
    method: 'POST', headers, body: JSON.stringify({ decision: 'approve' })
  });
  assert.equal(reviewed.status, 200);
  const reviewedBody = await reviewed.json();
  assert.equal(reviewedBody.proposal.status, 'approved');
  assert.equal(reviewedBody.applied, true);
});


test('Memory Workspace surfaces duplicate conflicts and merges autonomously', async (t) => {
  const { base, token } = await setup(t);
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Origin: base };
  const created = [];
  for (const body of ['First version.', 'Second version.']) {
    const response = await fetch(base + '/api/memory/records', {
      method: 'POST', headers, body: JSON.stringify({ scope: 'misc', title: 'Duplicate candidate', body })
    });
    created.push((await response.json()).record);
  }
  const matches = await fetch(base + '/api/memory/duplicates?scope=misc', { headers });
  const candidates = (await matches.json()).candidates;
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].kind, 'possible-conflict');
  const proposalResponse = await fetch(base + '/api/memory/proposals', {
    method: 'POST', headers,
    body: JSON.stringify({ action: 'merge', recordId: candidates[0].sourceId, payload: { targetId: candidates[0].targetId } })
  });
  const proposal = (await proposalResponse.json()).proposal;
  assert.equal(proposal.status, 'approved');
  const approved = await fetch(base + '/api/memory/review/' + proposal.id, {
    method: 'POST', headers, body: JSON.stringify({ decision: 'approve' })
  });
  assert.equal(approved.status, 200);
  const archived = await fetch(base + '/api/memory/records?scope=misc&status=archived', { headers });
  assert.ok((await archived.json()).records.some((record) => record.id === candidates[0].sourceId));
});


test('dashboard exposes owner-only convenience controls and recent action summaries', async (t) => {
  const { base, token } = await setup(t);
  const headers = { Authorization: 'Bearer ' + token };
  const listed = await fetch(base + '/api/convenience/aliases', { headers });
  assert.equal(listed.status, 200);
  assert.deepEqual((await listed.json()).aliases, []);
  const saved = await fetch(base + '/api/convenience/aliases', {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ name: 'quick', command: 'status' })
  });
  assert.equal(saved.status, 201);
  assert.equal((await saved.json()).alias.name, 'quick');
  const audit = await fetch(base + '/api/actions/audit', { headers });
  assert.equal(audit.status, 200);
  assert.equal((await audit.json()).entries[0].id, 'audit-1');
  const denied = await fetch(base + '/api/convenience/aliases');
  assert.equal(denied.status, 401);
});

test('dashboard Memory controls copy, compare and selectively export explicit records', async (t) => {
  const { base, token, memoryStore } = await setup(t);
  const owner = '12345678901234567';
  memoryStore.createRecord({ id: 'memory-source', scope: 'misc', title: 'Original', body: 'First version.' }, owner);
  memoryStore.updateRecord('memory-source', { body: 'Second version.' }, owner);
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Origin: base };
  const comparison = await fetch(base + '/api/memory/records/memory-source/compare?revision=1', { headers: { Authorization: 'Bearer ' + token } });
  assert.equal(comparison.status, 200);
  assert.equal((await comparison.json()).comparison.changes.find(item => item.field === 'body').after, 'Second version.');
  const copied = await fetch(base + '/api/memory/records/memory-source/copy', { method: 'POST', headers, body: JSON.stringify({ title: 'Copied record' }) });
  assert.equal(copied.status, 201);
  const copy = await copied.json();
  assert.equal(copy.record.title, 'Copied record');
  assert.equal(copy.copiedFrom, 'memory-source');
  const exported = await fetch(base + '/api/memory/records/export', { method: 'POST', headers, body: JSON.stringify({ ids: ['memory-source', copy.record.id] }) });
  assert.equal(exported.status, 200);
  assert.equal((await exported.json()).count, 2);
  const invalid = await fetch(base + '/api/memory/records/export', { method: 'POST', headers, body: JSON.stringify({ ids: [] }) });
  assert.equal(invalid.status, 400);
});

test('dashboard is responsive and branded for the coordinated Android and Windows release',()=>{
 const root=path.resolve(__dirname,'..');
 const html=fs.readFileSync(path.join(root,'public/dashboard.html'),'utf8');
 const css=fs.readFileSync(path.join(root,'public/dashboard.css'),'utf8');
 const sw=fs.readFileSync(path.join(root,'public/sw.js'),'utf8');
 const manifest=fs.readFileSync(path.join(root,'public/manifest.webmanifest'),'utf8');
 assert.ok(html.includes('Aster ' + require('../package.json').version));
 assert.match(html,/Android \(Termux\) or Windows/);
 assert.match(css,/@media\(max-width:900px\)/);
 assert.match(css,/@media\(max-width:600px\)/);
 assert.match(css,/:focus-visible/);
 assert.match(css,/overscroll-behavior/);
 assert.ok(sw.includes('aster-static-' + require('../package.json').version), 'service worker cache must be versioned with the release');
 assert.ok(manifest.includes(require('../package.json').version));
});

test('dashboard action limiter permits 60 writes in a rolling 60-second window', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'dashboard.js'), 'utf8');
  assert.match(source, /recent\.length >= 60/);
  assert.match(source, /oldest action leaves the rolling 60-second window/);
  assert.match(source, /retryAfterSeconds/);
});
