'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMemoryStore } = require('../src/services/memory-store');
const { createMemoryWorkspace } = require('../src/services/memory-workspace');

const OWNER = '45678901234567890';
const GUILD_A = '12345678901234567';
const GUILD_B = '12345678901234568';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-memory-workspace-'));
  const store = createMemoryStore({ root, ownerUserIds: [OWNER] });
  const workspace = createMemoryWorkspace({ memoryStore: store, ownerUserIds: [OWNER], allowedGuildIds: [GUILD_A] });
  t.after(() => { store.close(); fs.rmSync(root, { recursive: true, force: true }); });
  return { store, workspace };
}

test('Memory Workspace browses, searches and paginates within explicit scope', (t) => {
  const { store, workspace } = fixture(t);
  store.createRecord({ id: 'misc-a', scope: 'misc', title: 'Aster notes', body: 'General workspace knowledge.' }, OWNER);
  store.createRecord({ id: 'misc-b', scope: 'misc', title: 'Second note', body: 'Another general entry.' }, OWNER);
  store.createRecord({ id: 'guild-a', scope: 'server', guildId: GUILD_A, title: 'Guild A', body: 'Private server knowledge.' }, OWNER);
  store.createRecord({ id: 'guild-b', scope: 'server', guildId: GUILD_B, title: 'Guild B', body: 'Must not appear.' }, OWNER);
  const page = workspace.list({ scope: 'misc', limit: 1 }, OWNER);
  assert.equal(page.total, 2);
  assert.equal(page.records.length, 1);
  assert.equal(page.hasMore, true);
  assert.equal(workspace.list({ scope: 'server', guildId: GUILD_A }, OWNER).records[0].id, 'guild-a');
  assert.throws(() => workspace.list({ scope: 'server', guildId: GUILD_B }, OWNER), /allowlisted server/);
  assert.equal(workspace.get('guild-b', OWNER), null);
});

test('Memory Workspace creates, edits, links and preserves revision history', (t) => {
  const { workspace } = fixture(t);
  const first = workspace.create({ scope: 'misc', title: 'First', body: 'Original detail.', tags: ['one'] }, OWNER);
  const second = workspace.create({ scope: 'misc', title: 'Second', body: 'Related detail.' }, OWNER);
  workspace.update(first.id, { body: 'Revised detail.', title: 'First revised', confidence: 'confirmed', source: 'owner-reviewed' }, OWNER);
  workspace.link(first.id, [second.id], OWNER);
  const detail = workspace.get(first.id, OWNER);
  assert.equal(detail.body, 'Revised detail.');
  assert.equal(detail.confidence, 'confirmed');
  assert.equal(detail.source, 'owner-reviewed');
  assert.equal(detail.related[0].id, second.id);
  assert.ok(workspace.history(first.id, OWNER).some((revision) => revision.body === 'Original detail.'));
});

test('Memory Workspace archives and restores records without losing their scope', (t) => {
  const { workspace } = fixture(t);
  const record = workspace.create({ scope: 'server', guildId: GUILD_A, title: 'Server note', body: 'Keep this.' }, OWNER);
  workspace.archive(record.id, OWNER);
  assert.equal(workspace.list({ scope: 'server', guildId: GUILD_A }, OWNER).total, 0);
  assert.equal(workspace.list({ scope: 'server', guildId: GUILD_A, status: 'archived' }, OWNER).records[0].id, record.id);
  workspace.restore(record.id, OWNER);
  assert.equal(workspace.list({ scope: 'server', guildId: GUILD_A }, OWNER).records[0].id, record.id);
});

test('Memory review queue is owner-only, bounded and applies approved proposals', (t) => {
  const { workspace } = fixture(t);
  const proposal = workspace.propose({ action: 'create', payload: { scope: 'misc', title: 'Reviewed note', body: 'Approved content.' } }, OWNER);
  assert.equal(workspace.getQueue(OWNER)[0].status, 'pending');
  const result = workspace.review(proposal.id, 'approve', OWNER);
  assert.equal(result.proposal.status, 'approved');
  assert.equal(result.result.title, 'Reviewed note');
  assert.equal(workspace.get(result.result.id, OWNER).body, 'Approved content.');
  assert.throws(() => workspace.getQueue('99999999999999999'), /authenticated Aster owner/);
});

test('Memory review queue rejects cross-scope proposals and unsafe targets', (t) => {
  const { workspace } = fixture(t);
  assert.throws(() => workspace.propose({ action: 'create', payload: { scope: 'server', guildId: GUILD_B, title: 'No', body: 'No' } }, OWNER), /allowlisted server/);
  assert.throws(() => workspace.propose({ action: 'archive', recordId: 'unknown' }, OWNER), /authorised scope/);
});


test('duplicate detection flags same-title conflicts and merge requires review while preserving both records', (t) => {
  const { workspace, store } = fixture(t);
  const older = workspace.create({ scope: 'misc', title: 'Community rules', body: 'Original rules.', tags: ['rules'] }, OWNER);
  const newer = workspace.create({ scope: 'misc', title: 'Community rules', body: 'Revised rules.', tags: ['updated'] }, OWNER);
  const candidates = workspace.findDuplicates({ scope: 'misc' }, OWNER);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].kind, 'possible-conflict');
  const proposal = workspace.propose({
    action: 'merge',
    recordId: candidates[0].sourceId,
    payload: { targetId: candidates[0].targetId }
  }, OWNER);
  const reviewed = workspace.review(proposal.id, 'approve', OWNER);
  assert.equal(reviewed.proposal.status, 'approved');
  const target = workspace.get(candidates[0].targetId, OWNER);
  assert.match(target.body, /Revised rules\.|Original rules\./);
  const archived = workspace.list({ scope: 'misc', status: 'archived' }, OWNER);
  assert.ok(archived.records.some((record) => record.id === candidates[0].sourceId));
  assert.ok(store.getRecordHistory(candidates[0].sourceId).length >= 1);
  assert.equal(older.id === newer.id, false);
});

test('Memory Workspace exposes every durable mutation through owner-review proposals', (t) => {
  const { workspace } = fixture(t);
  const first = workspace.create({ scope: 'misc', title: 'Project notes', body: 'Original note.' }, OWNER);
  const second = workspace.create({ scope: 'misc', title: 'Related notes', body: 'Related note.' }, OWNER);

  const copyProposal = workspace.propose({ action: 'copy', recordId: first.id, payload: { title: 'Copied project notes' } }, OWNER);
  const copied = workspace.review(copyProposal.id, 'approve', OWNER).result;
  assert.equal(copied.copiedFrom, first.id);

  const linkProposal = workspace.propose({ action: 'link', recordId: first.id, payload: { relatedIds: [second.id] } }, OWNER);
  workspace.review(linkProposal.id, 'approve', OWNER);
  assert.equal(workspace.get(first.id, OWNER).related[0].id, second.id);

  const metadataProposal = workspace.propose({ action: 'metadata', recordId: first.id, payload: { bookmarked: true, category: 'Project' } }, OWNER);
  workspace.review(metadataProposal.id, 'approve', OWNER);
  assert.equal(workspace.getMetadata(first.id, OWNER).bookmarked, true);
  assert.equal(workspace.getMetadata(first.id, OWNER).category, 'Project');

  const annotationProposal = workspace.propose({ action: 'annotate', recordId: first.id, payload: { note: 'Owner reviewed this note.' } }, OWNER);
  workspace.review(annotationProposal.id, 'approve', OWNER);
  assert.equal(workspace.getMetadata(first.id, OWNER).annotations[0].text, 'Owner reviewed this note.');

  const collectionProposal = workspace.propose({ action: 'create_collection', payload: { scope: 'misc', name: 'Project archive' } }, OWNER);
  const collection = workspace.review(collectionProposal.id, 'approve', OWNER).result;
  const membershipProposal = workspace.propose({
    action: 'update_collection',
    payload: { collectionId: collection.id, action: 'add', recordId: first.id }
  }, OWNER);
  workspace.review(membershipProposal.id, 'approve', OWNER);
  assert.ok(workspace.listCollections({ scope: 'misc' }, OWNER).find(item => item.id === collection.id).recordIds.includes(first.id));

  workspace.archive(second.id, OWNER);
  const restoreProposal = workspace.propose({ action: 'restore', recordId: second.id, payload: {} }, OWNER);
  workspace.review(restoreProposal.id, 'approve', OWNER);
  assert.ok(workspace.get(second.id, OWNER));
});

test('Memory merges cannot cross server or user privacy scopes', (t) => {
  const { workspace } = fixture(t);
  const server = workspace.create({ scope: 'server', guildId: GUILD_A, title: 'Server detail', body: 'Server only.' }, OWNER);
  const general = workspace.create({ scope: 'misc', title: 'Server detail', body: 'General only.' }, OWNER);
  assert.throws(() => workspace.merge(server.id, general.id, OWNER), /same privacy scope/);
});


test('Memory Workspace redacts credential-shaped content before persisting records or proposals', (t) => {
  const { workspace } = fixture(t);
  const secret = 'Bearer super-secret-value';
  const record = workspace.create({ scope: 'misc', title: 'Safe note', body: secret }, OWNER);
  assert.match(record.body, /Bearer \[REDACTED\]/);
  const proposal = workspace.propose({ action: 'create', payload: { scope: 'misc', title: 'Queued safe note', body: secret } }, OWNER);
  assert.match(proposal.payload.body, /Bearer \[REDACTED\]/);
  assert.doesNotMatch(proposal.payload.body, /super-secret-value/);
});


test('Memory Workspace copies without changing the source and compares revisions safely', (t) => {
  const { workspace } = fixture(t);
  const source = workspace.create({ scope: 'misc', title: 'Original', body: 'First version.', tags: ['alpha'] }, OWNER);
  workspace.update(source.id, { title: 'Updated title', body: 'Second version.', tags: ['alpha', 'beta'] }, OWNER);
  const comparison = workspace.compare(source.id, 1, OWNER);
  assert.equal(comparison.fromRevision, 1);
  assert.equal(comparison.toRevision, 2);
  assert.ok(comparison.changes.some(item => item.field === 'body' && item.before === 'First version.' && item.after === 'Second version.'));
  const copied = workspace.copy(source.id, 'Separate copy', OWNER);
  assert.equal(copied.copiedFrom, source.id);
  assert.notEqual(copied.record.id, source.id);
  assert.equal(copied.record.body, 'Second version.');
  assert.equal(workspace.get(source.id, OWNER).status, 'active');
  assert.match(copied.record.source, new RegExp(source.id));
  assert.throws(() => workspace.copy(source.id, 'No access', '99999999999999999'), /authenticated Aster owner/);
  assert.throws(() => workspace.compare(source.id, 2, OWNER), /earlier positive revision/);
});


test('Memory organisation metadata supports bookmarks, pins, categories, aliases, annotations and dates', t => {
  const { workspace } = fixture(t);
  const record = workspace.create({ scope: 'misc', title: 'Azure project notes', body: 'A private project record.' }, OWNER);
  const metadata = workspace.updateMetadata(record.id, {
    bookmarked: true, pinned: true, category: 'Projects', aliases: ['Aster notes', 'Project A'],
    accessLabel: 'personal', expiresAt: '2027-12-31T00:00:00Z', reminderAt: '2027-01-01T00:00:00Z',
    sourceReferences: ['https://example.com/reference']
  }, OWNER);
  assert.equal(metadata.bookmarked, true);
  assert.equal(metadata.pinned, true);
  assert.equal(metadata.category, 'Projects');
  assert.equal(metadata.accessLabel, 'personal');
  assert.equal(workspace.listBookmarks({ scope: 'misc' }, OWNER)[0].id, record.id);
  assert.equal(workspace.listCategories({ scope: 'misc' }, OWNER)[0], 'Projects');
  assert.equal(workspace.findByAlias('project a', OWNER)[0].id, record.id);
  workspace.addAnnotation(record.id, 'Review this at the next audit.', OWNER);
  assert.equal(workspace.getMetadata(record.id, OWNER).annotations.length, 1);
  assert.throws(() => workspace.updateMetadata(record.id, { accessLabel: 'public' }, OWNER), /Unknown Memory access label/);
  assert.throws(() => workspace.updateMetadata(record.id, { sourceReferences: ['file:///private'] }, OWNER), /http\(s\) or aster/);
});

test('Memory collections preserve scope boundaries and persist in SQLite', t => {
  const { store, workspace } = fixture(t);
  const a = workspace.create({ scope: 'server', guildId: GUILD_A, title: 'Guild record A', body: 'A' }, OWNER);
  const b = workspace.create({ scope: 'misc', title: 'General record B', body: 'B' }, OWNER);
  const collection = workspace.createCollection({ scope: 'server', guildId: GUILD_A, name: 'Project references' }, OWNER);
  workspace.updateCollection(collection.id, 'add', a.id, OWNER);
  assert.throws(() => workspace.updateCollection(collection.id, 'add', b.id, OWNER), /same privacy scope/);
  assert.equal(workspace.listCollections({ scope: 'server', guildId: GUILD_A }, OWNER)[0].recordIds[0], a.id);
  assert.throws(() => workspace.createCollection({ scope: 'server', guildId: GUILD_B, name: 'Not allowed' }, OWNER), /allowlisted server/);
  const restarted = createMemoryWorkspace({ memoryStore: store, ownerUserIds: [OWNER], allowedGuildIds: [GUILD_A] });
  assert.equal(restarted.listCollections({ scope: 'server', guildId: GUILD_A }, OWNER)[0].recordIds[0], a.id);
});
