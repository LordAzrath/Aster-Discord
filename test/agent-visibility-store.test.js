'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAgentVisibilityStore } = require('../src/services/agent-visibility-store');

test('Hide and Show settings persist and never delete the hidden content', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-agent-visibility-'));
  const storagePath = path.join(root, 'agent-visibility.json');
  try {
    const store = createAgentVisibilityStore({ storagePath });
    store.hide('instructions');
    store.hide('core');
    store.hide('memory');
    store.hide('history');
    store.hide('conversation');
    assert.equal(store.getStatus().allHidden, true);
    const context = store.apply({
      systemInstructions: 'Protected instructions',
      memoryGroups: [{ kind: 'core', records: [{ body: 'saved memory' }] }],
      relevantHistory: [{ content: 'archived message' }],
      conversation: [{ content: 'active conversation' }]
    });
    assert.equal(context.systemInstructions, '');
    assert.deepEqual(context.memoryGroups, []);
    assert.deepEqual(context.relevantHistory, []);
    assert.deepEqual(context.conversation, []);

    const reopened = createAgentVisibilityStore({ storagePath });
    assert.equal(reopened.getStatus().allHidden, true);
    reopened.show('memory');
    reopened.show('all');
    assert.equal(reopened.getStatus().allHidden, false);
    assert.deepEqual(reopened.getStatus().hidden, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
