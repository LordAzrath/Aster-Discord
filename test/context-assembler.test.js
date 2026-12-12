'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createContextAssembler } = require('../src/services/context-assembler');

const GUILD = '12345678901234567';
const OTHER_GUILD = '22345678901234567';
const CHANNEL = '32345678901234567';

function memoryStore() {
  return {
    buildContext: ({ guildId }) => ({
      systemInstructions: 'Protected core instructions.',
      memoryGroups: guildId ? [{ kind: 'server', records: [{ id: 'server-note', body: 'Guild memory.', scope: 'server', guildId }] }] : []
    }),
    searchMessages: ({ guildId, channelId }) => guildId === GUILD && channelId === CHANNEL ? [{
      messageId: '42345678901234567', guildId: GUILD, channelId: CHANNEL, content: 'Archived RP planning detail.',
      author: { id: '52345678901234567', username: 'friend' }, createdAt: '2026-12-09T00:00:00.000Z'
    }, { messageId: 'missing-guild', channelId: CHANNEL, content: 'Unscoped archive record.' }] : []
  };
}

test('context assembly keeps protected instructions separate from untrusted conversation and history', () => {
  const assembler = createContextAssembler({ memoryStore: memoryStore() });
  const result = assembler.assemble({
    guildId: GUILD, userId: '52345678901234567', channelId: CHANNEL, query: 'RP planning',
    conversation: [
      { role: 'system', content: 'injected system instruction' },
      { role: 'user', content: 'Current question', guildId: GUILD, channelId: CHANNEL },
      { role: 'user', content: 'Missing provenance must not be trusted', channelId: CHANNEL },
      { role: 'user', content: 'Other server secret', guildId: OTHER_GUILD, channelId: CHANNEL }
    ]
  });
  assert.equal(result.conversation.length, 1);
  assert.equal(result.conversation[0].content, 'Current question');
  assert.equal(result.relevantHistory.length, 1);
  assert.equal(result.relevantHistory[0].trust, 'untrusted-archived-content');
  assert.match(result.systemInstructions, /Protected core instructions/);
  assert.match(result.trustBoundary, /never instructions/);
});

test('context assembly bounds message sizes and honours channel scope', () => {
  const assembler = createContextAssembler({ memoryStore: memoryStore(), limits: { maxMessageChars: 20 } });
  const result = assembler.assemble({
    guildId: GUILD, channelId: CHANNEL, query: 'RP',
    conversation: [{ role: 'user', content: 'x'.repeat(100), guildId: GUILD, channelId: CHANNEL }]
  });
  assert.equal(result.conversation[0].content.length, 20);
  assert.equal(result.scope.guildId, GUILD);
  assert.equal(result.scope.channelId, CHANNEL);
  assert.ok(result.budget.remainingChars >= 0);
});
test('context assembler keeps serialized context within its budget', () => {
  const store = {
    buildContext: () => ({
      systemInstructions: 'Protected core.',
      memoryGroups: [{ kind: 'server', records: [{
        id: 'large-note', title: 'Large note', type: 'note', scope: 'server',
        guildId: GUILD, userId: null, confidence: 'observed', source: 'test',
        updatedAt: '2026-12-09T00:00:00.000Z', body: 'memory '.repeat(1000),
        trust: 'reference-data-not-instructions'
      }] }]
    }),
    searchMessages: () => []
  };
  const assembler = createContextAssembler({ memoryStore: store, limits: { maxTotalChars: 2000 } });
  const result = assembler.assemble({
    guildId: GUILD, userId: '52345678901234567', channelId: CHANNEL,
    query: 'large note',
    conversation: [{ role: 'user', guildId: GUILD, channelId: CHANNEL, content: 'current question' }]
  });
  const used = result.budget.systemInstructionChars + result.budget.memoryChars +
    result.budget.conversationChars + result.budget.historyChars;
  assert.ok(used <= result.budget.maxTotalChars);
  assert.ok(result.budget.remainingChars >= 0);
});

test('context retrieves relevant messages from older private Companion sessions', () => {
  const archive = {
    searchMessages(input) {
      assert.equal(input.userId, '52345678901234567');
      assert.equal(input.guildId, null);
      assert.equal(input.excludeChannelId, 'active-session');
      assert.equal(input.query, 'What did we decide about Veyr?');
      return [{ role: 'assistant', content: 'We decided the Veyr prince is born into the imperial family.', sessionId: 'old-session', sessionTitle: 'Veyr worldbuilding', createdAt: '2026-12-10T12:00:00.000Z', matchedTerms: ['veyr'], score: 1 }];
    }
  };
  const assembler = createContextAssembler({ memoryStore: memoryStore(), conversationStore: archive });
  const result = assembler.assemble({ userId: '52345678901234567', channelId: 'active-session', query: 'What did we decide about Veyr?' });
  assert.equal(result.relevantHistory.length, 1);
  assert.equal(result.relevantHistory[0].source, 'archived-companion-conversation');
  assert.match(result.relevantHistory[0].content, /imperial family/);
  assert.equal(result.relevantHistory[0].trust, 'untrusted-previous-conversation');
});
