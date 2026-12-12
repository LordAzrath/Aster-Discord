'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateProviderAdapter, createProviderRegistry, createModelRouter } = require('../src/services/provider-contract');

function adapter(id = 'test-provider') {
  return {
    id, name: id, pricingTier: 'free',
    costPolicy: { currency: 'GBP', maxCostPence: 0, billingRequired: false, paidFallback: false },
    models: [{ id: id + '-model', pricingTier: 'free', capabilities: ['text'] }],
    async generate() { return { text: 'ok' }; }
  };
}

test('provider contract accepts explicit free models and rejects invalid pricing policies', () => {
  assert.equal(validateProviderAdapter(adapter()).id, 'test-provider');
  assert.throws(() => validateProviderAdapter({ ...adapter(), pricingTier: 'unknown' }), /either a free or paid/);
  assert.throws(() => validateProviderAdapter({ ...adapter(), costPolicy: { currency: 'GBP', maxCostPence: 100, billingRequired: true, paidFallback: false } }), /zero-cost ceiling/g);
  assert.throws(() => validateProviderAdapter({ ...adapter(), costPolicy: undefined }), /disable automatic paid fallback/);
  assert.throws(() => validateProviderAdapter({ ...adapter(), models: [{ id: 'paid-model', pricingTier: 'paid' }] }), /match its adapter pricing tier/);
  assert.throws(() => validateProviderAdapter({ ...adapter(), id: 'Bad Provider' }), /stable lowercase/);
});

test('registry rejects duplicate adapters and exposes safe metadata without credentials', () => {
  const registry = createProviderRegistry();
  registry.register(adapter());
  assert.throws(() => registry.register(adapter()), /already registered/);
  assert.deepEqual(registry.list()[0].models.map((model) => model.id), ['test-provider-model']);
  assert.equal(registry.describe('test-provider').costPolicy.maxCostPence, 0);
  assert.equal(Object.hasOwn(registry.describe('test-provider'), 'apiKey'), false);
});

test('router selects free primary and fallback models, never unregistered or paid models', () => {
  const registry = createProviderRegistry();
  registry.register(adapter('primary'));
  registry.register(adapter('fallback'));
  const router = createModelRouter({
    registry,
    routes: { general: { providerId: 'primary', modelId: 'primary-model' } },
    fallbacks: { general: [{ providerId: 'fallback', modelId: 'fallback-model' }] }
  });
  assert.deepEqual(router.selectCandidates({ taskType: 'general' }).map((item) => item.providerId), ['primary', 'fallback']);
  assert.equal(router.select({ taskType: 'general' }).modelId, 'primary-model');
  assert.equal(createModelRouter({ registry, routes: { general: 'missing' } }).select({ taskType: 'general' }), null);
});

test('model router requires tool-capable candidates when Aster enables MCP', () => {
  const registry = createProviderRegistry();
  registry.register({
    id: 'free-provider', pricingTier: 'free',
    costPolicy: { currency: 'GBP', maxCostPence: 0, billingRequired: false, paidFallback: false },
    models: [
      { id: 'chat-only:free', pricingTier: 'free', capabilities: ['general-chat'] },
      { id: 'mcp-ready:free', pricingTier: 'free', capabilities: ['tool-calling'] }
    ],
    generate: async () => ({ text: 'ok' })
  });
  const router = createModelRouter({ registry, routes: { flash: { providerId: 'free-provider', modelId: 'chat-only:free' } } });
  assert.equal(router.select({ taskType: 'flash' }).modelId, 'chat-only:free');
  assert.equal(router.select({ taskType: 'flash', requireToolCalling: true }), null);
  const mcpRouter = createModelRouter({ registry, routes: { flash: { providerId: 'free-provider', modelId: 'mcp-ready:free' } } });
  assert.equal(mcpRouter.select({ taskType: 'flash', requireToolCalling: true }).modelId, 'mcp-ready:free');
});


test('router can exclude models without MCP tool-calling capability', () => {
  const registry = createProviderRegistry();
  const textOnly = { ...adapter('text-only'), models: [{ id: 'text-only-model', pricingTier: 'free', capabilities: ['text'] }] };
  const tools = { ...adapter('tool-provider'), models: [{ id: 'tool-model', pricingTier: 'free', capabilities: ['tool-orchestration'] }] };
  registry.register(textOnly);
  registry.register(tools);
  const router = createModelRouter({
    registry,
    routes: { specialist: { providerId: 'text-only', modelId: 'text-only-model' } },
    fallbacks: { specialist: [{ providerId: 'tool-provider', modelId: 'tool-model' }] }
  });
  assert.deepEqual(router.selectCandidates({ taskType: 'specialist', requireToolCalling: true }).map(item => item.modelId), ['tool-model']);
});

test('provider registry and router support explicitly budgeted paid profiles without mixing tiers', () => {
  const registry = createProviderRegistry();
  const paid = {
    id: 'frontier-provider', name: 'Frontier provider', pricingTier: 'paid',
    costPolicy: { currency: 'USD', dailyBudgetUsd: 1, monthlyBudgetUsd: 10, maxRequestUsd: 0.5, billingRequired: true, paidFallback: false },
    models: [{ id: 'frontier-model', label: 'Frontier', pricingTier: 'paid', inputUsdPerMillion: 2, outputUsdPerMillion: 8, capabilities: ['tool-calling'] }],
    async generate() { return { text: 'ok' }; }
  };
  registry.register(paid);
  const router = createModelRouter({ registry, routes: { specialist: { providerId: 'frontier-provider', modelId: 'frontier-model' } } });
  assert.equal(router.select({ taskType: 'specialist' }).modelId, 'frontier-model');
  assert.equal(router.select({ taskType: 'specialist', requireToolCalling: true }).modelId, 'frontier-model');
  assert.equal(registry.describe('frontier-provider').pricingTier, 'paid');
  assert.equal(registry.describe('frontier-provider').costPolicy.monthlyBudgetUsd, 10);
  assert.throws(() => validateProviderAdapter({ ...paid, costPolicy: { ...paid.costPolicy, paidFallback: true } }), /disable automatic paid fallback/);
  assert.throws(() => validateProviderAdapter({ ...paid, costPolicy: { ...paid.costPolicy, maxRequestUsd: 0 } }), /positive USD daily, monthly and per-request/);
});
