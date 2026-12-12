'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAiUsageLedger } = require('../src/services/ai-usage-ledger');
const { createOpenRouterAdapter } = require('../src/services/openrouter-adapter');
const { AGENT_ROLES } = require('../src/services/agent-intelligence');

function makeLedger(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-openrouter-'));
  const ledger = createAiUsageLedger({ filePath: path.join(root, 'usage.sqlite'), dailyLimit: 10, perMinuteLimit: 10 });
  t.after(() => { ledger.close(); fs.rmSync(root, { recursive: true, force: true }); });
  return ledger;
}

test('OpenRouter adapter sends only approved free models and returns bounded usage metadata', async (t) => {
  const ledger = makeLedger(t);
  let request = null;
  const adapter = createOpenRouterAdapter({
    apiKey: 'test-secret-key',
    usageLedger: ledger,
    fetchImpl: async (url, options) => {
      request = { url, options };
      return {
        ok: true, status: 200,
        headers: { get: () => null },
        json: async () => ({ model: AGENT_ROLES.flash.model.id, provider: 'Test Inference Provider', choices: [{ message: { content: 'Aster response' } }], usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 } })
      };
    }
  });
  const result = await adapter.generate({
    model: AGENT_ROLES.flash.model.id,
    messages: [{ role: 'system', content: 'You are Aster.' }, { role: 'user', content: 'Hello' }]
  });
  assert.equal(request.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(request.options.headers.Authorization, 'Bearer test-secret-key');
  const body = JSON.parse(request.options.body);
  assert.equal(body.model, AGENT_ROLES.flash.model.id);
  assert.equal(body.stream, false);
  assert.equal(body.max_tokens, 4096);
  assert.equal(body.provider.allow_fallbacks, true);
  assert.equal(Object.hasOwn(body, 'tools'), false);
  assert.equal(result.text, 'Aster response');
  assert.equal(result.actualModel, AGENT_ROLES.flash.model.id);
  assert.equal(result.actualProvider, 'Test Inference Provider');
  assert.deepEqual(result.usage, { promptTokens: 12, completionTokens: 8, totalTokens: 20, estimatedCostUsd: 0, actualCostUsd: 0 });
  assert.equal(ledger.getStatus().dailyUsed, 1);
  assert.equal(adapter.getStatus().apiKeyConfigured, true);
});

test('OpenRouter adapter rejects unknown and paid models before making a request', async (t) => {
  const ledger = makeLedger(t);
  let calls = 0;
  const adapter = createOpenRouterAdapter({ apiKey: 'test-secret-key', usageLedger: ledger, fetchImpl: async () => { calls++; } });
  await assert.rejects(adapter.generate({ model: 'provider/paid-model', messages: [{ role: 'user', content: 'hello' }] }), { code: 'PAID_MODEL_BLOCKED' });
  assert.equal(calls, 0);
  assert.equal(ledger.getStatus().dailyUsed, 0);
});

test('OpenRouter adapter sanitises provider errors and records failed attempts', async (t) => {
  const ledger = makeLedger(t);
  const adapter = createOpenRouterAdapter({
    apiKey: 'test-secret-key',
    usageLedger: ledger,
    fetchImpl: async () => ({
      ok: false, status: 401,
      headers: { get: () => null },
      json: async () => ({ error: { message: 'secret-test-key must not appear' } })
    })
  });
  await assert.rejects(
    adapter.generate({ model: AGENT_ROLES.flash.model.id, messages: [{ role: 'user', content: 'hello' }] }),
    error => error.code === 'AUTH_ERROR' && !error.message.includes('secret-test-key')
  );
  assert.equal(ledger.getStatus().dailyUsed, 1);
  assert.equal(adapter.getStatus().failures, 1);
});


test('OpenRouter 429 responses identify daily and minute quota scopes safely', async t => {
  const ledger = makeLedger(t);
  for (const [message, expected] of [['Free models per day limit reached', 'daily'], ['Too many requests per minute', 'minute']]) {
    const adapter = createOpenRouterAdapter({
      apiKey: 'private-key-value',
      usageLedger: ledger,
      fetchImpl: async () => ({
        ok: false, status: 429,
        headers: { get: name => name.toLowerCase() === 'retry-after' ? '45' : null },
        json: async () => ({ error: { message: message + ' private-key-value' } })
      })
    });
    await assert.rejects(
      adapter.generate({ model: AGENT_ROLES.flash.model.id, messages: [{ role: 'user', content: 'hello' }] }),
      error => error.code === 'RATE_LIMIT' && error.rateLimitScope === expected &&
        error.retryAfterSeconds === 45 && !error.providerMessage.includes('private-key-value')
    );
  }
});

test('OpenRouter adapter preserves safe provider diagnostics without leaking the API key', async (t) => {
  const ledger = makeLedger(t);
  const adapter = createOpenRouterAdapter({
    apiKey: 'private-key-value',
    usageLedger: ledger,
    fetchImpl: async () => ({
      ok: false, status: 400,
      headers: { get: () => null },
      json: async () => ({ error: { message: 'Invalid tool schema submitted with private-key-value' } })
    })
  });
  await assert.rejects(
    adapter.generate({ model: AGENT_ROLES.flash.model.id, messages: [{ role: 'user', content: 'Inspect the server.' }] }),
    error => error.code === 'INVALID_REQUEST' && error.providerStatus === 400 &&
      error.providerMessage.includes('Invalid tool schema') &&
      !error.providerMessage.includes('private-key-value')
  );
});



test('OpenRouter request budget includes the full MCP schema beside maximum-length context', async (t) => {
  const ledger = makeLedger(t);
  let requestBody = null;
  const adapter = createOpenRouterAdapter({
    apiKey: 'test-secret-key',
    usageLedger: ledger,
    fetchImpl: async (_url, options) => {
      requestBody = JSON.parse(options.body);
      return {
        ok: true, status: 200,
        headers: { get: () => null },
        json: async () => ({ model: AGENT_ROLES.flash.model.id, choices: [{ message: { content: 'Received full context.' } }] })
      };
    }
  });
  const schema = { type: 'object', properties: { detail: { type: 'string', description: 'x'.repeat(10000) } } };
  const result = await adapter.generate({
    model: AGENT_ROLES.flash.model.id,
    messages: [
      { role: 'system', content: 's'.repeat(48000) },
      { role: 'user', content: 'c'.repeat(48000) },
      { role: 'user', content: 'm'.repeat(48000) }
    ],
    tools: [{ type: 'function', function: { name: 'aster_large_schema', description: 'Full MCP schema', parameters: schema } }]
  });
  assert.equal(result.text, 'Received full context.');
  assert.equal(requestBody.messages.reduce((sum, item) => sum + String(item.content || '').length, 0), 144000);
  assert.ok(JSON.stringify(requestBody.tools).length > 10000);
});

test('OpenRouter key connection test validates credentials without consuming an AI request', async (t) => {
  const ledger = makeLedger(t);
  let request = null;
  const adapter = createOpenRouterAdapter({
    apiKey: 'test-secret-key',
    usageLedger: ledger,
    fetchImpl: async (url, options) => {
      request = { url, options };
      return {
        ok: true, status: 200,
        headers: { get: () => null },
        json: async () => ({ data: { label: 'Aster key', usage: 0.25, limit: 10, limit_remaining: 9.75, is_free_tier: true } })
      };
    }
  });
  const result = await adapter.testConnection();
  assert.equal(request.url, 'https://openrouter.ai/api/v1/key');
  assert.equal(request.options.method, 'GET');
  assert.equal(request.options.headers.Authorization, 'Bearer test-secret-key');
  assert.equal(result.connected, true);
  assert.equal(result.label, 'Aster key');
  assert.equal(result.limitRemaining, 9.75);
  assert.equal(ledger.getStatus().dailyUsed, 0);
});


test('OpenRouter adapter preserves a full 48,000-character Companion message', async (t) => {
  const ledger = makeLedger(t);
  let body = null;
  const adapter = createOpenRouterAdapter({
    apiKey: 'test-secret-key',
    usageLedger: ledger,
    fetchImpl: async (_url, options) => {
      body = JSON.parse(options.body);
      return {
        ok: true, status: 200,
        headers: { get: () => null },
        json: async () => ({ choices: [{ message: { content: 'Received.' } }] })
      };
    }
  });
  const message = 'x'.repeat(48000);
  const result = await adapter.generate({ model: AGENT_ROLES.companion.model.id, messages: [{ role: 'user', content: message }] });
  assert.equal(result.text, 'Received.');
  assert.equal(body.messages[0].content.length, 48000);
});

test('paid OpenRouter adapter uses only the selected paid catalogue and records actual USD spend', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-openrouter-paid-'));
  const ledger = createAiUsageLedger({
    filePath: path.join(root, 'usage.sqlite'), dailyLimit: 20, perMinuteLimit: 20,
    dailyPaidBudgetUsd: 1, monthlyPaidBudgetUsd: 10, maxPaidRequestUsd: 0.5
  });
  t.after(() => { ledger.close(); fs.rmSync(root, { recursive: true, force: true }); });
  let request = null;
  const model = { id: 'google/gemini-4-neon', label: 'Gemini 4 Neon', pricingTier: 'paid', inputUsdPerMillion: 3, outputUsdPerMillion: 15, capabilities: ['tool-calling'] };
  const adapter = createOpenRouterAdapter({
    apiKey: 'test-secret-key', usageLedger: ledger, models: [model], pricingTier: 'paid',
    costPolicy: { currency: 'USD', dailyBudgetUsd: 1, monthlyBudgetUsd: 10, maxRequestUsd: 0.5, billingRequired: true, paidFallback: false },
    fetchImpl: async (_url, options) => {
      request = JSON.parse(options.body);
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({
        model: model.id, choices: [{ message: { content: 'Frontier response' } }],
        usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 }
      }) };
    }
  });
  const result = await adapter.generate({ model: model.id, messages: [{ role: 'user', content: 'Solve this carefully.' }] });
  assert.equal(request.model, model.id);
  assert.equal(request.provider.sort, 'price');
  assert.deepEqual(request.provider.max_price, { prompt: 3, completion: 15 });
  assert.equal(result.text, 'Frontier response');
  assert.equal(result.usage.actualCostUsd, 0.00105);
  assert.equal(ledger.getStatus().dailyPaidSpendUsd, 0.00105);
  assert.equal(adapter.getStatus().billingRequired, true);
  await assert.rejects(adapter.generate({ model: 'anthropic/other-model', messages: [{ role: 'user', content: 'hello' }] }), { code: 'PAID_MODEL_BLOCKED' });
});

test('paid request reservation remains conservative when OpenRouter omits token usage', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-openrouter-no-usage-'));
  const ledger = createAiUsageLedger({
    filePath: path.join(root, 'usage.sqlite'), dailyLimit: 10, perMinuteLimit: 10,
    dailyPaidBudgetUsd: 1, monthlyPaidBudgetUsd: 10, maxPaidRequestUsd: 0.5
  });
  t.after(() => { ledger.close(); fs.rmSync(root, { recursive: true, force: true }); });
  const model = { id: 'google/gemini-4-neon', label: 'Gemini 4 Neon', pricingTier: 'paid', inputUsdPerMillion: 3, outputUsdPerMillion: 15 };
  const adapter = createOpenRouterAdapter({
    apiKey: 'test-secret-key', usageLedger: ledger, models: [model], pricingTier: 'paid',
    costPolicy: { currency: 'USD', dailyBudgetUsd: 1, monthlyBudgetUsd: 10, maxRequestUsd: 0.5, billingRequired: true, paidFallback: false },
    fetchImpl: async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ choices: [{ message: { content: 'No usage block.' } }] }) })
  });
  const result = await adapter.generate({ model: model.id, messages: [{ role: 'user', content: 'Keep the reservation.' }] });
  assert.ok(result.usage.estimatedCostUsd > 0);
  assert.equal(result.usage.actualCostUsd, result.usage.estimatedCostUsd);
  assert.equal(ledger.getStatus().dailyPaidSpendUsd, Number(result.usage.estimatedCostUsd.toFixed(6)));
});
