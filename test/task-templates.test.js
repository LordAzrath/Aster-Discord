'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAgentTaskStore } = require('../src/services/agent-task-store');
const { createTaskTemplates } = require('../src/services/task-templates');

test('task templates create bounded, dependency-aware durable plans', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-task-templates-'));
  const store = createAgentTaskStore({ root });
  t.after(() => { store.close(); fs.rmSync(root, { recursive: true, force: true }); });
  const templates = createTaskTemplates({ taskStore: store });
  assert.equal(templates.list().length, 3);
  assert.equal(templates.get('release-validation').version, 1);
  const task = templates.create('release-validation', { priority: 5, title: 'Validate Aster' });
  assert.equal(task.title, 'Validate Aster');
  assert.equal(task.priority, 5);
  assert.equal(task.source, 'template:release-validation');
  assert.equal(task.steps[2].status, 'blocked');
  assert.deepEqual(task.steps[2].dependsOn, ['tests']);
});

test('task templates reject unknown IDs and invalid overrides', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-task-templates-'));
  const store = createAgentTaskStore({ root });
  t.after(() => { store.close(); fs.rmSync(root, { recursive: true, force: true }); });
  const templates = createTaskTemplates({ taskStore: store });
  assert.throws(() => templates.get('not-a-template'), /Unknown task template/);
  assert.throws(() => templates.create('memory-review', { priority: 8 }), /priority/);
});

test('template steps cannot be replaced through caller overrides', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-task-templates-'));
  const store = createAgentTaskStore({ root });
  t.after(() => { store.close(); fs.rmSync(root, { recursive: true, force: true }); });
  const templates = createTaskTemplates({ taskStore: store });
  const task = templates.create('memory-review', { steps: [{ title: 'Unsafe action' }] });
  assert.equal(task.steps[0].title, 'Check memory store integrity');
});
