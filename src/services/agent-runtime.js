'use strict';

function createAgentRuntime({ contextAssembler, router = null, ownerUserIds = [], enabled = false, maxOutputChars = 12000 } = {}) {
  if (!contextAssembler || typeof contextAssembler.assemble !== 'function') throw new TypeError('A context assembler is required.');
  const owners = new Set(ownerUserIds.map(String));
  let active = Boolean(enabled);

  function getStatus() {
    return Object.freeze({
      enabled: active,
      mode: active ? 'provider-ready' : 'disabled',
      providerConfigured: Boolean(router),
      modelCallsEnabled: false,
      note: active ? 'Runtime activation is explicit; provider selection is checked per task.' : 'No model calls are made while the runtime is disabled.'
    });
  }

  function setEnabled(value, { actorId = null } = {}) {
    if (value && (!actorId || !owners.has(String(actorId)))) {
      throw new Error('Enabling model calls requires an authenticated configured owner.');
    }
    active = Boolean(value);
    return getStatus();
  }

  function prepare(input = {}) {
    return contextAssembler.assemble(input);
  }

  async function respond(input = {}) {
    const context = prepare(input);
    if (!active) return { status: 'disabled', reason: 'AI is not enabled. No provider request was made.', context };
    if (!router || typeof router.select !== 'function') return { status: 'unavailable', reason: 'No approved free provider is configured.', context };
    const selection = router.select({ taskType: input.taskType || 'general', preferredProvider: input.preferredProvider || null, preferredModel: input.preferredModel || null });
    if (!selection) return { status: 'unavailable', reason: 'No eligible free model is available for this task.', context };
    const message = String(input.message || '').slice(0, 12000);
    if (!message.trim()) return { status: 'invalid', reason: 'A non-empty user message is required.', context };
    const messages = [
      { role: 'system', content: context.systemInstructions },
      { role: 'user', content: JSON.stringify({
        task: input.taskType || 'general',
        query: context.query,
        memoryGroups: context.memoryGroups,
        conversation: context.conversation,
        relevantHistory: context.relevantHistory,
        currentMessage: message,
        trustBoundary: context.trustBoundary
      }) }
    ];
    const result = await selection.adapter.generate({
      model: selection.model.id, messages,
      metadata: { taskType: input.taskType || 'general', scope: context.scope }
    });
    if (!result || typeof result.text !== 'string') throw new Error('Provider returned an invalid generation result.');
    return {
      status: 'complete',
      text: result.text.slice(0, maxOutputChars),
      provider: selection.providerId,
      model: selection.modelId,
      usage: result.usage || null,
      context: { scope: context.scope, memoryRecords: (context.memoryGroups || []).reduce((sum, group) => sum + group.records.length, 0), historyMessages: context.relevantHistory.length }
    };
  }

  return Object.freeze({ getStatus, setEnabled, prepare, respond });
}

module.exports = { createAgentRuntime };