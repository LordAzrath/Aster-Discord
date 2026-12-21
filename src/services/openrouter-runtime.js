'use strict';

const path = require('node:path');
const { MODEL_PROFILES, FREE_USAGE_POLICY } = require('./agent-intelligence');
const { createAiUsageLedger } = require('./ai-usage-ledger');
const { createOpenRouterAdapter } = require('./openrouter-adapter');
const { createProviderRegistry, createModelRouter } = require('./provider-contract');

function createOpenRouterRuntime({
  provider = 'openrouter',
  apiKey = '',
  externalProcessingEnabled = false,
  usageLedgerPath = path.join(process.cwd(), 'data', 'ai-usage.sqlite'),
  dailyLimit = 50,
  perMinuteLimit = 20,
  perUserDailyLimit,
  perGuildDailyLimit,
  passiveDailyLimit,
  ownerReserveDaily,
  profileId = 'architect1',
  fetchImpl = globalThis.fetch
} = {}) {
  if (String(profileId || '').toLowerCase() !== 'architect1') throw new Error('Architect 1 is the only available Aster model profile.');
  const profile = MODEL_PROFILES.architect1;
  const roles = profile.roles;
  const costPolicy = { ...FREE_USAGE_POLICY };
  let ledger = null;
  let adapter = null;
  let router = null;
  let reason = null;

  if (String(provider).toLowerCase() !== 'openrouter') reason = 'unsupported-provider';
  else if (!externalProcessingEnabled) reason = 'external-processing-disabled';
  else if (!String(apiKey || '').trim()) reason = 'missing-api-key';
  else {
    ledger = createAiUsageLedger({ filePath: usageLedgerPath, dailyLimit, perMinuteLimit, perUserDailyLimit, perGuildDailyLimit, passiveDailyLimit, ownerReserveDaily });
    const models = Object.values(roles).map(role => ({
      id: role.model.id,
      label: role.model.label,
      pricingTier: 'free',
      capabilities: role.capabilities
    }));
    adapter = createOpenRouterAdapter({ apiKey, usageLedger: ledger, fetchImpl, models });
    const registry = createProviderRegistry();
    registry.register(adapter);
    const routes = {};
    const fallbacks = {};
    const roleEntries = Object.entries(roles);
    for (const [roleId, role] of roleEntries) {
      routes[roleId] = { providerId: 'openrouter', modelId: role.model.id };
      fallbacks[roleId] = roleEntries.filter(([candidateId]) => candidateId !== roleId)
        .map(([, candidate]) => ({ providerId: 'openrouter', modelId: candidate.model.id }));
    }
    router = createModelRouter({ registry, routes, fallbacks });
  }

  function getStatus() {
    const safeDaily = Math.max(1, Math.min(50, Number(dailyLimit) || 50));
    const safeMinute = Math.max(1, Math.min(20, Number(perMinuteLimit) || 20));
    const quota = ledger ? ledger.getStatus() : {
      dailyLimit: safeDaily, dailyUsed: 0, dailyRemaining: safeDaily,
      perMinuteLimit: safeMinute, minuteUsed: 0, minuteRemaining: safeMinute,
      billingRequired: false, paidFallback: false, costCeilingPence: 0
    };
    return Object.freeze({
      provider: 'openrouter', configured: Boolean(router),
      externalProcessingEnabled: Boolean(externalProcessingEnabled),
      apiKeyConfigured: Boolean(String(apiKey || '').trim()),
      ready: Boolean(router), reason,
      profileId: profile.id, profileName: profile.name, pricingTier: 'free',
      costPolicy, costCeilingPence: 0, billingRequired: false, paidFallback: false,
      models: Object.entries(roles).map(([role, value]) => ({ role, modelId: value.model.id, modelLabel: value.model.label, pricingTier: 'free' })),
      orchestration: { mode: 'direct-role-routing', coordinatorRole: null, coordinatorModel: null, maxParallelHelpers: 0 },
      providerStatus: adapter ? adapter.getStatus() : null,
      quota
    });
  }

  async function testConnection() {
    if (!adapter) {
      return {
        connected: false, reason,
        message: reason === 'external-processing-disabled' ? 'External processing consent is disabled. Set AI_EXTERNAL_PROCESSING_ENABLED=true only if you consent to sending chat context to OpenRouter.'
          : reason === 'missing-api-key' ? 'OPENROUTER_API_KEY is missing from the local .env file.'
            : 'The configured AI provider is not supported by this build.'
      };
    }
    try { return await adapter.testConnection(); }
    catch (error) {
      return {
        connected: false,
        reason: /^[A-Z0-9_-]{2,40}$/i.test(String(error?.code || '')) ? String(error.code) : 'CONNECTION_FAILED',
        message: String(error?.message || 'OpenRouter connection test failed.').slice(0, 240),
        providerStatus: Number.isInteger(error?.providerStatus) ? error.providerStatus : null
      };
    }
  }

  function close() { if (ledger) ledger.close(); }
  return Object.freeze({ router, roles, profile, getStatus, testConnection, close });
}

module.exports = { createOpenRouterRuntime };
