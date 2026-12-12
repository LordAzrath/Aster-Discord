'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Model and Model Switch are registered as standalone and Aster-prefixed commands', () => {
  const map = JSON.parse(read('scripts/aster-command-map.json'));
  const model = map.commands.find(item => item.command === 'model');
  const toggle = map.commands.find(item => item.command === 'model-switch');
  assert.ok(model && toggle);
  assert.ok(model.orientations.includes('model info'));
  assert.ok(toggle.orientations.includes('switch model'));
  const runner = read('scripts/aster-command.js');
  assert.match(runner, /case 'model':[\s\S]*aster-model-profile\.js'[\s\S]*'show'/);
  assert.match(runner, /case 'model-switch':[\s\S]*aster-model-profile\.js'[\s\S]*'switch'[\s\S]*aster-service\.sh'[\s\S]*'restart'/);
});

test('Termux shortcut installer exposes Model and Model Switch widgets', () => {
  const installer = read('scripts/install-termux-shortcuts.sh');
  assert.match(installer, /write_shortcut "Model" Model/);
  assert.match(installer, /write_shortcut "Model Switch" Model Switch/);
  const script = read('scripts/aster-model-profile.js');
  assert.match(script, /const profile = current\.profile/);
  assert.match(script, /profile\.name/);
  assert.match(script, /profile\.roles/);
  assert.match(script, /dailyBudgetUsd/);
  assert.match(script, /monthlyBudgetUsd/);
  assert.match(script, /inputUsdPerMillion/);
  assert.match(script, /outputUsdPerMillion/);
});
