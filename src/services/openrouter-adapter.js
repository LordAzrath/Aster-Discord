'use strict';

const { AGENT_ROLES, FREE_USAGE_POLICY } = require('./agent-intelligence');

const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
const MODEL_CATALOGUE = Object.freeze([...new Map(Object.values(AGENT_ROLES).map((role) => [role.model.id, Object.freeze({ id: role.model.id, label: role.model.label, capabilities: role.capabilities, pricingTier: 'free' })])).values()]);
const MAX_OUTPUT_TOKENS = 4096;

function safeError(message, code, extra = {}) {
  const error = new Error(message);
  error.code = code;
  Object.assign(error, extra);
  return error;
}

function createOpenRouterAdapter({ apiKey, usageLedger, fetchImpl = globalThis.fetch, timeoutMs = 120000, models = MODEL_CATALOGUE, pricingTier = 'free', costPolicy = FREE_USAGE_POLICY } = {}) {
  const secret = String(apiKey || '').trim();
  if (!secret) throw new Error('OpenRouter API key is not configured.');
  if (typeof fetchImpl !== 'function') throw new TypeError('A fetch implementation is required.');
  if (!usageLedger || typeof usageLedger.reserveRequest !== 'function' || typeof usageLedger.recordOutcome !== 'function') {
    throw new TypeError('A persistent AI usage ledger is required.');
  }
  const catalogue = Object.freeze(models.map(model => Object.freeze({ ...model })));
  const allowed = new Map(catalogue.map((model) => [model.id, model]));
  let requests = 0;
  let failures = 0;

  async function generate({ model, messages, tools = [] } = {}) {
    const modelId = String(model || '');
    const modelConfig = allowed.get(modelId);
    if (!modelConfig) throw safeError(modelId && !modelId.endsWith(':free') ? 'Paid models are not approved in the active Aster model profile.' : 'The requested model is not in the active, approved Aster model profile.', modelId && !modelId.endsWith(':free') ? 'PAID_MODEL_BLOCKED' : 'MODEL_NOT_APPROVED');
    if (modelConfig.pricingTier !== pricingTier) throw safeError('The requested model pricing tier does not match the active Aster profile.', 'MODEL_NOT_APPROVED');
    if (!Array.isArray(messages) || messages.length < 1 || messages.length > 128) throw safeError('The model request contains an invalid message list.', 'INVALID_REQUEST');
    const cleanMessages = messages.map((item) => {
      if (!item || !['system', 'user', 'assistant', 'tool'].includes(item.role)) {
        throw safeError('The model request contains an unsupported message format.', 'INVALID_REQUEST');
      }
      const clean = { role: item.role, content: typeof item.content === 'string' ? item.content.slice(0, 48000) : null };
      if (item.role !== 'assistant' && item.role !== 'tool' && typeof clean.content !== 'string') {
        throw safeError('The model request contains an unsupported message format.', 'INVALID_REQUEST');
      }
      if (item.role === 'tool') {
        if (typeof item.tool_call_id !== 'string' || !item.tool_call_id || typeof clean.content !== 'string') {
          throw safeError('The model tool result is malformed.', 'INVALID_REQUEST');
        }
        clean.tool_call_id = item.tool_call_id.slice(0, 128);
        if (typeof item.name === 'string') clean.name = item.name.slice(0, 64);
      }
      if (item.role === 'assistant' && Array.isArray(item.tool_calls)) {
        clean.tool_calls = item.tool_calls.slice(0, 5).map((call) => {
          const name = String(call?.function?.name || '');
          const args = String(call?.function?.arguments || '{}');
          if (!/^[A-Za-z0-9_-]{1,64}$/.test(name) || typeof call?.id !== 'string' || args.length > 12000) {
            throw safeError('The assistant tool-call message is malformed.', 'INVALID_REQUEST');
          }
          return { id: call.id.slice(0, 128), type: 'function', function: { name, arguments: args } };
        });
      }
      return clean;
    });
    if (!Array.isArray(tools) || tools.length > 50) throw safeError('The model tool catalogue is invalid.', 'INVALID_REQUEST');
    const cleanTools = tools.map((item) => {
      const fn = item?.function;
      if (item?.type !== 'function' || !/^[A-Za-z0-9_-]{1,64}$/.test(String(fn?.name || '')) || !fn?.parameters || typeof fn.parameters !== 'object') {
        throw safeError('The model tool catalogue contains an invalid definition.', 'INVALID_REQUEST');
      }
      return { type: 'function', function: { name: fn.name, description: String(fn.description || '').slice(0, 500), parameters: fn.parameters } };
    });
    const totalChars = cleanMessages.reduce((sum, item) => sum + String(item.content || '').length + String(item.tool_calls || '').length, 0) + JSON.stringify(cleanTools).length;
    if (totalChars > 180000) throw safeError('The model context exceeds Aster’s external request size limit.', 'CONTEXT_LIMIT');
    const estimatedInputTokens = Math.ceil(totalChars / 3);
    const estimatedCostUsd = pricingTier === 'paid'
      ? (estimatedInputTokens * modelConfig.inputUsdPerMillion + MAX_OUTPUT_TOKENS * modelConfig.outputUsdPerMillion) / 1_000_000
      : 0;
    const reservation = usageLedger.reserveRequest(modelId, estimatedCostUsd);
    requests++;
    try {
      const response = await fetchImpl(ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + secret,
          'Content-Type': 'application/json',
          'X-Title': 'Aster'
        },
        body: JSON.stringify({ model: modelId, messages: cleanMessages, ...(cleanTools.length ? { tools: cleanTools, tool_choice: 'auto' } : {}), provider: pricingTier === 'paid'
          ? { sort: 'price', allow_fallbacks: true, max_price: { prompt: modelConfig.inputUsdPerMillion, completion: modelConfig.outputUsdPerMillion } }
          : { allow_fallbacks: true },
        max_tokens: MAX_OUTPUT_TOKENS, stream: false }),
        signal: AbortSignal.timeout(Math.max(1000, Math.min(120000, Number(timeoutMs) || 45000)))
      });
      let payload = null;
      try { payload = await response.json(); } catch {}
      if (!response.ok) {
        failures++;
        const retryAfter = Number(response.headers?.get?.('retry-after'));
        const providerMessage = String(payload?.error?.message || payload?.message || payload?.error?.metadata?.raw || '').replaceAll(secret, '[REDACTED]').replace(/Bearer\s+[^\s]+/gi, 'Bearer [REDACTED]').replace(/(key|token|secret)[=: ]+[^\s,;]+/gi, '$1=[REDACTED]').slice(0, 240);
        const code = response.status === 429 ? 'RATE_LIMIT'
          : response.status === 401 || response.status === 403 ? 'AUTH_ERROR'
            : response.status === 402 ? 'PAID_ROUTE_BLOCKED'
              : response.status === 404 ? 'MODEL_NOT_FOUND'
                : response.status === 400 ? 'INVALID_REQUEST'
                  : response.status >= 500 ? 'PROVIDER_UNAVAILABLE'
                    : 'PROVIDER_ERROR';
        throw safeError(
          response.status === 429 ? 'OpenRouter rate limit reached.'
            : response.status === 402 ? 'OpenRouter rejected the selected model or the account has insufficient balance. Aster will not switch profiles or select another paid model automatically.'
              : response.status === 401 || response.status === 403 ? 'OpenRouter authentication failed. Check the API key.'
                : response.status === 404 ? 'OpenRouter could not find the selected free model or route.'
                  : response.status === 400 ? 'OpenRouter rejected the request format or tool schema.'
                    : response.status >= 500 ? 'OpenRouter or the selected model provider is temporarily unavailable.'
                      : 'OpenRouter could not complete the request.',
          code,
          { providerStatus: response.status, ...(providerMessage ? { providerMessage } : {}), ...(response.status === 429 ? { rateLimitScope: /daily|per\\s+day|day\\s+limit/i.test(providerMessage) ? 'daily' : 'minute' } : {}), ...(Number.isFinite(retryAfter) && retryAfter > 0 ? { retryAfterSeconds: Math.min(86400, retryAfter) } : {}) }
        );
      }
      const message = payload?.choices?.[0]?.message;
      const choice = message?.content;
      const text = typeof choice === 'string' ? choice
        : Array.isArray(choice) ? choice.filter((part) => typeof part?.text === 'string').map((part) => part.text).join('')
          : '';
      const toolCalls = Array.isArray(message?.tool_calls) ? message.tool_calls.slice(0, 5).map((call) => ({
        id: String(call?.id || '').slice(0, 128),
        name: String(call?.function?.name || '').slice(0, 64),
        arguments: String(call?.function?.arguments || '{}').slice(0, 12000)
      })) : [];
      if (!text.trim() && !toolCalls.length) {
        failures++;
        throw safeError('OpenRouter returned an empty or unsupported response.', 'INVALID_PROVIDER_RESPONSE');
      }
      const usage = payload?.usage && typeof payload.usage === 'object' ? {
        promptTokens: Number(payload.usage.prompt_tokens) || 0,
        completionTokens: Number(payload.usage.completion_tokens) || 0,
        totalTokens: Number(payload.usage.total_tokens) || 0
      } : null;
      const providerReportedCost = Number(payload?.usage?.cost ?? payload?.usage?.total_cost);
      const actualCostUsd = pricingTier === 'paid'
        ? (Number.isFinite(providerReportedCost) && providerReportedCost > 0 ? providerReportedCost
          : usage && (usage.promptTokens > 0 || usage.completionTokens > 0)
            ? ((usage.promptTokens || 0) * modelConfig.inputUsdPerMillion + (usage.completionTokens || 0) * modelConfig.outputUsdPerMillion) / 1_000_000
            : estimatedCostUsd)
        : 0;
      usageLedger.recordOutcome(reservation.id, 'success', actualCostUsd);
      return {
        text: text.slice(0, 50000),
        toolCalls,
        actualModel: typeof payload?.model === 'string' && payload.model.trim() ? payload.model.trim().slice(0, 160) : null,
        actualProvider: typeof payload?.provider === 'string' && payload.provider.trim()
          ? payload.provider.trim().slice(0, 120)
          : typeof payload?.provider_name === 'string' && payload.provider_name.trim()
            ? payload.provider_name.trim().slice(0, 120)
            : null,
        usage: usage ? { ...usage, estimatedCostUsd, actualCostUsd } : { estimatedCostUsd, actualCostUsd }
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

  async function testConnection() {
    let response;
    try {
      response = await fetchImpl('https://openrouter.ai/api/v1/key', {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + secret, Accept: 'application/json' },
        signal: AbortSignal.timeout(Math.max(1000, Math.min(30000, Number(timeoutMs) || 15000)))
      });
    } catch (error) {
      throw safeError(
        error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'OpenRouter connection test timed out.' : 'Could not reach OpenRouter.',
        error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERROR'
      );
    }
    let payload = null;
    try { payload = await response.json(); } catch {}
    if (!response.ok) {
      const code = response.status === 401 || response.status === 403 ? 'AUTH_ERROR'
        : response.status === 429 ? 'RATE_LIMIT'
          : response.status >= 500 ? 'PROVIDER_UNAVAILABLE' : 'PROVIDER_ERROR';
      throw safeError(
        response.status === 401 || response.status === 403 ? 'OpenRouter rejected this API key. Check that the key is active and copied correctly.'
          : response.status === 429 ? 'OpenRouter rate-limited the connection test. Try again shortly.'
            : response.status >= 500 ? 'OpenRouter is temporarily unavailable.'
              : 'OpenRouter could not validate the API key.',
        code,
        { providerStatus: response.status }
      );
    }
    const data = payload?.data && typeof payload.data === 'object' ? payload.data : {};
    return {
      connected: true,
      provider: 'openrouter',
      label: typeof data.label === 'string' ? data.label.slice(0, 80) : null,
      usage: Number.isFinite(Number(data.usage)) ? Number(data.usage) : null,
      limit: Number.isFinite(Number(data.limit)) ? Number(data.limit) : null,
      limitRemaining: Number.isFinite(Number(data.limit_remaining)) ? Number(data.limit_remaining) : null,
      freeTier: data.is_free_tier === true,
      checkedAt: new Date().toISOString(),
      note: 'Key validation only; no model inference was requested and no Aster AI quota was consumed.'
    };
  }

  return Object.freeze({
    id: 'openrouter',
    name: 'OpenRouter',
    version: '1',
    pricingTier,
    costPolicy: { ...costPolicy },
    models: catalogue,
    capabilities: ['chat-completions', pricingTier === 'paid' ? 'paid-models' : 'free-models'],
    generate,
    testConnection,
    getStatus: () => Object.freeze({
      ready: true,
      provider: 'openrouter',
      apiKeyConfigured: true,
      modelCount: catalogue.length,
      requests,
      failures,
      billingRequired: pricingTier === 'paid',
      paidFallback: false,
      quota: usageLedger.getStatus()
    })
  });
}

module.exports = { createOpenRouterAdapter, MODEL_CATALOGUE, OPENROUTER_ENDPOINT: ENDPOINT };
