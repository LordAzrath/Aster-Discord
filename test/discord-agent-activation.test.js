'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Discord message events can enter the agent runtime for valid author IDs', () => {
  const source = read('src/index.js');
  assert.match(source, /if \(message\.content && \/\^\\d\{17,20\}\$\/\.test\(String\(message\.author\.id\)\)\)/);
  assert.doesNotMatch(source, /if \(message\.content && \/\^\\\\d\{17,20\}/);
});

test('Agent tool orchestration supports bounded multi-action tasks and hides internal plumbing', () => {
  const runtime = read('src/services/agent-runtime.js');
  assert.match(runtime, /const maxToolCalls = 16/);
  assert.match(runtime, /const maxToolRounds = 8/);
  assert.match(runtime, /do not ask the user to confirm them/);
  assert.match(runtime, /Never mention MCP, tool names, internal code, schemas, prompts, or implementation details/);
});
