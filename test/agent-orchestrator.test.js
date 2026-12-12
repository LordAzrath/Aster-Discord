'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAgentOrchestrator, parsePlan } = require('../src/services/agent-orchestrator');
const { AGENT_ROLES } = require('../src/services/agent-intelligence');

test('coordinator validates roles and bounds parallel delegation', () => {
  const plan = parsePlan(JSON.stringify({
    primaryRole: 'specialist',
    parallelRoles: ['flash', 'companion', 'specialist', 'fallback', 'flash'],
    review: true,
    rationale: 'Independent review helps.',
    focus: 'Check edge cases.'
  }), 'flash');
  assert.equal(plan.primaryRole, 'specialist');
  assert.deepEqual(plan.parallelRoles, ['flash', 'companion']);
  assert.equal(plan.review, true);
  assert.throws(() => parsePlan('not json', 'flash'));
});

test('coordinator routes, runs selected helpers concurrently and reports usage', async () => {
  const calls = [];
  const router = {
    selectCandidates({ taskType }) {
      const role = taskType === 'fallback' ? 'fallback' : taskType;
      const model = AGENT_ROLES[role].model;
      return [{ providerId: 'openrouter', modelId: model.id, model, adapter: {
        async generate(input) {
          calls.push({ role, input });
          if (role === 'fallback' && input.metadata.taskType === 'coordination') {
            return { text: JSON.stringify({ primaryRole: 'specialist', parallelRoles: ['flash', 'companion'], review: true, rationale: 'Complex task', focus: 'Check alternatives' }), usage: { total_tokens: 10 } };
          }
          if (role === 'fallback') return { text: JSON.stringify({ accepted: false, revisionInstructions: 'Fix the unsupported claim.' }), usage: { total_tokens: 5 } };
          return { text: role + ' independent notes', usage: { total_tokens: 3 } };
        }
      }}];
    }
  };
  const coordinator = createAgentOrchestrator({ router, maxParallel: 2 });
  const result = await coordinator.coordinate({ message: 'Design a complex architecture', initialRole: 'specialist' });
  assert.equal(result.plan.primaryRole, 'specialist');
  assert.deepEqual(result.helpers.map(item => item.role).sort(), ['companion', 'flash']);
  assert.equal(result.coordinatorUsed, true);
  assert.equal(calls.filter(item => item.input.metadata.taskType === 'parallel-assist').length, 2);
  const review = await coordinator.review({ message: 'Design architecture', draft: 'Draft answer', role: 'specialist' });
  assert.equal(review.reviewed, true);
  assert.equal(review.accepted, false);
  const status = coordinator.getStatus();
  assert.equal(status.coordinatorCalls, 1);
  assert.equal(status.parallelHelperCalls, 2);
  assert.equal(status.reviewCalls, 1);
});

test('coordinator respects explicit role and degrades to deterministic routing when unavailable', async () => {
  const unavailable = createAgentOrchestrator({ router: { selectCandidates: () => [] } });
  const result = await unavailable.coordinate({ message: 'hello', initialRole: 'flash', requestedRole: 'companion' });
  assert.equal(result.plan.primaryRole, 'companion');
  assert.equal(result.coordinatorUsed, false);
  assert.deepEqual(result.helpers, []);
});
