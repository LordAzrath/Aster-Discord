# Aster 1.1.0 — Local REST API, MCP and Companion

## Scope

Aster 1.1.0 adds a versioned local REST API and a local MCP stdio server. The Android Companion is the approval surface for proposed Discord writes. The existing dashboard (8787), Companion notification polling and Discord Gateway remain in place.

- REST API: `http://127.0.0.1:8788/api/v1`
- Interactive documentation: `http://127.0.0.1:8788/docs`
- OpenAPI 3.1: `http://127.0.0.1:8788/openapi.json`
- MCP command: `bash ~/Aster/scripts/run-aster-mcp.sh`
- Default REST bind: `127.0.0.1` only. The server refuses any other bind address.

The API is local to the Android device. It is not a public web service, remote MCP endpoint, or ChatGPT Android connector.

## Architecture

The Discord Gateway, dashboard, REST API and MCP adapter share Aster's existing Discord service and the same allowlisted-guild policy. The REST API owns the approval broker. MCP connects to the local REST API and can read data or create action proposals. It does not hold Companion approval credentials.

The API starts with the Aster process. The MCP stdio process is launched separately by a compatible MCP client and connects to the already-running local API.

## First start and credentials

On first Aster startup, the API creates `data/api-credentials.json` if it does not exist. The parent directory is restricted to mode 0700 and the credential file to mode 0600 where supported. The file is ignored by Git because `data/` is ignored.

It contains independent REST and MCP bearer credentials plus a SHA-256 digest of the separate Companion bearer credential. The raw Companion credential is kept in a one-time bootstrap file (`data/api-companion-bootstrap`) until Companion retrieves it; the file is then deleted. This prevents the MCP process from loading the Companion secret from the credentials JSON.

| Client | Scopes | Purpose |
| --- | --- | --- |
| REST | `read`, `propose` | Local HTTP clients; retrieve only with `node scripts/print-rest-api-token.js` |
| MCP | `read`, `propose` | Local MCP stdio process |
| Companion | `read`, `review`, `approve`, `reject` | View pending proposals/audit and resolve them |

Never paste any credential into chat, logs, Notion, screenshots, GitHub issues or commits. Do not reuse the Discord bot token or the Companion notification token.

### Connect the Companion

1. Start Aster once after installing 1.1.0 so the API credential file is created.
2. Open Aster Companion and tap **Connect API**.
3. Companion asks Termux to run `node scripts/print-companion-api-token.js` through the existing authorised RUN_COMMAND bridge.
4. The result receiver validates the 64-character one-time token and stores it encrypted with Android Keystore. The bootstrap file is deleted, and the token is not displayed in the UI or written to ordinary preferences.
5. Tap **Actions** to view proposals. If Aster is not running, the API cannot respond.

The notification token remains separate and its existing polling service is unchanged. **Reset API** rotates the Companion credential, restarts Aster and clears the app's old Keystore entry; tap **Connect API** afterward to receive the new one-time credential.

## REST API

All API routes except `/docs`, `/openapi.json`, and the self-hosted documentation assets require a bearer token. The docs are still only served on loopback.

### Read routes

- `GET /api/v1/health`
- `GET /api/v1/status`
- `GET /api/v1/discord/status`
- `GET /api/v1/guilds`
- `GET /api/v1/guilds/{guildId}`
- `GET /api/v1/guilds/{guildId}/channels`
- `GET /api/v1/guilds/{guildId}/roles` — role metadata and permission bitfields
- `GET /api/v1/guilds/{guildId}/members/{userId}` — one allowlisted guild member by ID, including username, global name, nickname/display name, avatar/banner URLs and role IDs
- `GET /api/v1/guilds/{guildId}/channels/{channelId}/permissions` — permission overwrites and effective permissions for Aster, or a specified `memberId`
- `GET /api/v1/activity`
- `GET /api/v1/capabilities`
- `GET /api/v1/actions/pending`
- `GET /api/v1/actions/audit` — redacted in-memory proposal/decision metadata

Guild, role and member results are limited to configured allowlists. Channel metadata and permission inspection are limited to channels visible to the bot. Activity summaries deliberately omit message bodies. Individual member lookup by ID does not require enabling the privileged Server Members Intent; bulk member listing is deliberately unavailable because Aster does not request that intent. Discord's standard bot API does not expose arbitrary user bio/description fields, so the profile response contains only supported public account/member fields.

### Proposal routes

These routes do not execute Discord writes. They create an expiring proposal and return HTTP 202.

- `POST /api/v1/actions/messages`
- `POST /api/v1/actions/messages/{messageId}/replies`
- `POST /api/v1/actions/threads`
- `POST /api/v1/actions/forums/{channelId}/posts`
- `PATCH /api/v1/actions/messages/{messageId}`
- `DELETE /api/v1/actions/messages/{messageId}`

### Companion decision routes

- `POST /api/v1/actions/{actionId}/approve`
- `POST /api/v1/actions/{actionId}/reject`

Only the Companion credential has the `review`, `approve` and `reject` scopes. MCP can submit proposals but cannot inspect the pending approval inbox or approve/reject actions. A deletion approval additionally requires a second confirmation value in the request body: `DELETE {exact-message-id}`.

### Common constraints

- Discord IDs must be valid 17–20 digit snowflakes.
- Message content: 1–2,000 characters.
- Thread/forum title: 1–100 characters.
- Request body limit: 16 KB.
- API limits: 120 reads/minute and 20 writes/minute per client credential; the approval broker additionally caps each client/destination at 8 write proposals per minute.
- A proposal expires after 10 minutes and can be resolved once.
- A proposal is immutable after creation. A changed payload requires a new proposal.
- Write clients may send an `Idempotency-Key` header (8–128 safe characters); identical retries return the original proposal, while a changed payload with the same key is rejected.
- Execution rechecks the guild allowlist and the bot's current Discord permissions.
- Message edit/delete is restricted to messages authored by Aster.

## MCP stdio

The MCP server uses the official TypeScript MCP SDK. It writes protocol traffic to stdout only; diagnostics go to stderr.

Read tools:

- `aster_health`
- `aster_get_status`
- `aster_discord_status`
- `aster_list_guilds`
- `aster_get_guild`
- `aster_list_channels`
- `aster_list_roles`
- `aster_get_guild_member`
- `aster_get_channel_permissions`
- `aster_activity_summary`
- `aster_capabilities`

Write-proposal tools:

- `aster_send_message`
- `aster_reply_to_message`
- `aster_create_thread`
- `aster_create_forum_post`
- `aster_edit_own_message`
- `aster_delete_own_message`

All write tools create proposals only. MCP does not receive the Companion approval credential and cannot approve its own proposals.

A compatible local MCP client must be able to launch a process in the same Termux environment. Example client configuration shape (adapt the key name to the MCP client):

```json
{
  "mcpServers": {
    "aster": {
      "command": "bash",
      "args": [
        "/data/data/com.termux/files/home/Aster/scripts/run-aster-mcp.sh"
      ]
    }
  }
}
```

This does not make Aster MCP automatically available to ChatGPT Android. The MCP client must be able to launch the Termux process on the same device and access its loopback API. No tunnel, cloud relay, or remote MCP transport is included.

## Approval lifecycle

1. An MCP or REST client requests a Discord action.
2. Aster validates the input and allowlisted destination, then stores a bounded in-memory proposal.
3. Companion receives an ordinary Aster diagnostic notification and shows the pending proposal in **Actions**.
4. The user sees the requesting client, action, resolved server/channel name, channel ID, message ID (where relevant), preview and expiry.
5. The user approves once or rejects. Deletion requires an additional confirmation.
6. Aster rechecks the bot's current Discord permissions and executes the exact stored proposal once.
7. The proposal becomes completed, rejected, expired or failed.

Pending proposals and audit metadata are in memory only. Aster does not persist the message body to a database. Restarting Aster discards pending proposals; the requesting client must submit a new proposal.

## Explicit exclusions

1.1.0 does not expose moderation, role management, permission changes, arbitrary channel/guild administration, bulk destructive actions, arbitrary Discord API proxying, arbitrary shell commands, unrestricted filesystem access, root/Shizuku features, AI model calls, public/LAN listeners or remote MCP.

## Troubleshooting

- **API connection refused:** start Aster and check that the API reports port 8788. The dashboard remains on 8787.
- **Companion credential invalid:** use **Reset API**, then **Connect API**. Reset creates a new hash/bootstrap pair and restarts Aster; Connect consumes the one-time bootstrap credential into Android Keystore.
- **No pending actions:** there may be none; proposals expire after 10 minutes and are memory-only.
- **MCP cannot connect:** ensure Aster is running, the credentials file exists, and the MCP client launches `bash scripts/run-aster-mcp.sh` in the Termux environment.
- **Discord action fails after approval:** Aster rechecks allowlists and Discord permissions at execution time. Resolve the underlying permission/access issue and submit a fresh proposal.


## 1.1.5 expanded Server Explorer and message API

The API version is now 1.1.5. In addition to the original endpoints, the following read routes are available:

| Route | Purpose |
| --- | --- |
| `GET /api/v1/guilds/{guildId}/explorer` | Combined server profile, visible channels/categories, channel overwrites, role hierarchy, custom emojis and stickers |
| `GET /api/v1/guilds/{guildId}/emojis` | Custom emoji inventory |
| `GET /api/v1/guilds/{guildId}/stickers` | Sticker inventory |
| `GET /api/v1/guilds/{guildId}/channels/{channelId}` | Channel metadata and effective bot permissions |
| `GET /api/v1/guilds/{guildId}/channels/{channelId}/messages?limit=25&before={messageId}` | Enriched message page (limit 1–50); use `before` or `after` cursor, not both |
| `GET /api/v1/guilds/{guildId}/channels/{channelId}/messages/{messageId}` | One enriched message |
| `GET /api/v1/guilds/{guildId}/channels/{channelId}/threads` | Active child threads |

Enriched messages include content, author, creation/edit timestamps, message references, mention IDs, embeds, attachment metadata/URLs, stickers, reaction counts, and safe component metadata (type, label, style, disabled state and link URL). Interactive component custom IDs are deliberately omitted. Aster cannot click buttons or select menus belonging to another user or bot.

The MCP stdio server exposes matching tools: `aster_get_server_explorer`, `aster_list_guild_emojis`, `aster_list_guild_stickers`, `aster_get_channel_details`, `aster_get_channel_messages`, `aster_get_channel_message`, and `aster_list_active_threads`.

All reads remain scoped to configured allowlisted guilds. Channel details and thread discovery require View Channel; message history requires View Channel and Read Message History. The API never enables privileged Server Members intent or bulk member enumeration. API/MCP can also propose rich embed messages (up to five validated embeds; HTTPS-only media/links and Discord's aggregate 6,000-character text limit) and emoji reactions. These remain pending proposals, require Companion approval, and re-check live Discord permissions when executed. MCP never receives the Companion approval credential.
