'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SECTIONS = Object.freeze(['instructions', 'core', 'memory', 'history', 'conversation']);
const MEMORY_ROOTS = Object.freeze(['Core', 'Servers', 'Users', 'Misc', 'Archive']);
const HIDEABLE_SECTIONS = Object.freeze(['memory', 'history', 'conversation']);

function normaliseFolder(value) {
  const parts = String(value || '').replace(/\\/g, '/').split('/').map(part => part.trim()).filter(Boolean);
  if (!parts.length || parts.length > 8 || parts.some(part => part === '.' || part === '..' || !/^[A-Za-z0-9 _.-]{1,100}$/.test(part))) {
    throw new Error('Choose a valid Memory folder such as Core, Servers, Users, Misc, Archive or a nested folder path.');
  }
  const root = MEMORY_ROOTS.find(item => item.toLowerCase() === parts[0].toLowerCase());
  if (!root) throw new Error('Memory folder must be inside Core, Servers, Users, Misc or Archive.');
  parts[0] = root;
  return parts.join('/');
}

function createAgentVisibilityStore({ storagePath = null } = {}) {
  const file = storagePath ? path.resolve(storagePath) : null;
  const hidden = new Set();
  const hiddenFolders = new Set();

  function persist() {
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const temp = file + '.tmp-' + process.pid;
    fs.writeFileSync(temp, JSON.stringify({ version: 2, hidden: [...hidden].sort(), hiddenFolders: [...hiddenFolders].sort(), updatedAt: new Date().toISOString() }, null, 2) + '\n', { mode: 0o600 });
    try { fs.chmodSync(temp, 0o600); } catch {}
    fs.renameSync(temp, file);
    try { fs.chmodSync(file, 0o600); } catch {}
  }

  function load() {
    if (!file || !fs.existsSync(file)) return;
    try {
      const value = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (![1, 2].includes(value?.version) || !Array.isArray(value.hidden)) throw new Error('Unsupported visibility settings format.');
      for (const section of value.hidden) if (HIDEABLE_SECTIONS.includes(section)) hidden.add(section);
      if (Array.isArray(value.hiddenFolders)) {
        for (const folder of value.hiddenFolders) {
          try { const normalised = normaliseFolder(folder); if (!normalised.startsWith('Core')) hiddenFolders.add(normalised); } catch {}
        }
      }
    } catch (error) {
      throw new Error('Agent visibility settings could not be loaded safely: ' + String(error?.message || error));
    }
  }

  function isFolderHidden(folder) {
    let key;
    try { key = normaliseFolder(folder); } catch { return false; }
    for (const hiddenFolder of hiddenFolders) {
      if (key === hiddenFolder || key.startsWith(hiddenFolder + '/')) return true;
    }
    return false;
  }

  function clearFolderTree(root) {
    for (const folder of [...hiddenFolders]) {
      if (folder === root || folder.startsWith(root + '/')) hiddenFolders.delete(folder);
    }
  }

  function set(section, isHidden) {
    const key = String(section || '').trim().toLowerCase();
    if (key === 'all') {
      if (isHidden) {
        HIDEABLE_SECTIONS.forEach(item => hidden.add(item));
        MEMORY_ROOTS.filter(item => item !== 'Core').forEach(item => hiddenFolders.add(item));
      } else {
        hidden.clear();
        hiddenFolders.clear();
      }
    } else if (MEMORY_ROOTS.some(item => item.toLowerCase() === key)) {
      setFolder(MEMORY_ROOTS.find(item => item.toLowerCase() === key), isHidden);
    } else {
      if (!SECTIONS.includes(key)) throw new Error('Unknown AI context section or Memory folder. Use Instructions, Core, Memory, History, Conversation, All, Servers, Users, Misc or Archive.');
      if (key === 'instructions' || key === 'core') {
        if (isHidden) throw new Error('Aster Core instructions are protected and are always supplied to every new message.');
        return getStatus();
      }
      if (isHidden) hidden.add(key); else hidden.delete(key);
      if (!isHidden && key === 'core') clearFolderTree('Core');
      if (!isHidden && key === 'memory') MEMORY_ROOTS.forEach(clearFolderTree);
      if (!isHidden && key === 'history') clearFolderTree('Archive');

    }
    persist();
    return getStatus();
  }

  function setFolder(folder, isHidden, save = true) {
    const key = normaliseFolder(folder);
    if (key === 'Core' || key.startsWith('Core/')) {
      if (isHidden) throw new Error('Aster Core instructions are protected and cannot be hidden.');
      return getStatus();
    }
    if (isHidden) hiddenFolders.add(key); else hiddenFolders.delete(key);
    if (key === 'Core') {
      if (isHidden) hidden.add('core'); else hidden.delete('core');
    }
    if (key === 'Archive') {
      if (isHidden) hidden.add('history'); else hidden.delete('history');
    }
    if (save) persist();
    return getStatus();
  }

  function getStatus() {
    return {
      hidden: [...hidden].sort(),
      visible: [...SECTIONS.filter(item => item === 'instructions' || item === 'core' || !hidden.has(item))],
      hiddenFolders: [...hiddenFolders].sort(),
      protected: ['instructions', 'core'],
      allHidden: HIDEABLE_SECTIONS.every(item => hidden.has(item))
    };
  }

  function apply(context) {
    const value = { ...context };
    // Core identity, authority, security and Memory policy are protected. Visibility
    // controls may hide reference context, never the instructions that govern it.
    const supplemental = String(value.identityInstructions || '');
    const core = String(value.coreInstructions || '');
    if (value.coreInstructions !== undefined || value.identityInstructions !== undefined) {
      value.systemInstructions = [core, supplemental].filter(Boolean).join('\n\n');
    }
    if (hidden.has('memory')) {
      value.memoryGroups = [];
    } else {
      value.memoryGroups = (Array.isArray(value.memoryGroups) ? value.memoryGroups : []).map(group => ({
        ...group,
        records: (Array.isArray(group.records) ? group.records : []).filter(record => {
          const folder = record.scope === 'server' ? 'Servers/' + String(record.guildId || '')
            : record.scope === 'user' ? 'Users/' + String(record.userId || '')
              : record.scope === 'misc' ? 'Misc' : group.kind === 'core' ? 'Core' : '';
          return !folder || !isFolderHidden(folder);
        })
      })).filter(group => group.records.length);
    }
    if (hidden.has('history') || isFolderHidden('Archive') || isFolderHidden('Archive/Messages')) value.relevantHistory = [];
    if (hidden.has('conversation')) value.conversation = [];
    return value;
  }

  load();
  return Object.freeze({
    hide: section => set(section, true),
    show: section => set(section, false),
    hideFolder: folder => setFolder(folder, true),
    showFolder: folder => setFolder(folder, false),
    isFolderHidden,
    getStatus,
    apply
  });
}

module.exports = { createAgentVisibilityStore, SECTIONS, MEMORY_ROOTS, HIDEABLE_SECTIONS, normaliseFolder };
