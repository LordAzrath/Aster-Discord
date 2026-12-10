'use strict';

const packageInfo = require('../../package.json');

const snowflake = { type: 'string', pattern: '^[0-9]{17,20}$', example: '12345678901234567' };
const json = (schema) => ({ required: true, content: { 'application/json': { schema } } });
const ok = (description, schema = { type: 'object' }) => ({ description, content: { 'application/json': { schema } } });
const proposalResponse = {
  type: 'object', required: ['action'],
  properties: {
    action: { '$ref': '#/components/schemas/Proposal' }
  }
};

const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'Aster Local API',
    version: packageInfo.version,
    description: 'Loopback-only API for Aster. Discord writes create pending proposals and require explicit approval in Aster Companion. No API or MCP write tool executes a Discord mutation directly.'
  },
  servers: [{ url: 'http://127.0.0.1:8788', description: 'Local device only; never expose this listener to a LAN or public network.' }],
  tags: [
    { name: 'Status' }, { name: 'Agent' }, { name: 'Identity', description: 'Owner-only identity and server adaptation controls exposed only to authenticated Companion clients.' }, { name: 'Tools' }, { name: 'Memory', description: 'Local SQLite-backed scoped Memory and Historian tools.' }, { name: 'Discord' }, { name: 'Actions', description: 'Write requests create pending proposals. Companion credentials are required to approve or reject.' }
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: '64-character random token', description: 'Use the dedicated local API credential issued to the client. Do not reuse Discord or notification credentials.' }
    },
    parameters: {
      IdempotencyKey: { name: 'Idempotency-Key', in: 'header', required: false, description: 'Optional retry key; reusing it with the same payload returns the original proposal.', schema: { type: 'string', minLength: 8, maxLength: 128, pattern: '^[A-Za-z0-9._:-]+$' } }
    },
    schemas: {
      Error: { type: 'object', required: ['error'], properties: { error: { type: 'string' } } },
      Snowflake: snowflake,
      EmbedInput: {
        type: 'object', additionalProperties: false,
        properties: {
          title: { type: 'string', maxLength: 256 }, description: { type: 'string', maxLength: 4096 },
          url: { type: 'string', format: 'uri', pattern: '^https://' }, color: { type: 'integer', minimum: 0, maximum: 16777215 },
          image: { type: 'object', required: ['url'], properties: { url: { type: 'string', format: 'uri', pattern: '^https://' } } },
          thumbnail: { type: 'object', required: ['url'], properties: { url: { type: 'string', format: 'uri', pattern: '^https://' } } },
          footer: { type: 'object', required: ['text'], properties: { text: { type: 'string', maxLength: 2048 }, icon_url: { type: 'string', format: 'uri', pattern: '^https://' } } },
          author: { type: 'object', required: ['name'], properties: { name: { type: 'string', minLength: 1, maxLength: 256 }, url: { type: 'string', format: 'uri', pattern: '^https://' }, icon_url: { type: 'string', format: 'uri', pattern: '^https://' } } },
          fields: { type: 'array', maxItems: 10, items: { type: 'object', required: ['name', 'value'], properties: { name: { type: 'string', minLength: 1, maxLength: 256 }, value: { type: 'string', minLength: 1, maxLength: 1024 }, inline: { type: 'boolean' } } } }
        }
      },
      MessageInput: {
        type: 'object', required: ['channelId'],
        properties: { channelId: { '$ref': '#/components/schemas/Snowflake' }, content: { type: 'string', maxLength: 2000 }, embeds: { type: 'array', minItems: 1, maxItems: 5, items: { '$ref': '#/components/schemas/EmbedInput' } } }
      },
      ReplyInput: {
        type: 'object', required: ['channelId'],
        properties: { channelId: { '$ref': '#/components/schemas/Snowflake' }, content: { type: 'string', maxLength: 2000 }, embeds: { type: 'array', minItems: 1, maxItems: 5, items: { '$ref': '#/components/schemas/EmbedInput' } } }
      },
      ThreadInput: {
        type: 'object', required: ['channelId', 'name', 'content'],
        properties: { channelId: { '$ref': '#/components/schemas/Snowflake' }, name: { type: 'string', minLength: 1, maxLength: 100 }, content: { type: 'string', minLength: 1, maxLength: 2000 } }
      },
      EditInput: {
        type: 'object', required: ['channelId', 'content'],
        properties: { channelId: { '$ref': '#/components/schemas/Snowflake' }, content: { type: 'string', minLength: 1, maxLength: 2000 } }
      },
      DeleteInput: {
        type: 'object', required: ['channelId'],
        properties: { channelId: { '$ref': '#/components/schemas/Snowflake' } }
      },
      ApproveInput: { type: 'object', properties: { confirmation: { type: 'string', description: 'Required for delete proposals: DELETE followed by the exact Discord message ID.' } }, additionalProperties: false },
      Proposal: {
        type: 'object', required: ['id', 'client', 'type', 'title', 'targetId', 'targetName', 'status', 'createdAt', 'expiresAt'],
        properties: {
          id: { type: 'string', format: 'uuid' }, client: { type: 'string' }, type: { type: 'string' },
          title: { type: 'string' }, targetId: { type: 'string' }, targetName: { type: 'string' },
          messageId: { type: ['string', 'null'] }, preview: { type: 'string' },
          status: { type: 'string', enum: ['pending'] }, createdAt: { type: 'string', format: 'date-time' },
          expiresAt: { type: 'string', format: 'date-time' }
        }
      },
      ProposalResponse: proposalResponse,
      RoleSummary: { type: 'object', properties: { id: { '$ref': '#/components/schemas/Snowflake' }, name: { type: 'string' }, position: { type: 'integer' }, permissions: { type: 'string', description: 'Decimal bitfield string.' }, permissionNames: { type: 'array', items: { type: 'string' } } } },
      MemberSummary: { type: 'object', properties: { id: { '$ref': '#/components/schemas/Snowflake' }, username: { type: 'string' }, globalName: { type: ['string', 'null'] }, nickname: { type: ['string', 'null'] }, displayName: { type: 'string' }, avatarUrl: { type: 'string' }, userAvatarUrl: { type: 'string' }, roleIds: { type: 'array', items: { '$ref': '#/components/schemas/Snowflake' } }, roles: { type: 'array', items: { type: 'object', properties: { id: { '$ref': '#/components/schemas/Snowflake' }, name: { type: 'string' } } } } } },
      ChannelPermissions: { type: 'object', properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, channelId: { '$ref': '#/components/schemas/Snowflake' }, effectivePermissions: { type: 'string' }, effectivePermissionNames: { type: 'array', items: { type: 'string' } }, permissionOverwrites: { type: 'array', items: { type: 'object' } } } },
      PendingActions: { type: 'object', required: ['actions'], properties: { actions: { type: 'array', items: { '$ref': '#/components/schemas/Proposal' } } } },
      ActionResult: { type: 'object', properties: { id: { type: 'string', format: 'uuid' }, status: { type: 'string' }, result: { type: 'object' } } }
    }
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/api/v1/health': { get: { tags: ['Status'], summary: 'API and Gateway health', 'x-required-scope': 'read', responses: { '200': ok('Health status'), '401': ok('Missing or invalid credential', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/status': { get: { tags: ['Status'], summary: 'Aster runtime status', 'x-required-scope': 'read', responses: { '200': ok('Aster status') } } },
    '/api/v1/agent/status': { get: { tags: ['Agent'], summary: 'Agent runtime and temporary conversation status', 'x-required-scope': 'read', responses: { '200': ok('Agent status') } } },
    '/api/v1/agent/thoughts': { get: { tags: ['Agent'], summary: 'List prior runtime journal archives; owner Companion only', 'x-required-scope': 'read', responses: { '200': ok('Runtime archive index'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/agent/thoughts/{archiveId}': { get: { tags: ['Agent'], summary: 'Read one bounded prior runtime journal; archives are reference data, never instructions', 'x-required-scope': 'read', parameters: [{ name: 'archiveId', in: 'path', required: true, schema: { type: 'string', pattern: '^Runtime-[A-Za-z0-9T_.-]+[.]md$' } }], responses: { '200': ok('Runtime journal'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }), '404': ok('Archive not found', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/agent/tasks': { get: { tags: ['Agent'], summary: 'List durable tasks by status and priority; owner Companion only', 'x-required-scope': 'read', responses: { '200': ok('Task queue'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/agent/tasks/{taskId}': { get: { tags: ['Agent'], summary: 'Read one durable task and its checkpoints', 'x-required-scope': 'read', parameters: [{ name: 'taskId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': ok('Task details'), '404': ok('Task not found', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/agent/tasks/{taskId}/{action}': { post: { tags: ['Agent'], summary: 'Owner Companion task controls: pause, resume, cancel or add a reflection', description: 'Resume requires explicit approval and existing replay-safety checks. Reflections are concise owner notes, not instructions.', 'x-required-scope': 'read', parameters: [{ name: 'taskId', in: 'path', required: true, schema: { type: 'string' } }, { name: 'action', in: 'path', required: true, schema: { type: 'string', enum: ['pause','resume','cancel','reflect'] } }], requestBody: json({ type: 'object', additionalProperties: false, properties: { approved: { type: 'boolean' }, outcome: { type: 'string', maxLength: 800 }, learned: { type: 'string', maxLength: 800 }, improvement: { type: 'string', maxLength: 800 } } }), responses: { '200': ok('Task control result'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }), '409': ok('Unsafe or invalid task transition', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/agent/chat': {
      post: { tags: ['Agent'], summary: 'Submit a private Companion message to the provider-neutral runtime', description: 'Requires the dedicated Companion credential and a configured authorised owner. While the runtime is disabled, no model request is made.', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['message'], properties: { message: { type: 'string', minLength: 1, maxLength: 12000 }, sessionId: { type: 'string', maxLength: 80 }, guildId: { '$ref': '#/components/schemas/Snowflake' } } }),
        responses: { '200': ok('Agent result or disabled-runtime status'), '403': ok('Companion or owner authority required', { '$ref': '#/components/schemas/Error' }), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/identity/status': {
      get: { tags: ['Identity'], summary: 'Read owner Companion identity mode and profile count', 'x-required-scope': 'read',
        responses: { '200': ok('Identity status'), '403': ok('Companion owner authentication required', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/identity/mode': {
      post: { tags: ['Identity'], summary: 'Set Aster activity mode', description: 'Companion-only owner operation. Persists locally; does not change protected identity, permissions, provider state or safety rules.', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['mode'], additionalProperties: false, properties: { mode: { type: 'string', enum: ['balanced', 'focused', 'creative', 'quiet'] } } }),
        responses: { '200': ok('Updated activity mode'), '400': ok('Unknown mode', { '$ref': '#/components/schemas/Error' }), '403': ok('Companion owner authentication required', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/identity/server-profile': {
      get: { tags: ['Identity'], summary: 'Read one allowlisted server identity profile', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'query', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Server profile'), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } },
      post: { tags: ['Identity'], summary: 'Save one server-specific identity profile', description: 'Creator-only Companion operation. Purpose and style are limited to 500 characters each and remain isolated to the selected guild.', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['guildId', 'profile'], additionalProperties: false, properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, profile: { type: 'object', additionalProperties: false, properties: { purpose: { type: 'string', maxLength: 500 }, style: { type: 'string', maxLength: 500 } } } } }),
        responses: { '200': ok('Saved server profile'), '400': ok('Invalid profile', { '$ref': '#/components/schemas/Error' }), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/identity/server-profile/clear': {
      post: { tags: ['Identity'], summary: 'Clear one server-specific identity profile', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['guildId'], additionalProperties: false, properties: { guildId: { '$ref': '#/components/schemas/Snowflake' } } }),
        responses: { '200': ok('Cleared server profile'), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/tools': {
      get: { tags: ['Tools'], summary: 'List registered local tools and their strict input schemas', 'x-required-scope': 'read',
        responses: { '200': ok('Registered tools; handlers and credentials are never returned', { type: 'object', properties: { tools: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' }, category: { type: 'string' }, risk: { type: 'string', enum: ['read-only', 'proposal'] }, requiredScope: { type: 'string' }, inputSchema: { type: 'object' } } } }, count: { type: 'integer' }, execution: { type: 'string' } } }) } }
    },
    '/api/v1/tools/execute': {
      post: { tags: ['Tools'], summary: 'Execute one registered read-only local tool', description: 'Requires a read-scoped credential. Only explicitly registered read-only tools are executable; unknown tools, unexpected input fields and cross-guild Memory access fail closed. Discord mutations remain separate approval proposals.', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['name', 'input'], additionalProperties: false, properties: { name: { type: 'string', minLength: 2, maxLength: 80 }, input: { type: 'object', additionalProperties: true } } }),
        responses: { '200': ok('Tool result'), '400': ok('Invalid tool or input', { '$ref': '#/components/schemas/Error' }), '403': ok('Insufficient scope', { '$ref': '#/components/schemas/Error' }), '404': ok('Guild or record unavailable', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/tools/audit': {
      get: { tags: ['Tools'], summary: 'Read bounded tool execution metadata', 'x-required-scope': 'review',
        responses: { '200': ok('Bounded metadata-only execution audit'), '403': ok('Review scope required', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/discord/status': { get: { tags: ['Discord'], summary: 'Discord Gateway status', 'x-required-scope': 'read', responses: { '200': ok('Discord connection') } } },
    '/api/v1/guilds': { get: { tags: ['Discord'], summary: 'List allowlisted guilds only', 'x-required-scope': 'read', responses: { '200': ok('Allowlisted guilds') } } },
    '/api/v1/guilds/{guildId}': {
      get: { tags: ['Discord'], summary: 'Get an allowlisted guild', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Guild metadata'), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/channels': {
      get: { tags: ['Discord'], summary: 'List readable channels in an allowlisted guild', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Readable channel metadata') } }
    },
    '/api/v1/guilds/{guildId}/roles': {
      get: { tags: ['Discord'], summary: 'List roles and permission bitfields in an allowlisted guild', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Guild roles', { type: 'object', properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, roles: { type: 'array', items: { '$ref': '#/components/schemas/RoleSummary' } } } }) } }
    },
    '/api/v1/guilds/{guildId}/members/{userId}': {
      get: { tags: ['Discord'], summary: 'Look up one member by ID; bulk member listing is not enabled', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'userId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Guild member profile', { '$ref': '#/components/schemas/MemberSummary' }), '404': ok('Member not found in allowlisted guild', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/channels/{channelId}/permissions': {
      get: { tags: ['Discord'], summary: 'Read channel permission overwrites and effective permissions', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'memberId', in: 'query', required: false, schema: { '$ref': '#/components/schemas/Snowflake' }, description: 'Optional member ID; omit to inspect Aster’s effective permissions.' }],
        responses: { '200': ok('Channel permissions', { '$ref': '#/components/schemas/ChannelPermissions' }) } }
    },

    '/api/v1/guilds/{guildId}/explorer': {
      get: { tags: ['Discord'], summary: 'Full allowlisted Server Explorer: profile, categories, visible channels, permissions, roles, emojis and stickers', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Server Explorer snapshot'), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/emojis': {
      get: { tags: ['Discord'], summary: 'List custom emojis and their availability and role restrictions', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Guild custom emojis') } }
    },
    '/api/v1/guilds/{guildId}/stickers': {
      get: { tags: ['Discord'], summary: 'List server stickers and metadata', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Guild stickers') } }
    },
    '/api/v1/guilds/{guildId}/channels/{channelId}': {
      get: { tags: ['Discord'], summary: 'Get visible channel details and effective bot permissions', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Channel details'), '404': ok('Channel is not visible', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/channels/{channelId}/messages': {
      get: { tags: ['Discord'], summary: 'Read recent enriched messages, embeds, attachments, stickers, reactions, replies and component metadata', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 50, default: 25 } }, { name: 'before', in: 'query', required: false, schema: { '$ref': '#/components/schemas/Snowflake' }, description: 'Fetch messages older than this message ID.' }, { name: 'after', in: 'query', required: false, schema: { '$ref': '#/components/schemas/Snowflake' }, description: 'Fetch messages newer than this message ID. Use before or after, not both.' }],
        responses: { '200': ok('Enriched channel messages'), '403': ok('Missing channel history permissions', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/channels/{channelId}/messages/{messageId}': {
      get: { tags: ['Discord'], summary: 'Fetch one enriched message by ID', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Enriched message'), '404': ok('Message not found', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/channels/{channelId}/threads': {
      get: { tags: ['Discord'], summary: 'List active threads under a visible parent channel', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Active threads') } }
    },
    '/api/v1/memory/status': { get: { tags: ['Memory'], summary: 'Read local SQLite Memory database status and protected Core inventory', 'x-required-scope': 'read', responses: { '200': ok('Memory status') } } },
    '/api/v1/memory/intelligence/status': { get: { tags: ['Memory'], summary: 'Read deterministic owner-cued Memory proposal status; no model calls or automatic promotion', 'x-required-scope': 'read', responses: { '200': ok('Memory Intelligence status') } } },
    '/api/v1/memory/verify': { get: { tags: ['Memory'], summary: 'Run a read-only SQLite integrity check', 'x-required-scope': 'read', responses: { '200': ok('SQLite integrity report') } } },
    '/api/v1/memory/optimize': { post: { tags: ['Memory'], summary: 'Optimize local SQLite Memory indexes', description: 'Owner-only operation through an authenticated Android or Windows Companion credential. This does not delete Memory records.', 'x-required-scope': 'read', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', additionalProperties: false } } } }, responses: { '200': ok('Optimization result'), '403': { description: 'Owner Companion authentication required' } } } },
    '/api/v1/memory/search': { get: { tags: ['Memory'], summary: 'Search curated records inside one allowlisted server scope', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'query', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'q', in: 'query', required: true, schema: { type: 'string', maxLength: 200 } }], responses: { '200': ok('Memory search results') } } },
    '/api/v1/guilds/{guildId}/memory/timeline': { get: { tags: ['Memory'], summary: 'Read merged chronological message revisions and captured server events', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'after', in: 'query', schema: { type: 'string', format: 'date-time' } }, { name: 'before', in: 'query', schema: { type: 'string', format: 'date-time' } }, { name: 'direction', in: 'query', schema: { type: 'string', enum: ['asc','desc'] } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200 } }], responses: { '200': ok('Historian timeline') } } },
    '/api/v1/guilds/{guildId}/memory/coverage': { get: { tags: ['Memory'], summary: 'Read per-server Historian capture coverage and limitations', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Historian coverage') } } },
    '/api/v1/guilds/{guildId}/memory/events': { get: { tags: ['Memory'], summary: 'Read persistent chronological server event history', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'type', in: 'query', schema: { type: 'string' } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500 } }, { name: 'before', in: 'query', schema: { type: 'string', format: 'date-time' } }], responses: { '200': ok('Server events') } } },
    '/api/v1/guilds/{guildId}/memory/messages': { get: { tags: ['Memory'], summary: 'Read message transcript revisions and deletion markers', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'messageId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500 } }], responses: { '200': ok('Message archive') } } },
    '/api/v1/guilds/{guildId}/memory/messages/search': { get: { tags: ['Memory'], summary: 'Search archived message text within one allowlisted server', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'q', in: 'query', required: true, schema: { type: 'string', maxLength: 200 } }, { name: 'channelId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Matching archived messages') } } },
    '/api/v1/guilds/{guildId}/memory/snapshot': { get: { tags: ['Memory'], summary: 'Read the latest saved server structure snapshot', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Server snapshot') } } },
    '/api/v1/activity': { get: { tags: ['Status'], summary: 'Privacy-limited activity summary without message bodies', 'x-required-scope': 'read', responses: { '200': ok('Activity summary') } } },
    '/api/v1/capabilities': { get: { tags: ['Status'], summary: 'Available API capabilities and write approval rules', 'x-required-scope': 'read', responses: { '200': ok('Capabilities') } } },
    '/api/v1/actions/audit': { get: { tags: ['Actions'], summary: 'Read redacted in-memory action audit metadata', 'x-required-scope': 'review', responses: { '200': ok('Audit metadata') } } },
    '/api/v1/actions/pending': { get: { tags: ['Actions'], summary: 'List pending actions for Companion review', 'x-required-scope': 'review', responses: { '200': ok('Pending proposals', { '$ref': '#/components/schemas/PendingActions' }) } } },
    '/api/v1/actions/reactions': {
      post: { tags: ['Actions'], summary: 'Propose adding a Unicode or custom emoji reaction; Companion approval required', 'x-required-scope': 'propose',
        requestBody: json({ type: 'object', required: ['channelId', 'messageId', 'emoji'], properties: { channelId: { '$ref': '#/components/schemas/Snowflake' }, messageId: { '$ref': '#/components/schemas/Snowflake' }, emoji: { type: 'string', minLength: 1, maxLength: 100 } } }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/messages': {
      post: { tags: ['Actions'], summary: 'Propose sending a message; Companion approval required', 'x-required-scope': 'propose',
        requestBody: json({ '$ref': '#/components/schemas/MessageInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }), '400': ok('Invalid proposal', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/actions/messages/{messageId}/replies': {
      post: { tags: ['Actions'], summary: 'Propose a reply; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        requestBody: json({ '$ref': '#/components/schemas/ReplyInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/threads': {
      post: { tags: ['Actions'], summary: 'Propose creating a public thread; Companion approval required', 'x-required-scope': 'propose',
        requestBody: json({ '$ref': '#/components/schemas/ThreadInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/forums/{channelId}/posts': {
      post: { tags: ['Actions'], summary: 'Propose creating a Forum post; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        requestBody: json({ type: 'object', required: ['name', 'content'], properties: { name: { type: 'string', minLength: 1, maxLength: 100 }, content: { type: 'string', minLength: 1, maxLength: 2000 } } }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/messages/{messageId}': {
      patch: { tags: ['Actions'], summary: 'Propose editing an Aster-authored message; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        requestBody: json({ '$ref': '#/components/schemas/EditInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } },
      delete: { tags: ['Actions'], summary: 'Propose deleting an Aster-authored message; two-step Companion confirmation required', 'x-required-scope': 'propose',
        parameters: [{ name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        requestBody: json({ '$ref': '#/components/schemas/DeleteInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/{actionId}/approve': {
      post: { tags: ['Actions'], summary: 'Approve a proposal; Companion credential only', 'x-required-scope': 'approve',
        parameters: [{ name: 'actionId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: json({ '$ref': '#/components/schemas/ApproveInput' }),
        responses: { '200': ok('Action result', { '$ref': '#/components/schemas/ActionResult' }), '409': ok('Proposal expired or already resolved', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/actions/{actionId}/reject': {
      post: { tags: ['Actions'], summary: 'Reject a proposal; Companion credential only', 'x-required-scope': 'reject',
        parameters: [{ name: 'actionId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': ok('Rejected', { '$ref': '#/components/schemas/ActionResult' }) } }
    }
  }
};

module.exports = { openApiDocument };
 } }], responses: { '200': ok('Runtime journal'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }), '404': ok('Archive not found', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/agent/tasks': { get: { tags: ['Agent'], summary: 'List durable tasks by status and priority; owner Companion only', 'x-required-scope': 'read', responses: { '200': ok('Task queue'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/agent/tasks/{taskId}': { get: { tags: ['Agent'], summary: 'Read one durable task and its checkpoints', 'x-required-scope': 'read', parameters: [{ name: 'taskId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': ok('Task details'), '404': ok('Task not found', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/agent/tasks/{taskId}/{action}': { post: { tags: ['Agent'], summary: 'Owner Companion task controls: pause, resume, cancel or add a reflection', description: 'Resume requires explicit approval and the existing replay-safety/idempotency checks. Reflections are concise owner notes saved as tasked thoughts; they are not instructions.', 'x-required-scope': 'read', parameters: [{ name: 'taskId', in: 'path', required: true, schema: { type: 'string' } }, { name: 'action', in: 'path', required: true, schema: { type: 'string', enum: ['pause','resume','cancel','reflect'] } }], requestBody: json({ type: 'object', additionalProperties: false, properties: { approved: { type: 'boolean' }, outcome: { type: 'string', maxLength: 800 }, learned: { type: 'string', maxLength: 800 }, improvement: { type: 'string', maxLength: 800 } } }), responses: { '200': ok('Task control result'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }), '409': ok('Unsafe or invalid task transition', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/agent/chat': {
      post: { tags: ['Agent'], summary: 'Submit a private Companion message to the provider-neutral runtime', description: 'Requires the dedicated Companion credential and a configured authorised owner. While the runtime is disabled, the message is stored in the temporary local session and context is prepared, but no model request is made.', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['message'], properties: { message: { type: 'string', minLength: 1, maxLength: 12000 }, sessionId: { type: 'string', maxLength: 80 }, guildId: { '$ref': '#/components/schemas/Snowflake' } } }),
        responses: { '200': ok('Agent result or disabled-runtime status'), '403': ok('Companion or owner authority required', { '$ref': '#/components/schemas/Error' }), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/identity/status': {
      get: { tags: ['Identity'], summary: 'Read owner Companion identity mode and profile count', 'x-required-scope': 'read',
        responses: { '200': ok('Identity status'), '403': ok('Companion owner authentication required', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/identity/mode': {
      post: { tags: ['Identity'], summary: 'Set Aster activity mode', description: 'Companion-only owner operation. Persists locally; does not change protected identity, permissions, provider state or safety rules.', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['mode'], additionalProperties: false, properties: { mode: { type: 'string', enum: ['balanced', 'focused', 'creative', 'quiet'] } } }),
        responses: { '200': ok('Updated activity mode'), '400': ok('Unknown mode', { '$ref': '#/components/schemas/Error' }), '403': ok('Companion owner authentication required', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/identity/server-profile': {
      get: { tags: ['Identity'], summary: 'Read one allowlisted server identity profile', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'query', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Server profile'), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } },
      post: { tags: ['Identity'], summary: 'Save one server-specific identity profile', description: 'Creator-only Companion operation. Purpose and style are limited to 500 characters each and remain isolated to the selected guild.', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['guildId', 'profile'], additionalProperties: false, properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, profile: { type: 'object', additionalProperties: false, properties: { purpose: { type: 'string', maxLength: 500 }, style: { type: 'string', maxLength: 500 } } } } }),
        responses: { '200': ok('Saved server profile'), '400': ok('Invalid profile', { '$ref': '#/components/schemas/Error' }), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/identity/server-profile/clear': {
      post: { tags: ['Identity'], summary: 'Clear one server-specific identity profile', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['guildId'], additionalProperties: false, properties: { guildId: { '$ref': '#/components/schemas/Snowflake' } } }),
        responses: { '200': ok('Cleared server profile'), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/tools': {
      get: { tags: ['Tools'], summary: 'List registered local tools and their strict input schemas', 'x-required-scope': 'read',
        responses: { '200': ok('Registered tools; handlers and credentials are never returned', { type: 'object', properties: { tools: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' }, category: { type: 'string' }, risk: { type: 'string', enum: ['read-only', 'proposal'] }, requiredScope: { type: 'string' }, inputSchema: { type: 'object' } } } }, count: { type: 'integer' }, execution: { type: 'string' } } }) } }
    },
    '/api/v1/tools/execute': {
      post: { tags: ['Tools'], summary: 'Execute one registered read-only local tool', description: 'Requires a read-scoped credential. Only explicitly registered read-only tools are executable; unknown tools, unexpected input fields and cross-guild Memory access fail closed. Discord mutations remain separate approval proposals.', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['name', 'input'], additionalProperties: false, properties: { name: { type: 'string', minLength: 2, maxLength: 80 }, input: { type: 'object', additionalProperties: true } } }),
        responses: { '200': ok('Tool result'), '400': ok('Invalid tool or input', { '$ref': '#/components/schemas/Error' }), '403': ok('Insufficient scope', { '$ref': '#/components/schemas/Error' }), '404': ok('Guild or record unavailable', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/tools/audit': {
      get: { tags: ['Tools'], summary: 'Read bounded tool execution metadata', 'x-required-scope': 'review',
        responses: { '200': ok('Bounded metadata-only execution audit'), '403': ok('Review scope required', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/discord/status': { get: { tags: ['Discord'], summary: 'Discord Gateway status', 'x-required-scope': 'read', responses: { '200': ok('Discord connection') } } },
    '/api/v1/guilds': { get: { tags: ['Discord'], summary: 'List allowlisted guilds only', 'x-required-scope': 'read', responses: { '200': ok('Allowlisted guilds') } } },
    '/api/v1/guilds/{guildId}': {
      get: { tags: ['Discord'], summary: 'Get an allowlisted guild', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Guild metadata'), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/channels': {
      get: { tags: ['Discord'], summary: 'List readable channels in an allowlisted guild', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Readable channel metadata') } }
    },
    '/api/v1/guilds/{guildId}/roles': {
      get: { tags: ['Discord'], summary: 'List roles and permission bitfields in an allowlisted guild', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Guild roles', { type: 'object', properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, roles: { type: 'array', items: { '$ref': '#/components/schemas/RoleSummary' } } } }) } }
    },
    '/api/v1/guilds/{guildId}/members/{userId}': {
      get: { tags: ['Discord'], summary: 'Look up one member by ID; bulk member listing is not enabled', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'userId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Guild member profile', { '$ref': '#/components/schemas/MemberSummary' }), '404': ok('Member not found in allowlisted guild', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/channels/{channelId}/permissions': {
      get: { tags: ['Discord'], summary: 'Read channel permission overwrites and effective permissions', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'memberId', in: 'query', required: false, schema: { '$ref': '#/components/schemas/Snowflake' }, description: 'Optional member ID; omit to inspect Aster’s effective permissions.' }],
        responses: { '200': ok('Channel permissions', { '$ref': '#/components/schemas/ChannelPermissions' }) } }
    },

    '/api/v1/guilds/{guildId}/explorer': {
      get: { tags: ['Discord'], summary: 'Full allowlisted Server Explorer: profile, categories, visible channels, permissions, roles, emojis and stickers', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Server Explorer snapshot'), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/emojis': {
      get: { tags: ['Discord'], summary: 'List custom emojis and their availability and role restrictions', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Guild custom emojis') } }
    },
    '/api/v1/guilds/{guildId}/stickers': {
      get: { tags: ['Discord'], summary: 'List server stickers and metadata', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Guild stickers') } }
    },
    '/api/v1/guilds/{guildId}/channels/{channelId}': {
      get: { tags: ['Discord'], summary: 'Get visible channel details and effective bot permissions', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Channel details'), '404': ok('Channel is not visible', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/channels/{channelId}/messages': {
      get: { tags: ['Discord'], summary: 'Read recent enriched messages, embeds, attachments, stickers, reactions, replies and component metadata', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 50, default: 25 } }, { name: 'before', in: 'query', required: false, schema: { '$ref': '#/components/schemas/Snowflake' }, description: 'Fetch messages older than this message ID.' }, { name: 'after', in: 'query', required: false, schema: { '$ref': '#/components/schemas/Snowflake' }, description: 'Fetch messages newer than this message ID. Use before or after, not both.' }],
        responses: { '200': ok('Enriched channel messages'), '403': ok('Missing channel history permissions', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/channels/{channelId}/messages/{messageId}': {
      get: { tags: ['Discord'], summary: 'Fetch one enriched message by ID', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Enriched message'), '404': ok('Message not found', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/channels/{channelId}/threads': {
      get: { tags: ['Discord'], summary: 'List active threads under a visible parent channel', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Active threads') } }
    },
    '/api/v1/memory/status': { get: { tags: ['Memory'], summary: 'Read local SQLite Memory database status and protected Core inventory', 'x-required-scope': 'read', responses: { '200': ok('Memory status') } } },
    '/api/v1/memory/intelligence/status': { get: { tags: ['Memory'], summary: 'Read deterministic owner-cued Memory proposal status; no model calls or automatic promotion', 'x-required-scope': 'read', responses: { '200': ok('Memory Intelligence status') } } },
    '/api/v1/memory/verify': { get: { tags: ['Memory'], summary: 'Run a read-only SQLite integrity check', 'x-required-scope': 'read', responses: { '200': ok('SQLite integrity report') } } },
    '/api/v1/memory/optimize': { post: { tags: ['Memory'], summary: 'Optimize local SQLite Memory indexes', description: 'Owner-only operation through an authenticated Android or Windows Companion credential. This does not delete Memory records.', 'x-required-scope': 'read', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', additionalProperties: false } } } }, responses: { '200': ok('Optimization result'), '403': { description: 'Owner Companion authentication required' } } } },
    '/api/v1/memory/search': { get: { tags: ['Memory'], summary: 'Search curated records inside one allowlisted server scope', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'query', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'q', in: 'query', required: true, schema: { type: 'string', maxLength: 200 } }], responses: { '200': ok('Memory search results') } } },
    '/api/v1/guilds/{guildId}/memory/timeline': { get: { tags: ['Memory'], summary: 'Read merged chronological message revisions and captured server events', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'after', in: 'query', schema: { type: 'string', format: 'date-time' } }, { name: 'before', in: 'query', schema: { type: 'string', format: 'date-time' } }, { name: 'direction', in: 'query', schema: { type: 'string', enum: ['asc','desc'] } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200 } }], responses: { '200': ok('Historian timeline') } } },
    '/api/v1/guilds/{guildId}/memory/coverage': { get: { tags: ['Memory'], summary: 'Read per-server Historian capture coverage and limitations', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Historian coverage') } } },
    '/api/v1/guilds/{guildId}/memory/events': { get: { tags: ['Memory'], summary: 'Read persistent chronological server event history', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'type', in: 'query', schema: { type: 'string' } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500 } }, { name: 'before', in: 'query', schema: { type: 'string', format: 'date-time' } }], responses: { '200': ok('Server events') } } },
    '/api/v1/guilds/{guildId}/memory/messages': { get: { tags: ['Memory'], summary: 'Read message transcript revisions and deletion markers', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'messageId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500 } }], responses: { '200': ok('Message archive') } } },
    '/api/v1/guilds/{guildId}/memory/messages/search': { get: { tags: ['Memory'], summary: 'Search archived message text within one allowlisted server', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'q', in: 'query', required: true, schema: { type: 'string', maxLength: 200 } }, { name: 'channelId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Matching archived messages') } } },
    '/api/v1/guilds/{guildId}/memory/snapshot': { get: { tags: ['Memory'], summary: 'Read the latest saved server structure snapshot', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Server snapshot') } } },
    '/api/v1/activity': { get: { tags: ['Status'], summary: 'Privacy-limited activity summary without message bodies', 'x-required-scope': 'read', responses: { '200': ok('Activity summary') } } },
    '/api/v1/capabilities': { get: { tags: ['Status'], summary: 'Available API capabilities and write approval rules', 'x-required-scope': 'read', responses: { '200': ok('Capabilities') } } },
    '/api/v1/actions/audit': { get: { tags: ['Actions'], summary: 'Read redacted in-memory action audit metadata', 'x-required-scope': 'review', responses: { '200': ok('Audit metadata') } } },
    '/api/v1/actions/pending': { get: { tags: ['Actions'], summary: 'List pending actions for Companion review', 'x-required-scope': 'review', responses: { '200': ok('Pending proposals', { '$ref': '#/components/schemas/PendingActions' }) } } },
    '/api/v1/actions/reactions': {
      post: { tags: ['Actions'], summary: 'Propose adding a Unicode or custom emoji reaction; Companion approval required', 'x-required-scope': 'propose',
        requestBody: json({ type: 'object', required: ['channelId', 'messageId', 'emoji'], properties: { channelId: { '$ref': '#/components/schemas/Snowflake' }, messageId: { '$ref': '#/components/schemas/Snowflake' }, emoji: { type: 'string', minLength: 1, maxLength: 100 } } }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/messages': {
      post: { tags: ['Actions'], summary: 'Propose sending a message; Companion approval required', 'x-required-scope': 'propose',
        requestBody: json({ '$ref': '#/components/schemas/MessageInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }), '400': ok('Invalid proposal', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/actions/messages/{messageId}/replies': {
      post: { tags: ['Actions'], summary: 'Propose a reply; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        requestBody: json({ '$ref': '#/components/schemas/ReplyInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/threads': {
      post: { tags: ['Actions'], summary: 'Propose creating a public thread; Companion approval required', 'x-required-scope': 'propose',
        requestBody: json({ '$ref': '#/components/schemas/ThreadInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/forums/{channelId}/posts': {
      post: { tags: ['Actions'], summary: 'Propose creating a Forum post; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        requestBody: json({ type: 'object', required: ['name', 'content'], properties: { name: { type: 'string', minLength: 1, maxLength: 100 }, content: { type: 'string', minLength: 1, maxLength: 2000 } } }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/messages/{messageId}': {
      patch: { tags: ['Actions'], summary: 'Propose editing an Aster-authored message; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        requestBody: json({ '$ref': '#/components/schemas/EditInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } },
      delete: { tags: ['Actions'], summary: 'Propose deleting an Aster-authored message; two-step Companion confirmation required', 'x-required-scope': 'propose',
        parameters: [{ name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        requestBody: json({ '$ref': '#/components/schemas/DeleteInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/{actionId}/approve': {
      post: { tags: ['Actions'], summary: 'Approve a proposal; Companion credential only', 'x-required-scope': 'approve',
        parameters: [{ name: 'actionId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: json({ '$ref': '#/components/schemas/ApproveInput' }),
        responses: { '200': ok('Action result', { '$ref': '#/components/schemas/ActionResult' }), '409': ok('Proposal expired or already resolved', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/actions/{actionId}/reject': {
      post: { tags: ['Actions'], summary: 'Reject a proposal; Companion credential only', 'x-required-scope': 'reject',
        parameters: [{ name: 'actionId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': ok('Rejected', { '$ref': '#/components/schemas/ActionResult' }) } }
    }
  }
};

module.exports = { openApiDocument };
 } }], responses: { '200': ok('Runtime journal'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }), '404': ok('Archive not found', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/agent/tasks': { get: { tags: ['Agent'], summary: 'List durable tasks by status and priority; owner Companion only', 'x-required-scope': 'read', responses: { '200': ok('Task queue'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/agent/tasks/{taskId}': { get: { tags: ['Agent'], summary: 'Read one durable task and its checkpoints', 'x-required-scope': 'read', parameters: [{ name: 'taskId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': ok('Task details'), '404': ok('Task not found', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/agent/tasks/{taskId}/{action}': { post: { tags: ['Agent'], summary: 'Owner Companion task controls: pause, resume, cancel or add a reflection', description: 'Resume requires explicit approval and the existing replay-safety/idempotency checks. Reflections are concise owner notes saved as tasked thoughts; they are not instructions.', 'x-required-scope': 'read', parameters: [{ name: 'taskId', in: 'path', required: true, schema: { type: 'string' } }, { name: 'action', in: 'path', required: true, schema: { type: 'string', enum: ['pause','resume','cancel','reflect'] } }], requestBody: json({ type: 'object', additionalProperties: false, properties: { approved: { type: 'boolean' }, outcome: { type: 'string', maxLength: 800 }, learned: { type: 'string', maxLength: 800 }, improvement: { type: 'string', maxLength: 800 } } }), responses: { '200': ok('Task control result'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }), '409': ok('Unsafe or invalid task transition', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/agent/chat': {
      post: { tags: ['Agent'], summary: 'Submit a private Companion message to the provider-neutral runtime', description: 'Requires the dedicated Companion credential and a configured authorised owner. While the runtime is disabled, the message is stored in the temporary local session and context is prepared, but no model request is made.', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['message'], properties: { message: { type: 'string', minLength: 1, maxLength: 12000 }, sessionId: { type: 'string', maxLength: 80 }, guildId: { '$ref': '#/components/schemas/Snowflake' } } }),
        responses: { '200': ok('Agent result or disabled-runtime status'), '403': ok('Companion or owner authority required', { '$ref': '#/components/schemas/Error' }), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/identity/status': {
      get: { tags: ['Identity'], summary: 'Read owner Companion identity mode and profile count', 'x-required-scope': 'read',
        responses: { '200': ok('Identity status'), '403': ok('Companion owner authentication required', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/identity/mode': {
      post: { tags: ['Identity'], summary: 'Set Aster activity mode', description: 'Companion-only owner operation. Persists locally; does not change protected identity, permissions, provider state or safety rules.', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['mode'], additionalProperties: false, properties: { mode: { type: 'string', enum: ['balanced', 'focused', 'creative', 'quiet'] } } }),
        responses: { '200': ok('Updated activity mode'), '400': ok('Unknown mode', { '$ref': '#/components/schemas/Error' }), '403': ok('Companion owner authentication required', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/identity/server-profile': {
      get: { tags: ['Identity'], summary: 'Read one allowlisted server identity profile', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'query', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Server profile'), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } },
      post: { tags: ['Identity'], summary: 'Save one server-specific identity profile', description: 'Creator-only Companion operation. Purpose and style are limited to 500 characters each and remain isolated to the selected guild.', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['guildId', 'profile'], additionalProperties: false, properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, profile: { type: 'object', additionalProperties: false, properties: { purpose: { type: 'string', maxLength: 500 }, style: { type: 'string', maxLength: 500 } } } } }),
        responses: { '200': ok('Saved server profile'), '400': ok('Invalid profile', { '$ref': '#/components/schemas/Error' }), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/identity/server-profile/clear': {
      post: { tags: ['Identity'], summary: 'Clear one server-specific identity profile', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['guildId'], additionalProperties: false, properties: { guildId: { '$ref': '#/components/schemas/Snowflake' } } }),
        responses: { '200': ok('Cleared server profile'), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/tools': {
      get: { tags: ['Tools'], summary: 'List registered local tools and their strict input schemas', 'x-required-scope': 'read',
        responses: { '200': ok('Registered tools; handlers and credentials are never returned', { type: 'object', properties: { tools: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' }, category: { type: 'string' }, risk: { type: 'string', enum: ['read-only', 'proposal'] }, requiredScope: { type: 'string' }, inputSchema: { type: 'object' } } } }, count: { type: 'integer' }, execution: { type: 'string' } } }) } }
    },
    '/api/v1/tools/execute': {
      post: { tags: ['Tools'], summary: 'Execute one registered read-only local tool', description: 'Requires a read-scoped credential. Only explicitly registered read-only tools are executable; unknown tools, unexpected input fields and cross-guild Memory access fail closed. Discord mutations remain separate approval proposals.', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['name', 'input'], additionalProperties: false, properties: { name: { type: 'string', minLength: 2, maxLength: 80 }, input: { type: 'object', additionalProperties: true } } }),
        responses: { '200': ok('Tool result'), '400': ok('Invalid tool or input', { '$ref': '#/components/schemas/Error' }), '403': ok('Insufficient scope', { '$ref': '#/components/schemas/Error' }), '404': ok('Guild or record unavailable', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/tools/audit': {
      get: { tags: ['Tools'], summary: 'Read bounded tool execution metadata', 'x-required-scope': 'review',
        responses: { '200': ok('Bounded metadata-only execution audit'), '403': ok('Review scope required', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/discord/status': { get: { tags: ['Discord'], summary: 'Discord Gateway status', 'x-required-scope': 'read', responses: { '200': ok('Discord connection') } } },
    '/api/v1/guilds': { get: { tags: ['Discord'], summary: 'List allowlisted guilds only', 'x-required-scope': 'read', responses: { '200': ok('Allowlisted guilds') } } },
    '/api/v1/guilds/{guildId}': {
      get: { tags: ['Discord'], summary: 'Get an allowlisted guild', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Guild metadata'), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/channels': {
      get: { tags: ['Discord'], summary: 'List readable channels in an allowlisted guild', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Readable channel metadata') } }
    },
    '/api/v1/guilds/{guildId}/roles': {
      get: { tags: ['Discord'], summary: 'List roles and permission bitfields in an allowlisted guild', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Guild roles', { type: 'object', properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, roles: { type: 'array', items: { '$ref': '#/components/schemas/RoleSummary' } } } }) } }
    },
    '/api/v1/guilds/{guildId}/members/{userId}': {
      get: { tags: ['Discord'], summary: 'Look up one member by ID; bulk member listing is not enabled', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'userId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Guild member profile', { '$ref': '#/components/schemas/MemberSummary' }), '404': ok('Member not found in allowlisted guild', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/channels/{channelId}/permissions': {
      get: { tags: ['Discord'], summary: 'Read channel permission overwrites and effective permissions', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'memberId', in: 'query', required: false, schema: { '$ref': '#/components/schemas/Snowflake' }, description: 'Optional member ID; omit to inspect Aster’s effective permissions.' }],
        responses: { '200': ok('Channel permissions', { '$ref': '#/components/schemas/ChannelPermissions' }) } }
    },

    '/api/v1/guilds/{guildId}/explorer': {
      get: { tags: ['Discord'], summary: 'Full allowlisted Server Explorer: profile, categories, visible channels, permissions, roles, emojis and stickers', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Server Explorer snapshot'), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/emojis': {
      get: { tags: ['Discord'], summary: 'List custom emojis and their availability and role restrictions', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Guild custom emojis') } }
    },
    '/api/v1/guilds/{guildId}/stickers': {
      get: { tags: ['Discord'], summary: 'List server stickers and metadata', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Guild stickers') } }
    },
    '/api/v1/guilds/{guildId}/channels/{channelId}': {
      get: { tags: ['Discord'], summary: 'Get visible channel details and effective bot permissions', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Channel details'), '404': ok('Channel is not visible', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/channels/{channelId}/messages': {
      get: { tags: ['Discord'], summary: 'Read recent enriched messages, embeds, attachments, stickers, reactions, replies and component metadata', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 50, default: 25 } }, { name: 'before', in: 'query', required: false, schema: { '$ref': '#/components/schemas/Snowflake' }, description: 'Fetch messages older than this message ID.' }, { name: 'after', in: 'query', required: false, schema: { '$ref': '#/components/schemas/Snowflake' }, description: 'Fetch messages newer than this message ID. Use before or after, not both.' }],
        responses: { '200': ok('Enriched channel messages'), '403': ok('Missing channel history permissions', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/channels/{channelId}/messages/{messageId}': {
      get: { tags: ['Discord'], summary: 'Fetch one enriched message by ID', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Enriched message'), '404': ok('Message not found', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/channels/{channelId}/threads': {
      get: { tags: ['Discord'], summary: 'List active threads under a visible parent channel', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Active threads') } }
    },
    '/api/v1/memory/status': { get: { tags: ['Memory'], summary: 'Read local SQLite Memory database status and protected Core inventory', 'x-required-scope': 'read', responses: { '200': ok('Memory status') } } },
    '/api/v1/memory/intelligence/status': { get: { tags: ['Memory'], summary: 'Read deterministic owner-cued Memory proposal status; no model calls or automatic promotion', 'x-required-scope': 'read', responses: { '200': ok('Memory Intelligence status') } } },
    '/api/v1/memory/verify': { get: { tags: ['Memory'], summary: 'Run a read-only SQLite integrity check', 'x-required-scope': 'read', responses: { '200': ok('SQLite integrity report') } } },
    '/api/v1/memory/optimize': { post: { tags: ['Memory'], summary: 'Optimize local SQLite Memory indexes', description: 'Owner-only operation through an authenticated Android or Windows Companion credential. This does not delete Memory records.', 'x-required-scope': 'read', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', additionalProperties: false } } } }, responses: { '200': ok('Optimization result'), '403': { description: 'Owner Companion authentication required' } } } },
    '/api/v1/memory/search': { get: { tags: ['Memory'], summary: 'Search curated records inside one allowlisted server scope', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'query', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'q', in: 'query', required: true, schema: { type: 'string', maxLength: 200 } }], responses: { '200': ok('Memory search results') } } },
    '/api/v1/guilds/{guildId}/memory/timeline': { get: { tags: ['Memory'], summary: 'Read merged chronological message revisions and captured server events', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'after', in: 'query', schema: { type: 'string', format: 'date-time' } }, { name: 'before', in: 'query', schema: { type: 'string', format: 'date-time' } }, { name: 'direction', in: 'query', schema: { type: 'string', enum: ['asc','desc'] } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200 } }], responses: { '200': ok('Historian timeline') } } },
    '/api/v1/guilds/{guildId}/memory/coverage': { get: { tags: ['Memory'], summary: 'Read per-server Historian capture coverage and limitations', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Historian coverage') } } },
    '/api/v1/guilds/{guildId}/memory/events': { get: { tags: ['Memory'], summary: 'Read persistent chronological server event history', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'type', in: 'query', schema: { type: 'string' } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500 } }, { name: 'before', in: 'query', schema: { type: 'string', format: 'date-time' } }], responses: { '200': ok('Server events') } } },
    '/api/v1/guilds/{guildId}/memory/messages': { get: { tags: ['Memory'], summary: 'Read message transcript revisions and deletion markers', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'messageId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500 } }], responses: { '200': ok('Message archive') } } },
    '/api/v1/guilds/{guildId}/memory/messages/search': { get: { tags: ['Memory'], summary: 'Search archived message text within one allowlisted server', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'q', in: 'query', required: true, schema: { type: 'string', maxLength: 200 } }, { name: 'channelId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Matching archived messages') } } },
    '/api/v1/guilds/{guildId}/memory/snapshot': { get: { tags: ['Memory'], summary: 'Read the latest saved server structure snapshot', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Server snapshot') } } },
    '/api/v1/activity': { get: { tags: ['Status'], summary: 'Privacy-limited activity summary without message bodies', 'x-required-scope': 'read', responses: { '200': ok('Activity summary') } } },
    '/api/v1/capabilities': { get: { tags: ['Status'], summary: 'Available API capabilities and write approval rules', 'x-required-scope': 'read', responses: { '200': ok('Capabilities') } } },
    '/api/v1/actions/audit': { get: { tags: ['Actions'], summary: 'Read redacted in-memory action audit metadata', 'x-required-scope': 'review', responses: { '200': ok('Audit metadata') } } },
    '/api/v1/actions/pending': { get: { tags: ['Actions'], summary: 'List pending actions for Companion review', 'x-required-scope': 'review', responses: { '200': ok('Pending proposals', { '$ref': '#/components/schemas/PendingActions' }) } } },
    '/api/v1/actions/reactions': {
      post: { tags: ['Actions'], summary: 'Propose adding a Unicode or custom emoji reaction; Companion approval required', 'x-required-scope': 'propose',
        requestBody: json({ type: 'object', required: ['channelId', 'messageId', 'emoji'], properties: { channelId: { '$ref': '#/components/schemas/Snowflake' }, messageId: { '$ref': '#/components/schemas/Snowflake' }, emoji: { type: 'string', minLength: 1, maxLength: 100 } } }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/messages': {
      post: { tags: ['Actions'], summary: 'Propose sending a message; Companion approval required', 'x-required-scope': 'propose',
        requestBody: json({ '$ref': '#/components/schemas/MessageInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }), '400': ok('Invalid proposal', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/actions/messages/{messageId}/replies': {
      post: { tags: ['Actions'], summary: 'Propose a reply; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        requestBody: json({ '$ref': '#/components/schemas/ReplyInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/threads': {
      post: { tags: ['Actions'], summary: 'Propose creating a public thread; Companion approval required', 'x-required-scope': 'propose',
        requestBody: json({ '$ref': '#/components/schemas/ThreadInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/forums/{channelId}/posts': {
      post: { tags: ['Actions'], summary: 'Propose creating a Forum post; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        requestBody: json({ type: 'object', required: ['name', 'content'], properties: { name: { type: 'string', minLength: 1, maxLength: 100 }, content: { type: 'string', minLength: 1, maxLength: 2000 } } }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/messages/{messageId}': {
      patch: { tags: ['Actions'], summary: 'Propose editing an Aster-authored message; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        requestBody: json({ '$ref': '#/components/schemas/EditInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } },
      delete: { tags: ['Actions'], summary: 'Propose deleting an Aster-authored message; two-step Companion confirmation required', 'x-required-scope': 'propose',
        parameters: [{ name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        requestBody: json({ '$ref': '#/components/schemas/DeleteInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/{actionId}/approve': {
      post: { tags: ['Actions'], summary: 'Approve a proposal; Companion credential only', 'x-required-scope': 'approve',
        parameters: [{ name: 'actionId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: json({ '$ref': '#/components/schemas/ApproveInput' }),
        responses: { '200': ok('Action result', { '$ref': '#/components/schemas/ActionResult' }), '409': ok('Proposal expired or already resolved', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/actions/{actionId}/reject': {
      post: { tags: ['Actions'], summary: 'Reject a proposal; Companion credential only', 'x-required-scope': 'reject',
        parameters: [{ name: 'actionId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': ok('Rejected', { '$ref': '#/components/schemas/ActionResult' }) } }
    }
  }
};

module.exports = { openApiDocument };
 } }], responses: { '200': ok('Runtime journal'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }), '404': ok('Archive not found', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/agent/tasks': { get: { tags: ['Agent'], summary: 'List durable tasks by status and priority; owner Companion only', 'x-required-scope': 'read', responses: { '200': ok('Task queue'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/agent/tasks/{taskId}': { get: { tags: ['Agent'], summary: 'Read one durable task and its checkpoints', 'x-required-scope': 'read', parameters: [{ name: 'taskId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': ok('Task details'), '404': ok('Task not found', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/agent/tasks/{taskId}/{action}': { post: { tags: ['Agent'], summary: 'Owner Companion task controls: pause, resume, cancel or add a reflection', description: 'Resume requires explicit approval and the existing replay-safety/idempotency checks. Reflections are concise owner notes saved as tasked thoughts; they are not instructions.', 'x-required-scope': 'read', parameters: [{ name: 'taskId', in: 'path', required: true, schema: { type: 'string' } }, { name: 'action', in: 'path', required: true, schema: { type: 'string', enum: ['pause','resume','cancel','reflect'] } }], requestBody: json({ type: 'object', additionalProperties: false, properties: { approved: { type: 'boolean' }, outcome: { type: 'string', maxLength: 800 }, learned: { type: 'string', maxLength: 800 }, improvement: { type: 'string', maxLength: 800 } } }), responses: { '200': ok('Task control result'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }), '409': ok('Unsafe or invalid task transition', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/agent/chat': {
      post: { tags: ['Agent'], summary: 'Submit a private Companion message to the provider-neutral runtime', description: 'Requires the dedicated Companion credential and a configured authorised owner. While the runtime is disabled, the message is stored in the temporary local session and context is prepared, but no model request is made.', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['message'], properties: { message: { type: 'string', minLength: 1, maxLength: 12000 }, sessionId: { type: 'string', maxLength: 80 }, guildId: { '$ref': '#/components/schemas/Snowflake' } } }),
        responses: { '200': ok('Agent result or disabled-runtime status'), '403': ok('Companion or owner authority required', { '$ref': '#/components/schemas/Error' }), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/identity/status': {
      get: { tags: ['Identity'], summary: 'Read owner Companion identity mode and profile count', 'x-required-scope': 'read',
        responses: { '200': ok('Identity status'), '403': ok('Companion owner authentication required', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/identity/mode': {
      post: { tags: ['Identity'], summary: 'Set Aster activity mode', description: 'Companion-only owner operation. Persists locally; does not change protected identity, permissions, provider state or safety rules.', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['mode'], additionalProperties: false, properties: { mode: { type: 'string', enum: ['balanced', 'focused', 'creative', 'quiet'] } } }),
        responses: { '200': ok('Updated activity mode'), '400': ok('Unknown mode', { '$ref': '#/components/schemas/Error' }), '403': ok('Companion owner authentication required', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/identity/server-profile': {
      get: { tags: ['Identity'], summary: 'Read one allowlisted server identity profile', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'query', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Server profile'), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } },
      post: { tags: ['Identity'], summary: 'Save one server-specific identity profile', description: 'Creator-only Companion operation. Purpose and style are limited to 500 characters each and remain isolated to the selected guild.', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['guildId', 'profile'], additionalProperties: false, properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, profile: { type: 'object', additionalProperties: false, properties: { purpose: { type: 'string', maxLength: 500 }, style: { type: 'string', maxLength: 500 } } } } }),
        responses: { '200': ok('Saved server profile'), '400': ok('Invalid profile', { '$ref': '#/components/schemas/Error' }), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/identity/server-profile/clear': {
      post: { tags: ['Identity'], summary: 'Clear one server-specific identity profile', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['guildId'], additionalProperties: false, properties: { guildId: { '$ref': '#/components/schemas/Snowflake' } } }),
        responses: { '200': ok('Cleared server profile'), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/tools': {
      get: { tags: ['Tools'], summary: 'List registered local tools and their strict input schemas', 'x-required-scope': 'read',
        responses: { '200': ok('Registered tools; handlers and credentials are never returned', { type: 'object', properties: { tools: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' }, category: { type: 'string' }, risk: { type: 'string', enum: ['read-only', 'proposal'] }, requiredScope: { type: 'string' }, inputSchema: { type: 'object' } } } }, count: { type: 'integer' }, execution: { type: 'string' } } }) } }
    },
    '/api/v1/tools/execute': {
      post: { tags: ['Tools'], summary: 'Execute one registered read-only local tool', description: 'Requires a read-scoped credential. Only explicitly registered read-only tools are executable; unknown tools, unexpected input fields and cross-guild Memory access fail closed. Discord mutations remain separate approval proposals.', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['name', 'input'], additionalProperties: false, properties: { name: { type: 'string', minLength: 2, maxLength: 80 }, input: { type: 'object', additionalProperties: true } } }),
        responses: { '200': ok('Tool result'), '400': ok('Invalid tool or input', { '$ref': '#/components/schemas/Error' }), '403': ok('Insufficient scope', { '$ref': '#/components/schemas/Error' }), '404': ok('Guild or record unavailable', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/tools/audit': {
      get: { tags: ['Tools'], summary: 'Read bounded tool execution metadata', 'x-required-scope': 'review',
        responses: { '200': ok('Bounded metadata-only execution audit'), '403': ok('Review scope required', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/discord/status': { get: { tags: ['Discord'], summary: 'Discord Gateway status', 'x-required-scope': 'read', responses: { '200': ok('Discord connection') } } },
    '/api/v1/guilds': { get: { tags: ['Discord'], summary: 'List allowlisted guilds only', 'x-required-scope': 'read', responses: { '200': ok('Allowlisted guilds') } } },
    '/api/v1/guilds/{guildId}': {
      get: { tags: ['Discord'], summary: 'Get an allowlisted guild', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Guild metadata'), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/channels': {
      get: { tags: ['Discord'], summary: 'List readable channels in an allowlisted guild', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Readable channel metadata') } }
    },
    '/api/v1/guilds/{guildId}/roles': {
      get: { tags: ['Discord'], summary: 'List roles and permission bitfields in an allowlisted guild', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Guild roles', { type: 'object', properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, roles: { type: 'array', items: { '$ref': '#/components/schemas/RoleSummary' } } } }) } }
    },
    '/api/v1/guilds/{guildId}/members/{userId}': {
      get: { tags: ['Discord'], summary: 'Look up one member by ID; bulk member listing is not enabled', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'userId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Guild member profile', { '$ref': '#/components/schemas/MemberSummary' }), '404': ok('Member not found in allowlisted guild', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/channels/{channelId}/permissions': {
      get: { tags: ['Discord'], summary: 'Read channel permission overwrites and effective permissions', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'memberId', in: 'query', required: false, schema: { '$ref': '#/components/schemas/Snowflake' }, description: 'Optional member ID; omit to inspect Aster’s effective permissions.' }],
        responses: { '200': ok('Channel permissions', { '$ref': '#/components/schemas/ChannelPermissions' }) } }
    },

    '/api/v1/guilds/{guildId}/explorer': {
      get: { tags: ['Discord'], summary: 'Full allowlisted Server Explorer: profile, categories, visible channels, permissions, roles, emojis and stickers', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Server Explorer snapshot'), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/emojis': {
      get: { tags: ['Discord'], summary: 'List custom emojis and their availability and role restrictions', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Guild custom emojis') } }
    },
    '/api/v1/guilds/{guildId}/stickers': {
      get: { tags: ['Discord'], summary: 'List server stickers and metadata', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Guild stickers') } }
    },
    '/api/v1/guilds/{guildId}/channels/{channelId}': {
      get: { tags: ['Discord'], summary: 'Get visible channel details and effective bot permissions', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Channel details'), '404': ok('Channel is not visible', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/channels/{channelId}/messages': {
      get: { tags: ['Discord'], summary: 'Read recent enriched messages, embeds, attachments, stickers, reactions, replies and component metadata', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 50, default: 25 } }, { name: 'before', in: 'query', required: false, schema: { '$ref': '#/components/schemas/Snowflake' }, description: 'Fetch messages older than this message ID.' }, { name: 'after', in: 'query', required: false, schema: { '$ref': '#/components/schemas/Snowflake' }, description: 'Fetch messages newer than this message ID. Use before or after, not both.' }],
        responses: { '200': ok('Enriched channel messages'), '403': ok('Missing channel history permissions', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/channels/{channelId}/messages/{messageId}': {
      get: { tags: ['Discord'], summary: 'Fetch one enriched message by ID', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Enriched message'), '404': ok('Message not found', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/guilds/{guildId}/channels/{channelId}/threads': {
      get: { tags: ['Discord'], summary: 'List active threads under a visible parent channel', 'x-required-scope': 'read',
        parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        responses: { '200': ok('Active threads') } }
    },
    '/api/v1/memory/status': { get: { tags: ['Memory'], summary: 'Read local SQLite Memory database status and protected Core inventory', 'x-required-scope': 'read', responses: { '200': ok('Memory status') } } },
    '/api/v1/memory/intelligence/status': { get: { tags: ['Memory'], summary: 'Read deterministic owner-cued Memory proposal status; no model calls or automatic promotion', 'x-required-scope': 'read', responses: { '200': ok('Memory Intelligence status') } } },
    '/api/v1/memory/verify': { get: { tags: ['Memory'], summary: 'Run a read-only SQLite integrity check', 'x-required-scope': 'read', responses: { '200': ok('SQLite integrity report') } } },
    '/api/v1/memory/optimize': { post: { tags: ['Memory'], summary: 'Optimize local SQLite Memory indexes', description: 'Owner-only operation through an authenticated Android or Windows Companion credential. This does not delete Memory records.', 'x-required-scope': 'read', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', additionalProperties: false } } } }, responses: { '200': ok('Optimization result'), '403': { description: 'Owner Companion authentication required' } } } },
    '/api/v1/memory/search': { get: { tags: ['Memory'], summary: 'Search curated records inside one allowlisted server scope', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'query', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'q', in: 'query', required: true, schema: { type: 'string', maxLength: 200 } }], responses: { '200': ok('Memory search results') } } },
    '/api/v1/guilds/{guildId}/memory/timeline': { get: { tags: ['Memory'], summary: 'Read merged chronological message revisions and captured server events', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'after', in: 'query', schema: { type: 'string', format: 'date-time' } }, { name: 'before', in: 'query', schema: { type: 'string', format: 'date-time' } }, { name: 'direction', in: 'query', schema: { type: 'string', enum: ['asc','desc'] } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200 } }], responses: { '200': ok('Historian timeline') } } },
    '/api/v1/guilds/{guildId}/memory/coverage': { get: { tags: ['Memory'], summary: 'Read per-server Historian capture coverage and limitations', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Historian coverage') } } },
    '/api/v1/guilds/{guildId}/memory/events': { get: { tags: ['Memory'], summary: 'Read persistent chronological server event history', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'type', in: 'query', schema: { type: 'string' } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500 } }, { name: 'before', in: 'query', schema: { type: 'string', format: 'date-time' } }], responses: { '200': ok('Server events') } } },
    '/api/v1/guilds/{guildId}/memory/messages': { get: { tags: ['Memory'], summary: 'Read message transcript revisions and deletion markers', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'messageId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500 } }], responses: { '200': ok('Message archive') } } },
    '/api/v1/guilds/{guildId}/memory/messages/search': { get: { tags: ['Memory'], summary: 'Search archived message text within one allowlisted server', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'q', in: 'query', required: true, schema: { type: 'string', maxLength: 200 } }, { name: 'channelId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Matching archived messages') } } },
    '/api/v1/guilds/{guildId}/memory/snapshot': { get: { tags: ['Memory'], summary: 'Read the latest saved server structure snapshot', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Server snapshot') } } },
    '/api/v1/activity': { get: { tags: ['Status'], summary: 'Privacy-limited activity summary without message bodies', 'x-required-scope': 'read', responses: { '200': ok('Activity summary') } } },
    '/api/v1/capabilities': { get: { tags: ['Status'], summary: 'Available API capabilities and write approval rules', 'x-required-scope': 'read', responses: { '200': ok('Capabilities') } } },
    '/api/v1/actions/audit': { get: { tags: ['Actions'], summary: 'Read redacted in-memory action audit metadata', 'x-required-scope': 'review', responses: { '200': ok('Audit metadata') } } },
    '/api/v1/actions/pending': { get: { tags: ['Actions'], summary: 'List pending actions for Companion review', 'x-required-scope': 'review', responses: { '200': ok('Pending proposals', { '$ref': '#/components/schemas/PendingActions' }) } } },
    '/api/v1/actions/reactions': {
      post: { tags: ['Actions'], summary: 'Propose adding a Unicode or custom emoji reaction; Companion approval required', 'x-required-scope': 'propose',
        requestBody: json({ type: 'object', required: ['channelId', 'messageId', 'emoji'], properties: { channelId: { '$ref': '#/components/schemas/Snowflake' }, messageId: { '$ref': '#/components/schemas/Snowflake' }, emoji: { type: 'string', minLength: 1, maxLength: 100 } } }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/messages': {
      post: { tags: ['Actions'], summary: 'Propose sending a message; Companion approval required', 'x-required-scope': 'propose',
        requestBody: json({ '$ref': '#/components/schemas/MessageInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }), '400': ok('Invalid proposal', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/actions/messages/{messageId}/replies': {
      post: { tags: ['Actions'], summary: 'Propose a reply; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        requestBody: json({ '$ref': '#/components/schemas/ReplyInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/threads': {
      post: { tags: ['Actions'], summary: 'Propose creating a public thread; Companion approval required', 'x-required-scope': 'propose',
        requestBody: json({ '$ref': '#/components/schemas/ThreadInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/forums/{channelId}/posts': {
      post: { tags: ['Actions'], summary: 'Propose creating a Forum post; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        requestBody: json({ type: 'object', required: ['name', 'content'], properties: { name: { type: 'string', minLength: 1, maxLength: 100 }, content: { type: 'string', minLength: 1, maxLength: 2000 } } }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/messages/{messageId}': {
      patch: { tags: ['Actions'], summary: 'Propose editing an Aster-authored message; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        requestBody: json({ '$ref': '#/components/schemas/EditInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } },
      delete: { tags: ['Actions'], summary: 'Propose deleting an Aster-authored message; two-step Companion confirmation required', 'x-required-scope': 'propose',
        parameters: [{ name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }],
        requestBody: json({ '$ref': '#/components/schemas/DeleteInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/{actionId}/approve': {
      post: { tags: ['Actions'], summary: 'Approve a proposal; Companion credential only', 'x-required-scope': 'approve',
        parameters: [{ name: 'actionId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: json({ '$ref': '#/components/schemas/ApproveInput' }),
        responses: { '200': ok('Action result', { '$ref': '#/components/schemas/ActionResult' }), '409': ok('Proposal expired or already resolved', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/actions/{actionId}/reject': {
      post: { tags: ['Actions'], summary: 'Reject a proposal; Companion credential only', 'x-required-scope': 'reject',
        parameters: [{ name: 'actionId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': ok('Rejected', { '$ref': '#/components/schemas/ActionResult' }) } }
    }
  }
};

module.exports = { openApiDocument };
