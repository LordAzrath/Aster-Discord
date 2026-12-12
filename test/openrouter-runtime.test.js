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

test('OpenRouter runtime routes each primary role across all four tool-capable free models', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-openrouter-runtime-'));
  let runtime = null;
  t.after(() => {
    runtime?.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  runtime = createOpenRouterRuntime({
    apiKey: 'test-key',
    externalProcessingEnabled: true,
    usageLedgerPath: path.join(root, 'usage.sqlite'),
    fetchImpl: async () => { throw new Error('network should not be called by route selection'); }
  });
    assert.equal(runtime.getStatus().ready, true);
  for (const roleId of ['flash', 'specialist', 'companion']) {
    const selected = runtime.router.select({ taskType: roleId });
    assert.equal(selected.modelId, AGENT_ROLES[roleId].model.id);
    const candidates = runtime.router.selectCandidates({ taskType: roleId });
    assert.equal(candidates.length, 4);
    assert.deepEqual(new Set(candidates.map(item => item.modelId)), new Set(Object.values(AGENT_ROLES).map(item => item.model.id)));
    assert.ok(candidates.every(item => item.model.capabilities.some(capability => ['tool-calling', 'tool-orchestration'].includes(capability))));
    assert.equal(runtime.router.selectCandidates({ taskType: roleId, requireToolCalling: true }).length, 4);
  }
  const coordinator = runtime.router.select({ taskType: 'fallback' });
  assert.equal(coordinator.modelId, AGENT_ROLES.fallback.model.id);
  assert.equal(runtime.getStatus().orchestration.coordinatorRole, 'fallback');
  assert.equal(runtime.getStatus().orchestration.maxParallelHelpers, 2);
  assert.equal(runtime.getStatus().quota.dailyRemaining, 10000);
  assert.equal(runtime.getStatus().quota.perMinuteLimit, 500);
});

test('Architect 2 routes coordinator, specialist, companion and flash to four approved paid models', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-openrouter-frontier-'));
  let runtime = null;
  t.after(() => { runtime?.close(); fs.rmSync(root, { recursive: true, force: true }); });
  runtime = createOpenRouterRuntime({
    apiKey: 'test-key', externalProcessingEnabled: true, profileId: 'architect2',
    usageLedgerPath: path.join(root, 'usage.sqlite'), dailyPaidBudgetUsd: 1,
    monthlyPaidBudgetUsd: 10, maxPaidRequestUsd: 0.5,
    fetchImpl: async () => { throw new Error('network should not be called by route selection'); }
  });
  const expected = {
    flash: 'google/gemini-4-neon',
    specialist: 'anthropic/claude-fable-5.2',
    companion: 'moonshotai/kimi-k3.1-pro',
    fallback: 'openai/gpt-6.2-astra'
  };
  for (const [role, modelId] of Object.entries(expected)) {
    assert.equal(runtime.router.select({ taskType: role }).modelId, modelId);
    assert.equal(runtime.router.selectCandidates({ taskType: role }).length, 4);
    assert.equal(runtime.router.selectCandidates({ taskType: role, requireToolCalling: true })[0].modelId, modelId);
    assert.ok(runtime.router.selectCandidates({ taskType: role }).every(item => item.model.pricingTier === 'paid'));
  }
  const status = runtime.getStatus();
  assert.equal(status.profileName, 'Architect 2');
  assert.equal(status.pricingTier, 'paid');
  assert.equal(status.billingRequired, true);
  assert.equal(status.paidFallback, false);
  assert.equal(status.quota.dailyBudgetUsd, 1);
  assert.equal(status.quota.monthlyBudgetUsd, 10);
  assert.equal(status.orchestration.coordinatorModel, expected.fallback);
});
