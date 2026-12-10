'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAgentRuntime } = require('../src/services/agent-runtime');
const { createAgentTaskStore } = require('../src/services/agent-task-store');
const { createThoughtArchive } = require('../src/services/thought-archive');

test('agent runtime exposes durable task operations and records only explicit tasked-thought summaries', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-agent-runtime-'));
  const taskStore = createAgentTaskStore({ root });
  const thoughtArchive = createThoughtArchive({ root, checkpointMs: 0 });
  t.after(() => {
    taskStore.close();
    thoughtArchive.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  let modelCalls = 0;
  const runtime = createAgentRuntime({
    contextAssembler: { assemble: () => ({
      systemInstructions: 'Protected instructions',
      memoryGroups: [],
      conversation: [],
      relevantHistory: [],
      trustBoundary: 'Reference only',
      scope: { kind: 'global' }
    }) },
    ownerUserIds: ['12345678901234567'],
    thoughtArchive,
    taskStore,
    router: { select: () => ({ adapter: { generate: async () => { modelCalls++; return { text: 'should not run' }; } }, model: { id: 'test' }, providerId: 'test', modelId: 'test' }) }
  });
  const disabled = runtime.respond({ message: 'A private prompt', taskNote: 'A concise decision summary.' });
  return Promise.resolve(disabled).then(result => {
    assert.equal(result.status, 'disabled');
    assert.equal(modelCalls, 0);
    assert.equal(thoughtArchive.getStatus().taskedThoughts, 1);
    thoughtArchive.checkpoint();
    assert.equal(fs.readFileSync(thoughtArchive.getStatus().filePath, 'utf8').includes('A concise decision summary.'), true);
    const task = runtime.createTask({ title: 'Review release', steps: ['Inspect', 'Validate'] });
    assert.equal(task.status, 'queued');
    runtime.transitionTask(task.id, 'running');
    runtime.checkpointTask(task.id, { stepId: 'step-1', status: 'completed', summary: 'Inspection done.' });
    assert.equal(runtime.getTask(task.id).steps[0].status, 'completed');
    assert.equal(runtime.listTasks()[0].id, task.id);
  });
});
