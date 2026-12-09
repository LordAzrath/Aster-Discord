'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { ensureApiCredentials } = require('./services/api-credentials');
const { createApprovalBroker } = require('./services/approval-broker');
const { openApiDocument } = require('./services/openapi');

function startApiServer({
  client, config, discordService, eventEngine = null, getActivity = () => [],
  port = 8788,
  host = '127.0.0.1',
  credentialsPath = path.join(__dirname, '..', 'data', 'api-credentials.json'),
  credentials = null,
  approvalBroker = null
} = {}) {
  if (!client || !config || !discordService) throw new TypeError('client, config and discordService are required.');
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('ASTER_API_PORT must be an integer from 0 to 65535.');
  if (host !== '127.0.0.1') throw new Error('Aster API may bind only to 127.0.0.1.');
  const auth = credentials || ensureApiCredentials(credentialsPath);
  const broker = approvalBroker || createApprovalBroker({ discordService });
  const rateLimits = new Map();
  const swaggerDir = require('swagger-ui-dist').getAbsoluteFSPath();
  const swaggerAssets = new Map([
    ['swagger-ui.css', 'text/css; charset=utf-8'],
    ['swagger-ui-bundle.js', 'text/javascript; charset=utf-8'],
    ['swagger-ui-standalone-preset.js', 'text/javascript; charset=utf-8'],
    ['favicon-32x32.png', 'image/png']
  ]);

  function send(res, status, value, type = 'application/json; charset=utf-8') {
    res.writeHead(status, {
      'Content-Type': type, 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY'
    });
    res.end(type.startsWith('application/json') ? JSON.stringify(value) : value);
  }

  function safeHost(req) {
    const hostHeader = String(req.headers.host || '').toLowerCase();
    const hostname = hostHeader.startsWith('[') ? hostHeader.slice(0, hostHeader.indexOf(']') + 1) : hostHeader.split(':')[0];
    return hostname === '127.0.0.1' || hostname === 'localhost';
  }

  function authenticate(req, scope) {
    const header = String(req.headers.authorization || '');
    if (!/^Bearer\s+[a-f0-9]{64}$/i.test(header)) return null;
    const suppliedToken = header.replace(/^Bearer\s+/i, '').toLowerCase();
    for (const [clientName, entry] of Object.entries(auth)) {
      if (!entry) continue;
      const expectedValue = typeof entry.token === 'string' ? entry.token : entry.tokenHash;
      if (typeof expectedValue !== 'string') continue;
      const candidateValue = typeof entry.token === 'string'
        ? suppliedToken
        : crypto.createHash('sha256').update(suppliedToken).digest('hex');
      const supplied = Buffer.from(candidateValue);
      const expected = Buffer.from(expectedValue);
      if (supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected)) {
        return Array.isArray(entry.scopes) && entry.scopes.includes(scope) ? clientName : false;
      }
    }
    return null;
  }

  function limited(req, res, clientName, write = false) {
    const now = Date.now();
    const key = clientName + ':' + (write ? 'write' : 'read');
    const item = rateLimits.get(key) || { start: now, count: 0 };
    if (now - item.start >= 60000) { item.start = now; item.count = 0; }
    item.count++;
    rateLimits.set(key, item);
    if (item.count > (write ? 20 : 120)) {
      send(res, 429, { error: 'Rate limit exceeded. Retry after the current minute.' });
      return false;
    }
    return true;
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let body = '';
      let tooLarge = false;
      req.on('data', (chunk) => {
        if (tooLarge) return;
        body += chunk.toString('utf8');
        if (Buffer.byteLength(body, 'utf8') > 16000) {
          tooLarge = true;
          reject(new Error('Request body exceeds 16 KB.'));
          req.pause();
          req.removeAllListeners('data');
          req.resume();
        }
      });
      req.on('end', () => {
        if (tooLarge) return;
        try {
          const value = JSON.parse(body || '{}');
          if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
          resolve(value);
        } catch { reject(new Error('Request body must be a JSON object.')); }
      });
      req.on('error', reject);
    });
  }

  function status() {
    return {
      name: 'Aster', version: '1.1.0', status: client.isReady() ? 'online' : 'offline',
      uptimeSeconds: Math.floor(process.uptime()), nodeVersion: process.version,
      provider: config.aiProvider || 'mock', aiEnabled: false, persistentMemoryEnabled: false,
      eventHealth: eventEngine?.getHealth?.() || null
    };
  }

  function listGuilds() {
    return [...client.guilds.cache.values()]
      .filter((guild) => config.allowedGuildIds.includes(guild.id))
      .map((guild) => ({
        id: guild.id, name: guild.name, memberCount: Number.isInteger(guild.memberCount) ? guild.memberCount : null,
        approximate: false
      }));
  }

  async function guildChannels(guildId) {
    if (!config.allowedGuildIds.includes(guildId)) return null;
    const guild = await client.guilds.fetch(guildId);
    const channels = await guild.channels.fetch();
    return [...channels.values()].filter(Boolean).filter((channel) => {
      const permissions = channel.permissionsFor(client.user);
      return permissions?.has('ViewChannel');
    }).map((channel) => ({
      id: channel.id, name: channel.name || 'channel', type: channel.type,
      topic: channel.topic || null, position: Number.isInteger(channel.position) ? channel.position : null,
      parentId: channel.parentId || null, isThread: Boolean(channel.isThread?.()),
      nsfw: Boolean(channel.nsfw), rateLimitPerUser: channel.rateLimitPerUser || 0
    }));
  }

  async function guildRoles(guildId) {
    if (!config.allowedGuildIds.includes(guildId)) return null;
    const guild = await client.guilds.fetch(guildId);
    const roles = await guild.roles.fetch();
    return [...roles.values()].map((role) => ({
      id: role.id, name: role.name, position: role.position, color: role.hexColor,
      hoist: role.hoist, mentionable: role.mentionable, managed: role.managed,
      permissions: role.permissions.bitfield.toString(), permissionNames: role.permissions.toArray()
    })).sort((a, b) => b.position - a.position);
  }

  async function guildMember(guildId, userId) {
    if (!config.allowedGuildIds.includes(guildId)) return null;
    const guild = await client.guilds.fetch(guildId);
    const member = await guild.members.fetch(userId);
    const user = member.user;
    return {
      id: user.id, username: user.username, globalName: user.globalName || null,
      nickname: member.nickname || null, displayName: member.displayName,
      bot: Boolean(user.bot), avatarUrl: member.displayAvatarURL({ size: 256 }),
      userAvatarUrl: user.displayAvatarURL({ size: 256 }),
      bannerUrl: typeof user.bannerURL === 'function' ? user.bannerURL({ size: 512 }) : null,
      accentColor: user.accentColor ?? null,
      roleIds: [...member.roles.cache.keys()],
      roles: [...member.roles.cache.values()].map((role) => ({ id: role.id, name: role.name })),
      joinedAt: member.joinedAt?.toISOString() || null
    };
  }

  async function channelPermissions(guildId, channelId, memberId = null) {
    if (!config.allowedGuildIds.includes(guildId)) return null;
    const guild = await client.guilds.fetch(guildId);
    const channel = await client.channels.fetch(channelId);
    if (!channel || channel.guildId !== guildId || !channel.permissionsFor(client.user)?.has('ViewChannel')) return null;
    const subject = memberId ? await guild.members.fetch(memberId) : client.user;
    const effective = channel.permissionsFor(subject);
    const overwrites = [...(channel.permissionOverwrites?.cache?.values?.() || [])].map((overwrite) => ({
      id: overwrite.id, type: overwrite.type,
      name: overwrite.type === 0 ? guild.roles.cache.get(overwrite.id)?.name || null : guild.members.cache?.get(overwrite.id)?.displayName || null,
      allow: overwrite.allow.bitfield.toString(), allowPermissions: overwrite.allow.toArray(),
      deny: overwrite.deny.bitfield.toString(), denyPermissions: overwrite.deny.toArray()
    }));
    return {
      guildId, channelId: channel.id, channelName: channel.name || null,
      subject: memberId ? { type: 'member', id: memberId } : { type: 'bot', id: client.user.id },
      effectivePermissions: effective?.bitfield?.toString() || '0',
      effectivePermissionNames: effective?.toArray?.() || [],
      permissionOverwrites: overwrites
    };
  }

  async function attachTargetName(input) {
    if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
    const channel = await client.channels.fetch(String(input.channelId || ''));
    if (!channel || !channel.guildId || !config.allowedGuildIds.includes(channel.guildId)) {
      throw new Error('This channel is not in an allowlisted server.');
    }
    const guild = client.guilds.cache.get(channel.guildId);
    input.targetName = (guild?.name || 'Allowlisted server') + ' / #' + (channel.name || channel.id);
    return input;
  }

  function publishPendingAction(proposal) {
    eventEngine?.publish?.({
      source: 'api', category: 'diagnostic', severity: 'warning',
      title: 'Aster action awaiting approval',
      body: proposal.title + ' requested for ' + proposal.targetName + '. Review it in Companion → Actions.',
      dedupeKey: 'api-action:' + proposal.id
    });
  }

  function activitySummary() {
    const items = Array.isArray(getActivity()) ? getActivity().slice(0, 50) : [];
    return {
      count: items.length,
      items: items.map((item) => ({
        source: String(item.source || 'activity').slice(0, 32),
        category: String(item.category || item.eventType || 'event').slice(0, 40),
        severity: String(item.severity || (item.alert ? 'alert' : 'info')).slice(0, 16),
        time: item.time || item.createdAt || null,
        guildName: item.guildName || null,
        channelName: item.channelName || null
      }))
    };
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (!safeHost(req)) return send(res, 403, { error: 'Aster API accepts local-device connections only.' });

    if (req.method === 'GET' && url.pathname === '/openapi.json') return send(res, 200, openApiDocument);
    if (req.method === 'GET' && url.pathname === '/docs') {
      const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Aster API</title><link rel="stylesheet" href="/docs/swagger-ui.css"></head><body><div id="swagger-ui"></div><script src="/docs/swagger-ui-bundle.js"></script><script src="/docs/swagger-ui-standalone-preset.js"></script><script src="/docs/swagger-init.js"></script></body></html>';
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'"
      });
      return res.end(html);
    }
    if (req.method === 'GET' && url.pathname.startsWith('/docs/')) {
      const name = url.pathname.slice('/docs/'.length);
      if (name === 'swagger-init.js') return send(res, 200, 'window.onload=()=>SwaggerUIBundle({url:"/openapi.json",dom_id:"#swagger-ui",deepLinking:true,presets:[SwaggerUIBundle.presets.apis,SwaggerUIStandalonePreset],layout:"StandaloneLayout"});', 'text/javascript; charset=utf-8');
      if (!swaggerAssets.has(name)) return send(res, 404, { error: 'Documentation asset not found.' });
      try { return send(res, 200, fs.readFileSync(path.join(swaggerDir, name)), swaggerAssets.get(name)); }
      catch { return send(res, 404, { error: 'Documentation asset unavailable.' }); }
    }

    if (!url.pathname.startsWith('/api/v1/')) return send(res, 404, { error: 'Not found.' });
    const isWrite = ['POST', 'PATCH', 'DELETE'].includes(req.method);
    const requiredScope = url.pathname.includes('/approve') ? 'approve'
      : url.pathname.includes('/reject') ? 'reject'
        : url.pathname === '/api/v1/actions/pending' || url.pathname === '/api/v1/actions/audit' ? 'review'
          : isWrite ? 'propose' : 'read';
    const clientName = authenticate(req, requiredScope);
    if (clientName === null) return send(res, 401, { error: 'A valid Aster API credential is required.' });
    if (clientName === false) return send(res, 403, { error: 'This API credential does not have the required scope.' });
    if (!limited(req, res, clientName, isWrite)) return;
    if (isWrite && !String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
      return send(res, 415, { error: 'Write requests must use application/json.' });
    }

    try {
      if (req.method === 'GET' && url.pathname === '/api/v1/health') {
        return send(res, 200, { ok: true, api: '1.1.0', gatewayConnected: client.isReady(), uptimeSeconds: Math.floor(process.uptime()) });
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/status') return send(res, 200, status());
      if (req.method === 'GET' && url.pathname === '/api/v1/discord/status') {
        return send(res, 200, { connected: client.isReady(), username: client.user?.tag || null, latencyMs: client.isReady() ? client.ws.ping : null });
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/guilds') return send(res, 200, { guilds: listGuilds() });
      const rolesMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/roles$/);
      if (req.method === 'GET' && rolesMatch) {
        const roles = await guildRoles(rolesMatch[1]);
        return roles ? send(res, 200, { guildId: rolesMatch[1], roles }) : send(res, 404, { error: 'Guild is not allowlisted.' });
      }
      const memberMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/members\/([0-9]{17,20})$/);
      if (req.method === 'GET' && memberMatch) {
        const member = await guildMember(memberMatch[1], memberMatch[2]);
        return member ? send(res, 200, member) : send(res, 404, { error: 'Guild is not allowlisted.' });
      }
      const permissionsMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/channels\/([0-9]{17,20})\/permissions$/);
      if (req.method === 'GET' && permissionsMatch) {
        const memberId = url.searchParams.get('memberId');
        if (memberId && !/^[0-9]{17,20}$/.test(memberId)) return send(res, 400, { error: 'memberId must be a valid Discord ID.' });
        const result = await channelPermissions(permissionsMatch[1], permissionsMatch[2], memberId);
        return result ? send(res, 200, result) : send(res, 404, { error: 'Channel is not in the requested allowlisted guild.' });
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/activity') return send(res, 200, activitySummary());
      if (req.method === 'GET' && url.pathname === '/api/v1/capabilities') {
        return send(res, 200, {
          version: '1.1.0', transports: ['rest', 'mcp-stdio'],
          reads: ['health', 'status', 'discord-status', 'guilds', 'channels', 'roles', 'channel-permissions', 'guild-member-by-id', 'activity', 'capabilities'],
          memberListing: false, memberListingReason: 'Bulk member listing requires the privileged Server Members Intent, which Aster does not enable.',
          writes: ['send-message', 'reply', 'create-thread', 'create-forum-post', 'edit-own-message', 'delete-own-message'],
          writeMode: 'approval-required', approvalSurface: 'Aster Companion',
          deferred: ['moderation', 'role-management-writes', 'permission-modification', 'bulk-member-listing', 'arbitrary-shell', 'filesystem']
        });
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/actions/pending') return send(res, 200, { actions: broker.listPending() });
      if (req.method === 'GET' && url.pathname === '/api/v1/actions/audit') return send(res, 200, { entries: broker.getAudit() });

      const guildMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})(?:\/(channels))?$/);
      if (req.method === 'GET' && guildMatch) {
        const guildId = guildMatch[1];
        if (!config.allowedGuildIds.includes(guildId)) return send(res, 404, { error: 'Guild not found or not allowlisted.' });
        if (guildMatch[2] === 'channels') {
          const channels = await guildChannels(guildId);
          return send(res, 200, { guildId, channels: channels || [] });
        }
        const guild = await client.guilds.fetch(guildId);
        return send(res, 200, { id: guild.id, name: guild.name, memberCount: guild.memberCount, description: guild.description || null });
      }

      if (req.method === 'POST' && url.pathname.startsWith('/api/v1/actions/')) {
        const body = await readBody(req);
        let type, input;
        if (url.pathname === '/api/v1/actions/messages') {
          type = 'send_message'; input = body;
        } else if (url.pathname === '/api/v1/actions/threads') {
          type = 'create_thread'; input = body;
        } else {
          const replyMatch = url.pathname.match(/^\/api\/v1\/actions\/messages\/([0-9]{17,20})\/replies$/);
          const forumMatch = url.pathname.match(/^\/api\/v1\/actions\/forums\/([0-9]{17,20})\/posts$/);
          const approveMatch = url.pathname.match(/^\/api\/v1\/actions\/([a-f0-9-]{36})\/(approve|reject)$/i);
          if (replyMatch) { type = 'reply_to_message'; input = { ...body, messageId: replyMatch[1] }; }
          else if (forumMatch) { type = 'create_forum_post'; input = { ...body, channelId: forumMatch[1] }; }
          else if (approveMatch) {
            if (approveMatch[2] === 'approve') {
              const result = await broker.approve(approveMatch[1], { actor: clientName, confirmation: String(body.confirmation || '') });
              return send(res, 200, result);
            }
            return send(res, 200, broker.reject(approveMatch[1], { actor: clientName }));
          } else return send(res, 404, { error: 'Unknown action route.' });
        }
        const proposal = broker.propose({ client: clientName, type, input: await attachTargetName(input), idempotencyKey: req.headers['idempotency-key'] });
        publishPendingAction(proposal);
        return send(res, 202, { action: proposal });
      }

      const messageMatch = url.pathname.match(/^\/api\/v1\/actions\/messages\/([0-9]{17,20})$/);
      if (messageMatch && (req.method === 'PATCH' || req.method === 'DELETE')) {
        const body = await readBody(req);
        const type = req.method === 'PATCH' ? 'edit_own_message' : 'delete_own_message';
        const proposal = broker.propose({
          client: clientName, type,
          input: await attachTargetName({ ...body, messageId: messageMatch[1] }),
          idempotencyKey: req.headers['idempotency-key']
        });
        publishPendingAction(proposal);
        return send(res, 202, { action: proposal });
      }

      return send(res, 404, { error: 'Unknown API route.' });
    } catch (error) {
      const message = String(error?.message || 'Request failed').slice(0, 240);
      const statusCode = /no longer pending|expired/.test(message) ? 409
        : /exceeds 16 KB/.test(message) ? 413
          : /allowlisted|not found|unavailable|Unknown Member/.test(message) ? 404 : 400;
      return send(res, statusCode, { error: message });
    }
  });

  server.requestTimeout = 15000;
  server.headersTimeout = 12000;
  server.keepAliveTimeout = 5000;
  server.on('error', (error) => console.error('Aster API server error:', error.message));
  server.on('clientError', (_error, socket) => { if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); });
  const ready = new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      const address = server.address();
      console.log('Aster API ready at http://127.0.0.1:' + address.port + ' (loopback only).');
      console.log('Interactive API documentation: http://127.0.0.1:' + address.port + '/docs');
      resolve(address);
    });
  });
  return Object.freeze({
    ready,
    get url() { const address = server.address(); return address ? 'http://127.0.0.1:' + address.port : null; },
    close() { if (server.listening) server.close(); },
    broker
  });
}

module.exports = { startApiServer };
