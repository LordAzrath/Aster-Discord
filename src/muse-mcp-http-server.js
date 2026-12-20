'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const { createRequestLimiter } = require('./services/request-limiter');
const { createMcpServer } = require('./mcp-server');

const credentialsPath = process.env.ASTER_API_CREDENTIALS_PATH || path.join(__dirname, '..', 'data', 'api-credentials.json');
const activityPath = process.env.ASTER_MUSE_ACTIVITY_PATH || path.join(__dirname, '..', 'data', 'muse-activity.jsonl');
const MAX_BODY_BYTES = 512 * 1024;
const allowedHosts = new Set(['127.0.0.1', 'localhost', ...String(process.env.ASTER_MUSE_MCP_ALLOWED_HOSTS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean)]);
const allowedOrigins = new Set(String(process.env.ASTER_MUSE_MCP_ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean));

function readMuseCredentials(filePath = credentialsPath) {
  let value;
  try { value = JSON.parse(fs.readFileSync(filePath, 'utf8')); }
  catch { throw new Error('Aster Muse credentials are unavailable. Start Aster once, then run Aster Muse Setup.'); }
  const entry = value?.muse;
  const bootstrapPath = path.join(path.dirname(filePath), 'api-muse-bootstrap');
  let token = '';
  try { token = fs.readFileSync(bootstrapPath, 'utf8').trim(); } catch {}
  if (!entry || typeof entry.tokenHash !== 'string' || !/^[a-f0-9]{64}$/.test(entry.tokenHash) || !Array.isArray(entry.scopes) || !/^[a-f0-9]{64}$/.test(token) || crypto.createHash('sha256').update(token).digest('hex') !== entry.tokenHash) {
    throw new Error('Aster Muse credentials are invalid. Run Aster Muse Setup.');
  }
  return { token, scopes: entry.scopes.slice(), enabled: entry.enabled === true };
}

function equalToken(supplied, expected) {
  if (typeof supplied !== 'string' || !/^[a-f0-9]{64}$/i.test(supplied) || typeof expected !== 'string') return false;
  const left = Buffer.from(supplied.toLowerCase());
  const right = Buffer.from(expected);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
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

function nodeHeadersToWeb(headers) {
  const result = new Headers();
  const hopByHop = new Set(['connection', 'host', 'content-length', 'transfer-encoding', 'upgrade', 'keep-alive', 'proxy-connection']);
  for (const [name, value] of Object.entries(headers || {})) {
    if (hopByHop.has(name.toLowerCase())) continue;
    if (Array.isArray(value)) for (const item of value) result.append(name, item);
    else if (typeof value === 'string') result.set(name, value);
  }
  return result;
}

async function startMuseMcpHttpServer({ host = '127.0.0.1', port = 8790, credentialsFile = credentialsPath } = {}) {
  if (host !== '127.0.0.1') throw new Error('Aster Muse MCP must bind to 127.0.0.1. Use an HTTPS tunnel for remote access.');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('ASTER_MUSE_MCP_PORT must be an integer from 1 to 65535.');

  const initial = readMuseCredentials(credentialsFile);
  if (!initial.enabled) throw new Error('Aster Muse integration is disabled. Run Aster Muse On and restart Aster.');

  const { createMcpHandler } = await import('@modelcontextprotocol/server');
  const handler = createMcpHandler(async (context) => {
    const authInfo = context?.authInfo;
    if (!authInfo || authInfo.clientId !== 'muse' || !Array.isArray(authInfo.scopes)) {
      throw new Error('Muse client authentication is required.');
    }
    const current = readMuseCredentials(credentialsFile);
    if (!current.enabled || !equalToken(authInfo.token, current.token)) throw new Error('Muse access has been disabled or revoked.');
    return createMcpServer({ clientName: 'muse', token: current.token, serverName: 'aster-muse' });
  }, {
    legacy: 'stateless',
    maxRequestBodySize: MAX_BODY_BYTES,
    onerror: (error) => process.stderr.write('Aster Muse MCP request failed: ' + String(error?.message || error).slice(0, 240) + '\n')
  });

  const limiter = createRequestLimiter({ filePath: path.join(path.dirname(credentialsFile), 'muse-mcp-requests.sqlite') });
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    let requestHost = '';
    try { requestHost = new URL('http://' + String(req.headers.host || '')).hostname.toLowerCase(); } catch {}
    if (!requestHost || !allowedHosts.has(requestHost)) {
      res.writeHead(403, { 'Cache-Control': 'no-store' });
      res.end('Host is not allowed for the Muse MCP gateway.');
      return;
    }
    const origin = String(req.headers.origin || '');
    if (origin && !allowedOrigins.has(origin)) {
      res.writeHead(403, { 'Cache-Control': 'no-store' });
      res.end('Origin is not allowed for the Muse MCP gateway.');
      return;
    }
    if (url.pathname === '/health' && req.method === 'GET') {
      let current;
      try { current = readMuseCredentials(credentialsFile); }
      catch { current = { enabled: false }; }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify({ service: 'aster-muse-mcp', enabled: current.enabled, transport: 'streamable-http', bind: '127.0.0.1', port }));
      return;
    }
    if (url.pathname !== '/mcp') {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'Not found.' }));
      return;
    }
    if (!['POST', 'GET', 'DELETE'].includes(req.method)) {
      res.writeHead(405, { Allow: 'GET, POST, DELETE', 'Cache-Control': 'no-store' });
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
    const authorization = String(req.headers.authorization || '');
    const supplied = /^Bearer\s+([a-f0-9]{64})$/i.exec(authorization)?.[1] || '';
    if (!equalToken(supplied, credentials.token)) {
      res.writeHead(401, { 'WWW-Authenticate': 'Bearer', 'Cache-Control': 'no-store' });
      res.end('Invalid Muse bearer credential.');
      return;
    }

    const rate = limiter.consume('muse');
    if (!rate.allowed) {
      res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': String(rate.retryAfterSeconds) });
      res.end(JSON.stringify({ error: 'Muse MCP rate limit exceeded.', retryAfterSeconds: rate.retryAfterSeconds }));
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
      const headers = nodeHeadersToWeb(req.headers);
      const hasBody = !['GET', 'HEAD'].includes(req.method);
      const request = new Request('http://127.0.0.1' + url.pathname + url.search, {
        method: req.method,
        headers,
        ...(hasBody ? { body: Readable.toWeb(req), duplex: 'half' } : {})
      });
      let audit = { method: 'unknown', tool: null };
      if (hasBody) {
        try {
          const payload = await request.clone().json();
          audit.method = String(payload?.method || payload?.type || 'request');
          audit.tool = payload?.params?.name || payload?.params?.toolName || null;
        } catch {}
      }
      const response = await handler.fetch(request, {
        authInfo: { token: credentials.token, clientId: 'muse', scopes: credentials.scopes }
      });
      auditRequest(audit.method, audit.tool);
      res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
      if (!response.body) { res.end(); return; }
      Readable.fromWeb(response.body).on('error', () => res.destroy()).pipe(res);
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
      server.requestTimeout = 30000;
      server.headersTimeout = 10000;
      server.keepAliveTimeout = 5000;
      resolve();
    });
  });

  return {
    host,
    port,
    close: async () => {
      try { await handler.close?.(); } finally {
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
        limiter.close();
      }
    }
  };
}

module.exports = { startMuseMcpHttpServer, readMuseCredentials, equalToken, auditRequest };
