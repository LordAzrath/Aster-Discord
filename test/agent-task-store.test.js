'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAgentTaskStore } = require('../src/services/agent-task-store');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-task-store-'));
  const store = createAgentTaskStore({ root });
  t.after(() => { try { store.close(); } catch {} fs.rmSync(root, { recursive: true, force: true }); });
  return { root, store };
}

test('task journal persists task lifecycle, bounded steps and checkpoints', t => {
  const { root, store } = fixture(t);
  const task = store.createTask({
    title: 'Prepare a release',
    goal: 'Prepare a reviewed release plan.',
    steps: [{ title: 'Inspect repository' }, { title: 'Run checks', replaySafe: true, idempotencyKey: 'release-check-001' }]
  });
  assert.equal(task.status, 'queued');
  assert.equal(task.steps.length, 2);
  store.transition(task.id, 'running');
  const updated = store.checkpoint(task.id, { stepId: 'step-1', status: 'completed', summary: 'Repository inspection completed.' });
  assert.equal(updated.steps[0].status, 'completed');
  assert.equal(store.getStatus().active, 1);
  store.close();
  const reopened = createAgentTaskStore({ root });
  assert.equal(reopened.getTask(task.id).steps[0].checkpoint.summary, 'Repository inspection completed.');
  reopened.close();
  assert.equal(fs.statSync(path.join(root, 'Tasks', 'tasks.json')).isFile(), true);
  assert.equal(fs.statSync(path.join(root, 'Tasks')).isDirectory(), true);
});

test('running tasks are marked interrupted on restart and never replay automatically', t => {
  const { root, store } = fixture(t);
  const task = store.createTask({ title: 'Potentially unsafe task', steps: [{ title: 'Write to Discord' }] });
  store.transition(task.id, 'running');
  store.checkpoint(task.id, { stepId: 'step-1', status: 'running' });
  store.close();
  const reopened = createAgentTaskStore({ root });
  t.after(() => reopened.close());
  const recovered = reopened.getTask(task.id);
  assert.equal(recovered.status, 'interrupted');
  assert.equal(recovered.steps[0].status, 'interrupted');
  assert.equal(recovered.recovery.status, 'review-required');
  assert.throws(() => reopened.resume(task.id), /explicit owner approval/);
  assert.throws(() => reopened.resume(task.id, { approved: true }), /uncertain step/);
  reopened.close();
});

test('explicitly approved recovery only requeues replay-safe idempotent steps', t => {
  const { root, store } = fixture(t);
  const task = store.createTask({ title: 'Safe check', steps: [{ title: 'Read-only check', replaySafe: true, idempotencyKey: 'read-check-001' }] });
  store.transition(task.id, 'running');
  store.checkpoint(task.id, { stepId: 'step-1', status: 'running' });
  store.close();
  const reopened = createAgentTaskStore({ root });
  t.after(() => reopened.close());
  assert.equal(reopened.resume(task.id, { approved: true }).status, 'queued');
  reopened.close();
});

test('idempotency keys prevent duplicate task creation and reject conflicting reuse', t => {
  const { store } = fixture(t);
  const first = store.createTask({ title: 'One task', goal: 'Do one thing', idempotencyKey: 'same-task-key' });
  const repeated = store.createTask({ title: 'One task', goal: 'Do one thing', idempotencyKey: 'same-task-key' });
  assert.equal(repeated.id, first.id);
  assert.throws(() => store.createTask({ title: 'Different task', goal: 'Other thing', idempotencyKey: 'same-task-key' }), /different task/);
});

test('task store enforces bounded plans and valid state transitions', t => {
  const { store } = fixture(t);
  assert.throws(() => store.createTask({ title: 'Too many', steps: Array.from({ length: 26 }, (_, i) => 'Step ' + i) }), /at most 25/);
  const task = store.createTask({ title: 'Simple' });
  assert.throws(() => store.transition(task.id, 'completed'), /Invalid task transition/);
  store.transition(task.id, 'running');
  store.transition(task.id, 'completed', { resultSummary: 'Finished.' });
  assert.throws(() => store.transition(task.id, 'running'), /Invalid task transition/);
});


test('pausing a task interrupts its active step and requires safe explicit resumption', t => {
  const { store } = fixture(t);
  const task = store.createTask({ title: 'Pause-safe work', steps: [{ title: 'Read-only inspection', replaySafe: true, idempotencyKey: 'pause-read-001' }] });
  store.transition(task.id, 'running');
  store.checkpoint(task.id, { stepId: 'step-1', status: 'running' });
  const paused = store.transition(task.id, 'paused');
  assert.equal(paused.steps[0].status, 'interrupted');
  assert.throws(() => store.transition(task.id, 'queued'), /Invalid task transition/);
  assert.equal(store.resume(task.id, { approved: true }).status, 'queued');
});

test('a task cannot be marked completed while planned steps remain unfinished', t => {
  const { store } = fixture(t);
  const task = store.createTask({ title: 'Incomplete plan', steps: ['Inspect', 'Verify'] });
  store.transition(task.id, 'running');
  assert.throws(() => store.transition(task.id, 'completed'), /steps remain unfinished/);
  store.checkpoint(task.id, { stepId: 'step-1', status: 'completed' });
  assert.throws(() => store.transition(task.id, 'completed'), /steps remain unfinished/);
  store.checkpoint(task.id, { stepId: 'step-2', status: 'completed' });
  assert.equal(store.transition(task.id, 'completed').status, 'completed');
});

test('corrupt task data is not overwritten during recovery', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-task-corrupt-'));
  const directory = path.join(root, 'Tasks');
  fs.mkdirSync(directory);
  fs.writeFileSync(path.join(directory, 'tasks.json'), '{bad json');
  assert.throws(() => createAgentTaskStore({ root }), /invalid JSON/);
  assert.equal(fs.readFileSync(path.join(directory, 'tasks.json'), 'utf8'), '{bad json');
  fs.rmSync(root, { recursive: true, force: true });
});


test('task dependencies are cycle-checked and block execution until prerequisites complete', t => {
  const { store } = fixture(t);
  assert.throws(() => store.createTask({ title: 'Cycle', steps: [
    { id: 'a', title: 'A', dependsOn: ['b'] },
    { id: 'b', title: 'B', dependsOn: ['a'] }
  ] }), /cannot contain cycles/);
  const task = store.createTask({ title: 'Ordered work', steps: [
    { id: 'prepare', title: 'Prepare' },
    { id: 'publish', title: 'Publish', dependsOn: ['prepare'] }
  ] });
  assert.equal(task.steps[1].status, 'blocked');
  store.transition(task.id, 'running');
  assert.throws(() => store.checkpoint(task.id, { stepId: 'publish', status: 'running' }), /blocked until all dependencies/);
  const ready = store.checkpoint(task.id, { stepId: 'prepare', status: 'completed' });
  assert.equal(ready.steps[1].status, 'pending');
  store.checkpoint(task.id, { stepId: 'publish', status: 'running' });
});

test('task queue prioritises higher-priority work and validates priority bounds', t => {
  const { store } = fixture(t);
  const low = store.createTask({ title: 'Low priority', priority: 1 });
  const high = store.createTask({ title: 'High priority', priority: 5 });
  assert.equal(store.listTasks()[0].id, high.id);
  assert.equal(store.listTasks()[1].id, low.id);
  assert.throws(() => store.createTask({ title: 'Invalid priority', priority: 6 }), /integer from 1 to 5/);
});


test('failed tasks only retry explicitly approved replay-safe idempotent steps within a bounded attempt limit', t => {
  const { store } = fixture(t);
  const task = store.createTask({ title: 'Safe retry', steps: [{ id: 'check', title: 'Read-only check', replaySafe: true, idempotencyKey: 'safe-check-001' }] });
  store.transition(task.id, 'running');
  store.checkpoint(task.id, { stepId: 'check', status: 'running' });
  store.transition(task.id, 'failed', { errorCode: 'TEMPORARY' });
  assert.throws(() => store.retryStep(task.id, 'check'), /explicit owner approval/);
  const queued = store.retryStep(task.id, 'check', { approved: true, maxAttempts: 2 });
  assert.equal(queued.status, 'queued');
  assert.equal(queued.steps[0].status, 'pending');
  assert.equal(queued.recovery.status, 'owner-approved-retry');
  store.transition(task.id, 'running');
  store.checkpoint(task.id, { stepId: 'check', status: 'running' });
  store.transition(task.id, 'failed', { errorCode: 'TEMPORARY' });
  assert.throws(() => store.retryStep(task.id, 'check', { approved: true, maxAttempts: 2 }), /retry limit/);
});

test('failed non-replay-safe steps cannot be retried', t => {
  const { store } = fixture(t);
  const task = store.createTask({ title: 'Unsafe retry', steps: [{ title: 'Send a message' }] });
  store.transition(task.id, 'running');
  store.checkpoint(task.id, { stepId: 'step-1', status: 'running' });
  store.transition(task.id, 'failed');
  assert.throws(() => store.retryStep(task.id, 'step-1', { approved: true }), /not marked replay-safe/);
});

test('task metadata supports labels, categories, deadlines and milestone progress without changing old task identity', t => {
  const { store } = fixture(t);
  const task = store.createTask({
    title: 'Organise release',
    labels: ['Release', 'Priority', 'release'],
    category: 'release',
    deadlineAt: '2027-01-01T12:00:00.000Z',
    milestones: [{ title: 'Prepare notes' }, { title: 'Verify build', completed: true }]
  });
  assert.deepEqual(task.labels, ['release', 'priority']);
  assert.equal(task.category, 'release');
  assert.equal(task.milestones.length, 2);
  assert.equal(task.milestones[1].completed, true);
  const updated = store.updateTaskDetails(task.id, { labels: ['reviewed'], milestones: ['Final check'] });
  assert.deepEqual(updated.labels, ['reviewed']);
  assert.equal(updated.milestones[0].title, 'Final check');
  assert.throws(() => store.updateTaskDetails(task.id, { status: 'completed' }), /Unsupported task detail/);
  assert.throws(() => store.createTask({ title: 'Bad deadline', deadlineAt: 'not-a-date' }), /Invalid time value/);
});

test('task comments and safe references are bounded, deduplicated and persisted', t => {
  const { root, store } = fixture(t);
  const task = store.createTask({ title: 'Document work' });
  store.addTaskComment(task.id, 'Remember to verify the Android build.', 'owner-1');
  store.addTaskReference(task.id, { label: 'Pull request', uri: 'https://github.com/example/repo/pull/1' });
  store.addTaskReference(task.id, { label: 'Same PR', uri: 'https://github.com/example/repo/pull/1' });
  assert.equal(store.getTask(task.id).comments.length, 1);
  assert.equal(store.getTask(task.id).references.length, 1);
  assert.throws(() => store.addTaskReference(task.id, { label: 'Local file', uri: 'file:///private/key' }), /http/);
  store.close();
  const reopened = createAgentTaskStore({ root });
  assert.equal(reopened.getTask(task.id).comments[0].body, 'Remember to verify the Android build.');
  reopened.close();
});


test('task ownership and handover are owner-approved, bounded and persistent', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-task-owner-'));
  const OWNER = '12345678901234567', USER = '22345678901234567', OTHER = '32345678901234567';
  const store = createAgentTaskStore({ root, ownerUserIds: [OWNER], allowedUserIds: [OWNER, USER] });
  t.after(() => { try { store.close(); } catch {} fs.rmSync(root, { recursive: true, force: true }); });
  const task = store.createTask({ title: 'Review task ownership' });
  assert.deepEqual(task.owner, { type: 'aster', id: null, label: 'Aster' });
  assert.throws(() => store.assignOwner(task.id, { type: 'user', id: USER }, { actorId: OTHER, approved: true }), /authenticated configured owner/);
  assert.throws(() => store.assignOwner(task.id, { type: 'user', id: OTHER }, { actorId: OWNER, approved: true }), /configured authorised user/);
  assert.throws(() => store.handover(task.id, { type: 'user', id: USER }, { actorId: OWNER, approved: false }), /explicit owner confirmation/);
  const handed = store.handover(task.id, { type: 'user', id: USER, label: 'Delegate' }, { actorId: OWNER, approved: true, reason: 'Delegate the documentation review.' });
  assert.equal(handed.owner.id, USER);
  assert.equal(handed.handoverHistory.length, 1);
  store.close();
  const reopened = createAgentTaskStore({ root, ownerUserIds: [OWNER], allowedUserIds: [OWNER, USER] });
  assert.equal(reopened.getTask(task.id).owner.label, 'Delegate');
  reopened.close();
});

test('an owner can resume an approved paused task that has no uncertain in-flight step', t => {
  const { store } = fixture(t);
  const task = store.createTask({ title: 'Paused before work', steps: ['Inspect'] });
  store.transition(task.id, 'running');
  store.transition(task.id, 'paused');
  assert.equal(store.resume(task.id, { approved: true }).status, 'queued');
});

test('an approval-waiting task resumes only after explicit owner confirmation and does not replay the approved action', t => {
  const { store } = fixture(t);
  const task = store.createTask({ title: 'Owner-approved action', steps: ['Request a restricted action'] });
  store.transition(task.id, 'running');
  store.checkpoint(task.id, { stepId: 'step-1', status: 'running' });
  store.transition(task.id, 'waiting-approval');
  assert.throws(() => store.resume(task.id), /explicit owner approval/);
  const resumed = store.resume(task.id, { approved: true });
  assert.equal(resumed.status, 'queued');
  assert.equal(resumed.steps[0].status, 'completed');
  assert.equal(resumed.recovery.status, 'owner-approved-approval-resume');
});

test('paused and interrupted tasks do not count as active execution that blocks autonomy', t => {
  const { store } = fixture(t);
  const task = store.createTask({ title: 'Paused work', steps: ['Read-only step'] });
  store.transition(task.id, 'running');
  store.transition(task.id, 'paused');
  const status = store.getStatus();
  assert.equal(status.active, 0);
  assert.equal(status.inProgress, 0);
});


test('legacy waiting-approval tasks without linked approval IDs are stopped during upgrade', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-task-store-legacy-'));
  const store = createAgentTaskStore({ root });
  const task = store.createTask({ title: 'Legacy approval task', steps: ['Perform a restricted action'] });
  store.transition(task.id, 'running');
  store.checkpoint(task.id, { stepId: 'step-1', status: 'running' });
  store.transition(task.id, 'waiting-approval', { resultSummary: 'Waiting for approval in an older version.' });
  store.close();
  const reopened = createAgentTaskStore({ root });
  try {
    const recovered = reopened.getTask(task.id);
    assert.equal(recovered.status, 'failed');
    assert.equal(recovered.errorCode, 'TASK_APPROVAL_UNLINKED');
    assert.match(recovered.resultSummary, /did not retain a verifiable approval ID/);
    assert.deepEqual(recovered.approvalIds, []);
    assert.equal(recovered.steps[0].status, 'failed');
  } finally {
    reopened.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
