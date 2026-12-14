'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApprovalBroker } = require('../src/services/approval-broker');

function makeService() {
  const calls = [];
  return {
    calls,
    sendMessage: async (value) => { calls.push(['sendMessage', value]); return { id: 'sent-1' }; },
    createThread: async (value) => { calls.push(['createThread', value]); return { threadId: 'thread-1' }; },
    createForumPost: async (value) => { calls.push(['createForumPost', value]); return { threadId: 'forum-1' }; },
    editOwnMessage: async (value) => { calls.push(['editOwnMessage', value]); return { messageId: value.messageId }; },
    deleteOwnMessage: async (value) => { calls.push(['deleteOwnMessage', value]); return { messageId: value.messageId }; },
    addReaction: async (value) => { calls.push(['addReaction', value]); return { messageId: value.messageId }; },
    timeoutMember: async (value) => { calls.push(['timeoutMember', value]); return { memberId: value.memberId }; },
    banMember: async (value) => { calls.push(['banMember', value]); return { memberId: value.memberId }; },
    kickMember: async (value) => { calls.push(['kickMember', value]); return { memberId: value.memberId }; },
    unbanMember: async (value) => { calls.push(['unbanMember', value]); return { userId: value.userId }; },
    clearMemberTimeout: async (value) => { calls.push(['clearMemberTimeout', value]); return { memberId: value.memberId }; },
    purgeMessages: async (value) => { calls.push(['purgeMessages', value]); return { deleted: value.messageIds.length }; },
    setMemberNickname: async (value) => { calls.push(['setMemberNickname', value]); return { memberId: value.memberId }; },
    changeMemberRole: async (value) => { calls.push(['changeMemberRole', value]); return { memberId: value.memberId }; },
    applyVoiceAction: async (value) => { calls.push(['applyVoiceAction', value]); return { memberId: value.memberId }; },
    manageThread: async (value) => { calls.push(['manageThread', value]); return { channelId: value.channelId }; },
    manageAutoModerationRule: async (value) => { calls.push(['manageAutoModerationRule', value]); return { ruleId: value.ruleId || 'new-rule' }; },
    pruneMembers: async (value) => { calls.push(['pruneMembers', value]); return { pruned: 3 }; },
    executeStructuralAction: async (value) => { calls.push(['executeStructuralAction', value]); return { channelId: value.channelId || 'created-channel' }; }
  };
}

const channelId = '12345678901234567';
const messageId = '23456789012345678';

test('pending approvals and audit history survive restart without executing automatically', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-approval-state-'));
  const storagePath = path.join(root, 'approval-state.json');
  const service = makeService();
  try {
    const first = createApprovalBroker({ discordService: service, storagePath });
    const proposal = first.propose({ client: 'companion', type: 'send_message', input: { channelId, content: 'Persist me' }, idempotencyKey: 'persist-key-01' });
    assert.equal(first.listPending().length, 1);

    const restarted = createApprovalBroker({ discordService: service, storagePath });
    assert.equal(service.calls.length, 0);
    assert.equal(restarted.listPending().length, 1);
    assert.equal(restarted.listPending()[0].id, proposal.id);
    assert.equal(restarted.getAudit().some(item => item.status === 'proposed'), true);

    const result = await restarted.approve(proposal.id, { actor: 'companion-after-restart' });
    assert.equal(result.status, 'completed');
    assert.equal(service.calls.length, 1);
    const finalRestart = createApprovalBroker({ discordService: service, storagePath });
    assert.equal(finalRestart.listPending().length, 0);
    assert.equal(finalRestart.getAudit().some(item => item.status === 'completed'), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('approval broker refuses a symlinked state file', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-approval-link-'));
  const target = path.join(root, 'target.json');
  const link = path.join(root, 'approval-state.json');
  try {
    fs.writeFileSync(target, '{}');
    fs.symlinkSync(target, link);
    assert.throws(() => createApprovalBroker({ discordService: makeService(), storagePath: link }), /symbolic link/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('proposal is queued and does not execute before Companion approval', async () => {
  const service = makeService();
  const broker = createApprovalBroker({ discordService: service });
  const proposal = broker.propose({ client: 'mcp', type: 'send_message', input: { channelId, content: 'Hello' } });
  assert.equal(proposal.status, 'pending');
  assert.equal(broker.listPending().length, 1);
  assert.equal(service.calls.length, 0);
  const result = await broker.approve(proposal.id, { actor: 'companion' });
  assert.equal(result.status, 'completed');
  assert.equal(service.calls.length, 1);
  assert.equal(broker.listPending().length, 0);
});

test('a proposal can be approved only once', async () => {
  const service = makeService();
  const broker = createApprovalBroker({ discordService: service });
  const proposal = broker.propose({ client: 'mcp', type: 'send_message', input: { channelId, content: 'Once' } });
  await broker.approve(proposal.id);
  await assert.rejects(() => broker.approve(proposal.id), /no longer pending/);
  assert.equal(service.calls.length, 1);
});

test('deleting an Aster message requires the exact secondary confirmation', async () => {
  const service = makeService();
  const broker = createApprovalBroker({ discordService: service });
  const proposal = broker.propose({ client: 'mcp', type: 'delete_own_message', input: { channelId, messageId } });
  await assert.rejects(() => broker.approve(proposal.id, { confirmation: 'yes' }), /secondary confirmation/);
  assert.equal(service.calls.length, 0);
  await broker.approve(proposal.id, { confirmation: 'DELETE ' + messageId });
  assert.equal(service.calls[0][0], 'deleteOwnMessage');
});

test('proposal validation rejects malformed IDs and unsupported actions', () => {
  const broker = createApprovalBroker({ discordService: makeService() });
  assert.throws(() => broker.propose({ type: 'send_message', input: { channelId: 'bad', content: 'Hello' } }), /valid Discord ID/);
  assert.throws(() => broker.propose({ type: 'unknown', input: {} }), /Unsupported action/);
});


test('rich embed proposals are sanitized and only sent after approval', async () => {
  const service = makeService();
  const broker = createApprovalBroker({ discordService: service });
  const proposal = broker.propose({
    client: 'mcp', type: 'send_message',
    input: { channelId, embeds: [{ title: 'Aster update', description: 'A rich message', image: { url: 'https://cdn.example/image.png' }, fields: [{ name: 'Status', value: 'Ready' }] }] }
  });
  assert.equal(proposal.status, 'pending');
  assert.equal(service.calls.length, 0);
  await broker.approve(proposal.id);
  assert.equal(service.calls[0][0], 'sendMessage');
  assert.equal(service.calls[0][1].payload.embeds[0].title, 'Aster update');
  assert.throws(() => broker.propose({
    client: 'mcp', type: 'send_message',
    input: { channelId, embeds: [{ image: { url: 'http://insecure.example/image.png' } }] }
  }), /HTTPS/);
});

test('reaction proposals require Companion approval', async () => {
  const service = makeService();
  const broker = createApprovalBroker({ discordService: service });
  const proposal = broker.propose({ client: 'mcp', type: 'add_reaction', input: { channelId, messageId, emoji: '👍' } });
  assert.equal(proposal.status, 'pending');
  assert.equal(service.calls.length, 0);
  await broker.approve(proposal.id);
  assert.equal(service.calls[0][0], 'addReaction');
  assert.equal(service.calls[0][1].emoji, '👍');
});

test('expired proposals cannot execute', async () => {
  let now = 1000;
  const service = makeService();
  const broker = createApprovalBroker({ discordService: service, ttlMs: 100, now: () => now });
  const proposal = broker.propose({ type: 'send_message', input: { channelId, content: 'Too late' } });
  now += 101;
  assert.equal(broker.listPending().length, 0);
  await assert.rejects(() => broker.approve(proposal.id), /no longer pending/);
  assert.equal(service.calls.length, 0);
});

test('idempotency keys return the original proposal and reject payload conflicts', () => {
  const broker = createApprovalBroker({ discordService: makeService() });
  const first = broker.propose({ client: 'mcp', type: 'send_message', input: { channelId, content: 'Same' }, idempotencyKey: 'request-123' });
  const retry = broker.propose({ client: 'mcp', type: 'send_message', input: { channelId, content: 'Same' }, idempotencyKey: 'request-123' });
  assert.equal(retry.id, first.id);
  assert.throws(() => broker.propose({ client: 'mcp', type: 'send_message', input: { channelId, content: 'Different' }, idempotencyKey: 'request-123' }), /different action/);
});

test('write proposals are rate-limited per client and destination', () => {
  const broker = createApprovalBroker({ discordService: makeService() });
  for (let index = 0; index < 8; index++) {
    broker.propose({ client: 'mcp', type: 'send_message', input: { channelId, content: 'Message ' + index } });
  }
  assert.throws(
    () => broker.propose({ client: 'mcp', type: 'send_message', input: { channelId, content: 'Ninth message' } }),
    /Per-destination write rate limit/
  );
});


test('extended timeouts, bans and structural changes remain pending until owner approval', async () => {
  const service = makeService();
  const broker = createApprovalBroker({ discordService: service });
  const guildId = '34567890123456789';
  const memberId = '45678901234567890';
  const timeout = broker.propose({
    client: 'mcp', type: 'timeout_member',
    input: { guildId, memberId, durationSeconds: 900, reason: 'Repeated disruption' }
  });
  const ban = broker.propose({
    client: 'mcp', type: 'ban_member',
    input: { guildId, memberId, reason: 'Severe abuse' }
  });
  const structure = broker.propose({
    client: 'mcp', type: 'structure_change',
    input: { guildId, operation: 'create_channel', name: 'owner-approved-room', channelType: 'text' }
  });
  assert.equal(service.calls.length, 0);
  assert.equal(broker.listPending().length, 3);
  assert.equal(timeout.title, 'Extended member timeout');
  assert.equal(ban.title, 'Ban member');
  assert.equal(structure.title, 'Structural server change');

  await broker.approve(timeout.id, { actor: 'owner-companion' });
  await broker.approve(ban.id, { actor: 'owner-companion' });
  await broker.approve(structure.id, { actor: 'owner-companion' });
  assert.deepEqual(service.calls.map(item => item[0]), ['timeoutMember', 'banMember', 'executeStructuralAction']);
  assert.equal(service.calls[0][1].durationSeconds, 900);
  assert.equal(service.calls[2][1].operation, 'create_channel');
});

test('moderation and structural proposal validation rejects out-of-policy requests', () => {
  const broker = createApprovalBroker({ discordService: makeService() });
  const guildId = '34567890123456789';
  const memberId = '45678901234567890';
  assert.throws(() => broker.propose({ type: 'timeout_member', input: { guildId, memberId, durationSeconds: 300 } }), /longer than 5 minutes/);
  assert.throws(() => broker.propose({ type: 'structure_change', input: { guildId, operation: 'delete_server' } }), /Unsupported structural operation/);
  assert.throws(() => broker.propose({ type: 'structure_change', input: { guildId, operation: 'set_channel_permission', channelId, targetId: memberId, targetType: 'member', permissions: { Administrator: 'yes' } } }), /Invalid permission change/);
});


test('expanded moderation proposals remain pending until the owner approves each exact action', async () => {
  const service = makeService();
  const broker = createApprovalBroker({ discordService: service });
  const guildId = '34567890123456789';
  const memberId = '45678901234567890';
  const userId = '56789012345678901';
  const roleId = '67890123456789012';
  const channelId = '78901234567890123';
  const messageIds = ['89012345678901234', '90123456789012345'];
  const proposals = [
    ['kick_member', { guildId, memberId, reason: 'Rule violation' }, 'kickMember'],
    ['unban_member', { guildId, userId, reason: 'Appeal accepted' }, 'unbanMember'],
    ['clear_timeout_member', { guildId, memberId }, 'clearMemberTimeout'],
    ['purge_messages', { guildId, channelId, messageIds, reason: 'Spam' }, 'purgeMessages'],
    ['set_member_nickname', { guildId, memberId, nickname: 'Community Member' }, 'setMemberNickname'],
    ['member_role_change', { guildId, memberId, roleId, operation: 'add' }, 'changeMemberRole'],
    ['voice_member_action', { guildId, memberId, operation: 'mute' }, 'applyVoiceAction']
  ];
  const pending = proposals.map(([type, input]) => broker.propose({ client: 'mcp', type, input }));
  assert.equal(service.calls.length, 0);
  assert.equal(broker.listPending().length, proposals.length);
  for (const action of pending) await broker.approve(action.id, { actor: 'owner-companion' });
  assert.deepEqual(service.calls.map(item => item[0]), proposals.map(item => item[2]));
  assert.deepEqual(service.calls[3][1].messageIds, messageIds);
});

test('message purge proposals require exact unique message IDs and role/voice operations are constrained', () => {
  const broker = createApprovalBroker({ discordService: makeService() });
  const guildId = '34567890123456789';
  const memberId = '45678901234567890';
  const channelId = '78901234567890123';
  assert.throws(() => broker.propose({ type: 'purge_messages', input: { guildId, channelId, messageIds: [] } }), /1–100 unique exact/);
  assert.throws(() => broker.propose({ type: 'purge_messages', input: { guildId, channelId, messageIds: [messageId, messageId] } }), /1–100 unique exact/);
  assert.throws(() => broker.propose({ type: 'voice_member_action', input: { guildId, memberId, operation: 'broadcast' } }), /Unsupported voice moderation/);
  assert.throws(() => broker.propose({ type: 'member_role_change', input: { guildId, memberId, roleId: channelId, operation: 'grant' } }), /must be add or remove/);
});


test('channel edits are exact owner-approved structural proposals', async () => {
  const service = makeService();
  const broker = createApprovalBroker({ discordService: service });
  const guildId = '34567890123456789';
  const proposal = broker.propose({
    client: 'mcp', type: 'structure_change',
    input: { guildId, operation: 'edit_channel', channelId, name: 'rules-and-info', slowmodeSeconds: 15, position: 4 }
  });
  assert.equal(proposal.status, 'pending');
  assert.equal(service.calls.length, 0);
  await broker.approve(proposal.id, { actor: 'owner-companion' });
  assert.equal(service.calls[0][0], 'executeStructuralAction');
  assert.equal(service.calls[0][1].operation, 'edit_channel');
  assert.equal(service.calls[0][1].slowmodeSeconds, 15);
  assert.equal(service.calls[0][1].position, 4);
  assert.throws(() => broker.propose({ type: 'structure_change', input: { guildId, operation: 'edit_channel', channelId, position: 1001 } }), /Channel position must be an integer/);
});


test('AutoMod, thread moderation and member pruning stay in the approval queue with destructive confirmation', async () => {
  const service = makeService();
  const broker = createApprovalBroker({ discordService: service });
  const guildId = '34567890123456789';
  const channelId = '78901234567890123';
  const thread = broker.propose({ type: 'thread_moderation', input: { guildId, channelId, operation: 'archive' } });
  const automod = broker.propose({
    type: 'automod_rule_change',
    input: { guildId, ruleOperation: 'create', name: 'Block scam links', eventType: 1, triggerType: 1, triggerMetadata: { keywordFilter: ['scam-link'] }, actions: [{ type: 1 }] }
  });
  const prune = broker.propose({ type: 'prune_members', input: { guildId, days: 30, roleIds: [] } });
  assert.equal(service.calls.length, 0);
  assert.equal(broker.listPending().length, 3);
  await broker.approve(thread.id, { actor: 'owner-companion' });
  await broker.approve(automod.id, { actor: 'owner-companion' });
  await assert.rejects(() => broker.approve(prune.id, { actor: 'owner-companion' }), /exact secondary confirmation/);
  await broker.approve(prune.id, { actor: 'owner-companion', confirmation: 'PRUNE 30 DAYS' });
  assert.deepEqual(service.calls.map(item => item[0]), ['manageThread', 'manageAutoModerationRule', 'pruneMembers']);
});

test('permission-overwrite removal and expanded server settings validate as structural proposals', async () => {
  const broker = createApprovalBroker({ discordService: makeService() });
  const guildId = '34567890123456789';
  const channelId = '78901234567890123';
  const targetId = '45678901234567890';
  const proposal = broker.propose({
    type: 'structure_change',
    input: { guildId, operation: 'delete_channel_permission', channelId, targetId, targetType: 'member' }
  });
  assert.equal(proposal.status, 'pending');
  await assert.rejects(() => broker.approve(proposal.id), /exact secondary confirmation/);
  await broker.approve(proposal.id, { confirmation: 'DELETE delete_channel_permission ' + channelId + ' ' + targetId });
  const settings = broker.propose({
    type: 'structure_change',
    input: { guildId, operation: 'edit_server', verificationLevel: 3, explicitContentFilter: 2, afkTimeout: 900 }
  });
  assert.equal(settings.status, 'pending');
});
