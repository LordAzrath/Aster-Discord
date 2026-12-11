'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAgentRuntime } = require('../src/services/agent-runtime');

const OWNER = '12345678901234567';
const contextAssembler = { assemble: () => ({ systemInstructions: 'core', memoryGroups: [], conversation: [], relevantHistory: [], scope: {}, query: 'hello', trustBoundary: 'untrusted' }) };

test('agent runtime prepares context without making model calls while disabled', async () => {
  let calls = 0;
  const router = { select: () => ({ providerId: 'provider', modelId: 'model', model: { id: 'model' }, adapter: { async generate() { calls++; return { text: 'hello' }; } } }) };
  const runtime = createAgentRuntime({ contextAssembler, router, ownerUserIds: [OWNER] });
  const prepared = runtime.prepare({ query: 'hello' });
  assert.equal(prepared.systemInstructions, 'core');
  assert.equal((await runtime.respond({ message: 'hello' })).status, 'disabled');
  assert.equal(calls, 0);
  assert.equal(runtime.getStatus().modelCallsEnabled, false);
});


test('agent runtime uses the incoming message as the context retrieval query', () => {
  let assembled = null;
  const runtime = createAgentRuntime({
    ownerUserIds: [OWNER],
    contextAssembler: { assemble(input) { assembled = input; return { systemInstructions: 'core', memoryGroups: [], conversation: [], relevantHistory: [], scope: {}, query: input.query }; } }
  });
  runtime.prepare({ message: 'Find my earlier RP planning notes' });
  assert.equal(assembled.query, 'Find my earlier RP planning notes');
});

test('agent runtime cannot be enabled without authenticated owner authority', () => {
  const runtime = createAgentRuntime({ contextAssembler, ownerUserIds: [OWNER] });
  assert.throws(() => runtime.setEnabled(true), /authenticated configured owner/);
  assert.throws(() => runtime.setEnabled(true, { actorId: '22345678901234567' }), /authenticated configured owner/);
  assert.equal(runtime.setEnabled(true, { actorId: OWNER }).enabled, true);
  assert.equal(runtime.getStatus().modelCallsEnabled, false);
});

test('enabled runtime calls the selected adapter and bounds output', async () => {
  let received = null;
  const runtime = createAgentRuntime({
    maxOutputChars: 100, ownerUserIds: [OWNER], contextAssembler,
    router: { select: () => ({ providerId: 'free-provider', modelId: 'free-model', model: { id: 'free-model' }, adapter: { async generate(input) { received = input; return { text: 'response' }; } } }) }
  });
  runtime.setEnabled(true, { actorId: OWNER });
  const result = await runtime.respond({ message: 'hello' });
  assert.equal(result.text, 'response');
  assert.equal(result.provider, 'free-provider');
  assert.equal(received.model, 'free-model');
  assert.equal(received.messages[0].role, 'system');
  assert.match(received.messages[0].content, /You are Aster/);
  assert.match(received.messages[0].content, /core/);
  assert.doesNotMatch(received.messages[0].content, /Flash|Specialist|Companion|Fallback|OpenRouter|model routing/i);
  assert.deepEqual(received.tools, []);
});

test('agent runtime retries once through the free fallback and reports total failure', async () => {
  let firstCalls = 0;
  let fallbackCalls = 0;
  const selection = (providerId, generate) => ({ providerId, modelId: providerId + '-model', model: { id: providerId + '-model' }, adapter: { generate } });
  const router = { selectCandidates: () => [
    selection('primary', async () => { firstCalls++; throw Object.assign(new Error('private detail'), { code: 'RATE_LIMIT' }); }),
    selection('fallback', async () => { fallbackCalls++; return { text: 'fallback answer' }; })
  ] };
  const runtime = createAgentRuntime({ contextAssembler, router, ownerUserIds: [OWNER] });
  runtime.setEnabled(true, { actorId: OWNER });
  const result = await runtime.respond({ message: 'hello' });
  assert.equal(result.status, 'complete');
  assert.equal(result.provider, 'fallback');
  assert.equal(result.attempts, 2);
  assert.equal(firstCalls, 1);
  assert.equal(fallbackCalls, 1);

  const failing = createAgentRuntime({
    contextAssembler, ownerUserIds: [OWNER],
    router: { selectCandidates: () => [
      selection('primary', async () => { throw new Error('secret error detail'); }),
      selection('fallback', async () => { throw new Error('another secret detail'); })
    ] }
  });
  failing.setEnabled(true, { actorId: OWNER });
  const failed = await failing.respond({ message: 'hello' });
  assert.equal(failed.status, 'failed');
  assert.equal(failed.attempts, 2);
  assert.equal(JSON.stringify(failed).includes('secret error detail'), false);
});

test('agent runtime exposes task templates and owner-approved retry delegation without enabling AI', () => {
  const created = [];
  const taskStore = {
    createTask(input) { created.push(input); return { id: 'task-1', ...input }; },
    retryStep(id, stepId, options) { return { id, stepId, options }; }
  };
  const runtime = createAgentRuntime({ contextAssembler, taskStore });
  assert.equal(runtime.getStatus().modelCallsEnabled, false);
  assert.ok(runtime.listTaskTemplates().some(item => item.id === 'release-validation'));
  const task = runtime.createTaskFromTemplate('memory-review', { title: 'Review Memory' });
  assert.equal(task.title, 'Review Memory');
  assert.equal(created[0].source, 'template:memory-review');
  assert.equal(runtime.retryTaskStep('task-1', 'step-1', { approved: true }).options.approved, true);
});


test('agent runtime uses bounded read-only MCP tools without exposing internal routing to the model', async () => {
  const executions = [];
  let call = 0;
  const toolRegistry = {
    list: ({ risk } = {}) => risk === 'read-only' ? [{
      name: 'memory.search',
      description: 'Search one allowlisted server Memory catalogue.',
      inputSchema: { type: 'object', additionalProperties: false, required: ['guildId', 'query'], properties: { guildId: { type: 'string' }, query: { type: 'string' } } }
    }] : [],
    async execute(name, args, context) {
      executions.push({ name, args, context });
      return { tool: name, result: [{ title: 'Relevant record' }] };
    }
  };
  const router = {
    select: () => ({
      providerId: 'free-provider',
      modelId: 'tool-model',
      model: { id: 'tool-model', capabilities: ['tool-orchestration'] },
      adapter: {
        async generate(input) {
          call++;
          if (call === 1) {
            assert.equal(input.tools.length, 1);
            assert.equal(input.tools[0].function.name, 'aster_memory_search');
            return { text: '', toolCalls: [{ id: 'call-1', name: 'aster_memory_search', arguments: JSON.stringify({ guildId: '12345678901234567', query: 'project notes' }) }] };
          }
          assert.ok(input.messages.some((item) => item.role === 'tool' && item.tool_call_id === 'call-1'));
          return { text: 'I found the relevant record.', toolCalls: [] };
        }
      }
    })
  };
  const runtime = createAgentRuntime({ contextAssembler, router, toolRegistry, ownerUserIds: [OWNER] });
  runtime.setEnabled(true, { actorId: OWNER });
  const result = await runtime.respond({ message: 'Search my server Memory for project notes.', userId: OWNER, guildId: '12345678901234567' });
  assert.equal(result.status, 'complete');
  assert.equal(result.text, 'I found the relevant record.');
  assert.equal(result.toolCalls, 1);
  assert.equal(executions.length, 1);
  assert.equal(executions[0].name, 'memory.search');
  assert.equal(executions[0].context.scope, 'owner');
});

test('agent runtime blocks read-only MCP tool calls that cross the current server scope', async () => {
  let executed = false;
  const toolRegistry = {
    list: () => [{
      name: 'memory.search', description: 'Search server Memory.',
      inputSchema: { type: 'object', additionalProperties: false, required: ['guildId', 'query'], properties: { guildId: { type: 'string' }, query: { type: 'string' } } }
    }],
    async execute() { executed = true; return {}; }
  };
  let call = 0;
  const router = { select: () => ({
    providerId: 'free-provider', modelId: 'tool-model', model: { id: 'tool-model', capabilities: ['tool-calling'] },
    adapter: { async generate(input) {
      call++;
      if (call === 1) return { text: '', toolCalls: [{ id: 'call-1', name: 'aster_memory_search', arguments: JSON.stringify({ guildId: '22345678901234567', query: 'other server' }) }] };
      assert.match(input.messages.find((item) => item.role === 'tool').content, /different Discord server/);
      return { text: 'I cannot access that other server.', toolCalls: [] };
    } }
  }) };
  const runtime = createAgentRuntime({ contextAssembler, router, toolRegistry, ownerUserIds: [OWNER] });
  runtime.setEnabled(true, { actorId: OWNER });
  const result = await runtime.respond({ message: 'Search another server.', userId: OWNER, guildId: '12345678901234567' });
  assert.equal(result.status, 'complete');
  assert.equal(executed, false);
});

test('task reflections require owner authority and terminal task status', () => {
  const notes = [];
  const taskStore = {
    createTask(input) { return input; },
    getTask() { return { id: 'task-1', title: 'Audit', status: 'completed' }; }
  };
  const thoughtArchive = { recordTaskNote(content, options) { notes.push({ content, options }); } };
  const runtime = createAgentRuntime({ contextAssembler, ownerUserIds: [OWNER], taskStore, thoughtArchive });
  assert.throws(() => runtime.recordTaskReflection('task-1', { outcome: 'Done' }), /authenticated configured owner/);
  const result = runtime.recordTaskReflection('task-1', { outcome: 'Done', learned: 'Check permissions first.' }, { actorId: OWNER });
  assert.equal(result.saved, true);
  assert.match(notes[0].content, /Check permissions first/);
  assert.throws(() => runtime.recordTaskReflection('task-1', { improvement: 'More checks' }, { actorId: '22345678901234567' }), /authenticated configured owner/);
});
