'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateProviderAdapter, createProviderRegistry, createModelRouter } = require('../src/services/provider-contract');

function adapter(overrides = {}) {
  return {
    id: 'test-provider', name: 'Test provider', pricingTier: 'free',
    models: [{ id: 'fast-model', pricingTier: 'free', capabilities: ['text'] }],
    async generate() { return { text: 'ok' }; },
    ...overrides
  };
}

test('provider contract accepts only explicit free models and stable identifiers', () => {
  assert.equal(validateProviderAdapter(adapter()).id, 'test-provider');
  assert.throws(() => validateProviderAdapter(adapter({ pricingTier: 'unknown' })), /explicitly free/);
  assert.throws(() => validateProviderAdapter(adapter({ models: [{ id: 'paid-model', pricingTier: 'paid' }] })), /explicitly marked free/);
  assert.throws(() => validateProviderAdapter(adapter({ id: 'Bad Provider' })), /stable lowercase/);
});

test('registry rejects duplicate adapters and exposes metadata without credentials', () => {
  const registry = createProviderRegistry();
  registry.register(adapter());
  assert.throws(() => registry.register(adapter()), /already registered/);
  assert.deepEqual(registry.list()[0].models.map((model) => model.id), ['fast-model']);
  assert.equal(Object.hasOwn(registry.describe('test-provider'), 'apiKey'), false);
});

test('router selects a free fallback and never selects an unregistered or paid model', () => {
  const registry = createProviderRegistry();
  registry.register(adapter());
  const router = createModelRouter({ registry, routes: { general: { providerId: 'missing', modelId: 'x' } }, fallbacks: { general: [{ providerId: 'test-provider', modelId: 'fast-model' }] } });
  assert.equal(router.select({ taskType: 'general' }).modelId, 'fast-model');
  assert.equal(createModelRouter({ registry, routes: { general: 'missing' } }).select({ taskType: 'general' }), null);
});