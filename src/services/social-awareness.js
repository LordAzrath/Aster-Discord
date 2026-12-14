'use strict';

const SNOWFLAKE = /^\d{17,20}$/;

function createSocialAwareness({ now = () => Date.now(), ttlMs = 60 * 60 * 1000, typingTtlMs = 10 * 1000, maxMembers = 5000, maxTyping = 200 } = {}) {
  const presences = new Map();
  const typing = new Map();

  function prune() {
    const time = now();
    for (const [key, value] of presences) if (time - value.observedAt > ttlMs) presences.delete(key);
    for (const [key, value] of typing) if (time - value.observedAt > typingTtlMs) typing.delete(key);
    while (presences.size > maxMembers) presences.delete(presences.keys().next().value);
    while (typing.size > maxTyping) typing.delete(typing.keys().next().value);
  }

  function recordPresence(guildId, presence) {
    const guild = String(guildId || ''), userId = String(presence?.userId || presence?.user?.id || '');
    if (!SNOWFLAKE.test(guild) || !SNOWFLAKE.test(userId)) return false;
    const activities = (presence?.activities || []).slice(0, 5).map(activity => ({
      name: String(activity?.name || '').slice(0, 100),
      type: Number.isInteger(activity?.type) ? activity.type : null
    })).filter(item => item.name);
    const value = { guildId: guild, userId, status: ['online', 'idle', 'dnd', 'offline'].includes(presence?.status) ? presence.status : 'unknown', activities };
    const key = guild + ':' + userId;
    const previous = presences.get(key);
    if (previous && JSON.stringify({ status: previous.status, activities: previous.activities }) === JSON.stringify({ status: value.status, activities: value.activities })) return false;
    presences.delete(key);
    presences.set(key, { ...value, observedAt: now() });
    prune();
    return true;
  }

  function recordTyping(guildId, channelId, userId) {
    const guild = String(guildId || ''), channel = String(channelId || ''), user = String(userId || '');
    if (![guild, channel, user].every(value => SNOWFLAKE.test(value))) return false;
    const key = guild + ':' + channel + ':' + user;
    typing.delete(key);
    typing.set(key, { guildId: guild, channelId: channel, userId: user, observedAt: now() });
    prune();
    return true;
  }

  function removeMember(guildId, userId) {
    const key = String(guildId || '') + ':' + String(userId || '');
    return presences.delete(key);
  }

  function getGuildAwareness(guildId, { limit = 100 } = {}) {
    const guild = String(guildId || '');
    if (!SNOWFLAKE.test(guild)) throw new Error('A valid Discord server ID is required.');
    prune();
    const cap = Math.max(1, Math.min(500, Number(limit) || 100));
    const members = [...presences.values()].filter(item => item.guildId === guild)
      .sort((a, b) => b.observedAt - a.observedAt).slice(0, cap)
      .map(({ observedAt, ...item }) => ({ ...item, lastChangedAt: new Date(observedAt).toISOString(), ageSeconds: Math.max(0, Math.floor((now() - observedAt) / 1000)) }));
    const recentTyping = [...typing.values()].filter(item => item.guildId === guild)
      .sort((a, b) => b.observedAt - a.observedAt).slice(0, Math.min(cap, 100))
      .map(({ observedAt, ...item }) => ({ ...item, typingAt: new Date(observedAt).toISOString() }));
    return {
      guildId: guild, capturedAt: new Date(now()).toISOString(),
      completeness: 'partial-cache-only',
      presenceCount: members.length, members,
      recentTypingCount: recentTyping.length, recentTyping,
      privacy: 'Presence/activity data is held in memory only. Typing signals expire after ten seconds and contain no message content.'
    };
  }

  return Object.freeze({
    recordPresence, recordTyping, removeMember, getGuildAwareness,
    getStatus: () => ({ presenceRecords: presences.size, typingSignals: typing.size, presenceTtlMs: ttlMs, typingTtlMs: typingTtlMs })
  });
}

module.exports = { createSocialAwareness };
