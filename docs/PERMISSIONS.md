# Discord permissions and intents

Aster never needs **Administrator**. Grant only the feature presets you use.
Aster warns at startup (console, Activity and a notification) if it finds
Administrator granted in any joined server.

## Permission presets

Generate an invite URL with the bundled script:

```sh
node scripts/discord-invite.js <applicationId>                 # core only
node scripts/discord-invite.js <applicationId> core moderation
node scripts/discord-invite.js <applicationId> core moderation structure insights --guild <guildId>
```

| Preset | Grants | Used for |
|---|---|---|
| `core` | View Channel, Send Messages, Send Messages in Threads, Create Public Threads, Embed Links, Attach Files, Read Message History, Add Reactions, Use Application Commands, Send Polls | Conversation, archiving/Historian, reactions, threads, forum posts |
| `moderation` | Moderate Members, Kick Members, Ban Members, Manage Messages, Manage Nicknames, Mute/Deafen/Move Members, Connect, View Audit Log | Owner-authorised timeout/kick/ban/purge/nickname/voice moderation (still role-hierarchy bound) |
| `structure` | Manage Channels, Manage Roles, Manage Server, Manage Threads, Manage Expressions, Pin Messages | Owner-authorised channel/role/permission/server edits |
| `insights` | Manage Server, Manage Webhooks | Read-only invite/webhook metadata listing (webhook tokens are never returned) |

Channel-level permission overwrites still apply on top of these grants, and
Discord role hierarchy still bounds every moderation/structure action: Aster
cannot act on members or roles at or above its own highest role.

## Gateway intents

Intents are requested for the event archiving Aster actually performs; each
maps to a live handler, so removing one disables that feature rather than
being free least-privilege:

- `Guilds`, `GuildMessages`, `MessageContent` (privileged), `DirectMessages`:
  conversation, archiving, backfill.
- `GuildMembers` (privileged): member join/leave/update capture.
- `GuildModeration`: bans and audit-log entries.
- `GuildExpressions`, `GuildIntegrations`, `GuildWebhooks`, `GuildInvites`,
  `GuildVoiceStates`, `GuildScheduledEvents`, `AutoModerationConfiguration`,
  `AutoModerationExecution`, `GuildMessagePolls`, `GuildMessageReactions`,
  `GuildMessageTyping`: the corresponding Historian event capture and
  social-awareness signals.
- `GuildPresences` (privileged) is **off** unless `DISCORD_PRESENCE_INTENT=true`
  and the portal toggle is enabled; presence data is in-memory only.

Enable the privileged intents you use (Message Content, Server Members, and
optionally Presence) in the Discord Developer Portal under Bot → Privileged
Gateway Intents. If a privileged intent is not enabled there, Discord will
reject the login; disable the matching feature instead of granting broader
permissions to compensate.
