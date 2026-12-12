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
    first.append({ ...scope, role: 'assistant', content: 'I will keep it locally.', modelInfo: { provider: 'Actual Provider', providerVerified: true, model: 'actual/model:free', modelLabel: 'Actual Model', modelVerified: true, requestedModel: 'requested/model:free', agentRole: 'flash', fallbackUsed: false, source: 'provider-response', apiKey: 'must-not-persist' } });
    first.append({ userId: USER, channelId: 'second-session', role: 'user', content: 'Another conversation.' });

    const reopened = createAgentConversationStore({ storagePath, maxSessions: 10, maxMessages: 10 });
    assert.deepEqual(reopened.get(scope).map(item => item.content), ['Keep this conversation.', 'I will keep it locally.']);
    assert.equal(reopened.listSessions({ userId: USER, guildId: null }).length, 2);
    assert.equal(reopened.getSession(scope).title, 'Keep this conversation.');
    assert.equal(reopened.get(scope)[1].modelInfo.model, 'actual/model:free');
    assert.equal(reopened.get(scope)[1].modelInfo.provider, 'Actual Provider');
    assert.equal(reopened.get(scope)[1].modelInfo.apiKey, undefined);
    assert.match(reopened.getStatus().persistence, /retained across Aster restarts/);
    assert.throws(() => reopened.listSessions({ userId: 'not-an-id' }), /valid user ID/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});


test('default Companion history retains up to 1,000 messages', () => {
  const store = createAgentConversationStore();
  const scope = { userId: USER, channelId: 'long-companion-chat' };
  for (let index = 0; index < 1005; index++) store.append({ ...scope, content: 'message-' + index });
  const messages = store.get(scope);
  assert.equal(messages.length, 1000);
  assert.equal(messages[0].content, 'message-5');
  assert.equal(messages.at(-1).content, 'message-1004');
});


test('pending chat messages survive restarts as interrupted and can be retried without duplication', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-chat-delivery-'));
  const storagePath = path.join(root, 'agent-conversations.json');
  const scope = { userId: USER, channelId: 'retryable-chat' };
  try {
    const first = createAgentConversationStore({ storagePath });
    first.append({ ...scope, role: 'user', messageId: 'stable-message-id', content: 'Keep this even if generation fails.', deliveryStatus: 'pending' });
    const reopened = createAgentConversationStore({ storagePath });
    assert.equal(reopened.get(scope)[0].deliveryStatus, 'interrupted');
    reopened.setMessageStatus(scope, 'stable-message-id', 'pending');
    reopened.setMessageStatus(scope, 'stable-message-id', 'failed');
    reopened.append({ ...scope, role: 'user', messageId: 'stable-message-id', content: 'This duplicate must not be added.', deliveryStatus: 'pending' });
    assert.equal(reopened.get(scope).length, 1);
    assert.equal(reopened.get(scope)[0].content, 'Keep this even if generation fails.');
    assert.equal(reopened.get(scope)[0].deliveryStatus, 'failed');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('chat message content supports the full 48,000-character API allowance', () => {
  const store = createAgentConversationStore();
  const content = 'x'.repeat(48000);
  const messages = store.append({ userId: USER, channelId: 'long-message', content });
  assert.equal(messages[0].content.length, 48000);
});

test('conversation titles can be renamed and continued into a new session with context', () => {
  const store = createAgentConversationStore({ maxSessions: 10, maxMessages: 20 });
  const source = { userId: USER, channelId: 'source-chat' };
  store.append({ ...source, role: 'user', content: 'We were discussing cheese.' });
  store.append({ ...source, role: 'assistant', content: 'Aged cheddar is interesting.' });
  assert.equal(store.rename(source, 'Cheese discussion').title, 'Cheese discussion');
  const continued = store.fork(source, 'continued-chat', 'Cheese discussion — continued');
  assert.equal(continued.parentSessionId, 'source-chat');
  assert.deepEqual(continued.messages.map(item => item.content), ['We were discussing cheese.', 'Aged cheddar is interesting.']);
  store.append({ userId: USER, channelId: 'continued-chat', role: 'user', content: 'Compare gouda.' });
  assert.equal(store.get(source).length, 2);
  assert.equal(store.get({ userId: USER, channelId: 'continued-chat' }).length, 3);
});

test('conversation archive preserves old sessions instead of evicting them at capacity', () => {
  const store = createAgentConversationStore({ maxSessions: 2 });
  store.append({ userId: USER, channelId: 'first', content: 'first chat' });
  store.append({ userId: USER, channelId: 'second', content: 'second chat' });
  assert.throws(() => store.append({ userId: USER, channelId: 'third', content: 'third chat' }), /Existing conversations were preserved/);
  assert.equal(store.get({ userId: USER, channelId: 'first' })[0].content, 'first chat');
  assert.equal(store.get({ userId: USER, channelId: 'second' })[0].content, 'second chat');
});

test('corrupt primary conversation archive is recovered from the last verified backup', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-conversation-recovery-'));
  const storagePath = path.join(root, 'agent-conversations.json');
  const scope = { userId: USER, channelId: 'recoverable-chat' };
  try {
    const first = createAgentConversationStore({ storagePath });
    first.append({ ...scope, role: 'user', content: 'first durable message' });
    first.append({ ...scope, role: 'assistant', content: 'second durable message' });
    fs.writeFileSync(storagePath, '{ damaged primary archive');
    const recovered = createAgentConversationStore({ storagePath });
    assert.deepEqual(recovered.get(scope).map(item => item.content), ['first durable message']);
    assert.equal(recovered.getStatus().recoveredFromBackup, true);
    assert.doesNotThrow(() => JSON.parse(fs.readFileSync(storagePath, 'utf8')));
    assert.equal(fs.existsSync(storagePath + '.bak'), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('unrecoverable conversation archive fails closed without overwriting either copy', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-conversation-fail-closed-'));
  const storagePath = path.join(root, 'agent-conversations.json');
  try {
    fs.writeFileSync(storagePath, '{ damaged primary');
    fs.writeFileSync(storagePath + '.bak', '{ damaged backup');
    assert.throws(() => createAgentConversationStore({ storagePath }), /refusing to start with an empty conversation list/);
    assert.equal(fs.readFileSync(storagePath, 'utf8'), '{ damaged primary');
    assert.equal(fs.readFileSync(storagePath + '.bak', 'utf8'), '{ damaged backup');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('cross-session retrieval stays within the same user and server and excludes the active chat', () => {
  const store = createAgentConversationStore({ maxSessions: 10, maxMessages: 20 });
  store.append({ userId: USER, channelId: 'active-chat', role: 'user', content: 'We are now discussing a different topic.' });
  store.append({ userId: USER, channelId: 'old-chat', role: 'user', content: 'Veyr prince is the imperial heir.' });
  store.append({ userId: '32345678901234567', channelId: 'private-chat', role: 'user', content: 'Veyr secret belonging to another user.' });
  store.append({ userId: USER, guildId: GUILD, channelId: 'server-chat', role: 'user', content: 'Veyr server-only discussion.' });
  const found = store.searchMessages({ userId: USER, guildId: null, excludeChannelId: 'active-chat', query: 'Veyr prince', limit: 10 });
  assert.equal(found.length, 1);
  assert.equal(found[0].sessionId, 'old-chat');
  assert.match(found[0].content, /imperial heir/);
});

test('conversation archive creates its first verified backup on the first save', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-conversation-first-backup-'));
  const storagePath = path.join(root, 'agent-conversations.json');
  try {
    const store = createAgentConversationStore({ storagePath });
    store.append({ userId: USER, channelId: 'first-save', role: 'user', content: 'first saved message' });
    assert.equal(fs.existsSync(storagePath + '.bak'), true);
    assert.deepEqual(JSON.parse(fs.readFileSync(storagePath + '.bak', 'utf8')).sessions[0].messages[0].content, 'first saved message');
    assert.equal(store.getStatus().backupPath, storagePath + '.bak');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('startup bootstraps a recovery copy for a legacy conversation archive', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-conversation-legacy-backup-'));
  const storagePath = path.join(root, 'agent-conversations.json');
  const scope = { userId: USER, channelId: 'legacy-chat' };
  try {
    const first = createAgentConversationStore({ storagePath });
    first.append({ ...scope, role: 'user', content: 'legacy archive message' });
    fs.unlinkSync(storagePath + '.bak');
    const restarted = createAgentConversationStore({ storagePath });
    assert.equal(fs.existsSync(storagePath + '.bak'), true);
    assert.deepEqual(restarted.get(scope).map(item => item.content), ['legacy archive message']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
