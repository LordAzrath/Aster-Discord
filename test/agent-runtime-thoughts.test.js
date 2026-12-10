'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAgentRuntime } = require('../src/services/agent-runtime');
const { createAgentTaskStore } = require('../src/services/agent-task-store');
const { createThoughtArchive } = require('../src/services/thought-archive');

test('AI task outputs are archived automatically, while a no-AI runtime saves no thoughts', async t => {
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
    router: { select: () => ({
      adapter: { generate: async () => { modelCalls++; return { text: 'Generated task output is archived automatically.' }; } },
      model: { id: 'test-model' }, providerId: 'test-provider', modelId: 'test-model'
    }) }
  });

  const disabled = await runtime.respond({ message: 'A private prompt', taskSummary: 'This must not be saved without AI.' });
  assert.equal(disabled.status, 'disabled');
  assert.equal(modelCalls, 0);
  assert.equal(thoughtArchive.getStatus().taskedThoughts, 0);
  assert.equal(fs.existsSync(thoughtArchive.getStatus().filePath), false);

  runtime.setEnabled(true, { actorId: '12345678901234567' });
  const response = await runtime.respond({ message: 'Review the release', taskType: 'release-review' });
  assert.equal(response.status, 'complete');
  assert.equal(response.text, 'Generated task output is archived automatically.');
  assert.equal(modelCalls, 1);
  assert.equal(thoughtArchive.getStatus().taskedThoughts, 1);
  assert.equal(fs.readFileSync(thoughtArchive.getStatus().filePath, 'utf8').includes('Generated task output is archived automatically.'), true);

  const task = runtime.createTask({ title: 'Review release', steps: ['Inspect', 'Validate'] });
  assert.equal(task.status, 'queued');
  runtime.transitionTask(task.id, 'running');
  runtime.checkpointTask(task.id, { stepId: 'step-1', status: 'completed', summary: 'Inspection done.' });
  assert.equal(runtime.getTask(task.id).steps[0].status, 'completed');
  assert.equal(runtime.listTasks()[0].id, task.id);
});
