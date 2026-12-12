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

test('autonomous conversation asks the model when to speak again instead of forcing a fixed interval', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-autonomy-'));
  const storagePath = path.join(directory, 'tasks.json');
  let time = 100000;
  const sent = [];
  const prompts = [];
  const responses = [
    { status: 'complete', text: JSON.stringify({ action: 'message', message: 'A fresh thought about cheese.', nextCheckSeconds: 60 }) },
    { status: 'complete', text: JSON.stringify({ action: 'wait', nextCheckSeconds: 180 }) }
  ];
  const runner = createAutonomousConversationRunner({
    storagePath,
    now: () => time,
    intervalMs: 5000,
    respond: async input => { prompts.push(input.message); return responses.shift(); },
    append: async entry => sent.push(entry)
  });
  try {
    const task = runner.schedule({ scope: { userId: '12345678901234567', channelId: 'companion' }, message: 'Ramble about cheese for 5 minutes' });
    assert.ok(task);
    assert.equal(runner.getStatus().active, 1);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(sent.length, 1);
    assert.equal(sent[0].source, 'autonomous-continuation');
    assert.equal(runner.getStatus().tasks[0].outputs, 1);
    assert.equal(new Date(runner.getStatus().tasks[0].nextDecisionAt).getTime(), 160000);
    assert.match(prompts[0], /choose when to next reassess/i);

    time = 160000;
    await runner.tick();
    assert.equal(sent.length, 1, 'a wait decision must not append a message');
    assert.equal(new Date(runner.getStatus().tasks[0].nextDecisionAt).getTime(), 340000);
    assert.equal(prompts.length, 2);

    runner.close();
    const resumed = createAutonomousConversationRunner({
      storagePath,
      now: () => time + 1000,
      respond: async () => ({ status: 'complete', text: '{"action":"stop"}' }),
      append: async entry => sent.push(entry)
    });
    assert.equal(resumed.getStatus().active, 1);
    assert.equal(new Date(resumed.getStatus().tasks[0].nextDecisionAt).getTime(), 340000);
    resumed.close();
  } finally {
    try { runner.close(); } catch {}
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('malformed autonomous decisions fail closed without sending a message', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-autonomy-invalid-'));
  const storagePath = path.join(directory, 'tasks.json');
  const sent = [];
  const runner = createAutonomousConversationRunner({
    storagePath,
    respond: async () => ({ status: 'complete', text: 'A normal paragraph instead of the required decision.' }),
    append: async entry => sent.push(entry)
  });
  try {
    runner.schedule({ scope: { userId: '12345678901234567', channelId: 'companion' }, message: 'Talk about cheese for 3 minutes' });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(sent.length, 0);
    assert.equal(runner.getStatus().active, 0);
    assert.equal(runner.getStatus().tasks[0].status, 'paused-invalid-decision');
  } finally {
    runner.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('autonomous conversation can stop early when the model decides the objective is complete', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-autonomy-stop-'));
  const storagePath = path.join(directory, 'tasks.json');
  const runner = createAutonomousConversationRunner({
    storagePath,
    respond: async () => ({ status: 'complete', text: '{"action":"stop"}' }),
    append: async () => { throw new Error('stop decisions must not append'); }
  });
  try {
    runner.schedule({ scope: { userId: '12345678901234567', channelId: 'companion' }, message: 'Keep talking for 5 minutes' });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(runner.getStatus().active, 0);
  } finally {
    runner.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
