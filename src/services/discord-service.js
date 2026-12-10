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
    allowedChannel, getChannelInfo, previewChannelPermission, previewRoleHierarchy, sendMessage, addReaction, editOwnMessage, deleteOwnMessage,
    createThread, createForumPost
  });
}

module.exports = { createDiscordService };
