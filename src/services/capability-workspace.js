'use strict';

const { randomUUID } = require('node:crypto');

const ACTION_TYPES = new Set(['notify_owner', 'create_task', 'propose_message']);
const RULE_FIELDS = new Set(['source', 'category', 'guildId', 'channelId', 'authorId', 'roleId', 'contentIncludes']);

function cleanText(value, max = 300) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{20,}\b/g, '[REDACTED_DISCORD_TOKEN]').replace(/(Bearer\s+)[^\s]+/gi, '$1[REDACTED]').trim().slice(0, max);
}
function date(value, label) {
  const stamp = Date.parse(value);
  if (!Number.isFinite(stamp)) throw new Error(label + ' must be a valid date-time.');
  return new Date(stamp).toISOString();
}
function createCapabilityWorkspace({ storage, ownerUserIds = [], allowedGuildIds = [], getJoinedGuildIds = null, now = () => new Date() } = {}) {
  if (!storage || typeof storage.getSetting !== 'function' || typeof storage.setSetting !== 'function') throw new TypeError('Capability workspace requires the existing Memory settings adapter.');
  const owners = new Set(ownerUserIds.map(String));
  const guilds = new Set(allowedGuildIds.map(String));
  const isJoinedGuild = id => typeof getJoinedGuildIds === 'function' ? new Set(getJoinedGuildIds().map(String)).has(String(id)) : guilds.has(String(id));
  const saved = storage.getSetting('capability-workspace-v1');
  const defaults = {
    version: 1, calendar: [], eventRules: [], eventRuleHistory: [], scheduledActions: [],
    toolResults: [], providerProfiles: [], memberNotes: [], resources: [],
    rolePresets: [], welcomeProfiles: [], configSnapshots: [], eventBookmarks: [], messageBookmarks: [],
    quietHours: { enabled: false, start: '22:00', end: '07:00', timezone: 'UTC' }
  };
  if (saved != null && (!saved || saved.version !== 1 || typeof saved !== 'object' || Array.isArray(saved))) {
    throw new Error('Stored capability workspace has an unsupported structure; it was not overwritten.');
  }
  const state = saved == null ? defaults : { ...defaults, ...saved };
  for (const key of ['calendar', 'eventRules', 'eventRuleHistory', 'scheduledActions', 'toolResults', 'providerProfiles', 'memberNotes', 'resources', 'rolePresets', 'welcomeProfiles', 'configSnapshots', 'eventBookmarks', 'messageBookmarks']) {
    if (!Array.isArray(state[key])) throw new Error('Stored capability workspace field ' + key + ' is malformed; it was not overwritten.');
  }
  if (!state.quietHours || typeof state.quietHours !== 'object' || Array.isArray(state.quietHours)) {
    throw new Error('Stored quiet-hours preferences are malformed; they were not overwritten.');
  }

  function requireOwner(actorId) {
    if (!actorId || !owners.has(String(actorId))) throw new Error('Capability workspace requires an authenticated configured owner.');
    return String(actorId);
  }
  function guildId(value) {
    const id = String(value || '');
    if (!/^\d{17,20}$/.test(id) || !isJoinedGuild(id)) throw new Error('Choose a server Aster has joined.');
    return id;
  }
  function persist(actorId) {
    storage.setSetting('capability-workspace-v1', state, requireOwner(actorId));
  }
  function snapshot(value) { return JSON.parse(JSON.stringify(value)); }

  function createCalendarEvent(input = {}, actorId) {
    requireOwner(actorId);
    if (state.calendar.length >= 250) throw new Error('The calendar event limit has been reached.');
    const title = cleanText(input.title, 120);
    if (!title) throw new Error('A calendar event title is required.');
    const startAt = date(input.startAt, 'Event start');
    const endAt = input.endAt ? date(input.endAt, 'Event end') : null;
    if (endAt && Date.parse(endAt) <= Date.parse(startAt)) throw new Error('Event end must be after its start.');
    const timezone = cleanText(input.timezone || 'UTC', 80);
    try { new Intl.DateTimeFormat('en', { timeZone: timezone }); } catch { throw new Error('Event timezone must be a valid IANA timezone.'); }
    const event = { id: randomUUID(), title, description: cleanText(input.description, 1000), startAt, endAt, timezone,
      guildId: input.guildId ? guildId(input.guildId) : null, source: cleanText(input.source || 'owner-calendar', 80),
      references: Array.isArray(input.references) ? input.references.slice(0, 10).map(value => {
        const url = new URL(String(value));
        if (!['https:', 'http:', 'aster:'].includes(url.protocol)) throw new Error('Calendar references must use http(s) or aster: URLs.');
        return url.toString().slice(0, 500);
      }) : [], status: 'scheduled', createdAt: now().toISOString(), updatedAt: now().toISOString() };
    state.calendar.unshift(event); persist(actorId); return snapshot(event);
  }
  function listCalendar({ from = null, to = null, guild = null, limit = 100 } = {}, actorId) {
    requireOwner(actorId);
    const lower = from ? Date.parse(from) : -Infinity, upper = to ? Date.parse(to) : Infinity;
    if ((from && !Number.isFinite(lower)) || (to && !Number.isFinite(upper))) throw new Error('Calendar range must use valid date-times.');
    const selectedGuild = guild ? guildId(guild) : null;
    return state.calendar.filter(item => (!selectedGuild || item.guildId === selectedGuild) &&
      Date.parse(item.startAt) <= upper && (!item.endAt || Date.parse(item.endAt) >= lower))
      .slice().sort((a, b) => a.startAt.localeCompare(b.startAt))
      .slice(0, Math.max(1, Math.min(250, Number(limit) || 100)))
      .map(item => ({ ...snapshot(item), countdownSeconds: Math.round((Date.parse(item.startAt) - now().getTime()) / 1000) }));
  }
  function updateCalendarEvent(id, patch = {}, actorId) {
    requireOwner(actorId);
    const item = state.calendar.find(entry => entry.id === String(id));
    if (!item) throw new Error('Calendar event not found.');
    if (item.status === 'cancelled') throw new Error('Cancelled calendar events cannot be edited.');
    if (Object.hasOwn(patch, 'title')) { const value = cleanText(patch.title, 120); if (!value) throw new Error('Event title cannot be empty.'); item.title = value; }
    if (Object.hasOwn(patch, 'description')) item.description = cleanText(patch.description, 1000);
    if (Object.hasOwn(patch, 'startAt')) item.startAt = date(patch.startAt, 'Event start');
    if (Object.hasOwn(patch, 'endAt')) item.endAt = patch.endAt ? date(patch.endAt, 'Event end') : null;
    if (item.endAt && Date.parse(item.endAt) <= Date.parse(item.startAt)) throw new Error('Event end must be after its start.');
    if (Object.hasOwn(patch, 'status')) {
      if (!['scheduled', 'completed', 'cancelled'].includes(patch.status)) throw new Error('Invalid calendar event status.');
      item.status = patch.status;
    }
    item.updatedAt = now().toISOString(); persist(actorId); return snapshot(item);
  }
  function setQuietHours(input = {}, actorId) {
    requireOwner(actorId);
    const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
    const start = String(input.start || '22:00'), end = String(input.end || '07:00');
    if (!timePattern.test(start) || !timePattern.test(end) || start === end) throw new Error('Quiet hours need two different 24-hour times.');
    const timezone = cleanText(input.timezone || 'UTC', 80);
    try { new Intl.DateTimeFormat('en', { timeZone: timezone }); } catch { throw new Error('Quiet-hours timezone must be a valid IANA timezone.'); }
    if (typeof input.enabled !== 'boolean') throw new Error('Quiet-hours enabled must be boolean.');
    state.quietHours = { enabled: input.enabled, start, end, timezone, updatedAt: now().toISOString() };
    persist(actorId); return snapshot(state.quietHours);
  }
  function getQuietHours(actorId) { requireOwner(actorId); return snapshot(state.quietHours); }
  function isQuietHours(at = now()) {
    const rule = state.quietHours;
    if (!rule.enabled) return false;
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: rule.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(at));
    const current = Number(parts.find(x => x.type === 'hour').value) * 60 + Number(parts.find(x => x.type === 'minute').value);
    const start = Number(rule.start.slice(0, 2)) * 60 + Number(rule.start.slice(3));
    const end = Number(rule.end.slice(0, 2)) * 60 + Number(rule.end.slice(3));
    return start < end ? current >= start && current < end : current >= start || current < end;
  }

  function createEventRule(input = {}, actorId) {
    requireOwner(actorId);
    if (state.eventRules.length >= 100) throw new Error('The custom event rule limit has been reached.');
    const name = cleanText(input.name, 100);
    if (!name) throw new Error('An event rule name is required.');
    const conditions = input.conditions || {};
    if (!conditions || typeof conditions !== 'object' || Array.isArray(conditions) || Object.keys(conditions).some(key => !RULE_FIELDS.has(key))) throw new Error('Event conditions contain unsupported fields.');
    const cleanConditions = {};
    for (const [key, value] of Object.entries(conditions)) {
      if (['guildId', 'channelId', 'authorId', 'roleId'].includes(key)) {
        if (!/^\d{17,20}$/.test(String(value))) throw new Error(key + ' must be a valid Discord ID.');
        if (key === 'guildId') cleanConditions[key] = guildId(value); else cleanConditions[key] = String(value);
      } else cleanConditions[key] = cleanText(value, key === 'contentIncludes' ? 120 : 60);
    }
    const actions = Array.isArray(input.actions) ? input.actions.slice(0, 10).map(action => {
      if (!action || !ACTION_TYPES.has(action.type)) throw new Error('Event action type is not supported.');
      const payload = action.payload && typeof action.payload === 'object' && !Array.isArray(action.payload) ? JSON.parse(JSON.stringify(action.payload)) : {};
      if (JSON.stringify(payload).length > 2000) throw new Error('Event action payloads are limited to 2,000 characters.');
      return { type: action.type, payload };
    }) : [];
    const cooldownSeconds = Math.max(0, Math.min(86400, Number(input.cooldownSeconds) || 0));
    const priority = Math.max(1, Math.min(5, Number(input.priority) || 3));
    const rule = { id: randomUUID(), name, enabled: input.enabled === true, priority, cooldownSeconds, conditions: cleanConditions, actions,
      lastTriggeredAt: null, createdAt: now().toISOString(), updatedAt: now().toISOString() };
    state.eventRules.unshift(rule); persist(actorId); return snapshot(rule);
  }
  function listEventRules(actorId) { requireOwner(actorId); return state.eventRules.map(snapshot); }
  function setEventRuleEnabled(id, enabled, actorId) {
    requireOwner(actorId);
    if (typeof enabled !== 'boolean') throw new Error('Event rule enabled must be boolean.');
    const rule = state.eventRules.find(item => item.id === String(id));
    if (!rule) throw new Error('Event rule not found.');
    rule.enabled = enabled; rule.updatedAt = now().toISOString(); persist(actorId); return snapshot(rule);
  }
  function matchEvent(input = {}) {
    const at = now().getTime();
    const matches = [];
    for (const rule of state.eventRules.filter(item => item.enabled).sort((a, b) => b.priority - a.priority)) {
      const ok = Object.entries(rule.conditions).every(([key, value]) => {
        if (key === 'contentIncludes') return String(input.content || '').toLocaleLowerCase().includes(value.toLocaleLowerCase());
        if (key === 'roleId' && Array.isArray(input.roleIds)) return input.roleIds.map(String).includes(String(value));
        return String(input[key] ?? '') === String(value);
      });
      if (!ok || (rule.lastTriggeredAt && at - Date.parse(rule.lastTriggeredAt) < rule.cooldownSeconds * 1000)) continue;
      rule.lastTriggeredAt = new Date(at).toISOString();
      matches.push({ ruleId: rule.id, name: rule.name, priority: rule.priority, actions: snapshot(rule.actions), note: 'Matched rule only. Actions are proposals/descriptions and were not executed.' });
    }
    if (matches.length) {
      const serviceOwner = owners.values().next().value;
      if (serviceOwner) {
        state.eventRuleHistory.unshift(...matches.map(item => ({ id: randomUUID(), ruleId: item.ruleId, name: item.name, priority: item.priority, matchedAt: new Date(at).toISOString(), actions: snapshot(item.actions) })));
        state.eventRuleHistory = state.eventRuleHistory.slice(0, 200);
        persist(serviceOwner);
      }
    }
    return matches;
  }
  function listEventRuleHistory(actorId, limit = 50) {
    requireOwner(actorId);
    return state.eventRuleHistory.slice(0, Math.max(1, Math.min(200, Number(limit) || 50))).map(snapshot);
  }
  function createScheduledAction(input = {}, actorId) {
    requireOwner(actorId);
    if (state.scheduledActions.length >= 100) throw new Error('The scheduled action draft limit has been reached.');
    const runAt = date(input.runAt, 'Scheduled action time');
    const type = String(input.type || '');
    if (!['send_message', 'add_reaction', 'create_thread'].includes(type)) throw new Error('Scheduled action type is not supported.');
    if (!input.payload || typeof input.payload !== 'object' || Array.isArray(input.payload)) throw new Error('Scheduled action payload must be an object.');
    const targetGuild = input.guildId ? guildId(input.guildId) : null;
    const payloadText = JSON.stringify(input.payload).replace(/\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{20,}\b/g, '[REDACTED_DISCORD_TOKEN]').replace(/(Bearer\s+)[^\s]+/gi, '$1[REDACTED]');
    if (payloadText.length > 8000) throw new Error('Scheduled action payloads are limited to 8,000 characters.');
    const safePayload = JSON.parse(payloadText);
    const draft = { id: randomUUID(), type, runAt, guildId: targetGuild, payload: safePayload, status: 'draft',
      approvedAt: null, executedAt: null, createdAt: now().toISOString(), createdBy: String(actorId),
      note: 'Stored as a draft only. No scheduler or automatic execution is enabled.' };
    state.scheduledActions.unshift(draft); persist(actorId); return snapshot(draft);
  }
  function listScheduledActions(actorId) { requireOwner(actorId); return state.scheduledActions.map(snapshot); }
  function approveScheduledAction(id, { approved = false } = {}, actorId) {
    requireOwner(actorId);
    if (approved !== true) throw new Error('Scheduled action approval requires explicit confirmation.');
    const draft = state.scheduledActions.find(item => item.id === String(id));
    if (!draft || draft.status !== 'draft') throw new Error('Scheduled action draft not found.');
    draft.status = 'approved-pending-integration'; draft.approvedAt = now().toISOString();
    persist(actorId); return snapshot(draft);
  }

  function addMemberNote(guild, userId, note, actorId) {
    requireOwner(actorId);
    const id = guildId(guild), member = String(userId || '');
    if (!/^\d{17,20}$/.test(member)) throw new Error('Member ID must be a valid Discord ID.');
    const text = cleanText(note, 1000);
    if (!text) throw new Error('Member note cannot be empty.');
    const entry = { id: randomUUID(), guildId: id, userId: member, note: text, createdAt: now().toISOString(), authorId: String(actorId) };
    state.memberNotes.unshift(entry); state.memberNotes = state.memberNotes.slice(0, 500); persist(actorId); return snapshot(entry);
  }
  function listMemberNotes(guild, userId, actorId) {
    requireOwner(actorId);
    const id = guildId(guild), member = userId ? String(userId) : null;
    return state.memberNotes.filter(item => item.guildId === id && (!member || item.userId === member)).slice(0, 100).map(snapshot);
  }
  function addResource(input = {}, actorId) {
    requireOwner(actorId);
    const id = guildId(input.guildId), title = cleanText(input.title, 100);
    const url = new URL(String(input.url || ''));
    if (!title || !['https:', 'http:'].includes(url.protocol)) throw new Error('A resource needs a title and an http(s) URL.');
    const item = { id: randomUUID(), guildId: id, channelId: input.channelId && /^\d{17,20}$/.test(String(input.channelId)) ? String(input.channelId) : null,
      title, description: cleanText(input.description, 300), url: url.toString(), tags: Array.isArray(input.tags) ? [...new Set(input.tags.map(x => cleanText(x, 30)).filter(Boolean))].slice(0, 10) : [],
      createdAt: now().toISOString() };
    state.resources.unshift(item); state.resources = state.resources.slice(0, 300); persist(actorId); return snapshot(item);
  }
  function listResources(guild, actorId) { requireOwner(actorId); const id = guildId(guild); return state.resources.filter(item => item.guildId === id).map(snapshot); }
  function bookmarkEvent(guild, eventId, note, actorId) {
    requireOwner(actorId);
    const id = guildId(guild), ref = cleanText(eventId, 128);
    if (!ref) throw new Error('An event reference is required.');
    const existing = state.eventBookmarks.find(item => item.guildId === id && item.eventId === ref);
    if (existing) return snapshot(existing);
    const item = { id: randomUUID(), guildId: id, eventId: ref, note: cleanText(note, 300), createdAt: now().toISOString() };
    state.eventBookmarks.unshift(item); state.eventBookmarks = state.eventBookmarks.slice(0, 300); persist(actorId); return snapshot(item);
  }
  function listEventBookmarks(guild, actorId) { requireOwner(actorId); const id = guildId(guild); return state.eventBookmarks.filter(item => item.guildId === id).map(snapshot); }



  function bookmarkMessage(guild, channel, message, note, actorId) {
    requireOwner(actorId);
    const id = guildId(guild), channelId = String(channel || ''), messageId = String(message || '');
    if (!/^\d{17,20}$/.test(channelId) || !/^\d{17,20}$/.test(messageId)) throw new Error('Message bookmarks require valid channel and message IDs.');
    const existing = state.messageBookmarks.find(item => item.guildId === id && item.messageId === messageId);
    if (existing) return snapshot(existing);
    const item = { id: randomUUID(), guildId: id, channelId, messageId, note: cleanText(note, 300), annotations: [], createdAt: now().toISOString() };
    state.messageBookmarks.unshift(item); state.messageBookmarks = state.messageBookmarks.slice(0, 500); persist(actorId); return snapshot(item);
  }
  function listMessageBookmarks(guild, actorId) {
    requireOwner(actorId);
    const id = guildId(guild);
    return state.messageBookmarks.filter(item => item.guildId === id).map(snapshot);
  }
  function annotateMessageBookmark(guild, message, note, actorId) {
    requireOwner(actorId);
    const id = guildId(guild), messageId = String(message || '');
    if (!/^\d{17,20}$/.test(messageId)) throw new Error('Message ID must be a valid Discord ID.');
    const item = state.messageBookmarks.find(entry => entry.guildId === id && entry.messageId === messageId);
    if (!item) throw new Error('Bookmark the message before annotating it.');
    const text = cleanText(note, 1000);
    if (!text) throw new Error('Message annotation cannot be empty.');
    item.annotations.push({ id: randomUUID(), text, createdAt: now().toISOString(), authorId: String(actorId) });
    item.annotations = item.annotations.slice(-50); persist(actorId); return snapshot(item);
  }

  function createRolePreset(input = {}, actorId) {
    requireOwner(actorId);
    const id = guildId(input.guildId), name = cleanText(input.name, 80);
    if (!name || !Array.isArray(input.roleIds) || input.roleIds.length < 1 || input.roleIds.length > 20) throw new Error('A role preset needs a name and 1–20 role IDs.');
    const roleIds = [...new Set(input.roleIds.map(String))];
    if (roleIds.some(value => !/^\d{17,20}$/.test(value))) throw new Error('Every preset role must have a valid Discord ID.');
    const preset = { id: randomUUID(), guildId: id, name, roleIds, note: cleanText(input.note, 300),
      createdAt: now().toISOString(), mode: 'proposal-template-only',
      warning: 'This preset does not assign roles. Role existence, bot permissions and hierarchy must be rechecked before a separate approved action.' };
    state.rolePresets.unshift(preset); state.rolePresets = state.rolePresets.slice(0, 100); persist(actorId); return snapshot(preset);
  }
  function listRolePresets(guild, actorId) { requireOwner(actorId); const id = guildId(guild); return state.rolePresets.filter(item => item.guildId === id).map(snapshot); }
  function setWelcomeProfile(input = {}, actorId) {
    requireOwner(actorId);
    const id = guildId(input.guildId), channel = String(input.channelId || '');
    if (!/^\d{17,20}$/.test(channel)) throw new Error('Welcome profile requires a valid channel ID.');
    const message = cleanText(input.message, 1800);
    if (!message) throw new Error('Welcome profile message cannot be empty.');
    const profile = { id: randomUUID(), guildId: id, channelId: channel, message, updatedAt: now().toISOString(),
      active: false, status: 'draft', note: 'Configuration only. No automatic welcome message is sent.' };
    state.welcomeProfiles = state.welcomeProfiles.filter(item => item.guildId !== id);
    state.welcomeProfiles.unshift(profile); persist(actorId); return snapshot(profile);
  }
  function getWelcomeProfile(guild, actorId) { requireOwner(actorId); const id = guildId(guild); const item = state.welcomeProfiles.find(value => value.guildId === id); return item ? snapshot(item) : null; }
  function saveConfigSnapshot(guild, input = {}, actorId) {
    requireOwner(actorId);
    const id = guildId(guild);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Server configuration snapshot must be an object.');
    const allowed = {};
    for (const key of ['guild', 'counts', 'categories', 'channels', 'roles', 'emojis', 'stickers']) if (Object.hasOwn(input, key)) allowed[key] = input[key];
    const serialised = JSON.stringify(allowed);
    if (serialised.length > 60000) throw new Error('Configuration snapshots are limited to 60 KB.');
    const snapshotItem = { id: randomUUID(), guildId: id, reason: cleanText(input.reason || 'manual-snapshot', 80),
      createdAt: now().toISOString(), data: JSON.parse(serialised), restorable: false,
      note: 'Read-only snapshot for comparison and recovery planning. It is not an automatic restore operation.' };
    state.configSnapshots.unshift(snapshotItem); state.configSnapshots = state.configSnapshots.slice(0, 20); persist(actorId); return snapshot(snapshotItem);
  }
  function listConfigSnapshots(guild, actorId) { requireOwner(actorId); const id = guildId(guild); return state.configSnapshots.filter(item => item.guildId === id).map(snapshot); }
  function getChannelActivity(guild, channel, actorId, limit = 500) {
    requireOwner(actorId);
    const id = guildId(guild), channelId = String(channel || '');
    if (!/^\d{17,20}$/.test(channelId)) throw new Error('Channel ID must be a valid Discord ID.');
    const revisions = storage.getMessageHistory({ guildId: id, channelId, limit: Math.max(1, Math.min(500, Number(limit) || 500)) });
    const latestByMessage = new Map();
    for (const item of revisions) if (!latestByMessage.has(item.messageId)) latestByMessage.set(item.messageId, item);
    const messages = [...latestByMessage.values()];
    const authors = new Map();
    for (const item of messages) { const author = item.author?.id || item.author?.username || 'unknown'; authors.set(author, (authors.get(author) || 0) + 1); }
    return { guildId: id, channelId, capturedMessages: messages.length, capturedRevisions: revisions.length, topAuthors: [...authors].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([author, count]) => ({ author, count })),
      latestCapturedAt: revisions[0]?.recordedAt || null, coverage: 'Unique messages from captured history only; not a complete live Discord activity count.' };
  }
  function getMemberActivity(guild, userId, actorId, limit = 500) {
    requireOwner(actorId);
    const id = guildId(guild), member = String(userId || '');
    if (!/^\d{17,20}$/.test(member)) throw new Error('Member ID must be a valid Discord ID.');
    const revisions = storage.getMessageHistory({ guildId: id, limit: Math.max(1, Math.min(500, Number(limit) || 500)) });
    const latestByMessage = new Map();
    for (const item of revisions) if (!latestByMessage.has(item.messageId)) latestByMessage.set(item.messageId, item);
    const messages = [...latestByMessage.values()].filter(item => String(item.author?.id || '') === member);
    return { guildId: id, userId: member, capturedMessages: messages.length, channels: [...new Set(messages.map(item => item.channelId))],
      latestCapturedAt: messages[0]?.recordedAt || null, coverage: 'Unique messages from captured history only; not a complete live member activity report.' };
  }

  function setProviderProfile(input = {}, actorId) {
    requireOwner(actorId);
    const providerId = cleanText(input.providerId, 60), modelId = cleanText(input.modelId, 100);
    if (!/^[a-z0-9][a-z0-9._-]{1,59}$/i.test(providerId) || !modelId) throw new Error('Provider and model IDs are required.');
    if (input.free !== true) throw new Error('Only explicitly free provider/model profiles may be saved in this pre-AI workspace.');
    const capabilities = Array.isArray(input.capabilities) ? [...new Set(input.capabilities.filter(x => ['text', 'vision', 'tool-calling', 'json', 'streaming'].includes(x)))] : [];
    const profile = { id: randomUUID(), providerId, modelId, free: true, capabilities, notes: cleanText(input.notes, 300), updatedAt: now().toISOString(), metadataOnly: true };
    state.providerProfiles = state.providerProfiles.filter(item => !(item.providerId === providerId && item.modelId === modelId));
    state.providerProfiles.unshift(profile); state.providerProfiles = state.providerProfiles.slice(0, 50); persist(actorId); return snapshot(profile);
  }
  function listProviderProfiles(actorId) { requireOwner(actorId); return state.providerProfiles.map(snapshot); }

  function saveToolResult(input = {}, actorId) {
    requireOwner(actorId);
    const tool = cleanText(input.tool, 100), summary = cleanText(input.summary, 500);
    if (!tool || !summary) throw new Error('Tool result references require a tool name and summary.');
    const result = { id: randomUUID(), tool, summary, guildId: input.guildId ? guildId(input.guildId) : null, createdAt: now().toISOString(), source: cleanText(input.source || 'owner-reference', 80) };
    state.toolResults.unshift(result); state.toolResults = state.toolResults.slice(0, 200); persist(actorId); return snapshot(result);
  }
  function listToolResults(actorId) { requireOwner(actorId); return state.toolResults.map(snapshot); }

  return Object.freeze({ createCalendarEvent, listCalendar, updateCalendarEvent, setQuietHours, getQuietHours, isQuietHours,
    createEventRule, listEventRules, setEventRuleEnabled, matchEvent, listEventRuleHistory, createScheduledAction, listScheduledActions, approveScheduledAction,
    addMemberNote, listMemberNotes, addResource, listResources, bookmarkEvent, listEventBookmarks,
    bookmarkMessage, listMessageBookmarks, annotateMessageBookmark,
    createRolePreset, listRolePresets, setWelcomeProfile, getWelcomeProfile, saveConfigSnapshot, listConfigSnapshots, getChannelActivity, getMemberActivity,
    setProviderProfile, listProviderProfiles, saveToolResult, listToolResults });
}

module.exports = { createCapabilityWorkspace, ACTION_TYPES };
