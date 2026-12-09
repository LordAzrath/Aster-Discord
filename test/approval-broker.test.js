'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApprovalBroker } = require('../src/services/approval-broker');

function makeService() {
  const calls = [];
  return {
    calls,
    sendMessage: async (value) => { calls.push(['sendMessage', value]); return { id: 'sent-1' }; },
    createThread: async (value) => { calls.push(['createThread', value]); return { threadId: 'thread-1' }; },
    createForumPost: async (value) => { calls.push(['createForumPost', value]); return { threadId: 'forum-1' }; },
    editOwnMessage: async (value) => { calls.push(['editOwnMessage', value]); return { messageId: value.messageId }; },
    deleteOwnMessage: async (value) => { calls.push(['deleteOwnMessage', value]); return { messageId: value.messageId }; },\n    addReaction: async (value) => { calls.push(['addReaction', value]); return { messageId: value.messageId }; }
  };
}

const channelId = '12345678901234567';
const messageId = '23456789012345678';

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
