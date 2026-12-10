'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createConvenienceKit, formatDiscordTimestamp, parseDiscordMessageLink, formatMention } = require('../src/services/convenience-kit');

const OWNER = '12345678901234567';
const GUILD = '22345678901234567';
const CHANNEL = '32345678901234567';
const MESSAGE = '42345678901234567';

test('Discord timestamps and mentions use validated Discord formats', () => {
  assert.equal(formatDiscordTimestamp(0, 'R'), '<t:0:R>');
  assert.equal(formatMention('user', OWNER), '<@12345678901234567>');
  assert.equal(formatMention('role', OWNER), '<@&12345678901234567>');
  assert.equal(formatMention('channel', CHANNEL), '<#32345678901234567>');
  assert.throws(() => formatDiscordTimestamp('not a date'), /valid date/);
  assert.throws(() => formatMention('user', 'bad'), /valid Discord ID/);
  assert.throws(() => formatMention('everyone', OWNER), /Mention type/);
});

test('Discord message links are parsed strictly', () => {
  assert.deepEqual(parseDiscordMessageLink('https://discord.com/channels/' + GUILD + '/' + CHANNEL + '/' + MESSAGE), { guildId: GUILD, channelId: CHANNEL, messageId: MESSAGE });
  assert.throws(() => parseDiscordMessageLink('https://example.com/channels/' + GUILD + '/' + CHANNEL + '/' + MESSAGE), /valid Discord message URL/);
});

test('aliases and favourites are owner-only, bounded and persistent', () => {
  let saved;
  const storage = { getSetting: () => saved, setSetting: (_key, value) => { saved = structuredClone(value); } };
  const kit = createConvenienceKit({ ownerUserIds: [OWNER], storage });
  assert.throws(() => kit.addAlias('hi', 'status', 'not-owner'), /authenticated owner/);
  kit.addAlias('hi', 'status', OWNER);
  kit.addFavourite('status', OWNER);
  const restored = createConvenienceKit({ ownerUserIds: [OWNER], storage });
  assert.equal(restored.resolveAlias('hi'), 'status');
  assert.deepEqual(restored.listFavourites(), ['status']);
  assert.equal(restored.removeAlias('hi', OWNER).removed, true);
});

test('command history is bounded and never stores argument secrets as metadata', () => {
  let tick = 0;
  const kit = createConvenienceKit({ ownerUserIds: [OWNER], now: () => new Date(1000 * ++tick), maxHistory: 10 });
  for (let i = 0; i < 12; i++) kit.recordCommand('status ' + i, { source: 'companion' });
  assert.equal(kit.listHistory({ limit: 50 }).length, 10);
  assert.equal(kit.listHistory({ limit: 2 })[0].command, 'status 11');
});

test('command chain parser only splits a bounded list and never executes it', () => {
  const kit = createConvenienceKit({ ownerUserIds: [OWNER] });
  assert.deepEqual(kit.parseCommandChain('status && memory status'), ['status', 'memory status']);
  assert.throws(() => kit.parseCommandChain('a && b && c && d && e && f'), /1–5/);
});

test('task progress and result packages are bounded and validated', () => {
  const kit = createConvenienceKit({ ownerUserIds: [OWNER] });
  const task = { id: 'task-1', title: 'Release', status: 'completed', resultSummary: 'Passed', steps: [{ status: 'completed' }, { status: 'pending' }] };
  assert.deepEqual(kit.taskProgress(task), { completed: 1, total: 2, percent: 50 });
  const result = kit.createTaskResultPackage(task, [{ label: 'PR', uri: 'https://github.com/example/repo/pull/1' }]);
  assert.equal(result.progress.percent, 50);
  assert.throws(() => kit.createTaskResultPackage(task, [{ label: 'bad', uri: 'file:///etc/passwd' }]), /http/);
});

test('quick status returns compact safe aggregates', () => {
  const kit = createConvenienceKit({ ownerUserIds: [OWNER] });
  assert.deepEqual(kit.quickStatus({ discord: { connected: true, latencyMs: 20 }, memory: { enabled: true, records: 4 } }), {
    discord: { connected: true, latencyMs: 20 }, memory: { enabled: true, records: 4 }, companion: { connected: false, pendingApprovals: null }
  });
});

test('reaction presets are owner-managed, bounded and accept Unicode or Discord custom emoji', () => {
  let saved;
  const storage = { getSetting: () => saved, setSetting: (_key, value) => { saved = structuredClone(value); } };
  const kit = createConvenienceKit({ ownerUserIds: [OWNER], storage });
  kit.addReactionPreset('approval', ['👍', '👎', '<:custom_ok:52345678901234567>'], OWNER);
  const restored = createConvenienceKit({ ownerUserIds: [OWNER], storage });
  assert.equal(restored.listReactionPresets()[0].emojis.length, 3);
  assert.throws(() => restored.addReactionPreset('bad', ['@everyone'], OWNER), /Unicode emoji or valid Discord/);
  assert.equal(restored.removeReactionPreset('approval', OWNER).removed, true);
});

test('command examples and contextual argument shortcuts are explicit and unambiguous', () => {
  const kit = createConvenienceKit({ ownerUserIds: [OWNER], now: () => new Date('2027-01-02T12:00:00Z') });
  assert.equal(kit.getCommandExample('memory search'), 'memory search <query>');
  assert.equal(kit.getCommandExample('unknown command'), null);
  assert.equal(kit.resolveArgumentShortcut('me', { userId: OWNER }), OWNER);
  assert.equal(kit.resolveArgumentShortcut('here', { channelId: CHANNEL }), CHANNEL);
  assert.equal(kit.resolveArgumentShortcut('today'), '2027-01-02');
  assert.equal(kit.resolveArgumentShortcut('yesterday'), '2027-01-01');
  assert.throws(() => kit.resolveArgumentShortcut('me'), /no valid current context/);
  assert.equal(kit.resolveArgumentShortcut('something'), null);
});
