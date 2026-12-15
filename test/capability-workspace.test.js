'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMemoryStore } = require('../src/services/memory-store');
const { createCapabilityWorkspace } = require('../src/services/capability-workspace');

const OWNER = '12345678901234567';
const OTHER = '22345678901234567';
const GUILD = '32345678901234567';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-capability-workspace-'));
  const storage = createMemoryStore({ root, ownerUserIds: [OWNER] });
  const workspace = createCapabilityWorkspace({ storage, ownerUserIds: [OWNER], allowedGuildIds: [GUILD] });
  t.after(() => { storage.close(); fs.rmSync(root, { recursive: true, force: true }); });
  return { root, storage, workspace };
}

test('calendar records persist with validated dates, timezone and countdowns', t => {
  const { root, storage, workspace } = fixture(t);
  const event = workspace.createCalendarEvent({ title: 'Release review', startAt: '2027-01-01T12:00:00Z', timezone: 'Europe/London', guildId: GUILD }, OWNER);
  assert.equal(event.status, 'scheduled');
  assert.equal(workspace.listCalendar({ guild: GUILD }, OWNER)[0].id, event.id);
  assert.throws(() => workspace.createCalendarEvent({ title: 'Bad', startAt: 'not-a-date' }, OWNER), /valid date-time/);
  assert.throws(() => workspace.createCalendarEvent({ title: 'Bad timezone', startAt: '2027-01-01T12:00:00Z', timezone: 'Mars/Olympus' }, OWNER), /IANA timezone/);
  storage.close();
  const reopenedStorage = createMemoryStore({ root, ownerUserIds: [OWNER] });
  const reopened = createCapabilityWorkspace({ storage: reopenedStorage, ownerUserIds: [OWNER], allowedGuildIds: [GUILD] });
  assert.equal(reopened.listCalendar({ guild: GUILD }, OWNER)[0].title, 'Release review');
  reopenedStorage.close();
});

test('quiet hours support overnight windows and explicit timezone', t => {
  const { workspace } = fixture(t);
  workspace.setQuietHours({ enabled: true, start: '22:00', end: '07:00', timezone: 'UTC' }, OWNER);
  assert.equal(workspace.isQuietHours(new Date('2027-01-01T23:30:00Z')), true);
  assert.equal(workspace.isQuietHours(new Date('2027-01-01T06:30:00Z')), true);
  assert.equal(workspace.isQuietHours(new Date('2027-01-01T12:00:00Z')), false);
  assert.throws(() => workspace.setQuietHours({ enabled: true, start: '22:00', end: '22:00', timezone: 'UTC' }, OWNER), /two different/);
});

test('custom event rules are owner-defined, cooldown-limited and never execute actions', t => {
  const { workspace } = fixture(t);
  const rule = workspace.createEventRule({
    name: 'Help requests', enabled: true, priority: 5, cooldownSeconds: 60,
    conditions: { guildId: GUILD, category: 'message', contentIncludes: 'help' },
    actions: [{ type: 'notify_owner', payload: { title: 'Possible help request' } }]
  }, OWNER);
  const input = { guildId: GUILD, category: 'message', content: 'Can someone help me?' };
  const matches = workspace.matchEvent(input);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].ruleId, rule.id);
  assert.match(matches[0].note, /not executed/);
  assert.equal(workspace.matchEvent(input).length, 0);
  assert.equal(workspace.listEventRuleHistory(OWNER)[0].ruleId, rule.id);
  assert.throws(() => workspace.createEventRule({ name: 'Unsafe', conditions: { arbitraryCode: 'run' } }, OWNER), /unsupported fields/);
  assert.throws(() => workspace.createEventRule({ name: 'Other guild', conditions: { guildId: '42345678901234567' } }, OWNER), /server Aster has joined/);
});

test('scheduled Discord actions remain drafts until separately approved and are never executed here', t => {
  const { workspace } = fixture(t);
  const draft = workspace.createScheduledAction({ type: 'send_message', runAt: '2027-01-01T12:00:00Z', guildId: GUILD, payload: { channelId: '42345678901234567', content: 'Hello' } }, OWNER);
  assert.equal(draft.status, 'draft');
  assert.equal(draft.executedAt, null);
  assert.throws(() => workspace.approveScheduledAction(draft.id, { approved: false }, OWNER), /explicit confirmation/);
  const approved = workspace.approveScheduledAction(draft.id, { approved: true }, OWNER);
  assert.equal(approved.status, 'approved-pending-integration');
  assert.equal(approved.executedAt, null);
});

test('member notes, server resources and event bookmarks are allowlist-scoped', t => {
  const { workspace } = fixture(t);
  const note = workspace.addMemberNote(GUILD, OTHER, 'Owner-only context.', OWNER);
  assert.equal(workspace.listMemberNotes(GUILD, OTHER, OWNER)[0].id, note.id);
  const resource = workspace.addResource({ guildId: GUILD, title: 'Rules', url: 'https://example.com/rules' }, OWNER);
  assert.equal(workspace.listResources(GUILD, OWNER)[0].id, resource.id);
  const bookmark = workspace.bookmarkEvent(GUILD, 'scheduled-event-1', 'Important event', OWNER);
  assert.equal(workspace.listEventBookmarks(GUILD, OWNER)[0].id, bookmark.id);
  assert.throws(() => workspace.addMemberNote('42345678901234567', OTHER, 'No access', OWNER), /server Aster has joined/);
  assert.throws(() => workspace.addResource({ guildId: GUILD, title: 'Bad', url: 'file:///secret' }, OWNER), /http\(s\) URL/);
});

test('free provider capability profiles are metadata-only and tool results are references, not executable instructions', t => {
  const { workspace } = fixture(t);
  const profile = workspace.setProviderProfile({ providerId: 'free-provider', modelId: 'free-model', free: true, capabilities: ['text', 'json'] }, OWNER);
  assert.equal(profile.metadataOnly, true);
  assert.throws(() => workspace.setProviderProfile({ providerId: 'paid-provider', modelId: 'paid-model', free: false }, OWNER), /Only explicitly free/);
  const reference = workspace.saveToolResult({ tool: 'memory.search', summary: 'Found two matching records.', guildId: GUILD }, OWNER);
  assert.equal(workspace.listToolResults(OWNER)[0].id, reference.id);
  assert.throws(() => workspace.listToolResults(OTHER), /authenticated configured owner/);
});


test('server role presets and welcome profiles remain inert configuration templates', t => {
  const { workspace } = fixture(t);
  const role = workspace.createRolePreset({ guildId: GUILD, name: 'New member baseline', roleIds: ['42345678901234567'], note: 'Review hierarchy before applying.' }, OWNER);
  assert.equal(role.mode, 'proposal-template-only');
  assert.match(role.warning, /does not assign roles/);
  const welcome = workspace.setWelcomeProfile({ guildId: GUILD, channelId: '52345678901234567', message: 'Welcome to the server.' }, OWNER);
  assert.equal(welcome.active, false);
  assert.equal(welcome.status, 'draft');
  assert.match(welcome.note, /No automatic welcome message/);
  assert.throws(() => workspace.setWelcomeProfile({ guildId: GUILD, channelId: 'bad', message: 'Hello' }, OWNER), /valid channel ID/);
});

test('server configuration snapshots are bounded and explicitly non-restorable', t => {
  const { workspace } = fixture(t);
  const saved = workspace.saveConfigSnapshot(GUILD, {
    reason: 'before-layout-change',
    guild: { id: GUILD, name: 'Test server' },
    counts: { channels: 2, roles: 3 },
    channels: [{ id: '42345678901234567', name: 'general' }],
    roles: [{ id: '52345678901234567', name: 'Member' }]
  }, OWNER);
  assert.equal(saved.restorable, false);
  assert.equal(workspace.listConfigSnapshots(GUILD, OWNER)[0].id, saved.id);
  assert.throws(() => workspace.saveConfigSnapshot(GUILD, { channels: ['x'.repeat(61000)] }, OWNER), /60 KB/);
});

test('activity summaries report captured-history coverage and remain owner-only', t => {
  const { workspace } = fixture(t);
  const channel = workspace.getChannelActivity(GUILD, '42345678901234567', OWNER);
  const member = workspace.getMemberActivity(GUILD, OTHER, OWNER);
  assert.match(channel.coverage, /captured history only/);
  assert.match(member.coverage, /not a complete live member activity report/);
  assert.throws(() => workspace.getMemberActivity(GUILD, OTHER, OTHER), /authenticated configured owner/);
});

test('Discord message bookmarks store references and private annotations without copying message content', t => {
  const { workspace } = fixture(t);
  const bookmark = workspace.bookmarkMessage(GUILD, '42345678901234567', '52345678901234567', 'Review this later.', OWNER);
  assert.equal(bookmark.note, 'Review this later.');
  assert.equal(Object.hasOwn(bookmark, 'content'), false);
  const annotated = workspace.annotateMessageBookmark(GUILD, bookmark.messageId, 'Context from the owner.', OWNER);
  assert.equal(annotated.annotations.length, 1);
  assert.equal(workspace.listMessageBookmarks(GUILD, OWNER)[0].messageId, bookmark.messageId);
  assert.throws(() => workspace.bookmarkMessage('42345678901234567', '42345678901234567', '52345678901234567', '', OWNER), /server Aster has joined/);
  assert.throws(() => workspace.annotateMessageBookmark(GUILD, '62345678901234567', 'No bookmark', OWNER), /Bookmark the message before annotating it/);
});
