'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAgentRuntime } = require('../src/services/agent-runtime');
const { AGENT_ROLES } = require('../src/services/agent-intelligence');

test('each user turn goes directly to one deterministic Architect 1 role without coordinator calls', async () => {
  const calls = [];
  const router = {
    selectCandidates({ taskType }) {
      const role = Object.hasOwn(AGENT_ROLES, taskType) ? taskType : 'flash';
      const model = AGENT_ROLES[role].model;
      return [{
        providerId: 'openrouter', modelId: model.id, model,
        adapter: { async generate(input) { calls.push({ role, input }); return { text: 'Direct answer.', toolCalls: [] }; } }
      }];
    }
  };
  const runtime = createAgentRuntime({
    contextAssembler: { assemble: () => ({ systemInstructions: 'Protected context', memoryGroups: [], conversation: [], relevantHistory: [], scope: { type: 'owner' }, query: 'hello', trustBoundary: 'reference only' }) },
    router, ownerUserIds: ['owner']
  });
  runtime.setEnabled(true, { actorId: 'owner' });
  const result = await runtime.respond({ message: 'hello', userId: 'owner' });
  assert.equal(result.status, 'complete');
  assert.equal(result.agentRole, 'flash');
  assert.equal(result.text, 'Direct answer.');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].input.metadata.taskType, 'general');
  assert.equal(result.orchestration.coordinatorUsed, false);
  assert.deepEqual(result.orchestration.helperRoles, []);
});
