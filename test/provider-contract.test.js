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