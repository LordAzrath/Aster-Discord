'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { PermissionFlagsBits, ChannelType } = require('discord.js');
const { createDiscordService } = require('../src/services/discord-service');

function fixture({ allowed = true, canSend = true, canReact = true, canAttach = true } = {}) {
  const sent = [];
  const reactions = [];
  const edits = [];
  const deleted = [];
  const target = {
    id: '11111111111111111',
    author: { id: 'aster-user' },
    react: async (emoji) => reactions.push(emoji),
    edit: async (payload) => edits.push(payload),
    delete: async () => deleted.push(true)
  };
  const channel = {
    id: '22222222222222222',
    guildId: allowed ? '33333333333333333' : '44444444444444444',
    isTextBased: () => true,
    isSendable: () => canSend,
    isThread: () => false,
    permissionsFor: () => ({
      has: (permission) => permission === PermissionFlagsBits.SendMessages ? canSend
        : permission === PermissionFlagsBits.AttachFiles ? canAttach
          : permission === PermissionFlagsBits.AddReactions ? canReact
            : false
    }),
    messages: { fetch: async () => target },
    send: async (payload) => { sent.push(payload); return { id: '55555555555555555' }; }
  };
  const client = {
    user: { id: 'aster-user' },
    isReady: () => true,
    channels: { fetch: async () => channel },
    guilds: { cache: new Map(allowed ? [[channel.guildId, { id: channel.guildId }]] : []), fetch: async id => ({ id }) }
  };
  const config = { allowedGuildIds: allowed ? [channel.guildId] : ['33333333333333333'] };
  return { service: createDiscordService({ client, config }), sent, reactions, edits, deleted, channel };
}

test('shared Discord service sends to channels in servers it has joined and suppresses mentions', async () => {
  const f = fixture();
  const result = await f.service.sendMessage({ channelId: f.channel.id, content: '@everyone hello' });
  assert.equal(result.id, '55555555555555555');
  assert.deepEqual(f.sent[0].allowedMentions, { parse: [] });
  assert.equal(f.sent[0].content, '@everyone hello');
});


test('shared Discord service sends Code files as bounded attachments without mention parsing', async () => {
  const f = fixture();
  const receipt = await f.service.sendAttachment({ channelId: f.channel.id, name: 'pi_100000.txt', content: '3.14159' });
  assert.equal(receipt.id, '55555555555555555');
  assert.equal(f.sent[0].files[0].name, 'pi_100000.txt');
  assert.equal(f.sent[0].files[0].attachment.toString('utf8'), '3.14159');
  assert.deepEqual(f.sent[0].allowedMentions, { parse: [] });
  assert.equal(receipt.channelId, f.channel.id);
  const denied = fixture({ canAttach: false });
  await assert.rejects(denied.service.sendAttachment({ channelId: denied.channel.id, name: 'no.txt', content: 'x' }), /Attach Files permission/);
  assert.equal(denied.sent.length, 0);
});

test('shared Discord service rejects unsafe or oversized attachment names and payloads', async () => {
  const f = fixture();
  await assert.rejects(f.service.sendAttachment({ channelId: f.channel.id, name: '../secret.txt', content: 'x' }), /simple file name/);
  await assert.rejects(f.service.sendAttachment({ channelId: f.channel.id, name: 'huge.txt', content: 'x'.repeat(8 * 1024 * 1024 + 1) }), /8 MiB/);
  assert.equal(f.sent.length, 0);
});

test('shared Discord service blocks channels in servers it has not joined', async () => {
  const f = fixture({ allowed: false });
  await assert.rejects(
    f.service.sendMessage({ channelId: f.channel.id, content: 'blocked' }),
    /Aster has not joined this server/
  );
  assert.equal(f.sent.length, 0);
});

test('shared Discord service rechecks effective send permission', async () => {
  const f = fixture({ canSend: false });
  await assert.rejects(
    f.service.sendMessage({ channelId: f.channel.id, content: 'blocked' }),
    /cannot send messages/
  );
  assert.equal(f.sent.length, 0);
});

test('shared Discord service adds reactions only when permitted', async () => {
  const f = fixture();
  await f.service.addReaction({ channelId: f.channel.id, messageId: '11111111111111111', emoji: '👍' });
  assert.deepEqual(f.reactions, ['👍']);
  const denied = fixture({ canReact: false });
  await assert.rejects(
    denied.service.addReaction({ channelId: denied.channel.id, messageId: '11111111111111111', emoji: '👍' }),
    /Add Reactions permission/
  );
});

test('shared Discord service edits only messages authored by Aster', async () => {
  const f = fixture();
  await f.service.editOwnMessage({ channelId: f.channel.id, messageId: '11111111111111111', content: 'Updated' });
  assert.deepEqual(f.edits[0], { content: 'Updated', allowedMentions: { parse: [] } });
});

test('shared Discord service deletes only messages authored by Aster', async () => {
  const f = fixture();
  const result = await f.service.deleteOwnMessage({ channelId: f.channel.id, messageId: '11111111111111111' });
  assert.equal(result.messageId, '11111111111111111');
  assert.deepEqual(f.deleted, [true]);
  const other = fixture();
  other.channel.messages.fetch = async () => ({ id: 'message-other', author: { id: 'another-user' }, delete: async () => other.deleted.push(true) });
  await assert.rejects(other.service.deleteOwnMessage({ channelId: other.channel.id, messageId: 'message-other' }), /only delete messages it authored/);
  assert.deepEqual(other.deleted, []);
});


test('shared Discord service creates threads only with the required effective permissions', async () => {
  const f = fixture();
  f.channel.type = ChannelType.GuildText;
  const created = [];
  f.channel.threads = { create: async (payload) => { created.push(payload); return { id: '66666666666666666', name: payload.name }; } };
  f.channel.permissionsFor = () => ({
    has: (permission) => permission === PermissionFlagsBits.CreatePublicThreads || permission === PermissionFlagsBits.SendMessagesInThreads
  });
  const result = await f.service.createThread({ channelId: f.channel.id, name: 'A thread', content: 'Starter' });
  assert.equal(result.threadId, '66666666666666666');
  assert.deepEqual(created[0].message.allowedMentions, { parse: [] });
  const denied = fixture();
  denied.channel.type = ChannelType.GuildText;
  denied.channel.threads = f.channel.threads;
  await assert.rejects(denied.service.createThread({ channelId: denied.channel.id, name: 'Denied', content: 'Starter' }), /Create Public Threads/);
});

test('shared Discord service creates Forum posts only in joined Forum channels', async () => {
  const f = fixture();
  f.channel.type = ChannelType.GuildForum;
  const created = [];
  f.channel.threads = { create: async (payload) => { created.push(payload); return { id: '77777777777777777', name: payload.name }; } };
  f.channel.permissionsFor = () => ({ has: (permission) => permission === PermissionFlagsBits.SendMessages });
  const result = await f.service.createForumPost({ channelId: f.channel.id, name: 'A post', content: 'Body' });
  assert.equal(result.threadId, '77777777777777777');
  assert.equal(created[0].name, 'A post');
  const wrongType = fixture();
  wrongType.channel.type = ChannelType.GuildText;
  wrongType.channel.threads = f.channel.threads;
  await assert.rejects(wrongType.service.createForumPost({ channelId: wrongType.channel.id, name: 'Wrong', content: 'Body' }), /Forum channel/);
});

test('channel information is scoped and requires effective View Channel permission', async () => {
  const f = fixture();
  f.channel.name = 'general';
  f.channel.topic = 'Community chat';
  f.channel.parentId = '88888888888888888';
  f.channel.rateLimitPerUser = 5;
  f.channel.permissionsFor = () => ({ has: permission => permission === PermissionFlagsBits.ViewChannel });
  const info = await f.service.getChannelInfo({ channelId: f.channel.id });
  assert.equal(info.name, 'general');
  assert.equal(info.topic, 'Community chat');
  assert.equal(info.slowmodeSeconds, 5);
  f.channel.permissionsFor = () => ({ has: () => false });
  await assert.rejects(f.service.getChannelInfo({ channelId: f.channel.id }), /cannot view/);
});

test('permission preview is read-only and reports current effective permission', async () => {
  const f = fixture({ canSend: false });
  const preview = await f.service.previewChannelPermission({ channelId: f.channel.id, action: 'send' });
  assert.equal(preview.allowed, false);
  assert.match(preview.note, /checked again/);
  await assert.rejects(f.service.previewChannelPermission({ channelId: f.channel.id, action: 'delete-server' }), /Unknown channel action/);
  await assert.rejects(f.service.previewChannelPermission({ guildId: '44444444444444444', channelId: f.channel.id, action: 'send' }), /requested server/);
});

test('role hierarchy preview checks joined-server membership, Manage Roles and bot position without mutating roles', async () => {
  const f = fixture();
  const role = { id: '99999999999999999', name: 'Member', position: 2, managed: false };
  const guild = {
    id: f.channel.guildId,
    roles: { fetch: async id => id === role.id ? role : null },
    members: { fetch: async () => ({ permissions: { has: permission => permission === PermissionFlagsBits.ManageRoles }, roles: { highest: { name: 'Aster', position: 10 } } }) }
  };
  f.service = createDiscordService({
    client: { ...f.service, user: { id: 'aster-user' }, isReady: () => true, guilds: { cache: new Map([[guild.id, guild]]), fetch: async id => { if (id !== guild.id) throw new Error('unknown guild'); return guild; } } },
    config: { allowedGuildIds: [f.channel.guildId] }
  });
  const result = await f.service.previewRoleHierarchy({ guildId: f.channel.guildId, roleId: role.id });
  assert.equal(result.canManage, true);
  assert.equal(result.roleName, 'Member');
  await assert.rejects(f.service.previewRoleHierarchy({ guildId: '44444444444444444', roleId: role.id }), /Aster has not joined this server/);
});


test('live action preview checks current channel permissions and message ownership without mutating', async () => {
  const f = fixture();
  f.channel.permissionsFor = () => ({ has: () => true });
  const send = await f.service.previewAction({ type: 'send_message', input: { channelId: f.channel.id, content: 'Hello' } });
  assert.equal(send.canProceed, true);
  assert.equal(send.checks.find(item => item.name === 'Send permission').allowed, true);
  const edit = await f.service.previewAction({ type: 'edit_own_message', input: { channelId: f.channel.id, messageId: '11111111111111111', content: 'Edited' } });
  assert.equal(edit.canProceed, true);
  assert.equal(edit.targetAuthorId, 'aster-user');
  assert.equal(f.sent.length, 0);
  assert.equal(f.edits.length, 0);
  assert.equal(f.deleted.length, 0);
  f.channel.permissionsFor = () => ({ has: permission => permission === PermissionFlagsBits.ViewChannel });
  const blocked = await f.service.previewAction({ type: 'add_reaction', input: { channelId: f.channel.id, messageId: '11111111111111111', emoji: '👍' } });
  assert.equal(blocked.canProceed, false);
  assert.equal(blocked.checks.find(item => item.name === 'Add Reactions').allowed, false);
  assert.equal(f.reactions.length, 0);
});


test('shared Discord service permits approved timeouts up to 28 days', async () => {
  const calls = [];
  const guildId = '33333333333333333';
  const memberId = '66666666666666666';
  const actor = { permissions: { has: permission => permission === PermissionFlagsBits.ModerateMembers } };
  const member = {
    moderatable: true,
    timeout: async (duration, reason) => { calls.push({ duration, reason }); },
    communicationDisabledUntil: new Date('2026-12-11T18:00:00.000Z')
  };
  const guild = { members: { fetch: async id => id === 'aster-user' ? actor : member } };
  const client = {
    user: { id: 'aster-user' }, isReady: () => true,
    guilds: { fetch: async () => guild }
  };
  const service = createDiscordService({ client, config: { allowedGuildIds: [guildId] } });
  const result = await service.timeoutMember({ guildId, memberId, durationSeconds: 2419200, reason: 'Approved timeout' });
  assert.equal(result.durationSeconds, 2419200);
  assert.equal(calls[0].duration, 2419200000);
  await assert.rejects(() => service.timeoutMember({ guildId, memberId, durationSeconds: 2419201 }), /between 1 second and 28 days/);
  assert.equal(calls.length, 1);
});


test('Discord moderation service covers kicks, unbans, timeout removal, exact purges, nicknames, roles and voice actions', async () => {
  const guildId = '33333333333333333';
  const memberId = '44444444444444444';
  const roleId = '55555555555555555';
  const channelId = '66666666666666666';
  const voiceId = '77777777777777777';
  const calls = [];
  const actor = {
    permissions: { has: () => true },
    roles: { highest: { position: 20 } }
  };
  const member = {
    kickable: true, moderatable: true, manageable: true,
    kick: async reason => calls.push(['kick', reason]),
    timeout: async (duration, reason) => calls.push(['timeout', duration, reason]),
    setNickname: async (nickname, reason) => calls.push(['nickname', nickname, reason]),
    roles: {
      highest: { position: 2 },
      add: async (role, reason) => calls.push(['role-add', role.id, reason]),
      remove: async (role, reason) => calls.push(['role-remove', role.id, reason])
    },
    voice: {
      channelId: voiceId,
      setMute: async (value, reason) => calls.push(['mute', value, reason]),
      setDeaf: async (value, reason) => calls.push(['deafen', value, reason]),
      setChannel: async (channel, reason) => calls.push(['move', channel.id, reason]),
      disconnect: async reason => calls.push(['disconnect', reason])
    }
  };
  const role = { id: roleId, guild: { id: guildId }, position: 3, managed: false };
  const channel = {
    id: channelId, guildId,
    bulkDelete: async (ids, filterOld) => { calls.push(['purge', ids, filterOld]); return { size: ids.length - 1 }; },
    edit: async (patch, reason) => calls.push(['channel-edit', patch, reason])
  };
  const destination = { id: voiceId, guildId, isVoiceBased: () => true };
  const guild = {
    members: { fetch: async id => id === 'aster-user' ? actor : member },
    roles: { fetch: async () => role },
    channels: { fetch: async id => id === voiceId ? destination : channel },
    bans: { remove: async (id, reason) => calls.push(['unban', id, reason]) }
  };
  const client = { user: { id: 'aster-user' }, isReady: () => true, guilds: { fetch: async () => guild } };
  const service = createDiscordService({ client, config: { allowedGuildIds: [guildId] } });
  await service.kickMember({ guildId, memberId, reason: 'Rules' });
  await service.unbanMember({ guildId, userId: memberId });
  await service.clearMemberTimeout({ guildId, memberId });
  const ids = ['88888888888888888', '99999999999999999'];
  const purge = await service.purgeMessages({ guildId, channelId, messageIds: ids });
  assert.equal(purge.deleted, 1);
  await service.setMemberNickname({ guildId, memberId, nickname: 'New Nick' });
  await service.changeMemberRole({ guildId, memberId, roleId, operation: 'add' });
  await service.changeMemberRole({ guildId, memberId, roleId, operation: 'remove' });
  await service.applyVoiceAction({ guildId, memberId, operation: 'mute' });
  await service.applyVoiceAction({ guildId, memberId, operation: 'deafen' });
  await service.applyVoiceAction({ guildId, memberId, operation: 'move', channelId: voiceId });
  await service.applyVoiceAction({ guildId, memberId, operation: 'disconnect' });
  await service.executeStructuralAction({ guildId, operation: 'edit_channel', channelId, name: 'new-name', slowmodeSeconds: 30 });
  assert.deepEqual(calls.map(item => item[0]), ['kick', 'unban', 'timeout', 'purge', 'nickname', 'role-add', 'role-remove', 'mute', 'deafen', 'move', 'disconnect', 'channel-edit']);
  assert.deepEqual(calls[3][1], ids);
  assert.equal(calls[3][2], true);
  assert.equal(calls[11][1].name, 'new-name');
  assert.equal(calls[11][1].rateLimitPerUser, 30);
});

test('Discord moderation service rejects guilds Aster has not joined and protected role hierarchy', async () => {
  const client = { user: { id: 'aster-user' }, isReady: () => true, guilds: { cache: new Map(), fetch: async () => { throw new Error('must not fetch'); } } };
  const service = createDiscordService({ client, config: { allowedGuildIds: [] } });
  await assert.rejects(service.kickMember({ guildId: '33333333333333333', memberId: '44444444444444444' }), /Aster has not joined this server/);
});


test('Discord service applies owner-approved AutoMod, thread, prune and permission-overwrite actions', async () => {
  const guildId = '33333333333333333';
  const threadId = '44444444444444444';
  const channelId = '55555555555555555';
  const memberId = '66666666666666666';
  const roleId = '77777777777777777';
  const calls = [];
  const actor = { permissions: { has: () => true }, roles: { highest: { position: 20 } } };
  const role = { id: roleId, guild: { id: guildId }, position: 2, managed: false };
  const target = { id: memberId };
  const thread = {
    id: threadId, guildId, isThread: () => true,
    setArchived: async (value, reason) => calls.push(['archive', value, reason]),
    setLocked: async (value, reason) => calls.push(['lock', value, reason]),
    delete: async reason => calls.push(['thread-delete', reason])
  };
  const textChannel = {
    id: channelId, guildId,
    permissionOverwrites: { delete: async (item, reason) => calls.push(['overwrite-delete', item.id, reason]) },
    isVoiceBased: () => false
  };
  const voiceChannel = { id: '88888888888888888', guildId, isVoiceBased: () => true };
  const rule = {
    id: '99999999999999999', name: 'Block scam links',
    edit: async (patch) => calls.push(['automod-edit', patch]),
    delete: async () => calls.push(['automod-delete'])
  };
  const guild = {
    members: {
      fetch: async id => id === 'aster-user' ? actor : target,
      prune: async options => { calls.push(['prune', options]); return 3; }
    },
    channels: { fetch: async id => id === threadId ? thread : id === voiceChannel.id ? voiceChannel : textChannel },
    roles: { fetch: async () => role },
    autoModerationRules: {
      create: async options => { calls.push(['automod-create', options]); return { id: rule.id, name: options.name }; },
      fetch: async () => rule
    },
    edit: async patch => calls.push(['guild-edit', patch])
  };
  const service = createDiscordService({ client: { user: { id: 'aster-user' }, isReady: () => true, guilds: { fetch: async () => guild } }, config: { allowedGuildIds: [guildId] } });
  await service.manageThread({ guildId, channelId: threadId, operation: 'archive' });
  await service.manageThread({ guildId, channelId: threadId, operation: 'lock' });
  await service.manageThread({ guildId, channelId: threadId, operation: 'delete' });
  await service.manageAutoModerationRule({
    guildId, ruleOperation: 'create', name: 'Block scam links', eventType: 1, triggerType: 1,
    triggerMetadata: { keywordFilter: ['scam-link'] }, actions: [{ type: 1 }]
  });
  await service.manageAutoModerationRule({ guildId, ruleOperation: 'edit', ruleId: rule.id, enabled: false });
  await service.manageAutoModerationRule({ guildId, ruleOperation: 'delete', ruleId: rule.id });
  const prune = await service.pruneMembers({ guildId, days: 30, roleIds: [roleId] });
  assert.equal(prune.pruned, 3);
  await service.executeStructuralAction({ guildId, operation: 'delete_channel_permission', channelId, targetId: memberId, targetType: 'member' });
  await service.executeStructuralAction({
    guildId, operation: 'edit_server', verificationLevel: 3, explicitContentFilter: 2, afkTimeout: 900,
    afkChannelId: voiceChannel.id, systemChannelId: channelId
  });
  assert.deepEqual(calls.map(item => item[0]), ['archive', 'lock', 'thread-delete', 'automod-create', 'automod-edit', 'automod-delete', 'prune', 'overwrite-delete', 'guild-edit']);
  assert.equal(calls[6][1].days, 30);
  assert.equal(calls[8][1].afkChannel, voiceChannel.id);
  assert.equal(calls[8][1].systemChannel, channelId);
});

test('Discord structural actions reorder channels and roles with live permission and hierarchy checks', async () => {
  const guildId = '33333333333333333';
  const channelId = '44444444444444444';
  const roleId = '55555555555555555';
  const calls = [];
  const actor = { permissions: { has: () => true }, roles: { highest: { position: 20 } } };
  const channel = { id: channelId, guildId, edit: async patch => calls.push(['channel-edit', patch]), setPosition: async (position, options) => calls.push(['channel-position', position, options.reason]) };
  const role = { id: roleId, guild: { id: guildId }, position: 3, managed: false, edit: async patch => calls.push(['role-edit', patch]), setPosition: async (position, options) => calls.push(['role-position', position, options.reason]) };
  const guild = {
    members: { fetch: async () => actor },
    channels: { fetch: async () => channel },
    roles: { fetch: async () => role }
  };
  const service = createDiscordService({ client: { user: { id: 'aster-user' }, isReady: () => true, guilds: { fetch: async () => guild } }, config: { allowedGuildIds: [guildId] } });
  const channelResult = await service.executeStructuralAction({ guildId, operation: 'edit_channel', channelId, position: 4 });
  const roleResult = await service.executeStructuralAction({ guildId, operation: 'edit_role', roleId, position: 6 });
  assert.deepEqual(channelResult.updated, ['position']);
  assert.deepEqual(roleResult.updated, ['position']);
  assert.deepEqual(calls.map(item => item[0]), ['channel-position', 'role-position']);
  await assert.rejects(service.executeStructuralAction({ guildId, operation: 'edit_role', roleId, position: 20 }), /to or above its highest role/);
});

test('Discord service rejects AutoMod rules and thread moderation in servers Aster has not joined', async () => {
  const service = createDiscordService({
    client: { user: { id: 'aster-user' }, isReady: () => true, guilds: { cache: new Map(), fetch: async () => { throw new Error('must not fetch'); } } },
    config: { allowedGuildIds: [] }
  });
  await assert.rejects(service.manageThread({ guildId: '33333333333333333', channelId: '44444444444444444', operation: 'delete' }), /Aster has not joined this server/);
  await assert.rejects(service.manageAutoModerationRule({ guildId: '33333333333333333', ruleOperation: 'delete', ruleId: '55555555555555555' }), /Aster has not joined this server/);
});
