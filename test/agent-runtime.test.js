'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAgentRuntime } = require('../src/services/agent-runtime');

const OWNER = '12345678901234567';

test('agent runtime prepares context without making model calls while disabled', async () => {
  let calls = 0;
  const contextAssembler = { assemble: () => ({ systemInstructions: 'core', memoryGroups: [], conversation: [], relevantHistory: [], scope: {}, query: 'hello', trustBoundary: 'untrusted' }) };
  const router = { select: () => ({ providerId: 'provider', modelId: 'model', model: { id: 'model' }, adapter: { async generate() { calls++; return { text: 'hello' }; } } }) };
  const runtime = createAgentRuntime({ contextAssembler, router, ownerUserIds: [OWNER] });
  const prepared = runtime.prepare({ query: 'hello' });
  assert.equal(prepared.systemInstructions, 'core');
  assert.equal((await runtime.respond({ message: 'hello' })).status, 'disabled');
  assert.equal(calls, 0);
  assert.equal(runtime.getStatus().modelCallsEnabled, false);
});

test('agent runtime cannot be enabled without authenticated owner authority', () => {
  const runtime = createAgentRuntime({ contextAssembler: { assemble: () => ({}) }, ownerUserIds: [OWNER] });
  assert.throws(() => runtime.setEnabled(true), /authenticated configured owner/);
  assert.throws(() => runtime.setEnabled(true, { actorId: '22345678901234567' }), /authenticated configured owner/);
  assert.equal(runtime.setEnabled(true, { actorId: OWNER }).enabled, true);
  assert.equal(runtime.getStatus().modelCallsEnabled, false);
});

test('enabled runtime calls only the selected registered adapter and bounds output', async () => {
  let received = null;
  const runtime = createAgentRuntime({
    maxOutputChars: 4, ownerUserIds: [OWNER],
    contextAssembler: { assemble: () => ({ systemInstructions: 'core', memoryGroups: [], conversation: [], relevantHistory: [], scope: {}, query: 'hello', trustBoundary: 'untrusted' }) },
    router: { select: () => ({ providerId: 'free-provider', modelId: 'free-model', model: { id: 'free-model' }, adapter: { async generate(input) { received = input; return { text: 'response' }; } } }) }
  });
  runtime.setEnabled(true, { actorId: OWNER });
  const result = await runtime.respond({ message: 'hello' });
  assert.equal(result.text, 'resp');
  assert.equal(result.provider, 'free-provider');
  assert.equal(received.model, 'free-model');
  assert.equal(received.messages[0].role, 'system');
});