'use strict';

const { PermissionFlagsBits, ChannelType } = require('discord.js');

/**
 * Shared, policy-enforcing Discord operations used by every Aster interface.
 * Every write resolves its target again and re-checks joined-server and the
 * bot's effective Discord permissions immediately before mutation.
 */
function createDiscordService({ client, config } = {}) {
  if (!client || !config) throw new TypeError('client and config are required.');

  async function joinedGuild(guildId) {
    const id = String(guildId || '');
    if (!/^\d{17,20}$/.test(id)) throw new Error('A valid Discord server ID is required.');
    if (client.guilds.cache && !client.guilds.cache.has(id)) { const error = new Error('Aster has not joined this server.'); error.status = 404; throw error; }
    return client.guilds.fetch(id);
  }

  async function allowedChannel(channelId) {
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    const channel = await client.channels.fetch(String(channelId || ''));
    if (!channel || !channel.guildId) {
      throw new Error('This channel is not in a server Aster has joined.');
    }
    await joinedGuild(channel.guildId);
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
        check('Target message exists', true, 'The message was fetched from the selected joined channel.');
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
    if (!/^\d{17,20}$/.test(targetId)) throw new Error('A valid Discord role ID is required.');
    const guild = await joinedGuild(id);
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

  async function sendAttachment({ channelId, name, content, description = null }) {
    const channel = await allowedChannel(channelId);
    const permission = channel.isThread?.()
      ? PermissionFlagsBits.SendMessagesInThreads
      : PermissionFlagsBits.SendMessages;
    const permissions = channel.permissionsFor(client.user);
    if (!channel.isSendable?.() || !permissions?.has(permission) || !permissions?.has(PermissionFlagsBits.AttachFiles)) {
      throw new Error('Aster needs Send Messages and Attach Files permission in this channel or thread.');
    }
    const filename = String(name || '').trim();
    if (!filename || filename.length > 120 || /[\\/\\\\]/.test(filename) || filename === '.' || filename === '..') {
      throw new Error('Attachment name must be a simple file name.');
    }
    const bytes = Buffer.from(String(content ?? ''), 'utf8');
    if (!bytes.length || bytes.length > 8 * 1024 * 1024) throw new Error('Attachment must contain 1 byte to 8 MiB.');
    const message = await channel.send({
      files: [{ attachment: bytes, name: filename, description: description ? String(description).slice(0, 1024) : undefined }],
      allowedMentions: { parse: [] }
    });
    return { id: message.id, url: message.url || null, channelId: channel.id, createdAt: message.createdAt?.toISOString?.() || new Date().toISOString(), attachmentCount: message.attachments?.size || 1 };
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
    const guild = await joinedGuild(guildId);
    const actor = await guild.members.fetch(client.user.id);
    const requirePermission = (permission, label) => {
      if (!actor.permissions.has(permission)) throw new Error('Aster needs ' + label + ' permission.');
    };
    const requireSnowflake = (value, label) => {
      const id = String(value || '');
      if (!/^\d{17,20}$/.test(id)) throw new Error(label + ' must be a valid Discord ID.');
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
    if (operation === 'edit_channel') {
      requirePermission(PermissionFlagsBits.ManageChannels, 'Manage Channels');
      const channelId = requireSnowflake(input.channelId, 'channelId');
      const channel = await guild.channels.fetch(channelId);
      if (!channel || channel.guildId !== guildId) throw new Error('Channel is not in the selected server.');
      const patch = {};
      if (input.name !== undefined) {
        const name = String(input.name).trim();
        if (!name || name.length > 100) throw new Error('Channel name must contain 1–100 characters.');
        patch.name = name;
      }
      if (input.topic !== undefined) patch.topic = String(input.topic).slice(0, 1024);
      if (input.nsfw !== undefined) patch.nsfw = Boolean(input.nsfw);
      if (input.slowmodeSeconds !== undefined) {
        const seconds = Number(input.slowmodeSeconds);
        if (!Number.isInteger(seconds) || seconds < 0 || seconds > 21600) throw new Error('Channel slowmode must be between 0 and 21,600 seconds.');
        patch.rateLimitPerUser = seconds;
      }
      if (input.parentId !== undefined) {
        const parent = await guild.channels.fetch(requireSnowflake(input.parentId, 'parentId'));
        if (!parent || parent.type !== ChannelType.GuildCategory) throw new Error('parentId must identify a category in this server.');
        patch.parent = parent.id;
      }
      if (input.position !== undefined && (!Number.isInteger(input.position) || input.position < 0 || input.position > 1000)) throw new Error('Channel position must be an integer from 0 to 1,000.');
      if (!Object.keys(patch).length && input.position === undefined) throw new Error('No channel changes were supplied.');
      const updated = Object.keys(patch);
      if (updated.length) await channel.edit(patch, 'Owner-approved Aster channel edit');
      if (input.position !== undefined) {
        await channel.setPosition(input.position, { reason: 'Owner-approved Aster channel ordering' });
        updated.push('position');
      }
      return { operation, guildId, channelId, updated };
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
      if (input.position !== undefined) {
        if (!Number.isInteger(input.position) || input.position < 0 || input.position > 1000) throw new Error('Role position must be an integer from 0 to 1,000.');
        if (input.position >= actor.roles.highest.position) throw new Error('Aster cannot move a role to or above its highest role.');
      }
      if (!Object.keys(patch).length && input.position === undefined) throw new Error('No role changes were supplied.');
      const updated = Object.keys(patch);
      if (updated.length) await role.edit(patch, 'Owner-approved Aster structural action');
      if (input.position !== undefined) {
        await role.setPosition(input.position, { reason: 'Owner-approved Aster role ordering' });
        updated.push('position');
      }
      return { operation, guildId, roleId, updated };
    }
    if (operation === 'delete_channel_permission') {
      requirePermission(PermissionFlagsBits.ManageRoles, 'Manage Roles');
      const channelId = requireSnowflake(input.channelId, 'channelId');
      const targetId = requireSnowflake(input.targetId, 'targetId');
      const channel = await guild.channels.fetch(channelId);
      if (!channel || channel.guildId !== guildId || !channel.permissionOverwrites) throw new Error('Channel is not in the selected server or does not support permission overwrites.');
      const target = input.targetType === 'role' ? await guild.roles.fetch(targetId) : input.targetType === 'member' ? await guild.members.fetch(targetId) : null;
      if (!target) throw new Error('targetType must be role or member and the target must exist in this server.');
      await channel.permissionOverwrites.delete(target, 'Owner-approved Aster permission overwrite removal');
      return { operation, guildId, channelId, targetId, deleted: true };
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
      await channel.permissionOverwrites.edit(target, permissions, 'Owner-approved Aster permission change');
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
      if (input.verificationLevel !== undefined) {
        if (!Number.isInteger(input.verificationLevel) || input.verificationLevel < 0 || input.verificationLevel > 4) throw new Error('verificationLevel must be between 0 and 4.');
        patch.verificationLevel = input.verificationLevel;
      }
      if (input.defaultMessageNotifications !== undefined) {
        if (![0, 1].includes(input.defaultMessageNotifications)) throw new Error('defaultMessageNotifications must be 0 or 1.');
        patch.defaultMessageNotifications = input.defaultMessageNotifications;
      }
      if (input.explicitContentFilter !== undefined) {
        if (![0, 1, 2].includes(input.explicitContentFilter)) throw new Error('explicitContentFilter must be 0, 1 or 2.');
        patch.explicitContentFilter = input.explicitContentFilter;
      }
      if (input.afkTimeout !== undefined) {
        if (![60, 300, 900, 1800, 3600].includes(input.afkTimeout)) throw new Error('afkTimeout must be one of Discord’s supported values.');
        patch.afkTimeout = input.afkTimeout;
      }
      const guildChannelFields = { afkChannelId: 'afkChannel', systemChannelId: 'systemChannel', rulesChannelId: 'rulesChannel', publicUpdatesChannelId: 'publicUpdatesChannel' };
      for (const [inputKey, outputKey] of Object.entries(guildChannelFields)) {
        if (input[inputKey] === undefined) continue;
        if (input[inputKey] === null) { patch[outputKey] = null; continue; }
        const channelId = requireSnowflake(input[inputKey], inputKey);
        const channel = await guild.channels.fetch(channelId);
        if (!channel || channel.guildId !== guildId) throw new Error(inputKey + ' must identify a channel in this server.');
        if (inputKey === 'afkChannelId' && !channel.isVoiceBased()) throw new Error('afkChannelId must identify a voice channel.');
        patch[outputKey] = channel.id;
      }
      if (!Object.keys(patch).length) throw new Error('No server changes were supplied.');
      await guild.edit(patch, 'Owner-approved Aster server settings change');
      return { operation, guildId, updated: Object.keys(patch) };
    }
    throw new Error('Unsupported structural operation. Discord bots cannot create or delete servers; a human must create a server and install Aster.');
  }

  async function kickMember({ guildId, memberId, reason = 'Owner-approved Aster moderation action' }) {
    const id = String(guildId || ''), targetId = String(memberId || '');
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    if (!/^\d{17,20}$/.test(targetId)) throw new Error('A valid Discord member ID is required.');
    const guild = await joinedGuild(id);
    const [actor, member] = await Promise.all([guild.members.fetch(client.user.id), guild.members.fetch(targetId)]);
    if (!actor.permissions.has(PermissionFlagsBits.KickMembers)) throw new Error('Aster needs Kick Members permission.');
    if (!member.kickable) throw new Error('Discord role hierarchy or member status prevents Aster from kicking this user.');
    await member.kick(String(reason || 'Aster moderation action').slice(0, 500));
    return { guildId: id, memberId: targetId, kicked: true };
  }

  async function unbanMember({ guildId, userId, reason = 'Owner-approved Aster moderation action' }) {
    const id = String(guildId || ''), targetId = String(userId || '');
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    if (!/^\d{17,20}$/.test(targetId)) throw new Error('A valid Discord user ID is required.');
    const guild = await joinedGuild(id);
    const actor = await guild.members.fetch(client.user.id);
    if (!actor.permissions.has(PermissionFlagsBits.BanMembers)) throw new Error('Aster needs Ban Members permission.');
    await guild.bans.remove(targetId, String(reason || 'Aster moderation action').slice(0, 500));
    return { guildId: id, userId: targetId, unbanned: true };
  }

  async function clearMemberTimeout({ guildId, memberId, reason = 'Owner-approved Aster moderation action' }) {
    const id = String(guildId || ''), targetId = String(memberId || '');
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    if (!/^\d{17,20}$/.test(targetId)) throw new Error('A valid Discord member ID is required.');
    const guild = await joinedGuild(id);
    const [actor, member] = await Promise.all([guild.members.fetch(client.user.id), guild.members.fetch(targetId)]);
    if (!actor.permissions.has(PermissionFlagsBits.ModerateMembers)) throw new Error('Aster needs Moderate Members permission.');
    if (!member.moderatable) throw new Error('Discord role hierarchy or member status prevents Aster from changing this timeout.');
    await member.timeout(null, String(reason || 'Aster moderation action').slice(0, 500));
    return { guildId: id, memberId: targetId, timeoutCleared: true };
  }

  async function purgeMessages({ guildId, channelId, messageIds, reason = 'Owner-approved Aster message purge' }) {
    const id = String(guildId || ''), targetChannelId = String(channelId || '');
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    if (!/^\d{17,20}$/.test(targetChannelId) || !Array.isArray(messageIds) || messageIds.length < 1 || messageIds.length > 100 || messageIds.some(value => !/^\d{17,20}$/.test(String(value)))) throw new Error('Purge requires 1–100 exact Discord message IDs.');
    if (new Set(messageIds).size !== messageIds.length) throw new Error('Purge message IDs must be unique.');
    const guild = await joinedGuild(id);
    const actor = await guild.members.fetch(client.user.id);
    if (!actor.permissions.has(PermissionFlagsBits.ManageMessages)) throw new Error('Aster needs Manage Messages permission.');
    const channel = await guild.channels.fetch(targetChannelId);
    if (!channel || channel.guildId !== id || typeof channel.bulkDelete !== 'function') throw new Error('The target must be a message channel in the selected server.');
    const deleted = await channel.bulkDelete(messageIds, true);
    return { guildId: id, channelId: targetChannelId, requested: messageIds.length, deleted: deleted.size, skipped: messageIds.length - deleted.size, reason: String(reason || '').slice(0, 500) };
  }

  async function setMemberNickname({ guildId, memberId, nickname = null, reason = 'Owner-approved Aster nickname change' }) {
    const id = String(guildId || ''), targetId = String(memberId || '');
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    if (!/^\d{17,20}$/.test(targetId)) throw new Error('A valid Discord member ID is required.');
    if (nickname !== null && (typeof nickname !== 'string' || nickname.length > 32)) throw new Error('Nickname must be empty or contain at most 32 characters.');
    const guild = await joinedGuild(id);
    const [actor, member] = await Promise.all([guild.members.fetch(client.user.id), guild.members.fetch(targetId)]);
    if (!actor.permissions.has(PermissionFlagsBits.ManageNicknames)) throw new Error('Aster needs Manage Nicknames permission.');
    if (!member.manageable) throw new Error('Discord role hierarchy or member status prevents Aster from changing this nickname.');
    await member.setNickname(nickname && nickname.trim() ? nickname.trim() : null, String(reason || 'Aster nickname change').slice(0, 500));
    return { guildId: id, memberId: targetId, nickname: nickname || null };
  }

  async function changeMemberRole({ guildId, memberId, roleId, operation, reason = 'Owner-approved Aster member role change' }) {
    const id = String(guildId || ''), targetId = String(memberId || ''), targetRoleId = String(roleId || '');
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    if (!/^\d{17,20}$/.test(targetId) || !/^\d{17,20}$/.test(targetRoleId)) throw new Error('Valid Discord member and role IDs are required.');
    if (!['add', 'remove'].includes(operation)) throw new Error('Role operation must be add or remove.');
    const guild = await joinedGuild(id);
    const [actor, member, role] = await Promise.all([guild.members.fetch(client.user.id), guild.members.fetch(targetId), guild.roles.fetch(targetRoleId)]);
    if (!actor.permissions.has(PermissionFlagsBits.ManageRoles)) throw new Error('Aster needs Manage Roles permission.');
    if (!role || role.guild.id !== id || role.managed || role.id === guild.id) throw new Error('This role cannot be assigned or removed by Aster.');
    if (!actor.roles.highest || actor.roles.highest.position <= role.position) throw new Error('The target role must be below Aster’s highest role.');
    if (!member.manageable) throw new Error('Discord role hierarchy or member status prevents Aster from changing this member’s roles.');
    if (operation === 'add') await member.roles.add(role, String(reason || 'Aster role assignment').slice(0, 500));
    else await member.roles.remove(role, String(reason || 'Aster role removal').slice(0, 500));
    return { guildId: id, memberId: targetId, roleId: targetRoleId, operation };
  }

  async function applyVoiceAction({ guildId, memberId, operation, channelId = null, reason = 'Owner-approved Aster voice moderation' }) {
    const id = String(guildId || ''), targetId = String(memberId || '');
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    if (!/^\d{17,20}$/.test(targetId)) throw new Error('A valid Discord member ID is required.');
    const guild = await joinedGuild(id);
    const [actor, member] = await Promise.all([guild.members.fetch(client.user.id), guild.members.fetch(targetId)]);
    if (!member.manageable) throw new Error('Discord role hierarchy or member status prevents Aster from moderating this voice member.');
    const auditReason = String(reason || 'Aster voice moderation').slice(0, 500);
    if (operation === 'mute' || operation === 'unmute') {
      if (!actor.permissions.has(PermissionFlagsBits.MuteMembers)) throw new Error('Aster needs Mute Members permission.');
      await member.voice.setMute(operation === 'mute', auditReason);
    } else if (operation === 'deafen' || operation === 'undeafen') {
      if (!actor.permissions.has(PermissionFlagsBits.DeafenMembers)) throw new Error('Aster needs Deafen Members permission.');
      await member.voice.setDeaf(operation === 'deafen', auditReason);
    } else if (operation === 'move' || operation === 'disconnect') {
      if (!actor.permissions.has(PermissionFlagsBits.MoveMembers)) throw new Error('Aster needs Move Members permission.');
      if (!member.voice.channelId) throw new Error('The selected member is not connected to a voice channel.');
      if (operation === 'disconnect') await member.voice.disconnect(auditReason);
      else {
        const destination = await guild.channels.fetch(String(channelId || ''));
        if (!destination || destination.guildId !== id || !destination.isVoiceBased()) throw new Error('The destination must be a voice channel in the selected server.');
        await member.voice.setChannel(destination, auditReason);
      }
    } else throw new Error('Unsupported voice moderation operation.');
    return { guildId: id, memberId: targetId, operation, channelId: member.voice.channelId || null };
  }

  async function timeoutMember({ guildId, memberId, durationSeconds, reason = 'Aster moderation action' }) {
    const id = String(guildId || ''), targetId = String(memberId || ''), duration = Number(durationSeconds);
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    if (!/^\d{17,20}$/.test(targetId)) throw new Error('A valid Discord member ID is required.');
    if (!Number.isInteger(duration) || duration < 1 || duration > 2419200) throw new Error('Timeout duration must be between 1 second and 28 days.');
    const guild = await joinedGuild(id);
    const [actor, member] = await Promise.all([guild.members.fetch(client.user.id), guild.members.fetch(targetId)]);
    if (!actor.permissions.has(PermissionFlagsBits.ModerateMembers)) throw new Error('Aster needs Moderate Members permission.');
    if (!member.moderatable) throw new Error('Discord role hierarchy or member status prevents Aster from timing out this user.');
    await member.timeout(duration * 1000, String(reason || 'Aster moderation action').slice(0, 500));
    return { guildId: id, memberId: targetId, durationSeconds: duration, timeoutUntil: member.communicationDisabledUntil?.toISOString?.() || null };
  }

  async function banMember({ guildId, memberId, reason = 'Aster moderation action', deleteMessageSeconds = 0 }) {
    const id = String(guildId || ''), targetId = String(memberId || '');
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    if (!/^\d{17,20}$/.test(targetId)) throw new Error('A valid Discord member ID is required.');
    const guild = await joinedGuild(id);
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

  async function manageThread({ guildId, channelId, operation, reason = 'Owner-approved Aster thread moderation' }) {
    const id = String(guildId || ''), targetId = String(channelId || '');
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    if (!/^\d{17,20}$/.test(targetId)) throw new Error('A valid Discord thread ID is required.');
    if (!['archive', 'unarchive', 'lock', 'unlock', 'delete'].includes(operation)) throw new Error('Unsupported thread moderation operation.');
    const guild = await joinedGuild(id);
    const [actor, thread] = await Promise.all([guild.members.fetch(client.user.id), guild.channels.fetch(targetId)]);
    if (!thread || thread.guildId !== id || typeof thread.isThread !== 'function' || !thread.isThread()) throw new Error('The target must be a thread in the selected server.');
    if (!actor.permissions.has(PermissionFlagsBits.ManageThreads)) throw new Error('Aster needs Manage Threads permission.');
    const auditReason = String(reason || 'Aster thread moderation').slice(0, 500);
    if (operation === 'archive') await thread.setArchived(true, auditReason);
    else if (operation === 'unarchive') await thread.setArchived(false, auditReason);
    else if (operation === 'lock') await thread.setLocked(true, auditReason);
    else if (operation === 'unlock') await thread.setLocked(false, auditReason);
    else await thread.delete(auditReason);
    return { guildId: id, channelId: targetId, operation, completed: true };
  }

  async function manageAutoModerationRule(input = {}) {
    const guildId = String(input.guildId || '');
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    const guild = await joinedGuild(guildId);
    const actor = await guild.members.fetch(client.user.id);
    if (!actor.permissions.has(PermissionFlagsBits.ManageGuild)) throw new Error('Aster needs Manage Server permission to manage AutoMod rules.');
    const operation = String(input.ruleOperation || '');
    if (!['create', 'edit', 'delete'].includes(operation)) throw new Error('Unsupported AutoMod rule operation.');
    const reason = String(input.reason || 'Owner-approved Aster AutoMod rule change').slice(0, 500);
    if (operation === 'delete') {
      const rule = await guild.autoModerationRules.fetch(String(input.ruleId || ''));
      if (!rule) throw new Error('AutoMod rule was not found.');
      await rule.delete(reason);
      return { guildId, ruleId: rule.id, operation, deleted: true };
    }
    const patch = {};
    if (input.name !== undefined) {
      const name = String(input.name).trim();
      if (!name || name.length > 100) throw new Error('AutoMod rule name must contain 1–100 characters.');
      patch.name = name;
    }
    if (input.eventType !== undefined) {
      if (![1, 2].includes(input.eventType)) throw new Error('Unsupported AutoMod event type.');
      patch.eventType = input.eventType;
    }
    if (input.triggerType !== undefined) {
      if (![1, 3, 4, 5].includes(input.triggerType)) throw new Error('Supported AutoMod trigger types are keyword, spam, keyword preset and mention spam.');
      patch.triggerType = input.triggerType;
    }
    if (input.triggerMetadata !== undefined) {
      if (!input.triggerMetadata || typeof input.triggerMetadata !== 'object' || Array.isArray(input.triggerMetadata)) throw new Error('AutoMod triggerMetadata must be an object.');
      const metadata = input.triggerMetadata;
      const clean = {};
      for (const key of ['keywordFilter', 'regexPatterns', 'allowList', 'presets']) {
        if (metadata[key] !== undefined) {
          if (!Array.isArray(metadata[key]) || metadata[key].length > 1000 || metadata[key].some(value => typeof value !== 'string' && key !== 'presets')) throw new Error('Invalid AutoMod trigger metadata: ' + key);
          clean[key] = key === 'presets' ? metadata[key].map(Number) : metadata[key].map(value => String(value).slice(0, 100));
        }
      }
      if (metadata.mentionTotalLimit !== undefined) {
        const limit = Number(metadata.mentionTotalLimit);
        if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error('mentionTotalLimit must be between 1 and 50.');
        clean.mentionTotalLimit = limit;
      }
      patch.triggerMetadata = clean;
    }
    if (input.actions !== undefined) {
      if (!Array.isArray(input.actions) || input.actions.length < 1 || input.actions.length > 3) throw new Error('AutoMod requires 1–3 actions.');
      patch.actions = input.actions.map(action => {
        if (!action || ![1, 2, 3].includes(Number(action.type))) throw new Error('Unsupported AutoMod action type.');
        const metadata = action.metadata && typeof action.metadata === 'object' ? action.metadata : {};
        if (Number(action.type) === 1) return { type: 1, metadata: metadata.customMessage ? { customMessage: String(metadata.customMessage).slice(0, 150) } : {} };
        if (Number(action.type) === 2) {
          const channelId = String(metadata.channelId || '');
          if (!/^\d{17,20}$/.test(channelId)) throw new Error('Alert actions require a valid channelId.');
          return { type: 2, metadata: { channelId } };
        }
        const durationSeconds = Number(metadata.durationSeconds);
        if (!Number.isInteger(durationSeconds) || durationSeconds < 60 || durationSeconds > 2419200) throw new Error('AutoMod timeout duration must be 60 seconds to 28 days.');
        return { type: 3, metadata: { durationSeconds } };
      });
    }
    if (input.enabled !== undefined) {
      if (typeof input.enabled !== 'boolean') throw new Error('AutoMod enabled must be true or false.');
      patch.enabled = input.enabled;
    }
    for (const [inputKey, outputKey] of [['exemptRoleIds', 'exemptRoles'], ['exemptChannelIds', 'exemptChannels']]) {
      if (input[inputKey] !== undefined) {
        if (!Array.isArray(input[inputKey]) || input[inputKey].length > 20 || input[inputKey].some(value => !/^\d{17,20}$/.test(String(value)))) throw new Error(inputKey + ' must contain up to 20 valid Discord IDs.');
        patch[outputKey] = input[inputKey].map(String);
      }
    }
    if (operation === 'create') {
      for (const key of ['name', 'eventType', 'triggerType', 'actions']) if (patch[key] === undefined) throw new Error('Creating an AutoMod rule requires name, eventType, triggerType and actions.');
      if (patch.triggerType === 1 && !patch.triggerMetadata?.keywordFilter?.length && !patch.triggerMetadata?.regexPatterns?.length) throw new Error('Keyword rules require keywordFilter or regexPatterns.');
      if (patch.triggerType === 4 && !patch.triggerMetadata?.presets?.length) throw new Error('Keyword-preset rules require presets.');
      if (patch.triggerType === 5 && !patch.triggerMetadata?.mentionTotalLimit) throw new Error('Mention-spam rules require mentionTotalLimit.');
      const rule = await guild.autoModerationRules.create({ ...patch, reason });
      return { guildId, ruleId: rule.id, operation, name: rule.name };
    }
    const ruleId = String(input.ruleId || '');
    if (!/^\d{17,20}$/.test(ruleId)) throw new Error('Editing an AutoMod rule requires a valid ruleId.');
    if (!Object.keys(patch).length) throw new Error('No AutoMod rule changes were supplied.');
    const rule = await guild.autoModerationRules.fetch(ruleId);
    if (!rule) throw new Error('AutoMod rule was not found.');
    await rule.edit(patch, reason);
    return { guildId, ruleId, operation, updated: Object.keys(patch) };
  }

  async function listAutoModerationRules({ guildId } = {}) {
    const id = String(guildId || '');
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    const guild = await joinedGuild(id);
    const actor = await guild.members.fetch(client.user.id);
    if (!actor.permissions.has(PermissionFlagsBits.ManageGuild)) throw new Error('Aster needs Manage Server permission to list AutoMod rules.');
    const rules = await guild.autoModerationRules.fetch();
    const idsOf = (value) => {
      if (!value) return [];
      const items = typeof value.values === 'function' ? [...value.values()] : Array.isArray(value) ? value : [];
      return items.map((item) => String(item?.id || item)).filter((item) => /^\d{17,20}$/.test(item)).slice(0, 20);
    };
    const strings = (value, limit = 100) => Array.isArray(value)
      ? value.slice(0, limit).map((item) => String(item).slice(0, 100)) : [];
    return {
      guildId: id,
      rules: [...rules.values()].slice(0, 100).map((rule) => ({
        id: String(rule.id),
        name: String(rule.name || '').slice(0, 100),
        eventType: rule.eventType ?? null,
        triggerType: rule.triggerType ?? null,
        triggerMetadata: {
          keywordFilter: strings(rule.triggerMetadata?.keywordFilter),
          regexPatterns: strings(rule.triggerMetadata?.regexPatterns),
          allowList: strings(rule.triggerMetadata?.allowList),
          presets: Array.isArray(rule.triggerMetadata?.presets)
            ? rule.triggerMetadata.presets.slice(0, 20).map(Number) : [],
          mentionTotalLimit: rule.triggerMetadata?.mentionTotalLimit ?? null,
          mentionRaidProtectionEnabled: Boolean(rule.triggerMetadata?.mentionRaidProtectionEnabled)
        },
        actions: (Array.isArray(rule.actions) ? rule.actions : []).slice(0, 3).map((action) => ({
          type: action.type ?? null,
          metadata: {
            channelId: action.metadata?.channelId ? String(action.metadata.channelId) : null,
            durationSeconds: action.metadata?.durationSeconds ?? null,
            customMessage: action.metadata?.customMessage ? String(action.metadata.customMessage).slice(0, 150) : null
          }
        })),
        enabled: Boolean(rule.enabled),
        exemptRoleIds: idsOf(rule.exemptRoles),
        exemptChannelIds: idsOf(rule.exemptChannels),
        creatorId: rule.creatorId ? String(rule.creatorId) : null
      }))
    };
  }

  async function pruneMembers({ guildId, days, roleIds = [], reason = 'Owner-approved Aster member prune' }) {
    const id = String(guildId || '');
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    const inactivityDays = Number(days);
    if (!Number.isInteger(inactivityDays) || inactivityDays < 1 || inactivityDays > 30) throw new Error('Prune inactivity days must be between 1 and 30.');
    if (!Array.isArray(roleIds) || roleIds.length > 100 || roleIds.some(value => !/^\d{17,20}$/.test(String(value)))) throw new Error('Prune roleIds must contain up to 100 valid Discord IDs.');
    const guild = await joinedGuild(id);
    const actor = await guild.members.fetch(client.user.id);
    if (!actor.permissions.has(PermissionFlagsBits.KickMembers)) throw new Error('Aster needs Kick Members permission to prune inactive members.');
    const pruned = await guild.members.prune({ days: inactivityDays, roles: roleIds.map(String), reason: String(reason || 'Aster member prune').slice(0, 500) });
    return { guildId: id, days: inactivityDays, pruned: Number(pruned || 0) };
  }

  return Object.freeze({
    allowedChannel, getChannelInfo, previewChannelPermission, previewAction, previewRoleHierarchy, sendMessage, sendAttachment, addReaction, editOwnMessage, deleteOwnMessage,
    createThread, createForumPost, executeStructuralAction, timeoutMember, banMember,
    kickMember, unbanMember, clearMemberTimeout, purgeMessages, setMemberNickname, changeMemberRole, applyVoiceAction,
    manageThread, manageAutoModerationRule, listAutoModerationRules, pruneMembers
  });
}

module.exports = { createDiscordService };
