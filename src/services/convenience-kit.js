'use strict';

const SNOWFLAKE = /^\d{17,20}$/;
const MESSAGE_URL = /^https?:\/\/(?:www\.)?discord(?:app)?\.com\/channels\/(\d{17,20})\/(\d{17,20})\/(\d{17,20})\/?(?:\?.*)?$/i;

function formatDiscordTimestamp(input, style = 'f') {
  const numeric = typeof input === 'number' || (typeof input === 'string' && /^-?\\d{1,13}$/.test(input.trim()));
  const date = input instanceof Date ? input : new Date(numeric ? Number(input) : input);
  if (!Number.isFinite(date.getTime())) throw new Error('A valid date or timestamp is required.');
  if (!/^[tTdDfFR]$/.test(style)) throw new Error('Unsupported Discord timestamp style.');
  const seconds = Math.floor(date.getTime() / 1000);
  return '<t:' + seconds + ':' + style + '>';
}

function parseDiscordMessageLink(value) {
  const match = MESSAGE_URL.exec(String(value || '').trim());
  if (!match) throw new Error('A valid Discord message URL is required.');
  return { guildId: match[1], channelId: match[2], messageId: match[3] };
}

function formatMention(kind, id) {
  const value = String(id || '');
  if (!SNOWFLAKE.test(value)) throw new Error('A valid Discord ID is required.');
  if (kind === 'user') return '<@' + value + '>';
  if (kind === 'role') return '<@&' + value + '>';
  if (kind === 'channel') return '<#' + value + '>';
  throw new Error('Mention type must be user, role or channel.');
}

function createConvenienceKit({ ownerUserIds = [], storage = null, now = () => new Date(), maxHistory = 100 } = {}) {
  const owners = new Set(ownerUserIds.map(String));
  const limit = Math.max(10, Math.min(500, Number(maxHistory) || 100));
  const requireOwner = actorId => {
    if (!actorId || !owners.has(String(actorId))) throw new Error('This convenience setting requires an authenticated owner.');
    return String(actorId);
  };
  const cleanName = value => {
    const name = String(value || '').trim().toLowerCase();
    if (!/^[a-z][a-z0-9 _.-]{0,39}$/.test(name)) throw new Error('Names must be 1–40 simple letters, numbers, spaces, dots, underscores or hyphens.');
    return name;
  };
  const cleanCommand = value => {
    const command = String(value || '').trim().replace(/\s+/g, ' ');
    if (!command || command.length > 160 || /[\u0000-\u001f]/.test(command)) throw new Error('Command must be 1–160 printable characters.');
    return command;
  };
  let state = { version: 1, aliases: {}, favourites: [], reactionPresets: {}, history: [] };
  if (storage) {
    const saved = storage.getSetting('convenience-kit');
    if (saved != null) {
      if (!saved || saved.version !== 1 || !saved.aliases || typeof saved.aliases !== 'object' || Array.isArray(saved.aliases) || !Array.isArray(saved.favourites) || !Array.isArray(saved.history)) {
        throw new Error('Stored convenience settings have an unsupported structure.');
      }
      state = {
        version: 1,
        aliases: Object.fromEntries(Object.entries(saved.aliases).filter(([key, value]) => /^[a-z][a-z0-9 _.-]{0,39}$/.test(key) && typeof value === 'string').slice(0, 100)),
        favourites: [...new Set(saved.favourites.filter(value => typeof value === 'string').map(value => value.slice(0, 160)))].slice(0, 50),
        reactionPresets: saved.reactionPresets && typeof saved.reactionPresets === 'object' && !Array.isArray(saved.reactionPresets) ? Object.fromEntries(Object.entries(saved.reactionPresets).filter(([key, value]) => /^[a-z][a-z0-9 _.-]{0,39}$/.test(key) && Array.isArray(value)).slice(0, 30)) : {},
        history: saved.history.filter(item => item && typeof item.command === 'string' && typeof item.at === 'string').slice(-limit)
      };
    }
  }
  function persist(next, actorId) {
    if (storage) storage.setSetting('convenience-kit', next, actorId);
    state = next;
  }
  function addAlias(name, command, actorId) {
    const actor = requireOwner(actorId), key = cleanName(name), value = cleanCommand(command);
    const reserved = new Set(['help', 'status', 'dashboard', 'ui', 'memory', 'servers', 'channels', 'channel', 'member', 'c', 'send', 'reply', 'r', 'quit', 'exit', 'alias', 'favourite', 'favorite', 'history', 'chain', 'timestamp', 'mention', 'message-link']);
    if (reserved.has(key) || reserved.has(key.split(' ')[0])) throw new Error('That alias name conflicts with an existing terminal command.');
    if (Object.keys(state.aliases).length >= 100 && !Object.hasOwn(state.aliases, key)) throw new Error('The alias limit has been reached.');
    if (/^(?:aster\s+)?(?:delete|remove|reset|shell|exec|run command|stop|shutdown|quit|exit|restart)\b/i.test(value)) throw new Error('Aliases cannot target destructive or arbitrary execution commands.');
    const next = { ...state, aliases: { ...state.aliases, [key]: value } };
    persist(next, actor);
    return { name: key, command: value };
  }
  function removeAlias(name, actorId) {
    const actor = requireOwner(actorId), key = cleanName(name);
    const aliases = { ...state.aliases }, removed = Object.hasOwn(aliases, key);
    delete aliases[key];
    persist({ ...state, aliases }, actor);
    return { name: key, removed };
  }
  function resolveAlias(name) {
    const key = cleanName(name);
    return state.aliases[key] || null;
  }
  function listAliases() { return Object.entries(state.aliases).map(([name, command]) => ({ name, command })); }
  function addFavourite(command, actorId) {
    const actor = requireOwner(actorId), value = cleanCommand(command);
    if (state.favourites.includes(value)) return { command: value, added: false };
    if (state.favourites.length >= 50) throw new Error('The favourite command limit has been reached.');
    persist({ ...state, favourites: [...state.favourites, value] }, actor);
    return { command: value, added: true };
  }
  function removeFavourite(command, actorId) {
    const actor = requireOwner(actorId), value = cleanCommand(command);
    const favourites = state.favourites.filter(item => item !== value);
    persist({ ...state, favourites }, actor);
    return { command: value, removed: favourites.length !== state.favourites.length };
  }
  function listFavourites() { return [...state.favourites]; }
  function addReactionPreset(name, emojis, actorId) {
    const actor = requireOwner(actorId), key = cleanName(name);
    if (!Array.isArray(emojis) || emojis.length < 1 || emojis.length > 10) throw new Error('A reaction preset must contain 1–10 emoji values.');
    const clean = [...new Set(emojis.map(value => String(value || '').trim()))];
    if (clean.some(value => value.length > 64 || !value || /[\r\n<>@]/.test(value) && !/^<a?:[a-zA-Z0-9_]{2,32}:\d{17,20}>$/.test(value))) throw new Error('Reaction presets accept Unicode emoji or valid Discord custom emoji markup only.');
    if (Object.keys(state.reactionPresets || {}).length >= 30 && !Object.hasOwn(state.reactionPresets || {}, key)) throw new Error('The reaction preset limit has been reached.');
    const reactionPresets = { ...(state.reactionPresets || {}), [key]: clean };
    persist({ ...state, reactionPresets }, actor);
    return { name: key, emojis: clean };
  }
  function removeReactionPreset(name, actorId) {
    const actor = requireOwner(actorId), key = cleanName(name), reactionPresets = { ...(state.reactionPresets || {}) };
    const removed = Object.hasOwn(reactionPresets, key);
    delete reactionPresets[key];
    persist({ ...state, reactionPresets }, actor);
    return { name: key, removed };
  }
  function listReactionPresets() { return Object.entries(state.reactionPresets || {}).map(([name, emojis]) => ({ name, emojis: [...emojis] })); }
  function getCommandExample(name) {
    const examples = {
      status: 'status',
      'memory status': 'memory status',
      'memory search': 'memory search <query>',
      'task list': 'task list [status]',
      'task create': 'task create <title>',
      'discord channel': 'discord channel <channel-id>'
    };
    return examples[String(name || '').trim().toLowerCase()] || null;
  }
  function resolveArgumentShortcut(value, context = {}) {
    const key = String(value || '').trim().toLowerCase();
    if (key === 'me' || key === 'here') {
      const id = key === 'me' ? context.userId : context.channelId;
      if (!SNOWFLAKE.test(String(id || ''))) throw new Error('The requested shortcut has no valid current context.');
      return String(id);
    }
    if (key === 'today' || key === 'yesterday') {
      const date = now();
      if (key === 'yesterday') date.setDate(date.getDate() - 1);
      return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
    }
    return null;
  }

  function recordCommand(command, { status = 'accepted', source = 'unknown' } = {}) {
    const value = cleanCommand(command);
    const entry = { command: value, status: String(status).slice(0, 30), source: String(source).slice(0, 30), at: now().toISOString() };
    state = { ...state, history: [...state.history, entry].slice(-limit) };
    return { ...entry };
  }
  function previewRepeatLastCommand() {
    const latest = [...state.history].reverse().find(item => !['repeat', 'repeat-last'].includes(String(item.command || '').trim().toLowerCase()));
    return latest ? { command: latest.command, recordedAt: latest.at, previewOnly: true, note: 'Nothing was executed. Review and enter the command again if you still want it.' } : null;
  }
  function listHistory({ limit: requested = 20 } = {}) {
    const count = Math.max(1, Math.min(50, Number(requested) || 20));
    return state.history.slice(-count).reverse().map(item => ({ ...item }));
  }
  function parseCommandChain(input) {
    const source = String(input || '').trim();
    if (!source || source.length > 1000) throw new Error('A command chain must contain 1–1,000 characters.');
    const commands = source.split(/\s+&&\s+/);
    if (commands.length > 5 || commands.some(item => !item.trim())) throw new Error('Command chains support 1–5 non-empty commands.');
    return commands.map(cleanCommand);
  }
  function taskProgress(task) {
    if (!task || !Array.isArray(task.steps)) throw new Error('A task with a steps array is required.');
    const total = task.steps.length;
    const completed = task.steps.filter(step => step.status === 'completed').length;
    return { completed, total, percent: total ? Math.round(completed / total * 100) : (task.status === 'completed' ? 100 : 0) };
  }
  function createTaskResultPackage(task, references = []) {
    if (!task || typeof task.id !== 'string') throw new Error('A valid task is required.');
    if (!Array.isArray(references) || references.length > 20) throw new Error('A task result package supports at most 20 references.');
    const refs = references.map(item => {
      if (!item || typeof item !== 'object') throw new Error('Each task reference must be an object.');
      const label = String(item.label || '').trim().slice(0, 100);
      const uri = String(item.uri || '').trim().slice(0, 500);
      if (!label || !/^(https?:\/\/|aster:)/i.test(uri)) throw new Error('Task references require a label and an http(s) or aster: URI.');
      return { label, uri };
    });
    return Object.freeze({
      taskId: task.id,
      title: String(task.title || '').slice(0, 180),
      status: String(task.status || 'unknown'),
      resultSummary: String(task.resultSummary || '').slice(0, 2000),
      progress: taskProgress(task),
      references: refs,
      completedAt: task.updatedAt || null
    });
  }
  function quickStatus({ discord = {}, memory = {}, companion = {} } = {}) {
    return {
      discord: { connected: Boolean(discord.connected), latencyMs: Number.isFinite(discord.latencyMs) ? discord.latencyMs : null },
      memory: { enabled: Boolean(memory.enabled), records: Number.isFinite(memory.records) ? memory.records : null },
      companion: { connected: Boolean(companion.connected), pendingApprovals: Number.isInteger(companion.pendingApprovals) ? companion.pendingApprovals : null }
    };
  }
  return Object.freeze({
    addAlias, removeAlias, resolveAlias, listAliases,
    addFavourite, removeFavourite, listFavourites,
    addReactionPreset, removeReactionPreset, listReactionPresets, getCommandExample, resolveArgumentShortcut,
    recordCommand, listHistory, previewRepeatLastCommand, parseCommandChain,
    taskProgress, createTaskResultPackage, quickStatus
  });
}

module.exports = { createConvenienceKit, formatDiscordTimestamp, parseDiscordMessageLink, formatMention };
