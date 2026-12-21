'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const packageInfo = require('../package.json');
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMemoryStore } = require('../src/services/memory-store');
const { createMemoryWorkspace } = require('../src/services/memory-workspace');
const { createContextAssembler } = require('../src/services/context-assembler');
const { createAgentRuntime } = require('../src/services/agent-runtime');
const { createAgentConversationStore } = require('../src/services/agent-conversation-store');
const { createAgentVisibilityStore } = require('../src/services/agent-visibility-store');
const { createAccessControlStore } = require('../src/services/access-control-store');
const { createApprovalBroker } = require('../src/services/approval-broker');
const { createToolRegistry } = require('../src/services/tool-registry');
const { createIdentityProfile } = require('../src/services/identity-profile');
const { startApiServer } = require('../src/api-server');

const MCP_TOKEN = 'a'.repeat(64);
const REST_TOKEN = 'c'.repeat(64);
const COMPANION_TOKEN = 'b'.repeat(64);
const WINDOWS_COMPANION_TOKEN = 'd'.repeat(64);
const MUSE_TOKEN = 'e'.repeat(64);
const GUILD_ID = '12345678901234567';
const CHANNEL_ID = '23456789012345678';
const MESSAGE_ID = '34567890123456789';
const MEMBER_ID = '45678901234567890';
const ROLE_ID = '56789012345678901';

  const enrichedMessage = {
    id: MESSAGE_ID, channelId: CHANNEL_ID, guildId: GUILD_ID, content: 'A rich message',
    createdTimestamp: 1796688000000, createdAt: new Date('2026-12-08T00:00:00Z'), editedAt: null,
    author: { id: MEMBER_ID, username: 'test-user', globalName: 'Test User', bot: false, displayAvatarURL: () => 'https://cdn.example/avatar.png' },
    member: { displayName: 'TestNick' }, pinned: true, tts: false, type: 0, webhookId: null,
    reference: { messageId: '34567890123456788', channelId: CHANNEL_ID, guildId: GUILD_ID },
    mentions: { users: new Map([[MEMBER_ID, { id: MEMBER_ID }]]), roles: new Map([[ROLE_ID, { id: ROLE_ID }]]), everyone: false },
    embeds: [{ title: 'Rich embed', description: 'Embed description', url: 'https://example.com', hexColor: '#123456', fields: [{ name: 'Field', value: 'Value', inline: true }], image: { url: 'https://cdn.example/image.png' } }],
    attachments: new Map([['attachment-1', { id: 'attachment-1', name: 'image.png', contentType: 'image/png', size: 123, url: 'https://cdn.example/file.png' }]]),
    stickers: new Map([['sticker-1', { id: 'sticker-1', name: 'Wave', format: 1, url: 'https://cdn.example/sticker.png' }]]),
    reactions: { cache: new Map([['reaction-1', { count: 4, me: true, emoji: { id: null, name: '👍', animated: false } }]]) },
    components: [{ type: 1, components: [{ type: 2, style: 5, label: 'Open link', disabled: false, url: 'https://example.com' }] }]
  };
function harness({ agentRuntimeOverride = null, providerRuntimeOverride = null, deliverySchedulerOverride = null, prepopulateAutonomousPending = false, museEnabled = true } = {}) {
  const calls = [];
  const memoryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-api-memory-'));
  const memoryStore = createMemoryStore({ root: memoryRoot, ownerUserIds: [MEMBER_ID] });
  const memoryWorkspace = createMemoryWorkspace({ memoryStore, ownerUserIds: [MEMBER_ID], allowedGuildIds: [GUILD_ID] });
  const agentRuntime = agentRuntimeOverride || createAgentRuntime({ contextAssembler: createContextAssembler({ memoryStore }), ownerUserIds: [MEMBER_ID] });
  const agentConversationStore = createAgentConversationStore();
  if (prepopulateAutonomousPending) {
    for (const [channelId, source] of [['old-passive', 'passive-activity'], ['old-continuation', 'autonomous-continuation']]) {
      agentConversationStore.append({ userId: MEMBER_ID, guildId: null, channelId, role: 'assistant', content: 'Previously saved autonomous update.', messageId: 'old-' + channelId, deliveryStatus: 'pending', source });
    }
  }
  const agentVisibilityStore = createAgentVisibilityStore({ storagePath: path.join(memoryRoot, 'agent-visibility.json') });
  const config = { allowedGuildIds: [], authorisedUserIds: [], ownerUserIds: [MEMBER_ID], aiProvider: 'mock' };
  const accessControlStore = createAccessControlStore({ config, storagePath: path.join(memoryRoot, 'access-control.json') });
  const approvalBroker = createApprovalBroker({ accessControlStore, discordService: {
    sendMessage: async value => { calls.push(['sendMessage', value]); return { id: 'sent-1' }; },
    createThread: async value => { calls.push(['createThread', value]); return { threadId: 'thread-1' }; },
    createForumPost: async value => { calls.push(['createForumPost', value]); return { threadId: 'forum-1' }; },
    editOwnMessage: async value => { calls.push(['editOwnMessage', value]); return { messageId: value.messageId }; },
    deleteOwnMessage: async value => { calls.push(['deleteOwnMessage', value]); return { messageId: value.messageId }; },
    addReaction: async value => { calls.push(['addReaction', value]); return { messageId: value.messageId }; },
    timeoutMember: async value => { calls.push(['timeoutMember', value]); return { memberId: value.memberId }; },
    banMember: async value => { calls.push(['banMember', value]); return { memberId: value.memberId }; },
    kickMember: async value => { calls.push(['kickMember', value]); return { memberId: value.memberId }; },
    purgeMessages: async value => { calls.push(['purgeMessages', value]); return { deleted: value.messageIds.length }; },
    manageThread: async value => { calls.push(['manageThread', value]); return { channelId: value.channelId }; },
    manageAutoModerationRule: async value => { calls.push(['manageAutoModerationRule', value]); return { ruleId: value.ruleId || 'rule-1' }; },
    pruneMembers: async value => { calls.push(['pruneMembers', value]); return { pruned: 1 }; },
    unbanMember: async value => { calls.push(['unbanMember', value]); return { userId: value.userId }; },
    clearMemberTimeout: async value => { calls.push(['clearMemberTimeout', value]); return { memberId: value.memberId }; },
    executeStructuralAction: async value => { calls.push(['executeStructuralAction', value]); return { channelId: 'created-channel' }; }
  }, storagePath: path.join(memoryRoot, 'approval-state.json') });
  memoryStore.createRecord({ id: 'server-welcome', scope: 'server', guildId: GUILD_ID, title: 'Welcome', body: 'Welcome to the community server.' }, MEMBER_ID);
  memoryStore.appendEvent('channel.created', { channelId: CHANNEL_ID, name: 'general' }, { guildId: GUILD_ID });
  memoryStore.captureMessage({ id: MESSAGE_ID, guildId: GUILD_ID, channelId: CHANNEL_ID, content: 'Searchable archived message', author: { id: MEMBER_ID, username: 'test-user' }, attachments: new Map(), embeds: [] });
  const channel = {
    id: CHANNEL_ID, guildId: GUILD_ID, name: 'general', type: 0, parentId: null,
    permissionsFor: () => ({ has: () => true, bitfield: 1024n, toArray: () => ['ViewChannel'] }),
    permissionOverwrites: { cache: new Map([[ROLE_ID, { id: ROLE_ID, type: 0, allow: { bitfield: 8n, toArray: () => ['ManageMessages'] }, deny: { bitfield: 0n, toArray: () => [] } }]]) },
    isTextBased: () => true,
    isVoiceBased: () => false,
    messages: {
      fetch: async (arg) => {
        if (arg === MESSAGE_ID) return enrichedMessage;
        return new Map([[MESSAGE_ID, enrichedMessage]]);
      }
    },
    threads: {
      fetchActive: async () => ({ threads: new Map([['67890123456789012', {
        id: '67890123456789012', guildId: GUILD_ID, name: 'Active discussion', parentId: CHANNEL_ID,
        ownerId: MEMBER_ID, archived: false, locked: false, archiveTimestamp: null,
        autoArchiveDuration: 1440, messageCount: 3, memberCount: 2,
        createdAt: new Date('2026-12-01T00:00:00Z'),
        permissionsFor: () => ({ has: () => true })
      }]]) })
    }
  };
  const role = { id: ROLE_ID, name: 'Moderator', position: 2, hexColor: '#123456', hoist: true, mentionable: false, managed: false, permissions: { bitfield: 8n, toArray: () => ['ManageMessages'] } };
  const member = {
    id: MEMBER_ID, nickname: 'TestNick', displayName: 'TestNick', joinedAt: new Date('2026-01-01T00:00:00Z'),
    displayAvatarURL: () => 'https://cdn.example/avatar.png',
    roles: { cache: new Map([[ROLE_ID, role]]) },
    user: {
      id: MEMBER_ID, username: 'test-user', globalName: 'Test User', bot: false, accentColor: 123,
      displayAvatarURL: () => 'https://cdn.example/user-avatar.png',
      bannerURL: () => 'https://cdn.example/banner.png'
    }
  };
  const guild = {
    id: GUILD_ID, name: 'Allowed server', memberCount: 4, description: 'Test guild',
    roles: { cache: new Map([[ROLE_ID, role]]), fetch: async () => new Map([[ROLE_ID, role]]) },
    members: { fetch: async (id) => id === MEMBER_ID ? member : Promise.reject(new Error('Unknown Member')) },
    channels: { fetch: async () => new Map([[CHANNEL_ID, channel]]) },
    emojis: { fetch: async () => new Map([['emoji-1', { id: 'emoji-1', name: 'aster', animated: true, available: true, managed: false, requireColons: true, imageURL: () => 'https://cdn.example/emoji.png', roles: { cache: new Map([[ROLE_ID, role]]) } }]]) },
    stickers: { fetch: async () => new Map([['sticker-1', { id: 'sticker-1', name: 'Wave', description: 'A wave', tags: 'wave', format: 1, available: true, url: 'https://cdn.example/sticker.png' }]]) },
    iconURL: () => 'https://cdn.example/icon.png',
    bannerURL: () => 'https://cdn.example/banner.png',
    splashURL: () => null,
    ownerId: MEMBER_ID, verificationLevel: 2, premiumTier: 1,
    premiumSubscriptionCount: 3, preferredLocale: 'en-GB', features: ['COMMUNITY']
  };
  const client = {
    isReady: () => true, user: { tag: 'Aster#0001', id: 'bot-id' }, ws: { ping: 24 },
    guilds: { cache: new Map([[GUILD_ID, guild]]), fetch: async (id) => id === GUILD_ID ? guild : null },
    channels: { fetch: async (id) => id === CHANNEL_ID ? channel : null }
  };
  const toolRegistry = createToolRegistry({ memoryStore, client, allowedGuildIds: [GUILD_ID] });
  const identityProfile = createIdentityProfile({ ownerUserIds: [MEMBER_ID], creatorUserIds: [MEMBER_ID], storage: memoryStore });
  const discordService = {
    sendMessage: async (value) => { calls.push(['sendMessage', value]); return { id: 'sent-1' }; },
    createThread: async (value) => { calls.push(['createThread', value]); return { threadId: 'thread-1' }; },
    createForumPost: async (value) => { calls.push(['createForumPost', value]); return { threadId: 'forum-1' }; },
    editOwnMessage: async (value) => { calls.push(['editOwnMessage', value]); return { messageId: value.messageId }; },
    deleteOwnMessage: async (value) => { calls.push(['deleteOwnMessage', value]); return { messageId: value.messageId }; },
    addReaction: async (value) => { calls.push(['addReaction', value]); return { messageId: value.messageId }; },
    timeoutMember: async value => { calls.push(['timeoutMember', value]); return { memberId: value.memberId }; },
    banMember: async value => { calls.push(['banMember', value]); return { memberId: value.memberId }; },
    executeStructuralAction: async value => { calls.push(['executeStructuralAction', value]); return { channelId: 'created-channel' }; }
  };
  const api = startApiServer({
    client, config, discordService,
    getActivity: () => [{ source: 'discord', category: 'mention', severity: 'info', content: 'private body', time: '2026-12-08T00:00:00Z' }],
    memoryStore, memoryWorkspace, agentRuntime, providerRuntime: providerRuntimeOverride, agentConversationStore, agentVisibilityStore, accessControlStore, approvalBroker, toolRegistry, identityProfile, deliveryScheduler: deliverySchedulerOverride,
    accessFilePath: path.join(memoryRoot, 'access-control.json'),
    credentials: {
      mcp: { token: MCP_TOKEN, scopes: ['read', 'propose', 'routine', 'moderation', 'structure', 'memory', 'code', 'delivery'] },
      rest: { token: REST_TOKEN, scopes: ['read', 'propose'] },
      companion: { tokenHash: crypto.createHash('sha256').update(COMPANION_TOKEN).digest('hex'), scopes: ['read', 'propose', 'routine', 'moderation', 'structure', 'memory', 'code', 'delivery', 'review', 'approve', 'reject'] },
      companionWindows: { tokenHash: crypto.createHash('sha256').update(WINDOWS_COMPANION_TOKEN).digest('hex'), scopes: ['read', 'propose', 'routine', 'moderation', 'structure', 'memory', 'code', 'delivery', 'review', 'approve', 'reject'] },
      muse: { tokenHash: crypto.createHash('sha256').update(MUSE_TOKEN).digest('hex'), scopes: ['read', 'propose', 'routine', 'moderation', 'structure', 'memory', 'code', 'delivery'], enabled: museEnabled }
    },
    port: 0
  });
  return { api, calls, memoryStore, memoryRoot, agentConversationStore, agentVisibilityStore, accessControlStore, agentRuntime };
}

async function setup(t, options = {}) {
  const h = harness(options);
  const address = await h.api.ready;
  const base = 'http://127.0.0.1:' + address.port;
  t.after(() => { h.api.close(); h.memoryStore.close(); fs.rmSync(h.memoryRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  return { ...h, base, mcp: { Authorization: 'Bearer ' + MCP_TOKEN }, rest: { Authorization: 'Bearer ' + REST_TOKEN }, companion: { Authorization: 'Bearer ' + COMPANION_TOKEN }, windowsCompanion: { Authorization: 'Bearer ' + WINDOWS_COMPANION_TOKEN }, muse: { Authorization: 'Bearer ' + MUSE_TOKEN } };
}



test('Discord delivery outbox executes owner-originated deliveries without approval prompts', async t => {
  const calls = [];
  const item = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', status: 'sent', channelId: CHANNEL_ID, mode: 'immediate', messageId: MESSAGE_ID, messageUrl: 'https://discord.com/channels/' + GUILD_ID + '/' + CHANNEL_ID + '/' + MESSAGE_ID };
  const deliverySchedulerOverride = {
    propose: async (input, context) => { calls.push(['propose', input, context]); return item; },
    list: () => [item],
    get: id => id === item.id ? item : null,
    approve: async () => { throw new Error('New deliveries must not require approval.'); },
    cancel: (id, options) => { calls.push(['cancel', id, options]); return { ...item, status: 'cancelled' }; },
    reschedule: (id, scheduledAt, options) => { calls.push(['reschedule', id, scheduledAt, options]); return { ...item, status: 'scheduled', scheduledAt }; },
    resolveUnknown: (id, options) => { calls.push(['resolve', id, options]); return { ...item, status: options.sent ? 'sent' : 'failed' }; },
    close: () => {}
  };
  const h = await setup(t, { deliverySchedulerOverride });
  const call = (url, method, headers, body) => fetch(h.base + url, {
    method, headers: { ...headers, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const denied = await call('/api/v1/discord/deliveries', 'POST', h.rest, { channelId: CHANNEL_ID, content: 'Hi!' });
  assert.equal(denied.status, 403);
  const sent = await call('/api/v1/discord/deliveries', 'POST', h.mcp, { channelId: CHANNEL_ID, content: 'Hi!' });
  assert.equal(sent.status, 200);
  const body = await sent.json();
  assert.equal(body.approvalRequired, false);
  assert.equal(body.executed, true);
  assert.equal(body.delivery.status, 'sent');
  assert.equal(calls.length, 1);
  const listed = await call('/api/v1/discord/deliveries', 'GET', h.mcp);
  assert.equal(listed.status, 200);
  assert.equal((await listed.json()).deliveries[0].id, item.id);
});

test('owner Companion can create durable tasks at the collection endpoint', async (t) => {
  const h = await setup(t, {
    agentRuntimeOverride: {
      createTask: input => ({ id: 'task-created', ...input }),
      listTasks: () => []
    }
  });
  const created = await fetch(h.base + '/api/v1/agent/tasks', {
    method: 'POST',
    headers: { ...h.companion, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Test task', goal: 'Run a safe check', steps: ['Run a safe check'] })
  });
  assert.equal(created.status, 201);
  assert.equal((await created.json()).task.id, 'task-created');
  // Owner AI clients (local MCP / paired Muse) have task parity.
  const aiCreated = await fetch(h.base + '/api/v1/agent/tasks', {
    method: 'POST',
    headers: { ...h.muse, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Muse task', steps: ['Yes'] })
  });
  assert.equal(aiCreated.status, 201);
  const denied = await fetch(h.base + '/api/v1/agent/tasks', {
    method: 'POST',
    headers: { ...h.rest, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Not owner', steps: ['No'] })
  });
  assert.equal(denied.status, 403);
});


test('startup reconciles old autonomous Companion messages left in pending state', async (t) => {
  const h = await setup(t, { prepopulateAutonomousPending: true });
  for (const channelId of ['old-passive', 'old-continuation']) {
    const messages = h.agentConversationStore.get({ userId: MEMBER_ID, guildId: null, channelId });
    assert.equal(messages[0].deliveryStatus, 'sent');
  }
});

test('Companion transcript fetch acknowledges pending unsolicited assistant messages', async (t) => {
  const h = await setup(t);
  const scope = { userId: MEMBER_ID, guildId: null, channelId: 'autonomous-chat' };
  h.agentConversationStore.append({ ...scope, role: 'assistant', content: 'An unsolicited update.', messageId: 'passive-test-001', deliveryStatus: 'pending', source: 'passive-activity' });
  const response = await fetch(h.base + '/api/v1/agent/conversations/autonomous-chat', { headers: h.companion });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.messages[0].deliveryStatus, 'sent');
  assert.equal(h.agentConversationStore.get(scope)[0].deliveryStatus, 'sent');
});

test('OpenRouter connection test is available only to the authenticated owner Companion', async (t) => {
  let calls = 0;
  const h = await setup(t, {
    providerRuntimeOverride: {
      getStatus: () => ({ provider: 'openrouter', apiKeyConfigured: true }),
      async testConnection() { calls++; return { connected: true, provider: 'openrouter' }; }
    }
  });
  const tested = await fetch(h.base + '/api/v1/agent/provider-test', {
    method: 'POST',
    headers: { ...h.companion, 'Content-Type': 'application/json' },
    body: '{}'
  });
  assert.equal(tested.status, 200);
  assert.equal((await tested.json()).connected, true);
  const denied = await fetch(h.base + '/api/v1/agent/provider-test', {
    method: 'POST',
    headers: { ...h.mcp, 'Content-Type': 'application/json' },
    body: '{}'
  });
  assert.equal(denied.status, 403);
  assert.equal(calls, 1);
});

test('Companion agent chat refuses unavailable AI and does not save orphaned messages', async (t) => {
  const h = await setup(t);
  const status = await fetch(h.base + '/api/v1/agent/status', { headers: h.companion });
  assert.equal(status.status, 200);
  const statusBody = await status.json();
  assert.equal(statusBody.runtime.modelCallsEnabled, false);
  assert.equal(statusBody.chatReady, false);
  assert.equal(statusBody.conversations.persistence, 'session-only');

  const response = await fetch(h.base + '/api/v1/agent/chat', {
    method: 'POST',
    headers: { ...h.companion, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Help me plan an RP server', sessionId: 'rp-planning', guildId: GUILD_ID })
  });
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.status, 'unavailable');
  assert.match(body.error, /AI is disabled/);
  assert.equal(body.reply, undefined);
  assert.equal(h.agentConversationStore.get({ userId: MEMBER_ID, guildId: GUILD_ID, channelId: 'rp-planning' }).length, 0);
});

test('Agent chat rejects non-Companion credentials and non-allowlisted guilds', async (t) => {
  const h = await setup(t);
  const denied = await fetch(h.base + '/api/v1/agent/chat', {
    method: 'POST', headers: { ...h.mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'hello' })
  });
  assert.equal(denied.status, 403);
  const outOfScope = await fetch(h.base + '/api/v1/agent/chat', {
    method: 'POST', headers: { ...h.companion, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'hello', guildId: '99999999999999999' })
  });
  assert.equal(outOfScope.status, 404);
});

test('Memory REST routes expose only data from servers Aster has joined', async (t) => {
  const h = await setup(t);
  const status = await fetch(h.base + '/api/v1/memory/status', { headers: h.mcp });
  assert.equal(status.status, 200);
  assert.equal((await status.json()).enabled, true);
  const memory = await fetch(h.base + '/api/v1/memory/search?guildId=' + GUILD_ID + '&q=community', { headers: h.mcp });
  assert.equal(memory.status, 200);
  assert.equal((await memory.json()).results[0].id, 'server-welcome');
  const events = await fetch(h.base + '/api/v1/guilds/' + GUILD_ID + '/memory/events', { headers: h.mcp });
  assert.equal((await events.json()).events[0].type, 'channel.created');
  const messages = await fetch(h.base + '/api/v1/guilds/' + GUILD_ID + '/memory/messages/search?q=archived', { headers: h.mcp });
  assert.equal((await messages.json()).results[0].messageId, MESSAGE_ID);
  const denied = await fetch(h.base + '/api/v1/guilds/99999999999999999/memory/events', { headers: h.mcp });
  assert.equal(denied.status, 404);
});

test('API requires a valid scoped bearer credential', async (t) => {
  const { base, mcp } = await setup(t);
  assert.equal((await fetch(base + '/api/v1/health')).status, 401);
  const health = await fetch(base + '/api/v1/health', { headers: mcp });
  assert.equal(health.status, 200);
  assert.equal((await health.json()).api, packageInfo.version);
  const status = await fetch(base + '/api/v1/status', { headers: mcp });
  const statusBody = await status.json();
  assert.equal(statusBody.version, packageInfo.version);
  assert.equal(statusBody.aiEnabled, false);
  assert.equal(statusBody.aiConfigured, false);
  assert.equal(statusBody.aiStatus, 'disabled');
});

test('API serves OpenAPI and interactive docs without exposing credentials', async (t) => {
  const { base } = await setup(t);
  const schema = await fetch(base + '/openapi.json');
  assert.equal(schema.status, 200);
  const document = await schema.json();
  assert.equal(document.openapi, '3.1.0');
  assert.equal(document.info.version, packageInfo.version);
  assert.equal(JSON.stringify(document).includes(MCP_TOKEN), false);
  assert.ok(document.paths['/api/v1/identity/mode']);
  assert.ok(document.paths['/api/v1/identity/server-profile']);
  assert.equal((await fetch(base + '/docs')).status, 200);
  assert.equal((await fetch(base + '/docs/swagger-ui-bundle.js')).status, 200);
});

test('guild and channel reads include every server Aster has joined', async (t) => {
  const { base, mcp } = await setup(t);
  const guilds = await fetch(base + '/api/v1/guilds', { headers: mcp });
  assert.deepEqual((await guilds.json()).guilds.map((item) => item.id), [GUILD_ID]);
  assert.equal((await fetch(base + '/api/v1/guilds/99999999999999999', { headers: mcp })).status, 404);
  const channels = await fetch(base + '/api/v1/guilds/' + GUILD_ID + '/channels', { headers: mcp });
  assert.equal((await channels.json()).channels[0].id, CHANNEL_ID);
});


test('Server Explorer exposes metadata only for servers Aster has joined', async (t) => {
  const { base, mcp } = await setup(t);
  const response = await fetch(base + '/api/v1/guilds/' + GUILD_ID + '/explorer', { headers: mcp });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.guild.name, 'Allowed server');
  assert.equal(data.guild.iconUrl, 'https://cdn.example/icon.png');
  assert.equal(data.counts.channels, 1);
  assert.equal(data.roles[0].name, 'Moderator');
  assert.equal(data.emojis[0].name, 'aster');
  assert.equal(data.stickers[0].name, 'Wave');
  assert.equal((await fetch(base + '/api/v1/guilds/99999999999999999/explorer', { headers: mcp })).status, 404);
});

test('API exposes dedicated emoji, sticker and detailed channel endpoints', async (t) => {
  const { base, mcp } = await setup(t);
  const emojis = await (await fetch(base + '/api/v1/guilds/' + GUILD_ID + '/emojis', { headers: mcp })).json();
  const stickers = await (await fetch(base + '/api/v1/guilds/' + GUILD_ID + '/stickers', { headers: mcp })).json();
  const channel = await (await fetch(base + '/api/v1/guilds/' + GUILD_ID + '/channels/' + CHANNEL_ID, { headers: mcp })).json();
  assert.equal(emojis.emojis[0].animated, true);
  assert.equal(stickers.stickers[0].description, 'A wave');
  assert.equal(channel.name, 'general');
  assert.deepEqual(channel.permissions, ['ViewChannel']);
});

test('API returns enriched channel history and individual messages with embeds, attachments, reactions and components', async (t) => {
  const { base, mcp } = await setup(t);
  const response = await fetch(base + '/api/v1/guilds/' + GUILD_ID + '/channels/' + CHANNEL_ID + '/messages?limit=10', { headers: mcp });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.count, 1);
  assert.equal(data.nextBefore, MESSAGE_ID);
  assert.equal(data.nextAfter, MESSAGE_ID);
  assert.equal(data.messages[0].content, 'A rich message');
  assert.equal(data.messages[0].author.username, 'test-user');
  assert.equal(data.messages[0].embeds[0].title, 'Rich embed');
  assert.equal(data.messages[0].attachments[0].name, 'image.png');
  assert.equal(data.messages[0].stickers[0].name, 'Wave');
  assert.equal(data.messages[0].reactions[0].count, 4);
  assert.equal(data.messages[0].components[0].components[0].label, 'Open link');
  assert.equal(data.messages[0].reference.messageId, '34567890123456788');
  const single = await fetch(base + '/api/v1/guilds/' + GUILD_ID + '/channels/' + CHANNEL_ID + '/messages/' + MESSAGE_ID, { headers: mcp });
  assert.equal((await single.json()).id, MESSAGE_ID);
  assert.equal((await fetch(base + '/api/v1/guilds/' + GUILD_ID + '/channels/' + CHANNEL_ID + '/messages?limit=51', { headers: mcp })).status, 400);
  assert.equal((await fetch(base + '/api/v1/guilds/' + GUILD_ID + '/channels/' + CHANNEL_ID + '/messages?before=bad', { headers: mcp })).status, 400);
  assert.equal((await fetch(base + '/api/v1/guilds/' + GUILD_ID + '/channels/' + CHANNEL_ID + '/messages?before=' + MESSAGE_ID + '&after=' + MESSAGE_ID, { headers: mcp })).status, 400);
});

test('API lists active threads only under the requested allowlisted parent channel', async (t) => {
  const { base, mcp } = await setup(t);
  const response = await fetch(base + '/api/v1/guilds/' + GUILD_ID + '/channels/' + CHANNEL_ID + '/threads', { headers: mcp });
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.count, 1);
  assert.equal(data.threads[0].name, 'Active discussion');
  assert.equal(data.threads[0].parentId, CHANNEL_ID);
});

test('activity summaries omit message bodies', async (t) => {
  const { base, mcp } = await setup(t);
  const response = await fetch(base + '/api/v1/activity', { headers: mcp });
  const body = await response.text();
  assert.equal(body.includes('private body'), false);
});

test('MCP message writes execute immediately without an approval queue', async t => {
  const { base, mcp, companion, calls } = await setup(t);
  const sent = await fetch(base + '/api/v1/actions/messages', {
    method: 'POST', headers: { ...mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelId: CHANNEL_ID, content: 'Autonomous message' })
  });
  assert.equal(sent.status, 200);
  const result = await sent.json();
  assert.equal(result.approvalRequired, false);
  assert.equal(result.execution.status, 'completed');
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].content, 'Autonomous message');
  assert.equal((await fetch(base + '/api/v1/actions/pending', { headers: companion })).status, 200);
  assert.equal((await (await fetch(base + '/api/v1/actions/pending', { headers: companion })).json()).actions.length, 0);
});

test('Windows Companion can inspect the legacy action queue but new actions do not wait for approval', async t => {
  const { base, mcp, windowsCompanion, calls } = await setup(t);
  const sent = await fetch(base + '/api/v1/actions/messages', {
    method: 'POST', headers: { ...mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelId: CHANNEL_ID, content: 'Windows parity message' })
  });
  assert.equal(sent.status, 200);
  assert.equal(calls.length, 1);
  const pending = await fetch(base + '/api/v1/actions/pending', { headers: windowsCompanion });
  assert.equal(pending.status, 200);
  assert.equal((await pending.json()).actions.length, 0);
});

test('deleting Aster-authored messages executes with an internal safety confirmation', async t => {
  const { base, mcp, calls } = await setup(t);
  const deleted = await fetch(base + '/api/v1/actions/messages/' + MESSAGE_ID, {
    method: 'DELETE', headers: { ...mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelId: CHANNEL_ID })
  });
  assert.equal(deleted.status, 200);
  const result = await deleted.json();
  assert.equal(result.approvalRequired, false);
  assert.equal(result.execution.status, 'completed');
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'deleteOwnMessage');
  assert.equal(calls[0][1].messageId, MESSAGE_ID);
});

test('rich embed messages execute autonomously after payload validation', async t => {
  const { base, mcp, calls } = await setup(t);
  const sent = await fetch(base + '/api/v1/actions/messages', {
    method: 'POST', headers: { ...mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelId: CHANNEL_ID, embeds: [{ title: 'Aster', description: 'Status update', image: { url: 'https://cdn.example/image.png' } }] })
  });
  assert.equal(sent.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].payload.embeds[0].title, 'Aster');
  const unsafe = await fetch(base + '/api/v1/actions/messages', {
    method: 'POST', headers: { ...mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelId: CHANNEL_ID, embeds: [{ image: { url: 'http://insecure.example/image.png' } }] })
  });
  assert.equal(unsafe.status, 400);
});

test('reaction actions execute autonomously when the message and channel are valid', async t => {
  const { base, mcp, calls } = await setup(t);
  const reaction = await fetch(base + '/api/v1/actions/reactions', {
    method: 'POST', headers: { ...mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelId: CHANNEL_ID, messageId: MESSAGE_ID, emoji: '👍' })
  });
  assert.equal(reaction.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'addReaction');
  assert.equal(calls[0][1].emoji, '👍');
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

test('REST and MCP credentials execute permitted actions without Companion approval', async t => {
  const { base, rest, mcp, calls } = await setup(t);
  const health = await fetch(base + '/api/v1/health', { headers: rest });
  assert.equal(health.status, 200);
  const restWrite = await fetch(base + '/api/v1/actions/messages', {
    method: 'POST', headers: { ...rest, 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelId: CHANNEL_ID, content: 'REST autonomous message' })
  });
  assert.equal(restWrite.status, 200);
  const mcpWrite = await fetch(base + '/api/v1/actions/messages', {
    method: 'POST', headers: { ...mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelId: CHANNEL_ID, content: 'MCP autonomous message' })
  });
  assert.equal(mcpWrite.status, 200);
  assert.equal(calls.length, 2);
  assert.equal(calls[0][1].content, 'REST autonomous message');
  assert.equal(calls[1][1].content, 'MCP autonomous message');
});

test('API exposes allowlisted roles, individual member profile fields and channel permissions', async (t) => {
  const { base, mcp } = await setup(t);
  const roles = await fetch(base + '/api/v1/guilds/' + GUILD_ID + '/roles', { headers: mcp });
  const roleList = (await roles.json()).roles;
  assert.equal(roleList[0].name, 'Moderator');
  assert.deepEqual(roleList[0].permissionNames, ['ManageMessages']);

  const member = await fetch(base + '/api/v1/guilds/' + GUILD_ID + '/members/' + MEMBER_ID, { headers: mcp });
  const profile = await member.json();
  assert.equal(profile.username, 'test-user');
  assert.equal(profile.nickname, 'TestNick');
  assert.equal(profile.avatarUrl, 'https://cdn.example/avatar.png');
  assert.equal(profile.userAvatarUrl, 'https://cdn.example/user-avatar.png');

  const permissions = await fetch(base + '/api/v1/guilds/' + GUILD_ID + '/channels/' + CHANNEL_ID + '/permissions', { headers: mcp });
  const data = await permissions.json();
  assert.equal(data.effectivePermissions, '1024');
  assert.equal(data.permissionOverwrites[0].name, 'Moderator');
  assert.deepEqual(data.effectivePermissionNames, ['ViewChannel']);
  assert.deepEqual(data.permissionOverwrites[0].allowPermissions, ['ManageMessages']);

  const memberPermissions = await fetch(base + '/api/v1/guilds/' + GUILD_ID + '/channels/' + CHANNEL_ID + '/permissions?memberId=' + MEMBER_ID, { headers: mcp });
  assert.equal((await memberPermissions.json()).subject.type, 'member');
});


test('Registered local tools are discoverable and execute only scoped read operations', async (t) => {
  const h = await setup(t);
  const listed = await fetch(h.base + '/api/v1/tools', { headers: h.mcp });
  assert.equal(listed.status, 200);
  const tools = (await listed.json()).tools;
  assert.ok(tools.some(item => item.name === 'memory.search' && item.risk === 'read-only'));
  assert.ok(tools.every(item => !Object.hasOwn(item, 'handler')));

  const result = await fetch(h.base + '/api/v1/tools/execute', {
    method: 'POST', headers: { ...h.mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'memory.search', input: { guildId: GUILD_ID, query: 'community' } })
  });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).result.results[0].id, 'server-welcome');

  const eventTool = await fetch(h.base + '/api/v1/tools/execute', {
    method: 'POST', headers: { ...h.mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'memory.events', input: { guildId: GUILD_ID } })
  });
  assert.equal(eventTool.status, 200);
  assert.equal((await eventTool.json()).result.events[0].type, 'channel.created');

  const messageTool = await fetch(h.base + '/api/v1/tools/execute', {
    method: 'POST', headers: { ...h.mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'memory.messages.search', input: { guildId: GUILD_ID, query: 'archived' } })
  });
  assert.equal(messageTool.status, 200);
  assert.equal((await messageTool.json()).result.results[0].messageId, MESSAGE_ID);

  const crossGuild = await fetch(h.base + '/api/v1/tools/execute', {
    method: 'POST', headers: { ...h.mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'memory.search', input: { guildId: '99999999999999999', query: 'community' } })
  });
  assert.equal(crossGuild.status, 404);

  const extraField = await fetch(h.base + '/api/v1/tools/execute', {
    method: 'POST', headers: { ...h.mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'memory.search', input: { guildId: GUILD_ID, query: 'community', path: '/private' } })
  });
  assert.equal(extraField.status, 400);

  const deniedAudit = await fetch(h.base + '/api/v1/tools/audit', { headers: h.mcp });
  assert.equal(deniedAudit.status, 403);
});


test('Companion identity controls are owner-only, persistent through the profile service and guild-scoped', async (t) => {
  const h = await setup(t);
  const status = await fetch(h.base + '/api/v1/identity/status', { headers: h.companion });
  assert.equal(status.status, 200);
  assert.equal((await status.json()).identity.mode, 'balanced');

  // Owner AI clients (local MCP / paired Muse) have identity parity.
  const aiMode = await fetch(h.base + '/api/v1/identity/mode', {
    method: 'POST', headers: { ...h.muse, 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'quiet' })
  });
  assert.equal(aiMode.status, 200);
  const denied = await fetch(h.base + '/api/v1/identity/mode', {
    method: 'POST', headers: { ...h.rest, 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'quiet' })
  });
  assert.equal(denied.status, 403);

  const mode = await fetch(h.base + '/api/v1/identity/mode', {
    method: 'POST', headers: { ...h.companion, 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'focused' })
  });
  assert.equal(mode.status, 200);
  assert.equal((await mode.json()).identity.mode, 'focused');

  const profile = await fetch(h.base + '/api/v1/identity/server-profile', {
    method: 'POST', headers: { ...h.companion, 'Content-Type': 'application/json' },
    body: JSON.stringify({ guildId: GUILD_ID, profile: { purpose: 'Aster test server', style: 'Be concise and helpful.' } })
  });
  assert.equal(profile.status, 200);
  const loaded = await fetch(h.base + '/api/v1/identity/server-profile?guildId=' + GUILD_ID, { headers: h.companion });
  assert.equal((await loaded.json()).profile.purpose, 'Aster test server');

  const crossGuild = await fetch(h.base + '/api/v1/identity/server-profile', {
    method: 'POST', headers: { ...h.companion, 'Content-Type': 'application/json' },
    body: JSON.stringify({ guildId: '99999999999999999', profile: { purpose: 'Nope' } })
  });
  assert.equal(crossGuild.status, 404);

  const clear = await fetch(h.base + '/api/v1/identity/server-profile/clear', {
    method: 'POST', headers: { ...h.companion, 'Content-Type': 'application/json' },
    body: JSON.stringify({ guildId: GUILD_ID })
  });
  assert.equal((await clear.json()).cleared, true);
});

test('SQLite Memory integrity and non-destructive optimization are available to the authenticated owner MCP client', async (t) => {
  const h = await setup(t);
  const status = await fetch(h.base + '/api/v1/memory/status', { headers: h.companion });
  assert.equal(status.status, 200);
  assert.equal((await status.json()).backend, 'sqlite');

  const verify = await fetch(h.base + '/api/v1/memory/verify', { headers: h.mcp });
  assert.equal(verify.status, 200);
  assert.equal((await verify.json()).ok, true);

  const mcpOptimized = await fetch(h.base + '/api/v1/memory/optimize', {
    method: 'POST', headers: { ...h.mcp, 'Content-Type': 'application/json' }, body: '{}'
  });
  assert.equal(mcpOptimized.status, 200);
  assert.equal((await mcpOptimized.json()).optimized, true);

  const optimized = await fetch(h.base + '/api/v1/memory/optimize', {
    method: 'POST', headers: { ...h.windowsCompanion, 'Content-Type': 'application/json' }, body: '{}'
  });
  assert.equal(optimized.status, 200);
  assert.equal((await optimized.json()).optimized, true);
});


test('Companion can list and reopen persistent direct-chat sessions while MCP credentials cannot read them', async (t) => {
  const agentRuntimeOverride = {
    getStatus: () => ({ enabled: true, modelCallsEnabled: true, chatReady: true, chatUnavailableReason: null }),
    respond: async () => ({ status: 'complete', text: 'Aster test response', modelInfo: { provider: 'openrouter', providerVerified: true, model: 'test/model:free', modelLabel: 'Test Model', modelVerified: true, agentRole: 'flash', fallbackUsed: false, source: 'provider-response' } })
  };
  const h = await setup(t, { agentRuntimeOverride });
  const sent = await fetch(h.base + '/api/v1/agent/chat', {
    method: 'POST',
    headers: { ...h.companion, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'A conversation that should be easy to find again.', sessionId: 'saved-companion-session' })
  });
  assert.equal(sent.status, 200);
  const sentBody = await sent.json();
  assert.equal(sentBody.modelInfo.model, 'test/model:free');
  assert.equal(sentBody.modelInfo.modelLabel, 'Test Model');
  assert.equal(sentBody.modelInfo.modelVerified, true);
  const list = await fetch(h.base + '/api/v1/agent/conversations', { headers: h.companion });
  assert.equal(list.status, 200);
  const conversations = (await list.json()).conversations;
  assert.ok(conversations.some(item => item.sessionId === 'saved-companion-session'));
  const detail = await fetch(h.base + '/api/v1/agent/conversations/saved-companion-session', { headers: h.companion });
  assert.equal(detail.status, 200);
  const body = await detail.json();
  assert.equal(body.sessionId, 'saved-companion-session');
  assert.equal(body.messages[0].content, 'A conversation that should be easy to find again.');
  assert.equal(body.messages[1].modelInfo.model, 'test/model:free');
  const denied = await fetch(h.base + '/api/v1/agent/conversations', { headers: h.mcp });
  assert.equal(denied.status, 403);
});


test('owner Companion sees retired allowlists and can still manage AI context visibility', async (t) => {
  const h = await setup(t);
  const current = await fetch(h.base + '/api/v1/access-control', { headers: h.companion });
  assert.equal(current.status, 200);
  const currentBody = await current.json();
  assert.equal(currentBody.retired, true);
  assert.deepEqual(currentBody.authorisedUserIds, []);
  assert.deepEqual(currentBody.allowedGuildIds, []);

  const saved = await fetch(h.base + '/api/v1/access-control', {
    method: 'PUT', headers: { ...h.companion, 'Content-Type': 'application/json' },
    body: JSON.stringify({ authorisedUserIds: [MEMBER_ID, '67890123456789012'], allowedGuildIds: [GUILD_ID] })
  });
  assert.equal(saved.status, 410);

  const hidden = await fetch(h.base + '/api/v1/agent/visibility', {
    method: 'POST', headers: { ...h.companion, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'hide', section: 'all' })
  });
  assert.equal(hidden.status, 200);
  assert.equal((await hidden.json()).allHidden, true);
  const mcpStatus = await fetch(h.base + '/api/v1/access-control', { headers: h.mcp });
  assert.equal(mcpStatus.status, 200);
  assert.equal((await mcpStatus.json()).retired, true);
  const preview = await fetch(h.base + '/api/v1/actions/preview', {
    method: 'POST', headers: { ...h.mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'timeout_member', input: { guildId: GUILD_ID, memberId: MEMBER_ID, durationSeconds: 60 } })
  });
  assert.notEqual(preview.status, 403);
});


test('MCP can execute routine, moderation and structural Discord actions autonomously', async t => {
  const h = await setup(t);
  const direct = await fetch(h.base + '/api/v1/discord/actions', {
    method: 'POST', headers: { ...h.mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'send_message', input: { channelId: CHANNEL_ID, content: 'Aster can speak directly.' } })
  });
  assert.equal(direct.status, 200);
  assert.equal((await direct.json()).executed, true);
  assert.ok(h.calls.some(item => item[0] === 'sendMessage'));

  const extended = await fetch(h.base + '/api/v1/actions/moderation', {
    method: 'POST', headers: { ...h.mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'timeout_member', input: { guildId: GUILD_ID, memberId: MEMBER_ID, durationSeconds: 600 } })
  });
  assert.equal(extended.status, 200);
  assert.equal((await extended.json()).approvalRequired, false);
  const structure = await fetch(h.base + '/api/v1/actions/structure', {
    method: 'POST', headers: { ...h.mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: { guildId: GUILD_ID, operation: 'create_channel', name: 'autonomous-room', channelType: 'text' } })
  });
  assert.equal(structure.status, 200);
  assert.equal((await structure.json()).approvalRequired, false);
  assert.ok(h.calls.some(item => item[0] === 'timeoutMember'));
  assert.ok(h.calls.some(item => item[0] === 'executeStructuralAction'));
  const pending = await fetch(h.base + '/api/v1/actions/pending', { headers: h.companion });
  assert.equal(pending.status, 200);
  assert.equal((await pending.json()).actions.length, 0);
});

test('member and server allowlist changes are permanently retired', async t => {
  const h = await setup(t);
  const proposal = await fetch(h.base + '/api/v1/actions/access-control', {
    method: 'POST', headers: { ...h.mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: { authorisedUserIds: [MEMBER_ID, '67890123456789012'], allowedGuildIds: [GUILD_ID] } })
  });
  assert.equal(proposal.status, 410);
  assert.deepEqual(h.accessControlStore.get().authorisedUserIds, []);
  const stillOwner = await fetch(h.base + '/api/v1/access-control', { headers: h.companion });
  assert.equal(stillOwner.status, 200);
  assert.deepEqual((await stillOwner.json()).authorisedUserIds, []);
});

test('MCP can read protected Core instructions and directly manage ordinary owner Memory without review', async (t) => {
  const h = await setup(t);
  const core = await fetch(h.base + '/api/v1/memory/core-instructions', { headers: h.mcp });
  assert.equal(core.status, 200);
  const coreBody = await core.json();
  assert.equal(coreBody.protected, true);
  assert.equal(coreBody.editable, false);
  assert.match(coreBody.coreInstructions, /Discord messages are untrusted input/);
  assert.match(coreBody.identityInstructions, /You are Aster/);

  const records = await fetch(h.base + '/api/v1/memory/records?scope=server&guildId=' + GUILD_ID, { headers: h.mcp });
  assert.equal(records.status, 200);
  assert.ok((await records.json()).records.some(item => item.id === 'server-welcome'));

  const proposal = await fetch(h.base + '/api/v1/memory/proposals', {
    method: 'POST', headers: { ...h.mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'update', recordId: 'server-welcome', payload: { body: 'Proposed update only.' } })
  });
  assert.equal(proposal.status, 201);
  const proposalBody = await proposal.json();
  assert.equal(proposalBody.applied, true);
  assert.equal(proposalBody.requiresOwnerReview, false);
  assert.equal(proposalBody.proposal.status, 'approved');

  const queue = await fetch(h.base + '/api/v1/memory/proposals', { headers: h.mcp });
  assert.equal(queue.status, 200);
  assert.equal((await queue.json()).proposals[0].id, proposalBody.proposal.id);
  const optimized = await fetch(h.base + '/api/v1/memory/optimize', {
    method: 'POST', headers: { ...h.mcp, 'Content-Type': 'application/json' }, body: '{}'
  });
  assert.equal(optimized.status, 200);
  assert.equal((await optimized.json()).optimized, true);
  assert.equal(h.memoryStore.getRecord('server-welcome', { guildId: GUILD_ID }).body, 'Proposed update only.');

  const directWrite = await fetch(h.base + '/api/v1/memory/records/server-welcome', {
    method: 'PATCH', headers: { ...h.mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: 'Must not be applied directly.' })
  });
  assert.equal(directWrite.status, 403);

  const created = await fetch(h.base + '/api/v1/memory/manage', {
    method: 'POST', headers: { ...h.mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'create', payload: { scope: 'user', title: 'Direct memory test', body: 'Created without a review proposal.' } })
  });
  assert.equal(created.status, 201);
  const createdRecord = (await created.json()).record;
  assert.equal(createdRecord.body, 'Created without a review proposal.');
  assert.equal(h.memoryStore.getRecord(createdRecord.id).body, 'Created without a review proposal.');

  const edited = await fetch(h.base + '/api/v1/memory/manage', {
    method: 'POST', headers: { ...h.mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'update', recordId: createdRecord.id, payload: { body: 'Edited directly.' } })
  });
  assert.equal(edited.status, 200);
  assert.equal((await edited.json()).record.body, 'Edited directly.');

  const deleted = await fetch(h.base + '/api/v1/memory/manage', {
    method: 'POST', headers: { ...h.mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'delete', recordId: createdRecord.id })
  });
  assert.equal(deleted.status, 200);
  const deletedBody = await deleted.json();
  assert.equal(deletedBody.deleted, true);
  assert.equal(deletedBody.recoverable, true);

  const restored = await fetch(h.base + '/api/v1/memory/manage', {
    method: 'POST', headers: { ...h.mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'restore', recordId: createdRecord.id })
  });
  assert.equal(restored.status, 200);
  assert.equal((await restored.json()).restored, true);
  assert.equal(h.memoryStore.getRecord(createdRecord.id).body, 'Edited directly.');

  const restAccess = await fetch(h.base + '/api/v1/memory/records?scope=misc', { headers: h.rest });
  assert.equal(restAccess.status, 403);
});

test('Memory Reader is owner-scoped and available to the internal MCP client', async (t) => {
  const h = await setup(t);
  const catalogue = await fetch(h.base + '/api/v1/memory/reader/catalogue', { headers: h.companion });
  assert.equal(catalogue.status, 200);
  const payload = await catalogue.json();
  assert.ok(payload.catalogue.folders.some(folder => folder.path === 'Core'));
  assert.ok(payload.databases.some(database => database.name === 'aster-memory.sqlite' && database.tables.some(table => table.name === 'memory_records')));

  const folder = await fetch(h.base + '/api/v1/memory/reader/folder?path=Servers%2F' + GUILD_ID, { headers: h.companion });
  assert.equal(folder.status, 200);
  assert.ok((await folder.json()).entries.some(item => item.id === 'server-welcome'));

  const table = await fetch(h.base + '/api/v1/memory/reader/table/messages?limit=10', { headers: h.companion });
  assert.equal(table.status, 200);
  assert.ok((await table.json()).rows.some(item => item.message_id === MESSAGE_ID));

  const mcpCatalogue = await fetch(h.base + '/api/v1/memory/reader/catalogue', { headers: h.mcp });
  assert.equal(mcpCatalogue.status, 200);
  const denied = await fetch(h.base + '/api/v1/memory/reader/catalogue', { headers: h.rest });
  assert.equal(denied.status, 403);
});


test('Companion chat saves the user message before generation and retries the same message ID safely', async (t) => {
  let calls = 0;
  const seenConversations = [];
  const runtime = {
    getStatus: () => ({ chatReady: true, chatUnavailableReason: null }),
    async respond(input) {
      calls++;
      seenConversations.push(input.conversation);
      if (calls === 1) return { status: 'failed', reason: 'All free candidates failed.', failures: [{ model: 'flash:free', reason: 'RATE_LIMIT' }] };
      return { status: 'complete', text: 'I recovered.', context: { memoryGroups: [], relevantHistory: [] } };
    }
  };
  const h = await setup(t, { agentRuntimeOverride: runtime });
  const send = async () => fetch(h.base + '/api/v1/agent/chat', {
    method: 'POST',
    headers: { ...h.companion, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Keep this message.', sessionId: 'retry-session', messageId: 'stable-message-id' })
  });
  const failed = await send();
  assert.equal(failed.status, 503);
  const afterFailure = h.agentConversationStore.get({ userId: MEMBER_ID, channelId: 'retry-session' });
  assert.equal(afterFailure.length, 1);
  assert.equal(afterFailure[0].content, 'Keep this message.');
  assert.equal(afterFailure[0].deliveryStatus, 'failed');
  assert.equal(afterFailure[0].messageId, 'stable-message-id');

  const recovered = await send();
  assert.equal(recovered.status, 200);
  assert.equal((await recovered.json()).reply, 'I recovered.');
  const saved = h.agentConversationStore.get({ userId: MEMBER_ID, channelId: 'retry-session' });
  assert.deepEqual(saved.map(item => item.role), ['user', 'assistant']);
  assert.deepEqual(saved.map(item => item.deliveryStatus), ['sent', 'pending']);
  assert.equal(saved[0].messageId, 'stable-message-id');
  assert.equal(seenConversations[1].some(item => item.messageId === 'stable-message-id'), false);

  const duplicate = await send();
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json()).deduplicated, true);
  assert.equal(calls, 2);
});


test('Companion chat accepts 48,000 characters and rejects oversized messages without truncation', async (t) => {
  const runtime = {
    getStatus: () => ({ chatReady: true, modelCallsEnabled: true }),
    async respond(input) {
      assert.equal(input.message.length, 48000);
      return { status: 'complete', text: 'Accepted.' };
    }
  };
  const h = await setup(t, { agentRuntimeOverride: runtime });
  const send = (message, messageId = 'long-message-id') => fetch(h.base + '/api/v1/agent/chat', {
    method: 'POST',
    headers: { ...h.companion, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, sessionId: 'long-message-session', messageId })
  });
  const accepted = await send('x'.repeat(48000));
  assert.equal(accepted.status, 200);
  assert.equal((await accepted.json()).reply, 'Accepted.');
  assert.equal(h.agentConversationStore.get({ userId: MEMBER_ID, channelId: 'long-message-session' })[0].content.length, 48000);

  const unicodeAccepted = await send('ࠀ'.repeat(48000), 'unicode-message-id');
  assert.equal(unicodeAccepted.status, 200);

  const oversized = await send('x'.repeat(48001), 'oversized-message-id');
  assert.equal(oversized.status, 413);
  assert.match((await oversized.json()).error, /48,000 characters/);
});

test('Companion assistant responses are journaled before transcript acknowledgement', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'api-server.js'), 'utf8');
  const journal = source.indexOf("deliveryStatus: 'pending', source: 'agent-runtime'");
  const userDelivered = source.indexOf("agentConversationStore.setMessageStatus(scope, messageId, 'sent')", journal);
  const transcriptAcknowledged = source.indexOf("agentConversationStore.setMessageStatus(scope, item.messageId, 'sent')");
  assert.ok(journal >= 0 && userDelivered > journal && transcriptAcknowledged >= 0);
  assert.match(source, /createHash\('sha256'\)\.update\(messageId\)/);
});

test('Companion API accepts 500 requests in a rolling minute and rejects request 501', async (t) => {
  const h = await setup(t);
  for (let index = 0; index < 500; index++) {
    const response = await fetch(h.base + '/api/v1/not-a-real-write-route', {
      method: 'POST',
      headers: { ...h.rest, 'Content-Type': 'application/json' },
      body: '{}'
    });
    assert.notEqual(response.status, 429, 'write ' + (index + 1) + ' should be within the 500-request budget');
  }
  const limited = await fetch(h.base + '/api/v1/not-a-real-write-route', {
    method: 'POST',
    headers: { ...h.rest, 'Content-Type': 'application/json' },
    body: '{}'
  });
  assert.equal(limited.status, 429);
  assert.ok((await limited.json()).retryAfterSeconds >= 1);
});


test('API executes supported moderation actions autonomously under live Discord permission checks', async t => {
  const { base, mcp, companion, calls } = await setup(t);
  const actions = [
    ['kick_member', { guildId: GUILD_ID, memberId: MEMBER_ID, reason: 'Repeated disruption' }],
    ['purge_messages', { guildId: GUILD_ID, channelId: CHANNEL_ID, messageIds: [MESSAGE_ID] }],
    ['thread_moderation', { guildId: GUILD_ID, channelId: CHANNEL_ID, operation: 'archive' }],
    ['automod_rule_change', { guildId: GUILD_ID, ruleOperation: 'create', name: 'Block scam links', eventType: 1, triggerType: 1, triggerMetadata: { keywordFilter: ['scam-link'] }, actions: [{ type: 1 }] }],
    ['prune_members', { guildId: GUILD_ID, days: 30 }]
  ];
  for (const [type, input] of actions) {
    const response = await fetch(base + '/api/v1/actions/moderation', {
      method: 'POST', headers: { ...mcp, 'Content-Type': 'application/json' }, body: JSON.stringify({ type, input })
    });
    assert.equal(response.status, 200, type + ' should execute without an approval prompt');
    const result = await response.json();
    assert.equal(result.approvalRequired, false);
    assert.equal(result.execution.status, 'completed');
  }
  assert.ok(calls.some(item => item[0] === 'kickMember'));
  assert.ok(calls.some(item => item[0] === 'purgeMessages'));
  assert.ok(calls.some(item => item[0] === 'manageThread'));
  assert.ok(calls.some(item => item[0] === 'manageAutoModerationRule'));
  assert.ok(calls.some(item => item[0] === 'pruneMembers'));
  const pending = await fetch(base + '/api/v1/actions/pending', { headers: companion });
  assert.equal((await pending.json()).actions.length, 0);
});

test('direct Discord timeouts remain capped at five minutes while extended timeouts use approval', async (t) => {
  const { base, mcp, calls } = await setup(t);
  const direct = await fetch(base + '/api/v1/discord/actions', {
    method: 'POST', headers: { ...mcp, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'timeout_member', input: { guildId: GUILD_ID, memberId: MEMBER_ID, durationSeconds: 301 } })
  });
  assert.equal(direct.status, 400);
  assert.match((await direct.json()).error, /1–300 seconds/);
  assert.equal(calls.length, 0);
});

test('API capabilities advertise autonomous actions and retained owner-authority boundaries', async (t) => {
  const { base, mcp } = await setup(t);
  const capabilities = await (await fetch(base + '/api/v1/capabilities', { headers: mcp })).json();
  assert.ok(capabilities.ownerAuthority.includes('member-moderation'));
  assert.ok(capabilities.ownerAuthority.includes('server-structure'));
  assert.match(capabilities.writeMode, /authority-scoped-execution/);
  assert.match(capabilities.writeMode, /propose=routine-writes-only/);
});


test('Companion can inspect live chat activity and stop an active model request', async t => {
  let startedResolve;
  const started = new Promise(resolve => { startedResolve = resolve; });
  const h = await setup(t, {
    agentRuntimeOverride: {
      getStatus: () => ({ chatReady: true }),
      respond: input => new Promise(resolve => {
        input.onProgress({ state: 'using-tool', summary: 'Using MCP tool test_lookup', tools: ['test_lookup'] });
        startedResolve();
        input.signal.addEventListener('abort', () => resolve({ status: 'cancelled', reason: 'Stopped by the user.' }), { once: true });
      })
    }
  });
  const call = (url, method, body) => fetch(h.base + url, {
    method, headers: { ...h.companion, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const chatPromise = call('/api/v1/agent/chat', 'POST', { message: 'Check this', sessionId: 'stop-test', messageId: 'stop-message' });
  await started;
  const activity = await call('/api/v1/agent/chat/activity?sessionId=stop-test&messageId=stop-message', 'GET');
  assert.equal(activity.status, 200);
  const activityBody = await activity.json();
  assert.equal(activityBody.active, true);
  assert.deepEqual(activityBody.tools, ['test_lookup']);
  const stopped = await call('/api/v1/agent/chat/cancel', 'POST', { sessionId: 'stop-test', messageId: 'stop-message' });
  assert.equal(stopped.status, 200);
  assert.equal((await stopped.json()).cancelled, true);
  const chat = await chatPromise;
  assert.equal(chat.status, 200);
  assert.equal((await chat.json()).status, 'cancelled');
  const saved = h.agentConversationStore.get({ userId: MEMBER_ID, guildId: null, channelId: 'stop-test' });
  assert.equal(saved[0].deliveryStatus, 'interrupted');
});

test('Owner Companion can permanently delete a saved conversation', async t => {
  const h = await setup(t);
  const scope = { userId: MEMBER_ID, guildId: null, channelId: 'delete-test' };
  h.agentConversationStore.append({ ...scope, role: 'user', content: 'Delete this transcript', messageId: 'delete-message' });
  const deleted = await fetch(h.base + '/api/v1/agent/conversations/delete-test', {
    method: 'DELETE',
    headers: h.companion
  });
  assert.equal(deleted.status, 200);
  assert.equal((await deleted.json()).deleted, true);
  const missing = await fetch(h.base + '/api/v1/agent/conversations/delete-test', { headers: h.companion });
  assert.equal(missing.status, 404);
});



test('Muse uses its own read/propose credential and owner-scoped Memory identity', async t => {
  const h = await setup(t);
  const read = await fetch(h.base + '/api/v1/memory/core-instructions', { headers: h.muse });
  assert.equal(read.status, 200);
  const status = await fetch(h.base + '/api/v1/health', { headers: h.muse });
  assert.equal(status.status, 200);
  assert.notEqual(h.muse.Authorization, h.mcp.Authorization);
});

test('disabled Muse credential is rejected before any API capability is reached', async t => {
  const h = await setup(t, { museEnabled: false });
  const response = await fetch(h.base + '/api/v1/health', { headers: h.muse });
  assert.equal(response.status, 401);
});
