'use strict';

const { PermissionFlagsBits, ChannelType } = require('discord.js');

/**
 * Shared, policy-enforcing Discord operations used by every Aster interface.
 * Every write resolves its target again and re-checks allowlists and the
 * bot's effective Discord permissions immediately before mutation.
 */
function createDiscordService({ client, config } = {}) {
  if (!client || !config) throw new TypeError('client and config are required.');

  async function allowedChannel(channelId) {
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    const channel = await client.channels.fetch(String(channelId || ''));
    if (!channel || !channel.guildId || !config.allowedGuildIds.includes(channel.guildId)) {
      throw new Error('This channel is not in an allowlisted server.');
    }
    return channel;
  }

  async function getChannelInfo({ channelId }) {
    const channel = await allowedChannel(channelId);
    const permissions = channel.permissionsFor?.(client.user);
    if (!permissions?.has(PermissionFlagsBits.ViewChannel)) throw new Error('Aster cannot view this channel.');
    return {
      id: channel.id, guildId: channel.guildId, name: channel.name || null,
      type: channel.type, parentId: channel.parentId || null,
      topic: typeof channel.topic === 'string' ? channel.topic.slice(0, 1024) : null,
      nsfw: Boolean(channel.nsfw), slowmodeSeconds: Number(channel.rateLimitPerUser || 0)
    };
  }

  async function previewChannelPermission({ channelId, action, guildId = null }) {
    const channel = await allowedChannel(channelId);
    if (guildId && String(channel.guildId) !== String(guildId)) throw new Error('Channel does not belong to the requested server.');
    const required = {
      view: PermissionFlagsBits.ViewChannel,
      send: channel.isThread?.() ? PermissionFlagsBits.SendMessagesInThreads : PermissionFlagsBits.SendMessages,
      react: PermissionFlagsBits.AddReactions,
      manageMessages: PermissionFlagsBits.ManageMessages,
      createThreads: PermissionFlagsBits.CreatePublicThreads,
      manageChannels: PermissionFlagsBits.ManageChannels
    }[action];
    if (!required) throw new Error('Unknown channel action for permission preview.');
    const permissions = channel.permissionsFor?.(client.user);
    return { channelId: channel.id, action, permission: String(required), allowed: Boolean(permissions?.has(required)), checkedAt: new Date().toISOString(), note: 'Preview only; permissions are checked again immediately before any action.' };
  }

  async function previewAction({ type, input = {} }) {
    const data = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
    const channel = await allowedChannel(data.channelId);
    const permissions = channel.permissionsFor?.(client.user);
    const checks = [];
    const check = (name, allowed, detail) => checks.push({ name, allowed: Boolean(allowed), detail });
    check('View Channel', permissions?.has(PermissionFlagsBits.ViewChannel), 'Aster must be able to view the destination channel.');
    let target = null;
    if (['reply_to_message', 'edit_own_message', 'delete_own_message', 'add_reaction'].includes(type)) {
      if (!channel.messages) throw new Error('This channel does not support message lookup.');
      try { target = await channel.messages.fetch(String(data.messageId || '')); }
      catch { check('Target message exists', false, 'The selected message could not be fetched from this channel.'); }
      if (target) {
        check('Target message exists', true, 'The message was fetched from the selected allowlisted channel.');
        if (type === 'reply_to_message') check('Reply target', true, 'The reply target is available.');
        if (type === 'edit_own_message' || type === 'delete_own_message') {
          check('Aster authored target', target.author?.id === client.user.id, 'Aster may only edit or delete its own messages.');
        }
      }
    }
    if (type === 'send_message' || type === 'reply_to_message') {
      const permission = channel.isThread?.() ? PermissionFlagsBits.SendMessagesInThreads : PermissionFlagsBits.SendMessages;
      check('Send permission', Boolean(channel.isSendable?.() && permissions?.has(permission)), 'Current effective send permission and channel sendability.');
    } else if (type === 'add_reaction') {
      check('Add Reactions', permissions?.has(PermissionFlagsBits.AddReactions), 'Current effective Add Reactions permission.');
    } else if (type === 'create_thread') {
      check('Thread parent type', channel.type !== ChannelType.GuildForum && channel.type !== ChannelType.GuildMedia && !channel.isThread?.(), 'A regular text or announcement channel is required.');
      check('Create Public Threads', permissions?.has(PermissionFlagsBits.CreatePublicThreads), 'Current effective Create Public Threads permission.');
      check('Send Messages in Threads', permissions?.has(PermissionFlagsBits.SendMessagesInThreads), 'Current effective Send Messages in Threads permission.');
    } else if (type === 'create_forum_post') {
      check('Forum channel', channel.type === ChannelType.GuildForum, 'A Forum channel is required.');
      check('Send Messages', permissions?.has(PermissionFlagsBits.SendMessages), 'Current effective Send Messages permission.');
    } else if (type !== 'edit_own_message' && type !== 'delete_own_message') {
      if (!['send_message','reply_to_message','add_reaction','create_thread','create_forum_post'].includes(type)) throw new Error('Unsupported action type for live preview.');
    }
    return {
      type, channelId: channel.id, guildId: channel.guildId, channelName: channel.name || null,
      messageId: target?.id || null, targetAuthorId: target?.author?.id || null,
      checks, canProceed: checks.every(item => item.allowed), checkedAt: new Date().toISOString(),
      note: 'Read-only snapshot. Discord state can change; the normal action path rechecks permissions and ownership before execution.'
    };
  }

  async function previewRoleHierarchy({ guildId, roleId }) {
    const id = String(guildId || ''), targetId = String(roleId || '');
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    if (!config.allowedGuildIds.includes(id)) throw new Error('This server is not allowlisted.');
    if (!/^\d{17,20}$/.test(targetId)) throw new Error('A valid Discord role ID is required.');
    const guild = await client.guilds.fetch(id);
    const role = await guild.roles.fetch(targetId);
    if (!role) throw new Error('Role not found.');
    const member = await guild.members.fetch(client.user.id);
    const canManagePermission = Boolean(member.permissions?.has(PermissionFlagsBits.ManageRoles));
    const above = Boolean(member.roles?.highest && member.roles.highest.position > role.position);
    const manageable = role.id !== guild.id && !role.managed && canManagePermission && above;
    return { guildId: id, roleId: role.id, roleName: role.name, botHighestRole: member.roles?.highest?.name || null, canManage: manageable, reasons: [role.id === guild.id ? 'The @everyone role cannot be managed.' : null, role.managed ? 'Discord-managed roles cannot be managed.' : null, !canManagePermission ? 'Aster lacks Manage Roles permission.' : null, !above ? 'The target role is not below Aster’s highest role.' : null].filter(Boolean) };
  }

  async function sendMessage({ channelId, content, payload, replyToMessageId = null }) {
    const channel = await allowedChannel(channelId);
    const permission = channel.isThread?.()
      ? PermissionFlagsBits.SendMessagesInThreads
      : PermissionFlagsBits.SendMessages;
    if (!channel.isSendable?.() || !channel.permissionsFor(client.user)?.has(permission)) {
      throw new Error('Aster cannot send messages in this channel or thread.');
    }
    const safeMentions = replyToMessageId ? { parse: [], repliedUser: false } : { parse: [] };
    const messagePayload = payload && typeof payload === 'object'
      ? { ...payload, allowedMentions: safeMentions }
      : { content: String(content || ''), allowedMentions: safeMentions };
    if (replyToMessageId) {
      if (!channel.messages) throw new Error('This channel does not support message replies.');
      const target = await channel.messages.fetch(String(replyToMessageId));
      return channel.send({ ...messagePayload, reply: { messageReference: target.id } });
    }
    return channel.send(messagePayload);
  }

  async function addReaction({ channelId, messageId, emoji }) {
    const channel = await allowedChannel(channelId);
    if (!channel.messages || !channel.permissionsFor(client.user)?.has(PermissionFlagsBits.AddReactions)) {
      throw new Error('Aster needs Add Reactions permission in this channel.');
    }
    const target = await channel.messages.fetch(String(messageId || ''));
    await target.react(String(emoji || ''));
    return { messageId: target.id, emoji: String(emoji || '') };
  }

  async function deleteOwnMessage({ channelId, messageId }) {
    const channel = await allowedChannel(channelId);
    if (!channel.messages) throw new Error('This channel does not support message deletion.');
    const target = await channel.messages.fetch(String(messageId || ''));
    if (target.author?.id !== client.user.id) throw new Error('Aster can only delete messages it authored.');
    await target.delete();
    return { messageId: target.id };
  }

  async function editOwnMessage({ channelId, messageId, content }) {
    const channel = await allowedChannel(channelId);
    if (!channel.messages) throw new Error('This channel does not support message editing.');
    const target = await channel.messages.fetch(String(messageId || ''));
    if (target.author?.id !== client.user.id) throw new Error('Aster can only edit messages it authored.');
    const text = String(content || '').trim();
    if (!text || text.length > 2000) throw new Error('Edited message must contain 1–2,000 characters.');
    await target.edit({ content: text, allowedMentions: { parse: [] } });
    return { messageId: target.id };
  }

  async function createThread({ channelId, name, content }) {
    const channel = await allowedChannel(channelId);
    if (channel.type === ChannelType.GuildForum || channel.type === ChannelType.GuildMedia || channel.isThread?.()) {
      throw new Error('Choose a regular text or announcement channel as the thread parent.');
    }
    const permissions = channel.permissionsFor(client.user);
    if (!permissions?.has(PermissionFlagsBits.CreatePublicThreads) || !permissions?.has(PermissionFlagsBits.SendMessagesInThreads)) {
      throw new Error('Aster needs Create Public Threads and Send Messages in Threads permissions.');
    }
    const title = String(name || '').trim(), text = String(content || '').trim();
    if (!title || title.length > 100 || !text || text.length > 2000) throw new Error('Thread title must be 1–100 characters and starter content 1–2,000 characters.');
    const thread = await channel.threads.create({
      name: title,
      message: { content: text, allowedMentions: { parse: [] } },
      autoArchiveDuration: 1440,
      reason: 'Approved Aster API/MCP action'
    });
    return { threadId: thread.id, name: thread.name };
  }

  async function executeStructuralAction(input = {}) {
    const operation = String(input.operation || '');
    const guildId = String(input.guildId || '');
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    if (!config.allowedGuildIds.includes(guildId)) throw new Error('This server is not allowlisted.');
    const guild = await client.guilds.fetch(guildId);
    const actor = await guild.members.fetch(client.user.id);
    const requirePermission = (permission, label) => {
      if (!actor.permissions.has(permission)) throw new Error('Aster needs ' + label + ' permission.');
    };
    const requireSnowflake = (value, label) => {
      const id = String(value || '');
      if (!/^\\d{17,20}$/.test(id)) throw new Error(label + ' must be a valid Discord ID.');
      return id;
    };
    const permissionMap = PermissionFlagsBits;
    const parsePermissions = value => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Permissions must be an object of permission-name booleans.');
      const result = {};
      for (const [name, enabled] of Object.entries(value)) {
        if (!Object.hasOwn(permissionMap, name) || typeof enabled !== 'boolean') throw new Error('Unknown permission name or invalid permission value: ' + name);
        result[name] = enabled;
      }
      if (!Object.keys(result).length) throw new Error('At least one permission must be specified.');
      return result;
    };

    if (operation === 'create_channel') {
      requirePermission(PermissionFlagsBits.ManageChannels, 'Manage Channels');
      const name = String(input.name || '').trim();
      if (!name || name.length > 100) throw new Error('Channel name must contain 1–100 characters.');
      const types = { text: ChannelType.GuildText, announcement: ChannelType.GuildAnnouncement, voice: ChannelType.GuildVoice, category: ChannelType.GuildCategory, forum: ChannelType.GuildForum };
      const type = types[String(input.channelType || 'text')];
      if (type === undefined) throw new Error('Unsupported channel type.');
      let parent = null;
      if (input.parentId) {
        parent = await guild.channels.fetch(requireSnowflake(input.parentId, 'parentId'));
        if (!parent || parent.type !== ChannelType.GuildCategory) throw new Error('parentId must identify a category in this server.');
      }
      const channel = await guild.channels.create({
        name, type, parent: parent?.id || undefined,
        topic: input.topic ? String(input.topic).slice(0, 1024) : undefined,
        reason: 'Owner-approved Aster structural action'
      });
      return { operation, guildId, channelId: channel.id, name: channel.name };
    }
    if (operation === 'delete_channel') {
      requirePermission(PermissionFlagsBits.ManageChannels, 'Manage Channels');
      const channelId = requireSnowflake(input.channelId, 'channelId');
      const channel = await guild.channels.fetch(channelId);
      if (!channel || channel.guildId !== guildId) throw new Error('Channel is not in the selected server.');
      await channel.delete('Owner-approved Aster structural action');
      return { operation, guildId, channelId, deleted: true };
    }
    if (operation === 'create_role') {
      requirePermission(PermissionFlagsBits.ManageRoles, 'Manage Roles');
      const name = String(input.name || '').trim();
      if (!name || name.length > 100) throw new Error('Role name must contain 1–100 characters.');
      const role = await guild.roles.create({
        name,
        permissions: input.permissions ? Object.entries(parsePermissions(input.permissions)).filter(([, enabled]) => enabled).map(([name]) => permissionMap[name]) : [],
        color: Number.isInteger(input.colour) ? input.colour : undefined,
        hoist: Boolean(input.hoist), mentionable: Boolean(input.mentionable),
        reason: 'Owner-approved Aster structural action'
      });
      return { operation, guildId, roleId: role.id, name: role.name };
    }
    if (operation === 'delete_role' || operation === 'edit_role') {
      requirePermission(PermissionFlagsBits.ManageRoles, 'Manage Roles');
      const roleId = requireSnowflake(input.roleId, 'roleId');
      const role = await guild.roles.fetch(roleId);
      if (!role || role.id === guild.id || role.managed) throw new Error('This role cannot be managed by Aster.');
      if (!actor.roles.highest || actor.roles.highest.position <= role.position) throw new Error('Target role must be below Aster’s highest role.');
      if (operation === 'delete_role') {
        await role.delete('Owner-approved Aster structural action');
        return { operation, guildId, roleId, deleted: true };
      }
      const patch = {};
      if (input.name !== undefined) {
        const name = String(input.name).trim();
        if (!name || name.length > 100) throw new Error('Role name must contain 1–100 characters.');
        patch.name = name;
      }
      if (input.permissions !== undefined) patch.permissions = Object.entries(parsePermissions(input.permissions)).filter(([, enabled]) => enabled).map(([name]) => permissionMap[name]);
      if (input.colour !== undefined) {
        if (!Number.isInteger(input.colour) || input.colour < 0 || input.colour > 0xFFFFFF) throw new Error('Role colour must be a valid RGB integer.');
        patch.color = input.colour;
      }
      if (input.hoist !== undefined) patch.hoist = Boolean(input.hoist);
      if (input.mentionable !== undefined) patch.mentionable = Boolean(input.mentionable);
      if (!Object.keys(patch).length) throw new Error('No role changes were supplied.');
      await role.edit(patch, 'Owner-approved Aster structural action');
      return { operation, guildId, roleId, updated: Object.keys(patch) };
    }
    if (operation === 'set_channel_permission') {
      requirePermission(PermissionFlagsBits.ManageRoles, 'Manage Roles');
      const channelId = requireSnowflake(input.channelId, 'channelId');
      const targetId = requireSnowflake(input.targetId, 'targetId');
      const channel = await guild.channels.fetch(channelId);
      if (!channel || channel.guildId !== guildId || !channel.permissionOverwrites) throw new Error('Channel is not in the selected server or does not support permission overwrites.');
      const target = input.targetType === 'role' ? await guild.roles.fetch(targetId) : input.targetType === 'member' ? await guild.members.fetch(targetId) : null;
      if (!target) throw new Error('targetType must be role or member and the target must exist in this server.');
      const permissions = parsePermissions(input.permissions);
      await channel.permissionOverwrites.edit(target, permissions, { reason: 'Owner-approved Aster permission change' });
      return { operation, guildId, channelId, targetId, updatedPermissions: Object.keys(permissions) };
    }
    if (operation === 'edit_server') {
      requirePermission(PermissionFlagsBits.ManageGuild, 'Manage Server');
      const patch = {};
      if (input.name !== undefined) {
        const name = String(input.name).trim();
        if (!name || name.length > 100) throw new Error('Server name must contain 1–100 characters.');
        patch.name = name;
      }
      if (input.description !== undefined) patch.description = String(input.description).slice(0, 120);
      if (!Object.keys(patch).length) throw new Error('No server changes were supplied.');
      await guild.edit(patch, 'Owner-approved Aster server settings change');
      return { operation, guildId, updated: Object.keys(patch) };
    }
    throw new Error('Unsupported structural operation. Discord bots cannot create or delete servers; a human must create a server and install Aster.');
  }

  async function timeoutMember({ guildId, memberId, durationSeconds, reason = 'Aster moderation action' }) {
    const id = String(guildId || ''), targetId = String(memberId || ''), duration = Number(durationSeconds);
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    if (!config.allowedGuildIds.includes(id)) throw new Error('This server is not allowlisted.');
    if (!/^\\d{17,20}$/.test(targetId)) throw new Error('A valid Discord member ID is required.');
    if (!Number.isInteger(duration) || duration < 1 || duration > 300) throw new Error('Independent timeouts are limited to 300 seconds. Longer timeouts require owner approval.');
    const guild = await client.guilds.fetch(id);
    const [actor, member] = await Promise.all([guild.members.fetch(client.user.id), guild.members.fetch(targetId)]);
    if (!actor.permissions.has(PermissionFlagsBits.ModerateMembers)) throw new Error('Aster needs Moderate Members permission.');
    if (!member.moderatable) throw new Error('Discord role hierarchy or member status prevents Aster from timing out this user.');
    await member.timeout(duration * 1000, String(reason || 'Aster moderation action').slice(0, 500));
    return { guildId: id, memberId: targetId, durationSeconds: duration, timeoutUntil: member.communicationDisabledUntil?.toISOString?.() || null };
  }

  async function banMember({ guildId, memberId, reason = 'Aster moderation action', deleteMessageSeconds = 0 }) {
    const id = String(guildId || ''), targetId = String(memberId || '');
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    if (!config.allowedGuildIds.includes(id)) throw new Error('This server is not allowlisted.');
    if (!/^\\d{17,20}$/.test(targetId)) throw new Error('A valid Discord member ID is required.');
    const guild = await client.guilds.fetch(id);
    const actor = await guild.members.fetch(client.user.id);
    if (!actor.permissions.has(PermissionFlagsBits.BanMembers)) throw new Error('Aster needs Ban Members permission.');
    const member = await guild.members.fetch(targetId).catch(() => null);
    if (member && !member.bannable) throw new Error('Discord role hierarchy or member status prevents Aster from banning this user.');
    const seconds = Number(deleteMessageSeconds);
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > 604800) throw new Error('deleteMessageSeconds must be between 0 and 604800.');
    await guild.members.ban(targetId, { reason: String(reason || 'Aster moderation action').slice(0, 500), deleteMessageSeconds: seconds });
    return { guildId: id, memberId: targetId, banned: true };
  }

  async function createForumPost({ channelId, name, content }) {
    const channel = await allowedChannel(channelId);
    if (channel.type !== ChannelType.GuildForum) throw new Error('Choose a Forum channel.');
    const permissions = channel.permissionsFor(client.user);
    if (!permissions?.has(PermissionFlagsBits.SendMessages)) throw new Error('Aster needs Send Messages permission in this Forum.');
    const title = String(name || '').trim(), text = String(content || '').trim();
    if (!title || title.length > 100 || !text || text.length > 2000) throw new Error('Forum title must be 1–100 characters and starter content 1–2,000 characters.');
    const thread = await channel.threads.create({
      name: title,
      message: { content: text, allowedMentions: { parse: [] } },
      autoArchiveDuration: 1440,
      reason: 'Approved Aster API/MCP action'
    });
    return { threadId: thread.id, name: thread.name };
  }

  return Object.freeze({
    allowedChannel, getChannelInfo, previewChannelPermission, previewAction, previewRoleHierarchy, sendMessage, addReaction, editOwnMessage, deleteOwnMessage,
    createThread, createForumPost, executeStructuralAction, timeoutMember, banMember
  });
}

module.exports = { createDiscordService };
