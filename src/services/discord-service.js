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
    createThread, createForumPost, timeoutMember, banMember
  });
}

module.exports = { createDiscordService };
