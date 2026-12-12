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
  assert.deepEqual(tools.map(item => item.name), ['utility.discord_timestamp', 'utility.discord_mention', 'utility.discord_message_link', 'memory.search', 'memory.get', 'memory.status', 'memory.verify', 'memory.history', 'memory.events', 'memory.messages.search', 'memory.messages.list', 'memory.snapshot', 'discord.status']);
  assert.ok(tools.every(item => item.risk === 'read-only'));
  assert.equal(JSON.stringify(tools).includes('/private/path'), false);
});

test('memory search is constrained to the supplied allowlisted guild', async () => {
  const { registry, calls } = fixture();
  const result = await registry.execute('memory.search', { guildId: GUILD, query: 'purpose' }, { scope: 'read', client: 'companion' });
  assert.equal(result.result.results[0].id, 'note');
  assert.equal(calls[0][2].guildId, GUILD);
  await assert.rejects(() => registry.execute('memory.search', { guildId: OTHER, query: 'private' }, { scope: 'read' }), /not allowlisted/);
});

test('record retrieval refuses records from another scope or guild', async () => {
  const { registry } = fixture();
  assert.equal((await registry.execute('memory.get', { guildId: GUILD, id: 'note' }, { scope: 'read' })).result.body, 'private');
  await assert.rejects(() => registry.execute('memory.get', { guildId: OTHER, id: 'note' }, { scope: 'read' }), /not allowlisted/);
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

test('Code tools are owner-only and only create approval proposals', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-code-tools-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const codeWorkspace = createCodeWorkspace({ root: path.join(root, 'Code'), approvalsPath: path.join(root, 'code-approvals.json') });
  const registry = createToolRegistry({ codeWorkspace });
  assert.deepEqual(registry.list({ category: 'code' }).map(item => item.name), ['code.list', 'code.read', 'code.propose']);
  await assert.rejects(() => registry.execute('code.propose', { operation: 'create', name: 'draft.txt', content: 'draft' }, { scope: 'read' }), /required tool scope/);
  const proposal = await registry.execute('code.propose', { operation: 'create', name: 'draft.txt', content: 'draft' }, { scope: 'owner', userId: '12345678901234567' });
  assert.equal(proposal.result.approvalRequired, true);
  assert.equal(codeWorkspace.listFiles().length, 0);
  await codeWorkspace.approve(proposal.result.action.id);
  assert.equal(codeWorkspace.readFile('draft.txt').content, 'draft');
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

test('Memory integrity and revision history tools expose safe bounded results', async () => {
  const { registry } = fixture();
  const integrity = await registry.execute('memory.verify', {}, { scope: 'read' });
  assert.equal(integrity.result.ok, true);
  const history = await registry.execute('memory.history', { guildId: GUILD, id: 'note', limit: 5 }, { scope: 'read' });
  assert.equal(history.result.revisions.length, 1);
  assert.equal(history.result.revisions[0].body, 'prior version');
  await assert.rejects(() => registry.execute('memory.history', { guildId: OTHER, id: 'note' }, { scope: 'read' }), /not allowlisted/);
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
