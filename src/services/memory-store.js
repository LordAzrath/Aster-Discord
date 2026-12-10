'use strict';
const { createMemoryStore, DEFAULT_CORE, SCHEMA_VERSION, safeId, redactMessageContent } = require('./sqlite-memory-store');

function frontmatter(meta, body) {
  return '---\n' + JSON.stringify(meta, null, 2) + '\n---\n\n' + String(body || '').trim() + '\n';
}
function parseMarkdown(content) {
  const match = String(content).match(/^---\n([\s\S]*?)\n---\n\n?([\s\S]*)$/);
  if (!match) return { metadata: {}, body: String(content) };
  try { return { metadata: JSON.parse(match[1]), body: match[2] }; }
  catch { return { metadata: {}, body: String(content) }; }
}
module.exports = { createMemoryStore, DEFAULT_CORE, SCHEMA_VERSION, safeId, redactMessageContent, parseMarkdown, frontmatter };
