'use strict';

// Server-side single-guild lock shared by the Muse gateway and by tools
// that let Aster's own agent act (aster_agent_chat). Any guildId argument
// naming another guild is rejected, and any channel argument must resolve
// to a channel inside the paired guild.

const SNOWFLAKE = /^\d{17,20}$/;
const CHANNEL_KEYS = new Set(['channelId', 'parentId', 'afkChannelId', 'systemChannelId', 'rulesChannelId', 'publicUpdatesChannelId']);
const CHANNEL_ARRAY_KEYS = new Set(['exemptChannelIds', 'channelIds']);

async function assertGuildLock(value, ctx, key = '') {
  if (Array.isArray(value)) {
    for (const item of value) {
      if (CHANNEL_ARRAY_KEYS.has(key) && typeof item === 'string') await assertChannelInGuild(item, ctx);
      else await assertGuildLock(item, ctx, key);
    }
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [childKey, childValue] of Object.entries(value)) {
    if ((childKey === 'guildId' || childKey === 'guild_id') && childValue !== null && childValue !== undefined && childValue !== '') {
      if (String(childValue) !== ctx.guildId) {
        const error = new Error('Muse access is locked to the paired Discord server; other guilds are not accessible.');
        error.status = 403;
        throw error;
      }
      continue;
    }
    if (CHANNEL_KEYS.has(childKey) && typeof childValue === 'string' && childValue) {
      await assertChannelInGuild(childValue, ctx);
      continue;
    }
    // AutoMod alert actions carry a nested channelId under metadata; the
    // generic recursion above reaches it because metadata is an object.
    await assertGuildLock(childValue, ctx, childKey);
  }
}

async function assertChannelInGuild(channelId, ctx) {
  if (!SNOWFLAKE.test(String(channelId))) throw new Error('Invalid Discord channel ID.');
  let channel = ctx.client?.channels?.cache?.get?.(String(channelId)) || null;
  if (!channel && ctx.client?.channels?.fetch) {
    try { channel = await ctx.client.channels.fetch(String(channelId)); } catch { channel = null; }
  }
  const guildId = channel?.guildId || channel?.guild?.id || null;
  if (!channel || String(guildId) !== ctx.guildId) {
    const error = new Error('Channel is not in the paired Discord server; Muse access is locked to that server.');
    error.status = 403;
    throw error;
  }
}

module.exports = { assertGuildLock, assertChannelInGuild };
