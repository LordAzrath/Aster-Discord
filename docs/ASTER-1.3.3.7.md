# Aster 1.3.3.7

## Agent reliability and live operation

- MCP process state is observable: running, initialised, server identity, discovered tool count, last discovery, last execution, pending requests and last error.
- Live health, MCP and Discord requests force tool discovery instead of relying on incomplete model capability metadata.
- The agent receives up to 120 discovered tools and uses the full local registry for safe fallback reads. Write requests fail closed when MCP is unavailable.
- Tool execution results include transport and catalogue metadata so callers can distinguish a real tool run from a plain model response.
- Context assembly now supports a larger 48,000-character working budget, up to 40 curated memory records, 30 conversation messages and 16 relevant archived messages.
- Discord server changes are archived and fed into autonomous review. Events arriving while a review is running are queued and batched, rather than silently discarded.
- The health monitor checks Discord gateway, MCP availability, provider readiness and memory status every five minutes. State transitions are recorded in the Activity Centre and sent to the configured owner by Discord DM.
- CI runs on pushes and pull requests, plus a 15-minute scheduled regression cycle. When configured, ASTER_DISCORD_ALERT_WEBHOOK receives an alert when automated checks fail.

## Security and operating limits

- Discord monitoring remains limited to allowlisted servers and permissions granted to the bot.
- Routine actions continue through application-level permission checks. High-impact moderation, structural server changes and access-control changes retain owner approval.
- Health alerts are transition-based, not repeated heartbeat spam.
- Passive event work is queued and batched to avoid dropping events during an in-flight model request.
- AI provider use still requires explicit external-processing consent and a configured provider. Provider free-tier quotas remain independent limits.

## Verification still required

CI results, Android/Windows package builds, and real-device Discord delivery are separate checks. A successful source change does not prove that a running Termux process has restarted or that the Discord bot has the required intents and channel permissions.
