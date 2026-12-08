'use strict';

const { PermissionFlagsBits } = require('discord.js');

/**
 * Shared, policy-enforcing Discord operations used by the dashboard and
 * terminal. Every write resolves the channel again and re-checks allowlists
 * and effective bot permissions immediately before calling Discord.
 */
function createDiscordService({ client, config } = {}) {
  if (!client || !config) throw new TypeError('client and config are required.');

  async function allowedChannel(channelId) {
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    const channel = await client.channels.fetch(String(channelId || ''));
    if (!channel || !channel.guildId || !config.allowedGuildIds.includes(channel.guildId)) {
      throw new Error('This channel is not in an allowlisted server.');
    }
    if (!channel.isTextBased?.()) throw new Error('This channel does not support text messages.');
    return channel;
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

  return Object.freeze({ allowedChannel, sendMessage, addReaction, editOwnMessage, deleteOwnMessage });
}

module.exports = { createDiscordService };
