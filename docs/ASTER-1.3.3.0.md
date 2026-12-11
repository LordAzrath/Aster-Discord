# Aster 1.3.3.0 — Android Companion permissions and approval centre

Release scope: Node agent/API plus Android Companion. Windows Companion remains on 1.3.2 for this release.

## MCP access across all four roles

Flash, Specialist, Companion and Fallback are all given tool-calling/tool-orchestration capability in the Aster model catalogue. Each role receives the same local MCP tool catalogue when its selected free model supports tool calling. This includes existing allowlisted Discord exploration, Memory and Server Historian tools, plus the new direct-write and owner-approval tools.

## Discord write policy

Routine actions execute directly after Aster checks the server allowlist, Discord permissions and target ownership where relevant:

- Send a message or rich embed; reply to a message; start a conversation in a channel.
- Add reactions; create threads and forum posts.
- Edit or delete messages authored by Aster.
- Timeout a member for up to and including five minutes.

Owner approval is required for:

- Any ban.
- Any timeout longer than five minutes (maximum 28 days).
- Creating, deleting or editing channels.
- Creating, deleting or editing roles.
- Changing channel permission overwrites.
- Editing server settings.

These actions create expiring, single-use approval requests and appear in Companion → Approvals. Aster publishes a native notification for each pending request. The owner must approve from the authenticated Companion. Aster cannot approve its own requests. Discord bots cannot create or delete Discord servers; a human must create the server and install the bot.

Every direct write still requires the target server to be allowlisted and the bot to hold the necessary Discord permission. Role hierarchy and Discord-side constraints are checked at execution time.

## Owner access control

The Android Companion Settings page includes Access Control. The configured owner can edit Allowed Users and Allowed Servers directly in Settings, or approve an Aster-generated access-control proposal in the Approvals tab. Changes persist in `data/access-control.json`. The configured owner IDs cannot be removed from Allowed Users, preventing accidental owner lockout. These endpoints are unavailable to MCP credentials and non-owner Companion sessions.

## AI context visibility shortcuts

The configured owner can issue these commands in Companion Chat or Discord:

- `Hide Instructions` / `Show Instructions`
- `Hide Core` / `Show Core`
- `Hide Memory` / `Show Memory`
- `Hide History` / `Show History`
- `Hide Conversation` / `Show Conversation`
- `Hide All` / `Show All`

The commands also accept the Discord prefix, e.g. `Aster Hide Core`. Visibility state is stored in `data/agent-visibility.json`. Hiding context changes only what is sent to the model; it does not delete saved instructions, Core, Memory, archived history or conversation records. Hide All suppresses Aster-provided context while retaining the current user request and non-removable application safety/permission checks.

## Android Companion

The native navigation now has eight tabs: Home, Chat, Activity, Tools, Devices, Tasks, Approvals and Settings.

- Tasks opens the persistent agent task list.
- Approvals opens the pending owner-consent queue.
- Settings includes Allowed Users/Servers and AI Context Visibility controls.
- Pending owner approvals publish native Android notifications through the existing Companion alert service.

The Aster prefix now addresses the bot in allowlisted Discord servers. Aster sends its generated response back to the channel, with mention parsing disabled to avoid accidental mass pings. The MCP tool `aster_start_conversation` lets Aster post an opening message and initiate a conversation when the current task calls for it. This release does not add an unsolicited periodic posting loop; autonomous messages should be triggered by an explicit task or configured automation rather than unbounded chatter.

## Data and update notes

- Existing `Memory/`, `data/` and `.env` remain in the updater's preservation set. This release does not require wiping them.
- New private local state: `data/agent-visibility.json`; access changes: `data/access-control.json`; existing approval state remains in `data/approval-state.json`.
- Android Companion version: **1.3.3.0**, version code **56**.
- Node package version: **1.3.3**.
- Windows Companion remains **1.3.2**.

## Verification focus

- Prefix routing and outbound replies.
- MCP tool availability for all four roles.
- Routine direct-write path and live Discord permission checks.
- Five-minute timeout ceiling and owner approval for longer timeouts/bans.
- Owner-approved structural changes.
- Companion-only access-control and visibility endpoints.
- Persistence of Hide/Show state and non-destructive behavior.
- Native Tasks/Approvals navigation and notification events.
