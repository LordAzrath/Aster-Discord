'use strict';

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
    version: '1.1.0',
    description: 'Loopback-only API for Aster. Discord writes create pending proposals and require explicit approval in Aster Companion. No API or MCP write tool executes a Discord mutation directly.'
  },
  servers: [{ url: 'http://127.0.0.1:8788', description: 'Local device only; never expose this listener to a LAN or public network.' }],
  tags: [
    { name: 'Status' }, { name: 'Discord' }, { name: 'Actions', description: 'Write requests create pending proposals. Companion credentials are required to approve or reject.' }
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: '64-character random token', description: 'Use the dedicated local API credential issued to the client. Do not reuse Discord or notification credentials.' }
    },
    parameters: {
      IdempotencyKey: { name: 'Idempotency-Key', in: 'header', required: false, description: 'Optional retry key; reusing it with the same payload returns the original proposal.', schema: { type: 'string', minLength: 8, maxLength: 128, pattern: '^[A-Za-z0-9._:-]+ { type: 'object', required: ['error'], properties: { error: { type: 'string' } } },
      Snowflake: snowflake,
      MessageInput: {
        type: 'object', required: ['channelId', 'content'],
        properties: { channelId: { '$ref': '#/components/schemas/Snowflake' }, content: { type: 'string', minLength: 1, maxLength: 2000 } }
      },
      ReplyInput: {
        type: 'object', required: ['channelId', 'content'],
        properties: { channelId: { '$ref': '#/components/schemas/Snowflake' }, content: { type: 'string', minLength: 1, maxLength: 2000 } }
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
      PendingActions: { type: 'object', required: ['actions'], properties: { actions: { type: 'array', items: { '$ref': '#/components/schemas/Proposal' } } } },
      ActionResult: { type: 'object', properties: { id: { type: 'string', format: 'uuid' }, status: { type: 'string' }, result: { type: 'object' } } }
    }
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/api/v1/health': { get: { tags: ['Status'], summary: 'API and Gateway health', 'x-required-scope': 'read', responses: { '200': ok('Health status'), '401': ok('Missing or invalid credential', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/status': { get: { tags: ['Status'], summary: 'Aster runtime status', 'x-required-scope': 'read', responses: { '200': ok('Aster status') } } },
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
    '/api/v1/activity': { get: { tags: ['Status'], summary: 'Privacy-limited activity summary without message bodies', 'x-required-scope': 'read', responses: { '200': ok('Activity summary') } } },
    '/api/v1/capabilities': { get: { tags: ['Status'], summary: 'Available API capabilities and write approval rules', 'x-required-scope': 'read', responses: { '200': ok('Capabilities') } } },
    '/api/v1/actions/audit': { get: { tags: ['Actions'], summary: 'Read redacted in-memory action audit metadata', 'x-required-scope': 'review', responses: { '200': ok('Audit metadata') } } },
    '/api/v1/actions/pending': { get: { tags: ['Actions'], summary: 'List pending actions for Companion review', 'x-required-scope': 'review', responses: { '200': ok('Pending proposals', { '$ref': '#/components/schemas/PendingActions' }) } } },
    '/api/v1/actions/messages': {
      post: { tags: ['Actions'], summary: 'Propose sending a message; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ '$ref': '#/components/parameters/IdempotencyKey' }],
        requestBody: json({ '$ref': '#/components/schemas/MessageInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }), '400': ok('Invalid proposal', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/actions/messages/{messageId}/replies': {
      post: { tags: ['Actions'], summary: 'Propose a reply; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { '$ref': '#/components/parameters/IdempotencyKey' }],
        requestBody: json({ '$ref': '#/components/schemas/ReplyInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/threads': {
      post: { tags: ['Actions'], summary: 'Propose creating a public thread; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ '$ref': '#/components/parameters/IdempotencyKey' }],
        requestBody: json({ '$ref': '#/components/schemas/ThreadInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/forums/{channelId}/posts': {
      post: { tags: ['Actions'], summary: 'Propose creating a Forum post; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { '$ref': '#/components/parameters/IdempotencyKey' }],
        requestBody: json({ type: 'object', required: ['name', 'content'], properties: { name: { type: 'string', minLength: 1, maxLength: 100 }, content: { type: 'string', minLength: 1, maxLength: 2000 } } }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/messages/{messageId}': {
      patch: { tags: ['Actions'], summary: 'Propose editing an Aster-authored message; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { '$ref': '#/components/parameters/IdempotencyKey' }],
        requestBody: json({ '$ref': '#/components/schemas/EditInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } },
      delete: { tags: ['Actions'], summary: 'Propose deleting an Aster-authored message; two-step Companion confirmation required', 'x-required-scope': 'propose',
        parameters: [{ name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { '$ref': '#/components/parameters/IdempotencyKey' }],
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
 } }
    },
    schemas: {
      Error: { type: 'object', required: ['error'], properties: { error: { type: 'string' } } },
      Snowflake: snowflake,
      MessageInput: {
        type: 'object', required: ['channelId', 'content'],
        properties: { channelId: { '$ref': '#/components/schemas/Snowflake' }, content: { type: 'string', minLength: 1, maxLength: 2000 } }
      },
      ReplyInput: {
        type: 'object', required: ['channelId', 'content'],
        properties: { channelId: { '$ref': '#/components/schemas/Snowflake' }, content: { type: 'string', minLength: 1, maxLength: 2000 } }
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
      PendingActions: { type: 'object', required: ['actions'], properties: { actions: { type: 'array', items: { '$ref': '#/components/schemas/Proposal' } } } },
      ActionResult: { type: 'object', properties: { id: { type: 'string', format: 'uuid' }, status: { type: 'string' }, result: { type: 'object' } } }
    }
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/api/v1/health': { get: { tags: ['Status'], summary: 'API and Gateway health', 'x-required-scope': 'read', responses: { '200': ok('Health status'), '401': ok('Missing or invalid credential', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/status': { get: { tags: ['Status'], summary: 'Aster runtime status', 'x-required-scope': 'read', responses: { '200': ok('Aster status') } } },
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
    '/api/v1/activity': { get: { tags: ['Status'], summary: 'Privacy-limited activity summary without message bodies', 'x-required-scope': 'read', responses: { '200': ok('Activity summary') } } },
    '/api/v1/capabilities': { get: { tags: ['Status'], summary: 'Available API capabilities and write approval rules', 'x-required-scope': 'read', responses: { '200': ok('Capabilities') } } },
    '/api/v1/actions/audit': { get: { tags: ['Actions'], summary: 'Read redacted in-memory action audit metadata', 'x-required-scope': 'review', responses: { '200': ok('Audit metadata') } } },
    '/api/v1/actions/pending': { get: { tags: ['Actions'], summary: 'List pending actions for Companion review', 'x-required-scope': 'review', responses: { '200': ok('Pending proposals', { '$ref': '#/components/schemas/PendingActions' }) } } },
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
 } }
    },
    schemas: {
      Error: { type: 'object', required: ['error'], properties: { error: { type: 'string' } } },
      Snowflake: snowflake,
      MessageInput: {
        type: 'object', required: ['channelId', 'content'],
        properties: { channelId: { '$ref': '#/components/schemas/Snowflake' }, content: { type: 'string', minLength: 1, maxLength: 2000 } }
      },
      ReplyInput: {
        type: 'object', required: ['channelId', 'content'],
        properties: { channelId: { '$ref': '#/components/schemas/Snowflake' }, content: { type: 'string', minLength: 1, maxLength: 2000 } }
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
      PendingActions: { type: 'object', required: ['actions'], properties: { actions: { type: 'array', items: { '$ref': '#/components/schemas/Proposal' } } } },
      ActionResult: { type: 'object', properties: { id: { type: 'string', format: 'uuid' }, status: { type: 'string' }, result: { type: 'object' } } }
    }
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/api/v1/health': { get: { tags: ['Status'], summary: 'API and Gateway health', 'x-required-scope': 'read', responses: { '200': ok('Health status'), '401': ok('Missing or invalid credential', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/status': { get: { tags: ['Status'], summary: 'Aster runtime status', 'x-required-scope': 'read', responses: { '200': ok('Aster status') } } },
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
    '/api/v1/activity': { get: { tags: ['Status'], summary: 'Privacy-limited activity summary without message bodies', 'x-required-scope': 'read', responses: { '200': ok('Activity summary') } } },
    '/api/v1/capabilities': { get: { tags: ['Status'], summary: 'Available API capabilities and write approval rules', 'x-required-scope': 'read', responses: { '200': ok('Capabilities') } } },
    '/api/v1/actions/audit': { get: { tags: ['Actions'], summary: 'Read redacted in-memory action audit metadata', 'x-required-scope': 'review', responses: { '200': ok('Audit metadata') } } },
    '/api/v1/actions/pending': { get: { tags: ['Actions'], summary: 'List pending actions for Companion review', 'x-required-scope': 'review', responses: { '200': ok('Pending proposals', { '$ref': '#/components/schemas/PendingActions' }) } } },
    '/api/v1/actions/messages': {
      post: { tags: ['Actions'], summary: 'Propose sending a message; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ '$ref': '#/components/parameters/IdempotencyKey' }],
        requestBody: json({ '$ref': '#/components/schemas/MessageInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }), '400': ok('Invalid proposal', { '$ref': '#/components/schemas/Error' }) } }
    },
    '/api/v1/actions/messages/{messageId}/replies': {
      post: { tags: ['Actions'], summary: 'Propose a reply; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { '$ref': '#/components/parameters/IdempotencyKey' }],
        requestBody: json({ '$ref': '#/components/schemas/ReplyInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/threads': {
      post: { tags: ['Actions'], summary: 'Propose creating a public thread; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ '$ref': '#/components/parameters/IdempotencyKey' }],
        requestBody: json({ '$ref': '#/components/schemas/ThreadInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/forums/{channelId}/posts': {
      post: { tags: ['Actions'], summary: 'Propose creating a Forum post; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ name: 'channelId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { '$ref': '#/components/parameters/IdempotencyKey' }],
        requestBody: json({ type: 'object', required: ['name', 'content'], properties: { name: { type: 'string', minLength: 1, maxLength: 100 }, content: { type: 'string', minLength: 1, maxLength: 2000 } } }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } }
    },
    '/api/v1/actions/messages/{messageId}': {
      patch: { tags: ['Actions'], summary: 'Propose editing an Aster-authored message; Companion approval required', 'x-required-scope': 'propose',
        parameters: [{ name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { '$ref': '#/components/parameters/IdempotencyKey' }],
        requestBody: json({ '$ref': '#/components/schemas/EditInput' }),
        responses: { '202': ok('Proposal created', { '$ref': '#/components/schemas/ProposalResponse' }) } },
      delete: { tags: ['Actions'], summary: 'Propose deleting an Aster-authored message; two-step Companion confirmation required', 'x-required-scope': 'propose',
        parameters: [{ name: 'messageId', in: 'path', required: true, schema: { '$ref': '#/components/schemas/Snowflake' } }, { '$ref': '#/components/parameters/IdempotencyKey' }],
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
 } }
    },
    schemas: {
      Error: { type: 'object', required: ['error'], properties: { error: { type: 'string' } } },
      Snowflake: snowflake,
      MessageInput: {
        type: 'object', required: ['channelId', 'content'],
        properties: { channelId: { '$ref': '#/components/schemas/Snowflake' }, content: { type: 'string', minLength: 1, maxLength: 2000 } }
      },
      ReplyInput: {
        type: 'object', required: ['channelId', 'content'],
        properties: { channelId: { '$ref': '#/components/schemas/Snowflake' }, content: { type: 'string', minLength: 1, maxLength: 2000 } }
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
      PendingActions: { type: 'object', required: ['actions'], properties: { actions: { type: 'array', items: { '$ref': '#/components/schemas/Proposal' } } } },
      ActionResult: { type: 'object', properties: { id: { type: 'string', format: 'uuid' }, status: { type: 'string' }, result: { type: 'object' } } }
    }
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/api/v1/health': { get: { tags: ['Status'], summary: 'API and Gateway health', 'x-required-scope': 'read', responses: { '200': ok('Health status'), '401': ok('Missing or invalid credential', { '$ref': '#/components/schemas/Error' }) } } },
    '/api/v1/status': { get: { tags: ['Status'], summary: 'Aster runtime status', 'x-required-scope': 'read', responses: { '200': ok('Aster status') } } },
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
    '/api/v1/activity': { get: { tags: ['Status'], summary: 'Privacy-limited activity summary without message bodies', 'x-required-scope': 'read', responses: { '200': ok('Activity summary') } } },
    '/api/v1/capabilities': { get: { tags: ['Status'], summary: 'Available API capabilities and write approval rules', 'x-required-scope': 'read', responses: { '200': ok('Capabilities') } } },
    '/api/v1/actions/audit': { get: { tags: ['Actions'], summary: 'Read redacted in-memory action audit metadata', 'x-required-scope': 'review', responses: { '200': ok('Audit metadata') } } },
    '/api/v1/actions/pending': { get: { tags: ['Actions'], summary: 'List pending actions for Companion review', 'x-required-scope': 'review', responses: { '200': ok('Pending proposals', { '$ref': '#/components/schemas/PendingActions' }) } } },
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
