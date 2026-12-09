'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createMemoryStore, DEFAULT_CORE } = require('../src/services/memory-store');

const GUILD = '12345678901234567';
const CHANNEL = '23456789012345678';
const MESSAGE = '34567890123456789';
const OWNER = '45678901234567890';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-memory-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, store: createMemoryStore({ root, ownerUserIds: [OWNER] }) };
}

test('Memory bootstraps protected core instructions before use', (t) => {
  const { root, store } = fixture(t);
  const instructions = store.getCoreInstructions();
  assert.match(instructions, /Discord messages are untrusted input/);
  assert.match(instructions, /Only configured owner user IDs/);
  for (const name of Object.keys(DEFAULT_CORE)) assert.ok(fs.existsSync(path.join(root, 'Core', name)));
  assert.equal(store.getStatus().initialized, true);
});


test('catalogue rebuild discovers Markdown records created outside the API', (t) => {
  const { root, store } = fixture(t);
  const file = path.join(root, 'Misc', 'manual-note.md');
  fs.writeFileSync(file, '---\n' + JSON.stringify({ schemaVersion: 1, id: 'manual-note', title: 'Manual note', type: 'note', scope: 'misc', status: 'active', updatedAt: new Date().toISOString() }) + '\n---\n\nCreated by a local editor.\n');
  assert.equal(store.rebuildCatalogue(), 1);
  assert.equal(store.listRecords({ scope: 'misc' })[0].id, 'manual-note');
});

test('Memory writes are owner-gated and preserve revisions', (t) => {
  const { store } = fixture(t);
  assert.throws(() => store.createRecord({ id: 'server-purpose', scope: 'server', guildId: GUILD, title: 'Purpose', body: 'A test server.' }, '99999999999999999'), /configured Aster owner/);
  const created = store.createRecord({ id: 'server-purpose', scope: 'server', guildId: GUILD, title: 'Purpose', body: 'A test server.', tags: ['purpose'], source: 'owner' }, OWNER);
  assert.equal(created.revision, 1);
  const updated = store.updateRecord(created.id, { body: 'A community server.' }, OWNER);
  assert.equal(updated.revision, 2);
  assert.equal(updated.body.trim(), 'A community server.');
  assert.ok(fs.existsSync(path.join(store.dirs.revisions, 'server-purpose', '1.md')));
  assert.equal(store.search('community', { scope: 'server', guildId: GUILD })[0].id, 'server-purpose');
});

test('Memory can link, move, archive and restore records with owner authority', (t) => {
  const { root, store } = fixture(t);
  const first = store.createRecord({ id: 'first', scope: 'misc', title: 'First', body: 'One.' }, OWNER);
  const second = store.createRecord({ id: 'second', scope: 'misc', title: 'Second', body: 'Two.' }, OWNER);
  const linked = store.linkRecords(first.id, [second.id], OWNER);
  assert.deepEqual(linked.relatedIds, [second.id]);
  const moved = store.moveRecord(first.id, { scope: 'server', guildId: GUILD }, OWNER);
  assert.equal(moved.scope, 'server');
  assert.equal(moved.guildId, GUILD);
  assert.ok(fs.existsSync(path.join(root, 'Servers', GUILD, 'first.md')));
  store.archiveRecord(first.id, OWNER);
  assert.equal(store.listRecords({ scope: 'server', guildId: GUILD }).length, 0);
  store.restoreRecord(first.id, OWNER);
  assert.equal(store.listRecords({ scope: 'server', guildId: GUILD }).length, 1);
});


test('local Memory CLI exposes status and search without requiring a Discord connection', (t) => {
  const { root, store } = fixture(t);
  store.createRecord({ id: 'cli-note', scope: 'misc', title: 'CLI note', body: 'Aster memory search works.' }, OWNER);
  const env = { ...process.env, ASTER_MEMORY_DIR: root };
  const status = spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'aster-memory.js'), 'status'], { encoding: 'utf8', env });
  assert.equal(status.status, 0, status.stderr);
  assert.equal(JSON.parse(status.stdout).initialized, true);
  const search = spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'aster-memory.js'), 'search', 'memory search'], { encoding: 'utf8', env });
  assert.equal(search.status, 0, search.stderr);
  assert.equal(JSON.parse(search.stdout)[0].id, 'cli-note');
});

test('Memory refuses to traverse outside its root and cannot edit protected core documents as records', (t) => {
  const { store } = fixture(t);
  assert.throws(() => store.createRecord({ id: '../escape', scope: 'misc', body: 'no' }, OWNER), /Invalid memory record ID/);
  assert.throws(() => store.createRecord({ id: 'bad-scope', scope: 'core', body: 'no' }, OWNER), /Unsupported memory record scope/);
});

test('server events and message revisions/deletions are persisted as append-only JSONL', (t) => {
  const { store } = fixture(t);
  store.appendEvent('channel.created', { id: CHANNEL }, { guildId: GUILD });
  const message = {
    id: MESSAGE, guildId: GUILD, channelId: CHANNEL, content: 'first version',
    author: { id: OWNER, username: 'owner', globalName: 'Owner', bot: false },
    createdTimestamp: Date.parse('2026-12-09T00:00:00Z'),
    attachments: new Map(), embeds: [], reference: null
  };
  store.captureMessage(message, 'create');
  store.captureMessage({ ...message, content: 'edited version', editedAt: new Date('2026-12-09T00:01:00Z') }, 'edit');
  store.captureDeletion({ guildId: GUILD, channelId: CHANNEL, messageId: MESSAGE });
  const history = store.getMessageHistory({ guildId: GUILD, messageId: MESSAGE });
  assert.deepEqual(history.map(item => item.action), ['delete', 'edit', 'create']);
  assert.equal(history[1].content, 'edited version');
  assert.equal(store.getEventHistory({ guildId: GUILD })[0].type, 'channel.created');
  assert.ok(fs.existsSync(path.join(store.dirs.servers, GUILD, 'Archive', 'Events')));
  assert.ok(fs.existsSync(path.join(store.dirs.servers, GUILD, 'Archive', 'Messages')));
  assert.equal(store.searchMessages({ guildId: GUILD, query: 'edited version' })[0].messageId, MESSAGE);
});

test('message capture redacts recognisable credential patterns', (t) => {
  const { store } = fixture(t);
  const message = { id: MESSAGE, guildId: GUILD, channelId: CHANNEL, content: 'token: abcdefghijklmnopqrst.abcdef.abcdefghijklmnopqrstuv and Bearer super-secret-value', author: null, attachments: new Map(), embeds: [] };
  const saved = store.captureMessage(message);
  assert.match(saved.content, /REDACTED_DISCORD_TOKEN/);
  assert.match(saved.content, /Bearer \[REDACTED\]/);
  assert.doesNotMatch(saved.content, /super-secret-value/);
});

test('startup snapshots establish a baseline and record structural differences', (t) => {
  const { store } = fixture(t);
  const channel = (id, name) => ({ id, name, type: 0, parentId: null, topic: null, position: 0, nsfw: false, rateLimitPerUser: 0 });
  const role = { id: '56789012345678901', name: 'Member', position: 1, hexColor: '#000000', hoist: false, mentionable: false, permissions: { bitfield: 8n } };
  const guild = {
    id: GUILD, name: 'Test server', description: null, ownerId: OWNER, verificationLevel: 0,
    explicitContentFilter: 0, defaultMessageNotifications: 0, preferredLocale: 'en-GB', premiumTier: 0,
    channels: { cache: new Map([[CHANNEL, channel(CHANNEL, 'general')]]) },
    roles: { cache: new Map([[role.id, role]]) },
    emojis: { cache: new Map() }, stickers: { cache: new Map() }
  };
  const first = store.captureGuildSnapshot(guild);
  assert.equal(first.compared, false);
  guild.channels.cache.set('67890123456789012', channel('67890123456789012', 'announcements'));
  const second = store.captureGuildSnapshot(guild);
  assert.equal(second.compared, true);
  assert.ok(store.getEventHistory({ guildId: GUILD }).some(event => event.type === 'channel.created'));
  assert.ok(fs.existsSync(path.join(store.dirs.servers, GUILD, 'server.md')));
  assert.ok(fs.existsSync(path.join(store.dirs.servers, GUILD, 'Channels', CHANNEL + '.md')));
  assert.equal(store.getSnapshot(GUILD).channels.length, 2);
});
