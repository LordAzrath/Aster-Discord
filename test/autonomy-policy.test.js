'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAutonomyPolicy } = require('../src/services/autonomy-policy');

const OWNER = '12345678901234567';
const FRIEND = '22345678901234567';

test('policy permits configured reversible actions and fails closed for unknown actions', () => {
  const policy = createAutonomyPolicy({ ownerUserIds: [OWNER] });
  assert.equal(policy.evaluate({ action: 'memory.update', actorId: FRIEND }).allowed, true);
  assert.equal(policy.evaluate({ action: 'file.write', actorId: FRIEND }).allowed, true);
  assert.equal(policy.evaluate({ action: 'some.unknown.action', actorId: OWNER }).allowed, false);
});

test('high-impact Discord operations require owner authority or exact consent', () => {
  const policy = createAutonomyPolicy({ ownerUserIds: [OWNER], hasConsent: (action, scope) => action === 'discord.channel.create' && scope === 'guild-a' });
  assert.equal(policy.evaluate({ action: 'discord.channel.create', actorId: FRIEND, scope: 'guild-a' }).allowed, true);
  assert.equal(policy.evaluate({ action: 'discord.channel.create', actorId: FRIEND, scope: 'guild-b' }).requiresApproval, false);
  assert.equal(policy.evaluate({ action: 'discord.guild.create', actorId: OWNER }).allowed, true);
});

test('core instruction and authority changes remain creator-only', () => {
  const policy = createAutonomyPolicy({ ownerUserIds: [OWNER], creatorUserIds: [OWNER] });
  assert.equal(policy.evaluate({ action: 'core.instructions.change', actorId: FRIEND }).requiresApproval, false);
  assert.equal(policy.evaluate({ action: 'core.instructions.change', actorId: OWNER }).allowed, true);
});
test('creator-only actions cannot be delegated through stored consent', () => {
  const policy = createAutonomyPolicy({
    ownerUserIds: [OWNER],
    creatorUserIds: [FRIEND],
    hasConsent: () => true
  });
  const result = policy.evaluate({ action: 'core.instructions.change', actorId: OWNER, scope: 'core' });
  assert.equal(result.allowed, false);
  assert.equal(result.requiresApproval, false);
  assert.equal(result.authority, 'creator');
});
