'use strict';

const PROVIDER_ID = /^[a-z][a-z0-9-]{1,47}$/;
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/;

function validateProviderAdapter(adapter) {
  if (!adapter || typeof adapter !== 'object') throw new TypeError('A provider adapter object is required.');
  const id = String(adapter.id || '').trim().toLowerCase();
  if (!PROVIDER_ID.test(id)) throw new Error('Provider adapter ID must be a stable lowercase identifier.');
  if (typeof adapter.generate !== 'function') throw new TypeError('Provider adapter must implement generate(input).');
  const pricingTier = String(adapter.pricingTier || '');
  if (!['free', 'paid'].includes(pricingTier)) throw new Error('Provider adapter must declare either a free or paid pricing tier.');
  const cost = adapter.costPolicy;
  if (!cost) throw new Error('Free provider adapters must enforce a £0 ceiling and require no billing.');
  if (cost.paidFallback !== false) throw new Error('Provider adapter must explicitly disable automatic paid fallback.');
  if (pricingTier === 'free') {
    const freePolicyValid = (cost.currency === 'GBP' && cost.maxCostPence === 0 && cost.billingRequired === false)
      || (cost.currency === 'USD' && Number(cost.maxCostUsd) === 0 && cost.billingRequired === false);
    if (!freePolicyValid) throw new Error('Free provider adapters must enforce a zero-cost ceiling and require no billing.');
  } else if (cost.currency !== 'USD' || cost.billingRequired !== true
    || !Number.isFinite(Number(cost.dailyBudgetUsd)) || Number(cost.dailyBudgetUsd) <= 0
    || !Number.isFinite(Number(cost.monthlyBudgetUsd)) || Number(cost.monthlyBudgetUsd) <= 0
    || !Number.isFinite(Number(cost.maxRequestUsd)) || Number(cost.maxRequestUsd) <= 0) {
    throw new Error('Paid provider adapters must declare positive USD daily, monthly and per-request ceilings.');
  }
  if (!Array.isArray(adapter.models) || adapter.models.length === 0) throw new Error('Provider adapter must declare at least one model.');
  const seen = new Set();
  const models = adapter.models.map((model) => {
    const modelId = String(model?.id || '').trim();
    if (!MODEL_ID.test(modelId)) throw new Error('Provider model IDs must be stable non-empty identifiers.');
    if (seen.has(modelId)) throw new Error('Provider model IDs must be unique.');
    seen.add(modelId);
    if (model.pricingTier !== pricingTier) throw new Error('Every registered model must match its adapter pricing tier.');
    const inputUsdPerMillion = Number(model.inputUsdPerMillion);
    const outputUsdPerMillion = Number(model.outputUsdPerMillion);
    if (pricingTier === 'paid' && (!Number.isFinite(inputUsdPerMillion) || inputUsdPerMillion < 0 || !Number.isFinite(outputUsdPerMillion) || outputUsdPerMillion < 0)) {
      throw new Error('Paid models must declare valid input and output prices.');
    }
    return Object.freeze({
      id: modelId,
      label: String(model.label || modelId).slice(0, 120),
      capabilities: Object.freeze(Array.isArray(model.capabilities) ? model.capabilities.map(String).slice(0, 30) : []),
      contextWindow: Number.isInteger(model.contextWindow) && model.contextWindow > 0 ? model.contextWindow : null,
      pricingTier,
      ...(pricingTier === 'paid' ? { inputUsdPerMillion, outputUsdPerMillion } : {})
    });
  });
  return Object.freeze({
    id,
    name: String(adapter.name || id).slice(0, 120),
    version: String(adapter.version || '1').slice(0, 40),
    pricingTier,
    costPolicy: Object.freeze({ ...cost }),
    models: Object.freeze(models),
    capabilities: Object.freeze(Array.isArray(adapter.capabilities) ? adapter.capabilities.map(String).slice(0, 40) : []),
    generate: adapter.generate,
    getStatus: typeof adapter.getStatus === 'function' ? adapter.getStatus : () => ({ ready: true })
  });
}

function createProviderRegistry() {
  const adapters = new Map();

  function register(adapter) {
    const validated = validateProviderAdapter(adapter);
    if (adapters.has(validated.id)) throw new Error('Provider adapter is already registered: ' + validated.id);
    adapters.set(validated.id, validated);
    return describe(validated.id);
  }

  function get(id) {
    return adapters.get(String(id || '').toLowerCase()) || null;
  }

  function describe(id) {
    const adapter = get(id);
    if (!adapter) return null;
    return {
      id: adapter.id, name: adapter.name, version: adapter.version,
      pricingTier: adapter.pricingTier, costPolicy: { ...adapter.costPolicy },
      capabilities: [...adapter.capabilities],
      models: adapter.models.map((model) => ({ ...model })),
      status: adapter.getStatus()
    };
  }

  function list() {
    return [...adapters.keys()].sort().map((id) => describe(id));
  }

  return Object.freeze({ register, get, describe, list, size: () => adapters.size });
}

function createModelRouter({ registry, routes = {}, fallbacks = {} } = {}) {
  if (!registry || typeof registry.get !== 'function') throw new TypeError('A provider registry is required.');
  function candidatesFor(taskType, preferredProvider) {
    const configured = routes[taskType] || routes.default || null;
    const fallback = Array.isArray(fallbacks[taskType]) ? fallbacks[taskType] : [];
    return [preferredProvider, configured, ...fallback].filter(Boolean).map((item) => typeof item === 'string' ? { providerId: item, modelId: null } : item);
  }

  function selectCandidates({ taskType = 'general', preferredProvider = null, preferredModel = null, requireToolCalling = false } = {}) {
    const selected = [];
    const seen = new Set();
    const candidates = candidatesFor(taskType, preferredProvider);
    for (let index = 0; index < candidates.length; index++) {
      const candidate = candidates[index];
      const providerId = String(candidate.providerId || candidate.provider || '').toLowerCase();
      const adapter = registry.get(providerId);
      if (!adapter || !['free', 'paid'].includes(adapter.pricingTier) || adapter.costPolicy?.paidFallback !== false) continue;
      const requestedModel = candidate.modelId || candidate.model || (index === 0 ? preferredModel : null);
      const model = requestedModel
        ? adapter.models.find((item) => item.id === requestedModel && item.pricingTier === adapter.pricingTier)
        : adapter.models.find((item) => item.pricingTier === adapter.pricingTier);
      if (!model) continue;
      if (requireToolCalling && !model.capabilities.some(capability => ['tool-calling', 'tool-orchestration'].includes(capability))) continue;
      const key = providerId + ':' + model.id;
      if (seen.has(key)) continue;
      seen.add(key);
      selected.push(Object.freeze({ providerId, modelId: model.id, adapter, model, taskType }));
    }
    return selected;
  }

  function select(input = {}) {
    return selectCandidates(input)[0] || null;
  }

  return Object.freeze({ select, selectCandidates, getStatus: () => ({ providerCount: registry.size(), providers: registry.list() }) });
}

module.exports = { validateProviderAdapter, createProviderRegistry, createModelRouter };