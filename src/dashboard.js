'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { PermissionFlagsBits } = require('discord.js');
const { spawn } = require('node:child_process');

function startDashboard({ client, config, getActivity, accessFilePath = null, logDirectory = null, port = Number(process.env.ASTER_DASHBOARD_PORT || 8787) }) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('ASTER_DASHBOARD_PORT must be an integer from 0 to 65535.');
  const token = crypto.randomBytes(32).toString('hex');
  const root = path.join(__dirname, '..');
  const htmlPath = path.join(root, 'public', 'dashboard.html');
  const manifestPath = path.join(root, 'public', 'manifest.webmanifest');
  const accessPath = accessFilePath || path.join(root, 'data', 'access-control.json');
  const logsPath = logDirectory || path.join(root, 'logs');
  const staticAssets = new Map([
    ['/dashboard.css', { path: path.join(root, 'public', 'dashboard.css'), type: 'text/css; charset=utf-8' }],
    ['/dashboard.js', { path: path.join(root, 'public', 'dashboard.js'), type: 'text/javascript; charset=utf-8' }],
    ['/sw.js', { path: path.join(root, 'public', 'sw.js'), type: 'text/javascript; charset=utf-8' }],
    ['/aster-icon.svg', { path: path.join(root, 'public', 'aster-icon.svg'), type: 'image/svg+xml' }]
  ]);
  const rateLimits = new Map();

  function sendJson(res, status, data) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    res.end(JSON.stringify(data));
  }
  function safeHost(req) {
    const host = String(req.headers.host || '').toLowerCase();
    const hostname = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.split(':')[0];
    return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]';
  }
  function authorised(req) {
    const header = String(req.headers.authorization || '');
    const supplied = Buffer.from(header.replace(/^Bearer\s+/i, ''));
    const expected = Buffer.from(token);
    return /^Bearer\s+/i.test(header) && supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
  }
  function validOrigin(req) {
    if (!req.headers.origin) return true;
    try { const parsed = new URL(req.headers.origin); return parsed.protocol === 'http:' && parsed.host.toLowerCase() === String(req.headers.host || '').toLowerCase(); }
    catch { return false; }
  }
  function rateLimit(req, res) {
    const now = Date.now(), key = req.socket.remoteAddress || 'local';
    const current = rateLimits.get(key) || { start: now, count: 0 };
    if (now - current.start > 60000) { current.start = now; current.count = 0; }
    current.count++; rateLimits.set(key, current);
    if (rateLimits.size > 20) for (const [address, item] of rateLimits) if (now - item.start > 120000) rateLimits.delete(address);
    if (current.count > 30) { sendJson(res, 429, { error: 'Too many dashboard actions. Wait a minute and try again.' }); return false; }
    return true;
  }
  function readBody(req) {
    return new Promise((resolve, reject) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 12000) { reject(new Error('Request body too large.')); req.pause(); req.removeAllListeners('data'); req.resume(); }
      });
      req.on('end', () => { try { resolve(JSON.parse(body || '{}')); } catch { reject(new Error('Invalid JSON request.')); } });
      req.on('error', reject);
    });
  }
  function persistAccess() {
    fs.mkdirSync(path.dirname(accessPath), { recursive: true });
    const temporary = accessPath + '.tmp';
    fs.writeFileSync(temporary, JSON.stringify({ authorisedUserIds: config.authorisedUserIds, allowedGuildIds: config.allowedGuildIds }, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(temporary, accessPath);
  }
  function isSnowflake(value) { return /^\d{17,20}$/.test(String(value || '')); }
  function snapshot() {
    const servers = [], channels = [];
    for (const guild of client.guilds.cache.values()) {
      const allowed = config.allowedGuildIds.includes(guild.id);
      servers.push({ id: guild.id, name: guild.name, allowed });
      if (!allowed) continue;
      for (const channel of guild.channels.cache.values()) {
        if (!channel || channel.isThread?.() || !channel.isTextBased?.()) continue;
        const permissions = channel.permissionsFor(client.user);
        const canRead = permissions?.has(PermissionFlagsBits.ViewChannel) && permissions?.has(PermissionFlagsBits.ReadMessageHistory);
        const canSend = channel.isSendable?.() && permissions?.has(PermissionFlagsBits.SendMessages);
        if (!canRead && !canSend) continue;
        channels.push({ id: channel.id, name: channel.name || 'channel', guildId: guild.id, guildName: guild.name, canRead: Boolean(canRead), canSend: Boolean(canSend) });
      }
    }
    return {
      status: client.isReady() ? 'online' : 'offline', username: client.user?.tag || null, userId: client.user?.id || null,
      latency: client.isReady() ? client.ws.ping : null, provider: config.aiProvider, aiEnabled: false, memoryEnabled: false,
      uptimeSeconds: client.isReady() ? Math.floor(process.uptime()) : null, nodeVersion: process.version, platform: process.platform,
      servers, channels, activity: getActivity(), authorisedUsers: config.authorisedUserIds.slice(),
      ownerUserIds: config.ownerUserIds.slice(), allowedGuildIds: config.allowedGuildIds.slice()
    };
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (!safeHost(req)) { sendJson(res, 403, { error: 'Dashboard accepts local-device connections only.' }); return; }
    if (req.method === 'GET' && staticAssets.has(url.pathname)) {
      try { const asset = staticAssets.get(url.pathname); res.writeHead(200, { 'Content-Type': asset.type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' }); res.end(fs.readFileSync(asset.path)); }
      catch { sendJson(res, 404, { error: 'Dashboard asset unavailable.' }); }
      return;
    }
    if (req.method === 'GET' && url.pathname === '/manifest.webmanifest') {
      try { res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' }); res.end(fs.readFileSync(manifestPath, 'utf8')); }
      catch { sendJson(res, 404, { error: 'Manifest unavailable.' }); }
      return;
    }
    if (req.method === 'GET' && url.pathname === '/') {
      try {
        const html = fs.readFileSync(htmlPath, 'utf8').replace('__ASTER_DASHBOARD_TOKEN__', token);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', 'Content-Security-Policy': "default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" });
        res.end(html);
      } catch { sendJson(res, 500, { error: 'Dashboard files could not be loaded.' }); }
      return;
    }
    if (!url.pathname.startsWith('/api/')) { sendJson(res, 404, { error: 'Not found.' }); return; }
    if (!authorised(req)) { sendJson(res, 401, { error: 'Dashboard session expired. Reopen the dashboard from Termux.' }); return; }

    if (req.method === 'GET' && url.pathname === '/api/state') {
      try { sendJson(res, 200, snapshot()); } catch { sendJson(res, 500, { error: 'Could not read Aster status.' }); }
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/diagnostics') {
      try {
        const state = snapshot();
        const diagnostics = {
          generatedAt: new Date().toISOString(),
          application: { name: 'Aster', providerMode: config.aiProvider, aiEnabled: false, persistentMemoryEnabled: false },
          runtime: {
            nodeVersion: process.version,
            platform: process.platform,
            uptimeSeconds: Math.floor(process.uptime()),
            residentMemoryBytes: process.memoryUsage().rss
          },
          discord: {
            status: state.status,
            gatewayLatencyMs: state.latency,
            joinedServerCount: state.servers.length,
            allowedServerCount: state.servers.filter((item) => item.allowed).length,
            visibleChannelCount: state.channels.length,
            readableChannelCount: state.channels.filter((item) => item.canRead).length,
            sendableChannelCount: state.channels.filter((item) => item.canSend).length
          },
          activity: {
            bufferedEventCount: state.activity.length,
            alertCount: state.activity.filter((item) => item.alert).length
          },
          privacy: {
            includesMessageContent: false,
            includesDiscordUserIds: false,
            includesChannelIds: false,
            includesCredentials: false,
            messageBodiesPersisted: false
          }
        };
        sendJson(res, 200, diagnostics);
      } catch {
        sendJson(res, 500, { error: 'Could not create diagnostics report.' });
      }
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/logs') {
      try {
        const files = [path.join(logsPath, 'aster.log'), path.join(logsPath, 'companion-maintenance.log')];
        const entries = [];
        for (const file of files) {
          if (!fs.existsSync(file)) continue;
          const raw = fs.readFileSync(file, 'utf8').slice(-60000);
          const redacted = raw
            .replace(/\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{20,}\b/g, '[REDACTED_TOKEN]')
            .replace(/(DISCORD_TOKEN\s*=\s*)[^\s]+/gi, '$1[REDACTED]')
            .replace(/(Authorization:\s*Bearer\s+)[^\s]+/gi, '$1[REDACTED]');
          entries.push({ name: path.basename(file), lines: redacted.split(/\r?\n/).slice(-150).join('\n') });
        }
        return sendJson(res, 200, { logs: entries });
      } catch {
        return sendJson(res, 500, { error: 'Could not read Aster logs.' });
      }
    }
    if (req.method === 'GET' && url.pathname === '/api/messages') {
      (async () => {
        const channelId = url.searchParams.get('channelId') || '';
        if (!channelId || !client.isReady()) return sendJson(res, 400, { error: 'Choose a channel while Aster is connected.' });
        const channel = await client.channels.fetch(channelId);
        if (!channel || !channel.guildId || !config.allowedGuildIds.includes(channel.guildId) || !channel.isTextBased?.() || !channel.messages) return sendJson(res, 403, { error: 'This channel is not available for browsing.' });
        const permissions = channel.permissionsFor(client.user);
        if (!permissions?.has(PermissionFlagsBits.ViewChannel) || !permissions?.has(PermissionFlagsBits.ReadMessageHistory)) return sendJson(res, 403, { error: 'Aster needs View Channel and Read Message History permissions.' });
        const messages = await channel.messages.fetch({ limit: 30 });
        const items = [...messages.values()].reverse().map((message) => ({
          id: message.id, author: message.member?.displayName || message.author?.username || 'Unknown',
          authorId: message.author?.id || null, bot: Boolean(message.author?.bot),
          content: String(message.content || '').slice(0, 4000), time: new Date(message.createdTimestamp || Date.now()).toLocaleString(),
          attachments: [...(message.attachments?.values?.() || [])].slice(0, 5).map((item) => ({ name: item.name, url: item.url, contentType: item.contentType || null })),
          embeds: [...(message.embeds || [])].slice(0, 5).map((embed) => ({ title: embed.title || '', description: String(embed.description || '').slice(0, 1200), url: embed.url || '', type: embed.data?.type || 'rich', image: embed.image?.url || embed.thumbnail?.url || '' })),
          reactions: [...(message.reactions?.cache?.values?.() || [])].slice(0, 20).map((reaction) => ({ emoji: reaction.emoji.id ? '<:' + reaction.emoji.name + ':' + reaction.emoji.id + '>' : reaction.emoji.name, count: reaction.count || 0, me: Boolean(reaction.me) })),
          stickers: [...(message.stickers?.values?.() || [])].slice(0, 5).map((sticker) => ({ id: sticker.id, name: sticker.name, format: sticker.format })),
          components: (message.components || []).slice(0, 5).map((row) => ({ components: (row.components || []).slice(0, 5).map((component) => ({ type: component.type, label: component.label || '', style: component.style || 0, disabled: Boolean(component.disabled), url: component.url || null })) }))
        }));
        sendJson(res, 200, { channelId, messages: items });
      })().catch((error) => sendJson(res, 400, { error: error.message || 'Could not load channel messages.' }));
      return;
    }
    if (req.method === 'POST' && ['/api/send','/api/reply','/api/react','/api/admin/access'].includes(url.pathname)) {
      if (!validOrigin(req)) { sendJson(res, 403, { error: 'Request origin rejected.' }); return; }
      if (!rateLimit(req, res)) return;
      if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) { sendJson(res, 415, { error: 'Requests must use application/json.' }); return; }
      readBody(req).then(async (body) => {
        if (url.pathname === '/api/admin/access') {
          const ownerId = String(body.ownerId || ''), action = String(body.action || ''), id = String(body.id || '');
          if (!isSnowflake(ownerId) || !config.ownerUserIds.includes(ownerId)) return sendJson(res, 403, { error: 'Only a configured Aster owner can change access.' });
          if (!isSnowflake(id)) return sendJson(res, 400, { error: 'Enter a valid Discord ID (17–20 digits).' });
          if (action === 'add-user') {
            if (!config.authorisedUserIds.includes(id)) config.authorisedUserIds.push(id);
          } else if (action === 'remove-user') {
            if (config.ownerUserIds.includes(id)) return sendJson(res, 403, { error: 'Owner accounts cannot be removed here.' });
            config.authorisedUserIds.splice(0, config.authorisedUserIds.length, ...config.authorisedUserIds.filter((item) => item !== id));
          } else if (action === 'allow-server') {
            if (!client.guilds.cache.has(id)) return sendJson(res, 404, { error: 'Aster has not joined that server.' });
            if (!config.allowedGuildIds.includes(id)) config.allowedGuildIds.push(id);
          } else if (action === 'block-server') {
            config.allowedGuildIds.splice(0, config.allowedGuildIds.length, ...config.allowedGuildIds.filter((item) => item !== id));
          } else return sendJson(res, 400, { error: 'Unknown access-control action.' });
          persistAccess();
          return sendJson(res, 200, { ok: true, authorisedUsers: config.authorisedUserIds, allowedGuildIds: config.allowedGuildIds });
        }
        const channelId = String(body.channelId || ''), content = String(body.content || '').trim(), messageId = String(body.messageId || '');
        if (!channelId || !client.isReady()) return sendJson(res, 400, { error: 'Choose a channel while Aster is connected.' });
        const channel = await client.channels.fetch(channelId);
        if (!channel || !channel.isTextBased() || !channel.guildId || !config.allowedGuildIds.includes(channel.guildId)) return sendJson(res, 403, { error: 'This channel is not in an allowlisted server.' });
        if (url.pathname === '/api/react') {
          const emoji = String(body.emoji || '').trim();
          if (!messageId || !emoji || emoji.length > 100 || !channel.messages) return sendJson(res, 400, { error: 'Choose a message and a valid emoji.' });
          if (!channel.permissionsFor(client.user)?.has(PermissionFlagsBits.AddReactions)) return sendJson(res, 403, { error: 'Aster needs Add Reactions permission in this channel.' });
          const target = await channel.messages.fetch(messageId);
          await target.react(emoji);
          return sendJson(res, 200, { ok: true, messageId, emoji });
        }
        if (!channel.isSendable() || !channel.permissionsFor(client.user)?.has(PermissionFlagsBits.SendMessages)) return sendJson(res, 403, { error: 'Aster cannot send messages in this channel.' });
        if (content.length > 2000) return sendJson(res, 400, { error: 'Discord messages must be 2,000 characters or fewer.' });
        const embedInput = body.embed && typeof body.embed === 'object' ? body.embed : null;
        const mediaUrl = String(body.mediaUrl || '').trim();
        const stickerIds = Array.isArray(body.stickerIds) ? body.stickerIds.map(String).slice(0, 3) : [];
        if (mediaUrl && (!/^https:\/\//i.test(mediaUrl) || mediaUrl.length > 1500)) return sendJson(res, 400, { error: 'Media URL must be a valid HTTPS URL.' });
        const payload = { content, allowedMentions: { parse: [] } };
        if (embedInput) {
          const embed = {};
          if (typeof embedInput.title === 'string') embed.title = embedInput.title.slice(0, 256);
          if (typeof embedInput.description === 'string') embed.description = embedInput.description.slice(0, 4000);
          if (typeof embedInput.url === 'string' && /^https:\/\//i.test(embedInput.url)) embed.url = embedInput.url;
          if (Number.isInteger(embedInput.color) && embedInput.color >= 0 && embedInput.color <= 0xFFFFFF) embed.color = embedInput.color;
          if (mediaUrl) embed.image = { url: mediaUrl };
          if (Object.keys(embed).length) payload.embeds = [embed];
        } else if (mediaUrl) payload.embeds = [{ image: { url: mediaUrl } }];
        if (stickerIds.length) {
          if (!channel.guild) return sendJson(res, 400, { error: 'Stickers can only be sent in a server channel.' });
          const available = await channel.guild.stickers.fetch();
          const valid = stickerIds.filter(id => available.has(id));
          if (valid.length !== stickerIds.length) return sendJson(res, 400, { error: 'One or more stickers are unavailable in this server.' });
          payload.stickers = valid;
        }
        let sent;
        if (url.pathname === '/api/reply') {
          if (!messageId || !channel.messages) return sendJson(res, 400, { error: 'Select a message to reply to.' });
          const target = await channel.messages.fetch(messageId);
          sent = await channel.send({ ...payload, reply: { messageReference: target.id }, allowedMentions: { parse: [], repliedUser: false } });
        } else sent = await channel.send(payload);
        sendJson(res, 200, { ok: true, messageId: sent.id });
      }).catch((error) => sendJson(res, 400, { error: error.message || 'Dashboard action failed.' }));
      return;
    }
    sendJson(res, 404, { error: 'Not found.' });
  });

  server.on('error', (error) => console.error('Aster dashboard server error:', error.message));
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
    get url() { const address = server.address(); return address ? 'http://127.0.0.1:' + address.port : null; },
    open() {
      const address = server.address();
      if (!address) { console.log('Dashboard server is not ready yet.'); return; }
      const opener = spawn('termux-open-url', ['http://127.0.0.1:' + address.port], { stdio: 'ignore' });
      opener.on('error', () => console.log('Open this address in your phone browser: http://127.0.0.1:' + address.port));
    },
    close() { if (server.listening) server.close(); }
  };
}
module.exports = { startDashboard };
