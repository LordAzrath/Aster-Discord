'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { PermissionFlagsBits } = require('discord.js');
const { createDiscordService } = require('./services/discord-service');
const { spawn } = require('node:child_process');
const { createMemoryWorkspace } = require('./services/memory-workspace');
const { validateAction } = require('./services/approval-broker');
const { safeHttpsUrl, safeDiscordImageUrl, DISCORD_IMAGE_HOSTS } = require('./services/safe-url');
const { redactText, redactErrorMessage } = require('./services/redact');

function startDashboard({ client, config, discordService = createDiscordService({ client, config }), eventEngine = null, getActivity, getNotificationHealth = null, notificationSettingsPath = null, companionTokenPath = null, accessFilePath = null, logDirectory = null, memoryStore = null, memoryWorkspace: providedMemoryWorkspace = null, agentRuntime = null, agentConversationStore = null, identityProfile = null, convenienceKit = null, approvalBroker = null, museBridge = null, panicStop = null, port = Number(process.env.ASTER_DASHBOARD_PORT || 8787) }) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('ASTER_DASHBOARD_PORT must be an integer from 0 to 65535.');
  const token = crypto.randomBytes(32).toString('hex');
  const memoryWorkspace = providedMemoryWorkspace || (memoryStore ? createMemoryWorkspace({ memoryStore, ownerUserIds: config.ownerUserIds, allowedGuildIds: config.allowedGuildIds, getJoinedGuildIds: () => [...client.guilds.cache.keys()] }) : null);
  const root = path.join(__dirname, '..');
  const htmlPath = path.join(root, 'public', 'dashboard.html');
  const manifestPath = path.join(root, 'public', 'manifest.webmanifest');
  const accessPath = accessFilePath || path.join(root, 'data', 'access-control.json');
  const logsPath = logDirectory || path.join(root, 'logs');
  const notificationSettingsFile = notificationSettingsPath || path.join(root, 'data', 'notification-settings.json');
  const companionTokenFile = companionTokenPath || path.join(root, '.aster-notify-token');
  let lastCompanionPollAt = 0;
  let notificationSettingsLoaded = false;
  if (eventEngine) {
    try {
      const savedPreferences = JSON.parse(fs.readFileSync(notificationSettingsFile, 'utf8'));
      if (savedPreferences && typeof savedPreferences === 'object' && !Array.isArray(savedPreferences)) {
        eventEngine.setPreferences(savedPreferences);
        notificationSettingsLoaded = true;
      }
    } catch { /* Use safe defaults when no valid settings file exists. */ }
  }
  const staticAssets = new Map([
    ['/dashboard.css', { path: path.join(root, 'public', 'dashboard.css'), type: 'text/css; charset=utf-8' }],
    ['/dashboard.js', { path: path.join(root, 'public', 'dashboard.js'), type: 'text/javascript; charset=utf-8' }],
    ['/memory-workspace.js', { path: path.join(root, 'public', 'memory-workspace.js'), type: 'text/javascript; charset=utf-8' }],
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
  function authorisedCompanion(req) {
    const header = String(req.headers.authorization || '');
    if (!/^Bearer\s+[a-f0-9]{64}$/i.test(header)) return false;
    let expectedToken = '';
    try { expectedToken = fs.readFileSync(companionTokenFile, 'utf8').trim(); } catch { return false; }
    const supplied = Buffer.from(header.replace(/^Bearer\s+/i, ''));
    const expected = Buffer.from(expectedToken);
    return /^[a-f0-9]{64}$/i.test(expectedToken) && supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
  }
  function validOrigin(req) {
    if (!req.headers.origin) return true;
    try { const parsed = new URL(req.headers.origin); return parsed.protocol === 'http:' && parsed.host.toLowerCase() === String(req.headers.host || '').toLowerCase(); }
    catch { return false; }
  }
  function rateLimit(req, res) {
    const now = Date.now(), key = req.socket.remoteAddress || 'local';
    const recent = (rateLimits.get(key) || []).filter(timestamp => now - timestamp < 60000);
    if (rateLimits.size > 20) for (const [address, timestamps] of rateLimits) if (!timestamps.length || now - timestamps[timestamps.length - 1] > 120000) rateLimits.delete(address);
    if (recent.length >= 60) {
      const retryAfterSeconds = Math.max(1, Math.ceil((recent[0] + 60000 - now) / 1000));
      rateLimits.set(key, recent);
      sendJson(res, 429, { error: 'Too many dashboard actions. Retry after the oldest action leaves the rolling 60-second window.', retryAfterSeconds });
      return false;
    }
    recent.push(now);
    rateLimits.set(key, recent);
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

  function isSnowflake(value) { return /^\d{17,20}$/.test(String(value || '')); }
  function snapshot() {
    const servers = [], channels = [];
    for (const guild of client.guilds.cache.values()) {
      const allowed = client.guilds.cache.has(guild.id);
      servers.push({ id: guild.id, name: guild.name, allowed });
      if (!allowed) continue;
      for (const channel of guild.channels.cache.values()) {
        if (!channel) continue;
        const permissions = channel.permissionsFor?.(client.user);
        const canRead = Boolean(permissions?.has(PermissionFlagsBits.ViewChannel));
        const canHistory = Boolean(permissions?.has(PermissionFlagsBits.ReadMessageHistory));
        const canSend = Boolean(channel.isSendable?.() && permissions?.has(PermissionFlagsBits.SendMessages));
        if (!canRead) continue;
        channels.push({ id: channel.id, name: channel.name || 'channel', guildId: guild.id, guildName: guild.name, type: channel.type, parentId: channel.parentId || null, isThread: Boolean(channel.isThread?.()), canRead, canHistory, canSend, canCreateThreads: Boolean(permissions?.has(PermissionFlagsBits.CreatePublicThreads) || permissions?.has(PermissionFlagsBits.CreatePrivateThreads)), canSendInThreads: Boolean(permissions?.has(PermissionFlagsBits.SendMessagesInThreads)), canManage: Boolean(permissions?.has(PermissionFlagsBits.ManageChannels) || permissions?.has(PermissionFlagsBits.ManageThreads)) });
      }
    }
    return {
      status: client.isReady() ? 'online' : 'offline', username: client.user?.tag || null, userId: client.user?.id || null,
      latency: client.isReady() ? client.ws.ping : null, provider: config.aiProvider, aiEnabled: Boolean(agentRuntime?.getStatus?.().modelCallsEnabled), memoryEnabled: Boolean(memoryStore),
      uptimeSeconds: client.isReady() ? Math.floor(process.uptime()) : null, nodeVersion: process.version, platform: process.platform,
      servers, channels, activity: getActivity(), eventHealth: eventEngine?.getHealth?.() || null, authorisedUsers: config.ownerUserIds.slice(),
      ownerUserIds: config.ownerUserIds.slice(), allowedGuildIds: []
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
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', 'Content-Security-Policy': "default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data: " + DISCORD_IMAGE_HOSTS.map((host) => 'https://' + host).join(' ') + "; style-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" });
        res.end(html);
      } catch { sendJson(res, 500, { error: 'Dashboard files could not be loaded.' }); }
      return;
    }
    if (!url.pathname.startsWith('/api/')) { sendJson(res, 404, { error: 'Not found.' }); return; }
    if (url.pathname.startsWith('/api/companion/')) {
      if (!authorisedCompanion(req)) { sendJson(res, 401, { error: 'Companion authentication failed. Reconnect alerts in Aster Companion.' }); return; }
      if (req.method === 'GET' && url.pathname === '/api/companion/events') {
        lastCompanionPollAt = Date.now();
        sendJson(res, 200, { events: eventEngine?.getPendingNotifications?.({ limit: 20 }) || [], pollIntervalMs: 5000, serverTime: lastCompanionPollAt });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/companion/health') {
        sendJson(res, 200, {
          connected: Boolean(lastCompanionPollAt && Date.now() - lastCompanionPollAt < 20000),
          lastPollAt: lastCompanionPollAt || null,
          pending: eventEngine?.getHealth?.().notificationQueue || 0
        });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/companion/ack') {
        readBody(req).then(body => {
          if (!Array.isArray(body.ids) || body.ids.length < 1 || body.ids.length > 20 || body.ids.some(id => typeof id !== 'string' || id.length < 1 || id.length > 128)) {
            return sendJson(res, 400, { error: 'Provide 1–20 valid notification event IDs.' });
          }
          const delivered = eventEngine?.markNotificationsDelivered?.(body.ids) || 0;
          sendJson(res, 200, { ok: true, delivered });
        }).catch(() => sendJson(res, 400, { error: 'Invalid notification acknowledgement.' }));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/companion/test') {
        readBody(req).then(() => {
          if (!eventEngine) return sendJson(res, 503, { error: 'Aster notification queue is unavailable.' });
          const id = 'companion-test:' + crypto.randomUUID();
          const event = eventEngine.publish({
            id, source: 'companion', category: 'diagnostic', severity: 'success',
            title: 'Aster alert test', body: 'Aster Companion received a test event through the local polling queue.'
          });
          sendJson(res, 200, { ok: true, eventId: event?.id || id, queued: Boolean(event?.alert) });
        }).catch(() => sendJson(res, 400, { error: 'Invalid test notification request.' }));
        return;
      }
      sendJson(res, 404, { error: 'Unknown Companion endpoint.' });
      return;
    }
    if (!authorised(req)) { sendJson(res, 401, { error: 'Dashboard session expired. Reopen the dashboard from Termux.' }); return; }
    // Panic stop: dashboard Discord/Memory writes stop too; reads, health,
    // Muse bridge controls and status remain available.
    if (panicStop?.isStopped?.('autonomousWrites') && ['POST', 'PATCH', 'DELETE', 'PUT'].includes(req.method)
      && !url.pathname.startsWith('/api/muse/') && !url.pathname.startsWith('/api/companion/')
      && !/\/(cancel|resolve|reject)$/.test(url.pathname)) {
      sendJson(res, 503, { error: 'Autonomous writes are stopped by the owner panic stop.', panicStop: panicStop.getStatus() });
      return;
    }

    if (url.pathname.startsWith('/api/muse/')) {
      if (!museBridge) { sendJson(res, 404, { error: 'The Muse bridge is disabled.' }); return; }
      if (req.method === 'GET' && url.pathname === '/api/muse/status') {
        sendJson(res, 200, { ...museBridge.status(), audit: museBridge.getAudit(20) });
        return;
      }
      if (req.method !== 'POST') { sendJson(res, 405, { error: 'Use POST for Muse bridge controls.' }); return; }
      if (!validOrigin(req)) { sendJson(res, 403, { error: 'Cross-origin Muse bridge changes are not allowed.' }); return; }
      if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) { sendJson(res, 415, { error: 'Muse bridge changes must use application/json.' }); return; }
      if (!rateLimit(req, res)) return;
      readBody(req).then(body => {
        if (url.pathname === '/api/muse/pairing/start') {
          let guildId = String(body.guildId || '');
          if (!guildId) {
            const joined = [...client.guilds.cache.keys()];
            if (joined.length !== 1) return sendJson(res, 400, { error: 'Specify guildId: Aster is joined to ' + joined.length + ' servers and Muse pairing binds to exactly one.' });
            guildId = joined[0];
          }
          if (!isSnowflake(guildId) || !client.guilds.cache.has(guildId)) return sendJson(res, 404, { error: 'Aster has not joined this server.' });
          return sendJson(res, 200, museBridge.startPairing({ guildId }));
        }
        if (url.pathname === '/api/muse/pairing/cancel') return sendJson(res, 200, museBridge.cancelPairing());
        if (url.pathname === '/api/muse/pause') {
          return sendJson(res, 200, museBridge.setPaused({
            writes: typeof body.writes === 'boolean' ? body.writes : null,
            all: typeof body.all === 'boolean' ? body.all : null
          }));
        }
        if (url.pathname === '/api/muse/revoke') return sendJson(res, 200, museBridge.revoke());
        return sendJson(res, 404, { error: 'Unknown Muse bridge route.' });
      }).catch(error => sendJson(res, 400, { error: String(error?.message || 'Muse bridge update failed.').slice(0, 200) }));
      return;
    }
    if (url.pathname.startsWith('/api/identity/')) {
      const ownerId = String(config.ownerUserIds?.[0] || '');
      if (!identityProfile || !isSnowflake(ownerId) || !config.ownerUserIds.includes(ownerId)) {
        sendJson(res, 403, { error: 'Owner-authorised identity controls are unavailable.' });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/identity/status') {
        sendJson(res, 200, { identity: identityProfile.getStatus() });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/identity/server-profile') {
        const guildId = String(url.searchParams.get('guildId') || '');
        if (!isSnowflake(guildId) || !client.guilds.cache.has(guildId)) { sendJson(res, 404, { error: 'Aster has not joined this server.' }); return; }
        sendJson(res, 200, { guildId, profile: identityProfile.getServerProfile(guildId) || { purpose: '', style: '' } });
        return;
      }
      if (req.method === 'POST' && url.pathname.startsWith('/api/identity/')) {
        if (!validOrigin(req)) { sendJson(res, 403, { error: 'Cross-origin identity changes are not allowed.' }); return; }
        if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) { sendJson(res, 415, { error: 'Identity changes must use application/json.' }); return; }
        if (!rateLimit(req, res)) return;
        readBody(req).then(body => {
          if (url.pathname === '/api/identity/mode') {
            return sendJson(res, 200, { updated: true, identity: identityProfile.setMode(String(body.mode || ''), { actorId: ownerId }) });
          }
          const guildId = String(body.guildId || '');
          if (!isSnowflake(guildId) || !client.guilds.cache.has(guildId)) return sendJson(res, 404, { error: 'Aster has not joined this server.' });
          if (url.pathname === '/api/identity/server-profile') return sendJson(res, 200, identityProfile.setServerProfile(guildId, body.profile, { actorId: ownerId }));
          if (url.pathname === '/api/identity/server-profile/clear') return sendJson(res, 200, identityProfile.clearServerProfile(guildId, { actorId: ownerId }));
          return sendJson(res, 404, { error: 'Unknown identity endpoint.' });
        }).catch(error => sendJson(res, 400, { error: String(error?.message || 'Identity update failed.').slice(0, 200) }));
        return;
      }
      sendJson(res, 404, { error: 'Unknown identity endpoint.' });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/actions/audit') {
      const ownerId = String(config.ownerUserIds?.[0] || '');
      if (!approvalBroker || !isSnowflake(ownerId) || !config.ownerUserIds.includes(ownerId)) return sendJson(res, 403, { error: 'Action history requires an authorised owner.' });
      return sendJson(res, 200, { entries: approvalBroker.getAudit().slice(-50).reverse() });
    }

    if (url.pathname.startsWith('/api/convenience/')) {
      const ownerId = String(config.ownerUserIds?.[0] || '');
      if (!convenienceKit || !isSnowflake(ownerId) || !config.ownerUserIds.includes(ownerId)) {
        sendJson(res, 403, { error: 'Owner-authorised convenience controls are unavailable.' });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/convenience/aliases') {
        sendJson(res, 200, { aliases: convenienceKit.listAliases() }); return;
      }
      if (req.method === 'GET' && url.pathname === '/api/convenience/favourites') {
        sendJson(res, 200, { favourites: convenienceKit.listFavourites() }); return;
      }
      if (req.method === 'GET' && url.pathname === '/api/convenience/reaction-presets') {
        sendJson(res, 200, { presets: convenienceKit.listReactionPresets() }); return;
      }
      if (req.method === 'GET' && url.pathname === '/api/convenience/history') {
        sendJson(res, 200, { history: convenienceKit.listHistory({ limit: Number(url.searchParams.get('limit') || 20) }) }); return;
      }
      if (req.method === 'GET' && url.pathname === '/api/convenience/examples') {
        const example = convenienceKit.getCommandExample(url.searchParams.get('name'));
        return sendJson(res, example ? 200 : 404, example ? { example } : { error: 'No example is registered for that command.' });
      }
      if (req.method === 'GET' && url.pathname === '/api/convenience/repeat-preview') {
        sendJson(res, 200, { preview: convenienceKit.previewRepeatLastCommand() }); return;
      }
      const writePath = ['POST','DELETE'].includes(req.method);
      if (writePath) {
        if (!validOrigin(req)) { sendJson(res, 403, { error: 'Cross-origin convenience changes are not allowed.' }); return; }
        if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) { sendJson(res, 415, { error: 'Convenience changes must use application/json.' }); return; }
        if (!rateLimit(req, res)) return;
      }
        if (req.method === 'POST' && url.pathname === '/api/convenience/aliases') {
          readBody(req).then(body => sendJson(res, 201, { alias: convenienceKit.addAlias(body.name, body.command, ownerId) }))
            .catch(error => sendJson(res, 400, { error: String(error?.message || 'Alias could not be saved.').slice(0, 200) }));
          return;
        }
        if (req.method === 'DELETE' && url.pathname.startsWith('/api/convenience/aliases/')) {
          const name = decodeURIComponent(url.pathname.slice('/api/convenience/aliases/'.length));
          try { sendJson(res, 200, convenienceKit.removeAlias(name, ownerId)); }
          catch (error) { sendJson(res, 400, { error: String(error?.message || 'Alias could not be removed.').slice(0, 200) }); }
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/convenience/favourites') {
          readBody(req).then(body => sendJson(res, 201, convenienceKit.addFavourite(body.command, ownerId)))
            .catch(error => sendJson(res, 400, { error: String(error?.message || 'Favourite could not be saved.').slice(0, 200) }));
          return;
        }
        if (req.method === 'DELETE' && url.pathname === '/api/convenience/favourites') {
          readBody(req).then(body => sendJson(res, 200, convenienceKit.removeFavourite(body.command, ownerId)))
            .catch(error => sendJson(res, 400, { error: String(error?.message || 'Favourite could not be removed.').slice(0, 200) }));
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/convenience/reaction-presets') {
          readBody(req).then(body => sendJson(res, 201, { preset: convenienceKit.addReactionPreset(body.name, body.emojis, ownerId) }))
            .catch(error => sendJson(res, 400, { error: String(error?.message || 'Reaction preset could not be saved.').slice(0, 200) }));
          return;
        }
        if (req.method === 'DELETE' && url.pathname.startsWith('/api/convenience/reaction-presets/')) {
          const name = decodeURIComponent(url.pathname.slice('/api/convenience/reaction-presets/'.length));
          try { sendJson(res, 200, convenienceKit.removeReactionPreset(name, ownerId)); }
          catch (error) { sendJson(res, 400, { error: String(error?.message || 'Reaction preset could not be removed.').slice(0, 200) }); }
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/convenience/reaction-presets/apply') {
          readBody(req).then(async body => {
            const name = String(body.name || '').trim().toLowerCase();
            const preset = convenienceKit.listReactionPresets().find(item => item.name === name);
            if (!preset) return sendJson(res, 404, { error: 'Reaction preset not found.' });
            if (!isSnowflake(body.channelId) || !isSnowflake(body.messageId)) return sendJson(res, 400, { error: 'Valid channel and message IDs are required.' });
            await discordService.allowedChannel(body.channelId);
            const applied = [], failures = [];
            for (const emoji of preset.emojis) {
              try {
                await discordService.addReaction({ channelId: body.channelId, messageId: body.messageId, emoji });
                applied.push(emoji);
              } catch (error) {
                failures.push({ emoji, error: String(error?.message || 'Reaction failed.').slice(0, 160) });
              }
            }
            sendJson(res, 200, { applied, failures, count: applied.length, complete: failures.length === 0, note: 'Applied manually by explicit owner request; no automatic message reactions are enabled.' });
          }).catch(error => sendJson(res, 400, { error: String(error?.message || 'Preset could not be applied.').slice(0, 200) }));
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/convenience/parse-chain') {
          readBody(req).then(body => sendJson(res, 200, { commands: convenienceKit.parseCommandChain(body.input), execution: 'not-executed' }))
            .catch(error => sendJson(res, 400, { error: String(error?.message || 'Command chain could not be parsed.').slice(0, 200) }));
          return;
        }
      sendJson(res, 404, { error: 'Unknown convenience endpoint.' });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/actions/preview') {
      const ownerId = String(config.ownerUserIds?.[0] || '');
      if (!isSnowflake(ownerId) || !config.ownerUserIds.includes(ownerId)) { sendJson(res, 403, { error: 'Action preview requires an authorised owner.' }); return; }
      if (!validOrigin(req)) { sendJson(res, 403, { error: 'Cross-origin action previews are not allowed.' }); return; }
      if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) { sendJson(res, 415, { error: 'Action previews must use application/json.' }); return; }
      if (!rateLimit(req, res)) return;
      readBody(req).then(async body => {
        const data = validateAction(String(body.type || ''), body.input);
        const live = await discordService.previewAction({ type: String(body.type || ''), input: data });
        sendJson(res, 200, { type: String(body.type || ''), validated: true, proposalCreated: false, executed: false, live, canProceed: live.canProceed });
      }).catch(error => sendJson(res, 400, { error: String(error?.message || 'Action preview failed.').slice(0, 240) }));
      return;
    }

    if (url.pathname.startsWith('/api/memory/')) {
      const ownerId = String(config.ownerUserIds?.[0] || '');
      if (!memoryStore || !isSnowflake(ownerId) || !config.ownerUserIds.includes(ownerId)) {
        sendJson(res, 403, { error: 'Owner-authorised Memory controls are unavailable.' });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/memory/records') {
        if (!memoryWorkspace) return sendJson(res, 503, { error: 'Memory Workspace is unavailable.' });
        const result = memoryWorkspace.list({
          scope: url.searchParams.get('scope') || 'misc',
          guildId: url.searchParams.get('guildId'),
          query: url.searchParams.get('q') || '',
          status: url.searchParams.get('status') || 'active',
          type: url.searchParams.get('type') || undefined,
          limit: Number(url.searchParams.get('limit') || 50),
          offset: Number(url.searchParams.get('offset') || 0)
        }, ownerId);
        sendJson(res, 200, result);
        return;
      }
      if (url.pathname === '/api/memory/records/export' && req.method === 'POST') {
        if (!validOrigin(req)) return sendJson(res, 403, { error: 'Cross-origin Memory exports are not allowed.' });
        if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) return sendJson(res, 415, { error: 'Memory exports must use application/json.' });
        if (!rateLimit(req, res)) return;
        readBody(req).then(body => {
          if (!Array.isArray(body.ids) || body.ids.length < 1 || body.ids.length > 100) return sendJson(res, 400, { error: 'Selective export requires 1–100 explicit record IDs.' });
          const records = body.ids.map(id => memoryWorkspace.get(String(id), ownerId));
          if (records.some(record => !record)) return sendJson(res, 404, { error: 'Every exported record must be visible in the authorised scope.' });
          sendJson(res, 200, { format: 'aster-memory-export-v1', exportedAt: new Date().toISOString(), count: records.length, records });
        }).catch(error => sendJson(res, 400, { error: String(error?.message || 'Memory export failed.').slice(0, 200) }));
        return;
      }
      const memoryRecordMatch = url.pathname.match(/^\/api\/memory\/records\/([A-Za-z0-9][A-Za-z0-9._-]{0,127})(?:\/(history|archive|restore|links|copy|compare))?$/);
      if (memoryRecordMatch && req.method === 'GET' && !memoryRecordMatch[2]) {
        const record = memoryWorkspace?.get(memoryRecordMatch[1], ownerId);
        sendJson(res, record ? 200 : 404, record ? { record } : { error: 'Memory record not found.' });
        return;
      }
      if (memoryRecordMatch && req.method === 'GET' && memoryRecordMatch[2] === 'history') {
        sendJson(res, 200, { history: memoryWorkspace.history(memoryRecordMatch[1], ownerId) });
        return;
      }
      if (memoryRecordMatch && req.method === 'GET' && memoryRecordMatch[2] === 'compare') {
        try { sendJson(res, 200, { comparison: memoryWorkspace.compare(memoryRecordMatch[1], url.searchParams.get('revision'), ownerId) }); }
        catch (error) { sendJson(res, 400, { error: String(error?.message || 'Revision comparison failed.').slice(0, 200) }); }
        return;
      }
      if (memoryRecordMatch && req.method === 'POST' && memoryRecordMatch[2] === 'copy') {
        if (!validOrigin(req)) return sendJson(res, 403, { error: 'Cross-origin Memory copies are not allowed.' });
        if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) return sendJson(res, 415, { error: 'Memory copies must use application/json.' });
        if (!rateLimit(req, res)) return;
        readBody(req).then(body => sendJson(res, 201, memoryWorkspace.copy(memoryRecordMatch[1], body.title, ownerId)))
          .catch(error => sendJson(res, 400, { error: String(error?.message || 'Memory copy failed.').slice(0, 200) }));
        return;
      }
      if (url.pathname === '/api/memory/duplicates' && req.method === 'GET') {
        const candidates = memoryWorkspace?.findDuplicates({
          scope: url.searchParams.get('scope') || 'misc',
          guildId: url.searchParams.get('guildId')
        }, ownerId) || [];
        sendJson(res, 200, { candidates });
        return;
      }
      if (url.pathname === '/api/memory/review' && req.method === 'GET') {
        sendJson(res, 200, { proposals: memoryWorkspace?.getQueue(ownerId) || [] });
        return;
      }
      if (url.pathname === '/api/memory/records' && req.method === 'POST') {
        if (!validOrigin(req)) return sendJson(res, 403, { error: 'Cross-origin Memory writes are not allowed.' });
        if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) return sendJson(res, 415, { error: 'Memory writes must use application/json.' });
        if (!rateLimit(req, res)) return;
        readBody(req).then(body => sendJson(res, 201, { record: memoryWorkspace.create(body, ownerId) }))
          .catch(error => sendJson(res, 400, { error: String(error?.message || 'Memory record creation failed.').slice(0, 240) }));
        return;
      }
      if (memoryRecordMatch && req.method === 'PATCH' && !memoryRecordMatch[2]) {
        if (!validOrigin(req)) return sendJson(res, 403, { error: 'Cross-origin Memory writes are not allowed.' });
        if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) return sendJson(res, 415, { error: 'Memory writes must use application/json.' });
        if (!rateLimit(req, res)) return;
        readBody(req).then(body => sendJson(res, 200, { record: memoryWorkspace.update(memoryRecordMatch[1], body, ownerId) }))
          .catch(error => sendJson(res, 400, { error: String(error?.message || 'Memory update failed.').slice(0, 240) }));
        return;
      }
      if (memoryRecordMatch && req.method === 'POST' && ['archive','restore','links'].includes(memoryRecordMatch[2])) {
        if (!validOrigin(req)) return sendJson(res, 403, { error: 'Cross-origin Memory writes are not allowed.' });
        if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) return sendJson(res, 415, { error: 'Memory writes must use application/json.' });
        if (!rateLimit(req, res)) return;
        readBody(req).then(body => {
          if (memoryRecordMatch[2] === 'archive') return sendJson(res, 200, { record: memoryWorkspace.archive(memoryRecordMatch[1], ownerId) });
          if (memoryRecordMatch[2] === 'restore') return sendJson(res, 200, { record: memoryWorkspace.restore(memoryRecordMatch[1], ownerId) });
          return sendJson(res, 200, { record: memoryWorkspace.link(memoryRecordMatch[1], Array.isArray(body.relatedIds) ? body.relatedIds : [], ownerId) });
        }).catch(error => sendJson(res, 400, { error: String(error?.message || 'Memory action failed.').slice(0, 240) }));
        return;
      }
      if (url.pathname === '/api/memory/proposals' && req.method === 'POST') {
        if (!validOrigin(req)) return sendJson(res, 403, { error: 'Cross-origin Memory writes are not allowed.' });
        if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) return sendJson(res, 415, { error: 'Memory writes must use application/json.' });
        if (!rateLimit(req, res)) return;
        readBody(req).then(body => sendJson(res, 201, { proposal: memoryWorkspace.propose(body, ownerId) }))
          .catch(error => sendJson(res, 400, { error: String(error?.message || 'Memory proposal failed.').slice(0, 240) }));
        return;
      }
      const memoryReviewMatch = url.pathname.match(/^\/api\/memory\/review\/([a-f0-9-]{36})$/i);
      if (memoryReviewMatch && req.method === 'POST') {
        if (!validOrigin(req)) return sendJson(res, 403, { error: 'Cross-origin Memory writes are not allowed.' });
        if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) return sendJson(res, 415, { error: 'Memory writes must use application/json.' });
        if (!rateLimit(req, res)) return;
        readBody(req).then(body => {
          const existing = memoryWorkspace.getQueue(ownerId).find(item => item.id === memoryReviewMatch[1]);
          if (existing?.status === 'approved') return sendJson(res, 200, { proposal: existing, result: existing.result || null, applied: true, requiresOwnerReview: false });
          const result = memoryWorkspace.review(memoryReviewMatch[1], 'approve', ownerId);
          return sendJson(res, 200, { ...result, applied: true, requiresOwnerReview: false });
        }).catch(error => sendJson(res, 400, { error: String(error?.message || 'Memory action failed.').slice(0, 240) }));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/memory/status') {
        const { root, ...status } = memoryStore.getStatus();
        sendJson(res, 200, { memory: status });
        return;
      }
      if (req.method === 'POST' && ['/api/memory/verify', '/api/memory/optimize'].includes(url.pathname)) {
        if (!validOrigin(req)) { sendJson(res, 403, { error: 'Cross-origin Memory maintenance requests are not allowed.' }); return; }
        if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) { sendJson(res, 415, { error: 'Memory maintenance requests must use application/json.' }); return; }
        if (!rateLimit(req, res)) return;
        readBody(req).then(() => {
          if (url.pathname === '/api/memory/verify') {
            const result = memoryStore.verifyIntegrity();
            return sendJson(res, result.ok ? 200 : 500, result);
          }
          return sendJson(res, 200, memoryStore.optimize());
        }).catch(error => sendJson(res, 400, { error: String(error?.message || 'Memory maintenance failed.').slice(0, 200) }));
        return;
      }
      sendJson(res, 404, { error: 'Unknown Memory endpoint.' });
      return;
    }

    if (url.pathname.startsWith('/api/agent/')) {
      const ownerId = String(config.ownerUserIds?.[0] || '');
      if (!isSnowflake(ownerId) || !config.ownerUserIds.includes(ownerId)) {
        sendJson(res, 403, { error: 'A configured, authorised Aster owner is required for private agent chat.' });
        return;
      }
      if (!agentRuntime || !agentConversationStore) {
        sendJson(res, 503, { error: 'The local agent runtime is unavailable.' });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/agent/status') {
        sendJson(res, 200, { runtime: agentRuntime.getStatus(), conversations: agentConversationStore.getStatus() });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/agent/history') {
        sendJson(res, 200, { messages: agentConversationStore.get({ userId: ownerId, channelId: 'companion' }) });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/agent/chat') {
        if (!validOrigin(req)) { sendJson(res, 403, { error: 'Cross-origin agent chat requests are not allowed.' }); return; }
        if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) { sendJson(res, 415, { error: 'Agent chat requests must use application/json.' }); return; }
        if (!rateLimit(req, res)) return;
        readBody(req).then(async body => {
          const message = String(body.message || '').trim().slice(0, 12000);
          if (!message) return sendJson(res, 400, { error: 'Enter a message for Aster.' });
          const scope = { userId: ownerId, channelId: 'companion' };
          agentConversationStore.append({ ...scope, role: 'user', content: message, source: 'companion' });
          const result = await agentRuntime.respond({ ...scope, message, conversation: agentConversationStore.get(scope) });
          if (result.status === 'complete' && result.text) {
            const assistantMessageId = 'assistant-' + crypto.randomUUID().replace(/-/g, '');
            agentConversationStore.append({ ...scope, role: 'assistant', content: result.text, messageId: assistantMessageId, deliveryStatus: 'pending', source: 'agent-runtime' });
            agentConversationStore.setMessageStatus(scope, assistantMessageId, 'sent');
          }
          sendJson(res, 200, {
            status: result.status, reply: result.status === 'complete' ? result.text : null,
            message: result.status === 'disabled'
              ? 'The private chat is connected, but no AI provider is configured. No model request was made.'
              : result.status === 'unavailable'
                ? 'No approved free AI provider is available. Aster will not use a paid fallback.'
                : result.reason || null,
            context: result.context ? {
              memoryRecords: (result.context.memoryGroups || []).reduce((count, group) => count + group.records.length, 0),
              historyMessages: (result.context.relevantHistory || []).length,
              budget: result.context.budget
            } : null
          });
        }).catch(error => sendJson(res, 400, { error: String(error?.message || 'Could not process chat message.').slice(0, 200) }));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/agent/clear') {
        if (!validOrigin(req)) { sendJson(res, 403, { error: 'Cross-origin agent chat requests are not allowed.' }); return; }
        agentConversationStore.clear({ userId: ownerId, channelId: 'companion' });
        sendJson(res, 200, { cleared: true });
        return;
      }
      sendJson(res, 404, { error: 'Unknown agent endpoint.' });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/state') {
      try { sendJson(res, 200, snapshot()); } catch { sendJson(res, 500, { error: 'Could not read Aster status.' }); }
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/health') {
      (async () => {
        const notifications = lastCompanionPollAt && Date.now() - lastCompanionPollAt < 20000
          ? { connected: true, mode: 'companion-polling', lastSeenAt: new Date(lastCompanionPollAt).toISOString() }
          : { connected: false, mode: 'companion-polling', reason: 'companion-not-polling' };
        const memory = process.memoryUsage();
        sendJson(res, 200, {
          status: client.isReady() ? 'online' : 'offline',
          gateway: { connected: client.isReady(), latencyMs: client.isReady() ? client.ws.ping : null },
          notifications,
          runtime: { uptimeSeconds: Math.floor(process.uptime()), memoryBytes: memory.rss, heapUsedBytes: memory.heapUsed, nodeVersion: process.version },
          events: eventEngine?.getHealth?.() || null,
          notificationPreferences: eventEngine?.getPreferences?.() || {}
        });
      })().catch(() => sendJson(res, 500, { error: 'Could not collect Aster health status.' }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/notification-settings') {
      sendJson(res, 200, { categories: eventEngine?.getPreferences?.() || {}, saved: notificationSettingsLoaded });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/events') {
      if (!eventEngine) { sendJson(res, 200, { events: [], health: null }); return; }
      const limit = Math.min(250, Math.max(1, Number(url.searchParams.get('limit')) || 100));
      const unreadOnly = url.searchParams.get('unread') === 'true';
      const category = url.searchParams.get('category') || null;
      sendJson(res, 200, { events: eventEngine.getEvents({ limit, unreadOnly, category }), health: eventEngine.getHealth() });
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
            alertCount: state.activity.filter((item) => item.alert).length,
            eventEngine: eventEngine?.getHealth?.() || null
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
          const redacted = redactText(raw);
          entries.push({ name: path.basename(file), lines: redacted.split(/\r?\n/).slice(-150).join('\n') });
        }
        return sendJson(res, 200, { logs: entries });
      } catch {
        return sendJson(res, 500, { error: 'Could not read Aster logs.' });
      }
    }
    if (req.method === 'GET' && url.pathname === '/api/server') {
      (async () => {
        const guildId = url.searchParams.get('guildId') || '';
        if (!client.guilds.cache.has(guildId) || !client.isReady()) return sendJson(res, 403, { error: 'Aster has not joined that server or is offline.' });
        const guild = await client.guilds.fetch(guildId);
        await guild.roles.fetch();
        await guild.channels.fetch();
        const me = await guild.members.fetchMe();
        const roles = [...guild.roles.cache.values()].map(role => ({ id: role.id, name: role.name, color: role.hexColor, position: role.position, hoist: role.hoist, mentionable: role.mentionable, managed: role.managed, permissions: role.permissions.bitfield.toString(), permissionNames: role.permissions.toArray() })).sort((a,b)=>b.position-a.position);
        const channels = [...guild.channels.cache.values()].map(channel => {
          const permissions = channel.permissionsFor(me);
          return { id: channel.id, name: channel.name || 'channel', type: channel.type, parentId: channel.parentId || null, topic: channel.topic || null, nsfw: Boolean(channel.nsfw), position: channel.position ?? 0, archived: Boolean(channel.archived), locked: Boolean(channel.locked), permissions: permissions?.toArray?.() || [], permissionBits: permissions?.bitfield?.toString?.() || '0', overwrites: [...(channel.permissionOverwrites?.cache?.values?.() || [])].map(overwrite=>({id:overwrite.id,type:overwrite.type,allow:overwrite.allow.bitfield.toString(),deny:overwrite.deny.bitfield.toString(),allowNames:overwrite.allow.toArray(),denyNames:overwrite.deny.toArray()})) };
        });
        const owner = await guild.fetchOwner().catch(()=>null);
        sendJson(res, 200, { id:guild.id, name:guild.name, description:guild.description || null, icon:safeDiscordImageUrl(guild.iconURL({size:256})) || null, banner:safeDiscordImageUrl(guild.bannerURL({size:512})) || null, splash:safeDiscordImageUrl(guild.splashURL({size:512})) || null, ownerId:guild.ownerId, ownerTag:owner?.user?.tag || null, memberCount:guild.memberCount, preferredLocale:guild.preferredLocale, verificationLevel:guild.verificationLevel, explicitContentFilter:guild.explicitContentFilter, mfaLevel:guild.mfaLevel, premiumTier:guild.premiumTier, premiumSubscriptionCount:guild.premiumSubscriptionCount, vanityURLCode:guild.vanityURLCode || null, roles, channels, botPermissions:me.permissions.toArray(), botPermissionBits:me.permissions.bitfield.toString() });
      })().catch(error=>sendJson(res,400,{error:error.message||'Could not inspect server.'}));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/member') {
      (async () => {
        const guildId=url.searchParams.get('guildId')||'', userId=url.searchParams.get('userId')||'';
        if(!client.guilds.cache.has(guildId)||!/^[0-9]{17,20}$/.test(userId)) return sendJson(res,400,{error:'Choose a server Aster has joined and enter a valid Discord user ID.'});
        const guild=await client.guilds.fetch(guildId);
        const member=await guild.members.fetch(userId);
        const user=member.user;
        sendJson(res,200,{id:user.id,username:user.username,globalName:user.globalName||null,tag:user.tag,nickname:member.nickname||null,displayName:member.displayName,avatar:safeDiscordImageUrl(user.displayAvatarURL({size:512}))||null,guildAvatar:safeDiscordImageUrl(member.displayAvatarURL({size:512}))||null,banner:safeDiscordImageUrl(user.bannerURL?.({size:512}))||null,bot:user.bot,system:user.system,createdAt:user.createdAt?.toISOString?.()||null,joinedAt:member.joinedAt?.toISOString?.()||null,premiumSince:member.premiumSince?.toISOString?.()||null,roles:[...member.roles.cache.values()].filter(r=>r.id!==guild.id).map(r=>({id:r.id,name:r.name,permissions:r.permissions.toArray()})),permissions:member.permissions.toArray(),communicationDisabledUntil:member.communicationDisabledUntil?.toISOString?.()||null,flags:user.flags?.toArray?.()||[],bio:null,bioAvailability:'Discord does not expose user About Me/bio to ordinary bots through the standard bot API.'});
      })().catch(error=>sendJson(res,404,{error:error.message||'Could not find that server member. The member may not be accessible to Aster.'}));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/threads') {
      (async () => {
        const parentId=url.searchParams.get('channelId')||'';
        const parent=await client.channels.fetch(parentId);
        if(!parent||!parent.guildId||!client.guilds.cache.has(parent.guildId)||!parent.threads) return sendJson(res,403,{error:'Choose an accessible forum or text-channel parent in a server Aster has joined.'});
        const permissions=parent.permissionsFor(client.user);
        if(!permissions?.has(PermissionFlagsBits.ViewChannel)||!permissions?.has(PermissionFlagsBits.ReadMessageHistory)) return sendJson(res,403,{error:'Aster needs View Channel and Read Message History permissions.'});
        const active=await parent.threads.fetchActive();
        const items=[...active.threads.values()].map(t=>({id:t.id,name:t.name,parentId:t.parentId,archived:t.archived,locked:t.locked,memberCount:t.memberCount,createdAt:t.createdAt?.toISOString?.()||null}));
        sendJson(res,200,{threads:items});
      })().catch(error=>sendJson(res,400,{error:error.message||'Could not load threads.'}));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/messages') {
      (async () => {
        const channelId = url.searchParams.get('channelId') || '';
        if (!channelId || !client.isReady()) return sendJson(res, 400, { error: 'Choose a channel while Aster is connected.' });
        const channel = await client.channels.fetch(channelId);
        if (!channel || !channel.guildId || !client.guilds.cache.has(channel.guildId) || !channel.isTextBased?.() || !channel.messages) return sendJson(res, 403, { error: 'This channel is not available for browsing.' });
        const permissions = channel.permissionsFor(client.user);
        if (!permissions?.has(PermissionFlagsBits.ViewChannel) || !permissions?.has(PermissionFlagsBits.ReadMessageHistory)) return sendJson(res, 403, { error: 'Aster needs View Channel and Read Message History permissions.' });
        const requestedLimit = Number(url.searchParams.get('limit')) || 100;
        const limit = Math.max(1, Math.min(100, requestedLimit));
        const before = url.searchParams.get('before') || null;
        if (before && !isSnowflake(before)) return sendJson(res, 400, { error: 'The message cursor is invalid.' });
        const messages = await channel.messages.fetch({ limit, ...(before ? { before } : {}) });
        const items = [...messages.values()].reverse().map((message) => ({
          id: message.id, author: message.member?.displayName || message.author?.username || 'Unknown',
          authorId: message.author?.id || null, bot: Boolean(message.author?.bot),
          content: String(message.content || '').slice(0, 4000), createdAt: new Date(message.createdTimestamp || Date.now()).toISOString(), time: new Date(message.createdTimestamp || Date.now()).toLocaleString(),
          attachments: [...(message.attachments?.values?.() || [])].slice(0, 5).map((item) => ({ name: item.name, url: safeHttpsUrl(item.url), contentType: item.contentType || null })),
          embeds: [...(message.embeds || [])].slice(0, 5).map((embed) => ({ title: embed.title || '', description: String(embed.description || '').slice(0, 1200), url: safeHttpsUrl(embed.url), type: embed.data?.type || 'rich', image: safeDiscordImageUrl(embed.image?.url || embed.thumbnail?.url) })),
          reactions: [...(message.reactions?.cache?.values?.() || [])].slice(0, 20).map((reaction) => ({ emoji: reaction.emoji.id ? '<:' + reaction.emoji.name + ':' + reaction.emoji.id + '>' : reaction.emoji.name, count: reaction.count || 0, me: Boolean(reaction.me) })),
          stickers: [...(message.stickers?.values?.() || [])].slice(0, 5).map((sticker) => ({ id: sticker.id, name: sticker.name, format: sticker.format })),
          components: (message.components || []).slice(0, 5).map((row) => ({ components: (row.components || []).slice(0, 5).map((component) => ({ type: component.type, label: component.label || '', style: component.style || 0, disabled: Boolean(component.disabled), url: safeHttpsUrl(component.url) || null })) }))
        }));
        sendJson(res, 200, { channelId, messages: items, nextBefore: items[0]?.id || null, hasMore: items.length === limit });
      })().catch((error) => sendJson(res, 400, { error: error.message || 'Could not load channel messages.' }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/notification-settings') {
      if (!validOrigin(req)) { sendJson(res, 403, { error: 'Request origin rejected.' }); return; }
      if (!rateLimit(req, res)) return;
      if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) { sendJson(res, 415, { error: 'Requests must use application/json.' }); return; }
      readBody(req).then(body => {
        if (!eventEngine) return sendJson(res, 503, { error: 'Notification preferences are unavailable.' });
        if (!body.categories || typeof body.categories !== 'object' || Array.isArray(body.categories)) return sendJson(res, 400, { error: 'Notification categories must be an object of true/false values.' });
        const current = eventEngine.getPreferences();
        for (const [key, value] of Object.entries(body.categories)) {
          if (!Object.hasOwn(current, key) || typeof value !== 'boolean') return sendJson(res, 400, { error: 'Unknown notification category or non-boolean preference: ' + String(key).slice(0, 60) });
        }
        const categories = { ...current, ...body.categories };
        fs.mkdirSync(path.dirname(notificationSettingsFile), { recursive: true, mode: 0o700 });
        fs.chmodSync(path.dirname(notificationSettingsFile), 0o700);
        const temporary = notificationSettingsFile + '.' + process.pid + '.tmp';
        try {
          fs.writeFileSync(temporary, JSON.stringify(categories, null, 2) + '\n', { mode: 0o600, flag: 'w' });
          fs.chmodSync(temporary, 0o600);
          fs.renameSync(temporary, notificationSettingsFile);
        } finally {
          if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
        }
        eventEngine.setPreferences(categories);
        notificationSettingsLoaded = true;
        const enabledCount = Object.values(categories).filter(Boolean).length;
        sendJson(res, 200, { ok: true, saved: true, categories, enabledCount, disabledCount: Object.keys(categories).length - enabledCount, savedAt: new Date().toISOString() });
      }).catch(error => sendJson(res, 400, { error: error.message || 'Could not save notification preferences.' }));
      return;
    }
    if (req.method === 'POST' && ['/api/events/read','/api/events/clear'].includes(url.pathname)) {
      if (!validOrigin(req)) { sendJson(res, 403, { error: 'Request origin rejected.' }); return; }
      if (!rateLimit(req, res)) return;
      if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) { sendJson(res, 415, { error: 'Requests must use application/json.' }); return; }
      readBody(req).then(body => {
        if (!eventEngine) return sendJson(res, 503, { error: 'Activity history is unavailable.' });
        if (url.pathname === '/api/events/read') {
          const ids = Array.isArray(body.ids) ? body.ids.slice(0, 250) : null;
          return sendJson(res, 200, { ok: true, updated: eventEngine.markRead(ids) });
        }
        return sendJson(res, 200, { ok: true, cleared: eventEngine.clear(), storage: 'memory-only' });
      }).catch(error => sendJson(res, 400, { error: error.message || 'Activity action failed.' }));
      return;
    }
    if (req.method === 'POST' && ['/api/send','/api/reply','/api/react','/api/admin/access','/api/forum/post','/api/thread/create','/api/thread/manage','/api/message/edit','/api/message/delete'].includes(url.pathname)) {
      if (!validOrigin(req)) { sendJson(res, 403, { error: 'Request origin rejected.' }); return; }
      if (!rateLimit(req, res)) return;
      if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) { sendJson(res, 415, { error: 'Requests must use application/json.' }); return; }
      readBody(req).then(async (body) => {
        if (url.pathname === '/api/admin/access') return sendJson(res, 410, { error: 'Member and server allowlists have been retired.' });

        if (url.pathname === '/api/thread/manage') {
          const threadId=String(body.threadId||''), action=String(body.action||''), name=String(body.name||'').trim();
          const thread=await client.channels.fetch(threadId);
          if(!thread?.isThread?.()||!thread.guildId||!client.guilds.cache.has(thread.guildId)) return sendJson(res,403,{error:'That thread is unavailable or not in a server Aster has joined.'});
          const perms=thread.permissionsFor(client.user);
          if(action==='rename'){if(!perms?.has(PermissionFlagsBits.ManageThreads)||!name||name.length>100)return sendJson(res,403,{error:'Manage Threads permission and a name of 1–100 characters are required.'});await thread.setName(name);}
          else if(action==='archive'){if(!perms?.has(PermissionFlagsBits.ManageThreads))return sendJson(res,403,{error:'Aster needs Manage Threads permission.'});await thread.setArchived(true);}
          else if(action==='unarchive'){if(!perms?.has(PermissionFlagsBits.ManageThreads))return sendJson(res,403,{error:'Aster needs Manage Threads permission.'});await thread.setArchived(false);}
          else if(action==='lock'||action==='unlock'){if(!perms?.has(PermissionFlagsBits.ManageThreads))return sendJson(res,403,{error:'Aster needs Manage Threads permission.'});await thread.setLocked(action==='lock');}
          else return sendJson(res,400,{error:'Unknown thread action.'});
          return sendJson(res,200,{ok:true,threadId,action});
        }
        const channelId = String(body.channelId || ''), content = String(body.content || '').trim(), messageId = String(body.messageId || '');
        if (!channelId || !client.isReady()) return sendJson(res, 400, { error: 'Choose a channel while Aster is connected.' });
        const channel = await client.channels.fetch(channelId);
        if (!channel || !channel.guildId || !client.guilds.cache.has(channel.guildId)) return sendJson(res, 403, { error: 'This channel is not in a server Aster has joined.' });
        if (url.pathname === '/api/thread/create' || url.pathname === '/api/forum/post') {
          const name=String(body.name||'').trim();
          if(!name||name.length>100)return sendJson(res,400,{error:'Thread or forum post title must be 1–100 characters.'});
          const perms=channel.permissionsFor(client.user);
          const isForum=channel.type===15;
          if(url.pathname==='/api/forum/post'&&!isForum)return sendJson(res,400,{error:'Select a Forum channel to create a forum post.'});
          if(url.pathname==='/api/thread/create'&&(isForum||!channel.isTextBased?.()))return sendJson(res,400,{error:'Select a regular text or announcement channel to create a thread.'});
          if(!perms?.has(isForum?PermissionFlagsBits.SendMessages:PermissionFlagsBits.CreatePublicThreads))return sendJson(res,403,{error:isForum?'Aster needs Send Messages permission in this Forum.':'Aster needs Create Public Threads permission.'});
          const messageContent=String(body.content||'').trim();
          if(messageContent.length>2000)return sendJson(res,400,{error:'Thread starter content must be 2,000 characters or fewer.'});
          if(!messageContent)return sendJson(res,400,{error:'Add a starter message for the thread.'});
          const created=await channel.threads.create({name,message:{content:messageContent,allowedMentions:{parse:[]}},autoArchiveDuration:[60,1440,4320,10080].includes(Number(body.autoArchiveDuration))?Number(body.autoArchiveDuration):1440,reason:'Created from the local Aster dashboard'});
          return sendJson(res,200,{ok:true,threadId:created.id,name:created.name,url:'https://discord.com/channels/'+channel.guildId+'/'+created.id});
        }
        if (url.pathname === '/api/message/edit') {
          if(!messageId||!channel.isTextBased?.()||!channel.messages)return sendJson(res,400,{error:'Choose a message in a text channel.'});
          const result = await discordService.editOwnMessage({ channelId, messageId, content });
          return sendJson(res,200,{ok:true,messageId:result.messageId});
        }
        if (url.pathname === '/api/message/delete') {
          if(!messageId||!channel.isTextBased?.()||!channel.messages)return sendJson(res,400,{error:'Choose a message in a text channel.'});
          const result = await discordService.deleteOwnMessage({ channelId, messageId });
          return sendJson(res,200,{ok:true,messageId:result.messageId});
        }
        if (!channel.isTextBased?.()) return sendJson(res,400,{error:'This channel does not support text messages.'});
        if (url.pathname === '/api/react') {
          const emoji = String(body.emoji || '').trim();
          if (!messageId || !emoji || emoji.length > 100 || !channel.messages) return sendJson(res, 400, { error: 'Choose a message and a valid emoji.' });
          const result = await discordService.addReaction({ channelId, messageId, emoji });
          return sendJson(res, 200, { ok: true, messageId: result.messageId, emoji: result.emoji });
        }
        if (content.length > 2000) return sendJson(res, 400, { error: 'Discord messages must be 2,000 characters or fewer.' });
        const embedInput = body.embed && typeof body.embed === 'object' ? body.embed : null;
        const mediaUrl = safeHttpsUrl(String(body.mediaUrl || '').trim());
        const stickerIds = Array.isArray(body.stickerIds) ? body.stickerIds.map(String).slice(0, 3) : [];
        if (String(body.mediaUrl || '').trim() && (!mediaUrl || mediaUrl.length > 1500)) return sendJson(res, 400, { error: 'Media URL must be a valid HTTPS URL.' });
        const payload = { content, allowedMentions: { parse: [] } };
        if (embedInput) {
          const embed = {};
          if (typeof embedInput.title === 'string') embed.title = embedInput.title.slice(0, 256);
          if (typeof embedInput.description === 'string') embed.description = embedInput.description.slice(0, 4000);
          const embedUrl = safeHttpsUrl(embedInput.url); if (embedUrl) embed.url = embedUrl;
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
        if (url.pathname === '/api/reply' && (!messageId || !channel.messages)) return sendJson(res, 400, { error: 'Select a message to reply to.' });
        const sent = await discordService.sendMessage({
          channelId,
          payload,
          replyToMessageId: url.pathname === '/api/reply' ? messageId : null
        });
        sendJson(res, 200, { ok: true, messageId: sent.id });
      }).catch((error) => sendJson(res, 400, { error: error.message || 'Dashboard action failed.' }));
      return;
    }
    sendJson(res, 404, { error: 'Not found.' });
  });

  server.on('error', (error) => console.error('Aster dashboard server error:', redactErrorMessage(error)));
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
