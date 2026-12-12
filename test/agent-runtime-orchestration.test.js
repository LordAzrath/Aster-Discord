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


test('active primary model can ping the coordinator for bounded parallel assistance', async () => {
  const calls = [];
  let primaryCalls = 0;
  const router = {
    selectCandidates({ taskType }) {
      const role = Object.hasOwn(AGENT_ROLES, taskType) ? taskType : 'flash';
      const model = AGENT_ROLES[role].model;
      return [{
        providerId: 'openrouter',
        modelId: model.id,
        model,
        adapter: {
          async generate(input) {
            calls.push({ role, input });
            if (role === 'fallback' && input.metadata.taskType === 'coordination') {
              const request = JSON.parse(input.messages[1].content);
              const ping = request.message.includes('requests additional assistance');
              return { text: JSON.stringify({
                primaryRole: 'specialist',
                parallelRoles: ping ? ['companion'] : [],
                review: false,
                rationale: ping ? 'Companion can provide an independent angle.' : 'Specialist should handle this.',
                focus: 'Check the requested detail.'
              }) };
            }
            if (role === 'specialist') {
              primaryCalls++;
              if (primaryCalls === 1) return {
                text: '',
                toolCalls: [{ id: 'coordinator-ping-1', name: 'aster_request_coordinator_assistance', arguments: JSON.stringify({ question: 'Check the tricky edge case.' }) }]
              };
              assert.ok(input.messages.some(item => item.role === 'tool' && item.content.includes('companion notes')));
              return { text: 'I used the independent perspective.', toolCalls: [] };
            }
            return { text: role + ' notes', toolCalls: [] };
          }
        }
      }];
    }
  };
  const runtime = createAgentRuntime({
    contextAssembler: { assemble: () => ({
      systemInstructions: 'Protected context', memoryGroups: [], conversation: [], relevantHistory: [],
      scope: { type: 'owner' }, query: 'complex task', trustBoundary: 'reference only'
    }) },
    router,
    ownerUserIds: ['owner']
  });
  runtime.setEnabled(true, { actorId: 'owner' });
  const result = await runtime.respond({ message: 'Solve a difficult technical edge case.', userId: 'owner' });
  assert.equal(result.status, 'complete');
  assert.equal(result.text, 'I used the independent perspective.');
  assert.equal(result.toolCalls, 1);
  assert.equal(calls.filter(call => call.input.metadata.taskType === 'parallel-assist').length, 1);
});
