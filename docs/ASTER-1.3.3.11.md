# Aster 1.3.3.11 — Companion, approvals and moderation

## Companion reliability
- Restore the selected Android tab and each tab's scroll position after Activity recreation, including screen rotation.
- Avoid rebuilding the visible page on every resume, so a temporary API response cannot replace an in-memory transcript.
- Treat a missing saved conversation as an archive error rather than a successful empty transcript. New, not-yet-saved chats are distinguished from archived conversations.
- Keep the current transcript intact when conversation retrieval fails. Persist drafts and new-chat markers locally.
- Keep a local display-recovery cache of the last 30 messages in each of the five most recently opened chats. Write the cache before send, restore it immediately on reopen, and replace it with the server archive when available.

## Model profiles
- **Architect 1** is the free-only four-role profile and remains the default.
- **Architect 2** is an optional paid OpenRouter profile and is disabled by default. It requires `AI_ENABLE_PAID_PROFILE=true`, AI enablement and external-processing consent.
- Architect 2's local defaults are capped at **$1/day**, **$10/month** and **$0.50/request**. Configure `AI_PAID_DAILY_BUDGET_USD`, `AI_PAID_MONTHLY_BUDGET_USD` and `AI_PAID_MAX_REQUEST_USD`; setting any limit to zero disables paid requests.
- Profile selection is explicit and persisted. Aster does not silently switch profiles or fall back to another model tier.

## Approval centre and Companion UI
- Tasks show inline on Home and in the dedicated Tasks tab, including status, goal, priority, checkpoints and last update.
- Pending approvals show inline directly underneath Tasks on Home and in the Tasks view, as well as in the dedicated Approvals tab. Each request displays its requester, target, exact preview and expiry with approve/reject controls.
- Approval actions refresh the visible list. High-impact requests remain pending until the owner explicitly approves or rejects them.
- Destructive operations receive a second confirmation, including message/channel/role/permission deletion, bans, kicks, AutoMod rule deletion, thread deletion and inactive-member pruning.
- Successful button presses do not display transient grey Toast boxes. Buttons use Aster-coloured ripple feedback; errors use a themed dialog.

## Discord moderation coverage
Aster exposes the following moderation and server-management capabilities through its authenticated API and MCP tools:

- **Members:** kick, ban, unban, timeout, clear timeout, exact-message purge, nickname changes, member role add/remove, voice mute/deafen/move/disconnect, and inactive-member pruning with a 1–30 day threshold and optional role filters.
- **AutoMod:** create, edit, enable/disable and delete message-send rules for keyword, spam, keyword-preset and mention-spam triggers, with block-message, alert-channel and timeout actions.
- **Threads:** archive/unarchive, lock/unlock and delete.
- **Channels:** create, edit and delete channels; configure name, topic, NSFW state, slowmode and category parent.
- **Roles and permissions:** create, edit and delete roles; set allow/deny permission overwrites for members and roles; delete channel permission overwrites.
- **Server settings:** edit server name/description, verification level, default message notification mode, explicit-content filter, AFK timeout/channel and system, rules and community update channels.

Every high-impact moderation or structural write is submitted as an owner approval. Before execution, Aster rechecks the configured server allowlist, the bot's live Discord permissions, target existence and role hierarchy where applicable. The approval is single-use and expires.

## Discord and platform limits
- Discord bots cannot create or delete Discord guilds.
- Listing or pruning members in bulk depends on Discord's available member data and the privileged Server Members Intent where required.
- Discord's bulk message deletion endpoint may skip messages older than 14 days.
- Actions are available only where the bot has the required Discord permissions and the relevant server/channel feature supports them. An MCP tool being present does not grant Discord permissions.

## Versioning
- Node package: **1.3.3.11**
- Android Companion: **1.3.3.11**, versionCode **69**
- Windows Companion: **1.3.3.11**

## Upgrade
1. In Termux, run `Update`, then `Restart`.
2. In Companion, run `Update App` and install the signed 1.3.3.11 APK over the existing installation.
3. Do not uninstall Companion or clear app storage. Existing `.env`, Memory, conversations, credentials and preferences remain in place.
4. Reinstall Termux shortcuts with `Shortcuts` if you need to refresh the shortcut set.
