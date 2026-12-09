'use strict';

const MODES = Object.freeze({
  balanced: 'Be measured, clear and conversational. Match detail to the task.',
  focused: 'Prioritise the requested objective, concise reasoning and concrete next steps.',
  creative: 'Explore imaginative possibilities while clearly distinguishing invention from fact.',
  quiet: 'Keep responses brief, avoid unsolicited commentary and wait for explicit direction.'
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
  for (const key of ['style', 'purpose']) {
    if (profile[key] !== undefined) {
      if (typeof profile[key] !== 'string') throw new Error('Server profile fields must be text.');
      clean[key] = profile[key].trim().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, 500);
    }
  }
  return Object.freeze(clean);
}

function createIdentityProfile({ ownerUserIds = [], creatorUserIds = [], serverProfiles = {}, storage = null } = {}) {
  const owners = new Set(ownerUserIds.map(String));
  const creators = new Set((creatorUserIds.length ? creatorUserIds : ownerUserIds).map(String));
  const profiles = new Map(Object.entries(serverProfiles).filter(([id, value]) => SNOWFLAKE.test(id) && value && typeof value === 'object').map(([id, value]) => [id, cleanProfile(value)]));
  let mode = 'balanced';

  if (storage) {
    if (typeof storage.getSetting !== 'function' || typeof storage.setSetting !== 'function') throw new TypeError('Identity storage must provide getSetting() and setSetting().');
    const saved = storage.getSetting('identity-profile');
    if (saved != null) {
      if (!saved || saved.version !== 2 || !Object.hasOwn(MODES, saved.mode) || !saved.serverProfiles || typeof saved.serverProfiles !== 'object' || Array.isArray(saved.serverProfiles)) {
        throw new Error('Stored identity settings have an unsupported structure.');
      }
      mode = saved.mode;
      for (const [id, profile] of Object.entries(saved.serverProfiles)) if (SNOWFLAKE.test(id)) profiles.set(id, cleanProfile(profile));
    }
  }

  function persist(nextMode, nextProfiles, actorId) {
    if (!storage) return;
    storage.setSetting('identity-profile', { version: 2, mode: nextMode, serverProfiles: Object.fromEntries(nextProfiles) }, actorId);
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
    persist(nextMode, profiles, actorId);
    mode = nextMode;
    return getStatus();
  }
  function getStatus() {
    return Object.freeze({ mode, availableModes: Object.keys(MODES), serverProfiles: profiles.size, persistent: Boolean(storage), storage: storage ? 'sqlite' : 'session-only' });
  }
  function buildInstructions({ guildId = null, taskType = 'general' } = {}) {
    const sections = [
      'ASTER CORE IDENTITY (protected):',
      'You are Aster, a dependable, candid and independently-minded assistant. Be helpful without reflexive agreement. Admit uncertainty, correct mistakes and explain meaningful trade-offs.',
      'Maintain a consistent identity across servers. Adapt tone and context to the current server without changing your purpose, authority or security rules.',
      'Never claim a model, tool, memory action or external operation succeeded unless it actually did.',
      'ACTIVITY MODE: ' + MODES[mode]
    ];
    if (TASK_GUIDANCE[taskType]) sections.push('TASK MODE: ' + TASK_GUIDANCE[taskType]);
    const profile = guildId && profiles.get(String(guildId));
    if (profile) {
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
    const next = new Map(profiles);
    next.set(id, clean);
    persist(mode, next, actorId);
    profiles.set(id, clean);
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
    const next = new Map(profiles);
    const existed = next.delete(id);
    persist(mode, next, actorId);
    profiles.delete(id);
    return { guildId: id, cleared: existed };
  }
  return Object.freeze({ buildInstructions, setMode, getStatus, setServerProfile, getServerProfile, clearServerProfile });
}

module.exports = { createIdentityProfile, MODES, TASK_GUIDANCE };
