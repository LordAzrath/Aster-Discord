'use strict';

// Feature-based Discord permission presets and invite generation
// (fix-list item 7). Aster never needs Administrator: each preset grants
// only what its features use, and presets compose. Permission bit values are
// Discord's documented flags; they are duplicated here (rather than imported
// from discord.js) so docs/scripts/tests can use them without a client.
const PERMISSION_BITS = Object.freeze({
  CreateInstantInvite: 1n << 0n,
  KickMembers: 1n << 1n,
  BanMembers: 1n << 2n,
  Administrator: 1n << 3n,
  ManageChannels: 1n << 4n,
  ManageGuild: 1n << 5n,
  AddReactions: 1n << 6n,
  ViewAuditLog: 1n << 7n,
  ViewChannel: 1n << 10n,
  SendMessages: 1n << 11n,
  ManageMessages: 1n << 13n,
  EmbedLinks: 1n << 14n,
  AttachFiles: 1n << 15n,
  ReadMessageHistory: 1n << 16n,
  Connect: 1n << 20n,
  MuteMembers: 1n << 22n,
  DeafenMembers: 1n << 23n,
  MoveMembers: 1n << 24n,
  ChangeNickname: 1n << 26n,
  ManageNicknames: 1n << 27n,
  ManageRoles: 1n << 28n,
  ManageWebhooks: 1n << 29n,
  ManageGuildExpressions: 1n << 30n,
  UseApplicationCommands: 1n << 31n,
  ManageEvents: 1n << 33n,
  ManageThreads: 1n << 34n,
  CreatePublicThreads: 1n << 35n,
  SendMessagesInThreads: 1n << 38n,
  ModerateMembers: 1n << 40n,
  SendPolls: 1n << 49n,
  PinMessages: 1n << 51n
});

const PRESETS = Object.freeze({
  // Chat, archiving/Historian reads, reactions, threads, embeds, files.
  core: Object.freeze({
    description: 'Conversation, message archiving/Historian, reactions, threads and forum posts.',
    permissions: Object.freeze(['ViewChannel', 'SendMessages', 'SendMessagesInThreads', 'CreatePublicThreads', 'EmbedLinks', 'AttachFiles', 'ReadMessageHistory', 'AddReactions', 'UseApplicationCommands', 'SendPolls'])
  }),
  // Timeout/kick/ban/purge/nickname/voice moderation. Still hierarchy-bound.
  moderation: Object.freeze({
    description: 'Owner-authorised moderation: timeout, kick, ban, purge, nicknames, voice mute/deafen/move/disconnect.',
    permissions: Object.freeze(['ModerateMembers', 'KickMembers', 'BanMembers', 'ManageMessages', 'ManageNicknames', 'MuteMembers', 'DeafenMembers', 'MoveMembers', 'Connect', 'ViewAuditLog'])
  }),
  // Channel/role/server structure edits.
  structure: Object.freeze({
    description: 'Owner-authorised server structure: channels, roles, permission overwrites, server settings, threads, expressions.',
    permissions: Object.freeze(['ManageChannels', 'ManageRoles', 'ManageGuild', 'ManageThreads', 'ManageGuildExpressions', 'PinMessages'])
  }),
  // Read-only metadata surfaces (invites/webhooks listing).
  insights: Object.freeze({
    description: 'Read-only invite and webhook metadata listing. Webhook tokens are never returned.',
    permissions: Object.freeze(['ManageGuild', 'ManageWebhooks'])
  })
});

function presetPermissions(names = ['core']) {
  const list = Array.isArray(names) ? names : [names];
  const permissions = new Set();
  for (const name of list) {
    const preset = PRESETS[String(name)];
    if (!preset) throw new Error('Unknown Discord permission preset: ' + name + '. Known presets: ' + Object.keys(PRESETS).join(', ') + '.');
    for (const permission of preset.permissions) permissions.add(permission);
  }
  return [...permissions];
}

function permissionBitfield(names = ['core']) {
  let bits = 0n;
  for (const permission of presetPermissions(names)) bits |= PERMISSION_BITS[permission];
  return bits;
}

function buildInviteUrl({ applicationId, presets = ['core'], guildId = null } = {}) {
  const id = String(applicationId || '');
  if (!/^\d{17,20}$/.test(id)) throw new Error('A valid Discord application ID is required to build an invite URL.');
  const params = new URLSearchParams({
    client_id: id,
    scope: 'bot applications.commands',
    permissions: permissionBitfield(presets).toString()
  });
  if (guildId !== null && guildId !== undefined && guildId !== '') {
    if (!/^\d{17,20}$/.test(String(guildId))) throw new Error('guildId must be a valid Discord ID.');
    params.set('guild_id', String(guildId));
    params.set('disable_guild_select', 'true');
  }
  return 'https://discord.com/oauth2/authorize?' + params.toString();
}

// Guilds where Aster's own role grants Administrator. Accepts discord.js
// guild objects (members.me.permissions) and plain test doubles.
function administratorGuilds(client) {
  const guilds = client?.guilds?.cache ? [...client.guilds.cache.values()] : [];
  const flagged = [];
  for (const guild of guilds) {
    const permissions = guild?.members?.me?.permissions;
    let has = false;
    try {
      if (permissions && typeof permissions.has === 'function') has = permissions.has('Administrator') || permissions.has(PERMISSION_BITS.Administrator);
      else if (permissions && permissions.bitfield !== undefined) has = (BigInt(permissions.bitfield) & PERMISSION_BITS.Administrator) !== 0n;
    } catch { has = false; }
    if (has) flagged.push({ guildId: String(guild.id), guildName: String(guild.name || guild.id) });
  }
  return flagged;
}

module.exports = { PERMISSION_BITS, PRESETS, presetPermissions, permissionBitfield, buildInviteUrl, administratorGuilds };
