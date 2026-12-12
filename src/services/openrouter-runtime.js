'use strict';

const path = require('node:path');
const { MODEL_PROFILES } = require('./agent-intelligence');
const { createAiUsageLedger } = require('./ai-usage-ledger');
const { createOpenRouterAdapter } = require('./openrouter-adapter');
const { createProviderRegistry, createModelRouter } = require('./provider-contract');

function createOpenRouterRuntime({
  provider = 'openrouter',
  apiKey = '',
  externalProcessingEnabled = false,
  usageLedgerPath = path.join(process.cwd(), 'data', 'ai-usage.sqlite'),
  dailyLimit = 10000,
  perMinuteLimit = 500,
  profileId = 'architect1',
  dailyPaidBudgetUsd = null,
  monthlyPaidBudgetUsd = null,
  maxPaidRequestUsd = null,
  fetchImpl = globalThis.fetch
} = {}) {
  const profile = MODEL_PROFILES[String(profileId || '').toLowerCase()];
  if (!profile) throw new Error('The selected Aster model profile is not recognised. Refusing to switch models automatically.');
  const roles = profile.roles;
  const costPolicy = profile.pricingTier === 'paid'
    ? {
        currency: 'USD',
        dailyBudgetUsd: Number(dailyPaidBudgetUsd ?? profile.costPolicy.dailyBudgetUsd),
        monthlyBudgetUsd: Number(monthlyPaidBudgetUsd ?? profile.costPolicy.monthlyBudgetUsd),
        maxRequestUsd: Number(maxPaidRequestUsd ?? profile.costPolicy.maxRequestUsd),
        billingRequired: true,
        paidFallback: false
      }
    : { currency: 'GBP', maxCostPence: 0, billingRequired: false, paidFallback: false };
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
  } else if (profile.pricingTier === 'paid' && (costPolicy.dailyBudgetUsd <= 0 || costPolicy.monthlyBudgetUsd <= 0 || costPolicy.maxRequestUsd <= 0)) {
    reason = 'paid-budget-not-configured';
  } else {
    ledger = createAiUsageLedger({
      filePath: usageLedgerPath,
      dailyLimit,
      perMinuteLimit,
      dailyPaidBudgetUsd: profile.pricingTier === 'paid' ? costPolicy.dailyBudgetUsd : 0,
      monthlyPaidBudgetUsd: profile.pricingTier === 'paid' ? costPolicy.monthlyBudgetUsd : 0,
      maxPaidRequestUsd: profile.pricingTier === 'paid' ? costPolicy.maxRequestUsd : 0
    });
    const models = Object.values(roles).map(role => ({
      id: role.model.id,
      label: role.model.label,
      pricingTier: role.model.pricingTier,
      capabilities: role.capabilities,
      ...(role.model.pricingTier === 'paid' ? {
        inputUsdPerMillion: role.model.inputUsdPerMillion,
        outputUsdPerMillion: role.model.outputUsdPerMillion
      } : {})
    }));
    adapter = createOpenRouterAdapter({ apiKey, usageLedger: ledger, fetchImpl, models, pricingTier: profile.pricingTier, costPolicy });
    const registry = createProviderRegistry();
    registry.register(adapter);
    const routes = {};
    const fallbacks = {};
    const roleEntries = Object.entries(roles);
    for (const [roleId, role] of roleEntries) {
      routes[roleId] = { providerId: 'openrouter', modelId: role.model.id };
      fallbacks[roleId] = roleEntries
        .filter(([candidateId]) => candidateId !== roleId)
        .map(([, candidate]) => ({ providerId: 'openrouter', modelId: candidate.model.id }));
    }
    router = createModelRouter({ registry, routes, fallbacks });
  }

  function getStatus() {
    const quota = ledger ? ledger.getStatus() : {
      dailyLimit: Math.max(1, Math.min(10000, Number(dailyLimit) || 10000)),
      dailyUsed: 0,
      dailyRemaining: Math.max(0, Math.min(10000, Number(dailyLimit) || 10000)),
      perMinuteLimit: Math.max(1, Math.min(500, Number(perMinuteLimit) || 500)),
      minuteUsed: 0,
      minuteRemaining: Math.max(1, Math.min(500, Number(perMinuteLimit) || 500)),
      billingRequired: profile.pricingTier === 'paid',
      paidFallback: false,
      dailyBudgetUsd: costPolicy.dailyBudgetUsd || null,
      dailyPaidSpendUsd: 0,
      dailyBudgetRemainingUsd: costPolicy.dailyBudgetUsd || null,
      monthlyBudgetUsd: costPolicy.monthlyBudgetUsd || null,
      monthlyPaidSpendUsd: 0,
      monthlyBudgetRemainingUsd: costPolicy.monthlyBudgetUsd || null,
      maxPaidRequestUsd: costPolicy.maxRequestUsd || null,
      costCeilingPence: profile.pricingTier === 'paid' ? null : 0
    };
    return Object.freeze({
      provider: 'openrouter',
      configured: Boolean(router),
      externalProcessingEnabled: Boolean(externalProcessingEnabled),
      apiKeyConfigured: Boolean(String(apiKey || '').trim()),
      ready: Boolean(router),
      reason,
      profileId: profile.id,
      profileName: profile.name,
      pricingTier: profile.pricingTier,
      costPolicy: { ...costPolicy },
      costCeilingPence: profile.pricingTier === 'paid' ? null : 0,
      billingRequired: profile.pricingTier === 'paid',
      paidFallback: false,
      models: Object.entries(roles).map(([role, value]) => ({
        role, modelId: value.model.id, modelLabel: value.model.label,
        pricingTier: value.model.pricingTier,
        ...(value.model.pricingTier === 'paid' ? { inputUsdPerMillion: value.model.inputUsdPerMillion, outputUsdPerMillion: value.model.outputUsdPerMillion } : {})
      })),
      orchestration: { mode: 'on-demand-coordinator', coordinatorRole: 'fallback', coordinatorModel: roles.fallback.model.id, maxParallelHelpers: 2 },
      providerStatus: adapter ? adapter.getStatus() : null,
      quota
    });
  }

  async function testConnection() {
    if (!adapter) {
      return {
        connected: false,
        reason,
        message: reason === 'external-processing-disabled' ? 'External processing consent is disabled. Set AI_EXTERNAL_PROCESSING_ENABLED=true only if you consent to sending chat context to OpenRouter.'
          : reason === 'missing-api-key' ? 'OPENROUTER_API_KEY is missing from the local .env file.'
            : reason === 'paid-budget-not-configured' ? 'Architect 2 requires positive daily, monthly and per-request USD spend limits.'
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

  return Object.freeze({ router, roles, profile, getStatus, testConnection, close });
}

module.exports = { createOpenRouterRuntime };
