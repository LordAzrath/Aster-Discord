'use strict';

const MIN_NEXT_CHECK_MS = 45 * 1000;
const MAX_NEXT_CHECK_MS = 4 * 60 * 1000;
const DEFAULT_NEXT_CHECK_MS = 2 * 60 * 1000;

function parseAutonomousConversationDecision(value) {
  const raw = String(value || '').trim();
  if (!raw || raw === '[[STOP]]') return { valid: true, action: 'stop' };
  let candidate = raw;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) candidate = fenced[1].trim();
  const first = candidate.indexOf('{');
  const last = candidate.lastIndexOf('}');
  if (first < 0 || last <= first) return { valid: false, action: 'invalid' };
  try {
    const parsed = JSON.parse(candidate.slice(first, last + 1));
    if (parsed.action === 'stop') return { valid: true, action: 'stop' };
    const requested = Number(parsed.nextCheckSeconds) * 1000;
    const nextCheckMs = Math.max(MIN_NEXT_CHECK_MS, Math.min(MAX_NEXT_CHECK_MS, Number.isFinite(requested) && requested > 0 ? requested : DEFAULT_NEXT_CHECK_MS));
    if (parsed.action === 'message' && typeof parsed.message === 'string' && parsed.message.trim()) {
      return { valid: true, action: 'message', message: parsed.message.trim().slice(0, 12000), nextCheckMs };
    }
    if (parsed.action === 'wait') return { valid: true, action: 'wait', nextCheckMs };
    return { valid: false, action: 'invalid' };
  } catch {
    return { valid: false, action: 'invalid' };
  }
}

module.exports = { parseAutonomousConversationDecision, MIN_NEXT_CHECK_MS, MAX_NEXT_CHECK_MS, DEFAULT_NEXT_CHECK_MS };
