# Aster 1.3.3.5

## MCP diagnostics and tool orchestration

- MCP process state is observable: running, initialised, server identity, discovered tool count, last discovery, last execution, pending requests and last error.
- Live health, MCP and Discord requests force tool discovery instead of relying on incomplete model capability metadata.
- The agent receives up to 120 discovered tools and uses the full local registry for safe fallback reads. Write requests fail closed when MCP is unavailable.
- Tool execution results include transport and catalogue metadata so callers can distinguish a real tool run from a plain model response.
- The Companion status API exposes live MCP state for diagnostics.

## Discord event monitoring and autonomous activity

- Discord server changes are archived and fed into autonomous review. Events arriving while a review is running are queued and batched, rather than silently discarded.
- Aster can evaluate unaddressed activity and decide whether a response is useful; it should return no action when there is no useful reason to speak.
- Passive activity is limited to allowlisted servers and channels where the bot has the required permissions. It cannot bypass Discord permissions or post into servers where Aster is not installed.
- Routine messages, replies, reactions, thread creation and edits/deletions of Aster-authored messages execute only after live permission checks. High-impact moderation, structural server changes and access-control changes retain owner approval.
- The health monitor checks Discord gateway, MCP availability, provider readiness and memory status every five minutes. State transitions are recorded in the Activity Centre and sent to the configured owner by Discord DM.

## Memory and Companion reliability

- Context assembly supports a larger 48,000-character working budget, up to 40 curated memory records, 30 conversation messages and 16 relevant archived messages.
- Companion chat accepts messages up to 48,000 characters. Oversized requests are rejected with HTTP 413 rather than silently clipped.
- The local API accepts request bodies up to 512 KB; Companion requests allow up to ten minutes for a response.
- Conversation persistence retains the full message. Android composer enforces the limit and keeps the keyboard-aware layout; Windows enforces the same message limit.
- Android chat navigation uses a full-height, theme-aware Chats drawer with search and recency groups.

## Continuous checks

- CI runs on pushes and pull requests, plus a 15-minute scheduled regression cycle.
- When configured, the `ASTER_DISCORD_ALERT_WEBHOOK` repository secret receives an alert when automated checks fail.
- Runtime health checks are transition-based, not repeated heartbeat spam.

## Security and operating limits

- AI provider use still requires explicit external-processing consent and a configured provider. Provider free-tier quotas remain independent limits.
- Host-level MCP permission confirmations cannot be bypassed by Aster. Application-level approval remains required for restricted high-impact actions.
- Scheduled CI is not a substitute for live device and Discord acceptance testing.

## Verification still required

CI results, Android/Windows package builds, and real-device Discord delivery are separate checks. A successful source change does not prove that a running Termux process has restarted or that the Discord bot has the required intents and channel permissions.
