'use strict';

const { AGENT_ROLES, FREE_USAGE_POLICY } = require('./agent-intelligence');

const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
const MODEL_CATALOGUE = Object.freeze([...new Map(Object.values(AGENT_ROLES).map((role) => [role.model.id, Object.freeze({
  id: role.model.id,
  label: role.model.label,
  capabilities: role.capabilities,
  pricingTier: 'free'
})])).values()]);

function safeError(message, code, extra = {}) {
  const error = new Error(message);
  error.code = code;
  Object.assign(error, extra);
  return error;
}

function createOpenRouterAdapter({ apiKey, usageLedger, fetchImpl = globalThis.fetch, timeoutMs = 45000 } = {}) {
  const secret = String(apiKey || '').trim();
  if (!secret) throw new Error('OpenRouter API key is not configured.');
  if (typeof fetchImpl !== 'function') throw new TypeError('A fetch implementation is required.');
  if (!usageLedger || typeof usageLedger.reserveRequest !== 'function' || typeof usageLedger.recordOutcome !== 'function') {
    throw new TypeError('A persistent AI usage ledger is required.');
  }
  const allowed = new Set(MODEL_CATALOGUE.map((model) => model.id));
  let requests = 0;
  let failures = 0;

  async function generate({ model, messages } = {}) {
    const modelId = String(model || '');
    if (!allowed.has(modelId) || !modelId.endsWith(':free')) throw safeError('The requested model is not in Aster’s approved free-model catalogue.', 'PAID_MODEL_BLOCKED');
    if (!Array.isArray(messages) || messages.length < 1 || messages.length > 32) throw safeError('The model request contains an invalid message list.', 'INVALID_REQUEST');
    const cleanMessages = messages.map((item) => {
      if (!item || !['system', 'user', 'assistant'].includes(item.role) || typeof item.content !== 'string') {
        throw safeError('The model request contains an unsupported message format.', 'INVALID_REQUEST');
      }
      return { role: item.role, content: item.content.slice(0, 30000) };
    });
    const reservation = usageLedger.reserveRequest(modelId);
    requests++;
    try {
      const response = await fetchImpl(ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + secret,
          'Content-Type': 'application/json',
          'X-Title': 'Aster'
        },
        body: JSON.stringify({ model: modelId, messages: cleanMessages, stream: false }),
        signal: AbortSignal.timeout(Math.max(1000, Math.min(120000, Number(timeoutMs) || 45000)))
      });
      let payload = null;
      try { payload = await response.json(); } catch {}
      if (!response.ok) {
        failures++;
        const retryAfter = Number(response.headers?.get?.('retry-after'));
        const code = response.status === 429 ? 'RATE_LIMIT'
          : response.status === 401 || response.status === 403 ? 'AUTH_ERROR'
            : response.status === 402 ? 'PAID_ROUTE_BLOCKED'
              : 'PROVIDER_ERROR';
        throw safeError(
          response.status === 429 ? 'OpenRouter rate limit reached.'
            : response.status === 402 ? 'OpenRouter rejected the request as a paid route; Aster will not pay or switch to a paid model.'
              : response.status === 401 || response.status === 403 ? 'OpenRouter authentication failed. Check the API key.'
                : 'OpenRouter could not complete the request.',
          code,
          Number.isFinite(retryAfter) && retryAfter > 0 ? { retryAfterSeconds: Math.min(3600, retryAfter) } : {}
        );
      }
      const choice = payload?.choices?.[0]?.message?.content;
      const text = typeof choice === 'string' ? choice
        : Array.isArray(choice) ? choice.filter((part) => typeof part?.text === 'string').map((part) => part.text).join('')
          : '';
      if (!text.trim()) {
        failures++;
        throw safeError('OpenRouter returned an empty or unsupported response.', 'INVALID_PROVIDER_RESPONSE');
      }
      usageLedger.recordOutcome(reservation.id, 'success');
      return {
        text: text.slice(0, 50000),
        usage: payload?.usage && typeof payload.usage === 'object' ? {
          promptTokens: Number(payload.usage.prompt_tokens) || 0,
          completionTokens: Number(payload.usage.completion_tokens) || 0,
          totalTokens: Number(payload.usage.total_tokens) || 0
        } : null
      };
    } catch (error) {
      usageLedger.recordOutcome(reservation.id, 'failed');
      if (error?.code) throw error;
      failures++;
      throw safeError(
        error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'OpenRouter request timed out.' : 'Could not reach OpenRouter.',
        error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERROR'
      );
    }
  }

  return Object.freeze({
    id: 'openrouter',
    name: 'OpenRouter',
    version: '1',
    pricingTier: 'free',
    costPolicy: { ...FREE_USAGE_POLICY },
    models: MODEL_CATALOGUE,
    capabilities: ['chat-completions', 'free-models'],
    generate,
    getStatus: () => Object.freeze({
      ready: true,
      provider: 'openrouter',
      apiKeyConfigured: true,
      modelCount: MODEL_CATALOGUE.length,
      requests,
      failures,
      billingRequired: false,
      paidFallback: false,
      quota: usageLedger.getStatus()
    })
  });
}

module.exports = { createOpenRouterAdapter, MODEL_CATALOGUE, OPENROUTER_ENDPOINT: ENDPOINT };
