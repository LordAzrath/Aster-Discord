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
      orchestration: { mode: 'on-demand-coordinator', coordinatorRole: 'fallback', coordinatorModel: AGENT_ROLES.fallback.model.id, maxParallelHelpers: 2 },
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

  async function testConnection() {
    if (!adapter) {
      return {
        connected: false,
        reason,
        message: reason === 'external-processing-disabled' ? 'External processing consent is disabled. Set AI_EXTERNAL_PROCESSING_ENABLED=true only if you consent to sending chat context to OpenRouter.'
          : reason === 'missing-api-key' ? 'OPENROUTER_API_KEY is missing from the local .env file.'
            : 'The configured AI provider is not supported by this build.'
      };
    }
    try {
      return await adapter.testConnection();
    } catch (error) {
      return {
        connected: false,
        reason: /^[A-Z0-9_-]{2,40}$/i.test(String(error?.code || '')) ? String(error.code) : 'CONNECTION_FAILED',
        message: String(error?.message || 'OpenRouter connection test failed.').slice(0, 240),
        providerStatus: Number.isInteger(error?.providerStatus) ? error.providerStatus : null
      };
    }
  }

  function close() {
    if (ledger) ledger.close();
  }

  return Object.freeze({ router, getStatus, testConnection, close });
}

module.exports = { createOpenRouterRuntime };
