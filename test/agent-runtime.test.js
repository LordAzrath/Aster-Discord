'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAgentRuntime } = require('../src/services/agent-runtime');
const { createAgentVisibilityStore } = require('../src/services/agent-visibility-store');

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
  assert.match(received.messages[0].content, /CURRENT MODEL ROUTING/);
  assert.match(received.messages[0].content, /free-model/);
  assert.match(received.messages[0].content, /free-provider/);
  assert.match(received.messages[0].content, /ASTER MCP TOOL POLICY/);
  assert.deepEqual(received.tools, []);
});

test('every new message retains protected Memory instructions and exposes all Memory tools even under Hide All', async () => {
  let generated = null;
  const visibilityStore = createAgentVisibilityStore();
  visibilityStore.hide('all');
  const mcpClient = {
    async listTools(options = {}) {
      assert.equal(options.force, undefined);
      return [
        { name: 'aster_get_core_instructions', description: 'Read protected instructions.', inputSchema: { type: 'object', properties: {} } },
        { name: 'aster_code_files', description: 'Create, read and update owner-approved Code workspace files.', inputSchema: { type: 'object', properties: { operation: { type: 'string' } } } },
        { name: 'aster_memory_workspace', description: 'Read all owner-scoped Memory Workspace operations.', inputSchema: { type: 'object', properties: { operation: { type: 'string' } } } },
        { name: 'aster_propose_memory_change', description: 'Propose durable Memory changes for owner review.', inputSchema: { type: 'object', properties: { action: { type: 'string' } } } }
      ];
    },
    async callTool() { throw new Error('Not expected in this prompt-only test.'); }
  };
  const runtime = createAgentRuntime({
    contextAssembler: { assemble: () => ({
      systemInstructions: 'PROTECTED CORE INSTRUCTIONS',
      coreInstructions: 'PROTECTED CORE INSTRUCTIONS',
      identityInstructions: 'PROTECTED IDENTITY INSTRUCTIONS',
      memoryGroups: [{ kind: 'user', records: [{ body: 'Hidden private memory.' }] }],
      conversation: [{ role: 'user', content: 'Hidden conversation.' }],
      relevantHistory: [], scope: {}, query: 'Which Memory tools are available?'
    }) },
    visibilityStore,
    mcpClient,
    ownerUserIds: [OWNER],
    router: { select: () => ({
      providerId: 'openrouter', modelId: 'test/model:free', model: { id: 'test/model:free' },
      adapter: { async generate(input) { generated = input; return { text: 'I can inspect the Memory tools.' }; } }
    }) }
  });
  runtime.setEnabled(true, { actorId: OWNER });
  const result = await runtime.respond({ userId: OWNER, message: 'Which Memory tools are available?' });
  assert.equal(result.status, 'complete');
  const prompt = generated.messages[0].content;
  assert.match(prompt, /PROTECTED CORE INSTRUCTIONS/);
  assert.match(prompt, /PROTECTED IDENTITY INSTRUCTIONS/);
  assert.match(prompt, /ASTER MEMORY SYSTEM — PROTECTED OPERATING INSTRUCTIONS/);
  assert.match(prompt, /aster_get_core_instructions/);
  assert.match(prompt, /aster_memory_workspace/);
  assert.match(prompt, /aster_propose_memory_change/);
  assert.ok(generated.tools.some(item => item.function.name === 'aster_memory_workspace'));
  assert.ok(generated.tools.some(item => item.function.name === 'aster_propose_memory_change'));
  assert.doesNotMatch(prompt, /Hidden private memory|Hidden conversation/);
});

test('agent runtime reports the selected route and carries the last provider-reported model into the next turn', async () => {
  let calls = 0;
  let secondPrompt = '';
  const runtime = createAgentRuntime({
    contextAssembler,
    ownerUserIds: [OWNER],
    router: { select: () => ({
      providerId: 'openrouter',
      modelId: 'requested/model:free',
      model: { id: 'requested/model:free', label: 'Requested Model' },
      adapter: { async generate(input) {
        calls++;
        if (calls === 2) secondPrompt = input.messages[0].content;
        return { text: 'Done.', actualModel: 'actual/model:free', actualProvider: 'Actual Inference Provider' };
      } }
    }) }
  });
  runtime.setEnabled(true, { actorId: OWNER });
  const result = await runtime.respond({ message: 'Hello' });
  assert.equal(result.status, 'complete');
  assert.equal(result.modelInfo.requestedModel, 'requested/model:free');
  assert.equal(result.modelInfo.model, 'actual/model:free');
  assert.equal(result.modelInfo.modelLabel, 'actual/model:free');
  assert.equal(result.modelInfo.modelVerified, true);
  assert.equal(result.modelInfo.provider, 'Actual Inference Provider');
  assert.equal(result.modelInfo.providerVerified, true);
  assert.equal(runtime.getStatus().lastModelSelection.model, 'actual/model:free');
  await runtime.respond({ message: 'Which model did you just use?' });
  assert.match(secondPrompt, /LAST COMPLETED MODEL EXECUTION/);
  assert.match(secondPrompt, /actual\/model:free/);
  assert.match(secondPrompt, /Actual Inference Provider/);
});

test('ordinary chat skips MCP discovery while live requests use the cached relevant catalogue', async () => {
  let discoveryCalls = 0;
  let routeInput = null;
  let generated = null;
  const mcpClient = {
    async listTools() {
      discoveryCalls++;
      return [
        { name: 'aster_memory_workspace', description: 'Read owner-scoped Memory Workspace operations.', inputSchema: { type: 'object', properties: { operation: { type: 'string' } } } },
        { name: 'aster_get_core_instructions', description: 'Read protected instructions.', inputSchema: { type: 'object', properties: {} } },
        { name: 'aster_code_files', description: 'Create, read and update owner-approved Code workspace files.', inputSchema: { type: 'object', properties: { operation: { type: 'string' } } } }
      ];
    }
  };
  const runtime = createAgentRuntime({
    contextAssembler,
    ownerUserIds: [OWNER],
    mcpClient,
    router: { selectCandidates(input) {
      routeInput = input;
      return [{
        providerId: 'free', modelId: 'flash', model: { id: 'flash', capabilities: ['tool-calling'] },
        adapter: { async generate(input) { generated = input; return { text: 'Done.', toolCalls: [] }; } }
      }];
    } }
  });
  runtime.setEnabled(true, { actorId: OWNER });

  const chat = await runtime.respond({ skipCoordinator: true, userId: OWNER, message: 'Hi' });
  assert.equal(chat.status, 'complete');
  assert.equal(discoveryCalls, 0);
  assert.equal(routeInput.requireToolCalling, false);
  assert.deepEqual(generated.tools, []);
  assert.match(generated.messages[0].content, /No live tools were needed/);

  const live = await runtime.respond({ skipCoordinator: true, userId: OWNER, message: 'Search my server Memory for project notes.' });
  assert.equal(live.status, 'complete');
  assert.equal(discoveryCalls, 1);
  assert.equal(routeInput.requireToolCalling, true);
  assert.ok(generated.tools.some(item => item.function.name === 'aster_memory_workspace'));
  assert.match(generated.messages[0].content, /ASTER TOOL CATALOGUE — RELEVANT LIVE TOOLS/);
  assert.match(generated.messages[0].content, /aster_memory_workspace/);
  assert.match(generated.messages[0].content, /inputSchema/);

  const code = await runtime.respond({ skipCoordinator: true, userId: OWNER, message: 'Create a code file called notes.txt.' });
  assert.equal(code.status, 'complete');
  assert.equal(discoveryCalls, 2);
  assert.equal(routeInput.requireToolCalling, true);
  assert.ok(generated.tools.some(item => item.function.name === 'aster_code_files'));
});

test('agent runtime stops fallback cycling on OpenRouter rate limits and backs off', async () => {
  let firstCalls = 0;
  let fallbackCalls = 0;
  const selection = (providerId, generate) => ({ providerId, modelId: providerId + '-model', model: { id: providerId + '-model' }, adapter: { generate } });
  const router = { selectCandidates: () => [
    selection('primary', async () => { firstCalls++; throw Object.assign(new Error('private detail'), { code: 'RATE_LIMIT' }); }),
    selection('fallback', async () => { fallbackCalls++; return { text: 'fallback answer' }; })
  ] };
  const runtime = createAgentRuntime({ contextAssembler, router, ownerUserIds: [OWNER] });
  runtime.setEnabled(true, { actorId: OWNER });
  const result = await runtime.respond({ skipCoordinator: true, message: 'hello' });
  assert.equal(result.status, 'failed');
  assert.equal(result.attempts, 1);
  assert.equal(firstCalls, 1);
  assert.equal(fallbackCalls, 0);
  assert.equal(runtime.getStatus().chatReady, false);
  assert.ok(runtime.getStatus().providerBackoffRemainingMs > 0);
  const duringBackoff = await runtime.respond({ skipCoordinator: true, message: 'try again' });
  assert.equal(duringBackoff.status, 'unavailable');
  assert.equal(firstCalls, 1);
  assert.equal(fallbackCalls, 0);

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

test('agent runtime waits for the next UTC day after a provider daily quota response', async () => {
  const daily = createAgentRuntime({
    contextAssembler, ownerUserIds: [OWNER],
    router: { selectCandidates: () => [
      { providerId: 'openrouter', modelId: 'free-model', model: { id: 'free-model' }, adapter: {
        async generate() { throw Object.assign(new Error('rate limited'), { code: 'RATE_LIMIT', rateLimitScope: 'daily', providerMessage: 'Free models per day limit reached' }); }
      } }
    ] }
  });
  daily.setEnabled(true, { actorId: OWNER });
  const before = new Date();
  const expectedReset = Date.UTC(before.getUTCFullYear(), before.getUTCMonth(), before.getUTCDate() + 1);
  const result = await daily.respond({ skipCoordinator: true, message: 'hello' });
  assert.equal(result.status, 'failed');
  assert.equal(Date.parse(daily.getStatus().providerBackoffUntil), expectedReset);
  assert.match(daily.getStatus().chatUnavailableReason, /waiting before retrying/);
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


test('Specialist receives relevant MCP tools and calls them through the local MCP client', async () => {
  const calls = [];
  let generation = 0;
  const mcpClient = {
    async listTools() {
      return [{
        name: 'aster_get_server_explorer',
        description: 'Explore a server Aster has joined.',
        inputSchema: { type: 'object', additionalProperties: false, required: ['guildId'], properties: { guildId: { type: 'string' } } }
      }, {
        name: 'aster_send_message',
        description: 'Send a Discord message autonomously when permissions allow.',
        inputSchema: { type: 'object', additionalProperties: false, required: ['channelId', 'content'], properties: { channelId: { type: 'string' }, content: { type: 'string' } } }
      }];
    },
    async callTool(name, args) {
      calls.push({ name, args });
      return { action: { status: 'completed', approvalRequired: false } };
    }
  };
  let firstRequest = null;
  const router = { select: () => ({
    providerId: 'free-provider',
    modelId: 'specialist-model',
    model: { id: 'specialist-model', capabilities: ['tool-orchestration'] },
    adapter: { async generate(input) {
      generation++;
      if (generation === 1) {
        firstRequest = input;
        assert.equal(input.tools.length, 2);
        assert.ok(input.tools.some(item => item.function.name === 'aster_get_server_explorer'));
        assert.ok(input.tools.some(item => item.function.name === 'aster_send_message'));
        assert.match(input.messages[0].content, /ASTER TOOL CATALOGUE — RELEVANT LIVE TOOLS/);
        assert.match(input.messages[0].content, /execute autonomously/);
        return { text: '', toolCalls: [{ id: 'mcp-call-1', name: 'aster_get_server_explorer', arguments: JSON.stringify({ guildId: '12345678901234567' }) }] };
      }
      assert.ok(input.messages.some(item => item.role === 'tool' && item.tool_call_id === 'mcp-call-1'));
      return { text: 'I checked the live server using Aster MCP.', toolCalls: [] };
    } }
  }) };
  const runtime = createAgentRuntime({ contextAssembler, router, mcpClient, ownerUserIds: [OWNER] });
  runtime.setEnabled(true, { actorId: OWNER });
  const result = await runtime.respond({ message: 'Inspect the Discord server roles and channels.', userId: OWNER, forceTools: true });
  assert.equal(result.status, 'complete');
  assert.equal(result.agentRole, 'specialist');
  assert.equal(result.toolCalls, 1);
  assert.equal(calls[0].name, 'aster_get_server_explorer');
  assert.equal(calls[0].args.guildId, '12345678901234567');
  assert.ok(firstRequest);
});


test('owner Hide All removes personal context but never removes protected instructions', async () => {
  const root = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'aster-runtime-visibility-'));
  const visibilityStore = createAgentVisibilityStore({ storagePath: require('node:path').join(root, 'visibility.json') });
  let request = null;
  const runtime = createAgentRuntime({
    contextAssembler: { assemble: () => ({
      systemInstructions: 'PROTECTED SYSTEM INSTRUCTIONS',
      memoryGroups: [{ kind: 'owner', records: [{ id: 'saved', body: 'PRIVATE SAVED MEMORY' }] }],
      conversation: [{ role: 'user', content: 'PRIVATE ACTIVE CHAT' }],
      relevantHistory: [{ content: 'PRIVATE ARCHIVED HISTORY' }],
      scope: {}, query: 'hello', trustBoundary: 'untrusted'
    }) },
    visibilityStore,
    ownerUserIds: [OWNER],
    router: { select: () => ({
      providerId: 'free', modelId: 'flash', model: { id: 'flash', capabilities: ['tool-calling'] },
      adapter: { async generate(input) { request = input; return { text: 'Still here.', toolCalls: [] }; } }
    }) }
  });
  try {
    runtime.setEnabled(true, { actorId: OWNER });
    const hidden = await runtime.respond({ userId: OWNER, message: 'Aster Hide All' });
    assert.equal(hidden.status, 'complete');
    assert.equal(visibilityStore.getStatus().allHidden, true);
    const result = await runtime.respond({ userId: OWNER, message: 'Say hello' });
    assert.equal(result.status, 'complete');
    assert.match(request.messages[0].content, /You are Aster/);
    assert.match(request.messages[0].content, /ASTER MCP — No live tools were needed/);
    assert.equal(request.messages.length, 3);
    assert.equal(request.messages[2].role, 'user');
    assert.equal(request.messages[2].content, 'Say hello');
    assert.doesNotMatch(JSON.stringify(request.messages), /PRIVATE SAVED MEMORY|PRIVATE ACTIVE CHAT|PRIVATE ARCHIVED HISTORY/);
    const shown = await runtime.respond({ userId: OWNER, message: 'Aster Show All' });
    assert.equal(shown.status, 'complete');
    assert.equal(visibilityStore.getStatus().allHidden, false);
    assert.equal(visibilityStore.getStatus().hidden.length, 0);
  } finally {
    require('node:fs').rmSync(root, { recursive: true, force: true });
  }
});

test('Hide Memory and Hide History remove their MCP tools while protected instructions and safe tools remain', async () => {
  const root = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'aster-runtime-tools-'));
  const visibilityStore = createAgentVisibilityStore({ storagePath: require('node:path').join(root, 'visibility.json') });
  const captured = [];
  const mcpClient = {
    async listTools() {
      return [
        { name: 'aster_search_server_memory', description: 'Search Memory', inputSchema: { type: 'object' } },
        { name: 'aster_get_server_message_archive', description: 'Read archived messages', inputSchema: { type: 'object' } },
        { name: 'aster_send_message', description: 'Send a message', inputSchema: { type: 'object' } },
        { name: 'aster_list_tools', description: 'List tools', inputSchema: { type: 'object' } }
      ];
    },
    async callTool() { return { ok: true }; }
  };
  const runtime = createAgentRuntime({
    contextAssembler,
    visibilityStore,
    mcpClient,
    ownerUserIds: [OWNER],
    router: { select: () => ({
      providerId: 'free', modelId: 'flash', model: { id: 'flash', capabilities: ['tool-calling'] },
      adapter: { async generate(input) { captured.push(input.tools.map(item => item.function.name)); return { text: 'Ready.', toolCalls: [] }; } }
    }) }
  });
  try {
    runtime.setEnabled(true, { actorId: OWNER });
    visibilityStore.hide('memory');
    await runtime.respond({ userId: OWNER, message: 'Read server Memory and inspect message archive' });
    assert.ok(captured[0].includes('aster_search_server_memory'));
    assert.ok(captured[0].includes('aster_list_tools'));
    assert.ok(captured[0].includes('aster_get_server_message_archive'));
    assert.ok(captured[0].includes('aster_send_message'));

    visibilityStore.hide('history');
    await runtime.respond({ userId: OWNER, message: 'Search server Memory and archived message history' });
    assert.ok(captured[1].includes('aster_get_server_message_archive'));
    assert.ok(captured[1].includes('aster_send_message'));

    visibilityStore.hide('all');
    await runtime.respond({ userId: OWNER, message: 'Inspect Discord server channels with all context hidden' });
    assert.ok(captured[2].includes('aster_send_message'));
    assert.ok(captured[2].includes('aster_search_server_memory'));
    assert.ok(captured[2].includes('aster_get_server_message_archive'));
  } finally {
    require('node:fs').rmSync(root, { recursive: true, force: true });
  }
});

test('every primary Aster role requests an MCP-capable model; Fallback remains a failover candidate', async () => {
  for (const role of ['flash', 'specialist', 'companion']) {
    let routeInput = null;
    const runtime = createAgentRuntime({
      contextAssembler,
      ownerUserIds: [OWNER],
      mcpClient: {
        async listTools() { return [{ name: 'aster_get_server_explorer', description: 'Inspect allowlisted server channels.', inputSchema: { type: 'object', properties: {} } }]; },
        async callTool() { return { channels: [] }; }
      },
      router: {
        selectCandidates(input) {
          routeInput = input;
          return [{
            providerId: 'free', modelId: role + '-model',
            model: { id: role + '-model', capabilities: ['tool-calling'] },
            adapter: { async generate() { return { text: 'Ready.', toolCalls: [] }; } }
          }];
        }
      }
    });
    runtime.setEnabled(true, { actorId: OWNER });
    const result = await runtime.respond({ userId: OWNER, agentRole: role, message: 'Inspect the Discord server channels.' });
    assert.equal(result.status, 'complete');
    assert.equal(result.agentRole, role);
    assert.equal(routeInput.requireToolCalling, true, role + ' must receive an MCP-capable model');
  }
});


test('MCP-dependent writes fail visibly and do not call a model when the local MCP catalogue is unavailable', async () => {
  let modelCalls = 0;
  const router = {
    selectCandidates: () => [{
      providerId: 'free', modelId: 'flash:free',
      model: { id: 'flash:free', capabilities: ['tool-calling'] },
      adapter: { async generate() { modelCalls++; return { text: 'I sent it.', toolCalls: [] }; } }
    }]
  };
  const runtime = createAgentRuntime({
    contextAssembler,
    router,
    mcpClient: { async listTools() { throw new Error('private MCP startup detail'); } },
    ownerUserIds: [OWNER]
  });
  runtime.setEnabled(true, { actorId: OWNER });
  const result = await runtime.respond({ userId: OWNER, message: 'Send a message to general.' });
  assert.equal(result.status, 'failed');
  assert.equal(result.failures[0].reason, 'MCP_UNAVAILABLE');
  assert.match(result.reason, /not responding/);
  assert.equal(modelCalls, 0);
  assert.equal(runtime.getStatus().chatReady, true);
  assert.equal(runtime.getStatus().lastProviderFailure.failures[0].reason, 'MCP_UNAVAILABLE');
});


test('MCP-dependent reads do not hallucinate results when no MCP catalogue is available', async () => {
  let modelCalls = 0;
  const runtime = createAgentRuntime({
    contextAssembler,
    router: { selectCandidates: () => [{
      providerId: 'free', modelId: 'specialist:free',
      model: { id: 'specialist:free', capabilities: ['tool-calling'] },
      adapter: { async generate() { modelCalls++; return { text: 'I inspected the server.', toolCalls: [] }; } }
    }] },
    mcpClient: { async listTools() { return []; } },
    ownerUserIds: [OWNER]
  });
  runtime.setEnabled(true, { actorId: OWNER });
  const result = await runtime.respond({ userId: OWNER, message: 'Inspect the Discord server channels.' });
  assert.equal(result.status, 'failed');
  assert.equal(result.failures[0].reason, 'MCP_UNAVAILABLE');
  assert.equal(modelCalls, 0);
});


test('passive activity selects a tool-capable model and verifies an autonomous conversation start', async () => {
  let routeInput = null;
  let calls = 0;
  let rounds = 0;
  const tool = {
    name: 'aster_start_conversation',
    description: 'Start a conversation in an allowlisted channel.',
    inputSchema: {
      type: 'object',
      properties: { channelId: { type: 'string' }, openingMessage: { type: 'string' } },
      required: ['channelId', 'openingMessage']
    }
  };
  const runtime = createAgentRuntime({
    contextAssembler,
    ownerUserIds: [OWNER],
    mcpClient: {
      async listTools() { return [tool]; },
      async callTool(name, args) {
        calls++;
        assert.equal(name, 'aster_start_conversation');
        assert.equal(args.channelId, '22345678901234567');
        return { sent: true };
      }
    },
    router: {
      selectCandidates(input) {
        routeInput = input;
        return [{
          providerId: 'free-provider',
          modelId: 'free-tool-model',
          model: { id: 'free-tool-model', capabilities: ['tool-calling'] },
          adapter: {
            async generate(input) {
              rounds++;
              assert.ok(input.tools.some(item => item.function.name === 'aster_start_conversation'));
              if (rounds === 1) return {
                text: '',
                toolCalls: [{
                  id: 'passive-call-1',
                  name: 'aster_start_conversation',
                  arguments: JSON.stringify({ channelId: '22345678901234567', openingMessage: 'A useful opening.' })
                }]
              };
              return { text: 'Conversation started.' };
            }
          }
        }];
      }
    }
  });
  runtime.setEnabled(true, { actorId: OWNER });
  const result = await runtime.respond({ skipCoordinator: true, userId: OWNER, taskType: 'passive-activity', message: 'Evaluate whether to start a useful conversation.' });
  assert.equal(routeInput.requireToolCalling, true);
  assert.equal(calls, 1);
  assert.equal(rounds, 2);
  assert.equal(result.status, 'complete');
  assert.equal(result.text, 'Conversation started.');
});


test('live check requests force MCP discovery even when model metadata omits tool capabilities', async () => {
  let listCalls = 0;
  let routeInput = null;
  let generation = 0;
  const mcpClient = {
    async listTools() { listCalls++; return [{ name: 'aster_health', description: 'Read live health.', inputSchema: { type: 'object', properties: {} } }]; },
    async callTool() { return { gateway: 'online', mcp: 'online' }; }
  };
  const router = { selectCandidates(input) {
    routeInput = input;
    return [{ providerId: 'free', modelId: 'flash', model: { id: 'flash', capabilities: [] }, adapter: { async generate(request) {
      generation++;
      if (generation === 1) return { text: '', toolCalls: [{ id: 'health-1', name: 'aster_health', arguments: '{}' }] };
      assert.ok(request.messages.some(item => item.role === 'tool' && item.tool_call_id === 'health-1'));
      return { text: 'Gateway and MCP are online.', toolCalls: [] };
    } } }];
  } };
  const runtime = createAgentRuntime({ contextAssembler, router, mcpClient, ownerUserIds: [OWNER] });
  runtime.setEnabled(true, { actorId: OWNER });
  const result = await runtime.respond({ skipCoordinator: true, message: 'Run a live health check of Aster MCP and Discord.', userId: OWNER });
  assert.equal(routeInput.requireToolCalling, true);
  assert.equal(listCalls, 1);
  assert.equal(result.status, 'complete');
  assert.equal(result.toolCalls, 1);
  assert.equal(result.toolExecution.transport, 'mcp-stdio');
});
