'use strict';

const PROVIDER_ID = /^[a-z][a-z0-9-]{1,47}$/;
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/;

function validateProviderAdapter(adapter) {
  if (!adapter || typeof adapter !== 'object') throw new TypeError('A provider adapter object is required.');
  const id = String(adapter.id || '').trim().toLowerCase();
  if (!PROVIDER_ID.test(id)) throw new Error('Provider adapter ID must be a stable lowercase identifier.');
  if (typeof adapter.generate !== 'function') throw new TypeError('Provider adapter must implement generate(input).');
  if (adapter.pricingTier !== 'free') throw new Error('Only explicitly free provider adapters may be registered in Aster.');
  const cost = adapter.costPolicy;
  if (!cost || cost.currency !== 'GBP' || cost.maxCostPence !== 0 || cost.billingRequired !== false || cost.paidFallback !== false) {
    throw new Error('Provider adapter must explicitly enforce a £0 ceiling with no billing requirement or paid fallback.');
  }
  if (!Array.isArray(adapter.models) || adapter.models.length === 0) throw new Error('Provider adapter must declare at least one model.');
  const seen = new Set();
  const models = adapter.models.map((model) => {
    const modelId = String(model?.id || '').trim();
    if (!MODEL_ID.test(modelId)) throw new Error('Provider model IDs must be stable non-empty identifiers.');
    if (seen.has(modelId)) throw new Error('Provider model IDs must be unique.');
    seen.add(modelId);
    if (model.pricingTier !== 'free') throw new Error('Every registered model must be explicitly marked free.');
    return Object.freeze({
      id: modelId,
      label: String(model.label || modelId).slice(0, 120),
      capabilities: Object.freeze(Array.isArray(model.capabilities) ? model.capabilities.map(String).slice(0, 30) : []),
      contextWindow: Number.isInteger(model.contextWindow) && model.contextWindow > 0 ? model.contextWindow : null,
      pricingTier: 'free'
    });
  });
  return Object.freeze({
    id,
    name: String(adapter.name || id).slice(0, 120),
    version: String(adapter.version || '1').slice(0, 40),
    pricingTier: 'free',
    costPolicy: Object.freeze({ currency: 'GBP', maxCostPence: 0, billingRequired: false, paidFallback: false }),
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
      if (!adapter || adapter.pricingTier !== 'free' || adapter.costPolicy?.maxCostPence !== 0 || adapter.costPolicy?.paidFallback !== false) continue;
      const requestedModel = candidate.modelId || candidate.model || (index === 0 ? preferredModel : null);
      const model = requestedModel
        ? adapter.models.find((item) => item.id === requestedModel && item.pricingTier === 'free')
        : adapter.models.find((item) => item.pricingTier === 'free');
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