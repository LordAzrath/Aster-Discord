'use strict';

// MCP stdio must remain protocol-clean: never write diagnostics to stdout.
const fs = require('node:fs');
const path = require('node:path');

const credentialsPath = process.env.ASTER_API_CREDENTIALS_PATH || path.join(__dirname, '..', 'data', 'api-credentials.json');

function readMcpToken() {
  const value = JSON.parse(fs.readFileSync(credentialsPath, 'utf8'));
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
  if (!/^http:\/\/127\.0\.0\.1(?::\d+)?$/.test(baseUrl)) throw new Error('ASTER_API_URL must use the local 127.0.0.1 address.');

  async function api(method, route, body) {
    const response = await fetch(baseUrl + route, {
      method,
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const text = await response.text();
    let value;
    try { value = JSON.parse(text); } catch { throw new Error('Aster API returned an invalid response.'); }
    if (!response.ok) throw new Error(value.error || 'Aster API request failed with HTTP ' + response.status + '.');
    return value;
  }

  const server = new McpServer({ name: 'aster-local', version: '1.1.5' });
  const output = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] });
  const failure = (error) => ({ content: [{ type: 'text', text: String(error?.message || 'Aster request failed.').slice(0, 500) }], isError: true });
  const registerRead = (name, description, schema, route) => {
    server.registerTool(name, { description, inputSchema: schema }, async (args) => {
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
    server.registerTool(name, { description: description + ' This creates a pending proposal; Aster Companion approval is required before Discord changes.', inputSchema: schema }, async (args) => {
      try { return output(await api(method, route(args), bodyBuilder(args))); } catch (error) { return failure(error); }
    });
  };
  registerProposal('aster_send_message', 'Propose sending a message to an allowlisted channel.', z.object({ channelId: id, content: text.optional(), embeds: z.array(embed).min(1).max(5).optional() }), () => '/api/v1/actions/messages', (a) => a);
  registerProposal('aster_reply_to_message', 'Propose replying to a specific Discord message.', z.object({ channelId: id, messageId: id, content: text.optional(), embeds: z.array(embed).min(1).max(5).optional() }), (a) => '/api/v1/actions/messages/' + a.messageId + '/replies', (a) => ({ channelId: a.channelId, content: a.content, embeds: a.embeds }));
  registerProposal('aster_create_thread', 'Propose creating a public thread in an allowlisted text channel.', z.object({ channelId: id, name: z.string().min(1).max(100), content: text }), () => '/api/v1/actions/threads', (a) => a);
  registerProposal('aster_create_forum_post', 'Propose creating a post in an allowlisted Forum channel.', z.object({ channelId: id, name: z.string().min(1).max(100), content: text }), (a) => '/api/v1/actions/forums/' + a.channelId + '/posts', (a) => ({ name: a.name, content: a.content }));
  registerProposal('aster_edit_own_message', 'Propose editing a message authored by Aster.', z.object({ channelId: id, messageId: id, content: text }), (a) => '/api/v1/actions/messages/' + a.messageId, (a) => ({ channelId: a.channelId, content: a.content }), 'PATCH');
  registerProposal('aster_add_reaction', 'Propose adding a Unicode or custom Discord emoji reaction to a message. Companion approval is required.', z.object({ channelId: id, messageId: id, emoji: z.string().min(1).max(100) }), () => '/api/v1/actions/reactions', (a) => a);
  registerProposal('aster_delete_own_message', 'Propose deleting a message authored by Aster. Companion requires a second destructive-action confirmation.', z.object({ channelId: id, messageId: id }), (a) => '/api/v1/actions/messages/' + a.messageId, (a) => ({ channelId: a.channelId }), 'DELETE');

  // MCP's write tools intentionally only create proposals. Approval credentials
  // are held by Companion and are never available to this stdio process.

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  process.stderr.write('Aster MCP failed: ' + String(error?.message || error) + '\n');
  process.exitCode = 1;
});
