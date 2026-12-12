'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createOpenRouterRuntime } = require('../src/services/openrouter-runtime');
const { AGENT_ROLES } = require('../src/services/agent-intelligence');

test('OpenRouter runtime stays unavailable until external-processing consent and a key are supplied', () => {
  const noConsent = createOpenRouterRuntime({ apiKey: 'test-key', externalProcessingEnabled: false });
  assert.equal(noConsent.router, null);
  assert.equal(noConsent.getStatus().reason, 'external-processing-disabled');
  assert.equal(noConsent.getStatus().apiKeyConfigured, true);
  noConsent.close();
  const noKey = createOpenRouterRuntime({ apiKey: '', externalProcessingEnabled: true });
  assert.equal(noKey.router, null);
  assert.equal(noKey.getStatus().reason, 'missing-api-key');
  noKey.close();
});

test('Architect 1 routes each role across only its four approved free models and enforces conservative quotas', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-openrouter-runtime-'));
  let runtime = null;
  t.after(() => { runtime?.close(); fs.rmSync(root, { recursive: true, force: true }); });
  runtime = createOpenRouterRuntime({ apiKey: 'test-key', externalProcessingEnabled: true, usageLedgerPath: path.join(root, 'usage.sqlite'), fetchImpl: async () => { throw new Error('network should not be called by route selection'); } });
  assert.equal(runtime.getStatus().ready, true);
  for (const roleId of ['flash', 'specialist', 'companion', 'fallback']) {
    const selected = runtime.router.select({ taskType: roleId });
    assert.equal(selected.modelId, AGENT_ROLES[roleId].model.id);
    const candidates = runtime.router.selectCandidates({ taskType: roleId });
    assert.equal(candidates.length, 4);
    assert.ok(candidates.every(item => item.model.pricingTier === 'free'));
  }
  const status = runtime.getStatus();
  assert.equal(status.profileName, 'Architect 1');
  assert.equal(status.pricingTier, 'free');
  assert.equal(status.billingRequired, false);
  assert.equal(status.orchestration.mode, 'direct-role-routing');
  assert.equal(status.orchestration.maxParallelHelpers, 0);
  assert.equal(status.quota.dailyRemaining, 50);
  assert.equal(status.quota.perMinuteLimit, 20);
});

test('paid profiles cannot be selected or routed', () => {
  assert.throws(() => createOpenRouterRuntime({ apiKey: 'test-key', externalProcessingEnabled: true, profileId: 'architect2' }), /Architect 1 is the only available/);
});
