'use strict';

const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'Aster Local API',
    version: '1.1.0',
    description: 'Loopback-only API for Aster. Discord writes create pending proposals and require approval in Aster Companion. No route executes a write directly.'
  },
  servers: [{ url: 'http://127.0.0.1:8788', description: 'Local device only' }],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: '64-character random token' } },
    schemas: {
      Error: { type: 'object', required: ['error'], properties: { error: { type: 'string' } } },
      Proposal: {
        type: 'object', required: ['id', 'type', 'title', 'targetId', 'status', 'createdAt', 'expiresAt'],
        properties: {
          id: { type: 'string', format: 'uuid' }, type: { type: 'string' }, title: { type: 'string' },
          targetId: { type: 'string' }, targetName: { type: 'string' }, messageId: { type: ['string', 'null'] }, preview: { type: 'string' }, status: { type: 'string', enum: ['pending'] },
          createdAt: { type: 'string', format: 'date-time' }, expiresAt: { type: 'string', format: 'date-time' }
        }
      }
    }
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/api/v1/health': { get: { summary: 'API and runtime health', responses: { '200': { description: 'Health status' }, '401': { description: 'Missing or invalid credential' } } } },
    '/api/v1/status': { get: { summary: 'Aster status', responses: { '200': { description: 'Aster status' } } } },
    '/api/v1/discord/status': { get: { summary: 'Discord Gateway status', responses: { '200': { description: 'Discord status' } } } },
    '/api/v1/guilds': { get: { summary: 'List allowlisted guilds', responses: { '200': { description: 'Allowlisted guilds' } } } },
    '/api/v1/guilds/{guildId}': { get: { summary: 'Get an allowlisted guild', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Guild metadata' }, '404': { description: 'Not found' } } } },
    '/api/v1/guilds/{guildId}/channels': { get: { summary: 'List readable channels in an allowlisted guild', parameters: [{ name: 'guildId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Readable channels' } } } },
    '/api/v1/activity': { get: { summary: 'Privacy-limited activity summary', responses: { '200': { description: 'Recent activity metadata without message bodies' } } } },
    '/api/v1/capabilities': { get: { summary: 'List available API capabilities and scope model', responses: { '200': { description: 'Capabilities' } } } },
    '/api/v1/actions/pending': { get: { summary: 'List pending actions for Companion approval', responses: { '200': { description: 'Pending proposals' } } } },
    '/api/v1/actions/messages': { post: { summary: 'Propose sending a message (approval required)', responses: { '202': { description: 'Proposal created' } } } },
    '/api/v1/actions/messages/{messageId}/replies': { post: { summary: 'Propose a reply (approval required)', responses: { '202': { description: 'Proposal created' } } } },
    '/api/v1/actions/threads': { post: { summary: 'Propose creating a thread (approval required)', responses: { '202': { description: 'Proposal created' } } } },
    '/api/v1/actions/forums/{channelId}/posts': { post: { summary: 'Propose creating a forum post (approval required)', responses: { '202': { description: 'Proposal created' } } } },
    '/api/v1/actions/messages/{messageId}': {
      patch: { summary: 'Propose editing an Aster-authored message (approval required)', responses: { '202': { description: 'Proposal created' } } },
      delete: { summary: 'Propose deleting an Aster-authored message (approval and secondary confirmation required)', responses: { '202': { description: 'Proposal created' } } }
    },
    '/api/v1/actions/{actionId}/approve': { post: { summary: 'Approve a proposal (Companion credential only)', responses: { '200': { description: 'Action result' } } } },
    '/api/v1/actions/{actionId}/reject': { post: { summary: 'Reject a proposal (Companion credential only)', responses: { '200': { description: 'Rejected' } } } }
  }
};

module.exports = { openApiDocument };
