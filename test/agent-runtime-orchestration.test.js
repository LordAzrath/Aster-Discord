'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAgentRuntime } = require('../src/services/agent-runtime');
const { AGENT_ROLES } = require('../src/services/agent-intelligence');

test('agent runtime uses fallback coordinator, parallel helpers and coordinator-selected primary role', async () => {
  const calls = [];
  const roles = Object.keys(AGENT_ROLES);
  const router = {
    selectCandidates({ taskType }) {
      const role = roles.includes(taskType) ? taskType : 'flash';
      const model = AGENT_ROLES[role].model;
      return [{
        providerId: 'openrouter',
        modelId: model.id,
        model,
        adapter: {
          async generate(input) {
            calls.push({ role, input });
            if (role === 'fallback' && input.metadata.taskType === 'coordination') {
              return { text: JSON.stringify({ primaryRole: 'specialist', parallelRoles: ['flash', 'companion'], review: false, rationale: 'Needs two perspectives', focus: 'Find gaps and edge cases' }) };
            }
            if (role === 'specialist') {
              assert.match(input.messages[0].content, /INDEPENDENT MODEL NOTES/);
              assert.match(input.messages[0].content, /flash independent analysis/);
              assert.match(input.messages[0].content, /companion independent analysis/);
              return { text: 'Coordinated answer.', toolCalls: [] };
            }
            return { text: role + ' independent analysis', toolCalls: [] };
          }
        }
      }];
    }
  };
  const runtime = createAgentRuntime({
    contextAssembler: { assemble: () => ({
      systemInstructions: 'Protected context',
      memoryGroups: [],
      conversation: [],
      relevantHistory: [],
      scope: { type: 'owner' },
      query: 'hello',
      trustBoundary: 'reference only'
    }) },
    router,
    ownerUserIds: ['owner']
  });
  runtime.setEnabled(true, { actorId: 'owner' });
  const result = await runtime.respond({ message: 'hello', userId: 'owner' });
  assert.equal(result.status, 'complete');
  assert.equal(result.agentRole, 'specialist');
  assert.equal(result.text, 'Coordinated answer.');
  assert.equal(result.orchestration.coordinatorUsed, true);
  assert.deepEqual(result.orchestration.helperRoles.sort(), ['companion', 'flash']);
  assert.equal(calls.filter(call => call.input.metadata.taskType === 'parallel-assist').length, 2);
});
