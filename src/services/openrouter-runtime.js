'use strict';

const path = require('node:path');
const { AGENT_ROLES } = require('./agent-intelligence');
const { createAiUsageLedger } = require('./ai-usage-ledger');
const { createOpenRouterAdapter } = require('./openrouter-adapter');
const { createProviderRegistry, createModelRouter } = require('./provider-contract');

function createOpenRouterRuntime({
  provider = 'openrouter',
  apiKey = '',
  externalProcessingEnabled = false,
  usageLedgerPath = path.join(process.cwd(), 'data', 'ai-usage.sqlite'),
  dailyLimit = 1000,
  perMinuteLimit = 15,
  fetchImpl = globalThis.fetch
} = {}) {
  let ledger = null;
  let adapter = null;
  let router = null;
  let reason = null;

  if (String(provider).toLowerCase() !== 'openrouter') {
    reason = 'unsupported-provider';
  } else if (!externalProcessingEnabled) {
    reason = 'external-processing-disabled';
  } else if (!String(apiKey || '').trim()) {
    reason = 'missing-api-key';
  } else {
    ledger = createAiUsageLedger({ filePath: usageLedgerPath, dailyLimit, perMinuteLimit });
    adapter = createOpenRouterAdapter({ apiKey, usageLedger: ledger, fetchImpl });
    const registry = createProviderRegistry();
    registry.register(adapter);
    const routes = {};
    const fallbacks = {};
    const roleEntries = Object.entries(AGENT_ROLES);
    for (const [roleId, role] of roleEntries) {
      if (roleId === 'fallback') continue;
      routes[roleId] = { providerId: 'openrouter', modelId: role.model.id };
      fallbacks[roleId] = roleEntries
        .filter(([candidateId]) => candidateId !== roleId)
        .map(([, candidate]) => ({ providerId: 'openrouter', modelId: candidate.model.id }));
    }
    router = createModelRouter({ registry, routes, fallbacks });
  }

  function getStatus() {
    return Object.freeze({
      provider: 'openrouter',
      configured: Boolean(router),
      externalProcessingEnabled: Boolean(externalProcessingEnabled),
      apiKeyConfigured: Boolean(String(apiKey || '').trim()),
      ready: Boolean(router),
      reason,
      costCeilingPence: 0,
      billingRequired: false,
      paidFallback: false,
      models: Object.values(AGENT_ROLES).map((role) => ({ role: role.id, modelId: role.model.id, pricingTier: role.model.pricingTier })),
      providerStatus: adapter ? adapter.getStatus() : null,
      quota: ledger ? ledger.getStatus() : {
        dailyLimit: Math.max(1, Math.min(1000, Number(dailyLimit) || 1000)),
        dailyUsed: 0,
        dailyRemaining: Math.max(0, Math.min(1000, Number(dailyLimit) || 1000)),
        perMinuteLimit: Math.max(1, Math.min(20, Number(perMinuteLimit) || 15)),
        minuteUsed: 0,
        minuteRemaining: Math.max(1, Math.min(20, Number(perMinuteLimit) || 15)),
        billingRequired: false,
        costCeilingPence: 0
      }
    });
  }

  function close() {
    if (ledger) ledger.close();
  }

  return Object.freeze({ router, getStatus, close });
}

module.exports = { createOpenRouterRuntime };
