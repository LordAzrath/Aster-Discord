'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createToolRegistry } = require('../src/services/tool-registry');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createCodeWorkspace } = require('../src/services/code-workspace');

const GUILD = '12345678901234567';
const OTHER = '22345678901234567';

function fixture() {
  const calls = [];
  const memoryStore = {
    search: (query, filters) => { calls.push(['search', query, filters]); return [{ id: 'note', score: 12 }]; },
    getRecord: (id, filters) => id === 'note' && filters.guildId === GUILD ? { id, scope: 'server', guildId: GUILD, body: 'private' } : null,
    getStatus: () => ({ enabled: true, root: '/private/path', records: 2 }),
    verifyIntegrity: () => ({ ok: true, schemaVersion: 2, ftsAvailable: true }),
    getRecordHistory: (id, limit) => [{ id, revision: 1, scope: 'server', guildId: GUILD, body: 'prior version', limit }, { id, revision: 0, scope: 'server', guildId: OTHER, body: 'other server secret' }],
    getEventHistory: args => [{ guildId: args.guildId, type: args.type || 'message.created' }],
    searchMessages: args => [{ guildId: args.guildId, content: args.query }],
    getMessageHistory: args => [{ guildId: args.guildId, messageId: args.messageId || null }],
    getSnapshot: guildId => ({ guildId, channels: 3 })
  };
  const client = { isReady: () => true, user: { tag: 'Aster#0001' }, ws: { ping: 20 } };
  return { calls, registry: createToolRegistry({ memoryStore, client, allowedGuildIds: [GUILD] }) };
}

test('registry exposes bounded schemas and metadata without handlers or secrets', () => {
  const { registry } = fixture();
  const tools = registry.list();
  assert.deepEqual(tools.map(item => item.name), ['utility.discord_timestamp', 'utility.discord_mention', 'utility.discord_message_link', 'memory.search', 'memory.get', 'memory.status', 'memory.verify', 'memory.history', 'memory.events', 'memory.messages.search', 'memory.messages.list', 'memory.snapshot', 'discord.status', 'discord.messages.search_live']);
  assert.ok(tools.every(item => item.risk === 'read-only'));
  assert.equal(JSON.stringify(tools).includes('/private/path'), false);
});

test('memory search is constrained to servers Aster has joined', async () => {
  const { registry, calls } = fixture();
  const result = await registry.execute('memory.search', { guildId: GUILD, query: 'purpose' }, { scope: 'read', client: 'companion' });
  assert.equal(result.result.results[0].id, 'note');
  assert.equal(calls[0][2].guildId, GUILD);
  await assert.rejects(() => registry.execute('memory.search', { guildId: OTHER, query: 'private' }, { scope: 'read' }), /Aster has not joined this server/);
});

test('record retrieval refuses records from another server scope', async () => {
  const { registry } = fixture();
  assert.equal((await registry.execute('memory.get', { guildId: GUILD, id: 'note' }, { scope: 'read' })).result.body, 'private');
  await assert.rejects(() => registry.execute('memory.get', { guildId: OTHER, id: 'note' }, { scope: 'read' }), /Aster has not joined this server/);
});

test('unknown tools and credentials without read scope fail closed', async () => {
  const { registry } = fixture();
  await assert.rejects(() => registry.execute('filesystem.read', {}, { scope: 'read' }), /Unknown tool/);
  await assert.rejects(() => registry.execute('memory.status', {}, { scope: 'approve' }), /required tool scope/);
});

test('tool input is strictly validated and rejects extra fields', async () => {
  const { registry } = fixture();
  await assert.rejects(() => registry.execute('memory.search', { guildId: GUILD, query: 'x', path: '/etc/passwd' }, { scope: 'read' }), /Unknown tool input field/);
  await assert.rejects(() => registry.execute('memory.search', { guildId: 'bad', query: 'x' }, { scope: 'read' }), /valid Discord ID/);
  await assert.rejects(() => registry.execute('memory.search', { guildId: GUILD, query: '' }, { scope: 'read' }), /length limit/);
});

test('registration rejects duplicate and unsafe tool classifications', () => {
  const { registry } = fixture();
  assert.throws(() => registry.register({ name: 'memory.search', risk: 'read-only', schema: { properties: {} }, handler() {} }), /invalid or already registered/);
  assert.throws(() => registry.register({ name: 'shell.run', risk: 'unrestricted', schema: { properties: {} }, handler() {} }), /Only read-only/);
});

test('Code tools are owner-only and apply file edits immediately without execution', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-code-tools-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const codeWorkspace = createCodeWorkspace({ root: path.join(root, 'Code'), approvalsPath: path.join(root, 'code-approvals.json') });
  const registry = createToolRegistry({ codeWorkspace });
  assert.deepEqual(registry.list({ category: 'code' }).map(item => item.name), ['code.list', 'code.read', 'code.pending', 'code.propose']);
  await assert.rejects(() => registry.execute('code.propose', { operation: 'create', name: 'draft.txt', content: 'draft' }, { scope: 'read' }), /required tool scope/);
  await assert.rejects(() => registry.execute('code.pending', {}, { scope: 'read' }), /required tool scope/);
  const proposal = await registry.execute('code.propose', { operation: 'create', name: 'draft.txt', content: 'draft' }, { scope: 'owner', userId: '12345678901234567' });
  assert.equal(proposal.result.approvalRequired, false);
  assert.equal(proposal.result.executed, true);
  assert.equal(codeWorkspace.listFiles().length, 1);
  const pending = await registry.execute('code.pending', {}, { scope: 'owner', userId: '12345678901234567' });
  assert.equal(pending.result.requests.length, 0);
  assert.equal(codeWorkspace.readFile('draft.txt').content, 'draft');
  await assert.rejects(() => codeWorkspace.propose({ operation: 'run', name: 'draft.txt' }), /Code execution is permanently disabled/);
});


test('delivery tools require owner scope and execute autonomous scheduling', async () => {
  const calls = [];
  const deliveryScheduler = {
    propose: async (input, context) => { calls.push([input, context]); return { id: 'delivery-1', status: 'scheduled' }; },
    fireNow: async (id, context) => { calls.push(['fireNow', id, context]); return { id, status: 'sent' }; },
    getStatus: () => ({ pendingApproval: 1, scheduled: 0 })
  };
  const registry = createToolRegistry({ deliveryScheduler });
  await assert.rejects(() => registry.execute('discord.delivery.propose', { channelId: GUILD, content: 'Hi!', mode: 'immediate', idempotencyKey: 'go-key' }, { scope: 'read' }), /required tool scope/);
  const result = await registry.execute('discord.delivery.propose', { channelId: GUILD, content: 'Hi!', mode: 'immediate', idempotencyKey: 'go-key' }, { scope: 'owner', client: 'aster-ai' });
  assert.equal(result.result.approvalRequired, false);
  assert.equal(result.result.executed, true);
  assert.equal(result.result.delivery.status, 'scheduled');
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].idempotencyKey, 'go-key');
  await assert.rejects(() => registry.execute('discord.delivery.release', { id: '11111111-1111-4111-8111-111111111111' }, { scope: 'read' }), /required tool scope/);
  const released = await registry.execute('discord.delivery.release', { id: '11111111-1111-4111-8111-111111111111' }, { scope: 'owner' });
  assert.equal(released.result.delivery.status, 'sent');
  assert.equal(calls[1][0], 'fireNow');
  assert.equal((await registry.execute('discord.delivery.status', {}, { scope: 'owner' })).result.pendingApproval, 0);
});

test('Historian exposes bounded live reconciliation and export tools', async () => {
  const liveMessage = { id: '32345678901234567', channelId: GUILD, content: 'Live result', createdAt: new Date('2026-12-10T10:00:00Z'), editedAt: null, author: { id: GUILD, username: 'member', bot: false }, attachments: { values: () => [] }, embeds: [], reference: null };
  const client = {
    isReady: () => true, user: { id: 'aster' },
    channels: { fetch: async () => ({
      guildId: GUILD, messages: { fetch: async () => new Map([[liveMessage.id, liveMessage]]) },
      permissionsFor: () => ({ has: () => true })
    }) }
  };
  const calls = [];
  const historian = {
    reconcile: input => { calls.push(input); return { liveFetched: input.liveMessages.length }; },
    exportTimeline: input => ({ format: input.format || 'json' })
  };
  const registry = createToolRegistry({ memoryStore: {}, client, historian, allowedGuildIds: [GUILD] });
  const merged = await registry.execute('memory.timeline.reconcile', { guildId: GUILD, channelId: GUILD, limit: 50 }, { scope: 'read' });
  assert.equal(merged.result.liveFetched, 1);
  assert.equal(calls[0].liveMessages[0].content, 'Live result');
  const exported = await registry.execute('memory.export', { guildId: GUILD, format: 'csv' }, { scope: 'read' });
  assert.equal(exported.result.format, 'csv');
});

test('audit entries record only metadata and are bounded', async () => {
  const { registry } = fixture();
  await registry.execute('memory.status', {}, { scope: 'read', client: 'mcp' });
  const audit = registry.getAudit();
  assert.equal(audit.length, 1);
  assert.equal(audit[0].tool, 'memory.status');
  assert.equal(JSON.stringify(audit).includes('private'), false);
});

test('Historian tools expose bounded events, message search, message listing and snapshots', async () => {
  const { registry } = fixture();
  const events = await registry.execute('memory.events', { guildId: GUILD, limit: 10 }, { scope: 'read' });
  assert.equal(events.result.events[0].guildId, GUILD);
  const messages = await registry.execute('memory.messages.search', { guildId: GUILD, query: 'hello' }, { scope: 'read' });
  assert.equal(messages.result.results[0].content, 'hello');
  const history = await registry.execute('memory.messages.list', { guildId: GUILD, messageId: '32345678901234567' }, { scope: 'read' });
  assert.equal(history.result.messages[0].messageId, '32345678901234567');
  const snapshot = await registry.execute('memory.snapshot', { guildId: GUILD }, { scope: 'read' });
  assert.equal(snapshot.result.snapshot.channels, 3);
});

test('Memory integrity and revision history tools expose safe bounded results only for joined servers only in joined server scope', async () => {
  const { registry } = fixture();
  const integrity = await registry.execute('memory.verify', {}, { scope: 'read' });
  assert.equal(integrity.result.ok, true);
  const history = await registry.execute('memory.history', { guildId: GUILD, id: 'note', limit: 5 }, { scope: 'read' });
  assert.equal(history.result.revisions.length, 1);
  assert.equal(history.result.revisions[0].body, 'prior version');
  await assert.rejects(() => registry.execute('memory.history', { guildId: OTHER, id: 'note' }, { scope: 'read' }), /Aster has not joined this server/);
});

test('utility tools format timestamps and mentions without triggering Discord mentions', async () => {
  const { registry } = fixture();
  const timestamp = await registry.execute('utility.discord_timestamp', { value: '1970-01-01T00:00:00.000Z', style: 'R' }, { scope: 'read' });
  assert.equal(timestamp.result.timestamp, '<t:0:R>');
  const mention = await registry.execute('utility.discord_mention', { kind: 'user', id: GUILD }, { scope: 'read' });
  assert.equal(mention.result.mention, '<@' + GUILD + '>');
  assert.deepEqual(mention.result.allowedMentions, { parse: [] });
  const link = await registry.execute('utility.discord_message_link', { url: 'https://discord.com/channels/' + GUILD + '/' + OTHER + '/32345678901234567' }, { scope: 'read' });
  assert.equal(link.result.guildId, GUILD);
});
