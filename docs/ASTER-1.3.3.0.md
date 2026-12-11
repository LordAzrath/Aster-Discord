# Aster 1.3.3.0 — Android Companion permissions and approval centre

Release scope: Node agent/API plus Android Companion. Windows Companion remains on 1.3.2 for this release.

## MCP access across all four roles

Flash, Specialist, Companion and Fallback all receive the same Aster MCP catalogue, including allowlisted Discord reads, Memory, Server Historian, routine writes and owner-approval proposals. All four model definitions are marked tool-capable. The router tries the role's preferred free model first, then each of the other three free models if the endpoint fails; MCP requests are restricted to models advertising tool calling/orchestration. OpenRouter provider-level failover is also enabled for the selected `:free` model only. A paid model or paid fallback is never selected.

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

The Aster prefix now addresses the bot in allowlisted Discord servers. Aster sends its generated response back to the channel, with mention parsing disabled to avoid accidental mass pings. The MCP tool `aster_start_conversation` lets Aster post the first real message when a task explicitly calls for it. Empty conversations no longer contain a synthetic welcome/system message. This release does not add an unsolicited periodic posting loop; autonomous messages should be triggered by an explicit task or configured automation rather than unbounded chatter.

## Chat reliability and conversation history

- Chat history is stored by Aster in `data/agent-conversations.json` and now retains up to **200 messages per conversation** (up from 40).
- The Android Companion keeps the active conversation selected when leaving Chat or closing/reopening the app.
- Draft text is saved locally per conversation as it is typed and restored when the chat is reopened. It is cleared only after a successful response.
- The conversation picker now has searchable titles, message counts, last-updated information, a current-chat marker and a New chat action.
- A live status indicator checks the Companion API, AI activation and local quota. Sending is disabled when Aster knows the model runtime is unavailable; after a provider failure it displays an unavailable state instead of inserting an error as an Aster message.
- Failed generations do not append an orphaned user message or an error bubble to the saved conversation. Both sides of an exchange are committed only when Aster has a final response.

## Model routing and test quota

The local Aster daily request ceiling is **1,000 model requests per UTC day**, with a local limit of 15 requests per minute. This is a local application ceiling only. OpenRouter's free-model account quota still applies independently: the current free account allowance is 50 requests/day and 20/minute; OpenRouter raises the daily allowance to 1,000 only for accounts that have purchased at least $10 in credits. This change does not bypass that provider-side limit and does not enable paid inference. See [OpenRouter's current free-model limits](https://openrouter.ai/collections/free-models).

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
