'use strict';

const { spawn } = require('node:child_process');
const readline = require('node:readline');

/**
 * Aster's agent uses the same local MCP stdio server as external MCP clients.
 * The child receives only the dedicated read/propose MCP credential; it never
 * receives the Companion approval credential or any Discord bot token.
 */
function createMcpAgentClient({
  command = process.execPath,
  args = [],
  cwd = process.cwd(),
  env = process.env,
  requestTimeoutMs = 120000,
  toolCacheTtlMs = 10 * 60 * 1000
} = {}) {
  let child = null;
  let reader = null;
  let nextId = 1;
  let startPromise = null;
  let toolsCache = null;
  let toolsCachedAt = 0;
  let toolsRefreshPromise = null;
  let lastToolsDurationMs = null;
  let catalogueCacheHits = 0;
  let catalogueRefreshes = 0;
  let initialized = false;
  let serverInfo = null;
  let lastError = null;
  let lastToolsAt = null;
  let toolCount = 0;
  let lastCall = null;
  const pending = new Map();

  function rejectPending(error) {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    pending.clear();
  }

  function request(method, params = {}) {
    if (!child || !child.stdin || child.exitCode !== null || (method !== 'initialize' && !initialized)) {
      return Promise.reject(new Error('Aster MCP process is not running.'));
    }
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('Aster MCP request timed out: ' + method));
      }, requestTimeoutMs);
      pending.set(id, { resolve, reject, timer });
      try {
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      } catch (error) {
        clearTimeout(timer);
        pending.delete(id);
        reject(error);
      }
    });
  }

  async function start() {
    if (startPromise) return startPromise;
    if (child && child.exitCode === null && child.stdin && !child.killed && initialized) return;
    startPromise = (async () => {
      child = spawn(command, args, {
        cwd,
        env: { ...env },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      });
      initialized = false;
      child.stderr.on('data', () => {
        // MCP diagnostics are intentionally not forwarded into chat or stdout.
      });
      child.on('error', (error) => {
        rejectPending(error);
        child = null;
        initialized = false;
      });
      child.on('close', (code) => {
        rejectPending(new Error('Aster MCP process exited (' + code + ').'));
        child = null;
        initialized = false;
        reader?.close();
        reader = null;
        toolsCache = null;
        toolsCachedAt = 0;
      });
      reader = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
      reader.on('line', (line) => {
        let message;
        try { message = JSON.parse(line); } catch { return; }
        if (message.id === undefined || message.id === null) return;
        const entry = pending.get(message.id);
        if (!entry) return;
        pending.delete(message.id);
        clearTimeout(entry.timer);
        if (message.error) { const error = new Error(String(message.error.message || 'MCP request failed.').slice(0, 500)); lastError = error.message; entry.reject(error); }
        else entry.resolve(message.result || {});
      });
      const initialised = await request('initialize', {
        protocolVersion: '2026-07-28',
        capabilities: {},
        clientInfo: { name: 'aster-agent', version: '1.0.0' }
      });
      if (!initialised || !initialised.serverInfo) throw new Error('Aster MCP server returned an invalid initialise response.');
      serverInfo = initialised.serverInfo;
      lastError = null;
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
      initialized = true;
    })();
    try { await startPromise; }
    catch (error) {
      try { child?.kill(); } catch {}
      child = null;
      initialized = false;
      throw error;
    } finally {
      startPromise = null;
    }
  }

  async function listTools({ force = false } = {}) {
    await start();
    if (!force && toolsCache && Date.now() - toolsCachedAt < Math.max(1000, Number(toolCacheTtlMs) || 600000)) {
      catalogueCacheHits++;
      return toolsCache.map((tool) => ({ ...tool }));
    }
    if (toolsRefreshPromise) {
      await toolsRefreshPromise;
      return (toolsCache || []).map((tool) => ({ ...tool }));
    }
    const startedAt = Date.now();
    catalogueRefreshes++;
    toolsRefreshPromise = (async () => {
      const result = await request('tools/list');
      if (!Array.isArray(result.tools)) throw new Error('Aster MCP did not return a tool catalogue.');
      toolsCache = result.tools.filter((tool) =>
        tool && typeof tool.name === 'string' && tool.name.length <= 80 &&
        tool.inputSchema && typeof tool.inputSchema === 'object'
      ).map((tool) => ({
        name: tool.name,
        description: String(tool.description || '').slice(0, 1000),
        inputSchema: tool.inputSchema,
        annotations: tool.annotations || {}
      }));
      toolsCachedAt = Date.now();
      lastToolsAt = new Date(toolsCachedAt).toISOString();
      lastToolsDurationMs = toolsCachedAt - startedAt;
      toolCount = toolsCache.length;
      lastError = null;
    })();
    try {
      await toolsRefreshPromise;
      return (toolsCache || []).map((tool) => ({ ...tool }));
    } finally {
      toolsRefreshPromise = null;
    }
  }

  async function callTool(name, args = {}) {
    const tools = await listTools();
    if (!tools.some((tool) => tool.name === String(name))) throw new Error('The requested MCP tool is not registered.');
    lastCall = { name: String(name), startedAt: new Date().toISOString(), status: 'running' };
    let result;
    try { result = await request('tools/call', { name: String(name), arguments: args }); }
    catch (error) {
      lastError = String(error?.message || error).slice(0, 500);
      lastCall = { ...lastCall, status: 'failed', finishedAt: new Date().toISOString(), error: lastError };
      throw error;
    }
    if (result.isError) {
      lastCall = { ...lastCall, status: 'failed', finishedAt: new Date().toISOString() };
      const detail = Array.isArray(result.content)
        ? result.content.filter((item) => item.type === 'text').map((item) => item.text).join('\n')
        : 'MCP tool execution failed.';
      throw new Error(String(detail || 'MCP tool execution failed.').slice(0, 500));
    }
    const text = Array.isArray(result.content)
      ? result.content.filter((item) => item.type === 'text').map((item) => item.text).join('\n')
      : '';
    if (!text) { lastCall = { ...lastCall, status: 'completed', finishedAt: new Date().toISOString() }; return result.structuredContent || { ok: true }; }
    try { const parsed = JSON.parse(text); lastCall = { ...lastCall, status: 'completed', finishedAt: new Date().toISOString() }; return parsed; } catch { lastCall = { ...lastCall, status: 'completed', finishedAt: new Date().toISOString() }; return { text: text.slice(0, 12000) }; }
  }

  function getStatus() { return { connected: Boolean(child && child.exitCode === null && initialized), processRunning: Boolean(child && child.exitCode === null), initialized, serverInfo, toolCount, catalogueFingerprint: toolsCache ? toolsCache.map(tool => tool.name + ':' + String(tool.description || '')).join('|').slice(0, 4000) : null, lastToolsAt, lastToolsDurationMs, catalogueCacheHits, catalogueRefreshes, catalogueTtlMs: Math.max(1000, Number(toolCacheTtlMs) || 600000), lastError, lastCall, pendingRequests: pending.size, requestTimeoutMs }; }

  function close() {
    rejectPending(new Error('Aster MCP client is closing.'));
    try { reader?.close(); } catch {}
    reader = null;
    const current = child;
    child = null;
    initialized = false;
    toolsCache = null;
    toolsCachedAt = 0;
    if (!current) return Promise.resolve();
    return new Promise((resolve) => {
      let timer = null;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve();
      };
      current.once('close', finish);
      timer = setTimeout(() => {
        try { if (current.exitCode === null) current.kill('SIGKILL'); } catch {}
        timer = setTimeout(finish, 1000);
      }, 2000);
      try { current.stdin?.end(); } catch {
        try { current.kill('SIGKILL'); } catch {}
      }
    });
  }

  return Object.freeze({ listTools, callTool, getStatus, close });
}

module.exports = { createMcpAgentClient };
