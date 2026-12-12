'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createModelProfileStore } = require('../src/services/model-profile-store');

test('Architect 1 is the only selectable model profile', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-model-profile-'));
  const filePath = path.join(root, 'model-profile.json');
  try {
    const store = createModelProfileStore({ storagePath: filePath });
    assert.equal(store.get().profileId, 'architect1');
    assert.equal(store.get().profile.name, 'Architect 1');
    assert.equal(store.set('architect1').profileId, 'architect1');
    assert.throws(() => store.set('architect2'), /Architect 1 is the only available model profile/);
    assert.throws(() => store.set('unknown'), /Unknown model profile/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('legacy paid-profile selection is safely normalised to Architect 1', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-model-profile-legacy-'));
  const filePath = path.join(root, 'model-profile.json');
  try {
    fs.writeFileSync(filePath, JSON.stringify({ version: 1, profileId: 'architect2', updatedAt: '2026-12-12T00:00:00.000Z' }));
    const store = createModelProfileStore({ storagePath: filePath });
    assert.equal(store.get().profileId, 'architect1');
    assert.equal(store.get().profile.name, 'Architect 1');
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
