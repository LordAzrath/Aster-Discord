'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createRequestLimiter } = require('./services/request-limiter');
const crypto = require('node:crypto');
const { ensureApiCredentials } = require('./services/api-credentials');
const { createApprovalBroker } = require('./services/approval-broker');
const { createAutonomousConversationRunner } = require('./services/autonomous-conversation-runner');
const { openApiDocument } = require('./services/openapi');
const { createMuseBridge } = require('./services/muse-bridge');
const { createPanicStop } = require('./services/panic-stop');
const { createMuseGateway } = require('./services/muse-gateway');
const { listMuseTools } = require('./services/muse-mcp-tools');
const { searchWeb, openPage } = require('./services/web-research');
const packageInfo = require('../package.json');
const { redactText, redactErrorMessage } = require('./services/redact');

function startApiServer({
  client, config, discordService, eventEngine = null, getActivity = () => [], memoryStore = null, historian = null, memoryIntelligence = null, memoryMaintenance = null, memoryWorkspace = null, capabilityWorkspace = null, agentRuntime = null, agentTaskExecutor = null, providerRuntime = null, mcpAgentClient = null, agentConversationStore = null, agentVisibilityStore = null, accessControlStore = null, toolRegistry = null, identityProfile = null, thoughtArchive = null, idleThoughtScheduler = null, convenienceKit = null, codeWorkspace = null, deliveryScheduler = null, socialAwareness = null,
  port = 8788,
  host = '127.0.0.1',
  credentialsPath = path.join(__dirname, '..', 'data', 'api-credentials.json'),
  credentials = null,
  accessFilePath = path.join(__dirname, '..', 'data', 'access-control.json'),
  requestLimiterPath = null,
  approvalBroker = null,
  museBridgePath = path.join(__dirname, '..', 'data', 'muse-bridge.json'),
  museBridgeEnabled = process.env.ASTER_MUSE_BRIDGE !== '0',
  museBridgeInstance = null,
  panicStop = null
} = {}) {
  if (!client || !config || !discordService) throw new TypeError('client, config and discordService are required.');
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('ASTER_API_PORT must be an integer from 0 to 65535.');
  if (host !== '127.0.0.1') throw new Error('Aster API may bind only to 127.0.0.1.');
  const auth = credentials || ensureApiCredentials(credentialsPath);
  const broker = approvalBroker || createApprovalBroker({ discordService, storagePath: path.join(__dirname, '..', 'data', 'approval-state.json') });
  const requestLimiter = createRequestLimiter({ filePath: requestLimiterPath });
  // Muse bridge: pairing/credential store plus the tool gateway. The gateway
  // itself is served by the separate loopback listener on 8790
  // (src/muse-mcp-http-server.js); this API server (8788) is never exposed.
  // Internal tool calls reuse the local MCP identity, exactly like Aster's
  // normal AI, after the gateway has authenticated Muse and locked the call
  // to the paired guild.
  const museBridge = museBridgeEnabled ? (museBridgeInstance || createMuseBridge({ storagePath: museBridgePath })) : null;
  const panic = panicStop || createPanicStop({ storagePath: path.join(__dirname, '..', 'data', 'panic-stop.json') });
  async function museInternalApi(method, route, body) {
    const address = server.address();
    if (!address) throw new Error('Aster API is not listening yet.');
    const response = await fetch('http://127.0.0.1:' + address.port + route, {
      method,
      headers: {
        Authorization: 'Bearer ' + auth.mcp.token,
        ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' })
      },
      body: method === 'GET' ? undefined : JSON.stringify(body || {})
    });
    const text = await response.text();
    let value = null;
    try { value = text ? JSON.parse(text) : null; } catch { value = { error: text.slice(0, 300) }; }
    if (!response.ok) {
      const error = new Error(String(value?.error || 'Aster request failed.').slice(0, 500));
      error.status = response.status;
      throw error;
    }
    return value;
  }
  const museGateway = museBridge ? createMuseGateway({
    bridge: museBridge,
    client,
    ownerId: String(config.ownerUserIds?.[0] || ''),
    apiCall: museInternalApi,
    services: { toolRegistry, deliveryScheduler, agentRuntime, agentConversationStore, identityProfile, agentVisibilityStore, convenienceKit },
    searchWeb,
    openPage,
    version: packageInfo.version
  }) : null;
  const inFlightAgentChats = new Map();
  const autonomousConversationRunner = createAutonomousConversationRunner({
    storagePath: path.join(__dirname, '..', 'data', 'autonomous-conversations.json'),
    respond: async input => agentRuntime.respond({ ...input, conversation: agentConversationStore.get(input) }),
    append: entry => {
      const saved = agentConversationStore.append({ ...entry, deliveryStatus: 'sent' });
      eventEngine?.publish?.({ source: 'companion', category: 'companion', severity: 'info', title: 'Aster continued the conversation', body: String(entry.content || '').slice(0, 1200), notify: true, dedupeKey: 'autonomous-companion:' + entry.messageId });
      return saved;
    }
  });
  autonomousConversationRunner.start();
  // Older autonomous Companion entries were left pending until a future transcript poll.
  // They are already durably journalled, so reconcile those historical entries on startup.
  try {
    const ownerId = String(config.ownerUserIds?.[0] || '');
    if (/^\d{17,20}$/.test(ownerId) && agentConversationStore?.listSessions && agentConversationStore?.get && agentConversationStore?.setMessageStatus) {
      for (const session of agentConversationStore.listSessions({ userId: ownerId, guildId: null })) {
        const scope = { userId: ownerId, guildId: null, channelId: session.sessionId };
        for (const message of agentConversationStore.get(scope) || []) {
          if (message.role === 'assistant' && message.deliveryStatus === 'pending' && ['passive-activity', 'autonomous-continuation'].includes(message.source)) {
            agentConversationStore.setMessageStatus(scope, message.messageId, 'sent');
          }
        }
      }
    }
  } catch (error) {
    console.warn('Could not reconcile old autonomous Companion delivery states:', redactErrorMessage(error).slice(0, 180));
  }
  const swaggerDir = require('swagger-ui-dist').getAbsoluteFSPath();
  const swaggerAssets = new Map([
    ['swagger-ui.css', 'text/css; charset=utf-8'],
    ['swagger-ui-bundle.js', 'text/javascript; charset=utf-8'],
    ['swagger-ui-standalone-preset.js', 'text/javascript; charset=utf-8'],
    ['favicon-32x32.png', 'image/png']
  ]);

  function send(res, status, value, type = 'application/json; charset=utf-8') {
    // Error bodies must never echo a credential an upstream error contained.
    if (status >= 400 && value && typeof value === 'object' && typeof value.error === 'string') {
      value = { ...value, error: redactText(value.error) };
    }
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
      if (!entry || entry.enabled === false) continue;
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

  // Authority-class scope check (item 1): `propose` is routine writes only.
  // Moderation/structure/Memory/Code/delivery each require their own scope,
  // so a generic propose credential cannot execute them via auto-approval.
  function credentialScopes(clientName) {
    const entry = auth[clientName];
    return Array.isArray(entry?.scopes) ? entry.scopes : [];
  }
  function hasScope(clientName, scope) {
    const scopes = credentialScopes(clientName);
    if (scopes.includes(scope)) return true;
    // Legacy routine alias: propose == routine.
    return scope === 'routine' && scopes.includes('propose');
  }

  function limited(req, res, clientName) {
    const result = requestLimiter.consume(clientName);
    if (!result.allowed) {
      const daily = result.reason === 'daily';
      send(res, 429, {
        error: daily ? 'Daily API request allowance reached.' : 'Rate limit exceeded. Retry after the oldest request leaves the rolling 60-second window.',
        retryAfterSeconds: result.retryAfterSeconds,
        dailyLimit: result.dailyLimit,
        dailyUsed: result.dailyUsed,
        perMinuteLimit: result.perMinuteLimit,
        minuteUsed: result.minuteUsed
      });
      return false;
    }
    res.setHeader('X-RateLimit-Limit-Minute', String(result.perMinuteLimit));
    res.setHeader('X-RateLimit-Remaining-Minute', String(Math.max(0, result.perMinuteLimit - result.minuteUsed)));
    res.setHeader('X-RateLimit-Limit-Day', String(result.dailyLimit));
    res.setHeader('X-RateLimit-Remaining-Day', String(Math.max(0, result.dailyLimit - result.dailyUsed)));
    return true;
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let totalBytes = 0;
      let tooLarge = false;
      req.on('data', (chunk) => {
        if (tooLarge) return;
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += bytes.length;
        if (totalBytes > 512000) {
          tooLarge = true;
          reject(new Error('Request body exceeds 512 KB.'));
          req.pause();
          req.removeAllListeners('data');
          req.resume();
          return;
        }
        chunks.push(bytes);
      });
      req.on('end', () => {
        if (tooLarge) return;
        try {
          const body = Buffer.concat(chunks, totalBytes).toString('utf8');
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
      name: 'Aster', version: packageInfo.version, status: client.isReady() ? 'online' : 'offline',
      uptimeSeconds: Math.floor(process.uptime()), nodeVersion: process.version,
      provider: config.aiProvider || 'mock', aiEnabled: Boolean(agentRuntime?.getStatus?.().modelCallsEnabled), aiConfigured: Boolean(agentRuntime?.getStatus?.().providerConfigured), aiStatus: agentRuntime?.getStatus?.().mode || 'unavailable', persistentMemoryEnabled: Boolean(memoryStore), memory: memoryStore?.getStatus?.() || null,
      eventHealth: eventEngine?.getHealth?.() || null,
      mcp: mcpAgentClient?.getStatus?.() || { connected: false, initialized: false, toolCount: 0, lastError: null },
      museBridge: museBridge ? museBridge.status() : { paired: false, disabled: true },
      panicStop: panic.getStatus(),
      archivePolicy: memoryStore?.getArchivePolicy?.() || null,
      aiQuota: providerRuntime?.getStatus?.()?.quota || null,
      socialAwareness: { presenceIntentEnabled: Boolean(config.discordPresenceIntent), ...(socialAwareness?.getStatus?.() || {}) }
    };
  }

  function listGuilds() {
    return [...client.guilds.cache.values()]
      
      .map((guild) => ({
        id: guild.id, name: guild.name, memberCount: Number.isInteger(guild.memberCount) ? guild.memberCount : null,
        approximate: false
      }));
  }

  async function guildChannels(guildId) {
    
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


  function valuesOf(collection) {
    if (!collection) return [];
    if (typeof collection.values === 'function') return [...collection.values()];
    return Array.isArray(collection) ? collection : [];
  }

  function serializeMessage(message) {
    const author = message.author;
    return {
      id: message.id, channelId: message.channelId || message.channel?.id || null,
      guildId: message.guildId || message.guild?.id || null, content: message.content || '',
      createdAt: message.createdAt?.toISOString?.() || (message.createdTimestamp ? new Date(message.createdTimestamp).toISOString() : null),
      editedAt: message.editedAt?.toISOString?.() || null,
      author: author ? { id: author.id, username: author.username, globalName: author.globalName || null, bot: Boolean(author.bot), avatarUrl: author.displayAvatarURL?.({ size: 128 }) || null } : null,
      memberDisplayName: message.member?.displayName || null, pinned: Boolean(message.pinned),
      tts: Boolean(message.tts), type: message.type ?? null, webhookId: message.webhookId || null,
      reference: message.reference ? { messageId: message.reference.messageId || null, channelId: message.reference.channelId || null, guildId: message.reference.guildId || null } : null,
      mentions: {
        userIds: valuesOf(message.mentions?.users).map((user) => user.id),
        roleIds: valuesOf(message.mentions?.roles).map((role) => role.id),
        everyone: Boolean(message.mentions?.everyone)
      },
      embeds: valuesOf(message.embeds).map((embed) => ({
        title: embed.title || null, description: embed.description || null, url: embed.url || null,
        type: embed.data?.type || embed.type || null, color: embed.hexColor || null, timestamp: embed.timestamp || null,
        author: embed.author ? { name: embed.author.name || null, url: embed.author.url || null, iconUrl: embed.author.iconURL || null } : null,
        footer: embed.footer ? { text: embed.footer.text || null, iconUrl: embed.footer.iconURL || null } : null,
        image: embed.image?.url ? { url: embed.image.url, width: embed.image.width || null, height: embed.image.height || null } : null,
        thumbnail: embed.thumbnail?.url ? { url: embed.thumbnail.url, width: embed.thumbnail.width || null, height: embed.thumbnail.height || null } : null,
        fields: valuesOf(embed.fields).slice(0, 25).map((field) => ({ name: field.name, value: field.value, inline: Boolean(field.inline) }))
      })),
      attachments: valuesOf(message.attachments).map((file) => ({
        id: file.id, name: file.name || null, description: file.description || null,
        contentType: file.contentType || null, size: file.size || null, url: file.url || null,
        proxyUrl: file.proxyURL || null, width: file.width || null, height: file.height || null, ephemeral: Boolean(file.ephemeral)
      })),
      stickers: valuesOf(message.stickers).map((sticker) => ({ id: sticker.id, name: sticker.name || null, format: sticker.format || sticker.formatType || null, description: sticker.description || null, url: sticker.url || null })),
      reactions: valuesOf(message.reactions?.cache).map((reaction) => ({
        count: reaction.count || 0, me: Boolean(reaction.me),
        emoji: { id: reaction.emoji?.id || null, name: reaction.emoji?.name || null, animated: Boolean(reaction.emoji?.animated) }
      })),
      components: valuesOf(message.components).slice(0, 5).map((row) => ({
        type: row.type,
        components: valuesOf(row.components).slice(0, 5).map((component) => ({
          type: component.type, style: component.style ?? null, label: component.label || null,
          emoji: component.emoji ? { id: component.emoji.id || null, name: component.emoji.name || null } : null,
          disabled: Boolean(component.disabled), url: component.url || null
        }))
      }))
    };
  }

  async function guildExplorer(guildId) {
    if (!client.guilds.cache.has(String(guildId))) return null;
    const guild = await client.guilds.fetch(guildId);
    const [channels, roles, emojis, stickers] = await Promise.all([
      guild.channels.fetch(), guild.roles.fetch(),
      guild.emojis?.fetch ? guild.emojis.fetch().catch(() => null) : Promise.resolve(null),
      guild.stickers?.fetch ? guild.stickers.fetch().catch(() => null) : Promise.resolve(null)
    ]);
    const visible = valuesOf(channels).filter((channel) => channel && channel.permissionsFor(client.user)?.has('ViewChannel'));
    const roleList = valuesOf(roles).map((role) => ({
      id: role.id, name: role.name, position: role.position, color: role.hexColor,
      hoist: Boolean(role.hoist), mentionable: Boolean(role.mentionable), managed: Boolean(role.managed),
      permissions: role.permissions?.bitfield?.toString?.() || '0', permissionNames: role.permissions?.toArray?.() || []
    })).sort((a, b) => b.position - a.position);
    const emojiList = valuesOf(emojis).map((emoji) => ({
      id: emoji.id, name: emoji.name, animated: Boolean(emoji.animated), available: emoji.available ?? true,
      managed: Boolean(emoji.managed), requireColons: Boolean(emoji.requireColons),
      url: emoji.imageURL?.({ size: 128 }) || null, roleIds: emoji.roles?.cache ? [...emoji.roles.cache.keys()] : []
    }));
    const stickerList = valuesOf(stickers).map((sticker) => ({
      id: sticker.id, name: sticker.name, description: sticker.description || null,
      tags: sticker.tags || null, format: sticker.format || null, available: sticker.available ?? true, url: sticker.url || null
    }));
    return {
      guild: {
        id: guild.id, name: guild.name, description: guild.description || null,
        iconUrl: guild.iconURL?.({ size: 512 }) || null, bannerUrl: guild.bannerURL?.({ size: 1024 }) || null,
        splashUrl: guild.splashURL?.({ size: 1024 }) || null, ownerId: guild.ownerId || null,
        memberCount: Number.isInteger(guild.memberCount) ? guild.memberCount : null,
        verificationLevel: guild.verificationLevel ?? null, premiumTier: guild.premiumTier ?? null,
        premiumSubscriptionCount: guild.premiumSubscriptionCount ?? null, preferredLocale: guild.preferredLocale || null,
        features: guild.features || []
      },
      counts: { channels: visible.length, roles: roleList.length, emojis: emojiList.length, stickers: stickerList.length },
      categories: visible.filter((channel) => channel.type === 4).map((channel) => ({ id: channel.id, name: channel.name, position: channel.position })),
      channels: visible.map((channel) => ({
        id: channel.id, name: channel.name || 'channel', type: channel.type, topic: channel.topic || null,
        position: Number.isInteger(channel.position) ? channel.position : null, parentId: channel.parentId || null,
        isThread: Boolean(channel.isThread?.()), nsfw: Boolean(channel.nsfw), rateLimitPerUser: channel.rateLimitPerUser || 0,
        permissions: channel.permissionsFor(client.user)?.toArray?.() || [],
        permissionOverwrites: valuesOf(channel.permissionOverwrites?.cache).map((overwrite) => ({
          id: overwrite.id, type: overwrite.type, allow: overwrite.allow?.toArray?.() || [], deny: overwrite.deny?.toArray?.() || []
        }))
      })),
      roles: roleList, emojis: emojiList, stickers: stickerList
    };
  }


  async function channelDetails(guildId, channelId) {
    if (!client.guilds.cache.has(String(guildId))) return null;
    const channel = await client.channels.fetch(channelId);
    if (!channel || channel.guildId !== guildId || !channel.permissionsFor(client.user)?.has('ViewChannel')) return null;
    const permissions = channel.permissionsFor(client.user);
    return {
      id: channel.id, guildId, name: channel.name || null, type: channel.type,
      topic: channel.topic || null, parentId: channel.parentId || null,
      position: channel.position ?? null, nsfw: Boolean(channel.nsfw),
      rateLimitPerUser: channel.rateLimitPerUser || 0,
      bitrate: channel.bitrate || null, userLimit: channel.userLimit || null,
      isThread: Boolean(channel.isThread?.()), isTextBased: Boolean(channel.isTextBased?.()),
      isVoiceBased: Boolean(channel.isVoiceBased?.()),
      permissions: permissions?.toArray?.() || [],
      permissionOverwrites: valuesOf(channel.permissionOverwrites?.cache).map((overwrite) => ({
        id: overwrite.id, type: overwrite.type,
        allow: overwrite.allow?.toArray?.() || [], deny: overwrite.deny?.toArray?.() || []
      }))
    };
  }

  async function singleChannelMessage(guildId, channelId, messageId) {
    if (!client.guilds.cache.has(String(guildId))) return null;
    const channel = await client.channels.fetch(channelId);
    if (!channel || channel.guildId !== guildId || !channel.messages) return null;
    const permissions = channel.permissionsFor(client.user);
    if (!permissions?.has('ViewChannel') || !permissions?.has('ReadMessageHistory')) {
      throw new Error('Aster needs View Channel and Read Message History to fetch messages.');
    }
    const message = await channel.messages.fetch(messageId);
    return serializeMessage(message);
  }

  async function channelMessages(guildId, channelId, limit = 25, before = null, after = null) {
    if (!client.guilds.cache.has(String(guildId))) return null;
    const channel = await client.channels.fetch(channelId);
    if (!channel || channel.guildId !== guildId || !channel.messages) return null;
    const permissions = channel.permissionsFor(client.user);
    if (!permissions?.has('ViewChannel') || !permissions?.has('ReadMessageHistory')) {
      throw new Error('Aster needs View Channel and Read Message History to browse this channel.');
    }
    const messages = await channel.messages.fetch({ limit, ...(before ? { before } : {}), ...(after ? { after } : {}) });
    const items = valuesOf(messages);
    return {
      guildId, channelId, channelName: channel.name || null, limit, count: items.length,
      hasMorePotential: items.length === limit,
      nextBefore: items.length ? items.reduce((oldest, item) => !oldest || BigInt(item.id) < BigInt(oldest) ? item.id : oldest, null) : null,
      nextAfter: items.length ? items.reduce((newest, item) => !newest || BigInt(item.id) > BigInt(newest) ? item.id : newest, null) : null,
      messages: items.sort((a, b) => Number(a.createdTimestamp || 0) - Number(b.createdTimestamp || 0)).map(serializeMessage)
    };
  }

  async function channelThreads(guildId, channelId) {
    if (!client.guilds.cache.has(String(guildId))) return null;
    const channel = await client.channels.fetch(channelId);
    if (!channel || channel.guildId !== guildId || !channel.threads) return null;
    if (!channel.permissionsFor(client.user)?.has('ViewChannel')) throw new Error('Aster cannot view this channel.');
    const result = await channel.threads.fetchActive();
    const threads = valuesOf(result?.threads).filter((thread) =>
      thread.guildId === guildId && thread.permissionsFor(client.user)?.has('ViewChannel')
    ).map((thread) => ({
      id: thread.id, name: thread.name, parentId: thread.parentId || channelId, ownerId: thread.ownerId || null,
      archived: Boolean(thread.archived), locked: Boolean(thread.locked),
      archivedAt: thread.archiveTimestamp ? new Date(thread.archiveTimestamp).toISOString() : null,
      autoArchiveDuration: thread.autoArchiveDuration || null, messageCount: thread.messageCount ?? null,
      memberCount: thread.memberCount ?? null, createdAt: thread.createdAt?.toISOString?.() || null
    }));
    return { guildId, channelId, count: threads.length, threads };
  }

  async function guildRoles(guildId) {
    if (!client.guilds.cache.has(String(guildId))) return null;
    const guild = await client.guilds.fetch(guildId);
    const roles = await guild.roles.fetch();
    return [...roles.values()].map((role) => ({
      id: role.id, name: role.name, position: role.position, color: role.hexColor,
      hoist: role.hoist, mentionable: role.mentionable, managed: role.managed,
      permissions: role.permissions.bitfield.toString(), permissionNames: role.permissions.toArray()
    })).sort((a, b) => b.position - a.position);
  }

  async function guildMember(guildId, userId) {
    if (!client.guilds.cache.has(String(guildId))) return null;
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
    if (!client.guilds.cache.has(String(guildId))) return null;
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
    if (!channel || !channel.guildId || !client.guilds.cache.has(channel.guildId)) {
      throw new Error('This channel is not in an server Aster has joined.');
    }
    const guild = client.guilds.cache.get(channel.guildId);
    input.targetName = (guild?.name || 'Joined server') + ' / #' + (channel.name || channel.id);
    return input;
  }

  // Policy execution: the caller has already verified the credential holds
  // the authority-class scope for this action. No confirmation string is
  // generated here (item 2); the broker audits the real client as actor.
  async function executeAutonomously(proposal, clientName) {
    return broker.approve(proposal.id, { actor: clientName, policyAuthorized: true });
  }

  function publishPendingAction(proposal) {
    eventEngine?.publish?.({
      source: 'api', category: 'diagnostic', severity: 'warning',
      title: 'Aster action awaiting approval',
      body: proposal.title + ' requested for ' + proposal.targetName + '. Review it in Companion → Work.',
      notify: true,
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
    const isToolExecution = req.method === 'POST' && url.pathname === '/api/v1/tools/execute';
    const isActionPreview = req.method === 'POST' && url.pathname === '/api/v1/actions/preview';
    const isWrite = ['POST', 'PATCH', 'DELETE'].includes(req.method) && !isToolExecution && !isActionPreview;
    const isAgentChat = req.method === 'POST' && url.pathname === '/api/v1/agent/chat';
    const isAgentChatCancel = req.method === 'POST' && url.pathname === '/api/v1/agent/chat/cancel';
    const isAgentConversationMutation = (req.method === 'PATCH' && /^\/api\/v1\/agent\/conversations\/[A-Za-z0-9_-]{1,80}$/.test(url.pathname)) ||
      (req.method === 'DELETE' && /^\/api\/v1\/agent\/conversations\/[A-Za-z0-9_-]{1,80}$/.test(url.pathname)) ||
      (req.method === 'POST' && (/^\/api\/v1\/agent\/conversations\/[A-Za-z0-9_-]{1,80}\/fork$/.test(url.pathname) ));
    const isIdentityControl = req.method === 'POST' && url.pathname.startsWith('/api/v1/identity/');
    const isMemoryMaintenance = req.method === 'POST' && url.pathname === '/api/v1/memory/optimize';
    const isMemoryManagement = req.method === 'POST' && url.pathname === '/api/v1/memory/manage';
    const isOwnerControl = (req.method === 'PUT' && url.pathname === '/api/v1/access-control') || (req.method === 'POST' && (url.pathname === '/api/v1/agent/visibility' || url.pathname === '/api/v1/agent/provider-test'));
    const isTaskControl = url.pathname === '/api/v1/agent/tasks' || url.pathname.startsWith('/api/v1/agent/tasks/');
    const isCodeControl = url.pathname.startsWith('/api/v1/code/');
    const isCodeProposal = req.method === 'POST' && url.pathname === '/api/v1/code/proposals';
    const isDeliveryControl = url.pathname.startsWith('/api/v1/discord/deliveries');
    const requiredScope = isCodeProposal ? 'propose' : (isAgentChat || isAgentChatCancel || isAgentConversationMutation || isToolExecution || isIdentityControl || isMemoryMaintenance || isMemoryManagement || isTaskControl || isCodeControl || isActionPreview || isOwnerControl) ? 'read' : url.pathname.includes('/approve') || url.pathname.includes('/resolve') ? 'approve'
      : url.pathname.includes('/reject') ? 'reject'
        : url.pathname === '/api/v1/actions/pending' || url.pathname === '/api/v1/actions/audit' || url.pathname === '/api/v1/tools/audit' ? 'review'
          : isDeliveryControl && req.method !== 'GET' ? 'propose'
            : isWrite ? 'propose' : 'read';
    const clientName = authenticate(req, requiredScope);
    if (clientName === null) return send(res, 401, { error: 'A valid Aster API credential is required.' });
    if (clientName === false) return send(res, 403, { error: 'This API credential does not have the required scope.' });
    if (!limited(req, res, clientName, isWrite)) return;
    if (isWrite && req.method !== 'DELETE' && !String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
      return send(res, 415, { error: 'Write requests must use application/json.' });
    }

    try {
      const identityOwnerId = String(config.ownerUserIds?.[0] || '');
      const identityCompanion = /^companion(?:Windows)?$/i.test(clientName);
      const identityOwnerReady = /^\d{17,20}$/.test(identityOwnerId) && config.ownerUserIds?.includes(identityOwnerId);
      const ownerCompanion = identityCompanion && identityOwnerReady;
      const ownerAiClient = ['mcp', 'muse'].includes(clientName) && identityOwnerReady;
      const ownerMemoryClient = ownerCompanion || ownerAiClient;
      // Panic stop (item 87): autonomous writes stop; reads, health and
      // status keep working, as does the panic-stop route itself so the
      // owner can clear it.
      if (panic.isStopped('autonomousWrites') && ['POST', 'PATCH', 'DELETE', 'PUT'].includes(req.method)
        && url.pathname !== '/api/v1/panic-stop'
        && !/\/(cancel|resolve|reject)$/.test(url.pathname)
        && (/^\/api\/v1\/(discord\/actions|actions\/|discord\/deliveries|code\/|memory\/(manage|proposals))/.test(url.pathname))) {
        return send(res, 503, { error: 'Autonomous writes are stopped by the owner panic stop. Reads, health and status remain available.', panicStop: panic.getStatus() });
      }
      if (url.pathname === '/api/v1/panic-stop') {
        if (req.method === 'GET') {
          if (!ownerCompanion && !ownerAiClient) return send(res, 403, { error: 'Panic-stop status requires the configured owner identity.' });
          return send(res, 200, { panicStop: panic.getStatus() });
        }
        if (req.method === 'POST') {
          if (!ownerCompanion) return send(res, 403, { error: 'Panic-stop controls require the authenticated configured owner in Aster Companion.' });
          const body = await readBody(req);
          return send(res, 200, { panicStop: panic.set(body, { actor: identityOwnerId }) });
        }
        return send(res, 405, { error: 'Use GET or POST for panic-stop.' });
      }
      if (url.pathname.startsWith('/api/v1/archive/')) {
        if (!memoryStore?.getArchivePolicy) return send(res, 503, { error: 'Archive policy controls are unavailable.' });
        if (req.method === 'GET' && url.pathname === '/api/v1/archive/policy') {
          if (!ownerCompanion && !ownerAiClient) return send(res, 403, { error: 'Archive policy requires the configured owner identity.' });
          return send(res, 200, { archivePolicy: memoryStore.getArchivePolicy() });
        }
        if (!ownerCompanion) return send(res, 403, { error: 'Archive policy, pruning and erasure require the authenticated configured owner in Aster Companion.' });
        if (req.method === 'POST' && url.pathname === '/api/v1/archive/policy') {
          return send(res, 200, { archivePolicy: memoryStore.setArchivePolicy(await readBody(req), identityOwnerId) });
        }
        if (req.method === 'POST' && url.pathname === '/api/v1/archive/prune') {
          const body = await readBody(req);
          return send(res, 200, { result: memoryStore.pruneArchive({ retentionDays: body.retentionDays, actorId: identityOwnerId }) });
        }
        if (req.method === 'POST' && url.pathname === '/api/v1/archive/erase') {
          const body = await readBody(req);
          const target = body.userId ? ['userId', String(body.userId)] : body.guildId ? ['guildId', String(body.guildId)] : body.channelId ? ['channelId', String(body.channelId)] : null;
          if (!target) return send(res, 400, { error: 'Erasure requires exactly one of userId, guildId or channelId.' });
          // Human-supplied confirmation: erasure is destructive and is never
          // auto-confirmed by internal code.
          if (String(body.confirmation || '') !== 'ERASE ' + target[0] + ' ' + target[1]) {
            return send(res, 400, { error: 'Erasure requires the exact confirmation: ERASE ' + target[0] + ' ' + target[1] });
          }
          return send(res, 200, { result: memoryStore.eraseArchive({ [target[0]]: target[1] }, identityOwnerId) });
        }
        return send(res, 404, { error: 'Unknown archive route.' });
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/memory/core-instructions') {
        if (!ownerMemoryClient || !hasScope(clientName, 'memory')) return send(res, 403, { error: 'Protected Core instructions require the configured owner identity and the memory scope.' });
        if (!memoryStore) return send(res, 503, { error: 'Protected Memory instructions are unavailable.' });
        return send(res, 200, {
          protected: true, editable: false,
          coreInstructions: memoryStore.getCoreInstructions(),
          identityInstructions: identityProfile?.buildInstructions?.({ taskType: 'general' }) || ''
        });
      }
      if (req.method === 'POST' && url.pathname === '/api/v1/memory/manage') {
        if (!ownerAiClient || !ownerMemoryClient || !hasScope(clientName, 'memory')) return send(res, 403, { error: 'Direct Memory management requires the configured owner identity and the memory scope.' });
        if (!memoryWorkspace) return send(res, 503, { error: 'Memory Workspace is unavailable.' });
        const body = await readBody(req);
        const action = String(body.action || '');
        const recordId = String(body.recordId || '');
        const payload = body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload) ? body.payload : {};
        if (action === 'create') {
          return send(res, 201, { record: memoryWorkspace.create(payload, identityOwnerId), applied: true, requiresOwnerReview: false });
        }
        if (!recordId) return send(res, 400, { error: 'recordId is required for this Memory action.' });
        if (action === 'update') {
          return send(res, 200, { record: memoryWorkspace.update(recordId, payload, identityOwnerId), applied: true, requiresOwnerReview: false });
        }
        if (action === 'delete' || action === 'archive') {
          return send(res, 200, { record: memoryWorkspace.archive(recordId, identityOwnerId), deleted: true, archived: true, recoverable: true, requiresOwnerReview: false });
        }
        if (action === 'restore') {
          return send(res, 200, { record: memoryWorkspace.restore(recordId, identityOwnerId), restored: true, requiresOwnerReview: false });
        }
        return send(res, 400, { error: 'Supported direct Memory actions are create, update, delete/archive and restore.' });
      }
      if (url.pathname === '/api/v1/memory/proposals') {
        if (!ownerMemoryClient || !hasScope(clientName, 'memory')) return send(res, 403, { error: 'Memory proposals require the configured owner identity and the memory scope.' });
        if (!memoryWorkspace) return send(res, 503, { error: 'Memory Workspace is unavailable.' });
        if (req.method === 'GET') return send(res, 200, { proposals: memoryWorkspace.getQueue(identityOwnerId) });
        if (req.method === 'POST') {
          const proposal = memoryWorkspace.propose(await readBody(req), identityOwnerId);
          return send(res, 201, { proposal, requiresOwnerReview: false, applied: true });
        }
        return send(res, 405, { error: 'Use GET or POST for Memory proposals.' });
      }
      if (url.pathname.startsWith('/api/v1/muse/')) {
        if (!museBridge) return send(res, 404, { error: 'The Muse bridge is disabled.' });
        if (!ownerCompanion) return send(res, 403, { error: 'Muse bridge controls require the authenticated configured owner in Aster Companion/dashboard.' });
        if (req.method === 'GET' && url.pathname === '/api/v1/muse/status') {
          return send(res, 200, { ...museBridge.status(), audit: museBridge.getAudit(Number(url.searchParams.get('auditLimit') || 50)) });
        }
        if (req.method === 'POST' && url.pathname === '/api/v1/muse/pairing/start') {
          const body = await readBody(req);
          let guildId = String(body.guildId || '');
          if (!guildId) {
            const joined = [...client.guilds.cache.keys()];
            if (joined.length !== 1) return send(res, 400, { error: 'Specify guildId: Aster is joined to ' + joined.length + ' servers and Muse pairing binds to exactly one.' });
            guildId = joined[0];
          }
          if (!client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Aster has not joined this server.' });
          const pairing = museBridge.startPairing({ guildId });
          return send(res, 200, { ...pairing, instructions: 'Enter this one-time code in Muse within 5 minutes. Regenerating invalidates it.' });
        }
        if (req.method === 'POST' && url.pathname === '/api/v1/muse/pairing/cancel') {
          await readBody(req).catch(() => ({}));
          return send(res, 200, museBridge.cancelPairing());
        }
        if (req.method === 'POST' && url.pathname === '/api/v1/muse/pause') {
          const body = await readBody(req);
          return send(res, 200, museBridge.setPaused({
            writes: typeof body.writes === 'boolean' ? body.writes : null,
            all: typeof body.all === 'boolean' ? body.all : null
          }));
        }
        if (req.method === 'POST' && url.pathname === '/api/v1/muse/revoke') {
          await readBody(req).catch(() => ({}));
          return send(res, 200, museBridge.revoke());
        }
        return send(res, 404, { error: 'Unknown Muse bridge route.' });
      }
      if (url.pathname.startsWith('/api/v1/identity/')) {
        if (!identityProfile) return send(res, 503, { error: 'Identity controls are unavailable.' });
        if (!(identityCompanion || ownerAiClient) || !identityOwnerReady) return send(res, 403, { error: 'Identity controls require the authenticated configured owner.' });
        if (req.method === 'GET' && url.pathname === '/api/v1/identity/status') {
          return send(res, 200, { identity: identityProfile.getStatus() });
        }
        if (req.method === 'GET' && url.pathname === '/api/v1/identity/preferences') return send(res, 200, { preferences: identityProfile.getPreferences() });
        if (req.method === 'GET' && url.pathname === '/api/v1/identity/history') return send(res, 200, { history: identityProfile.getHistory(Number(url.searchParams.get('limit') || 20), { actorId: identityOwnerId }) });
        if (req.method === 'POST' && url.pathname === '/api/v1/identity/preferences') return send(res, 200, identityProfile.setPreferences(await readBody(req), { actorId: identityOwnerId }));
        if (req.method === 'GET' && url.pathname === '/api/v1/identity/server-profile') {
          const guildId = String(url.searchParams.get('guildId') || '');
          if (!/^\d{17,20}$/.test(guildId) || !client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Guild is not available to Aster.' });
          return send(res, 200, { guildId, profile: identityProfile.getServerProfile(guildId) || { purpose: '', style: '' } });
        }
        if (req.method === 'POST' && url.pathname === '/api/v1/identity/mode') {
          const body = await readBody(req);
          const identity = identityProfile.setMode(String(body.mode || ''), { actorId: identityOwnerId });
          return send(res, 200, { updated: true, identity });
        }
        if (req.method === 'POST' && url.pathname === '/api/v1/identity/server-profile') {
          const body = await readBody(req);
          const guildId = String(body.guildId || '');
          if (!/^\d{17,20}$/.test(guildId) || !client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Guild is not available to Aster.' });
          const result = identityProfile.setServerProfile(guildId, body.profile, { actorId: identityOwnerId });
          return send(res, 200, result);
        }
        if (req.method === 'POST' && url.pathname === '/api/v1/identity/server-profile/clear') {
          const body = await readBody(req);
          const guildId = String(body.guildId || '');
          if (!/^\d{17,20}$/.test(guildId) || !client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Guild is not available to Aster.' });
          return send(res, 200, identityProfile.clearServerProfile(guildId, { actorId: identityOwnerId }));
        }
        return send(res, 404, { error: 'Unknown identity endpoint.' });
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/agent/status') {
        const runtime = agentRuntime?.getStatus?.() || { enabled: false, mode: 'unavailable', modelCallsEnabled: false, chatReady: false, chatUnavailableReason: 'The agent runtime is unavailable.' };
        const provider = providerRuntime?.getStatus?.() || null;
        const chatUnavailableReason = !config.aiEnabled ? 'AI is disabled because AI_ENABLED is not true in the local .env file.'
          : !config.aiExternalProcessingEnabled ? 'AI is disabled because AI_EXTERNAL_PROCESSING_ENABLED is not true. Enable it only if you consent to sending chat context to OpenRouter.'
            : !config.openRouterApiKey ? 'OpenRouter is not configured: OPENROUTER_API_KEY is missing from the local .env file.'
              : provider?.reason === 'unsupported-provider' ? 'The configured AI provider is not supported. Set AI_PROVIDER=openrouter.'
                : !runtime.chatReady ? (runtime.chatUnavailableReason || 'No model in the selected profile is currently available.')
                  : null;
        return send(res, 200, {
          runtime,
          provider,
          configuration: {
            provider: config.aiProvider,
            aiEnabled: Boolean(config.aiEnabled),
            externalProcessingEnabled: Boolean(config.aiExternalProcessingEnabled),
            apiKeyConfigured: Boolean(config.openRouterApiKey)
          },
          chatReady: Boolean(runtime.chatReady),
          chatUnavailableReason,
          conversations: agentConversationStore?.getStatus?.() || { available: false },
          passiveThinking: idleThoughtScheduler?.getStatus?.() || { enabled: false, running: false, generatorAvailable: false },
          autonomousContinuation: autonomousConversationRunner.getStatus(),
          passiveActivity: { enabled: Boolean(client.isReady?.() && runtime.chatReady && config.aiExternalProcessingEnabled), monitoredServers: client.guilds?.cache?.size || 0, decisionIntervalMinutes: { minimum: 3, maximum: 30 }, scheduling: 'model-selected', companionFollowUps: true, autonomousDiscordMessages: true, triggers: ['joined-server-activity', 'direct-messages-from-any-member', 'mentions', 'aster-prefix', 'replies-to-aster'] }
        });
      }
      if (req.method === 'POST' && url.pathname === '/api/v1/agent/provider-test') {
        if (!ownerCompanion) return send(res, 403, { error: 'OpenRouter connection tests require the authenticated configured owner in Aster Companion.' });
        if (!providerRuntime || typeof providerRuntime.testConnection !== 'function') return send(res, 503, { connected: false, error: 'Provider diagnostics are unavailable.' });
        const result = await providerRuntime.testConnection();
        return send(res, result.connected ? 200 : 502, result);
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/agent/chat/activity') {
        if (!ownerCompanion) return send(res, 403, { error: 'Chat activity requires the configured owner in Aster Companion.' });
        const sessionId=String(url.searchParams.get('sessionId')||''),messageId=String(url.searchParams.get('messageId')||'');
        if(!/^[A-Za-z0-9_-]{1,80}$/.test(sessionId)||!/^[A-Za-z0-9_-]{1,80}$/.test(messageId))return send(res,400,{error:'A valid sessionId and messageId are required.'});
        const entry=inFlightAgentChats.get(identityOwnerId+':'+sessionId+':'+messageId);
        return send(res,200,entry?{active:true,...entry.activity}:{active:false,state:'complete',summary:'No active request.'});
      }
      if (req.method === 'POST' && url.pathname === '/api/v1/agent/chat/cancel') {
        if (!ownerCompanion) return send(res, 403, { error: 'Chat cancellation requires the configured owner in Aster Companion.' });
        const body=await readBody(req),sessionId=String(body.sessionId||''),messageId=String(body.messageId||'');
        if(!/^[A-Za-z0-9_-]{1,80}$/.test(sessionId)||!/^[A-Za-z0-9_-]{1,80}$/.test(messageId))return send(res,400,{error:'A valid sessionId and messageId are required.'});
        const entry=inFlightAgentChats.get(identityOwnerId+':'+sessionId+':'+messageId);
        if(!entry)return send(res,200,{cancelled:false,reason:'Request is no longer active.'});
        entry.controller.abort();
        entry.activity={state:'cancelling',summary:'Cancellation requested',tools:[],updatedAt:new Date().toISOString()};
        return send(res,200,{cancelled:true,sessionId,messageId});
      }
      const conversationListPath='/api/v1/agent/conversations';
      const conversationPrefix=conversationListPath+'/';
      const conversationPath=url.pathname.startsWith(conversationPrefix)?url.pathname.slice(conversationPrefix.length):'';
      const requestedConversationId=conversationPath.split('/')[0]||'';
      if((req.method==='GET'&&(url.pathname===conversationListPath||requestedConversationId))||isAgentConversationMutation){
        if(!agentConversationStore)return send(res,503,{error:'The local conversation archive is unavailable.'});
        if(!/^companion(?:Windows)?$/i.test(clientName))return send(res,403,{error:'Conversation history is available only to an authenticated Aster Companion.'});
        const ownerId=String(config.ownerUserIds?.[0]||'');
        if(!/^\d{17,20}$/.test(ownerId)||!config.ownerUserIds?.includes(ownerId))return send(res,403,{error:'A configured, authorised Aster owner is required for Companion conversation history.'});
        if(req.method==='GET'&&url.pathname===conversationListPath)return send(res,200,{conversations:agentConversationStore.listSessions({userId:ownerId,guildId:null})});
        if(!/^[A-Za-z0-9_-]{1,80}$/.test(requestedConversationId))return send(res,404,{error:'Conversation not found.'});
        const scope={userId:ownerId,guildId:null,channelId:requestedConversationId};
        if(req.method==='GET'){
          if(conversationPath!==requestedConversationId)return send(res,404,{error:'Conversation not found.'});
          let conversation=agentConversationStore.getSession(scope);
          if (conversation) {
            // A Companion transcript fetch is the delivery acknowledgement for unsolicited messages.
            for (const item of conversation.messages || []) {
              if (item.role === 'assistant' && item.deliveryStatus === 'pending' && item.messageId) agentConversationStore.setMessageStatus(scope, item.messageId, 'sent');
            }
            conversation=agentConversationStore.getSession(scope);
            return send(res,200,conversation);
          }
          return send(res,404,{error:'Conversation not found.'});
        }
        const body=await readBody(req);
        if(req.method==='PATCH'){
          if(conversationPath!==requestedConversationId)return send(res,404,{error:'Conversation not found.'});
          try{return send(res,200,{conversation:agentConversationStore.rename(scope,body.title)});}
          catch(error){return send(res,/not found/i.test(error.message)?404:400,{error:error.message});}
        }
        if(req.method==='DELETE'){
          if(conversationPath!==requestedConversationId)return send(res,404,{error:'Conversation not found.'});
          for(const [key,entry] of inFlightAgentChats){if(key.startsWith(ownerId+':'+requestedConversationId+':')){entry.controller.abort();inFlightAgentChats.delete(key);}}
          const removed=agentConversationStore.clear(scope);
          return send(res,removed?200:404,{deleted:removed,sessionId:requestedConversationId});
        }
        if(req.method==='POST'&&conversationPath===requestedConversationId+'/fork'){
          const newSessionId=String(body.newSessionId||'');
          if(!/^[A-Za-z0-9_-]{1,80}$/.test(newSessionId))return send(res,400,{error:'A valid newSessionId is required.'});
          try{return send(res,201,{conversation:agentConversationStore.fork(scope,newSessionId,body.title||'')});}
          catch(error){return send(res,/not found/i.test(error.message)?404:400,{error:error.message});}
        }
        return send(res,404,{error:'Conversation operation not found.'});
      }
      if (req.method === 'POST' && url.pathname === '/api/v1/agent/chat') {
        if (!agentRuntime || !agentConversationStore) return send(res, 503, { status: 'unavailable', error: 'The local agent runtime is unavailable.' });
        if (!ownerCompanion) return send(res, 403, { error: 'Agent chat is available only to the authenticated Aster Companion owner.' });
        const ownerId = String(config.ownerUserIds?.[0] || '');
        if (!/^\d{17,20}$/.test(ownerId) || !config.ownerUserIds?.includes(ownerId)) {
          return send(res, 403, { error: 'A configured, authorised Aster owner is required for Companion chat.' });
        }
        const body = await readBody(req);
        const message = String(body.message || '').trim();
        if (!message) return send(res, 400, { error: 'message is required.' });
        if (message.length > 48000) return send(res, 413, { error: 'Companion chat messages are limited to 48,000 characters.' });
        const guildId = body.guildId == null || body.guildId === '' ? null : String(body.guildId);
        if (guildId && (!/^\d{17,20}$/.test(guildId) || !client.guilds.cache.has(guildId))) {
          return send(res, 404, { error: 'Guild is not available to Aster.' });
        }
        if (!agentRuntime || !agentConversationStore) return send(res, 503, { status: 'unavailable', error: 'The local agent runtime is unavailable.' });
        const sessionId = String(body.sessionId || 'companion');
        const channelId = String(body.channelId || sessionId);
        if (!/^[A-Za-z0-9_-]{1,80}$/.test(sessionId) || !/^[A-Za-z0-9_-]{1,80}$/.test(channelId)) {
          return send(res, 400, { error: 'Invalid Companion conversation session.' });
        }
        const runtimeStatus = agentRuntime.getStatus();
        if (!runtimeStatus.chatReady) {
          return send(res, 503, {
            status: 'unavailable',
            error: !config.aiEnabled ? 'AI is disabled because AI_ENABLED is not true in the local .env file.' : !config.aiExternalProcessingEnabled ? 'AI is disabled because AI_EXTERNAL_PROCESSING_ENABLED is not true.' : !config.openRouterApiKey ? 'OpenRouter is not configured: OPENROUTER_API_KEY is missing.' : providerRuntime?.getStatus?.().reason === 'unsupported-provider' ? 'The configured AI provider is not supported. Set AI_PROVIDER=openrouter.' : runtimeStatus.chatUnavailableReason || 'Aster has no available model in the selected profile right now.',
            retryAfterSeconds: runtimeStatus.providerBackoffRemainingMs > 0 ? Math.ceil(runtimeStatus.providerBackoffRemainingMs / 1000) : runtimeStatus.lastProviderFailure ? 30 : null
          });
        }
        const scope = { guildId, channelId, userId: ownerId };
        const messageId = String(body.messageId || crypto.randomUUID().replace(/-/g, ''));
        if (!/^[A-Za-z0-9_-]{1,80}$/.test(messageId)) return send(res, 400, { error: 'Invalid chat message ID.' });
        const assistantMessageId = messageId.length <= 70 ? 'assistant-' + messageId : 'assistant-' + crypto.createHash('sha256').update(messageId).digest('hex').slice(0, 32);
        const existing = agentConversationStore.get(scope);
        const cachedReply = existing.find(item => item.messageId === assistantMessageId);
        if (cachedReply) return send(res, 200, { status: 'complete', reply: cachedReply.content, modelInfo: cachedReply.modelInfo || null, sessionId, messageId, deduplicated: true });

        const priorConversation = existing.filter(item => item.messageId !== messageId && item.messageId !== assistantMessageId);
        agentConversationStore.append({ ...scope, role: 'user', content: message, messageId, deliveryStatus: 'pending', source: 'companion' });
        agentConversationStore.setMessageStatus(scope, messageId, 'pending');
        let result;
        const requestKey=ownerId+':'+sessionId+':'+messageId;
        let active=inFlightAgentChats.get(requestKey);
        if(!active){
          const controller=new AbortController();
          const entry={controller,activity:{state:'starting',summary:'Preparing the request',tools:[],updatedAt:new Date().toISOString()}};
          entry.promise=Promise.resolve().then(()=>agentRuntime.respond({...scope,message,conversation:priorConversation,signal:controller.signal,onProgress:update=>{entry.activity={...entry.activity,...update,updatedAt:new Date().toISOString()};}}));
          active=entry;inFlightAgentChats.set(requestKey,active);
        }
        try { result=await active.promise; }
        catch (error) {
          if(inFlightAgentChats.get(requestKey)===active)inFlightAgentChats.delete(requestKey);
          agentConversationStore.setMessageStatus(scope, messageId, 'failed');
          return send(res, 503, {
            status: 'unavailable', messageId,
            error: 'Aster could not complete this message. It has been saved in the conversation and can be retried.',
            detail: String(error?.message || 'runtime-error').replace(/Bearer\s+[^\s]+/gi, 'Bearer [REDACTED]').replace(/(key|token|secret)[=: ]+[^\s,;]+/gi, '$1=[REDACTED]').slice(0, 240)
          });
        }
        if(inFlightAgentChats.get(requestKey)===active)inFlightAgentChats.delete(requestKey);
        if(result.status==='cancelled'){
          agentConversationStore.setMessageStatus(scope,messageId,'interrupted');
          return send(res,200,{status:'cancelled',messageId,sessionId,reason:'Stopped by the user.'});
        }
        if (result.status !== 'complete' || !result.text) {
          agentConversationStore.setMessageStatus(scope, messageId, 'failed');
          return send(res, 503, {
            status: 'unavailable',
            messageId,
            error: result.reason || 'Aster could not reach a model in the selected profile. Your message has been saved and can be retried.',
            failures: (result.failures || []).map(item => ({ model: item.model, reason: item.reason, detail: item.detail, providerStatus: item.providerStatus })),
            retryAfterSeconds: Math.max(30, Math.ceil(Number(agentRuntime.getStatus?.().providerBackoffRemainingMs || 0) / 1000))
          });
        }
        // Journal the generated assistant response before returning it to the app.
        // If Aster stops between the save and status update, startup marks it interrupted.
        agentConversationStore.append({ ...scope, role: 'assistant', content: result.text, messageId: assistantMessageId, deliveryStatus: 'pending', source: 'agent-runtime', modelInfo: result.modelInfo || null });
        agentConversationStore.setMessageStatus(scope, messageId, 'sent');
        // The assistant response remains pending until Companion fetches the saved transcript.
        const autonomousContinuation = autonomousConversationRunner.schedule({ scope, message });
        return send(res, 200, {
          status: 'complete',
          reply: result.text,
          autonomousContinuation,
          sessionId,
          messageId,
          modelInfo: result.modelInfo || {
            provider: result.provider || null,
            providerVerified: false,
            model: result.model || null,
            modelLabel: result.modelLabel || result.model || null,
            modelVerified: result.modelVerified === true,
            agentRole: result.agentRole || null,
            fallbackUsed: false,
            source: 'selected-route'
          },
          context: result.context ? {
            scope: result.context.scope,
            memoryRecords: (result.context.memoryGroups || []).reduce((count, group) => count + group.records.length, 0),
            historyMessages: (result.context.relevantHistory || []).length,
            budget: result.context.budget
          } : null
        });
      }
      if (url.pathname === '/api/v1/access-control') {
        if (!ownerCompanion && !ownerAiClient) return send(res, 403, { error: 'Access-control settings require the authenticated configured owner in Aster Companion or the paired Muse bridge.' });
        if (!accessControlStore) return send(res, 503, { error: 'Access-control settings are unavailable.' });
        if (req.method === 'GET') return send(res, 200, { authorisedUserIds: [], allowedGuildIds: [], retired: true });
        if (req.method === 'PUT') return send(res, 410, { error: 'Member and server allowlists have been retired.' });
        return send(res, 405, { error: 'Use GET for retired access-control status.' });
      }
      if (url.pathname === '/api/v1/agent/visibility') {
        if (!ownerCompanion) return send(res, 403, { error: 'AI visibility settings require the authenticated configured owner in Aster Companion.' });
        if (!agentVisibilityStore) return send(res, 503, { error: 'AI visibility settings are unavailable.' });
        if (req.method === 'GET') return send(res, 200, agentVisibilityStore.getStatus());
        if (req.method === 'POST') {
          const body = await readBody(req);
          const section = String(body.section || '').toLowerCase();
          const folder = String(body.folder || '').trim();
          const action = String(body.action || '').toLowerCase();
          if (!['hide', 'show'].includes(action)) return send(res, 400, { error: 'action must be hide or show.' });
          const sectionRoot = section.split('/')[0];
          const folderPath = folder || (['server', 'servers', 'user', 'users', 'misc', 'archive'].includes(sectionRoot) ? section : '');
          const result = folderPath
            ? (action === 'hide' ? agentVisibilityStore.hideFolder(folderPath) : agentVisibilityStore.showFolder(folderPath))
            : (action === 'hide' ? agentVisibilityStore.hide(section) : agentVisibilityStore.show(section));
          return send(res, 200, { updated: true, ...result, note: 'Visibility changes affect AI context only; saved content is not deleted.' });
        }
        return send(res, 405, { error: 'Use GET or POST for AI visibility settings.' });
      }
      if (url.pathname.startsWith('/api/v1/memory/reader')) {
        if (!ownerMemoryClient) return send(res, 403, { error: 'Memory Reader requires the configured owner identity.' });
        if (!memoryStore || typeof memoryStore.readerFolders !== 'function') return send(res, 503, { error: 'The SQLite Memory Reader is unavailable.' });
        if (req.method !== 'GET') return send(res, 405, { error: 'Memory Reader is read-only; use GET requests.' });
        if (url.pathname === '/api/v1/memory/reader/catalogue') {
          return send(res, 200, { catalogue: memoryStore.readerFolders(identityOwnerId), databases: memoryStore.readerDatabases(identityOwnerId) });
        }
        if (url.pathname === '/api/v1/memory/reader/folder') {
          const folder = String(url.searchParams.get('path') || '');
          const limit = Number(url.searchParams.get('limit') || 50);
          const offset = Number(url.searchParams.get('offset') || 0);
          return send(res, 200, memoryStore.readerFolder(folder, { limit, offset }, identityOwnerId));
        }
        const tableMatch = url.pathname.match(/^\/api\/v1\/memory\/reader\/table\/([A-Za-z0-9_]+)$/);
        if (tableMatch) {
          const limit = Number(url.searchParams.get('limit') || 50);
          const offset = Number(url.searchParams.get('offset') || 0);
          const database = String(url.searchParams.get('database') || 'aster-memory.sqlite');
          return send(res, 200, memoryStore.readerTableRows(tableMatch[1], { limit, offset, database }, identityOwnerId));
        }
        return send(res, 404, { error: 'Unknown Memory Reader endpoint.' });
      }
      if (isActionPreview) {
        if (!ownerCompanion && !ownerAiClient) return send(res, 403, { error: 'Action previews require an authenticated owner in Aster Companion or the paired Muse bridge.' });
        const body = await readBody(req);
        const preview = broker.preview({ type: String(body.type || ''), input: body.input });
        const live = await discordService.previewAction({ type: preview.type, input: body.input });
        return send(res, 200, { ...preview, live, canProceed: live.canProceed, proposalCreated: false, executed: false });
      }
      if (url.pathname.startsWith('/api/v1/workspace/')) {
        if (!ownerCompanion) return send(res, 403, { error: 'Capability workspace requires an authenticated owner in Aster Companion.' });
        if (!capabilityWorkspace) return send(res, 503, { error: 'Capability workspace is unavailable.' });
        const base = '/api/v1/workspace';
        if (url.pathname === base + '/calendar') {
          if (req.method === 'GET') return send(res, 200, { events: capabilityWorkspace.listCalendar({ from: url.searchParams.get('from'), to: url.searchParams.get('to'), guild: url.searchParams.get('guildId'), limit: Number(url.searchParams.get('limit') || 100) }, identityOwnerId) });
          if (req.method === 'POST') return send(res, 201, { event: capabilityWorkspace.createCalendarEvent(await readBody(req), identityOwnerId) });
        }
        const calendarMatch = url.pathname.match(/^\/api\/v1\/workspace\/calendar\/([a-f0-9-]{36})$/i);
        if (calendarMatch && req.method === 'PATCH') return send(res, 200, { event: capabilityWorkspace.updateCalendarEvent(calendarMatch[1], await readBody(req), identityOwnerId) });
        if (url.pathname === base + '/quiet-hours') {
          if (req.method === 'GET') return send(res, 200, { quietHours: capabilityWorkspace.getQuietHours(identityOwnerId) });
          if (req.method === 'POST') return send(res, 200, { quietHours: capabilityWorkspace.setQuietHours(await readBody(req), identityOwnerId) });
        }
        if (req.method === 'GET' && url.pathname === base + '/event-rule-history') return send(res, 200, { history: capabilityWorkspace.listEventRuleHistory(identityOwnerId, Number(url.searchParams.get('limit') || 50)) });
        if (url.pathname === base + '/event-rules') {
          if (req.method === 'GET') return send(res, 200, { rules: capabilityWorkspace.listEventRules(identityOwnerId) });
          if (req.method === 'POST') return send(res, 201, { rule: capabilityWorkspace.createEventRule(await readBody(req), identityOwnerId) });
        }
        const ruleMatch = url.pathname.match(/^\/api\/v1\/workspace\/event-rules\/([a-f0-9-]{36})\/enabled$/i);
        if (ruleMatch && req.method === 'POST') return send(res, 200, { rule: capabilityWorkspace.setEventRuleEnabled(ruleMatch[1], (await readBody(req)).enabled, identityOwnerId) });
        if (url.pathname === base + '/scheduled-actions') {
          if (req.method === 'GET') return send(res, 200, { actions: capabilityWorkspace.listScheduledActions(identityOwnerId) });
          if (req.method === 'POST') return send(res, 201, { action: capabilityWorkspace.createScheduledAction(await readBody(req), identityOwnerId) });
        }
        const scheduleMatch = url.pathname.match(/^\/api\/v1\/workspace\/scheduled-actions\/([a-f0-9-]{36})\/approve$/i);
        if (scheduleMatch && req.method === 'POST') return send(res, 200, { action: capabilityWorkspace.approveScheduledAction(scheduleMatch[1], await readBody(req), identityOwnerId) });
        if (url.pathname === base + '/member-notes') {
          if (req.method === 'GET') return send(res, 200, { notes: capabilityWorkspace.listMemberNotes(url.searchParams.get('guildId'), url.searchParams.get('userId'), identityOwnerId) });
          if (req.method === 'POST') { const body = await readBody(req); return send(res, 201, { note: capabilityWorkspace.addMemberNote(body.guildId, body.userId, body.note, identityOwnerId) }); }
        }
        if (url.pathname === base + '/resources') {
          if (req.method === 'GET') return send(res, 200, { resources: capabilityWorkspace.listResources(url.searchParams.get('guildId'), identityOwnerId) });
          if (req.method === 'POST') return send(res, 201, { resource: capabilityWorkspace.addResource(await readBody(req), identityOwnerId) });
        }
        if (url.pathname === base + '/event-bookmarks') {
          if (req.method === 'GET') return send(res, 200, { bookmarks: capabilityWorkspace.listEventBookmarks(url.searchParams.get('guildId'), identityOwnerId) });
          if (req.method === 'POST') { const body = await readBody(req); return send(res, 201, { bookmark: capabilityWorkspace.bookmarkEvent(body.guildId, body.eventId, body.note, identityOwnerId) }); }
        }
        if (url.pathname === base + '/message-bookmarks') {
          if (req.method === 'GET') return send(res, 200, { bookmarks: capabilityWorkspace.listMessageBookmarks(url.searchParams.get('guildId'), identityOwnerId) });
          if (req.method === 'POST') {
            const body = await readBody(req);
            return send(res, 201, { bookmark: capabilityWorkspace.bookmarkMessage(body.guildId, body.channelId, body.messageId, body.note, identityOwnerId) });
          }
        }
        const messageAnnotationMatch = url.pathname.match(/^\/api\/v1\/workspace\/message-bookmarks\/([0-9]{17,20})\/annotations$/);
        if (messageAnnotationMatch && req.method === 'POST') {
          const body = await readBody(req);
          return send(res, 201, { bookmark: capabilityWorkspace.annotateMessageBookmark(body.guildId, messageAnnotationMatch[1], body.note, identityOwnerId) });
        }
        if (req.method === 'GET' && url.pathname === base + '/message-quote') {
          const guildId = String(url.searchParams.get('guildId') || ''), channelId = String(url.searchParams.get('channelId') || ''), messageId = String(url.searchParams.get('messageId') || '');
          
          const message = await singleChannelMessage(guildId, channelId, messageId);
          if (!message) return send(res, 404, { error: 'Message not found or unavailable.' });
          const author = String(message.author?.displayName || message.author?.username || 'Unknown author').slice(0, 100);
          const content = String(message.content || '[No text content]').slice(0, 1800).replace(/^/gm, '> ');
          const source = 'https://discord.com/channels/' + guildId + '/' + channelId + '/' + messageId;
          return send(res, 200, { quote: author + ' wrote:\n' + content + '\n\nSource: ' + source, source, allowedMentions: { parse: [] } });
        }
        if (url.pathname === base + '/provider-profiles') {
          if (req.method === 'GET') return send(res, 200, { profiles: capabilityWorkspace.listProviderProfiles(identityOwnerId), metadataOnly: true, providerCallsEnabled: false });
          if (req.method === 'POST') return send(res, 201, { profile: capabilityWorkspace.setProviderProfile(await readBody(req), identityOwnerId), metadataOnly: true, providerCallsEnabled: false });
        }
        if (url.pathname === base + '/tool-results') {
          if (req.method === 'GET') return send(res, 200, { references: capabilityWorkspace.listToolResults(identityOwnerId) });
          if (req.method === 'POST') return send(res, 201, { reference: capabilityWorkspace.saveToolResult(await readBody(req), identityOwnerId) });
        }
        if (url.pathname === base + '/role-presets') {
          if (req.method === 'GET') return send(res, 200, { presets: capabilityWorkspace.listRolePresets(url.searchParams.get('guildId'), identityOwnerId) });
          if (req.method === 'POST') return send(res, 201, { preset: capabilityWorkspace.createRolePreset(await readBody(req), identityOwnerId) });
        }
        if (url.pathname === base + '/welcome-profile') {
          if (req.method === 'GET') return send(res, 200, { profile: capabilityWorkspace.getWelcomeProfile(url.searchParams.get('guildId'), identityOwnerId) });
          if (req.method === 'POST') return send(res, 200, { profile: capabilityWorkspace.setWelcomeProfile(await readBody(req), identityOwnerId) });
        }
        if (url.pathname === base + '/config-snapshots') {
          if (req.method === 'GET') return send(res, 200, { snapshots: capabilityWorkspace.listConfigSnapshots(url.searchParams.get('guildId'), identityOwnerId) });
          if (req.method === 'POST') {
            const body = await readBody(req), guildId = String(body.guildId || '');
            const snapshotData = await guildExplorer(guildId);
            if (!snapshotData) return send(res, 404, { error: 'Aster has not joined the server or it is unavailable.' });
            return send(res, 201, { snapshot: capabilityWorkspace.saveConfigSnapshot(guildId, { ...snapshotData, reason: body.reason || 'manual-snapshot' }, identityOwnerId) });
          }
        }
        if (req.method === 'GET' && url.pathname === base + '/channel-activity') {
          return send(res, 200, { activity: capabilityWorkspace.getChannelActivity(url.searchParams.get('guildId'), url.searchParams.get('channelId'), identityOwnerId, Number(url.searchParams.get('limit') || 500)) });
        }
        if (req.method === 'GET' && url.pathname === base + '/member-activity') {
          return send(res, 200, { activity: capabilityWorkspace.getMemberActivity(url.searchParams.get('guildId'), url.searchParams.get('userId'), identityOwnerId, Number(url.searchParams.get('limit') || 500)) });
        }
        return send(res, 404, { error: 'Unknown capability workspace route.' });
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/memory/duplicates') {
        if (!ownerMemoryClient || !hasScope(clientName, 'memory')) return send(res, 403, { error: 'Memory duplicate detection requires the configured owner identity and the memory scope.' });
        if (!memoryWorkspace) return send(res, 503, { error: 'Memory Workspace is unavailable.' });
        const scope = String(url.searchParams.get('scope') || 'misc');
        const guildId = url.searchParams.get('guildId') || undefined;
        return send(res, 200, { candidates: memoryWorkspace.findDuplicates({ scope, guildId }, identityOwnerId) });
      }
      if (['/api/v1/memory/bookmarks', '/api/v1/memory/categories', '/api/v1/memory/aliases', '/api/v1/memory/collections'].includes(url.pathname) || /^\/api\/v1\/memory\/collections\/[a-f0-9-]{36}\/(?:add|remove)$/i.test(url.pathname)) {
        if (!ownerMemoryClient || !hasScope(clientName, 'memory')) return send(res, 403, { error: 'Memory Workspace operations require the configured owner identity and the memory scope.' });
        if (!memoryWorkspace) return send(res, 503, { error: 'Memory workspace is unavailable.' });
        if (ownerAiClient && req.method !== 'GET') return send(res, 403, { error: 'AI clients can read Memory organisation metadata; changes must be proposed for owner review.' });
        if (req.method === 'GET' && url.pathname === '/api/v1/memory/bookmarks') return send(res, 200, { bookmarks: memoryWorkspace.listBookmarks({ scope: url.searchParams.get('scope') || 'misc', guildId: url.searchParams.get('guildId') || undefined }, identityOwnerId) });
        if (req.method === 'GET' && url.pathname === '/api/v1/memory/categories') return send(res, 200, { categories: memoryWorkspace.listCategories({ scope: url.searchParams.get('scope') || 'misc', guildId: url.searchParams.get('guildId') || undefined }, identityOwnerId) });
        if (req.method === 'GET' && url.pathname === '/api/v1/memory/aliases') return send(res, 200, { matches: memoryWorkspace.findByAlias(url.searchParams.get('q') || '', identityOwnerId) });
        if (url.pathname === '/api/v1/memory/collections') {
          if (req.method === 'GET') return send(res, 200, { collections: memoryWorkspace.listCollections({ scope: url.searchParams.get('scope') || 'misc', guildId: url.searchParams.get('guildId') || undefined }, identityOwnerId) });
          if (req.method === 'POST') return send(res, 201, { collection: memoryWorkspace.createCollection(await readBody(req), identityOwnerId) });
        }
        const collectionMatch = url.pathname.match(/^\/api\/v1\/memory\/collections\/([a-f0-9-]{36})\/(add|remove)$/i);
        if (collectionMatch && req.method === 'POST') return send(res, 200, { collection: memoryWorkspace.updateCollection(collectionMatch[1], collectionMatch[2], String((await readBody(req)).recordId || ''), identityOwnerId) });
      }
      if (url.pathname === '/api/v1/memory/records' || url.pathname.startsWith('/api/v1/memory/records/')) {
        if (!ownerMemoryClient || !hasScope(clientName, 'memory')) return send(res, 403, { error: 'Memory Workspace operations require the configured owner identity and the memory scope.' });
        if (!memoryWorkspace) return send(res, 503, { error: 'Memory workspace is unavailable.' });
        if (ownerAiClient && req.method !== 'GET' && url.pathname !== '/api/v1/memory/records/export') return send(res, 403, { error: 'AI clients cannot directly modify Memory records; create a proposal for owner review.' });
        if (req.method === 'GET' && url.pathname === '/api/v1/memory/records') {
          const scope = String(url.searchParams.get('scope') || 'misc');
          const guildId = url.searchParams.get('guildId') || undefined;
          const query = String(url.searchParams.get('query') || '').slice(0, 200);
          return send(res, 200, memoryWorkspace.list({ scope, guildId, query, limit: Number(url.searchParams.get('limit') || 50), offset: Number(url.searchParams.get('offset') || 0), status: url.searchParams.get('status') || 'active' }, identityOwnerId));
        }
        if (req.method === 'POST' && url.pathname === '/api/v1/memory/records') {
          const body = await readBody(req);
          return send(res, 201, { record: memoryWorkspace.create(body, identityOwnerId) });
        }
        if (req.method === 'POST' && url.pathname === '/api/v1/memory/records/export') {
          const body = await readBody(req);
          if (!Array.isArray(body.ids) || body.ids.length < 1 || body.ids.length > 100) return send(res, 400, { error: 'Selective export requires 1–100 explicit Memory record IDs.' });
          const records = body.ids.map(id => memoryWorkspace.get(String(id), identityOwnerId));
          if (records.some(record => !record)) return send(res, 404, { error: 'Every exported record must exist in the owner-authorised scope.' });
          return send(res, 200, { format: 'aster-memory-export-v1', exportedAt: new Date().toISOString(), count: records.length, records });
        }
        const recordMatch = url.pathname.match(/^\/api\/v1\/memory\/records\/([A-Za-z0-9_-]{1,100})(?:\/(history|copy|compare|metadata|annotations))?$/);
        if (!recordMatch) return send(res, 404, { error: 'Unknown Memory record route.' });
        const recordId = recordMatch[1], action = recordMatch[2] || null;
        if (req.method === 'GET' && action === null) {
          const record = memoryWorkspace.get(recordId, identityOwnerId);
          return record ? send(res, 200, { record }) : send(res, 404, { error: 'Memory record not found in your authorised scope.' });
        }
        if (req.method === 'GET' && action === 'history') {
          return send(res, 200, { history: memoryWorkspace.history(recordId, identityOwnerId, 50) });
        }
        if (req.method === 'GET' && action === 'metadata') return send(res, 200, { metadata: memoryWorkspace.getMetadata(recordId, identityOwnerId) });
        if (req.method === 'PATCH' && action === 'metadata') return send(res, 200, { metadata: memoryWorkspace.updateMetadata(recordId, await readBody(req), identityOwnerId) });
        if (req.method === 'POST' && action === 'annotations') return send(res, 201, { metadata: memoryWorkspace.addAnnotation(recordId, (await readBody(req)).note, identityOwnerId) });
        if (req.method === 'GET' && action === 'compare') return send(res, 200, { comparison: memoryWorkspace.compare(recordId, Number(url.searchParams.get('revision')), identityOwnerId) });
        if (req.method === 'POST' && action === 'copy') {
          const source = memoryWorkspace.get(recordId, identityOwnerId);
          if (!source) return send(res, 404, { error: 'Memory record not found in your authorised scope.' });
          const body = await readBody(req);
          const copy = memoryWorkspace.create({
            scope: source.scope,
            guildId: source.guildId || undefined,
            title: String(body.title || ('Copy of ' + source.title)).slice(0, 180),
            type: source.type,
            tags: source.tags,
            confidence: source.confidence,
            source: 'owner-memory-copy:' + source.id + ':' + String(source.source || 'unknown').slice(0, 60),
            body: source.body
          }, identityOwnerId);
          return send(res, 201, { record: copy, copiedFrom: source.id });
        }
        if (req.method === 'PATCH' && action === null) {
          const body = await readBody(req);
          const allowed = {};
          for (const key of ['title', 'type', 'tags', 'confidence', 'source', 'body']) if (Object.hasOwn(body, key)) allowed[key] = body[key];
          return send(res, 200, { record: memoryWorkspace.update(recordId, allowed, identityOwnerId) });
        }
        return send(res, 405, { error: 'Unsupported Memory record method.' });
      }
      if (url.pathname.startsWith('/api/v1/convenience/')) {
        if (!ownerCompanion) return send(res, 403, { error: 'Convenience settings require an authenticated owner in Aster Companion.' });
        if (!convenienceKit) return send(res, 503, { error: 'Convenience services are unavailable.' });
        if (req.method === 'GET' && url.pathname === '/api/v1/convenience/aliases') {
          return send(res, 200, { aliases: convenienceKit.listAliases(), execution: 'Aliases can be invoked in the local terminal through the ordinary command dispatcher; Companion UI controls are not yet connected.' });
        }
        if (req.method === 'POST' && url.pathname === '/api/v1/convenience/aliases') {
          const body = await readBody(req);
          return send(res, 201, { alias: convenienceKit.addAlias(body.name, body.command, identityOwnerId), execution: 'stored-and-available-in-local-terminal' });
        }
        const aliasMatch = url.pathname.match(/^\/api\/v1\/convenience\/aliases\/([a-zA-Z0-9_.% -]{1,120})$/);
        if (req.method === 'DELETE' && aliasMatch) {
          return send(res, 200, convenienceKit.removeAlias(decodeURIComponent(aliasMatch[1]), identityOwnerId));
        }
        if (req.method === 'GET' && url.pathname === '/api/v1/convenience/favourites') {
          return send(res, 200, { favourites: convenienceKit.listFavourites() });
        }
        if (req.method === 'POST' && url.pathname === '/api/v1/convenience/favourites') {
          const body = await readBody(req);
          return send(res, 201, convenienceKit.addFavourite(body.command, identityOwnerId));
        }
        if (req.method === 'DELETE' && url.pathname === '/api/v1/convenience/favourites') {
          const body = await readBody(req);
          return send(res, 200, convenienceKit.removeFavourite(body.command, identityOwnerId));
        }
        if (req.method === 'GET' && url.pathname === '/api/v1/convenience/reaction-presets') {
          return send(res, 200, { presets: convenienceKit.listReactionPresets() });
        }
        if (req.method === 'POST' && url.pathname === '/api/v1/convenience/reaction-presets') {
          const body = await readBody(req);
          return send(res, 201, { preset: convenienceKit.addReactionPreset(body.name, body.emojis, identityOwnerId) });
        }
        const presetMatch = url.pathname.match(/^\/api\/v1\/convenience\/reaction-presets\/([a-zA-Z0-9_.% -]{1,120})$/);
        if (req.method === 'DELETE' && presetMatch) {
          return send(res, 200, convenienceKit.removeReactionPreset(decodeURIComponent(presetMatch[1]), identityOwnerId));
        }
        if (req.method === 'GET' && url.pathname === '/api/v1/convenience/history') {
          return send(res, 200, { history: convenienceKit.listHistory({ limit: Number(url.searchParams.get('limit') || 20) }) });
        }
        if (req.method === 'POST' && url.pathname === '/api/v1/convenience/history') {
          const body = await readBody(req);
          return send(res, 201, { entry: convenienceKit.recordCommand(body.command, { status: body.status || 'accepted', source: body.source || 'companion' }) });
        }
        if (req.method === 'GET' && url.pathname === '/api/v1/convenience/examples') {
          const example = convenienceKit.getCommandExample(url.searchParams.get('name'));
          return example ? send(res, 200, { example }) : send(res, 404, { error: 'No example is registered for that command.' });
        }
        if (req.method === 'POST' && url.pathname === '/api/v1/convenience/parse-chain') {
          const body = await readBody(req);
          return send(res, 200, { commands: convenienceKit.parseCommandChain(body.input), execution: 'not-executed' });
        }
        return send(res, 404, { error: 'Unknown convenience endpoint.' });
      }

      if (url.pathname.startsWith('/api/v1/agent/thoughts')) {
        if (!ownerCompanion) return send(res, 403, { error: 'Runtime journals require an authenticated owner in Aster Companion.' });
        if (!agentRuntime) return send(res, 503, { error: 'Agent runtime is unavailable.' });
        if (req.method === 'GET' && url.pathname === '/api/v1/agent/thoughts') {
          return send(res, 200, { archives: agentRuntime.listThoughtArchives({ limit: Number(url.searchParams.get('limit') || 50) }) });
        }
        const archiveMatch = url.pathname.match(/^\/api\/v1\/agent\/thoughts\/(Runtime-[A-Za-z0-9T_.-]+\.md)$/);
        if (req.method === 'GET' && archiveMatch) return send(res, 200, agentRuntime.readThoughtArchive(archiveMatch[1]));
        return send(res, 404, { error: 'Unknown runtime journal route.' });
      }
      if (url.pathname.startsWith('/api/v1/discord/deliveries')) {
        if ((!ownerCompanion && !ownerMemoryClient) || (req.method !== 'GET' && !hasScope(clientName, 'delivery'))) return send(res, 403, { error: 'Discord delivery controls require the configured owner identity and the delivery scope.' });
        if (!deliveryScheduler) return send(res, 503, { error: 'Discord delivery scheduler is unavailable.' });
        if (req.method === 'GET' && url.pathname === '/api/v1/discord/deliveries') {
          return send(res, 200, { deliveries: deliveryScheduler.list({ limit: Number(url.searchParams.get('limit') || 100) }) });
        }
        if (req.method === 'POST' && url.pathname === '/api/v1/discord/deliveries') {
          const proposal = await deliveryScheduler.propose(await readBody(req), { client: clientName, idempotencyKey: req.headers['idempotency-key'] || '' });
          return send(res, 200, { delivery: proposal, approvalRequired: false, executed: ['sent','scheduled','armed-for-restart'].includes(proposal.status) });
        }
        const deliveryMatch = url.pathname.match(/^\/api\/v1\/discord\/deliveries\/([a-f0-9-]{36})(?:\/(approve|cancel|reschedule|resolve))?$/i);
        if (!deliveryMatch) return send(res, 404, { error: 'Unknown Discord delivery route.' });
        const id = deliveryMatch[1], action = deliveryMatch[2] || null;
        if (req.method === 'GET' && !action) {
          const delivery = deliveryScheduler.get(id);
          return delivery ? send(res, 200, { delivery }) : send(res, 404, { error: 'Delivery not found.' });
        }
        if (req.method !== 'POST' || !action) return send(res, 405, { error: 'Use POST to approve, cancel or reschedule a delivery.' });
        const body = await readBody(req);
        if (action === 'approve') {
          const current = deliveryScheduler.get(id);
          const delivery = body.fireNow === true && current && current.status !== 'pending-approval'
            ? await deliveryScheduler.fireNow(id, { actor: identityOwnerId })
            : await deliveryScheduler.approve(id, { actor: identityOwnerId, fireNow: body.fireNow === true });
          return send(res, 200, { delivery, deliveryStatus: delivery.status });
        }
        if (action === 'cancel') return send(res, 200, { delivery: deliveryScheduler.cancel(id, { actor: identityOwnerId }) });
        if (action === 'reschedule') return send(res, 200, { delivery: deliveryScheduler.reschedule(id, body.scheduledAt, { actor: identityOwnerId }) });
        if (action === 'resolve') return send(res, 200, { delivery: deliveryScheduler.resolveUnknown(id, { sent: body.sent, messageId: body.messageId || null, messageUrl: body.messageUrl || null, actor: identityOwnerId }) });
        return send(res, 404, { error: 'Unknown delivery action.' });
      }
      if (url.pathname.startsWith('/api/v1/code/')) {
        if (!(ownerCompanion || ownerAiClient) || !hasScope(clientName, 'code')) return send(res, 403, { error: 'Code workspace access requires the configured owner identity and the code scope.' });
        if (!codeWorkspace) return send(res, 503, { error: 'Code workspace is unavailable.' });
        if (req.method === 'GET' && url.pathname === '/api/v1/code/files') return send(res, 200, { files: codeWorkspace.listFiles() });
        const fileMatch = url.pathname.match(/^\/api\/v1\/code\/files\/([^/]+)$/);
        if (req.method === 'GET' && fileMatch) {
          let name; try { name = decodeURIComponent(fileMatch[1]); } catch { return send(res, 400, { error: 'Invalid file name.' }); }
          return send(res, 200, { file: codeWorkspace.readFile(name) });
        }
        if (req.method === 'GET' && url.pathname === '/api/v1/code/approvals') return send(res, 200, { actions: codeWorkspace.listPending() });
        if (req.method === 'POST' && url.pathname === '/api/v1/code/proposals') {
          const body = await readBody(req);
          const action = codeWorkspace.propose(body, { client: clientName });
          return send(res, 200, { action, approvalRequired: false, executed: action.status === 'completed' });
        }
        return send(res, 404, { error: 'Unknown Code workspace route.' });
      }
      if (url.pathname === '/api/v1/agent/tasks' || url.pathname.startsWith('/api/v1/agent/tasks/')) {
        if (!(ownerCompanion || ownerAiClient)) return send(res, 403, { error: 'Task controls require the authenticated configured owner.' });
        if (!agentRuntime) return send(res, 503, { error: 'Agent runtime is unavailable.' });
        if (req.method === 'GET' && url.pathname === '/api/v1/agent/tasks') {
          return send(res, 200, { tasks: agentRuntime.listTasks({ status: url.searchParams.get('status') || null, limit: Number(url.searchParams.get('limit') || 50), includeSnoozed: url.searchParams.get('includeSnoozed') === 'true' }) });
        }
        if (req.method === 'POST' && url.pathname === '/api/v1/agent/tasks') {
          const body = await readBody(req);
          return send(res, 201, { task: agentRuntime.createTask(body) });
        }
        const taskMatch = url.pathname.match(/^\/api\/v1\/agent\/tasks\/([A-Za-z0-9_-]{1,80})(?:\/(pause|resume|cancel|reflect|package|comments|references|snooze|unsnooze|ownership|handover))?$/);
        if (!taskMatch) return send(res, 404, { error: 'Unknown task route.' });
        const taskId = taskMatch[1], action = taskMatch[2] || null;
        if (req.method === 'GET' && !action) {
          const task = agentRuntime.getTask(taskId);
          return task ? send(res, 200, { task }) : send(res, 404, { error: 'Task not found.' });
        }
        if (req.method === 'PATCH' && !action) {
          const body = await readBody(req);
          return send(res, 200, { task: agentRuntime.updateTaskDetails(taskId, body, { actorId: identityOwnerId }) });
        }
        if (req.method === 'GET' && action === 'package') {
          const task = agentRuntime.getTask(taskId);
          if (!task) return send(res, 404, { error: 'Task not found.' });
          if (!convenienceKit) return send(res, 503, { error: 'Task result packaging is unavailable.' });
          return send(res, 200, { package: convenienceKit.createTaskResultPackage(task, task.references || []) });
        }
        if (req.method !== 'POST' || !action) return send(res, 405, { error: 'Use GET/PATCH for task details or POST for a task control.' });
        const body = await readBody(req);
        if (action === 'comments') return send(res, 201, { task: agentRuntime.addTaskComment(taskId, body.comment, { actorId: identityOwnerId }) });
        if (action === 'references') return send(res, 201, { task: agentRuntime.addTaskReference(taskId, body.reference, { actorId: identityOwnerId }) });
        if (action === 'ownership') return send(res, 200, { task: agentRuntime.assignTaskOwner(taskId, body.owner, { actorId: identityOwnerId, approved: body.approved === true, reason: body.reason || '' }) });
        if (action === 'handover') return send(res, 200, { task: agentRuntime.handoverTask(taskId, body.target, { actorId: identityOwnerId, approved: body.approved === true, reason: body.reason || '' }) });
        if (action === 'snooze') return send(res, 200, { task: agentRuntime.snoozeTask(taskId, body.until, { actorId: identityOwnerId }) });
        if (action === 'unsnooze') return send(res, 200, { task: agentRuntime.snoozeTask(taskId, null, { actorId: identityOwnerId }) });
        if (action === 'pause') return send(res, 200, { task: agentRuntime.transitionTask(taskId, 'paused') });
        if (action === 'cancel') return send(res, 200, { task: agentRuntime.transitionTask(taskId, 'cancelled') });
        if (action === 'resume') return send(res, 200, { task: agentRuntime.resumeTask(taskId, { approved: body.approved === true }) });
        if (action === 'reflect') return send(res, 200, agentRuntime.recordTaskReflection(taskId, body, { actorId: identityOwnerId }));
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/tools') {
        return send(res, 200, { tools: toolRegistry?.list?.() || [], count: toolRegistry?.list?.().length || 0, execution: 'read-only tools only; Discord writes remain Companion-approved proposals' });
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/tools/audit') {
        return send(res, 200, { entries: toolRegistry?.getAudit?.() || [] });
      }
      if (req.method === 'POST' && url.pathname === '/api/v1/tools/execute') {
        if (!toolRegistry) return send(res, 503, { error: 'The local tool registry is unavailable.' });
        const body = await readBody(req);
        const name = String(body.name || '');
        if (!body.input || typeof body.input !== 'object' || Array.isArray(body.input)) return send(res, 400, { error: 'input must be a JSON object.' });
        const result = await toolRegistry.execute(name, body.input, { scope: ownerMemoryClient ? 'owner' : 'read', client: clientName });
        const reference = body.saveReference === true && ownerCompanion && capabilityWorkspace
          ? capabilityWorkspace.saveToolResult({ tool: name, summary: String(JSON.stringify(result.result ?? result) || 'Tool completed.').slice(0, 500), guildId: body.input.guildId || null, source: 'tool-execution:' + clientName }, identityOwnerId)
          : null;
        return send(res, 200, { ...result, ...(reference ? { reference } : {}) });
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/health') {
        return send(res, 200, { ok: true, api: packageInfo.version, gatewayConnected: client.isReady(), uptimeSeconds: Math.floor(process.uptime()) });
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/status') return send(res, 200, status());
      if (req.method === 'GET' && url.pathname === '/api/v1/discord/status') {
        return send(res, 200, { connected: client.isReady(), username: client.user?.tag || null, latencyMs: client.isReady() ? client.ws.ping : null });
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/guilds') return send(res, 200, { guilds: listGuilds() });

      const socialAwarenessMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/social-awareness$/);
      if (req.method === 'GET' && socialAwarenessMatch) {
        const guildId = socialAwarenessMatch[1];
        if (!client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Guild is not available to Aster.' });
        if (!socialAwareness) return send(res, 503, { error: 'Social awareness is unavailable.' });
        return send(res, 200, { ...socialAwareness.getGuildAwareness(guildId, { limit: Number(url.searchParams.get('limit') || 100) }), presenceIntentEnabled: Boolean(config.discordPresenceIntent) });
      }

      const invitesMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/invites$/);
      if (req.method === 'GET' && invitesMatch) {
        const guildId = invitesMatch[1];
        if (!client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Guild is not available to Aster.' });
        const guild = await client.guilds.fetch(guildId);
        const actor = await guild.members.fetch(client.user.id);
        if (!actor.permissions.has('ManageGuild')) return send(res, 403, { error: 'Aster needs Manage Server permission to inspect server invites.' });
        const invites = await guild.invites.fetch();
        return send(res, 200, { guildId, invites: [...invites.values()].slice(0, 100).map(invite => ({
          code: invite.code, channelId: invite.channelId || null, inviterId: invite.inviter?.id || null,
          uses: invite.uses ?? null, maxUses: invite.maxUses ?? null, maxAge: invite.maxAge ?? null,
          temporary: Boolean(invite.temporary), createdAt: invite.createdAt?.toISOString?.() || null,
          expiresAt: invite.expiresAt?.toISOString?.() || null
        })) });
      }

      const webhooksMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/webhooks$/);
      if (req.method === 'GET' && webhooksMatch) {
        const guildId = webhooksMatch[1];
        if (!client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Guild is not available to Aster.' });
        const guild = await client.guilds.fetch(guildId);
        const actor = await guild.members.fetch(client.user.id);
        if (!actor.permissions.has('ManageWebhooks')) return send(res, 403, { error: 'Aster needs Manage Webhooks permission to inspect server webhooks.' });
        const hooks = await guild.fetchWebhooks();
        return send(res, 200, { guildId, webhooks: [...hooks.values()].slice(0, 100).map(hook => ({
          id: hook.id, name: hook.name || null, type: hook.type ?? null, channelId: hook.channelId || null,
          creatorId: hook.owner?.id || hook.applicationId || null, avatarUrl: hook.avatarURL?.() || null
        })) });
      }

      const automodMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/automod-rules$/);
      if (req.method === 'GET' && automodMatch) {
        const guildId = automodMatch[1];
        if (!client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Guild is not available to Aster.' });
        if (typeof discordService.listAutoModerationRules !== 'function') return send(res, 503, { error: 'AutoMod rule listing is unavailable.' });
        return send(res, 200, await discordService.listAutoModerationRules({ guildId }));
      }

      const explorerMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/explorer$/);
      if (req.method === 'GET' && explorerMatch) {
        const result = await guildExplorer(explorerMatch[1]);
        return result ? send(res, 200, result) : send(res, 404, { error: 'Guild is not available to Aster.' });
      }

      const emojiMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/emojis$/);
      if (req.method === 'GET' && emojiMatch) {
        const explorer = await guildExplorer(emojiMatch[1]);
        return explorer ? send(res, 200, { guildId: emojiMatch[1], emojis: explorer.emojis }) : send(res, 404, { error: 'Guild is not available to Aster.' });
      }
      const stickerMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/stickers$/);
      if (req.method === 'GET' && stickerMatch) {
        const explorer = await guildExplorer(stickerMatch[1]);
        return explorer ? send(res, 200, { guildId: stickerMatch[1], stickers: explorer.stickers }) : send(res, 404, { error: 'Guild is not available to Aster.' });
      }
      const permissionPreviewMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/channels\/([0-9]{17,20})\/permission-preview$/);
      if (req.method === 'GET' && permissionPreviewMatch) {
        const guildId = permissionPreviewMatch[1], channelId = permissionPreviewMatch[2];
        if (!client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Guild is not available to Aster.' });
        const action = String(url.searchParams.get('action') || '');
        const result = await discordService.previewChannelPermission({ guildId, channelId, action });
        return send(res, 200, result);
      }
      const channelDetailMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/channels\/([0-9]{17,20})$/);
      if (req.method === 'GET' && channelDetailMatch) {
        const result = await channelDetails(channelDetailMatch[1], channelDetailMatch[2]);
        return result ? send(res, 200, result) : send(res, 404, { error: 'Channel is not in the requested guild Aster has joined or is not visible to Aster.' });
      }
      const singleMessageMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/channels\/([0-9]{17,20})\/messages\/([0-9]{17,20})$/);
      if (req.method === 'GET' && singleMessageMatch) {
        const result = await singleChannelMessage(singleMessageMatch[1], singleMessageMatch[2], singleMessageMatch[3]);
        return result ? send(res, 200, result) : send(res, 404, { error: 'Message is not in the requested guild Aster has joined/channel.' });
      }
      const messagesMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/channels\/([0-9]{17,20})\/messages$/);
      if (req.method === 'GET' && messagesMatch) {
        const limit = Number(url.searchParams.get('limit') || 25);
        const before = url.searchParams.get('before');
        const after = url.searchParams.get('after');
        if (!Number.isInteger(limit) || limit < 1 || limit > 50) return send(res, 400, { error: 'limit must be an integer from 1 to 50.' });
        if (before && !/^[0-9]{17,20}$/.test(before)) return send(res, 400, { error: 'before must be a valid Discord message ID.' });
        if (after && !/^[0-9]{17,20}$/.test(after)) return send(res, 400, { error: 'after must be a valid Discord message ID.' });
        if (before && after) return send(res, 400, { error: 'Use before or after, not both.' });
        const result = await channelMessages(messagesMatch[1], messagesMatch[2], limit, before, after);
        return result ? send(res, 200, result) : send(res, 404, { error: 'Channel is not in the requested guild Aster has joined.' });
      }
      const threadsMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/channels\/([0-9]{17,20})\/threads$/);
      if (req.method === 'GET' && threadsMatch) {
        const result = await channelThreads(threadsMatch[1], threadsMatch[2]);
        return result ? send(res, 200, result) : send(res, 404, { error: 'Channel is not in the requested guild Aster has joined.' });
      }
      const rolesMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/roles$/);
      if (req.method === 'GET' && rolesMatch) {
        const roles = await guildRoles(rolesMatch[1]);
        return roles ? send(res, 200, { guildId: rolesMatch[1], roles }) : send(res, 404, { error: 'Guild is not available to Aster.' });
      }
      const rolePreviewMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/roles\/([0-9]{17,20})\/preview$/);
      if (req.method === 'GET' && rolePreviewMatch) {
        const result = await discordService.previewRoleHierarchy({ guildId: rolePreviewMatch[1], roleId: rolePreviewMatch[2] });
        return send(res, 200, result);
      }
      const memberMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/members\/([0-9]{17,20})$/);
      if (req.method === 'GET' && memberMatch) {
        const member = await guildMember(memberMatch[1], memberMatch[2]);
        return member ? send(res, 200, member) : send(res, 404, { error: 'Guild is not available to Aster.' });
      }
      const permissionsMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/channels\/([0-9]{17,20})\/permissions$/);
      if (req.method === 'GET' && permissionsMatch) {
        const memberId = url.searchParams.get('memberId');
        if (memberId && !/^[0-9]{17,20}$/.test(memberId)) return send(res, 400, { error: 'memberId must be a valid Discord ID.' });
        const result = await channelPermissions(permissionsMatch[1], permissionsMatch[2], memberId);
        return result ? send(res, 200, result) : send(res, 404, { error: 'Channel is not in the requested guild Aster has joined.' });
      }
      if (url.pathname === '/api/v1/memory/maintenance' || url.pathname === '/api/v1/memory/timeline') {
        if (!ownerMemoryClient) return send(res, 403, { error: 'Memory maintenance requires the configured owner identity.' });
        if (!memoryMaintenance) return send(res, 503, { error: 'Memory maintenance is unavailable.' });
        if (req.method === 'GET' && url.pathname === '/api/v1/memory/maintenance') {
          const guildId = url.searchParams.get('guildId') || null;
          if (guildId && !client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Guild is not available to Aster.' });
          return send(res, 200, memoryMaintenance.report({ guildId }, identityOwnerId));
        }
        if (req.method === 'GET' && url.pathname === '/api/v1/memory/timeline') {
          const recordId = String(url.searchParams.get('recordId') || '');
          if (!recordId) return send(res, 400, { error: 'recordId is required.' });
          return send(res, 200, memoryMaintenance.timeline(recordId, identityOwnerId, Number(url.searchParams.get('limit') || 50)));
        }
        return send(res, 404, { error: 'Unknown Memory maintenance route.' });
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/memory/status') return send(res, 200, memoryStore?.getStatus?.() || { enabled: false });
      if (req.method === 'GET' && url.pathname === '/api/v1/memory/intelligence/status') return send(res, 200, memoryIntelligence?.getStatus?.() || { enabled: false });
      if (req.method === 'GET' && url.pathname === '/api/v1/memory/verify') {
        if (!ownerMemoryClient) return send(res, 403, { error: 'Memory integrity reports require the configured owner identity.' });
        if (!memoryStore?.verifyIntegrity) return send(res, 503, { error: 'Memory integrity verification is unavailable.' });
        return send(res, 200, memoryStore.verifyIntegrity());
      }
      if (req.method === 'POST' && url.pathname === '/api/v1/memory/optimize') {
        const ownerId = String(config.ownerUserIds?.[0] || '');
        if (!(ownerCompanion || ownerAiClient) || !/^\d{17,20}$/.test(ownerId) || !config.ownerUserIds?.includes(ownerId)) {
          return send(res, 403, { error: 'Memory maintenance requires the configured owner identity.' });
        }
        if (!memoryStore?.optimize) return send(res, 503, { error: 'Memory optimization is unavailable.' });
        await readBody(req);
        return send(res, 200, memoryStore.optimize());
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/memory/search') {
        if (!memoryStore) return send(res, 503, { error: 'Memory is unavailable.' });
        const guildId = url.searchParams.get('guildId');
        const query = url.searchParams.get('q') || '';
        if (!guildId || !client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Guild is not available to Aster.' });
        return send(res, 200, { guildId, results: memoryStore.search(query, { scope: 'server', guildId }) });
      }
      const memoryEventsMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/memory\/events$/);
      if (req.method === 'GET' && memoryEventsMatch) {
        const guildId = memoryEventsMatch[1];
        if (!client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Guild is not available to Aster.' });
        return send(res, 200, { guildId, events: memoryStore?.getEventHistory?.({ guildId, type: url.searchParams.get('type'), limit: Number(url.searchParams.get('limit') || 100), before: url.searchParams.get('before') }) || [] });
      }
      const memoryTimelineMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/memory\/timeline$/);
      if (req.method === 'GET' && memoryTimelineMatch) {
        const guildId = memoryTimelineMatch[1];
        if (!client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Guild is not available to Aster.' });
        if (!historian) return send(res, 503, { error: 'Historian timeline is unavailable.' });
        const channelId = url.searchParams.get('channelId');
        const options = { guildId, channelId, after: url.searchParams.get('after'), before: url.searchParams.get('before'), limit: Number(url.searchParams.get('limit') || 100), direction: url.searchParams.get('direction') || 'desc' };
        if (url.searchParams.get('includeLive') === 'true') {
          if (!channelId) return send(res, 400, { error: 'channelId is required for live history reconciliation.' });
          const channel = await client.channels.fetch(channelId);
          if (!channel || String(channel.guildId) !== guildId || !channel.messages) return send(res, 404, { error: 'Channel is not in the requested server Aster has joined or does not support message history.' });
          const permissions = channel.permissionsFor?.(client.user);
          if (!permissions?.has('ViewChannel') || !permissions?.has('ReadMessageHistory')) return send(res, 403, { error: 'Aster needs View Channel and Read Message History to reconcile live history.' });
          const live = await channel.messages.fetch({ limit: 100 });
          const liveMessages = [...live.values()].map(message => ({
            id: message.id, channelId: message.channelId, content: String(message.content || ''),
            createdAt: message.createdAt, editedAt: message.editedAt,
            author: message.author ? { id: message.author.id, username: message.author.username, bot: message.author.bot } : null,
            attachments: [...(message.attachments?.values?.() || [])].map(file => ({ id: file.id, name: file.name, url: file.url, size: file.size, contentType: file.contentType || null })),
            embeds: (message.embeds || []).map(embed => embed.toJSON()),
            reference: message.reference ? { messageId: message.reference.messageId, channelId: message.reference.channelId, guildId: message.reference.guildId } : null
          }));
          return send(res, 200, historian.reconcile({ guildId, channelId, liveMessages, after: options.after, before: options.before, limit: options.limit }));
        }
        return send(res, 200, historian.timeline(options));
      }
      const memoryExportMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/memory\/export$/);
      if (req.method === 'GET' && memoryExportMatch) {
        const guildId = memoryExportMatch[1];
        if (!client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Guild is not available to Aster.' });
        if (!historian) return send(res, 503, { error: 'Historian export is unavailable.' });
        return send(res, 200, historian.exportTimeline({ guildId, channelId: url.searchParams.get('channelId'), format: url.searchParams.get('format') || 'json', limit: Number(url.searchParams.get('limit') || 200) }));
      }
      const memoryCoverageMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/memory\/coverage$/);
      if (req.method === 'GET' && memoryCoverageMatch) {
        const guildId = memoryCoverageMatch[1];
        if (!client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Guild is not available to Aster.' });
        if (!historian) return send(res, 503, { error: 'Historian coverage is unavailable.' });
        return send(res, 200, historian.coverage({ guildId }));
      }
      const memoryMessageSearchMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/memory\/messages\/search$/);
      if (req.method === 'GET' && memoryMessageSearchMatch) {
        const guildId = memoryMessageSearchMatch[1];
        if (!client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Guild is not available to Aster.' });
        const channelId = url.searchParams.get('channelId');
        const query = String(url.searchParams.get('q') || '').trim();
        const archived = memoryStore?.searchMessages?.({ guildId, channelId, query, limit: Number(url.searchParams.get('limit') || 100) }) || [];
        if (url.searchParams.get('includeLive') !== 'true') return send(res, 200, { guildId, results: archived, sources: ['archive'] });
        if (!channelId) return send(res, 400, { error: 'channelId is required for live message search.' });
        const channel = await client.channels.fetch(channelId);
        if (!channel || String(channel.guildId) !== guildId || !channel.messages) return send(res, 404, { error: 'Channel is not in the requested server Aster has joined or does not support message history.' });
        const permissions = channel.permissionsFor?.(client.user);
        if (!permissions?.has('ViewChannel') || !permissions?.has('ReadMessageHistory')) return send(res, 403, { error: 'Aster needs View Channel and Read Message History to search live messages.' });
        const live = await channel.messages.fetch({ limit: 100 });
        const needle = query.toLowerCase();
        const liveResults = [...live.values()].filter(message => String(message.content || '').toLowerCase().includes(needle)).map(message => ({
          messageId: message.id, channelId: message.channelId, content: String(message.content || ''),
          author: message.author ? { id: message.author.id, username: message.author.username, bot: message.author.bot } : null,
          createdAt: message.createdAt?.toISOString?.() || null, editedAt: message.editedAt?.toISOString?.() || null,
          url: message.url || null, source: 'discord-live'
        }));
        const seen = new Set();
        const results = [...archived.map(item => ({ ...item, source: 'archive' })), ...liveResults]
          .filter(item => { const id = String(item.messageId || item.id || ''); if (seen.has(id)) return false; seen.add(id); return true; })
          .sort((a, b) => Date.parse(b.createdAt || b.recordedAt || 0) - Date.parse(a.createdAt || a.recordedAt || 0))
          .slice(0, Math.max(1, Math.min(100, Number(url.searchParams.get('limit') || 100))));
        return send(res, 200, { guildId, channelId, results, sources: ['archive', 'discord-live'], liveFetched: live.size, coverageNote: 'Search combines all indexed archived matches with matches from the latest 100 live Discord messages. It is not a complete server-wide Discord search.' });
      }
      const memoryMessagesMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/memory\/messages$/);
      if (req.method === 'GET' && memoryMessagesMatch) {
        const guildId = memoryMessagesMatch[1];
        if (!client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Guild is not available to Aster.' });
        return send(res, 200, { guildId, messages: memoryStore?.getMessageHistory?.({ guildId, channelId: url.searchParams.get('channelId'), messageId: url.searchParams.get('messageId'), limit: Number(url.searchParams.get('limit') || 100) }) || [] });
      }
      const memorySnapshotMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})\/memory\/snapshot$/);
      if (req.method === 'GET' && memorySnapshotMatch) {
        const guildId = memorySnapshotMatch[1];
        if (!client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Guild is not available to Aster.' });
        return send(res, 200, { snapshot: memoryStore?.getSnapshot?.(guildId) || null });
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/activity') return send(res, 200, activitySummary());
      if (req.method === 'GET' && url.pathname === '/api/v1/capabilities') {
        return send(res, 200, {
          version: packageInfo.version, transports: ['rest', 'mcp-stdio', 'muse-mcp-http-8790 (' + listMuseTools().length + ' tools, paired-guild locked)'],
          reads: ['health', 'status', 'memory-status', 'memory-search', 'server-event-history', 'server-message-archive', 'server-snapshots', 'discord-status', 'guilds', 'guild-explorer', 'channels', 'channel-details', 'roles', 'emojis', 'stickers', 'channel-permissions', 'guild-member-by-id', 'enriched-message-history', 'single-message', 'active-threads', 'social-awareness', 'server-invites', 'server-webhooks', 'automod-rules', 'activity', 'capabilities'],
          toolRegistry: toolRegistry?.list?.().map(item => ({ name: item.name, risk: item.risk, category: item.category })) || [],
          toolRegistryNote: 'Local utility registry executed via aster_execute_tool/aster_execute_read_tool; distinct from the ' + listMuseTools().length + ' Muse bridge tools in transports.',
          memberListing: false, memberListingReason: 'Bulk member listing requires the privileged Server Members Intent, which Aster does not enable.',
          writes: ['direct-message-send', 'rich-embeds', 'reply', 'add-reaction', 'create-thread', 'create-forum-post', 'edit-own-message', 'delete-own-message', 'timeout-up-to-5-minutes', 'memory-historian-writes', 'code-workspace-files', 'deliveries', 'agent-tasks', 'identity', 'visibility', 'action-preview', 'tool-registry-execute', 'muse-bridge-status', 'agent-chat'],
          ownerAuthority: ['member-moderation', 'server-structure', 'role-and-permission-administration'],
          writeMode: 'authority-scoped-execution: propose=routine-writes-only; moderation/structure/memory/code/delivery-require-their-own-credential-scope-plus-live-discord-permissions; no-self-approval-or-self-generated-confirmations; code-execution-and-wider-phone-access-disabled',
          deferred: ['create-delete-discord-guilds (not supported by Discord bots)', 'bulk-member-listing', 'arbitrary-shell', 'general-filesystem-access', 'all-code-execution-local-and-remote-disabled']
        });
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/actions/pending') return send(res, 200, { actions: [...broker.listPending(), ...(ownerCompanion ? (codeWorkspace?.listPending?.() || []) : [])].sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || ''))) });
      if (req.method === 'GET' && url.pathname === '/api/v1/actions/audit') return send(res, 200, { entries: broker.getAudit() });

      const guildMatch = url.pathname.match(/^\/api\/v1\/guilds\/([0-9]{17,20})(?:\/(channels))?$/);
      if (req.method === 'GET' && guildMatch) {
        const guildId = guildMatch[1];
        if (!client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Guild not found or Aster has not joined it.' });
        if (guildMatch[2] === 'channels') {
          const channels = await guildChannels(guildId);
          return send(res, 200, { guildId, channels: channels || [] });
        }
        const guild = await client.guilds.fetch(guildId);
        return send(res, 200, { id: guild.id, name: guild.name, memberCount: guild.memberCount, description: guild.description || null });
      }

      if (req.method === 'POST' && url.pathname === '/api/v1/discord/actions') {
        const body = await readBody(req);
        const type = String(body.type || '');
        const input = body.input && typeof body.input === 'object' && !Array.isArray(body.input) ? body.input : {};
        const channelGuildId = input.channelId ? client.channels.cache?.get(String(input.channelId))?.guildId : null;
        const targetGuildId = String(input.guildId || channelGuildId || '');
        if (targetGuildId && !client.guilds.cache.has(targetGuildId)) return send(res, 404, { error: 'Aster has not joined this server.' });
        let result;
        if (type === 'send_message') result = await discordService.sendMessage({ ...input, payload: { content: input.content, embeds: input.embeds } });
        else if (type === 'reply_to_message') result = await discordService.sendMessage({ ...input, payload: { content: input.content, embeds: input.embeds }, replyToMessageId: input.messageId });
        else if (type === 'add_reaction') result = await discordService.addReaction(input);
        else if (type === 'edit_own_message') result = await discordService.editOwnMessage(input);
        else if (type === 'delete_own_message') result = await discordService.deleteOwnMessage(input);
        else if (type === 'create_thread') result = await discordService.createThread(input);
        else if (type === 'create_forum_post') result = await discordService.createForumPost(input);
        else if (type === 'timeout_member') {
          if (!hasScope(clientName, 'moderation')) return send(res, 403, { error: 'Member timeouts require the moderation scope; a generic propose credential cannot execute moderation.' });
          const duration = Number(input.durationSeconds);
          if (!Number.isInteger(duration) || duration < 1 || duration > 300) return send(res, 400, { error: 'Direct timeouts are limited to 1–300 seconds; longer timeouts require configured owner authority, without an approval prompt.' });
          result = await discordService.timeoutMember(input);
        }
        else return send(res, 400, { error: 'This Discord action is not available for direct execution.' });
        const safeResult = {
          id: result?.id || result?.messageId || result?.threadId || result?.channelId || result?.roleId || result?.memberId || null,
          messageId: result?.messageId || result?.id || null,
          channelId: result?.channelId || result?.channel?.id || input.channelId || null,
          guildId: result?.guildId || result?.guild?.id || input.guildId || null,
          name: result?.name || null,
          emoji: result?.emoji || null,
          durationSeconds: result?.durationSeconds || null,
          timeoutUntil: result?.timeoutUntil || null
        };
        eventEngine?.publish?.({ source: 'agent', category: 'diagnostic', severity: 'info', title: 'Aster completed a Discord action', body: type.replaceAll('_', ' ') + ' completed in a server Aster has joined.', notify: false, dedupeKey: 'agent-write:' + type + ':' + String(safeResult.messageId || safeResult.id || Date.now()) });
        return send(res, 200, { executed: true, type, result: safeResult });
      }
      if (req.method === 'POST' && url.pathname === '/api/v1/actions/access-control') {
        return send(res, 410, { error: 'Allowed Users and Allowed Servers have been retired. Any member may interact with Aster in servers it has joined.' });
      }
      if (req.method === 'POST' && url.pathname === '/api/v1/actions/structure') {
        if (!hasScope(clientName, 'structure')) return send(res, 403, { error: 'Server structure changes require the structure scope; a generic propose credential cannot execute them.' });
        const body = await readBody(req);
        const guildId = String(body.input?.guildId || '');
        if (!client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Aster has not joined this server.' });
        const proposal = broker.propose({ client: clientName, type: 'structure_change', input: body.input || {}, idempotencyKey: req.headers['idempotency-key'] || '' });
        const execution = await executeAutonomously(proposal, clientName);
        return send(res, 200, { action: proposal, execution, approvalRequired: false });
      }
      if (req.method === 'POST' && url.pathname === '/api/v1/actions/moderation') {
        if (!hasScope(clientName, 'moderation')) return send(res, 403, { error: 'Moderation actions require the moderation scope; a generic propose credential cannot execute them.' });
        const body = await readBody(req);
        const type = String(body.type || '');
        const guildId = String(body.input?.guildId || '');
        if (!client.guilds.cache.has(guildId)) return send(res, 404, { error: 'Aster has not joined this server.' });
        if (!['timeout_member', 'ban_member', 'kick_member', 'unban_member', 'clear_timeout_member', 'purge_messages', 'set_member_nickname', 'member_role_change', 'voice_member_action', 'thread_moderation', 'automod_rule_change', 'prune_members'].includes(type)) return send(res, 400, { error: 'Unsupported moderation proposal.' });
        const proposal = broker.propose({ client: clientName, type, input: body.input || {}, idempotencyKey: req.headers['idempotency-key'] || '' });
        const execution = await executeAutonomously(proposal, clientName);
        return send(res, 200, { action: proposal, execution, approvalRequired: false });
      }
      if (req.method === 'POST' && url.pathname.startsWith('/api/v1/actions/')) {
        const body = await readBody(req);
        let type, input;
        if (url.pathname === '/api/v1/actions/messages') {
          type = 'send_message'; input = body;
        } else if (url.pathname === '/api/v1/actions/reactions') {
          type = 'add_reaction'; input = body;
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
              const codeAction = codeWorkspace?.listPending?.().find(item => item.id === approveMatch[1]);
              if (codeAction) return send(res, 409, { error: 'Code execution and approval are disabled. Code files can be edited autonomously but never run.' });
              const result = codeAction
                ? await codeWorkspace.approve(approveMatch[1], { actor: clientName, confirmation: String(body.confirmation || '') })
                : await broker.approve(approveMatch[1], { actor: clientName, confirmation: String(body.confirmation || '') });
              const resumedTaskIds = result?.status === 'completed' ? await agentTaskExecutor?.resolveApproval?.(approveMatch[1]) || [] : [];
              return send(res, 200, { ...result, resumedTaskIds });
            }
            const codeAction = codeWorkspace?.listPending?.().find(item => item.id === approveMatch[1]);
            if (codeAction && !ownerCompanion) return send(res, 403, { error: 'Code approvals require the authenticated configured owner in Aster Companion.' });
            const result = codeAction ? codeWorkspace.reject(approveMatch[1], { actor: clientName }) : broker.reject(approveMatch[1], { actor: clientName });
            const pausedTasks = agentTaskExecutor?.rejectApproval?.(approveMatch[1]) || [];
            for (const task of pausedTasks) for (const pendingId of task.cancelApprovalIds) {
              try {
                const pendingCode = codeWorkspace?.listPending?.().some(item => item.id === pendingId);
                if (pendingCode) codeWorkspace.reject(pendingId, { actor: clientName });
                else broker.reject(pendingId, { actor: clientName });
              } catch {}
            }
            return send(res, 200, { ...result, pausedTaskIds: pausedTasks.map(item => item.taskId) });
          } else return send(res, 404, { error: 'Unknown action route.' });
        }
        const proposal = broker.propose({ client: clientName, type, input: await attachTargetName(input), idempotencyKey: req.headers['idempotency-key'] });
        const execution = await executeAutonomously(proposal, clientName);
        return send(res, 200, { action: proposal, execution, approvalRequired: false });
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
        const execution = await executeAutonomously(proposal, clientName);
        return send(res, 200, { action: proposal, execution, approvalRequired: false });
      }

      return send(res, 404, { error: 'Unknown API route.' });
    } catch (error) {
      const message = String(error?.message || 'Request failed').slice(0, 240);
      const upstreamStatus = Number(error?.status ?? error?.httpStatus ?? error?.rawError?.status ?? 0);
      const retryAfterSeconds = Number(error?.retryAfter ?? error?.rawError?.retry_after ?? 0);
      const statusCode = upstreamStatus === 429 ? 429
        : upstreamStatus >= 500 ? 502
          : upstreamStatus === 403 ? 403
            : upstreamStatus === 404 ? 404
              : /no longer pending|expired/.test(message) ? 409
                : /exceeds 16 KB/.test(message) ? 413
                  : /needs View Channel|cannot view|permission/.test(message) ? 403
                    : /Aster has not joined|not found|unavailable|Unknown Member/.test(message) ? 404
                      : error?.name === 'TypeError' ? 502 : 400;
      return send(res, statusCode, {
        error: upstreamStatus === 429 ? 'Discord rate limit reached. Retry shortly.' : message,
        ...(statusCode === 429 && Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
          ? { retryAfterSeconds: Math.min(retryAfterSeconds, 3600) } : {})
      });
    }
  });

  server.requestTimeout = 55000;
  server.headersTimeout = 12000;
  server.keepAliveTimeout = 5000;
  server.on('error', (error) => console.error('Aster API server error:', redactErrorMessage(error)));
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
    close() { autonomousConversationRunner.close(); deliveryScheduler?.close?.(); requestLimiter.close(); if (server.listening) { server.close(); server.closeAllConnections?.(); } },
    broker,
    museBridge,
    museGateway,
    panicStop: panic
  });
}

module.exports = { startApiServer };