'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { PermissionFlagsBits } = require('discord.js');
const { spawn } = require('node:child_process');

function startDashboard({ client, config, getActivity, port = Number(process.env.ASTER_DASHBOARD_PORT || 8787) }) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('ASTER_DASHBOARD_PORT must be an integer from 0 to 65535.');
  }

  const token = crypto.randomBytes(32).toString('hex');
  const htmlPath = path.join(__dirname, '..', 'public', 'dashboard.html');
  const manifestPath = path.join(__dirname, '..', 'public', 'manifest.webmanifest');
  const staticAssets = new Map([
    ['/dashboard.css', { path: path.join(__dirname, '..', 'public', 'dashboard.css'), type: 'text/css; charset=utf-8' }],
    ['/dashboard.js', { path: path.join(__dirname, '..', 'public', 'dashboard.js'), type: 'text/javascript; charset=utf-8' }]
  ]);
  const rateLimits = new Map();

  function sendJson(res, status, data) {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer'
    });
    res.end(JSON.stringify(data));
  }

  function safeHost(req) {
    const host = String(req.headers.host || '').toLowerCase();
    const hostname = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.split(':')[0];
    return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]';
  }

  function authorised(req) {
    const supplied = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
    const expected = Buffer.from(token);
    return /^Bearer\s+/i.test(String(req.headers.authorization || '')) &&
      supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
  }

  function validOrigin(req) {
    const origin = req.headers.origin;
    if (!origin) return true;
    try {
      const parsed = new URL(origin);
      return parsed.protocol === 'http:' && parsed.host.toLowerCase() === String(req.headers.host || '').toLowerCase();
    } catch {
      return false;
    }
  }

  function allowRequest(req, res) {
    if (!safeHost(req)) {
      sendJson(res, 403, { error: 'Dashboard accepts local-device connections only.' });
      return false;
    }
    return true;
  }

  function rateLimit(req, res) {
    const now = Date.now();
    const key = req.socket.remoteAddress || 'local';
    const current = rateLimits.get(key) || { start: now, count: 0 };
    if (now - current.start > 60000) {
      current.start = now;
      current.count = 0;
    }
    current.count += 1;
    rateLimits.set(key, current);
    if (rateLimits.size > 20) {
      for (const [address, item] of rateLimits) {
        if (now - item.start > 120000) rateLimits.delete(address);
      }
    }
    if (current.count > 30) {
      sendJson(res, 429, { error: 'Too many dashboard actions. Wait a minute and try again.' });
      return false;
    }
    return true;
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 12000) {
          reject(new Error('Request body too large.'));
          req.pause();
          req.removeAllListeners('data');
          req.resume();
        }
      });
      req.on('end', () => {
        try {
          resolve(JSON.parse(body || '{}'));
        } catch {
          reject(new Error('Invalid JSON request.'));
        }
      });
      req.on('error', reject);
    });
  }

  function snapshot() {
    const servers = [];
    const channels = [];
    for (const guild of client.guilds.cache.values()) {
      const allowed = config.allowedGuildIds.includes(guild.id);
      servers.push({ id: guild.id, name: guild.name, allowed });
      if (!allowed) continue;
      for (const channel of guild.channels.cache.values()) {
        if (!channel || channel.isThread() || !channel.isTextBased() || !channel.isSendable()) continue;
        const permissions = channel.permissionsFor(client.user);
        if (!permissions?.has(PermissionFlagsBits.SendMessages)) continue;
        channels.push({
          id: channel.id,
          name: channel.name || 'channel',
          guildId: guild.id,
          guildName: guild.name
        });
      }
    }

    return {
      status: client.isReady() ? 'online' : 'offline',
      username: client.user?.tag || null,
      userId: client.user?.id || null,
      latency: client.isReady() ? client.ws.ping : null,
      provider: config.aiProvider,
      aiEnabled: false,
      memoryEnabled: false,
      uptimeSeconds: client.isReady() ? Math.floor(process.uptime()) : null,
      nodeVersion: process.version,
      platform: process.platform,
      servers,
      channels,
      activity: getActivity()
    };
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (!allowRequest(req, res)) return;

    if (req.method === 'GET' && staticAssets.has(url.pathname)) {
      try {
        const asset = staticAssets.get(url.pathname);
        res.writeHead(200, {
          'Content-Type': asset.type,
          'Cache-Control': 'no-cache',
          'X-Content-Type-Options': 'nosniff'
        });
        res.end(fs.readFileSync(asset.path));
      } catch {
        sendJson(res, 404, { error: 'Dashboard asset unavailable.' });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/manifest.webmanifest') {
      try {
        res.writeHead(200, {
          'Content-Type': 'application/manifest+json; charset=utf-8',
          'Cache-Control': 'no-cache',
          'X-Content-Type-Options': 'nosniff'
        });
        res.end(fs.readFileSync(manifestPath, 'utf8'));
      } catch {
        sendJson(res, 404, { error: 'Manifest unavailable.' });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/') {
      try {
        const html = fs.readFileSync(htmlPath, 'utf8').replace('__ASTER_DASHBOARD_TOKEN__', token);
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
          'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
          'Content-Security-Policy': "default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
        });
        res.end(html);
      } catch {
        sendJson(res, 500, { error: 'Dashboard files could not be loaded.' });
      }
      return;
    }

    if (!url.pathname.startsWith('/api/')) {
      sendJson(res, 404, { error: 'Not found.' });
      return;
    }
    if (!authorised(req)) {
      sendJson(res, 401, { error: 'Dashboard session expired. Reopen the dashboard from Termux.' });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/state') {
      try {
        sendJson(res, 200, snapshot());
      } catch {
        sendJson(res, 500, { error: 'Could not read Aster status.' });
      }
      return;
    }

    if (req.method === 'POST' && (url.pathname === '/api/send' || url.pathname === '/api/reply')) {
      if (!validOrigin(req)) {
        sendJson(res, 403, { error: 'Request origin rejected.' });
        return;
      }
      if (!rateLimit(req, res)) return;
      if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
        sendJson(res, 415, { error: 'Requests must use application/json.' });
        return;
      }

      readBody(req).then(async (body) => {
        const channelId = String(body.channelId || '');
        const content = String(body.content || '').trim();
        const messageId = String(body.messageId || '');
        if (!channelId || !content) return sendJson(res, 400, { error: 'Choose a channel and enter a message.' });
        if (content.length > 2000) return sendJson(res, 400, { error: 'Discord messages must be 2,000 characters or fewer.' });
        if (!client.isReady()) return sendJson(res, 503, { error: 'Aster is not connected to Discord.' });

        const channel = await client.channels.fetch(channelId);
        if (!channel || !channel.isTextBased() || !channel.isSendable() || !channel.guildId ||
            !config.allowedGuildIds.includes(channel.guildId) ||
            !channel.permissionsFor(client.user)?.has(PermissionFlagsBits.SendMessages)) {
          return sendJson(res, 403, { error: 'Sending is blocked for this channel.' });
        }

        let sent;
        if (url.pathname === '/api/reply') {
          if (!messageId || !channel.messages) return sendJson(res, 400, { error: 'Select a message to reply to.' });
          const target = await channel.messages.fetch(messageId);
          sent = await channel.send({
            content,
            reply: { messageReference: target.id },
            allowedMentions: { parse: [], repliedUser: false }
          });
        } else {
          sent = await channel.send({ content, allowedMentions: { parse: [] } });
        }
        sendJson(res, 200, { ok: true, messageId: sent.id });
      }).catch((error) => {
        sendJson(res, 400, { error: error.message || 'Message could not be sent.' });
      });
      return;
    }

    sendJson(res, 404, { error: 'Not found.' });
  });

  server.on('error', (error) => {
    console.error('Aster dashboard server error:', error.message);
  });

  const ready = new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', reject);
      const address = server.address();
      console.log('Aster Dashboard ready at http://127.0.0.1:' + address.port);
      console.log('Dashboard is private to this phone (loopback only).');
      resolve(address);
    });
  });

  return {
    ready,
    get url() {
      const address = server.address();
      return address ? 'http://127.0.0.1:' + address.port : null;
    },
    open() {
      const address = server.address();
      if (!address) {
        console.log('Dashboard server is not ready yet.');
        return;
      }
      const target = 'http://127.0.0.1:' + address.port;
      const opener = spawn('termux-open-url', [target], { stdio: 'ignore' });
      opener.on('error', () => console.log('Open this address in your phone browser: ' + target));
    },
    close() {
      if (server.listening) server.close();
    }
  };
}

module.exports = { startDashboard };
