'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyIncomingMessage } = require('../src/services/message-event-router');

const base = {
  ready: true,
  authorIsBot: false,
  isDirectMessage: false,
  authorId: 'user-1',
  guildId: 'allowed-guild',
  authorisedUserIds: ['user-1'],
  allowedGuildIds: ['allowed-guild']
};

test('message router accepts any non-bot direct message as an alert', () => {
  assert.deepEqual(classifyIncomingMessage({ ...base, isDirectMessage: true }), {
    accepted: true, alert: true, category: 'direct-message', reason: 'authorised-direct-message'
  });
});

test('message router rejects bot messages but accepts members across joined servers', () => {
  assert.equal(classifyIncomingMessage({ ...base, isDirectMessage: true, authorId: 'other' }).accepted, true);
  assert.equal(classifyIncomingMessage({ ...base, authorIsBot: true }).reason, 'bot-message');
  assert.deepEqual(classifyIncomingMessage({ ...base, guildId: 'other-guild' }), { accepted: true, alert: false, category: 'message', reason: 'message-not-addressed-to-aster' });
  assert.equal(classifyIncomingMessage({ ...base, ready: false }).reason, 'gateway-not-ready');
});

test('message router alerts on mentions and replies but not ordinary channel messages', () => {
  assert.equal(classifyIncomingMessage({ ...base, isMention: true }).category, 'mention');
  assert.equal(classifyIncomingMessage({ ...base, isReplyToAster: true }).category, 'reply');
  assert.equal(classifyIncomingMessage({ ...base, isMention: true, isReplyToAster: true }).reason, 'mention-and-reply');
  assert.deepEqual(classifyIncomingMessage(base), {
    accepted: true, alert: false, category: 'message', reason: 'message-not-addressed-to-aster'
  });
});


test('message router recognises the Aster text prefix as an addressed message', () => {
  assert.deepEqual(classifyIncomingMessage({ ...base, hasAsterPrefix: true }), {
    accepted: true, alert: true, category: 'prefix', reason: 'aster-prefix'
  });
});
