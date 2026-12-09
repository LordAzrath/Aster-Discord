'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAgentConversationStore } = require('../src/services/agent-conversation-store');

const USER = '12345678901234567';
const GUILD = '22345678901234567';

test('conversation sessions are isolated by user, guild and channel', () => {
  const store = createAgentConversationStore();
  store.append({ userId: USER, guildId: GUILD, channelId: 'general', content: 'server context' });
  store.append({ userId: USER, channelId: 'companion', content: 'private chat' });
  assert.equal(store.get({ userId: USER, guildId: GUILD, channelId: 'general' }).length, 1);
  assert.equal(store.get({ userId: USER, channelId: 'companion' }).length, 1);
  assert.equal(store.get({ userId: '32345678901234567', channelId: 'companion' }).length, 0);
});

test('conversation history is bounded and duplicate Discord messages are idempotent', () => {
  const store = createAgentConversationStore({ maxMessages: 2 });
  const scope = { userId: USER, channelId: 'companion' };
  store.append({ ...scope, content: 'one', messageId: 'message-one' });
  store.append({ ...scope, content: 'one duplicate', messageId: 'message-one' });
  store.append({ ...scope, content: 'two' });
  store.append({ ...scope, content: 'three' });
  const messages = store.get(scope);
  assert.equal(messages.length, 2);
  assert.deepEqual(messages.map(item => item.content), ['two', 'three']);
});

test('conversation sessions expire and can be cleared', () => {
  let now = 1000;
  const store = createAgentConversationStore({ ttlMs: 60000, now: () => now });
  const scope = { userId: USER, channelId: 'companion' };
  store.append({ ...scope, content: 'hello' });
  assert.equal(store.clear(scope), true);
  store.append({ ...scope, content: 'again' });
  now += 60001;
  assert.equal(store.get(scope).length, 0);
  assert.equal(store.getStatus().sessions, 0);
});

test('conversation store rejects invalid identities and session names', () => {
  const store = createAgentConversationStore();
  assert.throws(() => store.append({ userId: 'not-an-id', content: 'hello' }), /valid user ID/);
  assert.throws(() => store.append({ userId: USER, channelId: '../escape', content: 'hello' }), /Invalid conversation session/);
});
