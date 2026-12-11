'use strict';

const packageInfo = require('../package.json');

// MCP stdio must remain protocol-clean: never write diagnostics to stdout.
const fs = require('node:fs');
const path = require('node:path');
const { createMcpApiClient } = require('./services/mcp-api-client');

const credentialsPath = process.env.ASTER_API_CREDENTIALS_PATH || path.join(__dirname, '..', 'data', 'api-credentials.json');

function readMcpToken() {
  let value;
  try { value = JSON.parse(fs.readFileSync(credentialsPath, 'utf8')); }
  catch { throw new Error('Aster MCP credentials could not be read. Start Aster once to initialise local API credentials.'); }
  const token = value?.mcp?.token;
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
    throw new Error('Aster MCP credential is missing. Start Aster once to initialise local API credentials.');
  }
  return token;
}

async function main() {
  const [{ McpServer }, { StdioServerTransport }, z] = await Promise.all([
    import('@modelcontextprotocol/server'),
    import('@modelcontextprotocol/server/stdio'),
    import('zod/v4')
  ]);
  const token = readMcpToken();
  const baseUrl = process.env.ASTER_API_URL || 'http://127.0.0.1:8788';
  const api = createMcpApiClient({ baseUrl, token });

  const server = new McpServer({ name: 'aster-local', version: packageInfo.version });
  const output = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] });
  const failure = (error) => ({ content: [{ type: 'text', text: String(error?.message || 'Aster request failed.').slice(0, 500) }], isError: true });
  const readAnnotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
  const proposalAnnotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
  const registerRead = (name, description, schema, route) => {
    server.registerTool(name, { description, inputSchema: schema, annotations: readAnnotations }, async (args) => {
      try { return output(await api('GET', route(args))); } catch (error) { return failure(error); }
    });
  };
  const id = z.string().regex(/^\d{17,20}$/);
  const text = z.string().min(1).max(2000);
  const embed = z.object({
    title: z.string().max(256).optional(),
    description: z.string().max(4096).optional(),
    url: z.string().url().optional(),
    color: z.number().int().min(0).max(16777215).optional(),
    image: z.object({ url: z.string().url() }).optional(),
    thumbnail: z.object({ url: z.string().url() }).optional(),
    footer: z.object({ text: z.string().max(2048), icon_url: z.string().url().optional() }).optional(),
    author: z.object({ name: z.string().min(1).max(256), url: z.string().url().optional(), icon_url: z.string().url().optional() }).optional(),
    fields: z.array(z.object({ name: z.string().min(1).max(256), value: z.string().min(1).max(1024), inline: z.boolean().optional() })).max(10).optional()
  });
  registerRead('aster_memory_status', 'Read the local Memory catalogue status and protected core-memory status.', z.object({}), () => '/api/v1/memory/status');
  registerRead('aster_search_server_memory', 'Search curated Memory records belonging to one allowlisted server only.', z.object({ guildId: id, query: z.string().min(1).max(200) }), (a) => '/api/v1/memory/search?guildId=' + a.guildId + '&q=' + encodeURIComponent(a.query));
  registerRead('aster_get_server_event_history', 'Read chronological server events captured by Aster or detected during snapshot reconciliation.', z.object({ guildId: id, type: z.string().max(80).optional(), limit: z.number().int().min(1).max(500).optional(), before: z.string().datetime().optional() }), (a) => '/api/v1/guilds/' + a.guildId + '/memory/events?limit=' + (a.limit || 100) + (a.type ? '&type=' + encodeURIComponent(a.type) : '') + (a.before ? '&before=' + encodeURIComponent(a.before) : ''));
  registerRead('aster_get_server_historian_timeline', 'Read a merged, time-ordered view of captured message revisions and server events. This reports only data Aster actually captured.', z.object({ guildId: id, channelId: id.optional(), after: z.string().datetime().optional(), before: z.string().datetime().optional(), direction: z.enum(['asc','desc']).optional(), limit: z.number().int().min(1).max(200).optional() }), (a) => '/api/v1/guilds/' + a.guildId + '/memory/timeline?limit=' + (a.limit || 100) + (a.channelId ? '&channelId=' + a.channelId : '') + (a.after ? '&after=' + encodeURIComponent(a.after) : '') + (a.before ? '&before=' + encodeURIComponent(a.before) : '') + (a.direction ? '&direction=' + a.direction : ''));
  registerRead('aster_get_server_historian_coverage', 'Read actual per-server Historian capture counts and known Discord intent, permission and retention limits.', z.object({ guildId: id }), (a) => '/api/v1/guilds/' + a.guildId + '/memory/coverage');
  registerRead('aster_memory_intelligence_status', 'Read aggregate status for deterministic owner-cued Memory proposals. No model calls or automatic promotion occur.', z.object({}), () => '/api/v1/memory/intelligence/status');
  registerRead('aster_search_server_messages', 'Search captured message transcript revisions within one allowlisted server and optional channel.', z.object({ guildId: id, query: z.string().min(1).max(200), channelId: id.optional(), limit: z.number().int().min(1).max(500).optional() }), (a) => '/api/v1/guilds/' + a.guildId + '/memory/messages/search?q=' + encodeURIComponent(a.query) + '&limit=' + (a.limit || 100) + (a.channelId ? '&channelId=' + a.channelId : ''));
  registerRead('aster_get_server_message_archive', 'Read message transcript revisions and deletion markers captured while Aster was online. Deleted message events do not guarantee deleted content was available.', z.object({ guildId: id, channelId: id.optional(), messageId: id.optional(), limit: z.number().int().min(1).max(500).optional() }), (a) => '/api/v1/guilds/' + a.guildId + '/memory/messages?limit=' + (a.limit || 100) + (a.channelId ? '&channelId=' + a.channelId : '') + (a.messageId ? '&messageId=' + a.messageId : ''));
  registerRead('aster_get_server_snapshot', 'Read Aster’s latest point-in-time snapshot of an allowlisted server.', z.object({ guildId: id }), (a) => '/api/v1/guilds/' + a.guildId + '/memory/snapshot');
  registerRead('aster_health', 'Read Aster API and Gateway health.', z.object({}), () => '/api/v1/health');
  registerRead('aster_get_status', 'Read Aster runtime status without private message content.', z.object({}), () => '/api/v1/status');
  registerRead('aster_discord_status', 'Read Discord Gateway connection status.', z.object({}), () => '/api/v1/discord/status');
  registerRead('aster_list_guilds', 'List only servers explicitly allowlisted in Aster.', z.object({}), () => '/api/v1/guilds');
  registerRead('aster_get_guild', 'Read metadata for one allowlisted Discord server.', z.object({ guildId: id }), (a) => '/api/v1/guilds/' + a.guildId);
  registerRead('aster_list_channels', 'List channels visible to Aster in one allowlisted server.', z.object({ guildId: id }), (a) => '/api/v1/guilds/' + a.guildId + '/channels');
  registerRead('aster_get_server_explorer', 'Explore an allowlisted server in one response: server profile, categories, visible channels, channel permission overwrites, role hierarchy and permissions, custom emojis and stickers.', z.object({ guildId: id }), (a) => '/api/v1/guilds/' + a.guildId + '/explorer');
  registerRead('aster_list_guild_emojis', 'List custom emojis and their availability, animation, managed status and role restrictions in an allowlisted server.', z.object({ guildId: id }), (a) => '/api/v1/guilds/' + a.guildId + '/emojis');
  registerRead('aster_list_guild_stickers', 'List server stickers with format, description, tags and availability.', z.object({ guildId: id }), (a) => '/api/v1/guilds/' + a.guildId + '/stickers');
  registerRead('aster_get_channel_details', 'Get a visible channel profile including type, category, topic, slowmode, voice metadata, effective bot permissions and permission overwrites.', z.object({ guildId: id, channelId: id }), (a) => '/api/v1/guilds/' + a.guildId + '/channels/' + a.channelId);
  registerRead('aster_get_channel_messages', 'Browse the latest 1–50 messages in a visible channel with enriched author, timestamp, reply, mention, embed, attachment, sticker, reaction and safe component metadata. Requires View Channel and Read Message History.', z.object({ guildId: id, channelId: id, limit: z.number().int().min(1).max(50).optional(), before: id.optional(), after: id.optional() }).refine((a) => !(a.before && a.after), { message: 'Use before or after, not both.' }), (a) => '/api/v1/guilds/' + a.guildId + '/channels/' + a.channelId + '/messages?limit=' + (a.limit || 25) + (a.before ? '&before=' + encodeURIComponent(a.before) : '') + (a.after ? '&after=' + encodeURIComponent(a.after) : ''));
  registerRead('aster_get_channel_message', 'Fetch one message by ID with enriched embeds, attachments, stickers, reactions, replies and component labels.', z.object({ guildId: id, channelId: id, messageId: id }), (a) => '/api/v1/guilds/' + a.guildId + '/channels/' + a.channelId + '/messages/' + a.messageId);
  registerRead('aster_list_active_threads', 'List active threads under a visible parent channel, including owner, archive and lock metadata.', z.object({ guildId: id, channelId: id }), (a) => '/api/v1/guilds/' + a.guildId + '/channels/' + a.channelId + '/threads');
  registerRead('aster_list_roles', 'List roles and permission bitfields in one allowlisted server.', z.object({ guildId: id }), (a) => '/api/v1/guilds/' + a.guildId + '/roles');
  registerRead('aster_get_guild_member', 'Look up one member by ID in an allowlisted server, including username, nickname and avatar URLs. Bulk member listing is not enabled.', z.object({ guildId: id, userId: id }), (a) => '/api/v1/guilds/' + a.guildId + '/members/' + a.userId);
  registerRead('aster_get_channel_permissions', 'Read channel permission overwrites and effective permissions for Aster or a specified member.', z.object({ guildId: id, channelId: id, memberId: id.optional() }), (a) => '/api/v1/guilds/' + a.guildId + '/channels/' + a.channelId + '/permissions' + (a.memberId ? '?memberId=' + encodeURIComponent(a.memberId) : ''));
  registerRead('aster_activity_summary', 'Read a privacy-limited activity summary without message bodies.', z.object({}), () => '/api/v1/activity');
  registerRead('aster_capabilities', 'List Aster API/MCP capabilities and write approval rules.', z.object({}), () => '/api/v1/capabilities');

  const registerProposal = (name, description, schema, route, bodyBuilder, method = 'POST') => {
    server.registerTool(name, {
      description: description + ' This creates a pending proposal; Aster Companion approval is required before Discord changes.',
      inputSchema: schema,
      annotations: proposalAnnotations
    }, async (args) => {
      try { return output(await api(method, route(args), bodyBuilder(args))); } catch (error) { return failure(error); }
    });
  };
  const registerDirect = (name, description, schema, type) => {
    server.registerTool(name, {
      description: description + ' Aster executes this immediately when Discord permissions and the server allowlist permit it; no owner prompt is required for routine actions.',
      inputSchema: schema,
      annotations: { readOnlyHint: false, destructiveHint: type === 'delete_own_message', idempotentHint: false, openWorldHint: false }
    }, async (args) => {
      try { return output(await api('POST', '/api/v1/discord/actions', { type, input: args })); }
      catch (error) { return failure(error); }
    });
  };
  registerDirect('aster_send_message', 'Send a message or rich embed to an allowlisted channel.', z.object({ channelId: id, content: text.optional(), embeds: z.array(embed).min(1).max(5).optional() }), 'send_message');
  server.registerTool('aster_start_conversation', {
    description: 'Initiate a new conversation in an allowlisted Discord channel by posting an opening message. This sends immediately after live Discord permission checks; use only when the current task calls for Aster to start the conversation.',
    inputSchema: z.object({ channelId: id, openingMessage: text }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  }, async (args) => {
    try { return output(await api('POST', '/api/v1/discord/actions', { type: 'send_message', input: { channelId: args.channelId, content: args.openingMessage } })); }
    catch (error) { return failure(error); }
  });
  registerDirect('aster_reply_to_message', 'Reply to a message in an allowlisted channel.', z.object({ channelId: id, messageId: id, content: text.optional(), embeds: z.array(embed).min(1).max(5).optional() }), 'reply_to_message');
  registerDirect('aster_create_thread', 'Create a public thread in an allowlisted text channel.', z.object({ channelId: id, name: z.string().min(1).max(100), content: text }), 'create_thread');
  registerDirect('aster_create_forum_post', 'Create a post in an allowlisted Forum channel.', z.object({ channelId: id, name: z.string().min(1).max(100), content: text }), 'create_forum_post');
  registerDirect('aster_edit_own_message', 'Edit a message authored by Aster.', z.object({ channelId: id, messageId: id, content: text }), 'edit_own_message');
  registerDirect('aster_delete_own_message', 'Delete a message authored by Aster.', z.object({ channelId: id, messageId: id }), 'delete_own_message');
  registerDirect('aster_add_reaction', 'Add a Unicode or custom emoji reaction to a message.', z.object({ channelId: id, messageId: id, emoji: z.string().min(1).max(100) }), 'add_reaction');
  registerDirect('aster_timeout_member', 'Timeout a member for up to 5 minutes. Longer timeouts require owner approval.', z.object({ guildId: id, memberId: id, durationSeconds: z.number().int().min(1).max(300), reason: z.string().max(500).optional() }), 'timeout_member');
  server.registerTool('aster_request_extended_timeout', {
    description: 'Request an owner-approved member timeout longer than 5 minutes (maximum 28 days). This creates a pending approval; it does not timeout the member yet.',
    inputSchema: z.object({ guildId: id, memberId: id, durationSeconds: z.number().int().min(301).max(2419200), reason: z.string().max(500).optional() }),
    annotations: proposalAnnotations
  }, async (args) => {
    try { return output(await api('POST', '/api/v1/actions/moderation', { type: 'timeout_member', input: args })); }
    catch (error) { return failure(error); }
  });
  server.registerTool('aster_request_ban_member', {
    description: 'Request an owner-approved ban. This creates a pending approval; it does not ban the member yet.',
    inputSchema: z.object({ guildId: id, memberId: id, reason: z.string().max(500).optional(), deleteMessageSeconds: z.number().int().min(0).max(604800).optional() }),
    annotations: proposalAnnotations
  }, async (args) => {
    try { return output(await api('POST', '/api/v1/actions/moderation', { type: 'ban_member', input: args })); }
    catch (error) { return failure(error); }
  });
, 'Propose sending a message to an allowlisted channel.', z.object({ channelId: id, content: text.optional(), embeds: z.array(embed).min(1).max(5).optional() }), () => '/api/v1/actions/messages', (a) => a);
  registerProposal('aster_reply_to_message', 'Propose replying to a specific Discord message.', z.object({ channelId: id, messageId: id, content: text.optional(), embeds: z.array(embed).min(1).max(5).optional() }), (a) => '/api/v1/actions/messages/' + a.messageId + '/replies', (a) => ({ channelId: a.channelId, content: a.content, embeds: a.embeds }));
  registerProposal('aster_create_thread', 'Propose creating a public thread in an allowlisted text channel.', z.object({ channelId: id, name: z.string().min(1).max(100), content: text }), () => '/api/v1/actions/threads', (a) => a);
  registerProposal('aster_create_forum_post', 'Propose creating a post in an allowlisted Forum channel.', z.object({ channelId: id, name: z.string().min(1).max(100), content: text }), (a) => '/api/v1/actions/forums/' + a.channelId + '/posts', (a) => ({ name: a.name, content: a.content }));
  registerProposal('aster_edit_own_message', 'Propose editing a message authored by Aster.', z.object({ channelId: id, messageId: id, content: text }), (a) => '/api/v1/actions/messages/' + a.messageId, (a) => ({ channelId: a.channelId, content: a.content }), 'PATCH');
  registerProposal('aster_add_reaction', 'Propose adding a Unicode or custom Discord emoji reaction to a message. Companion approval is required.', z.object({ channelId: id, messageId: id, emoji: z.string().min(1).max(100) }), () => '/api/v1/actions/reactions', (a) => a);
  registerProposal('aster_delete_own_message', 'Propose deleting a message authored by Aster. Companion requires a second destructive-action confirmation.', z.object({ channelId: id, messageId: id }), (a) => '/api/v1/actions/messages/' + a.messageId, (a) => ({ channelId: a.channelId }), 'DELETE');

  server.registerTool('aster_request_access_control_change', {
    description: 'Request an owner-approved change to Aster Allowed Users and Allowed Servers. This never changes access immediately; it creates an expiring request for the configured owner to review in Companion → Approvals. The configured owner IDs must remain in Allowed Users.',
    inputSchema: z.object({
      authorisedUserIds: z.array(id).max(100),
      allowedGuildIds: z.array(id).max(100)
    }),
    annotations: proposalAnnotations
  }, async (args) => {
    try { return output(await api('POST', '/api/v1/actions/access-control', { input: args })); }
    catch (error) { return failure(error); }
  });
  server.registerTool('aster_request_structure_change', {
    description: 'Request an owner-approved change to a server, channel, role or permission overwrite. Supported operations: create_channel, delete_channel, create_role, delete_role, edit_role, set_channel_permission, edit_server. This creates a pending approval and does not change Discord until the owner approves it. Discord bots cannot create or delete guilds.',
    inputSchema: z.object({
      guildId: id,
      operation: z.enum(['create_channel', 'delete_channel', 'create_role', 'delete_role', 'edit_role', 'set_channel_permission', 'edit_server']),
      channelId: id.optional(),
      roleId: id.optional(),
      name: z.string().max(100).optional(),
      channelType: z.enum(['text', 'announcement', 'voice', 'category', 'forum']).optional(),
      topic: z.string().max(1024).optional(),
      parentId: id.optional(),
      targetId: id.optional(),
      targetType: z.enum(['role', 'member']).optional(),
      permissions: z.record(z.string(), z.boolean()).optional(),
      colour: z.number().int().min(0).max(16777215).optional(),
      hoist: z.boolean().optional(),
      mentionable: z.boolean().optional(),
      description: z.string().max(120).optional()
    }),
    annotations: proposalAnnotations
  }, async (args) => {
    try { return output(await api('POST', '/api/v1/actions/structure', { input: args })); }
    catch (error) { return failure(error); }
  });
  server.registerTool('aster_list_tools', {
    description: 'List Aster’s registered local tools, their input schemas and risk classifications.',
    inputSchema: z.object({}),
    annotations: readAnnotations
  }, async () => {
    try { return output(await api('GET', '/api/v1/tools')); } catch (error) { return failure(error); }
  });
  server.registerTool('aster_execute_read_tool', {
    description: 'Execute one registered read-only local tool. Unknown tools, cross-server access and non-read operations are rejected.',
    inputSchema: z.object({ name: z.string().min(2).max(80), input: z.record(z.string(), z.unknown()) }),
    annotations: readAnnotations
  }, async (args) => {
    try { return output(await api('POST', '/api/v1/tools/execute', args)); } catch (error) { return failure(error); }
  });

  // MCP's write tools intentionally only create proposals. Approval credentials
  // are held by Companion and are never available to this stdio process.
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  process.stderr.write('Aster MCP failed: ' + String(error?.message || error) + '\n');
  process.exitCode = 1;
});
