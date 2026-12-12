'use strict';

const PASSIVE_DECISION_MIN_MS = 3 * 60 * 1000;
const PASSIVE_DECISION_MAX_MS = 30 * 60 * 1000;
const PASSIVE_DECISION_DEFAULT_MS = 15 * 60 * 1000;

function parsePassiveDecision(value) {
  const raw = String(value || '').trim();
  if (!raw) return { valid: false, action: 'wait', nextCheckMinutes: 15 };
  if (raw === '[[NO_ACTION]]') return { valid: true, action: 'wait', nextCheckMinutes: 15 };
  let candidate = raw;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) candidate = fenced[1].trim();
  const first = candidate.indexOf('{');
  const last = candidate.lastIndexOf('}');
  if (first < 0 || last <= first) return { valid: false, action: 'wait', nextCheckMinutes: 15 };
  try {
    const parsed = JSON.parse(candidate.slice(first, last + 1));
    const nextCheckMinutes = Math.max(3, Math.min(30, Number(parsed.nextCheckMinutes) || 15));
    if (parsed.action === 'message' && typeof parsed.message === 'string' && parsed.message.trim()) {
      const sessionId = typeof parsed.sessionId === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(parsed.sessionId) ? parsed.sessionId : null;
      return { valid: true, action: 'message', message: parsed.message.trim().slice(0, 4000), sessionId, nextCheckMinutes };
    }
    if (parsed.action === 'wait') return { valid: true, action: 'wait', nextCheckMinutes };
    return { valid: false, action: 'wait', nextCheckMinutes: 15 };
  } catch {
    return { valid: false, action: 'wait', nextCheckMinutes: 15 };
  }
}

module.exports = {
  parsePassiveDecision,
  PASSIVE_DECISION_MIN_MS,
  PASSIVE_DECISION_MAX_MS,
  PASSIVE_DECISION_DEFAULT_MS
};
