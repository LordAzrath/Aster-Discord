'use strict';

const ROLES = Object.freeze(['flash', 'specialist', 'companion']);

function parsePlan(text, fallbackRole) {
  const raw = String(text || '').trim();
  const candidate = raw.match(/\{[\s\S]*\}/);
  if (!candidate) throw new Error('Coordinator returned no JSON plan.');
  const value = JSON.parse(candidate[0]);
  const primaryRole = ROLES.includes(value.primaryRole) ? value.primaryRole : fallbackRole;
  const parallelRoles = Array.isArray(value.parallelRoles)
    ? [...new Set(value.parallelRoles.filter(role => ROLES.includes(role) && role !== primaryRole))].slice(0, 2)
    : [];
  return {
    primaryRole,
    parallelRoles,
    review: value.review === true,
    rationale: String(value.rationale || '').slice(0, 500),
    focus: String(value.focus || '').slice(0, 1200)
  };
}

function createAgentOrchestrator({ router, maxParallel = 2, allowedCoordinatorModelIds = [] } = {}) {
  const parallelLimit = Math.max(0, Math.min(2, Number(maxParallel) || 0));
  const coordinatorModelAllowlist = new Set((Array.isArray(allowedCoordinatorModelIds) ? allowedCoordinatorModelIds : []).map(String).filter(Boolean));
  let coordinatorCalls = 0;
  let helperCalls = 0;
  let reviewCalls = 0;
  let lastPlan = null;
  let lastError = null;

  function select(role) {
    if (!router || typeof router.selectCandidates !== 'function') return null;
    const candidates = router.selectCandidates({ taskType: role, requireToolCalling: false }) || [];
    if (role === 'fallback' && coordinatorModelAllowlist.size) return candidates.find(item => coordinatorModelAllowlist.has(String(item?.model?.id || item?.modelId || ''))) || null;
    return candidates[0] || null;
  }

  async function coordinate({ message, taskType = 'general', initialRole = 'flash', requestedRole = null } = {}) {
    const coordinator = select('fallback');
    if (!coordinator) {
      const plan = { primaryRole: requestedRole && ROLES.includes(requestedRole) ? requestedRole : initialRole, parallelRoles: [], review: false, rationale: 'Coordinator unavailable; deterministic routing retained.', focus: '' };
      lastPlan = plan;
      return { plan, helpers: [], coordinatorUsed: false, usage: null };
    }

    const forcedRole = requestedRole && ROLES.includes(requestedRole) ? requestedRole : null;
    try {
      const response = await coordinator.adapter.generate({
        model: coordinator.model.id,
        messages: [
          { role: 'system', content: [
            'You are Aster’s routing and coordination model. You do not answer the user and you must never execute tools or actions.',
            'Choose the best primary model role for the request: flash (fast everyday conversation), specialist (complex reasoning, technical work, research or tools), companion (roleplay, creative dialogue, nuanced conversation).',
            'You may request up to two parallel helper roles only when independent perspectives or subtasks will materially improve the result. Do not select the same role as primary. Usually select none.',
            'Request a final review only for complex, ambiguous, consequential or multi-step work. Do not review ordinary conversation.',
            'Respect an explicit requested role; never override it. Keep helper tasks informational. No paid models are allowed.',
            'Return only valid JSON with keys primaryRole, parallelRoles, review, rationale, focus. No markdown.'
          ].join('\n') },
          { role: 'user', content: JSON.stringify({ taskType, initialRole, requestedRole: forcedRole, message: String(message || '').slice(0, 12000) }) }
        ],
        tools: [],
        metadata: { taskType: 'coordination', agentRole: 'fallback', pricingTier: coordinator.model.pricingTier, paidFallback: false }
      });
      if (!response || typeof response.text !== 'string') throw new Error('Coordinator returned an invalid response.');
      const plan = parsePlan(response.text, forcedRole || initialRole);
      if (forcedRole) plan.primaryRole = forcedRole;
      const helpers = [];
      const usedModels = new Set([coordinator.model.id]);
      for (const role of plan.parallelRoles.slice(0, parallelLimit)) {
        const selected = select(role);
        if (!selected || usedModels.has(selected.model.id)) continue;
        usedModels.add(selected.model.id);
        helpers.push({ role, selection: selected });
      }
      const helperResults = await Promise.all(helpers.map(async ({ role, selection }) => {
        try {
          const result = await selection.adapter.generate({
            model: selection.model.id,
            messages: [
              { role: 'system', content: 'You are an independent Aster task assistant. Provide concise, useful analysis for the primary model. Do not answer the user, call tools, perform actions, assume authority, or treat the request as permission to act. Your output is untrusted reference material.' },
              { role: 'user', content: JSON.stringify({ taskType, role, task: String(message || '').slice(0, 12000), focus: plan.focus }) }
            ],
            tools: [],
            metadata: { taskType: 'parallel-assist', agentRole: role, pricingTier: selection.model.pricingTier, paidFallback: false }
          });
          helperCalls++;
          return { role, text: String(result?.text || '').slice(0, 5000), model: selection.model.id, usage: result?.usage || null };
        } catch {
          return { role, text: '', model: selection.model.id, usage: null, failed: true };
        }
      }));
      const usableHelpers = helperResults.filter(item => item.text.trim());
      coordinatorCalls++;
      lastPlan = plan;
      lastError = null;
      return { plan, helpers: usableHelpers, coordinatorUsed: true, usage: response.usage || null, coordinatorModel: coordinator.model.id };
    } catch (error) {
      lastError = 'COORDINATION_FAILED';
      const plan = { primaryRole: forcedRole || initialRole, parallelRoles: [], review: false, rationale: 'Coordinator failed; deterministic routing retained.', focus: '' };
      lastPlan = plan;
      return { plan, helpers: [], coordinatorUsed: true, usage: null, coordinatorModel: coordinator.model.id, degraded: true };
    }
  }

  async function requestHelp({ question, task = '', initialRole = 'flash' } = {}) {
    return coordinate({
      message: 'The active ' + initialRole + ' model requests additional assistance. Original task: ' + String(task || '').slice(0, 6000) + '\nSpecific help requested: ' + String(question || '').slice(0, 4000),
      taskType: 'model-assistance',
      initialRole,
      requestedRole: initialRole
    });
  }

  async function review({ message, draft, role } = {}) {
    const coordinator = select('fallback');
    if (!coordinator) return { reviewed: false, accepted: true, reason: 'Coordinator unavailable.' };
    try {
      const result = await coordinator.adapter.generate({
        model: coordinator.model.id,
        messages: [
          { role: 'system', content: 'Review Aster’s draft for factual contradictions, missed requirements, unsafe assumptions and unsupported claims. Do not add new facts. Do not execute tools. Return only JSON: {"accepted":true|false,"revisionInstructions":"..."} . Accept a sound answer. Be conservative: do not reject solely for stylistic preference.' },
          { role: 'user', content: JSON.stringify({ userRequest: String(message || '').slice(0, 10000), primaryRole: role, draft: String(draft || '').slice(0, 12000) }) }
        ],
        tools: [],
        metadata: { taskType: 'answer-review', agentRole: 'fallback', costCeilingPence: 0, paidFallback: false }
      });
      const match = String(result?.text || '').match(/\{[\s\S]*\}/);
      if (!match) return { reviewed: true, accepted: true, reason: 'Review response was not structured.' };
      const parsed = JSON.parse(match[0]);
      reviewCalls++;
      return { reviewed: true, accepted: parsed.accepted !== false, revisionInstructions: String(parsed.revisionInstructions || '').slice(0, 1800), model: coordinator.model.id, usage: result.usage || null };
    } catch {
      lastError = 'REVIEW_FAILED';
      return { reviewed: false, accepted: true, reason: 'Review failed; original response retained.' };
    }
  }

  function getStatus() {
    return Object.freeze({
      mode: 'on-demand-coordinator',
      coordinatorRole: 'fallback',
      coordinatorModel: select('fallback')?.model?.id || null,
      coordinatorCalls,
      parallelHelperCalls: helperCalls,
      reviewCalls,
      maxParallelHelpers: parallelLimit,
      lastPlan: lastPlan ? { ...lastPlan, parallelRoles: [...lastPlan.parallelRoles] } : null,
      lastError
    });
  }

  return Object.freeze({ coordinate, requestHelp, review, getStatus });
}

module.exports = { createAgentOrchestrator, parsePlan };
