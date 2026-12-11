'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SECTIONS = Object.freeze(['instructions', 'core', 'memory', 'history', 'conversation']);

function createAgentVisibilityStore({ storagePath = null } = {}) {
  const file = storagePath ? path.resolve(storagePath) : null;
  const hidden = new Set();

  function persist() {
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const temp = file + '.tmp-' + process.pid;
    fs.writeFileSync(temp, JSON.stringify({ version: 1, hidden: [...hidden].sort(), updatedAt: new Date().toISOString() }, null, 2) + '\n', { mode: 0o600 });
    try { fs.chmodSync(temp, 0o600); } catch {}
    fs.renameSync(temp, file);
    try { fs.chmodSync(file, 0o600); } catch {}
  }

  function load() {
    if (!file || !fs.existsSync(file)) return;
    try {
      const value = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (value?.version !== 1 || !Array.isArray(value.hidden)) throw new Error('Unsupported visibility settings format.');
      for (const section of value.hidden) if (SECTIONS.includes(section)) hidden.add(section);
    } catch (error) {
      throw new Error('Agent visibility settings could not be loaded safely: ' + String(error?.message || error));
    }
  }

  function set(section, isHidden) {
    const key = String(section || '').toLowerCase();
    if (key === 'all') {
      if (isHidden) SECTIONS.forEach(item => hidden.add(item));
      else hidden.clear();
    } else {
      if (!SECTIONS.includes(key)) throw new Error('Unknown AI context section. Use Instructions, Core, Memory, History, Conversation or All.');
      if (isHidden) hidden.add(key); else hidden.delete(key);
    }
    persist();
    return getStatus();
  }

  function getStatus() {
    return { hidden: [...hidden].sort(), visible: SECTIONS.filter(item => !hidden.has(item)), allHidden: hidden.size === SECTIONS.length };
  }

  function apply(context) {
    const value = { ...context };
    const core = hidden.has('core') ? '' : String(value.coreInstructions || '');
    const supplemental = hidden.has('instructions') ? '' : String(value.identityInstructions || '');
    if (value.coreInstructions !== undefined || value.identityInstructions !== undefined) {
      value.systemInstructions = [core, supplemental].filter(Boolean).join('\\n\\n');
    } else if (hidden.has('instructions') || hidden.has('core')) {
      value.systemInstructions = '';
    }
    if (hidden.has('memory')) value.memoryGroups = [];
    if (hidden.has('history')) value.relevantHistory = [];
    if (hidden.has('conversation')) value.conversation = [];
    return value;
  }

  load();
  return Object.freeze({ hide: section => set(section, true), show: section => set(section, false), getStatus, apply });
}

module.exports = { createAgentVisibilityStore, SECTIONS };
