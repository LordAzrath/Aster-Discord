'use strict';

// Structured secret redaction for logs, health/status payloads and error
// messages. Anything leaving the process (dashboard log view, API error
// bodies, diagnostics) should pass through here so a credential echoed by an
// upstream error cannot leak into a log file or an HTTP response.

const REDACTED = '[REDACTED]';

// Keys whose values are always secret, matched case-insensitively as a whole
// key or as a suffix/prefix segment (e.g. discord_token, apiKey, tokenHash).
const SECRET_KEY = /(^|[_-])(token|secret|password|passwd|api[_-]?key|authorization|credential|pairing[_-]?code|private[_-]?key|access[_-]?key)([_-]|$)|tokenhash|apikey/i;

const TEXT_PATTERNS = [
  // Authorization: Bearer/Basic <value>
  [/\b(Authorization\s*:\s*(?:Bearer|Basic|Bot)\s+)[^\s"',;]+/gi, `$1${REDACTED}`],
  [/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/g, `$1${REDACTED}`],
  // KEY=value / KEY: value assignments for secret-looking names
  [/\b([A-Za-z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|PRIVATE_?KEY|CREDENTIAL)[A-Za-z0-9_]*\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s"',;]+)/gi, `$1${REDACTED}`],
  // JSON-ish "token": "value"
  [/("(?:[^"]*(?:token|secret|password|api[_-]?key|authorization|credential)[^"]*)"\s*:\s*")[^"]*(")/gi, `$1${REDACTED}$2`],
  // OpenRouter / OpenAI-style keys
  [/\bsk-(?:or-v1-)?[A-Za-z0-9_-]{16,}\b/g, REDACTED],
  // Discord bot token shape: three base64url segments
  [/\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{20,}\b/g, REDACTED],
  // Discord webhook URLs carry the token in the path
  [/(discord(?:app)?\.com\/api\/webhooks\/\d+\/)[A-Za-z0-9_-]+/gi, `$1${REDACTED}`],
  // token/key/secret query parameters
  [/([?&](?:token|key|secret|password|api_key|access_token)=)[^&\s"']+/gi, `$1${REDACTED}`],
];

function redactText(value) {
  let text = String(value ?? '');
  for (const [pattern, replacement] of TEXT_PATTERNS) text = text.replace(pattern, replacement);
  return text;
}

function redactValue(value, depth = 0) {
  if (depth > 8) return REDACTED;
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1));
  if (value && typeof value === 'object') {
    if (value instanceof Error) return { name: value.name, message: redactText(value.message) };
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = SECRET_KEY.test(key) && item != null && item !== '' ? REDACTED : redactValue(item, depth + 1);
    }
    return out;
  }
  return value;
}

function redactErrorMessage(error, fallback = 'Request failed.') {
  const message = error && error.message ? String(error.message) : String(error || fallback);
  return redactText(message).slice(0, 500) || fallback;
}

module.exports = { REDACTED, redactText, redactValue, redactErrorMessage };
