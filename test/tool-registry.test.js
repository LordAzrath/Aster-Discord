'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createToolRegistry } = require('../src/services/tool-registry');

const GUILD = '12345678901234567';
const OTHER = '22345678901234567';

function fixture() {
  const calls = [];
  const memoryStore = {
    search: (query, filters) => { calls.push(['search', query, filters]); return [{ id: 'note', score: 12 }]; },
    getRecord: (id, filters) => id === 'note' && filters.guildId === GUILD ? { id, scope: 'server', guildId: GUILD, body: 'private' } : null,
    getStatus: () => ({ enabled: true, root: '/private/path', records: 2 }),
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
  assert.deepEqual(tools.map(item => item.name), ['memory.search', 'memory.get', 'memory.status', 'memory.events', 'memory.messages.search', 'memory.messages.list', 'memory.snapshot', 'discord.status']);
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

test('proposal-classified tools cannot execute through the read-only registry', async () => {
  const { registry } = fixture();
  registry.register({
    name: 'discord.send',
    risk: 'proposal',
    schema: { required: [], properties: {} },
    handler: async () => ({ sent: true })
  });
  await assert.rejects(() => registry.execute('discord.send', {}, { scope: 'propose' }), /approval broker/);
});

test('schema validation rejects whitespace-only values and malformed registrations', async () => {
  const { registry } = fixture();
  await assert.rejects(() => registry.execute('memory.search', { guildId: GUILD, query: '   ' }, { scope: 'read' }), /non-empty string/);
  assert.throws(() => registry.register({
    name: 'bad.schema', risk: 'read-only',
    schema: { required: ['missing'], properties: {} }, handler: () => ({})
  }), /required fields/);
  assert.throws(() => registry.register({
    name: 'bad.field', risk: 'read-only',
    schema: { properties: { path: { type: 'unbounded' } } }, handler: () => ({})
  }), /unsupported field/);
});

test('tool results are JSON-only and bounded; failures leave metadata-only audit entries', async () => {
  const { registry } = fixture();
  registry.register({
    name: 'memory.large', risk: 'read-only',
    schema: { properties: {} },
    handler: () => ({ value: 'x'.repeat(300 * 1024) })
  });
  await assert.rejects(() => registry.execute('memory.large', {}, { scope: 'read' }), /256 KiB/);
  const last = registry.getAudit().at(-1);
  assert.equal(last.tool, 'memory.large');
  assert.equal(last.status, 'failed');
  assert.equal(JSON.stringify(registry.getAudit()).includes('xxx'), false);
});
