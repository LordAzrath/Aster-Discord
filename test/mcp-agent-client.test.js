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
    "const tools = [{ name: 'aster_health', description: 'Read health.', inputSchema: { type: 'object', properties: {} } }];",
    "input.on('line', line => {",
    "  let message; try { message = JSON.parse(line); } catch { return; }",
    "  if (message.id === undefined) return;",
    "  let result = {};",
    "  if (message.method === 'initialize') result = { protocolVersion: '2026-07-28', capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } };",
    "  else if (message.method === 'tools/list') result = { tools };",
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
    assert.deepEqual(await client.callTool('aster_health', {}), { ok: true });
    await assert.rejects(() => client.callTool('aster_unknown', {}), /not registered/);
  } finally {
    await client.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
