'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { PermissionFlagsBits, ChannelType } = require('discord.js');
const { createDiscordService } = require('../src/services/discord-service');

function fixture({ allowed = true, canSend = true, canReact = true } = {}) {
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
        : permission === PermissionFlagsBits.AddReactions ? canReact
          : false
    }),
    messages: { fetch: async () => target },
    send: async (payload) => { sent.push(payload); return { id: '55555555555555555' }; }
  };
  const client = {
    user: { id: 'aster-user' },
    isReady: () => true,
    channels: { fetch: async () => channel }
  };
  const config = { allowedGuildIds: allowed ? [channel.guildId] : ['33333333333333333'] };
  return { service: createDiscordService({ client, config }), sent, reactions, edits, deleted, channel };
}

test('shared Discord service sends only to allowlisted channels and suppresses mentions', async () => {
  const f = fixture();
  const result = await f.service.sendMessage({ channelId: f.channel.id, content: '@everyone hello' });
  assert.equal(result.id, '55555555555555555');
  assert.deepEqual(f.sent[0].allowedMentions, { parse: [] });
  assert.equal(f.sent[0].content, '@everyone hello');
});

test('shared Discord service blocks channels outside the server allowlist', async () => {
  const f = fixture({ allowed: false });
  await assert.rejects(
    f.service.sendMessage({ channelId: f.channel.id, content: 'blocked' }),
    /allowlisted server/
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

test('shared Discord service creates Forum posts only in allowlisted Forum channels', async () => {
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

test('role hierarchy preview checks allowlist, Manage Roles and bot position without mutating roles', async () => {
  const f = fixture();
  const role = { id: '99999999999999999', name: 'Member', position: 2, managed: false };
  const guild = {
    id: f.channel.guildId,
    roles: { fetch: async id => id === role.id ? role : null },
    members: { fetch: async () => ({ permissions: { has: permission => permission === PermissionFlagsBits.ManageRoles }, roles: { highest: { name: 'Aster', position: 10 } } }) }
  };
  f.service = createDiscordService({
    client: { ...f.service, user: { id: 'aster-user' }, isReady: () => true, guilds: { fetch: async () => guild } },
    config: { allowedGuildIds: [f.channel.guildId] }
  });
  const result = await f.service.previewRoleHierarchy({ guildId: f.channel.guildId, roleId: role.id });
  assert.equal(result.canManage, true);
  assert.equal(result.roleName, 'Member');
  await assert.rejects(f.service.previewRoleHierarchy({ guildId: '44444444444444444', roleId: role.id }), /not allowlisted/);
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


test('shared Discord service permits independent timeouts up to five minutes only', async () => {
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
  const result = await service.timeoutMember({ guildId, memberId, durationSeconds: 300, reason: 'Brief cooldown' });
  assert.equal(result.durationSeconds, 300);
  assert.equal(calls[0].duration, 300000);
  await assert.rejects(() => service.timeoutMember({ guildId, memberId, durationSeconds: 301 }), /limited to 300 seconds/);
  assert.equal(calls.length, 1);
});
