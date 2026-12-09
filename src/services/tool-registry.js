'use strict';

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
      if (typeof value !== 'string' || value.length > rule.maxLength) throw new Error(key + ' must be a string within its length limit.');
      const trimmed = value.trim();
      if (trimmed.length < (rule.minLength || 0) || trimmed.length > rule.maxLength) throw new Error(key + ' must be a non-empty string within its length limit.');
      if (rule.pattern && !rule.pattern.test(trimmed)) throw new Error(key + ' has an invalid format.');
      clean[key] = trimmed;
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

function createToolRegistry({ memoryStore, client = null, allowedGuildIds = [], now = () => new Date() } = {}) {
  const tools = new Map();
  const audit = [];
  const guilds = new Set(allowedGuildIds.map(String));

  function register(definition) {
    if (!definition || !TOOL_ID.test(definition.name || '') || tools.has(definition.name)) throw new Error('Tool name is invalid or already registered.');
    if (!definition.schema || typeof definition.handler !== 'function') throw new Error('A tool requires an input schema and handler.');
    if (definition.risk === 'read-only' && definition.requiredScope && definition.requiredScope !== 'read') throw new Error('Read-only tools must require read scope.');
    if (definition.risk !== 'read-only' && definition.risk !== 'proposal') throw new Error('Only read-only or approval-proposal tools may be registered.');
    if (!definition.schema.properties || typeof definition.schema.properties !== 'object' || Array.isArray(definition.schema.properties)) throw new Error('Tool input properties must be an object.');
    const required = definition.schema.required || [];
    if (!Array.isArray(required) || required.some(key => typeof key !== 'string' || !Object.hasOwn(definition.schema.properties, key))) throw new Error('Tool required fields must exist in the input schema.');
    for (const [key, rule] of Object.entries(definition.schema.properties)) {
      if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(key) || !rule || !['string', 'snowflake', 'integer', 'string-array'].includes(rule.type)) throw new Error('Tool input schema contains an unsupported field.');
      if (rule.type === 'string' && (!Number.isInteger(rule.maxLength) || rule.maxLength < 1 || rule.maxLength > 12000)) throw new Error('String fields require a bounded maximum length.');
      if (rule.type === 'integer' && (!Number.isInteger(rule.minimum) || !Number.isInteger(rule.maximum) || rule.minimum > rule.maximum)) throw new Error('Integer fields require valid minimum and maximum values.');
      if (rule.type === 'string-array' && (!Number.isInteger(rule.maxItems) || rule.maxItems < 1 || rule.maxItems > 50)) throw new Error('String arrays require a bounded maximum item count.');
    }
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
    if (tool.risk !== 'read-only') throw new Error('This tool is not executable through the read-only registry. Proposal tools must use the approval broker.');
    if (context.scope !== 'read' && context.scope !== 'owner') {
      throw new Error('The calling credential does not have the required tool scope.');
    }
    const args = validateInput(tool.schema, input);
    if (args.guildId && guilds.size && !guilds.has(args.guildId)) throw new Error('Guild is not allowlisted.');
    let result;
    let status = 'completed';
    try {
      result = await tool.handler(args, context);
      const serialized = JSON.stringify(result);
      if (typeof serialized !== 'string') throw new Error('Tool returned no JSON result.');
      if (Buffer.byteLength(serialized, 'utf8') > 256 * 1024) throw new Error('Tool result exceeds the 256 KiB response limit.');
      result = JSON.parse(serialized);
    } catch (error) {
      status = 'failed';
      audit.push({ tool: tool.name, client: String(context.client || 'unknown').slice(0, 60), status, at: now().toISOString() });
      if (audit.length > 200) audit.shift();
      throw error;
    }
    audit.push({ tool: tool.name, client: String(context.client || 'unknown').slice(0, 60), status, at: now().toISOString() });
    if (audit.length > 200) audit.shift();
    return { tool: tool.name, risk: tool.risk, result };
  }

  if (memoryStore) {
    register({
      name: 'memory.search', category: 'memory', risk: 'read-only',
      description: 'Search curated Memory records in one allowlisted server. Results are ranked and include provenance metadata.',
      schema: { required: ['guildId', 'query'], properties: { guildId: { type: 'snowflake' }, query: { type: 'string', minLength: 1, maxLength: 200 }, type: { type: 'string', maxLength: 60 }, tags: { type: 'string-array', maxItems: 10 }, limit: { type: 'integer', minimum: 1, maximum: 50 } } },
      handler: (args) => ({ guildId: args.guildId, results: memoryStore.search(args.query, { scope: 'server', guildId: args.guildId, type: args.type, tags: args.tags, limit: args.limit || 20 }) })
    });
    register({
      name: 'memory.get', category: 'memory', risk: 'read-only',
      description: 'Retrieve one curated Memory record only when it belongs to the supplied allowlisted server.',
      schema: { required: ['guildId', 'id'], properties: { guildId: { type: 'snowflake' }, id: { type: 'string', minLength: 1, maxLength: 128, pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/ } } },
      handler: (args) => {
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
      name: 'memory.events', category: 'historian', risk: 'read-only',
      description: 'Read bounded event history for one server, optionally filtered by event type or time.',
      schema: { required: ['guildId'], properties: { guildId: { type: 'snowflake' }, type: { type: 'string', maxLength: 80 }, before: { type: 'string', maxLength: 40 }, limit: { type: 'integer', minimum: 1, maximum: 100 } } },
      handler: args => ({ guildId: args.guildId, events: memoryStore.getEventHistory({ guildId: args.guildId, type: args.type, before: args.before, limit: args.limit || 50 }) })
    });
    register({
      name: 'memory.messages.search', category: 'historian', risk: 'read-only',
      description: 'Search archived message content in one server, optionally within one channel.',
      schema: { required: ['guildId', 'query'], properties: { guildId: { type: 'snowflake' }, channelId: { type: 'snowflake' }, query: { type: 'string', minLength: 1, maxLength: 200 }, limit: { type: 'integer', minimum: 1, maximum: 50 } } },
      handler: args => ({ guildId: args.guildId, results: memoryStore.searchMessages({ guildId: args.guildId, channelId: args.channelId, query: args.query, limit: args.limit || 20 }) })
    });
    register({
      name: 'memory.messages.list', category: 'historian', risk: 'read-only',
      description: 'Read bounded archived messages from one server or channel, or retrieve one message by ID.',
      schema: { required: ['guildId'], properties: { guildId: { type: 'snowflake' }, channelId: { type: 'snowflake' }, messageId: { type: 'snowflake' }, limit: { type: 'integer', minimum: 1, maximum: 100 } } },
      handler: args => ({ guildId: args.guildId, messages: memoryStore.getMessageHistory({ guildId: args.guildId, channelId: args.channelId, messageId: args.messageId, limit: args.limit || 50 }) })
    });
    register({
      name: 'memory.snapshot', category: 'historian', risk: 'read-only',
      description: 'Read the latest captured structural snapshot for one server.',
      schema: { required: ['guildId'], properties: { guildId: { type: 'snowflake' } } },
      handler: args => {
        const snapshot = memoryStore.getSnapshot(args.guildId);
        if (!snapshot) throw new Error('No server snapshot is available.');
        return { guildId: args.guildId, snapshot };
      }
    });
  }
  if (client) register({
    name: 'discord.status', category: 'discord', risk: 'read-only',
    description: 'Read Discord Gateway connection status.',
    schema: { required: [], properties: {} },
    handler: () => ({ connected: Boolean(client.isReady()), username: client.user?.tag || null, latencyMs: client.isReady() ? client.ws.ping : null })
  });

  return Object.freeze({ register, list, describe, execute, getAudit: () => audit.map(item => ({ ...item })) });
}

module.exports = { createToolRegistry, validateInput };
