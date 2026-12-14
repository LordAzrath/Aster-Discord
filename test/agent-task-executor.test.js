'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAgentTaskStore } = require('../src/services/agent-task-store');
const { createAgentTaskExecutor } = require('../src/services/agent-task-executor');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-task-executor-'));
  const store = createAgentTaskStore({ root });
  t.after(() => { store.close(); fs.rmSync(root, { recursive: true, force: true }); });
  return store;
}

test('background executor runs queued task steps in dependency order and checkpoints completion', async t => {
  const store = fixture(t);
  const task = store.createTask({ title: 'Inspect and report', goal: 'Complete a two-step check.', steps: [
    { id: 'inspect', title: 'Inspect the current state.' },
    { id: 'report', title: 'Report the verified result.', dependsOn: ['inspect'] }
  ] });
  const calls = [];
  const runtime = {
    getStatus: () => ({ chatReady: true }),
    respond: async input => { calls.push(input); return { status: 'complete', text: 'Verified: ' + calls.length }; }
  };
  const executor = createAgentTaskExecutor({ taskStore: store, agentRuntime: runtime, ownerUserId: '12345678901234567' });
  try {
    assert.deepEqual(await executor.tick(), { stepCompleted: true, taskId: task.id, stepId: 'inspect' });
    assert.equal(store.getTask(task.id).steps[0].status, 'completed');
    assert.equal(store.getTask(task.id).steps[1].status, 'pending');
    assert.deepEqual(await executor.tick(), { completed: true, taskId: task.id });
    assert.equal(store.getTask(task.id).status, 'completed');
    assert.equal(calls.length, 2);
    assert.match(calls[0].message, /Do not claim an action succeeded/);
  } finally { executor.close(); }
});

test('executor leaves queued work untouched while AI is unavailable', async t => {
  const store = fixture(t);
  const task = store.createTask({ title: 'Wait for AI', steps: ['Run a check'] });
  const events = [];
  const executor = createAgentTaskExecutor({
    taskStore: store,
    agentRuntime: { getStatus: () => ({ chatReady: false, chatUnavailableReason: 'AI disabled.' }), respond: async () => { throw new Error('must not run'); } },
    ownerUserId: '12345678901234567',
    onEvent: event => events.push(event)
  });
  try {
    const result = await executor.tick();
    assert.equal(result.reason, 'AI disabled.');
    await executor.tick();
    assert.equal(store.getTask(task.id).status, 'queued');
    assert.equal(events.filter(event => event.type === 'blocked').length, 1);
  } finally { executor.close(); }
});

test('executor pauses for owner approval and resumes without replaying the proposed action', async t => {
  const store = fixture(t);
  const task = store.createTask({ title: 'Request restricted action', steps: ['Request the restricted action'] });
  const approvalId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const runtime = {
    getStatus: () => ({ chatReady: true }),
    respond: async () => ({ status: 'complete', text: 'The action is awaiting owner approval in Companion.', pendingApprovals: [{ id: approvalId }] })
  };
  const executor = createAgentTaskExecutor({ taskStore: store, agentRuntime: runtime, ownerUserId: '12345678901234567' });
  try {
    const waiting = await executor.tick();
    assert.equal(waiting.waitingApproval, true);
    assert.equal(store.getTask(task.id).status, 'waiting-approval');
    assert.throws(() => store.resume(task.id), /explicit owner approval/);
    store.resume(task.id, { approved: true });
    assert.equal(store.getTask(task.id).steps[0].status, 'completed');
    assert.deepEqual(await executor.tick(), { completed: true, taskId: task.id });
  } finally { executor.close(); }
});


test('linked owner approval automatically resumes and completes a waiting autonomous task', async t => {
  const store = fixture(t);
  const task = store.createTask({ title: 'Complete after approval', steps: ['Request and complete a restricted action'] });
  const approvalId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const secondApprovalId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const events = [];
  let calls = 0;
  const runtime = {
    getStatus: () => ({ chatReady: true }),
    respond: async () => {
      calls++;
      return calls === 1
        ? { status: 'complete', text: 'The action was submitted for approval.', pendingApprovals: [{ id: approvalId, title: 'Restricted action' }, { id: secondApprovalId, title: 'Second restricted action' }] }
        : { status: 'complete', text: 'The approved action is now verified as complete.' };
    }
  };
  const executor = createAgentTaskExecutor({ taskStore: store, agentRuntime: runtime, ownerUserId: '12345678901234567', onEvent: event => events.push(event) });
  try {
    const waiting = await executor.tick();
    assert.equal(waiting.waitingApproval, true);
    assert.deepEqual(store.getTask(task.id).approvalIds, [approvalId, secondApprovalId]);
    assert.ok(events.some(event => event.type === 'waiting-approval'));
    assert.deepEqual(await executor.resolveApproval(approvalId), []);
    assert.equal(store.getTask(task.id).status, 'waiting-approval');
    assert.deepEqual(await executor.resolveApproval(secondApprovalId), [task.id]);
    assert.equal(store.getTask(task.id).status, 'completed');
    assert.equal(calls, 1, 'the approved step is checkpointed as completed and is not replayed');
    assert.ok(events.some(event => event.type === 'approval-resolved'));
  } finally { executor.close(); }
});


test('rejecting one linked approval pauses the task and prevents sibling approvals from continuing it', async t => {
  const store = fixture(t);
  const task = store.createTask({ title: 'Stop after rejected approval', steps: ['Request two restricted actions'] });
  const first = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const second = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const events = [];
  const executor = createAgentTaskExecutor({
    taskStore: store,
    agentRuntime: {
      getStatus: () => ({ chatReady: true }),
      respond: async () => ({ status: 'complete', text: 'Both requests are waiting for owner approval.', pendingApprovals: [{ id: first }, { id: second }] })
    },
    ownerUserId: '12345678901234567',
    onEvent: event => events.push(event)
  });
  try {
    await executor.tick();
    const paused = executor.rejectApproval(first);
    assert.equal(paused.length, 1);
    assert.deepEqual(paused[0], { taskId: task.id, cancelApprovalIds: [second] });
    assert.equal(store.getTask(task.id).status, 'paused');
    assert.deepEqual(store.getTask(task.id).approvalIds, []);
    assert.ok(events.some(event => event.type === 'approval-rejected'));
  } finally { executor.close(); }
});


test('executor fails visibly instead of leaving an unlinked approval task pending forever', async t => {
  const store = fixture(t);
  const task = store.createTask({ title: 'Unlinked approval', steps: ['Request a restricted action'] });
  const events = [];
  const executor = createAgentTaskExecutor({
    taskStore: store,
    agentRuntime: {
      getStatus: () => ({ chatReady: true }),
      respond: async () => ({ status: 'complete', text: 'This action is awaiting owner approval.' })
    },
    ownerUserId: '12345678901234567',
    onEvent: event => events.push(event)
  });
  try {
    const result = await executor.tick();
    assert.equal(result.failed, true);
    assert.equal(store.getTask(task.id).status, 'failed');
    assert.equal(store.getTask(task.id).errorCode, 'TASK_APPROVAL_UNLINKED');
    assert.ok(events.some(event => event.type === 'failed'));
  } finally { executor.close(); }
});
