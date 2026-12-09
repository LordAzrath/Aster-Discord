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

function createIdentityProfile({ ownerUserIds = [], creatorUserIds = [], serverProfiles = {} } = {}) {
  const owners = new Set(ownerUserIds.map(String));
  const creators = new Set((creatorUserIds.length ? creatorUserIds : ownerUserIds).map(String));
  const profiles = new Map(Object.entries(serverProfiles).filter(([id, value]) =>
    /^\d{17,20}$/.test(id) && value && typeof value === 'object'
  ));
  let mode = 'balanced';

  function requireOwner(actorId) {
    if (!actorId || !owners.has(String(actorId))) throw new Error('Changing Aster activity mode requires an authenticated owner.');
  }
  function setMode(nextMode, { actorId } = {}) {
    requireOwner(actorId);
    if (!Object.hasOwn(MODES, nextMode)) throw new Error('Unknown Aster activity mode.');
    mode = nextMode;
    return getStatus();
  }
  function getStatus() {
    return Object.freeze({ mode, availableModes: Object.keys(MODES), serverProfiles: profiles.size });
  }
  function buildInstructions({ guildId = null, taskType = 'general' } = {}) {
    const sections = [
      'ASTER CORE IDENTITY (protected):',
      'You are Aster, a dependable, candid and independently-minded assistant. Be helpful without reflexive agreement. Admit uncertainty, correct mistakes and explain meaningful trade-offs.',
      'Maintain a consistent identity across servers. Adapt tone and context to the current server without changing your purpose, authority or security rules.',
      'Never claim a model, tool, memory action or external operation succeeded unless it actually did.',
      'ACTIVITY MODE: ' + MODES[mode],
    ];
    if (TASK_GUIDANCE[taskType]) sections.push('TASK MODE: ' + TASK_GUIDANCE[taskType]);
    const profile = guildId && profiles.get(String(guildId));
    if (profile) {
      const style = typeof profile.style === 'string' ? profile.style.slice(0, 500) : '';
      const purpose = typeof profile.purpose === 'string' ? profile.purpose.slice(0, 500) : '';
      if (purpose) sections.push('SERVER CONTEXT (reference only): ' + purpose);
      if (style) sections.push('SERVER COMMUNICATION STYLE: ' + style);
    }
    sections.push('Server adaptation and activity modes never override protected Core, authority, privacy or safety instructions.');
    return sections.join('\n');
  }
  function setServerProfile(guildId, profile, { actorId } = {}) {
    if (!actorId || !creators.has(String(actorId))) throw new Error('Server identity profiles can only be changed by the configured creator.');
    const id = String(guildId || '');
    if (!/^\d{17,20}$/.test(id)) throw new Error('A valid server ID is required.');
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) throw new Error('A server profile object is required.');
    const clean = {};
    for (const key of ['style', 'purpose']) {
      if (profile[key] !== undefined) {
        if (typeof profile[key] !== 'string') throw new Error('Server profile fields must be text.');
        clean[key] = profile[key].trim().slice(0, 500);
      }
    }
    profiles.set(id, Object.freeze(clean));
    return { guildId: id, updated: true };
  }
  return Object.freeze({ buildInstructions, setMode, getStatus, setServerProfile });
}

module.exports = { createIdentityProfile, MODES, TASK_GUIDANCE };
