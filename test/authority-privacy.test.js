'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApprovalBroker } = require('../src/services/approval-broker');
const { createMemoryStore } = require('../src/services/memory-store');
const { createAiUsageLedger } = require('../src/services/ai-usage-ledger');
const { createPanicStop } = require('../src/services/panic-stop');
const { createAgentRuntime, NON_OWNER_TOOLS } = require('../src/services/agent-runtime');
const { PRESETS, presetPermissions, permissionBitfield, buildInviteUrl, administratorGuilds } = require('../src/services/discord-permissions');
const { startApiServer } = require('../src/api-server');

const OWNER = '12345678901234567';
const MEMBER = '22345678901234567';
const GUILD = '32345678901234567';
const OTHER_GUILD = '42345678901234567';
const CHANNEL = '52345678901234567';
const OTHER_CHANNEL = '62345678901234567';
const TARGET = '72345678901234567';

function tempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return dir;
}

test('broker rejects self-approval and self-generated confirmations; policy execution is audited with the real actor', async () => {
  const calls = [];
  const broker = createApprovalBroker({ discordService: {
    pruneMembers: async (input) => { calls.push(input); return { pruned: 1 }; },
    deleteOwnMessage: async () => ({ messageId: TARGET })
  } });
  const proposal = broker.propose({ client: 'rest', type: 'prune_members', input: { guildId: GUILD, days: 30 } });
  // Same client approving its own proposal, even with the exact confirmation.
  await assert.rejects(() => broker.approve(proposal.id, { actor: 'rest', confirmation: 'PRUNE 30 DAYS' }), /cannot approve its own proposal/);
  // A different human credential still needs the exact confirmation.
  await assert.rejects(() => broker.approve(proposal.id, { actor: 'companion' }), /exact secondary confirmation/);
  assert.equal(calls.length, 0);
  // Policy execution (scope already verified by the API layer) needs no
  // generated confirmation and audits the real client.
  const result = await broker.approve(proposal.id, { actor: 'mcp', policyAuthorized: true });
  assert.equal(result.status, 'completed');
  assert.equal(calls.length, 1);
  const audit = broker.getAudit();
  assert.ok(audit.some(entry => entry.status === 'policy-authorized' && entry.actor === 'mcp'));
  assert.equal(audit.some(entry => entry.actor === 'aster-autonomous'), false);
});

async function apiHarness(t) {
  const root = tempDir(t, 'aster-authority-api-');
  const memoryStore = createMemoryStore({ root: path.join(root, 'memory'), ownerUserIds: [OWNER] });
  const calls = [];
  const channel = { id: CHANNEL, guildId: GUILD, name: 'general', permissionsFor: () => ({ has: () => true }) };
  const guild = { id: GUILD, name: 'Guild', memberCount: 2, channels: { fetch: async () => new Map([[CHANNEL, channel]]) }, roles: { cache: new Map(), fetch: async () => new Map() }, members: { fetch: async () => { throw new Error('Unknown Member'); } }, emojis: { fetch: async () => new Map() }, stickers: { fetch: async () => new Map() } };
  const client = {
    isReady: () => true, user: { id: 'bot', tag: 'Aster#0001' }, ws: { ping: 1 },
    guilds: { cache: new Map([[GUILD, guild]]), fetch: async () => guild },
    channels: { cache: new Map([[CHANNEL, channel]]), fetch: async (id) => id === CHANNEL ? channel : null }
  };
  const discordService = {
    sendMessage: async (input) => { calls.push(['sendMessage', input]); return { id: 'sent' }; },
    timeoutMember: async (input) => { calls.push(['timeoutMember', input]); return { memberId: input.memberId }; },
    kickMember: async (input) => { calls.push(['kickMember', input]); return { memberId: input.memberId }; },
    executeStructuralAction: async (input) => { calls.push(['structure', input]); return { channelId: 'created' }; }
  };
  const panicStop = createPanicStop({ storagePath: path.join(root, 'panic.json'), env: {} });
  const api = startApiServer({
    client,
    config: { ownerUserIds: [OWNER], authorisedUserIds: [], allowedGuildIds: [], aiProvider: 'mock' },
    discordService,
    memoryStore,
    panicStop,
    museBridgeEnabled: false,
    credentials: {
      mcp: { token: 'a'.repeat(64), scopes: ['read', 'propose', 'routine', 'moderation', 'structure', 'memory', 'code', 'delivery'] },
      rest: { token: 'b'.repeat(64), scopes: ['read', 'propose'] },
      companion: { tokenHash: crypto.createHash('sha256').update('c'.repeat(64)).digest('hex'), scopes: ['read', 'propose', 'routine', 'moderation', 'structure', 'memory', 'code', 'delivery', 'review', 'approve', 'reject'] }
    },
    port: 0,
    credentialsPath: path.join(root, 'credentials.json'),
    requestLimiterPath: path.join(root, 'limiter.json')
  });
  const address = await api.ready;
  t.after(() => { api.close(); memoryStore.close(); });
  const base = 'http://127.0.0.1:' + address.port;
  const call = (route, token, body, method = 'POST') => fetch(base + route, {
    method,
    headers: { Authorization: 'Bearer ' + token, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  return { api, base, call, calls, memoryStore, panicStop, rest: 'b'.repeat(64), mcp: 'a'.repeat(64), companion: 'c'.repeat(64) };
}

test('generic propose credential cannot execute moderation, structure, timeout, Memory, Code or delivery; scoped MCP can', async (t) => {
  const h = await apiHarness(t);
  const moderation = await h.call('/api/v1/actions/moderation', h.rest, { type: 'kick_member', input: { guildId: GUILD, memberId: TARGET } });
  assert.equal(moderation.status, 403);
  assert.match((await moderation.json()).error, /moderation scope/);
  const structure = await h.call('/api/v1/actions/structure', h.rest, { input: { guildId: GUILD, operation: 'create_channel', name: 'x', channelType: 'text' } });
  assert.equal(structure.status, 403);
  assert.match((await structure.json()).error, /structure scope/);
  const timeout = await h.call('/api/v1/discord/actions', h.rest, { type: 'timeout_member', input: { guildId: GUILD, memberId: TARGET, durationSeconds: 60 } });
  assert.equal(timeout.status, 403);
  const memory = await h.call('/api/v1/memory/manage', h.rest, { action: 'create', payload: { scope: 'misc', title: 'x', body: 'y' } });
  assert.equal(memory.status, 403);
  const code = await h.call('/api/v1/code/proposals', h.rest, { operation: 'create', name: 'x.txt', content: 'y' });
  assert.equal(code.status, 403);
  const delivery = await h.call('/api/v1/discord/deliveries', h.rest, { channelId: CHANNEL, content: 'hi' });
  assert.equal(delivery.status, 403);
  assert.equal(h.calls.length, 0, 'no Discord write executed for the generic credential');

  // Routine writes remain available to propose.
  const routine = await h.call('/api/v1/discord/actions', h.rest, { type: 'send_message', input: { channelId: CHANNEL, content: 'hello' } });
  assert.equal(routine.status, 200);
  // Scoped MCP identity (Aster AI / Muse gateway channel) keeps full parity.
  const scopedModeration = await h.call('/api/v1/actions/moderation', h.mcp, { type: 'kick_member', input: { guildId: GUILD, memberId: TARGET } });
  assert.equal(scopedModeration.status, 200);
  const scopedStructure = await h.call('/api/v1/actions/structure', h.mcp, { input: { guildId: GUILD, operation: 'create_channel', name: 'room', channelType: 'text' } });
  assert.equal(scopedStructure.status, 200);
  assert.ok(h.calls.some(([name]) => name === 'kickMember'));
  assert.ok(h.calls.some(([name]) => name === 'structure'));
});

test('panic stop blocks autonomous writes but keeps status; only owner Companion can toggle it', async (t) => {
  const h = await apiHarness(t);
  const denied = await h.call('/api/v1/panic-stop', h.mcp, { all: true });
  assert.equal(denied.status, 403);
  const set = await h.call('/api/v1/panic-stop', h.companion, { autonomousWrites: true, passive: true });
  assert.equal(set.status, 200);
  assert.equal((await set.json()).panicStop.autonomousWrites, true);
  const write = await h.call('/api/v1/discord/actions', h.mcp, { type: 'send_message', input: { channelId: CHANNEL, content: 'hello' } });
  assert.equal(write.status, 503);
  assert.equal(h.calls.length, 0);
  const status = await h.call('/api/v1/status', h.rest, undefined, 'GET');
  assert.equal(status.status, 200);
  assert.equal((await status.json()).panicStop.passive, true);
  const cleared = await h.call('/api/v1/panic-stop', h.companion, { all: false });
  assert.equal((await cleared.json()).panicStop.anyStopped, false);
  const after = await h.call('/api/v1/discord/actions', h.mcp, { type: 'send_message', input: { channelId: CHANNEL, content: 'hello' } });
  assert.equal(after.status, 200);
});

test('archive policy API is owner-gated and erasure needs a human confirmation', async (t) => {
  const h = await apiHarness(t);
  h.memoryStore.captureMessage({ id: TARGET, guildId: GUILD, channelId: CHANNEL, content: 'erase me', author: { id: MEMBER, username: 'member' }, attachments: new Map(), embeds: [] });
  const denied = await h.call('/api/v1/archive/erase', h.mcp, { userId: MEMBER, confirmation: 'ERASE userId ' + MEMBER });
  assert.equal(denied.status, 403);
  const unconfirmed = await h.call('/api/v1/archive/erase', h.companion, { userId: MEMBER });
  assert.equal(unconfirmed.status, 400);
  const erased = await h.call('/api/v1/archive/erase', h.companion, { userId: MEMBER, confirmation: 'ERASE userId ' + MEMBER });
  assert.equal(erased.status, 200);
  assert.equal((await erased.json()).result.messages, 1);
  assert.equal(h.memoryStore.searchMessages({ guildId: GUILD, query: 'erase' }).length, 0);
});

test('owner misc Memory never enters non-owner context; own user and current server records do', (t) => {
  const root = tempDir(t, 'aster-authority-memory-');
  const store = createMemoryStore({ root, ownerUserIds: [OWNER] });
  t.after(() => store.close());
  store.createRecord({ id: 'owner-secret', scope: 'misc', title: 'Owner note', body: 'OWNER-ONLY-DETAIL' }, OWNER);
  store.createRecord({ id: 'owner-profile', scope: 'user', userId: OWNER, title: 'Owner', body: 'OWNER-PROFILE-DETAIL' }, OWNER);
  store.createRecord({ id: 'member-note', scope: 'user', userId: MEMBER, title: 'Member', body: 'MEMBER-DETAIL', relatedIds: ['owner-secret'] }, OWNER);
  store.createRecord({ id: 'server-note', scope: 'server', guildId: GUILD, title: 'Server', body: 'SERVER-DETAIL' }, OWNER);
  store.createRecord({ id: 'other-server-note', scope: 'server', guildId: OTHER_GUILD, title: 'Other', body: 'OTHER-SERVER-DETAIL' }, OWNER);

  const nonOwner = store.buildContext({ guildId: GUILD, userId: MEMBER, query: 'DETAIL' });
  const nonOwnerText = JSON.stringify(nonOwner.memoryGroups);
  assert.equal(nonOwner.audience, 'non-owner');
  assert.match(nonOwnerText, /MEMBER-DETAIL/);
  assert.match(nonOwnerText, /SERVER-DETAIL/);
  assert.doesNotMatch(nonOwnerText, /OWNER-ONLY-DETAIL|OWNER-PROFILE-DETAIL|OTHER-SERVER-DETAIL/);

  const ownerless = store.buildContext({ guildId: GUILD, query: 'DETAIL' });
  assert.doesNotMatch(JSON.stringify(ownerless.memoryGroups), /OWNER-ONLY-DETAIL/);

  const owner = store.buildContext({ guildId: GUILD, userId: OWNER, query: 'DETAIL' });
  assert.equal(owner.audience, 'owner');
  assert.match(JSON.stringify(owner.memoryGroups), /OWNER-ONLY-DETAIL/);
});

test('archive opt-out stops capture, retention prunes only when configured, erasure removes user/server material', (t) => {
  const root = tempDir(t, 'aster-authority-archive-');
  let clock = new Date('2026-01-01T00:00:00Z');
  const store = createMemoryStore({ root, ownerUserIds: [OWNER], now: () => clock });
  t.after(() => store.close());
  const message = (id, authorId, content) => ({ id, guildId: GUILD, channelId: CHANNEL, content, author: { id: authorId, username: 'u' + authorId.slice(0, 3) }, attachments: new Map(), embeds: [] });
  store.captureMessage(message('82345678901234567', MEMBER, 'old member message'));
  store.captureMessage(message('92345678901234567', OWNER, 'old owner message'));
  // Default: no retention configured, pruning deletes nothing.
  assert.equal(store.pruneArchive().pruned, false);
  assert.equal(store.getMessageHistory({ guildId: GUILD }).length, 2);
  // Opt-out stops new capture for that user; disabling a channel stops all.
  store.setArchivePolicy({ optedOutUserIds: [MEMBER] }, OWNER);
  assert.equal(store.captureMessage(message('82345678901234568', MEMBER, 'opted out')), null);
  assert.throws(() => store.setArchivePolicy({ optedOutUserIds: [] }, MEMBER), /owner/);
  store.setArchivePolicy({ optedOutUserIds: [], disabledChannelIds: [CHANNEL] }, OWNER);
  assert.equal(store.captureMessage(message('82345678901234569', OWNER, 'disabled channel')), null);
  store.setArchivePolicy({ disabledChannelIds: [] }, OWNER);
  // Configured retention prunes old archive rows.
  clock = new Date('2026-03-01T00:00:00Z');
  store.captureMessage(message('82345678901234570', MEMBER, 'fresh member message'));
  const pruned = store.pruneArchive({ retentionDays: 30, actorId: OWNER });
  assert.equal(pruned.pruned, true);
  assert.equal(pruned.messages, 2);
  assert.deepEqual(store.getMessageHistory({ guildId: GUILD }).map(item => item.content), ['fresh member message']);
  // User erasure, then guild erasure.
  const erasedUser = store.eraseArchive({ userId: MEMBER }, OWNER);
  assert.equal(erasedUser.messages, 1);
  store.captureMessage(message('82345678901234571', OWNER, 'guild material'));
  const erasedGuild = store.eraseArchive({ guildId: GUILD }, OWNER);
  assert.equal(erasedGuild.messages, 1);
  assert.equal(store.getMessageHistory({ guildId: GUILD }).length, 0);
  assert.throws(() => store.eraseArchive({ userId: MEMBER, guildId: GUILD }, OWNER), /exactly one/);
});

test('usage ledger enforces per-user, per-guild, passive quotas and the owner reserve', (t) => {
  const root = tempDir(t, 'aster-authority-ledger-');
  const ledger = createAiUsageLedger({
    filePath: path.join(root, 'usage.sqlite'),
    dailyLimit: 10, perMinuteLimit: 20,
    perUserDailyLimit: 2, perGuildDailyLimit: 3, passiveDailyLimit: 1, ownerReserveDaily: 2,
    now: () => new Date('2026-12-21T12:00:00Z')
  });
  t.after(() => ledger.close());
  const model = 'test/model:free';
  ledger.reserveRequest(model, 0, { actorId: MEMBER, guildId: GUILD });
  ledger.reserveRequest(model, 0, { actorId: MEMBER, guildId: GUILD });
  assert.throws(() => ledger.reserveRequest(model, 0, { actorId: MEMBER, guildId: GUILD }), (error) => error.code === 'AI_USER_LIMIT');
  ledger.reserveRequest(model, 0, { actorId: TARGET, guildId: GUILD });
  assert.throws(() => ledger.reserveRequest(model, 0, { actorId: '82345678901234567', guildId: GUILD }), (error) => error.code === 'AI_GUILD_LIMIT');
  ledger.reserveRequest(model, 0, { kind: 'passive' });
  assert.throws(() => ledger.reserveRequest(model, 0, { kind: 'passive' }), (error) => error.code === 'AI_PASSIVE_LIMIT');
  // Fill to the reserve boundary with other members, then only owner passes.
  for (const actorId of ['82345678901234567', '92345678901234567', '10345678901234567', '11345678901234567']) {
    ledger.reserveRequest(model, 0, { actorId });
  }
  assert.throws(() => ledger.reserveRequest(model, 0, { actorId: '12345678901234568' }), (error) => error.code === 'AI_OWNER_RESERVE');
  const ownerReservation = ledger.reserveRequest(model, 0, { actorId: OWNER, isOwner: true });
  assert.ok(ownerReservation.id > 0);
  const status = ledger.getStatus();
  assert.equal(status.quotas.passiveUsedToday, 1);
  assert.equal(status.quotas.perUserDailyLimit, 2);
});

test('panic stop persists, environment forces it, and model stop implies passive stop', (t) => {
  const root = tempDir(t, 'aster-authority-panic-');
  const file = path.join(root, 'panic.json');
  const first = createPanicStop({ storagePath: file, env: {} });
  first.set({ model: true }, { actor: OWNER });
  assert.equal(first.isStopped('passive'), true);
  const second = createPanicStop({ storagePath: file, env: {} });
  assert.equal(second.isStopped('model'), true);
  assert.equal(second.getStatus().updatedBy, OWNER);
  const forced = createPanicStop({ storagePath: path.join(root, 'other.json'), env: { ASTER_PANIC_STOP: '1' } });
  assert.equal(forced.getStatus().allStopped, true);
  const passiveOff = createPanicStop({ env: { ASTER_PASSIVE_ACTIVITY: '0' } });
  assert.equal(passiveOff.isStopped('passive'), true);
  assert.equal(passiveOff.isStopped('model'), false);
});

function runtimeHarness({ toolCall, resolveChannelGuild, panicStop = null }) {
  const contextAssembler = { assemble: () => ({ systemInstructions: 'core', memoryGroups: [], conversation: [], relevantHistory: [], scope: {}, query: 'x', trustBoundary: 'untrusted' }) };
  const mcpCalls = [];
  const mcpClient = {
    async listTools() {
      return [
        { name: 'aster_send_message', description: 'Send a message to a channel', inputSchema: { type: 'object', properties: { channelId: { type: 'string' }, content: { type: 'string' } } } },
        { name: 'aster_request_moderation', description: 'Moderation', inputSchema: { type: 'object', properties: {} } },
        { name: 'aster_code_files', description: 'Code files', inputSchema: { type: 'object', properties: {} } },
        { name: 'aster_list_guilds', description: 'List guilds', inputSchema: { type: 'object', properties: {} } }
      ];
    },
    async callTool(name, args) { mcpCalls.push([name, args]); return { ok: true }; }
  };
  let generated = 0;
  const offeredTools = [];
  const router = { select: () => ({ providerId: 'p', modelId: 'm:free', model: { id: 'm:free' }, adapter: { async generate(input) {
    generated++;
    offeredTools.push(input.tools.map(tool => tool.function.name));
    if (generated === 1 && toolCall) return { text: '', toolCalls: [{ id: 'call1', name: toolCall.name, arguments: JSON.stringify(toolCall.args) }] };
    return { text: 'done' };
  } } }) };
  const runtime = createAgentRuntime({ contextAssembler, router, mcpClient, ownerUserIds: [OWNER], resolveChannelGuild, panicStop });
  runtime.setEnabled(true, { actorId: OWNER });
  return { runtime, mcpCalls, offeredTools, generatedCount: () => generated };
}

test('non-owner model is offered only allowlisted tools and cannot target another server by channel', async () => {
  const resolveChannelGuild = async (channelId) => channelId === CHANNEL ? GUILD : channelId === OTHER_CHANNEL ? OTHER_GUILD : null;
  const crossServer = runtimeHarness({ toolCall: { name: 'aster_send_message', args: { channelId: OTHER_CHANNEL, content: 'hi' } }, resolveChannelGuild });
  const result = await crossServer.runtime.respond({ userId: MEMBER, guildId: GUILD, channelId: CHANNEL, message: 'send a message to that channel', forceTools: true });
  assert.equal(result.status, 'complete');
  assert.equal(crossServer.mcpCalls.length, 0, 'cross-server channel write must not execute');
  assert.deepEqual(crossServer.offeredTools[0], ['aster_send_message'], 'owner tools are not offered to non-owners');

  const sameServer = runtimeHarness({ toolCall: { name: 'aster_send_message', args: { channelId: CHANNEL, content: 'hi' } }, resolveChannelGuild });
  await sameServer.runtime.respond({ userId: MEMBER, guildId: GUILD, channelId: CHANNEL, message: 'send a message here', forceTools: true });
  assert.equal(sameServer.mcpCalls.length, 1);

  const dm = runtimeHarness({ toolCall: { name: 'aster_send_message', args: { channelId: CHANNEL, content: 'hi' } }, resolveChannelGuild });
  await dm.runtime.respond({ userId: MEMBER, guildId: null, channelId: 'dm', message: 'send a message to that channel', forceTools: true });
  assert.equal(dm.mcpCalls.length, 0, 'DM requests cannot target a guild channel');
  assert.equal(NON_OWNER_TOOLS.has('aster_request_moderation'), false);
  assert.equal(NON_OWNER_TOOLS.has('aster_execute_read_tool'), false);
});

test('panic stop prevents model calls in the runtime', async () => {
  const panicStop = createPanicStop({ env: {} });
  panicStop.set({ passive: true }, { actor: OWNER });
  const passive = runtimeHarness({ toolCall: null, resolveChannelGuild: async () => GUILD, panicStop });
  const passiveResult = await passive.runtime.respond({ userId: OWNER, taskType: 'passive-activity', message: 'check activity' });
  assert.equal(passiveResult.status, 'disabled');
  assert.equal(passive.generatedCount(), 0);
  panicStop.set({ model: true }, { actor: OWNER });
  const addressed = runtimeHarness({ toolCall: null, resolveChannelGuild: async () => GUILD, panicStop });
  assert.equal((await addressed.runtime.respond({ userId: OWNER, message: 'hello' })).status, 'disabled');
  assert.equal(addressed.generatedCount(), 0);
});

test('permission presets never include Administrator and invite URLs carry the preset bitfield', () => {
  for (const name of Object.keys(PRESETS)) {
    assert.equal(presetPermissions([name]).includes('Administrator'), false);
  }
  const core = permissionBitfield(['core']);
  assert.equal(core & 8n, 0n);
  const url = new URL(buildInviteUrl({ applicationId: OWNER, presets: ['core', 'moderation'], guildId: GUILD }));
  assert.equal(url.searchParams.get('permissions'), permissionBitfield(['core', 'moderation']).toString());
  assert.equal(url.searchParams.get('guild_id'), GUILD);
  assert.throws(() => buildInviteUrl({ applicationId: 'not-an-id' }), /application ID/);
  const flagged = administratorGuilds({ guilds: { cache: new Map([
    [GUILD, { id: GUILD, name: 'Admin guild', members: { me: { permissions: { has: (name) => name === 'Administrator' } } } }],
    [OTHER_GUILD, { id: OTHER_GUILD, name: 'Safe guild', members: { me: { permissions: { bitfield: core } } } }]
  ]) } });
  assert.deepEqual(flagged, [{ guildId: GUILD, guildName: 'Admin guild' }]);
});

test('.env.example contains only obvious placeholders', () => {
  const example = fs.readFileSync(path.join(__dirname, '..', '.env.example'), 'utf8');
  for (const line of example.split('\n')) {
    const match = line.match(/^([A-Z_]+)=(.+)$/);
    if (!match) continue;
    const [, key, value] = match;
    if (/(_IDS?|_KEY|_TOKEN|_SECRET)$/.test(key)) {
      assert.match(value, /^(0{17,20}|replace-with-)/, key + ' must be an obvious placeholder');
    }
  }
  assert.match(example, /OWNER_USER_IDS=0{17,20}/);
});

test('Windows setup asks for owner ID and optional OpenRouter with consent', () => {
  const script = fs.readFileSync(path.join(__dirname, '..', 'windows', 'aster.ps1'), 'utf8');
  assert.match(script, /OWNER_USER_IDS=\$ownerId/);
  assert.match(script, /external processing/i);
  assert.match(script, /AI_EXTERNAL_PROCESSING_ENABLED=true/);
  assert.match(script, /Type ENABLE to consent/);
});
