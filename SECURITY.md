# Security policy

## Secrets

- Never commit `.env`, bot tokens, provider API keys, database passwords, or Notion integration secrets.
- Store runtime credentials in the host's secret/environment-variable manager.
- Keep `.env.example` limited to placeholders and public identifiers.
- If a Discord bot token is exposed, reset it immediately in the Discord Developer Portal.
- Do not put secrets in Notion documentation, GitHub issues, screenshots, or chat messages.

## Discord permissions

Aster was initially invited with Administrator permission for setup convenience. This is not the intended final configuration.

Before broader use, remove Administrator and grant only permissions required by enabled features. Do not grant role management, moderation, channel management, or server management by default.

## Access control

- Empty `ALLOWED_USER_IDS` means deny all commands.
- Use explicit user IDs, not display names, for allowlists.
- Configure `ALLOWED_GUILD_IDS` when Aster should operate only in selected servers.
- Add channel-level policy before enabling general message responses.
- Public installation does not imply public use.

## Data handling

- Keep private-user memory separate from shared server memory.
- Never pass GM-only information into player-facing context.
- Store only data required for the feature.
- Define retention and deletion behaviour before enabling durable message storage.
- Log access decisions and operational errors without unnecessarily copying private conversation content.

## Model providers

No provider is configured in the initial shell. Do not add a paid API key or activate paid model calls without explicit user approval and clear usage limits.

## Local dashboard

- The Node.js dashboard binds to 127.0.0.1 only and rejects non-loopback Host headers.
- Dashboard API requests require a random per-process bearer token; write actions validate Origin and are rate-limited.
- Dashboard sends and replies are limited to ALLOWED_GUILD_IDS and suppress user, role, and everyone mentions by default.
- Recent message content is held in memory only and is not written to disk.
- The Android Companion uses Termux's documented RUN_COMMAND interface and communicates with the Aster dashboard over loopback. The optional floating overlay was removed in 1.2.16; no display-over-other-apps permission is required by the Companion.
- Do not expose the local dashboard port through a tunnel, router port-forward, or public reverse proxy.
