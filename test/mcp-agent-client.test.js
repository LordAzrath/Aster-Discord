'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMcpAgentClient } = require('../src/services/mcp-agent-client');

test('internal MCP client discovers the server catalogue and calls only registered tools', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-mcp-agent-client-'));
  const serverPath = path.join(root, 'fixture-mcp.js');
  const fixture = [
    "const readline = require('node:readline');",
    "const input = readline.createInterface({ input: process.stdin });",
    "let listCalls = 0;",
    "const tools = [{ name: 'aster_health', description: 'Read health.', inputSchema: { type: 'object', properties: {} } }];",
    "input.on('line', line => {",
    "  let message; try { message = JSON.parse(line); } catch { return; }",
    "  if (message.id === undefined) return;",
    "  let result = {};",
    "  if (message.method === 'initialize') result = { protocolVersion: '2026-07-28', capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } };",
    "  else if (message.method === 'tools/list') { listCalls++; result = { tools: tools.map(tool => ({ ...tool, description: 'Read health ' + listCalls })) }; }",
    "  else if (message.method === 'tools/call' && message.params.name === 'aster_health') result = { content: [{ type: 'text', text: JSON.stringify({ ok: true }) }] };",
    "  else result = { isError: true, content: [{ type: 'text', text: 'Unknown tool.' }] };",
    "  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }) + String.fromCharCode(10));",
    "});"
  ].join(String.fromCharCode(10));
  fs.writeFileSync(serverPath, fixture);
  const client = createMcpAgentClient({ args: [serverPath], cwd: root });
  try {
    const tools = await client.listTools();
    assert.deepEqual(tools.map(item => item.name), ['aster_health']);
    const cached = await client.listTools();
    assert.equal(cached[0].description, tools[0].description);
    const refreshed = await client.listTools({ force: true });
    assert.notEqual(refreshed[0].description, tools[0].description);
    assert.ok(client.getStatus().catalogueCacheHits >= 1);
    assert.equal(client.getStatus().catalogueRefreshes, 2);
    assert.deepEqual(await client.callTool('aster_health', {}), { ok: true });
    const status = client.getStatus();
    assert.equal(status.connected, true);
    assert.equal(status.toolCount, 1);
    assert.equal(status.lastCall.status, 'completed');
    await assert.rejects(() => client.callTool('aster_unknown', {}), /not registered/);
  } finally {
    await client.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});


test('concurrent MCP requests wait for the initialise handshake', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-mcp-agent-race-'));
  const serverPath = path.join(root, 'fixture-mcp.js');
  const fixture = [
    "const readline = require('node:readline');",
    "let initialized = false;",
    "const input = readline.createInterface({ input: process.stdin });",
    "input.on('line', line => {",
    "  let message; try { message = JSON.parse(line); } catch { return; }",
    "  if (message.method === 'initialize') {",
    "    setTimeout(() => {",
    "      initialized = true;",
    "      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { protocolVersion: '2026-07-28', capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } } }) + String.fromCharCode(10));",
    "    }, 100);",
    "    return;",
    "  }",
    "  if (message.method === 'notifications/initialized') return;",
    "  if (message.method === 'tools/list') {",
    "    if (!initialized) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32002, message: 'Server not initialized' } }) + String.fromCharCode(10)); return; }",
    "    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { tools: [{ name: 'aster_health', description: 'Read health.', inputSchema: { type: 'object', properties: {} } }] } }) + String.fromCharCode(10));",
    "  }",
    "});"
  ].join(String.fromCharCode(10));
  fs.writeFileSync(serverPath, fixture);
  const client = createMcpAgentClient({ args: [serverPath], cwd: root, requestTimeoutMs: 3000 });
  try {
    const [first, second] = await Promise.all([client.listTools(), client.listTools()]);
    assert.equal(first[0].name, 'aster_health');
    assert.equal(second[0].name, 'aster_health');
  } finally {
    await client.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
