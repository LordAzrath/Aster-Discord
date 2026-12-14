'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createSocialAwareness } = require('../src/services/social-awareness');

const GUILD = '12345678901234567';
const USER = '22345678901234567';
const CHANNEL = '32345678901234567';

test('presence awareness stores only bounded status and activity metadata in memory', () => {
  let now = 1000;
  const awareness = createSocialAwareness({ now: () => now, ttlMs: 5000 });
  assert.equal(awareness.recordPresence(GUILD, { userId: USER, status: 'online', activities: [{ name: 'Game', type: 0, state: 'private state' }] }), true);
  assert.equal(awareness.recordPresence(GUILD, { userId: USER, status: 'online', activities: [{ name: 'Game', type: 0 }] }), false);
  const result = awareness.getGuildAwareness(GUILD);
  assert.equal(result.presenceCount, 1);
  assert.equal(result.members[0].activities[0].name, 'Game');
  assert.equal('state' in result.members[0].activities[0], false);
  assert.match(result.privacy, /in memory only/);
  assert.equal(awareness.removeMember(GUILD, USER), true);
  assert.equal(awareness.getGuildAwareness(GUILD).presenceCount, 0);
  assert.equal(awareness.removeMember(GUILD, USER), false);
  awareness.recordPresence(GUILD, { userId: USER, status: 'online' });
  now += 6000;
  assert.equal(awareness.getGuildAwareness(GUILD).presenceCount, 0);
});

test('typing signals contain no content and expire quickly', () => {
  let now = 1000;
  const awareness = createSocialAwareness({ now: () => now, typingTtlMs: 10000 });
  assert.equal(awareness.recordTyping(GUILD, CHANNEL, USER), true);
  const result = awareness.getGuildAwareness(GUILD);
  assert.equal(result.recentTypingCount, 1);
  assert.equal(JSON.stringify(result).includes('"content"'), false);
  now += 11000;
  assert.equal(awareness.getGuildAwareness(GUILD).recentTypingCount, 0);
});

test('social awareness rejects invalid identifiers and bounds output size', () => {
  const awareness = createSocialAwareness({ maxMembers: 2, maxTyping: 2 });
  assert.equal(awareness.recordPresence('bad', { userId: USER, status: 'online' }), false);
  assert.throws(() => awareness.getGuildAwareness('bad'), /valid Discord server ID/);
  for (let n = 1; n <= 3; n++) awareness.recordPresence(GUILD, { userId: String(10000000000000000 + n), status: 'idle' });
  assert.equal(awareness.getStatus().presenceRecords, 2);
});
