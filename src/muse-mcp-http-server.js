'use strict';

// Separate loopback Streamable HTTP MCP gateway for Muse (127.0.0.1:8790).
//
// Hybrid of PR #80 (separate gateway port, Host/Origin allowlists, rate
// limiting, activity journal, Companion/Termux controls) with the Muse
// bridge grafts: regenerating one-time pairing codes, single-guild lock,
// full normal-AI tool parity (60 tools incl. Memory/Historian, Code, agent chat and AutoMod listing),
// pause-writes / pause-all kill switch, revoke, write audit and idempotency.
//
// The local REST API and dashboard on 8788/8787 are never exposed. Reach
// this gateway remotely only through Tailscale Serve HTTPS to port 8790
// (never Funnel, never port-forwarding). Authentication is the revocable
// credential issued by the pairing flow (src/services/muse-bridge.js); the
// api-credentials "muse" entry is now only the master enable switch.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createRequestLimiter } = require('./services/request-limiter');

const credentialsPath = process.env.ASTER_API_CREDENTIALS_PATH || path.join(__dirname, '..', 'data', 'api-credentials.json');
const activityPath = process.env.ASTER_MUSE_ACTIVITY_PATH || path.join(__dirname, '..', 'data', 'muse-activity.jsonl');
const MAX_BODY_BYTES = 512 * 1024;

function allowedHosts() {
  return new Set(['127.0.0.1', 'localhost', ...String(process.env.ASTER_MUSE_MCP_ALLOWED_HOSTS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean)]);
}
function allowedOrigins() {
  return new Set(String(process.env.ASTER_MUSE_MCP_ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean));
}

// Master enable switch only. The pairing credential itself lives (hashed)
// in the muse-bridge store; no long-lived bearer token is shown in setup.
function readMuseCredentials(filePath = credentialsPath) {
  let value;
  try { value = JSON.parse(fs.readFileSync(filePath, 'utf8')); }
  catch { throw new Error('Aster Muse credentials are unavailable. Start Aster once, then run Aster Muse Setup.'); }
  const entry = value?.muse;
  if (!entry || !Array.isArray(entry.scopes)) {
    throw new Error('Aster Muse credentials are invalid. Run Aster Muse Setup.');
  }
  return { scopes: entry.scopes.slice(), enabled: entry.enabled === true };
}

function auditRequest(method, toolName = null) {
  try {
    fs.mkdirSync(path.dirname(activityPath), { recursive: true, mode: 0o700 });
    fs.appendFileSync(activityPath, JSON.stringify({
      at: new Date().toISOString(),
      client: 'muse',
      method: String(method || 'unknown').slice(0, 80),
      tool: typeof toolName === 'string' ? toolName.slice(0, 100) : null
    }) + '\n', { mode: 0o600 });
    try { fs.chmodSync(activityPath, 0o600); } catch {}
  } catch { /* Audit I/O must not leak secrets or crash the gateway. */ }
}

async function startMuseMcpHttpServer({ host = '127.0.0.1', port = 8790, credentialsFile = credentialsPath, gateway = null, bridge = null } = {}) {
  if (host !== '127.0.0.1') throw new Error('Aster Muse MCP must bind to 127.0.0.1. Use Tailscale Serve HTTPS for remote access.');
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('ASTER_MUSE_MCP_PORT must be an integer from 0 to 65535.');
  if (!gateway || typeof gateway.handleHttp !== 'function') throw new Error('Aster Muse gateway is unavailable. Start Aster with the Muse bridge enabled.');
  if (!bridge) throw new Error('Aster Muse bridge is unavailable. Start Aster with the Muse bridge enabled.');

  const initial = readMuseCredentials(credentialsFile);
  if (!initial.enabled) throw new Error('Aster Muse integration is disabled. Run Aster Muse On and restart Aster.');

  const limiter = createRequestLimiter({ filePath: path.join(path.dirname(credentialsFile), 'muse-mcp-requests.sqlite') });
  const pairAttempts = new Map();
  const server = http.createServer(async (req, res) => {
    const sendJson = (status, value, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
      res.end(value === null ? '' : JSON.stringify(value));
    };
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    let requestHost = '';
    try { requestHost = new URL('http://' + String(req.headers.host || '')).hostname.toLowerCase(); } catch {}
    if (!requestHost || !allowedHosts().has(requestHost)) {
      res.writeHead(403, { 'Cache-Control': 'no-store' });
      res.end('Host is not allowed for the Muse MCP gateway. Set ASTER_MUSE_MCP_ALLOWED_HOSTS to the exact Tailscale hostname.');
      return;
    }
    const origin = String(req.headers.origin || '');
    if (origin && !allowedOrigins().has(origin)) {
      res.writeHead(403, { 'Cache-Control': 'no-store' });
      res.end('Origin is not allowed for the Muse MCP gateway.');
      return;
    }
    if (url.pathname === '/health' && req.method === 'GET') {
      let current;
      try { current = readMuseCredentials(credentialsFile); }
      catch { current = { enabled: false }; }
      const status = bridge.status();
      sendJson(200, {
        service: 'aster-muse-mcp', enabled: current.enabled, transport: 'streamable-http',
        bind: '127.0.0.1', port: server.address()?.port || port,
        paired: status.paired, guildId: status.guildId,
        pausedWrites: status.pausedWrites, pausedAll: status.pausedAll
      });
      return;
    }
    if (url.pathname !== '/mcp' && url.pathname !== '/muse/pair') {
      sendJson(404, { error: 'Not found.' });
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST', 'Cache-Control': 'no-store' });
      res.end();
      return;
    }

    let credentials;
    try { credentials = readMuseCredentials(credentialsFile); }
    catch {
      res.writeHead(503, { 'Cache-Control': 'no-store' });
      res.end('Muse credentials unavailable.');
      return;
    }
    if (!credentials.enabled) {
      res.writeHead(503, { 'Cache-Control': 'no-store' });
      res.end('Muse integration is disabled.');
      return;
    }

    const rate = limiter.consume('muse');
    if (!rate.allowed) {
      sendJson(429, { error: 'Muse MCP rate limit exceeded.', retryAfterSeconds: rate.retryAfterSeconds }, { 'Retry-After': String(rate.retryAfterSeconds) });
      return;
    }

    const contentLength = Number(req.headers['content-length'] || 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      res.writeHead(413, { 'Cache-Control': 'no-store' });
      res.end('MCP request body too large.');
      req.destroy();
      return;
    }

    try {
      const chunks = [];
      let total = 0;
      for await (const chunk of req) {
        total += chunk.length;
        if (total > MAX_BODY_BYTES) {
          res.writeHead(413, { 'Cache-Control': 'no-store' });
          res.end('MCP request body too large.');
          req.destroy();
          return;
        }
        chunks.push(chunk);
      }
      let body = null;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { body = null; }

      if (url.pathname === '/muse/pair') {
        const remote = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'local').split(',')[0].trim();
        const windowStart = Date.now() - 60000;
        const attempts = (pairAttempts.get(remote) || []).filter((at) => at > windowStart);
        if (attempts.length >= 10) return sendJson(429, { error: 'Too many pairing attempts. Retry in a minute.' });
        attempts.push(Date.now());
        pairAttempts.set(remote, attempts);
        try {
          const issued = bridge.redeemPairing({ code: body?.code, clientName: body?.clientName || 'Muse' });
          auditRequest('muse.pairing.redeem');
          return sendJson(200, { paired: true, guildId: issued.guildId, token: issued.token, mcpPath: '/mcp' });
        } catch (error) {
          auditRequest('muse.pairing.rejected');
          return sendJson(Number(error?.status) || 400, { error: String(error?.message || 'Pairing failed.').slice(0, 300) });
        }
      }

      const result = await gateway.handleHttp({ method: req.method, authorization: req.headers.authorization, body });
      auditRequest(String(body?.method || 'request'), body?.params?.name || null);
      if (result.body === null) {
        res.writeHead(result.status, { 'Cache-Control': 'no-store', ...(result.headers || {}) });
        return res.end();
      }
      return sendJson(result.status, result.body, result.headers || {});
    } catch (error) {
      auditRequest('gateway-error');
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end('Aster Muse MCP request failed.');
      } else res.destroy();
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      server.requestTimeout = 55000;
      server.headersTimeout = 10000;
      server.keepAliveTimeout = 5000;
      resolve();
    });
  });

  return {
    host,
    port: server.address().port,
    get url() { return 'http://127.0.0.1:' + server.address().port; },
    close: async () => {
      await new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections?.(); });
      limiter.close();
    }
  };
}

module.exports = { startMuseMcpHttpServer, readMuseCredentials, auditRequest };
