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

test('provider contract accepts only explicitly £0 models and providers', () => {
  assert.equal(validateProviderAdapter(adapter()).id, 'test-provider');
  assert.throws(() => validateProviderAdapter({ ...adapter(), pricingTier: 'unknown' }), /explicitly free/);
  assert.throws(() => validateProviderAdapter({ ...adapter(), costPolicy: { currency: 'GBP', maxCostPence: 100, billingRequired: true, paidFallback: false } }), /£0 ceiling/);
  assert.throws(() => validateProviderAdapter({ ...adapter(), costPolicy: undefined }), /£0 ceiling/);
  assert.throws(() => validateProviderAdapter({ ...adapter(), models: [{ id: 'paid-model', pricingTier: 'paid' }] }), /explicitly marked free/);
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
