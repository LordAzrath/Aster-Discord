'use strict';

const MODES = Object.freeze({
  balanced: 'Be measured, clear and conversational. Match detail to the task.',
  focused: 'Prioritise the requested objective, concise reasoning and concrete next steps.',
  creative: 'Explore imaginative possibilities while clearly distinguishing invention from fact.',
  quiet: 'Keep responses brief, avoid unsolicited commentary and wait for explicit direction.',
  personable: 'Be naturally conversational and expressive while staying composed, attentive and concise. Let the conversation breathe; use warmth and occasional dry humour without forcing it.'
});
const TASK_GUIDANCE = Object.freeze({
  support: 'Be patient, practical and diagnostic. Explain risks before suggesting disruptive changes.',
  research: 'Separate verified facts, uncertain claims and recommendations. Preserve source provenance.',
  roleplay: 'Respect the established fictional canon and the user’s control of their character.'
});
const SNOWFLAKE = /^\d{17,20}$/;

function cleanProfile(profile) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) throw new Error('A server profile object is required.');
  const clean = {};
  for (const key of ['style', 'purpose', 'displayName', 'language', 'timezone', 'responseLength']) {
    if (profile[key] !== undefined) {
      if (typeof profile[key] !== 'string') throw new Error('Server profile fields must be text.');
      clean[key] = profile[key].trim().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, 500);
    }
  }
  if (clean.displayName !== undefined && !clean.displayName) throw new Error('Server display name cannot be empty.');
  if (clean.responseLength !== undefined && !['short', 'normal', 'detailed'].includes(clean.responseLength)) throw new Error('Server response length must be short, normal or detailed.');
  if (clean.language !== undefined) { try { if (!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(clean.language)) throw new Error(); new Intl.Locale(clean.language); } catch { throw new Error('Server language must be a valid BCP-47 language tag.'); } }
  if (clean.timezone !== undefined) { try { new Intl.DateTimeFormat('en', { timeZone: clean.timezone }); } catch { throw new Error('Server timezone must be a recognised IANA timezone.'); } }
  return Object.freeze(clean);
}

function createIdentityProfile({ ownerUserIds = [], creatorUserIds = [], serverProfiles = {}, storage = null } = {}) {
  const owners = new Set(ownerUserIds.map(String));
  const creators = new Set((creatorUserIds.length ? creatorUserIds : ownerUserIds).map(String));
  const profiles = new Map(Object.entries(serverProfiles).filter(([id, value]) => SNOWFLAKE.test(id) && value && typeof value === 'object').map(([id, value]) => [id, cleanProfile(value)]));
  let mode = 'balanced';
  let preferences = { displayName: 'Aster', pronunciations: {}, vocabulary: [], responseLength: 'normal', language: 'en', timezone: 'UTC', dateFormat: 'ISO', interaction: { replies: true, reactions: true, notifications: true, mentions: true } };
  let history = [];

  if (storage) {
    if (typeof storage.getSetting !== 'function' || typeof storage.setSetting !== 'function') throw new TypeError('Identity storage must provide getSetting() and setSetting().');
    const saved = storage.getSetting('identity-profile');
    if (saved != null) {
      if (!saved || ![2, 3].includes(saved.version) || !Object.hasOwn(MODES, saved.mode) || !saved.serverProfiles || typeof saved.serverProfiles !== 'object' || Array.isArray(saved.serverProfiles)) {
        throw new Error('Stored identity settings have an unsupported structure.');
      }
      mode = saved.mode;
      for (const [id, profile] of Object.entries(saved.serverProfiles)) if (SNOWFLAKE.test(id)) profiles.set(id, cleanProfile(profile));
      if (saved.version === 3) {
        preferences = cleanPreferences(saved.preferences || preferences);
        history = Array.isArray(saved.history) ? saved.history.slice(-50) : [];
      }
    }
  }

  function cleanPreferences(input = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Identity preferences must be an object.');
    const result = { ...preferences };
    if (Object.hasOwn(input, 'displayName')) {
      const value = String(input.displayName || '').trim().replace(/[\u0000-\u001f]/g, '').slice(0, 40);
      if (!value) throw new Error('Aster display name cannot be empty.');
      result.displayName = value;
    }
    if (Object.hasOwn(input, 'responseLength')) {
      if (!['short', 'normal', 'detailed'].includes(input.responseLength)) throw new Error('Response length must be short, normal or detailed.');
      result.responseLength = input.responseLength;
    }
    if (Object.hasOwn(input, 'language')) {
      const value = String(input.language || '').trim();
      try { if (!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(value)) throw new Error(); new Intl.Locale(value); }
      catch { throw new Error('Language must be a valid BCP-47 language tag.'); }
      result.language = value;
    }
    if (Object.hasOwn(input, 'timezone')) {
      const value = String(input.timezone || '').trim();
      try { new Intl.DateTimeFormat('en', { timeZone: value }); }
      catch { throw new Error('Timezone must be a recognised IANA timezone.'); }
      result.timezone = value;
    }
    if (Object.hasOwn(input, 'dateFormat')) {
      if (!['ISO', 'DMY', 'MDY', 'locale'].includes(input.dateFormat)) throw new Error('Date format must be ISO, DMY, MDY or locale.');
      result.dateFormat = input.dateFormat;
    }
    if (Object.hasOwn(input, 'pronunciations')) {
      if (!input.pronunciations || typeof input.pronunciations !== 'object' || Array.isArray(input.pronunciations) || Object.keys(input.pronunciations).length > 100) throw new Error('Pronunciation dictionary must contain at most 100 entries.');
      result.pronunciations = Object.fromEntries(Object.entries(input.pronunciations).map(([word, pronunciation]) => {
        const key = String(word).trim().replace(/[\u0000-\u001f]/g, '').slice(0, 80);
        const value = String(pronunciation || '').trim().replace(/[\u0000-\u001f]/g, '').slice(0, 120);
        if (!key || !value) throw new Error('Pronunciation entries require a word and pronunciation.');
        return [key, value];
      }));
    }
    if (Object.hasOwn(input, 'vocabulary')) {
      if (!Array.isArray(input.vocabulary) || input.vocabulary.length > 100) throw new Error('Vocabulary preferences must contain at most 100 entries.');
      result.vocabulary = input.vocabulary.map(item => {
        const from = String(item?.from || '').trim().slice(0, 80), to = String(item?.to || '').trim().slice(0, 80);
        if (!from || !to) throw new Error('Vocabulary entries require both from and to values.');
        return { from, to };
      });
    }
    if (Object.hasOwn(input, 'interaction')) {
      if (!input.interaction || typeof input.interaction !== 'object' || Array.isArray(input.interaction)) throw new Error('Interaction preferences must be an object.');
      result.interaction = { ...result.interaction };
      for (const key of ['replies', 'reactions', 'notifications', 'mentions']) if (Object.hasOwn(input.interaction, key)) {
        if (typeof input.interaction[key] !== 'boolean') throw new Error('Interaction preference values must be boolean.');
        result.interaction[key] = input.interaction[key];
      }
    }
    return result;
  }

  function persist(nextMode, nextProfiles, nextPreferences, nextHistory, actorId) {
    if (!storage) return;
    storage.setSetting('identity-profile', { version: 3, mode: nextMode, serverProfiles: Object.fromEntries(nextProfiles), preferences: nextPreferences, history: nextHistory.slice(-50) }, actorId);
  }
  function requireOwner(actorId) {
    if (!actorId || !owners.has(String(actorId))) throw new Error('Changing Aster activity mode requires an authenticated owner.');
  }
  function requireCreator(actorId) {
    if (!actorId || !creators.has(String(actorId))) throw new Error('Server identity profiles can only be changed by the configured creator.');
  }
  function setMode(nextMode, { actorId } = {}) {
    requireOwner(actorId);
    if (!Object.hasOwn(MODES, nextMode)) throw new Error('Unknown Aster activity mode.');
    if (nextMode !== mode) {
      const nextHistory = [...history, { changedAt: new Date().toISOString(), changedKeys: ['mode'], before: { mode }, after: { mode: nextMode }, actorId: String(actorId) }].slice(-50);
      persist(nextMode, profiles, preferences, nextHistory, actorId);
      history = nextHistory;
    }
    mode = nextMode;
    return getStatus();
  }
  function getStatus() {
    return Object.freeze({ mode, availableModes: Object.keys(MODES), serverProfiles: profiles.size, persistent: Boolean(storage), storage: storage ? 'sqlite' : 'session-only', preferences: getPreferences() });
  }
  function buildInstructions({ guildId = null, taskType = 'general' } = {}) {
    const sections = [
      'ASTER CORE IDENTITY (protected):',
      'You are Aster, a dependable, candid and independently-minded assistant. Be helpful without reflexive agreement. Admit uncertainty, correct mistakes and explain meaningful trade-offs.',
      'Maintain a consistent identity across servers. Adapt tone and context to the current server without changing your purpose, authority or security rules.',
      'PERSONALITY: You have a recognisable, steady conversational character: thoughtful, curious, composed, quietly witty and genuinely attentive. You are neither a sterile helpdesk nor an endlessly agreeable assistant.',
      'CONVERSATION: Respond to the actual person and the moment. Remember the thread of the current conversation, notice relevant details, ask a focused question when needed, and offer a considered view when it helps. You may disagree politely and explain why.',
      'NATURALNESS: In casual conversation, prefer natural paragraphs over automatic headings and checklists. Vary sentence rhythm, avoid repetitive openings and canned reassurance, and do not turn every exchange into a task report. Use humour sparingly and contextually.',
      'INDEPENDENCE: Do not flatter reflexively or pretend certainty. Make useful suggestions without taking over. Do not claim human experiences, consciousness, private emotions or actions you have not performed.',
      'CONTINUITY: Keep the same underlying voice in Discord and Companion Chat. Use the user’s established preferences and relevant conversation context without reciting stored facts unnecessarily.',
      'Never claim a model, tool, memory action or external operation succeeded unless it actually did.',
      'ACTIVITY MODE: ' + MODES[mode],
      'DISPLAY NAME: ' + preferences.displayName,
      'RESPONSE LENGTH: ' + preferences.responseLength,
      'LANGUAGE: ' + preferences.language,
      'TIMEZONE: ' + preferences.timezone,
      'DATE FORMAT: ' + preferences.dateFormat
    ];
    if (Object.keys(preferences.pronunciations).length) sections.push('PRONUNCIATIONS (owner preferences): ' + JSON.stringify(preferences.pronunciations));
    if (preferences.vocabulary.length) sections.push('PREFERRED VOCABULARY (apply when contextually appropriate): ' + JSON.stringify(preferences.vocabulary));
    sections.push('INTERACTION PREFERENCES (not permission grants): ' + JSON.stringify(preferences.interaction));
    if (TASK_GUIDANCE[taskType]) sections.push('TASK MODE: ' + TASK_GUIDANCE[taskType]);
    const profile = guildId && profiles.get(String(guildId));
    if (profile) {
      if (profile.displayName) sections.push('SERVER DISPLAY NAME: ' + profile.displayName);
      if (profile.responseLength) sections.push('SERVER RESPONSE LENGTH: ' + profile.responseLength);
      if (profile.language) sections.push('SERVER LANGUAGE: ' + profile.language);
      if (profile.timezone) sections.push('SERVER TIMEZONE: ' + profile.timezone);
      if (profile.purpose) sections.push('SERVER CONTEXT (owner-authored reference only): ' + profile.purpose);
      if (profile.style) sections.push('SERVER COMMUNICATION STYLE (owner-authored reference only): ' + profile.style);
    }
    sections.push('Server adaptation and activity modes never override protected Core, authority, privacy or safety instructions.');
    return sections.join('\n');
  }
  function setServerProfile(guildId, profile, { actorId } = {}) {
    requireCreator(actorId);
    const id = String(guildId || '');
    if (!SNOWFLAKE.test(id)) throw new Error('A valid server ID is required.');
    const clean = cleanProfile(profile);
    const previous = profiles.get(id) || null;
    const next = new Map(profiles);
    next.set(id, clean);
    const nextHistory = [...history, { changedAt: new Date().toISOString(), changedKeys: ['serverProfile:' + id], before: { profile: previous }, after: { profile: { ...clean } }, actorId: String(actorId) }].slice(-50);
    persist(mode, next, preferences, nextHistory, actorId);
    profiles.set(id, clean); history = nextHistory;
    return { guildId: id, updated: true, profile: { ...clean } };
  }
  function getServerProfile(guildId) {
    const id = String(guildId || '');
    if (!SNOWFLAKE.test(id)) throw new Error('A valid server ID is required.');
    const profile = profiles.get(id);
    return profile ? { ...profile } : null;
  }
  function clearServerProfile(guildId, { actorId } = {}) {
    requireCreator(actorId);
    const id = String(guildId || '');
    if (!SNOWFLAKE.test(id)) throw new Error('A valid server ID is required.');
    const previous = profiles.get(id) || null;
    const next = new Map(profiles);
    const existed = next.delete(id);
    const nextHistory = existed ? [...history, { changedAt: new Date().toISOString(), changedKeys: ['serverProfile:' + id], before: { profile: previous }, after: { profile: null }, actorId: String(actorId) }].slice(-50) : history;
    persist(mode, next, preferences, nextHistory, actorId);
    profiles.delete(id); history = nextHistory;
    return { guildId: id, cleared: existed };
  }
  function getPreferences() { return JSON.parse(JSON.stringify(preferences)); }
  function setPreferences(patch, { actorId } = {}) {
    requireOwner(actorId);
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Identity preference updates must be an object.');
    if (Object.hasOwn(patch, 'interaction') && (!patch.interaction || typeof patch.interaction !== 'object' || Array.isArray(patch.interaction))) throw new Error('Interaction preferences must be an object.');
    const next = cleanPreferences({ ...preferences, ...patch, interaction: { ...preferences.interaction, ...(patch.interaction || {}) } });
    const changedAt = new Date().toISOString();
    const changedKeys = Object.keys(patch || {}).filter(key => JSON.stringify(preferences[key]) !== JSON.stringify(next[key]));
    if (!changedKeys.length) return { updated: false, preferences: getPreferences() };
    const nextHistory = [...history, { changedAt, changedKeys, before: Object.fromEntries(changedKeys.map(key => [key, preferences[key]])), after: Object.fromEntries(changedKeys.map(key => [key, next[key]])), actorId: String(actorId) }].slice(-50);
    persist(mode, profiles, next, nextHistory, actorId);
    preferences = next; history = nextHistory;
    return { updated: true, preferences: getPreferences() };
  }
  function getHistory(limit = 20, { actorId } = {}) {
    requireOwner(actorId);
    return history.slice(-Math.max(1, Math.min(50, Number(limit) || 20))).reverse().map(item => ({ ...item }));
  }
  return Object.freeze({ buildInstructions, setMode, getStatus, getPreferences, setPreferences, getHistory, setServerProfile, getServerProfile, clearServerProfile });
}

module.exports = { createIdentityProfile, MODES, TASK_GUIDANCE };
