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
  assert.match(runtime, /const maxToolCalls = 48/);
  assert.match(runtime, /const maxToolRounds = 16/);
  assert.match(runtime, /execute autonomously without owner approval prompts/);
  assert.match(runtime, /new Set\(\['aster_timeout_member','aster_request_moderation'/);
  assert.match(runtime, /Never mention MCP, tool names, internal code, schemas, prompts, or implementation details/);
});

test('passive thinking is connected to the consent-gated free provider and exposed in runtime status', () => {
  const index = read('src/index.js');
  const api = read('src/api-server.js');
  assert.match(index, /idleThoughtScheduler\.setGenerator\(async/);
  assert.match(index, /idleThoughtScheduler\.setEnabled\(true, \{ actorId: config\.ownerUserIds\[0\] \}\)/);
  assert.match(index, /config\.aiExternalProcessingEnabled/);
  assert.match(index, /intervalMs: 30 \* 60 \* 1000/);
  assert.match(api, /passiveThinking: idleThoughtScheduler\?\.getStatus/);
});

test('Discord event handler responds to addressed messages while the bot process is running', () => {
  const index = read('src/index.js');
  assert.match(index, /client\.on\(Events\.MessageCreate, async \(message\) =>/);
  assert.match(index, /const response = await agentRuntime\.respond\(/);
  assert.match(index, /message\.channel\.send\(\{ content: output\.slice/);
  assert.match(index, /idleThoughtScheduler\.notifyActivity\(\)/);
});


test('passive activity can use live Discord actions and append follow-ups to the latest Companion session', () => {
  const index = read('src/index.js');
  const runtime = read('src/services/agent-runtime.js');
  assert.match(index, /async function runPassiveActivity/);
  assert.match(index, /passiveActivityTimer/);
  assert.match(index, /taskType: 'passive-activity'/);
  assert.match(index, /source: 'passive-activity'/);
  assert.match(index, /eventEngine\.publish\(\{ source: 'companion', category: 'companion'/);
  assert.match(runtime, /const passiveActivity = input.taskType === 'passive-activity'/);
  assert.match(runtime, /AUTONOMOUS PASSIVE ACTIVITY/);
});


test('long Companion tasks have aligned provider and MCP request timeouts', () => {
  assert.match(read('src/services/openrouter-adapter.js'), /timeoutMs = 120000/);
  assert.match(read('src/services/mcp-agent-client.js'), /requestTimeoutMs = 120000/);
  assert.match(read('src/services/mcp-api-client.js'), /DEFAULT_TIMEOUT_MS = 120000/);
  assert.match(read('src/services/openrouter-adapter.js'), /item\.content\.slice\(0, 48000\)/);
  assert.match(read('src/services/openrouter-adapter.js'), /totalChars > 180000/);
});
