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
