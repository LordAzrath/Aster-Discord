'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Architect 1 model status is available without a profile-switch command', () => {
  const map = JSON.parse(read('scripts/aster-command-map.json'));
  const model = map.commands.find(item => item.command === 'model');
  assert.ok(model);
  assert.ok(model.orientations.includes('model info'));
  assert.equal(map.commands.some(item => item.command === 'model-switch'), false);
  const runner = read('scripts/aster-command.js');
  assert.match(runner, /aster-model-profile\\.js'[\\s\\S]*'show'/);
  assert.doesNotMatch(runner, /case 'model-switch'/);
});

test('Termux shortcut installer exposes only the Model status widget', () => {
  const installer = read('scripts/install-termux-shortcuts.sh');
  assert.match(installer, /write_shortcut "Model" Model/);
  assert.doesNotMatch(installer, /write_shortcut \\"Model Switch\\"/);
  assert.match(installer, /rm -f \\"\\$SHORTCUTS\\/App Update\\" \\"\\$SHORTCUTS\\/Model Switch\\"/);
  const script = read('scripts/aster-model-profile.js');
  assert.match(script, /Architect 1 is the only available profile/);
  assert.match(script, /free-only OpenRouter inference/);
  assert.doesNotMatch(script, /Architect 2|paid|switch/);
});
