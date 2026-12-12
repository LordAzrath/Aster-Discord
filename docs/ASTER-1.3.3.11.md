# Aster 1.3.3.11 — Companion reliability and model profiles

## Companion reliability
- Restore the selected Android tab and each tab's scroll position after Activity recreation, including screen rotation.
- Stop rebuilding the entire visible page every time the app resumes; this prevents a temporary API response from replacing an in-memory transcript.
- Treat a missing conversation as an explicit archive error rather than a successful empty transcript. A new, not-yet-saved chat is distinguished from a previously saved conversation.
- Keep the current transcript intact when conversation retrieval fails. Persist drafts and new-chat markers locally.
- Add a local display-recovery cache for the last 30 messages in each of the five most recently opened chats. The cache is written before send, restores immediately on reopen, and is replaced by the server archive whenever the archive is available.

## Model profiles
- **Architect 1** is the existing free-only four-role profile.
- **Architect 2** is a four-model paid OpenRouter profile:
  - Flash: `google/gemini-4-neon`
  - Specialist: `anthropic/claude-fable-5.2`
  - Companion: `moonshotai/kimi-k3.1-pro`
  - Coordinator/fallback: `openai/gpt-6.2-astra`
- Model profile selection is persisted in `data/model-profile.json`. The `Model` shortcut reports the active profile and exact model IDs. `Model Switch` toggles profiles and restarts the service.
- All routing, coordinator calls, helpers, independent review and primary generation use only the active profile's catalogue. No automatic cross-profile fallback is allowed.
- Architect 2 routes to the lowest-priced eligible OpenRouter provider for each selected model and applies per-token provider price ceilings. Kimi's $3/$15 per-million ceiling is deliberately conservative because its provider prices vary. Architect 2 also has local USD caps: $1/day, $10/month and $0.50/request. Override with `AI_PAID_DAILY_BUDGET_USD`, `AI_PAID_MONTHLY_BUDGET_USD`, and `AI_PAID_MAX_REQUEST_USD`. Setting any limit to zero disables paid requests.
- Usage reservations and actual token-cost estimates are stored in the existing SQLite AI usage ledger. Existing free usage counters are preserved by an additive SQLite migration.

## Versioning
- Node package: 1.3.3.11
- Android Companion: 1.3.3.11, versionCode 68
- Windows Companion: 1.3.3.11

## Install
1. Termux: run `Update`, then `Restart`.
2. Companion: run `Update App` and install the signed 1.3.3.11 APK over the existing installation.
3. Do not uninstall the Companion or clear app storage. Existing `.env`, Memory, conversations, credentials and preferences remain in place.
4. Reinstall Termux shortcuts with `Shortcuts` to add **Model** and **Model Switch**.

## Approval fixes and Companion interface
- Pending approvals now load directly into the Approvals tab as inline cards with requester, target, exact preview, expiry, review/approve and reject actions.
- Tasks now load directly into the Tasks tab with status, goal, priority and checkpoint progress; no separate "Open Tasks" dialog is required.
- Approval completion refreshes the inline list rather than opening a second modal list. Destructive message/channel/role deletions, bans, kicks and exact-message purges receive a second confirmation.
- All in-app button feedback uses a themed, animated Companion feedback surface instead of Android's default grey Toast box.

## Discord moderation coverage
- Added owner-approved kick, unban, clear-timeout, exact-message purge, nickname changes, member role add/remove and voice mute/deafen/move/disconnect requests.
- Added channel editing (name, topic, NSFW flag, slowmode and category parent) alongside the existing create/delete channel, role management, permission overwrite and server-setting proposals.
- Added MCP tools and authenticated API routes for the moderation proposals. The model can discover and request these capabilities; the bot never bypasses owner approval for high-impact actions.
- Execution rechecks allowlisted guild membership, the bot's live Discord permissions and role hierarchy. Direct timeouts remain capped at five minutes; longer timeouts require approval.
- Discord limits remain explicit: bots cannot create or delete guilds; bulk member listing requires the privileged Server Members Intent; bulk deletion may skip messages older than 14 days.
