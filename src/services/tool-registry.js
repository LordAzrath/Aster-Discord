'use strict';

const { formatDiscordTimestamp, parseDiscordMessageLink, formatMention } = require('./convenience-kit');

const SNOWFLAKE = /^\d{17,20}$/;
const TOOL_ID = /^[a-z][a-z0-9_.-]{1,79}$/;

function validateInput(schema, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Tool input must be an object.');
  const allowed = new Set(Object.keys(schema.properties));
  for (const key of Object.keys(input)) if (!allowed.has(key)) throw new Error('Unknown tool input field: ' + key);
  for (const key of schema.required || []) if (input[key] === undefined || input[key] === null) throw new Error('Missing required tool input: ' + key);
  const clean = {};
  for (const [key, rule] of Object.entries(schema.properties)) {
    const value = input[key];
    if (value === undefined) continue;
    if (rule.type === 'string') {
      if (typeof value !== 'string' || value.length < (rule.minLength || 0) || value.length > rule.maxLength) throw new Error(key + ' must be a string within its length limit.');
      if (rule.pattern && !rule.pattern.test(value)) throw new Error(key + ' has an invalid format.');
      clean[key] = value.trim();
    } else if (rule.type === 'snowflake') {
      if (typeof value !== 'string' || !SNOWFLAKE.test(value)) throw new Error(key + ' must be a valid Discord ID.');
      clean[key] = value;
    } else if (rule.type === 'integer') {
      if (!Number.isInteger(value) || value < rule.minimum || value > rule.maximum) throw new Error(key + ' must be an integer within its allowed range.');
      clean[key] = value;
    } else if (rule.type === 'string-array') {
      if (!Array.isArray(value) || value.length > rule.maxItems || value.some(item => typeof item !== 'string' || item.length > 80)) throw new Error(key + ' must be a bounded list of strings.');
      clean[key] = [...new Set(value.map(item => item.trim()).filter(Boolean))];
    }
  }
  return clean;
}

function createToolRegistry({ memoryStore, historian = null, client = null, allowedGuildIds = [], codeWorkspace = null, deliveryScheduler = null, now = () => new Date() } = {}) {
  const tools = new Map();
  const audit = [];
  const guilds = new Set(allowedGuildIds.map(String));
  const assertJoinedGuild = (guildId) => {
    const id = String(guildId || '');
    if (client?.guilds?.cache) {
      if (!client.guilds.cache.has(id)) { const error = new Error('Aster has not joined this server.'); error.status = 404; throw error; }
    } else if (!guilds.has(id)) { const error = new Error('Aster has not joined this server.'); error.status = 404; throw error; }
  };

  register({ name: 'utility.discord_timestamp', category: 'utility', risk: 'read-only', description: 'Format a date or Unix millisecond timestamp as a Discord timestamp tag.', schema: { required: ['value'], properties: { value: { type: 'string', minLength: 1, maxLength: 40 }, style: { type: 'string', minLength: 1, maxLength: 1, pattern: /^[tTdDfFR]$/ } } }, handler: args => ({ timestamp: formatDiscordTimestamp(args.value, args.style || 'f') }) });
  register({ name: 'utility.discord_mention', category: 'utility', risk: 'read-only', description: 'Format a validated Discord user, role or channel mention without pinging anyone.', schema: { required: ['kind', 'id'], properties: { kind: { type: 'string', minLength: 1, maxLength: 8, pattern: /^(user|role|channel)$/ }, id: { type: 'snowflake' } } }, handler: args => ({ mention: formatMention(args.kind, args.id), allowedMentions: { parse: [] } }) });
  register({ name: 'utility.discord_message_link', category: 'utility', risk: 'read-only', description: 'Parse a Discord message URL into server, channel and message IDs. Does not fetch or expose message content.', schema: { required: ['url'], properties: { url: { type: 'string', minLength: 20, maxLength: 500 } } }, handler: args => parseDiscordMessageLink(args.url) });

  function register(definition) {
    if (!definition || !TOOL_ID.test(definition.name || '') || tools.has(definition.name)) throw new Error('Tool name is invalid or already registered.');
    if (!definition.schema || typeof definition.handler !== 'function') throw new Error('A tool requires an input schema and handler.');
    if (definition.risk !== 'read-only' && definition.risk !== 'proposal') throw new Error('Only read-only or approval-proposal tools may be registered.');
    const tool = Object.freeze({
      name: definition.name,
      description: String(definition.description || '').slice(0, 500),
      category: String(definition.category || 'general').slice(0, 40),
      risk: definition.risk,
      requiredScope: definition.requiredScope || (definition.risk === 'read-only' ? 'read' : 'propose'),
      schema: Object.freeze({ required: [...(definition.schema.required || [])], properties: Object.freeze({ ...definition.schema.properties }) }),
      handler: definition.handler
    });
    tools.set(tool.name, tool);
    return publicTool(tool);
  }

  function publicTool(tool) {
    return {
      name: tool.name, description: tool.description, category: tool.category,
      risk: tool.risk, requiredScope: tool.requiredScope,
      inputSchema: {
        type: 'object', additionalProperties: false, required: [...tool.schema.required],
        properties: Object.fromEntries(Object.entries(tool.schema.properties).map(([key, value]) => {
          const schema = value.type === 'snowflake' ? { type: 'string', pattern: SNOWFLAKE.source }
            : value.type === 'string-array' ? { type: 'array', items: { type: 'string', maxLength: 80 }, maxItems: value.maxItems }
              : { ...value };
          delete schema.handler;
          delete schema.pattern;
          if (value.type === 'string' && value.pattern) schema.pattern = value.pattern.source;
          return [key, schema];
        }))
      }
    };
  }

  function list({ risk = null, category = null } = {}) {
    return [...tools.values()].filter(tool => (!risk || tool.risk === risk) && (!category || tool.category === category)).map(publicTool);
  }

  function describe(name) {
    const tool = tools.get(String(name || ''));
    return tool ? publicTool(tool) : null;
  }

  async function execute(name, input, context = {}) {
    const tool = tools.get(String(name || ''));
    if (!tool) throw new Error('Unknown tool. Unregistered tools fail closed.');
    if (context.scope !== tool.requiredScope && !(tool.requiredScope === 'read' && ['owner','propose'].includes(context.scope))) {
      throw new Error('The calling credential does not have the required tool scope.');
    }
    const args = validateInput(tool.schema, input);
    // Cross-server confinement (item 4): when the caller supplies a guild
    // context (a member speaking in one server), tool arguments may not
    // target a different guild, and a channel argument must resolve to that
    // guild server-side. Owner context (scope 'owner') is exempt.
    if (context.guildId && context.scope !== 'owner') {
      if (args.guildId && String(args.guildId) !== String(context.guildId)) {
        throw new Error('This request cannot access a different Discord server.');
      }
      if (args.channelId) {
        const channelGuildId = client?.channels?.cache?.get(String(args.channelId))?.guildId || null;
        if (String(channelGuildId || '') !== String(context.guildId)) {
          throw new Error('This request cannot access a different Discord server.');
        }
      }
    }
    if (!context.guildId && context.scope !== 'owner' && context.client === 'aster-agent' && (args.guildId || args.channelId)) {
      throw new Error('This request cannot access a Discord server from a direct message.');
    }
    const result = await tool.handler(args, context);
    const entry = { tool: tool.name, client: String(context.client || 'unknown').slice(0, 60), status: 'completed', at: now().toISOString() };
    audit.push(entry);
    if (audit.length > 200) audit.shift();
    return { tool: tool.name, risk: tool.risk, result };
  }

  if (memoryStore) {
    register({
      name: 'memory.search', category: 'memory', risk: 'read-only',
      description: 'Search curated Memory records in one server Aster has joined. Results are ranked and include provenance metadata.',
      schema: { required: ['guildId', 'query'], properties: { guildId: { type: 'snowflake' }, query: { type: 'string', minLength: 1, maxLength: 200 }, type: { type: 'string', maxLength: 60 }, tags: { type: 'string-array', maxItems: 10 }, limit: { type: 'integer', minimum: 1, maximum: 50 } } },
      handler: (args) => { assertJoinedGuild(args.guildId); return { guildId: args.guildId, results: memoryStore.search(args.query, { scope: 'server', guildId: args.guildId, type: args.type, tags: args.tags, limit: args.limit || 20 }) }; }
    });
    register({
      name: 'memory.get', category: 'memory', risk: 'read-only',
      description: 'Retrieve one curated Memory record only when it belongs to the supplied server Aster has joined.',
      schema: { required: ['guildId', 'id'], properties: { guildId: { type: 'snowflake' }, id: { type: 'string', minLength: 1, maxLength: 128, pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/ } } },
      handler: (args) => {
        assertJoinedGuild(args.guildId);
        const record = memoryStore.getRecord(args.id, { guildId: args.guildId });
        if (!record || record.scope !== 'server' || record.guildId !== args.guildId) throw new Error('Memory record was not found in the requested server scope.');
        return record;
      }
    });
    register({
      name: 'memory.status', category: 'memory', risk: 'read-only',
      description: 'Read aggregate Memory status without exposing the local filesystem path.',
      schema: { required: [], properties: {} },
      handler: () => { const { root, ...status } = memoryStore.getStatus(); return status; }
    });
    register({
      name: 'memory.verify', category: 'memory', risk: 'read-only',
      description: 'Run SQLite integrity checks and report search-index capability without exposing database paths.',
      schema: { required: [], properties: {} },
      handler: () => memoryStore.verifyIntegrity()
    });
    register({
      name: 'memory.history', category: 'memory', risk: 'read-only',
      description: 'Read bounded revision history for one curated record in the requested server Aster has joined.',
      schema: { required: ['guildId', 'id'], properties: { guildId: { type: 'snowflake' }, id: { type: 'string', minLength: 1, maxLength: 128, pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/ }, limit: { type: 'integer', minimum: 1, maximum: 50 } } },
      handler: args => {
        assertJoinedGuild(args.guildId);
        const record = memoryStore.getRecord(args.id, { guildId: args.guildId });
        if (!record || record.scope !== 'server' || record.guildId !== args.guildId) throw new Error('Memory record was not found in the requested server scope.');
        return { guildId: args.guildId, recordId: args.id, revisions: memoryStore.getRecordHistory(args.id, args.limit || 20).filter(item => item.scope === 'server' && item.guildId === args.guildId) };
      }
    });
    register({
      name: 'memory.events', category: 'historian', risk: 'read-only',
      description: 'Read bounded event history for one server, optionally filtered by event type or time.',
      schema: { required: ['guildId'], properties: { guildId: { type: 'snowflake' }, type: { type: 'string', maxLength: 80 }, before: { type: 'string', maxLength: 40 }, limit: { type: 'integer', minimum: 1, maximum: 100 } } },
      handler: args => { assertJoinedGuild(args.guildId); return { guildId: args.guildId, events: memoryStore.getEventHistory({ guildId: args.guildId, type: args.type, before: args.before, limit: args.limit || 50 }) }; }
    });
    if (historian) {
      register({ name: 'memory.timeline', category: 'historian', risk: 'read-only', description: 'Read merged time-ordered message revisions and server events from one server Aster has joined.', schema: { required: ['guildId'], properties: { guildId: { type: 'snowflake' }, channelId: { type: 'snowflake' }, after: { type: 'string', maxLength: 40 }, before: { type: 'string', maxLength: 40 }, direction: { type: 'string', enum: ['asc', 'desc'] }, limit: { type: 'integer', minimum: 1, maximum: 200 } } }, handler: args => { assertJoinedGuild(args.guildId); return historian.timeline(args); } });
      register({ name: 'memory.coverage', category: 'historian', risk: 'read-only', description: 'Read actual Historian capture counts and documented capture limitations for one server Aster has joined.', schema: { required: ['guildId'], properties: { guildId: { type: 'snowflake' } } }, handler: args => { assertJoinedGuild(args.guildId); return historian.coverage(args); } });
      if (client) register({
        name: 'memory.timeline.reconcile', category: 'historian', risk: 'read-only',
        description: 'Merge archived captures with up to 100 latest live Discord messages from one channel in a server Aster has joined, deduplicate by message ID and report Gateway interruption gaps. Requires View Channel and Read Message History.',
        schema: { required: ['guildId', 'channelId'], properties: { guildId: { type: 'snowflake' }, channelId: { type: 'snowflake' }, after: { type: 'string', maxLength: 40 }, before: { type: 'string', maxLength: 40 }, limit: { type: 'integer', minimum: 1, maximum: 200 } } },
        handler: async args => {
          if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
          assertJoinedGuild(args.guildId);
          const channel = await client.channels.fetch(args.channelId);
          if (!channel || String(channel.guildId) !== args.guildId || !channel.messages) throw new Error('Channel is not in the requested server or does not support message history.');
          const permissions = channel.permissionsFor?.(client.user);
          if (!permissions?.has('ViewChannel') || !permissions?.has('ReadMessageHistory')) throw new Error('Aster needs View Channel and Read Message History to reconcile live history.');
          const collection = await channel.messages.fetch({ limit: 100 });
          const liveMessages = [...collection.values()].map(message => ({
            id: message.id, channelId: message.channelId, content: String(message.content || ''),
            createdAt: message.createdAt, editedAt: message.editedAt,
            author: message.author ? { id: message.author.id, username: message.author.username, bot: message.author.bot } : null,
            attachments: [...(message.attachments?.values?.() || [])].map(file => ({ id: file.id, name: file.name, url: file.url, size: file.size, contentType: file.contentType || null })),
            embeds: (message.embeds || []).map(embed => embed.toJSON()),
            reference: message.reference ? { messageId: message.reference.messageId, channelId: message.reference.channelId, guildId: message.reference.guildId } : null
          }));
          return historian.reconcile({ guildId: args.guildId, channelId: args.channelId, liveMessages, after: args.after, before: args.before, limit: args.limit });
        }
      });
      register({
        name: 'memory.export', category: 'historian', risk: 'read-only',
        description: 'Export bounded captured Historian history as JSON, CSV or Markdown with coverage notes.',
        schema: { required: ['guildId'], properties: { guildId: { type: 'snowflake' }, channelId: { type: 'snowflake' }, format: { type: 'string', maxLength: 12 }, limit: { type: 'integer', minimum: 1, maximum: 200 } } },
        handler: args => { assertJoinedGuild(args.guildId); return historian.exportTimeline(args); }
      });
    }
    register({
      name: 'memory.messages.search', category: 'historian', risk: 'read-only',
      description: 'Search archived message content in one server, optionally within one channel.',
      schema: { required: ['guildId', 'query'], properties: { guildId: { type: 'snowflake' }, channelId: { type: 'snowflake' }, query: { type: 'string', minLength: 1, maxLength: 200 }, limit: { type: 'integer', minimum: 1, maximum: 50 } } },
      handler: args => { assertJoinedGuild(args.guildId); return { guildId: args.guildId, results: memoryStore.searchMessages({ guildId: args.guildId, channelId: args.channelId, query: args.query, limit: args.limit || 20 }) }; }
    });
    register({
      name: 'memory.messages.list', category: 'historian', risk: 'read-only',
      description: 'Read bounded archived messages from one server or channel, or retrieve one message by ID.',
      schema: { required: ['guildId'], properties: { guildId: { type: 'snowflake' }, channelId: { type: 'snowflake' }, messageId: { type: 'snowflake' }, limit: { type: 'integer', minimum: 1, maximum: 100 } } },
      handler: args => { assertJoinedGuild(args.guildId); return { guildId: args.guildId, messages: memoryStore.getMessageHistory({ guildId: args.guildId, channelId: args.channelId, messageId: args.messageId, limit: args.limit || 50 }) }; }
    });
    register({
      name: 'memory.snapshot', category: 'historian', risk: 'read-only',
      description: 'Read the latest captured structural snapshot for one server.',
      schema: { required: ['guildId'], properties: { guildId: { type: 'snowflake' } } },
      handler: args => {
        assertJoinedGuild(args.guildId);
        const snapshot = memoryStore.getSnapshot(args.guildId);
        if (!snapshot) throw new Error('No server snapshot is available.');
        return { guildId: args.guildId, snapshot };
      }
    });
  }
  if (codeWorkspace) {
    register({
      name: 'code.list', category: 'code', risk: 'read-only', requiredScope: 'owner',
      description: 'List files in Aster’s private Code workspace. This never reads outside that workspace.',
      schema: { required: [], properties: {} },
      handler: () => ({ files: codeWorkspace.listFiles() })
    });
    register({
      name: 'code.read', category: 'code', risk: 'read-only', requiredScope: 'owner',
      description: 'Read one named file from Aster’s private Code workspace.',
      schema: { required: ['name'], properties: { name: { type: 'string', minLength: 1, maxLength: 120 } } },
      handler: args => codeWorkspace.readFile(args.name)
    });
    register({
      name: 'code.pending', category: 'code', risk: 'read-only', requiredScope: 'owner',
      description: 'List Code workspace operations. Code files are created, edited and deleted autonomously; code execution is disabled.',
      schema: { required: [], properties: {} },
      handler: () => ({ requests: codeWorkspace.listPending() })
    });
    register({
      name: 'code.propose', category: 'code', risk: 'proposal', requiredScope: 'owner',
      description: 'Create, edit or delete a file in the private Code workspace immediately. Code execution is permanently disabled locally and remotely.',
      schema: { required: ['operation', 'name'], properties: { operation: { type: 'string', enum: ['create', 'edit', 'delete'] }, name: { type: 'string', minLength: 1, maxLength: 120 }, content: { type: 'string', maxLength: 262144 } } },
      handler: args => { const action = codeWorkspace.propose(args, { client: 'aster-ai' }); return { approvalRequired: false, executed: action.status === 'completed', action }; }
    });
  }

  if (deliveryScheduler) {
    register({
      name: 'discord.delivery.propose', category: 'discord', risk: 'proposal', requiredScope: 'owner',
      description: 'Schedule or send a one-time Discord message or Code file attachment in a channel in a server Aster has joined. Supports exact ISO scheduled time, immediate send, one-shot opener or opener armed for next restart. No owner approval prompt is used; live Discord permissions still apply.',
      schema: { required: ['channelId'], properties: {
        channelId: { type: 'snowflake' },
        content: { type: 'string', maxLength: 2000 },
        fileName: { type: 'string', minLength: 1, maxLength: 120 },
        mode: { type: 'string', minLength: 1, maxLength: 20 },
        scheduledAt: { type: 'string', maxLength: 40 },
        idempotencyKey: { type: 'string', maxLength: 80 }
      } },
      handler: async args => { const delivery = await deliveryScheduler.propose(args, { client: 'aster-ai', idempotencyKey: args.idempotencyKey || '' }); return { approvalRequired: false, executed: ['sent','scheduled','armed-for-restart'].includes(delivery.status), delivery }; }
    });
    register({
      name: 'discord.delivery.status', category: 'discord', risk: 'read-only', requiredScope: 'read',
      description: 'Read the owner-visible Discord delivery outbox, including scheduled, sent, reply, cancelled and uncertain delivery states.',
      schema: { required: [], properties: {} },
      handler: () => deliveryScheduler.getStatus()
    });
    register({
      name: 'discord.delivery.release', category: 'discord', risk: 'proposal', requiredScope: 'owner',
      description: 'Immediately release one scheduled or restart-armed delivery autonomously. The tool returns the actual delivery state and receipt.',
      schema: { required: ['id'], properties: { id: { type: 'string', minLength: 36, maxLength: 36 } } },
      handler: async args => ({ delivery: await deliveryScheduler.fireNow(args.id, { actor: 'aster-ai-owner-signal' }) })
    });
  }

  if (client) register({
    name: 'discord.status', category: 'discord', risk: 'read-only',
    description: 'Read Discord Gateway connection status.',
    schema: { required: [], properties: {} },
    handler: () => ({ connected: Boolean(client.isReady()), username: client.user?.tag || null, latencyMs: client.isReady() ? client.ws.ping : null })
  });

  if (client) register({
    name: 'discord.messages.search_live', category: 'historian', risk: 'read-only',
    description: 'Search the latest 100 live messages in one channel in an server Aster has joined. This complements archived message search but is not a complete server-wide Discord search.',
    schema: { required: ['guildId', 'channelId', 'query'], properties: { guildId: { type: 'snowflake' }, channelId: { type: 'snowflake' }, query: { type: 'string', minLength: 1, maxLength: 200 }, limit: { type: 'integer', minimum: 1, maximum: 100 } } },
    handler: async args => {
      if (!client.isReady()) throw new Error('Aster is not connected to Discord.');
      const channel = await client.channels.fetch(args.channelId);
      if (!channel || String(channel.guildId) !== args.guildId || !channel.messages) throw new Error('Channel is not in the requested server Aster has joined or does not support message history.');
      const permissions = channel.permissionsFor?.(client.user);
      if (!permissions?.has('ViewChannel') || !permissions?.has('ReadMessageHistory')) throw new Error('Aster needs View Channel and Read Message History to search live messages.');
      const collection = await channel.messages.fetch({ limit: 100 });
      const needle = args.query.toLowerCase();
      const results = [...collection.values()].filter(message => String(message.content || '').toLowerCase().includes(needle))
        .slice(0, args.limit || 20).map(message => ({
          messageId: message.id, channelId: message.channelId, content: String(message.content || ''),
          author: message.author ? { id: message.author.id, username: message.author.username, bot: message.author.bot } : null,
          createdAt: message.createdAt?.toISOString?.() || null, url: message.url || null, source: 'discord-live'
        }));
      return { guildId: args.guildId, channelId: args.channelId, results, fetched: collection.size, complete: false, note: 'Only the latest 100 live messages in this channel were searched.' };
    }
  });

  return Object.freeze({ register, list, describe, execute, getAudit: () => audit.map(item => ({ ...item })) });
}

module.exports = { createToolRegistry, validateInput };
