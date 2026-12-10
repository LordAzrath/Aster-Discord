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
    { name: 'Status' }, { name: 'Agent' }, { name: 'Identity', description: 'Owner-only identity and server adaptation controls exposed only to authenticated Companion clients.' }, { name: 'Tools' }, { name: 'Memory', description: 'Local SQLite-backed scoped Memory and Historian tools.' }, { name: 'Convenience', description: 'Owner-only Companion convenience settings and safe parsing helpers.' }, { name: 'Discord' }, { name: 'Actions', description: 'Write requests create pending proposals. Companion credentials are required to approve or reject.' }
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
    '/api/v1/agent/tasks': {
      get: { tags: ['Agent'], summary: 'List durable tasks by status and priority; owner Companion only', 'x-required-scope': 'read', responses: { '200': ok('Task queue'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }) } },
      post: { tags: ['Agent'], summary: 'Create a durable owner task with optional message references', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['title'], properties: { title: { type: 'string', maxLength: 180 }, goal: { type: 'string', maxLength: 4000 }, priority: { type: 'integer', minimum: 1, maximum: 5 }, labels: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 40 } }, category: { type: 'string', maxLength: 40 }, deadlineAt: { type: 'string', format: 'date-time' }, milestones: { type: 'array', maxItems: 20 }, references: { type: 'array', maxItems: 20 } } }), responses: { '201': ok('Created durable task'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/agent/tasks/{taskId}': {
      get: { tags: ['Agent'], summary: 'Read one durable task and its checkpoints', 'x-required-scope': 'read', parameters: [{ name: 'taskId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': ok('Task details'), '404': ok('Task not found', { '$ref': '#/components/schemas/Error' }) } },
      patch: { tags: ['Agent'], summary: 'Edit task labels, category, deadline or milestones', 'x-required-scope': 'read', parameters: [{ name: 'taskId', in: 'path', required: true, schema: { type: 'string' } }], requestBody: json({ type: 'object', properties: { labels: { type: 'array', maxItems: 20, items: { type: 'string' } }, category: { type: 'string' }, deadlineAt: { type: ['string','null'], format: 'date-time' }, milestones: { type: 'array', maxItems: 20 } } }), responses: { '200': ok('Updated task') } }
    },
    '/api/v1/agent/tasks/{taskId}/comments': { post: { tags: ['Agent'], summary: 'Add an owner-authenticated task comment', 'x-required-scope': 'read', parameters: [{ name: 'taskId', in: 'path', required: true, schema: { type: 'string' } }], requestBody: json({ type: 'object', required: ['comment'], properties: { comment: { type: 'string', maxLength: 1000 } } }), responses: { '201': ok('Task with new comment') } } },
    '/api/v1/agent/tasks/{taskId}/snooze': { post: { tags: ['Agent'], summary: 'Snooze an active task until a future date-time; owner only', 'x-required-scope': 'read', parameters: [{ name: 'taskId', in: 'path', required: true, schema: { type: 'string' } }], requestBody: json({ type: 'object', required: ['until'], properties: { until: { type: 'string', format: 'date-time' } } }), responses: { '200': ok('Snoozed task'), '400': ok('Invalid snooze time', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/agent/tasks/{taskId}/references': { post: { tags: ['Agent'], summary: 'Attach a safe http(s) or aster: reference to a task', 'x-required-scope': 'read', parameters: [{ name: 'taskId', in: 'path', required: true, schema: { type: 'string' } }], requestBody: json({ type: 'object', required: ['reference'], properties: { reference: { type: 'object', required: ['label','uri'], properties: { label: { type: 'string', maxLength: 100 }, uri: { type: 'string', maxLength: 500, pattern: '^(https?://|aster:)' } } } } }), responses: { '201': ok('Task with new reference') } } },
    '/api/v1/agent/tasks/{taskId}/{action}': { post: { tags: ['Agent'], summary: 'Owner Companion task controls: pause, resume, cancel, reflect, snooze, assign ownership or hand over', description: 'Resume requires explicit approval and existing replay-safety checks. Snoozing hides a task from the default queue until its due time; it does not run a background scheduler. Reflections are concise owner notes, not instructions.', 'x-required-scope': 'read', parameters: [{ name: 'taskId', in: 'path', required: true, schema: { type: 'string' } }, { name: 'action', in: 'path', required: true, schema: { type: 'string', enum: ['pause','resume','cancel','reflect','snooze','unsnooze','ownership','handover'] } }], requestBody: json({ type: 'object', additionalProperties: false, properties: { approved: { type: 'boolean' }, outcome: { type: 'string', maxLength: 800 }, learned: { type: 'string', maxLength: 800 }, improvement: { type: 'string', maxLength: 800 } } }), responses: { '200': ok('Task control result'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }), '409': ok('Unsafe or invalid task transition', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/agent/tasks/{taskId}/package': { get: { tags: ['Agent'], summary: 'Build a bounded copyable result package from one task; owner Companion only', 'x-required-scope': 'read', parameters: [{ name: 'taskId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': ok('Task result package'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/agent/chat': {
      post: { tags: ['Agent'], summary: 'Submit a private Companion message to the provider-neutral runtime', description: 'Requires the dedicated Companion credential and a configured authorised owner. While the runtime is disabled, the message is stored in the temporary local session and context is prepared, but no model request is made.', 'x-required-scope': 'read',
        requestBody: json({ type: 'object', required: ['message'], properties: { message: { type: 'string', minLength: 1, maxLength: 12000 }, sessionId: { type: 'string', maxLength: 80 }, guildId: { '$ref': '#/components/schemas/Snowflake' } } }),
        responses: { '200': ok('Agent result or disabled-runtime status'), '403': ok('Companion or owner authority required', { '$ref': '#/components/schemas/Error' }), '404': ok('Guild is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/identity/status': {
      get: { tags: ['Identity'], summary: 'Read owner Companion identity mode and profile count', 'x-required-scope': 'read',
        responses: { '200': ok('Identity status'), '403': ok('Companion owner authentication required', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/workspace/calendar': {
      get: { tags: ['Agent'], summary: 'List owner calendar events and countdowns', 'x-required-scope': 'read', responses: { '200': ok('Calendar events') } },
      post: { tags: ['Agent'], summary: 'Create a persistent calendar event', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['title','startAt'], properties: { title: { type: 'string', maxLength: 120 }, startAt: { type: 'string', format: 'date-time' }, endAt: { type: 'string', format: 'date-time' }, timezone: { type: 'string' }, guildId: { '$ref': '#/components/schemas/Snowflake' } } }), responses: { '201': ok('Created calendar event') } }
    },
    '/api/v1/workspace/calendar/{eventId}': { patch: { tags: ['Agent'], summary: 'Update or cancel a calendar event', 'x-required-scope': 'propose', parameters: [{ name: 'eventId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: json({ type: 'object' }), responses: { '200': ok('Updated calendar event') } } },
    '/api/v1/workspace/quiet-hours': {
      get: { tags: ['Agent'], summary: 'Read quiet-hours preferences', 'x-required-scope': 'read', responses: { '200': ok('Quiet hours') } },
      post: { tags: ['Agent'], summary: 'Set local quiet hours and timezone; no scheduler is activated', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['enabled','start','end','timezone'], properties: { enabled: { type: 'boolean' }, start: { type: 'string', pattern: '24-hour HH:MM' }, end: { type: 'string', pattern: '24-hour HH:MM' }, timezone: { type: 'string' } } }), responses: { '200': ok('Updated quiet hours') } }
    },
    '/api/v1/workspace/event-rule-history': { get: { tags: ['Agent'], summary: 'List bounded history of matched custom event rules', 'x-required-scope': 'read', responses: { '200': ok('Event rule match history') } } },
    '/api/v1/workspace/event-rules': {
      get: { tags: ['Agent'], summary: 'List custom event definitions; rule actions are never automatically executed', 'x-required-scope': 'read', responses: { '200': ok('Event rules') } },
      post: { tags: ['Agent'], summary: 'Create a bounded event rule with structured conditions and proposal descriptions only', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['name'], properties: { name: { type: 'string', maxLength: 100 }, enabled: { type: 'boolean' }, priority: { type: 'integer', minimum: 1, maximum: 5 }, cooldownSeconds: { type: 'integer', minimum: 0, maximum: 86400 }, conditions: { type: 'object' }, actions: { type: 'array', maxItems: 10 } } }), responses: { '201': ok('Created event rule') } }
    },
    '/api/v1/workspace/event-rules/{ruleId}/enabled': { post: { tags: ['Agent'], summary: 'Enable or disable a custom event rule', 'x-required-scope': 'propose', parameters: [{ name: 'ruleId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: json({ type: 'object', required: ['enabled'], properties: { enabled: { type: 'boolean' } } }), responses: { '200': ok('Updated event rule') } } },
    '/api/v1/workspace/scheduled-actions': {
      get: { tags: ['Actions'], summary: 'List scheduled action drafts; no automatic execution is enabled', 'x-required-scope': 'read', responses: { '200': ok('Scheduled action drafts') } },
      post: { tags: ['Actions'], summary: 'Create a future Discord action draft; normal approval and execution integration is still required', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['type','runAt','payload'], properties: { type: { type: 'string', enum: ['send_message','add_reaction','create_thread'] }, runAt: { type: 'string', format: 'date-time' }, guildId: { '$ref': '#/components/schemas/Snowflake' }, payload: { type: 'object' } } }), responses: { '201': ok('Scheduled action draft') } }
    },
    '/api/v1/workspace/scheduled-actions/{actionId}/approve': { post: { tags: ['Actions'], summary: 'Record explicit approval on a scheduled draft; does not execute it', 'x-required-scope': 'propose', parameters: [{ name: 'actionId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: json({ type: 'object', required: ['approved'], properties: { approved: { type: 'boolean' } } }), responses: { '200': ok('Approved pending integration') } } },
    '/api/v1/workspace/member-notes': {
      get: { tags: ['Memory'], summary: 'List owner-only member notes for one allowlisted server', 'x-required-scope': 'read', responses: { '200': ok('Member notes') } },
      post: { tags: ['Memory'], summary: 'Add an owner-only note for a member in an allowlisted server', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['guildId','userId','note'], properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, userId: { '$ref': '#/components/schemas/Snowflake' }, note: { type: 'string', maxLength: 1000 } } }), responses: { '201': ok('Created member note') } }
    },
    '/api/v1/workspace/resources': {
      get: { tags: ['Memory'], summary: 'List owner-maintained server resource links', 'x-required-scope': 'read', responses: { '200': ok('Server resources') } },
      post: { tags: ['Memory'], summary: 'Add a server resource index entry', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['guildId','title','url'], properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, title: { type: 'string' }, url: { type: 'string', format: 'uri' } } }), responses: { '201': ok('Created resource') } }
    },
    '/api/v1/workspace/event-bookmarks': {
      get: { tags: ['Memory'], summary: 'List bookmarked event references for an allowlisted server', 'x-required-scope': 'read', responses: { '200': ok('Event bookmarks') } },
      post: { tags: ['Memory'], summary: 'Bookmark a server event reference', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['guildId','eventId'], properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, eventId: { type: 'string' }, note: { type: 'string' } } }), responses: { '201': ok('Event bookmark') } }
    },
    '/api/v1/workspace/message-bookmarks': {
      get: { tags: ['Memory'], summary: 'List owner-only message reference bookmarks in one allowlisted server', 'x-required-scope': 'read', responses: { '200': ok('Message bookmarks') } },
      post: { tags: ['Memory'], summary: 'Bookmark a Discord message by ID without copying its content', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['guildId','channelId','messageId'], properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, channelId: { '$ref': '#/components/schemas/Snowflake' }, messageId: { '$ref': '#/components/schemas/Snowflake' }, note: { type: 'string', maxLength: 300 } } }), responses: { '201': ok('Message bookmark') } }
    },
    '/api/v1/workspace/message-bookmarks/{messageId}/annotations': { post: { tags: ['Memory'], summary: 'Add a private owner annotation to a bookmarked message', 'x-required-scope': 'propose', parameters: [{ name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }], requestBody: json({ type: 'object', required: ['guildId','note'], properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, note: { type: 'string', maxLength: 1000 } } }), responses: { '201': ok('Message bookmark annotation') } } },
    '/api/v1/workspace/message-quote': { get: { tags: ['Discord'], summary: 'Build an attributed quote from one visible message without sending it', description: 'The response includes allowedMentions.parse=[] so copying the quote into a Discord action does not automatically ping users or roles.', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'query', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'query', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'messageId', in: 'query', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Attributed quote preview'), '403': ok('Discord read permissions required', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/workspace/role-presets': {
      get: { tags: ['Discord'], summary: 'List owner-defined role assignment templates for one allowlisted server; no roles are changed', 'x-required-scope': 'read', responses: { '200': ok('Role presets') } },
      post: { tags: ['Discord'], summary: 'Create an inert role assignment template; execution still needs hierarchy and permission checks plus approval', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['guildId','name','roleIds'], properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, name: { type: 'string' }, roleIds: { type: 'array', minItems: 1, maxItems: 20, items: { '$ref': '#/components/schemas/Snowflake' } } } }), responses: { '201': ok('Role preset') } }
    },
    '/api/v1/workspace/welcome-profile': {
      get: { tags: ['Discord'], summary: 'Read a draft welcome profile for one allowlisted server', 'x-required-scope': 'read', responses: { '200': ok('Welcome profile') } },
      post: { tags: ['Discord'], summary: 'Save an inert welcome-message draft; no automatic message is sent', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['guildId','channelId','message'], properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, channelId: { '$ref': '#/components/schemas/Snowflake' }, message: { type: 'string', maxLength: 1800 } } }), responses: { '200': ok('Welcome profile') } }
    },
    '/api/v1/workspace/config-snapshots': {
      get: { tags: ['Discord'], summary: 'List read-only configuration snapshots for one allowlisted server', 'x-required-scope': 'read', responses: { '200': ok('Configuration snapshots') } },
      post: { tags: ['Discord'], summary: 'Capture a bounded read-only server configuration snapshot; no restore is performed', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['guildId'], properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, reason: { type: 'string', maxLength: 80 } } }), responses: { '201': ok('Configuration snapshot') } }
    },
    '/api/v1/workspace/channel-activity': { get: { tags: ['Discord'], summary: 'Summarise captured message history for one allowlisted channel', description: 'Counts are based on captured history and are not complete live Discord activity totals.', 'x-required-scope': 'read', responses: { '200': ok('Channel activity summary') } } },
    '/api/v1/workspace/member-activity': { get: { tags: ['Discord'], summary: 'Summarise captured message history for one member in one allowlisted server', description: 'Counts are based on captured history and are not complete live member activity totals.', 'x-required-scope': 'read', responses: { '200': ok('Member activity summary') } } },
    '/api/v1/workspace/provider-profiles': {
      get: { tags: ['Identity'], summary: 'List future free-provider capability metadata; no provider calls are made', 'x-required-scope': 'read', responses: { '200': ok('Provider metadata') } },
      post: { tags: ['Identity'], summary: 'Save metadata for an explicitly free future provider/model; does not connect it', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['providerId','modelId','free'], properties: { providerId: { type: 'string' }, modelId: { type: 'string' }, free: { type: 'boolean' }, capabilities: { type: 'array' }, notes: { type: 'string' } } }), responses: { '201': ok('Saved provider metadata') } }
    },
    '/api/v1/workspace/tool-results': {
      get: { tags: ['Tools'], summary: 'List bounded references to previous tool results', 'x-required-scope': 'read', responses: { '200': ok('Tool result references') } },
      post: { tags: ['Tools'], summary: 'Save a short reference to a tool result without storing its full payload', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['tool','summary'], properties: { tool: { type: 'string' }, summary: { type: 'string' }, guildId: { '$ref': '#/components/schemas/Snowflake' } } }), responses: { '201': ok('Saved tool result reference') } }
    },
    '/api/v1/identity/preferences': {
      get: { tags: ['Identity'], summary: 'Read owner identity preferences', 'x-required-scope': 'read', responses: { '200': ok('Identity preferences') } },
      post: { tags: ['Identity'], summary: 'Update display name, pronunciation, vocabulary, language, timezone, response length and interaction preferences', 'x-required-scope': 'read', requestBody: json({ type: 'object', additionalProperties: false, properties: { displayName: { type: 'string', maxLength: 40 }, responseLength: { type: 'string', enum: ['short','normal','detailed'] }, language: { type: 'string', maxLength: 16 }, timezone: { type: 'string', maxLength: 80 }, dateFormat: { type: 'string', enum: ['ISO','DMY','MDY','locale'] }, pronunciations: { type: 'object', maxProperties: 100 }, vocabulary: { type: 'array', maxItems: 100 }, interaction: { type: 'object' } } }), responses: { '200': ok('Updated identity preferences'), '403': ok('Owner Companion required', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/identity/history': { get: { tags: ['Identity'], summary: 'Read bounded identity preference and profile change history', 'x-required-scope': 'read', responses: { '200': ok('Identity change history') } } },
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
        requestBody: json({ type: 'object', required: ['name', 'input'], additionalProperties: false, properties: { name: { type: 'string', minLength: 2, maxLength: 80 }, input: { type: 'object', additionalProperties: true }, saveReference: { type: 'boolean', description: 'When true, save a bounded metadata-only reference to the result for the authenticated owner.' } } }),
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
    '/api/v1/guilds/{guildId}/roles/{roleId}/preview': { get: { tags: ['Discord'], summary: 'Preview whether a role is below Aster in the Discord role hierarchy; read-only', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'roleId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Role hierarchy preview; no role is changed'), '404': ok('Guild or role unavailable', { '$ref': '#/components/schemas/Error' }) } } },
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
    '/api/v1/guilds/{guildId}/channels/{channelId}/permission-preview': {
      get: { tags: ['Discord'], summary: 'Preview whether Aster currently has one supported channel permission', description: 'Read-only snapshot only. The permission is rechecked immediately before any write action.', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'action', in: 'query', required: true, schema: { type: 'string', enum: ['view','send','react','manageMessages','createThreads','manageChannels'] } }], responses: { '200': ok('Current effective permission preview'), '404': ok('Guild or channel is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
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
    '/api/v1/memory/maintenance': { get: { tags: ['Memory'], summary: 'Read an owner-only advisory Memory maintenance report; never mutates records', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'query', required: false, schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Read-only maintenance report'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/memory/timeline': { get: { tags: ['Memory'], summary: 'Read one curated Memory record revision timeline; owner Companion only', 'x-required-scope': 'read', parameters: [{ name: 'recordId', in: 'query', required: true, schema: { type: 'string' } }, { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 100 } }], responses: { '200': ok('Chronological record revisions'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/memory/status': { get: { tags: ['Memory'], summary: 'Read local SQLite Memory database status and protected Core inventory', 'x-required-scope': 'read', responses: { '200': ok('Memory status') } } },
    '/api/v1/memory/intelligence/status': { get: { tags: ['Memory'], summary: 'Read deterministic owner-cued Memory proposal status; no model calls or automatic promotion', 'x-required-scope': 'read', responses: { '200': ok('Memory Intelligence status') } } },
    '/api/v1/memory/verify': { get: { tags: ['Memory'], summary: 'Run a read-only SQLite integrity check', 'x-required-scope': 'read', responses: { '200': ok('SQLite integrity report') } } },
    '/api/v1/memory/optimize': { post: { tags: ['Memory'], summary: 'Optimize local SQLite Memory indexes', description: 'Owner-only operation through an authenticated Android or Windows Companion credential. This does not delete Memory records.', 'x-required-scope': 'read', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', additionalProperties: false } } } }, responses: { '200': ok('Optimization result'), '403': { description: 'Owner Companion authentication required' } } } },
    '/api/v1/memory/search': { get: { tags: ['Memory'], summary: 'Search curated records inside one allowlisted server scope', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'query', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'q', in: 'query', required: true, schema: { type: 'string', maxLength: 200 } }], responses: { '200': ok('Memory search results') } } },
    '/api/v1/memory/records': {
      get: { tags: ['Memory'], summary: 'List or search records in an owner-authorised Memory scope', 'x-required-scope': 'read', parameters: [{ name: 'scope', in: 'query', required: false, schema: { type: 'string', enum: ['misc','user','server'] } }, { name: 'guildId', in: 'query', required: false, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'query', in: 'query', required: false, schema: { type: 'string', maxLength: 200 } }], responses: { '200': ok('Scoped Memory records'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }) } },
      post: { tags: ['Memory'], summary: 'Create one Memory record in an owner-authorised scope', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['title','body'], properties: { title: { type: 'string', maxLength: 180 }, body: { type: 'string' }, type: { type: 'string' }, scope: { type: 'string', enum: ['misc','user','server'] }, guildId: { '$ref': '#/components/schemas/Snowflake' }, tags: { type: 'array', maxItems: 30, items: { type: 'string' } } } }), responses: { '201': ok('Created Memory record'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/memory/records/export': { post: { tags: ['Memory'], summary: 'Export 1–100 explicitly selected owner-visible Memory records as JSON', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['ids'], properties: { ids: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'string' } } } }), responses: { '200': ok('Selective Memory export'), '404': ok('A selected record is unavailable in the authorised scope', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/memory/records/{recordId}': {
      get: { tags: ['Memory'], summary: 'Read one owner-visible Memory record by exact ID', 'x-required-scope': 'read', parameters: [{ name: 'recordId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': ok('Memory record'), '404': ok('Record not found in authorised scope', { '$ref': '#/components/schemas/Error' }) } },
      patch: { tags: ['Memory'], summary: 'Edit an owner-visible Memory record, including tags', 'x-required-scope': 'propose', parameters: [{ name: 'recordId', in: 'path', required: true, schema: { type: 'string' } }], requestBody: json({ type: 'object', additionalProperties: false, properties: { title: { type: 'string' }, type: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, confidence: { type: 'number' }, source: { type: 'string' }, body: { type: 'string' } } }), responses: { '200': ok('Updated Memory record'), '404': ok('Record not found in authorised scope', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/memory/records/{recordId}/history': { get: { tags: ['Memory'], summary: 'Read bounded revisions for one owner-visible Memory record', 'x-required-scope': 'read', parameters: [{ name: 'recordId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': ok('Memory record revisions') } } },
    '/api/v1/memory/records/{recordId}/copy': { post: { tags: ['Memory'], summary: 'Create a non-destructive copy in the same privacy scope', 'x-required-scope': 'propose', parameters: [{ name: 'recordId', in: 'path', required: true, schema: { type: 'string' } }], requestBody: json({ type: 'object', properties: { title: { type: 'string', maxLength: 180 } } }), responses: { '201': ok('Copied Memory record'), '404': ok('Source record not found in authorised scope', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/memory/bookmarks': { get: { tags: ['Memory'], summary: 'List bookmarked and pinned Memory records in one owner-authorised scope', 'x-required-scope': 'read', responses: { '200': ok('Memory bookmarks') } } },
    '/api/v1/memory/categories': { get: { tags: ['Memory'], summary: 'List custom Memory categories in one owner-authorised scope', 'x-required-scope': 'read', responses: { '200': ok('Memory categories') } } },
    '/api/v1/memory/aliases': { get: { tags: ['Memory'], summary: 'Find Memory records by an exact alias', 'x-required-scope': 'read', parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string', maxLength: 80 } }], responses: { '200': ok('Memory alias matches') } } },
    '/api/v1/memory/collections': {
      get: { tags: ['Memory'], summary: 'List Memory collections in an owner-authorised scope', 'x-required-scope': 'read', responses: { '200': ok('Memory collections') } },
      post: { tags: ['Memory'], summary: 'Create a named Memory collection', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['name'], properties: { name: { type: 'string', maxLength: 80 }, description: { type: 'string', maxLength: 300 }, scope: { type: 'string', enum: ['misc','user','server'] }, guildId: { '$ref': '#/components/schemas/Snowflake' } } }), responses: { '201': ok('Created Memory collection') } }
    },
    '/api/v1/memory/collections/{collectionId}/{action}': { post: { tags: ['Memory'], summary: 'Add or remove an owner-visible Memory record from a same-scope collection', 'x-required-scope': 'propose', parameters: [{ name: 'collectionId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }, { name: 'action', in: 'path', required: true, schema: { type: 'string', enum: ['add','remove'] } }], requestBody: json({ type: 'object', required: ['recordId'], properties: { recordId: { type: 'string' } } }), responses: { '200': ok('Updated collection') } } },
    '/api/v1/memory/records/{recordId}/metadata': {
      get: { tags: ['Memory'], summary: 'Read bookmark, pin, category, aliases, annotations, access label and reminder metadata', 'x-required-scope': 'read', parameters: [{ name: 'recordId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': ok('Memory organisation metadata') } },
      patch: { tags: ['Memory'], summary: 'Update owner-only Memory organisation metadata; labels do not widen access', 'x-required-scope': 'propose', parameters: [{ name: 'recordId', in: 'path', required: true, schema: { type: 'string' } }], requestBody: json({ type: 'object', properties: { bookmarked: { type: 'boolean' }, pinned: { type: 'boolean' }, category: { type: 'string', maxLength: 60 }, aliases: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 80 } }, accessLabel: { type: 'string', enum: ['private','personal','server','shared'] }, expiresAt: { type: ['string','null'], format: 'date-time' }, reminderAt: { type: ['string','null'], format: 'date-time' }, sourceReferences: { type: 'array', maxItems: 20, items: { type: 'string' } } } }), responses: { '200': ok('Updated Memory metadata') } }
    },
    '/api/v1/memory/records/{recordId}/annotations': { post: { tags: ['Memory'], summary: 'Add an owner-authored annotation without replacing Memory content', 'x-required-scope': 'propose', parameters: [{ name: 'recordId', in: 'path', required: true, schema: { type: 'string' } }], requestBody: json({ type: 'object', required: ['note'], properties: { note: { type: 'string', maxLength: 1000 } } }), responses: { '201': ok('Memory annotation added') } } },
    '/api/v1/memory/records/{recordId}/compare': { get: { tags: ['Memory'], summary: 'Compare one earlier Memory revision with the current record', 'x-required-scope': 'read', parameters: [{ name: 'recordId', in: 'path', required: true, schema: { type: 'string' } }, { name: 'revision', in: 'query', required: true, schema: { type: 'integer', minimum: 1 } }], responses: { '200': ok('Revision comparison') } } },
    '/api/v1/convenience/aliases': {
      get: { tags: ['Convenience'], summary: 'List owner command aliases; local terminal invocation is available, Companion UI is not yet wired', 'x-required-scope': 'read', responses: { '200': ok('Aliases') } },
      post: { tags: ['Convenience'], summary: 'Save an owner command alias', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['name','command'], properties: { name: { type: 'string', maxLength: 40 }, command: { type: 'string', maxLength: 160 } } }), responses: { '201': ok('Saved alias') } }
    },
    '/api/v1/convenience/aliases/{name}': { delete: { tags: ['Convenience'], summary: 'Remove an owner command alias', 'x-required-scope': 'propose', parameters: [{ name: 'name', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': ok('Alias removal result') } } },
    '/api/v1/convenience/favourites': {
      get: { tags: ['Convenience'], summary: 'List favourite commands', 'x-required-scope': 'read', responses: { '200': ok('Favourite commands') } },
      post: { tags: ['Convenience'], summary: 'Add a favourite command', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['command'], properties: { command: { type: 'string', maxLength: 160 } } }), responses: { '201': ok('Favourite added') } },
      delete: { tags: ['Convenience'], summary: 'Remove a favourite command', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['command'], properties: { command: { type: 'string', maxLength: 160 } } }), responses: { '200': ok('Favourite removal result') } }
    },
    '/api/v1/convenience/reaction-presets': {
      get: { tags: ['Convenience'], summary: 'List reaction presets', 'x-required-scope': 'read', responses: { '200': ok('Reaction presets') } },
      post: { tags: ['Convenience'], summary: 'Save a bounded reaction preset', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['name','emojis'], properties: { name: { type: 'string', maxLength: 40 }, emojis: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'string', maxLength: 64 } } } }), responses: { '201': ok('Saved reaction preset') } }
    },
    '/api/v1/convenience/reaction-presets/{name}': { delete: { tags: ['Convenience'], summary: 'Remove a reaction preset', 'x-required-scope': 'propose', parameters: [{ name: 'name', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': ok('Preset removal result') } } },
    '/api/v1/convenience/history': {
      get: { tags: ['Convenience'], summary: 'Read bounded session-local command history', 'x-required-scope': 'read', responses: { '200': ok('Command history') } },
      post: { tags: ['Convenience'], summary: 'Record one command outcome in bounded session-local history', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['command'], properties: { command: { type: 'string', maxLength: 160 }, status: { type: 'string', maxLength: 30 }, source: { type: 'string', maxLength: 30 } } }), responses: { '201': ok('Recorded history entry') } }
    },
    '/api/v1/convenience/examples': { get: { tags: ['Convenience'], summary: 'Read a built-in command example', 'x-required-scope': 'read', parameters: [{ name: 'name', in: 'query', required: true, schema: { type: 'string' } }], responses: { '200': ok('Command example'), '404': ok('Example not found', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/convenience/parse-chain': { post: { tags: ['Convenience'], summary: 'Parse a bounded command chain without executing it', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['input'], properties: { input: { type: 'string', maxLength: 1000 } } }), responses: { '200': ok('Parsed commands; execution is explicitly false') } } },
    '/api/v1/guilds/{guildId}/memory/timeline': { get: { tags: ['Memory'], summary: 'Read merged chronological message revisions and captured server events', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'after', in: 'query', schema: { type: 'string', format: 'date-time' } }, { name: 'before', in: 'query', schema: { type: 'string', format: 'date-time' } }, { name: 'direction', in: 'query', schema: { type: 'string', enum: ['asc','desc'] } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200 } }], responses: { '200': ok('Historian timeline') } } },
    '/api/v1/guilds/{guildId}/memory/coverage': { get: { tags: ['Memory'], summary: 'Read per-server Historian capture coverage and limitations', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Historian coverage') } } },
    '/api/v1/guilds/{guildId}/memory/events': { get: { tags: ['Memory'], summary: 'Read persistent chronological server event history', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'type', in: 'query', schema: { type: 'string' } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500 } }, { name: 'before', in: 'query', schema: { type: 'string', format: 'date-time' } }], responses: { '200': ok('Server events') } } },
    '/api/v1/guilds/{guildId}/memory/messages': { get: { tags: ['Memory'], summary: 'Read message transcript revisions and deletion markers', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'messageId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500 } }], responses: { '200': ok('Message archive') } } },
    '/api/v1/guilds/{guildId}/memory/messages/search': { get: { tags: ['Memory'], summary: 'Search archived message text within one allowlisted server', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'q', in: 'query', required: true, schema: { type: 'string', maxLength: 200 } }, { name: 'channelId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Matching archived messages') } } },
    '/api/v1/guilds/{guildId}/memory/snapshot': { get: { tags: ['Memory'], summary: 'Read the latest saved server structure snapshot', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Server snapshot') } } },
    '/api/v1/activity': { get: { tags: ['Status'], summary: 'Privacy-limited activity summary without message bodies', 'x-required-scope': 'read', responses: { '200': ok('Activity summary') } } },
    '/api/v1/capabilities': { get: { tags: ['Status'], summary: 'Available API capabilities and write approval rules', 'x-required-scope': 'read', responses: { '200': ok('Capabilities') } } },
    '/api/v1/actions/audit': { get: { tags: ['Actions'], summary: 'Read redacted in-memory action audit metadata', 'x-required-scope': 'review', responses: { '200': ok('Audit metadata') } } },
    '/api/v1/actions/preview': { post: { tags: ['Actions'], summary: 'Validate and preview an action payload without creating a proposal or executing it; owner Companion only', description: 'Validates the payload and performs a read-only live lookup of the allowlisted channel, relevant message target and current effective permissions. This does not create a proposal or execute an action; the normal proposal and approval path still rechecks all conditions at execution time.', 'x-required-scope': 'read', requestBody: json({ type: 'object', required: ['type','input'], properties: { type: { type: 'string', enum: ['send_message','reply_to_message','create_thread','create_forum_post','edit_own_message','delete_own_message','add_reaction'] }, input: { type: 'object' } } }), responses: { '200': ok('Validated preview; no proposal created and no action executed'), '400': ok('Invalid action payload', { '$ref': '#/components/schemas/Error' }), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }) } } },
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
 }, end: { type: 'string' }, timezone: { type: 'string' } } }), responses: { '200': ok('Updated quiet hours') } }
    },
    '/api/v1/workspace/event-rules': {
      get: { tags: ['Agent'], summary: 'List custom event definitions; rules are inert until enabled and evaluated', 'x-required-scope': 'read', responses: { '200': ok('Event rules') } },
      post: { tags: ['Agent'], summary: 'Create a bounded event rule with structured conditions and proposal descriptions only', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['name'], properties: { name: { type: 'string', maxLength: 100 }, enabled: { type: 'boolean' }, priority: { type: 'integer', minimum: 1, maximum: 5 }, cooldownSeconds: { type: 'integer', minimum: 0, maximum: 86400 }, conditions: { type: 'object' }, actions: { type: 'array', maxItems: 10 } } }), responses: { '201': ok('Created event rule') } }
    },
    '/api/v1/workspace/event-rules/{ruleId}/enabled': { post: { tags: ['Agent'], summary: 'Enable or disable a custom event rule', 'x-required-scope': 'propose', parameters: [{ name: 'ruleId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: json({ type: 'object', required: ['enabled'], properties: { enabled: { type: 'boolean' } } }), responses: { '200': ok('Updated event rule') } } },
    '/api/v1/workspace/scheduled-actions': {
      get: { tags: ['Actions'], summary: 'List scheduled action drafts; no automatic execution is enabled', 'x-required-scope': 'read', responses: { '200': ok('Scheduled action drafts') } },
      post: { tags: ['Actions'], summary: 'Create a future Discord action draft; normal approval and execution integration is still required', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['type','runAt','payload'], properties: { type: { type: 'string', enum: ['send_message','add_reaction','create_thread'] }, runAt: { type: 'string', format: 'date-time' }, guildId: { '$ref': '#/components/schemas/Snowflake' }, payload: { type: 'object' } } }), responses: { '201': ok('Scheduled action draft') } }
    },
    '/api/v1/workspace/member-notes': { get: { tags: ['Memory'], summary: 'List owner-only member notes for one allowlisted server', 'x-required-scope': 'read', responses: { '200': ok('Member notes') } }, post: { tags: ['Memory'], summary: 'Add an owner-only note for one member in an allowlisted server', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['guildId','userId','note'], properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, userId: { '$ref': '#/components/schemas/Snowflake' }, note: { type: 'string', maxLength: 1000 } } }), responses: { '201': ok('Created member note') } } },
    '/api/v1/workspace/resources': { get: { tags: ['Memory'], summary: 'List owner-maintained server resource links', 'x-required-scope': 'read', responses: { '200': ok('Server resources') } }, post: { tags: ['Memory'], summary: 'Add a server resource index entry', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['guildId','title','url'], properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, title: { type: 'string' }, url: { type: 'string', format: 'uri' } } }), responses: { '201': ok('Created resource') } } },
    '/api/v1/workspace/event-bookmarks': { get: { tags: ['Memory'], summary: 'List bookmarked event references for an allowlisted server', 'x-required-scope': 'read', responses: { '200': ok('Event bookmarks') } }, post: { tags: ['Memory'], summary: 'Bookmark a server event reference', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['guildId','eventId'], properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, eventId: { type: 'string' }, note: { type: 'string' } } }), responses: { '201': ok('Event bookmark') } } },
    '/api/v1/workspace/message-bookmarks': {
      get: { tags: ['Memory'], summary: 'List owner-only message reference bookmarks in one allowlisted server', 'x-required-scope': 'read', responses: { '200': ok('Message bookmarks') } },
      post: { tags: ['Memory'], summary: 'Bookmark a Discord message by ID without copying its content', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['guildId','channelId','messageId'], properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, channelId: { '$ref': '#/components/schemas/Snowflake' }, messageId: { '$ref': '#/components/schemas/Snowflake' }, note: { type: 'string', maxLength: 300 } } }), responses: { '201': ok('Message bookmark') } }
    },
    '/api/v1/workspace/message-bookmarks/{messageId}/annotations': { post: { tags: ['Memory'], summary: 'Add a private owner annotation to a bookmarked message', 'x-required-scope': 'propose', parameters: [{ name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }], requestBody: json({ type: 'object', required: ['guildId','note'], properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, note: { type: 'string', maxLength: 1000 } } }), responses: { '201': ok('Message bookmark annotation') } } },
    '/api/v1/workspace/message-quote': { get: { tags: ['Discord'], summary: 'Build an attributed quote from one visible message without sending it', description: 'The response includes allowedMentions.parse=[] so copying the quote into a Discord action does not automatically ping users or roles.', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'query', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'query', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'messageId', in: 'query', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Attributed quote preview'), '403': ok('Discord read permissions required', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/workspace/role-presets': {
      get: { tags: ['Discord'], summary: 'List owner-defined role assignment templates for one allowlisted server; no roles are changed', 'x-required-scope': 'read', responses: { '200': ok('Role presets') } },
      post: { tags: ['Discord'], summary: 'Create an inert role assignment template; execution still needs hierarchy and permission checks plus approval', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['guildId','name','roleIds'], properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, name: { type: 'string' }, roleIds: { type: 'array', minItems: 1, maxItems: 20, items: { '$ref': '#/components/schemas/Snowflake' } } } }), responses: { '201': ok('Role preset') } }
    },
    '/api/v1/workspace/welcome-profile': {
      get: { tags: ['Discord'], summary: 'Read a draft welcome profile for one allowlisted server', 'x-required-scope': 'read', responses: { '200': ok('Welcome profile') } },
      post: { tags: ['Discord'], summary: 'Save an inert welcome-message draft; no automatic message is sent', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['guildId','channelId','message'], properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, channelId: { '$ref': '#/components/schemas/Snowflake' }, message: { type: 'string', maxLength: 1800 } } }), responses: { '200': ok('Welcome profile') } }
    },
    '/api/v1/workspace/config-snapshots': {
      get: { tags: ['Discord'], summary: 'List read-only configuration snapshots for one allowlisted server', 'x-required-scope': 'read', responses: { '200': ok('Configuration snapshots') } },
      post: { tags: ['Discord'], summary: 'Capture a bounded read-only server configuration snapshot; no restore is performed', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['guildId'], properties: { guildId: { '$ref': '#/components/schemas/Snowflake' }, reason: { type: 'string', maxLength: 80 } } }), responses: { '201': ok('Configuration snapshot') } }
    },
    '/api/v1/workspace/channel-activity': { get: { tags: ['Discord'], summary: 'Summarise captured message history for one allowlisted channel', description: 'Counts are based on captured history and are not complete live Discord activity totals.', 'x-required-scope': 'read', responses: { '200': ok('Channel activity summary') } } },
    '/api/v1/workspace/member-activity': { get: { tags: ['Discord'], summary: 'Summarise captured message history for one member in one allowlisted server', description: 'Counts are based on captured history and are not complete live member activity totals.', 'x-required-scope': 'read', responses: { '200': ok('Member activity summary') } } },
    '/api/v1/workspace/provider-profiles': { get: { tags: ['Identity'], summary: 'List future free-provider capability metadata; no provider calls are made', 'x-required-scope': 'read', responses: { '200': ok('Provider metadata') } }, post: { tags: ['Identity'], summary: 'Save metadata for an explicitly free future provider/model; does not connect it', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['providerId','modelId','free'], properties: { providerId: { type: 'string' }, modelId: { type: 'string' }, free: { type: 'boolean' }, capabilities: { type: 'array' }, notes: { type: 'string' } } }), responses: { '201': ok('Saved provider metadata') } } },
    '/api/v1/workspace/tool-results': { get: { tags: ['Tools'], summary: 'List bounded references to previous tool results', 'x-required-scope': 'read', responses: { '200': ok('Tool result references') } }, post: { tags: ['Tools'], summary: 'Save a short reference to a tool result without storing its full payload', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['tool','summary'], properties: { tool: { type: 'string' }, summary: { type: 'string' }, guildId: { '$ref': '#/components/schemas/Snowflake' } } }), responses: { '201': ok('Saved tool result reference') } } },
    '/api/v1/identity/preferences': {
      get: { tags: ['Identity'], summary: 'Read owner identity preferences', 'x-required-scope': 'read', responses: { '200': ok('Identity preferences') } },
      post: { tags: ['Identity'], summary: 'Update display name, pronunciation, vocabulary, language, timezone, response length and interaction preferences', 'x-required-scope': 'read', requestBody: json({ type: 'object', additionalProperties: false, properties: { displayName: { type: 'string', maxLength: 40 }, responseLength: { type: 'string', enum: ['short','normal','detailed'] }, language: { type: 'string', maxLength: 16 }, timezone: { type: 'string', maxLength: 80 }, dateFormat: { type: 'string', enum: ['ISO','DMY','MDY','locale'] }, pronunciations: { type: 'object', maxProperties: 100 }, vocabulary: { type: 'array', maxItems: 100 }, interaction: { type: 'object' } } }), responses: { '200': ok('Updated identity preferences'), '403': ok('Owner Companion required', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/identity/history': { get: { tags: ['Identity'], summary: 'Read bounded identity preference and profile change history', 'x-required-scope': 'read', responses: { '200': ok('Identity change history') } } },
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
        requestBody: json({ type: 'object', required: ['name', 'input'], additionalProperties: false, properties: { name: { type: 'string', minLength: 2, maxLength: 80 }, input: { type: 'object', additionalProperties: true }, saveReference: { type: 'boolean', description: 'When true, save a bounded metadata-only reference to the result for the authenticated owner.' } } }),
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
    '/api/v1/guilds/{guildId}/roles/{roleId}/preview': { get: { tags: ['Discord'], summary: 'Preview whether a role is below Aster in the Discord role hierarchy; read-only', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'roleId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Role hierarchy preview; no role is changed'), '404': ok('Guild or role unavailable', { '$ref': '#/components/schemas/Error' }) } } },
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
    '/api/v1/guilds/{guildId}/channels/{channelId}/permission-preview': {
      get: { tags: ['Discord'], summary: 'Preview whether Aster currently has one supported channel permission', description: 'Read-only snapshot only. The permission is rechecked immediately before any write action.', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'action', in: 'query', required: true, schema: { type: 'string', enum: ['view','send','react','manageMessages','createThreads','manageChannels'] } }], responses: { '200': ok('Current effective permission preview'), '404': ok('Guild or channel is not allowlisted', { '$ref': '#/components/schemas/Error' }) } }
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
    '/api/v1/memory/maintenance': { get: { tags: ['Memory'], summary: 'Read an owner-only advisory Memory maintenance report; never mutates records', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'query', required: false, schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Read-only maintenance report'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/memory/timeline': { get: { tags: ['Memory'], summary: 'Read one curated Memory record revision timeline; owner Companion only', 'x-required-scope': 'read', parameters: [{ name: 'recordId', in: 'query', required: true, schema: { type: 'string' } }, { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 100 } }], responses: { '200': ok('Chronological record revisions'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/memory/status': { get: { tags: ['Memory'], summary: 'Read local SQLite Memory database status and protected Core inventory', 'x-required-scope': 'read', responses: { '200': ok('Memory status') } } },
    '/api/v1/memory/intelligence/status': { get: { tags: ['Memory'], summary: 'Read deterministic owner-cued Memory proposal status; no model calls or automatic promotion', 'x-required-scope': 'read', responses: { '200': ok('Memory Intelligence status') } } },
    '/api/v1/memory/verify': { get: { tags: ['Memory'], summary: 'Run a read-only SQLite integrity check', 'x-required-scope': 'read', responses: { '200': ok('SQLite integrity report') } } },
    '/api/v1/memory/optimize': { post: { tags: ['Memory'], summary: 'Optimize local SQLite Memory indexes', description: 'Owner-only operation through an authenticated Android or Windows Companion credential. This does not delete Memory records.', 'x-required-scope': 'read', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', additionalProperties: false } } } }, responses: { '200': ok('Optimization result'), '403': { description: 'Owner Companion authentication required' } } } },
    '/api/v1/memory/search': { get: { tags: ['Memory'], summary: 'Search curated records inside one allowlisted server scope', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'query', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'q', in: 'query', required: true, schema: { type: 'string', maxLength: 200 } }], responses: { '200': ok('Memory search results') } } },
    '/api/v1/memory/records': {
      get: { tags: ['Memory'], summary: 'List or search records in an owner-authorised Memory scope', 'x-required-scope': 'read', parameters: [{ name: 'scope', in: 'query', required: false, schema: { type: 'string', enum: ['misc','user','server'] } }, { name: 'guildId', in: 'query', required: false, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'query', in: 'query', required: false, schema: { type: 'string', maxLength: 200 } }], responses: { '200': ok('Scoped Memory records'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }) } },
      post: { tags: ['Memory'], summary: 'Create one Memory record in an owner-authorised scope', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['title','body'], properties: { title: { type: 'string', maxLength: 180 }, body: { type: 'string' }, type: { type: 'string' }, scope: { type: 'string', enum: ['misc','user','server'] }, guildId: { '$ref': '#/components/schemas/Snowflake' }, tags: { type: 'array', maxItems: 30, items: { type: 'string' } } } }), responses: { '201': ok('Created Memory record'), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/memory/records/export': { post: { tags: ['Memory'], summary: 'Export 1–100 explicitly selected owner-visible Memory records as JSON', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['ids'], properties: { ids: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'string' } } } }), responses: { '200': ok('Selective Memory export'), '404': ok('A selected record is unavailable in the authorised scope', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/memory/records/{recordId}': {
      get: { tags: ['Memory'], summary: 'Read one owner-visible Memory record by exact ID', 'x-required-scope': 'read', parameters: [{ name: 'recordId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': ok('Memory record'), '404': ok('Record not found in authorised scope', { '$ref': '#/components/schemas/Error' }) } },
      patch: { tags: ['Memory'], summary: 'Edit an owner-visible Memory record, including tags', 'x-required-scope': 'propose', parameters: [{ name: 'recordId', in: 'path', required: true, schema: { type: 'string' } }], requestBody: json({ type: 'object', additionalProperties: false, properties: { title: { type: 'string' }, type: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, confidence: { type: 'number' }, source: { type: 'string' }, body: { type: 'string' } } }), responses: { '200': ok('Updated Memory record'), '404': ok('Record not found in authorised scope', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/memory/records/{recordId}/history': { get: { tags: ['Memory'], summary: 'Read bounded revisions for one owner-visible Memory record', 'x-required-scope': 'read', parameters: [{ name: 'recordId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': ok('Memory record revisions') } } },
    '/api/v1/memory/records/{recordId}/copy': { post: { tags: ['Memory'], summary: 'Create a non-destructive copy in the same privacy scope', 'x-required-scope': 'propose', parameters: [{ name: 'recordId', in: 'path', required: true, schema: { type: 'string' } }], requestBody: json({ type: 'object', properties: { title: { type: 'string', maxLength: 180 } } }), responses: { '201': ok('Copied Memory record'), '404': ok('Source record not found in authorised scope', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/memory/bookmarks': { get: { tags: ['Memory'], summary: 'List bookmarked and pinned Memory records in one owner-authorised scope', 'x-required-scope': 'read', responses: { '200': ok('Memory bookmarks') } } },
    '/api/v1/memory/categories': { get: { tags: ['Memory'], summary: 'List custom Memory categories in one owner-authorised scope', 'x-required-scope': 'read', responses: { '200': ok('Memory categories') } } },
    '/api/v1/memory/aliases': { get: { tags: ['Memory'], summary: 'Find Memory records by an exact alias', 'x-required-scope': 'read', parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string', maxLength: 80 } }], responses: { '200': ok('Memory alias matches') } } },
    '/api/v1/memory/collections': {
      get: { tags: ['Memory'], summary: 'List Memory collections in an owner-authorised scope', 'x-required-scope': 'read', responses: { '200': ok('Memory collections') } },
      post: { tags: ['Memory'], summary: 'Create a named Memory collection', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['name'], properties: { name: { type: 'string', maxLength: 80 }, description: { type: 'string', maxLength: 300 }, scope: { type: 'string', enum: ['misc','user','server'] }, guildId: { '$ref': '#/components/schemas/Snowflake' } } }), responses: { '201': ok('Created Memory collection') } }
    },
    '/api/v1/memory/collections/{collectionId}/{action}': { post: { tags: ['Memory'], summary: 'Add or remove an owner-visible Memory record from a same-scope collection', 'x-required-scope': 'propose', parameters: [{ name: 'collectionId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }, { name: 'action', in: 'path', required: true, schema: { type: 'string', enum: ['add','remove'] } }], requestBody: json({ type: 'object', required: ['recordId'], properties: { recordId: { type: 'string' } } }), responses: { '200': ok('Updated collection') } } },
    '/api/v1/memory/records/{recordId}/metadata': {
      get: { tags: ['Memory'], summary: 'Read bookmark, pin, category, aliases, annotations, access label and reminder metadata', 'x-required-scope': 'read', parameters: [{ name: 'recordId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': ok('Memory organisation metadata') } },
      patch: { tags: ['Memory'], summary: 'Update owner-only Memory organisation metadata; labels do not widen access', 'x-required-scope': 'propose', parameters: [{ name: 'recordId', in: 'path', required: true, schema: { type: 'string' } }], requestBody: json({ type: 'object', properties: { bookmarked: { type: 'boolean' }, pinned: { type: 'boolean' }, category: { type: 'string', maxLength: 60 }, aliases: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 80 } }, accessLabel: { type: 'string', enum: ['private','personal','server','shared'] }, expiresAt: { type: ['string','null'], format: 'date-time' }, reminderAt: { type: ['string','null'], format: 'date-time' }, sourceReferences: { type: 'array', maxItems: 20, items: { type: 'string' } } } }), responses: { '200': ok('Updated Memory metadata') } }
    },
    '/api/v1/memory/records/{recordId}/annotations': { post: { tags: ['Memory'], summary: 'Add an owner-authored annotation without replacing Memory content', 'x-required-scope': 'propose', parameters: [{ name: 'recordId', in: 'path', required: true, schema: { type: 'string' } }], requestBody: json({ type: 'object', required: ['note'], properties: { note: { type: 'string', maxLength: 1000 } } }), responses: { '201': ok('Memory annotation added') } } },
    '/api/v1/memory/records/{recordId}/compare': { get: { tags: ['Memory'], summary: 'Compare one earlier Memory revision with the current record', 'x-required-scope': 'read', parameters: [{ name: 'recordId', in: 'path', required: true, schema: { type: 'string' } }, { name: 'revision', in: 'query', required: true, schema: { type: 'integer', minimum: 1 } }], responses: { '200': ok('Revision comparison') } } },
    '/api/v1/convenience/aliases': {
      get: { tags: ['Convenience'], summary: 'List owner command aliases; local terminal invocation is available, Companion UI is not yet wired', 'x-required-scope': 'read', responses: { '200': ok('Aliases') } },
      post: { tags: ['Convenience'], summary: 'Save an owner command alias', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['name','command'], properties: { name: { type: 'string', maxLength: 40 }, command: { type: 'string', maxLength: 160 } } }), responses: { '201': ok('Saved alias') } }
    },
    '/api/v1/convenience/aliases/{name}': { delete: { tags: ['Convenience'], summary: 'Remove an owner command alias', 'x-required-scope': 'propose', parameters: [{ name: 'name', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': ok('Alias removal result') } } },
    '/api/v1/convenience/favourites': {
      get: { tags: ['Convenience'], summary: 'List favourite commands', 'x-required-scope': 'read', responses: { '200': ok('Favourite commands') } },
      post: { tags: ['Convenience'], summary: 'Add a favourite command', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['command'], properties: { command: { type: 'string', maxLength: 160 } } }), responses: { '201': ok('Favourite added') } },
      delete: { tags: ['Convenience'], summary: 'Remove a favourite command', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['command'], properties: { command: { type: 'string', maxLength: 160 } } }), responses: { '200': ok('Favourite removal result') } }
    },
    '/api/v1/convenience/reaction-presets': {
      get: { tags: ['Convenience'], summary: 'List reaction presets', 'x-required-scope': 'read', responses: { '200': ok('Reaction presets') } },
      post: { tags: ['Convenience'], summary: 'Save a bounded reaction preset', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['name','emojis'], properties: { name: { type: 'string', maxLength: 40 }, emojis: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'string', maxLength: 64 } } } }), responses: { '201': ok('Saved reaction preset') } }
    },
    '/api/v1/convenience/reaction-presets/{name}': { delete: { tags: ['Convenience'], summary: 'Remove a reaction preset', 'x-required-scope': 'propose', parameters: [{ name: 'name', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': ok('Preset removal result') } } },
    '/api/v1/convenience/history': {
      get: { tags: ['Convenience'], summary: 'Read bounded session-local command history', 'x-required-scope': 'read', responses: { '200': ok('Command history') } },
      post: { tags: ['Convenience'], summary: 'Record one command outcome in bounded session-local history', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['command'], properties: { command: { type: 'string', maxLength: 160 }, status: { type: 'string', maxLength: 30 }, source: { type: 'string', maxLength: 30 } } }), responses: { '201': ok('Recorded history entry') } }
    },
    '/api/v1/convenience/examples': { get: { tags: ['Convenience'], summary: 'Read a built-in command example', 'x-required-scope': 'read', parameters: [{ name: 'name', in: 'query', required: true, schema: { type: 'string' } }], responses: { '200': ok('Command example'), '404': ok('Example not found', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/convenience/parse-chain': { post: { tags: ['Convenience'], summary: 'Parse a bounded command chain without executing it', 'x-required-scope': 'propose', requestBody: json({ type: 'object', required: ['input'], properties: { input: { type: 'string', maxLength: 1000 } } }), responses: { '200': ok('Parsed commands; execution is explicitly false') } } },
    '/api/v1/guilds/{guildId}/memory/timeline': { get: { tags: ['Memory'], summary: 'Read merged chronological message revisions and captured server events', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'after', in: 'query', schema: { type: 'string', format: 'date-time' } }, { name: 'before', in: 'query', schema: { type: 'string', format: 'date-time' } }, { name: 'direction', in: 'query', schema: { type: 'string', enum: ['asc','desc'] } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200 } }], responses: { '200': ok('Historian timeline') } } },
    '/api/v1/guilds/{guildId}/memory/coverage': { get: { tags: ['Memory'], summary: 'Read per-server Historian capture coverage and limitations', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Historian coverage') } } },
    '/api/v1/guilds/{guildId}/memory/events': { get: { tags: ['Memory'], summary: 'Read persistent chronological server event history', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'type', in: 'query', schema: { type: 'string' } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500 } }, { name: 'before', in: 'query', schema: { type: 'string', format: 'date-time' } }], responses: { '200': ok('Server events') } } },
    '/api/v1/guilds/{guildId}/memory/messages': { get: { tags: ['Memory'], summary: 'Read message transcript revisions and deletion markers', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'channelId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'messageId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500 } }], responses: { '200': ok('Message archive') } } },
    '/api/v1/guilds/{guildId}/memory/messages/search': { get: { tags: ['Memory'], summary: 'Search archived message text within one allowlisted server', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { name: 'q', in: 'query', required: true, schema: { type: 'string', maxLength: 200 } }, { name: 'channelId', in: 'query', schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Matching archived messages') } } },
    '/api/v1/guilds/{guildId}/memory/snapshot': { get: { tags: ['Memory'], summary: 'Read the latest saved server structure snapshot', 'x-required-scope': 'read', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }], responses: { '200': ok('Server snapshot') } } },
    '/api/v1/activity': { get: { tags: ['Status'], summary: 'Privacy-limited activity summary without message bodies', 'x-required-scope': 'read', responses: { '200': ok('Activity summary') } } },
    '/api/v1/capabilities': { get: { tags: ['Status'], summary: 'Available API capabilities and write approval rules', 'x-required-scope': 'read', responses: { '200': ok('Capabilities') } } },
    '/api/v1/actions/audit': { get: { tags: ['Actions'], summary: 'Read redacted in-memory action audit metadata', 'x-required-scope': 'review', responses: { '200': ok('Audit metadata') } } },
    '/api/v1/actions/preview': { post: { tags: ['Actions'], summary: 'Validate and preview an action payload without creating a proposal or executing it; owner Companion only', description: 'Validates the payload and performs a read-only live lookup of the allowlisted channel, relevant message target and current effective permissions. This does not create a proposal or execute an action; the normal proposal and approval path still rechecks all conditions at execution time.', 'x-required-scope': 'read', requestBody: json({ type: 'object', required: ['type','input'], properties: { type: { type: 'string', enum: ['send_message','reply_to_message','create_thread','create_forum_post','edit_own_message','delete_own_message','add_reaction'] }, input: { type: 'object' } } }), responses: { '200': ok('Validated preview; no proposal created and no action executed'), '400': ok('Invalid action payload', { '$ref': '#/components/schemas/Error' }), '403': ok('Owner Companion authentication required', { '$ref': '#/components/schemas/Error' }) } } },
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
