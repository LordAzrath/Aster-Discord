'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAutonomousConversationRunner, requestedDuration, MAX_DURATION_MS } = require('../src/services/autonomous-conversation-runner');

test('requestedDuration recognises numeric and natural-language durations with a hard cap', () => {
  assert.equal(requestedDuration('Ramble about cheese for 5 minutes'), 300000);
  assert.equal(requestedDuration('Keep talking for the next few minutes'), 180000);
  assert.equal(requestedDuration('Continue for a couple of minutes'), 120000);
  assert.equal(requestedDuration('Keep going for 2 hours'), MAX_DURATION_MS);
  assert.equal(requestedDuration('Tell me about cheese'), 0);
});

test('autonomous continuation persists a timed request and appends follow-up messages', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-autonomy-'));
  const storagePath = path.join(directory, 'tasks.json');
  let time = 100000;
  const sent = [];
  const runner = createAutonomousConversationRunner({
    storagePath,
    now: () => time,
    intervalMs: 5000,
    respond: async input => ({ status: 'complete', text: 'A fresh thought about cheese.', input }),
    append: async entry => sent.push(entry)
  });
  const task = runner.schedule({ scope: { userId: '12345678901234567', channelId: 'companion' }, message: 'Ramble about cheese for 1 minute' });
  assert.ok(task);
  assert.equal(runner.getStatus().active, 1);
  await runner.tick();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].source, 'autonomous-continuation');
  assert.equal(runner.getStatus().tasks[0].outputs, 1);
  runner.close();
  const resumed = createAutonomousConversationRunner({
    storagePath,
    now: () => time + 6000,
    intervalMs: 5000,
    respond: async () => ({ status: 'complete', text: 'Another thought.' }),
    append: async entry => sent.push(entry)
  });
  assert.equal(resumed.getStatus().active, 1);
  resumed.close();
  fs.rmSync(directory, { recursive: true, force: true });
});
