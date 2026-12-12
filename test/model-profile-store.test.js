'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createModelProfileStore } = require('../src/services/model-profile-store');

test('model profile defaults to Architect 1 and persists an explicit switch to Architect 2', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-model-profile-'));
  const filePath = path.join(root, 'model-profile.json');
  try {
    const store = createModelProfileStore({ storagePath: filePath });
    assert.equal(store.get().profileId, 'architect1');
    assert.equal(store.get().profile.name, 'Architect 1');
    assert.equal(store.set('architect2').profileId, 'architect2');
    const restarted = createModelProfileStore({ storagePath: filePath });
    assert.equal(restarted.get().profile.name, 'Architect 2');
    assert.throws(() => restarted.set('unknown'), /Unknown model profile/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('corrupt model profile settings fail closed instead of silently changing the selected profile', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-model-profile-corrupt-'));
  const filePath = path.join(root, 'model-profile.json');
  try {
    fs.writeFileSync(filePath, '{not-json');
    const store = createModelProfileStore({ storagePath: filePath });
    assert.throws(() => store.get(), /invalid JSON/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
