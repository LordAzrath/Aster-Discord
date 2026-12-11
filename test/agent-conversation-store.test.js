'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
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


test('Companion conversations persist across store recreation and can be browsed by the owner', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-conversation-archive-'));
  const storagePath = path.join(root, 'agent-conversations.json');
  try {
    const scope = { userId: USER, channelId: 'companion-stable-session' };
    const first = createAgentConversationStore({ storagePath, maxSessions: 10, maxMessages: 10 });
    first.append({ ...scope, role: 'user', content: 'Keep this conversation.' });
    first.append({ ...scope, role: 'assistant', content: 'I will keep it locally.' });
    first.append({ userId: USER, channelId: 'second-session', role: 'user', content: 'Another conversation.' });

    const reopened = createAgentConversationStore({ storagePath, maxSessions: 10, maxMessages: 10 });
    assert.deepEqual(reopened.get(scope).map(item => item.content), ['Keep this conversation.', 'I will keep it locally.']);
    assert.equal(reopened.listSessions({ userId: USER, guildId: null }).length, 2);
    assert.equal(reopened.getSession(scope).title, 'Keep this conversation.');
    assert.match(reopened.getStatus().persistence, /retained across Aster restarts/);
    assert.throws(() => reopened.listSessions({ userId: 'not-an-id' }), /valid user ID/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});


test('default Companion history retains 200 messages rather than trimming at forty', () => {
  const store = createAgentConversationStore();
  const scope = { userId: USER, channelId: 'long-companion-chat' };
  for (let index = 0; index < 205; index++) store.append({ ...scope, content: 'message-' + index });
  const messages = store.get(scope);
  assert.equal(messages.length, 200);
  assert.equal(messages[0].content, 'message-5');
  assert.equal(messages.at(-1).content, 'message-204');
});
