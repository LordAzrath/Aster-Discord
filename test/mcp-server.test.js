'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

test('MCP stdio exposes routine direct writes and owner-approved high-impact tools', async (t) => {
  const token = 'c'.repeat(64);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-mcp-test-'));
  const credentialsPath = path.join(directory, 'api-credentials.json');
  fs.writeFileSync(credentialsPath, JSON.stringify({ mcp: { token, scopes: ['read', 'propose'] } }));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  const requests = [];
  const api = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      requests.push({ method: req.method, url: req.url, authorization: req.headers.authorization, body });
      res.writeHead(req.url === '/api/v1/actions/structure' ? 202 : 200, { 'Content-Type': 'application/json' });
      if (req.url === '/api/v1/health') res.end(JSON.stringify({ ok: true, api: '1.1.0', gatewayConnected: true }));
      else if (req.url === '/api/v1/actions/structure') res.end(JSON.stringify({ action: { id: '11111111-1111-4111-8111-111111111111', status: 'pending' }, approvalRequired: true }));
      else if (req.url === '/api/v1/tools') res.end(JSON.stringify({ tools: [{ name: 'memory.search', risk: 'read-only' }, { name: 'code.propose', risk: 'proposal' }] }));
      else if (req.url === '/api/v1/discord/actions') res.end(JSON.stringify({ executed: true, type: 'send_message' }));
      else res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((resolve) => api.listen(0, '127.0.0.1', resolve));
  t.after(() => api.close());
  const address = api.address();
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'mcp-server.js')], {
    env: { ...process.env, ASTER_API_URL: 'http://127.0.0.1:' + address.port, ASTER_API_CREDENTIALS_PATH: credentialsPath },
    stdio: ['pipe', 'pipe', 'pipe']
  });
  t.after(() => { if (!child.killed) child.kill('SIGTERM'); });

  let buffer = '';
  const waiting = new Map();
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString();
    let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line) continue;
      let message;
      try { message = JSON.parse(line); } catch { continue; }
      if (message.id !== undefined && waiting.has(message.id)) {
        waiting.get(message.id)(message);
        waiting.delete(message.id);
      }
    }
  });
  function rpc(id, method, params = {}) {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { waiting.delete(id); reject(new Error('MCP response timed out. stderr=' + stderr)); }, 8000);
      waiting.set(id, (message) => { clearTimeout(timeout); resolve(message); });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  const initialized = await rpc(1, 'initialize', {
    protocolVersion: '2026-07-28',
    capabilities: {},
    clientInfo: { name: 'aster-mcp-test', version: '1.0.0' }
  });
  assert.equal(initialized.error, undefined, JSON.stringify(initialized.error || {}));
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');

  const tools = await rpc(2, 'tools/list');
  const names = tools.result.tools.map((item) => item.name);
  const healthTool = tools.result.tools.find((item) => item.name === 'aster_health');
  const writeTool = tools.result.tools.find((item) => item.name === 'aster_send_message');
  assert.equal(healthTool.annotations.readOnlyHint, true);
  assert.equal(healthTool.annotations.destructiveHint, false);
  assert.equal(writeTool.annotations.readOnlyHint, false);
  assert.equal(writeTool.annotations.destructiveHint, false);
  assert.equal(writeTool.annotations.openWorldHint, true, 'Discord writes act on an external system');
  assert.ok(names.includes('aster_health'));
  assert.ok(names.includes('aster_get_core_instructions'));
  assert.ok(names.includes('aster_optimize_memory'));
  assert.ok(names.includes('aster_memory_workspace'));
  assert.ok(names.includes('aster_propose_memory_change'));
  assert.ok(names.includes('aster_manage_memory'));
  assert.ok(names.includes('aster_code_files'));
  assert.ok(names.includes('aster_code_propose'));
  assert.equal(tools.result.tools.find(item => item.name === 'aster_code_propose').annotations.readOnlyHint, false);
  assert.ok(names.length <= 50, 'the complete MCP catalogue must fit the provider tool limit');
  assert.ok(names.includes('aster_send_message'));
  assert.ok(names.includes('aster_delete_own_message'));
  assert.ok(names.includes('aster_start_conversation'));
  assert.ok(names.includes('aster_timeout_member'));
  assert.ok(names.includes('aster_request_moderation'));
  assert.equal(names.includes('aster_request_extended_timeout'), false);
  assert.equal(names.includes('aster_request_ban_member'), false);
  assert.ok(names.includes('aster_request_structure_change'));
  assert.ok(names.includes('aster_request_access_control_change'));
  for (const name of ['aster_memory_status', 'aster_search_server_memory', 'aster_get_server_event_history', 'aster_search_server_messages', 'aster_get_server_message_archive', 'aster_get_server_snapshot', 'aster_get_server_explorer', 'aster_get_channel_details', 'aster_get_channel_messages', 'aster_get_channel_message', 'aster_list_active_threads', 'aster_add_reaction', 'aster_get_social_awareness', 'aster_list_server_invites', 'aster_list_server_webhooks']) assert.ok(names.includes(name), name);

  const codeList = await rpc(30, 'tools/call', { name: 'aster_code_files', arguments: {} });
  assert.equal(codeList.error, undefined);
  assert.ok(requests.some(item => item.method === 'GET' && item.url === '/api/v1/code/files'));
  const codeRead = await rpc(32, 'tools/call', { name: 'aster_code_files', arguments: { name: 'draft.txt' } });
  assert.equal(codeRead.error, undefined);
  assert.ok(requests.some(item => item.method === 'GET' && item.url === '/api/v1/code/files/draft.txt'));

  const codeProposal = await rpc(31, 'tools/call', {
    name: 'aster_code_propose',
    arguments: { operation: 'create', name: 'draft.txt', content: 'owner-approved file' }
  });
  assert.equal(codeProposal.error, undefined);
  assert.ok(requests.some(item => item.method === 'POST' && item.url === '/api/v1/code/proposals' && JSON.parse(item.body).operation === 'create'));

  const health = await rpc(3, 'tools/call', { name: 'aster_health', arguments: {} });
  assert.equal(health.error, undefined);
  assert.match(health.result.content[0].text, /"gatewayConnected": true/);

  const directWrite = await rpc(4, 'tools/call', {
    name: 'aster_send_message',
    arguments: { channelId: '12345678901234567', content: 'Aster can speak without a prompt from the owner.' }
  });
  assert.equal(directWrite.error, undefined);
  assert.match(directWrite.result.content[0].text, /executed/);
  const directWriteRequest = requests.find(item => item.url === '/api/v1/discord/actions');
  assert.ok(directWriteRequest);
  assert.equal(directWriteRequest.authorization, 'Bearer ' + token);
  assert.equal(requests.some((item) => /approve/.test(item.url)), false);

  const awareness = await rpc(40, 'tools/call', { name: 'aster_get_social_awareness', arguments: { guildId: '12345678901234567', limit: 25 } });
  assert.equal(awareness.error, undefined);
  const invites = await rpc(41, 'tools/call', { name: 'aster_list_server_invites', arguments: { guildId: '12345678901234567' } });
  assert.equal(invites.error, undefined);
  const webhooks = await rpc(42, 'tools/call', { name: 'aster_list_server_webhooks', arguments: { guildId: '12345678901234567' } });
  assert.equal(webhooks.error, undefined);
  assert.ok(requests.some(item => item.url === '/api/v1/guilds/12345678901234567/social-awareness?limit=25'));
  assert.ok(requests.some(item => item.url === '/api/v1/guilds/12345678901234567/invites'));
  assert.ok(requests.some(item => item.url === '/api/v1/guilds/12345678901234567/webhooks'));

  const explorer = await rpc(5, 'tools/call', {
    name: 'aster_get_server_explorer', arguments: { guildId: '12345678901234567' }
  });
  assert.equal(explorer.error, undefined);
  const messages = await rpc(6, 'tools/call', {
    name: 'aster_get_channel_messages', arguments: { guildId: '12345678901234567', channelId: '23456789012345678', limit: 12 }
  });
  assert.equal(messages.error, undefined);

  const olderMessages = await rpc(10, 'tools/call', {
    name: 'aster_get_channel_messages', arguments: { guildId: '12345678901234567', channelId: '23456789012345678', limit: 8, before: '34567890123456789' }
  });
  assert.equal(olderMessages.error, undefined);

  const threads = await rpc(7, 'tools/call', {
    name: 'aster_list_active_threads', arguments: { guildId: '12345678901234567', channelId: '23456789012345678' }
  });
  assert.equal(threads.error, undefined);
  assert.ok(requests.some((item) => item.url === '/api/v1/guilds/12345678901234567/explorer'));
  assert.ok(requests.some((item) => item.url.endsWith('/messages?limit=12')));
  assert.ok(requests.some((item) => item.url.endsWith('/messages?limit=8&before=34567890123456789')));
  assert.ok(requests.some((item) => item.url.endsWith('/threads')));

  const richMessage = await rpc(8, 'tools/call', {
    name: 'aster_send_message',
    arguments: { channelId: '12345678901234567', embeds: [{ title: 'Rich Aster message', description: 'Created via MCP' }] }
  });
  assert.equal(richMessage.error, undefined);
  const reaction = await rpc(9, 'tools/call', {
    name: 'aster_add_reaction',
    arguments: { channelId: '12345678901234567', messageId: '23456789012345678', emoji: '👍' }
  });
  assert.equal(reaction.error, undefined);
  assert.ok(requests.some((item) => item.url === '/api/v1/discord/actions' && JSON.parse(item.body).type === 'add_reaction'));


  const startConversation = await rpc(16, 'tools/call', {
    name: 'aster_start_conversation',
    arguments: { channelId: '12345678901234567', openingMessage: 'Aster is starting a discussion.' }
  });
  assert.equal(startConversation.error, undefined);
  assert.ok(requests.some(item => item.url === '/api/v1/discord/actions' && JSON.parse(item.body).input.content === 'Aster is starting a discussion.'));

  const structure = await rpc(17, 'tools/call', {
    name: 'aster_request_structure_change',
    arguments: { guildId: '12345678901234567', operation: 'create_channel', name: 'owner-review-room', channelType: 'text' }
  });
  assert.equal(structure.error, undefined);
  assert.ok(requests.some(item => item.url === '/api/v1/actions/structure'));

  const moderationProposal = await rpc(26, 'tools/call', {
    name: 'aster_request_moderation',
    arguments: { action: 'kick_member', guildId: '12345678901234567', memberId: '23456789012345678', reason: 'Rule violation' }
  });
  assert.equal(moderationProposal.error, undefined);
  assert.ok(requests.some(item => item.url === '/api/v1/actions/moderation' && JSON.parse(item.body).type === 'kick_member'));

  const timeoutProposal = await rpc(30, 'tools/call', {
    name: 'aster_request_moderation',
    arguments: { action: 'timeout_member', guildId: '12345678901234567', memberId: '23456789012345678', durationSeconds: 3600, reason: 'Extended timeout' }
  });
  assert.equal(timeoutProposal.error, undefined);
  const banProposal = await rpc(31, 'tools/call', {
    name: 'aster_request_moderation',
    arguments: { action: 'ban_member', guildId: '12345678901234567', memberId: '23456789012345678', deleteMessageSeconds: 3600, reason: 'Serious rule violation' }
  });
  assert.equal(banProposal.error, undefined);
  assert.ok(requests.some(item => item.url === '/api/v1/actions/moderation' && JSON.parse(item.body).type === 'timeout_member'));
  assert.ok(requests.some(item => item.url === '/api/v1/actions/moderation' && JSON.parse(item.body).type === 'ban_member'));

  const automodProposal = await rpc(32, 'tools/call', {
    name: 'aster_request_moderation',
    arguments: { action: 'automod_rule_change', guildId: '12345678901234567', ruleOperation: 'create', name: 'Block scam links', eventType: 1, triggerType: 1, triggerMetadata: { keywordFilter: ['scam-link'] }, actions: [{ type: 1 }] }
  });
  assert.equal(automodProposal.error, undefined);
  const threadProposal = await rpc(33, 'tools/call', {
    name: 'aster_request_moderation',
    arguments: { action: 'thread_moderation', guildId: '12345678901234567', channelId: '34567890123456789', operation: 'archive' }
  });
  assert.equal(threadProposal.error, undefined);
  const pruneProposal = await rpc(34, 'tools/call', {
    name: 'aster_request_moderation',
    arguments: { action: 'prune_members', guildId: '12345678901234567', days: 30 }
  });
  assert.equal(pruneProposal.error, undefined);
  assert.ok(requests.some(item => item.url === '/api/v1/actions/moderation' && JSON.parse(item.body).type === 'automod_rule_change'));
  assert.ok(requests.some(item => item.url === '/api/v1/actions/moderation' && JSON.parse(item.body).type === 'thread_moderation'));
  assert.ok(requests.some(item => item.url === '/api/v1/actions/moderation' && JSON.parse(item.body).type === 'prune_members'));

  const deletePermissionProposal = await rpc(35, 'tools/call', {
    name: 'aster_request_structure_change',
    arguments: { guildId: '12345678901234567', operation: 'delete_channel_permission', channelId: '34567890123456789', targetId: '23456789012345678', targetType: 'member' }
  });
  assert.equal(deletePermissionProposal.error, undefined);
  assert.ok(requests.some(item => item.url === '/api/v1/actions/structure' && JSON.parse(item.body).input.operation === 'delete_channel_permission'));

  const editChannelProposal = await rpc(29, 'tools/call', {
    name: 'aster_request_structure_change',
    arguments: { guildId: '12345678901234567', operation: 'edit_channel', channelId: '34567890123456789', name: 'new-rules', slowmodeSeconds: 15 }
  });
  assert.equal(editChannelProposal.error, undefined);
  assert.ok(requests.some(item => item.url === '/api/v1/actions/structure' && JSON.parse(item.body).input.operation === 'edit_channel'));

  const accessProposal = await rpc(18, 'tools/call', {
    name: 'aster_request_access_control_change',
    arguments: { authorisedUserIds: ['12345678901234567'], allowedGuildIds: ['23456789012345678'] }
  });
  assert.equal(accessProposal.error, undefined);
  assert.ok(requests.some(item => item.url === '/api/v1/access-control' && item.method === 'GET'));

  const memoryStatus = await rpc(11, 'tools/call', { name: 'aster_memory_status', arguments: {} });
  assert.equal(memoryStatus.error, undefined);
  const memorySearch = await rpc(12, 'tools/call', { name: 'aster_search_server_memory', arguments: { guildId: '12345678901234567', query: 'welcome' } });
  assert.equal(memorySearch.error, undefined);

  const coreInstructions = await rpc(19, 'tools/call', { name: 'aster_get_core_instructions', arguments: {} });
  assert.equal(coreInstructions.error, undefined);
  const memoryWorkspace = await rpc(20, 'tools/call', {
    name: 'aster_memory_workspace', arguments: { operation: 'list_records', scope: 'user', query: 'Aster preferences', limit: 20 }
  });
  assert.equal(memoryWorkspace.error, undefined);
  const readerCatalogue = await rpc(21, 'tools/call', {
    name: 'aster_memory_workspace', arguments: { operation: 'get_reader_catalogue' }
  });
  assert.equal(readerCatalogue.error, undefined);
  const duplicates = await rpc(23, 'tools/call', {
    name: 'aster_memory_workspace', arguments: { operation: 'find_duplicates', scope: 'misc' }
  });
  assert.equal(duplicates.error, undefined);
  const memoryProposal = await rpc(22, 'tools/call', {
    name: 'aster_propose_memory_change',
    arguments: { action: 'create', payload: { scope: 'misc', title: 'Test proposal', body: 'Pending only.' } }
  });
  assert.equal(memoryProposal.error, undefined);
  const directMemory = await rpc(25, 'tools/call', {
    name: 'aster_manage_memory',
    arguments: { action: 'create', payload: { scope: 'misc', title: 'Direct memory', body: 'Applied immediately.' } }
  });
  assert.equal(directMemory.error, undefined);
  const optimizedMemory = await rpc(24, 'tools/call', { name: 'aster_optimize_memory', arguments: {} });
  assert.equal(optimizedMemory.error, undefined);
  assert.ok(requests.some(item => item.url === '/api/v1/memory/core-instructions'));
  assert.ok(requests.some(item => item.url.startsWith('/api/v1/memory/records?scope=user&query=Aster')));
  assert.ok(requests.some(item => item.url === '/api/v1/memory/reader/catalogue'));
  assert.ok(requests.some(item => item.url === '/api/v1/memory/duplicates?scope=misc'));
  assert.ok(requests.some(item => item.url === '/api/v1/memory/proposals' && JSON.parse(item.body).action === 'create'));
  assert.ok(requests.some(item => item.url === '/api/v1/memory/manage' && JSON.parse(item.body).action === 'create'));
  assert.ok(requests.some(item => item.url === '/api/v1/memory/optimize'));
  const archiveSearch = await rpc(13, 'tools/call', { name: 'aster_search_server_messages', arguments: { guildId: '12345678901234567', query: 'hello' } });
  assert.equal(archiveSearch.error, undefined);

  const toolList = await rpc(14, 'tools/call', { name: 'aster_list_tools', arguments: {} });
  assert.equal(toolList.error, undefined);
  const toolExecute = await rpc(15, 'tools/call', {
    name: 'aster_execute_read_tool',
    arguments: { name: 'memory.search', input: { guildId: '12345678901234567', query: 'welcome' } }
  });
  assert.equal(toolExecute.error, undefined);
  assert.ok(requests.some(item => item.url === '/api/v1/tools'));
  assert.ok(requests.some(item => item.url === '/api/v1/tools/execute' && JSON.parse(item.body).name === 'memory.search'));
  assert.equal(requests.some(item => /tools\/audit|approve/.test(item.url)), false);

});
