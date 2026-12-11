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

test('OpenRouter runtime routes each primary role to its free model and shares the free fallback', (t) => {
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
    assert.equal(candidates[1].modelId, AGENT_ROLES.fallback.model.id);
  }
  assert.equal(runtime.getStatus().quota.dailyRemaining, 40);
});
