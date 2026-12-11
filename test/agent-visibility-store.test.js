'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAgentVisibilityStore } = require('../src/services/agent-visibility-store');

test('protected Core and identity instructions cannot be hidden', () => {
  const store = createAgentVisibilityStore();
  const source = {
    coreInstructions: 'CORE LAYER',
    identityInstructions: 'SUPPLEMENTAL LAYER',
    memoryGroups: [], conversation: [], relevantHistory: []
  };
  assert.throws(() => store.hide('core'), /protected/);
  assert.throws(() => store.hide('instructions'), /protected/);
  assert.throws(() => store.hideFolder('Core'), /protected/);
  assert.equal(store.apply(source).systemInstructions, 'CORE LAYER\n\nSUPPLEMENTAL LAYER');
  assert.deepEqual(store.getStatus().protected, ['instructions', 'core']);
});

test('Hide and Show settings persist and never delete the hidden content', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-agent-visibility-'));
  const storagePath = path.join(root, 'agent-visibility.json');
  try {
    const store = createAgentVisibilityStore({ storagePath });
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
    assert.equal(context.systemInstructions, 'Protected instructions');
    assert.deepEqual(context.memoryGroups, []);
    assert.deepEqual(context.relevantHistory, []);
    assert.deepEqual(context.conversation, []);

    const reopened = createAgentVisibilityStore({ storagePath });
    assert.equal(reopened.getStatus().allHidden, true);
    assert.deepEqual(reopened.getStatus().protected, ['instructions', 'core']);
    reopened.show('memory');
    reopened.show('all');
    assert.equal(reopened.getStatus().allHidden, false);
    assert.deepEqual(reopened.getStatus().hidden, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});


test('folder-level Hide and Show filters only the selected Memory subtree and persists', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-memory-folder-visibility-'));
  const storagePath = path.join(root, 'visibility.json');
  try {
    const store = createAgentVisibilityStore({ storagePath });
    const context = {
      coreInstructions: 'CORE FILE CONTENT',
      identityInstructions: 'SUPPLEMENTAL INSTRUCTIONS',
      memoryGroups: [
        { kind: 'server', records: [{ id: 's1', scope: 'server', guildId: '12345678901234567', body: 'server one' }, { id: 's2', scope: 'server', guildId: '22345678901234567', body: 'server two' }] },
        { kind: 'global-user', records: [{ id: 'u1', scope: 'user', userId: '32345678901234567', body: 'user memory' }] },
        { kind: 'general', records: [{ id: 'm1', scope: 'misc', body: 'misc memory' }] }
      ],
      relevantHistory: [{ content: 'archived event' }],
      conversation: []
    };
    store.hideFolder('Servers/12345678901234567');
    let filtered = store.apply(context);
    assert.deepEqual(filtered.memoryGroups.find(group => group.kind === 'server').records.map(item => item.id), ['s2']);
    assert.equal(filtered.memoryGroups.find(group => group.kind === 'general').records[0].id, 'm1');

    store.hideFolder('Misc');
    store.hideFolder('Archive');
    filtered = store.apply(context);
    assert.ok(!filtered.memoryGroups.some(group => group.kind === 'general'));
    assert.deepEqual(filtered.relevantHistory, []);

    const reopened = createAgentVisibilityStore({ storagePath });
    assert.deepEqual(reopened.getStatus().hiddenFolders, ['Archive', 'Misc', 'Servers/12345678901234567']);
    reopened.showFolder('Misc');
    assert.ok(reopened.apply(context).memoryGroups.some(group => group.kind === 'general'));
    assert.equal(fs.existsSync(storagePath), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});


test('Show Memory and Show History restore their complete folder trees after Hide All', () => {
  const store = createAgentVisibilityStore();
  store.hide('all');
  assert.equal(store.getStatus().allHidden, true);
  assert.ok(store.getStatus().hiddenFolders.includes('Servers'));
  assert.ok(store.getStatus().hiddenFolders.includes('Archive'));

  store.show('memory');
  assert.equal(store.getStatus().hidden.includes('memory'), false);
  assert.ok(!store.getStatus().hiddenFolders.some(folder => ['Core', 'Servers', 'Users', 'Misc'].some(root => folder === root || folder.startsWith(root + '/'))));
  assert.equal(store.getStatus().hidden.includes('history'), true);

  store.show('history');
  assert.equal(store.getStatus().hidden.includes('history'), false);
  assert.ok(!store.getStatus().hiddenFolders.some(folder => folder === 'Archive' || folder.startsWith('Archive/')));
  assert.equal(store.getStatus().hidden.includes('instructions'), false);
  assert.ok(store.getStatus().visible.includes('instructions'));
  assert.ok(!store.getStatus().hiddenFolders.includes('Core'));
});
