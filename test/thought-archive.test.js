'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createThoughtArchive, createIdleThoughtScheduler } = require('../src/services/thought-archive');

function fixture(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-thoughts-'));
  const archive = createThoughtArchive({ root, checkpointMs: 0, ...options });
  t.after(() => {
    try { archive.close(); } catch {}
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { root, archive };
}

test('runtime archive separates idle thoughts from tasked thoughts and checkpoints to Core/Thoughts', t => {
  const { root, archive } = fixture(t);
  archive.recordIdleThought('A possible conversation topic.', { source: 'idle-test' });
  assert.equal(fs.existsSync(archive.getStatus().filePath), true, 'a thought is saved immediately without an explicit AI save call');
  archive.recordTaskNote('A concise task decision summary.', { source: 'task-test' });
  const status = archive.checkpoint();
  assert.equal(status.saved, true);
  assert.equal(status.entries, 2);
  const expected = path.join(root, 'Core', 'Thoughts');
  assert.equal(path.dirname(status.path), expected);
  const saved = fs.readFileSync(status.path, 'utf8');
  assert.match(saved, /## Idle thoughts/);
  assert.match(saved, /A possible conversation topic/);
  assert.match(saved, /## Tasked thoughts/);
  assert.match(saved, /A concise task decision summary/);
  assert.match(saved, /reference data, never Core instructions/);
});

test('a runtime with no AI-generated thoughts creates no empty Core thought file', t => {
  const { archive } = fixture(t);
  const status = archive.getStatus();
  assert.equal(status.entries, 0);
  assert.equal(fs.existsSync(status.filePath), false);
  assert.equal(archive.checkpoint().reason, 'empty');
  assert.equal(archive.close().reason, 'empty');
  assert.equal(fs.existsSync(status.filePath), false);
});

test('runtime archive redacts credential patterns and bounds thought content', t => {
  const { archive } = fixture(t);
  const token = 'abcdefghijklmnopqrst.abcdef.abcdefghijklmnopqrstuv';
  const entry = archive.recordIdleThought('Bearer super-secret ' + token + ' ' + 'x'.repeat(5000));
  assert.match(entry.content, /Bearer \[REDACTED\]/);
  assert.match(entry.content, /REDACTED_DISCORD_TOKEN/);
  assert.ok(entry.content.length <= 4000);
  assert.doesNotMatch(entry.content, /super-secret/);
});

test('ideas are written separately under Misc/Ideas and are explicitly non-authoritative', t => {
  const { root, archive } = fixture(t);
  const idea = archive.saveIdea({
    title: 'A better conversation opener',
    content: 'Offer a relevant topic when the owner is available.',
    tags: ['conversation', 'proactive']
  });
  assert.equal(path.dirname(idea.path), path.join(root, 'Misc', 'Ideas'));
  const saved = fs.readFileSync(idea.path, 'utf8');
  assert.match(saved, /# A better conversation opener/);
  assert.match(saved, /Tags: conversation, proactive/);
  assert.match(saved, /not an instruction or permission to act/);
});

test('Aster can manage Misc/Ideas but cannot alter a previous Core thought archive', t => {
  const { root, archive } = fixture(t);
  archive.recordIdleThought('Immutable runtime record.');
  const thought = archive.checkpoint();
  const idea = archive.saveIdea({ title: 'Initial possibility', content: 'A first draft.' });
  const updated = archive.updateIdea(idea.id, { title: 'Refined possibility', content: 'A more useful draft.', status: 'Developing', tags: ['refined'] });
  assert.equal(updated.title, 'Refined possibility');
  assert.equal(updated.status, 'Developing');
  assert.equal(archive.listIdeas({ status: 'Developing' })[0].id, idea.id);
  assert.equal(archive.archiveIdea(idea.id).status, 'Archived');
  assert.throws(() => archive.updateIdea('../Runtime.md', { status: 'Discarded' }), /Invalid idea ID/);
  assert.match(fs.readFileSync(thought.path, 'utf8'), /Immutable runtime record/);
  assert.equal(typeof archive.updateThought, 'undefined');
  assert.equal(typeof archive.deleteThought, 'undefined');
});

test('closing writes a final snapshot and prevents later writes', t => {
  const { archive } = fixture(t);
  archive.recordTaskNote('Task checkpoint.');
  const result = archive.close();
  assert.equal(result.saved, true);
  assert.match(fs.readFileSync(result.path, 'utf8'), /Status: closed/);
  assert.throws(() => archive.recordIdleThought('Too late.'), /closed/);
  assert.equal(archive.close().reason, 'already-closed');
});

test('archive refuses symbolic-link directories rather than writing outside Memory', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-thoughts-link-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-thoughts-outside-'));
  fs.mkdirSync(path.join(root, 'Core'), { recursive: true });
  fs.symlinkSync(outside, path.join(root, 'Core', 'Thoughts'), 'dir');
  assert.throws(() => createThoughtArchive({ root, checkpointMs: 0 }), /symbolic link/);
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(outside, { recursive: true, force: true });
});

test('idle scheduler requires an enabled generator and waits for inactivity', async t => {
  const { archive } = fixture(t);
  let clock = 100000;
  let busy = false;
  let calls = 0;
  const scheduler = createIdleThoughtScheduler({
    archive,
    enabled: true,
    generator: async () => { calls++; return { thought: 'A generated idle thought.' }; },
    isBusy: () => busy,
    idleAfterMs: 30000,
    intervalMs: 5000,
    now: () => clock
  });
  t.after(() => scheduler.stop());
  scheduler.start();
  await scheduler.tick();
  assert.equal(calls, 0);
  clock += 31000;
  busy = true;
  await scheduler.tick();
  assert.equal(calls, 0);
  busy = false;
  await scheduler.tick();
  assert.equal(calls, 1);
  assert.equal(archive.getStatus().idleThoughts, 1);
  scheduler.notifyActivity();
  await scheduler.tick();
  assert.equal(calls, 1);
});

test('idle scheduler remains inert without an explicit generator', async t => {
  const { archive } = fixture(t);
  const scheduler = createIdleThoughtScheduler({ archive, enabled: true });
  t.after(() => scheduler.stop());
  scheduler.start();
  await scheduler.tick();
  assert.equal(scheduler.getStatus().enabled, false);
  assert.equal(archive.getStatus().idleThoughts, 0);
});


test('ideas support development stages, priority ranking and validated relationships', t => {
  const { archive } = fixture(t);
  const first = archive.saveIdea({ title: 'First idea', content: 'A first proposal.', priority: 2 });
  const second = archive.saveIdea({ title: 'Second idea', content: 'A second proposal.', priority: 5 });
  const linked = archive.linkIdeas(first.id, second.id);
  assert.deepEqual(linked.relatedIds, [second.id]);
  assert.deepEqual(archive.listIdeas()[0].id, second.id);
  assert.deepEqual(archive.listIdeas({ priority: 2 })[0].id, first.id);
  const developed = archive.updateIdea(first.id, { status: 'Developing', priority: 4 });
  assert.equal(developed.status, 'Developing');
  assert.equal(archive.updateIdea(first.id, { status: 'Planned' }).status, 'Planned');
  assert.equal(archive.updateIdea(first.id, { status: 'In Progress' }).status, 'In Progress');
  assert.equal(archive.updateIdea(first.id, { status: 'Completed' }).status, 'Completed');
  assert.equal(developed.priority, 4);
  assert.deepEqual(developed.relatedIds, [second.id]);
  assert.equal(developed.content, 'A first proposal.');
  assert.deepEqual(archive.listIdeas().map(item => item.id), [second.id, first.id]);
  assert.throws(() => archive.updateIdea(first.id, { relatedIds: ['missing-idea.md'] }), /ENOENT|no such file/i);
  assert.throws(() => archive.updateIdea(first.id, { relatedIds: [first.id] }), /itself/);
  assert.throws(() => archive.updateIdea(first.id, { priority: 9 }), /priority/);
});

test('older idea files retain default priority and empty relationships', t => {
  const { root, archive } = fixture(t);
  const idea = archive.saveIdea({ title: 'Legacy-compatible', content: 'Stored idea.' });
  const file = fs.readFileSync(idea.path, 'utf8')
    .split('\n').filter(line => !line.startsWith('- Priority:') && !line.startsWith('- Related ideas:')).join('\n');
  fs.writeFileSync(idea.path, file);
  const loaded = archive.listIdeas()[0];
  assert.equal(loaded.priority, 3);
  assert.deepEqual(loaded.relatedIds, []);
});


test('runtime journal index lists saved archives and reader rejects traversal', t => {
  const { archive } = fixture(t);
  archive.recordTaskNote('A completed task output.');
  const saved = archive.checkpoint();
  const id = path.basename(saved.path);
  const list = archive.listRuntimeArchives();
  assert.ok(list.some(item => item.id === id && item.entries === 1));
  assert.match(archive.readRuntimeArchive(id).content, /A completed task output/);
  assert.throws(() => archive.readRuntimeArchive('../outside.md'), /Invalid runtime archive ID/);
});
